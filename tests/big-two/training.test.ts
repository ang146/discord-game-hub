import { expect, test, vi } from "vitest";
import { createRound, Episode, terminalOutcome } from "../../training/big-two/environment";
import { combinations, validatePlay } from "../../shared/games/big-two/cardLogic";
import { strength } from "../../server/src/games/big-two/bot/botModel";
import { planHand } from "../../server/src/games/big-two/bot/botStrategy";
import * as deals from "../../server/src/games/big-two/rules/deal";

test.each([
  { counts: [8, 2, 0, 4], ranks: [4, 2, 1, 3], rewards: [-1, 1, 5, 0] },
  { counts: [2, 0, 9, 2], ranks: [2.5, 1, 4, 2.5], rewards: [0.5, 5, -1, 0.5] },
  { counts: [0, 7, 1, 7], ranks: [1, 3.5, 2, 3.5], rewards: [5, -0.5, 1, -0.5] },
  { counts: [4, 4, 4, 0], ranks: [3, 3, 3, 1], rewards: [0, 0, 0, 5] },
])("terminal ranking by remaining cards $counts", ({ counts, ranks, rewards }) => {
  const winner = counts.indexOf(0);
  const outcome = { winner, remaining: counts, ranks };
  expect(terminalOutcome(counts, "rank")).toEqual({ outcome, rewards });
  expect(terminalOutcome(counts)).toEqual({ outcome, rewards: counts.map(n => n ? -1 : 3) });
  const cards = terminalOutcome(counts, "cards");
  expect(cards.outcome).toEqual(outcome);
  expect(cards.rewards).toEqual(counts.map(n => n ? -n : counts.reduce((a, b) => a + b, 0)));
  expect(cards.rewards.reduce((a, b) => a + b, 0)).toBe(0);
});

test("switching terminal payouts preserves observations and zero intermediate rewards", () => {
  const standard = new Episode(82);
  const ranked = new Episode(82, "rank");
  const cards = new Episode(82, "cards");
  for (;;) {
    expect(ranked.observation).toEqual(standard.observation);
    const { seat } = ranked.observation;
    const a = standard.step("easy");
    const b = ranked.step("easy");
    const c = cards.step("easy");
    expect(c.next).toEqual(a.next);
    if (a.next === null && b.next === null) {
      expect(b.outcome).toEqual(a.outcome);
      expect(a.outcome.winner).toBe(seat);
      expect(c.rewards).toEqual(terminalOutcome(a.outcome.remaining, "cards").rewards);
      expect(b.rewards[seat]).toBe(5);
      expect(a.rewards[seat]).toBe(3);
      break;
    }
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(b.rewards).toEqual([0, 0, 0, 0]);
    expect(b).not.toHaveProperty("outcome");
  }
});

test.each([1, 2] as const)("v%i observations are invariant to hidden deals", version => {
  const game = createRound(72);
  const actor = game.snapshot("observer").currentTurn;
  const hands = new Map(["0", "1", "2", "3"].map(id => [id, game.snapshot(id).hand]));
  const [a, b] = [...hands.keys()].filter(id => id !== actor);
  const x = hands.get(a)!;
  const y = hands.get(b)!;
  [x[0], y[0]] = [y[0], x[0]];
  const expected = new Episode(72, "rank", version).observation;
  const spy = vi.spyOn(deals, "deal").mockReturnValueOnce(hands);
  try {
    expect(new Episode(1, "rank", version).observation).toEqual(expected);
    expect(spy).toHaveBeenCalledOnce();
  } finally {
    spy.mockRestore();
  }
});

test("v2 rotates public history and distinguishes passed turns from earlier plays", () => {
  const env = new Episode(91, "rank", 2);
  const open = env.observation.candidates.findIndex(c => c[52] === 1 / 5);
  env.step(open);
  // The opener is now the third opponent, with one single played.
  expect(env.observation.state.slice(411, 416)).toEqual([0, 1/13, 0, 1/5, 1]);
  expect(env.observation.state.slice(437, 442)).toEqual([0, 0, 0, 1, 0]);
  for (let i = 0; i < 3; i++) {
    const pass = env.observation.candidates.findIndex(c => c[62]);
    expect(env.observation.candidates[pass][88]).toBe(+(i === 2));
    env.step(pass);
    expect(env.observation.state.slice(411, 415)).toEqual([1/52, 0, 1, 0]);
  }
  expect(env.observation.state.slice(437, 442)).toEqual([1, 0, 0, 0, 1]);
  expect(env.observation.candidates.some(c => c[62])).toBe(false);
});

