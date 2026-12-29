import { zhHK } from "../shared/i18n/messages";
import type { useMessages } from "../shared/i18n/locale";
import type { V2GameDefinitionSnapshot } from "./types";
export function gameName(game: V2GameDefinitionSnapshot, t: ReturnType<typeof useMessages>) {
  return game.gameId === "big-two" ? t.game : game.gameId === "mahjong" ? t.mahjong : game.gameId === "blackjack" ? (t === zhHK ? "21點" : "Blackjack") : game.displayName;
}
