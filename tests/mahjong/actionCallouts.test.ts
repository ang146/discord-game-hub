import { expect, test } from "vitest";
import { mahjongCallouts, mahjongCalloutLabel, observeMahjongCallouts, type MahjongCalloutState } from "../../client/src/games/mahjong/actionCallouts";
import type { MahjongSnapshot } from "../../shared/games/mahjong/v2Mahjong";
import { tableRoom } from "./tableFixture";

const next = (before: MahjongSnapshot): MahjongSnapshot => ({...before,revision:before.revision+1,hand:{...before.hand,melds:before.hand.melds.map(melds=>[...melds])}});

test("public resolved melds create one callout for the actor and never for the viewer", () => {
  const {game} = tableRoom();
  for (const kind of ["chow","pung","kong"] as const) {
    const after = next(game);
    after.hand.melds[1].push({kind,from:0,tiles:[]});
    expect(mahjongCallouts(game,after,0)).toMatchObject([{seat:1,kind}]);
    expect(mahjongCallouts(game,after,1)).toEqual([]);
    expect(mahjongCallouts(game,after,-1)).toMatchObject([{seat:1,kind}]);
  }
});

test("added kong upgrades the existing pung; concealed kong is identified without looking at tiles", () => {
  const {game} = tableRoom();
  const added = next(game);
  added.hand.melds[1][0] = {...added.hand.melds[1][0],kind:"kong",added:true};
  expect(mahjongCallouts(game,added,0)).toMatchObject([{seat:1,kind:"kong"}]);
  const concealed = next(added);
  concealed.hand.melds[3].push({kind:"kong",from:3,concealed:true,tiles:[]});
  expect(mahjongCallouts(added,concealed,0)).toMatchObject([{seat:3,kind:"kong"}]);
});

test("winner callout distinguishes discard, self-draw and rob-kong and is not repeated", () => {
  const {game} = tableRoom();
  for (const [kind,expected] of [["discard","win"],["selfDraw","selfDraw"],["robKong","robKong"]] as const) {
    const after = next(game);
    after.result = {kind,winner:2,from:kind==="selfDraw"?null:1,deltas:[],fan:3,intrinsic:3,awards:[],revealedHands:[]};
    expect(mahjongCallouts(game,after,0)).toMatchObject([{seat:2,kind:expected}]);
    expect(mahjongCallouts(game,after,2)).toEqual([]);
    expect(mahjongCallouts(after,next(after),0)).toEqual([]);
  }
});

test("no bubbles for initial or stale snapshots, revision gaps, discards, draws or private replies", () => {
  const {game} = tableRoom();
  const after = next(game);
  after.hand.river = [...game.hand.river,{seat:1,tile:3}];
  after.hand.robbing = {from:1,tile:31};
  after.actions = [{kind:"win"},{kind:"pass"}];
  expect(mahjongCallouts(game,after,0)).toEqual([]);
  after.hand.melds[2].push({kind:"chow",from:1,tiles:[0,1,2]});
  for(const [before,view] of [
    [undefined,after],[game,{...after,revision:game.revision}],
    [game,{...after,revision:game.revision+2}],[game,{...after,runtimeId:"new"}],
    [game,{...after,handNumber:game.handNumber+1}],
  ] as const) expect(mahjongCallouts(before,view,0)).toEqual([]);
});

test("callouts survive ordinary subsequent revisions, replace by seat, and clear on new hand or viewer", () => {
  const {game} = tableRoom();
  const initial: MahjongCalloutState = {snapshot:game,viewer:0,active:[]};
  const first = next(game);
  first.hand.melds[1].push({kind:"pung",from:0,tiles:[3,3,3]});
  const state = observeMahjongCallouts(initial,first,0);
  const ordinary = next(first);
  const held = observeMahjongCallouts(state,ordinary,0);
  expect(held.active).toBe(state.active);
  const second = next(ordinary);
  second.hand.melds[1].push({kind:"kong",from:1,tiles:[4,4,4,4]});
  const replaced = observeMahjongCallouts(held,second,0);
  expect(replaced.active).toMatchObject([{seat:1,kind:"kong"}]);
  expect(observeMahjongCallouts(replaced,{...second,handNumber:second.handNumber+1},0).active).toEqual([]);
  expect(observeMahjongCallouts(replaced,second,1).active).toEqual([]);
  expect(observeMahjongCallouts(replaced,{...second,collectingUntil:123},0).active).toEqual([]);
});

test("localized action labels use Hong Kong terminology and exclamation marks", () => {
  expect(mahjongCalloutLabel("chow",true)).toBe("上！");
  expect(mahjongCalloutLabel("pung",true)).toBe("碰！");
  expect(mahjongCalloutLabel("kong",true)).toBe("槓！");
  expect(mahjongCalloutLabel("win",true)).toBe("食糊！");
  expect(mahjongCalloutLabel("selfDraw",true)).toBe("自摸！");
  expect(mahjongCalloutLabel("robKong",false)).toBe("Rob kong!");
});
