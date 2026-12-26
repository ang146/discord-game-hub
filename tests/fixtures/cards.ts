import type { Card, Rank, Suit } from "../../shared/games/big-two/types";

export function card(notation: string): Card {
  return {
    rank: notation.slice(0, -1) as Rank,
    suit: notation.slice(-1) as Suit,
  };
}

export function cards(...notations: string[]): Card[] {
  return notations.map(card);
}

export function cardKey(value: Card): string {
  return `${value.rank}${value.suit}`;
}
