import { combinations, compareCombo, isError, parseCombo, sortCards, STRAIGHT_WINDOWS,
  type ParsedCombo } from "../../shared/cardLogic";
import { RANKS, SUITS, type Card } from "../../shared/types";
import { beatProbability, opponents, strength, unknownCards, type BotContext, type BotMove } from "./botModel";

type Group = { mask: number; cards: Card[]; combo: ParsedCombo; high: number };

function byRank(cards: Card[]) {
  return RANKS.map(rank => cards.filter(c => c.rank === rank));
}

// Generate only shapes that can parse, then defer all legal ordering to cardLogic.
export function planHand(hand: Card[]) {
  const sorted = sortCards(hand);
  const ranks = byRank(sorted);
  const groups: Group[] = [];
  const seen = new Set<number>();
  function add(cards: Card[]) {
    let mask = 0;
    for (const c of cards) mask |= 1 << sorted.indexOf(c);
    if (seen.has(mask)) return;
    seen.add(mask);
    const combo = parseCombo(cards);
    if (!isError(combo)) groups.push({ mask, cards, combo, high: Math.max(...cards.map(strength)) });
  }
  for (const c of sorted) add([c]);
  for (const rank of ranks) {
    for (const pair of combinations(rank, 2)) add(pair);
    for (const triple of combinations(rank, 3)) {
      add(triple);
      for (const other of ranks) {
        if (other !== rank) for (const pair of combinations(other, 2)) add([...triple, ...pair]);
      }
    }
    if (rank.length === 4) {
      for (const c of sorted) if (c.rank !== rank[0].rank) add([...rank, c]);
    }
  }
  for (const suit of SUITS) {
    for (const flush of combinations(sorted.filter(c => c.suit === suit), 5)) add(flush);
  }
  for (const window of STRAIGHT_WINDOWS) {
    const choices = window.map(rank => ranks[RANKS.indexOf(rank)]);
    if (choices.some(row => !row.length)) continue;
    const straight: Card[] = [];
    function extend() {
      if (straight.length === 5) return add(straight.slice());
      for (const card of choices[straight.length]) {
        straight.push(card);
        extend();
        straight.pop();
      }
    }
    extend();
  }

  // Each partition contains exactly one group covering its lowest remaining bit.
  const full = (1 << hand.length) - 1;
  const memo = new Uint8Array(full + 1);
  const starts = sorted.map((_, i) => groups.filter(g => (g.mask & -g.mask) === (1 << i)));
  function turns(mask: number): number {
    if (!mask || memo[mask]) return memo[mask];
    let best = hand.length;
    for (const g of starts[31 - Math.clz32(mask & -mask)]) {
      if ((g.mask & mask) === g.mask) best = Math.min(best, 1 + turns(mask ^ g.mask));
    }
    return memo[mask] = best;
  }
  return { groups, full, turns };
}

// Upper bound on any response from the public pool. A possible grouping of
// unseen cards does not imply those cards actually belong to the same player.
function strongestPossible(unseen: Card[], size: number): ParsedCombo | undefined {
  const ranks = byRank(unseen);
  let best: ParsedCombo | undefined;
  function consider(cards: Card[]) {
    const parsed = parseCombo(cards);
    if (!isError(parsed) && (!best || (compareCombo(parsed, best) ?? 0) > 0)) best = parsed;
  }
  if (size < 5) {
    for (const row of ranks) if (row.length >= size) consider(row.slice(-size));
    return best;
  }
  for (const row of ranks) {
    if (row.length === 4) {
      const kicker = unseen.find(c => c.rank !== row[0].rank);
      if (kicker) consider([...row, kicker]);
    }
    if (row.length >= 3) {
      const pair = ranks.find(other => other !== row && other.length >= 2);
      if (pair) consider([...row.slice(0, 3), ...pair.slice(0, 2)]);
    }
  }
  for (const suit of SUITS) {
    const suited = unseen.filter(c => c.suit === suit);
    if (suited.length >= 5) consider(suited.slice(-5));
  }
  // The highest suit of each available rank maximizes any ordinary straight.
  // Also check each suit independently for straight flushes.
  for (const window of STRAIGHT_WINDOWS) {
    const rows = window.map(rank => ranks[RANKS.indexOf(rank)]);
    if (rows.some(row => !row.length)) continue;
    consider(rows.map(row => row.at(-1)!));
    for (const suit of SUITS) {
      const same = rows.flat().filter(c => c.suit === suit);
      if (same.length === 5) consider(same);
    }
  }
  return best;
}

export function rankedMoves(ctx: BotContext, plan = planHand(ctx.hand)): BotMove[] {
  const previous = ctx.lastPlayed?.length ? parseCombo(ctx.lastPlayed) : null;
  const hard = ctx.level !== "normal";
  const others = opponents(ctx);
  const next = others[0];
  // No reliance on a previous occupant's ID after a takeover.
  const leader = previous ? others[others.length - 1 - ctx.passes] : undefined;
  const unseen = hard ? unknownCards(ctx) : [];
  const strongest = new Map<number, ParsedCombo | undefined>();
  const turns = plan.turns(plan.full);
  const choices: { move: BotMove; score: number; group?: Group }[] = [];
  for (const group of plan.groups) {
    const { cards, mask, combo, high } = group;
    if (ctx.isFirstTurn && !cards.some(c => c.rank === "3" && c.suit === "♦")) continue;
    if (previous && (isError(previous) || (compareCombo(combo, previous) ?? 0) <= 0)) continue;
    const left = plan.turns(plan.full ^ mask);
    const size = cards.length;
    // Prefer one fewer turn over small differences in strength. A costly
    // split can be worse than passing if the lead isn't ours.
    let score = (turns - left) * 45 + size * 7 - high * 0.6;
    if (hard) {
      if (!strongest.has(size)) {
        strongest.set(size, others.some(o => o.count >= size) ? strongestPossible(unseen, size) : undefined);
      }
      const best = strongest.get(size);
      const control = !best || (compareCombo(best, combo) ?? 0) <= 0;
      if (control && left === 1) score += 1000;
      else if (control && previous && leader && leader.count <= 2) score += 25;
      // Save a guaranteed entry while shedding weaker cards. With only one
      // play left after this one, prefer a strong response to regain the lead.
      else if (control && size === 1) score -= 10;
      if (left === 1 && previous && size === 1 && high >= 44 && leader && leader.count <= 3) score += 21;
      if (next.count === 1 && size === 1) {
        // A pass with two earlier passes hands the lead directly back.
        score -= 180 * beatProbability(unseen, cards[0], 1);
        if (!previous) score -= 105;
      } else if (next.count === size && size <= 3 && !control) {
        score -= 35;
      }
      if (leader?.count === 1 && control) score += 55;
      if (others.some(o => o.count === 1) && size === 1 && !control) score += high * 0.85;
      if (!previous && next.count > 1 && size === 1 && high < 24) score += 16;
    }
    choices.push({ move: { action: "play", cards }, score, group });
  }
  if (previous) {
    const urgent = hard && (leader?.count === 1 || (next.count === 1 && ctx.lastPlayed!.length === 1));
    // Splitting a pair for a single can keep us in the trick without
    // increasing our remaining turn count. Don't concede that tempo for free.
    choices.push({ move: { action: "pass" }, score: urgent ? -500 : -35 });
  }
  choices.sort((a, b) => b.score - a.score ||
    (a.group && b.group ? compareCombo(a.group.combo, b.group.combo) ?? 0 : 0));
  return choices.map(c => c.move);
}
