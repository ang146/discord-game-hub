import { NUM_TILE_TYPES } from "../bitboard.js";
import { handShantenCounts } from "../shanten/index.js";
import { indexToTile } from "../tiles.js";
/**
 * Exact ukeire analysis: which live tiles improve shanten, and by how much mass.
 * At tenpai this coincides with winning waits (winRemaining / waits).
 */
export function analyzeUkeire(counts, openMelds, tracker) {
    const before = handShantenCounts(counts, openMelds).shanten;
    const tiles = [];
    let totalRemaining = 0;
    let tenpaiRemaining = 0;
    let winRemaining = 0;
    let shantenSum = 0;
    let weightSum = 0;
    for (let idx = 0; idx < NUM_TILE_TYPES; idx++) {
        const left = tracker ? tracker.remainingAt(idx) : 4 - (counts[idx] ?? 0);
        if (left <= 0)
            continue;
        counts[idx]++;
        const after = handShantenCounts(counts, openMelds).shanten;
        counts[idx]--;
        shantenSum += after * left;
        weightSum += left;
        if (after < before) {
            const id = indexToTile(idx);
            if (id)
                tiles.push(id);
            totalRemaining += left;
        }
        if (after <= 0)
            tenpaiRemaining += left;
        if (after <= -1)
            winRemaining += left;
    }
    return {
        shanten: before,
        tiles,
        totalRemaining,
        tenpaiRemaining,
        winRemaining,
        expectedShanten: weightSum > 0 ? shantenSum / weightSum : before,
    };
}
/**
 * Enumerate winning waits for a tenpai (or already-complete) hand.
 * Returns empty waits when shanten > 0.
 */
export function enumerateWaits(counts, openMelds, tracker) {
    const uke = analyzeUkeire(counts, openMelds, tracker);
    if (uke.shanten > 0)
        return { waits: [], totalRemaining: 0 };
    // At tenpai, improving tiles are exactly the winning waits.
    return { waits: uke.tiles, totalRemaining: uke.winRemaining || uke.totalRemaining };
}
/**
 * Soft bonus for wider ukeire at any shanten.
 * Scale roughly matches historical waitQualityScore at tenpai, but rewards
 * mid-game acceptance (the main steal from Japanese tile-efficiency theory).
 */
export function ukeireQualityScore(info) {
    if (info.totalRemaining <= 0)
        return 0;
    const mass = Math.min(16, info.totalRemaining) * 0.28;
    const breadth = Math.min(8, info.tiles.length) * 0.12;
    const tenpaiPush = info.shanten === 1 ? Math.min(8, info.tenpaiRemaining) * 0.2 : 0;
    const winPush = info.shanten === 0 ? Math.min(8, info.winRemaining || info.totalRemaining) * 0.15 : 0;
    return mass + breadth + tenpaiPush + winPush;
}
/** Soft bonus for wider waits when already in tenpai (0–1 scale inputs via caller). */
export function waitQualityScore(info) {
    if (info.waits.length === 0)
        return 0;
    return Math.min(6, info.totalRemaining) * 0.35 + Math.min(4, info.waits.length) * 0.15;
}
function tileTotal(counts) {
    let n = 0;
    for (let i = 0; i < NUM_TILE_TYPES; i++)
        n += counts[i] ?? 0;
    return n;
}
/**
 * Among discards that keep minimum shanten, pick the one with max ukeire mass.
 * Mutates `counts` by removing the chosen tile; returns that tile index (−1 if none).
 */
export function discardForBestUkeire(counts, openMelds, tracker) {
    let bestIdx = -1;
    let bestSh = Infinity;
    let bestUke = null;
    for (let idx = 0; idx < NUM_TILE_TYPES; idx++) {
        if ((counts[idx] ?? 0) <= 0)
            continue;
        counts[idx]--;
        const sh = handShantenCounts(counts, openMelds).shanten;
        const uke = analyzeUkeire(counts, openMelds, tracker);
        counts[idx]++;
        if (sh < bestSh || (sh === bestSh && (!bestUke || uke.totalRemaining > bestUke.totalRemaining))) {
            bestSh = sh;
            bestIdx = idx;
            bestUke = uke;
        }
    }
    if (bestIdx < 0 || !bestUke) {
        return { index: -1, uke: analyzeUkeire(counts, openMelds, tracker) };
    }
    counts[bestIdx]--;
    const uke = analyzeUkeire(counts, openMelds, tracker);
    return { index: bestIdx, uke };
}
/**
 * Second-order ukeire: expected acceptance after drawing an improving tile
 * (and discarding if the hand is 3k+2). Classic Japanese efficiency for iishanten.
 * Only at shanten === 1 (iishanten); shanten-2 is skipped for speed.
 */
export function secondOrderUkeireScore(counts, openMelds, tracker) {
    const before = handShantenCounts(counts, openMelds).shanten;
    if (before !== 1)
        return 0;
    let weighted = 0;
    let weight = 0;
    for (let idx = 0; idx < NUM_TILE_TYPES; idx++) {
        const left = tracker.remainingAt(idx);
        if (left <= 0)
            continue;
        counts[idx]++;
        const afterSh = handShantenCounts(counts, openMelds).shanten;
        if (afterSh >= before) {
            counts[idx]--;
            continue;
        }
        let ukeMass;
        if (tileTotal(counts) % 3 === 2) {
            // Fast path: min-shanten discard only (no full ukeire search per candidate).
            const drop = greedyMinShantenDiscardIndex(counts, openMelds);
            if (drop >= 0) {
                counts[drop]--;
                ukeMass = analyzeUkeire(counts, openMelds, tracker).totalRemaining;
                counts[drop]++;
            }
            else {
                ukeMass = 0;
            }
        }
        else {
            ukeMass = analyzeUkeire(counts, openMelds, tracker).totalRemaining;
        }
        weighted += left * ukeMass;
        weight += left;
        counts[idx]--;
    }
    if (weight <= 0)
        return 0;
    const avg = weighted / weight;
    return Math.min(24, avg) * 0.12;
}
/** Min-shanten discard index; does not mutate. */
function greedyMinShantenDiscardIndex(counts, openMelds) {
    let bestIdx = -1;
    let bestSh = Infinity;
    for (let idx = 0; idx < NUM_TILE_TYPES; idx++) {
        if ((counts[idx] ?? 0) <= 0)
            continue;
        counts[idx]--;
        const sh = handShantenCounts(counts, openMelds).shanten;
        counts[idx]++;
        if (sh < bestSh) {
            bestSh = sh;
            bestIdx = idx;
        }
    }
    return bestIdx;
}
