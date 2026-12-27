# Threat Model — OrbitSettle (Stellar L1 & Soroban Extension)

This threat model covers OrbitSettle's live Stellar Protocol 30 Claimable Balance escrow workbench and its planned Stellar Community Fund (SCF) Soroban multi-milestone escrow extension (`contracts/orbit_escrow`).

## 1. System Assets & Trust Boundaries
- **Assets:** Escrowed XLM / Stellar-issued USDC balances, deterministic `SHA-256` payout manifests (`Memo.hash`), Unsigned XDR transaction envelopes, and sponsor/recipient signing keys.
- **Trust Boundary:** OrbitSettle is a **zero-backend, non-custodial** browser application. Private keys never touch any server. All transaction validation is enforced by Stellar Layer 1 validators (`ClaimPredicate`) and, in the Soroban extension, by on-chain `require_auth()` and ledger timestamp checks (`env.ledger().timestamp()`).

## 2. Threat Matrix & Mitigations

| ID | Threat | Attack Vector | Mitigation & Evidence |
|---|---|---|---|
| **T1** | **Early Sponsor Reclaim (Rug Pull)** | Sponsor attempts to reclaim escrowed funds before `expiryAt` while recipient still has a valid claim window. | **Protocol-enforced L1 predicate:** Sponsor branch is gated by `not(beforeRelativeTime(expiryAt))`. Verified live on Stellar Testnet P30 (`ledgers 6376091–6376100`): early reclaim returned `tx_failed / op_cannot_claim`. In Soroban (`orbit_escrow`), `reclaim()` asserts `env.ledger().timestamp() >= milestone.expiry_ts`. |
| **T2** | **Stranded Funds (Unclaimed Escrow)** | Recipient loses key or abandons milestone, locking sponsor funds indefinitely. | Dual-branch `ClaimPredicate` guarantees deterministic fallback to Sponsor after `expiryAt` (verified live on Testnet `ledger 6359217`). |
| **T3** | **Payout Manifest Tampering** | Malicious actor alters CSV recipient or amount after settlement to dispute payment proof. | Canonical CSV rows are hashed with `SHA-256` into the 32-byte Stellar `Memo.hash` (and `manifest_hash: BytesN<32>` in Soroban). Any 1-byte CSV edit fails `verifyManifest()` (covered by `tests/unit.test.js` and the 30-Sec Judge Audit tamper check). |
| **T4** | **Floating-Point Rounding Drift** | IEEE-754 float arithmetic drops or inflates stroops (`1 XLM = 10^7 stroops`). | All amount parsing, summing, and fee calculations use exact `BigInt` stroops; amounts with `> 7` decimal places, zero, or negative values are rejected (`tests/unit.test.js`). |
| **T5** | **Batch Operation Overflow (> 100 ops)** | Oversized CSV batch exceeds Stellar's 100-operation transaction limit and fails partially. | Planner enforces a hard 100-operation cap per atomic transaction envelope and fails fast before XDR generation. |
| **T6** | **XDR Replay / Network Confusion** | Unsigned XDR built for Testnet is replayed on Mainnet or signed twice. | Every XDR envelope binds `networkPassphrase`, source account `sequenceNumber`, and explicit `timeBounds`. |
| **T7** | **Soroban Unauthorized Claim / Reentrancy (Tranche 1–2)** | Attacker invokes `claim()` or `reclaim()` for another party or double-claims a milestone. | `orbit_escrow` enforces `recipient.require_auth()` / `sponsor.require_auth()`, flips `status` to `Claimed` / `Reclaimed` **before** `token::Client::transfer` (checks-effects-interactions), and stores per-escrow monotonic IDs in persistent storage. |
| **T8** | **Missing USDC Trustline (Tranche 1)** | Batch payout includes a recipient without a Stellar USDC trustline. | Pre-flight Horizon account check validates trustline existence & limit before constructing atomic batch XDR; recipients without trustlines fall back to Claimable Balances. |

## 3. Residual Risks & Out-of-Scope Items
- **Key compromise:** If a sponsor or recipient compromises their own Freighter/hardware wallet, on-chain authorization cannot distinguish the attacker. Hardware signing via Unsigned XDR export is recommended for treasury batches.
- **Soroban formal audit:** `contracts/orbit_escrow` is a reference implementation for SCF Tranche 1 and must undergo full `cargo test`, Stellar Testnet soak testing, and Soroban Audit Bank review prior to Mainnet deployment.
