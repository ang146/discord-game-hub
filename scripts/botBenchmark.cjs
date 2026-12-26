// Run after building the server. This optional benchmark never starts the app.
const { execFileSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const { calcBotMove } = require("../server/dist/server/src/games/big-two/bot/botLogic");
const { seededRandom, SAMPLES, search } = require("../server/dist/server/src/games/big-two/bot/botSearch");
const { validatePlay } = require("../server/dist/shared/games/big-two/cardLogic");
const { deal } = require("../server/dist/server/src/games/big-two/rules/deal");
const { BOT_LEVELS } = require("../server/dist/shared/games/big-two/v2BigTwo");

// Compile the pinned pre-change policy into ignored dist, next to the same rules.
function baseline() {
  const ts = require("typescript");
  const source = execFileSync("git", ["show", "94cabccccd197d0a3004547dc568752e4619360b:server/src/botLogic.ts"], { encoding: "utf8" });
  const file = join(__dirname, "../server/dist/server/src/baseline.cjs");
  writeFileSync(file, ts.transpileModule(source.replaceAll("../../shared/cardLogic", "../../shared/games/big-two/cardLogic"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText);
  return require(file).calcBotMove;
}

const [n = "10", start = "1", ...filters] = process.argv.slice(2);
const deals = Number(n);
const seed = Number(start);
assert(Number.isSafeInteger(deals) && deals > 0 && Number.isSafeInteger(seed));
const players = Array.from({ length: 4 }, (_, i) => ({ userId: String(i) }));
function fixture(index) {
  const original = Math.random;
  try {
    // Scope deterministic randomness to the production deal only.
    Math.random = seededRandom(index);
    return [...deal(players).values()];
  } finally {
    Math.random = original;
  }
}
const hands = Array.from({ length: deals }, (_, i) => fixture(seed + i));
const times = new Map();
const key = c => c.rank + c.suit;
function latency(label, values) {
  values.sort((a, b) => a - b);
  const ms = [0.5, 0.95, 1].map(q => values[Math.ceil(q * values.length) - 1].toFixed(3));
  console.log(label, values.length, "p50/p95/max ms", ...ms);
}

// Profile full-hand searches in the same cooperative batches as the runtime.
async function profile() {
  const setup = [], batches = [], total = [];
  for (const initial of hands) {
    const actorSeat = initial.findIndex(hand => hand.some(c => key(c) === "3♦"));
    const ctx = { hand: initial[actorSeat], lastPlayed: null, isFirstTurn: true, level: "hard",
      actorSeat, passes: 0, turnOrder: players.map(p => ({ ...p, count: 13 })), centerPile: [] };
    const start = performance.now();
    const simulation = search(ctx);
    if (!simulation) continue;
    setup.push(performance.now() - start);
    let more;
    do {
      await new Promise(resolve => setImmediate(resolve));
      const before = performance.now();
      more = simulation.batch();
      batches.push(performance.now() - before);
    } while (more);
    assert.equal(simulation.completed(), SAMPLES);
    total.push(performance.now() - start);
  }
  if (total.length) {
    latency("setup", setup);
    latency("batch", batches);
    latency("total", total);
  }
  console.log("forced openings skipped", deals - total.length);
}
if (filters[0] === "profile") return profile();

let old;
function round(initial, seats) {
  const remaining = initial.map(hand => hand.slice());
  const centerPile = [];
  let actorSeat = remaining.findIndex(hand => hand.some(c => key(c) === "3♦"));
  let lastPlayed = null;
  let passes = 0;
  for (let turn = 0; turn < 208; turn++) {
    const hand = remaining[actorSeat];
    const turnOrder = players.map(({ userId }, i) => ({ userId, count: remaining[i].length }));
    const label = seats[actorSeat];
    const legacy = label.startsWith("old-");
    const level = label.replace("old-", "");
    const policy = legacy ? (old ??= baseline()) : calcBotMove;
    const ctx = { hand, lastPlayed, isFirstTurn: !turn, level, actorSeat, passes, turnOrder, centerPile };
    if (legacy) ctx.opponentCounts = turnOrder;
    const t = performance.now();
    const move = policy(ctx);
    if (!times.has(label)) times.set(label, []);
    times.get(label).push(performance.now() - t);
    if (move.action === "pass") {
      assert(lastPlayed && turn > 0, "pass without previous play");
      if (++passes === 3) {
        lastPlayed = null;
        passes = 0;
      }
    } else {
      assert.equal(move.action, "play");
      assert(validatePlay(move.cards, lastPlayed, !turn).valid, "illegal play by " + label);
      for (const card of move.cards) {
        const index = hand.findIndex(c => key(c) === key(card));
        assert(index >= 0, "missing or duplicate card");
        hand.splice(index, 1);
      }
      if (!hand.length) return { winner: label, actions: turn + 1 };
      lastPlayed = move.cards;
      centerPile.push({ userId: players[actorSeat].userId, cards: lastPlayed });
      passes = 0;
    }
    actorSeat = (actorSeat + 1) % 4;
  }
  throw new Error("Round stalled");
}

// Each level takes each seat equally often, in both directions of play.
function permutations(values) {
  if (!values.length) return [[]];
  return [...new Set(values)].flatMap(first => {
    const rest = values.slice();
    rest.splice(rest.indexOf(first), 1);
    return permutations(rest).map(row => [first, ...row]);
  });
}
function alternating(a, b) {
  return [[a, b, a, b], [b, a, b, a]];
}
const matches = { mixed: permutations(BOT_LEVELS) };
// Preserve the historical pre-010 policy as a comparison, by strategy lineage.
const historical = { easy: "easy", normal: "hard", hard: "professional" };
for (const [i, level] of BOT_LEVELS.entries()) {
  if (i) matches[level] = alternating(BOT_LEVELS[i - 1], level);
  if (historical[level]) matches["old-" + level] = alternating("old-" + historical[level], level);
}
console.log({ seed, deals, samples: SAMPLES });
for (const name of filters.length ? filters : Object.keys(matches)) {
  const lineups = matches[name];
  assert(Array.isArray(lineups));
  const labels = [...new Set(lineups.flat())];
  const rotations = lineups.length;
  for (const lineup of lineups) assert.equal(lineup.length, players.length);
  for (const label of labels) {
    for (const seat of players.keys()) {
      assert.equal(lineups.filter(row => row[seat] === label).length, rotations / labels.length);
    }
  }
  const wins = Object.fromEntries(labels.map(l => [l, 0]));
  const shares = Object.fromEntries(labels.map(l => [l, []]));
  let actions = 0;
  for (const initial of hands) {
    const winners = [];
    for (const lineup of lineups) {
      const { winner, actions: turns } = round(initial, lineup);
      wins[winner]++;
      winners.push(winner);
      actions += turns;
    }
    for (const l of labels) shares[l].push(winners.filter(w => w === l).length / rotations);
  }
  // Treat each original deal as one cluster, not its rotations as independent.
  const rounds = deals * rotations;
  const results = labels.map(label => {
    const mean = wins[label] / rounds;
    const variance = shares[label].reduce((s, x) => s + (x - mean) ** 2, 0) / (deals - 1);
    return [label, wins[label], (mean * 100).toFixed(1), deals > 1 ? (196 * Math.sqrt(variance / deals)).toFixed(1) : null];
  });
  console.log(JSON.stringify({ name, rounds, actions, results }));
}
for (const [label, values] of times) latency(label, values);
