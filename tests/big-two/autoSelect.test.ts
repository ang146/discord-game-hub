import { describe, expect, test } from "vitest";
import {
  combinations, compareCombo, findSmallestLegalPlay, isError, parseCombo, validatePlay,
} from "../../shared/games/big-two/cardLogic";
import { RANKS, SUITS, type Card } from "../../shared/games/big-two/types";
import { cards, cardKey } from "../fixtures/cards";

const keys = (hand: Card[] | null) => hand?.map(cardKey) ?? null;

describe("Auto Select", () => {
  test("free lead selects the lowest single and does not mutate the hand", () => {
    const hand = cards("2♠", "3♣", "3♦", "5♥");
    const snapshot = keys(hand);
    expect(keys(findSmallestLegalPlay(hand, null, false))).toEqual(["3♦"]);
    expect(keys(findSmallestLegalPlay(hand, [], false))).toEqual(["3♦"]);
    expect(keys(hand)).toEqual(snapshot);
  });

  test("opening selection must include 3 diamonds; absent opening card yields no suggestion", () => {
    expect(keys(findSmallestLegalPlay(cards("3♣", "3♦", "4♠"), null, true))).toEqual(["3♦"]);
    expect(findSmallestLegalPlay(cards("3♣", "4♦"), null, true)).toBeNull();
    expect(findSmallestLegalPlay([], null, false)).toBeNull();
  });

  test("beats a single using existing rank and suit order", () => {
    const hand = cards("7♦", "7♥", "8♦", "2♠", "7♠");
    expect(keys(findSmallestLegalPlay(hand, cards("7♣"), false))).toEqual(["7♥"]);
  });

  test("beats a pair in the same rank when the highest suit is stronger", () => {
    const hand = cards("5♣", "5♠", "6♦", "6♣", "2♦", "2♠");
    expect(keys(findSmallestLegalPlay(hand, cards("5♦", "5♥"), false))).toEqual(["5♣", "5♠"]);
  });

  test("beats a triple by rank and selects a deterministic equal-strength combination", () => {
    const hand = cards("5♠", "6♦", "5♥", "5♦", "6♣", "5♣", "6♠");
    const expected = ["5♦", "5♣", "5♥"];
    expect(keys(findSmallestLegalPlay(hand, cards("4♦", "4♣", "4♠"), false))).toEqual(expected);
    expect(keys(findSmallestLegalPlay([...hand].reverse(), cards("4♦", "4♣", "4♠"), false))).toEqual(expected);
  });

  test("chooses a higher straight rather than a stronger five-card category", () => {
    const hand = cards("4♥", "5♣", "6♦", "7♠", "8♦", "3♥", "7♥", "J♥", "K♥");
    const previous = cards("3♦", "4♣", "5♦", "6♣", "7♣");
    const result = findSmallestLegalPlay(hand, previous, false)!;
    expect(parseCombo(result)).toEqual({ type: "straight", high: { rank: "7", suit: "♥" } });
    expect(validatePlay(result, previous, false).valid).toBe(true);
  });

  test("chooses a flush when no straight can beat previous, rather than a full house", () => {
    const hand = cards("3♥", "5♥", "7♥", "J♥", "K♥", "8♦", "8♣", "8♠", "9♦", "9♣");
    const previous = cards("10♣", "J♦", "Q♣", "K♦", "A♠");
    expect(keys(findSmallestLegalPlay(hand, previous, false))).toEqual(["3♥", "5♥", "7♥", "J♥", "K♥"]);
  });

  test("chooses full house over four of a kind when beating a flush", () => {
    const hand = cards("6♦", "6♣", "6♥", "7♦", "7♣", "9♦", "9♣", "9♥", "9♠");
    const previous = cards("3♠", "5♠", "8♠", "J♠", "A♠");
    expect(keys(findSmallestLegalPlay(hand, previous, false))).toEqual(["6♦", "6♣", "6♥", "7♦", "7♣"]);
  });

  test("no compatible move and invalid previous return null, not a pass or illegal card", () => {
    expect(findSmallestLegalPlay(cards("2♥", "A♠"), cards("2♠"), false)).toBeNull();
    expect(findSmallestLegalPlay(cards("2♥", "A♠"), cards("3♦", "3♣"), false)).toBeNull();
    expect(findSmallestLegalPlay(cards("2♥", "A♠"), cards("3♦", "4♣"), false)).toBeNull();
    expect(findSmallestLegalPlay(cards("3♦", "4♣"), cards("3♣"), true)).toBeNull();
  });

  test("seeded hands always yield the globally weakest legal combination or no result", () => {
    let seed = 713;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const deck = RANKS.flatMap(rank => SUITS.map(suit => ({ rank, suit })));
    const previousPlays = [cards("7♦"), cards("5♦", "5♣"), cards("4♦", "4♣", "4♠"),
      cards("3♦", "4♣", "5♦", "6♣", "7♣"), cards("3♠", "5♠", "8♠", "J♠", "A♠")];
    for (let i = 0; i < 50; i++) {
      const previous = previousPlays[i % previousPlays.length];
      const shuffled = deck.filter(c => !previous.some(p => cardKey(p) === cardKey(c)));
      for (let n = shuffled.length - 1; n > 0; n--) {
        const j = Math.floor(random() * (n + 1));
        [shuffled[n], shuffled[j]] = [shuffled[j], shuffled[n]];
      }
      const hand = shuffled.slice(0, 13);
      const candidates = combinations(hand, previous.length).filter(c => validatePlay(c, previous, false).valid);
      const result = findSmallestLegalPlay(hand, previous, false);
      if (!candidates.length) {
        expect(result).toBeNull();
        continue;
      }
      expect(result).not.toBeNull();
      expect(validatePlay(result!, previous, false).valid).toBe(true);
      const parsed = parseCombo(result!);
      if (isError(parsed)) throw Error("Invalid suggestion");
      for (const candidate of candidates) {
        const other = parseCombo(candidate);
        if (isError(other)) throw Error("Invalid oracle candidate");
        expect(compareCombo(other, parsed)).toBeGreaterThanOrEqual(0);
      }
      expect(keys(findSmallestLegalPlay([...hand].reverse(), previous, false))).toEqual(keys(result));
    }
  });
});
