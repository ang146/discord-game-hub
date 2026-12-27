// Canonical physical wall side order is clockwise, independent of turn order.
export function clockwiseSide(seat: number): number {
  const map: number[] = [0, 0, 0, 0];
  for (let s = 0; s < 4; s++) {
    map[s] = (4 - s) % 4;
  }
  return map[seat];
}

// Rendered DOM order is reversed on bottom and left to follow the owner's right edge.
export function physicalWallStackIndex(seat: number, direction: string, index: number, stacks: number): number {
  const side = clockwiseSide(seat);
  const base = side * stacks;
  switch (direction) {
    case "bottom": return base + (stacks - 1 - index);
    case "left": return base + (stacks - 1 - index);
    case "top": return base + index;
    case "right": return base + index;
    default: return base + index;
  }
}