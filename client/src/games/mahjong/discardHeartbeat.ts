import { useState } from "react";
import type { MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";

export type DiscardHeartbeatState = { snapshot: MahjongSnapshot; active: boolean };

function live(snapshot: MahjongSnapshot): boolean {
  return !snapshot.result && snapshot.collectingUntil == null && snapshot.finalRankingUntil == null && snapshot.hand.river.length > 0;
}

// On a fresh subscription only an ongoing ordinary discard-claim window
// identifies a current discard unambiguously. Never animate historical tiles.
export function initialDiscardHeartbeat(snapshot: MahjongSnapshot): DiscardHeartbeatState {
  return {snapshot,active:live(snapshot) && snapshot.hand.phase === "claims" && !snapshot.hand.robbing};
}

export function observeDiscardHeartbeat(state: DiscardHeartbeatState, snapshot: MahjongSnapshot): DiscardHeartbeatState {
  const before = state.snapshot;
  if (before.runtimeId !== snapshot.runtimeId || before.handNumber !== snapshot.handNumber)
    return initialDiscardHeartbeat(snapshot);
  if (!live(snapshot) || before.revision > snapshot.revision ||
      snapshot.revision > before.revision + 1)
    return {snapshot,active:false};
  const length = snapshot.hand.river.length;
  const previousLength = before.hand.river.length;
  if (length < previousLength) return {snapshot,active:false}; // An accepted claim removed the newest tile.
  if (length > previousLength && snapshot.revision === before.revision + 1)
    return {snapshot,active:true};
  return {snapshot,active:state.active && length === previousLength};
}

export function useDiscardHeartbeat(snapshot: MahjongSnapshot): boolean {
  const [state,setState] = useState(() => initialDiscardHeartbeat(snapshot));
  if (state.snapshot !== snapshot) {
    const next = observeDiscardHeartbeat(state,snapshot);
    setState(next);
    return next.active;
  }
  return state.active;
}
