import { RANKS, SUITS, type Card } from "../../../../../shared/games/big-two/types";
import type { BigTwoRequest } from "../../../../../shared/games/big-two/v2BigTwo";

function record(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

// Shared by the socket parser and the runtime so direct callers cannot bypass validation.
export function readBigTwoRequest(value: unknown): BigTwoRequest | null {
  if (!record(value)) return null;
  const { roomId, runtimeId, round, turn, action, cards } = value;
  const fields = ["roomId", "runtimeId", "round", "turn", "action"];
  if (action === "play") fields.push("cards");
  if (!exactKeys(value, fields)) return null;
  if (typeof roomId !== "string" || !roomId.trim() || typeof runtimeId !== "string" || !runtimeId.trim() ||
      typeof round !== "number" || !Number.isSafeInteger(round) ||
      typeof turn !== "number" || !Number.isSafeInteger(turn)) return null;
  const target = { roomId, runtimeId, round, turn };
  if (action === "next" || action === "pass") return { ...target, action };
  if (action !== "play" || !Array.isArray(cards) || ![1, 2, 3, 5].includes(cards.length)) return null;
  const parsed: Card[] = [];
  for (const card of cards) {
    if (!record(card) || !exactKeys(card, ["rank", "suit"])) return null;
    const rank = RANKS.find(r => r === card.rank);
    const suit = SUITS.find(s => s === card.suit);
    if (!rank || !suit) return null;
    parsed.push({ rank, suit });
  }
  return { ...target, action, cards: parsed };
}
