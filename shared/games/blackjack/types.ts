import type { Card } from "../big-two/types";

// The existing card face/suit assets are reused, but Big Two rank ordering is not.
export type BlackjackCard = Card;
export const blackjackSeats = [0, 1, 2, 3, 4, 5] as const;
export type BlackjackSeat = (typeof blackjackSeats)[number];
export const betDenominations = [100, 200, 500, 1000, 5000] as const;
export const maximumBet = 50_000;
export const bettingTimeMs = 8_000;
export const decisionTimeMs = 15_000;

export type BlackjackPhase = "betting" | "dealing" | "playerTurns" | "dealerTurn" | "settlement";
export type BlackjackBetAction = { kind: "add"; amount: number } | { kind: "undo" | "clear" | "double" };
export type BlackjackAction = "hit" | "stand" | "double" | "split";
export type BlackjackHandStatus = "pending" | "playing" | "stood" | "bust" | "blackjack";
export type BlackjackOutcome = "blackjack" | "win" | "push" | "loss" | "bust";

export type BlackjackHandValue = { total: number; soft: boolean; bust: boolean };
export type BlackjackBet = { seat: BlackjackSeat; userId: string; amount: number; canUndo: boolean };
export type BlackjackPublicHand = {
  cards: BlackjackCard[];
  bet: number;
  status: BlackjackHandStatus;
  split: boolean;
  value: BlackjackHandValue;
};
export type BlackjackPublicPlayer = {
  seat: BlackjackSeat;
  userId: string;
  departed: boolean;
  hands: BlackjackPublicHand[];
};
export type BlackjackTurn = {
  seat: BlackjackSeat;
  userId: string;
  handIndex: number;
  turnId: number;
  deadline: number;
  actions: BlackjackAction[];
};
export type BlackjackSettlementHand = {
  handIndex: number;
  outcome: BlackjackOutcome;
  bet: number;
  netPoints: string;
};
export type BlackjackSettlementEntry = {
  seat: BlackjackSeat;
  userId: string;
  netPoints: string;
  hands: BlackjackSettlementHand[];
};
export type BlackjackSettlement = {
  roundId: string;
  entries: BlackjackSettlementEntry[];
};
export type BlackjackSnapshot = {
  gameId: string;
  roundId: string;
  roundNumber: number;
  phase: BlackjackPhase;
  bettingDeadline: number | null;
  bets: BlackjackBet[];
  players: BlackjackPublicPlayer[];
  dealer: { cards: BlackjackCard[]; hiddenCards: number; value: BlackjackHandValue | null };
  activeTurn: BlackjackTurn | null;
  settlement: BlackjackSettlement | null;
};
