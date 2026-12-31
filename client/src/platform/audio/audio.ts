import { createContext, useContext, useEffect, useState } from "react";

const clips = ["deal", "select", "play", "turn", "win", "egg",
  "blackjack-deal", "blackjack-collect", "blackjack-shuffle",
  "blackjack-chip", "blackjack-chip-clear", "blackjack-flip", "blackjack-tick"] as const;
type Clip = typeof clips[number];
export type Cue = Clip | "pass";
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
export function createPlatformAudio(initial: AudioSettings) {
  let settings = initial;
  let context: AudioContext | undefined;
  let music: HTMLAudioElement | undefined;
  let musicGain: GainNode;
  let effectsGain: GainNode;
  const buffers = new Map<Clip, AudioBuffer>();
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
        for (const clip of clips) {
          void fetch(`/audio/${clip}.wav`)
            .then(response => response.arrayBuffer())
            .then(bytes => ctx.decodeAudioData(bytes))
            .then(buffer => { if (context === ctx) buffers.set(clip, buffer); })
            .catch(() => { /* A missing sound must not interrupt play. */ });
        }
      }
      if (context.state !== "running") void context.resume().catch(() => {});
      if (music?.paused) apply(settings);
    } catch {
      // Embedded clients can disable Web Audio.
    }
  }

  function stopEffects() {
    for (const source of playing) source.stop();
    playing.clear();
  }

  function cue(name: Cue, delay = 0) {
    const buffer = buffers.get(name === "pass" ? "play" : name);
    if (!context || context.state !== "running" || !buffer || !effectsGain.gain.value) return;
    if (name === "win") stopEffects();
    if (playing.size >= 3) return;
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

  function dispose() {
    stopEffects();
    music?.pause();
    music?.removeAttribute("src");
    music = undefined;
    void context?.close().catch(() => {});
    context = undefined;
    buffers.clear();
  }

  return { apply, unlock, cue, stopEffects, dispose };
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
