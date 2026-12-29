import { betDenominations } from "../../../../shared/games/blackjack/types";

export function chipStacks(amount: number) {
  return [...betDenominations].reverse().flatMap(value => {
    const count = Math.floor(amount / value);
    amount %= value;
    return count ? [{ value, count }] : [];
  });
}
