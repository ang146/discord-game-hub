import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PlatformApplication, type JsonObject } from "../../server/src/platform/application";
import { mahjongTestRegistration } from "../../server/src/games/mahjong/runtime/mahjongGame";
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
  const registration = mahjongTestRegistration(random, 200, undefined, true);
  if (!registration.create) throw new Error("Missing runtime factory");
  const create = vi.fn(registration.create);
  const app = new PlatformApplication([{ ...registration, create }]);
  app.createRoom({ ...host, roomName:"Test" });
  for (const user of people.slice(1,4)) app.joinRoom(user);
  app.joinRoom({ ...viewer, preference:"SPECTATE" });
  function start() {
    app.updatePreGameConfig({ ...host, configuration:settings });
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
  expect(result.result).toMatchObject({ winner:1, from:0, fan:8, deltas:["-128","256","-64","-64"] });
  expect(result.progress.totals).toEqual(result.result?.deltas);
  const reveal = result.result!.revealedHands;
  expect(reveal).toHaveLength(4);
  for(const seat of [0,1,2,3]) {
    expect(reveal[seat].tiles).toEqual(seat===1?[...handsBefore[seat],33]:handsBefore[seat]);
    expect(view(seat).result?.revealedHands).toEqual(reveal);
  }
  expect(reveal[1].winningTileIndex).toBe(13);
  expect(reveal[2].winningTileIndex).toBeNull();
  expect(result.hand.concealed).toEqual([]);
  vi.advanceTimersByTime(200);
  expect(view(4).result).toBeNull();
  expect(JSON.stringify(result)).not.toContain("shape");
  app.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

test("application drives claim deadlines and disposes pending timers", () => {
  const { app, start, act, view, request, create } = fixture(firstDiscard(true));
  start();
  act(0,{kind:"draw"});
  act(0,{kind:"discard",tile:33});
  const old = request(1,{kind:"win"});
  vi.advanceTimersByTime(4999);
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

test("four actual hands finish one circle, publish exact totals then release the runtime", () => {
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
    if (view(4).hand.phase === "claims") vi.advanceTimersByTime(5000);
    const end = view(4);
    expect(end.result?.winner).toBe(winner);
    expect(end.progress.finished).toBe(dealer===3);
    expect(end.progress.totals.reduce((a,b) => a+BigInt(b),0n)).toBe(0n);
    if (dealer===3) expect(end.progress.totals).toEqual(["0","0","0","0"]);
    vi.advanceTimersByTime(200);
    expect(() => app.gameAction(old)).toThrow();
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
  expect(config).toMatchObject({circles:1,flowers:{sevenBypassesMinimum:true},scoring:{minimum:0,cap:8,profile:"house",pairs:"distinctPairs",smallWinds:"fixed10",fourConcealed:true,fullFlowerSet:2},payment:{ladder:"half",discard:"half"},passedWin:"sameTile"});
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
