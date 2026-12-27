import type { MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";
import type { Cue } from "../../platform/audio/audio";

// A fresh subscription and skipped revisions are silent. Partial claim replies
// share a revision, so they never reveal another seat's response through sound.
export function mahjongCues(before: MahjongSnapshot | undefined, after: MahjongSnapshot): Cue[] {
  if (!before || before.runtimeId !== after.runtimeId || after.revision !== before.revision + 1) return [];
  if (after.result) return before.result || after.result.winner === null ? [] : ["win"];
  if (after.handNumber === before.handNumber + 1) return ["deal"];
  if (before.handNumber !== after.handNumber) return [];
  const cues: Cue[] = [];
  if (after.hand.river.length > before.hand.river.length) cues.push("play");
  if (after.actions.length && !before.actions.length) cues.push("turn");
  return cues;
}
