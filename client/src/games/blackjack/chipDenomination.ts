import { betDenominations } from "../../../../shared/games/blackjack/types";

/** Use the nearest denomination not exceeding the actual wager. */
export function chipDenomination(amount: number) {
  return [...betDenominations].reverse().find(value => value <= amount);
}
