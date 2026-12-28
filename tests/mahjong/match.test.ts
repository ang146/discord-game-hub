import { expect, test } from "vitest";
import { MahjongMatch, type MatchSettings } from "../../server/src/games/mahjong/runtime/match";
import { seats } from "../../server/src/games/mahjong/rules/tiles";
import { shuffle } from "./shuffle";

function settings(): MatchSettings {
  return {
    initialDealer: 2, circles: 1, flowers: false, passedWin: "sameTile",
    scoring: { profile:"house", minimum:5, cap:4, pairs:"distinctPairs", smallWinds:"fixed10", fourConcealed:false },
    payment: { ladder:"half", discard:"half" },
  };
}

function opening(position: 0 | 1) {
  const fixed: Record<number,number> = {52:33};
  [0,1,2,3,4,5,9,10,11,18,19,20,33].forEach((t,i) => fixed[4*i+position]=t);
  return shuffle(fixed,false);
}

test("locked settings, dealer repeat, discard rotation, cumulative totals and stale results", () => {
  const options = settings();
  const match = new MahjongMatch(options);
  options.initialDealer = 0;
  options.scoring.cap = 30;
  options.payment.discard = "full";
  const first = match.startHand(opening(0));
  expect(match.settle(first)).toBeNull();
  expect(() => match.startHand(opening(0))).toThrow();
  expect(first.draw(2)).toBe(true);
  expect(first.selfDrawWin(2)).toBe(true);
  const result = match.settle(first)!;
  expect(result.outcome).toMatchObject({ kind:"selfDraw", winner:2, score:{ intrinsic:13, payable:4 } });
  expect(result.revealedHands.map(hand=>hand.tiles.length)).toEqual([13,13,14,13]);
  expect(result.revealedHands[2].tiles).toEqual(first.view(2,0).concealed);
  expect(result.revealedHands[2].winningTileIndex).toBe(13);
  expect(result.deltas).toEqual([-32n,-32n,96n,-32n]);
  expect(match.progress.dealer).toBe(2);
  expect(match.settle(first)).toBeNull();
  result.progress.totals[0] = 99n;
  const second = match.startHand(opening(1));
  expect(match.settle(first)).toBeNull();
  second.draw(2);
  second.discard(2,33,0);
  expect(second.respond(3,{ kind:"win" },10)).toBe(true);
  second.advance(6000);
  const next = match.settle(second)!;
  expect(next.outcome).toMatchObject({ kind:"discard", from:2, winner:3, score:{ intrinsic:13 } });
  expect(next.deltas).toEqual([-16n,-16n,-32n,64n]);
  expect(match.progress).toMatchObject({ dealer:3, completedCircles:0, totals:[-48n,-48n,64n,32n] });
});

test.each([1,2,4] as const)("%i circles from nonzero dealer, with repeat at final seat", circles => {
  const match = new MahjongMatch({ ...settings(), circles });
  for (let n=0; n<circles*4; n++) {
    const dealer = seats[(n+2)%4];
    expect(match.progress).toMatchObject({ dealer, roundWind:Math.floor(n/4), finished:false });
    if (n===circles*4-1) {
      const repeat = match.startHand(opening(0));
      repeat.draw(dealer);
      repeat.selfDrawWin(dealer);
      expect(match.settle(repeat)?.progress).toMatchObject({ dealer, completedCircles:circles-1, finished:false });
    }
    const hand = match.startHand(() => 0.999);
    for (let i=0;i<84;i++) {
      const seat = seats[(dealer+i)%4];
      const now = i*8000;
      hand.draw(seat);
      hand.discard(seat,hand.view(seat,now).concealed.at(-1)!,now);
      hand.advance(now+6000);
    }
    const exhausted = match.settle(hand)!;
    expect(exhausted.deltas).toEqual([0n,0n,0n,0n]);
    expect(exhausted.revealedHands).toHaveLength(4);
    expect(exhausted.revealedHands.every(hand=>hand.tiles.length===13 && hand.winningTileIndex===null)).toBe(true);
  }
  expect(match.progress).toMatchObject({ dealer:null, roundWind:null, completedCircles:circles, finished:true });
  expect(match.progress.totals.reduce((a,b) => a+b)).toBe(0n);
  expect(() => match.startHand(opening(0))).toThrow();
});

