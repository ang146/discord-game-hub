// Server IDs: characters 0-8, dots 9-17, bamboo 18-26, honours 27-33.
function rank(tile:number) {
  if (tile >= 9 && tile < 18) return tile + 9;
  if (tile >= 18 && tile < 27) return tile - 9;
  return tile;
}

// Preserve physical multiplicity and remove exactly the drawn occurrence by index.
export function displayHand(tiles: readonly number[], drawnTileIndex:number|null) {
  const base = tiles.filter((_, index)=>index !== drawnTileIndex)
    .slice().sort((a,b)=>rank(a)-rank(b)).map(tile=>({tile, drawn:false}));
  if (drawnTileIndex !== null && drawnTileIndex >= 0 && drawnTileIndex < tiles.length)
    base.push({tile:tiles[drawnTileIndex],drawn:true});
  return base;
}
