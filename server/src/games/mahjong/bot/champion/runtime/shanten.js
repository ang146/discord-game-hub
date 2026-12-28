/**
 * Shanten entry — re-exports unified hand evaluation.
 */
import { countsFromIds } from "./tiles.js";
import { standardShantenCounts } from "./shanten/index.js";
export { handShanten, handShantenCounts, handShantenFromHand, standardShantenCounts, sevenPairsShanten, thirteenOrphansShanten, } from "./shanten/index.js";
/** Standard 4-sets + pair shanten only (excludes seven pairs / orphans). */
export function standardShanten(concealed, openMelds) {
    return standardShantenCounts(countsFromIds(concealed), openMelds);
}
