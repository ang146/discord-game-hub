import {
  assertValidGameDefinition,
  Lobby,
  type GameDefinition,
  type GameRuntime,
  type HumanMemberIdentity,
  type JoinPreference,
  type Room,
  type RoomMember,
} from "../domain";
import { PlatformApplicationError } from "./errors";
import { formatAccountScore, ScoreService } from "./scoreService";
import type { SpectatorSharingStore } from "./spectatorSharingStore";
import {
  cloneJsonObject,
  toLobbySnapshot,
  toRoomSnapshot,
  type JsonObject,
  type LobbySnapshot,
  type RoomSnapshot,
} from "./snapshots";

export type CreateRoomCommand = Readonly<{
  guildId: string;
  roomId: string;
  roomName: string;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  gameId?: string;
  configuration?: JsonObject;
}>;

export type JoinRoomCommand = Readonly<{
  guildId: string;
  roomId: string;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  preference: JoinPreference;
}>;

export type RoomMemberCommand = Readonly<{
  guildId: string;
  roomId: string;
  userId: string;
}>;

export type SetReadyCommand = RoomMemberCommand & Readonly<{ ready: boolean }>;

export type TransferHostCommand = RoomMemberCommand &
  Readonly<{ newHostUserId: string }>;

export type ChangeSelectedGameCommand = RoomMemberCommand &
  Readonly<{ gameId: string; configuration?: JsonObject }>;

export type UpdatePreGameConfigCommand = RoomMemberCommand &
  Readonly<{ configuration: JsonObject }>;

export type LeaveRoomResult<View = unknown> = Readonly<{
  roomRemoved: boolean;
  room: RoomSnapshot<View> | null;
}>;

export type GameRoom = Pick<Room,
  "roomId" | "seats" | "seatedMembers" | "getMember" | "isDisconnected" | "preGameConfiguration"
>;

export type GameRegistration<View> = Readonly<{
  definition: GameDefinition;
  requiresConfiguration?: boolean;
  defaultConfiguration?: JsonObject;
  configurationError?: (configuration: JsonObject) => string | undefined;
  create?: (room: GameRoom) => GameRuntime<View>;
}>;

export class PlatformApplication<View = unknown> {
  private readonly lobbiesByGuildId = new Map<string, Lobby<View>>();
  private readonly gamesById = new Map<string, GameRegistration<View>>();
  private sharingUsers: Set<string>;

  private readonly timers = new Map<Room<View>, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<(guildId: string) => void>();

