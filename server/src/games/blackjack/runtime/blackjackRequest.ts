import { betDenominations, blackjackSeats, blackjackSideBetKinds, type BlackjackBetArea, type BlackjackSeat, type BlackjackRequest } from "../../../../../shared/games/blackjack/types";

function record(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value: Record<string, unknown>, fields: readonly string[]): boolean {
  return Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

/** No caller may provide an identity, ledger delta, or arbitrary bet; selected seats are validated by runtime. */
export function readBlackjackRequest(value: unknown): BlackjackRequest | null {
  if (!record(value)) return null;
  const { roomId, runtimeId, roundId, kind, action, turnId, seat } = value;
  if (typeof roomId !== "string" || !roomId.trim() || typeof runtimeId !== "string" || !runtimeId.trim() ||
      typeof roundId !== "string" || !roundId.trim()) return null;
  const target = { roomId, runtimeId, roundId };
  const hasSeat = Object.hasOwn(value, "seat");
  if (hasSeat && (typeof seat !== "number" || !blackjackSeats.some(candidate => candidate === seat))) return null;
  const selectedSeat = hasSeat ? { seat: seat as BlackjackSeat } : {};
  const fields = ["roomId", "runtimeId", "roundId", "kind", "action", ...(hasSeat ? ["seat"] : [])];
  if (kind === "insurance") {
    if (!hasSeat || !exactKeys(value, fields) || (action !== "insurance" && action !== "decline" && action !== "evenMoney")) return null;
    return { ...target, kind, seat: seat as BlackjackSeat, action };
  }
  if (kind === "bet") {
    if (!exactKeys(value, fields) || !record(action)) return null;
    const hasArea = Object.hasOwn(action,"area");
    if (action.kind === "add" && exactKeys(action, ["kind", "amount", ...(hasArea?["area"]:[])]) &&
        (!hasArea || action.area === "main" || blackjackSideBetKinds.some(kind=>kind===action.area)) &&
        typeof action.amount === "number" && betDenominations.some(amount => amount === action.amount)) {
      return { ...target, ...selectedSeat, kind, action: { kind: "add", amount: action.amount, ...(hasArea?{area:action.area as BlackjackBetArea}:{}) } };
    }
    if (exactKeys(action, ["kind"]) &&
        (action.kind === "clear" || action.kind === "undo" || action.kind === "double" || action.kind === "rebet")) {
      return { ...target, ...selectedSeat, kind, action: { kind: action.kind } };
    }
    return null;
  }
  if (kind !== "act" || !exactKeys(value, [...fields, "turnId"]) ||
      typeof turnId !== "number" || !Number.isSafeInteger(turnId) || turnId < 1 ||
      (action !== "hit" && action !== "stand" && action !== "double" && action !== "split")) return null;
  return { ...target, ...selectedSeat, kind, action, turnId };
}
