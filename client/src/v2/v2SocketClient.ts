import type { BigTwoRequest } from "../../../shared/v2BigTwo";
import type {
  V2CreateRoomRequest,
  V2JoinPreference,
  V2JsonValue,
  V2LeaveRoomResult,
  V2LobbySnapshot,
  V2RoomSnapshot,
  V2TransportErrorCode,
  V2TransportResponse,
} from "./types";
import { V2_SOCKET_EVENTS, V2_SNAPSHOT_EVENT } from "../../../shared/v2SocketEvents";

export { V2_SOCKET_EVENTS as V2_CLIENT_EVENTS };

export type V2Snapshot = { lobby: V2LobbySnapshot; room: V2RoomSnapshot | null };

export interface V2SocketLike {
  on(event: typeof V2_SNAPSHOT_EVENT, listener: (snapshot: V2Snapshot) => void): unknown;
  off(event: typeof V2_SNAPSHOT_EVENT, listener: (snapshot: V2Snapshot) => void): unknown;
  readonly connected: boolean;
  on(event: "connect" | "disconnect", listener: () => void): unknown;
  off(event: "connect" | "disconnect", listener: () => void): unknown;
  readonly io: Readonly<{
    on(event: "reconnect_failed", listener: () => void): unknown;
    off(event: "reconnect_failed", listener: () => void): unknown;
  }>;
  connect(): unknown;
  emit(
    event: string,
    payload: unknown,
    acknowledge: (response: unknown) => void,
  ): unknown;
}

export type V2ConnectionState = "CONNECTING" | "READY" | "DISCONNECTED";

export class V2ClientError extends Error {
  readonly code: V2TransportErrorCode;

  constructor(
    code: V2TransportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "V2ClientError";
    this.code = code;
  }
}

export interface V2SocketClient {
  getConnectionState(): V2ConnectionState;
  subscribeConnectionState(
    listener: (state: V2ConnectionState) => void,
  ): () => void;
  retryConnection(): void;
  subscribe(listener: (snapshot: V2Snapshot) => void): () => void;
  sync(): Promise<V2Snapshot>;
  bigTwo(payload: BigTwoRequest): Promise<V2RoomSnapshot>;
  listRooms(): Promise<V2LobbySnapshot>;
  getRoom(roomId: string): Promise<V2RoomSnapshot>;
  createRoom(request: V2CreateRoomRequest): Promise<V2RoomSnapshot>;
  joinRoom(roomId: string, preference: V2JoinPreference): Promise<V2RoomSnapshot>;
  leaveRoom(roomId: string): Promise<V2LeaveRoomResult>;
  takeSeat(roomId: string, seatNumber?: number): Promise<V2RoomSnapshot>;
  becomeSpectator(roomId: string): Promise<V2RoomSnapshot>;
  setReady(roomId: string, ready: boolean): Promise<V2RoomSnapshot>;
  setSpectatorSharing(roomId: string, enabled: boolean): Promise<V2RoomSnapshot>;
  transferHost(roomId: string, newHostUserId: string): Promise<V2RoomSnapshot>;
  changeSelectedGame(roomId: string, gameId: string): Promise<V2RoomSnapshot>;
  updatePreGameConfig(
    roomId: string,
    configuration: Readonly<Record<string, V2JsonValue>>,
  ): Promise<V2RoomSnapshot>;
}

const ACK_TIMEOUT_MS = 10_000;
const TRANSPORT_ERROR_CODES = new Set<V2TransportErrorCode>([
  "ROOM_NOT_FOUND",
  "ROOM_ALREADY_EXISTS",
  "ALREADY_IN_ROOM",
  "NOT_ROOM_MEMBER",
  "NOT_HOST",
  "SEAT_UNAVAILABLE",
  "INVALID_GAME",
  "INVALID_OPERATION",
  "INVALID_REQUEST",
  "AUTHENTICATION_REQUIRED",
  "INTERNAL_ERROR",
]);

