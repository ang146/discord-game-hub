import { SEATS } from "../protocol.js";
/**
 * Placement point table (Mortal-style jun_pt spirit, scaled for HK match scores).
 * Index 0 = 1st … 3 = 4th.
 */
export const JUN_PT = [90, 45, 0, -135];
/** Rank 0..3 for `seat` given current scores (ties broken by seat order). */
export function placementOf(scores, seat) {
    const ranked = SEATS.map((s) => ({ s, score: scores[s] })).sort((a, b) => {
        if (b.score !== a.score)
            return b.score - a.score;
        return SEATS.indexOf(a.s) - SEATS.indexOf(b.s);
    });
    return ranked.findIndex((r) => r.s === seat);
}
export function junPts(scores, seat) {
    return JUN_PT[placementOf(scores, seat)] ?? 0;
}
/** Δ jun_pt if this seat's score changes by `delta`. */
export function junPtsDelta(scores, seat, delta) {
    const next = { ...scores, [seat]: scores[seat] + delta };
    return junPts(next, seat) - junPts(scores, seat);
}
/**
 * Soft placement pressure for EV (not a full game-tree value).
 * Positive chase → push for wins/fan; positive defend → avoid deal-in.
 */
export function placementPressure(view, seat, maxHands = 8) {
    const scores = view.scores;
    if (!scores)
        return { chase: 0, defend: 0, junPts: 0 };
    const place = placementOf(scores, seat);
    const pts = JUN_PT[place] ?? 0;
    const handIndex = view.handIndex ?? 1;
    const handsLeft = Math.max(1, maxHands - handIndex + 1);
    const late = handsLeft <= 3 ? 1 : handsLeft <= 5 ? 0.55 : 0.25;
    const my = scores[seat];
    const ordered = SEATS.map((s) => scores[s]).sort((a, b) => b - a);
    const gapToFirst = ordered[0] - my;
    const gapOverFourth = my - ordered[3];
    let chase = 0;
    let defend = 0;
    if (place >= 2) {
        chase = late * (0.35 + Math.min(1, gapToFirst / 40) * 0.65);
    }
    else if (place === 1) {
        chase = late * 0.15;
        defend = late * 0.25;
    }
    else {
        // 1st — protect the lead.
        defend = late * (0.4 + Math.min(1, gapOverFourth / 30) * 0.5);
    }
    // Near bubble (2nd/3rd with tight gaps): mix.
    if (place === 1 || place === 2) {
        const bubble = Math.abs(ordered[1] - ordered[2]);
        if (bubble <= 12) {
            defend += late * 0.2;
            chase += late * 0.1;
        }
    }
    return { chase: Math.min(1.5, chase), defend: Math.min(1.5, defend), junPts: pts };
}
