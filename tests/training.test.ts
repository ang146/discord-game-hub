import { expect, test, vi } from "vitest";
import { createRound, Episode, terminalOutcome } from "../training/environment";
import { combinations, validatePlay } from "../shared/cardLogic";
import { strength } from "../server/src/botModel";
import * as deals from "../server/src/deal";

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
});

test("switching terminal payouts preserves observations and zero intermediate rewards", () => {
  const standard = new Episode(82);
  const ranked = new Episode(82, "rank");
  for (;;) {
    expect(ranked.observation).toEqual(standard.observation);
    const { seat } = ranked.observation;
    const a = standard.step("easy");
    const b = ranked.step("easy");
    if (a.next === null && b.next === null) {
      expect(b.outcome).toEqual(a.outcome);
      expect(a.outcome.winner).toBe(seat);
      expect(b.rewards[seat]).toBe(5);
      expect(a.rewards[seat]).toBe(3);
      break;
    }
    expect(b).toEqual(a);
    expect(b.rewards).toEqual([0, 0, 0, 0]);
    expect(b).not.toHaveProperty("outcome");
  }
});

test("different hidden deals produce identical actor observations, including candidates", () => {
  const game = createRound(72);
  const actor = game.snapshot("observer").currentTurn;
  const hands = new Map(["0", "1", "2", "3"].map(id => [id, game.snapshot(id).hand]));
  const [a, b] = [...hands.keys()].filter(id => id !== actor);
  const x = hands.get(a)!;
  const y = hands.get(b)!;
  [x[0], y[0]] = [y[0], x[0]];
  const expected = new Episode(72).observation;
  const spy = vi.spyOn(deals, "deal").mockReturnValueOnce(hands);
  try {
    expect(new Episode(1).observation).toEqual(expected);
    expect(spy).toHaveBeenCalledOnce();
  } finally {
    spy.mockRestore();
  }
});

test("seeded headless actions match exhaustive legal sets and independent runtime replay", () => {
  const game = createRound(91);
  const env = new Episode(91);
  expect(env.observation).toEqual(new Episode(91).observation);
  expect(env.observation).not.toEqual(new Episode(92).observation);
  expect(() => env.step(-1)).toThrow("Illegal candidate");
  expect(() => env.step(env.observation.candidates.length)).toThrow("Illegal candidate");

  let free = false;
  while (!game.intermission) {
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
    expect(result.next === null).toBe(game.intermission);
    expect(result.rewards).toEqual(game.intermission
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
