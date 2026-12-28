import { pickBestAction } from "./eval/ev-scorer.js";
import { pickBestActionMonteCarlo } from "./eval/monte-carlo.js";
import { resolveWeights } from "./eval/match-context.js";
import { TileTracker } from "./eval/tile-tracker.js";
import { DEFAULT_PROFILE } from "./eval/profiles.js";
import { CONTROL_FEATURES, DEFAULT_FEATURES, mergeFeatures } from "./eval/features.js";
import { handShanten } from "./shanten/index.js";
function pickInstantWin(actions) {
    return (actions.find((a) => a.command.type === "flower_win" && a.label.includes("Eight")) ??
        actions.find((a) => a.command.type === "flower_win") ??
        actions.find((a) => a.command.type === "hu"));
}
export function createHeuristicStrategy(options = {}) {
    const profile = options.profile ?? DEFAULT_PROFILE;
    const weightOverride = options.weights;
    const maxHands = options.maxHands ?? 8;
    const search = options.search ?? "ev";
    const mcRollouts = options.mcRollouts ?? 48;
    const mcMaxDraws = options.mcMaxDraws ?? 10;
    const features = mergeFeatures(options.features);
    return {
        choose(prompt, rng) {
            if (prompt.actions.length === 0) {
                throw new Error(`No legal actions for ${prompt.seat}`);
            }
            const instant = pickInstantWin(prompt.actions);
            if (instant)
                return instant;
            if (!prompt.view) {
                throw new Error(`Heuristic bot requires view for ${prompt.phase} (${prompt.seat})`);
            }
            const weights = resolveWeights(profile, prompt.view, prompt.seat, maxHands, weightOverride, features.placementValue);
            const tracker = TileTracker.fromView(prompt.view, prompt.seat);
            const useMc = search === "mc" || (features.mcUkeire && shouldSelectiveMc(prompt));
            if (useMc) {
                const selective = features.mcUkeire && search !== "mc";
                return pickBestActionMonteCarlo(prompt, weights, tracker, {
                    rollouts: selective ? Math.min(12, mcRollouts) : mcRollouts,
                    maxDraws: selective ? Math.min(6, mcMaxDraws) : mcMaxDraws,
                    rng,
                    features,
                    maxHands,
                });
            }
            return pickBestAction(prompt, weights, tracker, features, maxHands);
        },
    };
}
/** Selective MC: only near-tenpai discards with real choice (keeps wall-clock sane). */
function shouldSelectiveMc(prompt) {
    if (prompt.phase !== "turn_discard" || !prompt.view)
        return false;
    const discards = prompt.actions.filter((a) => a.command.type === "discard");
    if (discards.length < 3)
        return false;
    const hand = prompt.view.hands[prompt.seat];
    const sh = handShanten(hand.concealed.map((t) => t.tileId), hand.melds.length).shanten;
    return sh <= 1;
}
/** Default heuristic used by mahjong-table / benches (promoted ladder features). */
export const heuristicStrategy = createHeuristicStrategy();
/** Frozen exp-009 control (ukeire v1 + defense, no later features). */
export function createControlEvStrategy(options = {}) {
    return createHeuristicStrategy({ ...options, features: CONTROL_FEATURES });
}
/** Current default EV teacher (second-order ukeire on). */
export function createDefaultEvStrategy(options = {}) {
    return createHeuristicStrategy({
        ...options,
        features: { ...DEFAULT_FEATURES, ...options.features },
    });
}
export { handShanten, standardShanten } from "./shanten.js";
