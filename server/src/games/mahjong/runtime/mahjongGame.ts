import { MAHJONG_OPENING_MS } from "../../../../../shared/games/mahjong/opening";
import { botTurn, resolveChoice, type MahjongStrategy, type BotRules } from "../bot/strategy";
import { MAHJONG_GAME_ID, MAHJONG_FAN_HINT_MS, MAHJONG_CLAIM_WINDOW_MS, MAHJONG_COLLECTION_MS, MAHJONG_REVEAL_HOLD_MS, MAHJONG_FINAL_RANKING_MS, type MahjongSnapshot } from "../../../../../shared/games/mahjong/v2Mahjong";
import { randomUUID } from "node:crypto";
import type { GameRegistration, GameRoom } from "../../../platform/application";
import type { ScoreRounds } from "../../../platform/application/scoreService";
import type { GameRuntime } from "../../../platform/domain";
import { fanCaps, minimumFan } from "../rules/match";
import { seats, type Seat } from "../rules/tiles";
import type { MahjongHand } from "./hand";
import { MahjongMatch, type MatchSettings } from "./match";

function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
}

function valid(settings: unknown): settings is MatchSettings {
  if (!record(settings, ["initialDealer","circles","flowers","payment","passedWin","scoring"])) return false;
  const { initialDealer, circles, flowers, payment, passedWin, scoring } = settings;
  return seats.some(s => s === initialDealer) && [1,2,4].some(n => n === circles) &&
    (flowers === false || (record(flowers, ["sevenBypassesMinimum"]) && typeof flowers.sevenBypassesMinimum === "boolean")) &&
    (passedWin === "sameTile" || passedWin === "allDiscards") &&
    record(payment, ["ladder","discard"]) && (payment.ladder === "half" || payment.ladder === "full") &&
    (payment.discard === "half" || payment.discard === "full") &&
    record(scoring, ["minimum","cap","profile","pairs","smallWinds","fourConcealed","fullFlowerSet"]) &&
    minimumFan.some(n => n === scoring.minimum) && fanCaps.some(n => n === scoring.cap) &&
    (scoring.profile === "house" || scoring.profile === "research") &&
    (scoring.pairs === "distinctPairs" || scoring.pairs === "twoPairs") &&
    (scoring.smallWinds === "off" || scoring.smallWinds === "ordinary6" || scoring.smallWinds === "fixed10") &&
    typeof scoring.fourConcealed === "boolean" &&
    (scoring.fullFlowerSet === undefined || scoring.fullFlowerSet === 1 || scoring.fullFlowerSet === 2);
}

export const HOUSE_ROOM_DEFAULTS = {
  circles: 1, flowers: { sevenBypassesMinimum: true }, passedWin: "sameTile",
  scoring: { minimum: 0, cap: 13, profile: "house", pairs: "distinctPairs", smallWinds:"ordinary6", fourConcealed: true, fullFlowerSet: 2 },
  payment: { ladder: "half", discard: "full" },
} as const;

function validRoomSettings(value: unknown): boolean {
  if (!record(value, ["circles", "flowers", "passedWin", "scoring", "payment"])) return false;
  if (!valid({ ...value, initialDealer: 0 })) return false;
  const s = value as unknown as Omit<MatchSettings, "initialDealer">;
  return [8,13,18,"unlimited"].some(cap => s.scoring.cap === cap) &&
    s.passedWin === "sameTile" && s.scoring.profile === "house" &&
    s.scoring.pairs === "distinctPairs" && s.scoring.smallWinds === "ordinary6" &&
    s.scoring.fourConcealed === true && s.scoring.fullFlowerSet === 2 &&
    (s.flowers === false || s.flowers.sevenBypassesMinimum === true);
}

const gameId = MAHJONG_GAME_ID;
const BOT_MELD_CLAIM_EXTRA_MS = 500;
type Settlement = NonNullable<ReturnType<MahjongMatch["settle"]>>;
type View = ReturnType<MahjongGame["snapshot"]>;

