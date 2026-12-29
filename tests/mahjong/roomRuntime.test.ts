import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MahjongTable } from "../../client/src/games/mahjong/MahjongTable";
import { MAHJONG_COLLECTION_MS, MAHJONG_REVEAL_HOLD_MS, MAHJONG_FINAL_RANKING_MS } from "../../shared/games/mahjong/v2Mahjong";
import { MAHJONG_OPENING_MS } from "../../shared/games/mahjong/opening";
import { rollWallBreak } from "../../server/src/games/mahjong/rules/opening";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PlatformApplication, type JsonObject } from "../../server/src/platform/application";
import { mahjongTestRegistration } from "../../server/src/games/mahjong/runtime/mahjongGame";
import { ScoreService } from "../../server/src/platform/application/scoreService";
import { shuffle } from "./shuffle";

const settings = {
  initialDealer: 0, circles: 1, flowers: false, passedWin: "sameTile",
  scoring: { minimum: 3, cap: 8, profile: "house", pairs: "distinctPairs", smallWinds: "fixed10", fourConcealed: false },
  payment: { ladder: "half", discard: "half" },
};
const people = ["east","south","west","north","viewer"].map(userId => ({
  guildId: "g", roomId: "r", userId, displayName: userId, preference: "AUTO_SEAT" as const,
}));
const [host, second,,, viewer] = people;

