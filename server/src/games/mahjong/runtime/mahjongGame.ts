import { MAHJONG_GAME_ID, type MahjongSnapshot } from "../../../../../shared/games/mahjong/v2Mahjong";
import { randomUUID } from "node:crypto";
import type { GameRegistration, GameRoom } from "../../../platform/application";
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

const gameId = MAHJONG_GAME_ID;
type Settlement = NonNullable<ReturnType<MahjongMatch["settle"]>>;
type View = ReturnType<MahjongGame["snapshot"]>;

// Internal fixture only. The caller supplies the clock interval and shuffle, never a Room client.
export function mahjongTestRegistration(random: () => number, intervalMs: number): GameRegistration<View> {
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0) throw new RangeError("Invalid hand interval");
  return {
    definition: { gameId, displayName: "Hong Kong Mahjong", minHumanPlayers: 4, maxPlayers: 4 },
    requiresConfiguration: true,
    configurationError: settings => valid(settings) ? undefined : "Invalid Mahjong settings",
    create(room) {
      const settings = room.preGameConfiguration;
      if (!valid(settings) || room.seatedMembers.length !== 4) throw new Error("Invalid Mahjong start");
      return new MahjongGame(room, settings, random, intervalMs);
    },
  };
}

class MahjongGame implements GameRuntime {
  readonly gameId = gameId;
  readonly runtimeId = randomUUID();
  private readonly match: MahjongMatch;
  private hand: MahjongHand;
  private revision = 1;
  private handNumber = 1;
  private disposed = false;
  private settlement: Settlement | null = null;
  private nextAt: number | null = null;

  constructor(private readonly room: GameRoom, settings: MatchSettings,
    private readonly random: () => number, private readonly intervalMs: number) {
    this.match = new MahjongMatch(settings);
    this.hand = this.match.startHand(random);
    this.checkResult();
  }

  // Room uses intermission to unlock seats. This four-human fixture has a fixed roster.
  get intermission() { return false; }
  get shouldEnd() { return this.disposed || this.room.seatedMembers.length !== 4; }
  get deadline() {
    if (this.shouldEnd) return null;
    return this.nextAt ?? this.hand.deadline;
  }

  onSeatChange() {
    if (this.shouldEnd) this.dispose();
  }

  dispose() {
    this.disposed = true;
    this.nextAt = null;
  }

  private checkResult() {
    this.settlement = this.match.settle(this.hand);
    if (this.settlement) this.nextAt = Date.now() + this.intervalMs;
  }

  advance() {
    const deadline = this.deadline;
    if (deadline === null || Date.now() < deadline) return;
    if (this.match.progress.finished) return this.dispose();
    if (this.nextAt !== null) {
      this.nextAt = null;
      this.hand = this.match.startHand(this.random);
      this.handNumber++;
    } else this.hand.advance(Date.now());
    this.revision++;
    this.checkResult();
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
    if (!result && sharing?.size && this.room.getMember(viewerId)?.role === "SPECTATOR") {
      for (const { memberId, seatNumber } of this.room.seats) {
        if (!memberId || !sharing.has(memberId)) continue;
        const seat = seats[seatNumber-1];
        sharedHands.push({ seat, tiles: this.hand.view(seat, Date.now()).concealed });
      }
    }
    // Do not project the decomposition, which includes the winning player's concealed sets.
    return {
      runtimeId: this.runtimeId, revision: this.revision, handNumber: this.handNumber,
      sharedHands,
      actions: seat === null || this.room.isDisconnected(viewerId) ? [] : this.hand.legalActions(seat, now),
      hand: this.hand.view(seat, now), nextAt: this.nextAt,
      progress: { ...progress, totals: totals.map(String) },
      result: result && win ? {
        kind: win.kind, deltas: result.deltas.map(String),
        winner: win.kind === "exhausted" ? null : win.winner,
        from: "from" in win ? win.from : null,
        fan: win.kind === "exhausted" ? null : win.score.payable,
      } : null,
    };
  }

  act(userId: string, request: unknown): boolean {
    const seat = this.seat(userId);
    if (this.shouldEnd || this.settlement || seat === null || this.room.isDisconnected(userId) ||
        !record(request, ["runtimeId","handNumber","revision","action"]) ||
        request.runtimeId !== this.runtimeId || request.handNumber !== this.handNumber ||
        request.revision !== this.revision) return false;
    const before = this.deadline;
    if (!this.apply(seat, request.action)) return false;
    // Keep the revision stable for other simultaneous replies and hide partial responses.
    if (before === null || this.deadline !== before) {
      this.revision++;
      this.checkResult();
    }
    return true;
  }

  private apply(seat: Seat, action: unknown) {
    if (!record(action, ["kind","tile","first"])) return false;
    const now = Date.now();
    const { kind, tile, first } = action;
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
