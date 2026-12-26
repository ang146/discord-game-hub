// ─── Game catalogue ───────────────────────────────────────────────────────────

export type GameId = "big-two";

export type GameInfo = {
  id: GameId;
  name: string;
  minPlayers: number;
  maxPlayers: number;
  description: string;
};

export const GAMES: GameInfo[] = [
  {
    id: "big-two",
    name: "Big Two",
    minPlayers: 2,
    maxPlayers: 4,
    description: "Classic Cantonese climbing card game",
  },
];

export const GAME_MAX_PLAYERS: Record<GameId, number> = {
  "big-two": 4,
};

// ─── Player types (discriminated union) ───────────────────────────────────────

export type PlayerType = "human" | "bot";

interface BasePlayer {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  isReady: boolean;
  type: PlayerType;
}

export interface HumanPlayer extends BasePlayer {
  type: "human";
}

export interface BotPlayer extends BasePlayer {
  type: "bot";
  botId: string;
  level: BotLevel;
}

export type Player = HumanPlayer | BotPlayer;

// ─── Room / game state ────────────────────────────────────────────────────────

export type RoomPhase = "lobby" | "inGame";

export type RoomState = {
  roomId: string;
  spectators: Player[];
  players: Player[];
  gamePlayers: Player[] | null;
  selectedGame: GameId;
  hostUserId: string;
  botsEnabled: boolean;
  botLevel: BotLevel;
  phase: RoomPhase;
  lastWinnerUserId: string | null;
};

export const BOT_LEVELS = ["easy", "normal", "hard", "professional"] as const;
export type BotLevel = typeof BOT_LEVELS[number];

export function isBotLevel(value: unknown): value is BotLevel {
  return BOT_LEVELS.some(level => level === value);
}
