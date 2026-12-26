import { expect, test } from "vitest";
import { actionFeatures, professionalSearch, score, stateFeatures } from "../../server/src/games/big-two/bot/professional";
import type { BotContext } from "../../server/src/games/big-two/bot/botLogic";
import { cards } from "../fixtures/cards";

const previous = cards("3♥");
const ctx: BotContext = {
  level: "professional", actorSeat: 2, hand: cards("3♦", "3♣", "2♠"),
  turnOrder: [8, 9, 3, 1].map((count, i) => ({ count, userId: String(i) })),
  lastPlayed: previous, centerPile: [{ userId: "1", cards: previous }],
  passes: 0, isFirstTurn: false,
};

test("Professional preserves the reference PyTorch v1 scores and cyclic public counts", () => {
  const state = stateFeatures(ctx);
  expect(state.slice(217, 221)).toEqual(Float32Array.from([3, 1, 8, 9], n => n / 13));
  expect(state.slice(104, 108)).toEqual(new Float32Array([0, 0, 0, 1]));
  expect(state[155]).toBe(0);
  const play = { action: "play", cards: cards("2♠") } as const;
  expect(score(actionFeatures(state, play))).toBeCloseTo(11.805982, 4);
  expect(score(actionFeatures(state, { action: "pass" }))).toBeCloseTo(7.560841, 4);
  const search = professionalSearch(ctx);
  while (search.batch()) { /* drain cooperative batches */ }
  expect(search.best()).toEqual(play);
});

test("a takeover cannot reveal another hand or change public features via player identity", () => {
  const turnOrder = ctx.turnOrder.map(({ count }, i) => ({
    count, userId: "bot-" + i, hand: i === 2 ? ctx.hand : cards("A♣"),
  }));
  expect(stateFeatures({ ...ctx, turnOrder })).toEqual(stateFeatures(ctx));
});

test("a local 2-3-4-5-6 opening can finish the round immediately", () => {
  const hand = cards("3♦", "4♠", "5♣", "6♦", "2♥");
  const search = professionalSearch({ ...ctx, hand, isFirstTurn: true, lastPlayed: null, centerPile: [] });
  expect(search.batch()).toBe(false);
  expect(search.best()).toEqual({ action: "play", cards: hand });
});
