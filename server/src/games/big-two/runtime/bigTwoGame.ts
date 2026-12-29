import { randomUUID } from "node:crypto";
import { validatePlay } from "../../../../../shared/games/big-two/cardLogic";
import { isBotLevel, type BotLevel, type Card, type PlayedTurn, type Player } from "../../../../../shared/types";
import { BIG_TWO_GAME_ID, type BigTwoResult, type BigTwoSnapshot } from "../../../../../shared/games/big-two/v2BigTwo";
import { readBigTwoRequest } from "./bigTwoRequest";
import { calcBotMove, type BotContext, type BotMove } from "../bot/botLogic";
import { search } from "../bot/botSearch";
import { professionalSearch } from "../bot/professional";
import { deal } from "../rules/deal";
import type { GameDefinition, GameRuntime } from "../../../platform/domain";
import type { GameRegistration, GameRoom } from "../../../platform/application";

import type { ScoreRounds } from "../../../platform/application/scoreService";
import { bigTwoPermanentDeltas } from "../rules/permanentScore";

import { botSeatName } from "../../../../../shared/platform/botSeatNames";

export const BIG_TWO_GAME_DEFINITION: GameDefinition = Object.freeze({
  gameId: BIG_TWO_GAME_ID,
  displayName: "Big Two",
  minHumanPlayers: 1,
  maxPlayers: 4,
});

export function createBigTwoRegistration(scores?: ScoreRounds): GameRegistration<BigTwoSnapshot> {
  return {
  definition: BIG_TWO_GAME_DEFINITION,
  defaultConfiguration: { botLevel: "easy" },
  configurationError({ botsEnabled, botLevel }) {
    if (botsEnabled !== undefined || (botLevel !== undefined && !isBotLevel(botLevel))) {
      return "Invalid bot setting";
    }
  },
  create(room) {
    const { botLevel } = room.preGameConfiguration;
    return new BigTwoGame(room, { botLevel: isBotLevel(botLevel) ? botLevel : "easy" }, scores);
  },
  };
}

export const bigTwoRegistration = createBigTwoRegistration();

export class BigTwoGame implements GameRuntime<BigTwoSnapshot> {
  readonly gameId = BIG_TWO_GAME_ID;
  readonly runtimeId = randomUUID();
  private hands: Card[][] = [];
  private history: PlayedTurn[] = [];
  private lastPlayedBy: string | null = null;
  private current = 0;
  private passes = 0;
  private free = false;
  private first = true;
  private round = 0;
  private turn = 0;
  private winner: Player | null = null;
  private results?: BigTwoResult[];
  private readonly totals = new Map<string, number>();
  private readonly ready = new Set<string>();
  private rosterChanged = false;
  private winningPlay?: { endsAt: number; players: Player[] };
  private nextRoundAt: number | null = null;
  private botAt: number | null = null;
  private pending?: NodeJS.Immediate;
  private suggestion?: BotMove;
  private scoreOwners: (string | null)[] = [];
  private scoreDeltas?: ReadonlyMap<string, bigint>;
  private scoreRetryAt: number | null = null;

  constructor(
    private readonly room: GameRoom,
    readonly settings: Readonly<{ botLevel: BotLevel }>,
    private readonly scores?: ScoreRounds,
  ) {
    this.startRound();
  }

  // Hands follow physical seats. A vacancy during play changes the controller only.
  private get players(): Player[] {
    return this.room.seats.map(({ memberId }, index) => {
      if (memberId !== null) {
        const member = this.room.getMember(memberId)!;
        return { type: "human", userId: memberId, displayName: member.displayName,
          ...(member.avatarUrl && { avatarUrl: member.avatarUrl }), isReady: this.ready.has(memberId) };
      }
      const botId = "bot-" + index;
      return { type: "bot", botId, userId: botId, displayName: botSeatName(index),
        level: this.settings.botLevel, isReady: true };
    });
  }

  get roundOver(): boolean {
    return this.winner !== null;
  }

  get intermission(): boolean {
    return this.nextRoundAt !== null;
  }

  get shouldEnd(): boolean {
    return this.room.seatedMembers.length === 0;
  }

  get deadline(): number | null {
    return this.scoreRetryAt ?? this.winningPlay?.endsAt ?? this.nextRoundAt ?? this.botAt;
  }

