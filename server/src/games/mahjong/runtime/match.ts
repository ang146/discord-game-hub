import { passDealer, type Circles } from "../rules/match";
import { payout, type Outcome, type Payment } from "../rules/payout";
import { evaluateWin, type Score, type ScoringRules } from "../rules/scoring";
import { seats, type Seat } from "../rules/tiles";
import { MahjongHand, type PassedWinMode } from "./hand";

export type MatchSettings = {
  initialDealer: Seat;
  circles: Circles;
  scoring: ScoringRules;
  payment: Payment;
  flowers: false | { sevenBypassesMinimum: boolean };
  passedWin: PassedWinMode;
};

export class MahjongMatch {
  private readonly settings: MatchSettings;
  private readonly totals = seats.map(() => 0n);
  private readonly offers = new Map<Seat, Score>();
  private dealerOffset: Seat = 0;
  private completedCircles = 0;
  private current: MahjongHand | null = null;

  constructor(settings: MatchSettings) {
    if (!seats.includes(settings.initialDealer)) throw new RangeError("Starting dealer required");
    this.settings = structuredClone(settings);
  }

  private get dealer() {
    return seats[(this.settings.initialDealer + this.dealerOffset) % 4];
  }

  get progress() {
    const finished = this.completedCircles === this.settings.circles;
    return {
      dealer: finished ? null : this.dealer, roundWind: finished ? null : seats[this.completedCircles],
      completedCircles: this.completedCircles, finished, totals: [...this.totals],
    };
  }

  startHand(random: () => number, physicalOpening = false, botSeats: readonly Seat[] = []): MahjongHand {
    if (this.current || this.progress.finished) throw new Error("Cannot start another hand");
    const { scoring, flowers, passedWin } = this.settings;
    const roundWind = seats[this.completedCircles];
    this.offers.clear();
    this.current = new MahjongHand(this.dealer, random, (seat, concealed, melds, tile, _, context) => {
      const facts = { concealed, melds, tile, roundWind, ...context };
      const score = evaluateWin(facts, scoring);
      if (!score && scoring.minimum && !botSeats.includes(seat)) {
        const shape = evaluateWin(facts, { ...scoring, minimum: 0 });
        if (shape && shape.intrinsic < scoring.minimum) {
          return { actual: shape.intrinsic, required: scoring.minimum };
        }
      }
      // Keep scores by seat until claim priority establishes the actual winner.
      if (score) this.offers.set(seat, score);
      return !!score;
    }, flowers ? { ...flowers, minimum: scoring.minimum, cap: scoring.cap } : undefined, passedWin, physicalOpening);
    return this.current;
  }

  settle(hand: MahjongHand) {
    if (hand !== this.current) return null;
    const result = hand.result();
    if (!result) return null;
    let outcome: Outcome;
    if (result.kind === "exhausted") outcome = result;
    else {
      const score = (result.kind === "selfDraw" && result.flowerScore) || this.offers.get(result.winner);
      if (!score) throw new Error("Missing server score");
      outcome = result.kind === "selfDraw" ? { kind: result.kind, winner: result.winner, score }
        : { ...result, score };
    }

    const revealedHands = hand.settlementHands();
    if (!revealedHands) throw new Error("Missing terminal hand");
    const deltas = payout(outcome, this.settings.payment);
    for (const seat of seats) this.totals[seat] += deltas[seat];
    if (outcome.kind === "exhausted" || outcome.winner !== this.dealer) {
      const next = passDealer(this.dealerOffset, this.completedCircles, this.settings.circles);
      this.dealerOffset = next.dealer;
      this.completedCircles = next.completedCircles;
    }
    this.current = null;
    this.offers.clear();
    return { outcome, deltas, progress: this.progress, revealedHands };
  }
}