function fixture(random: () => number) {
  const scores = new ScoreService();
  const registration = mahjongTestRegistration(random, 200, undefined, true, false, scores);
  if (!registration.create) throw new Error("Missing runtime factory");
  const create = vi.fn(registration.create);
  const app = new PlatformApplication([{ ...registration, create }], undefined, undefined, scores);
  app.createRoom({ ...host, roomName:"Test" });
  for (const user of people.slice(1,4)) app.joinRoom(user);
  app.joinRoom({ ...viewer, preference:"SPECTATE" });
  function start(configuration: JsonObject = settings) {
    app.updatePreGameConfig({ ...host, configuration });
    for (const user of people.slice(0,3)) app.setReady({ ...user, ready:true });
    expect(vi.getTimerCount()).toBe(0);
    app.setReady({ ...people[3], ready:true });
    vi.advanceTimersByTime(5000);
  }
  const view = (id: number) => app.getRoom(people[id]).game!;
  function request(id: number, action: unknown) {
    const { runtimeId, revision, handNumber } = view(id);
    return { ...people[id], gameId:"mahjong", request:{ runtimeId, revision, handNumber, action } };
  }
  const act = (id: number, action: unknown) => app.gameAction(request(id,action)).game!;
  return { app, start, view, act, request, create };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test("requires explicit validated host configuration and four ready humans, locks settings", () => {
  const { app, start } = fixture(() => 0.999);
  expect(() => app.setReady({ ...host, ready:true })).toThrow();
  expect(() => app.updatePreGameConfig({ ...second, configuration:settings })).toThrow();
  const invalid: JsonObject[] = [{initialDealer:4},{circles:3},{flowers:true},{scoring:{...settings.scoring,cap:0}},
    {payment:{...settings.payment,discard:"other"}},{passedWin:"none"},{bots:true}];
  for (const patch of invalid) {
    expect(() => app.updatePreGameConfig({ ...host, configuration:{...settings,...patch} })).toThrow();
  }
  start();
  expect(() => app.updatePreGameConfig({ ...host, configuration:settings })).toThrow();
  app.dispose();
});

test("only current connected seat can act, stale and forged requests fail, no hidden projection", () => {
  const { app, start, view, act, request } = fixture(() => 0.999);
  start();
  const draw = request(0,{kind:"draw"});
  for (const user of [second,viewer,{...host,userId:"stranger"}]) {
    expect(() => app.gameAction({ ...draw, userId:user.userId })).toThrow();
  }
  for (const patch of [{runtimeId:"wrong"},{handNumber:0},{revision:0},{seat:0},{action:{kind:"draw",seat:0}}]) {
    expect(() => app.gameAction({ ...draw, request:{...draw.request,...patch} })).toThrow();
  }
  app.presenceChanged(host,"disconnected");
  expect(() => app.gameAction(draw)).toThrow();
  app.presenceChanged(host,"reconnected");
  app.gameAction(draw);
  expect(() => app.gameAction(draw)).toThrow();
  expect(() => act(0,{kind:"discard",tile:99})).toThrow();
  expect(view(0).hand.concealed).toHaveLength(14);
  expect(view(1).hand.concealed).toHaveLength(13);
  expect(view(4).hand).toMatchObject({ concealed:[], options:[] });
  expect(JSON.stringify(view(4))).not.toContain("wall");
  expect(app.leaveRoom(viewer).room?.status).toBe("IN_PLAY");
  expect(app.leaveRoom(second).room?.status).toBe("WAITING");
  expect(vi.getTimerCount()).toBe(0);
  app.dispose();
});

function firstDiscard(two: boolean) {
  const fixed: Record<number,number> = {52:33};
  for (const seat of two ? [1,2] : [1]) {
    [0,1,2,3,4,5,9,10,11,18,19,20,33].forEach((t,i) => fixed[4*i+seat]=t);
  }
  return shuffle(fixed,false);
}

test("simultaneous responders keep their revision and reveal no partial reply or winning decomposition", () => {
  const random = firstDiscard(true);
  let remaining=135;
  const { app, start, view, act, request } = fixture(()=>remaining-- > 0 ? random() : .999);
  start();
  act(0,{kind:"draw"});
  act(0,{kind:"discard",tile:33});
  const publicView = view(4);
  expect(publicView.result).toBeNull();
  const handsBefore = [0,1,2,3].map(seat=>view(seat).hand.concealed);
  expect(publicView.hand.concealed).toEqual([]);
  const win = request(1,{kind:"win"});
  act(2,{kind:"win"});
  expect(view(4)).toEqual(publicView);
  expect(() => act(2,{kind:"pass"})).toThrow();
  app.gameAction(win);
  const result = view(4);
  expect(result.result).toMatchObject({ winner:1, from:0, fan:8, intrinsic:13, awards:[{name:"地糊",fan:13}], deltas:["-128","256","-64","-64"] });
  expect(result.result).not.toHaveProperty("fixed");
  expect(result.progress.totals).toEqual(result.result?.deltas);
  expect(people.slice(0,4).map(({userId}) => app.getScore({userId}).score))
    .toEqual(["-128","256","-64","-64"]);
  expect(app.getScore(viewer).score).toBe("0");
  expect(() => app.resetScore(host)).toThrow("Score can only be reset");
  expect(app.sync(viewer).room?.game?.result).toEqual(result.result);
  const reveal = result.result!.revealedHands;
  expect(reveal).toHaveLength(4);
  for(const seat of [0,1,2,3]) {
    expect(reveal[seat].tiles).toEqual(seat===1?[...handsBefore[seat],33]:handsBefore[seat]);
    expect(view(seat).result).toEqual(result.result);
  }
  expect(reveal[1].winningTileIndex).toBe(13);
  expect(reveal[2].winningTileIndex).toBeNull();
  expect(result.hand.concealed).toEqual([]);
  vi.advanceTimersByTime(200);
  expect(view(4).result).toBeNull();
  expect(people.slice(0,4).map(({userId}) => app.getScore({userId}).score)).toEqual(["-128","256","-64","-64"]);
  expect(JSON.stringify(result)).not.toContain("shape");
  app.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

test("flower settlement publishes only numeric hand scores and the public award", () => {
  const { app, start, view, act } = fixture(shuffle({0:34,4:35,8:36,12:37,16:38,20:39,24:40,143:41}));
  try {
    start({...settings, scoring:{...settings.scoring,minimum:5}, flowers:{sevenBypassesMinimum:true}});
    expect(view(0).fanHint).toBeUndefined();
    expect(view(4).hand.flowerScore).toBeNull();
    expect(view(4).result).toBeNull();
    act(0,{kind:"takeSeven"});
    const spectator = view(4);
    expect(spectator.hand.flowerScore).toEqual({intrinsic:3,payable:3});
    expect(spectator.result).toMatchObject({winner:0,fan:3,intrinsic:3,awards:[{name:"七花糊",fan:3}]});
    expect(spectator.result).toEqual(view(0).result);
    expect(JSON.stringify(spectator)).not.toContain("shape");
  } finally { app.dispose(); }
});

test("application drives claim deadlines and disposes pending timers", () => {
  const { app, start, act, view, request, create } = fixture(firstDiscard(true));
  start();
  act(0,{kind:"draw"});
  act(0,{kind:"discard",tile:33});
  const old = request(1,{kind:"win"});
  vi.advanceTimersByTime(5999);
  expect(view(1).hand.phase).toBe("claims");
  vi.advanceTimersByTime(1);
  expect(view(1).hand.phase).toBe("draw");
  expect(() => app.gameAction(old)).toThrow();
  const runtime = create.mock.results[0].value;
  app.dispose();
  expect(runtime.deadline).toBeNull();
  expect(runtime.act(host.userId,old.request)).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

test.each([false,true])("four actual hands finish one circle and release on skip votes=%s", shouldSkip => {
  let remaining = 0;
  let random = firstDiscard(false);
  const { app, start, act, view, request } = fixture(() => {
    if (!remaining) { random = firstDiscard(false); remaining = 135; }
    remaining--;
    return random();
  });
  start();
  for (let dealer=0;dealer<4;dealer++) {
    const winner = (dealer+1)%4;
    expect(view(4).progress.dealer).toBe(dealer);
    expect(view(4).handNumber).toBe(dealer+1);
    act(dealer,{kind:"draw"});
    act(dealer,{kind:"discard",tile:33});
    const old = request(winner,{kind:"win"});
    app.gameAction(old);
    if (view(4).hand.phase === "claims") vi.advanceTimersByTime(6000);
    const end = view(4);
    expect(end.result?.winner).toBe(winner);
    expect(end.progress.finished).toBe(dealer===3);
    expect(end.progress.totals.reduce((a,b) => a+BigInt(b),0n)).toBe(0n);
    if (dealer===3) expect(end.progress.totals).toEqual(["0","0","0","0"]);
    expect(end.finalRankingUntil).toBeUndefined();
    expect(() => act(dealer,{kind:"skipFinalRanking"})).toThrow();
    vi.advanceTimersByTime(200);
    expect(() => app.gameAction(old)).toThrow();
    if (dealer===3) {
      const ranking = view(4);
      expect(ranking.finalRankingUntil).toBe(Date.now()+MAHJONG_FINAL_RANKING_MS);
      expect(ranking.result).toEqual(end.result);
      expect(ranking.progress.totals).toEqual(end.progress.totals);
      for (const viewer of [0,1,2,3,4]) {
        expect(view(viewer).finalRankingUntil).toBe(ranking.finalRankingUntil);
        expect(view(viewer).actions).toEqual([]);
      }
      expect(ranking.finalRankingCanSkip).toBeUndefined();
      expect(() => act(4,{kind:"skipFinalRanking"})).toThrow();
      expect(view(0).finalRankingCanSkip).toBe(true);
      if (shouldSkip) {
        const requests = [0,1,2,3].map(id => request(id,{kind:"skipFinalRanking"}));
        for (const [id,vote] of requests.slice(0,3).entries()) {
          app.gameAction(vote);
          expect(app.getRoom(host).status).toBe("IN_PLAY");
          expect(view(id).finalRankingCanSkip).toBe(false);
          expect(view(4).finalRankingUntil).toBe(ranking.finalRankingUntil);
          expect(() => app.gameAction(vote)).toThrow();
        }
        app.gameAction(requests[3]);
      } else {
        act(0,{kind:"skipFinalRanking"});
        vi.advanceTimersByTime(MAHJONG_FINAL_RANKING_MS-1);
        expect(app.getRoom(host).status).toBe("IN_PLAY");
        vi.advanceTimersByTime(1);
      }
    } else expect(view(4).finalRankingUntil).toBeUndefined();
  }
  expect(app.getRoom(host).status).toBe("WAITING");
  expect(vi.getTimerCount()).toBe(0);
  app.dispose();
});

test.each([1,2,3])("%i human seats and fixed vacant bots complete a circle without taking reserved seats", count => {
  let remaining = 0;
  let random = firstDiscard(false);
  const app = new PlatformApplication([mahjongTestRegistration(()=>{
    if (!remaining) { random = firstDiscard(false); remaining = 135; }
    remaining--;
    return random();
  },200,{delayMs:40,strategy:turn=>{
    const {runtimeId,revision,handNumber,seat,actions} = turn;
    expect(seat).toBeGreaterThanOrEqual(count);
    expect(turn.hand).not.toHaveProperty("wall");
    const index = actions.findIndex(a=>a.kind==="win" || a.kind==="draw" ||
      (a.kind==="discard" && a.tile===33));
    return {runtimeId,revision,handNumber,seat,index:index<0 ? actions.findIndex(a=>a.kind==="pass") : index};
  }},true)]);
  app.createRoom({...host,roomName:"mixed"});
  for(const p of people.slice(1,count)) app.joinRoom(p);
  app.joinRoom({...viewer,preference:"SPECTATE"});
  app.updatePreGameConfig({...host,configuration:settings});
  for(const p of people.slice(0,count)) app.setReady({...p,ready:true});
  vi.advanceTimersByTime(5000);
  const game = () => app.getRoom(viewer).game!;
  expect(game().botSeats).toEqual([0,1,2,3].slice(count));
  expect(game().hand.concealed).toEqual([]);
  expect(game().actions).toEqual([]);
  const original = app.getRoom(host).game;
  app.presenceChanged(host,"disconnected");
  vi.advanceTimersByTime(59999);
  app.presenceChanged(host,"reconnected");
  expect(app.getRoom(host).game).toEqual(original);
  for(let dealer=0;dealer<4;dealer++){
    for(let step=0; step<12 && !game().result; step++){
      let acted=false;
      for(const p of people.slice(0,count)){
        const {runtimeId,revision,handNumber,actions} = app.getRoom(p).game!;
        const action = actions.find(a=>a.kind==="win" || a.kind==="draw" || (a.kind==="discard" && a.tile===33)) ??
          actions.find(a=>a.kind==="pass");
        if(!action)continue;
        app.gameAction({...p,gameId:"mahjong",request:{runtimeId,revision,handNumber,action}});
        acted=true;
        break;
      }
      if(!acted)vi.advanceTimersToNextTimer();
    }
    expect(game().result?.winner).toBe((dealer+1)%4);
    expect(game().progress.totals.reduce((a,b)=>a+BigInt(b),0n)).toBe(0n);
    vi.advanceTimersByTime(200);
    if (dealer===3) {
      expect(game().finalRankingUntil).toBe(Date.now()+MAHJONG_FINAL_RANKING_MS);
      expect(game().botSeats).toHaveLength(4-count);
      const votes=people.slice(0,count).map(p=>{
        const {runtimeId,revision,handNumber,finalRankingCanSkip}=app.getRoom(p).game!;
        expect(finalRankingCanSkip).toBe(true);
        return {...p,gameId:"mahjong",request:{runtimeId,revision,handNumber,action:{kind:"skipFinalRanking"}}};
      });
      votes.forEach((vote,i)=>{
        app.gameAction(vote);
        expect(app.getRoom(host).status).toBe(i===count-1?"WAITING":"IN_PLAY");
      });
    }
  }
  expect(app.getRoom(host).status).toBe("WAITING");
  app.dispose();
  expect(vi.getTimerCount()).toBe(0);
});


test("house room defaults are authoritative, no setup required, host-only switches reset readiness", () => {
  const mahjong = mahjongTestRegistration(()=>0.999,200);
  const app = new PlatformApplication([mahjong, { definition:{gameId:"other",displayName:"Other",minHumanPlayers:1,maxPlayers:4} }]);
  app.createRoom({...host,roomName:"Defaults",gameId:"mahjong"});
  app.joinRoom(second);
  const config = app.getRoom(host).preGameConfiguration;
  expect(config).toMatchObject({circles:1,flowers:{sevenBypassesMinimum:true},scoring:{minimum:0,cap:13,profile:"house",pairs:"distinctPairs",smallWinds:"ordinary6",fourConcealed:true,fullFlowerSet:2},payment:{ladder:"half",discard:"full"},passedWin:"sameTile"});
  expect(config).not.toHaveProperty("initialDealer");
  expect(app.sync(host).games.map(game=>game.gameId)).toEqual(["mahjong","other"]);
  expect(()=>app.updatePreGameConfig({...host,configuration:{...config,initialDealer:0}})).toThrow();
  expect(()=>app.updatePreGameConfig({...second,configuration:config})).toThrow();
  expect(()=>app.changeSelectedGame({...second,gameId:"other"})).toThrow();
  app.setReady({...host,ready:true});
  app.changeSelectedGame({...host,gameId:"other"});
  expect(app.getRoom(host).readyUserIds).toEqual([]);
  expect(app.getRoom(host).preGameConfiguration).toEqual({});
  app.changeSelectedGame({...host,gameId:"mahjong"});
  expect(app.getRoom(host).preGameConfiguration).toEqual(config);
  for(const user of people.slice(2,4))app.joinRoom(user);
  for(const user of people.slice(0,4))app.setReady({...user,ready:true});
  vi.advanceTimersByTime(5000);
  expect(app.getRoom(host).game?.progress.dealer).toBe(3);
  expect(()=>app.changeSelectedGame({...host,gameId:"other"})).toThrow();
  app.dispose();
});

test("physical tables keep the finished hand during collection before opening the next one", () => {
  const cut = rollWallBreak(0, 136, () => 0).start;
  const fixed: Record<number, number> = { [(cut + 52) % 136]: 33 };
  const wait = [0,1,2,3,4,5,9,10,11,18,19,20,33];
  wait.forEach((tile,i) => {
    const offset = i === 12 ? 49 : Math.floor(i/4)*16 + 4 + i%4;
    fixed[(cut + offset) % 136] = tile;
  });
  const shuffleHand = shuffle(fixed,false);
  let draws = 0;
  const app = new PlatformApplication([mahjongTestRegistration(() => {
    if (draws++ < 3) return 0;
    return draws <= 138 ? shuffleHand() : 0.49;
  }, 200, undefined, true, true)]);
  try {
    app.createRoom({...host,roomName:"Collection"});
    for (const person of people.slice(1,4)) app.joinRoom(person);
    app.joinRoom({...viewer,preference:"SPECTATE"});
    app.updatePreGameConfig({...host,configuration:settings});
    for (const person of people.slice(0,4)) app.setReady({...person,ready:true});
    vi.advanceTimersByTime(5000 + MAHJONG_OPENING_MS);
    function action(index: number, command: object) {
      const actor = people[index];
      const { runtimeId, handNumber, revision } = app.getRoom(actor).game!;
      app.gameAction({...actor,gameId:"mahjong",request:{runtimeId,handNumber,revision,action:command}});
    }
    action(0,{kind:"discard",tile:33});
    action(1,{kind:"win"});
    const claimDeadline = app.getRoom(viewer).game?.hand.deadline;
    if (claimDeadline != null) vi.advanceTimersByTime(claimDeadline - Date.now());
    const settled = app.getRoom(viewer).game!;
    const table = () => renderToStaticMarkup(createElement(MahjongTable, {
      room:{...app.getRoom(viewer),game:app.getRoom(viewer).game!}, userId:viewer.userId,
    }));
    expect(table()).toContain('data-winner="1"');
    expect(settled.result?.winner).toBe(1);
    expect(settled.collectingUntil).toBeUndefined();
    expect(settled.nextAt).toBe(Date.now()+200+MAHJONG_REVEAL_HOLD_MS);
    vi.advanceTimersByTime(200);
    const held=app.getRoom(viewer).game!;
    expect(held.result).toEqual(settled.result);
    expect(held.collectingUntil).toBeUndefined();
    vi.advanceTimersByTime(MAHJONG_REVEAL_HOLD_MS-1);
    expect(app.getRoom(viewer).game?.collectingUntil).toBeUndefined();
    vi.advanceTimersByTime(1);
    const collecting = app.getRoom(viewer).game!;
    expect(collecting.collectingUntil).toBe(Date.now() + MAHJONG_COLLECTION_MS);
    expect(app.getRoom(host).game?.collectingUntil).toBe(collecting.collectingUntil);
    expect(collecting.result).toEqual(settled.result);
    expect(collecting.handNumber).toBe(settled.handNumber);
    expect(table()).not.toContain("data-winner=");
    expect(collecting.actions).toEqual([]);
    vi.advanceTimersByTime(MAHJONG_COLLECTION_MS - 1);
    expect(app.getRoom(viewer).game?.handNumber).toBe(settled.handNumber);
    vi.advanceTimersByTime(1);
    const next = app.getRoom(viewer).game!;
    expect(next.handNumber).toBe(settled.handNumber + 1);
    expect(next.result).toBeNull();
    expect(table()).not.toContain("data-winner=");
    expect(next.wall?.readyAt).toBe(Date.now() + MAHJONG_OPENING_MS);
    expect(next.hand.concealed).toEqual([]);
  } finally { app.dispose(); }
});

test("the live table offers a concealed kong and publishes only the declared meld", () => {
  const {app,start,act,view} = fixture(shuffle({0:31,4:31,8:31,52:31,135:24},false));
  try {
    start();
    const game=act(0,{kind:"draw"});
    const action=game.actions.find(a=>a.kind==="declareKong");
    expect(action).toEqual({kind:"declareKong",tile:31,kongType:"concealed"});
    const html = renderToStaticMarkup(createElement(MahjongTable,{
      room:{...app.getRoom(host),game,serverTime:Date.now()},userId:host.userId,
      send:async()=>{},
    }));
    expect(html).toContain("Concealed kong");
    expect(view(4).hand.melds[0]).toEqual([]);
    act(0,action);
    expect(view(0).hand.concealed.at(-1)).toBe(24);
    expect(view(4).hand.melds[0]).toEqual([{kind:"kong",from:0,concealed:true,tiles:[31,31,31,31]}]);
    expect(view(4).hand.concealed).toEqual([]);
    expect(view(4).actions).toEqual([]);
  } finally { app.dispose(); }
});

function fanTable(minimum = 5, pung = false) {
  const fixed: Record<number,number> = {52:30,53:33,54:33,55:30,56:33};
  if (pung) {
    fixed[2] = fixed[6] = 33;
    fixed[54] = fixed[56] = 32;
  }
  [0,1,2,3,4,5,9,10,11,18,19,20,33].forEach((tile,i) => fixed[4*i] = tile);
  const table = fixture(shuffle(fixed,false));
  table.start({...settings,scoring:{...settings.scoring,minimum}});
  const {act,view} = table;
  act(0,{kind:"draw"});
  expect(view(0).fanHint).toBeUndefined();
  act(0,{kind:"discard",tile:30});
  expect(view(0).hand.phase).toBe("draw");
  act(1,{kind:"draw"});
  act(1,{kind:"discard",tile:33});
  return table;
}

test("hint alone is private even with sharing, needs no reply and expires at four seconds without passing a win", () => {
  const {app,act,view} = fanTable();
  try {
    const {revision,fanHint} = view(0);
    expect(fanHint).toEqual({kind:"win",tile:33,actual:2,required:5,expiresAt:Date.now()+4000});
    expect(view(0).actions).toEqual([{kind:"pass"}]);
    expect(view(0).hand.options).toEqual([]);
    expect(view(0).hand.deadline).toBe(fanHint?.expiresAt);
    expect(view(0).actionWindowMs).toBe(4000);
    app.setSpectatorSharing({...host,enabled:true});
    expect(view(4).sharedHands).toHaveLength(1);
    for (const id of [1,2,3,4]) {
      expect(view(id)).not.toHaveProperty("fanHint");
      expect(view(id).hand.deadline).toBeNull();
      expect(view(id).actionWindowMs).toBeUndefined();
    }
    expect(()=>act(0,{kind:"win"})).toThrow();
    for (const seat of [1,2,3,4]) expect(()=>act(seat,{kind:"pass"})).toThrow();
    app.presenceChanged(host,"disconnected");
    expect(view(0).fanHint).toBeUndefined();
    vi.advanceTimersByTime(3999);
    app.presenceChanged(host,"reconnected");
    expect(view(0)).toMatchObject({revision,fanHint});
    vi.advanceTimersByTime(1);
    expect(view(0).fanHint).toBeUndefined();
    expect(view(2)).toMatchObject({revision:revision+1,actions:[{kind:"draw"}]});
    act(2,{kind:"draw"});
    act(2,{kind:"discard",tile:33});
    expect(view(0).fanHint?.actual).toBe(2);
  } finally { app.dispose(); }
});

test.each([0,4001])("self-draw hint leaves discards live at %i ms without a timer or revision change", elapsed => {
  const {app,act,view,request} = fanTable();
  try {
    vi.advanceTimersByTime(4000);
    for (const [seat,tile] of [[2,33],[3,30]]) {
      act(seat,{kind:"draw"});
      act(seat,{kind:"discard",tile});
      vi.advanceTimersByTime(4000);
    }
    act(0,{kind:"draw"});
    const discard = request(0,{kind:"discard",tile:0});
    expect(view(0).fanHint).toEqual({kind:"selfDraw",tile:33,actual:3,required:5,expiresAt:Date.now()+4000});
    expect(view(4).fanHint).toBeUndefined();
    expect(view(0).actions.every(a=>a.kind==="discard")).toBe(true);
    expect(()=>act(0,{kind:"selfDraw"})).toThrow();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(elapsed);
    expect(!!view(0).fanHint).toBe(elapsed===0);
    app.gameAction(discard);
    expect(view(0).hand.concealed).toHaveLength(13);
  } finally { app.dispose(); }
});

test.each([1,5])("legal pung keeps six seconds and only a real win takes priority at minimum %i", minimum => {
  const {app,act,view} = fanTable(minimum,true);
  try {
    const deadline = Date.now()+6000;
    expect(view(2).hand.deadline).toBe(deadline);
    expect(view(2).actionWindowMs).toBe(6000);
    expect(view(0).actionWindowMs).toBe(6000);
    if (minimum===5) expect(view(0).fanHint?.expiresAt).toBe(deadline);
    else expect(view(0).fanHint).toBeUndefined();
    vi.advanceTimersByTime(5000);
    act(2,{kind:"pung"});
    if (minimum===1) {
      act(0,{kind:"win"});
      expect(view(4).result).toMatchObject({winner:0,intrinsic:2});
    } else {
      expect(view(4).hand).toMatchObject({phase:"discard",seat:2});
      expect(view(0).fanHint).toBeUndefined();
    }
  } finally { app.dispose(); }
});

test.each(["pung","kong","chow"] as const)("a short hand may still choose %s up to the normal deadline", kind => {
  const fixed: Record<number,number> = {52:30,53:2};
  [0,1,2,2,2,9,10,11,18,19,20,33,33].forEach((tile,i)=>fixed[2+4*i]=tile);
  const {app,start,act,view} = fixture(shuffle(fixed,false));
  try {
    start();
    act(0,{kind:"draw"});
    act(0,{kind:"discard",tile:30});
    act(1,{kind:"draw"});
    act(1,{kind:"discard",tile:2});
    const {actions,fanHint} = view(2);
    expect(fanHint).toEqual({kind:"win",tile:2,actual:1,required:3,expiresAt:Date.now()+6000});
    expect(actions.map(a=>a.kind)).toEqual(["kong","pung","chow","pass"]);
    expect(()=>act(2,{kind:"win"})).toThrow();
    vi.advanceTimersByTime(5999);
    act(2,kind==="chow" ? {kind,first:0} : {kind});
    expect(view(2).fanHint).toBeUndefined();
    expect(view(4).hand.melds[2][0].kind).toBe(kind);
  } finally { app.dispose(); }
});

test("a hint-only Pass closes its four-second window early without passing a real win", () => {
  const {app,act,view,request} = fanTable();
  try {
    const pass = request(0,{kind:"pass"});
    expect(view(0).actions).toEqual([{kind:"pass"}]);
    act(0,{kind:"pass"});
    expect(view(0).fanHint).toBeUndefined();
    expect(view(2).actions).toEqual([{kind:"draw"}]);
    expect(() => app.gameAction(pass)).toThrow();
    act(2,{kind:"draw"});
    act(2,{kind:"discard",tile:33});
    expect(view(0).fanHint?.actual).toBe(2);
  } finally { app.dispose(); }
});

test("a hint Pass cannot shorten a different seat's six-second legal decision", () => {
  const {app,act,view} = fanTable(5,true);
  try {
    const before = view(4);
    const deadline = view(2).hand.deadline;
    act(0,{kind:"pass"});
    expect(view(0).fanHint).toBeUndefined();
    expect(view(0).actions).toEqual([]);
    expect(view(2).hand.deadline).toBe(deadline);
    expect(view(4)).toEqual(before);
    expect(()=>act(0,{kind:"pass"})).toThrow();
    vi.advanceTimersByTime(5999);
    act(2,{kind:"pung"});
    expect(view(4).hand).toMatchObject({phase:"discard",seat:2});
  } finally { app.dispose(); }
});

test.each(["chow","pung","kong"] as const)("bot waits an extra 500 ms before %s, then resumes ordinary pacing",kind=>{
  const fixed:Record<number,number>={52:2};
  const owned=kind==="chow"?[0,1]:kind==="pung"?[2,2]:[2,2,2];
  owned.forEach((tile,i)=>fixed[1+i*4]=tile);
  const calls:{time:number;kind:string;seat:number}[]=[];
  const app=new PlatformApplication([mahjongTestRegistration(shuffle(fixed,false),200,{
    delayMs:550,strategy:turn=>{
      const {actions,seat}=turn;
      const preferred=seat===1?actions.findIndex(a=>a.kind===kind):-1;
      const fallback=actions.findIndex(a=>a.kind==="pass"||a.kind==="draw"||a.kind==="discard");
      const index=preferred>=0?preferred:fallback;
      calls.push({time:Date.now(),kind:actions[index].kind,seat});
      return {...turn,index};
    },
  },true)]);
  try {
    app.createRoom({...host,roomName:"Bot claim pacing"});
    app.updatePreGameConfig({...host,configuration:settings});
    app.setReady({...host,ready:true});vi.advanceTimersByTime(5000);
    const view=()=>app.getRoom(host).game!;
    function act(action:unknown){const {runtimeId,revision,handNumber}=view();return app.gameAction({...host,gameId:"mahjong",request:{runtimeId,revision,handNumber,action}});}
    act({kind:"draw"});act({kind:"discard",tile:2});
    const discardedAt=Date.now();
    expect(view().hand.river.at(-1)).toEqual({seat:0,tile:2});
    vi.advanceTimersByTime(1049);
    expect(calls).toEqual([]);
    expect(view().hand.river.at(-1)).toEqual({seat:0,tile:2});
    expect(view().hand.melds[1]).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls).toContainEqual({time:discardedAt+1050,kind,seat:1});
    expect(view().hand.melds[1][0]).toMatchObject({kind,from:0});
    expect(view().hand.river).toEqual([]);
    vi.advanceTimersByTime(549);
    expect(calls.some(c=>c.seat===1&&c.kind==="discard")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(calls).toContainEqual({time:discardedAt+1600,kind:"discard",seat:1});
  } finally {app.dispose();}
});
