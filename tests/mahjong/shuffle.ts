import { buildWall } from "../../server/src/games/mahjong/rules/tiles";

// Specify physical positions while exercising the real shuffle and both draw directions.
export function shuffle(fixed: Record<number, number>, flowers = true) {
  const pool = buildWall(flowers, () => 0.999);
  const rest = [...pool];
  for (const tile of Object.values(fixed)) {
    const index = rest.indexOf(tile);
    if (index < 0) throw new Error("Impossible fixture");
    rest.splice(index, 1);
  }
  const wall = pool.map((_, i) => fixed[i] ?? rest.shift()!);
  let i = pool.length - 1;
  return () => {
    const j = pool.indexOf(wall[i]);
    if (j < 0 || j > i) throw new Error("Invalid permutation");
    [pool[i], pool[j]] = [pool[j], pool[i]];
    return (j + 0.5) / (i-- + 1);
  };
}
