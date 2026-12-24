export type GameDefinition = Readonly<{
  gameId: string;
  displayName: string;
  minHumanPlayers: number;
  maxPlayers: number;
}>;

export const BIG_TWO_GAME_DEFINITION: GameDefinition = Object.freeze({
  gameId: "big-two",
  displayName: "Big Two",
  minHumanPlayers: 1,
  maxPlayers: 4,
});

/**
 * Room coordinates seat changes with its runtime. Game-specific state
 * and behavior belong to the concrete runtime.
 */
export interface GameRuntime {
  readonly runtimeId: string;
  readonly intermission?: boolean;
  onSeatChange?(): void;
  readonly gameId: string;
}

export function assertValidGameDefinition(game: GameDefinition): void {
  if (!game.gameId.trim()) throw new Error("Game ID is required");
  if (!game.displayName.trim()) throw new Error("Game display name is required");
  if (!Number.isInteger(game.minHumanPlayers) || game.minHumanPlayers < 1) {
    throw new Error("Game minimum human players must be a positive integer");
  }
  if (!Number.isInteger(game.maxPlayers) || game.maxPlayers < game.minHumanPlayers) {
    throw new Error(
      "Game maximum players must be an integer at least as large as its minimum human players",
    );
  }
}
