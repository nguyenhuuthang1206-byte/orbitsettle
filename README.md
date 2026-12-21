# OrbitSettle

Time-locked milestone escrow with automatic expiry reclaim and atomic 100-recipient batch settlement on **Stellar Testnet (Protocol 30 "Bell")**, built with `@stellar/stellar-sdk` v17.5.0.

- **Live Demo:** https://nguyenhuuthang1206-byte.github.io/orbitsettle/
- **Repository:** https://github.com/nguyenhuuthang1206-byte/orbitsettle

![OrbitSettle Desktop Workbench](docs/screenshots/desktop_1440.png)

## Problem and approach

Grant committees, open-source bounty programs, and remote teams repeatedly need two settlement flows:

1. **Dual-branch milestone escrow:** pay a contributor only inside a defined claim window, and return funds to the sponsor automatically if unclaimed after the deadline.
2. **Atomic multi-recipient batch payouts:** settle up to 100 payouts in one all-or-nothing transaction with a verifiable audit digest.

Instead of deploying and auditing custom escrow contracts, OrbitSettle uses Stellar Layer 1 `ClaimableBalance` predicates and 100-operation atomic transactions directly at `100 stroops` (`0.00001 XLM`) per operation. The core engine (`src/core/`) has zero external dependencies beyond `@stellar/stellar-sdk`.

## Features

- **On-Chain Audit Verifier:** Queries Horizon Testnet for any 64-character transaction hash or 72-character Claimable Balance ID, decodes base64 `Memo.hash` to hex, and lists every operation and predicate branch.
- **CSV Manifest ↔ On-Chain `Memo.hash` Verifier:** Recomputes the canonical SHA-256 digest of a payout CSV in-browser and checks bit-for-bit equality against the on-chain `Memo.hash` returned by Horizon.
- **Dual-Branch Milestone Escrow (`ClaimPredicate`):**
  - *Branch A (Payee):* `beforeAbsoluteTime(expiryAt)` or `AND(NOT(beforeAbsoluteTime(releaseAt)), beforeAbsoluteTime(expiryAt))`.
  - *Branch B (Sponsor):* `NOT(beforeAbsoluteTime(expiryAt))` for automatic post-expiry reclaim.
- **Unsigned XDR Export:** Builds unsigned transaction envelopes (`buildUnsignedEscrowXdr`, `buildUnsignedBatchXdr`) from live account sequence numbers so teams can inspect and sign externally in Freighter, hardware wallets, or Stellar Laboratory without exposing secret keys to the browser.
- **Testnet Sandbox Wallets:** Generates ephemeral Testnet keypairs in `sessionStorage` and funds them with 10,000 test XLM via official Friendbot for immediate end-to-end testing.
- **Live Protocol 30 Telemetry:** Displays Horizon ledger sequence, protocol version (`v30`), base fee in stroops, and Soroban RPC health.

## Verified Stellar Testnet Proof (Protocol 30)

Executed against `https://horizon-testnet.stellar.org` and `https://soroban-testnet.stellar.org` on 2026-12-21 via `npm run verify:testnet`:

| Step | Ledger | Fee | Reference |
| :--- | ---: | ---: | :--- |
| **1. Branch A · Create Escrow (125.5 XLM)** | `6359210` | `100 stroops` | Tx: [`c6b86890...89428a`](https://stellar.expert/explorer/testnet/tx/c6b868903cae09ff812f2834635bca383add0a3a672cc5917d95446d9989428a)<br>Balance ID: `00000000384ed3df11f51534942399dd2c559ef165743eb1a47a3cfc066461ca48310e0f` |
| **2. Branch A · Recipient Claim (125.5 XLM)** | `6359211` | `100 stroops` | Tx: [`8526a315...cc131e`](https://stellar.expert/explorer/testnet/tx/8526a315915685f4adf4b26c7ef3a4a3d286876a4e19497bbdae20e193cc131e) |
| **3. Branch B · Short-Expiry Escrow (42 XLM)** | `6359212` | `100 stroops` | Tx: [`326bbbec...3d6411`](https://stellar.expert/explorer/testnet/tx/326bbbec532ca98e3eb624615712568a6b508972857605a29e1ad43f613d6411)<br>Balance ID: `00000000b54fb4e48597ecf85346291c7b536c58091759f4bc1f7ebe9a624ff3215f3faf` |
| **4. Branch B · Sponsor Auto-Reclaim (42 XLM)** | `6359217` | `100 stroops` | Tx: [`b944748f...0ec339`](https://stellar.expert/explorer/testnet/tx/b944748fb6e3566a5027d9d9ea5ee256b16ee9618c8e7d266e8ce0ed9b0ec339) |
| **5. Atomic 3-Op Batch (92.5 XLM + SHA-256)** | `6359218` | `300 stroops` | Tx: [`afd42bae...02e91a`](https://stellar.expert/explorer/testnet/tx/afd42bae9ab8bd112440caf96424f924bd0ebf32321e83433e045887d902e91a)<br>SHA-256 Memo: `bf92b5809eadd95380d4237e25d0a33a5ee493543cd606691435e2e24d664fe4` |

All five transactions are pre-loaded as one-click audit buttons on the home screen, along with a one-click CSV-to-Memo.hash verification sample.

## Run locally

Requires **Node.js 22+** and **npm**. No API keys or `.env` files are needed.

```bash
npm install
npm test
npm run dev
```

### Reproduce live Testnet proof

```bash
npm run verify:testnet
```

Creates fresh ephemeral Testnet keypairs, funds via Friendbot, runs Branch A (Create + Recipient Claim), Branch B (Short-Expiry Create + Wait + Sponsor Auto-Reclaim), and an Atomic 3-Recipient Batch with SHA-256 `Memo.hash`, then verifies all five transactions and the CSV manifest digest against Horizon. Secret keys are never printed or saved.

### Production build

```bash
npm run build
```

## Security and trust model

- **On-chain enforcement:** Claim windows and post-expiry reclaim are enforced by Stellar L1 validators via `ClaimPredicate`, not by any off-chain server or backend cron.
- **Zero-drift arithmetic:** All XLM amounts and transaction fees are calculated in `BigInt` stroops (`1 XLM = 10,000,000 stroops`), rejecting negative values or >7 decimal places.
- **Key handling:** Sandbox Testnet keys stay in browser `sessionStorage` only for testing. Production or multisig workflows should use **Export Unsigned XDR** and sign externally (Freighter, hardware wallet, or Stellar Laboratory).
- **Current scope and limits:** Configured for **Stellar Testnet** and native `XLM`. Issued assets (USDC/EURC with trustline checks) and direct browser wallet signing are planned for the next release.

## Architecture

```text
src/
├── core/
│   ├── stroops.js         # Exact BigInt stroop math & fee estimation
│   ├── predicates.js      # Dual-branch ClaimPredicate schedule & Horizon formatter
│   ├── batchPlan.js       # CSV parser, 100-op validator, SHA-256 & manifest verifier
│   └── stellarClient.js   # Horizon + Soroban RPC client & Unsigned XDR builders
├── data/
│   └── verifiedProof.js   # Public Testnet hashes, ledgers & sample CSV (no secrets)
└── ui/
    ├── styles.css         # Orbital Blueprint UI (1440px & 390px responsive)
    └── app.js             # Workbench UI wired to src/core/
scripts/verify_testnet_e2e.mjs
tests/unit.test.js
.github/workflows/ci.yml
```

## License

MIT — see [LICENSE](./LICENSE).
