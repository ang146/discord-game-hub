/**
 * Shipped playing agent — hybrid EV + neural logits (exp 005 champion).
 *
 * Browser-safe: no top-level `node:fs`. Load weights via `setChampionWeights`
 * (browser fetch) or `initChampionFromDisk` (Node server boot).
 */
import { createHeuristicStrategy } from "./strategy.js";
import { createHybridStrategy } from "./neural/hybrid.js";
/** Hint path relative to package root (Node). Browser fetches via HTTP. */
export const CHAMPION_MODEL_PATH = "models/policy-value.v1.json";
export const CHAMPION_CONFIG = {
    profile: "aggressive",
    neuralScale: 0.55,
    blendMode: "all",
    experiment: "005_hybrid_ablation",
    /** Seeded fair A/B composite Δ vs aggressive control (exp 007 post-shanpon fix). */
    deltaVsAggressive: 175.1,
};
let cached = null;
let weights = null;
/** Inject weights (browser after fetch, or tests). */
export function setChampionWeights(model) {
    weights = model;
    cached = null;
}
export function getChampionWeights() {
    return weights;
}
/** Node-only: load models/policy-value.v1.json from the package root. */
export async function initChampionFromDisk(modelPath) {
    const { readFileSync, existsSync } = await import("node:fs");
    const path = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const packageRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
    const full = modelPath ?? path.join(packageRoot, CHAMPION_MODEL_PATH);
    if (!existsSync(full)) {
        throw new Error(`Champion model missing at ${full} — run npm run ml:export`);
    }
    const model = JSON.parse(readFileSync(full, "utf8"));
    setChampionWeights(model);
    return model;
}
/** @deprecated Prefer setChampionWeights / initChampionFromDisk. */
export function loadChampionWeights(model) {
    if (model) {
        setChampionWeights(model);
        return model;
    }
    if (weights)
        return weights;
    throw new Error("Champion weights not loaded — call setChampionWeights or initChampionFromDisk");
}
/** Hybrid EV + distilled logits — falls back to aggressive EV if weights missing. */
export function createChampionStrategy(model) {
    const resolved = model ?? weights;
    if (!resolved) {
        return createHeuristicStrategy({ profile: "aggressive" });
    }
    if (cached && !model)
        return cached;
    const strategy = createHybridStrategy({
        model: resolved,
        profile: CHAMPION_CONFIG.profile,
        neuralScale: CHAMPION_CONFIG.neuralScale,
        blendMode: CHAMPION_CONFIG.blendMode,
    });
    if (!model)
        cached = strategy;
    return strategy;
}
/** Lazy singleton used by mahjong-table bot seats. */
export const championStrategy = {
    choose(prompt, rng) {
        return createChampionStrategy().choose(prompt, rng);
    },
};
