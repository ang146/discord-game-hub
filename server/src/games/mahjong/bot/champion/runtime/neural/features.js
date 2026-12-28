/** Feature encoding for neural policy — mirrors ml/features.py. */
import { encodeClaimContext, encodeState, b64decode } from "../self-play/encoding.js";
import { tileToIndex } from "../tiles.js";
export const NUM_TILE_TYPES = 34;
export const NUM_SCALARS = 10;
export const STATE_DIM = NUM_TILE_TYPES * (1 + 4 + 2) + NUM_SCALARS + 2; // 250
export const ACTION_TYPE_VOCAB = {
    discard: 0,
    draw: 1,
    pass_claim: 2,
    chow: 3,
    pung: 4,
    kong: 5,
    hu: 6,
    flower_win: 7,
    declare_ready: 8,
    other: 9,
};
export const NUM_ACTION_TYPES = Object.keys(ACTION_TYPE_VOCAB).length;
export const ACTION_DIM = NUM_ACTION_TYPES + 1;
function countsToFloat(counts) {
    const out = new Float32Array(NUM_TILE_TYPES);
    for (let i = 0; i < NUM_TILE_TYPES; i++)
        out[i] = counts[i] ?? 0;
    return out;
}
/** Build the 250-d state vector from a live DecisionPrompt. */
export function stateFeaturesFromPrompt(prompt) {
    if (!prompt.view)
        throw new Error("neural features require view");
    const enc = encodeState(prompt.view, prompt.seat);
    const claim = encodeClaimContext(prompt.view, prompt.seat);
    const parts = [
        countsToFloat(b64decode(enc.hand)),
        ...enc.discards.map((d) => countsToFloat(b64decode(d))),
        countsToFloat(b64decode(enc.remaining)),
        countsToFloat(b64decode(enc.exhausted)),
    ];
    const scalars = new Float32Array(NUM_SCALARS);
    for (let i = 0; i < NUM_SCALARS; i++)
        scalars[i] = enc.scalars[i] ?? 0;
    scalars[0] = scalars[0] / 144;
    scalars[1] = scalars[1] / 8;
    for (let i = 2; i < 6; i++)
        scalars[i] = Math.tanh(scalars[i] / 48);
    const claimFeat = new Float32Array(2);
    if (claim) {
        claimFeat[0] = claim.from / 3;
        claimFeat[1] = claim.tile / (NUM_TILE_TYPES - 1);
    }
    const out = new Float32Array(STATE_DIM);
    let o = 0;
    for (const p of parts) {
        out.set(p, o);
        o += p.length;
    }
    out.set(scalars, o);
    o += NUM_SCALARS;
    out.set(claimFeat, o);
    return out;
}
function tileIndexForAction(prompt, action) {
    const cmd = action.command;
    if (cmd.type === "discard" && prompt.view) {
        const tile = prompt.view.hands[prompt.seat].concealed.find((t) => t.instanceId === cmd.instanceId);
        if (tile) {
            const idx = tileToIndex(tile.tileId);
            return idx >= 0 ? idx : undefined;
        }
    }
    if (cmd.type === "pung" || cmd.type === "kong") {
        const idx = tileToIndex(cmd.tileId);
        return idx >= 0 ? idx : undefined;
    }
    if (cmd.type === "chow") {
        const id = cmd.meld.claimedTile ?? cmd.meld.tiles[0] ?? "wan-1";
        const idx = tileToIndex(id);
        return idx >= 0 ? idx : undefined;
    }
    return undefined;
}
export function actionFeaturesFromPrompt(prompt, action) {
    const typ = ACTION_TYPE_VOCAB[action.command.type] ?? ACTION_TYPE_VOCAB.other;
    const out = new Float32Array(ACTION_DIM);
    out[typ] = 1;
    const tile = tileIndexForAction(prompt, action);
    out[NUM_ACTION_TYPES] = tile !== undefined ? tile / (NUM_TILE_TYPES - 1) : -0.1;
    return out;
}
