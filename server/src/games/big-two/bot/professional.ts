import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isError, parseCombo, validatePlay, type ComboRank } from "../../../../../shared/games/big-two/cardLogic";
import { opponents, strength, type BotContext, type BotMove } from "./botModel";
import { planHand } from "./botStrategy";

// XavionM/Big_Two four-player v1, MIT. See professional/LICENSE and docs/BIG-TWO-TRAINING.md.
const types: ComboRank[] = ["single", "pair", "triple", "straight", "flush", "fullHouse",
  "fourOfAKind", "straightFlush"];

function loadModel() {
  const bytes = readFileSync(join(__dirname, "professional", "weights.f32"));
  if (createHash("sha256").update(bytes).digest("hex") !==
      "c3b91df6fac2988fa0430081dca7233eeafb8d0316ee5ee38b20658b1864a62e") {
    throw new Error("Invalid Professional model");
  }
  const weights = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  let offset = 0;
  function take(size: number) {
    offset += size;
    return weights.subarray(offset - size, offset);
  }
  function layer(inputs: number, outputs: number) {
    return { matrix: take(inputs * outputs), bias: take(outputs), gain: take(outputs), shift: take(outputs) };
  }
  const layers = [layer(288, 512), layer(512, 512), layer(512, 256)];
  return { layers, head: take(256), bias: take(1)[0] };
}

// Verify the packaged asset before the server can accept a game.
const model = loadModel();

function dot(weights: Float32Array, start: number, input: Float32Array) {
  let sum = 0;
  for (let i = 0; i < input.length; i++) sum += weights[start + i] * input[i];
  return sum;
}

// Each candidate goes through three Linear → LayerNorm → ReLU blocks and a scalar head.
export function score(input: Float32Array) {
  const { layers, head, bias } = model;
  for (const layer of layers) {
    const output = new Float32Array(layer.bias.length);
    let mean = 0;
    for (let i = 0; i < output.length; i++) {
      output[i] = layer.bias[i] + dot(layer.matrix, i * input.length, input);
      mean += output[i];
    }
    mean /= output.length;
    let variance = 0;
    for (const value of output) variance += (value - mean) ** 2;
    const scale = 1 / Math.sqrt(variance / output.length + 1e-5);
    for (let i = 0; i < output.length; i++) {
      output[i] = Math.max(0, (output[i] - mean) * scale * layer.gain[i] + layer.shift[i]);
    }
    input = output;
  }
  return bias + dot(head, 0, input);
}

// 225 public/own-state values. The unseen mask is a single pool, never split by opponent.
export function stateFeatures(ctx: BotContext) {
  const state = new Float32Array(225);
  state.fill(1, 104, 156);
  for (const card of ctx.hand) {
    state[strength(card)] = 1;
    state[104 + strength(card)] = 0;
  }
  for (const play of ctx.centerPile) {
    for (const card of play.cards) {
      state[52 + strength(card)] = 1;
      state[104 + strength(card)] = 0;
    }
  }
  if (ctx.lastPlayed?.length) {
    const combo = parseCombo(ctx.lastPlayed);
    if (isError(combo)) throw new Error("Invalid previous play");
    for (const card of ctx.lastPlayed) state[156 + strength(card)] = 1;
    state[209 + types.indexOf(combo.type)] = 1;
  } else {
    state[208] = state[224] = 1;
  }
  state[217] = ctx.hand.length / 13;
  opponents(ctx).forEach((player, i) => { state[218 + i] = player.count / 13; });
  state[223] = 1; // Four-player table
  return state;
}

export function actionFeatures(state: Float32Array, move: BotMove) {
  const row = new Float32Array(288);
  row.set(state);
  if (move.action === "pass") {
    row[277] = row[287] = 1;
  } else {
    const combo = parseCombo(move.cards);
    if (isError(combo)) throw new Error("Invalid candidate");
    for (const card of move.cards) row[225 + strength(card)] = 1;
    row[278 + types.indexOf(combo.type)] = 1;
    row[286] = move.cards.length / 5;
  }
  return row;
}

// Reuse the local rules for both eligibility and immediate wins. Yield between
// candidates so a rare hand with many five-card combinations cannot monopolize Node.
export function professionalSearch(ctx: BotContext) {
  const win = validatePlay(ctx.hand, ctx.lastPlayed, ctx.isFirstTurn).valid;
  const moves: BotMove[] = [];
  if (win) {
    moves.push({ action: "play", cards: ctx.hand });
  } else {
    for (const { cards } of planHand(ctx.hand).groups) {
      if (validatePlay(cards, ctx.lastPlayed, ctx.isFirstTurn).valid) moves.push({ action: "play", cards });
    }
    if (ctx.lastPlayed?.length) moves.push({ action: "pass" });
  }
  if (!moves.length) throw new Error("No legal Professional move");
  const state = stateFeatures(ctx);
  let best = moves[0];
  let maximum = -Infinity;
  let index = 0;
  function batch() {
    if (moves.length === 1) return false;
    const until = performance.now() + 4;
    while (index < moves.length) {
      const move = moves[index++];
      const value = score(actionFeatures(state, move));
      if (value > maximum) {
        maximum = value;
        best = move;
      }
      if (performance.now() >= until) break;
    }
    return index < moves.length;
  }
  return { batch, best: () => best };
}
