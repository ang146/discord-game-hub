import { compareCombo, isError, parseCombo, validatePlay, type ParsedCombo } from "../../../../../shared/games/big-two/cardLogic";
import type { Card } from "../../../../../shared/games/big-two/types";
import { strength, unknownCards, type BotContext, type BotMove } from "./botModel";
import { planHand, rankedMoves } from "./botStrategy";

type Plan = ReturnType<typeof planHand>;
type Group = Plan["groups"][number];

export function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function sampleHands(ctx: BotContext, unseen: Card[], random: () => number) {
  const pool = unseen.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  let offset = 0;
  return ctx.turnOrder.map(({ count }, seat) => {
    if (seat === ctx.actorSeat) return ctx.hand;
    const hand = pool.slice(offset, offset + count);
    offset += count;
    return hand;
  });
}

// The policy sees only this simulated seat's remaining cards and public facts.
// Reuse the initial groups: removing cards cannot create new legal groups.
function reply(plan: Plan, mask: number, previous: ParsedCombo | null, nextCount: number) {
  let best: Group | undefined;
  let score = previous && nextCount > 1 ? -35 : -Infinity;
  const before = plan.turns(mask);
  for (const group of plan.groups) {
    if ((group.mask & mask) !== group.mask) continue;
    if (previous && (compareCombo(group.combo, previous) ?? 0) <= 0) continue;
    if (mask === group.mask) return group;
    const size = group.cards.length;
    const high = group.high;
    let value = (before - plan.turns(mask ^ group.mask)) * 45 + size * 8 - high * 0.6;
    if (nextCount === 1 && size === 1) value += high * 2 - 170;
    if (value > score) {
      best = group;
      score = value;
    }
  }
  return best;
}

// Each legal play removes at least one card and at most three passes follow it.
export function rollout(plans: Plan[], actor: number, passes: number, previous: ParsedCombo | null,
  candidate: Group | undefined, counts: number[]): number {
  const masks = plans.map(p => p.full);
  let seat = actor;
  for (let turn = 0; turn < 52 * 4; turn++) {
    const next = (seat + 1) % plans.length;
    const play = turn === 0 ? candidate : reply(plans[seat], masks[seat], previous, counts[next]);
    if (play) {
      masks[seat] ^= play.mask;
      counts[seat] -= play.cards.length;
      if (!masks[seat]) return seat;
      previous = play.combo;
      passes = 0;
    } else if (++passes === plans.length - 1) {
      previous = null;
      passes = 0;
    }
    seat = next;
  }
  throw new Error("Big Two rollout failed to progress");
}

// Keep different shapes and the strongest response alongside Normal's top plans.
// Pass is always evaluated when legal. The first candidate wins ties.
function candidates(ranked: BotMove[]) {
  const result = new Set(ranked.slice(0, 6));
  const strongest = new Map<number, BotMove>();
  for (const move of ranked) {
    if (move.action === "pass") {
      result.add(move);
      continue;
    }
    const size = move.cards.length;
    const old = strongest.get(size);
    if (!old) result.add(move);
    if (!old || (old.action === "play" && validatePlay(move.cards, old.cards, false).valid)) {
      strongest.set(size, move);
    }
  }
  return [...new Set([...result, ...strongest.values()])];
}

export const SAMPLES = 96;

export function search(ctx: BotContext, samples = SAMPLES) {
  if (validatePlay(ctx.hand, ctx.lastPlayed, ctx.isFirstTurn).valid) return null;
  const own = planHand(ctx.hand);
  const ranked = rankedMoves(ctx, own);
  const fallback = ranked[0];
  const unseen = unknownCards(ctx);
  const counts = ctx.turnOrder.map(p => p.count);
  const parsed = ctx.lastPlayed?.length ? parseCombo(ctx.lastPlayed) : null;
  if (ranked.length === 1 || (parsed && isError(parsed)) ||
      counts[ctx.actorSeat] !== ctx.hand.length ||
      counts.reduce((a, b) => a + b, 0) !== ctx.hand.length + unseen.length) return null;

  const previous = parsed;
  const moves = candidates(ranked);
  const groups = moves.map(move => move.action === "pass" ? undefined :
    own.groups.find(g => g.cards === move.cards));
  const wins = moves.map(() => 0);
  const random = seededRandom(own.full + ctx.actorSeat + unseen.reduce((seed, card) =>
    (Math.imul(seed, 31) + strength(card)) >>> 0, 12345));
  let completed = 0;
  function step() {
    if (completed >= samples) return false;
    const plans = sampleHands(ctx, unseen, random).map((hand, i) => i === ctx.actorSeat ? own : planHand(hand));
    groups.forEach((group, i) => {
      if (rollout(plans, ctx.actorSeat, ctx.passes, previous, group, counts.slice()) === ctx.actorSeat) wins[i]++;
    });
    completed++;
    return completed < samples;
  }
  function best() {
    if (!completed) return fallback;
    return moves[wins.indexOf(Math.max(...wins))];
  }
  // Never interrupt a sampled world halfway through comparing candidates.
  function batch() {
    const until = performance.now() + 4;
    do {
      if (!step()) return false;
    } while (performance.now() < until);
    return true;
  }
  return { step, batch, best, moves, wins, completed: () => completed };
}
