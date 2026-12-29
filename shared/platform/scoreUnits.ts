// Persist exact hundredths of a shared point, without floating point arithmetic.
// Game-specific conversion happens at settlement. Existing stored integers are preserved.
export const SCORE_UNITS_PER_POINT = 100n;

export function formatAccountScore(units:bigint):string {
  const absolute=units<0n?-units:units;
  const whole=absolute/SCORE_UNITS_PER_POINT;
  const fraction=absolute%SCORE_UNITS_PER_POINT;
  const decimal=fraction===0n?"":"."+String(fraction).padStart(2,"0").replace(/0$/,"");
  return (units<0n?"-":"")+String(whole)+decimal;
}

