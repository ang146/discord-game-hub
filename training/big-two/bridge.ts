import { createInterface } from "node:readline";
import { isBotLevel } from "../../shared/platform/types";
import { Episode } from "./environment";

// Local JSON lines. Each batch keeps its original slot until the next reset.
let games: Episode[] = [];
let controllers: ReturnType<typeof readLineup>[] | undefined;

function readLineup(value: unknown) {
  if (!Array.isArray(value) || value.length !== 4 || !value.includes(null)) {
    throw new Error("Invalid lineup");
  }
  return value.map(level => {
    if (level !== null && !isBotLevel(level)) throw new Error("Invalid external seat");
    return level;
  });
}

// In parallel rollouts keep all external turns local. Only the next
// learner's observation (or the terminal outcome) crosses the pipe.
function advance(game: Episode, index: number, action?: number) {
  let result = action === undefined ? undefined : game.step(action);
  let external = 0;
  while (result?.next !== null) {
    const obs = game.observation;
    const level = controllers![index][obs.seat];
    if (level === null) return { next: obs, external };
    result = game.step(level);
    external++;
  }
  return { ...result, external };
}

createInterface({ input: process.stdin }).on("line", line => {
  const { seeds, choices, reward = "winner", version = 1, lineups } = JSON.parse(line);
  if (Array.isArray(seeds)) {
    if (!seeds.length || seeds.length > 64 || !seeds.every(Number.isSafeInteger)) {
      throw new Error("Invalid seed batch");
    }
    if (reward !== "winner" && reward !== "rank" && reward !== "cards") throw new Error("Invalid reward mode");
    if (version !== 1 && version !== 2) throw new Error("Invalid feature version");
    games = seeds.map(seed => new Episode(seed, reward, version));
    controllers = lineups?.map(readLineup);
    if (controllers && controllers.length !== games.length) throw new Error("Lineup count mismatch");
    console.log(JSON.stringify(games.map((game, i) => controllers ? advance(game, i) : game.observation)));
    return;
  }
  if (!Array.isArray(choices) || choices.length !== games.length) throw new Error("Invalid batch");
  console.log(JSON.stringify(games.map((game, i) => {
    const choice = choices[i];
    if (choice === null) return null;
    if (controllers) {
      if (!Number.isInteger(choice)) throw new Error("Expected candidate index");
      return advance(game, i, choice);
    }
    if (typeof choice !== "number" && !isBotLevel(choice)) throw new Error("Invalid choice");
    return game.step(choice);
  })));
});
