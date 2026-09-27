export type PlatformApplicationErrorCode =
  | "ROOM_NOT_FOUND"
  | "ROOM_ALREADY_EXISTS"
  | "ALREADY_IN_ROOM"
  | "NOT_ROOM_MEMBER"
  | "NOT_HOST"
  | "SEAT_UNAVAILABLE"
  | "INVALID_GAME"
  | "INVALID_OPERATION";

export class PlatformApplicationError extends Error {
  readonly code: PlatformApplicationErrorCode;

  constructor(code: PlatformApplicationErrorCode, message: string) {
    super(message);
    this.name = "PlatformApplicationError";
    this.code = code;
  }
}
