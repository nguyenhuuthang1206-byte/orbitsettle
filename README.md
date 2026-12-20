# OrbitSettle

Time-locked milestone escrow and atomic multi-recipient batch settlement on **Stellar Testnet (Protocol 30 "Bell")**, built with `@stellar/stellar-sdk` v17.5.0.

- **Live Demo (GitHub Pages):** https://nguyenhuuthang1206-byte.github.io/orbitsettle/
- **Repository:** https://github.com/nguyenhuuthang1206-byte/orbitsettle

## Why this exists

Open-source bounty organizers, grant committees, and remote contractor teams often need two settlement primitives:

1. **Time-locked milestone escrow with automatic expiry refund** — release funds to a contributor during a defined claim window, and return funds to the sponsor if unclaimed after the deadline.
2. **Atomic multi-recipient batch payouts with audit trails** — pay up to 100 contributors in one all-or-nothing transaction with a verifiable receipt.

On EVM chains, both require deploying and auditing custom smart contracts. Stellar provides native L1 `ClaimableBalance` predicates and 100-operation atomic transactions out of the box at base fees of 100 stroops (`0.00001 XLM`) per operation. OrbitSettle wraps those L1 primitives into a clean workbench and a reusable zero-dependency core engine (`src/core/`).

## What it does

- **On-Chain Audit Verifier:** Queries Horizon Testnet directly for any 64-character transaction hash or 72-character Claimable Balance ID, decodes base64 `Memo.hash` back into hex, and lists every operation and predicate rule.
- **Testnet Sandbox Wallets:** Generates ephemeral Testnet keypairs in `sessionStorage` and funds them with 10,000 test XLM via official Stellar Friendbot so anyone can test end-to-end without configuring external wallets.
- **Dual-Branch Milestone Escrow (`ClaimPredicate`):**
  - Branch A (Recipient): `beforeAbsoluteTime(expiryAt)` for immediate release, or `AND(NOT(beforeAbsoluteTime(releaseAt)), beforeAbsoluteTime(expiryAt))` for delayed release.
  - Branch B (Sponsor): `NOT(beforeAbsoluteTime(expiryAt))` for automatic post-deadline reclaim.
- **Atomic Batch Settlement:** Parses CSV payout manifests (`destination, amount_xlm, label`), sums amounts in exact `BigInt` stroops (zero floating-point drift), computes a deterministic SHA-256 digest of the canonical manifest, attaches it via `Memo.hash`, and submits up to 100 payment operations in a single atomic transaction.
- **Live Protocol 30 Telemetry:** Displays latest Horizon Testnet ledger sequence, protocol version (`v30`), base fee in stroops, and Soroban RPC health.

## Verified Stellar Testnet Proof (Protocol 30)

Executed against `https://horizon-testnet.stellar.org` and `https://soroban-testnet.stellar.org` on 2026-12-20 via `npm run verify:testnet`:

| Step | Ledger | Fee | Reference |
| :--- | ---: | ---: | :--- |
| **1. Dual-branch Claimable Balance Escrow (125.5 XLM)** | `6342685` | `100 stroops` | Tx: [`2b15554c...a3d494`](https://stellar.expert/explorer/testnet/tx/2b15554caee75a088d471c182647f3e7efe09711e2c91731be51e9afdca3d494)<br>Balance ID: `00000000b83137926700d3b64863f84eb998b34d43b3b21de7b2e897b014006afc9ccbb8` |
| **2. Recipient On-Chain Claim (125.5 XLM)** | `6342686` | `100 stroops` | Tx: [`4d5bb41a...1e0a62`](https://stellar.expert/explorer/testnet/tx/4d5bb41ac9a1131ed742cb06a3c903c30f62cbf92b8ca5142fc69db7211e0a62) |
| **3. Atomic 3-Recipient Batch (92.5 XLM + SHA-256 Memo)** | `6342687` | `300 stroops` | Tx: [`1b9ace33...b809ae`](https://stellar.expert/explorer/testnet/tx/1b9ace33efd2d7aba679856ee09b37c19944f63fb5b78974c0e1238002b809ae)<br>SHA-256 Memo: `b66cbb33422117efe4b8ac34e63073107e16bbcbc10364f648fba70a9ec95b4e` |

All three hashes are pre-loaded as one-click audit buttons on the home screen and verified live against Horizon Testnet.

## How to run

Requirements: **Node.js 22+** and **npm**. No environment variables or API keys are required.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).

### Run unit tests

```bash
npm test
```

### Run a fresh end-to-end Stellar Testnet proof

```bash
npm run verify:testnet
```

This creates fresh ephemeral Testnet keypairs, funds them with Friendbot, executes an escrow create, an on-chain claim, and a 3-recipient atomic batch payout, then verifies all three transactions back from Horizon Testnet. Secret keys are never printed or saved.

### Production build

```bash
npm run build
```

## Architecture

```text
src/
├── core/
│   ├── stroops.js         # Exact BigInt stroop conversion & fee estimation
│   ├── predicates.js      # Dual-branch ClaimPredicate schedule & Horizon tree formatter
│   ├── batchPlan.js       # CSV parser, 100-op validator & Web Crypto SHA-256 manifest hash
│   └── stellarClient.js   # @stellar/stellar-sdk v17.5.0 Horizon + Soroban RPC client
├── data/
│   └── verifiedProof.js   # Public Testnet transaction hashes & ledger numbers
└── ui/
    ├── styles.css         # Responsive light theme (1440px desktop & 390px mobile)
    └── app.js             # Browser workbench wired to src/core/
scripts/
└── verify_testnet_e2e.mjs # Reproducible live Testnet verification script
tests/
└── unit.test.js           # Node native test runner suite
```

## Current scope and honest limits

- **Network:** Configured for **Stellar Testnet** only. Mainnet signing and hardware/browser wallet connectors (Varial / Stellar Wallets Kit) are intentionally omitted from this build so judges can run full escrow and batch flows with zero real-fund risk.
- **Asset:** Native `XLM` is implemented end-to-end. Issued assets (USDC, EURC) follow the same `Operation.createClaimableBalance` and `Operation.payment` paths once trustlines exist, and are left as the next milestone.

## License

MIT — see [LICENSE](./LICENSE).
