import { expect, test } from "vitest";
import { botTurn, resolveChoice, type BotTurn } from "../../server/src/games/mahjong/bot/strategy";
import { MahjongHand } from "../../server/src/games/mahjong/runtime/hand";
import { shuffle } from "./shuffle";

const position = { runtimeId:"fixture", handNumber:1, revision:3, seat:0 as const };
function offer(other: number) {
  const fixed: Record<number,number> = {1:other};
  for (let i=0;i<13;i++) fixed[4*i]=i;
  const hand = new MahjongHand(0,shuffle(fixed,false),()=>false);
  return botTurn(hand,position,100,0,0);
}

test("bot observation is invariant to hidden cards and excludes wall order", () => {
  const a = offer(20);
  expect(a).toEqual(offer(32));
  expect(a.hand.concealed).toHaveLength(13);
  expect(a.hand.counts).toEqual([13,13,13,13]);
  expect(a.actions).toEqual([{kind:"draw"}]);
  expect(JSON.stringify(a)).not.toMatch(/"wall"|"hands"|"sharedHands"|"replies"/);
});

test("every action and distinct sequence maps only through a current authorized index", () => {
  const turn: BotTurn = {...offer(20),actions:[
    {kind:"draw"},{kind:"discard",tile:3},{kind:"chow",first:0},{kind:"chow",first:1},
    {kind:"pung"},{kind:"kong"},{kind:"declareKong",tile:12},{kind:"win"},{kind:"pass"},
    {kind:"selfDraw"},{kind:"takeSeven"},{kind:"replaceSeven"},
  ]};
  turn.actions.forEach((action,index)=>expect(resolveChoice(turn,{...position,index})).toEqual(action));
  for (const change of [{index:-1},{index:12},{index:1.1},{seat:1 as const},{handNumber:2},{revision:2},{runtimeId:"old"}]) {
    expect(resolveChoice(turn,{...position,index:0,...change})).toBeUndefined();
  }
  expect(resolveChoice({...turn,actions:[]},{...position,index:0})).toBeUndefined();
});
