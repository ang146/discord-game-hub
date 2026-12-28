/** Feature flags for EV teacher experiments (009+). */
/** Frozen control after exp 009 (ukeire v1 + suji/kabe defense). */
export const CONTROL_FEATURES = {
    secondOrderUkeire: false,
    placementValue: false,
    mcUkeire: false,
};
/**
 * Default playing features after ladder promotions.
 * Updated only when a feature wins a seeded A/B vs the prior default.
 */
export const DEFAULT_FEATURES = {
    secondOrderUkeire: true, // promoted: exp 010 core ladder Δ+18
    placementValue: false, // rejected in first A/B (deal-in regression)
    mcUkeire: false,
};
export function mergeFeatures(partial) {
    return { ...DEFAULT_FEATURES, ...partial };
}
