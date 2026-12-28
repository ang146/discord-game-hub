import { SEATS } from "../protocol.js";
import { PROFILES } from "./profiles.js";
import { placementPressure } from "./placement.js";
const DEFAULT_MAX_HANDS = 8;
/** Adjust profile weights for match placement and late-game survival. */
export function resolveWeights(profile, view, seat, maxHands = DEFAULT_MAX_HANDS, override, placementValue = false) {
    const base = { ...(override ?? PROFILES[profile]) };
    const scores = view.scores;
    if (!scores)
        return base;
    const myScore = scores[seat];
    const ordered = SEATS.map((s) => scores[s]).sort((a, b) => b - a);
    const leaderScore = ordered[0];
    const trailing = leaderScore - myScore;
    const leading = myScore - Math.min(...SEATS.map((s) => scores[s]));
    const handIndex = view.handIndex ?? 1;
    const handsLeft = Math.max(1, maxHands - handIndex + 1);
    const lateMatch = handsLeft <= 2 || handIndex >= maxHands - 1;
    if (lateMatch && leading >= 15) {
        base.shanten *= 1.15;
        base.fan *= 0.55;
        base.danger *= 1.6;
    }
    if (lateMatch && trailing >= 20) {
        base.fan *= 1.45;
        base.shanten *= 0.92;
        base.danger *= 0.75;
    }
    if (view.dealer?.dealer === seat && trailing > 10) {
        base.fan *= 1.1;
    }
    if (placementValue) {
        const pressure = placementPressure(view, seat, maxHands);
        // Softened after 010 A/B: strong jun_pt scaling caused deal-in regression.
        base.fan *= 1 + pressure.chase * 0.18;
        base.danger *= 1 + pressure.defend * 0.28;
        base.shanten *= 1 + pressure.chase * 0.04 - pressure.defend * 0.02;
        base.winRate *= 1 + pressure.chase * 0.1;
    }
    return base;
}
