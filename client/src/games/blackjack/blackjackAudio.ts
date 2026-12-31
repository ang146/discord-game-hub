import { blackjackWagerTotal, type BlackjackGameSnapshot } from "../../../../shared/games/blackjack/types";
import type { Cue } from "../../platform/audio/audio";

const betAt = (game: BlackjackGameSnapshot, seat: number) =>
  blackjackWagerTotal(game.bets.find(bet => bet.seat === seat));
const handStake = (game: BlackjackGameSnapshot, seat: number) =>
  game.players.find(p => p.seat === seat)?.hands.reduce((sum, hand) => sum + hand.bet, 0) ?? 0;
const countCards = (game: BlackjackGameSnapshot) =>
  game.players.reduce((sum, p) => sum + p.hands.reduce((n, h) => n + h.cards.length, 0), 0)
  + game.dealer.cards.length + game.dealer.hiddenCards;

/** Accepted public events, not button clicks. A fresh mount, runtime change,
 * skipped card event, or stale/repeated snapshot must not replay table sounds. */
export function blackjackCues(
  before: BlackjackGameSnapshot | undefined,
  after: BlackjackGameSnapshot | undefined,
  userId: string,
): Cue[] {
  if (!before || !after || before.runtimeId !== after.runtimeId ||
    after.roundNumber < before.roundNumber || after.roundNumber > before.roundNumber + 1) return [];
  const cues: Cue[] = [];
  const shuffle = before.shuffleSequence !== undefined && after.shuffleSequence === before.shuffleSequence + 1;
  if (before.roundId !== after.roundId) {
    return shuffle && before.phase === "collecting" && after.phase === "betting" ? ["blackjack-shuffle"] : [];
  }

  const previous = before.lastDeal?.sequence;
  const event = after.lastDeal;
  if (event && previous != null && (event.sequence > previous + 1 || event.sequence < previous)) return [];
  if (shuffle) cues.push("blackjack-shuffle");

  if (before.phase === "settlement" && after.phase === "collecting") return [...cues, "blackjack-collect"];
  const revealed = before.dealer.hiddenCards > 0 && after.dealer.hiddenCards === 0 && after.dealer.cards.length > 1;
  if (revealed) cues.push("blackjack-flip");
  const contiguous = event && (previous == null
    ? (before.phase === "betting" || before.phase === "dealing") && after.phase === "dealing" && countCards(after) === 1
    : event.sequence === previous + 1);
  if (event && contiguous && !(revealed && event.seat === null && event.cardIndex === 1)) cues.push("blackjack-deal");

  if (before.phase === "betting" && after.phase === "betting") {
    const delta = Array.from({length: 6}, (_, seat) => betAt(after, seat) - betAt(before, seat));
    if (delta.some(d => d > 0)) cues.push("blackjack-chip");
    if (delta.some(d => d < 0)) cues.push("blackjack-chip-clear");
  } else if (before.phase === "playerTurns" && after.phase !== "betting" &&
      after.players.some(p => handStake(after, p.seat) > handStake(before, p.seat))) {
    // Split/Double may create a larger locked wager.
    cues.push("blackjack-chip");
  } else if (before.phase === "insurance" &&
      after.insurance?.some(o => o.amount > (before.insurance?.find(old => old.seat === o.seat)?.amount ?? 0))) {
    cues.push("blackjack-chip");
  }

  const turn = after.phase === "playerTurns" ? after.activeTurn : null;
  if (turn && turn.userId === userId && turn.turnId !== before.activeTurn?.turnId &&
      (after.mySeats ?? (after.mySeat == null ? [] : [after.mySeat])).includes(turn.seat)) cues.push("turn");
  if (after.phase === "insurance" && before.phase !== "insurance" &&
    after.insurance?.some(o => o.userId === userId && o.choice === null &&
      (after.mySeats ?? (after.mySeat == null ? [] : [after.mySeat])).includes(o.seat))) cues.push("turn");
  return cues;
}

export type CountdownSample = { key: string; seconds: number };
/** No catch-up burst after tab suspension, reconnect or a new action. */
export function blackjackCountdownCue(before: CountdownSample | null, after: CountdownSample | null): boolean {
  return !!before && !!after && before.key === after.key &&
    after.seconds >= 1 && after.seconds <= 3 && before.seconds > after.seconds;
}
