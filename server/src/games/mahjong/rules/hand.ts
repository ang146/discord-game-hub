import { canStartSequence, tileCounts, type Tile } from "./tiles";

export type SetShape = { kind: "sequence" | "triplet"; first: Tile };
export type HandShape =
  | { kind: "standard"; pair: Tile; sets: SetShape[] }
  | { kind: "sevenPairs" }
  | { kind: "orphans" };

export type QuadPolicy = "distinctPairs" | "twoPairs";

// Enumerate all decompositions so the scorer can consider competing fan patterns.
// Declared melds (including concealed kongs) each occupy one of the four slots.
export function winningShapes(
  concealed: readonly Tile[], declared: number, quadPolicy: QuadPolicy,
): HandShape[] {
  const counts = tileCounts(concealed);
  if (!Number.isInteger(declared) || declared < 0 || declared > 4 || concealed.length !== 14 - 3 * declared) return [];
  const shapes: HandShape[] = [];
  if (declared === 0 && counts.every(n => !n || n === 2 || (n === 4 && quadPolicy === "twoPairs"))) {
    shapes.push({ kind: "sevenPairs" });
  }

  // At 14 tiles, covering all 13 terminals/honours leaves exactly one duplicate.
  const orphans = [0,8,9,17,18,26,27,28,29,30,31,32,33];
  if (!declared && orphans.every(t => counts[t]) && orphans.some(t => counts[t] === 2)) {
    shapes.push({ kind: "orphans" });
  }

  const sets: SetShape[] = [];
  function visit(pair: Tile) {
    const first = counts.findIndex(n => n > 0);
    if (first < 0) {
      shapes.push({ kind: "standard", pair, sets: [...sets] });
      return;
    }
    // At the same rank always take the triplet before any sequence to avoid permutations.
    if (counts[first] >= 3 && sets.at(-1)?.first !== first) {
      counts[first] -= 3;
      sets.push({ kind: "triplet", first });
      visit(pair);
      sets.pop();
      counts[first] += 3;
    }
    if (canStartSequence(first) && counts[first + 1] && counts[first + 2]) {
      for (let i = first; i <= first + 2; i++) counts[i]--;
      sets.push({ kind: "sequence", first });
      visit(pair);
      sets.pop();
      for (let i = first; i <= first + 2; i++) counts[i]++;
    }
  }

  for (let pair = 0; pair < counts.length; pair++) {
    if (counts[pair] < 2) continue;
    counts[pair] -= 2;
    visit(pair);
    counts[pair] += 2;
  }
  return shapes;
}
