import { randomInt, randomUUID } from "node:crypto";
import { RANKS, SUITS } from "../../../../../shared/games/big-two/types";
import {
  blackjackSeats, blackjackPlayOrder, betDenominations, blackjackSideBetKinds, emptyBlackjackSideBets, blackjackCanAdd, blackjackCanDouble, blackjackWagerTotal, bettingTimeMs, decisionTimeMs, blackjackInsuranceMs,
  defaultBlackjackDeckCount, blackjackPileLevel, type BlackjackDeckCount,
  type BlackjackCard, type BlackjackSeat, type BlackjackAction, type BlackjackBetAction, type BlackjackInsuranceChoice, type BlackjackInsurance,
  type BlackjackSideBets, type BlackjackSideResult, type BlackjackWagerAmounts, type BlackjackPhase, type BlackjackHandValue, type BlackjackHandStatus, type BlackjackTurn,
  type BlackjackSnapshot, type BlackjackDealEvent, type BlackjackSettlement, type BlackjackSettlementEntry, type BlackjackOutcome,
} from "../../../../../shared/games/blackjack/types";
import { evaluateOpeningSides, evaluateBuster } from "../../../../../shared/games/blackjack/sideBets";

type Hand = {
  cards: BlackjackCard[];
  bet: number;
  status: BlackjackHandStatus;
  split: boolean;
  splitAces: boolean;
  lastAction?: { action: BlackjackAction; at: number };
};
type Player = {
  seat: BlackjackSeat;
  userId: string;
  departed: boolean;
  hands: Hand[];
  sideBets: BlackjackSideBets;
  sideBetResults: BlackjackSideResult[];
};
type Wager = {
  seat: BlackjackSeat;
  userId: string;
  amount: number;
  sideBets: BlackjackSideBets;
  history: BlackjackWagerAmounts[];
};

export type BlackjackEngineOptions = {
  now?: () => number;
  // Server-only deterministic test dependency; cards are drawn in array order.
  shoeFactory?: () => BlackjackCard[];
  gameId?: string;
  deckCount?: BlackjackDeckCount;
  sideBetsEnabled?: boolean;
  insuranceEnabled?: boolean;
};

const copyCard = (card: BlackjackCard): BlackjackCard => ({ ...card });
const isSeat = (seat: number): seat is BlackjackSeat => blackjackSeats.some(candidate => candidate === seat);
const isFinished = (hand: Hand) => hand.status === "stood" || hand.status === "bust" || hand.status === "blackjack";

export function cardValue(card: BlackjackCard): number {
  if (card.rank === "A") return 1;
  if (card.rank === "J" || card.rank === "Q" || card.rank === "K") return 10;
  return Number(card.rank);
}

export function handValue(cards: readonly BlackjackCard[]): BlackjackHandValue {
  let total = cards.reduce((sum, card) => sum + cardValue(card), 0);
  const soft = cards.some(card => card.rank === "A") && total + 10 <= 21;
  if (soft) total += 10;
  return { total, soft, bust: total > 21 };
}

export function isNatural(cards: readonly BlackjackCard[]): boolean {
  return cards.length === 2 && handValue(cards).total === 21;
}