  private startRound(): void {
    const players = this.players;
    const cards = deal(players);
    this.hands = players.map(player => cards.get(player.userId)!);
    const continuing = this.winner && !this.rosterChanged;
    this.results = undefined;
    if (!continuing) this.totals.clear();
    this.current = continuing
      ? players.findIndex(player => player.userId === this.winner?.userId)
      : this.hands.findIndex(hand => hand.some(c => c.rank === "3" && c.suit === "♦"));
    this.first = !continuing;
    this.free = !!continuing;
    this.history = [];
    this.lastPlayedBy = null;
    this.passes = this.turn = 0;
    this.round++;
    this.scoreOwners = players.map(player => player.type === "human" ? player.userId : null);
    this.scores?.begin(this.runtimeId, this.round, this.scoreOwners.filter((id): id is string => id !== null));
    this.scoreDeltas = undefined;
    this.scoreRetryAt = null;
    this.ready.clear();
    this.winner = null;
    this.rosterChanged = false;
    this.nextRoundAt = null;
    this.scheduleBot();
  }

  private scheduleBot(): void {
    this.cancelSearch();
    this.botAt = null;
    const player = this.players[this.current];
    if (this.roundOver || player.type !== "bot") return;
    this.botAt = Date.now() + 1_200;
    if (player.level !== "hard" && player.level !== "professional") return;
    const ctx = this.botContext(player.level);
    const simulation = player.level === "professional" ? professionalSearch(ctx) : search(ctx);
    if (!simulation) return;
    // Work during the existing thinking delay, yielding between small batches.
    const batch = () => {
      this.pending = undefined;
      const more = simulation.batch();
      this.suggestion = simulation.best();
      if (more) this.pending = setImmediate(batch);
    };
    this.pending = setImmediate(batch);
  }

  dispose(): void {
    this.scores?.cancel(this.runtimeId, this.round);
    this.cancelSearch();
  }

  private cancelSearch(): void {
    clearImmediate(this.pending);
    this.pending = undefined;
    this.suggestion = undefined;
  }

  private botContext(level: BotLevel): BotContext {
    return {
      hand: this.hands[this.current], lastPlayed: this.previous, isFirstTurn: this.first,
      level, actorSeat: this.current, turnOrder: this.counts(),
      passes: this.previous ? this.passes : 0, centerPile: this.history,
    };
  }

  onSeatChange(): void {
    this.rosterChanged = true;
    this.totals.clear();
    if (this.roundOver) {
      this.ready.clear();
    } else if (this.botAt === null) {
      this.scheduleBot();
    }
  }

  private get previous(): Card[] | null {
    return this.free ? null : this.history.at(-1)?.cards ?? null;
  }

  private counts(players = this.players) {
    return players.map(({ userId }, i) => ({ userId, count: this.hands[i].length }));
  }

  act(userId: string, payload: unknown): boolean {
    const request = readBigTwoRequest(payload);
    if (!request || request.roomId !== this.room.roomId ||
        request.runtimeId !== this.runtimeId || request.round !== this.round ||
        request.turn !== this.turn) return false;
    const member = this.room.getMember(userId);
    if (member?.role !== "SEATED_PLAYER" || this.room.isDisconnected(userId)) return false;
    if (this.scoreRetryAt !== null) return false;
    if (request.action === "next") {
      if (this.nextRoundAt === null) return false;
      this.ready.add(userId);
      if (this.room.seatedMembers.every(m => this.ready.has(m.memberId))) {
        this.nextRoundAt = Math.min(this.nextRoundAt, Date.now() + 5_000);
      }
      return true;
    }
    if (this.roundOver || member.seatNumber !== this.current + 1) return false;
    return this.move(request);
  }

