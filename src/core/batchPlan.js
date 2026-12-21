/**
 * Deterministic validator and fee planner for Stellar atomic multi-operation batch settlements.
 * Supports up to 100 payment operations in a single all-or-nothing L1 transaction.
 */

import {
  BASE_FEE_STROOPS,
  MAX_OPS_PER_TX,
  estimateTxFeeStroops,
  stroopsToXlm,
  xlmToStroops,
} from './stroops.js';

const STELLAR_PUBKEY_REGEX = /^G[A-Z2-7]{55}$/;

/**
 * Quick syntactic check for a Stellar Ed25519 public key (G...).
 * Full CRC16-XModem verification is performed by StrKey in stellarClient.js.
 * @param {string} address
 */
export function isValidStellarAddressFormat(address) {
  return typeof address === 'string' && STELLAR_PUBKEY_REGEX.test(address.trim());
}

/**
 * Parse CSV/multiline payout rows: "G..., amount, optional label"
 * @param {string} text
 */
export function parseBatchCsv(text) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  return lines.map((line, index) => {
    const parts = line.split(',').map((p) => p.trim());
    if (parts.length < 2) {
      throw new Error(`Row ${index + 1}: expected "destination, amount[, label]".`);
    }
    const [destination, amount, label = `Payout #${index + 1}`] = parts;
    return { destination, amount, label };
  });
}

/**
 * Build a validated atomic batch settlement plan with exact BigInt totals.
 * @param {Array<{ destination: string, amount: string|number, label?: string }>} rows
 * @param {{ baseFeeStroops?: bigint, referenceNote?: string }} [opts]
 */
export function buildBatchPlan(rows, { baseFeeStroops = BASE_FEE_STROOPS, referenceNote = '' } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Batch plan requires at least 1 payout row.');
  }
  if (rows.length > MAX_OPS_PER_TX) {
    throw new Error(`Stellar atomic transaction limit is ${MAX_OPS_PER_TX} operations; got ${rows.length}.`);
  }

  let totalStroops = 0n;
  const normalizedRows = rows.map((row, idx) => {
    const destination = String(row.destination ?? '').trim();
    if (!isValidStellarAddressFormat(destination)) {
      throw new Error(`Row ${idx + 1}: invalid Stellar public key "${destination}".`);
    }
    const stroops = xlmToStroops(row.amount);
    if (stroops <= 0n) {
      throw new Error(`Row ${idx + 1}: payout amount must be greater than 0.`);
    }
    totalStroops += stroops;
    return {
      index: idx + 1,
      destination,
      amountXlm: stroopsToXlm(stroops),
      stroops,
      label: String(row.label ?? `Payout #${idx + 1}`).trim() || `Payout #${idx + 1}`,
    };
  });

  const feeStroops = estimateTxFeeStroops(normalizedRows.length, baseFeeStroops);

  return {
    operationCount: normalizedRows.length,
    totalStroops,
    totalXlm: stroopsToXlm(totalStroops, { trim: true }),
    feeStroops,
    feeXlm: stroopsToXlm(feeStroops, { trim: true }),
    referenceNote: String(referenceNote ?? '').trim().slice(0, 128),
    rows: normalizedRows,
  };
}

/**
 * Compute deterministic SHA-256 hash (hex) of a batch manifest for Stellar Memo.hash (32 bytes).
 * Works identically in Node.js 22+ and modern browsers via Web Crypto API.
 * @param {object} plan
 * @returns {Promise<string>} 64-char lowercase hex string
 */
export async function computeBatchManifestHash(plan) {
  const canonicalPayload = JSON.stringify({
    ref: plan.referenceNote || '',
    totalStroops: plan.totalStroops.toString(),
    rows: plan.rows.map((r) => [r.destination, r.stroops.toString(), r.label]),
  });
  const encoded = new TextEncoder().encode(canonicalPayload);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Independently verify a CSV payout manifest against an on-chain 64-char hex Memo.hash.
 * @param {string} csvText
 * @param {string} onChainMemoHex
 * @param {{ referenceNote?: string }} [opts]
 */
export async function verifyManifestAgainstMemoHash(csvText, onChainMemoHex, opts = {}) {
  const expectedHex = String(onChainMemoHex ?? '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expectedHex)) {
    throw new Error('On-chain Memo.hash must be a 64-character lowercase hex string.');
  }
  const rows = parseBatchCsv(csvText);
  const plan = buildBatchPlan(rows, opts);
  const computedHex = await computeBatchManifestHash(plan);
  return {
    matches: computedHex === expectedHex,
    computedHex,
    expectedHex,
    operationCount: plan.operationCount,
    totalXlm: plan.totalXlm,
    referenceNote: plan.referenceNote,
  };
}
