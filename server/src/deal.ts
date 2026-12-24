import { SUITS, RANKS, type Card } from "../../shared/types";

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

export function deal(players: readonly { userId: string }[]): Map<string, Card[]> {
  let deck = shuffle(createDeck());
  const hands = new Map<string, Card[]>();
  let handsValid = false;
  while (!handsValid) {
    deck = shuffle(deck);
    hands.clear();
    players.forEach((p, i) => {
      const playerHands = deck.slice(i * 13, (i + 1) * 13);
      handsValid =
        (handsValid &&
          playerHands.filter((c) => c.rank === "A" || c.rank === "2").length >
            0) ||
        playerHands.filter(
          (c) => c.rank === "J" || c.rank === "Q" || c.rank === "K",
        ).length > 2;
      hands.set(p.userId, playerHands);
    });
  }
  return hands;
}
