export type RiverBox = { width: number; height: number };
type RiverGrid = { columns: number; rows: number };
export const RIVER_CAPACITY = 36;

// Ratios match the 1em × 1.24em tile, .13/.26em grid gaps,
// river padding and extra room for the tile's depth/shadow.
const widthUnits = (columns: number) => columns + .13 * (columns - 1) + .40;
const heightUnits = (rows: number) => 1.24 * rows + .26 * (rows - 1) + .40;

export function fitDiscardRivers(boxes: RiverBox[], maxTileSize: number): { size: number; grids: RiverGrid[] } {
  const options = Array.from({length: RIVER_CAPACITY}, (_, i) => {
    const columns = i + 1;
    return { columns, rows: Math.ceil(RIVER_CAPACITY / columns) };
  });
  const maxFor = (box: RiverBox) => Math.max(...options.map(({columns, rows}) =>
    Math.min(box.width / widthUnits(columns), box.height / heightUnits(rows))));
  // All four seats share a fixed tile size; it depends only on available
  // geometry, never the current discard count. Reserve a sliver for rounding.
  const size = Math.floor(Math.min(maxTileSize, ...boxes.map(maxFor)) * 10) / 10;
  const grids = boxes.map(box => options.filter(({columns,rows}) =>
    size * widthUnits(columns) <= box.width && size * heightUnits(rows) <= box.height).at(-1)
    ?? options[0]);
  return {size, grids};
}
