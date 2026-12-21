/**
 * Stellar Protocol 30 (Testnet) client built on @stellar/stellar-sdk v17.5.0.
 * Handles Horizon Testnet transactions, Soroban RPC telemetry, Friendbot funding,
 * dual-branch Claimable Balance escrows, atomic batch payouts, and live audit lookups.
 */

import {
  Asset,
  Claimant,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  rpc as SorobanRpc,
} from '@stellar/stellar-sdk';

import { describeHorizonPredicate } from './predicates.js';

export const HORIZON_TESTNET_URL = 'https://horizon-testnet.stellar.org';
export const SOROBAN_TESTNET_RPC_URL = 'https://soroban-testnet.stellar.org';
export const FRIENDBOT_URL = 'https://friendbot.stellar.org';
export const STELLAR_EXPERT_TX_BASE = 'https://stellar.expert/explorer/testnet/tx/';
export const STELLAR_EXPERT_ACCT_BASE = 'https://stellar.expert/explorer/testnet/account/';
export const STELLAR_EXPERT_CB_BASE = 'https://stellar.expert/explorer/testnet/claimable-balance/';

export function createHorizonServer(url = HORIZON_TESTNET_URL) {
  return new Horizon.Server(url);
}

export function createSorobanServer(url = SOROBAN_TESTNET_RPC_URL) {
  return new SorobanRpc.Server(url);
}

export function generateTestnetKeypair() {
  const kp = Keypair.random();
  return {
    publicKey: kp.publicKey(),
    secret: kp.secret(),
  };
}

export function isValidStrKeyPublic(publicKey) {
  try {
    return StrKey.isValidEd25519PublicKey(String(publicKey ?? '').trim());
  } catch {
    return false;
  }
}

/**
 * Fetch live Protocol 30 ("Bell") ledger telemetry from Horizon + Soroban RPC Testnet.
 */
export async function getNetworkTelemetry() {
  const horizon = createHorizonServer();
  const soroban = createSorobanServer();

  const [ledgerPage, sorobanHealth, sorobanLedger] = await Promise.all([
    horizon.ledgers().order('desc').limit(1).call(),
    soroban.getHealth().catch(() => ({ status: 'unreachable' })),
    soroban.getLatestLedger().catch(() => null),
  ]);

  const latest = ledgerPage.records[0];
  return {
    network: 'Stellar Testnet',
    horizonSequence: latest?.sequence ?? null,
    protocolVersion: latest?.protocol_version ?? sorobanLedger?.protocolVersion ?? null,
    closedAt: latest?.closed_at ?? null,
    baseFeeStroops: latest?.base_fee_in_stroops ?? 100,
    sorobanStatus: sorobanHealth?.status ?? 'unknown',
    sorobanSequence: sorobanLedger?.sequence ?? null,
  };
}

/**
 * Fund a Testnet account via official Stellar Friendbot (10,000 test XLM).
 */
export async function fundTestnetAccount(publicKey) {
  if (!isValidStrKeyPublic(publicKey)) {
    throw new Error('Invalid Stellar public key for Friendbot.');
  }
  const resp = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    // Already funded accounts return 400 with "createAccountAlreadyExist"
    if (body.includes('createAccountAlreadyExist')) {
      return { alreadyFunded: true, publicKey };
    }
    throw new Error(`Friendbot failed (${resp.status}): ${body.slice(0, 160)}`);
  }
  const json = await resp.json();
  return {
    alreadyFunded: false,
    publicKey,
    hash: json.hash,
    ledger: json.ledger,
    explorerUrl: `${STELLAR_EXPERT_TX_BASE}${json.hash}`,
  };
}

/**
 * Load native XLM balance and claimable balances for a Testnet public key.
 */
export async function getAccountSummary(publicKey) {
  if (!isValidStrKeyPublic(publicKey)) {
    throw new Error('Invalid Stellar public key.');
  }
  const horizon = createHorizonServer();
  const account = await horizon.loadAccount(publicKey);
  const native = account.balances.find((b) => b.asset_type === 'native');
  const claimables = await horizon
    .claimableBalances()
    .claimant(publicKey)
    .order('desc')
    .limit(10)
    .call();

  return {
    publicKey,
    xlmBalance: native ? native.balance : '0.0000000',
    sequence: account.sequenceNumber(),
    subentryCount: account.subentry_count,
    claimableBalances: claimables.records.map((cb) => ({
      id: cb.id,
      amount: cb.amount,
      asset: cb.asset === 'native' ? 'XLM' : cb.asset,
      sponsor: cb.sponsor,
      claimants: cb.claimants.map((c) => ({
        destination: c.destination,
        predicate: describeHorizonPredicate(c.predicate),
      })),
    })),
  };
}

