import type { Card } from "../../../../../shared/games/big-two/types";
import {
  validatePlay,
  sortCards,
  parseCombo,
  isError,
  findSmallestBeatingCombo,
  findSmallestBeating5Card,
} from "../../../../../shared/games/big-two/cardLogic";
import type { ParsedCombo } from "../../../../../shared/games/big-two/cardLogic";
import { rankedMoves } from "./botStrategy";
import { type BotContext, type BotMove, strength } from "./botModel";
import { search } from "./botSearch";
import { professionalSearch } from "./professional";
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
      return rankedMoves(ctx)[0];
    case "professional": {
      const simulation = professionalSearch(ctx);
      while (simulation.batch()) { /* offline or synchronous caller */ }
      return simulation.best();
    }
    case "hard": {
      const simulation = search(ctx);
      if (!simulation) return rankedMoves(ctx)[0];
      while (simulation.step()) { /* complete the fixed sample budget */ }
      return simulation.best();
    }
    default:
      return easyMove(ctx);
  }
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
      const c = sorted.find((card) => strength(card) > strength(prev.card));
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
