import type { MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";

export const MAHJONG_CALLOUT_MS = 1800;
export type MahjongCalloutKind = "chow" | "pung" | "kong" | "win" | "selfDraw" | "robKong";
export type MahjongCallout = { seat: number; kind: MahjongCalloutKind; revision: number; id: string };

export function mahjongCalloutLabel(kind: MahjongCalloutKind, hk: boolean): string {
  return (hk
    ? { chow:"上！", pung:"碰！", kong:"槓！", win:"食糊！", selfDraw:"自摸！", robKong:"搶槓！" }
    : { chow:"Chow!", pung:"Pung!", kong:"Kong!", win:"Win!", selfDraw:"Self-draw!", robKong:"Rob kong!" })[kind];
}

// As with the public audio cues, only animate new authoritative revisions;
// do not replay history on a fresh subscription or reveal private claim replies.
export function mahjongCallouts(before: MahjongSnapshot | undefined, after: MahjongSnapshot, viewer: number): MahjongCallout[] {
  if (!before || before.runtimeId !== after.runtimeId || before.handNumber !== after.handNumber ||
      after.revision !== before.revision + 1 || before.result) return [];
  const event = (seat: number, kind: MahjongCalloutKind): MahjongCallout =>
    ({ seat, kind, revision:after.revision, id:[after.runtimeId,after.handNumber,after.revision,seat,kind].join(":") });

  if (after.result) {
    const {winner,kind} = after.result;
    if (winner === null || winner === viewer || kind === "exhausted") return [];
    return [event(winner, kind === "selfDraw" ? "selfDraw" : kind === "robKong" ? "robKong" : "win")];
  }

  // A resolved call appends a public meld; an added kong upgrades an existing pung.
  // Do not inspect private options, concealed tiles, or a pending rob-kong offer.
  return after.hand.melds.flatMap((melds,seat) => {
    if (seat === viewer) return [];
    const old = before.hand.melds[seat] ?? [];
    const changed = melds.filter((meld,index) => !old[index] || (meld.kind === "kong" && old[index].kind !== "kong"));
    const last = changed.at(-1);
    return last ? [event(seat,last.kind)] : [];
  });
}

export type MahjongCalloutState = { snapshot: MahjongSnapshot; viewer: number; active: MahjongCallout[] };

export function observeMahjongCallouts(state: MahjongCalloutState, snapshot: MahjongSnapshot, viewer: number): MahjongCalloutState {
  const reset = state.viewer !== viewer || state.snapshot.runtimeId !== snapshot.runtimeId ||
    state.snapshot.handNumber !== snapshot.handNumber || snapshot.revision < state.snapshot.revision ||
    snapshot.revision > state.snapshot.revision + 1;
  if (reset || snapshot.collectingUntil != null || snapshot.finalRankingUntil != null)
    return {snapshot,viewer,active:[]};
  const added = mahjongCallouts(state.snapshot,snapshot,viewer);
  const retained = !state.snapshot.result && snapshot.result ? [] : state.active;
  if (!added.length) return {snapshot,viewer,active:retained};
  const changedSeats = new Set(added.map(callout => callout.seat));
  return {snapshot,viewer,active:[...retained.filter(callout => !changedSeats.has(callout.seat)),...added]};
}
