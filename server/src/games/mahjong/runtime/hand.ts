import { winningShapes } from "../rules/hand";
import { openingPackets, rollWallBreak } from "../rules/opening";
import type { MahjongAction, MahjongRevealedHand } from "../../../../../shared/games/mahjong/v2Mahjong";
import { ClaimWindow, type Claim, type Claimant } from "../rules/claims";
import { evaluateFlowers, type FlowerRules, type Score, type Win } from "../rules/scoring";
import { canStartSequence, nextSeat, seats, Wall, type Seat, type Tile } from "../rules/tiles";

type Meld = { kind: "chow" | "pung" | "kong"; from: Seat; tiles: Tile[]; concealed?: boolean; added?: boolean };
export function callTiles(claim: Claim, tile: Tile): Tile[] {
  return claim.kind === "chow" ? [claim.first, claim.first+1, claim.first+2] : Array<Tile>(claim.kind === "kong" ? 4 : 3).fill(tile);
}

export function forbiddenAfterCall(claim: Claim, tile: Tile): Tile[] {
  if (claim.kind === "pung") return [tile];
  if (claim.kind !== "chow") return [];
  const own = callTiles(claim,tile).filter(t => t !== tile);
  return Array.from({length:27},(_,candidate)=>candidate).filter(candidate=>{
    const [a,b,c] = [...own,candidate].sort((x,y)=>x-y);
    return canStartSequence(a) && b===a+1 && c===a+2;
  });
}

type Shortfall = { actual: number; required: number };

type HandState =
  | { phase: "draw"; seat: Seat }
  | { phase: "discard"; seat: Seat; drawn: "draw" | "kongDraw" | "doubleKongDraw" | null; selfCheck?: boolean | Shortfall; forbidden?: readonly Tile[] }
  | { phase: "claims"; from: Seat; tile: Tile; window: ClaimWindow; hints: Map<Seat, Shortfall>; upgrade?: { index: number | "concealed"; chained: boolean } }
  | { phase: "seven"; seat: Seat; dealing: boolean; score: Score }
  | { phase: "win"; seat: Seat; from: Seat; tile: Tile; flowerScore?: Score; robbed?: boolean }
  | { phase: "exhausted" };

export type PassedWinMode = "sameTile" | "allDiscards";

export type WinCheck = (seat: Seat, concealed: readonly Tile[], melds: readonly Meld[], tile: Tile, from: Seat,
  context: Pick<Win, "flowers" | "seatWind" | "source" | "last" | "opening">) => boolean | Shortfall;

// Internal hand kernel. The caller supplies the server clock, score eligibility
// and authenticated seat. No Room registration until scoring and flower handling are complete.
export class MahjongHand {
  private readonly wall: Wall;
  private readonly replacementSeats: Seat[] = [];
  private dealReplacement?: {seat:Seat; quotas:number[]; checked:Set<Seat>};
  private readonly opening?: ReturnType<typeof rollWallBreak>;
  private readonly hands = seats.map(() => [] as Tile[]);
  private readonly melds = seats.map(() => [] as Meld[]);
  private readonly river: { seat: Seat; tile: Tile }[] = [];
  private state: HandState;
  private readonly canWin: WinCheck;

  private readonly flowers = seats.map(() => [] as Tile[]);
  private readonly dealer: Seat;
  private readonly flowerRules?: FlowerRules;

  private readonly passed = seats.map(() => new Set<Tile>());

  constructor(
    dealer: Seat, random: () => number, canWin: WinCheck, flowers?: FlowerRules,
    private readonly passedWinMode?: PassedWinMode, physicalOpening = false,
  ) {
    this.dealer = dealer;
    this.flowerRules = flowers && { ...flowers };
    this.opening = physicalOpening ? rollWallBreak(dealer, flowers ? 144 : 136, random) : undefined;
    this.wall = new Wall(!!flowers, random, this.opening?.start);
    this.canWin = canWin;
    if (physicalOpening) {
      const owners = openingPackets(dealer).flatMap(({seat,offsets}) => offsets.map(offset => ({seat,offset})));
      owners.sort((a,b) => a.offset - b.offset);
      for (const {seat} of owners) this.dealTile(seats[seat]);
    } else for (let i = 0; i < 13; i++) {
      let seat = dealer;
      for (let j = 0; j < seats.length; j++) {
        this.dealTile(seat);
        seat = nextSeat(seat);
      }
    }
    this.state = { phase: "draw", seat: dealer };
    if (flowers) this.replaceDeal();
    else if (this.opening) this.finishOpening();
  }

