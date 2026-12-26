import { ClaimWindow, type Claim, type Claimant } from "../rules/claims";
import { nextSeat, seats, Wall, type Seat, type Tile } from "../rules/tiles";

type Meld = { kind: "chow" | "pung" | "kong"; from: Seat; tiles: Tile[] };
type HandState =
  | { phase: "draw"; seat: Seat }
  | { phase: "discard"; seat: Seat; drawn: boolean }
  | { phase: "claims"; from: Seat; tile: Tile; window: ClaimWindow }
  | { phase: "win"; seat: Seat; from: Seat; tile: Tile }
  | { phase: "exhausted" };

export type WinCheck = (seat: Seat, concealed: readonly Tile[], melds: readonly Meld[], tile: Tile, from: Seat) => boolean;

// Internal no-flower hand kernel. The caller supplies the server clock, score eligibility
// and authenticated seat. No Room registration until scoring and flower handling are complete.
export class MahjongHand {
  private readonly wall: Wall;
  private readonly hands = seats.map(() => [] as Tile[]);
  private readonly melds = seats.map(() => [] as Meld[]);
  private readonly river: { seat: Seat; tile: Tile }[] = [];
  private state: HandState;
  private readonly canWin: WinCheck;

  constructor(dealer: Seat, random: () => number, canWin: WinCheck) {
    this.wall = new Wall(false, random);
    this.canWin = canWin;
    for (let i = 0; i < 13; i++) {
      let seat = dealer;
      for (let j = 0; j < seats.length; j++) {
        this.hands[seat].push(this.wall.draw()!);
        seat = nextSeat(seat);
      }
    }
    this.state = { phase: "draw", seat: dealer };
  }

  view(viewer: Seat | null, now: number) {
    const state = this.state;
    return {
      phase: state.phase,
      seat: "seat" in state ? state.seat : null,
      remaining: this.wall.remaining,
      counts: this.hands.map(hand => hand.length),
      river: this.river.map(entry => ({ ...entry })),
      melds: structuredClone(this.melds),
      concealed: viewer === null ? [] : [...this.hands[viewer]],
      deadline: state.phase === "claims" ? state.window.deadline : null,
      options: state.phase === "claims" && viewer !== null ? state.window.options(viewer, now) : [],
    };
  }

  draw(seat: Seat): boolean {
    if (this.state.phase !== "draw" || seat !== this.state.seat) return false;
    this.takeTile(seat, false);
    return true;
  }

  private takeTile(seat: Seat, replacement: boolean) {
    const tile = this.wall.draw(replacement);
    if (tile === undefined) {
      this.state = { phase: "exhausted" };
      return;
    }
    this.hands[seat].push(tile);
    this.state = { phase: "discard", seat, drawn: true };
  }

  selfDrawWin(seat: Seat): boolean {
    if (this.state.phase !== "discard" || this.state.seat !== seat || !this.state.drawn) return false;
    const hand = this.hands[seat];
    const tile = hand[hand.length - 1];
    if (!this.canWin(seat, hand.slice(0, -1), this.melds[seat], tile, seat)) return false;
    this.state = { phase: "win", seat, from: seat, tile };
    return true;
  }

  discard(seat: Seat, tile: Tile, now: number): boolean {
    if (this.state.phase !== "discard" || seat !== this.state.seat) return false;
    const index = this.hands[seat].indexOf(tile);
    if (index < 0) return false;
    const hands = this.hands.map((concealed, id): Claimant => ({
      concealed, canWin: id !== seat && this.canWin(seats[id], concealed, this.melds[id], tile, seat),
    }));
    const window = ClaimWindow.open(seat, tile, { 0: hands[0], 1: hands[1], 2: hands[2], 3: hands[3] }, this.wall.remaining > 0, now);
    this.hands[seat].splice(index, 1);
    this.river.push({ seat, tile });
    this.state = window ? { phase: "claims", from: seat, tile, window } : this.afterDiscard(seat);
    return true;
  }

  private afterDiscard(from: Seat): HandState {
    return this.wall.remaining ? { phase: "draw", seat: nextSeat(from) } : { phase: "exhausted" };
  }

  respond(seat: Seat, response: Claim | { kind: "pass" }, now: number): boolean {
    if (this.state.phase !== "claims" || !this.state.window.respond(seat, response, now)) return false;
    this.advance(now);
    return true;
  }

  advance(now: number) {
    if (this.state.phase !== "claims") return;
    const { from, tile, window } = this.state;
    const result = window.result(now);
    if (result === undefined) return;
    if (!result) {
      this.state = this.afterDiscard(from);
      return;
    }
    const { seat, claim } = result;
    if (claim.kind === "win") {
      this.state = { phase: "win", seat, from, tile };
      return;
    }

    const tiles = claim.kind === "chow" ? [claim.first, claim.first + 1, claim.first + 2]
      : Array<Tile>(claim.kind === "kong" ? 4 : 3).fill(tile);
    const own = [...tiles];
    own.splice(own.indexOf(tile), 1);
    const hand = this.hands[seat];
    for (const t of own) hand.splice(hand.indexOf(t), 1);
    this.river.pop();
    this.melds[seat].push({ kind: claim.kind, from, tiles });
    if (claim.kind === "kong") this.takeTile(seat, true);
    else this.state = { phase: "discard", seat, drawn: false };
  }
}
