# Monitoring & Operations Plan — OrbitSettle (SCF Tranche 2 Specification)

This document defines the monitoring, alerting, and Mainnet readiness controls for OrbitSettle in alignment with the Stellar Community Fund (SCF) Build Award Handbook.

## 1. Telemetry & Health Indicators
Because OrbitSettle runs non-custodially without a centralized custody backend, monitoring focuses on **on-chain state, RPC availability, and escrow lifecycle SLAs**:

| Metric | Source | Threshold / Alert Condition | Action |
|---|---|---|---|
| **Horizon / Soroban RPC Uptime** | Public Horizon & redundant RPC endpoints (`horizon.stellar.org`, secondary provider) | HTTP `!= 200` or ledger lag `> 15s` for 2 consecutive probes | Failover UI/CLI read endpoint to secondary RPC and display degraded-network banner. |
| **Escrow Expiry SLA** | On-chain Claimable Balance / `orbit_escrow` ledger entries | Active unclaimed milestone within `24h` of `expiry_ts` | Emit reminder webhook / CLI report to recipient and sponsor so legitimate claims are not missed. |
| **Unexpected Rejection Spike** | Horizon transaction result codes (`op_cannot_claim`, `op_no_trust`, `tx_bad_seq`) | `> 5%` failed submissions in a 1h window | Inspect predicate clock skew or missing USDC trustlines; update pre-flight validator. |
| **Contract Storage TTL (Soroban)** | `orbit_escrow` persistent ledger entry TTL | TTL remaining `< 7 days` for any `Locked` milestone | Invoke `extend_ttl` via keeper script before archival threshold. |
| **Static Bundle Integrity** | GitHub Actions CI + GitHub Pages health check | CI test failure or Pages HTTP `!= 200` | Block release merge; roll back to last green tagged commit. |

## 2. Incident Response Runbook
1. **RPC Outage:** Switch `STELLAR_RPC_URL` / `HORIZON_URL` configuration to backup endpoint; no user funds are at risk because all escrow state lives on Stellar L1.
2. **Contract Bug Discovered on Testnet:** Halt Mainnet rollout, add regression test reproducing the fault, patch `orbit_escrow`, and re-verify on Testnet.
3. **Emergency Pause Policy (Mainnet):** Completed/locked milestones remain governed by deterministic time predicates so neither OrbitSettle maintainers nor sponsors can censor valid recipient claims.

## 3. Mainnet Launch Readiness Checklist (Tranche 3 Gate)
- [ ] `npm test` (JS unit + manifest verification) and `cargo test` (Soroban Rust unit + negative tests) 100% passing in CI.
- [ ] Live Testnet E2E soak run covering ≥ 20 batch recipients, issued USDC SAC transfers, claim, expiry reclaim, and early-reclaim rejection.
- [ ] External security review via Soroban Audit Bank / peer review completed with 0 unresolved Critical/High findings.
- [ ] Public verification receipts (`Memo.hash` + ledger IDs) published for ≥ 3 pilot settlement batches.
