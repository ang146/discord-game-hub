import type { Score } from "./scoring";
import { seats, type Seat } from "./tiles";

export type Payment = { ladder: "half" | "full"; discard: "half" | "full" };
export type Outcome =
  | { kind: "exhausted" }
  | { kind: "selfDraw"; winner: Seat; score: Score }
  | { kind: "discard" | "robKong"; winner: Seat; from: Seat; score: Score };

// Server-only integer units. Odd half-ladder steps are exact midpoints.
export function basePoints(fan: number, ladder: Payment["ladder"]): bigint {
  if (!Number.isSafeInteger(fan) || fan < 0) throw new RangeError("Invalid payable fan");
  if (ladder === "full" || fan <= 4) return 2n ** BigInt(fan);
  const lower = 16n * 2n ** BigInt(Math.floor((fan - 4) / 2));
  return fan % 2 === 0 ? lower : lower + lower / 2n;
}

export function payout(result: Outcome, payment: Payment): bigint[] {
  const points = seats.map(() => 0n);
  if (result.kind === "exhausted") return points;
  if (result.kind !== "selfDraw" && result.winner === result.from) {
    throw new RangeError("Winner cannot be the discarder");
  }
  const base = basePoints(result.score.payable, payment.ladder);
  for (const seat of seats) {
    if (seat === result.winner) continue;
    const units = result.kind === "selfDraw" ? 2n
      : result.kind === "robKong" ? (seat === result.from ? 6n : 0n)
      : payment.discard === "full" ? (seat === result.from ? 4n : 0n)
      : seat === result.from ? 2n : 1n;
    points[seat] = -units * base;
    points[result.winner] -= points[seat];
  }
  return points;
}
