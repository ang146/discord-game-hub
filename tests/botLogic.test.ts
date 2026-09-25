import { describe, expect, test } from "vitest";
import { validatePlay } from "../shared/cardLogic";
import type { BotLevel, Card } from "../shared/types";
import { calcBotMove, type BotContext, type BotMove } from "../server/src/botLogic";
import { cardKey, cards } from "./fixtures/cards";

const LEVELS: BotLevel[] = ["easy", "normal", "hard", "professional"];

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
    opponentCounts: [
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

  test("Hard preserves a 2 when a non-power card can beat the single", () => {
    const ctx = context("hard", cards("8♣", "2♦"), cards("7♠"));
    ctx.opponentCounts = [
      { userId: "self", count: 2 },
      { userId: "next", count: 5 },
      { userId: "across", count: 6 },
      { userId: "previous", count: 7 },
    ];
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toEqual(["8♣"]);
  });

  test("Professional uses its strongest single against an immediate threat", () => {
    const ctx = context("professional", cards("8♣", "K♦", "2♦"), cards("7♠"));
    const move = calcBotMove(ctx);
    expectLegalPlay(move, ctx);
    expect(move.cards.map(cardKey)).toEqual(["2♦"]);
  });
});

describe.each(LEVELS)("%s bot safety", (level) => {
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

  test("plays the smallest single in a representative free-turn endgame", () => {
    const ctx = context(level, cards("9♦", "4♠"));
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

describe("known bot-model defects reserved for later work", () => {
  test.todo("Normal and Hard should exclude the acting bot from opponent counts");
  test.todo("Professional should receive an explicit self ID instead of guessing by hand size");
  test.todo("Professional should receive real turn order and return bounded probability estimates");
});
