import { formatAccountScore, type ScoreService } from "./scoreService";
import type { GameDefinition, Lobby, Room, RoomMember, RoomStatus } from "../domain";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | readonly JsonValue[];
export type JsonObject = Readonly<{ [key: string]: JsonValue }>;

export type GameDefinitionSnapshot = Readonly<{
  gameId: string;
  displayName: string;
  minHumanPlayers: number;
  maxPlayers: number;
}>;

export type RoomMemberSnapshot = Readonly<{
  userId: string;
  displayName: string;
  avatarUrl?: string;
  role: "SEATED_PLAYER" | "SPECTATOR";
  seatNumber: number | null;
  ready: boolean;
  disconnected?: boolean;
  permanentScore?: string;
}>;

export type RoomSeatSnapshot = Readonly<{
  seatNumber: number;
  userId: string | null;
}>;

export type RoomSnapshot<View = unknown> = Readonly<{
  spectatorSharing?: boolean;
  scorePublic?: boolean;
  roomId: string;
  name: string;
  status: RoomStatus;
  hostUserId: string | null;
  selectedGame: GameDefinitionSnapshot;
  preGameConfiguration: JsonObject;
  members: readonly RoomMemberSnapshot[];
  seats: readonly RoomSeatSnapshot[];
  spectators: readonly RoomMemberSnapshot[];
  readyUserIds: readonly string[];
  canStart: boolean;
  hasActiveGame: boolean;
  activeGameGameId: string | null;
  startsAt?: number | null;
  serverTime?: number;
  game?: View;
}>;

export type RoomSummarySnapshot = Readonly<{
  roomId: string;
  name: string;
  status: RoomStatus;
  hostUserId: string | null;
  selectedGame: GameDefinitionSnapshot;
  seatedHumanCount: number;
  occupiedSeatCount?: number;
  seatCapacity: number;
  spectatorCount: number;
  totalHumanMemberCount: number;
  canStart: boolean;
  hasActiveGame: boolean;
}>;

export type LobbySnapshot = Readonly<{
  guildId: string;
  rooms: readonly RoomSummarySnapshot[];
}>;

export function toRoomSnapshot<View>(room: Room<View>, viewerId?: string, sharing?: ReadonlySet<string>,
  scores?: Pick<ScoreService, "score" | "isPublic">): RoomSnapshot<View> {
  const isMember = !!viewerId && !!room.getMember(viewerId);
  const waiting = isMember && room.status === "WAITING" && room.activeGame === null;
  function project(member: RoomMember): RoomMemberSnapshot {
    const visible = waiting && scores && (member.memberId === viewerId || scores.isPublic(member.memberId));
    return { ...toMemberSnapshot(room, member), ...(visible && { permanentScore: formatAccountScore(scores.score(member.memberId)) }) };
  }
  const members = [...room.members]
    .sort((a, b) => a.joinedOrder - b.joinedOrder)
    .map(project);
  const spectators = [...room.spectators]
    .sort((a, b) => a.joinedOrder - b.joinedOrder)
    .map(project);

  return {
    roomId: room.roomId,
    name: room.name,
    status: room.status,
    hostUserId: room.hostMemberId,
    selectedGame: toGameDefinitionSnapshot(room.selectedGame),
    preGameConfiguration: cloneJsonObject(room.preGameConfiguration),
    members,
    seats: [...room.seats]
      .sort((a, b) => a.seatNumber - b.seatNumber)
      .map((seat) => ({ seatNumber: seat.seatNumber, userId: seat.memberId })),
    spectators,
    readyUserIds: members.filter((member) => member.ready).map((member) => member.userId),
    canStart: room.canStart(),
    hasActiveGame: room.activeGame !== null,
    activeGameGameId: room.activeGame?.gameId ?? null,
    startsAt: room.startsAt,
    serverTime: Date.now(),
    ...(viewerId && isMember && {
      spectatorSharing: sharing?.has(viewerId) ?? false,
      ...(scores && { scorePublic: scores.isPublic(viewerId) }),
      ...(room.activeGame && { game: room.activeGame.snapshot(viewerId, sharing) }),
    }),
  };
}

export function toLobbySnapshot(lobby: Lobby): LobbySnapshot {
  return {
    guildId: lobby.guildId,
    rooms: lobby.listRooms().map(toRoomSummarySnapshot),
  };
}

export function cloneJsonObject(value: Readonly<Record<string, unknown>>): JsonObject {
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, cloneJsonValue(entry)]),
  );
}

function toRoomSummarySnapshot(room: Room): RoomSummarySnapshot {
  return {
    roomId: room.roomId,
    name: room.name,
    status: room.status,
    hostUserId: room.hostMemberId,
    selectedGame: toGameDefinitionSnapshot(room.selectedGame),
    seatedHumanCount: room.seatedMembers.length,
    ...(room.selectedGame.allowMultipleSeats && { occupiedSeatCount: room.seats.filter(seat => seat.memberId !== null).length }),
    seatCapacity: room.seats.length,
    spectatorCount: room.spectators.length,
    totalHumanMemberCount: room.members.length,
    canStart: room.canStart(),
    hasActiveGame: room.activeGame !== null,
  };
}

function toGameDefinitionSnapshot(game: GameDefinition): GameDefinitionSnapshot {
  return {
    gameId: game.gameId,
    displayName: game.displayName,
    minHumanPlayers: game.minHumanPlayers,
    maxPlayers: game.maxPlayers,
  };
}

function toMemberSnapshot(room: Room, member: RoomMember): RoomMemberSnapshot {
  return {
    userId: member.memberId,
    displayName: member.displayName,
    ...(member.avatarUrl && { avatarUrl: member.avatarUrl }),
    role: member.role,
    seatNumber: member.seatNumber,
    ready: room.isReady(member.memberId),
    disconnected: room.isDisconnected(member.memberId),
  };
}

function cloneJsonValue(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(cloneJsonValue);

  if (typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype === Object.prototype || prototype === null) {
      return cloneJsonObject(value as Readonly<Record<string, unknown>>);
    }
  }

  throw new Error("Pre-game configuration must contain only JSON-safe values");
}
