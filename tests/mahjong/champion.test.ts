import { expect, test } from "vitest";
import { championPrompt, loadChampion, roomFanWeights, tileId } from "../../server/src/games/mahjong/bot/localChampion";
import { botTurn, resolveChoice } from "../../server/src/games/mahjong/bot/strategy";
import { MahjongHand } from "../../server/src/games/mahjong/runtime/hand";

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
