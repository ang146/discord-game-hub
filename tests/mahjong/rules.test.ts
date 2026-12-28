import { expect, test } from "vitest";
import { buildWall, matchingFlowers, seats, tileCounts, Wall } from "../../server/src/games/mahjong/rules/tiles";
import { winningShapes } from "../../server/src/games/mahjong/rules/hand";
import { passDealer } from "../../server/src/games/mahjong/rules/match";
import { ClaimWindow, discardOptions } from "../../server/src/games/mahjong/rules/claims";
import { chooseDiscard } from "../../server/src/games/mahjong/bot/discard";

function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

test.each([false, true])("seeded wall conserves all tiles to the last draw, flowers=%s", flowers => {
  const expected = buildWall(flowers, random(73));
  expect(expected).toHaveLength(flowers ? 144 : 136);
  expect(tileCounts(expected.filter(t => t < 34)).every(n => n === 4)).toBe(true);
  expect(expected.filter(t => t >= 34).sort()).toEqual(flowers ? [34,35,36,37,38,39,40,41] : []);
  const wall = new Wall(flowers, random(73));
  while (expected.length) {
    const replacement = expected.length % 3 === 0;
    expect(wall.remaining).toBe(expected.length);
    expect(wall.draw(replacement)).toBe(replacement ? expected.pop() : expected.shift());
  }
  expect(wall.draw()).toBeUndefined();
  expect(wall.draw(true)).toBeUndefined();
});

test("both flower groups follow seat wind and duplicate physical flowers are rejected", () => {
  for (const wind of seats) expect(matchingFlowers([34 + wind, 38 + wind], wind)).toBe(2);
  expect(matchingFlowers([35, 36], 0)).toBe(0);
  expect(() => matchingFlowers([35, 35], 1)).toThrow();
});

test("enumerates distinct standard decompositions alongside seven pairs", () => {
  const tiles = [0,0,1,1,2,2,3,3,4,4,5,5,6,6];
  const shapes = winningShapes(tiles, 0, "distinctPairs");
  expect(shapes.filter(s => s.kind === "standard").map(s => s.pair)).toEqual([0,3,6]);
  expect(shapes).toContainEqual({ kind: "sevenPairs" });
  expect(winningShapes([...tiles].reverse(), 0, "distinctPairs")).toEqual(shapes);
});

test("triplets and runs sharing the same starting tile do not duplicate a decomposition", () => {
  const shapes = winningShapes([0,0,0,0,1,2,27,27], 2, "distinctPairs");
  expect(shapes).toHaveLength(1);
  expect(shapes[0]).toMatchObject({ pair: 27, sets: [{ kind: "triplet" }, { kind: "sequence" }] });
});

test("explicit seven-pair policy, no open seven pairs", () => {
  const tiles = [27,27,27,27,28,28,29,29,30,30,31,31,32,32];
  expect(winningShapes(tiles, 0, "twoPairs")).toEqual([{ kind: "sevenPairs" }]);
  expect(winningShapes(tiles, 0, "distinctPairs")).toEqual([]);
  expect(winningShapes(tiles, 1, "twoPairs")).toEqual([]);
});

test("declared kongs use one slot, honors and suit boundaries cannot form runs", () => {
  expect(winningShapes([33,33], 4, "distinctPairs")).toHaveLength(1);
  expect(winningShapes([7,8,9,33,33], 3, "distinctPairs")).toEqual([]);
  expect(winningShapes([27,28,29,33,33], 3, "distinctPairs")).toEqual([]);
  expect(winningShapes([24,25,26,33,33], 3, "distinctPairs")).toHaveLength(1);
  expect(() => tileCounts([0,0,0,0,0])).toThrow();
  for (const invalid of [-1, 1.5, 34, NaN]) expect(() => tileCounts([invalid])).toThrow();
});

const empty = { concealed: [], canWin: false };
const chow = { concealed: [0,1,3,4], canWin: false };
const pung = { concealed: [2,2], canWin: false };
const win = { concealed: [2], canWin: true };

test("only the next player may chow, with all possible starts and no cross-suit runs", () => {
  expect(discardOptions(3, 0, 2, chow, true)).toEqual([0,1,2].map(first => ({ kind: "chow", first })));
  expect(discardOptions(3, 1, 2, chow, true)).toEqual([]);
  expect(discardOptions(3, 3, 2, win, true)).toEqual([]);
  expect(discardOptions(0, 1, 9, { ...empty, concealed: [7,8] }, true)).toEqual([]);
});

test("discard kong requires a replacement, pung remains available", () => {
  const hand = { concealed: [2,2,2], canWin: false };
  expect(discardOptions(3, 2, 2, hand, true)).toEqual([{ kind: "kong" }, { kind: "pung" }]);
  expect(discardOptions(3, 2, 2, hand, false)).toEqual([{ kind: "pung" }]);
});

