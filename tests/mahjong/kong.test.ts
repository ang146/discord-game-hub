import { expect, test } from "vitest";
import { MahjongHand } from "../../server/src/games/mahjong/runtime/hand";
import { evaluateWin } from "../../server/src/games/mahjong/rules/scoring";
import { seats, tileCounts, type Seat } from "../../server/src/games/mahjong/rules/tiles";
import { shuffle } from "./shuffle";

const quad = { 0:31,4:31,8:31,12:31 };

function conserved(game: MahjongHand, size = 136) {
  const view = game.view(null, 0);
  const tiles = seats.flatMap(s => {
    const own = game.view(s, 0);
    return [...own.concealed, ...own.melds[s].flatMap(m => m.tiles)];
  });
  tiles.push(...view.river.map(r => r.tile));
  if (view.robbed) tiles.push(view.robbed.tile);
  expect(tiles.length + view.flowers.flat().length + view.remaining).toBe(size);
  tileCounts(tiles);
}

test("concealed kongs require own draw and four tiles, publish declared faces and chain tail draws", () => {
  const sources: string[] = [];
  const game = new MahjongHand(0, shuffle({ ...quad,16:32,20:32,24:32,28:32,135:24,134:23 }, false),
    (_, __, ___, ____, _____, context) => { sources.push(context.source); return false; });
  expect(game.declareKong(0,31,0)).toBe(false);
  game.draw(0);
  expect(game.declareKong(1,31,1)).toBe(false);
  expect(game.declareKong(0,33,1)).toBe(false);
  expect(game.legalActions(0,1)).toContainEqual({kind:"declareKong",tile:31,kongType:"concealed"});
  expect(game.legalActions(1,1)).toEqual([]);
  sources.length = 0;
  expect(game.declareKong(0,31,1)).toBe(true);
  expect(game.declareKong(0,31,1)).toBe(false);
  expect(game.view(0,1).concealed.at(-1)).toBe(24);
  expect(game.view(0,1).drawnTileIndex).toBe(10);
  expect(game.view(0,1).melds[0][0].tiles).toEqual([31,31,31,31]);
  for (const viewer of [null,1,2,3] as const) {
    expect(game.view(viewer,1).melds[0][0]).toMatchObject({ concealed: true, tiles: [31,31,31,31] });
  }
  game.selfDrawWin(0);
  expect(game.declareKong(0,32,2)).toBe(true);
  expect(game.view(0,2).concealed.at(-1)).toBe(23);
  expect(game.view(0,2).drawnTileIndex).toBe(7);
  game.selfDrawWin(0);
  expect(sources).toEqual(["kongDraw","doubleKongDraw"]);
  conserved(game);
});

test.each([true,false])("exposed kong replaces once, flowers interrupt kong scoring (flowers=%s)", flowers => {
  const wall = { 1:31,5:31,9:31,52:31,143:34,142:35,141:19 };
  const random = flowers ? shuffle(wall) : shuffle({ 1:31,5:31,9:31,52:31,135:19 }, false);
  const game = new MahjongHand(0, random, (seat, _, __, tile, from, context) =>
    seat === from && tile === 19 && context.source === (flowers ? "draw" : "kongDraw"),
    flowers ? { minimum: 3, cap: 8, sevenBypassesMinimum: false } : undefined);
  game.draw(0);
  game.discard(0,31,0);
  expect(game.respond(1,{ kind: "kong" },1)).toBe(true);
  game.advance(6000);
  const view = game.view(null,6000);
  expect(view.river).toEqual([]);
  expect(view.melds[1][0].tiles).toEqual([31,31,31,31]);
  expect(view.flowers[1]).toEqual(flowers ? [34,35] : []);
  expect(game.selfDrawWin(1)).toBe(true);
  conserved(game, flowers ? 144 : 136);
});

function drawDiscard(game: MahjongHand, seat: Seat, time: number) {
  expect(game.draw(seat)).toBe(true);
  expect(game.discard(seat, game.view(seat,time).concealed.at(-1)!,time)).toBe(true);
  game.advance(time+6000);
}

