import { winningShapes, type QuadPolicy } from "../rules/hand";
import { tileCounts, type Tile } from "../rules/tiles";

export type DiscardView = {
  concealed: readonly Tile[];
  declared: number;
  // Physical tiles outside this hand visible to the actor, counted once even after a claim.
  visible: readonly Tile[];
};

// Prefer the most unseen winning draws. When not ready, shed isolated tiles first.
// No wall, opponent hands, player identities or model files enter this calculation.
export function chooseDiscard(view: DiscardView, quadPolicy: QuadPolicy): Tile {
  const { concealed, visible, declared } = view;
  if (!Number.isInteger(declared) || declared < 0 || declared > 4 || concealed.length !== 14 - 3 * declared) {
    throw new RangeError("Expected a hand ready to discard");
  }
  const known = tileCounts([...concealed, ...visible]);
  const own = tileCounts(concealed);
  let best = concealed[0];
  let bestWaits = -1;
  let bestLinks = Infinity;
  for (const tile of new Set(concealed)) {
    const remaining = [...concealed];
    remaining.splice(remaining.indexOf(tile), 1);
    let waits = 0;
    for (let draw = 0; draw < known.length; draw++) {
      if (known[draw] < 4 && winningShapes([...remaining, draw], declared, quadPolicy).length) {
        waits += 4 - known[draw];
      }
    }
    let links = (own[tile] - 1) * 3;
    if (tile < 27) {
      for (const gap of [-2, -1, 1, 2]) {
        if (Math.floor((tile + gap) / 9) === Math.floor(tile / 9) && own[tile + gap]) {
          links += 3 - Math.abs(gap);
        }
      }
    }
    if (waits > bestWaits || (waits === bestWaits && links < bestLinks)) {
      best = tile;
      bestWaits = waits;
      bestLinks = links;
    }
  }
  return best;
}
