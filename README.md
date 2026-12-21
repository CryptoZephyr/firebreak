# Firebreak

Segregated Soroban collateral pods for regulated Stellar assets, so one issuer freeze, partial freeze, KYC revocation, clawback, or forced transfer stays inside one borrower's loan instead of locking up or draining the whole lending pool.

- **Live app:** https://firebreak-hq.vercel.app
- **Rust SDK (crates.io):** https://crates.io/crates/firebreak-sdk (`0.2.0`)
- **TypeScript SDK (npm):** https://www.npmjs.com/package/firebreak-client (`0.2.0`)
- **Docs:** [Decisions](docs/DECISIONS.md) | [Design system](docs/DESIGN_SYSTEM.md) | [Demo script](docs/DEMO_SCRIPT.md)

## Problem

On Stellar, tokenized real-world assets such as treasury funds, regulated stablecoins, and ERC-3643 security tokens carry compliance controls (`AUTH_REQUIRED`, `AUTH_REVOCABLE`, `AUTH_CLAWBACK_ENABLED`, or `is_frozen`, `get_frozen_tokens`, `verify_identity`, `forced_transfer`). When a lending market pools multiple borrowers' regulated collateral in one vault contract, a single issuer action bricks withdrawals for everyone (`Error #11`) and drains the shared bucket so healthy depositors absorb the loss.

Firebreak combines five Stellar ecosystem primitives:

- **CAP-85 `ExternalRef` pods:** Each borrower gets a dedicated pod contract instance referencing one shared `2,491B` Wasm implementation, with 1-tx atomic fleet upgrades and an optional owner-only `pin_to_wasm` opt-out.
- **CAP-87 `ml_dsa_44_verify`:** Fleet upgrades require both admin auth and a domain-separated, nonce-bound post-quantum ML-DSA-44 co-signature.
- **CAP-84 muxed contract addresses (`W...`):** Unrestricted `tUSDC` cash repayments route into one shared Coordinator cash pool with deterministic per-loan `to_muxed_id` attribution.
- **Dual-rail `AssetKind` (`Sac` + OpenZeppelin ERC-3643 `OzRwa`):** Protects both classic regulated Stellar Asset Contracts and Soroban-native ERC-3643 security tokens under the same `2,491B` pod contract.
- **SEP-40 Dynamic Oracle Pricing (`PriceSource`):** Live Reflector Fiat FX quotes on Testnet (`EUR/USD`, `XAU/USD`, 14 decimals) with fail-closed staleness guards on `borrow`/`withdraw`, fail-open `repay_via_muxed`/`reconcile`, and `liquidate_undercollateralized` at 75% liquidation LTV.

All pod addresses, balances, and repayment IDs are public and auditable on Stellar. Firebreak provides segregated custody, not privacy or ZK hiding.

## Architecture

```mermaid
flowchart LR
  B1[Borrower 1] -->|deposit / borrow / withdraw| C[Firebreak Coordinator v2]
  B2[Borrower 2] -->|deposit / borrow / withdraw| C
  B1 -->|repay tUSDC via W... muxed id| C
  O[Reflector SEP-40 Oracle] -->|EUR/USD & XAU/USD| C
  C -->|CAP-85 ExternalRef| P1[Pod #1 tTBILL Active v2]
  C -->|CAP-85 ExternalRef pinned| P2[Pod #2 tTBILL Quarantined v1]
  C -->|AssetKind::OzRwa| P4[Pod #4 rwaXAU Active]
  C -->|AssetKind::OzRwa| P5[Pod #5 rwaXAU Quarantined]
  I[Regulated Issuer] -->|freeze / clawback / forced_transfer| P2
  I -->|partial freeze / forced_transfer| P5
  A[Admin + CAP-87 ML-DSA-44] -->|upgrade_pod_fleet + nonce| C
  P1 -.->|500 tTBILL intact| B1
  P2 -.->|400 clawed back, 150 deficit| D[FirstLossDeficit]
```

## Screenshots

| Landing (360x780 mobile) | My Pod (360x780 mobile) | SDK & Deployment (1280x720 desktop) |
| --- | --- | --- |
| ![Firebreak landing mobile](docs/screenshots/landing-mobile.png) | ![Firebreak My Pod mobile](docs/screenshots/mypod-mobile.png) | ![Firebreak SDK desktop](docs/screenshots/sdk-desktop.png) |

## Packages and Contracts

