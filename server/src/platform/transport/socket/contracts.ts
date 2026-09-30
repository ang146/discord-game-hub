import type {
  JsonObject,
  LeaveRoomResult,
  LobbySnapshot,
  PlatformApplicationErrorCode,
  RoomSnapshot,
} from "../../application";

export const V2_SOCKET_EVENTS = Object.freeze({
  LIST_ROOMS: "v2:lobby:list",
  CREATE_ROOM: "v2:room:create",
  GET_ROOM: "v2:room:get",
  JOIN_ROOM: "v2:room:join",
  LEAVE_ROOM: "v2:room:leave",
  TAKE_SEAT: "v2:room:take-seat",
  BECOME_SPECTATOR: "v2:room:spectate",
  SET_READY: "v2:room:set-ready",
  TRANSFER_HOST: "v2:room:transfer-host",
  CHANGE_SELECTED_GAME: "v2:room:change-game",
  UPDATE_PRE_GAME_CONFIG: "v2:room:update-config",
} as const);

export type V2SocketEventName =
  (typeof V2_SOCKET_EVENTS)[keyof typeof V2_SOCKET_EVENTS];

export type ListRoomsRequest = Readonly<Record<string, never>>;

export type CreateRoomRequest = Readonly<{
  roomId: string;
  roomName: string;
  gameId?: string;
}>;

export type RoomRequest = Readonly<{
  roomId: string;
}>;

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
  [V2_SOCKET_EVENTS.LIST_ROOMS]: LobbySnapshot;
  [V2_SOCKET_EVENTS.CREATE_ROOM]: RoomSnapshot;
  [V2_SOCKET_EVENTS.GET_ROOM]: RoomSnapshot;
  [V2_SOCKET_EVENTS.JOIN_ROOM]: RoomSnapshot;
  [V2_SOCKET_EVENTS.LEAVE_ROOM]: LeaveRoomResult;
  [V2_SOCKET_EVENTS.TAKE_SEAT]: RoomSnapshot;
  [V2_SOCKET_EVENTS.BECOME_SPECTATOR]: RoomSnapshot;
  [V2_SOCKET_EVENTS.SET_READY]: RoomSnapshot;
  [V2_SOCKET_EVENTS.TRANSFER_HOST]: RoomSnapshot;
  [V2_SOCKET_EVENTS.CHANGE_SELECTED_GAME]: RoomSnapshot;
  [V2_SOCKET_EVENTS.UPDATE_PRE_GAME_CONFIG]: RoomSnapshot;
}>;
