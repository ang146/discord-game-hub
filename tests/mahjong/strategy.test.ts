import {minimumFanAdjustments, qualifyingWaits} from "../../server/src/games/mahjong/bot/fanAware";
import type {BotRules} from "../../server/src/games/mahjong/bot/strategy";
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

const rules=(minimum:0|1|3|5):BotRules=>({scoring:{profile:"house",minimum,cap:8,pairs:"distinctPairs",smallWinds:"ordinary6",fourConcealed:true,fullFlowerSet:2},flowersEnabled:false});
function flatTurn(minimum:0|1|3|5):BotTurn{
  const turn=offer(20);
  return {...turn,rules:rules(minimum),hand:{...turn.hand,phase:"claims",concealed:[0,1,2,3,4,5,9,10,11,18,19,20,33],river:[{seat:3,tile:2}],melds:[[],[],[],[]],flowers:[[],[],[],[]]},actions:[{kind:"pass"},{kind:"chow",first:0}]};
}
test("actual room minimum distinguishes suitable ron, self-draw-only and invalid chicken waits",()=>{
  for(const [minimum,expected] of [[1,{structural:3,discard:3,selfDrawOnly:0}],[3,{structural:3,discard:0,selfDrawOnly:3}],[5,{structural:3,discard:0,selfDrawOnly:0}]] as const){
    const turn=flatTurn(minimum);
    expect(qualifyingWaits(turn,{concealed:turn.hand.concealed,melds:[]})).toEqual(expected);
  }
});
test("model bias preserves chicken behavior and rewards keeping a minimum-qualified closed wait over opening it",()=>{
  expect(minimumFanAdjustments(flatTurn(0))).toEqual([0,0]);
  const three=minimumFanAdjustments(flatTurn(3));
  expect(three[0]).toBeGreaterThan(three[1]);expect(three[0]).toBeGreaterThan(0);
  expect(minimumFanAdjustments(flatTurn(5))[0]).toBeLessThan(0);
});
test("room scoring context is detached and preserves minimum and flower setting",()=>{
  const config=rules(3);const hand=new MahjongHand(0,()=>.999,()=>false);
  const turn=botTurn(hand,position,100,0,0,config);
  config.scoring.minimum=5;expect(turn.rules).toEqual(rules(3));
});
