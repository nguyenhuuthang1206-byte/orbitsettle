import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BASE_FEE_STROOPS,
  STROOPS_PER_XLM,
  estimateTxFeeStroops,
  stroopsToXlm,
  xlmToStroops,
} from '../src/core/stroops.js';
import {
  buildEscrowSchedule,
  describeHorizonPredicate,
  evaluateEscrowState,
} from '../src/core/predicates.js';
import {
  buildBatchPlan,
  computeBatchManifestHash,
  isValidStellarAddressFormat,
  parseBatchCsv,
} from '../src/core/batchPlan.js';

const SAMPLE_ADDR_1 = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7';
const SAMPLE_ADDR_2 = 'GAIH3ULLFQ4DGSECF2AR555KZ4KNDGEKN4AFI4SU2M7B43MGK3QJZNSR';

describe('stroops exact BigInt math', () => {
  it('converts decimal XLM strings to exact stroops without float drift', () => {
    assert.equal(xlmToStroops('1'), STROOPS_PER_XLM);
    assert.equal(xlmToStroops('0.1') + xlmToStroops('0.2'), xlmToStroops('0.3'));
    assert.equal(xlmToStroops('125.5000001'), 1255000001n);
    assert.equal(stroopsToXlm(1255000001n), '125.5000001');
    assert.equal(stroopsToXlm(1255000000n, { trim: true }), '125.5');
    assert.equal(stroopsToXlm(10000000n, { trim: true }), '1');
  });

  it('rejects negative, malformed, or >7-decimal amounts', () => {
    assert.throws(() => xlmToStroops('-5'));
    assert.throws(() => xlmToStroops('1.12345678'));
    assert.throws(() => xlmToStroops('abc'));
    assert.throws(() => xlmToStroops(''));
  });

  it('calculates atomic transaction fees within Stellar 100-op ceiling', () => {
    assert.equal(estimateTxFeeStroops(1), BASE_FEE_STROOPS);
    assert.equal(estimateTxFeeStroops(100, 100n), 10000n);
    assert.throws(() => estimateTxFeeStroops(0));
    assert.throws(() => estimateTxFeeStroops(101));
  });
});

describe('dual-branch ClaimPredicate escrow lifecycle', () => {
  it('transitions cleanly across LOCKED -> CLAIMABLE -> EXPIRED_RECLAIMABLE', () => {
    const schedule = buildEscrowSchedule({
      nowSec: 1_700_000_000,
      unlockDelaySec: 3600,
      claimWindowSec: 7200,
    });

    assert.equal(schedule.releaseAt, 1_700_003_600);
    assert.equal(schedule.expiryAt, 1_700_010_800);
    assert.equal(schedule.immediateRelease, false);

    const beforeRelease = evaluateEscrowState(schedule, 1_700_001_000);
    assert.equal(beforeRelease.phase, 'LOCKED');
    assert.equal(beforeRelease.recipientCanClaim, false);
    assert.equal(beforeRelease.sponsorCanReclaim, false);

    const duringWindow = evaluateEscrowState(schedule, 1_700_005_000);
    assert.equal(duringWindow.phase, 'CLAIMABLE');
    assert.equal(duringWindow.recipientCanClaim, true);
    assert.equal(duringWindow.sponsorCanReclaim, false);

    const afterExpiry = evaluateEscrowState(schedule, 1_700_010_800);
    assert.equal(afterExpiry.phase, 'EXPIRED_RECLAIMABLE');
    assert.equal(afterExpiry.recipientCanClaim, false);
    assert.equal(afterExpiry.sponsorCanReclaim, true);
  });

  it('formats Horizon JSON predicate trees into readable rules', () => {
    const label = describeHorizonPredicate({
      and: [
        { not: { abs_before: '2026-12-20T12:00:00Z' } },
        { abs_before: '2026-12-21T12:00:00Z' },
      ],
    });
    assert.equal(
      label,
      'NOT (Before 2026-12-20T12:00:00Z) AND Before 2026-12-21T12:00:00Z'
    );
  });
});

describe('atomic batch settlement planner & SHA-256 manifest hash', () => {
  it('parses CSV rows, sums exact BigInt stroops, and produces deterministic 64-hex hash', async () => {
    const csv = `
      # Comment line ignored
      ${SAMPLE_ADDR_1}, 10.1, Audit milestone
      ${SAMPLE_ADDR_2}, 20.2, UI pass
    `;
    const rows = parseBatchCsv(csv);
    assert.equal(rows.length, 2);
    assert.equal(isValidStellarAddressFormat(SAMPLE_ADDR_1), true);
    assert.equal(isValidStellarAddressFormat('INVALID_KEY'), false);

    const plan = buildBatchPlan(rows, { referenceNote: 'Sprint 12' });
    assert.equal(plan.operationCount, 2);
    assert.equal(plan.totalXlm, '30.3');
    assert.equal(plan.feeStroops, 200n);

    const hashA = await computeBatchManifestHash(plan);
    const hashB = await computeBatchManifestHash(plan);
    assert.match(hashA, /^[0-9a-f]{64}$/);
    assert.equal(hashA, hashB);
  });

  it('rejects empty plans, zero amounts, invalid keys, and >100 operations', () => {
    assert.throws(() => buildBatchPlan([]));
    assert.throws(() =>
      buildBatchPlan([{ destination: SAMPLE_ADDR_1, amount: '0' }])
    );
    assert.throws(() =>
      buildBatchPlan([{ destination: 'GBADKEY', amount: '10' }])
    );
    const tooMany = Array.from({ length: 101 }, () => ({
      destination: SAMPLE_ADDR_1,
      amount: '1',
    }));
    assert.throws(() => buildBatchPlan(tooMany));
  });
});
