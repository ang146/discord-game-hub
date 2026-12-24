import type { GameRuntime } from "../../server/src/platform/domain";

// No roster hook: tests can exercise the existing refusal to leave an unsupported runtime.
export const idleRuntime: GameRuntime = {
  gameId: "big-two",
  runtimeId: "runtime-1",
  intermission: false,
  shouldEnd: false,
  deadline: null,
  advance() {},
  dispose() {},
  act: () => false,
  snapshot: () => ({}),
};
