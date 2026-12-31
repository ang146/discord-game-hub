export type GameDefinition = Readonly<{
  gameId: string;
  displayName: string;
  minHumanPlayers: number;
  maxPlayers: number;
  /** Only games explicitly opting in may assign more than one seat to an account. */
  allowMultipleSeats?: boolean;
}>;

/**
 * Room coordinates seat changes with its runtime. Game-specific state
 * and behavior belong to the concrete runtime.
 */
export interface GameRuntime<View = unknown> {
  readonly runtimeId: string;
  readonly gameId: string;
  readonly intermission: boolean;
  readonly shouldEnd: boolean;
  readonly deadline: number | null;
  advance(): void;
  dispose(): void;
  act(userId: string, request: unknown): boolean;
  snapshot(viewerId: string, sharing?: ReadonlySet<string>): View;
  onSeatChange?(): void;
  /** Active games may explicitly admit targeted seat changes during a legal phase. */
  canChangeSeats?(): boolean;
  /** Keep a detached empty runtime alive solely to complete locked settlement. */
  readonly retainWhileEmpty?: boolean;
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
