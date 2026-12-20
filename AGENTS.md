# AGENTS.md — Run & Verification Guide for OrbitSettle

## Prerequisites
- Node.js 22.12+ (tested on Node v26.13.1)
- npm 10+
- No environment variables, API keys, or secrets required.

## One-command setup & start
```bash
npm install && npm run dev
```
Starts the Vite dev server on `http://localhost:5173`.

## Unit test suite (offline, deterministic)
```bash
npm test
```
Runs `node --test tests/unit.test.js` (BigInt stroop math, ClaimPredicate lifecycle transitions, CSV batch planner, and SHA-256 manifest hashing).

## Live Stellar Testnet verification (on-chain)
```bash
npm run verify:testnet
```
Executes live transactions against `https://horizon-testnet.stellar.org` and `https://soroban-testnet.stellar.org` using ephemeral Friendbot-funded accounts, verifies every transaction hash and `Memo.hash` on Horizon, and prints ledger numbers and explorer URLs.

## Production static build
```bash
npm run build
```
Outputs static assets into `dist/`.
