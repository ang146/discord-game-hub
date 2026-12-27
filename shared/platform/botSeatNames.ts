export const BOT_SEAT_NAMES = ["Bot Alice", "Bot Bob", "Bot Carol", "Bot Dave"] as const;

export function botSeatName(seat: number): string {
  return BOT_SEAT_NAMES[seat] ?? `Bot ${seat + 1}`;
}
