import { expect, test } from "vitest";
import { MahjongHand } from "../../server/src/games/mahjong/runtime/hand";
import { seats, tileCounts, type Seat } from "../../server/src/games/mahjong/rules/tiles";
import { winningShapes } from "../../server/src/games/mahjong/rules/hand";
import { shuffle } from "./shuffle";
import { chooseDiscard } from "../../server/src/games/mahjong/bot/discard";

function seeded(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

test("private views are detached and outsiders cannot see concealed tiles or claims", () => {
  const game = new MahjongHand(1, seeded(10), () => false);
  expect(game.view(null, 0)).toMatchObject({ counts: [13,13,13,13], concealed: [], options: [] });
  const mine = game.view(1, 0);
  mine.concealed.splice(0);
  expect(game.view(1, 0).concealed).toHaveLength(13);
  expect(game.view(1,0).drawnTileIndex).toBeNull();
  expect(game.draw(0)).toBe(false);
  expect(game.draw(1)).toBe(true);
  expect(game.draw(1)).toBe(false);
  expect(game.view(1,0).drawnTileIndex).toBe(13);
  expect(game.view(0,0).drawnTileIndex).toBeNull();
  expect(game.view(null,0).drawnTileIndex).toBeNull();
  expect(game.selfDrawWin(1)).toBe(false);
  const tile = game.view(1, 0).concealed[0];
  expect(game.discard(0, tile, 0)).toBe(false);
  expect(game.discard(1, 42, 0)).toBe(false);
  expect(game.discard(1, tile, 0)).toBe(true);
  expect(game.view(1,0).drawnTileIndex).toBeNull();
  expect(game.discard(1, tile, 0)).toBe(false);
  expect(game.view(null, 0).options).toEqual([]);
});

test("all 84 draws are playable when nobody wins or calls, including the final discard", () => {
  const game = new MahjongHand(2, seeded(23), () => false);
  for (let draw = 0; draw < 84; draw++) {
    const seat = seats[(draw + 2) % 4];
    const now = draw * 7000;
    expect(game.draw(seat)).toBe(true);
    expect(game.discard(seat, game.view(seat, now).concealed[13], now)).toBe(true);
    game.advance(now + 6000);
  }
  const end = game.view(null, 600000);
  expect(end).toMatchObject({ phase: "exhausted", remaining: 0, deadline: null });
  const all = seats.flatMap(seat => game.view(seat, 600000).concealed).concat(end.river.map(r => r.tile));
  expect(tileCounts(all).every(count => count === 4)).toBe(true);
  expect(game.draw(2)).toBe(false);
});

test("the real final wall discard lets only a winner claim", () => {
  const game = new MahjongHand(2,seeded(23),(seat,_,__,___,from,context)=>seat===0&&seat!==from&&context.last===true&&context.source==="discard");
  for(let draw=0;draw<84;draw++){
    const seat=seats[(draw+2)%4], now=draw*7000;
    expect(game.draw(seat)).toBe(true);
    expect(game.discard(seat,game.view(seat,now).concealed[13],now)).toBe(true);
    if(draw===83){
      expect(game.view(0,now).options).toEqual([{kind:"win"}]);
      expect(game.view(2,now).options).toEqual([]);
      expect(game.view(3,now).options).toEqual([]);
      expect(game.respond(0,{kind:"win"},now+1)).toBe(true);
      expect(game.view(null,now+1).phase).toBe("win");
    }else game.advance(now+6000);
  }
});

test("the scoring hook controls self-draw and discard wins and finished hands reject moves", () => {
  const game = new MahjongHand(0, seeded(4), (seat, _, __, ___, from) => seat !== from);
  game.draw(0);
  expect(game.selfDrawWin(0)).toBe(false);
  game.discard(0, game.view(0, 0).concealed[0], 100);
  expect(game.view(null, 100)).toMatchObject({ phase: "claims", deadline: 6100, options: [] });
  expect(game.respond(2, { kind: "win" }, 200)).toBe(true);
  expect(game.draw(1)).toBe(false);
  expect(game.view(1,0).drawnTileIndex).toBeNull();
  expect(game.view(0,0).drawnTileIndex).toBeNull();
  expect(game.view(null,0).drawnTileIndex).toBeNull();
  game.advance(6099);
  expect(game.view(null, 6099).phase).toBe("claims");
  game.advance(6100);
  expect(game.view(null, 6100)).toMatchObject({ phase: "win", seat: 2, deadline: null });
  expect(game.respond(1, { kind: "win" }, 6100)).toBe(false);
  expect(game.draw(2)).toBe(false);
  const other = new MahjongHand(0, seeded(4), (seat, _, __, ___, from) => seat === from);
  other.draw(0);
  expect(other.selfDrawWin(0)).toBe(true);
  expect(other.selfDrawWin(0)).toBe(false);
});

test.each([
  { kind: "chow", seed: 4, seat: 1 },
  { kind: "pung", seed: 22, seat: 2 },
  { kind: "kong", seed: 597, seat: 2 },
] as const)("accepted $kind transfers the discard once and only a kong draws a replacement", ({ kind, seed, seat }) => {
  const game = new MahjongHand(0, seeded(seed), () => true);
  game.draw(0);
  game.discard(0, game.view(0, 0).concealed[0], 0);
  const claim = game.view(seat, 1).options.find(c => c.kind === kind);
  if (!claim) throw new Error("Missing seeded claim fixture");
  expect(game.respond(seat, claim, 1)).toBe(true);
  game.advance(6000);
  const result = game.view(seat, 6000);
  expect(result).toMatchObject({ phase: "discard", seat, river: [], remaining: kind === "kong" ? 82 : 83 });
  expect(result.concealed).toHaveLength(11);
  expect(result.drawnTileIndex).toBe(kind === "kong" ? 10 : null);
  expect(game.view(null,6000).drawnTileIndex).toBeNull();
  expect(result.melds[seat]).toHaveLength(1);
  expect(result.melds[seat][0].tiles).toHaveLength(kind === "kong" ? 4 : 3);
  expect(game.selfDrawWin(seat)).toBe(kind === "kong");
});

test("four discard bots complete a deterministic hand using only their own view", () => {
  function play() {
    const game = new MahjongHand(0, seeded(139), (_, tiles, melds, tile) =>
      winningShapes([...tiles, tile], melds.length, "distinctPairs").length > 0);
    for (let i = 0; i < 84; i++) {
      const now = i * 7000;
      const seat: Seat = seats[i % 4];
      expect(game.draw(seat)).toBe(true);
      if (game.selfDrawWin(seat)) break;
      const { concealed, river } = game.view(seat, now);
      const discard = chooseDiscard({ concealed, declared: 0, visible: river.map(r => r.tile) }, "distinctPairs");
      expect(game.discard(seat, discard, now)).toBe(true);
      for (const other of seats) {
        if (game.view(other, now).options.some(c => c.kind === "win")) game.respond(other, { kind: "win" }, now);
      }
      game.advance(now + 6000);
      if (game.view(null, now + 6000).phase === "win") break;
    }
    return game.view(null, 600000);
  }
  const result = play();
  expect(result.phase).toBe("win");
  expect(play()).toEqual(result);
});

test("duplicate draw is identified by slot, not by identical tile value", () => {
  const game = new MahjongHand(0, shuffle({0:7,52:7},false),()=>false);
  expect(game.view(0,0).concealed[0]).toBe(7);
  game.draw(0);
  const draw = game.view(0,0);
  expect(draw.concealed[13]).toBe(7);
  expect(draw.drawnTileIndex).toBe(13);
  expect(draw.concealed.filter(t=>t===7).length).toBeGreaterThan(1);
  game.discard(0,7,0);
  expect(game.view(0,0).drawnTileIndex).toBeNull();
  expect(game.view(0,0).concealed.filter(t=>t===7)).toHaveLength(draw.concealed.filter(t=>t===7).length-1);
});

test("chow cannot discard either tile completing the consumed sequence",()=>{
  const game=new MahjongHand(0,shuffle({0:2,1:3,5:4,9:5,13:2,17:27},false),()=>false);
  game.draw(0); expect(game.discard(0,2,0)).toBe(true);
  expect(game.respond(1,{kind:"chow",first:2},1)).toBe(true); game.advance(6000);
  expect(game.legalActions(1,6000)).not.toContainEqual({kind:"discard",tile:2});
  expect(game.legalActions(1,6000)).not.toContainEqual({kind:"discard",tile:5});
  expect(game.discard(1,5,6000)).toBe(false); expect(game.discard(1,2,6000)).toBe(false);
  expect(game.discard(1,27,6000)).toBe(true);
});
test("pung cannot immediately discard the same tile",()=>{
  const game=new MahjongHand(0,shuffle({0:2,1:2,5:2,9:2,13:27},false),()=>false);
  game.draw(0); expect(game.discard(0,2,0)).toBe(true);
  expect(game.respond(1,{kind:"pung"},1)).toBe(true); game.advance(6000);
  expect(game.legalActions(1,6000)).not.toContainEqual({kind:"discard",tile:2});
  expect(game.discard(1,2,6000)).toBe(false); expect(game.discard(1,27,6000)).toBe(true);
});
