import { nextSeat, type Seat } from "./tiles";

export const minimumFan = [0, 1, 3, 5] as const;
export const fanCaps = [4, 8, 10, 13, 18, 30, "unlimited"] as const;
export type Circles = 1 | 2 | 4;

// Seats are relative to the starting dealer. Call on 流局 or any confirmed dealer pass.
export function passDealer(dealer: Seat, completedCircles: number, circles: Circles) {
  const next = nextSeat(dealer);
  const completed = completedCircles + Number(next === 0);
  return { dealer: next, completedCircles: completed, finished: completed >= circles };
}