  private move(move: BotMove): boolean {
    const player = this.players[this.current];
    if (move.action === "pass") {
      if (!this.previous) return false;
      this.free = ++this.passes === this.hands.length - 1;
    } else {
      const remaining = [...this.hands[this.current]];
      const cards: Card[] = [];
      for (const card of move.cards) {
        const index = remaining.findIndex(c => c.rank === card.rank && c.suit === card.suit);
        if (index < 0) return false;
        cards.push(...remaining.splice(index, 1));
      }
      if (!validatePlay(cards, this.previous, this.first).valid) return false;
      this.hands[this.current] = remaining;
      this.lastPlayedBy = player.displayName;
      this.history.push({ userId: player.userId, cards });
      this.passes = 0;
      this.first = this.free = false;
      if (!remaining.length) {
        this.winner = player;
        // Keep the public table stable even if a player leaves before settlement.
        this.winningPlay = { endsAt: Date.now() + 3_000, players: this.players };
        const pot = this.hands.reduce((sum, hand) => sum + hand.length, 0);
        this.results = this.winningPlay.players.map(({ userId, displayName }, index) => {
          const remaining = this.hands[index].length;
          const points = index === this.current ? pot : -remaining;
          const total = (this.totals.get(userId) ?? 0) + points;
          this.totals.set(userId, total);
          return { userId, displayName, remaining, points, total };
        });
        if (this.scores) {
          this.scoreDeltas = bigTwoPermanentDeltas(this.scoreOwners, this.winningPlay.players,
            this.hands.map(hand => hand.length), this.current);
          this.persistScore();
        }
      }
    }
    this.turn++;
    if (!this.winner) this.current = (this.current + 1) % this.hands.length;
    this.scheduleBot();
    return true;
  }

  private persistScore(): void {
    if (!this.scores || !this.scoreDeltas) return;
    try {
      this.scores.settle(this.runtimeId, this.round, this.scoreDeltas);
      this.scoreRetryAt = null;
      this.scoreDeltas = undefined;
    } catch {
      this.scoreRetryAt = Date.now() + 1_000;
    }
  }

  /** Called only by the application's deadline scheduler. */
  advance(): void {
    if (this.deadline === null || Date.now() < this.deadline) return;
    if (this.scoreRetryAt !== null) return this.persistScore();
    if (this.winningPlay) {
      this.winningPlay = undefined;
      this.turn++; // Reject delayed ready requests sent during the reveal.
      this.nextRoundAt = Date.now() + 15_000;
      return;
    }
    if (this.intermission) return this.startRound();
    const player = this.players[this.current];
    if (player.type !== "bot") return;
    const hand = this.hands[this.current];
    const move = this.suggestion ?? calcBotMove(this.botContext(
      player.level === "hard" || player.level === "professional" ? "normal" : player.level));
    if (!this.move(move)) {
      // A rejected strategy suggestion must never stall the table.
      const lead = this.first ? hand.find(c => c.rank === "3" && c.suit === "♦")! : hand[0];
      this.move(this.previous ? { action: "pass" } : { action: "play", cards: [lead] });
    }
  }

  snapshot(userId: string, sharing?: ReadonlySet<string>): BigTwoSnapshot {
    const players = this.winningPlay ? structuredClone(this.winningPlay.players) : this.players;
    const viewer = this.room.getMember(userId);
    const seat = viewer?.seatNumber;
    const sharedHands = viewer?.role === "SPECTATOR" && !this.roundOver &&
      !this.room.isDisconnected(userId) && sharing?.size
      ? players.flatMap((player, i) => player.type === "human" && sharing.has(player.userId)
        ? [{ userId: player.userId, cards: structuredClone(this.hands[i]) }] : [])
      : [];
    return {
      runtimeId: this.runtimeId, round: this.round, turn: this.turn,
      phase: this.winningPlay ? "WINNING_PLAY" : this.intermission ? "POST_ROUND" : "PLAYING",
      players, currentTurn: players[this.current].userId,
      playerCardCounts: this.counts(players), centerPile: structuredClone(this.history),
      lastPlayedBy: this.lastPlayedBy,
      passedUserIds: Array.from({ length: this.passes }, (_, i) =>
        players[(this.current + players.length - 1 - i) % players.length].userId),
      freeTurn: this.free, firstTurn: this.first,
      hand: seat && !this.roundOver ? structuredClone(this.hands[seat - 1]) : [],
      ...(sharedHands.length > 0 && { sharedHands }),
      winner: this.winner?.displayName ?? null,
      ...(this.intermission && this.results && { results: structuredClone(this.results) }),
      nextReady: [...this.ready], nextRoundAt: this.nextRoundAt,
    };
  }
}
