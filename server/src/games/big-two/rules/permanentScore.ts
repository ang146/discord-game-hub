import type { BotLevel, Player } from "../../../../../shared/types";

const botPoints: Readonly<Record<BotLevel, bigint>> = {
  easy: 20n, normal: 40n, hard: 70n, professional: 100n,
};

/** Existing room points are unmodified. Persistent deltas use hundredths of a shared point. */
export function bigTwoPermanentDeltas(
  originalOwners: readonly (string | null)[],
  controllers: readonly Player[],
  handCounts: readonly number[],
  winner: number,
): Map<string, bigint> {
  const result = new Map<string, bigint>();
  const winningPlayer = controllers[winner];
  let winnings = 0n;
  for (let i = 0; i < handCounts.length; i++) {
    if (i === winner) continue;
    const cards = BigInt(handCounts[i]);
    const owner = originalOwners[i];
    // A human's loss remains attributable after explicit leave/bot takeover.
    if (owner !== null) result.set(owner, -100n * cards);
    const opponent = controllers[i];
    winnings += cards * (opponent.type === "bot" ? botPoints[opponent.level] : 100n);
  }
  // A replacement bot winning never credits an absent human.
  if (winningPlayer.type === "human" && originalOwners[winner] === winningPlayer.userId) {
    result.set(winningPlayer.userId, winnings);
  }
  return result;
}