test("v2 candidates preserve legal order, exact residual partitions and public controls", () => {
  const game = createRound(91);
  const base = new Episode(91);
  const enhanced = new Episode(91, "rank", 2);
  const statuses = new Set<number>();
  while (!game.roundOver) {
    const { state, candidates, seat } = enhanced.observation;
    const view = game.snapshot(String(seat));
    const { hand, centerPile, currentTurn, runtimeId, round, turn } = view;
    expect(state.slice(0, 371)).toEqual(base.observation.state);
    expect(candidates.map(c => c.slice(0, 63))).toEqual(base.observation.candidates);
    const played = centerPile.flatMap(p => p.cards.map(strength));
    const own = hand.map(strength);
    for (const [i, id] of [51, 50].entries()) {
      const status = own.includes(id) ? 0 : played.includes(id) ? 1 : 2;
      statuses.add(status);
      expect(state.slice(431+i*3, 434+i*3)).toEqual([0,1,2].map(k => +(status === k)));
    }
    for (const c of candidates) {
      const left = hand.filter(card => !c[strength(card)]);
      const plan = planHand(left);
      expect(c.slice(63, 76)).toEqual(Array.from({length: 13}, (_, i) =>
        left.filter(card => Math.floor(strength(card)/4) === i).length / 4));
      expect(c[76]).toBe(left.length / 13);
      expect(c[77]).toBe(plan.turns(plan.full) / 13);
      expect(c[86]).toBeGreaterThanOrEqual(0);
      expect(c[86]).toBeLessThanOrEqual(1);
      if (c[51] && c[52] === 1/5) expect(c.slice(85, 87)).toEqual([1, 0]);
    }
    const { action } = base.step("easy");
    const chosen = candidates[action];
    const move = chosen[62] ? { action: "pass" } :
      { action: "play", cards: hand.filter(card => chosen[strength(card)]) };
    expect(game.act(currentTurn, { roomId: "offline", runtimeId, round, turn, ...move })).toBe(true);
    expect(enhanced.step(action).next === null).toBe(game.roundOver);
  }
  expect(statuses.size).toBe(3);
});

test("seeded headless actions match exhaustive legal sets and independent runtime replay", () => {
  const game = createRound(91);
  const env = new Episode(91);
  expect(env.observation).toEqual(new Episode(91).observation);
  expect(env.observation).not.toEqual(new Episode(92).observation);
  expect(() => env.step(-1)).toThrow("Illegal candidate");
  expect(() => env.step(env.observation.candidates.length)).toThrow("Illegal candidate");

  let free = false;
  while (!game.roundOver) {
    const { seat, candidates, state } = env.observation;
    const view = game.snapshot(String(seat));
    const { hand, currentTurn, firstTurn, freeTurn, turn, round, runtimeId } = view;
    expect(currentTurn).toBe(String(seat));
    expect(turn).toBeLessThan(208);
    const last = freeTurn ? null : view.centerPile.at(-1)?.cards ?? null;
    free ||= freeTurn;
    const valid = [1, 2, 3, 5].flatMap(size => combinations(hand, size))
      .filter(cards => validatePlay(cards, last, firstTurn).valid)
      .map(cards => cards.map(strength).sort((a, b) => a - b).join(","));
    if (last) valid.push("pass");
    const keys = candidates.map(c => c.at(-1) ? "pass" :
      c.slice(0, 52).flatMap((bit, i) => bit ? [i] : []).join(","));
    expect(keys.slice().sort()).toEqual(valid.sort());
    expect(state.slice(0, 52).filter(Boolean)).toHaveLength(hand.length);
    // Force three passes after the opener, then play out the full game.
    const result = env.step(turn >= 1 && turn <= 3 ? keys.indexOf("pass") : "easy");
    const choice = candidates[result.action];
    const move = choice.at(-1) ? { action: "pass" } :
      { action: "play", cards: hand.filter(card => choice[strength(card)]) };
    expect(game.act(currentTurn, { roomId: "offline", runtimeId, turn, round, ...move })).toBe(true);
    expect(result.next === null).toBe(game.roundOver);
    expect(result.rewards).toEqual(game.roundOver
      ? [0, 1, 2, 3].map(i => i === seat ? 3 : -1) : [0, 0, 0, 0]);
  }
  expect(free).toBe(true);
  expect(() => env.step(0)).toThrow("Finished");
});

test.each(["normal", "hard"] as const)("%s teacher selects a legal opening move", level => {
  const env = new Episode(7);
  const { candidates } = env.observation;
  const { action } = env.step(level);
  expect(candidates[action][0]).toBe(1); // diamond three
});
