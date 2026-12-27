import type { Seat } from "./tiles";
import { clockwiseSide } from "../../../../../shared/games/mahjong/wallGeometry";

export function openingGroups(dealer: Seat) {
  const order = [0,1,2,3].map(offset => ((dealer + offset) % 4) as Seat);
  return [
    ...Array.from({length:3}, () => order.map(seat => ({seat,count:4}))).flat(),
    ...order.map(seat => ({seat,count:1})),
    {seat:dealer,count:1},
  ];
}

export function rollWallBreak(dealer: Seat, tiles: number, random: () => number) {
  const dice = [random(),random()].map(n => {
    if (!(n >= 0 && n < 1)) throw new RangeError("Invalid dice random value");
    return 1 + Math.floor(n * 6);
  });
  const sum = dice[0] + dice[1];
  const side = (dealer + sum - 1) % 4;
  const stacks = tiles / 8;
  return {dice,start:(clockwiseSide(side)*stacks+sum)*2};
}
