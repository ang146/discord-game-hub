/** Tiny MLP forward pass for exported PolicyValueNet weights. */
function asMatrix(w) {
    if (!Array.isArray(w) || w.length === 0)
        throw new Error("empty weight");
    if (typeof w[0] === "number")
        throw new Error("expected 2d weight matrix");
    return w;
}
function asVector(w) {
    if (!Array.isArray(w) || w.length === 0)
        throw new Error("empty bias");
    if (typeof w[0] !== "number")
        throw new Error("expected 1d bias");
    return w;
}
function linear(x, weight, bias) {
    // weight is [out, in] as stored by PyTorch .tolist()
    const out = new Float32Array(weight.length);
    for (let o = 0; o < weight.length; o++) {
        const row = weight[o];
        let sum = bias[o] ?? 0;
        for (let i = 0; i < row.length; i++)
            sum += row[i] * (x[i] ?? 0);
        out[o] = sum;
    }
    return out;
}
function relu(x) {
    const out = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++)
        out[i] = x[i] > 0 ? x[i] : 0;
    return out;
}
function concat(a, b) {
    const out = new Float32Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
}
export class PolicyValueNet {
    w;
    constructor(payload) {
        if (payload.format !== "mahjong-policy-value-v1") {
            throw new Error(`unsupported neural weight format: ${payload.format}`);
        }
        this.w = payload.weights;
    }
    /** Returns logits over legal actions (same order as `actions`). */
    forward(state, actions) {
        const w = this.w;
        let h = relu(linear(state, asMatrix(w["state_enc.0.weight"]), asVector(w["state_enc.0.bias"])));
        h = relu(linear(h, asMatrix(w["state_enc.2.weight"]), asVector(w["state_enc.2.bias"])));
        const logits = new Float32Array(actions.length);
        for (let i = 0; i < actions.length; i++) {
            let ha = relu(linear(actions[i], asMatrix(w["action_enc.0.weight"]), asVector(w["action_enc.0.bias"])));
            ha = relu(linear(ha, asMatrix(w["action_enc.2.weight"]), asVector(w["action_enc.2.bias"])));
            let s = concat(h, ha);
            s = relu(linear(s, asMatrix(w["score.0.weight"]), asVector(w["score.0.bias"])));
            const score = linear(s, asMatrix(w["score.2.weight"]), asVector(w["score.2.bias"]));
            logits[i] = score[0] ?? 0;
        }
        return logits;
    }
    value(state) {
        const w = this.w;
        let h = relu(linear(state, asMatrix(w["state_enc.0.weight"]), asVector(w["state_enc.0.bias"])));
        h = relu(linear(h, asMatrix(w["state_enc.2.weight"]), asVector(w["state_enc.2.bias"])));
        let v = relu(linear(h, asMatrix(w["value.0.weight"]), asVector(w["value.0.bias"])));
        v = linear(v, asMatrix(w["value.2.weight"]), asVector(w["value.2.bias"]));
        return v[0] ?? 0;
    }
}
export function argmax(logits) {
    let best = 0;
    let bestVal = -Infinity;
    for (let i = 0; i < logits.length; i++) {
        if (logits[i] > bestVal) {
            bestVal = logits[i];
            best = i;
        }
    }
    return best;
}
