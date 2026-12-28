// 0–8 萬, 9–17 筒, 18–26 索, 27–33 東南西北中發白.
// 34–37 and 38–41 are the two flower groups in seat-wind order.
export type Tile = number;
export type Seat = 0 | 1 | 2 | 3;
export const seats = [0, 1, 2, 3] as const;

export function nextSeat(seat: Seat): Seat {
  return seats[(seat + 1) % 4];
}

export function tileCounts(tiles: readonly Tile[]): Uint8Array {
  const counts = new Uint8Array(34);
  for (const tile of tiles) {
    if (!Number.isInteger(tile) || tile < 0 || tile >= 34 || ++counts[tile] > 4) {
      throw new RangeError("Invalid Mahjong tile or multiplicity");
    }
  }
  return counts;
}

export function canStartSequence(tile: Tile): boolean {
  return tile < 27 && tile % 9 <= 6;
}

export function buildWall(flowers: boolean, random: () => number): Tile[] {
  const wall = Array.from({ length: flowers ? 144 : 136 }, (_, i) => i < 136 ? Math.floor(i / 4) : i - 102);
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    if (!(j >= 0 && j <= i)) throw new RangeError("Random value outside [0,1)");
    [wall[i], wall[j]] = [wall[j], wall[i]];
  }
  return wall;
}

// Draw one physical tile at a time so a flower win can interrupt replacement.
export class Wall {
  private readonly tiles: Tile[];
  front = 0;
  back = 0;
  readonly total: number;

  constructor(flowers: boolean, random: () => number, start = 0) {
    const tiles = buildWall(flowers, random);
    this.total = tiles.length;
    this.tiles = [...tiles.slice(start), ...tiles.slice(0,start)];
  }

  get remaining() {
    return this.tiles.length - this.front;
  }

  draw(replacement = false): Tile | undefined {
    if (!this.remaining) return undefined;
    if (!replacement) return this.tiles[this.front++];
    this.back++;
    return this.tiles.pop();
  }
}

export function matchingFlowers(flowers: readonly Tile[], wind: Seat): number {
  if (new Set(flowers).size !== flowers.length ||
      flowers.some(t => !Number.isInteger(t) || t < 34 || t > 41)) {
    throw new RangeError("Invalid flower tiles");
  }
  return flowers.filter(t => (t - 34) % 4 === wind).length;
}

export const bonusFan = { matchingFlower: 1, noFlowers: 1, sevenFlowers: 3, eightFlowers: 8, robKong: 1 } as const;
