import {expect,test} from "vitest";
import {BlackjackEngine} from "../../server/src/games/blackjack/rules/engine";
import {readBlackjackRequest} from "../../server/src/games/blackjack/runtime/blackjackRequest";
import {evaluatePlayerPair,evaluateTwentyOnePlusThree,evaluateBuster} from "../../shared/games/blackjack/sideBets";
import {type BlackjackCard,type BlackjackBetArea} from "../../shared/games/blackjack/types";
import {SUITS,type Rank} from "../../shared/games/big-two/types";
const c=(rank:Rank,suit=0):BlackjackCard=>({rank,suit:SUITS[suit]});
function engine(cards:BlackjackCard[]=[],sideBetsEnabled=true){
  let now=1000;
  const e=new BlackjackEngine({now:()=>now,shoeFactory:()=>cards,sideBetsEnabled});
  const add=(area:BlackjackBetArea="main",amount=100,seat=0,id="a")=>e.bet(seat,id,{kind:"add",area,amount});
  const elapse=(ms:number)=>{now+=ms;};
  const deal=()=>{elapse(8000);expect(e.tick()).toBe(true);while(e.snapshot().phase==="dealing")expect(e.deal()).toBe(true);};
  const finish=()=>{while(e.snapshot().phase==="dealerTurn")expect(e.stepDealer()).toBe(true);expect(e.snapshot().phase).toBe("settlement");};
  return {e,add,elapse,deal,finish};
}
test("pair uses ranks and matching suit/colour, not 10-value equivalence",()=>{
  expect(evaluatePlayerPair([c("J"),c("J")],100)).toMatchObject({outcome:"perfectPair",netPoints:"2500"});
  expect(evaluatePlayerPair([c("J",0),c("J",2)],100)).toMatchObject({outcome:"coloredPair",netPoints:"1200"});
  expect(evaluatePlayerPair([c("J",0),c("J",1)],100)).toMatchObject({outcome:"mixedPair",netPoints:"600"});
  expect(evaluatePlayerPair([c("J"),c("Q")],100).netPoints).toBe("-100");
});
test("21+3 pays only best 3-card combination, supports low/high ace but not wrap",()=>{
  const evaluate=(a:BlackjackCard,b:BlackjackCard,d:BlackjackCard)=>evaluateTwentyOnePlusThree([a,b],d,100);
  expect(evaluate(c("8"),c("8"),c("8"))).toMatchObject({outcome:"suitedThree",netPoints:"10000"});
  expect(evaluate(c("A"),c("2"),c("3"))).toMatchObject({outcome:"straightFlush",netPoints:"4000"});
  expect(evaluate(c("Q",1),c("K",2),c("A",3))).toMatchObject({outcome:"straight",netPoints:"1000"});
  expect(evaluate(c("K",1),c("A",2),c("2",3))).toMatchObject({outcome:"loss",netPoints:"-100"});
  expect(evaluate(c("6"),c("6",2),c("6",1))).toMatchObject({outcome:"threeKind",netPoints:"3000"});
  expect(evaluate(c("3"),c("6"),c("9"))).toMatchObject({outcome:"flush",netPoints:"500"});
});
test.each([[3,2],[4,2],[5,4],[6,18],[7,50],[8,250],[12,250]])("buster %i cards pays %i to one", (cards,multiplier)=>{
  expect(evaluateBuster(true,cards,100)).toMatchObject({outcome:"dealerBust",netPoints:String(multiplier*100)});
  expect(evaluateBuster(false,cards,100).netPoints).toBe("-100");
});
test("main bet required, side cap is independent, double/clear/undo operate on whole seat atomically",()=>{
  const {e,add}=engine();
  expect(add("playerPair")).toBe(false);
  expect(add("main",5000)).toBe(true);
  expect(add("playerPair",5000)).toBe(true);
  expect(add("playerPair")).toBe(false);
  expect(add("twentyOnePlusThree",100)).toBe(true);
  expect(add("buster",200)).toBe(true);
  const before=e.snapshot().bets[0];
  expect(e.bet(0,"a",{kind:"double"})).toBe(false);
  expect(e.snapshot().bets[0]).toEqual(before);
  expect(e.bet(0,"a",{kind:"clear"})).toBe(true);
  expect(e.snapshot().bettingDeadline).toBeNull();
  expect(e.bet(0,"a",{kind:"undo"})).toBe(true);
  expect(e.snapshot().bets[0]).toEqual(before);
  expect(e.snapshot().bettingDeadline).not.toBeNull();
  expect(e.bet(0,"a",{kind:"undo"})).toBe(true);
  expect(e.snapshot().bets[0].sideBets?.buster).toBe(0);
  expect(add("main",100,1,"a")).toBe(true);
  expect(add("buster",100,1,"a")).toBe(true);
  expect(e.bet(1,"a",{kind:"double"})).toBe(true);
  expect(e.snapshot().bets[1]).toMatchObject({amount:200,sideBets:{buster:200,playerPair:0,twentyOnePlusThree:0}});
  expect(e.snapshot().bets[0].sideBets?.playerPair).toBe(5000);
  expect(e.bet(1,"other",{kind:"clear"})).toBe(false);
});
test("side bets resolve at correct stage, final score includes all, rebet restores locked original stakes",()=>{
  const {e,add,deal,finish}=engine([c("8"),c("8"),c("8"),c("8",1),c("Q")]);
  for(const area of ["main","playerPair","twentyOnePlusThree","buster"] as const)expect(add(area)).toBe(true);
  deal();
  expect(e.snapshot().dealer.hiddenCards).toBe(1);
  expect(e.snapshot().players[0].sideBetResults).toEqual([
    expect.objectContaining({kind:"playerPair",netPoints:"2500"}),expect.objectContaining({kind:"twentyOnePlusThree",netPoints:"10000"})
  ]);
  expect(e.snapshot().settlement).toBeNull();
  expect(e.checkDealer()).toBe(true);
  const turn=e.snapshot().activeTurn!;
  expect(e.act(0,"a",turn.turnId,"stand")).toBe(true);
  finish();
  expect(e.snapshot().settlement?.entries[0]).toMatchObject({netPoints:"12800",sideBetResults:[
    {kind:"playerPair",netPoints:"2500"},{kind:"twentyOnePlusThree",netPoints:"10000"},{kind:"buster",netPoints:"200"}
  ]});
  expect(e.collect()).toBe(true);expect(e.nextRound()).toBe(true);
  expect(e.bet(0,"a",{kind:"rebet"})).toBe(true);
  expect(e.snapshot().bets[0]).toMatchObject({amount:100,sideBets:{playerPair:100,twentyOnePlusThree:100,buster:100}});
  expect(e.depart(0,"a")).toBe(true);
  expect(e.rebetAmount(0,"a")).toBe(0);
  expect(e.rebetSideBets(0,"a")).toBeUndefined();
});
test("dealer must finish despite every main hand busting if Buster is outstanding",()=>{
  const {e,add,deal,finish}=engine([c("10"),c("6"),c("9"),c("10"),c("K"),c("Q")]);
  add();add("buster");deal();e.checkDealer();
  const turn=e.snapshot().activeTurn!;
  expect(e.act(0,"a",turn.turnId,"hit")).toBe(true);
  expect(e.stepPlayer()).toBe(true);
  finish();
  expect(e.snapshot().dealer.cards).toHaveLength(3);
  expect(e.snapshot().settlement?.entries[0]).toMatchObject({netPoints:"100",sideBetResults:[{kind:"buster",netPoints:"200"}]});
});
test("disabled side bets and malformed socket payload rejected",()=>{
  const {e,add}=engine([],false);expect(e.snapshot().sideBetsEnabled).toBe(false);expect(add()).toBe(true);expect(add("buster")).toBe(false);
  const base={roomId:"r",runtimeId:"game",roundId:"round",kind:"bet",seat:0};
  expect(readBlackjackRequest({...base,action:{kind:"add",amount:100,area:"buster"}})).toMatchObject({action:{kind:"add",area:"buster",amount:100}});
  for(const bad of [{kind:"add",amount:100,area:"other"},{kind:"add",amount:1,area:"buster"},{kind:"clear",area:"buster"},{kind:"add",amount:100,area:"buster",netPoints:1000000}])
    expect(readBlackjackRequest({...base,action:bad})).toBeNull();
});
