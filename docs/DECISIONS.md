# Firebreak Architectural Decisions

This log records every major technical choice for Firebreak, the options considered, the criteria used, and why each option won.

## 1. Per-borrower custody pods via CAP-85 `ExternalRef`

- **Criteria:** Isolate issuer freeze and clawback risk per borrower, avoid duplicating identical Wasm bytecode across hundreds of pods, support atomic fleet upgrades, and preserve an owner opt-out.
- **Options considered:**
  - Single pooled vault (`contracts/pooled-vault` control). Rejected because one issuer freeze blocks withdrawals for everyone (`Error #11`) and clawbacks socialize losses across unaffected depositors.
  - Classic per-user deployed contract copying the full Wasm every time. Rejected because it multiplies Wasm storage footprint and lacks atomic fleet upgrades.
  - CAP-85 `ExternalRef` pod fleet (`ContractExecutable::ExternalRef` referencing one `2,491B` Wasm hash) with owner-only `pin_to_wasm`.
- **Decision:** CAP-85 `ExternalRef` pods. Measured Deployment #4 Testnet deploy cost is `659,810` stroops and owner `pin_to_wasm` is `4,193` stroops.
- **Reference:** Stellar Protocol 28 CAP-85 specification.

## 2. Fleet upgrade gate via CAP-87 `ml_dsa_44_verify`

- **Criteria:** Prevent a single compromised admin Ed25519 key from upgrading the entire pod fleet silently, and prevent signature replay across upgrades.
- **Options considered:**
  - Admin-only `upgrade_pod_fleet`. Rejected because one compromised key upgrades every non-pinned pod.
  - Multisig Ed25519 only. Viable, but misses Stellar Protocol 30's native post-quantum signature primitive.
  - Dual gate: `admin.require_auth()` plus domain-separated CAP-87 `ml_dsa_44_verify` over `(contract_id || new_wasm_hash || nonce_be)` with strictly monotonic `nonce`.
- **Decision:** CAP-87 ML-DSA-44 co-signature gate. Measured Deployment #4 Testnet upgrade cost is `16,815` stroops, and both bad signatures and replayed nonces fail on-chain.
- **Reference:** Stellar Protocol 30 CAP-87 specification.

## 3. Cash repayments via CAP-84 muxed contract addresses (`W...`)

- **Criteria:** Keep cash repayments in a single shared liquidity pool while preserving deterministic per-loan attribution on-chain without memos or off-chain indexers.
- **Options considered:**
  - Separate cash pool per pod. Rejected because it fragments `tUSDC` liquidity.
  - Plain `C...` transfer plus off-chain memo matching. Rejected because unattributed transfers break atomic on-chain reconciliation.
  - CAP-84 muxed contract address (`W...`) derived from `(coordinator_address, loan_id)` passed to `repay_via_muxed`.
- **Decision:** CAP-84 `W...` repayment routing. Plain `C...` transfers are rejected with contract error `#10` (`InvalidRepaymentAddress`). Measured Deployment #4 Testnet fee is `9,213` stroops.
- **Reference:** Stellar Protocol 30 CAP-84 specification.

## 4. Separate unrestricted issuer for `tUSDC` cash pool

- **Criteria:** Match real-world separation between regulated collateral (`AUTH_REQUIRED | AUTH_REVOCABLE | AUTH_CLAWBACK_ENABLED`) and unrestricted settlement cash (`tUSDC`).
- **Options considered:**
  - One issuer for all three classic Testnet assets. Rejected during spike when seeding the cash pool failed with `#11` because `tUSDC` inherited `AUTH_REQUIRED`.
  - Dedicated unrestricted `cashIssuer` for `tUSDC`.
- **Decision:** Separate `cashIssuer` for `tUSDC`, keeping regulated issuer flags strictly on `tTBILL` and `tEUR`.

## 5. Wallet layer: Varial on Testnet, MetaMask Pubnet guard

- **Criteria:** Working browser signing on Stellar Testnet Protocol 30 with no deprecated APIs and honest network gating.
- **Options considered:**
  - `@stellar/freighter-api` (deprecated). Rejected in favor of `@stellar/varial-sdk@7.0.0`.
  - Allowing MetaMask Stellar on Testnet. Rejected because MetaMask Stellar is Pubnet-only (`connect-stellar#19`).
- **Decision:** Primary Testnet signer is Varial via `@stellar/varial-sdk@7.0.0`. `checkWalletNetworkCompatibility` in `firebreak-client` explicitly flags MetaMask as Pubnet-only on Testnet.

## 6. Serverless Testnet faucet on Vercel (`apps/web/api/faucet.ts`)

- **Criteria:** Let judges and testers mint `tTBILL`, `tEUR`, `rwaXAU`, and `tUSDC`, authorize newly created pods, and register custom Testnet SACs from the browser without exposing issuer secret keys in frontend JS.
- **Options considered:**
  - CLI-only minting via `scripts/demo.mjs`. Rejected after UX testing showed browser users got stuck without regulated test tokens.
  - Putting Testnet issuer keys in Vite env vars. Rejected because Vite bundles `VITE_*` variables publicly into client JS.
  - Vercel Node serverless function (`apps/web/api/faucet.ts`) reading Testnet-only keys from encrypted Vercel environment variables.
