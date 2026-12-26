import { beatProbability, strength } from "../../server/src/games/big-two/bot/botModel";
import { planHand } from "../../server/src/games/big-two/bot/botStrategy";
import { isError, parseCombo, type ComboRank } from "../../shared/games/big-two/cardLogic";
import { RANKS, SUITS, type Card } from "../../shared/games/big-two/types";
import type { BigTwoSnapshot } from "../../shared/games/big-two/v2BigTwo";

export const shapes: ComboRank[] = ["single", "pair", "triple", "straight", "flush", "fullHouse",
  "fourOfAKind", "straightFlush"];

const deck = RANKS.flatMap(rank => SUITS.map(suit => ({ rank, suit })));

// Accumulate accepted public actions only. The pile itself omits passes.
export class PublicHistory {
  private readonly seats = Array.from({ length: 4 }, () => ({
    passes: 0, plays: 0, passed: false, lastSize: 0, lastType: -1, types: shapes.map(() => 0),
  }));

  record(seat: number, cards?: Card[]) {
    const row = this.seats[seat];
    row.passed = !cards;
    if (!cards) {
      row.passes++;
      return;
    }
    const combo = parseCombo(cards);
    if (isError(combo)) throw new Error("Unrecognised public play");
    row.plays++;
    row.lastSize = cards.length;
    row.lastType = shapes.indexOf(combo.type);
    row.types[row.lastType]++;
  }

  opponents(actor: number) {
    return [1, 2, 3].flatMap(offset => {
      const row = this.seats[(actor + offset) % 4];
      return [row.passes / 52, row.plays / 13, +row.passed, row.lastSize / 5,
        ...shapes.map((_, i) => +(i === row.lastType)), ...row.types.map(n => n / 13)];
    });
  }
}

export function strategyFeatures(view: BigTwoSnapshot, history: PublicHistory,
  plan: ReturnType<typeof planHand>, order: number[], last: Card[] | null) {
  const seat = Number(view.currentTurn);
  const next = view.playerCardCounts[(seat + 1) % 4].count;
  const own = new Set(view.hand.map(strength));
  const unseen = deck.filter((_, i) => !order[i] && !own.has(i));
  const highestUnseen = strength(unseen[unseen.length - 1]);
  const leader = last ? (Number(view.centerPile.at(-1)!.userId) - seat + 4) % 4 : 0;
  const turns = plan.turns(plan.full);
  const state = [...history.opponents(seat),
    ...[51, 50].flatMap(i => [+own.has(i), +(order[i] > 0), +(!order[i] && !own.has(i))]),
    ...[0, 1, 2, 3].map(i => +(i === leader)), +!last, turns / 13, +(next === 1)];

  // planHand masks use strength-sorted indices. Share its memo across every
  // residual hand, including Pass (mask zero). No grouping of unseen hands.
  const ids = [...own].sort((a, b) => a - b);
  function candidate(mask: number, cards?: Card[]) {
    const left = plan.turns(plan.full ^ mask);
    const ranks = RANKS.map(() => 0);
    let controls = 0;
    for (let i = 0; i < ids.length; i++) {
      if (mask & (1 << i)) continue;
      ranks[Math.floor(ids[i] / 4)]++;
      if (ids[i] > highestUnseen) controls++;
    }
    const remaining = ids.length - (cards?.length ?? 0);
    const givesLead = !cards && view.passedUserIds.length === 2;
    const target = givesLead ? null : cards ?? last;
    const single = target?.length === 1 ? target[0] : null;
    const risk = single ? beatProbability(unseen, single, next) : 0;
    return [...ranks.map(n => n / 4), remaining / 13, left / 13, (turns - left) / 13,
      +(left === 0), +(left === 1), ranks.filter(n => n === 1).length / 13,
      ranks.filter(n => n >= 2).length / 6, ranks.filter(n => n >= 3).length / 4,
      controls / 13, +(!!single && strength(single) > highestUnseen), risk,
      +(target?.length === next), +givesLead];
  }
  return { state, candidate };
}