test("flower-only win settles before normal draw and foreign match cannot settle it", () => {
  const match = new MahjongMatch({ ...settings(), flowers:{sevenBypassesMinimum:true} });
  const hand = match.startHand(shuffle({1:34,5:35,9:36,13:37,17:38,21:39,25:40}));
  expect(hand.decideSeven(3,true)).toBe(true);
  expect(new MahjongMatch(settings()).settle(hand)).toBeNull();
  const settled = match.settle(hand)!;
  expect(settled.revealedHands[3].flowers).toHaveLength(7);
  expect(settled.revealedHands[3].winningTileIndex).toBeNull();
  expect(settled).toMatchObject({
    outcome:{ kind:"selfDraw", winner:3, score:{ intrinsic:3 } },
    deltas:[-16n,-16n,-16n,48n], progress:{ dealer:3 },
  });
});

test("robbery pays from the declarer and uses the chosen claimant's own score", () => {
  const options = settings();
  options.scoring.minimum = 3;
  options.payment.discard = "full";
  options.initialDealer = 0;
  const match = new MahjongMatch(options);
  const fixed: Record<number,number> = {1:2,5:2,52:2,56:2,135:24};
  for (const seat of [2,3]) {
    const dragon = seat===2 ? 31 : 32;
    const wind = 27+seat;
    [0,1,9,10,11,dragon,dragon,dragon,wind,wind,wind,25,25].forEach((t,i) => fixed[seat+4*i]=t);
  }
  const hand = match.startHand(shuffle(fixed,false));
  hand.draw(0);
  hand.discard(0,2,0);
  hand.respond(1,{kind:"pung"},1);
  hand.advance(6000);
  hand.discard(1,hand.view(1,6400).concealed[0],6400);
  hand.advance(12400);
  for (const [i,seat] of ([2,3,0] as const).entries()) {
    const now = 16000+i*8000;
    hand.draw(seat);
    hand.discard(seat,hand.view(seat,now).concealed.at(-1)!,now);
    hand.advance(now+6000);
  }
  hand.draw(1);
  expect(hand.declareKong(1,2,40000)).toBe(true);
  hand.respond(3,{kind:"win"},40004);
  hand.respond(2,{kind:"win"},40008);
  hand.advance(46000);
  const result = match.settle(hand)!;
  expect(result.outcome).toMatchObject({ kind:"robKong", winner:2, from:1, score:{ intrinsic:4 } });
  expect(result.deltas).toEqual([0n,-96n,96n,0n]);
  expect(result.revealedHands[2].tiles.at(-1)).toBe(2);
  expect(result.revealedHands[2].tiles.length).toBe(14);
  expect(result.revealedHands[1].melds[0].tiles).toEqual([2,2,2]);
});

test("a bot's below-minimum shape cannot open a response window", () => {
  const fixed: Record<number,number> = {52:30,53:33};
  [0,1,2,3,4,5,9,10,11,18,19,20,33].forEach((tile,i)=>fixed[4*i+3]=tile);
  const match = new MahjongMatch({...settings(),initialDealer:0});
  const hand = match.startHand(shuffle(fixed,false),false,[3]);
  hand.draw(0);
  hand.discard(0,30,0);
  hand.draw(1);
  expect(hand.discard(1,33,100)).toBe(true);
  expect(hand.deadline).toBeNull();
  expect(hand.legalActions(3,100)).toEqual([]);
  expect(hand.fanHint(3,100,0)).toBeUndefined();
});
