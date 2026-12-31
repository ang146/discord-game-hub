import type { BlackjackTableSnapshot } from "../../client/src/games/blackjack/BlackjackTable";
import type { V2RoomSnapshot } from "../../client/src/platform/types";
import { blackjackSeats, type BlackjackPublicHand } from "../../shared/games/blackjack/types";

const members = blackjackSeats.map((seat) => ({
  userId: String(seat),
  displayName: ["Angus", "Chris", "Alex", "Cherry", "Jo", "Wing"][seat],
  seatNumber: seat + 1,
  role: "SEATED_PLAYER" as const,
  ready: seat !== 2,
}));

export const room: V2RoomSnapshot<unknown> = {
  roomId: "room",
  name: "Table",
  status: "WAITING",
  hostUserId: "0",
  selectedGame: { gameId: "blackjack", displayName: "Blackjack", minHumanPlayers: 1, maxPlayers: 6 },
  preGameConfiguration: { deckCount: 6 },
  members,
  seats: members.map(({ userId, seatNumber }) => ({ userId, seatNumber })),
  spectators: [],
  readyUserIds: members.filter((m) => m.ready).map((m) => m.userId),
  canStart: false,
  hasActiveGame: false,
  activeGameGameId: null,
};

export function betting(amount = 0): BlackjackTableSnapshot {
  return {
    gameId: "blackjack",
    sessionScores: { "0": "1200", "2": "-600" },
    runtimeId: "runtime",
    roundId: "round",
    roundNumber: 1,
    serverTime: 1000,
    nextAt: null,
    canChangeSeats: true,
    canBet: true,
    settlementPending: false,
    mySeat: 2,
    phase: "betting",
    deckCount: 6,
    equipment: { shoe: 100, discard: 0, cutReached: false },
    bettingDeadline: amount ? 9000 : null,
    bets: amount ? [{ seat: 2, userId: "2", amount, canUndo: true }] : [],
    players: [],
    dealer: { cards: [], hiddenCards: 0, value: null },
    activeTurn: null,
    settlement: null,
  };
}

export function playing(split = false): BlackjackTableSnapshot {
  const hand: BlackjackPublicHand = {
    cards: [
      { rank: "8", suit: "♠" },
      { rank: "8", suit: "♥" },
    ],
    value: { total: 16, bust: false, soft: false },
    bet: 600,
    split: false,
    status: "playing",
  };
  return {
    ...betting(600),
    phase: "playerTurns",
    bettingDeadline: null,
    canChangeSeats: false,
    canBet: false,
    dealer: { cards: [{ rank: "K", suit: "♦" }], hiddenCards: 1, value: null },
    players: blackjackSeats.map((seat) => ({
      seat,
      userId: String(seat),
      departed: false,
      hands:
        split && seat === 2
          ? [
              {
                ...hand,
                split: true,
                cards: [
                  hand.cards[0],
                  ...Array.from({ length: 5 }, () => ({ rank: "2" as const, suit: "♣" as const })),
                ],
                value: { ...hand.value, total: 18 },
              },
              {
                ...hand,
                split: true,
                status: "pending",
                cards: [hand.cards[1]],
                value: { ...hand.value, total: 8 },
              },
            ]
          : [hand],
    })),
    activeTurn: {
      turnId: split ? 8 : 7,
      seat: 2,
      userId: "2",
      handIndex: 0,
      deadline: 16000,
      actions: split ? ["hit", "stand"] : ["hit", "stand", "double", "split"],
    },
  };
}
