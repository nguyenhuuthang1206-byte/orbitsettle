# OrbitSettle

Zero-contract L1 milestone escrow (with automatic post-expiry sponsor reclaim) and 100-recipient atomic batch settlement on **Stellar Testnet (Protocol 30 "Bell")** at `100 stroops` (`0.00001 XLM`) per operation.

- **Live Demo (No Wallet Needed):** https://nguyenhuuthang1206-byte.github.io/orbitsettle/
- **Repository:** https://github.com/nguyenhuuthang1206-byte/orbitsettle
- **Demo video (2 min, synthesized narration):** https://youtu.be/EsmoVEx-b88

![OrbitSettle Desktop Workbench](docs/screenshots/desktop_1440.png)

## 30-Second Judge Walkthrough (No Wallet Required)

1. Open the live demo above and click **`Run 30-Sec Judge Audit (No Wallet)`** in the hero.
2. In under 5 seconds, the browser queries Horizon Testnet and Soroban RPC live to verify **6 checks**:
   - Protocol 30 telemetry and Soroban RPC health
   - Branch A Recipient Claim confirmed on-chain (`#6376093`)
   - Branch B Sponsor Auto-Reclaim after expiry confirmed on-chain (`#6376099`)
   - Atomic 3-recipient batch CSV ↔ on-chain `Memo.hash` SHA-256 bit-for-bit `MATCH`
   - Tampered CSV (`+0.01 XLM`) caught and rejected (`MISMATCH`)
   - Recorded L1 validator rejection (`tx_failed / op_cannot_claim`) when the sponsor tried to reclaim before `expiryAt`

## Problem and approach

Grant committees, bounty organizers, and remote teams repeatedly need two settlement flows: timed milestone escrows that refund automatically if unclaimed, and atomic multi-recipient payroll batches with audit trails. On EVM chains both require deploying and auditing custom contracts. OrbitSettle uses native Stellar L1 `ClaimableBalance` predicates and 100-operation atomic transactions directly (`@stellar/stellar-sdk` v17.5.0), leaving **zero custom smart-contract audit surface**.

## Verified Stellar Testnet Proof (Protocol 30)

Executed against `https://horizon-testnet.stellar.org` and `https://soroban-testnet.stellar.org` on **2026-12-22** via `npm run verify:testnet`:

| Step | Ledger | Result / Fee | Reference |
| :--- | ---: | :--- | :--- |
| **1. Branch A · Create Escrow (125.5 XLM)** | `6376091` | `SUCCESS · 100 stroops` | Tx: [`d20bb43e...79014a`](https://stellar.expert/explorer/testnet/tx/d20bb43eac2bc52301d3a1db1d6e40d5a3523d8ebdde091002183fa67c79014a)<br>Balance ID: `00000000a2e426f56698d229b7f59d58bc2daf11cc3129ac2201afb27074182ff5c378c9` |
| **1b. Negative Check · Early Sponsor Reclaim** | — | **`REJECTED BY L1`** (`tx_failed / op_cannot_claim`) | Sponsor attempted to claim Balance `00000000a2e426f5...c378c9` before `expiryAt`; rejected by Stellar L1 validators. |
| **2. Branch A · Recipient Claim (125.5 XLM)** | `6376093` | `SUCCESS · 100 stroops` | Tx: [`97ad6812...67c76c`](https://stellar.expert/explorer/testnet/tx/97ad68126b629c177a6e2d7a7199b76f5867f07e06f15123e158db446567c76c) |
| **3. Branch B · Short-Expiry Escrow (42 XLM)** | `6376094` | `SUCCESS · 100 stroops` | Tx: [`21aca4ff...902b81`](https://stellar.expert/explorer/testnet/tx/21aca4ff8e107e653983d28a017d468c5d1fd067f772150d20ea9b9750902b81)<br>Balance ID: `00000000ef4c91c5d6778c1466e2a4db532d7337e4d8ca8e0749500a33c23ccbce5295c9` |
| **4. Branch B · Sponsor Auto-Reclaim (42 XLM)** | `6376099` | `SUCCESS · 100 stroops` | Tx: [`8e3fcbe9...27ee4`](https://stellar.expert/explorer/testnet/tx/8e3fcbe9419bb3728b48ccd351c0b3a8298e429dabb8b522f37ad9182aa27ee4) |
| **5. Atomic 3-Op Batch (92.5 XLM + SHA-256)** | `6376100` | `SUCCESS · 300 stroops` | Tx: [`b3879b66...03eaa9`](https://stellar.expert/explorer/testnet/tx/b3879b66a125af3beae28a74d02c688e6e23b950d402926b9229034f5703eaa9)<br>SHA-256 Memo: `c4dde737d394b4668557e70c07a6abfcdb6da6949ecc970c02dd787b3f906129` |

## Build Progress (Stellar Hacks: Full Orbit)

Built from scratch during the hackathon window (no pre-existing codebase):

- **2026-12-20 (`102edc5`, `c07f1a4`):** Implemented core BigInt stroop math, `ClaimPredicate` schedule engine, Horizon + Soroban RPC client, 7 unit tests, initial 3-tx Testnet proof, GitHub Actions CI + Pages deploy.
- **2026-12-21 (`be2979e`):** Added live Branch B Sponsor Auto-Reclaim E2E proof, CSV ↔ `Memo.hash` SHA-256 verifier, unsigned XDR export (`buildUnsignedEscrowXdr`, `buildUnsignedBatchXdr`), expanded to 9 unit tests, redesigned UI to Orbital Blueprint (`DESIGN.md`, 1440px/390px verified, 0 axe-core accessibility violations).
- **2026-12-22:** Added live L1 negative rejection proof (`tx_failed / op_cannot_claim` on early sponsor reclaim), one-click **30-Sec Judge Audit (No Wallet)** in the hero with tamper detection, and verified fresh clone + axe-core 0 violations.

## Run locally

Requires **Node.js 22+** and **npm**. No API keys or `.env` files are needed.

```bash
npm install
npm test
npm run dev
```

To reproduce all 5 live Testnet transactions plus the on-chain negative rejection check:

```bash
npm run verify:testnet
```

## Security, trust model, and honest limits

- **On-chain enforcement:** Claim windows and post-expiry reclaim are enforced directly by Stellar L1 validators via `ClaimPredicate` (no backend cron or custodian).
- **Exact arithmetic:** All amounts and fees use `BigInt` stroops (`1 XLM = 10,000,000 stroops`), rejecting negative values or >7 decimal places.
- **Key handling:** Sandbox Testnet keys stay in browser `sessionStorage` only for testing. Production or multisig flows use **Export Unsigned XDR** for external signing (Freighter, hardware wallet, or Stellar Laboratory).
- **Current limits:** Configured for **Stellar Testnet** and native `XLM`. Issued assets (USDC/EURC with trustline checks) and direct browser wallet signing are planned for the next release.

## License

MIT — see [LICENSE](./LICENSE).
