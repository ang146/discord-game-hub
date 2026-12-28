import { MAHJONG_CLAIM_WINDOW_MS, MAHJONG_FAN_HINT_MS } from "../../../../../shared/games/mahjong/v2Mahjong";
import { canStartSequence, nextSeat, tileCounts, type Seat, type Tile } from "./tiles";

export type Claim =
  | { kind: "chow"; first: Tile }
  | { kind: "pung" | "kong" | "win" };

export type Claimant = {
  concealed: readonly Tile[];
  // Final authorization by the server's scorer, including minimum fan and 過水.
  canWin: boolean;
};

export function discardOptions(
  discarder: Seat, claimant: Seat, discard: Tile, hand: Claimant, replacementAvailable: boolean,
): Claim[] {
  if (claimant === discarder) return [];
  const counts = tileCounts([...hand.concealed, discard]);
  const options: Claim[] = [];
  if (hand.canWin) options.push({ kind: "win" });
  if (counts[discard] === 4 && replacementAvailable) options.push({ kind: "kong" });
  if (counts[discard] >= 3) options.push({ kind: "pung" });
  if (claimant === nextSeat(discarder)) {
    for (let first = Math.max(discard - 2, 0); first <= discard; first++) {
      if (canStartSequence(first) && counts[first] && counts[first + 1] && counts[first + 2]) {
        options.push({ kind: "chow", first });
      }
    }
  }
  return options;
}

type Response = Claim | { kind: "pass" };

// One instance per discard. The runtime supplies the authenticated seat and clock.
// Each seat only sees its own options. No response is published before resolution.
export class ClaimWindow {
  readonly deadline: number;
  private readonly offers = new Map<Seat, Claim[]>();
  private readonly replies = new Map<Seat, Response>();
  private readonly hintSeats = new Set<Seat>();

  private constructor(now: number, readonly duration = MAHJONG_CLAIM_WINDOW_MS) {
    this.deadline = now + duration;
  }

  // A hint can be dismissed but is never a real claim or a declined win.
  static hintOnly(now: number) {
    return new ClaimWindow(now, MAHJONG_FAN_HINT_MS);
  }

  includeHints(seats: Iterable<Seat>) {
    for (const seat of seats) this.hintSeats.add(seat);
  }

  private isOpen(now: number) {
    return Number.isFinite(now) && now >= this.deadline - this.duration && now < this.deadline;
  }

  hasReplied(seat: Seat) {
    return this.replies.has(seat);
  }

  static open(
    discarder: Seat, discard: Tile, hands: Readonly<Record<Seat, Claimant>>,
    replacementAvailable: boolean, now: number, rules: { winOnly?: boolean; allowCall?: (seat: Seat, claim: Claim) => boolean } = {},
  ): ClaimWindow | null {
    const window = new ClaimWindow(now);
    let seat = nextSeat(discarder);
    while (seat !== discarder) {
      const options = discardOptions(discarder, seat, discard, hands[seat], replacementAvailable)
        .filter(option => (!rules.winOnly || option.kind === "win") && (rules.allowCall?.(seat, option) ?? true));
      if (options.length) window.offers.set(seat, options);
      seat = nextSeat(seat);
    }
    return window.offers.size ? window : null;
  }

  static robKong(actor: Seat, eligible: (seat: Seat) => boolean, now: number): ClaimWindow | null {
    const window = new ClaimWindow(now);
    for (let seat = nextSeat(actor); seat !== actor; seat = nextSeat(seat)) {
      if (eligible(seat)) window.offers.set(seat, [{ kind: "win" }]);
    }
    return window.offers.size ? window : null;
  }

  options(seat: Seat, now: number): Claim[] {
    if (!this.isOpen(now) || this.replies.has(seat)) return [];
    return (this.offers.get(seat) ?? []).map(option => ({ ...option }));
  }

  respond(seat: Seat, response: Response, now: number): boolean {
    const options = this.options(seat, now);
    if (!options.length) {
      if (response.kind !== "pass" || !this.isOpen(now) || !this.hintSeats.has(seat) || this.replies.has(seat))
        return false;
      this.replies.set(seat, { kind: "pass" });
      return true;
    }
    const choice = response.kind === "pass" ? response : options.find(option =>
      option.kind === response.kind && (option.kind !== "chow" ||
        (response.kind === "chow" && option.first === response.first)));
    if (!choice) return false;
    this.replies.set(seat, { ...choice });
    return true;
  }

  // Called only after resolution. Missing replies at that point are timeouts.
  declinedWins(): Seat[] {
    const declined: Seat[] = [];
    for (const [seat, offers] of this.offers) {
      if (offers.some(option => option.kind === "win") && this.replies.get(seat)?.kind !== "win") {
        declined.push(seat);
      }
    }
    return declined;
  }

  // undefined = still waiting, null = continue drawing. Default 截糊 is clockwise from the discard.
  result(now: number): { seat: Seat; claim: Claim } | null | undefined {
    if (!Number.isFinite(now)) return undefined;
    // Real offers determine a regular window; hint replies cannot shorten another
    // seat's legal response time. With only hints, all may dismiss early.
    const responders = this.offers.size ? [...this.offers.keys()] : [...this.hintSeats];
    if (now < this.deadline && (!responders.length || responders.some(seat => !this.replies.has(seat)))) return undefined;
    const priorities: readonly (readonly Claim["kind"][])[] = [["win"], ["pung", "kong"], ["chow"]];
    for (const tier of priorities) {
      for (const seat of this.offers.keys()) {
        const claim = this.replies.get(seat);
        if (claim && claim.kind !== "pass" && tier.includes(claim.kind)) return { seat, claim: { ...claim } };
      }
    }
    return null;
  }
}