  private dealTile(seat: Seat) {
    const tile = this.wall.draw()!;
    (tile >= 34 ? this.flowers : this.hands)[seat].push(tile);
  }

  wallView() {
    if (!this.opening) return undefined;
    return {...this.opening, dice: [...this.opening.dice], dealer: this.dealer, total: this.wall.total,
      front: this.wall.front, back: this.wall.back, replacementSeats: [...this.replacementSeats]};
  }

  private finishOpening() {
    this.state = this.opening ? {phase:"discard",seat:this.dealer,drawn:"draw"} : {phase:"draw",seat:this.dealer};
  }

  // Each seat replaces only the flowers known at the start of this pass.
  // New flowers defer to the following East-to-North pass. Preserve the
  // exact cursor and quota across an optional seven-flower decision.
  private replaceDeal() {
    const deficits = () => seats.map(seat =>
      (this.opening && seat===this.dealer ? 14 : 13)-this.hands[seat].length);
    const progress = this.dealReplacement ??= {seat:this.dealer,quotas:deficits(),checked:new Set<Seat>()};
    while (true) {
      const seat = progress.seat;
      if (!progress.checked.has(seat)) {
        progress.checked.add(seat);
        if (this.checkFlowers(seat,true)) return;
      }
      while (progress.quotas[seat]>0) {
        const tile = this.wall.draw(true);
        if(tile===undefined){this.state={phase:"exhausted"};return;}
        progress.quotas[seat]--;
        this.replacementSeats.push(seat);
        if(tile>=34){
          this.flowers[seat].push(tile);
          if(this.checkFlowers(seat,true)) return;
        } else this.hands[seat].push(tile);
      }
      progress.seat=nextSeat(seat);
      if(progress.seat===this.dealer){
        progress.quotas=deficits();
        if(progress.quotas.every(n=>n===0)){
          this.dealReplacement=undefined;
          this.finishOpening();
          return;
        }
      }
    }
  }

  private checkFlowers(seat: Seat, dealing: boolean) {
    const flowers = this.flowers[seat];
    if (!this.flowerRules || flowers.length < 7) return false;
    const score = evaluateFlowers(flowers, this.flowerRules);
    if (!score) return false;
    if (flowers.length === 7) this.state = { phase: "seven", seat, dealing, score };
    else this.winFlowers(seat, score);
    return true;
  }

  private winFlowers(seat: Seat, flowerScore: Score) {
    this.state = { phase: "win", seat, from: seat, tile: this.flowers[seat].at(-1)!, flowerScore };
  }

  decideSeven(seat: Seat, win: boolean): boolean {
    const state = this.state;
    if (state.phase !== "seven" || state.seat !== seat) return false;
    if (win) this.winFlowers(seat, state.score);
    else if (state.dealing) this.replaceDeal();
    else this.takeTile(seat, true);
    return true;
  }

  private context(seat: Seat, source: Win["source"]) {
    const uninterrupted = this.melds.every(sets => !sets.length);
    const offset = (seat-this.dealer+4)%4;
    const opening = uninterrupted && source==="draw" && this.river.length===offset
      ? (offset===0 ? "天糊" as const : "人糊" as const)
      : uninterrupted && source==="discard" && this.river.length===0 ? "地糊" as const : undefined;
    return {
      opening,
      source, last: !this.wall.remaining,
      seatWind: seats[(seat - this.dealer + 4) % 4],
      flowers: this.flowerRules ? [...this.flowers[seat]] : undefined,
    };
  }