test("empty wall blocks even an otherwise valid concealed kong", () => {
  const game = new MahjongHand(1, shuffle({ 3:31,7:31,11:31,15:31 },false), () => false);
  for (let i=0; i<83; i++) drawDiscard(game, seats[(i+1)%4], i*8000);
  game.draw(0);
  expect(game.view(0,0).remaining).toBe(0);
  expect(game.declareKong(0,31,680000)).toBe(false);
  conserved(game);
});

// Two seats wait for 3萬. Dragon, seat wind and robbery together meet three fan.
function added(minimum: 3 | 5 = 3) {
  const fixed: Record<number,number> = { 1:2,5:2,52:2,56:2,135:24 };
  for (const seat of [2,3]) {
    const dragon = seat === 2 ? 31 : 32;
    const wind = 27+seat;
    [0,1,9,10,11,dragon,dragon,dragon,wind,wind,wind,25,25].forEach((t,i) => fixed[seat+4*i] = t);
  }
  const game = new MahjongHand(0, shuffle(fixed,false), (seat, concealed, melds, tile, from, context) => {
    if (context.source !== "robKong") return context.source === "kongDraw" && tile === 24;
    expect(from).toBe(1);
    const facts = { concealed, melds, tile, roundWind: 0 as const, ...context };
    const rules = {
      profile: "house", minimum, cap: 8, smallWinds: "fixed10", pairs: "distinctPairs", fourConcealed: false,
    } as const;
    const score = evaluateWin(facts,rules);
    if (seat >= 2 && minimum === 3) {
      expect(score?.intrinsic).toBe(4);
      expect(score?.awards.map(a => a.name)).toContain("搶槓");
    }
    if (!score) {
      const shape = evaluateWin(facts,{...rules,minimum:0});
      if (shape) return {actual:shape.intrinsic,required:minimum};
    }
    return !!score;
  });
  game.draw(0);
  game.discard(0,2,0);
  expect(game.respond(1,{ kind: "pung" },1)).toBe(true);
  game.advance(6000);
  expect(game.declareKong(1,2,6004)).toBe(false);
  game.discard(1,game.view(1,6400).concealed[0],6400);
  game.advance(12400);
  drawDiscard(game,2,16000);
  drawDiscard(game,3,24000);
  drawDiscard(game,0,32000);
  game.draw(1);
  expect(game.declareKong(1,2,40000)).toBe(true);
  return game;
}

test("robbing is win-only, clockwise priority beats arrival order, no tail draw or duplicate tile", () => {
  const game = added();
  const publicBefore = game.view(null,40000);
  const before = game.view(1,40000);
  expect(before).toMatchObject({ deadline:46000, robbing:{ from:1,tile:2 }, options:[] });
  expect(before.concealed).toContain(2);
  expect(before.melds[1][0].kind).toBe("pung");
  expect(game.view(null,40000).options).toEqual([]);
  expect(game.view(2,40000).options).toEqual([{ kind:"win" }]);
  expect(game.respond(2,{ kind:"pung" },40004)).toBe(false);
  expect(game.respond(0,{ kind:"win" },40004)).toBe(false);
  expect(game.declareKong(1,2,40008)).toBe(false);
  expect(game.discard(1,2,40008)).toBe(false);
  expect(game.respond(3,{ kind:"win" },40012)).toBe(true);
  expect(game.view(null,40012)).toEqual(publicBefore);
  conserved(game);
  expect(game.respond(2,{ kind:"win" },45999)).toBe(true);
  game.advance(46000);
  const end = game.view(1,46000);
  expect(end).toMatchObject({ phase:"win", seat:2, robbed:{ from:1,tile:2 }, remaining:before.remaining });
  expect(end.melds[1][0].tiles).toEqual([2,2,2]);
  expect(end.concealed).not.toContain(2);
  expect(game.respond(3,{ kind:"win" },46000)).toBe(false);
  conserved(game);
});

