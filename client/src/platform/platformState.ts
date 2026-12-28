import type { BigTwoSnapshot } from "../../../shared/games/big-two/v2BigTwo";
import type { MahjongSnapshot } from "../../../shared/games/mahjong/v2Mahjong";
import { en } from "../shared/i18n/messages";
import type { V2LobbySnapshot, V2RoomSnapshot, V2TransportErrorCode } from "./types";
import type { V2ConnectionState } from "./v2SocketClient";

export type V2GameView = BigTwoSnapshot | MahjongSnapshot;

export type V2PlatformDataState = Readonly<{
  lobby: V2LobbySnapshot | null;
  room: V2RoomSnapshot<V2GameView> | null;
  errorCode: V2TransportErrorCode | "UNKNOWN" | null;
}>;

export type V2PlatformDataAction =
  | Readonly<{ type: "connection-lost" }>
  | Readonly<{ type: "sync"; lobby: V2LobbySnapshot; room: V2RoomSnapshot<V2GameView> | null }>
  | Readonly<{ type: "lobby-loaded"; snapshot: V2LobbySnapshot }>
  | Readonly<{ type: "room-loaded"; snapshot: V2RoomSnapshot<V2GameView> }>
  | Readonly<{ type: "room-left" }>
  | Readonly<{ type: "request-started" }>
  | Readonly<{ type: "request-failed"; code: V2TransportErrorCode | "UNKNOWN" }>;

export const initialV2PlatformDataState: V2PlatformDataState = {
  lobby: null,
  room: null,
  errorCode: null,
};

export type V2PlatformRefreshTarget = "LOBBY" | "ROOM";

export type V2PlatformConnectionEffects = Readonly<{
  refreshTarget: V2PlatformRefreshTarget | null;
  connectionFailed: boolean;
}>;

/** Coordinates first-load and reconnect refreshes without depending on React. */
export class V2PlatformConnectionLifecycle {
  private currentState: V2ConnectionState;
  private initialLobbyRefreshRequested = false;
  private reportedDisconnected = false;

  constructor(initialState: V2ConnectionState) {
    this.currentState = initialState;
  }

  transition(
    nextState: V2ConnectionState,
    hasCurrentRoom: boolean,
  ): V2PlatformConnectionEffects {
    const previousState = this.currentState;
    this.currentState = nextState;
    let refreshTarget: V2PlatformRefreshTarget | null = null;
    let connectionFailed = false;

    if (nextState === "DISCONNECTED") {
      if (!this.reportedDisconnected) connectionFailed = true;
      this.reportedDisconnected = true;
    } else if (nextState === "READY") {
      this.reportedDisconnected = false;
      if (!this.initialLobbyRefreshRequested) {
        this.initialLobbyRefreshRequested = true;
        refreshTarget = "LOBBY";
      } else if (previousState !== "READY") {
        refreshTarget = hasCurrentRoom ? "ROOM" : "LOBBY";
      }
    }

    return { refreshTarget, connectionFailed };
  }
}

export function handleV2PlatformConnectionState(
  lifecycle: V2PlatformConnectionLifecycle,
  nextState: V2ConnectionState,
  hasCurrentRoom: boolean,
  actions: Readonly<{
    onStateChange: (state: V2ConnectionState) => void;
    onConnectionFailed: () => void;
    refreshLobby: () => void;
    refreshRoom: () => void;
  }>,
): void {
  const effects = lifecycle.transition(nextState, hasCurrentRoom);
  actions.onStateChange(nextState);
  if (effects.connectionFailed) actions.onConnectionFailed();
  if (effects.refreshTarget === "LOBBY") actions.refreshLobby();
  if (effects.refreshTarget === "ROOM") actions.refreshRoom();
}

export function isCreateRoomEnabled(
  connectionState: V2ConnectionState,
  isBusy: boolean,
  roomName: string,
): boolean {
  return connectionState === "READY" && !isBusy && roomName.trim().length > 0;
}

export function getDefaultV2RoomName(displayName: string, t = en): string {
  const trimmedName = displayName.trim();
  return trimmedName ? t.defaultRoom(trimmedName) : t.myRoom;
}

export async function refreshV2LobbyAfterLeave(
  pendingLobbyRefresh: Promise<void> | null,
  refreshLobby: () => Promise<void>,
): Promise<void> {
  if (pendingLobbyRefresh) await pendingLobbyRefresh;
  await refreshLobby();
}

export function reduceV2PlatformDataState(
  state: V2PlatformDataState,
  action: V2PlatformDataAction,
): V2PlatformDataState {
  switch (action.type) {
    case "connection-lost": {
      const room = state.room;
      if (!room?.game?.sharedHands) return state;
      const game = "handNumber" in room.game
        ? { ...room.game, sharedHands: [] }
        : { ...room.game, sharedHands: undefined };
      return { ...state, room: { ...room, game } };
    }
    case "sync":
      return { lobby: action.lobby, room: action.room, errorCode: null };
    case "lobby-loaded":
      return { ...state, lobby: action.snapshot, errorCode: null };
    case "room-loaded":
      return { ...state, room: action.snapshot, errorCode: null };
    case "room-left":
      return { ...state, room: null, errorCode: null };
    case "request-started":
      return { ...state, errorCode: null };
    case "request-failed":
      return { ...state, errorCode: action.code };
  }
}
