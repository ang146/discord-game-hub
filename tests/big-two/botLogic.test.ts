import { describe, expect, test } from "vitest";
import { validatePlay } from "../../shared/games/big-two/cardLogic";
import { BOT_LEVELS, type BotLevel } from "../../shared/platform/types";
import type { Card } from "../../shared/games/big-two/types";
import { calcBotMove, type BotContext, type BotMove } from "../../server/src/games/big-two/bot/botLogic";
import { beatProbability, opponents, unknownCards } from "../../server/src/games/big-two/bot/botModel";
import { planHand } from "../../server/src/games/big-two/bot/botStrategy";
import { cardKey, cards } from "../fixtures/cards";

function context(
  level: BotLevel,
  hand: Card[],
  lastPlayed: Card[] | null = null,
  isFirstTurn = false,
): BotContext {
  return {
    hand,
    lastPlayed,
    isFirstTurn,
    level,
    actorSeat: 0,
    passes: 0,
    turnOrder: [
      { userId: "self", count: hand.length },
      { userId: "next", count: 1 },
      { userId: "across", count: 8 },
      { userId: "previous", count: 9 },
    ],
    centerPile: lastPlayed ? [{ userId: "previous", cards: lastPlayed }] : [],
  };
}

function expectLegalPlay(
  move: BotMove,
  ctx: BotContext,
): asserts move is Extract<BotMove, { action: "play" }> {
  expect(move.action).toBe("play");
  if (move.action !== "play") throw new Error("Expected the bot to play");

  const available = [...ctx.hand];
  for (const selected of move.cards) {
    const index = available.findIndex((candidate) => cardKey(candidate) === cardKey(selected));
    expect(index, `${cardKey(selected)} must belong to the bot hand`).toBeGreaterThanOrEqual(0);
    available.splice(index, 1);
  }

  expect(validatePlay(move.cards, ctx.lastPlayed, ctx.isFirstTurn)).toMatchObject({ valid: true });
}

describe("Easy bot", () => {
  test("leads the smallest card on a free turn", () => {
    const ctx = context("easy", cards("K♠", "4♣", "9♦"));
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toEqual(["4♣"]);
  });

  test("chooses the smallest legal response", () => {
    const ctx = context("easy", cards("K♠", "8♣", "10♦"), cards("7♠"));
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toEqual(["8♣"]);
  });
});

describe("representative strategic behavior", () => {
  test("Normal extends the required opening card into an available pair", () => {
    const ctx = context("normal", cards("3♦", "3♣", "7♥", "9♠", "K♦"), null, true);
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toEqual(["3♦", "3♣"]);
  });

  test("Normal preserves a 2 when a non-power card can beat the single", () => {
    const ctx = context("normal", cards("8♣", "2♦"), cards("7♠"));
    ctx.turnOrder = [
      { userId: "self", count: 2 },
      { userId: "next", count: 5 },
      { userId: "across", count: 6 },
      { userId: "previous", count: 7 },
    ];
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toEqual(["8♣"]);
  });

  test("Hard uses its strongest single against an immediate threat", () => {
    const ctx = context("hard", cards("8♣", "K♦", "2♦"), cards("7♠"));
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toEqual(["2♦"]);
  });
});

describe.each(BOT_LEVELS)("%s bot safety", (level) => {
  test.each([
    { hand: cards("3♦", "3♠"), first: true },
    { hand: cards("5♦", "5♣", "5♥"), first: false },
    { hand: cards("3♦", "4♥", "5♣", "6♣", "7♠"), first: true },
    { hand: cards("A♦", "A♥"), first: false, previous: cards("K♦", "K♠") },
  ])("immediately wins with $hand", ({ hand, first, previous }) => {
    const ctx = context(level, hand, previous, first);
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards).toHaveLength(hand.length);
  });

  test("doesn't claim a win with a weaker pair or a mismatched shape", () => {
    const hand = cards("5♦", "5♠");
    expect(calcBotMove(context(level, hand, cards("6♣", "6♥")))).toEqual({ action: "pass" });
    const ctx = context(level, hand, cards("3♥"));
    const move = calcBotMove(ctx);
    if (move.action === "play") expectLegalPlay(move, ctx);
  });

  test("opens with a legal play containing 3♦", () => {
    const ctx = context(level, cards("3♦", "3♣", "7♥", "9♠", "K♦"), null, true);
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toContain("3♦");
  });

  test("responds legally to a single", () => {
    const ctx = context(level, cards("8♣", "K♦", "2♦"), cards("7♠"));
    expectLegalPlay(calcBotMove(ctx), ctx);
  });

  test("responds legally to a pair", () => {
    const ctx = context(level, cards("6♦", "6♣", "K♦"), cards("5♥", "5♠"));
    expectLegalPlay(calcBotMove(ctx), ctx);
  });

  test("responds legally to a triple", () => {
    const ctx = context(level, cards("6♦", "6♣", "6♥", "K♦"), cards("5♦", "5♣", "5♥"));
    expectLegalPlay(calcBotMove(ctx), ctx);
  });

  test("responds legally to a five-card combination", () => {
    const ctx = context(
      level,
      cards("3♦", "3♣", "6♦", "6♣", "6♥"),
      cards("3♥", "4♣", "5♥", "6♠", "7♦"),
    );
    expectLegalPlay(calcBotMove(ctx), ctx);
  });

  test("passes when no valid response exists", () => {
    const ctx = context(level, cards("3♦", "4♣", "9♥"), cards("2♠"));
    expect(calcBotMove(ctx)).toEqual({ action: "pass" });
  });

  test("leads the smaller of two singles when no opponent is close to winning", () => {
    const ctx = context(level, cards("9♦", "4♠"));
    ctx.turnOrder[1].count = 7;
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toEqual(["4♠"]);
  });

  test("uses a 2 when it is the only response to a higher ace", () => {
    const ctx = context(level, cards("3♦", "2♦"), cards("A♠"));
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toEqual(["2♦"]);
  });
});

