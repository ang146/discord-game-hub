import { BLACKJACK_ACTION, type BlackjackRequest, type BlackjackGameSnapshot } from "../../../shared/games/blackjack/types";
import { MAHJONG_ACTION, type MahjongRequest, type MahjongSnapshot } from "../../../shared/games/mahjong/v2Mahjong";
import type { BigTwoSnapshot } from "../../../shared/games/big-two/v2BigTwo";
import type { BigTwoRequest } from "../../../shared/games/big-two/v2BigTwo";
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
import { V2_SOCKET_EVENTS, V2_SNAPSHOT_EVENT } from "../../../shared/platform/v2SocketEvents";

export { V2_SOCKET_EVENTS as V2_CLIENT_EVENTS };

export type V2Snapshot<View = BigTwoSnapshot> = { games?: readonly import("./types").V2GameDefinitionSnapshot[]; lobby: V2LobbySnapshot; room: V2RoomSnapshot<View> | null; accountScore?: AccountScore };

export interface V2SocketLike<View = BigTwoSnapshot> {
  on(event: typeof V2_SNAPSHOT_EVENT, listener: (snapshot: V2Snapshot<View>) => void): unknown;
  off(event: typeof V2_SNAPSHOT_EVENT, listener: (snapshot: V2Snapshot<View>) => void): unknown;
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

export type AccountScore = Readonly<{ score: string; canReset: boolean; scorePublic: boolean }>;

export interface V2SocketClient<View = BigTwoSnapshot> {
  getConnectionState(): V2ConnectionState;
  subscribeConnectionState(
    listener: (state: V2ConnectionState) => void,
  ): () => void;
  retryConnection(): void;
  subscribe(listener: (snapshot: V2Snapshot<View>) => void): () => void;
  sync(): Promise<V2Snapshot<View>>;
  blackjack(payload: BlackjackRequest): Promise<V2RoomSnapshot<BlackjackGameSnapshot>>;
  bigTwo(payload: BigTwoRequest): Promise<V2RoomSnapshot<View>>;
  listRooms(): Promise<V2LobbySnapshot>;
  getRoom(roomId: string): Promise<V2RoomSnapshot<View>>;
  createRoom(request: V2CreateRoomRequest): Promise<V2RoomSnapshot<View>>;
  joinRoom(roomId: string, preference: V2JoinPreference): Promise<V2RoomSnapshot<View>>;
  leaveRoom(roomId: string): Promise<V2LeaveRoomResult<View>>;
  takeSeat(roomId: string, seatNumber?: number): Promise<V2RoomSnapshot<View>>;
  leaveSeat(roomId: string, seatNumber: number): Promise<V2RoomSnapshot<View>>;
  becomeSpectator(roomId: string): Promise<V2RoomSnapshot<View>>;
  setReady(roomId: string, ready: boolean): Promise<V2RoomSnapshot<View>>;
  setSpectatorSharing(roomId: string, enabled: boolean): Promise<V2RoomSnapshot<View>>;
  resetSpectatorSharing(): Promise<{ reset: true }>;
  getScore(): Promise<AccountScore>;
  setScoreVisibility(scorePublic: boolean): Promise<{scorePublic: boolean}>;
  resetScore(): Promise<AccountScore>;
  transferHost(roomId: string, newHostUserId: string): Promise<V2RoomSnapshot<View>>;
  changeSelectedGame(roomId: string, gameId: string, configuration?: Readonly<Record<string,V2JsonValue>>): Promise<V2RoomSnapshot<View>>;
  updatePreGameConfig(
    roomId: string,
    configuration: Readonly<Record<string, V2JsonValue>>,
  ): Promise<V2RoomSnapshot<View>>;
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

export function createBlackjackSocketClient(socket: V2SocketLike<BlackjackGameSnapshot>) {
  return createV2SocketClient<BlackjackGameSnapshot>(socket);
}

export function createMahjongSocketClient(socket: V2SocketLike<MahjongSnapshot>) {
  return {
    ...createV2SocketClient<MahjongSnapshot>(socket),
    mahjong: (payload: MahjongRequest) =>
      request<V2RoomSnapshot<MahjongSnapshot>>(socket, MAHJONG_ACTION, payload, "Could not play Mahjong"),
  };
}

export function createV2SocketClient<View = BigTwoSnapshot>(
  socket: V2SocketLike<View>,
): V2SocketClient<View> {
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
    blackjack: payload => request(socket, BLACKJACK_ACTION, payload, "Could not play Blackjack"),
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
    leaveSeat: (roomId, seatNumber) =>
      request(socket, V2_SOCKET_EVENTS.LEAVE_SEAT, { roomId, seatNumber }, "Could not leave seat"),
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
    resetSpectatorSharing: () =>
      request(socket, V2_SOCKET_EVENTS.RESET_SPECTATOR_SHARING, {},
        "Could not delete spectator sharing preference"),
    getScore: () => request(socket, V2_SOCKET_EVENTS.GET_SCORE, {}, "Could not load score"),
    setScoreVisibility: scorePublic => request(socket, V2_SOCKET_EVENTS.SET_SCORE_VISIBILITY, { scorePublic }, "Could not update score visibility"),
    resetScore: () => request(socket, V2_SOCKET_EVENTS.RESET_SCORE, {}, "Could not reset score"),
    transferHost: (roomId, newHostUserId) =>
      request(
        socket,
        V2_SOCKET_EVENTS.TRANSFER_HOST,
        { roomId, newHostUserId },
        "Could not transfer host",
      ),
    changeSelectedGame: (roomId, gameId, configuration) =>
      request(
        socket,
        V2_SOCKET_EVENTS.CHANGE_SELECTED_GAME,
        { roomId, gameId, ...(configuration === undefined ? {} : { configuration }) },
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
  socket: Pick<V2SocketLike, "connected" | "emit">,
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

export function getV2ErrorCode(error: unknown) {
  return error instanceof V2ClientError ? error.code : "UNKNOWN";
}
