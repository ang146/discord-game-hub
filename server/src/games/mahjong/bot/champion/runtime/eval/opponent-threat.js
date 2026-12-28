import { SEATS } from "../protocol.js";
import { tileToIndex } from "../tiles.js";
/** Normalized 0–1 threat that an opponent is close to winning. */
export function maxOpponentThreat(view, botSeat) {
    let max = 0;
    for (const seat of SEATS) {
        if (seat === botSeat)
            continue;
        max = Math.max(max, seatThreat(view, seat));
    }
    return max;
}
function seatThreat(view, seat) {
    const hand = view.hands[seat];
    const meldCount = hand.melds.length;
    const discards = (view.discards ?? []).filter((d) => d.seat === seat).length;
    let threat = meldCount * 0.22;
    if (meldCount >= 2)
        threat += 0.35;
    if (meldCount >= 3)
        threat += 0.25;
    if (discards >= 6 && meldCount >= 1)
        threat += 0.15;
    // Late safe-looking discards (honors / terminals) suggest tenpai defense.
    const recent = (view.discards ?? []).filter((d) => d.seat === seat).slice(-4);
    const safeLate = recent.filter((d) => {
        const id = d.tile.tileId;
        return isHonorOrTerminal(id);
    }).length;
    if (safeLate >= 3 && meldCount >= 2)
        threat += 0.2;
    return Math.min(1, threat);
}
function isHonorOrTerminal(id) {
    if (["east", "south", "west", "north", "red", "green", "white"].includes(id))
        return true;
    const parts = id.split("-");
    if (parts.length !== 2)
        return false;
    const rank = Number(parts[1]);
    return rank === 1 || rank === 9;
}
/** True if this opponent has already discarded this tile (genbutsu). */
export function isGenbutsu(view, opponent, tileId) {
    return (view.discards ?? []).some((d) => d.seat === opponent && d.tile.tileId === tileId);
}
/** How many threatening opponents treat this tile as genbutsu. */
export function genbutsuCount(view, botSeat, tileId) {
    let n = 0;
    for (const seat of SEATS) {
        if (seat === botSeat)
            continue;
        if (seatThreat(view, seat) < 0.2)
            continue;
        if (isGenbutsu(view, seat, tileId))
            n++;
    }
    return n;
}
/**
 * Suji partners for a suited tile (riichi defense theory).
 * Discarding 4 softens 1 and 7 as ryanmen waits against that player.
 */
export function sujiPartners(tileId) {
    const parts = tileId.split("-");
    if (parts.length !== 2)
        return [];
    const [suit, rankStr] = parts;
    if (!suit || !["wan", "tiao", "bing"].includes(suit))
        return [];
    const rank = Number(rankStr);
    if (!Number.isFinite(rank) || rank < 1 || rank > 9)
        return [];
    const out = [];
    if (rank - 3 >= 1)
        out.push(`${suit}-${rank - 3}`);
    if (rank + 3 <= 9)
        out.push(`${suit}-${rank + 3}`);
    return out;
}
/** True if any threatening opponent has discarded a suji mate of this tile. */
export function sujiSafeCount(view, botSeat, tileId) {
    const partners = sujiPartners(tileId);
    if (partners.length === 0)
        return 0;
    let n = 0;
    for (const seat of SEATS) {
        if (seat === botSeat)
            continue;
        if (seatThreat(view, seat) < 0.25)
            continue;
        if (isGenbutsu(view, seat, tileId))
            continue;
        const theirs = (view.discards ?? [])
            .filter((d) => d.seat === seat)
            .map((d) => d.tile.tileId);
        if (partners.some((p) => theirs.includes(p)))
            n++;
    }
    return n;
}
/**
 * Kabe / wall: if ≥3 copies of a neighbor are visible, some kanchan/ryanmen
 * shapes through this tile are blocked (akochan-style board reading).
 */