  // Server-only terminal facts. An offered win alone cannot settle a hand.
  result() {
    if (this.state.phase === "exhausted") return { kind: "exhausted" } as const;
    if (this.state.phase !== "win") return null;
    const { seat, from, robbed, flowerScore } = this.state;
    if (seat === from) return { kind: "selfDraw", winner: seat, flowerScore } as const;
    return { kind: robbed ? "robKong" : "discard", winner: seat, from } as const;
  }

  // Called only for a terminal hand. Do not expose any hidden information during play.
  settlementHands(): MahjongRevealedHand[] | null {
    const state = this.state;
    if (state.phase !== "win" && state.phase !== "exhausted") return null;
    return seats.map(seat => {
      const tiles = [...this.hands[seat]];
      let winningTileIndex: number | null = null;
      if (state.phase === "win" && state.seat === seat && !state.flowerScore) {
        // A self-drawn tile is already present; a claimed discard (or robbed kong)
        // is not in the winner's concealed hand, so append exactly one physical tile.
        if (state.from !== seat) tiles.push(state.tile);
        winningTileIndex = tiles.length - 1;
      }
      return {seat,tiles,winningTileIndex,melds:structuredClone(this.melds[seat]),flowers:[...this.flowers[seat]]};
    });
  }

  get deadline() {
    return this.state.phase === "claims" ? this.state.window.deadline : null;
  }

  get claimDurationMs() {
    return this.state.phase === "claims" ? this.state.window.duration : undefined;
  }

  view(viewer: Seat | null, now: number) {
    const state = this.state;
    // Every actual draw is appended by receive(). Claims without a replacement
    // have drawn=null; a pending added kong still reserves its original draw.
    // Index (rather than tile value) distinguishes duplicate physical tiles.
    const hasDraw = viewer !== null && (
      (state.phase === "discard" && state.seat === viewer && state.drawn !== null) ||
      (state.phase === "claims" && state.from === viewer && !!state.upgrade) ||
      (state.phase === "win" && state.seat === viewer && state.from === viewer && !state.flowerScore)
    );
    return {
      phase: state.phase,
      seat: "seat" in state ? state.seat : null,
      remaining: this.wall.remaining,
      flowers: structuredClone(this.flowers),
      flowerScore: state.phase === "win" && state.flowerScore ? structuredClone(state.flowerScore) : null,
      counts: this.hands.map(hand => hand.length),
      river: this.river.map(entry => ({ ...entry })),
      melds: this.melds.map(sets => sets.map(m => ({
        ...m, tiles: [...m.tiles],
      }))),
      robbing: state.phase === "claims" && state.upgrade ? { from: state.from, tile: state.tile } : null,
      robbed: state.phase === "win" && state.robbed ? { from: state.from, tile: state.tile } : null,
      concealed: viewer === null ? [] : [...this.hands[viewer]],
      drawnTileIndex: viewer !== null && hasDraw ? this.hands[viewer].length - 1 : null,
      deadline: this.deadline,
      options: state.phase === "claims" && viewer !== null ? state.window.options(viewer, now) : [],
    };
  }

  draw(seat: Seat): boolean {
    if (this.state.phase !== "draw" || seat !== this.state.seat) return false;
    this.takeTile(seat, false);
    return true;
  }

  private takeTile(seat: Seat, replacement: boolean, kong?: "kongDraw" | "doubleKongDraw") {
    const before = this.flowers[seat].length;
    if (!this.receive(seat, replacement, false)) return;
    const drawn = kong && this.flowers[seat].length === before ? kong : "draw";
    this.state = { phase: "discard", seat, drawn };
  }

