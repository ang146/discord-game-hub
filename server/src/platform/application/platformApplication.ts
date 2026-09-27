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
  gameId?: string;
}>;

export type JoinRoomCommand = Readonly<{
  guildId: string;
  roomId: string;
  userId: string;
  displayName: string;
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
    const room = this.runDomainOperation(() =>
      lobby.createRoom({
        roomId: command.roomId,
        name: command.roomName,
        creator: toMemberIdentity(command.userId, command.displayName),
        selectedGame,
      }),
    );
    return toRoomSnapshot(room);
  }

  listRooms(command: Readonly<{ guildId: string }>): LobbySnapshot {
    return toLobbySnapshot(this.resolveLobby(command.guildId));
  }

  getRoom(command: Readonly<{ guildId: string; roomId: string }>): RoomSnapshot {
    return toRoomSnapshot(this.requireRoom(command.guildId, command.roomId));
  }

  joinRoom(command: JoinRoomCommand): RoomSnapshot {
    const lobby = this.requireLobbyWithRoom(command.guildId, command.roomId);
    if (this.findMemberRoom(lobby, command.userId)) {
      throw new PlatformApplicationError(
        "ALREADY_IN_ROOM",
        `User ${command.userId} already belongs to a room in guild ${command.guildId}`,
      );
    }

    this.runDomainOperation(() =>
      lobby.joinRoom(
        command.roomId,
        toMemberIdentity(command.userId, command.displayName),
        command.preference,
      ),
    );
    return toRoomSnapshot(this.requireRoom(command.guildId, command.roomId));
  }

  leaveRoom(command: RoomMemberCommand): LeaveRoomResult {
    const lobby = this.requireLobbyWithRoom(command.guildId, command.roomId);
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireMember(room, command.userId);

    this.runDomainOperation(() => room.leave(command.userId));
    if (room.isEmpty) {
      this.runDomainOperation(() => lobby.removeEmptyRoom(command.roomId));
      return { roomRemoved: true, room: null };
    }
    return { roomRemoved: false, room: toRoomSnapshot(room) };
  }

  takeSeat(command: RoomMemberCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    const member = this.requireMember(room, command.userId);
    if (member.role === "SEATED_PLAYER") {
      throw new PlatformApplicationError("INVALID_OPERATION", "User is already seated");
    }
    if (!room.seats.some((seat) => seat.memberId === null)) {
      throw new PlatformApplicationError("SEAT_UNAVAILABLE", "Room has no available seat");
    }

    this.runDomainOperation(() => room.takeAvailableSeat(command.userId));
    return toRoomSnapshot(room);
  }

  becomeSpectator(command: RoomMemberCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    const member = this.requireMember(room, command.userId);
    if (member.role === "SPECTATOR") {
      throw new PlatformApplicationError("INVALID_OPERATION", "User is already a spectator");
    }

    this.runDomainOperation(() => room.moveToSpectator(command.userId));
    return toRoomSnapshot(room);
  }

  setReady(command: SetReadyCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireMember(room, command.userId);
    this.runDomainOperation(() => room.setReady(command.userId, command.ready));
    return toRoomSnapshot(room);
  }

  transferHost(command: TransferHostCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireHost(room, command.userId);
    this.requireMember(room, command.newHostUserId);

    this.runDomainOperation(() =>
      room.transferHost(command.userId, command.newHostUserId),
    );
    return toRoomSnapshot(room);
  }

  changeSelectedGame(command: ChangeSelectedGameCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireHost(room, command.userId);
    const game = this.resolveGame(command.gameId);

    this.runDomainOperation(() => room.selectGame(command.userId, game));
    return toRoomSnapshot(room);
  }

  updatePreGameConfig(command: UpdatePreGameConfigCommand): RoomSnapshot {
    const room = this.requireRoom(command.guildId, command.roomId);
    this.requireHost(room, command.userId);
    const configuration = this.runDomainOperation(() =>
      cloneJsonObject(command.configuration),
    );

    this.runDomainOperation(() =>
      room.updatePreGameConfiguration(command.userId, configuration),
    );
    return toRoomSnapshot(room);
  }

  private resolveLobby(guildId: string): Lobby {
    if (!guildId.trim()) {
      throw new PlatformApplicationError("INVALID_OPERATION", "Guild ID is required");
    }

    const existing = this.lobbiesByGuildId.get(guildId);
    if (existing) return existing;

    const lobby = new Lobby(guildId);
    this.lobbiesByGuildId.set(guildId, lobby);
    return lobby;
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

  private runDomainOperation<T>(operation: () => T): T {
    try {
      return operation();
    } catch (error) {
      if (error instanceof PlatformApplicationError) throw error;
      throw new PlatformApplicationError(
        "INVALID_OPERATION",
        error instanceof Error ? error.message : "Domain operation failed",
      );
    }
  }
}

function toMemberIdentity(userId: string, displayName: string): HumanMemberIdentity {
  return { memberId: userId, displayName };
}
