import { randomUUID } from "node:crypto";
import {
  BLACKJACK_GAME_ID, defaultBlackjackDeckCount, isBlackjackDeckCount, blackjackSeats, blackjackDealMs, blackjackDealerCheckMs, blackjackDealerStepMs, blackjackSettlementMs, blackjackCollectMs,
  type BlackjackSeat, type BlackjackCard, type BlackjackGameSnapshot, type BlackjackPhase,
} from "../../../../../shared/games/blackjack/types";
import type { GameRegistration, GameRoom } from "../../../platform/application";
import type { GameDefinition, GameRuntime } from "../../../platform/domain";
import { BlackjackEngine } from "../rules/engine";
import { readBlackjackRequest } from "./blackjackRequest";

// The platform's score service implements this narrow structural contract.
// The engine does not need persistence and keeps rules independently testable.
export interface BlackjackScoreRounds {
  begin(runtimeId: string, round: number, accountIds: readonly string[]): void;
  settle(runtimeId: string, round: number, deltas: ReadonlyMap<string, bigint>): boolean;
  cancel(runtimeId: string, round: number): void;
}

export type BlackjackRegistrationOptions = {
  scoreRounds?: BlackjackScoreRounds;
  /** Trusted server/test injection; never a Room configuration or client payload. */
  shoeFactory?: () => BlackjackCard[];
};

export const BLACKJACK_GAME_DEFINITION: GameDefinition = Object.freeze({
  gameId: BLACKJACK_GAME_ID,
  displayName: "Blackjack",
  minHumanPlayers: 1,
  maxPlayers: 6,
  allowMultipleSeats: true,
});

export function blackjackRegistration(options: BlackjackRegistrationOptions = {}): GameRegistration<BlackjackGameSnapshot> {
  return {
    definition: BLACKJACK_GAME_DEFINITION,
    defaultConfiguration: { deckCount: defaultBlackjackDeckCount, sideBets:true, insurance:true },
    configurationError: configuration => Object.keys(configuration).some(key => key !== "deckCount" && key !== "sideBets" && key !== "insurance") ||
      ("sideBets" in configuration && typeof configuration.sideBets !== "boolean") ||
      ("insurance" in configuration && typeof configuration.insurance !== "boolean") ||
      ("deckCount" in configuration && !isBlackjackDeckCount(configuration.deckCount)) ? "Invalid Blackjack settings" : undefined,
    create: room => new BlackjackGame(room, options),
  };
}

const scoreRetryMs = 1_000;

export class BlackjackGame implements GameRuntime<BlackjackGameSnapshot> {
  readonly gameId = BLACKJACK_GAME_ID;
  readonly runtimeId = randomUUID();
  private readonly engine: BlackjackEngine;
  private readonly sessionScores = new Map<string, bigint>();
  private readonly knownSeats = new Map<BlackjackSeat, string>();
  private pendingDepartures: { seat: BlackjackSeat; userId: string }[] = [];
  private nextAt: number | null = null;
  private nextPhase: BlackjackPhase | null = null;
  private roundStarted = false;
  private roundCommitted = false;
  private scoreBlocked = false;
  private disposed = false;

  constructor(private readonly room: GameRoom, private readonly options: BlackjackRegistrationOptions = {}) {
    const selectedDeckCount = room.preGameConfiguration.deckCount;
    this.engine = new BlackjackEngine({ gameId: this.runtimeId, shoeFactory: options.shoeFactory,
      deckCount: isBlackjackDeckCount(selectedDeckCount) ? selectedDeckCount : defaultBlackjackDeckCount, sideBetsEnabled:room.preGameConfiguration.sideBets !== false,
      insuranceEnabled:room.preGameConfiguration.insurance !== false });
    for (const [seat, userId] of this.seatRoster()) this.knownSeats.set(seat, userId);
  }

  // Do not change the intermission semantics of existing games. Blackjack
  // exposes a separate dynamic-seat capability only during live betting.
  get intermission() { return false; }
  canChangeSeats() { return !this.disposed && this.engine.canChangeSeats(); }

  get shouldEnd() {
    return this.disposed || (this.room.seatedMembers.length === 0 && this.engine.snapshot().phase === "betting");
  }

  get retainWhileEmpty() {
    const phase = this.engine.snapshot().phase;
    // An empty Room can disappear from the Lobby immediately, but an accepted
    // locked round remains live until its result is submitted durably.
    return !this.disposed && phase !== "betting" && !this.roundCommitted;
  }