export function kabeSafety(view, botSeat, tileId) {
    const idx = tileToIndex(tileId);
    if (idx < 0 || idx >= 27)
        return 0;
    const visible = visibleCounts(view, botSeat);
    const rank = idx % 9;
    const base = idx - rank;
    let score = 0;
    // Outer kabe: 3+ of tile-1 visible → this tile less likely as outer wait edge.
    if (rank > 0 && (visible[base + rank - 1] ?? 0) >= 3)
        score += 0.35;
    if (rank < 8 && (visible[base + rank + 1] ?? 0) >= 3)
        score += 0.35;
    // Stronger wall two away (blocks some kanchan).
    if (rank > 1 && (visible[base + rank - 2] ?? 0) >= 3)
        score += 0.2;
    if (rank < 7 && (visible[base + rank + 2] ?? 0) >= 3)
        score += 0.2;
    return Math.min(1, score);
}
function visibleCounts(view, botSeat) {
    const visible = new Uint8Array(34);
    for (const seat of SEATS) {
        const hand = view.hands[seat];
        if (seat === botSeat) {
            for (const t of hand.concealed) {
                const i = tileToIndex(t.tileId);
                if (i >= 0)
                    visible[i]++;
            }
        }
        for (const meld of hand.melds) {
            for (const id of meld.tiles) {
                const i = tileToIndex(id);
                if (i >= 0)
                    visible[i]++;
            }
        }
    }
    for (const entry of view.discards ?? []) {
        const i = tileToIndex(entry.tile.tileId);
        if (i >= 0)
            visible[i]++;
    }
    return visible;
}
/** P(deal-in) proxy for discarding tileId (0 = safe, 1 = very dangerous). */
export function discardDanger(view, botSeat, tileId, exhausted, remainingCopies = -1) {
    if (exhausted)
        return 0;
    const threat = maxOpponentThreat(view, botSeat);
    if (threat <= 0.1)
        return 0.05;
    let danger = threat * 0.4;
    // Genbutsu against threatening opponents is much safer.
    const gen = genbutsuCount(view, botSeat, tileId);
    if (gen > 0) {
        danger *= Math.max(0.15, 1 - 0.35 * gen);
    }
    // One-chance: only one copy left unknown — much less likely a live wait.
    if (remainingCopies === 1) {
        danger *= 0.45;
    }
    else if (remainingCopies === 2) {
        danger *= 0.75;
    }
    // Suji: opponent discarded the +3/−3 mate.
    const suji = sujiSafeCount(view, botSeat, tileId);
    if (suji > 0) {
        danger *= Math.max(0.4, 1 - 0.22 * suji);
    }
    // Kabe / visible walls block some shapes.
    const kabe = kabeSafety(view, botSeat, tileId);
    if (kabe > 0) {
        danger *= Math.max(0.35, 1 - 0.35 * kabe);
    }
    // Tile fits a suit an opponent never discarded — likely kept for a flush/wait.
    for (const seat of SEATS) {
        if (seat === botSeat)
            continue;
        const theirThreat = seatThreat(view, seat);
        if (theirThreat < 0.25)
            continue;
        if (isGenbutsu(view, seat, tileId))
            continue;
        const theirDiscards = (view.discards ?? []).filter((d) => d.seat === seat).map((d) => d.tile.tileId);
        if (theirDiscards.length < 4)
            continue;
        const tileSuit = tileId.split("-")[0];
        if (!tileSuit || !["wan", "tiao", "bing"].includes(tileSuit))
            continue;
        const dumpedSuit = theirDiscards.some((d) => d.startsWith(tileSuit + "-"));
        if (!dumpedSuit && view.hands[seat].melds.length >= 1) {
            danger += 0.25 * theirThreat;
        }
    }
    // Live middle tiles are hotter when someone looks close.
    if (!isHonorOrTerminal(tileId) && threat >= 0.45 && gen === 0 && suji === 0) {
        danger += 0.12;
    }
    return Math.min(1, danger);
}
