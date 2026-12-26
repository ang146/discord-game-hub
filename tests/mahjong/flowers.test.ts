import { expect, test } from "vitest";
import { MahjongHand } from "../../server/src/games/mahjong/runtime/hand";
import { buildWall, seats, tileCounts, type Seat } from "../../server/src/games/mahjong/rules/tiles";
import { evaluateFlowers, evaluateWin, type FlowerRules } from "../../server/src/games/mahjong/rules/scoring";

const rules: FlowerRules = { minimum: 3, cap: "unlimited", sevenBypassesMinimum: false };
const seven = { 0:34, 4:35, 8:36, 12:37, 16:38, 20:39, 24:40 };

// Specify physical positions while exercising the real shuffle and both draw directions.
function shuffle(fixed: Record<number, number>) {
  const pool = buildWall(true, () => 0.999);
  const rest = [...pool];
  for (const tile of Object.values(fixed)) {
    const index = rest.indexOf(tile);
    if (index < 0) throw new Error("Impossible fixture");
    rest.splice(index, 1);
  }
  const wall = pool.map((_, i) => fixed[i] ?? rest.shift()!);
  let i = pool.length - 1;
  return () => {
    const j = pool.indexOf(wall[i]);
    if (j < 0 || j > i) throw new Error("Invalid permutation");
    [pool[i], pool[j]] = [pool[j], pool[i]];
    return (j + 0.5) / (i-- + 1);
  };
}

function conserved(game: MahjongHand) {
  const view = game.view(null, 0);
  const tiles = seats.flatMap(s => game.view(s, 0).concealed)
    .concat(view.melds.flat(2).flatMap(m => m.tiles), view.river.map(r => r.tile));
  const flowers = view.flowers.flat();
  expect(new Set(flowers).size).toBe(flowers.length);
  expect(tiles.length + flowers.length + view.remaining).toBe(144);
  const counts = tileCounts(tiles);
  if (!view.remaining) expect(counts.every(n => n === 4)).toBe(true);
}

test("initial replacements run from dealer clockwise, finishing chains from the tail", () => {
  const game = new MahjongHand(3, shuffle({0:34,1:35,4:36,143:37,142:28,141:29,140:30}), () => false, rules);
  const view = game.view(null, 0);
  expect(view).toMatchObject({ phase: "draw", seat: 3, counts: [13,13,13,13], remaining: 88, concealed: [] });
  expect(view.flowers).toEqual([[35],[],[],[34,36,37]]);
  expect(game.view(3, 0).concealed.slice(-2)).toEqual([28,29]);
  expect(game.view(0, 0).concealed.at(-1)).toBe(30);
  view.flowers[3].pop();
  conserved(game);
});

test("ordinary front draw replaces multiple flowers and passes dealer-relative facts into both win checks", () => {
  const game = new MahjongHand(2, shuffle({1:35,143:1,52:34,142:38,141:23,53:17}),
    (seat, _, __, ___, from, context) => {
      if (seat === 2 && from === 2) expect(context).toEqual({ seatWind: 0, flowers: [34,38] });
      if (seat === 3 && from === 2) expect(context).toEqual({ seatWind: 1, flowers: [35] });
      return false;
    }, rules);
  game.draw(2);
  expect(game.view(2, 0).concealed.at(-1)).toBe(23);
  expect(game.selfDrawWin(2)).toBe(false);
  expect(game.discard(2, 34, 0)).toBe(false);
  game.discard(2, 23, 0);
  game.advance(1500);
  expect(game.draw(3)).toBe(true);
  expect(game.view(3, 1500).concealed.at(-1)).toBe(17);
  conserved(game);
});

test("seven during deal waits only for its owner and ends for exactly three", () => {
  const game = new MahjongHand(1, shuffle({ ...seven,143:41 }), () => false, rules);
  expect(game.view(null, 0)).toMatchObject({ phase: "seven", seat: 1, remaining: 92 });
  expect(game.draw(1)).toBe(false);
  expect(game.decideSeven(2, true)).toBe(false);
  expect(game.decideSeven(1, true)).toBe(true);
  expect(game.decideSeven(1, false)).toBe(false);
  expect(game.view(null, 0).flowerScore).toEqual({
    shape: { kind: "flowers", count: 7 }, intrinsic: 3, payable: 3, fixed: true,
    awards: [{ name: "七花糊", fan: 3 }],
  });
  conserved(game);
});

