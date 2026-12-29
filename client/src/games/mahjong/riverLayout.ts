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
  // Keep the previous fixed 36-tile fit as the reference scale, then enlarge
  // every tile by 20%. Fit whole cells to the existing zones and let crowded
  // rivers scroll vertically; current discard count never changes tile size.
  const baseline = Math.floor(Math.min(maxTileSize, ...boxes.map(maxFor)) * 10) / 10;
  const size = Math.round(baseline * 120) / 100;
  const grids = boxes.map(box => ({
    columns: Math.max(1,Math.min(RIVER_CAPACITY,Math.floor((box.width/size-.27)/1.13))),
    rows: Math.max(1,Math.min(RIVER_CAPACITY,Math.floor((box.height/size-.14)/1.50))),
  }));
  return {size, grids};
}
