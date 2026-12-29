import { useEffect, useRef, useState } from "react";
import type { MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";
import { MAHJONG_CALLOUT_MS, observeMahjongCallouts, type MahjongCalloutState } from "./actionCallouts";

export function useMahjongActionCallouts(snapshot: MahjongSnapshot, viewer: number) {
  // The Turn component is keyed by revision; keep transient visual callouts here
  // so ordinary later snapshots do not consume or restart their display time.
  const [state,setState] = useState<MahjongCalloutState>(() => ({snapshot,viewer,active:[]}));
  let current = state;
  if (state.snapshot !== snapshot || state.viewer !== viewer) {
    current = observeMahjongCallouts(state,snapshot,viewer);
    setState(current);
  }
  const timers = useRef(new Map<string,number>());
  const active = current.active;

  useEffect(() => {
    const pending = timers.current;
    const ids = new Set(active.map(callout => callout.id));
    for (const [id,timer] of pending) {
      if (!ids.has(id)) { window.clearTimeout(timer); pending.delete(id); }
    }
    for (const {id} of active) {
      if (pending.has(id)) continue;
      pending.set(id,window.setTimeout(() => {
        pending.delete(id);
        setState(previous => ({...previous,active:previous.active.filter(callout => callout.id !== id)}));
      }, MAHJONG_CALLOUT_MS));
    }
  }, [active]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
      pending.clear();
    };
  }, []);

  return active;
}
