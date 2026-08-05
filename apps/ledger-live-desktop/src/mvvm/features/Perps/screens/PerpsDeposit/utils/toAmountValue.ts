import BigNumber from "bignumber.js";

/**
 * Serializes an atomic amount as the plain decimal string the review parses,
 * never exceeding `max` so a maxed-out form cannot round past the balance.
 */
export function toAmountValue(
  atomicAmount: BigNumber,
  magnitude: number,
  max?: BigNumber,
): string {
  const bounded = max ? BigNumber.min(atomicAmount, max) : atomicAmount;

  return bounded.integerValue(BigNumber.ROUND_FLOOR).shiftedBy(-magnitude).toFixed();
}
