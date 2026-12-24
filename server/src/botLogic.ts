import type { Card, Rank } from "../../shared/types";
import { RANKS, SUITS } from "../../shared/types";
import {
  validatePlay,
  sortCards,
  parseCombo,
  compareCombo,
  isError,
  combinations,
  findSmallestBeatingCombo,
  findSmallestBeating5Card,
} from "../../shared/cardLogic";
import type { ParsedCombo } from "../../shared/cardLogic";
import { rankedMoves } from "./botStrategy";

import { type BotContext, type BotMove, opponents, unknownCards, beatProbability } from "./botModel";
export { type BotContext, type BotMove } from "./botModel";

// ─── Entry point ──────────────────────────────────────────────────────────────

export function calcBotMove(ctx: BotContext): BotMove {
  if (validatePlay(ctx.hand, ctx.lastPlayed, ctx.isFirstTurn).valid) {
    return { action: "play", cards: sortCards(ctx.hand) };
  }
  switch (ctx.level) {
    case "easy":
      return easyMove(ctx);
    case "normal":
    case "hard":
      return rankedMoves(ctx)[0];
    case "professional":
      return professionalMove(ctx);
    default:
      return easyMove(ctx);
  }
}

// ─── Shared helpers ───────────────────────────────────────────────────────────

function rankIndex(r: Rank): number {
  return RANKS.indexOf(r);
}

function compareCards(a: Card, b: Card): number {
  const rd = rankIndex(a.rank) - rankIndex(b.rank);
  return rd !== 0 ? rd : SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
}

function minOpponentCount(ctx: BotContext): number {
  return Math.min(...opponents(ctx).map(o => o.count));
}

/** Is this card a "power card" (2 of any suit) */
function isPower(c: Card): boolean {
  return c.rank === "2";
}

/** Score a hand by how many combos it contains (higher = better composition) */
type HandProfile = {
  pairs: Card[][];
  triples: Card[][];
  fiveCards: Card[][];
  singles: Card[];
  hasPower: boolean;
};

function analyseHand(hand: Card[]): HandProfile {
  const sorted = sortCards(hand);
  const byRank = new Map<Rank, Card[]>();
  for (const c of sorted) {
    const group = byRank.get(c.rank) ?? [];
    group.push(c);
    byRank.set(c.rank, group);
  }

  const pairs: Card[][] = [];
  const triples: Card[][] = [];
  const singles: Card[] = [];

  for (const [, group] of byRank) {
    if (group.length >= 4) {
      triples.push(group.slice(0, 3));
    }
    if (group.length >= 3) {
      triples.push(group.slice(0, 3));
    }
    if (group.length >= 2) {
      pairs.push(group.slice(0, 2));
    }
    if (group.length === 1) singles.push(group[0]);
  }

  // Deduplicate triples (we might have pushed twice for 4-of-a-kind)
  const uniqueTriples = triples.filter(
    (t, i) => triples.findIndex((u) => u[0].rank === t[0].rank) === i,
  );

  // Find valid 5-card combos
  const fiveCards = combinations(sorted, 5).filter((cards) => {
    const parsed = parseCombo(cards);
    return !isError(parsed);
  });

  return {
    pairs,
    triples: uniqueTriples,
    fiveCards,
    singles,
    hasPower: sorted.some(isPower),
  };
}

/** Preferred play mode based on hand composition */
type Strategy = "pair" | "combo" | "single";

function chooseStrategy(profile: HandProfile, handSize: number): Strategy {
  if (handSize <= 3) return "single"; // endgame — clear fast
  const pairCoverage = profile.pairs.length * 2;
  const singleCount = profile.singles.length;
  // If most cards are in pairs/triples, prefer pair strategy
  if (pairCoverage >= handSize - singleCount && singleCount <= 2) return "pair";
  if (profile.fiveCards.length >= 2) return "combo";
  return "single";
}

// ─── Easy bot ─────────────────────────────────────────────────────────────────
// Always plays the smallest valid move. No strategic awareness.

function easyMove(ctx: BotContext): BotMove {
  const { hand, lastPlayed, isFirstTurn } = ctx;
  const sorted = sortCards(hand);

  if (!lastPlayed || lastPlayed.length === 0) {
    if (isFirstTurn) {
      const seed = sorted.find((c) => c.rank === "3" && c.suit === "♦");
      if (seed) return { action: "play", cards: [seed] };
    }
    return { action: "play", cards: [sorted[0]] };
  }

  const prev = parseCombo(lastPlayed);
  if (isError(prev)) return { action: "pass" };

  return smallestBeating(sorted, prev) ?? { action: "pass" };
}

