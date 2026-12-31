import { useContext, useEffect, useRef } from "react";
import type { BlackjackGameSnapshot } from "../../../../shared/games/blackjack/types";
import { PlatformAudio } from "../../platform/audio/audio";
import { blackjackCountdownCue, blackjackCues, type CountdownSample } from "./blackjackAudio";

export function useBlackjackAudio(
  game: BlackjackGameSnapshot | undefined, disconnected: boolean, userId: string,
  actionKey: string | null, seconds: number | null,
) {
  const player = useContext(PlatformAudio)?.player;
  const cue = player?.cue;
  useEffect(() => { player?.prepare("blackjack"); }, [player]);
  const previous = useRef<{ game: BlackjackGameSnapshot | undefined; disconnected: boolean; userId: string } | null>(null);
  const countdown = useRef<CountdownSample | null>(null);

  useEffect(() => {
    const old = previous.current;
    previous.current = { game, disconnected, userId };
    if (!old || disconnected || old.disconnected || old.userId !== userId) return;
    const cues = blackjackCues(old.game, game, userId);
    for (const sound of cues) cue?.(sound, sound === "turn" && cues.includes("blackjack-deal") ? 0.17 : 0);
  }, [game, disconnected, userId, cue]);

  useEffect(() => {
    const next = !disconnected && actionKey && seconds !== null ? { key: actionKey, seconds } : null;
    if (blackjackCountdownCue(countdown.current, next)) cue?.("blackjack-tick");
    // A new server sample can move the displayed seconds upward slightly.
    // Never replay a tick already heard for this exact decision.
    countdown.current = next && countdown.current?.key === next.key
      ? {key: next.key, seconds: Math.min(countdown.current.seconds, next.seconds)} : next;
  }, [disconnected, actionKey, seconds, cue]);
}