test("last discard only offers an actual win, not chow or pung", () => {
  const pending = ClaimWindow.open(3,2,{0:chow,1:pung,2:win,3:empty},false,0,{winOnly:true})!;
  expect(pending.options(0,0)).toEqual([]);
  expect(pending.options(1,0)).toEqual([]);
  expect(pending.options(2,0)).toEqual([{kind:"win"}]);
  expect(pending.respond(1,{kind:"pung"},10)).toBe(false);
  expect(pending.respond(2,{kind:"win"},20)).toBe(true);
  expect(pending.result(20)).toEqual({seat:2,claim:{kind:"win"}});
  expect(ClaimWindow.open(3,2,{0:chow,1:pung,2:empty,3:empty},false,0,{winOnly:true})).toBeNull();
});

test("no eligible claim skips the window, all passes finish early", () => {
  const hands = { 0: empty, 1: empty, 2: empty, 3: empty };
  expect(ClaimWindow.open(3, 2, hands, true, 0)).toBeNull();
  const pending = ClaimWindow.open(3, 2, { ...hands, 0: chow }, true, 0)!;
  expect(pending.respond(0, { kind: "pass" }, 10)).toBe(true);
  expect(pending.result(10)).toBeNull();
});

test("private offers, illegal and duplicate replies, priority and exact expiry", () => {
  const pending = ClaimWindow.open(3, 2, { 0: chow, 1: pung, 2: win, 3: empty }, true, 50)!;
  expect(pending.deadline).toBe(6050);
  expect(pending.options(3, 60)).toEqual([]);
  expect(pending.options(2, 4500)).toContainEqual({kind:"win"});
  expect(pending.respond(3, { kind: "pass" }, 60)).toBe(false);
  expect(pending.respond(0, { kind: "chow", first: 4 }, 60)).toBe(false);
  expect(pending.respond(1, { kind: "win" }, 60)).toBe(false);
  expect(pending.respond(0, { kind: "chow", first: 1 }, 70)).toBe(true);
  expect(pending.respond(0, { kind: "pass" }, 71)).toBe(false);
  expect(pending.respond(1, { kind: "pung" }, 6049)).toBe(true);
  expect(pending.result(6049)).toBeUndefined();
  expect(pending.respond(2, { kind: "win" }, 6050)).toBe(false);
  expect(pending.result(6050)).toEqual({ seat: 1, claim: { kind: "pung" } });
});

test("截糊 follows seat order across seat zero even when the farther player replies first", () => {
  const pending = ClaimWindow.open(2, 2, { 0: win, 1: empty, 2: empty, 3: win }, true, 0)!;
  pending.respond(0, { kind: "win" }, 5);
  expect(pending.result(5)).toBeUndefined();
  pending.respond(3, { kind: "win" }, 120);
  expect(pending.result(120)).toEqual({ seat: 3, claim: { kind: "win" } });
});

test("claim priority is independent of reply order: win over pung, and pung or kong over chow", () => {
  const winPriority = ClaimWindow.open(3,2,{0:chow,1:pung,2:win,3:empty},true,0)!;
  expect(winPriority.respond(0,{kind:"chow",first:1},100)).toBe(true);
  expect(winPriority.respond(1,{kind:"pung"},200)).toBe(true);
  expect(winPriority.result(200)).toBeUndefined();
  expect(winPriority.respond(2,{kind:"win"},5500)).toBe(true);
  expect(winPriority.result(5500)).toEqual({seat:2,claim:{kind:"win"}});
  for (const kind of ["pung","kong"] as const) {
    const hands = {0:chow,1:{concealed:kind==="kong"?[2,2,2]:[2,2],canWin:false},2:empty,3:empty};
    const pending = ClaimWindow.open(3,2,hands,true,0)!;
    expect(pending.respond(0,{kind:"chow",first:1},100)).toBe(true);
    expect(pending.result(100)).toBeUndefined();
    expect(pending.respond(1,{kind},5000)).toBe(true);
    expect(pending.result(5000)).toEqual({seat:1,claim:{kind}});
  }
});

test.each([1, 2, 4] as const)("only the last dealer passing completes circle %i", circles => {
  for (const seat of seats) {
    const next = passDealer(seat, circles - 1, circles);
    expect(next.finished).toBe(seat === 3);
    expect(next.dealer).toBe((seat + 1) % 4);
  }
});

test("discard bot uses live copies from its own tiles and public counts only", () => {
  const concealed = [0,1,2,27,28];
  const view = { concealed, declared: 3, visible: [27,27,27] };
  expect(chooseDiscard(view, "distinctPairs")).toBe(27);
  expect(chooseDiscard({ ...view, visible: [28,28,28] }, "distinctPairs")).toBe(28);
  const alternateWorld = { ...view, opponents: [[28,28]], wall: [28] };
  expect(chooseDiscard(alternateWorld, "distinctPairs")).toBe(27);
  expect(concealed).toEqual([0,1,2,27,28]);
});