// ─── Shared play helpers ──────────────────────────────────────────────────────

/** Smallest move that beats `prev`, across all combo types */
function smallestBeating(sorted: Card[], prev: ParsedCombo): BotMove | null {
  switch (prev.type) {
    case "single": {
      const c = sorted.find((card) => compareCards(card, prev.card) > 0);
      return c ? { action: "play", cards: [c] } : null;
    }
    case "pair": {
      const cards = findSmallestBeatingCombo(sorted, 2, prev);
      return cards ? { action: "play", cards } : null;
    }
    case "triple": {
      const cards = findSmallestBeatingCombo(sorted, 3, prev);
      return cards ? { action: "play", cards } : null;
    }
    default: {
      const cards = findSmallestBeating5Card(sorted, prev);
      return cards ? { action: "play", cards } : null;
    }
  }
}

/** On a free turn, lead with the best move given strategy */
function freeTurnPlay(
  sorted: Card[],
  profile: HandProfile,
  strategy: Strategy,
): BotMove {
  if (strategy === "pair" && profile.pairs.length > 0) {
    // Play the smallest pair
    const smallestPair = profile.pairs.reduce((best, pair) =>
      compareCards(pair[1], best[1]) < 0 ? pair : best,
    );
    return { action: "play", cards: smallestPair };
  }

  if (strategy === "combo" && profile.fiveCards.length > 0) {
    const best5 = pickBest5Card(profile.fiveCards);
    if (best5) return { action: "play", cards: best5 };
  }

  // Default: play smallest single (avoid power cards if hand is large)
  const nonPower = sorted.filter((c) => !isPower(c));
  return { action: "play", cards: [nonPower[0] ?? sorted[0]] };
}

/** When we have a seed card forced (e.g. 3♦), extend into a pair/combo if possible */
function playWithContext(
  sorted: Card[],
  profile: HandProfile,
  seed: Card,
): BotMove {
  // Try to include 3♦ in the largest valid combo possible
  // 5-card combo
  const seedFive = profile.fiveCards.find((cards) =>
    cards.some((c) => c.rank === seed.rank && c.suit === seed.suit),
  );
  if (seedFive) return { action: "play", cards: seedFive };

  // Triple
  const seedTriple = profile.triples.find((t) => t[0].rank === seed.rank);
  if (seedTriple) return { action: "play", cards: seedTriple };

  // Pair
  const seedPair = profile.pairs.find((p) => p[0].rank === seed.rank);
  if (seedPair) return { action: "play", cards: seedPair };

  // Single fallback
  return { action: "play", cards: [seed] };
}

/** From a list of valid 5-card combos, pick the lowest-ranked one (conserve strong hands) */
function pickBest5Card(fiveCards: Card[][]): Card[] | null {
  if (fiveCards.length === 0) return null;

  const parsed = fiveCards
    .map((cards) => ({ cards, combo: parseCombo(cards) }))
    .filter(({ combo }) => !isError(combo)) as {
    cards: Card[];
    combo: ParsedCombo;
  }[];

  if (parsed.length === 0) return null;

  // Sort ascending — pick weakest valid 5-card combo to conserve strong ones
  parsed.sort((a, b) => {
    const cmp = compareCombo(a.combo, b.combo);
    return cmp ?? 0;
  });

  return parsed[0].cards;
}

// ─── Professional bot ──────────────────────────────────────────────────────────
// Builds a probability model of what each opponent holds based on deck tracking.
// Uses this to make precise decisions on when to pass, block, hoard, and strike.

