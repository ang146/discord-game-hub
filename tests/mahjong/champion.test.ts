import { expect, test } from "vitest";
import { championPrompt, loadLocalChampion, tileId } from "../../server/src/games/mahjong/bot/localChampion";
import { botTurn } from "../../server/src/games/mahjong/bot/strategy";
import { MahjongHand } from "../../server/src/games/mahjong/runtime/hand";

test("local champion requires explicit weights and maps HK tiles without hidden wall or opponent identities", () => {
  expect(()=>loadLocalChampion("")).toThrow("MAHJONG_MODEL_ROOT");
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