// Internal fixture only. The caller supplies the clock interval and shuffle, never a Room client.
export function mahjongTestRegistration(random: () => number, intervalMs: number, bots?: { strategy: MahjongStrategy; delayMs: number }, legacyTestSettings = false, physicalOpening = false, scores?: ScoreRounds): GameRegistration<View> {
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0) throw new RangeError("Invalid hand interval");
  if (bots && (!Number.isSafeInteger(bots.delayMs) || bots.delayMs < 1 || bots.delayMs >= MAHJONG_CLAIM_WINDOW_MS)) throw new RangeError("Invalid bot delay");
  const minHumanPlayers = bots ? 1 : 4;
  return {
    definition: { gameId, displayName: "Hong Kong Mahjong", minHumanPlayers, maxPlayers: 4 },
    requiresConfiguration: legacyTestSettings,
    ...(!legacyTestSettings && { defaultConfiguration: HOUSE_ROOM_DEFAULTS }),
    configurationError: settings => (legacyTestSettings ? valid(settings) : validRoomSettings(settings)) ? undefined : "Invalid Mahjong settings",
    create(room) {
      const configuration = room.preGameConfiguration;
      const settings = legacyTestSettings ? configuration : {
        ...configuration, initialDealer: seats[Math.floor(random() * seats.length)],
      };
      if (!valid(settings) || room.seatedMembers.length < minHumanPlayers) throw new Error("Invalid Mahjong start");
      return new MahjongGame(room, settings, random, intervalMs, bots, physicalOpening, scores);
    },
  };
}

class MahjongGame implements GameRuntime {
  readonly gameId = gameId;
  readonly runtimeId = randomUUID();
  private readonly match: MahjongMatch;
  private hand: MahjongHand;
  private revision = 1;
  private drawHintUntil = 0;
  private handNumber = 1;
  private disposed = false;
  private settlement: Settlement | null = null;
  private collecting = false;
  private finalRanking = false;
  private readonly finalRankingSkips = new Set<Seat>();
  private nextAt: number | null = null;

  private readonly botSeats: Seat[];
  private readonly botRules: BotRules;
  private openingUntil: number | null = null;
  private botAt: number | null = null;
  private readonly scoreOwners: (string | null)[];
  private scoreRetryAt: number | null = null;

  constructor(private readonly room: GameRoom, settings: MatchSettings,
    private readonly random: () => number, private readonly intervalMs: number,
    private readonly bots?: { strategy: MahjongStrategy; delayMs: number }, private readonly physicalOpening = false, private readonly scores?: ScoreRounds) {
    this.scoreOwners = room.seats.map(seat => seat.memberId);
    this.beginScoreRound();
    this.botRules = {scoring:structuredClone(settings.scoring),flowersEnabled:!!settings.flowers};
    this.botSeats = seats.filter(seat => !room.seats[seat].memberId);
    this.match = new MahjongMatch(settings);
    this.hand = this.match.startHand(random, physicalOpening, this.botSeats);
    this.beginOpening();
  }

  // Room uses intermission to unlock seats. This internal fixture has a fixed roster.
  get intermission() { return false; }
  get shouldEnd() { return this.disposed || this.room.seatedMembers.length + this.botSeats.length !== 4; }
  get deadline() {
    if (this.shouldEnd) return null;
    if (this.scoreRetryAt !== null) return this.scoreRetryAt;
    if (this.openingUntil !== null) return this.openingUntil;
    if (this.botAt !== null) return Math.min(this.botAt, this.hand.deadline ?? Infinity);
    return this.nextAt ?? this.hand.deadline;
  }

  onSeatChange() {
    if (this.shouldEnd) this.dispose();
  }

  dispose() {
    this.scores?.cancel(this.runtimeId, this.handNumber);
    this.disposed = true;
    this.openingUntil = null;
    this.nextAt = null;
    this.botAt = null;
  }

  private beginScoreRound() {
    this.scores?.begin(this.runtimeId, this.handNumber, this.scoreOwners.filter((id): id is string => id !== null));
  }

  private persistScore() {
    if (!this.scores || !this.settlement) return;
    const deltas = new Map<string, bigint>();
    this.scoreOwners.forEach((owner, index) => {
      // One raw Mahjong point = one shared point (100 stored hundredths).
      if (owner !== null) deltas.set(owner, this.settlement!.deltas[index] * 100n);
    });
    try {
      this.scores.settle(this.runtimeId, this.handNumber, deltas);
      this.scoreRetryAt = null;
    } catch {
      this.scoreRetryAt = Date.now() + 1_000;
    }
  }

  private beginOpening() {
    if (this.physicalOpening) this.openingUntil = Date.now() + MAHJONG_OPENING_MS;
    else this.checkResult();
  }

  private checkResult() {
    // Set once per transition. Sync and reconnect must never restart the visual hint.
    this.drawHintUntil = Date.now() + MAHJONG_FAN_HINT_MS;
    this.settlement = this.match.settle(this.hand);
    this.botAt = null;
    if (this.settlement) {
      this.persistScore();
      this.nextAt = Date.now() + this.intervalMs + (this.physicalOpening ? MAHJONG_REVEAL_HOLD_MS : 0);
    }
    else if (this.bots) {
      const now = Date.now();
      const offers = this.botSeats.flatMap(seat => this.hand.legalActions(seat, now));
      if (offers.length) {
        // Give the latest discard time to be seen before a bot claims a meld.
        // Draws, discards, and win-only windows keep their original pacing.
        const hasMeldClaim = offers.some(a => a.kind === "chow" || a.kind === "pung" || a.kind === "kong");
        const extra = hasMeldClaim ? BOT_MELD_CLAIM_EXTRA_MS : 0;
        this.botAt = Math.min(now + this.bots.delayMs + extra, (this.hand.deadline ?? Infinity) - 1);
      }
    }
  }