  legalActions(seat: Seat, now: number): MahjongAction[] {
    const state = this.state;
    if (state.phase === "claims") {
      const options = state.window.options(seat, now);
      return options.length ? [...options, { kind: "pass" }] : [];
    }
    if (!("seat" in state) || state.seat !== seat) return [];
    if (state.phase === "draw") return [{ kind: "draw" }];
    if (state.phase === "seven") return [{ kind: "takeSeven" }, { kind: "replaceSeven" }];
    if (state.phase !== "discard") return [];
    const actions: MahjongAction[] = [];
    for (const tile of new Set(this.hands[seat])) {
      if (!state.forbidden?.includes(tile)) actions.push({ kind: "discard", tile });
      const kong = state.drawn && this.wall.remaining ? this.kongType(seat, tile) : null;
      if (kong !== null) actions.push({ kind: "declareKong", tile, kongType: kong === "concealed" ? "concealed" : "added" });
    }
    if (this.checkSelfDraw(seat) === true) actions.push({ kind: "selfDraw" });
    return actions;
  }

  private kongType(seat: Seat, tile: Tile) {
    const hand = this.hands[seat];
    if (!hand.includes(tile)) return null;
    if (hand.filter(t => t === tile).length === 4) return "concealed";
    const index = this.melds[seat].findIndex(m => m.kind === "pung" && m.tiles[0] === tile);
    return index < 0 ? null : index;
  }

  declareKong(seat: Seat, tile: Tile, now: number): boolean {
    const state = this.state;
    if (!Number.isFinite(now) || !this.wall.remaining || state.phase !== "discard" ||
        state.seat !== seat || !state.drawn) return false;
    const index = this.kongType(seat, tile);
    if (index === null) return false;
    const chained = state.drawn !== "draw";
    // Reserve the declared tile until all eligible robbing responses are resolved.
    const hints = new Map<Seat, Shortfall>();
    const window = ClaimWindow.robKong(seat, other =>
      (index !== "concealed" || winningShapes([...this.hands[other],tile],this.melds[other].length,"distinctPairs").some(shape=>shape.kind==="orphans")) &&
      this.canClaimWin(other, tile, seat, "robKong", hints), now) ?? (hints.size ? ClaimWindow.hintOnly(now) : null);
    window?.includeHints(hints.keys());
    if (window) this.state = { phase: "claims", from: seat, tile, window, hints, upgrade: { index, chained } };
    else this.upgrade(seat, tile, index, chained);
    return true;
  }

  private upgrade(seat: Seat, tile: Tile, index: number | "concealed", chained: boolean) {
    if (index === "concealed") {
      this.hands[seat] = this.hands[seat].filter(t=>t!==tile);
      this.melds[seat].push({kind:"kong",from:seat,concealed:true,tiles:Array(4).fill(tile)});
      this.takeTile(seat,true,chained?"doubleKongDraw":"kongDraw");
      return;
    }
    const pung = this.melds[seat][index];
    this.hands[seat].splice(this.hands[seat].indexOf(tile), 1);
    this.melds[seat][index] = { ...pung, kind: "kong", added: true, tiles: [...pung.tiles, tile] };
    this.takeTile(seat, true, chained ? "doubleKongDraw" : "kongDraw");
  }

  private receive(seat: Seat, replacement: boolean, dealing: boolean): boolean {
    let tile = this.wall.draw(replacement);
    if (replacement && tile !== undefined) this.replacementSeats.push(seat);
    while (tile !== undefined && tile >= 34) {
      this.flowers[seat].push(tile);
      if (this.checkFlowers(seat, dealing)) return false;
      tile = this.wall.draw(true);
      if (tile !== undefined) this.replacementSeats.push(seat);
    }
    if (tile === undefined) {
      this.state = { phase: "exhausted" };
      return false;
    }
    // A flower chain is one draw. Clear only on receipt of a playable tile.
    if (!dealing) this.passed[seat].clear();
    this.hands[seat].push(tile);
    return true;
  }

  private canClaimWin(seat: Seat, tile: Tile, from: Seat, source: "discard" | "robKong", hints: Map<Seat, Shortfall>) {
    const passed = this.passed[seat];
    if (passed.has(tile) || (this.passedWinMode === "allDiscards" && passed.size > 0)) return false;
    const check = this.canWin(seat, this.hands[seat], this.melds[seat], tile, from, this.context(seat, source));
    if (typeof check === "object") hints.set(seat, check);
    return check === true;
  }

