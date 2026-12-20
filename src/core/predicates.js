/**
 * Pure Stellar ClaimPredicate logic for dual-branch time-locked milestone escrows.
 *
 * Branch A (Recipient): Can claim ONLY inside [releaseAt, expiryAt).
 *   - If releaseAt <= now (immediate release): beforeAbsoluteTime(expiryAt)
 *   - Otherwise: AND(NOT(beforeAbsoluteTime(releaseAt)), beforeAbsoluteTime(expiryAt))
 *
 * Branch B (Sponsor): Can automatically reclaim ONLY after expiryAt.
 *   - NOT(beforeAbsoluteTime(expiryAt))
 *
 * This guarantees trust-minimized milestone escrow at L1 without custom contract audit risk.
 */

/**
 * Validate and normalize escrow release/expiry schedule (Unix seconds).
 * @param {{ nowSec: number, unlockDelaySec: number, claimWindowSec: number }} params
 */
export function buildEscrowSchedule({ nowSec, unlockDelaySec, claimWindowSec }) {
  if (!Number.isFinite(nowSec) || nowSec <= 0) {
    throw new Error('nowSec must be a positive Unix timestamp in seconds.');
  }
  if (!Number.isInteger(unlockDelaySec) || unlockDelaySec < 0) {
    throw new Error('unlockDelaySec must be an integer >= 0.');
  }
  if (!Number.isInteger(claimWindowSec) || claimWindowSec < 60) {
    throw new Error('claimWindowSec must be at least 60 seconds.');
  }

  const now = Math.floor(nowSec);
  const releaseAt = now + unlockDelaySec;
  const expiryAt = releaseAt + claimWindowSec;

  return {
    createdAt: now,
    releaseAt,
    expiryAt,
    immediateRelease: unlockDelaySec === 0,
    recipientRule:
      unlockDelaySec === 0
        ? { type: 'before_absolute', beforeSec: expiryAt }
        : {
            type: 'window',
            notBeforeSec: releaseAt,
            beforeSec: expiryAt,
          },
    sponsorReclaimRule: {
      type: 'not_before_absolute',
      afterSec: expiryAt,
    },
  };
}

/**
 * Deterministically evaluate who can claim a dual-branch escrow at `checkTimeSec`.
 * @param {{ releaseAt: number, expiryAt: number }} schedule
 * @param {number} checkTimeSec
 */
export function evaluateEscrowState(schedule, checkTimeSec) {
  const t = Math.floor(checkTimeSec);
  if (t < schedule.releaseAt) {
    return {
      phase: 'LOCKED',
      recipientCanClaim: false,
      sponsorCanReclaim: false,
      secondsUntilRelease: schedule.releaseAt - t,
      secondsUntilExpiry: schedule.expiryAt - t,
      summary: 'Locked until milestone release time.',
    };
  }
  if (t < schedule.expiryAt) {
    return {
      phase: 'CLAIMABLE',
      recipientCanClaim: true,
      sponsorCanReclaim: false,
      secondsUntilRelease: 0,
      secondsUntilExpiry: schedule.expiryAt - t,
      summary: 'Open for recipient claim; sponsor reclaim still locked.',
    };
  }
  return {
    phase: 'EXPIRED_RECLAIMABLE',
    recipientCanClaim: false,
    sponsorCanReclaim: true,
    secondsUntilRelease: 0,
    secondsUntilExpiry: 0,
    summary: 'Claim window expired; sponsor can reclaim funds on-chain.',
  };
}

/**
 * Convert a Horizon JSON predicate tree into a concise human-readable string.
 * @param {object} predicate
 * @returns {string}
 */
export function describeHorizonPredicate(predicate) {
  if (!predicate || typeof predicate !== 'object') {
    return 'Unknown predicate';
  }
  if (predicate.unconditional) {
    return 'Unconditional (claim anytime)';
  }
  if (predicate.abs_before) {
    return `Before ${predicate.abs_before}`;
  }
  if (predicate.rel_before !== undefined) {
    return `Within ${predicate.rel_before}s of ledger close`;
  }
  if (predicate.not) {
    return `NOT (${describeHorizonPredicate(predicate.not)})`;
  }
  if (Array.isArray(predicate.and)) {
    return predicate.and.map(describeHorizonPredicate).join(' AND ');
  }
  if (Array.isArray(predicate.or)) {
    return predicate.or.map(describeHorizonPredicate).join(' OR ');
  }
  return JSON.stringify(predicate);
}