- `contracts/firebreak-sdk` (`0.2.0`): reusable 5-call Rust SDK (`ensure_pod`, `deposit_to_pod`, `reconcile`, `release_from_pod`, `is_quarantined`) plus `AssetKind`, `PriceSource`, `Sep40Config`, `HealthInfo`, and errors `#1` to `#18`.
- `packages/firebreak-client` (`0.2.0`): TypeScript SDK with Soroban enum and error decoders, `getHealth`, `getAssetConfig`, CAP-84 `W...` helpers, CAP-87 ML-DSA-44 signing, and MetaMask Pubnet-only guard.
- `contracts/firebreak-pod`: unchanged `2,491B` CAP-85 segregated custody pod (built as `v1` and `v2` Wasm).
- `contracts/firebreak-coordinator`: multi-asset dual-rail Coordinator (`Sac` + `OzRwa`) with SEP-40 valuation, fail-closed `borrow`/`withdraw`, `liquidate_undercollateralized`, fleet upgrades, and CAP-84 `W...` repayments.
- `contracts/firebreak-oz-rwa` & `contracts/firebreak-oz-verifier`: OpenZeppelin `stellar-tokens` `0.8.0` ERC-3643 `rwaXAU` token and on-chain `IdentityVerifier`.
- `contracts/pooled-vault`: intentionally vulnerable pooled-bucket control contract showing freeze and clawback contagion side by side.
- `apps/web`: Vite + React 19 + TypeScript web app with a dedicated landing page (`#/`), 3-asset Attack Lab (`#/lab`), guided My Pod desk with live SEP-40 health (`#/pod`), SDK view (`#/sdk`), and Vercel serverless Testnet faucet (`apps/web/api/faucet.ts`).

## User Guide

1. **Overview (`#/`):** Compare `500.00 tTBILL` intact in Firebreak vs `300.00 tTBILL` pooled and launch either My Pod or Attack Lab.
2. **Attack Lab (`#/lab`):** Toggle `tTBILL` (`Sac · FixedPar`), `tEUR` (`Sac · Reflector EUR/USD`), or `rwaXAU` (`OZ ERC-3643 · Reflector XAU/USD`) and step through each live Testnet transaction.
3. **My Pod (`#/pod`):**
   - **Read-only (no wallet needed):** Pod #1 auto-loads on open. Switch to Pod #2 (`tTBILL Quarantined`), Pod #3 (`tEUR Reflector FX`), Pod #4 (`rwaXAU Active`), or Pod #5 (`rwaXAU Quarantined`).
   - **Interactive (Varial on Stellar Testnet):** Fund XLM via Friendbot, add trustlines and mint demo tokens via `/api/faucet`, create and authorize your pod, send or receive Testnet tokens, and run `Deposit`, `Borrow`, `Repay` (`W...`), `Withdraw`, `Pin`, and `Reconcile`.
4. **SDK (`#/sdk`):** Copy `0.2.0` Rust and TypeScript snippets and inspect live Testnet contract IDs.

## Live Testnet Deployment #4 (Protocol 30)

Verified end to end via `bash scripts/demo.sh` (`deployments/testnet.json`):

