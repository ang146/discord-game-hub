import { afterEach, expect, test, vi } from "vitest";
import { createPlatformAudio, readAudioSettings, saveAudioSettings, chooseAudioVariant, audioVariants } from "../../client/src/platform/audio/audio";
import { bigTwoCues } from "../../client/src/games/big-two/bigTwoAudio";
import type { BigTwoSnapshot } from "../../shared/games/big-two/v2BigTwo";

afterEach(() => vi.unstubAllGlobals());

test("music and effect controls persist separately per user and tolerate blocked storage", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
  const defaults = readAudioSettings("alice");
  const changed = { music: 4, effects: 93, musicMuted: true, effectsMuted: false };
  saveAudioSettings("alice", changed);
  expect(readAudioSettings("alice")).toEqual(changed);
  expect(readAudioSettings("bob")).toEqual(defaults);
  storage.set("v2.audio.alice", '{"music":300,"effects":-1,"musicMuted":"false"}');
  expect(readAudioSettings("alice")).toEqual(defaults);
  vi.stubGlobal("localStorage", undefined);
  saveAudioSettings("alice", changed);
  expect(readAudioSettings("alice")).toEqual(defaults);
});

function browser() {
  vi.stubGlobal("localStorage", undefined);
  const track = {
    loop: false, paused: true, currentTime: 0,
    play: vi.fn(async () => { track.paused = false; }),
    pause: () => { track.paused = true; },
    removeAttribute: vi.fn(),
  };
  const start = vi.fn();
  const stop = vi.fn();
  const close = vi.fn(async () => {});
  const gains: { value: number }[] = [];
  const Audio = vi.fn(function () { return track; });
  vi.stubGlobal("Audio", Audio);
  vi.stubGlobal("AudioContext", class {
    state = "running";
    currentTime = 0;
    close = close;
    createMediaElementSource() { return { connect: vi.fn() }; }
    createGain() {
      const gain = { value: 1 };
      gains.push(gain);
      return { gain, connect: vi.fn() };
    }
    createBufferSource() {
      return { start, stop, playbackRate: { value: 1 }, connect: (node: GainNode) => node };
    }
    async decodeAudioData() { return {}; }
  });
  const fetch = vi.fn(async (_url: string) => ({ arrayBuffer: async () => new ArrayBuffer(1) }));
  vi.stubGlobal("fetch", fetch);
  const settings = readAudioSettings("alice");
  return { player: createPlatformAudio(settings), track, Audio, gains, close, start, stop, settings, fetch };
}

test("one gesture-unlocked loop survives rejected play, mute, resume and volume changes", async () => {
  const { player, track, Audio, gains, settings, close } = browser();
  expect(Audio).not.toHaveBeenCalled();
  track.play.mockRejectedValueOnce(new Error("autoplay denied"));
  player.unlock();
  await Promise.resolve();
  player.unlock();
  player.unlock();
  expect(Audio).toHaveBeenCalledTimes(1);
  expect(track.play).toHaveBeenCalledTimes(2);
  expect(track.loop).toBe(true);
  expect(gains[0].value).toBe(0.12);
  track.currentTime = 27;
  player.apply({ ...settings, musicMuted: true });
  expect(track.paused).toBe(true);
  player.apply({ ...settings, effectsMuted: true, music: 32 });
  expect(track.paused).toBe(false);
  expect(track.currentTime).toBe(27);
  expect(gains.map(g => g.value)).toEqual([0.32, 0]);
  player.dispose();
  expect(track.paused).toBe(true);
  expect(close).toHaveBeenCalledOnce();
});

test("effects do not queue before unlock, respect mute, bound overlap and give the win priority", async () => {
  const { player, settings, start, stop } = browser();
  player.cue("select");
  player.unlock();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(start).not.toHaveBeenCalled();
  player.cue("pass");
  player.cue("turn", 0.14);
  player.cue("egg");
  player.cue("egg");
  expect(start.mock.calls).toEqual([[0], [0.14], [0]]);
  player.cue("win");
  expect(stop).toHaveBeenCalledTimes(3);
  player.apply({ ...settings, effectsMuted: true });
  player.cue("deal");
  expect(start).toHaveBeenCalledTimes(4);
  expect(stop).toHaveBeenCalledTimes(4);
  player.dispose();
});

