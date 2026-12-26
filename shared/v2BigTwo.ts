import type { Card, GameTurnState, Player } from "./types";

export const BIG_TWO_GAME_ID = "big-two";
export { BOT_LEVELS } from "./types";

export type BigTwoAction =
  | { action: "play"; cards: Card[] }
  | { action: "pass" }
  | { action: "next" };

export type BigTwoRequest = BigTwoAction & {
  roomId: string;
  runtimeId: string;
  round: number;
  turn: number;
};

export type BigTwoSnapshot = GameTurnState & {
  results?: BigTwoResult[];
  runtimeId: string;
  round: number;
  turn: number;
  phase: "PLAYING" | "WINNING_PLAY" | "POST_ROUND";
  players: Player[];
  hand: Card[];
  sharedHands?: { userId: string; cards: Card[] }[];
  firstTurn: boolean;
  lastPlayedBy: string | null;
  passedUserIds: string[];
  winner: string | null;
  nextRoundAt: number | null;
  nextReady: string[];
};

export type BigTwoResult = Pick<Player, "userId" | "displayName"> & {
  remaining: number;
  points: number;
  total: number;
};
