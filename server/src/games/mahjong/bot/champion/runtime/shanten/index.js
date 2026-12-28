import { countsFromIds } from "../tiles.js";
import { sevenPairsShanten } from "./seven-pairs.js";
import { standardShantenCounts } from "./standard.js";
import { thirteenOrphansShanten } from "./thirteen-orphans.js";
export function handShantenCounts(counts, openMelds) {
    const standard = standardShantenCounts(counts, openMelds);
    if (openMelds > 0) {
        return { shanten: standard, shape: "standard" };
    }
    const seven = sevenPairsShanten(counts);
    const orphans = thirteenOrphansShanten(counts);
    if (seven <= orphans && seven <= standard) {
        return { shanten: seven, shape: "seven_pairs" };
    }
    if (orphans <= standard) {
        return { shanten: orphans, shape: "thirteen_orphans" };
    }
    return { shanten: standard, shape: "standard" };
}
export function handShanten(concealed, openMelds) {
    return handShantenCounts(countsFromIds(concealed), openMelds);
}
export function handShantenFromHand(hand, openMelds) {
    return handShantenCounts(hand.counts, openMelds);
}
export { standardShantenCounts, sevenPairsShanten, thirteenOrphansShanten };
