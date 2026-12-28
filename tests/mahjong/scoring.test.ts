import { expect, test } from "vitest";
import { evaluateWin, type ScoringRules, type Win } from "../../server/src/games/mahjong/rules/scoring";
import { MahjongHand } from "../../server/src/games/mahjong/runtime/hand";

const rules: ScoringRules = {
  profile: "research", minimum: 0, cap: "unlimited", pairs: "distinctPairs",
  smallWinds: "off", fourConcealed: false,
};
function score(hand: number[], facts: Partial<Win> = {}, options: Partial<ScoringRules> = {}) {
  return evaluateWin({
    concealed: hand.slice(0,-1), tile: hand.at(-1)!, seatWind: 0, roundWind: 0,
    source: "discard", melds: [], ...facts,
  }, { ...rules, ...options });
}
const flat = [0,1,2, 3,4,5, 9,10,11, 18,19,20, 33,33];
const chicken = [0,0,0, 3,4,5, 9,10,11, 18,19,20, 33,33];
const pairs = [0,0,1,1,2,2,3,3,4,4,5,5,9,9];

test("a qualifying shape is mandatory even with a fixed opening or enough bonus fan", () => {
  expect(score([0,1], { opening: "天糊", source: "draw" })).toBeNull();
  expect(score(chicken)?.intrinsic).toBe(0);
  expect(score(chicken, {}, { minimum: 1 })).toBeNull();
  expect(score(flat, {}, { minimum: 3 })).toBeNull();
  expect(score(flat, { source: "draw", last: true }, { minimum: 3 })?.intrinsic).toBe(3);
});

test("choose a single decomposition before applying minimum and cap", () => {
  expect(score(pairs, {}, { cap: 4, minimum: 5 })).toMatchObject({
    intrinsic: 7, payable: 4, shape: { kind: "sevenPairs" }, awards: [{ name: "七對子", fan: 7 }],
  });
  const quads = [0,0,0,0,9,9,13,13,20,20,27,27,31,31];
  expect(score(quads)).toBeNull();
  expect(score(quads, {}, { pairs: "twoPairs" })?.intrinsic).toBe(7);
  expect(score([0,0,0,1,1,1,2,2,2,3,3,3,7,7])).toMatchObject({ intrinsic: 10, fixed: false });
  expect(score([0,1,2, 1,2,3, 4,5,6, 6,7,8, 4,4])?.intrinsic).toBe(8);
});

test("small and great dragons include their sets and allow independent awards", () => {
  expect(score([31,31,31,32,32,32,33,33,0,1,2,3,4,5])?.intrinsic).toBe(8);
  expect(score([31,31,31,32,32,32,33,33,33,0,1,2,4,4], {}, { cap: 8 }))
    .toMatchObject({ intrinsic: 11, payable: 8, fixed: false });
  expect(score([31,31,31,32,32,32,33,33,33,1,1,1,4,4])?.intrinsic).toBe(14);
});

test("mixed terminals include triplets, matching winds score separately", () => {
  const hand = [0,0,0, 8,8,8, 17,17,17, 27,27,27, 28,28];
  expect(score(hand, { seatWind: 2, roundWind: 3 })?.intrinsic).toBe(4);
  expect(score(hand)?.intrinsic).toBe(6);
  expect(score(hand, { roundWind: 1 })?.intrinsic).toBe(5);
});

test("optional small winds and four concealed replace their component sets", () => {
  const winds = [27,27,27, 28,28,28, 29,29,29, 30,30, 0,1,2];
  expect(score(winds, {}, { smallWinds: "ordinary6" })?.intrinsic).toBe(9);
  expect(score(winds, {}, { smallWinds: "fixed10" })).toMatchObject({ intrinsic: 10, fixed: true });
  const triplets = [1,1,1, 9,9,9, 21,21,21, 22,22,22, 6,6];
  expect(score(triplets, {}, { fourConcealed: true })?.intrinsic).toBe(8);
  const lastSet = [...triplets.slice(1),1];
  expect(score(lastSet, {}, { fourConcealed: true })?.intrinsic).toBe(3);
  expect(score(lastSet, { source: "draw" }, { fourConcealed: true })?.intrinsic).toBe(9);
});

