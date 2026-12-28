import type { MahjongAction } from "../../../../../shared/games/mahjong/v2Mahjong";
import type { Seat } from "../rules/tiles";
import type { ScoringRules } from "../rules/scoring";
import type { MahjongHand } from "../runtime/hand";

type Position = { runtimeId: string; handNumber: number; revision: number; seat: Seat };
export type BotRules = { scoring: ScoringRules; flowersEnabled: boolean };
export type BotTurn = Position & {
  hand: ReturnType<MahjongHand["view"]>;
  actions: MahjongAction[];
  roundWind: number;
  dealer: Seat;
  rules?: BotRules;
};
export type BotChoice = Position & { index: number };
export type MahjongStrategy = (turn: BotTurn) => BotChoice;

// Always project the acting seat, never a spectator's shared hands.
export function botTurn(hand: MahjongHand, position: Position, now: number, roundWind: number, dealer: Seat, rules?: BotRules): BotTurn {
  const { runtimeId, handNumber, revision, seat } = position;
  return { runtimeId, handNumber, revision, seat, roundWind, dealer,
    hand: hand.view(seat, now), actions: hand.legalActions(seat, now),
    ...(rules && {rules:structuredClone(rules)}) };
}

// Resolve against the untouched current offer, never a strategy-supplied tile.
export function resolveChoice(current: BotTurn, choice: BotChoice): MahjongAction | undefined {
  if (choice.runtimeId !== current.runtimeId || choice.handNumber !== current.handNumber ||
      choice.revision !== current.revision || choice.seat !== current.seat ||
      !Number.isInteger(choice.index) || choice.index < 0 || choice.index >= current.actions.length) return;
  return current.actions[choice.index];
}
