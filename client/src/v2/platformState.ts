import type { V2LobbySnapshot, V2RoomSnapshot } from "./types";

export type V2PlatformDataState = Readonly<{
  lobby: V2LobbySnapshot | null;
  room: V2RoomSnapshot | null;
  errorMessage: string | null;
}>;

export type V2PlatformDataAction =
  | Readonly<{ type: "lobby-loaded"; snapshot: V2LobbySnapshot }>
  | Readonly<{ type: "room-loaded"; snapshot: V2RoomSnapshot }>
  | Readonly<{ type: "room-left" }>
  | Readonly<{ type: "request-started" }>
  | Readonly<{ type: "request-failed"; message: string }>;

export const initialV2PlatformDataState: V2PlatformDataState = {
  lobby: null,
  room: null,
  errorMessage: null,
};

export function reduceV2PlatformDataState(
  state: V2PlatformDataState,
  action: V2PlatformDataAction,
): V2PlatformDataState {
  switch (action.type) {
    case "lobby-loaded":
      return { ...state, lobby: action.snapshot, errorMessage: null };
    case "room-loaded":
      return { ...state, room: action.snapshot, errorMessage: null };
    case "room-left":
      return { ...state, room: null, errorMessage: null };
    case "request-started":
      return { ...state, errorMessage: null };
    case "request-failed":
      return { ...state, errorMessage: action.message };
  }
}
