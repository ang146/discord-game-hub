import { RANKS, SUITS, type Card } from "../../../../../shared/types";
import type { BigTwoRequest } from "../../../../../shared/v2BigTwo";
import type { JsonObject, JsonValue } from "../../application";
import type {
  ChangeSelectedGameRequest,
  CreateRoomRequest,
  JoinRoomRequest,
  ListRoomsRequest,
  RoomRequest,
  SetReadyRequest,
  TakeSeatRequest,
  TransferHostRequest,
  UpdatePreGameConfigRequest,
} from "./contracts";

export class TransportPayloadValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransportPayloadValidationError";
  }
}

export function parseListRoomsRequest(payload: unknown): ListRoomsRequest {
  const request = requireObject(payload);
  requireExactKeys(request, []);
  return {};
}

export function parseCreateRoomRequest(payload: unknown): CreateRoomRequest {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId", "roomName"], ["gameId"]);

  const gameId = optionalNonEmptyString(request, "gameId");
  return {
    roomId: requireNonEmptyString(request, "roomId"),
    roomName: requireNonEmptyString(request, "roomName"),
    ...(gameId === undefined ? {} : { gameId }),
  };
}

export function parseRoomRequest(payload: unknown): RoomRequest {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId"]);
  return { roomId: requireNonEmptyString(request, "roomId") };
}

export function parseTakeSeatRequest(payload: unknown): TakeSeatRequest {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId"], ["seatNumber"]);
  const roomId = requireNonEmptyString(request, "roomId");
  if (!Object.prototype.hasOwnProperty.call(request, "seatNumber")) return { roomId };
  const { seatNumber } = request;
  if (typeof seatNumber !== "number" || !Number.isSafeInteger(seatNumber) || seatNumber < 1) {
    throw new TransportPayloadValidationError("seatNumber must be a positive integer");
  }
  return { roomId, seatNumber };
}

export function parseJoinRoomRequest(payload: unknown): JoinRoomRequest {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId", "preference"]);
  const preference = request.preference;
  if (preference !== "AUTO_SEAT" && preference !== "SPECTATE") {
    throw new TransportPayloadValidationError(
      "preference must be AUTO_SEAT or SPECTATE",
    );
  }

  return {
    roomId: requireNonEmptyString(request, "roomId"),
    preference,
  };
}

export function parseSetReadyRequest(payload: unknown): SetReadyRequest {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId", "ready"]);
  if (typeof request.ready !== "boolean") {
    throw new TransportPayloadValidationError("ready must be a boolean");
  }

  return {
    roomId: requireNonEmptyString(request, "roomId"),
    ready: request.ready,
  };
}

export function parseTransferHostRequest(payload: unknown): TransferHostRequest {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId", "newHostUserId"]);
  return {
    roomId: requireNonEmptyString(request, "roomId"),
    newHostUserId: requireNonEmptyString(request, "newHostUserId"),
  };
}

export function parseChangeSelectedGameRequest(
  payload: unknown,
): ChangeSelectedGameRequest {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId", "gameId"]);
  return {
    roomId: requireNonEmptyString(request, "roomId"),
    gameId: requireNonEmptyString(request, "gameId"),
  };
}

export function parseUpdatePreGameConfigRequest(
  payload: unknown,
): UpdatePreGameConfigRequest {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId", "configuration"]);
  if (!isPlainObject(request.configuration)) {
    throw new TransportPayloadValidationError(
      "configuration must be a JSON-safe object",
    );
  }

  assertJsonObject(request.configuration);
  return {
    roomId: requireNonEmptyString(request, "roomId"),
    configuration: request.configuration,
  };
}

function requireObject(value: unknown): Record<string, unknown> {
  if (!isPlainObject(value)) {
    throw new TransportPayloadValidationError("request must be an object");
  }
  return value;
}

function requireExactKeys(
  value: Record<string, unknown>,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): void {
  const allowed = new Set([...requiredKeys, ...optionalKeys]);
  const unexpectedKey = Object.keys(value).find((key) => !allowed.has(key));
  if (unexpectedKey !== undefined) {
    throw new TransportPayloadValidationError(
      `request contains unsupported field: ${unexpectedKey}`,
    );
  }

  const missingKey = requiredKeys.find(
    (key) => !Object.prototype.hasOwnProperty.call(value, key),
  );
  if (missingKey !== undefined) {
    throw new TransportPayloadValidationError(
      `request is missing required field: ${missingKey}`,
    );
  }
}

function requireNonEmptyString(
  value: Record<string, unknown>,
  key: string,
): string {
  const field = value[key];
  if (typeof field !== "string" || field.trim().length === 0) {
    throw new TransportPayloadValidationError(
      `${key} must be a non-empty string`,
    );
  }
  return field;
}

function optionalNonEmptyString(
  value: Record<string, unknown>,
  key: string,
): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(value, key)) return undefined;
  return requireNonEmptyString(value, key);
}

function assertJsonObject(value: Record<string, unknown>): asserts value is JsonObject {
  assertJsonValue(value, new Set<object>());
}

function assertJsonValue(
  value: unknown,
  activeObjects: Set<object>,
): asserts value is JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return;
  }

  if (typeof value !== "object") {
    throw new TransportPayloadValidationError(
      "configuration must contain only JSON-safe values",
    );
  }

  if (activeObjects.has(value)) {
    throw new TransportPayloadValidationError(
      "configuration must not contain circular references",
    );
  }

  if (!Array.isArray(value) && !isPlainObject(value)) {
    throw new TransportPayloadValidationError(
      "configuration must contain only JSON-safe values",
    );
  }

  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw new TransportPayloadValidationError(
      "configuration must contain only JSON-safe keys",
    );
  }

  activeObjects.add(value);
  const entries = Array.isArray(value) ? value : Object.values(value);
  for (let index = 0; index < entries.length; index += 1) {
    if (Array.isArray(value) && !Object.prototype.hasOwnProperty.call(value, index)) {
      throw new TransportPayloadValidationError(
        "configuration arrays must not contain empty slots",
      );
    }
    assertJsonValue(entries[index], activeObjects);
  }
  activeObjects.delete(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function parseBigTwoRequest(payload: unknown): BigTwoRequest {
  const request = requireObject(payload);
  const { action, round, turn, cards } = request;
  requireExactKeys(request, ["roomId", "runtimeId", "round", "turn", "action",
    ...(action === "play" ? ["cards"] : [])]);
  if (typeof round !== "number" || typeof turn !== "number" ||
      !Number.isSafeInteger(round) || !Number.isSafeInteger(turn)) {
    throw new TransportPayloadValidationError("Invalid round or turn");
  }
  const target = {
    roomId: requireNonEmptyString(request, "roomId"),
    runtimeId: requireNonEmptyString(request, "runtimeId"), round, turn,
  };
  if (action === "next" || action === "pass") return { ...target, action };
  if (action !== "play" || !Array.isArray(cards) || ![1, 2, 3, 5].includes(cards.length)) {
    throw new TransportPayloadValidationError("Invalid Big Two action");
  }
  const parsed = Array.from(cards, value => {
    const card = requireObject(value);
    requireExactKeys(card, ["rank", "suit"]);
    const rank = RANKS.find(r => r === card.rank);
    const suit = SUITS.find(s => s === card.suit);
    if (!rank || !suit) throw new TransportPayloadValidationError("Invalid card");
    return { rank, suit } satisfies Card;
  });
  return { ...target, action, cards: parsed };
}
