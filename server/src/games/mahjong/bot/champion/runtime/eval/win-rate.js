import { handShantenCounts } from "../shanten/index.js";
import { analyzeUkeire } from "./waits.js";
export function estimateWinRate(tracker, counts, openMelds) {
    if (tracker.wallRemaining <= 0) {
        return {
            probTenpai: 0,
            probImprove: 0,
            expectedShanten: handShantenCounts(counts, openMelds).shanten,
        };
    }
    const uke = analyzeUkeire(counts, openMelds, tracker);
    const wall = tracker.wallRemaining;
    return {
        probTenpai: uke.tenpaiRemaining / wall,
        probImprove: uke.totalRemaining / wall,
        expectedShanten: uke.expectedShanten,
    };
}
export function winRateScore(estimate) {
    return estimate.probTenpai * 4 + estimate.probImprove * 2 - estimate.expectedShanten * 0.25;
}
export function compareShanten(a, b) {
    if (a.shanten !== b.shanten)
        return a.shanten - b.shanten;
    return 0;
}