export function createV2SocketClient(
  socket: V2SocketLike,
): V2SocketClient {
  let connectionState: V2ConnectionState = socket.connected ? "READY" : "CONNECTING";
  let hasConnected = socket.connected;
  let isListening = false;
  const connectionListeners = new Set<(state: V2ConnectionState) => void>();

  const publishConnectionState = (nextState: V2ConnectionState) => {
    if (connectionState === nextState) return;
    connectionState = nextState;
    for (const listener of connectionListeners) listener(connectionState);
  };
  const onConnect = () => {
    hasConnected = true;
    publishConnectionState("READY");
  };
  const onDisconnect = () => {
    publishConnectionState(hasConnected ? "DISCONNECTED" : "CONNECTING");
  };
  const onReconnectFailed = () => publishConnectionState("DISCONNECTED");

  const attachConnectionListeners = () => {
    if (isListening) return;
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.io.on("reconnect_failed", onReconnectFailed);
    isListening = true;
  };
  const detachConnectionListeners = () => {
    if (!isListening) return;
    socket.off("connect", onConnect);
    socket.off("disconnect", onDisconnect);
    socket.io.off("reconnect_failed", onReconnectFailed);
    isListening = false;
  };

  return {
    getConnectionState: () => {
      if (socket.connected) {
        hasConnected = true;
        connectionState = "READY";
      } else if (connectionState === "READY") {
        connectionState = "DISCONNECTED";
      }
      return connectionState;
    },
    subscribeConnectionState: (listener) => {
      attachConnectionListeners();
      if (socket.connected) {
        hasConnected = true;
        publishConnectionState("READY");
      } else if (connectionState === "READY") {
        publishConnectionState("DISCONNECTED");
      }
      connectionListeners.add(listener);
      listener(connectionState);
      return () => {
        connectionListeners.delete(listener);
        if (connectionListeners.size === 0) detachConnectionListeners();
      };
    },
    retryConnection: () => {
      if (socket.connected) return;
      publishConnectionState("CONNECTING");
      socket.connect();
    },
    subscribe: listener => {
      socket.on(V2_SNAPSHOT_EVENT, listener);
      return () => socket.off(V2_SNAPSHOT_EVENT, listener);
    },
    sync: () => request(socket, V2_SOCKET_EVENTS.SYNC, {}, "Could not sync Room"),
    bigTwo: payload => request(socket, V2_SOCKET_EVENTS.BIG_TWO, payload, "Could not play"),
    listRooms: () => request(socket, V2_SOCKET_EVENTS.LIST_ROOMS, {}, "Could not load Rooms"),
    getRoom: (roomId) =>
      request(socket, V2_SOCKET_EVENTS.GET_ROOM, { roomId }, "Could not load Room"),
    createRoom: (payload) =>
      request(socket, V2_SOCKET_EVENTS.CREATE_ROOM, payload, "Could not create Room"),
    joinRoom: (roomId, preference) =>
      request(
        socket,
        V2_SOCKET_EVENTS.JOIN_ROOM,
        { roomId, preference },
        "Could not join Room",
      ),
    leaveRoom: (roomId) =>
      request(socket, V2_SOCKET_EVENTS.LEAVE_ROOM, { roomId }, "Could not leave Room"),
    takeSeat: (roomId, seatNumber) =>
      request(socket, V2_SOCKET_EVENTS.TAKE_SEAT,
        seatNumber === undefined ? { roomId } : { roomId, seatNumber }, "Could not take a seat"),
    becomeSpectator: (roomId) =>
      request(
        socket,
        V2_SOCKET_EVENTS.BECOME_SPECTATOR,
        { roomId },
        "Could not become a spectator",
      ),
    setReady: (roomId, ready) =>
      request(
        socket,
        V2_SOCKET_EVENTS.SET_READY,
        { roomId, ready },
        "Could not update ready state",
      ),
    setSpectatorSharing: (roomId, enabled) =>
      request(socket, V2_SOCKET_EVENTS.SET_SPECTATOR_SHARING, { roomId, enabled },
        "Could not change spectator sharing"),
    transferHost: (roomId, newHostUserId) =>
      request(
        socket,
        V2_SOCKET_EVENTS.TRANSFER_HOST,
        { roomId, newHostUserId },
        "Could not transfer host",
      ),
    changeSelectedGame: (roomId, gameId) =>
      request(
        socket,
        V2_SOCKET_EVENTS.CHANGE_SELECTED_GAME,
        { roomId, gameId },
        "Could not change game",
      ),
    updatePreGameConfig: (roomId, configuration) =>
      request(
        socket,
        V2_SOCKET_EVENTS.UPDATE_PRE_GAME_CONFIG,
        { roomId, configuration },
        "Could not update Room settings",
      ),
  };
}

function request<T>(
  socket: V2SocketLike,
  event: string,
  payload: unknown,
  fallbackMessage: string,
): Promise<T> {
  if (!socket.connected) {
    return Promise.reject(
      new V2ClientError("SOCKET_UNAVAILABLE", "Not connected to the server"),
    );
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new V2ClientError("REQUEST_TIMEOUT", "The server did not respond in time"));
    }, ACK_TIMEOUT_MS);

    socket.emit(event, payload, (rawResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);

      if (!isTransportResponse<T>(rawResponse)) {
        reject(new V2ClientError("INTERNAL_ERROR", fallbackMessage));
        return;
      }
      if (!rawResponse.ok) {
        reject(new V2ClientError(rawResponse.error.code, rawResponse.error.message));
        return;
      }
      resolve(rawResponse.data);
    });
  });
}

function isTransportResponse<T>(value: unknown): value is V2TransportResponse<T> {
  if (typeof value !== "object" || value === null || !("ok" in value)) return false;
  if (value.ok === true) return "data" in value;
  if (value.ok !== false || !("error" in value)) return false;
  const error = value.error;
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    TRANSPORT_ERROR_CODES.has(error.code as V2TransportErrorCode) &&
    "message" in error &&
    typeof error.message === "string"
  );
}

export function getV2ErrorMessage(error: unknown): string {
  if (!(error instanceof V2ClientError)) return "Something went wrong. Please try again.";

  switch (error.code) {
    case "AUTHENTICATION_REQUIRED":
      return "V2 Rooms need server verified Discord identity. Reopen the Activity to sign in again.";
    case "ROOM_NOT_FOUND":
      return "That Room no longer exists. Refresh the Lobby and try again.";
    case "ROOM_ALREADY_EXISTS":
      return "That Room ID is already in use. Try again.";
    case "ALREADY_IN_ROOM":
      return "You are already in a Room in this guild.";
    case "NOT_ROOM_MEMBER":
      return "You are no longer a member of that Room.";
    case "NOT_HOST":
      return "Only the Room host can do that.";
    case "SEAT_UNAVAILABLE":
      return "That seat is no longer available.";
    case "INVALID_GAME":
      return "That game is not available.";
    case "INVALID_OPERATION":
      return "That action is not available in the Room’s current state.";
    case "INVALID_REQUEST":
      return "The request was invalid. Check the fields and try again.";
    case "INTERNAL_ERROR":
      return "The server could not complete that request. Please try again.";
    case "SOCKET_UNAVAILABLE":
      return "Not connected to the server. Check your connection and retry.";
    case "REQUEST_TIMEOUT":
      return "The server did not respond. Refresh and try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}