  advance() {
    const deadline = this.deadline;
    if (deadline === null || Date.now() < deadline) return;
    if (this.scoreRetryAt !== null) return this.persistScore();
    if (this.openingUntil !== null) {
      this.openingUntil = null;
      this.revision++;
      this.checkResult();
      return;
    }
    if (this.botAt !== null && (this.hand.deadline === null || Date.now() < this.hand.deadline)) {
      this.runBots();
      return;
    }
    if (this.match.progress.finished) {
      if (this.finalRanking) return this.dispose();
      // Keep the last hand's settlement visible for its normal interval first.
      this.finalRanking = true;
      this.nextAt = Date.now() + MAHJONG_FINAL_RANKING_MS;
      this.revision++;
      return;
    }
    if (this.nextAt !== null) {
      if (!this.collecting && this.physicalOpening) {
        this.collecting = true;
        this.nextAt = Date.now() + MAHJONG_COLLECTION_MS;
        this.revision++;
        return;
      }
      this.collecting = false;
      this.settlement = null;
      this.nextAt = null;
      this.hand = this.match.startHand(this.random, this.physicalOpening, this.botSeats);
      this.handNumber++;
      this.beginScoreRound();
      this.revision++;
      this.beginOpening();
      return;
    } else this.hand.advance(Date.now());
    this.revision++;
    this.checkResult();
  }

  private runBots() {
    this.botAt = null;
    const {dealer, roundWind} = this.match.progress;
    if (!this.bots || dealer === null || roundWind === null) return;
    const { runtimeId, handNumber, revision } = this;
    // All bots in a shared claim window respond at the same wake-up.
    for (const seat of this.botSeats) {
      const turn = botTurn(this.hand, {runtimeId,handNumber,revision,seat}, Date.now(), roundWind, dealer, this.botRules);
      if (!turn.actions.length) continue;
      let action;
      try {
        action = resolveChoice(turn, this.bots.strategy(structuredClone(turn)));
      } catch {
        console.error("Mahjong strategy failed (details omitted to protect player data)");
        this.dispose();
        return;
      }
      if (this.hand.deadline !== null && Date.now() >= this.hand.deadline) return;
      if (!action || !this.submit(seat,action)) {
        // Fail closed on an invalid adapter response, never substitute another move.
        this.dispose();
        return;
      }
      if (revision !== this.revision) return;
    }
  }

  private seat(userId: string) {
    const number = this.room.getMember(userId)?.seatNumber;
    return number ? seats[number-1] : null;
  }