  private checkSelfDraw(seat: Seat) {
    if (this.state.phase !== "discard" || this.state.seat !== seat || !this.state.drawn) return false;
    const hand = this.hands[seat];
    const tile = hand[hand.length - 1];
    return this.state.selfCheck ??= this.canWin(seat, hand.slice(0, -1), this.melds[seat], tile, seat, this.context(seat, this.state.drawn));
  }

  fanHint(seat: Seat, now: number, drawExpiresAt: number) {
    const state = this.state;
    if (state.phase === "claims") {
      const hint = state.hints.get(seat);
      const expiresAt = state.window.deadline;
      if (hint && now < expiresAt && !state.window.hasReplied(seat)) {
        return { ...hint, kind: "win" as const, tile: state.tile, expiresAt };
      }
    } else if (state.phase === "discard" && now < drawExpiresAt) {
      const hint = this.checkSelfDraw(seat);
      if (typeof hint === "object") {
        return { ...hint, kind: "selfDraw" as const, tile: this.hands[seat].at(-1)!, expiresAt: drawExpiresAt };
      }
    }
  }

  selfDrawWin(seat: Seat): boolean {
    if (this.checkSelfDraw(seat) !== true) return false;
    const tile = this.hands[seat].at(-1)!;
    this.state = { phase: "win", seat, from: seat, tile };
    return true;
  }

  discard(seat: Seat, tile: Tile, now: number): boolean {
    if (this.state.phase !== "discard" || seat !== this.state.seat) return false;
    const index = this.hands[seat].indexOf(tile);
    if (index < 0 || this.state.forbidden?.includes(tile)) return false;
    const hints = new Map<Seat, Shortfall>();
    const hands = this.hands.map((concealed, id): Claimant => ({
      concealed, canWin: id !== seat && this.canClaimWin(seats[id], tile, seat, "discard", hints),
    }));
    const window = ClaimWindow.open(seat, tile, { 0: hands[0], 1: hands[1], 2: hands[2], 3: hands[3] }, this.wall.remaining > 0, now, { winOnly: this.wall.remaining === 0, allowCall: (other,claim) => {
      if (claim.kind !== "chow" && claim.kind !== "pung") return true;
      const own = callTiles(claim,tile); own.splice(own.indexOf(tile),1);
      const remaining = [...this.hands[other]];
      for (const t of own) remaining.splice(remaining.indexOf(t),1);
      return remaining.some(t=>!forbiddenAfterCall(claim,tile).includes(t));
    } }) ?? (hints.size ? ClaimWindow.hintOnly(now) : null);
    window?.includeHints(hints.keys());
    this.hands[seat].splice(index, 1);
    this.river.push({ seat, tile });
    this.state = window ? { phase: "claims", from: seat, tile, window, hints } : this.afterDiscard(seat);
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
    const { from, tile, window, upgrade } = this.state;
    const result = window.result(now);
    if (result === undefined) return;
    if (this.passedWinMode) {
      for (const seat of window.declinedWins()) this.passed[seat].add(tile);
    }
    if (!result) {
      if (upgrade) this.upgrade(from, tile, upgrade.index, upgrade.chained);
      else this.state = this.afterDiscard(from);
      return;
    }
    const { seat, claim } = result;
    if (claim.kind === "win") {
      if (upgrade) this.hands[from].splice(this.hands[from].indexOf(tile), 1);
      this.state = { phase: "win", seat, from, tile, robbed: !!upgrade };
      return;
    }

    const tiles = callTiles(claim,tile);
    const own = [...tiles];
    own.splice(own.indexOf(tile), 1);
    const hand = this.hands[seat];
    for (const t of own) hand.splice(hand.indexOf(t), 1);
    this.river.pop();
    this.melds[seat].push({ kind: claim.kind, from, tiles });
    if (claim.kind === "kong") this.takeTile(seat, true, "kongDraw");
    else this.state = { phase: "discard", seat, drawn: null, forbidden: forbiddenAfterCall(claim,tile) };
  }
}
