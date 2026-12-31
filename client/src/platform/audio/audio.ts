import { createContext, useContext, useEffect, useState } from "react";

const sharedClips = ["deal", "select", "play", "turn", "win", "egg"] as const;
const numbered = (name: string, count: number) => Array.from({length:count}, (_, i) => name + "-" + (i + 1));
export const audioVariants = {
  "blackjack-deal": numbered("blackjack-deal", 8),
  "blackjack-collect": numbered("blackjack-collect", 4),
  "blackjack-shuffle": numbered("blackjack-shuffle", 3),
  "blackjack-chip": numbered("blackjack-chip", 7),
  "blackjack-chip-clear": numbered("blackjack-chip-clear", 6),
  "blackjack-flip": numbered("blackjack-flip", 4),
  "dice-shake": numbered("dice-shake", 3),
  "dice-throw": numbered("dice-throw", 3),
} as const;
export type Cue = typeof sharedClips[number] | keyof typeof audioVariants | "blackjack-tick" | "pass";
type AudioBank = "blackjack" | "dice";
const banks: Record<AudioBank, string[]> = {
  blackjack: [...Object.entries(audioVariants).filter(([name]) => name.startsWith("blackjack-")).flatMap(([, clips]) => clips), "blackjack-tick"],
  dice: [...audioVariants["dice-shake"], ...audioVariants["dice-throw"]],
};
function clipsFor(name: Cue): readonly string[] {
  return name in audioVariants ? audioVariants[name as keyof typeof audioVariants] : [name === "pass" ? "play" : name];
}
export function chooseAudioVariant(loaded: readonly string[], previous: string | undefined, random = Math.random): string | undefined {
  const choices = loaded.length > 1 ? loaded.filter(clip => clip !== previous) : loaded;
  return choices[Math.floor(random() * choices.length)];
}
export type AudioSettings = {
  music: number;
  effects: number;
  musicMuted: boolean;
  effectsMuted: boolean;
};

const defaults: AudioSettings = { music: 12, effects: 45, musicMuted: false, effectsMuted: false };

export function readAudioSettings(userId: string): AudioSettings {
  try {
    const data = JSON.parse(localStorage.getItem("v2.audio." + userId) ?? "null");
    const volume = (value: unknown, fallback: number) =>
      typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100 ? value : fallback;
    return {
      music: volume(data?.music, defaults.music),
      effects: volume(data?.effects, defaults.effects),
      musicMuted: data?.musicMuted === true,
      effectsMuted: data?.effectsMuted === true,
    };
  } catch {
    return defaults;
  }
}

