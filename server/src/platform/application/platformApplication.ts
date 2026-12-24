import { BigTwoGame } from "../bigTwoGame";
import { BOT_LEVELS, type BigTwoRequest } from "../../../../shared/v2BigTwo";
import {
  assertValidGameDefinition,
  BIG_TWO_GAME_DEFINITION,
  Lobby,
  type GameDefinition,
  type HumanMemberIdentity,
  type JoinPreference,
  type Room,
  type RoomMember,
} from "../domain";
import { PlatformApplicationError } from "./errors";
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
  Readonly<{ gameId: string }>;

export type UpdatePreGameConfigCommand = RoomMemberCommand &
  Readonly<{ configuration: JsonObject }>;

export type LeaveRoomResult = Readonly<{
  roomRemoved: boolean;
  room: RoomSnapshot | null;
}>;

export class PlatformApplication {
  private readonly lobbiesByGuildId = new Map<string, Lobby>();
  private readonly gamesById = new Map<string, GameDefinition>();

  private readonly timers = new Map<Room, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<(guildId: string) => void>();

  subscribe(listener: (guildId: string) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    for (const room of this.timers.keys()) {
      if (room.activeGame instanceof BigTwoGame) room.activeGame.cancelSearch();
    }
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.listeners.clear();
  }

  sync({ guildId, userId }: { guildId: string; userId: string }) {
    const lobby = this.lobbiesByGuildId.get(guildId);
    const room = lobby && this.findMemberRoom(lobby, userId);
    return { lobby: this.listRooms({ guildId }), room: room ? toRoomSnapshot(room, userId) : null };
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

  bigTwo(command: RoomMemberCommand & BigTwoRequest): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireMember(room, command.userId);
    if (!(room.activeGame instanceof BigTwoGame) || !room.activeGame.act(command.userId, command)) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Illegal or stale game action");
    }
    return this.changed(command.guildId, room, command.userId);
  }

  // One wake-up per Room. Only Room and Runtime decide which deadline applies.
  private changed(guildId: string, room: Room, viewerId?: string): RoomSnapshot {
    clearTimeout(this.timers.get(room));
    this.timers.delete(room);
    if (room.activeGame && !room.seatedMembers.length) {
      if (room.activeGame instanceof BigTwoGame) room.activeGame.cancelSearch();
      room.endGame();
    }
    room.updateCountdown(Date.now(), room.selectedGame.gameId === BIG_TWO_GAME_DEFINITION.gameId);
    const deadline = room.activeGame instanceof BigTwoGame ? room.activeGame.deadline : room.startsAt;
    if (deadline !== null && !room.isEmpty) {
      const timer = setTimeout(() => {
        if (this.timers.get(room) !== timer) return;
        if (room.activeGame instanceof BigTwoGame) {
          room.activeGame.advance();
        } else if (room.startsAt !== null && Date.now() >= room.startsAt && room.canStart()) {
          const botLevel = BOT_LEVELS.find(level => level === room.preGameConfiguration.botLevel) ?? "easy";
          room.activateGame(new BigTwoGame(room, { botLevel }));
        }
        this.changed(guildId, room);
      }, Math.max(0, deadline - Date.now()));
      timer.unref();
      this.timers.set(room, timer);
    }
    for (const listener of this.listeners) listener(guildId);
    return toRoomSnapshot(room, viewerId);
  }

  constructor(
    gameDefinitions: readonly GameDefinition[] = [BIG_TWO_GAME_DEFINITION],
    private readonly defaultGameId: string = BIG_TWO_GAME_DEFINITION.gameId,
  ) {
    for (const game of gameDefinitions) {
      assertValidGameDefinition(game);
      if (this.gamesById.has(game.gameId)) {
        throw new Error(`Duplicate game definition: ${game.gameId}`);
      }
      this.gamesById.set(game.gameId, game);
    }
    if (!this.gamesById.has(defaultGameId)) {
      throw new Error(`Default game definition is missing: ${defaultGameId}`);
    }
  }

  createRoom(command: CreateRoomCommand): RoomSnapshot {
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

    const selectedGame = this.resolveGame(command.gameId ?? this.defaultGameId);
    const room = lobby.createRoom({
      roomId: command.roomId,
      name: command.roomName,
      creator: toMemberIdentity(command),
      selectedGame,
    });
    return this.changed(command.guildId, room, command.userId);
  }

  listRooms(command: Readonly<{ guildId: string }>): LobbySnapshot {
    this.requireGuildId(command.guildId);

    const lobby = this.lobbiesByGuildId.get(command.guildId);
    return lobby === undefined
      ? { guildId: command.guildId, rooms: [] }
      : toLobbySnapshot(lobby);
  }

  getRoom(command: Readonly<{ guildId: string; roomId: string; userId?: string }>): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    if (command.userId !== undefined) this.requireMember(room, command.userId);
    return toRoomSnapshot(room, command.userId);
  }

  joinRoom(command: JoinRoomCommand): RoomSnapshot {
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

  leaveRoom(command: RoomMemberCommand): LeaveRoomResult {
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

  takeSeat(command: RoomMemberCommand & Readonly<{ seatNumber?: number }>): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    const member = this.requireMember(room, command.userId);
    const { seatNumber } = command;
    if (room.activeGame && (seatNumber !== undefined || !room.activeGame.intermission)) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Seats are locked during play");
    }
    if (member.role === "SEATED_PLAYER") {
      throw new PlatformApplicationError("INVALID_OPERATION", "User is already seated");
    }
    if (!room.seats.some(seat =>
      seat.memberId === null && (seatNumber === undefined || seat.seatNumber === seatNumber)
    )) {
      throw new PlatformApplicationError("SEAT_UNAVAILABLE", "Requested seat is unavailable");
    }

    room.takeAvailableSeat(command.userId, seatNumber);
    return this.changed(command.guildId, room, command.userId);
  }

  becomeSpectator(command: RoomMemberCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    const member = this.requireMember(room, command.userId);
    if (room.activeGame && !room.activeGame.intermission) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Seats are locked during play");
    }
    if (member.role === "SPECTATOR") {
      throw new PlatformApplicationError("INVALID_OPERATION", "User is already a spectator");
    }

    room.moveToSpectator(command.userId);
    return this.changed(command.guildId, room, command.userId);
  }

  setReady(command: SetReadyCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    if (this.requireMember(room, command.userId).role !== "SEATED_PLAYER" || room.activeGame) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Only seated players may ready before start");
    }
    room.setReady(command.userId, command.ready);
    return this.changed(command.guildId, room, command.userId);
  }

  transferHost(command: TransferHostCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireHost(room, command.userId);
    this.requireMember(room, command.newHostUserId);

    room.transferHost(command.userId, command.newHostUserId);
    return this.changed(command.guildId, room, command.userId);
  }

  changeSelectedGame(command: ChangeSelectedGameCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireHost(room, command.userId);
    if (room.activeGame) throw new PlatformApplicationError("INVALID_OPERATION", "Game in progress");
    const game = this.resolveGame(command.gameId);

    room.selectGame(command.userId, game);
    return this.changed(command.guildId, room, command.userId);
  }

  updatePreGameConfig(command: UpdatePreGameConfigCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireHost(room, command.userId);
    if (room.activeGame) throw new PlatformApplicationError("INVALID_OPERATION", "Game in progress");
    const configuration = cloneJsonObject(command.configuration);
    if (room.selectedGame.gameId === "big-two" &&
        (configuration.botsEnabled !== undefined ||
         (configuration.botLevel !== undefined && !BOT_LEVELS.some(level => level === configuration.botLevel)))) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Invalid bot setting");
    }

    room.updatePreGameConfiguration(command.userId, configuration);
    return this.changed(command.guildId, room, command.userId);
  }

  private resolveLobby(guildId: string): Lobby {
    this.requireGuildId(guildId);

    const existing = this.lobbiesByGuildId.get(guildId);
    if (existing) return existing;

    const lobby = new Lobby(guildId);
    this.lobbiesByGuildId.set(guildId, lobby);
    return lobby;
  }

  private requireGuildId(guildId: string): void {
    if (!guildId.trim()) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Guild ID is required");
    }
  }

  private requireLobbyWithRoom(guildId: string, roomId: string): Lobby {
    const lobby = this.lobbiesByGuildId.get(guildId);
    if (!lobby?.findRoom(roomId)) {
      throw new PlatformApplicationError(
        "ROOM_NOT_FOUND",
        `Room ${roomId} does not exist in guild ${guildId}`,
      );
    }
    return lobby;
  }

  private requireRoom(guildId: string, roomId: string): Room {
    const room = this.lobbiesByGuildId.get(guildId)?.findRoom(roomId);
    if (!room) {
      throw new PlatformApplicationError(
        "ROOM_NOT_FOUND",
        `Room ${roomId} does not exist in guild ${guildId}`,
      );
    }
    return room;
  }

  private requireMember(room: Room, userId: string): RoomMember {
    const member = room.getMember(userId);
    if (!member) {
      throw new PlatformApplicationError(
        "NOT_ROOM_MEMBER",
        `User ${userId} is not a member of room ${room.roomId}`,
      );
    }
    return member;
  }

  private requireHost(room: Room, userId: string): void {
    this.requireMember(room, userId);
    if (room.hostMemberId !== userId) {
      throw new PlatformApplicationError(
        "NOT_HOST",
        `User ${userId} is not the host of room ${room.roomId}`,
      );
    }
  }

  private resolveGame(gameId: string): GameDefinition {
    const game = this.gamesById.get(gameId);
    if (!game) {
      throw new PlatformApplicationError(
        "INVALID_GAME",
        `Game definition ${gameId} is not registered`,
      );
    }
    return game;
  }

  private findMemberRoom(lobby: Lobby, userId: string): Room | undefined {
    return lobby.listRooms().find((room) => room.getMember(userId));
  }

}

function toMemberIdentity({ userId, displayName, avatarUrl }: CreateRoomCommand | JoinRoomCommand): HumanMemberIdentity {
  return { memberId: userId, displayName, ...(avatarUrl && { avatarUrl }) };
}