  get deadline() {
    return this.disposed ? null : this.nextAt ?? this.engine.nextDeadline;
  }

  private seatRoster() {
    const roster = new Map<BlackjackSeat, string>();
    for (const { seatNumber, memberId } of this.room.seats) {
      const seat = blackjackSeats[seatNumber - 1];
      if (seat !== undefined && memberId !== null) roster.set(seat, memberId);
    }
    return roster;
  }

  private seatsOf(userId: string): BlackjackSeat[] {
    return Array.from(this.seatRoster(), ([seat, occupant]) => occupant === userId ? seat : null)
      .filter((seat): seat is BlackjackSeat => seat !== null);
  }

  private schedule(phase: BlackjackPhase, delay: number) {
    if (this.nextAt === null || this.nextPhase !== phase) {
      this.nextAt = Date.now() + delay;
      this.nextPhase = phase;
    }
  }

  private clearSchedule() {
    this.nextAt = null;
    this.nextPhase = null;
  }

  /**
   * Retry durable failures without silently discarding an accepted outcome,
   * without re-dealing and without accepting any new round while blocked.
   * Idempotent replay (settle returning false) is already durable success.
   */
  private refresh() {
    let view = this.engine.snapshot();
    if (view.phase !== "betting" && !this.roundStarted) {
      try {
        this.options.scoreRounds?.begin(this.runtimeId, view.roundNumber, [...new Set(view.players.map(player => player.userId))]);
        this.roundStarted = true;
        if (this.scoreBlocked) this.clearSchedule();
        this.scoreBlocked = false;
      } catch {
        this.scoreBlocked = true;
        this.schedule(view.phase, scoreRetryMs);
        return;
      }
    }

    // If locking was detected during a seat release, begin must be successful
    // before the last departure is allowed to complete the dealer and settle.
    for (const { seat, userId } of this.pendingDepartures) this.engine.depart(seat, userId);
    this.pendingDepartures = [];
    view = this.engine.snapshot();

    switch (view.phase) {
      case "betting":
      case "insurance":
        this.clearSchedule();
        return;
      case "playerTurns":
        if (view.activeTurn) this.clearSchedule();
        else this.schedule(view.phase, blackjackDealMs);
        return;
      case "dealing":
        this.schedule(view.phase, blackjackDealMs);
        return;
      case "dealerCheck":
        this.schedule(view.phase, blackjackDealerCheckMs);
        return;
      case "collecting":
        this.schedule(view.phase, blackjackCollectMs);
        return;
      case "dealerTurn":
        this.schedule(view.phase, blackjackDealerStepMs);
        return;
      case "settlement":
        if (!this.roundCommitted) {
          try {
            if (!view.settlement) throw new Error("Missing Blackjack settlement");
            const deltas = new Map<string, bigint>();
            for (const entry of view.settlement.entries) {
              deltas.set(entry.userId, (deltas.get(entry.userId) ?? 0n) + BigInt(entry.netPoints));
            }
            this.options.scoreRounds?.settle(this.runtimeId, view.roundNumber, deltas);
            // The service may already have committed via its own retry timer.
            // roundCommitted gates the local credit in either case.
            for (const [id, delta] of deltas) {
              this.sessionScores.set(id, (this.sessionScores.get(id) ?? 0n) + delta);
            }
            this.roundCommitted = true;
            if (this.scoreBlocked) this.clearSchedule();
            this.scoreBlocked = false;
          } catch {
            this.scoreBlocked = true;
            this.schedule(view.phase, scoreRetryMs);
            return;
          }
        }
        this.schedule(view.phase, blackjackSettlementMs);
    }
  }

  advance(): void {
    const deadline = this.deadline;
    if (this.disposed || deadline === null || Date.now() < deadline) return;
    const view = this.engine.snapshot();
    this.clearSchedule();
    switch (view.phase) {
      case "betting":
      case "insurance":
        this.engine.tick();
        break;
      case "playerTurns":
        if (view.activeTurn) this.engine.tick();
        else this.engine.stepPlayer();
        break;
      case "dealing":
        if (this.roundStarted) this.engine.deal();
        break;
      case "dealerCheck":
        this.engine.checkDealer();
        break;
      case "dealerTurn":
        this.engine.stepDealer();
        break;
      case "settlement":
        if (this.roundCommitted) this.engine.collect();
        break;
      case "collecting":
        if (this.roundCommitted) {
          this.engine.nextRound();
          this.roundStarted = false;
          this.roundCommitted = false;
          this.scoreBlocked = false;
        }
        break;
    }
    this.refresh();
  }

