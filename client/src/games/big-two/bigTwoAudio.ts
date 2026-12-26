import type { Cue } from "../../platform/audio/audio";
import type { V2RoomSnapshot } from "../../platform/types";

type Table = Pick<V2RoomSnapshot, "roomId" | "game">;

// Only compare consecutive live snapshots. A sync or a spectator joining mid-round is silent.
export function bigTwoCues(before: Table | null, after: Table | null, userId: string): Cue[] {
  const game = after?.game;
  if (!game || !before || before.roomId !== after.roomId || game.phase === "POST_ROUND") return [];
  const previous = before.game;
  const cues: Cue[] = [];
  if (!previous || previous.runtimeId !== game.runtimeId || game.round > previous.round) {
    if (game.turn !== 0 || game.phase !== "PLAYING") return [];
    cues.push("deal");
  } else {
    if (previous.phase !== "PLAYING" || previous.round !== game.round || game.turn !== previous.turn + 1) return [];
    if (game.phase === "WINNING_PLAY") return ["win"];
    cues.push(game.centerPile.length > previous.centerPile.length ? "play" : "pass");
  }
  if (game.currentTurn === userId && game.hand.length) cues.push("turn");
  return cues;
}
