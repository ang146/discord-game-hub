import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { ScoreService, type ScoreState, type ScoreStore } from "../../server/src/platform/application/scoreService";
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
  expect(app.getScore(id)).toEqual({score:"0",canReset:false});
  expect(() => app.resetScore(id)).toThrow();
  expect(() => scores.settle("r",1,new Map([["stranger",1n]]))).toThrow("Invalid score settlement");
  scores.cancel("r",1);
  expect(app.getScore(id).canReset).toBe(true);
  expect(() => scores.settle("r",1,new Map())).toThrow("Invalid score settlement");
  scores.begin("r2",1,[id.userId]);
  scores.settle("r2",1,new Map([[id.userId,50n]]));
  app.createRoom({ guildId:"other", roomId:"table", roomName:"Table", displayName:"Alice", ...id });
  expect(app.getScore(id)).toEqual({score:"50",canReset:false});
  expect(() => app.resetScore(id)).toThrow();
  app.leaveRoom({guildId:"other",roomId:"table",...id});
  expect(app.resetScore(id)).toEqual({score:"0",canReset:true});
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
