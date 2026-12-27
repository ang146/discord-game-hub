import { describe, expect, test } from "vitest";
import {
  combinations,
  compareCombo,
  findSmallestBeating5Card,
  findSmallestBeatingCombo,
  isError,
  parseCombo,
  rankIndex,
  sortCards,
  suitIndex,
  validatePlay,
  type ParsedCombo,
} from "../../shared/games/big-two/cardLogic";
import type { Card, Rank, Suit } from "../../shared/games/big-two/types";
import { card, cardKey, cards } from "../fixtures/cards";

function parsed(values: Card[]): ParsedCombo {
  const result = parseCombo(values);
  if (isError(result)) throw new Error(`Expected a valid combo: ${result.error}`);
  return result;
}

describe("card ordering", () => {
  test("orders ranks from 3 through 2 and suits from diamonds through spades", () => {
    const ranks: Rank[] = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];
    const suits: Suit[] = ["♦", "♣", "♥", "♠"];
    expect(ranks.map(rankIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(suits.map(suitIndex)).toEqual([0, 1, 2, 3]);
  });

  test("sorts by rank and then suit without mutating the input", () => {
    const input = cards("2♦", "3♠", "3♦", "A♣");
    expect(sortCards(input).map(cardKey)).toEqual(["3♦", "3♠", "A♣", "2♦"]);
    expect(input.map(cardKey)).toEqual(["2♦", "3♠", "3♦", "A♣"]);
  });
});

describe("combination parsing", () => {
  test("parses singles, pairs, and triples", () => {
    expect(parseCombo(cards("Q♥"))).toEqual({ type: "single", card: card("Q♥") });
    expect(parseCombo(cards("8♦", "8♠"))).toEqual({ type: "pair", high: card("8♠") });
    expect(parseCombo(cards("J♦", "J♣", "J♥"))).toEqual({ type: "triple", rank: "J" });
  });

  test("parses an ordinary straight", () => {
    expect(parseCombo(cards("3♦", "4♣", "5♥", "6♠", "7♦"))).toEqual({
      type: "straight",
      high: card("7♦"),
    });
  });

  test("characterizes the current house-rule special straights", () => {
    expect(parseCombo(cards("A♣", "2♥", "3♦", "4♠", "5♣"))).toEqual({
      type: "straight",
      high: card("5♣"),
    });
    expect(parseCombo(cards("2♦", "3♣", "4♥", "5♦", "6♠"))).toEqual({
      type: "straight",
      high: card("6♠"),
    });
    expect(parseCombo(cards("J♦", "Q♣", "K♥", "A♠", "2♦"))).toEqual({
      error: "Not a valid combination",
    });
  });

  test("parses every other five-card category", () => {
    expect(parseCombo(cards("3♥", "5♥", "8♥", "J♥", "A♥"))).toEqual({ type: "flush", high: card("A♥") });
    expect(parseCombo(cards("6♦", "6♣", "6♠", "K♦", "K♥"))).toEqual({ type: "fullHouse", tripleRank: "6" });
    expect(parseCombo(cards("9♦", "9♣", "9♥", "9♠", "3♦"))).toEqual({ type: "fourOfAKind", quadRank: "9" });
    expect(parseCombo(cards("6♠", "7♠", "8♠", "9♠", "10♠"))).toEqual({ type: "straightFlush", high: card("10♠") });
  });

  test.each([
    [[], "No cards played"],
    [cards("3♦", "3♣", "4♥", "5♠"), "Must play 1, 2, 3, or 5 cards"],
    [cards("3♦", "4♣", "5♥", "6♠", "7♦", "8♣"), "Must play 1, 2, 3, or 5 cards"],
    [cards("3♦", "4♣"), "A pair must be two cards of the same rank"],
    [cards("7♦", "7♣", "8♥"), "Three of a kind must be three cards of the same rank"],
    [cards("3♦", "3♣", "5♥", "7♠", "9♦"), "Not a valid combination"],
  ])("rejects invalid combination %#", (values, message) => {
    expect(parseCombo(values as Card[])).toEqual({ error: message });
  });
});

describe("combination comparison", () => {
  test("compares singles by rank then suit", () => {
    expect(compareCombo(parsed(cards("4♦")), parsed(cards("3♠")))).toBeGreaterThan(0);
    expect(compareCombo(parsed(cards("8♠")), parsed(cards("8♥")))).toBeGreaterThan(0);
  });

  test("compares pairs by rank then highest suit", () => {
    expect(compareCombo(parsed(cards("7♦", "7♣")), parsed(cards("6♥", "6♠")))).toBeGreaterThan(0);
    expect(compareCombo(parsed(cards("9♦", "9♠")), parsed(cards("9♦", "9♥")))).toBeGreaterThan(0);
  });

  test("compares triples by rank", () => {
    expect(compareCombo(parsed(cards("Q♦", "Q♣", "Q♥")), parsed(cards("J♦", "J♣", "J♠")))).toBeGreaterThan(0);
  });

  test("orders every five-card category", () => {
    const ordered = [
      cards("3♦", "4♣", "5♥", "6♠", "7♦"),
      cards("3♥", "5♥", "8♥", "J♥", "A♥"),
      cards("6♦", "6♣", "6♥", "K♦", "K♣"),
      cards("9♦", "9♣", "9♥", "9♠", "3♦"),
      cards("6♠", "7♠", "8♠", "9♠", "10♠"),
    ].map(parsed);

    for (let index = 1; index < ordered.length; index += 1) {
      expect(compareCombo(ordered[index], ordered[index - 1])).toBeGreaterThan(0);
      expect(compareCombo(ordered[index - 1], ordered[index])).toBeLessThan(0);
    }
  });

  test("compares values within each five-card category", () => {
    expect(compareCombo(parsed(cards("4♦", "5♣", "6♥", "7♠", "8♦")), parsed(cards("3♦", "4♣", "5♥", "6♠", "7♣")))).toBeGreaterThan(0);
    expect(compareCombo(parsed(cards("3♠", "5♠", "8♠", "J♠", "A♠")), parsed(cards("3♥", "5♥", "8♥", "J♥", "K♥")))).toBeGreaterThan(0);
    expect(compareCombo(parsed(cards("7♦", "7♣", "7♥", "3♦", "3♣")), parsed(cards("6♦", "6♣", "6♥", "A♦", "A♣")))).toBeGreaterThan(0);
    expect(compareCombo(parsed(cards("10♦", "10♣", "10♥", "10♠", "3♦")), parsed(cards("9♦", "9♣", "9♥", "9♠", "2♦")))).toBeGreaterThan(0);
    expect(compareCombo(parsed(cards("7♠", "8♠", "9♠", "10♠", "J♠")), parsed(cards("6♥", "7♥", "8♥", "9♥", "10♥")))).toBeGreaterThan(0);
  });

  test("flush compares highest rank before suit, then suit when ranks tie", () => {
    const flush=(rank:Rank,suit:Suit)=>parsed(["3","5","8","J",rank].map(r=>({rank:r as Rank,suit})));
    const diamond= "♦" as Suit, club="♣" as Suit, heart="♥" as Suit, spade="♠" as Suit;
    expect(compareCombo(flush("A",diamond),flush("K",spade))).toBeGreaterThan(0);
    expect(compareCombo(flush("A",heart),flush("A",club))).toBeGreaterThan(0);
    expect(compareCombo(flush("A",spade),flush("A",heart))).toBeGreaterThan(0);
    expect(compareCombo(flush("K",spade),flush("A",diamond))).toBeLessThan(0);
  });

  test("characterizes the current house-rule flush comparison as highest-card-only", () => {
    const first = parsed(cards("3♥", "5♥", "8♥", "J♥", "A♥"));
    const second = parsed(cards("4♥", "6♥", "9♥", "Q♥", "A♥"));
    expect(compareCombo(first, second)).toBe(0);
  });

  test("does not compare incompatible non-five-card types", () => {
    expect(compareCombo(parsed(cards("9♦", "9♣")), parsed(cards("8♠")))).toBeNull();
  });
});

describe("play validation", () => {
  test("requires 3♦ in the opening play and permits a combo containing it", () => {
    expect(validatePlay(cards("3♣"), null, true)).toEqual({ valid: false, reason: "First play must include 3♦" });
    expect(validatePlay(cards("3♦", "3♣"), null, true).valid).toBe(true);
  });

  test("accepts beating plays and rejects equal or lower plays", () => {
    expect(validatePlay(cards("9♦"), cards("8♠"), false).valid).toBe(true);
    expect(validatePlay(cards("8♠"), cards("8♠"), false)).toEqual({ valid: false, reason: "Your play does not beat the previous one" });
    expect(validatePlay(cards("7♠"), cards("8♦"), false).valid).toBe(false);
  });

  test("requires a compatible type except between five-card categories", () => {
    expect(validatePlay(cards("9♦", "9♣"), cards("8♠"), false)).toEqual({
      valid: false,
      reason: "Must play the same combination type as the previous player",
    });
    expect(validatePlay(cards("6♦", "6♣", "6♥", "K♦", "K♣"), cards("3♦", "4♣", "5♥", "6♠", "7♦"), false).valid).toBe(true);
  });

  test("enforces allowed card counts", () => {
    expect(validatePlay([], null, false).valid).toBe(false);
    expect(validatePlay(cards("3♦", "4♣", "5♥", "6♠"), null, false).valid).toBe(false);
    expect(validatePlay(cards("3♦", "4♣", "5♥", "6♠", "7♦", "8♣"), null, false).valid).toBe(false);
  });
});

describe("combination helpers", () => {
  test("generates every combination without changing the source", () => {
    const source = cards("3♦", "4♣", "5♥", "6♠");
    const generated = combinations(source, 2).map((combo) => combo.map(cardKey));
    expect(generated).toHaveLength(6);
    expect(generated).toContainEqual(["3♦", "4♣"]);
    expect(generated).toContainEqual(["5♥", "6♠"]);
    expect(source.map(cardKey)).toEqual(["3♦", "4♣", "5♥", "6♠"]);
    expect(combinations(source, 0)).toEqual([[]]);
    expect(combinations(source, 5)).toEqual([]);
  });

  test("finds the smallest beating pair and triple", () => {
    expect(findSmallestBeatingCombo(cards("5♦", "5♣", "6♦", "6♣", "6♥"), 2, parsed(cards("5♥", "5♠")))?.map(cardKey)).toEqual(["6♦", "6♣"]);
    expect(findSmallestBeatingCombo(cards("6♦", "6♣", "6♥", "8♦"), 3, parsed(cards("5♦", "5♣", "5♥")))?.map(cardKey)).toEqual(["6♦", "6♣", "6♥"]);
    expect(findSmallestBeatingCombo(cards("4♦", "4♣"), 2, parsed(cards("5♦", "5♣")))).toBeNull();
  });

  test("finds the smallest five-card hand that beats the previous play", () => {
    const hand = cards("3♦", "3♣", "6♦", "6♣", "6♥", "7♦", "8♣");
    const result = findSmallestBeating5Card(hand, parsed(cards("3♦", "4♣", "5♥", "6♠", "7♦")));
    expect(result?.map(cardKey).sort()).toEqual(cards("3♦", "3♣", "6♦", "6♣", "6♥").map(cardKey).sort());
    expect(findSmallestBeating5Card(cards("3♦", "4♣", "5♥", "6♠", "7♦"), parsed(cards("4♦", "5♣", "6♥", "7♠", "8♦")))).toBeNull();
  });
});
