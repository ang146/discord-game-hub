/**
 * Hybrid BotStrategy — blend heuristic EV with neural logits.
 */
import { createHeuristicStrategy } from "../strategy.js";
import { scoreAllActions } from "../eval/ev-scorer.js";
import { resolveWeights } from "../eval/match-context.js";
import { TileTracker } from "../eval/tile-tracker.js";
import { DEFAULT_PROFILE } from "../eval/profiles.js";
import { actionFeaturesFromPrompt, stateFeaturesFromPrompt } from "./features.js";
import { PolicyValueNet } from "./mlp.js";
function pickInstantWin(actions) {
    return (actions.find((a) => a.command.type === "flower_win" && a.label.includes("Eight")) ??
        actions.find((a) => a.command.type === "flower_win") ??
        actions.find((a) => a.command.type === "hu"));
}
export function createHybridStrategy(options) {
    const net = new PolicyValueNet(options.model);
    const profile = options.profile ?? DEFAULT_PROFILE;
    const neuralScale = options.neuralScale ?? 0.55;
    const blendMode = options.blendMode ?? "all";
    return {
        choose(prompt, _rng) {
            if (prompt.actions.length === 0) {
                throw new Error(`No legal actions for ${prompt.seat}`);
            }
            const instant = pickInstantWin(prompt.actions);
            if (instant)
                return instant;
            if (!prompt.view) {
                return createHeuristicStrategy({ profile }).choose(prompt, _rng);
            }
            const evWeights = resolveWeights(profile, prompt.view, prompt.seat, options.maxHands, options.evWeights);
            const tracker = TileTracker.fromView(prompt.view, prompt.seat);
            const scored = scoreAllActions(prompt, evWeights, tracker);
            let logits = null;
            try {
                const state = stateFeaturesFromPrompt(prompt);
                const actionFeats = prompt.actions.map((a) => actionFeaturesFromPrompt(prompt, a));
                logits = net.forward(state, actionFeats);
            }
            catch {
                return scored.reduce((best, cur) => (cur.ev > best.ev ? cur : best)).action;
            }
            let bestIdx = 0;
            let bestVal = -Infinity;
            for (let i = 0; i < scored.length; i++) {
                const action = scored[i].action;
                const useNeural = blendMode === "all" || action.command.type === "discard";
                const blended = scored[i].ev + (useNeural ? neuralScale * (logits[i] ?? 0) : 0);
                if (blended > bestVal) {
                    bestVal = blended;
                    bestIdx = i;
                }
            }
            return scored[bestIdx].action;
        },
    };
}