/**
 * Create a dual-branch time-locked Claimable Balance escrow on Stellar Testnet.
 * - Recipient can claim during [releaseAt, expiryAt)
 * - Sponsor can automatically reclaim after expiryAt
 */
export async function createMilestoneEscrow({
  sponsorSecret,
  recipientPublicKey,
  amountXlm,
  schedule,
  memoText = 'OrbitSettle Escrow',
}) {
  if (!isValidStrKeyPublic(recipientPublicKey)) {
    throw new Error('Recipient must be a valid Stellar Ed25519 public key.');
  }
  const sponsorKeypair = Keypair.fromSecret(sponsorSecret.trim());
  const horizon = createHorizonServer();
  const sourceAccount = await horizon.loadAccount(sponsorKeypair.publicKey());

  const releaseTs = String(schedule.releaseAt);
  const expiryTs = String(schedule.expiryAt);

  const recipientPredicate = schedule.immediateRelease
    ? Claimant.predicateBeforeAbsoluteTime(expiryTs)
    : Claimant.predicateAnd(
        Claimant.predicateNot(Claimant.predicateBeforeAbsoluteTime(releaseTs)),
        Claimant.predicateBeforeAbsoluteTime(expiryTs)
      );

  const sponsorReclaimPredicate = Claimant.predicateNot(
    Claimant.predicateBeforeAbsoluteTime(expiryTs)
  );

  const claimants = [
    new Claimant(recipientPublicKey.trim(), recipientPredicate),
    new Claimant(sponsorKeypair.publicKey(), sponsorReclaimPredicate),
  ];

  const txBuilder = new TransactionBuilder(sourceAccount, {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.createClaimableBalance({
        asset: Asset.native(),
        amount: String(amountXlm),
        claimants,
      })
    )
    .setTimeout(60);

  if (memoText && memoText.trim().length > 0) {
    txBuilder.addMemo(Memo.text(memoText.trim().slice(0, 28)));
  }

  const tx = txBuilder.build();
  tx.sign(sponsorKeypair);

  const result = await horizon.submitTransaction(tx);

  // Query Horizon effects for this transaction to extract the exact Claimable Balance ID
  const effectsPage = await horizon.effects().forTransaction(result.hash).limit(20).call();
  const createdEffect = effectsPage.records.find(
    (e) => e.type === 'claimable_balance_created'
  );
  const balanceId = createdEffect?.balance_id ?? null;

  return {
    hash: result.hash,
    ledger: result.ledger,
    feeChargedStroops: result.fee_charged,
    balanceId,
    sponsor: sponsorKeypair.publicKey(),
    recipient: recipientPublicKey.trim(),
    amountXlm: String(amountXlm),
    releaseAt: schedule.releaseAt,
    expiryAt: schedule.expiryAt,
    explorerTxUrl: `${STELLAR_EXPERT_TX_BASE}${result.hash}`,
    explorerBalanceUrl: balanceId ? `${STELLAR_EXPERT_CB_BASE}${balanceId}` : null,
  };
}

/**
 * Claim an eligible Claimable Balance on Stellar Testnet.
 */
export async function claimMilestoneEscrow({ claimerSecret, balanceId }) {
  const claimerKeypair = Keypair.fromSecret(claimerSecret.trim());
  const horizon = createHorizonServer();
  const sourceAccount = await horizon.loadAccount(claimerKeypair.publicKey());

  const tx = new TransactionBuilder(sourceAccount, {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.claimClaimableBalance({
        balanceId: balanceId.trim(),
      })
    )
    .addMemo(Memo.text('OrbitSettle Claim'))
    .setTimeout(60)
    .build();

  tx.sign(claimerKeypair);
  const result = await horizon.submitTransaction(tx);

  return {
    hash: result.hash,
    ledger: result.ledger,
    feeChargedStroops: result.fee_charged,
    balanceId: balanceId.trim(),
    claimer: claimerKeypair.publicKey(),
    explorerTxUrl: `${STELLAR_EXPERT_TX_BASE}${result.hash}`,
  };
}

/**
 * Submit an atomic multi-recipient batch payout in a single Stellar L1 transaction,
 * anchored by a deterministic SHA-256 Memo.hash of the payout manifest.
 */
export async function submitAtomicBatch({ sponsorSecret, plan, manifestHashHex }) {
  const sponsorKeypair = Keypair.fromSecret(sponsorSecret.trim());
  const horizon = createHorizonServer();
  const sourceAccount = await horizon.loadAccount(sponsorKeypair.publicKey());

  // Validate every destination with full StrKey CRC16 checksum before building
  for (const row of plan.rows) {
    if (!isValidStrKeyPublic(row.destination)) {
      throw new Error(`Row ${row.index}: invalid StrKey checksum for ${row.destination}`);
    }
  }

  const feePerOp = 1000;
  const txBuilder = new TransactionBuilder(sourceAccount, {
    fee: String(feePerOp),
    networkPassphrase: Networks.TESTNET,
  });

  for (const row of plan.rows) {
    txBuilder.addOperation(
      Operation.payment({
        destination: row.destination,
        asset: Asset.native(),
        amount: row.amountXlm,
      })
    );
  }

  if (manifestHashHex && /^[0-9a-f]{64}$/i.test(manifestHashHex)) {
    txBuilder.addMemo(Memo.hash(manifestHashHex));
  }

  const tx = txBuilder.setTimeout(60).build();
  tx.sign(sponsorKeypair);

  const result = await horizon.submitTransaction(tx);
  return {
    hash: result.hash,
    ledger: result.ledger,
    feeChargedStroops: result.fee_charged,
    operationCount: plan.operationCount,
    totalXlm: plan.totalXlm,
    manifestHashHex,
    sponsor: sponsorKeypair.publicKey(),
    explorerTxUrl: `${STELLAR_EXPERT_TX_BASE}${result.hash}`,
  };
}

/**
 * Build an UNSIGNED Transaction Envelope XDR for a dual-branch Claimable Balance escrow.
 * Allows sponsors to inspect or sign externally (Freighter, hardware wallet, Stellar Lab)
 * without ever exposing a secret key to the browser.
 */
export async function buildUnsignedEscrowXdr({
  sponsorPublicKey,
  recipientPublicKey,
  amountXlm,
  schedule,
  memoText = 'OrbitSettle Escrow',
}) {
  if (!isValidStrKeyPublic(sponsorPublicKey) || !isValidStrKeyPublic(recipientPublicKey)) {
    throw new Error('Sponsor and recipient must be valid Stellar Ed25519 public keys.');
  }
  const horizon = createHorizonServer();
  const sourceAccount = await horizon.loadAccount(sponsorPublicKey.trim());

  const releaseTs = String(schedule.releaseAt);
  const expiryTs = String(schedule.expiryAt);
  const recipientPredicate = schedule.immediateRelease
    ? Claimant.predicateBeforeAbsoluteTime(expiryTs)
    : Claimant.predicateAnd(
        Claimant.predicateNot(Claimant.predicateBeforeAbsoluteTime(releaseTs)),
        Claimant.predicateBeforeAbsoluteTime(expiryTs)
      );
  const sponsorReclaimPredicate = Claimant.predicateNot(
    Claimant.predicateBeforeAbsoluteTime(expiryTs)
  );

  const txBuilder = new TransactionBuilder(sourceAccount, {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.createClaimableBalance({
        asset: Asset.native(),
        amount: String(amountXlm),
        claimants: [
          new Claimant(recipientPublicKey.trim(), recipientPredicate),
          new Claimant(sponsorPublicKey.trim(), sponsorReclaimPredicate),
        ],
      })
    )
    .setTimeout(300);

  if (memoText && memoText.trim().length > 0) {
    txBuilder.addMemo(Memo.text(memoText.trim().slice(0, 28)));
  }

  const tx = txBuilder.build();
  return {
    xdr: tx.toXDR(),
    networkPassphrase: Networks.TESTNET,
    operationCount: 1,
    feeStroops: tx.fee,
  };
}

/**
 * Build an UNSIGNED Transaction Envelope XDR for an atomic multi-recipient batch payout.
 */
export async function buildUnsignedBatchXdr({ sponsorPublicKey, plan, manifestHashHex }) {
  if (!isValidStrKeyPublic(sponsorPublicKey)) {
    throw new Error('Sponsor must be a valid Stellar Ed25519 public key.');
  }
  for (const row of plan.rows) {
    if (!isValidStrKeyPublic(row.destination)) {
      throw new Error(`Row ${row.index}: invalid StrKey checksum for ${row.destination}`);
    }
  }
  const horizon = createHorizonServer();
  const sourceAccount = await horizon.loadAccount(sponsorPublicKey.trim());

  const txBuilder = new TransactionBuilder(sourceAccount, {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  });
  for (const row of plan.rows) {
    txBuilder.addOperation(
      Operation.payment({
        destination: row.destination,
        asset: Asset.native(),
        amount: row.amountXlm,
      })
    );
  }
  if (manifestHashHex && /^[0-9a-f]{64}$/i.test(manifestHashHex)) {
    txBuilder.addMemo(Memo.hash(manifestHashHex));
  }
  const tx = txBuilder.setTimeout(300).build();
  return {
    xdr: tx.toXDR(),
    networkPassphrase: Networks.TESTNET,
    operationCount: plan.operationCount,
    feeStroops: tx.fee,
    manifestHashHex,
  };
}

/**
 * Live On-Chain Audit Verifier: inspect any Stellar Testnet tx hash directly from Horizon.
 */
export async function verifyTransactionOnChain(txHash) {
  const cleanHash = String(txHash ?? '').trim();
  if (!/^[0-9a-f]{64}$/i.test(cleanHash)) {
    throw new Error('Transaction hash must be a 64-character hex string.');
  }
  const horizon = createHorizonServer();
  const [tx, opsPage] = await Promise.all([
    horizon.transactions().transaction(cleanHash).call(),
    horizon.operations().forTransaction(cleanHash).limit(100).call(),
  ]);

  let memoDecoded = tx.memo || '';
  if (tx.memo_type === 'hash' && tx.memo) {
    // Horizon returns Memo.hash in base64; convert to hex for manifest comparison
    const bytes = Uint8Array.from(atob(tx.memo), (c) => c.charCodeAt(0));
    memoDecoded = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  return {
    hash: tx.hash,
    successful: tx.successful,
    ledger: tx.ledger_attr,
    createdAt: tx.created_at,
    sourceAccount: tx.source_account,
    feeChargedStroops: tx.fee_charged,
    operationCount: tx.operation_count,
    memoType: tx.memo_type,
    memoHexOrText: memoDecoded,
    explorerUrl: `${STELLAR_EXPERT_TX_BASE}${tx.hash}`,
    operations: opsPage.records.map((op) => ({
      id: op.id,
      type: op.type,
      from: op.from || op.sponsor || op.source_account,
      to: op.to || (op.claimants ? op.claimants.map((c) => c.destination).join(', ') : ''),
      amount: op.amount || null,
      asset: op.asset_type === 'native' || op.asset === 'native' ? 'XLM' : op.asset_code || op.asset || '',
      balanceId: op.balance_id || null,
    })),
  };
}

/**
 * Inspect a live Claimable Balance by its 72-char hex ID.
 */
export async function inspectClaimableBalance(balanceId) {
  const cleanId = String(balanceId ?? '').trim();
  const horizon = createHorizonServer();
  const cb = await horizon.claimableBalances().claimableBalance(cleanId).call();
  return {
    id: cb.id,
    asset: cb.asset === 'native' ? 'XLM' : cb.asset,
    amount: cb.amount,
    sponsor: cb.sponsor,
    lastModifiedLedger: cb.last_modified_ledger,
    lastModifiedTime: cb.last_modified_time,
    explorerUrl: `${STELLAR_EXPERT_CB_BASE}${cb.id}`,
    claimants: cb.claimants.map((c) => ({
      destination: c.destination,
      predicate: describeHorizonPredicate(c.predicate),
    })),
  };
}
