import { expect, test, vi } from "vitest";
import { openingPackets, rollWallBreak } from "../../server/src/games/mahjong/rules/opening";
import { buildWall, Wall } from "../../server/src/games/mahjong/rules/tiles";
import { MahjongHand } from "../../server/src/games/mahjong/runtime/hand";
import { mahjongTestRegistration } from "../../server/src/games/mahjong/runtime/mahjongGame";
import { shuffle } from "./shuffle";
import { PlatformApplication } from "../../server/src/platform/application";

test.each([false,true])("opening groups and physical wall conserve tiles (flowers %s)", flowers=>{
  const dice=rollWallBreak(2,flowers ? 144 : 136,()=>0);
  const groups=openingPackets(2);
  expect(groups.slice(0,4).map(g=>g.seat)).toEqual([2,3,0,1]);
  expect(groups.slice(12)).toEqual([{seat:2,offsets:[48,52]},{seat:3,offsets:[49]},{seat:0,offsets:[50]},{seat:1,offsets:[51]}]);
  const tiles=buildWall(flowers,()=>0.999);
  const wall=new Wall(flowers,()=>0.999,dice.start);
  expect(wall.draw()).toBe(tiles[dice.start]);
  expect(wall.draw(true)).toBe(tiles[dice.start-1]);
  expect(wall.remaining).toBe(tiles.length-2);
  const hand=new MahjongHand(2,()=>0.999,()=>false,flowers ? {minimum:0,cap:8,sevenBypassesMinimum:false}:undefined,"sameTile",true);
  const view=hand.view(2,0);
  expect(view.counts).toEqual([13,13,14,13]);
  expect(view.drawnTileIndex).toBe(13);
  const geometry=hand.wallView()!;
  expect(geometry.front).toBe(53);
  expect(geometry.replacementSeats).toHaveLength(geometry.back);
  expect(geometry.replacementSeats.every(seat => seat >= 0 && seat < 4)).toBe(true);
  expect(view.remaining+53+geometry.back).toBe(tiles.length);
  expect(view.counts.reduce((a,b)=>a+b)+view.flowers.flat().length+view.remaining).toBe(tiles.length);
});

test("opening is synchronized, exposes no private tiles and rejects commands until its deadline", ()=>{
  vi.useFakeTimers();
  const app=new PlatformApplication([mahjongTestRegistration(()=>0.001,6000, {delayMs:550,strategy: turn=>({...turn,index:0})},false,true)]);
  const host={roomId:"r",guildId:"g",userId:"host",displayName:"Host"};
  try {
    app.createRoom({...host,roomName:"Test"});
    app.setReady({...host,ready:true});
    vi.advanceTimersByTime(5000);
    const get=()=>app.getRoom(host).game!;
    const first=get();
    expect(first.wall).toMatchObject({dice:[1,1,1],front:0,back:0,total:144});
    expect(first.hand.concealed).toEqual([]);
    expect(first.actions).toEqual([]);
    const {runtimeId,handNumber,revision}=first;
    const command={...host,gameId:"mahjong",request:{runtimeId,handNumber,revision,action:{kind:"discard",tile:0}}};
    expect(()=>app.gameAction(command)).toThrow();
    vi.advanceTimersByTime(3399);
    expect(get()).toEqual(first);
    vi.advanceTimersByTime(1);
    expect(get().wall?.readyAt).toBeNull();
    expect(get().hand.concealed).toHaveLength(14);
    expect(get().revision).toBe(revision+1);
    expect(()=>app.gameAction(command)).toThrow();
  } finally {app.dispose();vi.useRealTimers();}
});

test("a stale bot answer ends the local fixture without transferring a human seat", ()=>{
  vi.useFakeTimers();
  const app=new PlatformApplication([mahjongTestRegistration(()=>0.26,6000,{
    delayMs:550,
    strategy: turn=>({...turn,revision:turn.revision-1,index:0}),
  },false,true)]);
  const host={roomId:"r",guildId:"g",userId:"host",displayName:"Host"};
  try {
    app.createRoom({...host,roomName:"Test"});
    app.setReady({...host,ready:true});
    vi.advanceTimersByTime(8400);
    expect(app.getRoom(host).game?.hand.seat).toBe(1);
    vi.advanceTimersByTime(550);
    const room=app.getRoom(host);
    expect(room.status).toBe("WAITING");
    expect(room.seats.filter(seat=>seat.userId).map(seat=>seat.userId)).toEqual(["host"]);
    expect(room.game).toBeUndefined();
  } finally {app.dispose();vi.useRealTimers();}
});

test("physical opening reports the exact round-robin tail replacement seat order",()=>{
  const random=shuffle({78:34,82:35,77:36,76:27,75:28});
  let rolls=0;
  const hand=new MahjongHand(0,()=>rolls++<3 ? 0 : random(),()=>false,{minimum:0,cap:8,sevenBypassesMinimum:true},"sameTile",true);
  expect(hand.wallView()).toMatchObject({dice:[1,1,1],start:78,front:53,back:3,replacementSeats:[0,1,0]});
  expect(hand.view(null,0).counts).toEqual([14,13,13,13]);
  expect(hand.view(0,0).concealed.at(-1)).toBe(28);
  expect(hand.view(1,0).concealed.at(-1)).toBe(27);
});
