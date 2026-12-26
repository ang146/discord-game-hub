import { expect, test } from "vitest";
import { validatePlay } from "../../shared/games/big-two/cardLogic";
import { calcBotMove, type BotContext } from "../../server/src/games/big-two/bot/botLogic";
import { unknownCards } from "../../server/src/games/big-two/bot/botModel";
import { planHand } from "../../server/src/games/big-two/bot/botStrategy";
import { rollout, sampleHands, search, seededRandom } from "../../server/src/games/big-two/bot/botSearch";
import { cardKey, cards } from "../fixtures/cards";

function opening(): BotContext {
  return {
    level: "hard", actorSeat: 2, passes: 0, isFirstTurn: true,
    turnOrder: ["a", "b", "bot-2", "d"].map(userId => ({ userId, count: 13 })),
    hand: cards("3♦", "3♥", "4♣", "5♥", "6♦", "7♣", "7♠", "8♥", "J♦", "Q♠", "K♥", "A♦", "2♠"),
    lastPlayed: null, centerPile: [],
  };
}

test("sampled worlds preserve seats, observed sizes and all 52 unique cards including history", () => {
  const ctx = opening();
  ctx.isFirstTurn = false;
  ctx.lastPlayed = cards("6♣");
  ctx.centerPile = [
    { userId: "former", cards: cards("3♣") },
    { userId: "b", cards: ctx.lastPlayed },
  ];
  ctx.turnOrder[0].count--;
  ctx.turnOrder[1].count--;
  const pool = unknownCards(ctx);
  const random = seededRandom(13);
  const first = sampleHands(ctx, pool, random);
  const second = sampleHands(ctx, pool, random);
  expect(first[2]).toEqual(ctx.hand);
  expect(first.map(h => h.length)).toEqual([12, 12, 13, 13]);
  expect(new Set([...first.flat(), ...ctx.centerPile.flatMap(p => p.cards)].map(cardKey)).size).toBe(52);
  expect(second[0]).not.toEqual(first[0]);
  expect(sampleHands(ctx, pool, seededRandom(13))).toEqual(first);
  const decision = search(ctx, 4)!;
  expect(decision.moves).toContainEqual({ action: "pass" });
  expect(decision.moves.some(m => m.action === "play")).toBe(true);
});

test("common-world estimates are reproducible, bounded and never pass or omit 3♦ on opening", () => {
  const ctx = opening();
  const before = structuredClone(ctx);
  const a = search(ctx, 8)!;
  const b = search(ctx, 8)!;
  expect(a.moves.length).toBeGreaterThan(1);
  for (const move of a.moves) {
    expect(move.action === "play" && validatePlay(move.cards, null, true).valid).toBe(true);
  }
  for (let i = 0; i < 8; i++) {
    a.step();
    b.step();
  }
  expect(a.step()).toBe(false);
  expect(a.completed()).toBe(8);
  expect(a.wins.every(w => w >= 0 && w <= 8)).toBe(true);
  expect(a.wins).toEqual(b.wins);
  expect(a.best()).toEqual(a.moves[a.wins.indexOf(Math.max(...a.wins))]);
  expect(ctx).toEqual(before);
});

test("Hard can improve on the Normal lead and keep the ace and two", () => {
  const ctx = opening();
  ctx.actorSeat = 1;
  ctx.hand = cards("8♦", "8♣", "6♠", "K♣", "3♦", "A♥", "7♣", "5♥", "2♦", "10♠", "9♣", "4♥", "4♦");
  const normal = calcBotMove({ ...ctx, level: "normal" });
  const simulation = search(ctx)!;
  while (simulation.batch()) { /* compare the full budget */ }
  expect(simulation.completed()).toBe(96);
  expect(normal).toEqual({ action: "play", cards: cards("A♥", "2♦", "3♦", "4♦", "5♥") });
  expect(simulation.moves[0]).toEqual(normal);
  expect(Math.max(...simulation.wins)).toBeGreaterThan(simulation.wins[0]);
  const move = calcBotMove(ctx);
  expect(move).toEqual(simulation.best());
  expect(move.action === "play" && move.cards.map(c => c.rank)).toEqual(["3", "4", "5", "6", "7"]);
});

test("the third pass returns a free lead to the correct seat across the wrap", () => {
  const plans = [cards("4♥"), cards("5♠"), cards("A♣"), cards("6♥")].map(planHand);
  const top = { type: "single" as const, card: cards("2♠")[0] };
  expect(rollout(plans, 3, 2, top, undefined, [1, 1, 1, 1])).toBe(0);
  expect(rollout(plans, 3, 1, top, undefined, [1, 1, 1, 1])).toBe(1);
});

test("with no samples or inconsistent public counts Hard falls back to Normal", () => {
  const ctx = opening();
  const normal = () => calcBotMove({ ...ctx, level: "normal" });
  expect(search(ctx, 0)!.best()).toEqual(normal());
  ctx.turnOrder[1].count--;
  expect(search(ctx)).toBeNull();
  expect(calcBotMove(ctx)).toEqual(normal());
});