  subscribe(listener: (guildId: string) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    // Detached empty Rooms may still be retrying an accepted settlement.
    const rooms = new Set(this.timers.keys());
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const lobby of this.lobbiesByGuildId.values()) {
      for (const room of lobby.listRooms()) rooms.add(room);
    }
    for (const room of rooms) room.activeGame?.dispose();
    this.lobbiesByGuildId.clear();
    this.sharingUsers.clear();
    this.listeners.clear();
  }

  memberRoomId({ guildId, userId }: { guildId: string; userId: string }) {
    const lobby = this.lobbiesByGuildId.get(guildId);
    return lobby ? this.findMemberRoom(lobby, userId)?.roomId ?? null : null;
  }

  sync({ guildId, userId }: { guildId: string; userId: string }) {
    const lobby = this.lobbiesByGuildId.get(guildId);
    const room = lobby && this.findMemberRoom(lobby, userId);
    return { games: [...this.gamesById.values()].map(game => ({ ...game.definition, ...(game.defaultConfiguration && { defaultConfiguration: cloneJsonObject(game.defaultConfiguration) }) })), lobby: this.listRooms({ guildId }), room: room ? toRoomSnapshot(room, userId, this.sharingUsers, this.scores) : null,
      ...(!room && { accountScore: this.getScore({ userId }) }) };
  }

  setSpectatorSharing(command: RoomMemberCommand & { enabled: boolean }): RoomSnapshot<View> {
    const { guildId, roomId, userId, enabled } = command;
    const room = this.requireRoom(guildId, roomId);
    this.requireMember(room, userId);
    if (typeof enabled !== "boolean" || room.isDisconnected(userId)) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Cannot update sharing preference");
    }
    this.updateSpectatorSharing(userId, enabled);
    return toRoomSnapshot(room, userId, this.sharingUsers, this.scores);
  }

  private canResetScore(userId: string): boolean {
    return !this.scores.hasPending(userId) && ![...this.lobbiesByGuildId.values()].some(lobby => this.findMemberRoom(lobby, userId));
  }

  // Private account-specific reply; public waiting-room totals are projected separately.
  getScore({ userId }: { userId: string }) {
    return { score: formatAccountScore(this.scores.score(userId)), canReset: this.canResetScore(userId), scorePublic: this.scores.isPublic(userId) };
  }

  setScoreVisibility({ userId, guildId, scorePublic }: { userId: string; guildId: string; scorePublic: boolean }) {
    if (typeof scorePublic !== "boolean") throw new PlatformApplicationError("INVALID_OPERATION", "Invalid score visibility");
    try {
      this.scores.setPublic(userId, scorePublic);
    } catch {
      throw new PlatformApplicationError("INVALID_OPERATION", "Unable to save score visibility");
    }
    // Any room in which this account participates gets a fresh, authorized projection.
    const guilds = new Set([guildId]);
    for (const [id, lobby] of this.lobbiesByGuildId) {
      if (this.findMemberRoom(lobby, userId)) guilds.add(id);
    }
    for (const id of guilds) for (const listener of this.listeners) listener(id);
    return { scorePublic: this.scores.isPublic(userId) };
  }

  resetScore({ userId }: { userId: string }) {
    if (!this.canResetScore(userId)) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Score can only be reset in the lobby with no unresolved round");
    }
    try {
      this.scores.reset(userId);
    } catch {
      throw new PlatformApplicationError("INVALID_OPERATION", "Unable to reset score");
    }
    return this.getScore({ userId });
  }

  // Reset is available even outside a room. The socket adapter supplies the authenticated account.
  resetSpectatorSharing({ userId }: { userId: string }): { reset: true } {
    this.updateSpectatorSharing(userId, false);
    return { reset: true };
  }

  private updateSpectatorSharing(userId: string, enabled: boolean): void {
    if (this.sharingUsers.has(userId) !== enabled) {
      const next = new Set(this.sharingUsers);
      if (enabled) next.add(userId);
      else next.delete(userId);
      try {
        this.sharingStore?.save(next);
      } catch {
        throw new PlatformApplicationError("INVALID_OPERATION", "Unable to save sharing preference");
      }
      this.sharingUsers = next;
    }
    // An account may have active sessions in more than one guild.
    for (const [id, lobby] of this.lobbiesByGuildId) {
      if (!this.findMemberRoom(lobby, userId)) continue;
      for (const listener of this.listeners) listener(id);
    }
  }

  presenceChanged(
    { guildId, userId }: { guildId: string; userId: string },
    transition: "disconnected" | "reconnected" | "expired",
  ): void {
    const lobby = this.lobbiesByGuildId.get(guildId);
    const room = lobby && this.findMemberRoom(lobby, userId);
    if (!room) return;
    if (transition === "expired") {
      this.leaveRoom({ guildId, userId, roomId: room.roomId });
    } else {
      room.setConnected(userId, transition === "reconnected");
      this.changed(guildId, room);
    }
  }

  gameAction(command: RoomMemberCommand & { gameId: string; request: unknown }): RoomSnapshot<View> {
    const room = this.requireRoom(command.guildId, command.roomId);
    const member = this.requireMember(room, command.userId);
    const runtime = room.activeGame;
    if (!runtime || runtime.gameId !== command.gameId || member.role !== "SEATED_PLAYER" ||
        room.isDisconnected(command.userId) || !runtime.act(command.userId, command.request)) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Illegal or stale game action");
    }
    return this.changed(command.guildId, room, command.userId);
  }

  // One wake-up per Room. Only Room and Runtime decide which deadline applies.
  private changed(guildId: string, room: Room<View>, viewerId?: string): RoomSnapshot<View> {
    clearTimeout(this.timers.get(room));
    this.timers.delete(room);
    if (room.activeGame && ((room.isEmpty && !room.activeGame.retainWhileEmpty) || room.activeGame.shouldEnd)) {
      room.activeGame.dispose();
      room.endGame();
    }
    const registration = this.resolveGame(room.selectedGame.gameId);
    room.updateCountdown(Date.now(), !!registration.create);
    const deadline = room.activeGame ? room.activeGame.deadline : room.startsAt;
    if (deadline !== null && (!room.isEmpty || room.activeGame?.retainWhileEmpty)) {
      const timer = setTimeout(() => {
        if (this.timers.get(room) !== timer) return;
        if (room.activeGame) {
          room.activeGame.advance();
        } else if (registration.create && room.startsAt !== null && Date.now() >= room.startsAt && room.canStart()) {
          room.activateGame(registration.create(room));
        }
        this.changed(guildId, room);
      }, Math.max(0, deadline - Date.now()));
      timer.unref();
      this.timers.set(room, timer);
    }
    for (const listener of this.listeners) listener(guildId);
    return toRoomSnapshot(room, viewerId, this.sharingUsers, this.scores);
  }

  constructor(
    games: readonly GameRegistration<View>[],
    private readonly defaultGameId: string = games[0]?.definition.gameId,
    private readonly sharingStore?: SpectatorSharingStore,
    private readonly scores = new ScoreService(),
  ) {
    this.sharingUsers = new Set(sharingStore?.load() ?? []);
    for (const registration of games) {
      const game = registration.definition;
      assertValidGameDefinition(game);
      if (this.gamesById.has(game.gameId)) {
        throw new Error(`Duplicate game definition: ${game.gameId}`);
      }
      this.gamesById.set(game.gameId, registration);
    }
    if (!this.gamesById.has(defaultGameId)) {
      throw new Error(`Default game definition is missing: ${defaultGameId}`);
    }
  }

  createRoom(command: CreateRoomCommand): RoomSnapshot<View> {
    const lobby = this.resolveLobby(command.guildId);
    if (lobby.findRoom(command.roomId)) {
      throw new PlatformApplicationError(
        "ROOM_ALREADY_EXISTS",
        `Room ${command.roomId} already exists`,
      );
    }
    if (this.findMemberRoom(lobby, command.userId)) {
      throw new PlatformApplicationError(
        "ALREADY_IN_ROOM",
        `User ${command.userId} already belongs to a room in guild ${command.guildId}`,
      );
    }

    const registration = this.resolveGame(command.gameId ?? this.defaultGameId);
    const selectedGame = registration.definition;
    // Validate before creating a Room so a rejected draft cannot leave a half-created Room.
    const configuration = command.configuration === undefined ? registration.defaultConfiguration : cloneJsonObject(command.configuration);
    if (command.configuration !== undefined) {
      const error = registration.configurationError?.(configuration!);
      if (error) throw new PlatformApplicationError("INVALID_OPERATION", error);
    }
    const room = lobby.createRoom({
      roomId: command.roomId,
      name: command.roomName,
      creator: toMemberIdentity(command),
      selectedGame,
    });
    if (configuration) room.updatePreGameConfiguration(command.userId, cloneJsonObject(configuration));
    return this.changed(command.guildId, room, command.userId);
  }

  listRooms(command: Readonly<{ guildId: string }>): LobbySnapshot {
    this.requireGuildId(command.guildId);

    const lobby = this.lobbiesByGuildId.get(command.guildId);
    return lobby === undefined
      ? { guildId: command.guildId, rooms: [] }
      : toLobbySnapshot(lobby);
  }

  getRoom(command: Readonly<{ guildId: string; roomId: string; userId?: string }>): RoomSnapshot<View> {
    const room = this.requireRoom(command.guildId, command.roomId);
    if (command.userId !== undefined) this.requireMember(room, command.userId);
    return toRoomSnapshot(room, command.userId, this.sharingUsers, this.scores);
  }

  joinRoom(command: JoinRoomCommand): RoomSnapshot<View> {
    const lobby = this.requireLobbyWithRoom(command.guildId, command.roomId);
    if (this.findMemberRoom(lobby, command.userId)) {
      throw new PlatformApplicationError(
        "ALREADY_IN_ROOM",
        `User ${command.userId} already belongs to a room in guild ${command.guildId}`,
      );
    }

    lobby.joinRoom(
      command.roomId,
      toMemberIdentity(command),
      command.preference,
    );
    return this.changed(command.guildId, this.requireRoom(command.guildId, command.roomId), command.userId);
  }

  leaveRoom(command: RoomMemberCommand): LeaveRoomResult<View> {
    const lobby = this.requireLobbyWithRoom(command.guildId, command.roomId);
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireMember(room, command.userId);

    if (room.activeGame && !room.activeGame.onSeatChange) {
      throw new PlatformApplicationError(
        "INVALID_OPERATION",
        "This runtime does not support changing the roster",
      );
    }

    room.leave(command.userId);
    if (room.isEmpty) {
      lobby.removeEmptyRoom(command.roomId);
      if (!lobby.listRooms().length) this.lobbiesByGuildId.delete(command.guildId);
      this.changed(command.guildId, room);
      return { roomRemoved: true, room: null };
    }
    return { roomRemoved: false, room: this.changed(command.guildId, room) };
  }

  takeSeat(command: RoomMemberCommand & Readonly<{ seatNumber?: number }>): RoomSnapshot<View> {
    const room = this.requireRoom(command.guildId, command.roomId);
    const member = this.requireMember(room, command.userId);
    const { seatNumber } = command;
    if (room.activeGame && !room.activeSeatChangesAllowed && (seatNumber !== undefined || !room.activeGame.intermission)) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Seats are locked during play");
    }
    if (member.role === "SEATED_PLAYER" && (seatNumber === undefined ||
        (room.status !== "WAITING" && !room.activeSeatChangesAllowed))) {
      throw new PlatformApplicationError("INVALID_OPERATION", "User is already seated");
    }
    if (!room.seats.some(seat =>
      seat.memberId === null && (seatNumber === undefined || seat.seatNumber === seatNumber)
    )) {
      throw new PlatformApplicationError("SEAT_UNAVAILABLE", "Requested seat is unavailable");
    }

    if (member.role === "SEATED_PLAYER" && seatNumber !== undefined && !room.selectedGame.allowMultipleSeats) {
      room.moveToAvailableSeat(command.userId, seatNumber);
    } else {
      room.takeAvailableSeat(command.userId, seatNumber);
    }
    return this.changed(command.guildId, room, command.userId);
  }

  leaveSeat(command: RoomMemberCommand & Readonly<{ seatNumber: number }>): RoomSnapshot<View> {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireMember(room, command.userId);
    if (!room.selectedGame.allowMultipleSeats ||
        (room.status !== "WAITING" && !room.activeSeatChangesAllowed)) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Individual seat release is unavailable");
    }
    if (!room.seats.some(seat => seat.seatNumber === command.seatNumber && seat.memberId === command.userId)) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Requested seat is not owned by user");
    }
    room.leaveSeat(command.userId, command.seatNumber);
    return this.changed(command.guildId, room, command.userId);
  }

  becomeSpectator(command: RoomMemberCommand): RoomSnapshot<View> {
    const room = this.requireRoom(command.guildId, command.roomId);
    const member = this.requireMember(room, command.userId);
    if (room.activeGame && !room.activeSeatChangesAllowed && !room.activeGame.intermission) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Seats are locked during play");
    }
    if (member.role === "SPECTATOR") {
      throw new PlatformApplicationError("INVALID_OPERATION", "User is already a spectator");
    }

    room.moveToSpectator(command.userId);
    return this.changed(command.guildId, room, command.userId);
  }

  setReady(command: SetReadyCommand): RoomSnapshot<View> {
    const room = this.requireRoom(command.guildId, command.roomId);
    if (this.requireMember(room, command.userId).role !== "SEATED_PLAYER" || room.activeGame) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Only seated players may ready before start");
    }
    if (command.ready && this.resolveGame(room.selectedGame.gameId).requiresConfiguration &&
        !Object.keys(room.preGameConfiguration).length) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Game settings required before ready");
    }
    room.setReady(command.userId, command.ready);
    return this.changed(command.guildId, room, command.userId);
  }

  transferHost(command: TransferHostCommand): RoomSnapshot<View> {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireHost(room, command.userId);
    this.requireMember(room, command.newHostUserId);

    room.transferHost(command.userId, command.newHostUserId);
    return this.changed(command.guildId, room, command.userId);
  }

  changeSelectedGame(command: ChangeSelectedGameCommand): RoomSnapshot<View> {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireHost(room, command.userId);
    if (room.activeGame) throw new PlatformApplicationError("INVALID_OPERATION", "Game in progress");
    const registration = this.resolveGame(command.gameId);
    // Validate the selected game's configuration before mutating seats, readiness or game choice.
    const configuration = command.configuration === undefined ? registration.defaultConfiguration : cloneJsonObject(command.configuration);
    if (command.configuration !== undefined) {
      const error = registration.configurationError?.(configuration!);
      if (error) throw new PlatformApplicationError("INVALID_OPERATION", error);
    }
    if (command.configuration === undefined || room.selectedGame.gameId !== command.gameId) {
      room.selectGame(command.userId, registration.definition);
    }
    if (configuration) room.updatePreGameConfiguration(command.userId, cloneJsonObject(configuration));
    return this.changed(command.guildId, room, command.userId);
  }

  updatePreGameConfig(command: UpdatePreGameConfigCommand): RoomSnapshot<View> {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireHost(room, command.userId);
    if (room.activeGame) throw new PlatformApplicationError("INVALID_OPERATION", "Game in progress");
    const configuration = cloneJsonObject(command.configuration);
    const error = this.resolveGame(room.selectedGame.gameId).configurationError?.(configuration);
    if (error) throw new PlatformApplicationError("INVALID_OPERATION", error);

    room.updatePreGameConfiguration(command.userId, configuration);
    return this.changed(command.guildId, room, command.userId);
  }

  private resolveLobby(guildId: string): Lobby<View> {
    this.requireGuildId(guildId);

    const existing = this.lobbiesByGuildId.get(guildId);
    if (existing) return existing;

    const lobby = new Lobby<View>(guildId);
    this.lobbiesByGuildId.set(guildId, lobby);
    return lobby;
  }

  private requireGuildId(guildId: string): void {
    if (!guildId.trim()) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Guild ID is required");
    }
  }

  private requireLobbyWithRoom(guildId: string, roomId: string): Lobby<View> {
    const lobby = this.lobbiesByGuildId.get(guildId);
    if (!lobby?.findRoom(roomId)) {
      throw new PlatformApplicationError(
        "ROOM_NOT_FOUND",
        `Room ${roomId} does not exist in guild ${guildId}`,
      );
    }
    return lobby;
  }

  private requireRoom(guildId: string, roomId: string): Room<View> {
    const room = this.lobbiesByGuildId.get(guildId)?.findRoom(roomId);
    if (!room) {
      throw new PlatformApplicationError(
        "ROOM_NOT_FOUND",
        `Room ${roomId} does not exist in guild ${guildId}`,
      );
    }
    return room;
  }

  private requireMember(room: Room<View>, userId: string): RoomMember {
    const member = room.getMember(userId);
    if (!member) {
      throw new PlatformApplicationError(
        "NOT_ROOM_MEMBER",
        `User ${userId} is not a member of room ${room.roomId}`,
      );
    }
    return member;
  }

  private requireHost(room: Room<View>, userId: string): void {
    this.requireMember(room, userId);
    if (room.hostMemberId !== userId) {
      throw new PlatformApplicationError(
        "NOT_HOST",
        `User ${userId} is not the host of room ${room.roomId}`,
      );
    }
  }

  private resolveGame(gameId: string): GameRegistration<View> {
    const game = this.gamesById.get(gameId);
    if (!game) {
      throw new PlatformApplicationError(
        "INVALID_GAME",
        `Game definition ${gameId} is not registered`,
      );
    }
    return game;
  }

  private findMemberRoom(lobby: Lobby<View>, userId: string): Room<View> | undefined {
    return lobby.listRooms().find((room) => room.getMember(userId));
  }

}

function toMemberIdentity({ userId, displayName, avatarUrl }: CreateRoomCommand | JoinRoomCommand): HumanMemberIdentity {
  return { memberId: userId, displayName, ...(avatarUrl && { avatarUrl }) };
}
