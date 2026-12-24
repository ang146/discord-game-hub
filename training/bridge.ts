import { createInterface } from "node:readline";
import { isBotLevel } from "../shared/types";
import { Episode } from "./environment";

// Local JSON lines. Each batch keeps its original slot until the next reset.
let games: Episode[] = [];
createInterface({ input: process.stdin }).on("line", line => {
  const { seeds, choices, reward = "winner", version = 1 } = JSON.parse(line);
  if (Array.isArray(seeds)) {
    if (!seeds.length || seeds.length > 64 || !seeds.every(Number.isSafeInteger)) {
      throw new Error("Invalid seed batch");
    }
    if (reward !== "winner" && reward !== "rank") throw new Error("Invalid reward mode");
    if (version !== 1 && version !== 2) throw new Error("Invalid feature version");
    games = seeds.map(seed => new Episode(seed, reward, version));
    console.log(JSON.stringify(games.map(game => game.observation)));
    return;
  }
  if (!Array.isArray(choices) || choices.length !== games.length) throw new Error("Invalid batch");
  console.log(JSON.stringify(games.map((game, i) => {
    const choice = choices[i];
    if (choice === null) return null;
    if (typeof choice !== "number" && !isBotLevel(choice)) throw new Error("Invalid choice");
    return game.step(choice);
  })));
});
