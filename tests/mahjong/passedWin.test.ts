import { expect, test } from "vitest";
import { MahjongHand, type PassedWinMode } from "../../server/src/games/mahjong/runtime/hand";
import { evaluateWin } from "../../server/src/games/mahjong/rules/scoring";
import type { Seat } from "../../server/src/games/mahjong/rules/tiles";
import { shuffle } from "./shuffle";

function turn(game: MahjongHand, seat: Seat, now: number) {
  expect(game.draw(seat)).toBe(true);
  const tile = game.view(seat, now).concealed.at(-1)!;
  expect(game.discard(seat, tile, now)).toBe(true);
}

function offered(game: MahjongHand, seat: Seat, now: number) {
  return game.view(seat, now).options.some(c => c.kind === "win");
}

function cycle(mode: PassedWinMode) {
  return new MahjongHand(0, shuffle({52:31,53:31,54:32,55:33,56:31}, false),
    seat => seat === 3, undefined, mode);
}

test.each(["sameTile","allDiscards"] as const)("pass suppresses only the selected scope until own draw (%s)", mode => {
  const game = cycle(mode);
  turn(game,0,0);
  expect(game.respond(0,{ kind:"pass" },1)).toBe(false);
  expect(game.respond(3,{ kind:"pass" },1)).toBe(true);
  expect(game.respond(3,{ kind:"win" },2)).toBe(false);
  game.advance(3000);
  expect(game.draw(3)).toBe(false);
  turn(game,1,4000);
  expect(offered(game,3,4000)).toBe(false);
  expect(game.respond(3,{ kind:"win" },4002)).toBe(false);
  game.advance(7000);
  turn(game,2,8000);
  expect(offered(game,3,8000)).toBe(mode === "sameTile");
  expect(game.view(null,8000).options).toEqual([]);
  game.advance(11000);
  turn(game,3,12000);
  game.advance(15000);
  turn(game,0,16000);
  expect(game.respond(3,{ kind:"win" },16002)).toBe(true);
  game.advance(19000);
  expect(game.view(null,19000)).toMatchObject({ phase:"win", seat:3 });
});

test("timeout counts, invalid replies do not consume a win and self draw is independent", () => {
  const game = cycle("sameTile");
  turn(game,0,0);
  expect(game.respond(3,{ kind:"chow", first:0 },10)).toBe(false);
  expect(offered(game,3,2999)).toBe(true);
  expect(game.respond(3,{ kind:"win" },3000)).toBe(false);
  game.advance(3000);
  turn(game,1,4000);
  expect(offered(game,3,4000)).toBe(false);
  game.advance(7000);
  turn(game,2,8000);
  game.advance(11000);
  game.draw(3);
  expect(game.selfDrawWin(3)).toBe(true);
});

test("lower call with an eligible win starts restriction, another pung does not clear it", () => {
  const game = new MahjongHand(0, shuffle({1:31,5:31,9:32,13:32,52:31,53:32,54:33},false),
    seat => seat === 1, undefined,"allDiscards");
  turn(game,0,0);
  expect(offered(game,1,0)).toBe(true);
  for (const now of [0,8000]) {
    expect(game.respond(1,{ kind:"pung" },now+1)).toBe(true);
    game.advance(now+3000);
    expect(game.discard(1,game.view(1,now+3200).concealed.at(-1)!,now+3200)).toBe(true);
    game.advance(now+6200);
    turn(game,2,now+8000);
    expect(offered(game,1,now+8000)).toBe(false);
  }
  expect(game.view(null,16000).melds[1]).toHaveLength(2);
});

test("below-minimum pung offer cannot start a restriction when chow skips the waiting seat", () => {
  // Two pairs wait. Completing 中 adds one fan to 對對糊 and 無花.
  const fixed: Record<number,number> = {52:30,53:30,54:30,55:30,56:2,1:3,5:4,9:31};
  [2,2,31,31,9,9,9,12,12,12,18,18,18].forEach((tile,i) => fixed[3+4*i] = tile);
  const game = new MahjongHand(0,shuffle(fixed), (seat, concealed, melds, tile, _, context) =>
    seat === 3 && !!evaluateWin({ ...context, concealed, melds, tile, roundWind:0 },
      { minimum:5, cap:8, profile:"house", pairs:"distinctPairs", smallWinds:"off", fourConcealed:false }),
    { minimum:5,cap:8,sevenBypassesMinimum:false },"allDiscards");
  // Clear the opening discard first so 地糊 cannot override the minimum check.
  for (const seat of [0,1,2,3] as const) {
    turn(game,seat,seat*4000);
    game.advance(seat*4000+3000);
  }
  turn(game,0,16000);
  expect(offered(game,3,16000)).toBe(false);
  expect(game.respond(3,{ kind:"pass" },16002)).toBe(true);
  expect(game.respond(1,{ kind:"chow", first:2 },16004)).toBe(true);
  game.advance(19000);
  expect(game.discard(1,31,19200)).toBe(true);
  expect(offered(game,3,19200)).toBe(true);
});

test.each([true,false])("kong replacement completes the cycle, including flowers (%s)", flowers => {
  const fixed = {2:31,6:31,10:31,52:31,53:32};
  const random = flowers ? shuffle({...fixed,143:34,142:35,141:22}) : shuffle({...fixed,135:22},false);
  const game = new MahjongHand(0,random,seat => seat===2,
    flowers ? { minimum:0,cap:8,sevenBypassesMinimum:false } : undefined,"allDiscards");
  turn(game,0,0);
  expect(offered(game,2,0)).toBe(true);
  expect(game.respond(2,{ kind:"kong" },1)).toBe(true);
  game.advance(3000);
  expect(game.discard(2,22,3200)).toBe(true);
  game.advance(6200);
  turn(game,3,8000);
  expect(offered(game,2,8000)).toBe(true);
});

test.each(["sameTile","allDiscards"] as const)("passing a robbery carries over to the following discard (%s)", mode => {
  const game = new MahjongHand(0,shuffle({1:2,5:2,52:2,56:2,135:24},false),
    (seat,_,__,tile,___,ctx) => seat===2 && (ctx.source==="robKong" || tile===24), undefined,mode);
  turn(game,0,0);
  game.respond(1,{ kind:"pung" },1);
  game.advance(3000);
  game.discard(1,game.view(1,3200).concealed[0],3200);
  game.advance(6200);
  for (const [i,s] of ([2,3,0] as const).entries()) {
    turn(game,s,8000+i*4000);
    game.advance(11000+i*4000);
  }
  game.draw(1);
  expect(game.declareKong(1,2,20000)).toBe(true);
  expect(game.respond(2,{ kind:"pass" },20002)).toBe(true);
  expect(game.discard(1,24,20004)).toBe(true);
  expect(offered(game,2,20004)).toBe(mode==="sameTile");
});