/** The configured ordinary decks. The cryptographic shuffle never comes from a client. */
export function createShuffledShoe(deckCount: BlackjackDeckCount = defaultBlackjackDeckCount): BlackjackCard[] {
  const shoe: BlackjackCard[] = [];
  for (let deck = 0; deck < deckCount; deck++) {
    for (const suit of SUITS) for (const rank of RANKS) shoe.push({ suit, rank });
  }
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

/**
 * Conservative round reserve: up to two hands per player plus dealer. Before
 * its final card each hand has hard value <=20. Count the cheapest physical
 * cards within that aggregate budget, then add one final card per hand.
 * Used only before a round; no mid-round shuffle or rank-dependent cut.
 */
export function blackjackRoundReserve(deckCount: BlackjackDeckCount, players: number): number {
  const hands = players * 2 + 1;
  let budget = hands * 20, count = 0;
  for (let value = 1; value <= 10; value++) {
    const available = deckCount * (value === 10 ? 16 : 4);
    const take = Math.min(available, Math.floor(budget / value));
    count += take; budget -= take * value;
  }
  return Math.min(deckCount * 52, count + hands);
}

const freshHand = (cards: BlackjackCard[], bet: number, split = false, splitAces = false): Hand =>
  ({ cards, bet, split, splitAces, status: "pending" });

/**
 * Round rules only. The Room remains authoritative for seats and member identity.
 * The adapter must pass the authenticated user's current seat to bet/act and
 * notify depart before releasing a seat. Locked-in wagers survive departure.
 */
export class BlackjackEngine {
  readonly gameId: string;
  #now: () => number;
  #shoeFactory: () => BlackjackCard[];
  #shoe: BlackjackCard[] = [];
  #deckCount: BlackjackDeckCount;
  #sideBetsEnabled: boolean;
  #insuranceEnabled: boolean;
  #shoeCapacity: number;
  #shoeInitialized = false;
  #shuffleSequence = 0;
  #discardCount = 0;
  #cutReached = false;
  #roundNumber = 1;
  #phase: BlackjackPhase = "betting";
  #wagers = new Map<BlackjackSeat, Wager>();
  #players: Player[] = [];
  #dealer: BlackjackCard[] = [];
  #bettingDeadline: number | null = null;
  #insuranceDeadline: number | null = null;
  #insurance = new Map<BlackjackSeat, BlackjackInsurance>();
  #insuranceOffered = false;
  #turn: BlackjackTurn | null = null;
  #turnSequence = 0;
  #settlement: BlackjackSettlement | null = null;
  #dealIndex = 0;
  #dealSequence = 0;
  #lastDeal: BlackjackDealEvent | null = null;
  #awaitingCardArrival = false;
  #rebet = new Map<BlackjackSeat, { userId: string; amount: number; sideBets: BlackjackSideBets }>();

  constructor(options: BlackjackEngineOptions = {}) {
    this.#now = options.now ?? Date.now;
    this.#deckCount = options.deckCount ?? defaultBlackjackDeckCount;
    this.#sideBetsEnabled = options.sideBetsEnabled !== false;
    this.#insuranceEnabled = options.insuranceEnabled !== false;
    this.#shoeCapacity = this.#deckCount * 52;
    this.#shoeFactory = options.shoeFactory ?? (() => createShuffledShoe(this.#deckCount));
    this.gameId = options.gameId ?? randomUUID();
  }

  get nextDeadline(): number | null {
    return this.#phase === "betting" ? this.#bettingDeadline :
      this.#phase === "insurance" ? this.#insuranceDeadline : this.#turn?.deadline ?? null;
  }

  get roundId(): string { return `${this.gameId}:${this.#roundNumber}`; }

  /** Deadline checks also run on incoming actions, not only the timer callback. */
  canChangeSeats(): boolean {
    return this.#phase === "betting" &&
      (this.#bettingDeadline === null || this.#now() < this.#bettingDeadline);
  }

  rebetAmount(seat: number, userId: string): number {
    if (!isSeat(seat) || !this.canChangeSeats() || (this.#wagers.get(seat)?.amount ?? 0) !== 0) return 0;
    const previous = this.#rebet.get(seat);
    return previous?.userId === userId ? previous.amount : 0;
  }

  rebetSideBets(seat: number, userId: string): BlackjackSideBets | undefined {
    if (!this.rebetAmount(seat,userId) || !this.#sideBetsEnabled) return undefined;
    const previous = this.#rebet.get(seat as BlackjackSeat)!;
    return blackjackSideBetKinds.some(kind=>previous.sideBets[kind]>0) ? {...previous.sideBets} : undefined;
  }

  bet(seat: number, userId: string, action: BlackjackBetAction): boolean {
    if (this.#phase !== "betting") return false;
    if (!this.canChangeSeats()) { this.tick(); return false; }
    if (!isSeat(seat) || !userId) return false;
    const previous = this.#wagers.get(seat);
    if (previous && previous.userId !== userId) return false;
    const current = {amount:previous?.amount ?? 0,sideBets:{...(previous?.sideBets ?? emptyBlackjackSideBets())}};
    const history = previous ? [...previous.history] : [];
    let next = {amount:current.amount,sideBets:{...current.sideBets}};
    switch (action.kind) {
      case "add": {
        const area = action.area ?? "main";
        if (!(area === "main" || blackjackSideBetKinds.some(kind=>kind===area)) ||
            !betDenominations.some(denomination => denomination === action.amount) ||
            !blackjackCanAdd(current,area,action.amount,this.#sideBetsEnabled)) return false;
        if (area === "main") next.amount += action.amount;
        else next.sideBets[area] += action.amount;
        break;
      }
      case "rebet":
        if (current.amount !== 0) return false;
        next = {amount:this.rebetAmount(seat,userId),sideBets:this.rebetSideBets(seat,userId) ?? emptyBlackjackSideBets()};
        break;
      case "clear":
        next = {amount:0,sideBets:emptyBlackjackSideBets()};
        break;
      case "double":
        if (!blackjackCanDouble(current)) return false;
        next.amount *= 2;
        for (const kind of blackjackSideBetKinds) next.sideBets[kind] *= 2;
        break;
      case "undo": {
        const value = history.pop();
        if (!value) return false;
        next = {amount:value.amount,sideBets:{...(value.sideBets ?? emptyBlackjackSideBets())}};
        break;
      }
      default: return false;
    }
    if (next.amount === current.amount && blackjackSideBetKinds.every(kind=>next.sideBets[kind] === current.sideBets[kind])) return false;
    if (action.kind !== "undo") history.push(current);
    this.#wagers.set(seat, { seat, userId, ...next, history });
    this.#updateBettingDeadline();
    return true;
  }

  #updateBettingDeadline(): void {
    if ([...this.#wagers.values()].some(wager => wager.amount > 0)) {
      this.#bettingDeadline ??= this.#now() + bettingTimeMs;
    } else this.#bettingDeadline = null;
  }

  /** Advance exactly one server deadline (bet closure or automatic Stand). */
  tick(): boolean {
    const now = this.#now();
    if (this.#phase === "betting" && this.#bettingDeadline !== null && now >= this.#bettingDeadline) {
      this.#lockBets();
      return true;
    }
    if (this.#phase === "insurance" && this.#insuranceDeadline !== null && now >= this.#insuranceDeadline) {
      this.#finishInsurance();
      return true;
    }
    if (this.#phase === "playerTurns" && this.#turn && now >= this.#turn.deadline) {
      const { hand } = this.#currentHand();
      hand.status = "stood";
      this.#advanceTurn();
      return true;
    }
    return false;
  }

  #lockBets(): void {
    this.#players = [...this.#wagers.values()].filter(wager => wager.amount > 0)
      .sort((a, b) => blackjackPlayOrder.indexOf(a.seat) - blackjackPlayOrder.indexOf(b.seat))
      .map(wager => ({
        seat: wager.seat, userId: wager.userId, departed: false, hands: [freshHand([], wager.amount)], sideBets:{...wager.sideBets}, sideBetResults:[],
      }));
    // Only a positive immediately preceding locked wager may be rebetted,
    // so sitting out a round clears it. Departures also clear ownership.
    this.#rebet = new Map(this.#players.map(player =>
      [player.seat, { userId: player.userId, amount: player.hands[0].bet, sideBets:{...player.sideBets} }]));
    this.#dealIndex = 0;
    this.#bettingDeadline = null;
    this.#phase = "dealing";
  }

  #replaceShoe(): void {
    this.#shoe = this.#shoeFactory().map(copyCard);
    this.#shoeCapacity = this.#shoe.length;
    this.#shoeInitialized = true;
    this.#shuffleSequence++;
    this.#discardCount = 0;
    this.#cutReached = false;
  }

  #draw(): BlackjackCard {
    const card = this.#shoe.shift();
    if (!card) throw new Error("Blackjack shoe exhausted during a locked round");
    // A conceptual non-playing cut card is reached at the last quarter.
    if (this.#shoe.length <= Math.floor(this.#shoeCapacity / 4)) this.#cutReached = true;
    return card;
  }

  #drawToPlayer(player: Player, handIndex: number): void {
    const hand = player.hands[handIndex];
    hand.cards.push(this.#draw());
    this.#lastDeal = {
      sequence: ++this.#dealSequence, seat: player.seat, handIndex,
      cardIndex: hand.cards.length - 1, faceUp: true,
    };
  }

  #drawToDealer(faceUp: boolean): void {
    this.#dealer.push(this.#draw());
    this.#lastDeal = {
      sequence: ++this.#dealSequence, seat: null, handIndex: 0,
      cardIndex: this.#dealer.length - 1, faceUp,
    };
  }

  /** One card per initial deal step; the adapter owns animation duration. */
  deal(): boolean {
    if (this.#phase !== "dealing") return false;
    // If the current roster could exhaust the remainder, shuffle before the
    // first delivery even if it has not yet reached the cut card.
    if (this.#dealIndex === 0 && (!this.#shoeInitialized || this.#cutReached ||
      this.#shoe.length < blackjackRoundReserve(this.#deckCount, this.#players.length))) this.#replaceShoe();
    const recipients = this.#players.length + 1;
    const recipient = this.#dealIndex % recipients;
    if (recipient < this.#players.length) this.#drawToPlayer(this.#players[recipient], 0);
    else this.#drawToDealer(this.#dealIndex < recipients);
    this.#dealIndex++;
    if (this.#dealIndex === recipients * 2) {
      for (const player of this.#players) {
        const hand = player.hands[0];
        if (isNatural(hand.cards)) hand.status = "blackjack";
        player.sideBetResults = evaluateOpeningSides(hand.cards,this.#dealer[0],player.sideBets);
      }
      // Distinct post-deal check: no decisions before the last card arrives.
      this.#phase = "dealerCheck";
    }
    return true;
  }

  checkDealer(): boolean {
    if (this.#phase !== "dealerCheck") return false;
    // The first check is paced after the final card arrives; an Ace upcard
    // opens simultaneous seat-specific insurance BEFORE any hole-card check, if enabled.
    if (this.#insuranceEnabled && !this.#insuranceOffered && this.#dealer[0]?.rank === "A") {
      this.#openInsurance();
      return true;
    }
    // US-style hole card: natural reveals and settles before Double/Split.
    // Other dealer hands stay private until the players finish.
    if (isNatural(this.#dealer)) this.#phase = "dealerTurn";
    else this.#advanceTurn();
    return true;
  }

  #openInsurance(): void {
    this.#insuranceOffered = true;
    this.#insurance = new Map(this.#players.map(player => [player.seat, {
      seat: player.seat, userId: player.userId,
      choice: player.departed ? "decline" : null,
      amount: 0, canEvenMoney: isNatural(player.hands[0].cards),
    }]));
    if ([...this.#insurance.values()].every(entry => entry.choice !== null)) {
      this.#finishInsurance();
      return;
    }
    this.#phase = "insurance";
    this.#insuranceDeadline = this.#now() + blackjackInsuranceMs;
  }

  #finishInsurance(): void {
    for (const entry of this.#insurance.values()) {
      if (entry.choice === null) entry.choice = "decline";
    }
    this.#insuranceDeadline = null;
    this.#phase = "dealerCheck";
  }

  insure(seat: number, userId: string, choice: BlackjackInsuranceChoice): boolean {
    if (this.#phase !== "insurance" || !isSeat(seat)) return false;
    if (this.#insuranceDeadline === null || this.#now() >= this.#insuranceDeadline) {
      this.tick();
      return false;
    }
    const entry = this.#insurance.get(seat);
    const player = this.#players.find(candidate => candidate.seat === seat && candidate.userId === userId);
    if (!entry || entry.userId !== userId || entry.choice !== null || !player || player.departed) return false;
    if (choice !== "insurance" && choice !== "decline" && choice !== "evenMoney") return false;
    if (choice === "evenMoney" && !entry.canEvenMoney) return false;
    entry.choice = choice;
    // Locked wagers are multiples of 100, so the half stake is integral.
    entry.amount = choice === "insurance" ? player.hands[0].bet / 2 : 0;
    if ([...this.#insurance.values()].every(candidate => candidate.choice !== null)) this.#finishInsurance();
    return true;
  }

  /** Complete one player-card arrival before offering the next decision. */
  stepPlayer(): boolean {
    if (this.#phase !== "playerTurns" || !this.#awaitingCardArrival || this.#turn) return false;
    this.#awaitingCardArrival = false;
    this.#advanceTurn();
    return true;
  }

  #pauseForCard(): void {
    this.#turn = null;
    this.#phase = "playerTurns";
    this.#awaitingCardArrival = true;
  }

  #legalActions(player: Player, hand: Hand): BlackjackAction[] {
    const actions: BlackjackAction[] = ["hit", "stand"];
    if (hand.cards.length === 2 && !hand.splitAces) {
      actions.push("double");
      if (player.hands.length === 1 && cardValue(hand.cards[0]) === cardValue(hand.cards[1])) actions.push("split");
    }
    return actions;
  }

  #advanceTurn(): void {
    this.#turn = null;
    for (const player of this.#players) {
      for (let handIndex = 0; handIndex < player.hands.length; handIndex++) {
        const hand = player.hands[handIndex];
        if (isFinished(hand)) continue;
        // A split hand is dealt its second card only when its own turn starts.
        if (hand.cards.length === 1) {
          this.#drawToPlayer(player, handIndex);
          this.#pauseForCard();
          return;
        }
        const value = handValue(hand.cards);
        if (value.bust) { hand.status = "bust"; continue; }
        if (player.departed || hand.splitAces || value.total === 21) { hand.status = "stood"; continue; }
        hand.status = "playing";
        this.#phase = "playerTurns";
        this.#turn = {
          seat: player.seat, userId: player.userId, handIndex,
          turnId: ++this.#turnSequence, deadline: this.#now() + decisionTimeMs,
          actions: this.#legalActions(player, hand),
        };
        return;
      }
    }
    this.#awaitingCardArrival = false;
    this.#phase = "dealerTurn";
  }

  #currentHand(): { player: Player; hand: Hand } {
    if (!this.#turn) throw new Error("No active Blackjack turn");
    const player = this.#players.find(candidate => candidate.seat === this.#turn!.seat)!;
    return { player, hand: player.hands[this.#turn.handIndex] };
  }

  act(seat: number, userId: string, turnId: number, action: BlackjackAction): boolean {
    if (this.#phase !== "playerTurns" || !this.#turn) return false;
    if (this.#now() >= this.#turn.deadline) { this.tick(); return false; }
    if (seat !== this.#turn.seat || userId !== this.#turn.userId ||
      turnId !== this.#turn.turnId || !this.#turn.actions.includes(action)) return false;
    const { player, hand } = this.#currentHand();
    hand.lastAction = { action, at: this.#now() };
    switch (action) {
      case "stand":
        hand.status = "stood";
        break;
      case "double":
        hand.bet *= 2;
        this.#drawToPlayer(player, this.#turn.handIndex);
        hand.status = handValue(hand.cards).bust ? "bust" : "stood";
        this.#pauseForCard();
        return true;
      case "hit": {
        this.#drawToPlayer(player, this.#turn.handIndex);
        const value = handValue(hand.cards);
        if (value.bust) hand.status = "bust";
        else if (value.total === 21) hand.status = "stood";
        this.#pauseForCard();
        return true;
      }
      case "split": {
        const aces = hand.cards[0].rank === "A";
        player.hands = [
          { ...freshHand([hand.cards[0]], hand.bet, true, aces), lastAction: hand.lastAction },
          freshHand([hand.cards[1]], hand.bet, true, aces),
        ];
        break;
      }
    }
    this.#advanceTurn();
    return true;
  }

  /** Dealer's hole card is now public. Draw one card or settle with S17. */
  stepDealer(): boolean {
    if (this.#phase !== "dealerTurn") return false;
    if (isNatural(this.#dealer)) { this.#settle(); return true; }
    const competitive = this.#players.some(player =>
      player.hands.some(hand => hand.status !== "bust" && hand.status !== "blackjack"));
    const needsBuster = this.#players.some(player=>player.sideBets.buster > 0);
    if ((competitive || needsBuster) && handValue(this.#dealer).total < 17) {
      this.#drawToDealer(true);
      // Leave the final draw visible for the adapter before settlement.
      return true;
    }
    this.#settle();
    return true;
  }

  #settle(): void {
    this.#turn = null;
    const dealer = handValue(this.#dealer);
    const dealerNatural = isNatural(this.#dealer);
    const entries: BlackjackSettlementEntry[] = this.#players.map(player => {
      let total = 0n;
      const insurance = this.#insurance.get(player.seat);
      const hands = player.hands.map((hand, handIndex) => {
        const playerValue = handValue(hand.cards);
        const bet = BigInt(hand.bet);
        let net: bigint;
        let outcome: BlackjackOutcome;
        if (hand.status === "bust") { outcome = "bust"; net = -bet; }
        else if (hand.status === "blackjack") {
          outcome = insurance?.choice === "evenMoney" ? "blackjack" : dealerNatural ? "push" : "blackjack";
          net = insurance?.choice === "evenMoney" ? bet : dealerNatural ? 0n : bet * 3n / 2n;
        } else if (dealerNatural) { outcome = "loss"; net = -bet; }
        else if (dealer.bust || playerValue.total > dealer.total) { outcome = "win"; net = bet; }
        else if (playerValue.total === dealer.total) { outcome = "push"; net = 0n; }
        else { outcome = "loss"; net = -bet; }
        total += net;
        // On dealer natural, a non-natural player's decision was never offered.
        if (!isFinished(hand)) hand.status = "stood";
        return { handIndex, outcome, bet: hand.bet, netPoints: net.toString() };
      });
      const insuranceNet = insurance?.choice === "insurance"
        ? BigInt(insurance.amount) * (dealerNatural ? 2n : -1n) : 0n;
      total += insuranceNet;
      if (player.sideBets.buster > 0) player.sideBetResults.push(evaluateBuster(dealer.bust,this.#dealer.length,player.sideBets.buster));
      for (const side of player.sideBetResults) total += BigInt(side.netPoints);
      return { seat: player.seat, userId: player.userId, netPoints: total.toString(), hands,
        ...(player.sideBetResults.length ? {sideBetResults:player.sideBetResults.map(side=>({...side}))} : {}),
        ...(insurance?.choice ? { insurance: {
          choice: insurance.choice, amount: insurance.amount, netPoints: insuranceNet.toString(),
        } } : {}),
      };
    });
    this.#settlement = { roundId: this.roundId, entries };
    this.#phase = "settlement";
  }

  /**
   * Explicit seat release / presence loss. A pre-lock wager is cancelled;
   * after lock the original user remains liable and all their hands Stand.
   * If no betting participant remains, finish the locked round immediately
   * so a Room may safely dispose its runtime without losing results.
   */
  depart(seat: number, userId: string): boolean {
    if (!isSeat(seat)) return false;
    if ((this.#phase === "betting" && !this.canChangeSeats()) ||
        (this.#phase === "insurance" && this.#insuranceDeadline !== null && this.#now() >= this.#insuranceDeadline)) this.tick();
    const ownedRebet = this.#rebet.get(seat)?.userId === userId;
    if (ownedRebet) this.#rebet.delete(seat);
    if (this.#phase === "betting") {
      if (this.#wagers.get(seat)?.userId !== userId) return ownedRebet;
      this.#wagers.delete(seat);
      this.#updateBettingDeadline();
      return true;
    }
    if (this.#phase === "settlement" || this.#phase === "collecting") return ownedRebet;
    const player = this.#players.find(candidate => candidate.seat === seat && candidate.userId === userId);
    if (!player || player.departed) return false;
    player.departed = true;
    if (this.#phase === "insurance") {
      const entry = this.#insurance.get(seat);
      // An already locked side wager remains liable after departure.
      if (entry && entry.choice === null) entry.choice = "decline";
      if ([...this.#insurance.values()].every(candidate => candidate.choice !== null)) this.#finishInsurance();
    }
    if (this.#turn?.seat === seat) {
      const { hand } = this.#currentHand();
      hand.status = "stood";
      this.#advanceTurn();
    }
    if (this.#players.every(candidate => candidate.departed)) {
      // No live player remains to watch animations. Drain the same steps
      // synchronously so score submission survives the last occupant leaving.
      while (this.#phase === "dealing") this.deal();
      while ((this.#phase as BlackjackPhase) === "dealerCheck" || (this.#phase as BlackjackPhase) === "insurance") {
        if ((this.#phase as BlackjackPhase) === "insurance") this.#finishInsurance();
        else this.checkDealer();
      }
      while ((this.#phase as BlackjackPhase) === "playerTurns" && this.#awaitingCardArrival) this.stepPlayer();
      while ((this.#phase as BlackjackPhase) === "dealerTurn") this.stepDealer();
    }
    return true;
  }

  /** Caller must commit the immutable settlement before collecting cards. */
  collect(): boolean {
    if (this.#phase !== "settlement") return false;
    this.#phase = "collecting";
    return true;
  }

  nextRound(): boolean {
    if (this.#phase !== "collecting") return false;
    // The physical discard rack grows only after the collection animation.
    // A reached cut card resets both piles at the next round boundary.
    if (this.#cutReached) this.#replaceShoe();
    else this.#discardCount = this.#shoeCapacity - this.#shoe.length;
    this.#roundNumber++;
    this.#phase = "betting";
    this.#wagers.clear();
    this.#players = [];
    this.#dealer = [];
    this.#insurance.clear();
    this.#insuranceDeadline = null;
    this.#insuranceOffered = false;
    this.#settlement = null;
    this.#lastDeal = null;
    return true;
  }

  snapshot(): BlackjackSnapshot {
    const revealed = this.#phase === "dealerTurn" || this.#phase === "settlement" || this.#phase === "collecting";
    // The hidden card and shoe never enter the public projection.
    const visible = revealed ? this.#dealer : this.#dealer.slice(0, 1);
    return {
      gameId: this.gameId, roundId: this.roundId, roundNumber: this.#roundNumber, phase: this.#phase,
      bettingDeadline: this.#bettingDeadline,
      insuranceDeadline: this.#insuranceDeadline,
      insurance: [...this.#insurance.values()].map(entry => ({ ...entry })),
      bets: [...this.#wagers.values()].sort((a, b) => a.seat - b.seat).map(wager =>
        ({ seat: wager.seat, userId: wager.userId, amount: wager.amount,
          canUndo: this.#phase === "betting" && wager.history.length > 0,
          ...(blackjackWagerTotal(wager)>wager.amount ? {sideBets:{...wager.sideBets}} : {}) })),
      players: this.#players.map(player => ({
        seat: player.seat, userId: player.userId, departed: player.departed,
        ...(player.sideBetResults.length ? {sideBetResults:player.sideBetResults.map(side=>({...side}))} : {}),
        hands: player.hands.map(hand => ({
          cards: hand.cards.map(copyCard), bet: hand.bet, status: hand.status,
          split: hand.split, value: handValue(hand.cards),
          ...(hand.lastAction ? { lastAction: { ...hand.lastAction } } : {}),
        })),
      })),
      dealer: {
        cards: visible.map(copyCard), hiddenCards: this.#dealer.length - visible.length,
        value: revealed ? handValue(this.#dealer) : null,
      },
      activeTurn: this.#turn ? { ...this.#turn, actions: [...this.#turn.actions] } : null,
      lastDeal: this.#lastDeal ? { ...this.#lastDeal } : null,
      shuffleSequence: this.#shuffleSequence,
      deckCount: this.#deckCount, sideBetsEnabled:this.#sideBetsEnabled, insuranceEnabled:this.#insuranceEnabled,
      equipment: {
        shoe: (blackjackPileLevel(this.#shoeInitialized ? this.#shoe.length : this.#shoeCapacity, this.#shoeCapacity) || 25),
        discard: blackjackPileLevel(this.#discardCount, this.#shoeCapacity),
        cutReached: this.#cutReached,
      },
      settlement: this.#settlement ? {
        roundId: this.#settlement.roundId,
        entries: this.#settlement.entries.map(entry => ({ ...entry, hands: entry.hands.map(hand => ({ ...hand })),
          ...(entry.insurance ? { insurance: { ...entry.insurance } } : {}),
          ...(entry.sideBetResults ? {sideBetResults:entry.sideBetResults.map(side=>({...side}))} : {}),
        })),
      } : null,
    };
  }
}
