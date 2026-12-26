import { RANKS, SUITS, type Card, type PlayedTurn } from "../../../../../shared/games/big-two/types";
import type { BotLevel } from "../../../../../shared/platform/types";
import { rankIndex, suitIndex } from "../../../../../shared/games/big-two/cardLogic";

export type BotMove = { action: "play"; cards: Card[] } | { action: "pass" };

export type BotContext = {
  hand: Card[];
  lastPlayed: Card[] | null;
  isFirstTurn: boolean;
  level: BotLevel;
  // Physical seat index in cyclic order, stable across a human-to-bot takeover.
  actorSeat: number;
  turnOrder: { userId: string; count: number }[];
  passes: number; // consecutive passes since lastPlayed, zero on a free lead
  centerPile: PlayedTurn[];
};

export function strength(card: Card): number {
  return rankIndex(card.rank) * 4 + suitIndex(card.suit);
}

export function opponents(ctx: BotContext) {
  return ctx.turnOrder.slice(ctx.actorSeat + 1).concat(ctx.turnOrder.slice(0, ctx.actorSeat));
}

/** Cards already seen in the pile */
function playedCards(ctx: BotContext): Set<string> {
  const seen = new Set<string>();
  for (const turn of ctx.centerPile) {
    for (const c of turn.cards) seen.add(`${c.rank}${c.suit}`);
  }
  return seen;
}

// Full deck for reference
const ALL_CARDS: Card[] = RANKS.flatMap((rank) =>
  SUITS.map((suit) => ({ rank, suit })),
);

export function unknownCards(ctx: BotContext): Card[] {
  const known = playedCards(ctx);
  for (const c of ctx.hand) known.add(c.rank + c.suit);
  for (const c of ctx.lastPlayed ?? []) known.add(c.rank + c.suit);
  return ALL_CARDS.filter(c => !known.has(c.rank + c.suit));
}

/** Complement of drawing only non-beaters, without replacement. */
export function beatProbability(unseen: Card[], card: Card, count: number): number {
  const safe = unseen.filter(c => strength(c) <= strength(card)).length;
  let none = 1;
  for (let i = 0; i < Math.min(count, unseen.length); i++) {
    if (i >= safe) return 1;
    none *= (safe - i) / (unseen.length - i);
  }
  return 1 - none;
}
