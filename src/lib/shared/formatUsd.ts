/** Dollars and cents. A paid amount under a cent never reads as $0.00. */
export const formatUsd = (usd: number): string => usd > 0 && usd < .01 ? '<$0.01' : `$${usd.toFixed(2)}`;
