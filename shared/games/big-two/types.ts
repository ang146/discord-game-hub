// ─── Card types ───────────────────────────────────────────────────────────────
// Suit order: ♦ < ♣ < ♥ < ♠ (lowest to highest in Big Two)
// Rank order: 3 < 4 < … < K < A < 2 (lowest to highest in Big Two)

export const SUITS = ["♦", "♣", "♥", "♠"] as const;
export const RANKS = [
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
  "A",
  "2",
] as const;

export type Suit = (typeof SUITS)[number];
export type Rank = (typeof RANKS)[number];

export type Card = {
  suit: Suit;
  rank: Rank;
};

// ─── Socket payloads ─────────────────────────────────────────────────────────

/** Sent individually to each player when a game starts */
export type GameHandPayload = {
  /** This player's 13 cards */
  hand: Card[];
  /** Card counts for every seat (for rendering face-down hands) */
  playerCardCounts: { userId: string; count: number }[];
};

// ─── In-game turn state (broadcast to all clients) ───────────────────────────

export type PlayedTurn = {
  userId: string;
  cards: Card[];
};

export type GameTurnState = {
  currentTurn: string;
  centerPile: PlayedTurn[];
  playerCardCounts: { userId: string; count: number }[];
  freeTurn: boolean;
};

// ─── Socket payloads (game actions) ─────────────────────────────────────────

export type PlayCardsPayload = {
  roomId: string;
  cards: Card[];
};

// Game Ended Voting

export type VoteChoice = "rematch" | "leave";

export type PlayerVote = {
  userId: string;
  choice: VoteChoice | null; // null = not voted yet
};

export type GameOverPayload = {
  winnerUserId: string;
  votes: PlayerVote[];
  timeoutSeconds: number;
};

export type VoteUpdatePayload = {
  votes: PlayerVote[];
  timeoutSeconds: number; // remaining seconds
};
