export const V2_SNAPSHOT_EVENT = "v2:snapshot";
export const V2_LOBBY_PEOPLE = "v2:lobby:people";
export const V2_EGG = "v2:egg";
export const V2_EGG_COOLDOWN_MS = 300;
export type LobbyPerson = { userId: string; displayName: string; avatarUrl?: string };
export type EggThrow = { roomId: string | null; senderUserId: string; targetUserId: string };

export const V2_SOCKET_EVENTS = Object.freeze({
  SYNC: "v2:sync",
  BIG_TWO: "v2:big-two:action",
  LIST_ROOMS: "v2:lobby:list",
  CREATE_ROOM: "v2:room:create",
  GET_ROOM: "v2:room:get",
  JOIN_ROOM: "v2:room:join",
  LEAVE_ROOM: "v2:room:leave",
  TAKE_SEAT: "v2:room:take-seat",
  LEAVE_SEAT: "v2:room:leave-seat",
  BECOME_SPECTATOR: "v2:room:spectate",
  SET_READY: "v2:room:set-ready",
  SET_SPECTATOR_SHARING: "v2:preferences:spectator-sharing",
  RESET_SPECTATOR_SHARING: "v2:preferences:reset-spectator-sharing",
  GET_SCORE: "v2:score:get",
  SET_SCORE_VISIBILITY: "v2:preferences:score-visibility",
  RESET_SCORE: "v2:score:reset",
  TRANSFER_HOST: "v2:room:transfer-host",
  CHANGE_SELECTED_GAME: "v2:room:change-game",
  UPDATE_PRE_GAME_CONFIG: "v2:room:update-config",
} as const);

export type V2SocketEventName =
  (typeof V2_SOCKET_EVENTS)[keyof typeof V2_SOCKET_EVENTS];
