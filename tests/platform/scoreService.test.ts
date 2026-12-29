import { createCipheriv, hkdfSync, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { formatAccountScore, ScoreService, type ScoreState, type ScoreStore } from "../../server/src/platform/application/scoreService";
import { FileScoreStore } from "../../server/src/platform/storage/fileScoreStore";
import { bigTwoPermanentDeltas } from "../../server/src/games/big-two/rules/permanentScore";
import { createV2Platform } from "../../server/src/platform/attachV2Platform";
import type { BotLevel, Player } from "../../shared/types";

test("atomic encrypted settlement, signed bigint precision, restart, replay and reset", () => {
  const dir = mkdtempSync(join(tmpdir(), "account-score-"));
  const path = join(dir, "account-score.json.enc");
  const key = "01".repeat(32);
  try {
    let scores = new ScoreService(new FileScoreStore(path, key));
    expect(scores.score("discord-account-a")).toBe(0n);
    const large = 123456789012345678901234567890n;
    scores.begin("runtime-a", 1, ["discord-account-a", "discord-account-b"]);
    expect(scores.hasPending("discord-account-a")).toBe(true);
    expect(() => scores.reset("discord-account-a")).toThrow();
    expect(scores.settle("runtime-a", 1, new Map([["discord-account-a", -large], ["discord-account-b", large]]))).toBe(true);
    expect(scores.hasPending("discord-account-a")).toBe(false);
    expect(scores.settle("runtime-a", 1, new Map())).toBe(false);
    const encrypted = readFileSync(path, "utf8");
    expect(encrypted).not.toContain("discord-account-a");
    expect(encrypted).not.toContain(String(large));
    expect(readdirSync(dir)).toEqual(["account-score.json.enc"]);
    scores = new ScoreService(new FileScoreStore(path, key));
    expect(scores.score("discord-account-a")).toBe(-large);
    expect(scores.score("discord-account-b")).toBe(large);
    expect(scores.settle("runtime-a", 1, new Map([["discord-account-a", large]]))).toBe(false);
    scores.begin("runtime-a", 2, ["discord-account-a"]);
    scores.settle("runtime-a", 2, new Map([["discord-account-a", 100n]]));
    scores.reset("discord-account-b");
    scores = new ScoreService(new FileScoreStore(path, key));
    expect(scores.score("discord-account-a")).toBe(-large + 100n);
    expect(scores.score("discord-account-b")).toBe(0n);
    expect(scores.settle("runtime-a", 1, new Map([["discord-account-b", large]]))).toBe(false);
    expect(() => new ScoreService(new FileScoreStore(path, "02".repeat(32)))).toThrow("Unable to authenticate encrypted scores");
    const original = readFileSync(path, "utf8");
    const tampered = JSON.parse(original);
    writeFileSync(path, JSON.stringify({...tampered, tag: Buffer.alloc(16).toString("base64")}));
    expect(() => new ScoreService(new FileScoreStore(path, key))).toThrow("Unable to authenticate encrypted scores");
    expect(readFileSync(path, "utf8")).not.toBe(original);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("failed save leaves previous balances intact, blocks reset and retries accepted delta even after cancellation", () => {
  vi.useFakeTimers();
  let state: ScoreState = { balances: new Map(), settledThrough: new Map() };
  let fail = true;
  const store: ScoreStore = {load:()=>state, save(next) {
    if (fail) throw new Error("Sensitive details");
    state = next;
  }};
  const scores = new ScoreService(store);
  try {
    scores.begin("r", 1, ["a","b"]);
    expect(() => scores.settle("r", 1, new Map([["a",100n],["b",-100n]]))).toThrow("Unable to persist score");
    expect(scores.score("a")).toBe(0n);
    expect(scores.score("b")).toBe(0n);
    scores.cancel("r", 1);
    expect(scores.hasPending("a")).toBe(true);
    expect(() => scores.reset("a")).toThrow();
    expect(() => scores.settle("r", 1, new Map([["a",200n],["b",-200n]]))).toThrow("Score settlement changed");
    fail = false;
    vi.advanceTimersByTime(1000);
    expect(scores.score("a")).toBe(100n);
    expect(scores.score("b")).toBe(-100n);
    expect(scores.hasPending("a")).toBe(false);
    expect(scores.settle("r", 1, new Map())).toBe(false);
  } finally { scores.dispose(); vi.useRealTimers(); }
});

test("canceled uncompleted round releases pending; unresolved owner in lobby still cannot reset", () => {
  const scores = new ScoreService();
  const app = createV2Platform(scores);
  const id = {userId: "alice"};
  scores.begin("r", 1, [id.userId]);
  expect(app.getScore(id)).toEqual({score:"0",canReset:false, scorePublic: true});
  expect(() => app.resetScore(id)).toThrow();
  expect(() => scores.settle("r",1,new Map([["stranger",1n]]))).toThrow("Invalid score settlement");
  scores.cancel("r",1);
  expect(app.getScore(id).canReset).toBe(true);
  expect(() => scores.settle("r",1,new Map())).toThrow("Invalid score settlement");
  scores.begin("r2",1,[id.userId]);
  scores.settle("r2",1,new Map([[id.userId,50n]]));
  app.createRoom({ guildId:"other", roomId:"table", roomName:"Table", displayName:"Alice", ...id });
  expect(app.getScore(id)).toEqual({score:"0.5",canReset:false, scorePublic: true});
  expect(() => app.resetScore(id)).toThrow();
  app.leaveRoom({guildId:"other",roomId:"table",...id});
  expect(app.resetScore(id)).toEqual({score:"0",canReset:true, scorePublic: true});
  app.dispose();
});

const human = (id: string): Player => ({userId:id,displayName:id,type:"human",isReady:true});
const bot = (id: string, level: BotLevel): Player => ({userId:id,botId:id,displayName:id,type:"bot",level,isReady:true});

test.each([["easy",20n],["normal",40n],["hard",70n],["professional",100n]] as const)(
  "human winner receives per-opponent multiplier for %s Bot while human losses remain full",
  (level, factor) => {
    const deltas = bigTwoPermanentDeltas(["a","b",null,null],
      [human("a"),human("b"),bot("bot2",level),bot("bot3",level)], [0,4,5,6], 0);
    expect(deltas).toEqual(new Map([["a",400n+11n*factor],["b",-400n]]));
  }
);

test("bot win never creates a bot balance; abandoned losing hand remains attributable", () => {
  const bots = [bot("bot0","easy"),human("b"),bot("bot2","hard"),bot("bot3","normal")];
  expect(bigTwoPermanentDeltas(["a","b",null,null], bots,[3,0,4,2],1))
    .toEqual(new Map([["a",-300n],["b",3n*20n+4n*70n+2n*40n]]));
  expect(bigTwoPermanentDeltas(["a","b",null,null],bots,[0,3,4,2],0))
    .toEqual(new Map([["b",-300n]]));
});

test("legacy encrypted score data defaults to public; opting out or back in survives restart and preserves reset/settlement", () => {
  const dir = mkdtempSync(join(tmpdir(), "score-visibility-"));
  const path = join(dir, "account-score.json.enc");
  const key = "11".repeat(32);
  // Construct the original authenticated version-one format without privateAccounts.
  const aad = Buffer.from("discord-game-hub:account-score:v1");
  const derived = Buffer.from(hkdfSync("sha256", Buffer.from(key,"hex"),Buffer.alloc(0),aad,32));
  function writeLegacy(raw: unknown) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm",derived,nonce,{authTagLength:16});
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(raw),"utf8"),cipher.final()]);
    writeFileSync(path,JSON.stringify({version:1,nonce:nonce.toString("base64"),tag:cipher.getAuthTag().toString("base64"),ciphertext:ciphertext.toString("base64")}));
  }
  try {
    const raw = {balances:[["alice","123"]],settledThrough:[]};
    writeLegacy(raw);
    let scores = new ScoreService(new FileScoreStore(path,key));
    expect(scores.isPublic("alice")).toBe(true);
    expect(scores.isPublic("bob")).toBe(true);
    scores.setPublic("alice",false);
    scores.setPublic("bob",false); // Accounts with zero score can opt out, too.
    expect(readFileSync(path,"utf8")).not.toContain("alice");
    scores = new ScoreService(new FileScoreStore(path,key));
    expect(scores.score("alice")).toBe(123n);
    expect(scores.isPublic("alice")).toBe(false);
    expect(scores.isPublic("bob")).toBe(false);
    scores.reset("alice");
    scores.begin("r",1,["alice"]);
    scores.settle("r",1,new Map([["alice",-50n]]));
    scores = new ScoreService(new FileScoreStore(path,key));
    expect(scores.score("alice")).toBe(-50n);
    expect(scores.isPublic("alice")).toBe(false);
    scores.setPublic("alice",true);
    scores = new ScoreService(new FileScoreStore(path,key));
    expect(scores.isPublic("alice")).toBe(true);
    expect(scores.isPublic("bob")).toBe(false);
    writeLegacy({...raw,privateAccounts:[7]});
    expect(() => new ScoreService(new FileScoreStore(path,key))).toThrow("Unable to authenticate encrypted scores");
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test("waiting projection scopes permanent totals to actual room members, own private score, and excludes active games", () => {
  vi.useFakeTimers();
  const scores = new ScoreService();
  const app = createV2Platform(scores);
  const a={guildId:"g",roomId:"table",userId:"a",displayName:"A"};
  const b={...a,userId:"b",displayName:"B"};
  const spectator={...a,userId:"c",displayName:"C"};
  const outside={...a,userId:"outsider",displayName:"Outsider"};
  scores.begin("prior",1,["a","b","c"]);
  scores.settle("prior",1,new Map([["a",123n],["b",-456n],["c",777n]]));
  try {
    expect(app.sync(a).accountScore).toEqual({score:"1.23",canReset:true,scorePublic:true});
    app.createRoom({...a,roomName:"Room"});
    app.joinRoom({...b,preference:"AUTO_SEAT"});
    app.joinRoom({...spectator,preference:"SPECTATE"});
    expect(app.getRoom(a).members.map(member=>member.permanentScore)).toEqual(["1.23","-4.56","7.77"]);
    expect(app.getRoom(a).spectators[0].permanentScore).toBe("7.77");
    expect(app.getRoom({...a,userId:undefined}).members.every(m=>!("permanentScore" in m))).toBe(true);
    expect(()=>app.getRoom(outside)).toThrow();
    expect(app.sync(outside).room).toBeNull();
    expect(JSON.stringify(app.listRooms(a))).not.toContain("permanentScore");
    const changed: string[] = [];
    const stop = app.subscribe(guildId=>changed.push(guildId));
    expect(app.setScoreVisibility({...b,scorePublic:false})).toEqual({scorePublic:false});
    expect(changed).toEqual(["g"]);
    expect(app.getRoom(a).members.find(m=>m.userId==="b")).not.toHaveProperty("permanentScore");
    expect(app.getRoom(b).members.find(m=>m.userId==="b")?.permanentScore).toBe("-4.56");
    expect(app.getRoom(b).scorePublic).toBe(false);
    expect(app.getRoom(a).scorePublic).toBe(true);
    expect(app.getRoom(b).spectatorSharing).toBe(false);
    app.setSpectatorSharing({...b,enabled:true});
    expect(app.getRoom(b).scorePublic).toBe(false);
    expect(app.getRoom(b).spectatorSharing).toBe(true);
    app.setReady({...a,ready:true});
    app.setReady({...b,ready:true});
    vi.advanceTimersByTime(5000);
    for(const user of [a,b,spectator]) {
      const state = app.sync(user);
      expect(state).not.toHaveProperty("accountScore");
      expect(state.room?.status).toBe("IN_PLAY");
      expect(state.room?.members.every(m=>!("permanentScore" in m))).toBe(true);
      expect(state.room?.spectators.every(m=>!("permanentScore" in m))).toBe(true);
    }
    expect(app.setScoreVisibility({...b,scorePublic:true})).toEqual({scorePublic:true});
    expect(app.getRoom(a).members.every(m=>!("permanentScore" in m))).toBe(true);
    stop();
  } finally { app.dispose();vi.useRealTimers(); }
});

test.each([[0n,"0"],[1n,"0.01"],[-1n,"-0.01"],[20n,"0.2"],[150n,"1.5"],[-150n,"-1.5"],[100n,"1"],[123456789012345678901n,"1234567890123456789.01"]] as const)("hundredth-unit score %s displays exactly as %s",(units,expected)=>{
  expect(formatAccountScore(units)).toBe(expected);
});
test("mixed game settlements use identical hundredth units without rounding",()=>{
  const scores=new ScoreService();const app=createV2Platform(scores);
  const owner="a";
  const settle=(runtime:string,delta:bigint)=>{scores.begin(runtime,1,[owner]);scores.settle(runtime,1,new Map([[owner,delta]]));};
  // Easy bot with one card, Mahjong +4, Blackjack natural on 100 chips +150.
  settle("big-two",20n);settle("mahjong",400n);settle("blackjack",150n);
  expect(app.getScore({userId:owner}).score).toBe("5.7");
  settle("blackjack-loss",-600n);
  expect(app.getScore({userId:owner}).score).toBe("-0.3");
  expect(scores.score(owner)).toBe(-30n);app.dispose();
});