  snapshot(viewerId: string, sharing?: ReadonlySet<string>): MahjongSnapshot {
    if (this.shouldEnd) throw new Error("Inactive Mahjong runtime");
    const { totals, ...progress } = this.match.progress;
    const result = this.settlement;
    const win = result?.outcome;
    const seat = this.seat(viewerId);
    const now = Date.now();
    const sharedHands: MahjongSnapshot["sharedHands"] = [];
    const opening = this.openingUntil !== null;
    if (!opening && !result && sharing?.size && this.room.getMember(viewerId)?.role === "SPECTATOR") {
      for (const { memberId, seatNumber } of this.room.seats) {
        if (!memberId || !sharing.has(memberId)) continue;
        const seat = seats[seatNumber-1];
        sharedHands.push({ seat, tiles: this.hand.view(seat, Date.now()).concealed });
      }
    }
    const wall = this.hand.wallView();
    const hand = this.hand.view(opening ? null : seat, now);
    const actor = !opening && !result && !this.room.isDisconnected(viewerId) ? seat : null;
    const fanHint = actor === null ? undefined : this.hand.fanHint(actor, now, this.drawHintUntil);
    // The hint's pass is private to its own authenticated viewer, never a bot offer.
    const actions = actor === null ? [] : this.hand.legalActions(actor, now);
    if (fanHint?.kind === "win" && !actions.some(action => action.kind === "pass")) actions.push({ kind: "pass" });
    // A shorter private wait must look like any other pending claim to bystanders.
    if (!hand.options.length && fanHint?.kind !== "win") hand.deadline = null;
    // The internal flower score also carries a decomposition. Keep the public hand numeric.
    const flowerScore = result && hand.flowerScore
      ? { intrinsic: hand.flowerScore.intrinsic, payable: hand.flowerScore.payable } : null;
    // Public terminal reveal is intentionally separate from private live-hand projections.
    return {
      runtimeId: this.runtimeId, revision: this.revision, handNumber: this.handNumber,
      botSeats: [...this.botSeats], sharedHands,
      ...(wall && {wall:{...wall,front:opening ? 0 : wall.front,back:opening ? 0 : wall.back,replacementSeats:opening ? [] : wall.replacementSeats,readyAt:this.openingUntil}}),
      ...(fanHint && { fanHint }),
      ...(actor !== null && hand.deadline !== null && { actionWindowMs: this.hand.claimDurationMs }),
      actions,
      hand: opening ? {...hand,phase:"draw",seat:null,counts:[0,0,0,0],flowers:[[],[],[],[]],remaining:wall!.total,flowerScore:null} : {...hand, flowerScore}, nextAt: this.nextAt,
      ...(this.collecting && this.nextAt !== null && {collectingUntil:this.nextAt}),
      ...(this.finalRanking && this.nextAt !== null && {
        finalRankingUntil:this.nextAt,
        ...(seat !== null && !this.botSeats.includes(seat) && {
          finalRankingCanSkip: !this.room.isDisconnected(viewerId) && now < this.nextAt && !this.finalRankingSkips.has(seat),
        }),
      }),
      progress: { ...progress, totals: totals.map(String) },
      result: result && win ? {
        kind: win.kind, deltas: result.deltas.map(String),
        winner: win.kind === "exhausted" ? null : win.winner,
        from: "from" in win ? win.from : null,
        fan: win.kind === "exhausted" ? null : win.score.payable,
        intrinsic: win.kind === "exhausted" ? null : win.score.intrinsic,
        awards: win.kind === "exhausted" ? [] : win.score.awards.map(({ name, fan }) => ({ name, fan })),
        revealedHands: structuredClone(result.revealedHands),
      } : null,
    };
  }

  act(userId: string, request: unknown): boolean {
    const seat = this.seat(userId);
    if (this.shouldEnd || this.scoreRetryAt !== null || this.openingUntil !== null || seat === null || this.room.isDisconnected(userId) ||
        !record(request, ["runtimeId","handNumber","revision","action"]) ||
        request.runtimeId !== this.runtimeId || request.handNumber !== this.handNumber ||
        request.revision !== this.revision) return false;
    if (this.finalRanking) {
      if (!record(request.action, ["kind"]) || request.action.kind !== "skipFinalRanking" ||
          this.nextAt === null || Date.now() >= this.nextAt || this.botSeats.includes(seat) ||
          this.finalRankingSkips.has(seat)) return false;
      this.finalRankingSkips.add(seat);
      // Like concurrent claims, keep the revision stable so other voters' requests remain valid.
      if (seats.every(s => this.botSeats.includes(s) || this.finalRankingSkips.has(s))) this.dispose();
      return true;
    }
    if (this.settlement) return false;
    return this.submit(seat, request.action);
  }

  private submit(seat: Seat, action: unknown) {
    const before = this.hand.deadline;
    if (!this.apply(seat, action)) return false;
    // Keep the revision stable for other simultaneous replies and hide partial responses.
    if (before === null || this.hand.deadline !== before) {
      this.revision++;
      this.checkResult();
    }
    return true;
  }

  private apply(seat: Seat, action: unknown) {
    if (!record(action, ["kind","tile","first","kongType"])) return false;
    const now = Date.now();
    const { kind, tile, first, kongType } = action;
    if (kongType !== undefined && (kind !== "declareKong" || (kongType !== "concealed" && kongType !== "added"))) return false;
    if (kind === "discard" || kind === "declareKong") {
      if (typeof tile !== "number" || !Number.isInteger(tile) || first !== undefined) return false;
      return kind === "discard" ? this.hand.discard(seat,tile,now) : this.hand.declareKong(seat,tile,now);
    }
    if (tile !== undefined) return false;
    if (kind === "chow") return typeof first === "number" && this.hand.respond(seat,{ kind,first },now);
    if (first !== undefined) return false;
    switch (kind) {
      case "draw": return this.hand.draw(seat);
      case "selfDraw": return this.hand.selfDrawWin(seat);
      case "takeSeven": case "replaceSeven": return this.hand.decideSeven(seat,kind === "takeSeven");
      case "win": case "pass": case "pung": case "kong": return this.hand.respond(seat,{ kind },now);
      default: return false;
    }
  }
}
