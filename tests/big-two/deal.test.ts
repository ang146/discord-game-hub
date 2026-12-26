import { expect, test } from "vitest";
import { requiresRedeal } from "../../server/src/games/big-two/rules/deal";
import { RANKS, SUITS, type Card, type Rank } from "../../shared/games/big-two/types";
import { createRound } from "../../training/big-two/environment";

const lowCards = SUITS.flatMap(suit => RANKS.slice(0, 8).map(rank => ({ suit, rank })));

test.each([
  { ranks: [], redeal: true },
  { ranks: ["J"], redeal: true },
  { ranks: ["Q", "K"], redeal: true },
  { ranks: ["K", "K"], redeal: true },
  { ranks: ["J", "Q", "K"], redeal: false },
  { ranks: ["Q", "Q", "Q"], redeal: false },
  { ranks: ["A"], redeal: false },
  { ranks: ["2"], redeal: false },
  { ranks: ["A", "J", "K"], redeal: false },
  { ranks: ["2", "Q", "Q"], redeal: false },
] satisfies { ranks: Rank[]; redeal: boolean }[])("high cards $ranks trigger redeal = $redeal", ({ ranks, redeal }) => {
  const high: Card[] = ranks.map((rank, i) => ({ rank, suit: SUITS[i] }));
  expect(requiresRedeal([...lowCards.slice(0, 13 - high.length), ...high])).toBe(redeal);
});

test("offline seed 383 rejects seat 3 then seat 2 and redeals all four hands reproducibly", () => {
  function hands() {
    const game = createRound(383);
    const result = ["0", "1", "2", "3"].map(id => game.snapshot(id).hand);
    game.dispose();
    return result;
  }
  const accepted = hands();
  expect(accepted).toEqual(hands());
  expect(accepted.map(([card]) => card.rank + card.suit)).toEqual(["2♣", "6♦", "3♦", "J♣"]);
  expect(new Set(accepted.flat().map(card => card.rank + card.suit)).size).toBe(52);
  for (const hand of accepted) {
    expect(hand).toHaveLength(13);
    expect(requiresRedeal(hand)).toBe(false);
  }
});