function professionalMove(ctx: BotContext): BotMove {
  const { hand, lastPlayed, isFirstTurn } = ctx;
  const sorted = sortCards(hand);
  const profile = analyseHand(hand);

  const unseen = unknownCards(ctx);
  const [next] = opponents(ctx);
  const minOpp = minOpponentCount(ctx);
  const maxThreat = minOpp <= 1 ? 1 : minOpp === 2 ? 0.7 : minOpp === 3 ? 0.4 : 0.15;

  // 2s still unseen (not in pile, not in own hand)
  const twoScarce = unseen.filter(isPower).length <= hand.filter(isPower).length;

  // ── Free turn ────────────────────────────────────────────────────────────
  if (!lastPlayed || lastPlayed.length === 0) {
    if (isFirstTurn) {
      const seed = sorted.find((c) => c.rank === "3" && c.suit === "♦");
      if (seed) return playWithContext(sorted, profile, seed);
    }

    // Endgame — clear fast
    if (hand.length <= 2) return { action: "play", cards: [sorted[0]] };

    // Immediate threat — play strongest available to block
    if (maxThreat >= 0.7) {
      // Try to play a 5-card combo to clear multiple cards and dominate
      const best5 = pickBest5Card(profile.fiveCards);
      if (best5) return { action: "play", cards: best5 };
      // Or play our strongest non-2 single to control
      const nonPower = sorted.filter((c) => !isPower(c));
      const strongest = nonPower.at(-1);
      if (strongest) return { action: "play", cards: [strongest] };
    }

    const strategy = chooseStrategy(profile, hand.length);

    // Probability-informed lead: pick a card that's unlikely to be beaten
    if (strategy === "single" && sorted.length > 1) {
      const nonPower = sorted.filter((c) => !isPower(c));
      // Find the lowest card no unseen card can beat
      const safeLead = nonPower.find(
        (c) => !unseen.some(other => compareCards(other, c) > 0),
      );
      if (safeLead) return { action: "play", cards: [safeLead] };
    }

    // Combo fishing: if opponents likely can't respond with 5-card combos
    if (profile.fiveCards.length >= 1) {
      const best5 = pickBest5Card(profile.fiveCards);
      if (best5) return { action: "play", cards: best5 };
    }

    return freeTurnPlay(sorted, profile, strategy);
  }

  // ── Must beat previous ───────────────────────────────────────────────────
  const prev = parseCombo(lastPlayed);
  if (isError(prev)) return { action: "pass" };

  // Absolute threat — someone about to win, beat at all costs
  if (maxThreat >= 0.9) {
    const biggest = [...sorted].reverse().find((c) => {
      if (prev.type !== "single") return false;
      return (
        compareCards(
          c,
          (prev as Extract<ParsedCombo, { type: "single" }>).card,
        ) > 0
      );
    });
    if (biggest) return { action: "play", cards: [biggest] };
    const emergency = smallestBeating(sorted, prev);
    if (emergency) return emergency;
  }

  // Probability-informed pass decision:
  // If next player has very low probability of beating this card,
  // it's safe to pass and let the constraint continue
  if (prev.type === "single") {
    const prevCard = (prev as Extract<ParsedCombo, { type: "single" }>).card;
    const nextBeatProb = beatProbability(unseen, prevCard, next.count);

    // If next player is unlikely to beat it, pass — let them struggle
    if (nextBeatProb < 0.3 && maxThreat < 0.5) {
      // But only pass if we're not the last chance to block a threat
      const nonTwoBeater = sorted
        .filter((c) => !isPower(c))
        .find((c) => compareCards(c, prevCard) > 0);
      if (nonTwoBeater && hand.length > 4) {
        return { action: "pass" };
      }
    }

    // 2 management — precise hoarding
    // Only use a 2 if: threat is high OR no other beater exists OR twos are abundant
    const nonTwoBeater = sorted
      .filter((c) => !isPower(c))
      .find((c) => compareCards(c, prevCard) > 0);
    if (nonTwoBeater) return { action: "play", cards: [nonTwoBeater] };

    const shouldUseTwoThreshold = maxThreat >= 0.4 || twoScarce;
    if (shouldUseTwoThreshold) {
      const twoBeater = sorted.find(
        (c) => isPower(c) && compareCards(c, prevCard) > 0,
      );
      if (twoBeater) return { action: "play", cards: [twoBeater] };
    }

    return { action: "pass" };
  }

  // For pairs/triples: beat if we can do so without burning our best combos
  if (prev.type === "pair" || prev.type === "triple") {
    const size = prev.type === "pair" ? 2 : 3;
    const beater = findSmallestBeatingCombo(sorted, size as 2 | 3, prev);

    if (beater) {
      // Check if beating here is worth it — if next player is dangerous, beat
      if (maxThreat >= 0.4) return { action: "play", cards: beater };
      // Otherwise only beat if we have plenty of combos left
      if (profile.pairs.length >= 2 || profile.fiveCards.length >= 1) {
        return { action: "play", cards: beater };
      }
      // Conserve the combo — pass
      return { action: "pass" };
    }
    return { action: "pass" };
  }

  // 5-card combos — always beat if possible (5-card combos are hard to beat)
  const fiveBeater = findSmallestBeating5Card(sorted, prev);
  if (fiveBeater) return { action: "play", cards: fiveBeater };

  return { action: "pass" };
}
