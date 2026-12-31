import { betDenominations, type BlackjackRequest } from "../../../../../shared/games/blackjack/types";

function record(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value: Record<string, unknown>, fields: readonly string[]): boolean {
  return Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

/** Neither socket nor direct caller may provide a user/seat, ledger delta or arbitrary bet. */
export function readBlackjackRequest(value: unknown): BlackjackRequest | null {
  if (!record(value)) return null;
  const { roomId, runtimeId, roundId, kind, action, turnId } = value;
  if (typeof roomId !== "string" || !roomId.trim() || typeof runtimeId !== "string" || !runtimeId.trim() ||
      typeof roundId !== "string" || !roundId.trim()) return null;
  const target = { roomId, runtimeId, roundId };
  const fields = ["roomId", "runtimeId", "roundId", "kind", "action"];
  if (kind === "bet") {
    if (!exactKeys(value, fields) || !record(action)) return null;
    if (action.kind === "add" && exactKeys(action, ["kind", "amount"]) &&
        typeof action.amount === "number" && betDenominations.some(amount => amount === action.amount)) {
      return { ...target, kind, action: { kind: "add", amount: action.amount } };
    }
    if (exactKeys(action, ["kind"]) &&
        (action.kind === "clear" || action.kind === "undo" || action.kind === "double" || action.kind === "rebet")) {
      return { ...target, kind, action: { kind: action.kind } };
    }
    return null;
  }
  if (kind !== "act" || !exactKeys(value, [...fields, "turnId"]) ||
      typeof turnId !== "number" || !Number.isSafeInteger(turnId) || turnId < 1 ||
      (action !== "hit" && action !== "stand" && action !== "double" && action !== "split")) return null;
  return { ...target, kind, action, turnId };
}