test.each(["passes","deadline","below minimum"])("upgrade commits once after %s", mode => {
  const game = added(mode === "below minimum" ? 5 : 3);
  if (mode === "below minimum") {
    expect(game.fanHint(2,40000,0)).toEqual({kind:"win",tile:2,actual:4,required:5,expiresAt:44000});
    expect(game.legalActions(2,40000)).toEqual([]);
    expect(game.respond(2,{kind:"win"},40001)).toBe(false);
    game.advance(43999);
    expect(game.view(null,43999).robbing).toEqual({from:1,tile:2});
    game.advance(44000);
  } else {
    expect(game.respond(2,{ kind:"pass" },39996)).toBe(false);
    expect(game.respond(2,{ kind:"pass" },40004)).toBe(true);
    expect(game.respond(2,{ kind:"win" },40008)).toBe(false);
    if (mode === "passes") expect(game.respond(3,{ kind:"pass" },40012)).toBe(true);
    else {
      game.advance(45999);
      expect(game.view(null,45999).phase).toBe("claims");
      expect(game.respond(3,{ kind:"win" },46000)).toBe(false);
      game.advance(46000);
    }
  }
  const view = game.view(1,46000);
  expect(view).toMatchObject({ phase:"discard", deadline:null, remaining:78, robbing:null });
  expect(view.melds[1][0]).toMatchObject({ kind:"kong", added:true, from:0, tiles:[2,2,2,2] });
  game.advance(48000);
  expect(game.selfDrawWin(1)).toBe(true);
  conserved(game);
});


test("settled reveal includes formerly concealed kongs, while live hand never publishes a reveal", () => {
  const game = new MahjongHand(0,shuffle({...quad,135:24},false),()=>true);
  game.draw(0);
  expect(game.declareKong(0,31,1)).toBe(true);
  expect(game.settlementHands()).toBeNull();
  expect(game.view(null,1).melds[0][0].tiles).toEqual([31,31,31,31]);
  expect(game.selfDrawWin(0)).toBe(true);
  const reveal = game.settlementHands()!;
  expect(reveal[0].melds[0].tiles).toEqual([31,31,31,31]);
  expect(reveal[0].tiles).toEqual(game.view(0,1).concealed);
  expect(reveal[0].winningTileIndex).toBe(reveal[0].tiles.length-1);
  expect(reveal[0].tiles.at(-1)).toBe(24);
  reveal[0].melds[0].tiles.pop();
  expect(game.settlementHands()![0].melds[0].tiles).toHaveLength(4);
});

test.each([true,false])("only thirteen orphans can rob a concealed kong (accept=%s)",accept=>{
  const orphans=[0,8,9,17,18,26,27,28,29,30,32,33,0];
  const fixed={...quad,...Object.fromEntries(orphans.map((t,i)=>[1+4*i,t]))};
  const game=new MahjongHand(0,shuffle(fixed,false),(seat,_,__,___,____,context)=>seat!==0&&context.source==="robKong");
  game.draw(0);const remaining=game.view(null,0).remaining;
  expect(game.declareKong(0,31,100)).toBe(true);
  expect(game.view(1,100).options).toEqual([{kind:"win"}]);
  expect(game.view(2,100).options).toEqual([]);
  expect(game.view(3,100).options).toEqual([]);
  expect(game.respond(1,{kind:accept?"win":"pass"},101)).toBe(true);
  if(accept){
    expect(game.view(null,101)).toMatchObject({phase:"win",robbed:{from:0,tile:31},remaining});
    expect(game.view(0,101).concealed.filter(t=>t===31)).toHaveLength(3);
    expect(game.view(0,101).melds[0]).toEqual([]);
  }else{
    expect(game.view(null,101)).toMatchObject({phase:"discard",remaining:remaining-1});
    expect(game.view(0,101).melds[0][0]).toMatchObject({concealed:true,tiles:[31,31,31,31]});
  }
  conserved(game);
});
