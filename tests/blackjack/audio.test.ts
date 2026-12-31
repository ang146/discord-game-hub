import { expect, test } from "vitest";
import { blackjackCountdownCue, blackjackCues } from "../../client/src/games/blackjack/blackjackAudio";
import { SUITS } from "../../shared/games/big-two/types";
import { betting, playing } from "./tableFixture";
import type { BlackjackGameSnapshot } from "../../shared/games/blackjack/types";

const viewer = "2";
const base: BlackjackGameSnapshot = {...betting(), shuffleSequence: 0};
const event = (sequence: number, seat: 2 | null = 2, cardIndex = 0) =>
  ({sequence, seat, handIndex: 0, cardIndex, faceUp: seat !== null || cardIndex === 0});
const first = {...base, phase: "dealing" as const, shuffleSequence: 1,
  lastDeal: event(1), players: [{...playing().players[2], hands: [{...playing().players[2].hands[0], cards: [{rank:"8" as const,suit:SUITS[0]}]}]}]};

test("only newly arrived cards sound; first actual shoe shuffle sounds once", () => {
  expect(blackjackCues(undefined, first, viewer)).toEqual([]);
  expect(blackjackCues(base, first, viewer)).toEqual(["blackjack-shuffle","blackjack-deal"]);
  expect(blackjackCues(first, first, viewer)).toEqual([]);
  const second = {...first, lastDeal: event(2, null), dealer: {...first.dealer,cards: [{rank:"K" as const,suit:SUITS[0]}]}};
  expect(blackjackCues(first, second, viewer)).toEqual(["blackjack-deal"]);
  expect(blackjackCues(first,{...second,lastDeal:event(4)},viewer)).toEqual([]);
  expect(blackjackCues(first,{...second,runtimeId:"changed"},viewer)).toEqual([]);
  expect(blackjackCues(base,{...second,shuffleSequence:0},viewer)).toEqual([]);
});

test("accepted wagers change sounds once, including removal, not bet lock or next-round reset", () => {
  const add={...base,bets:[{seat:2 as const,userId:viewer,amount:100,canUndo:true}]};
  const double={...add,bets:[{...add.bets[0],amount:200}]};
  expect(blackjackCues(base,add,viewer)).toEqual(["blackjack-chip"]);
  expect(blackjackCues(add,double,viewer)).toEqual(["blackjack-chip"]);
  expect(blackjackCues(double,add,viewer)).toEqual(["blackjack-chip-clear"]);
  expect(blackjackCues(add,base,viewer)).toEqual(["blackjack-chip-clear"]);
  expect(blackjackCues(add,add,viewer)).toEqual([]);
  expect(blackjackCues(add,{...add,phase:"dealing"},viewer)).toEqual([]);
  expect(blackjackCues({...add,phase:"collecting"},{...base,roundId:"next",roundNumber:2},viewer)).toEqual([]);
});

test("dealer flip, collect and the cut-card replacement are independent single events", () => {
  const closed={...playing(), lastDeal:event(12,null,1),shuffleSequence:1};
  const open:BlackjackGameSnapshot={...closed,phase:"dealerTurn",activeTurn:null,
    dealer:{cards:[...closed.dealer.cards,{rank:"7",suit:SUITS[0]}],hiddenCards:0,value:{total:17,bust:false,soft:false}}};
  expect(blackjackCues(closed,open,viewer)).toEqual(["blackjack-flip"]);
  expect(blackjackCues(open,open,viewer)).toEqual([]);
  const settled={...open,phase:"settlement" as const};
  const collect={...settled,phase:"collecting" as const};
  expect(blackjackCues(settled,collect,viewer)).toEqual(["blackjack-collect"]);
  expect(blackjackCues(collect,collect,viewer)).toEqual([]);
  expect(blackjackCues(collect,{...base,roundId:"next",roundNumber:2,shuffleSequence:2},viewer)).toEqual(["blackjack-shuffle"]);
  expect(blackjackCues(collect,{...base,roundId:"next",roundNumber:2,shuffleSequence:1},viewer)).toEqual([]);
});

test("only the actual owner hears their new turn, including a separate seat", () => {
  const turn=playing();
  const pending={...turn,activeTurn:null};
  expect(blackjackCues(pending,turn,viewer)).toEqual(["turn"]);
  expect(blackjackCues(pending,turn,"0")).toEqual([]);
  expect(blackjackCues(pending,{...turn,mySeat:null,mySeats:[]},viewer)).toEqual([]);
  expect(blackjackCues(turn,turn,viewer)).toEqual([]);
  const next={...turn,mySeats:[2,4] as const as (2|4)[],activeTurn:{...turn.activeTurn!,seat:4 as const,turnId:8}};
  expect(blackjackCues(turn,next,viewer)).toEqual(["turn"]);
});

test("insurance offers notify only participants; agreed insurance has a chip sound", () => {
  const before={...playing(),phase:"dealerCheck" as const,activeTurn:null};
  const offer:BlackjackGameSnapshot={...before,phase:"insurance",insurance:[{seat:2,userId:viewer,choice:null,amount:0,canEvenMoney:false}]};
  expect(blackjackCues(before,offer,viewer)).toEqual(["turn"]);
  expect(blackjackCues(before,offer,"0")).toEqual([]);
  const insured:BlackjackGameSnapshot={...offer,insurance:[{...offer.insurance![0],choice:"insurance",amount:300}]};
  expect(blackjackCues(offer,insured,viewer)).toEqual(["blackjack-chip"]);
});

test("action warning only counts down 3, 2, 1 for the same live decision, not other turns or zero", () => {
  const at=(seconds:number,key="decision")=>({key,seconds});
  expect(blackjackCountdownCue(null,at(3))).toBe(false);
  expect(blackjackCountdownCue(at(5),at(4))).toBe(false);
  for (const seconds of [3,2,1]) {
    expect(blackjackCountdownCue(at(seconds+1),at(seconds))).toBe(true);
    expect(blackjackCountdownCue(at(seconds),at(seconds))).toBe(false);
  }
  expect(blackjackCountdownCue(at(1),at(0))).toBe(false);
  expect(blackjackCountdownCue(at(4),at(2,"other seat"))).toBe(false);
  expect(blackjackCountdownCue(at(3),null)).toBe(false);
});