test.each([
  ["字一色", 10, 10, [27,27,27,28,28,28,31,31,31,32,32,32,33,33]],
  ["大四喜", 13, 13, [27,27,27,28,28,28,29,29,29,30,30,30,31,31]],
  ["十三么", 13, 13, [0,8,9,17,18,26,27,28,29,30,31,32,33,0]],
  ["九子連環", 13, 10, [9,9,9,10,11,12,13,14,15,16,17,17,17,11]],
] as const)("%s takes only the highest fixed award", (name, research, house, tiles) => {
  for (const profile of ["research","house"] as const) {
    const fan = profile === "research" ? research : house;
    expect(score([...tiles], { source: "draw", flowers: [34] }, { profile, cap: 8 }))
      .toMatchObject({ intrinsic: fan, payable: 8, fixed: true, awards: [{ name, fan }] });
  }
});

test("thirteen unique orphans require a matching fourteenth tile", () => {
  expect(score([0,8,9,17,18,26,27,28,29,30,31,32,33,3])).toBeNull();
  expect(score(flat, { opening: "地糊", source: "draw", seatWind: 1 })?.intrinsic).toBe(2);
  expect(score(flat, { opening: "地糊", seatWind: 1 })?.intrinsic).toBe(13);
  expect(score(flat, { opening: "地糊", seatWind: 1 }, { profile: "house" })?.intrinsic).toBe(13);
});

test("a kong occupies one set and a fourth kong overrides ordinary patterns", () => {
  const melds = [1,10,20,31].map(t => ({ kind: "kong" as const, tiles: Array(4).fill(t) }));
  expect(score([27,27], { melds })?.intrinsic).toBe(13);
  expect(score([27,27], { melds }, { profile: "house" })?.intrinsic).toBe(13);
  const one = [melds[3]];
  const tiles = [0,1,2, 9,10,11, 18,19,20, 27,27];
  expect(score(tiles, { melds: one, source: "kongDraw" })?.intrinsic).toBe(3);
  expect(score(tiles, { melds: [{ kind: "chow", tiles: [8,9,10] }] })).toBeNull();
  expect(() => score(tiles, { melds: [melds[0]] })).toThrow(RangeError);
});

test("context bonuses distinguish an absent flower set, no flowers, matching groups and robbery", () => {
  expect(score(flat)?.intrinsic).toBe(1);
  expect(score(flat, { flowers: [] })?.intrinsic).toBe(2);
  expect(score(flat, { flowers: [34,35,36,37,38] }, { fullFlowerSet: 2 })?.intrinsic).toBe(4);
  expect(score(flat, { source: "robKong" })?.awards.map(a => a.name)).toEqual(["搶槓","平糊"]);
  expect(score(flat, { last: true })?.awards.map(a => a.name)).toEqual(["河底撈魚","平糊"]);
  expect(score(chicken, { source: "doubleKongDraw" })?.intrinsic).toBe(5);
  expect(score(chicken, { source: "doubleKongDraw" }, { profile:"house" })?.intrinsic).toBe(9);
  expect(score(chicken, { source: "kongDraw" }, { profile:"house" })?.intrinsic).toBe(3);
  expect(score(chicken, { source: "draw", last:true }, {profile:"house"})?.intrinsic).toBe(3);
});

test("the existing server eligibility hook rejects an incomplete opening hand", () => {
  const game = new MahjongHand(0, () => 0.999, (seat, concealed, melds, tile) =>
    !!evaluateWin({ concealed, melds, tile, seatWind: seat, roundWind: 0, source: "draw", opening: "天糊" }, rules));
  expect(game.draw(0)).toBe(true);
  expect(game.selfDrawWin(0)).toBe(false);
  expect(game.view(null, 0).concealed).toEqual([]);
});

test("a scored dealer draw through the hand kernel requires an actual winning decomposition", () => {
  // Unshuffled seat zero gets 0..12. Swap the next draw with another 12 to complete the pair.
  let index = 135;
  const game = new MahjongHand(0, () => index-- === 52 ? 51 / 53 : 0.999, (seat, concealed, melds, tile) =>
    !!evaluateWin({ concealed, melds, tile, seatWind: seat, roundWind: 0, source: "draw", opening: "天糊" },
      { ...rules, minimum: 5, profile: "house" }));
  expect(game.draw(0)).toBe(true);
  expect(game.selfDrawWin(0)).toBe(true);
  expect(game.view(null, 0).phase).toBe("win");
});