describe("whole-hand planning", () => {
  test("overlapping straights cannot be counted as disjoint plays", () => {
    const plan = planHand(cards("3♦", "4♠", "5♥", "6♣", "7♠", "8♦", "9♣"));
    expect(plan.groups.filter(g => g.cards.length === 5)).toHaveLength(3);
    expect(plan.turns(plan.full)).toBe(3);
  });

  test("Normal keeps two disjoint five-card plays instead of breaking a flush", () => {
    const ctx = context("normal", cards("3♦", "4♣", "5♥", "6♠", "7♦", "3♣", "6♣", "9♣", "J♣", "A♣"), null, true);
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards).toHaveLength(5);
    expect(validatePlay(ctx.hand.filter(c => !move.cards.includes(c)), null, false).valid).toBe(true);
  });

  test.each(["normal", "hard"] as const)("%s can split a pair without adding a turn", level => {
    const ctx = context(level, cards("6♣", "6♥", "4♠"), cards("5♥"));
    ctx.turnOrder[1].count = 7;
    expect(calcBotMove(ctx)).toEqual({ action: "play", cards: cards("6♣") });
  });

  test.each(["normal", "hard"] as const)("%s passes to keep an intact straight", level => {
    const ctx = context(level, cards("4♣", "5♥", "6♠", "7♦", "8♣"), cards("7♥"));
    ctx.turnOrder[1].count = 7;
    expect(calcBotMove(ctx)).toEqual({ action: "pass" });
  });

  test("Normal leads a pair past a one-card player or blocks with its highest single", () => {
    const ctx = context("normal", cards("4♣", "7♥", "7♠", "J♦"));
    expect(calcBotMove(ctx)).toEqual({ action: "play", cards: cards("7♥", "7♠") });
    expect(calcBotMove(context("normal", cards("4♠", "9♦"))))
      .toEqual({ action: "play", cards: cards("9♦") });
  });

  test("Normal recognizes an unbeatable ace only after higher cards have appeared", () => {
    const ctx = context("normal", cards("5♥", "A♠"));
    ctx.turnOrder[1].count = 6;
    expect(calcBotMove(ctx)).toEqual({ action: "play", cards: cards("5♥") });
    for (const c of cards("2♦", "2♣", "2♥", "2♠")) ctx.centerPile.push({ userId: "across", cards: [c] });
    expect(calcBotMove(ctx)).toEqual({ action: "play", cards: cards("A♠") });
  });

  test("Normal takes control with the top pair to go out on the next lead", () => {
    const ctx = context("normal", cards("5♥", "2♣", "2♠"));
    ctx.turnOrder[1].count = 6;
    expect(calcBotMove(ctx)).toEqual({ action: "play", cards: cards("2♣", "2♠") });
  });

  test("Normal stops a one-card leader after two passes, even at the cost of a straight", () => {
    const ctx = context("normal", cards("4♣", "5♥", "6♠", "7♦", "8♣"), cards("7♥"));
    ctx.passes = 2;
    ctx.centerPile[0].userId = "replaced human";
    expect(calcBotMove(ctx)).toEqual({ action: "play", cards: cards("8♣") });
  });
});

describe("public opponent model", () => {
  test("a short hand held by the actor alone is not an opponent threat", () => {
    const ctx = context("normal", cards("4♣"));
    ctx.turnOrder[1].count = 7;
    expect(opponents(ctx).map(o => o.count)).toEqual([7, 8, 9]);
  });

  test("rotates around the acting seat even with identical counts and a replacement controller", () => {
    const ctx = context("hard", cards("8♦", "K♠"));
    ctx.actorSeat = 2;
    ctx.turnOrder = ["a", "b", "bot-2", "d"].map(userId => ({ userId, count: 2 }));
    expect(opponents(ctx).map(o => o.userId)).toEqual(["d", "a", "b"]);
    ctx.actorSeat = 3;
    expect(opponents(ctx)[0].userId).toBe("a");
  });

  test("uses only unseen cards, counting the latest public play once", () => {
    const ctx = context("hard", cards("8♦", "K♠"), cards("6♠"));
    ctx.centerPile.unshift({ userId: "former occupant", cards: cards("4♣", "4♥") });
    const unknown = unknownCards(ctx).map(cardKey);
    expect(new Set(unknown).size).toBe(47);
    expect(unknown.filter(key => ["8♦", "K♠", "4♣", "4♥", "6♠"].includes(key))).toEqual([]);
  });

  test("probability of at least one beater stays bounded even for multiple beaters", () => {
    const unseen = cards("4♦", "6♥", "K♠", "A♦");
    const [eight] = cards("8♣");
    expect(beatProbability(unseen, eight, 2)).toBeCloseTo(5 / 6);
    expect(beatProbability(unseen, eight, 3)).toBe(1);
    expect(beatProbability(unseen, cards("2♠")[0], 4)).toBe(0);
    expect(beatProbability(unseen, eight, 0)).toBe(0);
  });
});
