import type { Card } from "../big-two/types";

// The existing card face/suit assets are reused, but Big Two rank ordering is not.
export type BlackjackCard = Card;
export const blackjackSeats = [0, 1, 2, 3, 4, 5] as const;
export type BlackjackSeat = (typeof blackjackSeats)[number];
/** Physical right-to-left game order (visual seats 6, 4, 2, 1, 3, 5). */
export const blackjackPlayOrder = [5, 3, 1, 0, 2, 4] as const;
export const betDenominations = [100, 200, 500, 1000, 5000] as const;
// Wagers use exact hundredths of a shared point internally: the UI displays
// 1, 2, 5, 10, 50 and limits 500 / 50 without touching persisted scores.
export const maximumBet = 50_000;
export const maximumSideBet = 5_000;
export const blackjackSideBetKinds = ["playerPair", "twentyOnePlusThree", "buster"] as const;
export type BlackjackSideBetKind = typeof blackjackSideBetKinds[number];
export type BlackjackBetArea = "main" | BlackjackSideBetKind;
export type BlackjackSideBets = Record<BlackjackSideBetKind, number>;
export type BlackjackWagerAmounts = { amount: number; sideBets?: BlackjackSideBets };
export const emptyBlackjackSideBets = (): BlackjackSideBets => ({playerPair:0,twentyOnePlusThree:0,buster:0});
export function blackjackWagerTotal(wager?: BlackjackWagerAmounts): number {
  return (wager?.amount ?? 0) + blackjackSideBetKinds.reduce((total, kind) => total + (wager?.sideBets?.[kind] ?? 0), 0);
}
export function blackjackCanAdd(wager: BlackjackWagerAmounts | undefined, area: BlackjackBetArea, amount: number, sideBetsEnabled: boolean): boolean {
  return area === "main" ? (wager?.amount ?? 0) + amount <= maximumBet
    : sideBetsEnabled && !!wager?.amount && (wager.sideBets?.[area] ?? 0) + amount <= maximumSideBet;
}
export function blackjackCanDouble(wager?: BlackjackWagerAmounts): boolean {
  return !!wager?.amount && wager.amount*2 <= maximumBet &&
    blackjackSideBetKinds.every(kind => (wager.sideBets?.[kind] ?? 0)*2 <= maximumSideBet);
}
export type BlackjackSideOutcome = "perfectPair" | "coloredPair" | "mixedPair" | "suitedThree" |
  "straightFlush" | "threeKind" | "straight" | "flush" | "dealerBust" | "loss";
export type BlackjackSideResult = {kind: BlackjackSideBetKind; amount: number; outcome: BlackjackSideOutcome;
  multiplier: number; netPoints: string; dealerCards?: number};
export const blackjackDeckCounts = [2, 4, 6, 8] as const;
export type BlackjackDeckCount = (typeof blackjackDeckCounts)[number];
export const defaultBlackjackDeckCount: BlackjackDeckCount = 6;
export function isBlackjackDeckCount(value: unknown): value is BlackjackDeckCount {
  return blackjackDeckCounts.some(count => count === value);
}
export type BlackjackPileLevel = 0 | 25 | 50 | 75 | 100;
/** Visual stages only: never expose remaining cards, exact counts or order. */
export type BlackjackEquipment = {
  shoe: Exclude<BlackjackPileLevel, 0>;
  discard: BlackjackPileLevel;
  cutReached: boolean;
};
export function blackjackPileLevel(count: number, capacity: number): BlackjackPileLevel {
  if (count <= 0 || capacity <= 0) return 0;
  return Math.max(25, Math.min(100, Math.round(count / capacity * 4) * 25)) as BlackjackPileLevel;
}
export const bettingTimeMs = 8_000;
export const decisionTimeMs = 15_000;
export const blackjackInsuranceMs = 8_000;

export type BlackjackPhase = "betting" | "dealing" | "insurance" | "dealerCheck" | "playerTurns" | "dealerTurn" | "settlement" | "collecting";
export type BlackjackBetAction = { kind: "add"; amount: number; area?: BlackjackBetArea } | { kind: "undo" | "clear" | "double" | "rebet" };
export type BlackjackInsuranceChoice = "insurance" | "decline" | "evenMoney";
export type BlackjackInsurance = {
  seat: BlackjackSeat;
  userId: string;
  choice: BlackjackInsuranceChoice | null;
  amount: number;
  canEvenMoney: boolean;
};
export type BlackjackAction = "hit" | "stand" | "double" | "split";
export type BlackjackHandStatus = "pending" | "playing" | "stood" | "bust" | "blackjack";
export type BlackjackOutcome = "blackjack" | "win" | "push" | "loss" | "bust";

