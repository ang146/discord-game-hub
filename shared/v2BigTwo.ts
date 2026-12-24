import type { BotLevel, Card, GameTurnState, Player } from "./types";

export const BIG_TWO_GAME_ID = "big-two";
export const BOT_LEVELS: readonly BotLevel[] = ["easy", "normal", "hard", "professional"];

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
  runtimeId: string;
  round: number;
  turn: number;
  phase: "PLAYING" | "POST_ROUND";
  players: Player[];
  hand: Card[];
  firstTurn: boolean;
  lastPlayedBy: string | null;
  passedUserIds: string[];
  winner: string | null;
  nextRoundAt: number | null;
  nextReady: string[];
};