const waiting = { roomId: "r" };
const deal: BigTwoSnapshot = {
  runtimeId: "id", round: 1, turn: 0, phase: "PLAYING", players: [], currentTurn: "alice",
  hand: [{ rank: "3", suit: "♦" }], centerPile: [], playerCardCounts: [], freeTurn: true,
  firstTurn: true, lastPlayedBy: null, passedUserIds: [], winner: null, nextRoundAt: null, nextReady: [],
};
const table = (changes: Partial<BigTwoSnapshot> = {}) => ({ ...waiting, game: { ...deal, ...changes } });
const play = table({ turn: 1, currentTurn: "bob", centerPile: [{ userId: "alice", cards: deal.hand }] });
const pass = table({ ...play.game, turn: 2, currentTurn: "carol" });

test("only consecutive accepted moves sound and the turn notification stays local", () => {
  expect(bigTwoCues(waiting, table(), "alice")).toEqual(["deal", "turn"]);
  expect(bigTwoCues(waiting, table({ hand: [] }), "viewer")).toEqual(["deal"]);
  expect(bigTwoCues(table(), play, "bob")).toEqual(["play", "turn"]);
  expect(bigTwoCues(table(), play, "alice")).toEqual(["play"]);
  expect(bigTwoCues(play, pass, "carol")).toEqual(["pass", "turn"]);
  expect(bigTwoCues(pass, pass, "carol")).toEqual([]);
  expect(bigTwoCues(null, pass, "carol")).toEqual([]);
  expect(bigTwoCues(table(), pass, "carol")).toEqual([]);
  expect(bigTwoCues(pass, null, "carol")).toEqual([]);
});

test("winning play sounds once, settlement stays silent and the next round deals once", () => {
  const win = table({ turn: 3, phase: "WINNING_PLAY", winner: "Carol" });
  const end = table({ turn: 4, phase: "POST_ROUND", winner: "Carol" });
  const next = table({ round: 2 });
  expect(bigTwoCues(pass, win, "alice")).toEqual(["win"]);
  expect(bigTwoCues(win, win, "alice")).toEqual([]);
  expect(bigTwoCues(win, end, "alice")).toEqual([]);
  expect(bigTwoCues(null, win, "alice")).toEqual([]);
  expect(bigTwoCues(end, next, "alice")).toEqual(["deal", "turn"]);
  expect(bigTwoCues(next, next, "alice")).toEqual([]);
});


test("random sample choice is uniform over available alternatives, avoids immediate repetition and tolerates one loaded sample", () => {
  const variants=audioVariants["blackjack-deal"];
  expect(variants).toHaveLength(8);
  expect(chooseAudioVariant(variants,undefined,()=>0)).toBe(variants[0]);
  expect(chooseAudioVariant(variants,variants[0],()=>0)).toBe(variants[1]);
  expect(chooseAudioVariant(variants,variants[0],()=>.999)).toBe(variants[7]);
  expect(chooseAudioVariant([variants[0]],variants[0],()=>.5)).toBe(variants[0]);
  expect(chooseAudioVariant([],undefined,()=>.5)).toBeUndefined();
});

test("shared dice sample choice avoids immediate repetition and handles unloaded variants", () => {
  const variants=audioVariants["dice-throw"];
  expect(variants).toHaveLength(3);
  expect(chooseAudioVariant(variants,undefined,()=>0)).toBe(variants[0]);
  expect(chooseAudioVariant(variants,variants[0],()=>0)).toBe(variants[1]);
  expect(chooseAudioVariant(variants,variants[0],()=>.999)).toBe(variants[2]);
  expect(chooseAudioVariant([variants[0]],variants[0],()=>.5)).toBe(variants[0]);
  expect(chooseAudioVariant([],undefined,()=>.5)).toBeUndefined();
});

test("game audio banks load only when requested, and repeated prepare calls never reload assets", async () => {
  const {player,fetch,start}=browser();
  player.unlock();
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(fetch).toHaveBeenCalledTimes(6);
  player.prepare("dice");
  player.prepare("dice");
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(fetch).toHaveBeenCalledTimes(12);
  player.cue("dice-throw");
  expect(start).toHaveBeenCalledOnce();
  player.prepare("blackjack");
  player.prepare("blackjack");
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(fetch).toHaveBeenCalledTimes(45);
  player.dispose();
});
