import type { MahjongRequest } from "../../../../../shared/games/mahjong/v2Mahjong";
import { readBigTwoRequest } from "../../../games/big-two/runtime/bigTwoRequest";
import type { BigTwoRequest } from "../../../../../shared/games/big-two/v2BigTwo";
import type { JsonObject, JsonValue } from "../../application";
import type {
  ChangeSelectedGameRequest,
  CreateRoomRequest,
  JoinRoomRequest,
  ListRoomsRequest,
  RoomRequest,
  SetReadyRequest,
  TakeSeatRequest,
  LeaveSeatRequest,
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
  requireExactKeys(request, ["roomId", "roomName"], ["gameId", "configuration"]);

  const gameId = optionalNonEmptyString(request, "gameId");
  return {
    roomId: requireNonEmptyString(request, "roomId"),
    roomName: requireNonEmptyString(request, "roomName"),
    ...(gameId === undefined ? {} : { gameId }),
    ...optionalConfiguration(request),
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

export function parseLeaveSeatRequest(payload: unknown): LeaveSeatRequest {
  const request = parseTakeSeatRequest(payload);
  if (request.seatNumber === undefined) throw new TransportPayloadValidationError("seatNumber is required");
  return { roomId: request.roomId, seatNumber: request.seatNumber };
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

export function parseScoreVisibilityRequest(payload: unknown) {
  const request = requireObject(payload);
  requireExactKeys(request, ["scorePublic"]);
  if (typeof request.scorePublic !== "boolean") throw new TransportPayloadValidationError("scorePublic must be a boolean");
  return { scorePublic: request.scorePublic };
}

export function parseSpectatorSharingRequest(payload: unknown) {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId", "enabled"]);
  if (typeof request.enabled !== "boolean") {
    throw new TransportPayloadValidationError("enabled must be a boolean");
  }
  return { roomId: requireNonEmptyString(request, "roomId"), enabled: request.enabled };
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
  requireExactKeys(request, ["roomId", "gameId"], ["configuration"]);
  return {
    roomId: requireNonEmptyString(request, "roomId"),
    gameId: requireNonEmptyString(request, "gameId"),
    ...optionalConfiguration(request),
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

function optionalConfiguration(request: Record<string, unknown>): { configuration?: JsonObject } {
  if (!Object.prototype.hasOwnProperty.call(request, "configuration")) return {};
  if (!isPlainObject(request.configuration)) throw new TransportPayloadValidationError("configuration must be a JSON-safe object");
  assertJsonObject(request.configuration);
  return { configuration: request.configuration };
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
  const request = readBigTwoRequest(payload);
  if (!request) throw new TransportPayloadValidationError("Invalid Big Two action");
  return request;
}

function parseMahjongAction(payload: unknown): MahjongRequest["action"] {
  const action = requireObject(payload);
  const { kind, tile, first } = action;
  switch (kind) {
    case "discard": case "declareKong":
      requireExactKeys(action, kind === "declareKong" && "kongType" in action ? ["kind","tile","kongType"] : ["kind","tile"]);
      if ("kongType" in action && action.kongType !== "concealed" && action.kongType !== "added") break;
      if (typeof tile === "number" && Number.isInteger(tile) && tile >= 0 && tile < 34) return { kind, tile };
      break;
    case "chow":
      requireExactKeys(action, ["kind","first"]);
      if (typeof first === "number" && Number.isInteger(first) && first >= 0 && first < 27) return { kind, first };
      break;
    case "draw": case "selfDraw": case "pass": case "takeSeven": case "replaceSeven":
    case "pung": case "kong": case "win": case "skipFinalRanking":
      requireExactKeys(action, ["kind"]);
      return { kind };
  }
  throw new TransportPayloadValidationError("Invalid Mahjong action");
}

export function parseMahjongRequest(payload: unknown): MahjongRequest {
  const request = requireObject(payload);
  requireExactKeys(request, ["roomId","runtimeId","handNumber","revision","action"]);
  const { handNumber, revision } = request;
  if (typeof handNumber !== "number" || !Number.isSafeInteger(handNumber) || handNumber < 1 ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) {
    throw new TransportPayloadValidationError("Invalid Mahjong revision");
  }
  return {
    roomId: requireNonEmptyString(request, "roomId"),
    runtimeId: requireNonEmptyString(request, "runtimeId"),
    handNumber, revision, action: parseMahjongAction(request.action),
  };
}