test("declining seven during initial replacement resumes the same seat and then deals to the next", () => {
  const game = new MahjongHand(3, shuffle({ ...seven,24:1,143:40,1:41 }), () => false, rules);
  expect(game.view(3, 0).phase).toBe("seven");
  expect(game.decideSeven(3, false)).toBe(true);
  expect(game.view(3, 0)).toMatchObject({ phase: "draw", seat: 3, remaining: 84, counts: [13,13,13,13] });
  conserved(game);
});

test.each([true, false])("seven during play can chase an automatic eight or finish the draw (eight=%s)", eight => {
  const game = new MahjongHand(0, shuffle({ ...seven,24:1,52:40,137:eight ? 41 : 22,136:eight ? 22 : 41 }),
    () => false, { ...rules, cap: 4 });
  game.draw(0);
  expect(game.view(0, 0).phase).toBe("seven");
  expect(game.selfDrawWin(0)).toBe(false);
  expect(game.decideSeven(0, false)).toBe(true);
  const view = game.view(0, 0);
  if (eight) {
    expect(view).toMatchObject({ phase: "win", flowerScore: {
      intrinsic: 8, payable: 4, awards: [{ name: "八大花糊", fan: 8 }],
    } });
    expect(game.draw(0)).toBe(false);
  } else {
    expect(view.phase).toBe("discard");
    expect(view.concealed.at(-1)).toBe(22);
  }
  conserved(game);
});

test("eight dealt at once is mandatory and seven below minimum depends on explicit policy", () => {
  const strict = { ...rules, minimum: 5 } as const;
  const game = new MahjongHand(0, shuffle({ ...seven,28:41 }), () => false, strict);
  expect(game.view(0, 0).flowerScore?.intrinsic).toBe(8);
  expect(game.decideSeven(0, false)).toBe(false);
  conserved(game);
  const tiles = Object.values(seven);
  expect(evaluateFlowers(tiles.slice(1), rules)).toBeNull();
  expect(evaluateFlowers(tiles, strict)).toBeNull();
  expect(evaluateFlowers(tiles, { ...strict, sevenBypassesMinimum: true })?.intrinsic).toBe(3);
  expect(() => evaluateFlowers([...tiles,34], rules)).toThrow(RangeError);
});

test("last tile flower exhausts the wall without a phantom discard", () => {
  const game = new MahjongHand(0, shuffle({0:34,1:35,2:36,3:37,4:38,5:39,6:40,136:41}), () => false, rules);
  for (let i = 0; i < 84; i++) {
    const seat: Seat = seats[i%4];
    expect(game.draw(seat)).toBe(true);
    expect(game.discard(seat, game.view(seat, 0).concealed.at(-1)!, i*2000)).toBe(true);
    game.advance(i*2000+1500);
  }
  expect(game.draw(0)).toBe(true);
  expect(game.view(null, 0)).toMatchObject({ phase: "exhausted", remaining: 0, counts: [13,13,13,13] });
  conserved(game);
});

test("flowerless 136 supplies no flower context or bonus, own flowers follow seat and not circle", () => {
  const game = new MahjongHand(0, () => 0.999, (_, __, ___, ____, _____, context) => !context.flowers);
  expect(game.view(null, 0).remaining).toBe(84);
  game.draw(0);
  expect(game.selfDrawWin(0)).toBe(true);
  function fan(flowers?: number[], fullFlowerSet?: 1 | 2) {
    return evaluateWin({
      concealed: [0,0,0, 3,4,5, 9,10,11, 18,19,20, 33], tile: 33, seatWind: 1, roundWind: 0,
      flowers, source: "discard", melds: [],
    }, { ...rules, minimum: 0, fullFlowerSet, profile: "house", pairs: "distinctPairs",
      fourConcealed: false, smallWinds: "off" })?.intrinsic;
  }
  expect(fan()).toBe(0);
  expect(fan([])).toBe(1);
  expect(fan([34])).toBe(0);
  expect(fan([35,39])).toBe(2);
  expect(fan([34,35,36,37])).toBe(1);
  expect(fan([34,35,36,37], 2)).toBe(2);
});