// One streaming loop for the Activity. Only the short effects are decoded into memory.
export function createPlatformAudio(initial: AudioSettings, random = Math.random) {
  let settings = initial;
  let context: AudioContext | undefined;
  let music: HTMLAudioElement | undefined;
  let musicGain: GainNode;
  let effectsGain: GainNode;
  const buffers = new Map<string, AudioBuffer>();
  const requested = new Set<string>(sharedClips);
  const loading = new Map<string, Promise<void>>();
  const lastVariant = new Map<Cue, string>();
  let previewGeneration = 0;
  const playing = new Set<AudioBufferSourceNode>();

  function apply(next: AudioSettings) {
    settings = next;
    if (!music) return;
    musicGain.gain.value = settings.musicMuted ? 0 : settings.music / 100;
    effectsGain.gain.value = settings.effectsMuted ? 0 : settings.effects / 100;
    if (!musicGain.gain.value) music.pause();
    else if (music.paused) void music.play().catch(() => { /* Retry on the next gesture. */ });
    if (!effectsGain.gain.value) stopEffects();
  }

  function load(clip: string, ctx: AudioContext) {
    if (buffers.has(clip)) return Promise.resolve();
    const pending = loading.get(clip);
    if (pending) return pending;
    const work = fetch("/audio/" + clip + ".wav")
      .then(response => response.arrayBuffer())
      .then(bytes => ctx.decodeAudioData(bytes))
      .then(buffer => { if (context === ctx) buffers.set(clip, buffer); })
      .catch(() => { /* A missing sound must not interrupt play. */ })
      .finally(() => { if (context === ctx) loading.delete(clip); });
    loading.set(clip, work);
    return work;
  }

  function prepare(bank: AudioBank) {
    for (const clip of banks[bank]) {
      requested.add(clip);
      if (context) void load(clip, context);
    }
  }

  function unlock() {
    try {
      if (!context) {
        const ctx = new AudioContext();
        const track = new Audio("/audio/puzzle-casual.mp3");
        track.loop = true;
        musicGain = ctx.createGain();
        effectsGain = ctx.createGain();
        ctx.createMediaElementSource(track).connect(musicGain);
        musicGain.connect(ctx.destination);
        effectsGain.connect(ctx.destination);
        context = ctx;
        music = track;
        for (const clip of requested) void load(clip, ctx);
      }
      if (context.state !== "running") void context.resume().catch(() => {});
      if (music?.paused) apply(settings);
    } catch {
      // Embedded clients can disable Web Audio.
    }
  }

  function stopEffects() {
    previewGeneration++;
    for (const source of playing) source.stop();
    playing.clear();
  }

  function cue(name: Cue, delay = 0) {
    if (!context || context.state !== "running" || !effectsGain.gain.value) return;
    const available = clipsFor(name).filter(clip => buffers.has(clip));
    const clip = chooseAudioVariant(available, lastVariant.get(name), random);
    if (!clip) return;
    if (name === "win") stopEffects();
    if (playing.size >= 3) return;
    const buffer = buffers.get(clip)!;
    lastVariant.set(name, clip);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const level = context.createGain();
    level.gain.value = name === "pass" ? 0.45 : name === "turn" ? 0.38 : name === "blackjack-tick" ? 0.65 : 1;
    if (name === "pass") source.playbackRate.value = 0.85;
    source.connect(level).connect(effectsGain);
    playing.add(source);
    source.onended = () => playing.delete(source);
    source.start(context.currentTime + delay);
  }

  /** A deliberate preview can wait for the first gesture/decode; game cues
   * never queue or replay when a client has not unlocked audio. */
  async function preview(name: Cue) {
    if (name.startsWith("blackjack-")) prepare("blackjack");
    if (name.startsWith("dice-")) prepare("dice");
    unlock();
    const ctx = context;
    if (!ctx) return;
    const generation = ++previewGeneration;
    await Promise.all(clipsFor(name).map(clip => load(clip, ctx)));
    if (ctx.state !== "running") await ctx.resume().catch(() => {});
    if (context === ctx && generation === previewGeneration) cue(name);
  }

  function dispose() {
    stopEffects();
    music?.pause();
    music?.removeAttribute("src");
    music = undefined;
    void context?.close().catch(() => {});
    context = undefined;
    buffers.clear();
    loading.clear();
    lastVariant.clear();
  }

  return { apply, unlock, cue, prepare, preview, stopEffects, dispose };
}

export function saveAudioSettings(userId: string, settings: AudioSettings) {
  try {
    localStorage.setItem("v2.audio." + userId, JSON.stringify(settings));
  } catch { /* Keep this session's settings in memory. */ }
}

export function usePlatformAudio(userId: string) {
  const [settings, setSettings] = useState(() => readAudioSettings(userId));
  const [player] = useState(() => createPlatformAudio(settings));
  useEffect(() => {
    const gestures = ["pointerdown", "keydown", "click"];
    for (const event of gestures) window.addEventListener(event, player.unlock, true);
    return () => {
      for (const event of gestures) window.removeEventListener(event, player.unlock, true);
      player.dispose();
    };
  }, [player]);

  function change(next: AudioSettings) {
    player.apply(next);
    setSettings(next);
    saveAudioSettings(userId, next);
  }
  return { settings, change, player };
}

export const PlatformAudio = createContext<ReturnType<typeof usePlatformAudio> | null>(null);
export function useCue() {
  return useContext(PlatformAudio)?.player.cue;
}