| Item | Address / Hash |
| --- | --- |
| Coordinator (`27,622B`) | `CAGI2EVQEIQ4N42UR25D3AVGIOWTCUXRZ63PEXQ3DVTACUQ6JPOC6PR2` |
| PooledVault control (`5,430B`) | `CCQSHP3BNVPREUULH2HRV4DH3INSLOUWOA33ORIMWZJQRZRNMIPGKKXE` |
| OZ ERC-3643 `rwaXAU` (`7,886B`) | `CA6IVOIG337ZNQ55YWTUSRV4JDYGW63USLE4NR5IH237ZDO6XWF6ZAX5` |
| OZ `IdentityVerifier` (`2,662B`) | `CD7IYS63TG6YLVAUDFV6HXZDIENINWVMQ6QSV3EQ6IAJCG5GFARJ5U6B` |
| Reflector Fiat FX Oracle (SEP-40) | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` |
| `firebreak-pod` v1 Wasm (`2,491B`) | `472a771f95032f73e9b188d9f9cea69fe30c4f37ea3c5fbcee9b8a5816cc4ab9` |
| `firebreak-pod` v2 Wasm (`2,491B`) | `d86e5d45480716388d78c41d5ba77b98db4e457aa6eef3ac19571f7d96c8a610` |
| Regulated `tTBILL` SAC (`Sac · FixedPar`) | `CDJFXSTQR6YLL7LZEQVRZRATSPGPLMEHMDRQLJ3VSBBMZUBMYBWJB3PF` |
| Regulated `tEUR` SAC (`Sac · SEP-40 EUR`) | `CC4X345U44XE6QMXDBQBCAMGNKUYAQL3CETDQU622XVL3F3ZXPNF7UYG` |
| Unrestricted `tUSDC` SAC (cash pool) | `CCA3XS5VLSWDXIF674UGEMOM4JCE6AJ2GDOM7BWEQ5YXBSRPQOVJUMK3` |
| Pod #1 (`tTBILL`, Active v2) | `CCAAFKEM5PN5HQVLOIWV7G4RT2Z6TBA4O4KL4ZCQIVTLE6J2V26L4OYK` |
| Pod #2 (`tTBILL`, Quarantined v1) | `CCW2F4QNFAHI35X2QZVS5ACB4GTPDL7SD4RS33Z42XOZV6C6SB35Z7AU` |
| Pod #3 (`tEUR`) | `CDZ4PSYNV2PB425DC6AJSW7G4SUN5GNYC3L6HDRPZMXZVR6JGSAX7KGG` |
| Pod #4 (`rwaXAU`, Active) | `CAAZF3FQ67CEMZXNSNOFADN7OS2Z2SHTYDS4OFBWTIVJZMCQKWZMBY2R` |
| Pod #5 (`rwaXAU`, Quarantined) | `CCBKNMHVYNYIQAA7ECYWUS4Q2GK4EQXREDQNOQR7C2STMT3GASS4EQGU` |

Measured Horizon `fee_charged` (stroops): CAP-85 `create_pod` `659,810`, owner `pin_to_wasm` `4,193`, CAP-87 ML-DSA-44 `upgrade_pod_fleet` `16,815`, CAP-84 `repay_via_muxed` `9,213`, `reconcile` `5,571`, `sweep_quarantined` `12,129`.

### Key Explorer Transactions (Stellar Expert Testnet)

- Coordinator initialize: [`376db464...`](https://stellar.expert/explorer/testnet/tx/376db464943dd62d81886d1a3c7e847fccc144d0d10f3f4e091d06b7c4913c89)
- Pod #1 create (`tTBILL`): [`1d98c09b...`](https://stellar.expert/explorer/testnet/tx/1d98c09b134c93b0e836b101a58778d9df6b463e9f3e877cc2775225d4e034cd)
- Pod #2 create (`tTBILL`): [`b28850ca...`](https://stellar.expert/explorer/testnet/tx/b28850ca7189ff12f6b377b1053dd99a64b5b0c6df7ecb5efa1336409a5534b0)
- Pod #2 owner `pin_to_wasm`: [`543e3c67...`](https://stellar.expert/explorer/testnet/tx/543e3c671167c59584f0fc626d3740c268c6e797154e65aa0efdc1659df04662)
- CAP-87 ML-DSA-44 `upgrade_pod_fleet`: [`eb4833e1...`](https://stellar.expert/explorer/testnet/tx/eb4833e1ab4dfc6f24432222a2200cbeb24865b8ae6d64962063424f4a9525dd)
- CAP-84 `repay_via_muxed`: [`bf1a4028...`](https://stellar.expert/explorer/testnet/tx/bf1a402870dc8151633a1ddc3857b14ced69519d04c612918f9b31f7e1eb4e69)
- Freeze Pod #2: [`fbd5c49d...`](https://stellar.expert/explorer/testnet/tx/fbd5c49def995d1b06a1117c412cdcb9d934221f5d97270e6c17e330e11d7514)
- Clawback 400 `tTBILL` from Pod #2: [`017c1983...`](https://stellar.expert/explorer/testnet/tx/017c198325f901868f84dce53caae09475acb467f2606531870ec81a3f1ae09a)
- Reconcile Pod #2 (`Quarantined`): [`2dad6408...`](https://stellar.expert/explorer/testnet/tx/2dad64087c774b4986fd3925610d9334867d953e3d399fdb4ff448fb9e51bd29)
- Pod #1 withdraws `500.00 tTBILL` intact: [`b751752e...`](https://stellar.expert/explorer/testnet/tx/b751752e115a6345919728ea62328a7b056e7bb88613a8b3c50109fee70cc2dd)
- Sweep Pod #2 (`150.00 tUSDC` deficit): [`5912cfa2...`](https://stellar.expert/explorer/testnet/tx/5912cfa28d88dfd17875f3557d9ef7af9330e0ba763fcb9c7fb73f583635b328)
- PooledVault control withdrawal (`300.00 tTBILL`): [`84c619c8...`](https://stellar.expert/explorer/testnet/tx/84c619c8cee41f82e40bdae734936d99737d40d0d7e1abb933d20b1d59d164a1)
- OZ `rwaXAU` Pod #4 create: [`70affecd...`](https://stellar.expert/explorer/testnet/tx/70affecd21a546498c2af8651ce63e69d6beb9a34fc20124b6e564e8784e9a45)
- OZ `rwaXAU` Pod #5 partial freeze: [`dbb73589...`](https://stellar.expert/explorer/testnet/tx/dbb73589cbf05803f409bcfca452dd6a68ef8e3279df0167bf5e809b0a186271)
- OZ `rwaXAU` Pod #5 `forced_transfer`: [`cd811072...`](https://stellar.expert/explorer/testnet/tx/cd811072c23a14435ece74af88b4ebbbaf67b9c2ea9d57f708dc616d55821534)
- OZ `rwaXAU` Pod #5 reconcile (`Quarantined`): [`76e76849...`](https://stellar.expert/explorer/testnet/tx/76e7684928e16c0637f24401664e38791ca710b98626035ae341f3e379b925f4)

## Boundaries (Refusal vs. Success)

| Rule enforced | Refusal verified | Matching success verified |
| --- | --- | --- |
| Unapproved pod cannot accept deposits | Deposit while `PendingApproval` fails with `Error(Contract, #5)` | After auth/KYC, Pod #1 deposits `500.00 tTBILL` ([tx](https://stellar.expert/explorer/testnet/tx/07241cbcdb3271f3a4ec3eac6a1bd3d4056874c2b4b6b28280a57213238304bf)) |
| Only pod owner can pin Wasm | Cross-owner `pin_to_wasm` on Pod #2 refused | Pod #2 owner pins to `v1` ([tx](https://stellar.expert/explorer/testnet/tx/543e3c671167c59584f0fc626d3740c268c6e797154e65aa0efdc1659df04662)) |
| Fleet upgrade requires valid ML-DSA-44 + fresh nonce | Invalid signature and replayed nonce both refused | Valid upgrade moves Pod #1 to `v2` while Pod #2 stays `v1` ([tx](https://stellar.expert/explorer/testnet/tx/eb4833e1ab4dfc6f24432222a2200cbeb24865b8ae6d64962063424f4a9525dd)) |
| Repayment requires CAP-84 `W...` muxed ID | Plain `C...` transfer refused with `Error(Contract, #10)` | `repay_via_muxed` reduces loan debt to `0` ([tx](https://stellar.expert/explorer/testnet/tx/bf1a402870dc8151633a1ddc3857b14ced69519d04c612918f9b31f7e1eb4e69)) |
| Freeze/clawback stays inside one SAC pod | Pod #2 flips to `Quarantined` after 400 clawback ([tx](https://stellar.expert/explorer/testnet/tx/2dad64087c774b4986fd3925610d9334867d953e3d399fdb4ff448fb9e51bd29)) | Pod #1 withdraws full `500.00 tTBILL` intact ([tx](https://stellar.expert/explorer/testnet/tx/b751752e115a6345919728ea62328a7b056e7bb88613a8b3c50109fee70cc2dd)) |
| Partial freeze/forced transfer stays inside one OZ RWA pod | Pod #5 flips to `Quarantined` with `1.00 rwaXAU` clawed back ([tx](https://stellar.expert/explorer/testnet/tx/76e7684928e16c0637f24401664e38791ca710b98626035ae341f3e379b925f4)) | Pod #4 (`rwaXAU`) stays `Active` |
| Stale/invalid SEP-40 quotes fail closed | `borrow`/`withdraw` return `#15` (stale) or `#16` (missing/zero) | `repay_via_muxed` and `reconcile` remain live while oracle is stale |

## Limits

- **Testnet only, unaudited:** Contracts have not undergone an external security audit. Do not deploy with real funds.
- **Simulated assets:** `tTBILL`, `tEUR`, `rwaXAU`, and `tUSDC` are developer-issued Stellar Testnet assets with no real-world value.
- **Faucet trust boundary:** `apps/web/api/faucet.ts` holds Testnet-only issuer and admin secrets in encrypted Vercel environment variables so browser users can mint demo tokens and authorize pods.
- **Not private:** Pod balances, owners, and `W...` repayment IDs are public on-chain.
- **Wallet support:** Browser signing uses Varial on Stellar Testnet. MetaMask Stellar is Pubnet-only today (`connect-stellar#19`).
- **First-loss deficit accounting:** Uncovered debt from quarantined or price-liquidated pods books into `FirstLossDeficit` rather than socializing across healthy borrowers. A production market needs a funded insurance tranche or backstop auction.

## Not Built (Scope Discipline)

- No Mainnet deployment or live RedStone feed wiring (Testnet uses Reflector Fiat FX; same SEP-40 ABI plugs into RedStone on Mainnet).
- No backstop auction or treasury refill logic for clearing `FirstLossDeficit`.
- No governance DAO or multi-party MPC UI for the ML-DSA-44 upgrade key.
- No ZK or privacy layer over pod positions.

## Reproduce

Requires `stellar-cli` `30.1.0` and Node.js 22. Run `scripts/build.sh` before `cargo test --workspace` because coordinator tests load `target/wasm32v1-none/v1/firebreak_pod.wasm`.

```bash
bash scripts/secret-scan.sh
bash scripts/build.sh
cargo test --workspace
npm --prefix packages/firebreak-client test
npm --prefix apps/web run build
bash scripts/demo.sh
```
