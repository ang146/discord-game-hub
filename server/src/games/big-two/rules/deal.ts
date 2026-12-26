import { SUITS, RANKS, type Card } from "../../../../../shared/games/big-two/types";

// ─── Deck helpers ─────────────────────────────────────────────────────────────

function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) for (const rank of RANKS) deck.push({ suit, rank });
  return deck;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 雙公無煙 Dee applies to each initial hand, regardless of who controls the seat.
export function requiresRedeal(hand: readonly Card[]): boolean {
  if (hand.some(c => c.rank === "A" || c.rank === "2")) return false;
  return hand.filter(c => c.rank === "J" || c.rank === "Q" || c.rank === "K").length <= 2;
}

export function deal(players: readonly { userId: string }[]): Map<string, Card[]> {
  let deck = shuffle(createDeck());
  while (true) {
    deck = shuffle(deck);
    const hands = players.map((_, i) => deck.slice(i * 13, (i + 1) * 13));
    if (hands.some(requiresRedeal)) continue;
    return new Map(players.map((player, i) => [player.userId, hands[i]]));
  }
}
