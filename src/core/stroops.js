/**
 * Exact BigInt stroop arithmetic for Stellar native XLM and issued assets.
 * 1 XLM = 10,000,000 stroops (7 decimal places).
 * Never uses IEEE-754 floating point for amounts or fee summation.
 */

export const STROOPS_PER_XLM = 10_000_000n;
export const BASE_FEE_STROOPS = 100n;
export const MAX_OPS_PER_TX = 100;

const AMOUNT_REGEX = /^\d+(?:\.\d{1,7})?$/;

/**
 * Parse a positive decimal string (up to 7 decimal places) into BigInt stroops.
 * @param {string|number} value
 * @returns {bigint}
 */
export function xlmToStroops(value) {
  const raw = String(value ?? '').trim();
  if (!AMOUNT_REGEX.test(raw)) {
    throw new Error(`Invalid Stellar amount "${raw}". Use a non-negative number with up to 7 decimals.`);
  }
  const [wholePart, fracPart = ''] = raw.split('.');
  const paddedFrac = fracPart.padEnd(7, '0');
  return BigInt(wholePart) * STROOPS_PER_XLM + BigInt(paddedFrac);
}

/**
 * Format BigInt stroops into a canonical Stellar 7-decimal string (or trimmed display string).
 * @param {bigint} stroops
 * @param {{ trim?: boolean }} [opts]
 * @returns {string}
 */
export function stroopsToXlm(stroops, { trim = false } = {}) {
  if (typeof stroops !== 'bigint' || stroops < 0n) {
    throw new Error('Stroops must be a non-negative BigInt.');
  }
  const whole = stroops / STROOPS_PER_XLM;
  const frac = (stroops % STROOPS_PER_XLM).toString().padStart(7, '0');
  if (!trim) {
    return `${whole}.${frac}`;
  }
  const trimmedFrac = frac.replace(/0+$/, '');
  return trimmedFrac.length > 0 ? `${whole}.${trimmedFrac}` : `${whole}`;
}

/**
 * Estimate network fee in stroops for a transaction with `opCount` operations.
 * @param {number} opCount
 * @param {bigint} [baseFeeStroops]
 * @returns {bigint}
 */
export function estimateTxFeeStroops(opCount, baseFeeStroops = BASE_FEE_STROOPS) {
  if (!Number.isInteger(opCount) || opCount < 1 || opCount > MAX_OPS_PER_TX) {
    throw new Error(`Operation count must be an integer between 1 and ${MAX_OPS_PER_TX}.`);
  }
  if (typeof baseFeeStroops !== 'bigint' || baseFeeStroops < 100n) {
    throw new Error('Base fee must be a BigInt >= 100 stroops.');
  }
  return BigInt(opCount) * baseFeeStroops;
}
