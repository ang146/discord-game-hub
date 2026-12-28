import { expect, test } from "vitest";
import { mahjongCues } from "../../client/src/games/mahjong/mahjongAudio";
import { tableRoom } from "./tableFixture";

test("Mahjong cues skip initial sync, gaps, duplicate pushes and private claim responses", () => {
  const {game} = tableRoom();
  expect(mahjongCues(undefined, game)).toEqual([]);
  const next = {...game,actions:[...game.actions],revision:game.revision+1,hand:{...game.hand,river:[...game.hand.river,{seat:0,tile:1}]}};
  expect(mahjongCues(game,next)).toEqual(["play"]);
  next.actions.push({kind:"pass"});
  expect(mahjongCues(game,next)).toEqual(["play","turn"]);
  expect(mahjongCues(next,{...next,actions:[]})).toEqual([]);
  expect(mahjongCues(game,{...next,revision:game.revision+2})).toEqual([]);
  expect(mahjongCues(game,{...next,runtimeId:"other"})).toEqual([]);
  expect(mahjongCues(game,{...next,handNumber:game.handNumber+1})).toEqual(["deal"]);
  expect(mahjongCues(game,{...next,result:{kind:"discard",winner:0,from:3,fan:1,intrinsic:1,awards:[],deltas:[],revealedHands:[]}})).toEqual(["win"]);
});

test("collection does not repeat the win cue", () => {
  const {game} = tableRoom();
  const result = {kind:"selfDraw" as const,winner:0,from:null,fan:1,intrinsic:1,awards:[],deltas:[],revealedHands:[]};
  const settled = { ...game,result };
  expect(mahjongCues(settled,{ ...settled, revision:settled.revision+1, collectingUntil:650 })).toEqual([]);
});
