/**
 * End-to-end live verification script on Stellar Testnet (Protocol 30).
 * Generates fresh ephemeral Testnet keypairs, funds via Friendbot, executes:
 *   1. Dual-branch time-locked Claimable Balance escrow (immediate claim window + sponsor expiry reclaim)
 *   2. Recipient on-chain claim of that Claimable Balance
 *   3. Atomic 3-recipient batch settlement with deterministic SHA-256 Memo.hash
 *   4. Independent Horizon verification of every transaction hash
 *
 * Writes ONLY public addresses, transaction hashes, and ledger numbers to src/data/verifiedProof.js.
 * Secret keys are NEVER logged or saved to disk.
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildBatchPlan, computeBatchManifestHash } from '../src/core/batchPlan.js';
import { buildEscrowSchedule } from '../src/core/predicates.js';
import {
  claimMilestoneEscrow,
  createMilestoneEscrow,
  fundTestnetAccount,
  generateTestnetKeypair,
  getNetworkTelemetry,
  submitAtomicBatch,
  verifyTransactionOnChain,
} from '../src/core/stellarClient.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROOF_FILE = resolve(__dirname, '../src/data/verifiedProof.js');

async function main() {
  console.log('1) Checking live Stellar Testnet telemetry...');
  const telemetry = await getNetworkTelemetry();
  console.log(
    `   Ledger #${telemetry.horizonSequence} | Protocol v${telemetry.protocolVersion} | Soroban RPC: ${telemetry.sorobanStatus}`
  );

  console.log('2) Generating ephemeral Testnet keypairs & funding via Friendbot...');
  const sponsor = generateTestnetKeypair();
  const recipientA = generateTestnetKeypair();
  const recipientB = generateTestnetKeypair();
  const recipientC = generateTestnetKeypair();

  await Promise.all([
    fundTestnetAccount(sponsor.publicKey),
    fundTestnetAccount(recipientA.publicKey),
    fundTestnetAccount(recipientB.publicKey),
    fundTestnetAccount(recipientC.publicKey),
  ]);
  console.log(`   Sponsor:    ${sponsor.publicKey}`);
  console.log(`   RecipientA: ${recipientA.publicKey}`);

  console.log('3) Creating dual-branch Claimable Balance escrow (125.5 XLM, 24h window)...');
  const nowSec = Math.floor(Date.now() / 1000);
  const schedule = buildEscrowSchedule({
    nowSec,
    unlockDelaySec: 0,
    claimWindowSec: 86400,
  });
  const escrowCreate = await createMilestoneEscrow({
    sponsorSecret: sponsor.secret,
    recipientPublicKey: recipientA.publicKey,
    amountXlm: '125.5000000',
    schedule,
    memoText: 'OrbitSettle Milestone #1',
  });
  console.log(`   Escrow TX:  ${escrowCreate.hash} (ledger ${escrowCreate.ledger})`);
  console.log(`   Balance ID: ${escrowCreate.balanceId}`);

  console.log('4) Claiming Claimable Balance on-chain as RecipientA...');
  const escrowClaim = await claimMilestoneEscrow({
    claimerSecret: recipientA.secret,
    balanceId: escrowCreate.balanceId,
  });
  console.log(`   Claim TX:   ${escrowClaim.hash} (ledger ${escrowClaim.ledger})`);

  console.log('5) Submitting atomic 3-recipient batch settlement with SHA-256 Memo.hash...');
  const plan = buildBatchPlan(
    [
      { destination: recipientA.publicKey, amount: '42.25', label: 'Core protocol audit' },
      { destination: recipientB.publicKey, amount: '31.75', label: 'Frontend accessibility pass' },
      { destination: recipientC.publicKey, amount: '18.5', label: 'Documentation & CI' },
    ],
    { referenceNote: 'OrbitSettle Sprint 12 Payout' }
  );
  const manifestHashHex = await computeBatchManifestHash(plan);
  const batchRes = await submitAtomicBatch({
    sponsorSecret: sponsor.secret,
    plan,
    manifestHashHex,
  });
  console.log(`   Batch TX:   ${batchRes.hash} (ledger ${batchRes.ledger}, 3 ops, fee ${batchRes.feeChargedStroops} stroops)`);
  console.log(`   Memo SHA256:${manifestHashHex}`);

  console.log('6) Independently verifying all 3 transactions on Horizon Testnet...');
  const [vEscrow, vClaim, vBatch] = await Promise.all([
    verifyTransactionOnChain(escrowCreate.hash),
    verifyTransactionOnChain(escrowClaim.hash),
    verifyTransactionOnChain(batchRes.hash),
  ]);

  if (!vEscrow.successful || !vClaim.successful || !vBatch.successful) {
    throw new Error('One or more Testnet transactions did not confirm as successful.');
  }
  if (vBatch.memoHexOrText !== manifestHashHex) {
    throw new Error(`Memo hash mismatch! Expected ${manifestHashHex}, got ${vBatch.memoHexOrText}`);
  }
  if (vBatch.operationCount !== 3) {
    throw new Error(`Expected 3 batch operations, got ${vBatch.operationCount}`);
  }

  const proofPayload = {
    verifiedAtUtc: new Date().toISOString(),
    network: 'Stellar Testnet',
    protocolVersion: telemetry.protocolVersion,
    sponsorPublicKey: sponsor.publicKey,
    transactions: {
      escrowCreate: {
        label: 'Dual-branch Claimable Balance Escrow (125.5 XLM)',
        hash: escrowCreate.hash,
        ledger: escrowCreate.ledger,
        feeStroops: escrowCreate.feeChargedStroops,
        balanceId: escrowCreate.balanceId,
        explorerUrl: escrowCreate.explorerTxUrl,
      },
      escrowClaim: {
        label: 'Recipient On-Chain Claim (125.5 XLM)',
        hash: escrowClaim.hash,
        ledger: escrowClaim.ledger,
        feeStroops: escrowClaim.feeChargedStroops,
        explorerUrl: escrowClaim.explorerTxUrl,
      },
      atomicBatch: {
        label: 'Atomic 3-Recipient Batch Settlement (92.5 XLM + SHA-256 Memo)',
        hash: batchRes.hash,
        ledger: batchRes.ledger,
        feeStroops: batchRes.feeChargedStroops,
        operationCount: batchRes.operationCount,
        totalXlm: batchRes.totalXlm,
        manifestHashHex,
        explorerUrl: batchRes.explorerTxUrl,
      },
    },
  };

  mkdirSync(dirname(PROOF_FILE), { recursive: true });
  writeFileSync(
    PROOF_FILE,
    `// Auto-generated by scripts/verify_testnet_e2e.mjs — public Testnet references only (no secrets).\nexport const VERIFIED_TESTNET_PROOF = ${JSON.stringify(
      proofPayload,
      null,
      2
    )};\n`,
    'utf8'
  );

  console.log('\nPASS: All 3 live Stellar Testnet transactions verified and saved to src/data/verifiedProof.js');
}

main().catch((err) => {
  console.error('FAIL:', err?.response?.data || err);
  process.exit(1);
});