- **Decision:** Serverless Testnet faucet supporting classic SAC minting, ERC-3643 `rwaXAU` auto-KYC + mint (`set_verified` + `mint`), asset-aware `authorize_pod`, and 6-argument `register_asset` (`50%` LTV, `75%` liquidation LTV, `AssetKind::Sac`, `PriceSource::FixedPar`) with strict address validation and `5,000` per-call caps.

## 7. Frontend styling and motion

- **Criteria:** Distinct product identity, zero horizontal overflow at `360px`, WCAG AA+ contrast, honest status shapes, and lightweight hand-written CSS.
- **Options considered:**
  - Tailwind + Radix + Lucide template kit. Rejected as generic and indistinguishable from default hackathon builds.
  - Hand-written `tokens.css` and `retro.css` with `@fontsource` (`Unbounded`, `Bricolage Grotesque`, `Fragment Mono`), inline SVGs, and `framer-motion` spring push buttons respecting `prefers-reduced-motion`.
- **Decision:** Locked retro-tactile design system documented in `docs/DESIGN_SYSTEM.md`.

## 8. Dual-rail regulated assets (`AssetKind::Sac` + OpenZeppelin ERC-3643 `AssetKind::OzRwa`)

- **Criteria:** Support both classic regulated Stellar Asset Contracts and Soroban-native OpenZeppelin ERC-3643 tokens without altering the `2,491B` `firebreak-pod` Wasm.
- **Options considered:**
  - Classic SACs only. Rejected because emerging Stellar RWA issuers increasingly adopt OpenZeppelin `stellar-tokens` ERC-3643 compliance (`is_frozen`, `get_frozen_tokens`, `verify_identity`, `forced_transfer`).
  - Deploying a separate pod implementation for ERC-3643. Rejected because custody segregation mechanics are identical; only compliance reads differ.
  - Bridging `AssetKind::OzRwa` inside `firebreak-coordinator` via cross-contract calls. Note `stellar-tokens@0.8.0` pins `soroban-sdk@28.0.0`, so `firebreak-oz-rwa` and `firebreak-oz-verifier` compile with `soroban-sdk = "=28.0.0"` alongside the `30.1.0` Coordinator cleanly over Soroban host ABI calls.
- **Decision:** Dual-rail `AssetKind` inside `firebreak-coordinator` reusing the exact `2,491B` `firebreak-pod` Wasm. Verified on Testnet Pods #4 (`Active`) and #5 (`Quarantined` after `freeze_partial_tokens` + `forced_transfer`).

## 9. Dynamic SEP-40 pricing (`Reflector`) and `liquidate_undercollateralized`

- **Criteria:** Price non-USD and commodity-backed RWAs accurately on Testnet while keeping repayment and reconciliation safe during oracle outages, and match RedStone's SEP-40 ABI for future Mainnet migration.
- **Options considered:**
  - Hardcoded `$1.00` par for every asset. Rejected because `tEUR` and `rwaXAU` drift significantly from `$1.00`.
  - Custom proprietary oracle interface. Rejected because Stellar ecosystem feeds (Reflector on Testnet, RedStone on Mainnet) implement SEP-40 (`decimals()`, `lastprice(asset)`).
  - `PriceSource::FixedPar` for USD T-bills (`tTBILL`) and `PriceSource::Sep40` pointing to Reflector Fiat FX (`CCSSOHTB...NV4W`, 14 decimals, 300s) for `tEUR` (`EUR`) and `rwaXAU` (`XAU`). Stale (`#15`) or invalid (`#16`) quotes fail closed on `borrow`/`withdraw` while `repay_via_muxed` and `reconcile` stay live.
- **Decision:** SEP-40 `PriceSource` with `50%` borrow LTV (`5000` bps), `75%` liquidation LTV (`7500` bps), and permissionless `liquidate_undercollateralized` booking any residual shortfall into `FirstLossDeficit`.

## 10. Reused vs. newly built

- **Reused:** `@stellar/stellar-sdk`, `@stellar/varial-sdk`, `soroban-sdk`, OpenZeppelin `stellar-tokens@0.8.0` / `stellar-access@0.8.0` (for `firebreak-oz-rwa` and `firebreak-oz-verifier`), Reflector Fiat FX SEP-40 oracle on Testnet, `framer-motion`, `@fontsource`, `vite`, and `react`.
- **Built new:** `firebreak-pod`, `firebreak-coordinator`, `firebreak-sdk` (`0.2.0` on crates.io), `firebreak-oz-rwa`, `firebreak-oz-verifier`, `pooled-vault` control, `firebreak-client` (`0.2.1` on npm), serverless faucet `apps/web/api/faucet.ts`, and the web app.
