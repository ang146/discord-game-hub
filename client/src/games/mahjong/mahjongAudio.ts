import type { MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";
import type { Cue } from "../../platform/audio/audio";
import type { V2RoomSnapshot } from "../../platform/types";
import type { V2GameView } from "../../platform/platformState";
import { MAHJONG_DEAL_AT_MS, MAHJONG_OPENING_MS } from "../../../../shared/games/mahjong/opening";

function physicalOpening(game: MahjongSnapshot, serverTime?: number): boolean {
  const readyAt = game.wall?.readyAt;
  if (readyAt == null) return false;
  // An already rolling/settled die is not a new throw (join/reconnect).
  return serverTime === undefined || MAHJONG_OPENING_MS - (readyAt - serverTime) < 560;
}

/** The first live hand mounts the table, so there is no previous table
 * snapshot. Only a same-room live transition from waiting into a first
 * physical opening plays the shared throw and the tile-deal cue. */
export function mahjongFirstOpeningCues(before: V2RoomSnapshot<V2GameView> | null, after: V2RoomSnapshot<V2GameView> | null): Cue[] {
  if (!before || !after || before.roomId !== after.roomId ||
      before.selectedGame.gameId !== "mahjong" || after.selectedGame.gameId !== "mahjong" ||
      before.game || !after.game || !("handNumber" in after.game) || after.game.handNumber !== 1 ||
      !physicalOpening(after.game, after.serverTime)) return [];
  return ["dice-throw", "deal"];
}

export function mahjongCueDelay(cues: readonly Cue[], index: number): number {
  return cues[index] === "deal" && cues.includes("dice-throw") ? MAHJONG_DEAL_AT_MS / 1000 : index * .12;
}

// A fresh subscription and skipped revisions are silent. Partial claim replies
// share a revision, so they never reveal another seat's response through sound.
export function mahjongCues(before: MahjongSnapshot | undefined, after: MahjongSnapshot, serverTime?: number): Cue[] {
  if (!before || before.runtimeId !== after.runtimeId || after.revision !== before.revision + 1) return [];
  if (after.result) return before.result || after.result.winner === null ? [] : ["win"];
  if (after.handNumber === before.handNumber + 1) return physicalOpening(after, serverTime) ? ["dice-throw", "deal"] : ["deal"];
  if (before.handNumber !== after.handNumber) return [];
  const cues: Cue[] = [];
  if (after.hand.river.length > before.hand.river.length) cues.push("play");
  if (after.actions.length && !before.actions.length) cues.push("turn");
  return cues;
}