export type BlackjackHandValue = { total: number; soft: boolean; bust: boolean };
export type BlackjackBet = BlackjackWagerAmounts & { seat: BlackjackSeat; userId: string; canUndo: boolean };
export type BlackjackPublicHand = {
  cards: BlackjackCard[];
  bet: number;
  status: BlackjackHandStatus;
  split: boolean;
  value: BlackjackHandValue;
  /** Only an accepted public action, never a client's queued choice. */
  lastAction?: { action: BlackjackAction; at: number };
};
export type BlackjackPublicPlayer = {
  seat: BlackjackSeat;
  userId: string;
  departed: boolean;
  hands: BlackjackPublicHand[];
  sideBetResults?: BlackjackSideResult[];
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
  sideBetResults?: BlackjackSideResult[];
  insurance?: { choice: BlackjackInsuranceChoice; amount: number; netPoints: string };
};
export type BlackjackSettlement = {
  roundId: string;
  entries: BlackjackSettlementEntry[];
};
/** Public address of the newest card, never includes a hidden card face. */
export type BlackjackDealEvent = {
  sequence: number;
  seat: BlackjackSeat | null;
  handIndex: number;
  cardIndex: number;
  faceUp: boolean;
};
export type BlackjackSnapshot = {
  gameId: string;
  roundId: string;
  roundNumber: number;
  phase: BlackjackPhase;
  bettingDeadline: number | null;
  insuranceDeadline?: number | null;
  insurance?: BlackjackInsurance[];
  bets: BlackjackBet[];
  players: BlackjackPublicPlayer[];
  dealer: { cards: BlackjackCard[]; hiddenCards: number; value: BlackjackHandValue | null };
  activeTurn: BlackjackTurn | null;
  lastDeal?: BlackjackDealEvent | null;
  /** Public shuffle event counter; no shoe contents or exact remaining count. */
  shuffleSequence?: number;
  deckCount?: BlackjackDeckCount;
  sideBetsEnabled?: boolean;
  insuranceEnabled?: boolean;
  equipment?: BlackjackEquipment;
  settlement: BlackjackSettlement | null;
};


export const BLACKJACK_GAME_ID = "blackjack";
export const BLACKJACK_ACTION = "v2:blackjack:action";
export const blackjackDealMs = 250;
export const blackjackDealerCheckMs = 250;
export const blackjackCollectMs = 500;
export const blackjackDealerStepMs = 650;
export const blackjackSettlementMs = 4_000;

type BlackjackRequestTarget = { roomId: string; runtimeId: string; roundId: string };
export type BlackjackRequest = BlackjackRequestTarget & BlackjackCommand;
export type BlackjackCommand = (
  | { kind: "bet"; seat?: BlackjackSeat; action: BlackjackBetAction }
  | { kind: "act"; seat?: BlackjackSeat; turnId: number; action: BlackjackAction }
  | { kind: "insurance"; seat: BlackjackSeat; action: BlackjackInsuranceChoice }
);

/** Room-facing projection; engine seat 0 corresponds to Room seatNumber 1. */
export type BlackjackGameSnapshot = Omit<BlackjackSnapshot, "gameId"> & {
  gameId: typeof BLACKJACK_GAME_ID;
  runtimeId: string;
  /** Committed net points in this runtime, keyed by participant user ID. */
  sessionScores: Readonly<Record<string, string>>;
  serverTime: number;
  nextAt: number | null;
  canChangeSeats: boolean;
  canBet: boolean;
  mySeat: BlackjackSeat | null;
  mySeats?: BlackjackSeat[];
  rebetAmounts?: Partial<Record<BlackjackSeat, number>>;
  rebetSideBets?: Partial<Record<BlackjackSeat, BlackjackSideBets>>;
  /** Previous completed round initial stake, only for this viewer at their unchanged seat. */
  rebetAmount?: number;
  // True while durable score registration or settlement is being retried.
  settlementPending: boolean;
};
