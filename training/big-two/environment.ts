import { calcBotMove, type BotMove } from "../../server/src/games/big-two/bot/botLogic";
import { strength } from "../../server/src/games/big-two/bot/botModel";
import { seededRandom } from "../../server/src/games/big-two/bot/botSearch";
import { planHand } from "../../server/src/games/big-two/bot/botStrategy";
import { BIG_TWO_GAME_DEFINITION, BigTwoGame } from "../../server/src/games/big-two/runtime/bigTwoGame";
import { Room } from "../../server/src/platform/domain";
import { validatePlay } from "../../shared/games/big-two/cardLogic";
import type { Card } from "../../shared/games/big-two/types";
import type { BotLevel } from "../../shared/platform/types";
import type { BigTwoSnapshot } from "../../shared/games/big-two/v2BigTwo";
import { PublicHistory, shapes, strategyFeatures } from "./strategyFeatures";

function mask(cards: Card[]) {
  const bits = Array<number>(52).fill(0);
  for (const card of cards) bits[strength(card)] = 1;
  return bits;
}

function previous(view: BigTwoSnapshot) {
  return view.freeTurn ? null : view.centerPile.at(-1)?.cards ?? null;
}

// Only the acting viewer snapshot enters the encoder. Relative seat 1 acts next.
function encode(view: BigTwoSnapshot, history?: PublicHistory) {
  const seat = Number(view.currentTurn);
  const played = Array<number>(4 * 52).fill(0);
  const order = Array<number>(52).fill(0);
  view.centerPile.forEach(({ userId, cards }, index) => {
    const relative = (Number(userId) - seat + 4) % 4;
    for (const card of cards) {
      played[relative * 52 + strength(card)] = 1;
      order[strength(card)] = (index + 1) / 52;
    }
  });
  const last = previous(view);
  const counts = view.playerCardCounts.map((_, i) => view.playerCardCounts[(seat + i) % 4].count / 13);
  const state = [...mask(view.hand), ...played, ...order, ...mask(last ?? []), ...counts,
    +view.firstTurn, +view.freeTurn, last ? view.passedUserIds.length / 3 : 0];

  const moves: BotMove[] = [];
  const candidates: number[][] = [];
  const plan = planHand(view.hand);
  const extra = history && strategyFeatures(view, history, plan, order, last);
  if (extra) state.push(...extra.state);
  for (const { cards, combo, high, mask: bits } of plan.groups) {
    if (!validatePlay(cards, last, view.firstTurn).valid) continue;
    moves.push({ action: "play", cards });
    candidates.push([...mask(cards), cards.length / 5, high / 51,
      ...shapes.map(shape => +(shape === combo.type)), 0, ...(extra?.candidate(bits, cards) ?? [])]);
  }
  if (last) {
    moves.push({ action: "pass" });
    candidates.push([...Array<number>(52 + 2 + shapes.length).fill(0), 1, ...(extra?.candidate(0) ?? [])]);
  }
  if (!moves.length) throw new Error("No legal move");
  return { moves, observation: { seat, state, candidates } };
}

function key(move: BotMove) {
  return move.action === "pass" ? "pass" : move.cards.map(strength).sort((a, b) => a - b).join(",");
}

export function createRound(seed: number) {
  const member = (memberId: string) => ({ memberId, displayName: memberId });
  const room = new Room({ roomId: "offline", name: "Training", creator: member("0"),
    selectedGame: BIG_TWO_GAME_DEFINITION });
  for (const id of ["1", "2", "3"]) room.addMember(member(id), "AUTO_SEAT");

  // The production deal uses Math.random. Scope the seed to this synchronous
  // construction in the isolated Node process. All seats are externally driven.
  const original = Math.random;
  try {
    Math.random = seededRandom(seed);
    return new BigTwoGame(room, { botLevel: "easy" });
  } finally {
    Math.random = original;
  }
}

type RewardMode = "winner" | "rank" | "cards";

// A tie shares both the payout and the mean rank of the occupied places.
export function terminalOutcome(remaining: number[], mode: RewardMode = "winner") {
  const winner = remaining.indexOf(0);
  const payouts = mode === "rank" ? [5, 1, 0, -1] : [3, -1, -1, -1];
  const total = remaining.reduce((sum, n) => sum + n, 0);
  const rewards: number[] = [];
  const ranks = remaining.map(count => {
    const ahead = remaining.filter(n => n < count).length;
    const tied = remaining.filter(n => n === count).length;
    const pool = payouts.slice(ahead, ahead + tied);
    rewards.push(mode === "cards" ? (count === 0 ? total : -count)
      : pool.reduce((sum, value) => sum + value, 0) / tied);
    return ahead + (tied + 1) / 2;
  });
  return { rewards, outcome: { winner, remaining, ranks } };
}

export class Episode {
  private readonly game: BigTwoGame;
  private view: BigTwoSnapshot;
  private decision: ReturnType<typeof encode>;
  private readonly history?: PublicHistory;

  constructor(seed: number, private readonly rewardMode: RewardMode = "winner", version: 1 | 2 = 1) {
    if (version === 2) this.history = new PublicHistory();
    this.game = createRound(seed);
    this.view = this.game.snapshot(this.game.snapshot("observer").currentTurn);
    this.decision = encode(this.view, this.history);
  }

  get observation() {
    if (this.game.roundOver) throw new Error("Finished episode");
    return this.decision.observation;
  }

  private teacher(level: BotLevel) {
    const view = this.view;
    const lastPlayed = previous(view);
    const move = calcBotMove({ level, hand: view.hand, centerPile: view.centerPile,
      actorSeat: this.observation.seat, turnOrder: view.playerCardCounts, lastPlayed,
      passes: lastPlayed ? view.passedUserIds.length : 0, isFirstTurn: view.firstTurn });
    const chosen = key(move);
    return this.decision.moves.findIndex(candidate => key(candidate) === chosen);
  }

  step(choice: number | BotLevel) {
    const { seat } = this.observation;
    const action = typeof choice === "number" ? choice : this.teacher(choice);
    const move = this.decision.moves[action];
    if (!Number.isInteger(action) || !move) throw new Error("Illegal candidate index");
    const { currentTurn, runtimeId, round, turn } = this.view;
    if (!this.game.act(currentTurn, { roomId: "offline", runtimeId, round, turn, ...move })) {
      throw new Error("Runtime rejected candidate");
    }
    if (this.game.roundOver) {
      const remaining = this.game.snapshot("observer").playerCardCounts.map(p => p.count);
      this.game.dispose();
      return { action, ...terminalOutcome(remaining, this.rewardMode), next: null };
    }
    // Every four actions must include a play, and at most 52 cards can be played.
    if (turn + 1 >= 208) throw new Error("Round failed to terminate");
    this.history?.record(seat, move.action === "play" ? move.cards : undefined);
    this.view = this.game.snapshot(String((seat + 1) % 4));
    if (this.view.currentTurn !== String((seat + 1) % 4)) throw new Error("Unexpected actor");
    this.decision = encode(this.view, this.history);
    return { action, rewards: [0, 0, 0, 0], next: this.observation };
  }
}
