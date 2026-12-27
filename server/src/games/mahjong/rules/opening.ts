import type { Seat } from "./tiles";
import { clockwiseSide } from "../../../../../shared/games/mahjong/wallGeometry";

export { openingPackets } from "../../../../../shared/games/mahjong/opening";

export function rollWallBreak(dealer: Seat, tiles: number, random: () => number) {
  const dice = [random(),random(),random()].map(n => {
    if (!(n >= 0 && n < 1)) throw new RangeError("Invalid dice random value");
    return 1 + Math.floor(n * 6);
  });
  const sum = dice.reduce((a,b)=>a+b,0);
  const side = (dealer + sum - 1) % 4;
  const stacks = tiles / 8;
  return {dice,start:((clockwiseSide(side)*stacks+sum)*2)%tiles};
}
