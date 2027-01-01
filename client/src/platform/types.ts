import type { BigTwoSnapshot } from "../../../shared/games/big-two/v2BigTwo";
export type V2RoomStatus = "WAITING" | "IN_PLAY";

export type V2GameDefinitionSnapshot = Readonly<{
  gameId: string;
  displayName: string;
  minHumanPlayers: number;
  maxPlayers: number;
  defaultConfiguration?: Readonly<Record<string, V2JsonValue>>;
}>;

export type V2RoomMemberSnapshot = Readonly<{
  userId: string;
  displayName: string;
  avatarUrl?: string;
  role: "SEATED_PLAYER" | "SPECTATOR";
  seatNumber: number | null;
  ready: boolean;
  disconnected?: boolean;
  permanentScore?: string;
}>;

export type V2RoomSeatSnapshot = Readonly<{
  seatNumber: number;
  userId: string | null;
}>;

export type V2RoomSnapshot<View = BigTwoSnapshot> = Readonly<{
  spectatorSharing?: boolean;
  scorePublic?: boolean;
  roomId: string;
  name: string;
  status: V2RoomStatus;
  hostUserId: string | null;
  selectedGame: V2GameDefinitionSnapshot;
  preGameConfiguration: Readonly<Record<string, unknown>>;
  members: readonly V2RoomMemberSnapshot[];
  seats: readonly V2RoomSeatSnapshot[];
  spectators: readonly V2RoomMemberSnapshot[];
  readyUserIds: readonly string[];
  canStart: boolean;
  hasActiveGame: boolean;
  activeGameGameId: string | null;
  startsAt?: number | null;
  serverTime?: number;
  game?: View;
}>;

export type V2RoomSummarySnapshot = Readonly<{
  roomId: string;
  name: string;
  status: V2RoomStatus;
  hostUserId: string | null;
  selectedGame: V2GameDefinitionSnapshot;
  seatedHumanCount: number;
  occupiedSeatCount?: number;
  seatCapacity: number;
  spectatorCount: number;
  totalHumanMemberCount: number;
  canStart: boolean;
  hasActiveGame: boolean;
}>;

export type V2LobbySnapshot = Readonly<{
  guildId: string;
  rooms: readonly V2RoomSummarySnapshot[];
}>;

export type V2LeaveRoomResult<View = BigTwoSnapshot> = Readonly<{
  roomRemoved: boolean;
  room: V2RoomSnapshot<View> | null;
}>;

export type V2TransportErrorCode =
  | "ROOM_NOT_FOUND"
  | "ROOM_ALREADY_EXISTS"
  | "ALREADY_IN_ROOM"
  | "NOT_ROOM_MEMBER"
  | "NOT_HOST"
  | "SEAT_UNAVAILABLE"
  | "INVALID_GAME"
  | "INVALID_OPERATION"
  | "INVALID_REQUEST"
  | "AUTHENTICATION_REQUIRED"
  | "INTERNAL_ERROR"
  | "SOCKET_UNAVAILABLE"
  | "REQUEST_TIMEOUT";

export type V2TransportResponse<T> =
  | Readonly<{ ok: true; data: T }>
  | Readonly<{
      ok: false;
      error: Readonly<{ code: V2TransportErrorCode; message: string }>;
    }>;

export type V2CreateRoomRequest = Readonly<{
  roomId: string;
  roomName: string;
  gameId?: string;
  configuration?: Readonly<Record<string, V2JsonValue>>;
}>;

export type V2JoinPreference = "AUTO_SEAT" | "SPECTATE";

export type V2JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly V2JsonValue[]
  | Readonly<{ [key: string]: V2JsonValue }>;
