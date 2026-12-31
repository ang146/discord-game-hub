import { expect, test } from "vitest";
import { mahjongCues, mahjongFirstOpeningCues, mahjongCueDelay } from "../../client/src/games/mahjong/mahjongAudio";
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


test("physical game opening throws shared dice once, then deals at the existing animation time", () => {
  const room=tableRoom();
  const now=10000;
  const wall={dice:[3,4,5],start:0,dealer:1,total:144,front:0,back:0,readyAt:now+3400};
  const next={...room.game,handNumber:room.game.handNumber+1,revision:room.game.revision+1,wall};
  const cues=mahjongCues(room.game,next,now);
  expect(cues).toEqual(["dice-throw","deal"]);
  expect(mahjongCueDelay(cues,0)).toBe(0);
  expect(mahjongCueDelay(cues,1)).toBe(.76);
  expect(mahjongCues(next,next,now)).toEqual([]);
  expect(mahjongCues(undefined,next,now)).toEqual([]);
  expect(mahjongCues(room.game,{...next,revision:next.revision+1},now)).toEqual([]);
  expect(mahjongCues(room.game,next,now+900)).toEqual(["deal"]);

  const waiting={...room,game:undefined,status:"WAITING" as const};
  const first={...room,serverTime:now,game:{...next,handNumber:1}};
  expect(mahjongFirstOpeningCues(waiting,first)).toEqual(["dice-throw","deal"]);
  expect(mahjongFirstOpeningCues(null,first)).toEqual([]);
  expect(mahjongFirstOpeningCues(first,first)).toEqual([]);
  expect(mahjongFirstOpeningCues({...waiting,roomId:"other"},first)).toEqual([]);
  expect(mahjongFirstOpeningCues(waiting,{...first,serverTime:now+800})).toEqual([]);
});
