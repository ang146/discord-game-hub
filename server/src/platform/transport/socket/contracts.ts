import { MAHJONG_ACTION } from "../../../../../shared/games/mahjong/v2Mahjong";
import type {
  JsonObject,
  LeaveRoomResult as PlatformLeaveResult,
  LobbySnapshot,
  PlatformApplicationErrorCode,
  RoomSnapshot as PlatformRoomSnapshot,
} from "../../application";
import { V2_SOCKET_EVENTS } from "../../../../../shared/platform/v2SocketEvents";
import type { V2GameView } from "../../../../../shared/platform/v2GameView";
import { BLACKJACK_ACTION } from "../../../../../shared/games/blackjack/types";

type RoomSnapshot = PlatformRoomSnapshot<V2GameView>;
type LeaveRoomResult = PlatformLeaveResult<V2GameView>;

export { V2_SOCKET_EVENTS };
export type { V2SocketEventName } from "../../../../../shared/platform/v2SocketEvents";

export type ListRoomsRequest = Readonly<Record<string, never>>;

export type CreateRoomRequest = Readonly<{
  roomId: string;
  roomName: string;
  gameId?: string;
  configuration?: JsonObject;
}>;

export type RoomRequest = Readonly<{
  roomId: string;
}>;

export type TakeSeatRequest = RoomRequest & Readonly<{ seatNumber?: number }>;
export type LeaveSeatRequest = RoomRequest & Readonly<{ seatNumber: number }>;

export type JoinRoomRequest = RoomRequest &
  Readonly<{
    preference: "AUTO_SEAT" | "SPECTATE";
  }>;

export type SetReadyRequest = RoomRequest &
  Readonly<{
    ready: boolean;
  }>;

export type TransferHostRequest = RoomRequest &
  Readonly<{
    newHostUserId: string;
  }>;

export type ChangeSelectedGameRequest = RoomRequest &
  Readonly<{
    gameId: string;
    configuration?: JsonObject;
  }>;

export type UpdatePreGameConfigRequest = RoomRequest &
  Readonly<{
    configuration: JsonObject;
  }>;

export type V2TransportErrorCode =
  | PlatformApplicationErrorCode
  | "INVALID_REQUEST"
  | "AUTHENTICATION_REQUIRED"
  | "INTERNAL_ERROR";

export type TransportSuccess<T> = Readonly<{
  ok: true;
  data: T;
}>;

export type TransportFailure = Readonly<{
  ok: false;
  error: Readonly<{
    code: V2TransportErrorCode;
    message: string;
  }>;
}>;

export type TransportResponse<T> = TransportSuccess<T> | TransportFailure;

export type V2EventResponseData = Readonly<{
  [V2_SOCKET_EVENTS.SYNC]: { lobby: LobbySnapshot; room: RoomSnapshot | null; accountScore?: { score: string; canReset: boolean; scorePublic: boolean } };
  [BLACKJACK_ACTION]: RoomSnapshot;
  [MAHJONG_ACTION]: RoomSnapshot;
  [V2_SOCKET_EVENTS.BIG_TWO]: RoomSnapshot;
  [V2_SOCKET_EVENTS.LIST_ROOMS]: LobbySnapshot;
  [V2_SOCKET_EVENTS.CREATE_ROOM]: RoomSnapshot;
  [V2_SOCKET_EVENTS.GET_ROOM]: RoomSnapshot;
  [V2_SOCKET_EVENTS.JOIN_ROOM]: RoomSnapshot;
  [V2_SOCKET_EVENTS.LEAVE_ROOM]: LeaveRoomResult;
  [V2_SOCKET_EVENTS.TAKE_SEAT]: RoomSnapshot;
  [V2_SOCKET_EVENTS.LEAVE_SEAT]: RoomSnapshot;
  [V2_SOCKET_EVENTS.BECOME_SPECTATOR]: RoomSnapshot;
  [V2_SOCKET_EVENTS.SET_READY]: RoomSnapshot;
  [V2_SOCKET_EVENTS.SET_SPECTATOR_SHARING]: RoomSnapshot;
  [V2_SOCKET_EVENTS.RESET_SPECTATOR_SHARING]: { reset: true };
  [V2_SOCKET_EVENTS.GET_SCORE]: { score: string; canReset: boolean; scorePublic: boolean };
  [V2_SOCKET_EVENTS.SET_SCORE_VISIBILITY]: { scorePublic: boolean };
  [V2_SOCKET_EVENTS.RESET_SCORE]: { score: string; canReset: boolean; scorePublic: boolean };
  [V2_SOCKET_EVENTS.TRANSFER_HOST]: RoomSnapshot;
  [V2_SOCKET_EVENTS.CHANGE_SELECTED_GAME]: RoomSnapshot;
  [V2_SOCKET_EVENTS.UPDATE_PRE_GAME_CONFIG]: RoomSnapshot;
}>;