test("standard scoring includes eight fan concealed pungs, self draw and flower without duplicate all-pungs or concealed award", () => {
  const hand = [1,1,1, 9,9,9, 21,21,21, 22,22,22, 6,6];
  expect(score(hand,{source:"draw",flowers:[34]},{profile:"house",fourConcealed:true,cap:8}))
    .toMatchObject({intrinsic:10,payable:8,fixed:false,awards:[{name:"靚花",fan:1},{name:"自摸",fan:1},{name:"坎坎糊",fan:8}]});
  const lastSet = [...hand.slice(1),1];
  expect(score(lastSet,{}, {profile:"house",fourConcealed:true})?.intrinsic).toBe(4);
  const melds = [1,10,20,31].map(t=>({kind:"kong" as const,tiles:Array(4).fill(t)}));
  expect(score([27,27],{melds},{profile:"house",cap:8})).toMatchObject({intrinsic:13,payable:8,fixed:true});
});
test("pure terminals is a ten-fan fixed standard hand", () => {
  const hand = [0,0,0,8,8,8,9,9,9,17,17,17,26,26];
  expect(score(hand)?.intrinsic).toBe(13);
  expect(score(hand,{},{profile:"house"})?.intrinsic).toBe(10);
});

const standard={profile:"house",smallWinds:"ordinary6",fourConcealed:true,fullFlowerSet:2} as const;
test("standard closed chows stack exactly one concealed and one self draw award",()=>{
  expect(score(flat,{source:"draw"},standard)).toMatchObject({intrinsic:3,awards:[{name:"門前清",fan:1},{name:"自摸",fan:1},{name:"平糊",fan:1}]});
  expect(score([0,1,2,9,10,11,18,19,20,33,33],{melds:[{kind:"kong",tiles:[31,31,31,31]}]},standard)?.awards.map(a=>a.name)).not.toContain("門前清");
});
test("seven distinct pairs include concealed hand; self-draw stacks once",()=>{
  expect(score(pairs,{},standard)).toMatchObject({intrinsic:4,awards:[{name:"七對子",fan:4}]});
  expect(score(pairs,{source:"draw"},standard)?.intrinsic).toBe(5);
  expect(score([0,0,0,0,9,9,13,13,20,20,27,27,31,31],{},standard)).toBeNull();
});
test("nine gates discard must be a genuine nine-sided wait",()=>{
  const base=[0,0,0,1,2,3,4,5,6,7,8,8,8];
  for(let tile=0;tile<9;tile++) expect(score([...base,tile],{},standard)).toMatchObject({fixed:true,intrinsic:10,awards:[{name:"九子連環",fan:10}]});
  const final=[...base,8]; final.splice(final.indexOf(1),1); final.push(1);
  expect(score(final,{},standard)?.awards.map(a=>a.name)).not.toContain("九子連環");
  expect(score(final,{source:"draw"},standard)).toMatchObject({fixed:true,intrinsic:10});
});
test("small winds count matching winds but not half flush",()=>{
  const hand=[27,27,27,28,28,28,29,29,29,30,30,0,1,2];
  expect(score(hand,{},standard)).toMatchObject({intrinsic:9,awards:[{name:"門前清",fan:1},{name:"小四喜",fan:6},{name:"門風",fan:1},{name:"圈風",fan:1}]});
});
test("mixed terminals include all-pungs but independent winds still count",()=>{
  const hand=[0,0,0,8,8,8,17,17,17,27,27,27,28,28];
  const result=score(hand,{}, {...standard,fourConcealed:false});
  expect(result?.intrinsic).toBe(7);
  expect(result?.awards.map(a=>a.name)).not.toContain("對對糊");
});
test("double kong includes self draw and uses eight fan",()=>{
  const result=score([0,1,2,9,10,11,18,19,20,33,33],{source:"doubleKongDraw",melds:[{kind:"kong",tiles:[31,31,31,31]}]},standard);
  expect(result?.intrinsic).toBe(9);
  expect(result?.awards.map(a=>a.name)).not.toContain("自摸");
});
test("human opening is a fixed thirteen fan award",()=>{
  expect(score(flat,{source:"draw",opening:"人糊",seatWind:1},standard)).toMatchObject({intrinsic:13,fixed:true,awards:[{name:"人糊",fan:13}]});
});

test("mixed terminals and four concealed pungs stack only the independent terminal fan",()=>{
  const tiles=[0,0,0,8,8,8,17,17,17,26,26,26,28,28];
  expect(score(tiles,{},standard)).toMatchObject({intrinsic:9,awards:[{name:"坎坎糊",fan:8},{name:"花么九",fan:1}]});
  const winds=[0,0,0,8,8,8,17,17,17,27,27,27,28,28];
  expect(score(winds,{source:"draw"},standard)?.intrinsic).toBe(12);
  expect(score(tiles,{},{...standard,cap:8})).toMatchObject({intrinsic:9,payable:8});
});
