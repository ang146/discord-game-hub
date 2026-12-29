import { expect, test } from "vitest";
import { championPrompt, kongReplacementTurn, loadChampion, roomFanWeights, tileId } from "../../server/src/games/mahjong/bot/localChampion";
import { botTurn, resolveChoice } from "../../server/src/games/mahjong/bot/strategy";
import { MahjongHand } from "../../server/src/games/mahjong/runtime/hand";
import { shuffle } from "./shuffle";

test("champion maps HK tiles without hidden wall or opponent identities", () => {
  expect([0,9,18,31,32,33,34,38].map(tileId)).toEqual(["wan-1","bing-1","tiao-1","red","green","white","spring","mei"]);
  const hand = new MahjongHand(0,()=>0.999,()=>false);
  const turn = botTurn(hand,{runtimeId:"t",revision:1,seat:0,handNumber:1},0,0,0);
  turn.hand.river.push({seat:3,tile:10});
  turn.actions=[{kind:"discard",tile:turn.hand.concealed[0]},{kind:"chow",first:9},{kind:"kong"},{kind:"declareKong",tile:0},
    {kind:"pung"},{kind:"win"},{kind:"selfDraw"},{kind:"pass"},{kind:"takeSeven"},{kind:"replaceSeven"},{kind:"draw"}];
  const p=championPrompt(turn);
  expect(p.view.hands.south.concealed).toEqual([]);
  expect(p.view.hands.east.concealed).toHaveLength(13);
  expect(p.view.wall).toEqual({live:{length:84}});
  expect(p.actions.map(a=>a.command.type)).toEqual(["discard","chow","kong","kong","pung","hu","hu","pass_claim","flower_win","draw","draw"]);
  expect(p.actions[1].command.meld).toMatchObject({tiles:["bing-1","bing-2","bing-3"],claimedTile:"bing-2"});
});

test("champion fan weight follows the room minimum but does not alter chicken or explicitly disabled tuning",()=>{
  const base={shanten:8,fan:2.5,draw:1.5,danger:.8,winRate:3};
  expect(roomFanWeights(base,0)).toBe(base);
  expect(roomFanWeights(base,5,false)).toBe(base);
  const weights=[1,3,5].map(min=>roomFanWeights(base,min));
  [3.875,6.625,9.375].forEach((expected,i)=>expect(weights[i].fan).toBeCloseTo(expected,10));
  for(const w of weights)expect({...w,fan:base.fan}).toEqual(base);
  expect(base.fan).toBe(2.5);
});

test("bundled champion performs a legal neural discard without model path configuration", () => {
  const timings:number[] = [];
  const strategy = loadChampion(ms=>timings.push(ms));
  const hand = new MahjongHand(0,()=>0.999,()=>false);
  expect(hand.draw(0)).toBe(true);
  const turn = botTurn(hand,{runtimeId:"packaged",revision:1,seat:0,handNumber:1},0,0,0);
  const choice = strategy(turn);
  expect(resolveChoice(turn,choice)).toBeDefined();
  expect(timings).toHaveLength(1);
});

test("champion recognizes an added kong, evaluates a replacement draw, and upgrades the pung",()=>{
  const fixed:Record<number,number>={52:31,56:31,135:24};
  [31,31,32,32,32,0,1,2,3,4,5,27,27].forEach((tile,i)=>fixed[1+4*i]=tile);
  const game=new MahjongHand(0,shuffle(fixed,false),()=>false);
  expect(game.draw(0)).toBe(true);expect(game.discard(0,31,0)).toBe(true);
  expect(game.respond(1,{kind:"pung"},1)).toBe(true);game.advance(6000);
  expect(game.discard(1,27,6400)).toBe(true);game.advance(12400);
  for(const [i,seat] of [2,3,0].entries()){
    const time=16000+i*8000;expect(game.draw(seat as 0|2|3)).toBe(true);
    expect(game.discard(seat as 0|2|3,game.view(seat as 0|2|3,time).concealed.at(-1)!,time)).toBe(true);game.advance(time+6000);
  }
  expect(game.draw(1)).toBe(true);
  const turn=botTurn(game,{runtimeId:"added-kong",revision:1,handNumber:1,seat:1},40000,0,0);
  const action={kind:"declareKong",tile:31,kongType:"added"};
  const index=turn.actions.findIndex(a=>a.kind==="declareKong"&&a.tile===31);
  expect(turn.actions[index]).toEqual(action);
  expect(championPrompt(turn).actions[index].command).toEqual({type:"kong",tileId:"red",concealed:false});
  const replacement=kongReplacementTurn(turn,index)!;
  expect(replacement.actions).toEqual([{kind:"draw"}]);
  expect(replacement.hand.concealed).toHaveLength(10);
  expect(replacement.hand.melds[1][0]).toMatchObject({kind:"kong",added:true,tiles:[31,31,31,31]});
  expect(turn.hand.melds[1][0].kind).toBe("pung");
  expect(turn.hand.concealed).toContain(31);
  const strategy=loadChampion();
  const selected=resolveChoice(turn,strategy(turn));
  expect(selected).toEqual(action);
  expect(game.declareKong(1,31,40000)).toBe(true);
  const view=game.view(1,40000);
  expect(view.melds[1][0]).toMatchObject({kind:"kong",added:true,tiles:[31,31,31,31]});
  expect(view.concealed.at(-1)).toBe(24);
  expect(view.remaining).toBe(turn.hand.remaining-1);
});

test("concealed and discard kongs both leave the correct waiting tile count before drawing",()=>{
  const concealed=new MahjongHand(0,shuffle({0:31,4:31,8:31,12:31},false),()=>false);
  concealed.draw(0);
  const own=botTurn(concealed,{runtimeId:"concealed",revision:1,handNumber:1,seat:0},0,0,0);
  const a=own.actions.findIndex(a=>a.kind==="declareKong"&&a.tile===31);
  const after=kongReplacementTurn(own,a)!;
  expect(after.hand.concealed).toHaveLength(10);
  expect(after.hand.melds[0][0]).toMatchObject({kind:"kong",concealed:true});
  const exposed=new MahjongHand(0,shuffle({1:31,5:31,9:31,52:31},false),()=>false);
  exposed.draw(0);exposed.discard(0,31,0);
  const claim=botTurn(exposed,{runtimeId:"exposed",revision:1,handNumber:1,seat:1},100,0,0);
  const b=claim.actions.findIndex(a=>a.kind==="kong");
  const next=kongReplacementTurn(claim,b)!;
  expect(next.hand.concealed).toHaveLength(10);
  expect(next.hand.river).toEqual([]);
  expect(next.hand.melds[1][0]).toMatchObject({kind:"kong",from:0,concealed:false});
});