  act(userId: string, payload: unknown): boolean {
    const request = readBlackjackRequest(payload);
    const ownedSeats = this.seatsOf(userId);
    if (this.disposed || !request || request.roomId !== this.room.roomId ||
        request.runtimeId !== this.runtimeId || request.roundId !== this.engine.roundId ||
        ownedSeats.length === 0 || this.room.isDisconnected(userId)) return false;
    // An omitted seat is backwards compatible only for a single-seat owner.
    const seat = request.seat ?? (ownedSeats.length === 1 ? ownedSeats[0] : null);
    if (seat === null || !ownedSeats.includes(seat)) return false;
    const before = this.engine.snapshot();
    const accepted = request.kind === "bet"
      ? this.engine.bet(seat, userId, request.action)
      : request.kind === "insurance"
        ? this.engine.insure(seat, userId, request.action)
        : this.engine.act(seat, userId, request.turnId, request.action);
    const after = this.engine.snapshot();
    // A late request may itself close betting or expire a turn. Refresh that
    // transition even though it is rejected, but do not let repeated invalid
    // input bypass the score retry interval.
    if (accepted || before.phase !== after.phase || before.activeTurn?.turnId !== after.activeTurn?.turnId) {
      this.refresh();
    }
    return accepted;
  }

  onSeatChange(): void {
    if (this.disposed) return;
    const next = this.seatRoster();
    for (const [seat, userId] of this.knownSeats) {
      if (next.get(seat) !== userId) this.pendingDepartures.push({ seat, userId });
    }
    this.knownSeats.clear();
    for (const [seat, userId] of next) this.knownSeats.set(seat, userId);
    // At the closure instant, departure is not allowed to cancel a wager.
    this.engine.tick();
    this.refresh();
  }

  dispose(): void {
    if (this.disposed) return;
    // Graceful shutdown is equivalent to everyone leaving. Never cancel a
    // locked wager merely because the Room/application is being disposed.
    this.engine.tick();
    const view = this.engine.snapshot();
    if (view.phase !== "betting" && view.phase !== "settlement") {
      for (const player of view.players) this.pendingDepartures.push({ seat: player.seat, userId: player.userId });
    }
    this.refresh();
    this.disposed = true;
    this.clearSchedule();
  }

  snapshot(viewerId: string): BlackjackGameSnapshot {
    const view = this.engine.snapshot();
    const mySeats = this.seatsOf(viewerId);
    const mySeat = mySeats[0] ?? null;
    const connected = mySeats.length > 0 && !this.room.isDisconnected(viewerId);
    const canChangeSeats = this.canChangeSeats();
    const turn = view.activeTurn;
    const participants = new Set(this.knownSeats.values());
    for (const player of view.players) participants.add(player.userId);
    for (const id of this.sessionScores.keys()) {
      if (this.room.getMember(id)) participants.add(id);
    }
    return {
      ...view, gameId: this.gameId, runtimeId: this.runtimeId,
      sessionScores: Object.fromEntries(Array.from(participants, id =>
        [id, (this.sessionScores.get(id) ?? 0n).toString()])),
      serverTime: Date.now(), nextAt: this.nextAt,
      canChangeSeats, canBet: connected && canChangeSeats, mySeat, mySeats,
      rebetAmounts: Object.fromEntries(mySeats.map(seat => [seat, connected ? this.engine.rebetAmount(seat, viewerId) : 0])),
      rebetSideBets: Object.fromEntries(mySeats.flatMap(seat=>{const sides=connected?this.engine.rebetSideBets(seat,viewerId):undefined;return sides?[[seat,sides]]:[];})),
      rebetAmount: connected && mySeat !== null ? this.engine.rebetAmount(mySeat, viewerId) : 0,
      activeTurn: turn ? { ...turn, actions: connected && turn.userId === viewerId && mySeats.includes(turn.seat) ? turn.actions : [] } : null,
      settlement: this.roundCommitted ? view.settlement : null,
      settlementPending: this.scoreBlocked,
    };
  }
}
