import { calcBotMove, type BotMove } from "../server/src/botLogic";
import { strength } from "../server/src/botModel";
import { seededRandom } from "../server/src/botSearch";
import { planHand } from "../server/src/botStrategy";
import { BIG_TWO_GAME_DEFINITION, BigTwoGame } from "../server/src/platform/bigTwoGame";
import { Room } from "../server/src/platform/domain";
import { validatePlay, type ComboRank } from "../shared/cardLogic";
import type { BotLevel, Card } from "../shared/types";
import type { BigTwoSnapshot } from "../shared/v2BigTwo";

const shapes: ComboRank[] = ["single", "pair", "triple", "straight", "flush", "fullHouse",
  "fourOfAKind", "straightFlush"];

function mask(cards: Card[]) {
  const bits = Array<number>(52).fill(0);
  for (const card of cards) bits[strength(card)] = 1;
  return bits;
}

function previous(view: BigTwoSnapshot) {
  return view.freeTurn ? null : view.centerPile.at(-1)?.cards ?? null;
}

// Only the acting viewer snapshot enters the encoder. Relative seat 1 acts next.
function encode(view: BigTwoSnapshot) {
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
  for (const { cards, combo, high } of planHand(view.hand).groups) {
    if (!validatePlay(cards, last, view.firstTurn).valid) continue;
    moves.push({ action: "play", cards });
    candidates.push([...mask(cards), cards.length / 5, high / 51,
      ...shapes.map(shape => +(shape === combo.type)), 0]);
  }
  if (last) {
    moves.push({ action: "pass" });
    candidates.push([...Array<number>(52 + 2 + shapes.length).fill(0), 1]);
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

export class Episode {
  private readonly game: BigTwoGame;
  private view: BigTwoSnapshot;
  private decision: ReturnType<typeof encode>;

  constructor(seed: number) {
    this.game = createRound(seed);
    this.view = this.game.snapshot(this.game.snapshot("observer").currentTurn);
    this.decision = encode(this.view);
  }

  get observation() {
    if (this.game.intermission) throw new Error("Finished episode");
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
    if (this.game.intermission) {
      this.game.dispose();
      return { action, rewards: [0, 1, 2, 3].map(i => i === seat ? 3 : -1), next: null };
    }
    // Every four actions must include a play, and at most 52 cards can be played.
    if (turn + 1 >= 208) throw new Error("Round failed to terminate");
    this.view = this.game.snapshot(String((seat + 1) % 4));
    if (this.view.currentTurn !== String((seat + 1) % 4)) throw new Error("Unexpected actor");
    this.decision = encode(this.view);
    return { action, rewards: [0, 0, 0, 0], next: this.observation };
  }
}
