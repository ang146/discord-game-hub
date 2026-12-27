import { expect, test } from "vitest";
import { basePoints, payout } from "../../server/src/games/mahjong/rules/payout";
import { evaluateWin } from "../../server/src/games/mahjong/rules/scoring";

function score(minimum: 0 | 5, cap: 4 | "unlimited") {
  return evaluateWin({
    concealed: [0,0,1,1,2,2,3,3,4,4,5,5,9], tile: 9, melds: [],
    source: "discard", seatWind: 0, roundWind: 0,
  }, { minimum, cap, profile: "research", pairs: "distinctPairs", smallWinds: "fixed10", fourConcealed: false });
}
const half = { ladder: "half", discard: "half" } as const;

test("integer ladders through the midpoint steps, 30 fan and uncapped values", () => {
  expect(Array.from({ length: 11 }, (_, i) => basePoints(i,"half")))
    .toEqual([1n,2n,4n,8n,16n,24n,32n,48n,64n,96n,128n]);
  expect(basePoints(5,"full")).toBe(32n);
  expect(basePoints(30,"full")).toBe(1073741824n);
  expect(basePoints(55,"full")).toBe(36028797018963968n);
  expect(() => basePoints(-1,"half")).toThrow();
  expect(() => basePoints(4.5,"half")).toThrow();
});

test("minimum uses intrinsic fan, payment uses capped fan", () => {
  const win = score(5,4)!;
  expect(win).toMatchObject({ intrinsic: 7, payable: 4 });
  expect(payout({ kind:"discard", winner:1, from:3, score:win },half)).toEqual([-16n,64n,-16n,-32n]);
  expect(payout({ kind:"exhausted" },half)).toEqual([0n,0n,0n,0n]);
});

test.each(["discard","robKong"] as const)("%s charges the source seat under either payment mode", kind => {
  const win = { kind, winner:2, from:0, score:score(0,"unlimited")! } as const;
  expect(payout(win, half)).toEqual(kind==="robKong"?[-288n,0n,288n,0n]:[-96n,-48n,192n,-48n]);
  expect(payout(win, { ladder:"full", discard:"full" })).toEqual(kind==="robKong"?[-768n,0n,768n,0n]:[-512n,0n,512n,0n]);
  expect(() => payout({ ...win, from:2 },half)).toThrow();
});

test("every self-draw loser pays twice the base regardless of discard mode", () => {
  const win = { kind:"selfDraw", winner:3, score:score(0,"unlimited")! } as const;
  for (const discard of ["half","full"] as const) {
    const points = payout(win, { ladder:"half", discard });
    expect(points).toEqual([-96n,-96n,-96n,288n]);
    expect(points.reduce((a,b) => a+b)).toBe(0n);
  }
});
