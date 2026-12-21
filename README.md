# Firebreak

Dedicated Soroban collateral pods for regulated Stellar assets, so freezing or clawing back one borrower never locks up or drains everyone else's funds.

- **Live app:** https://firebreak-hq.vercel.app
- **Rust SDK (crates.io):** https://crates.io/crates/firebreak-sdk (`0.1.0`)
- **TypeScript SDK (npm):** https://www.npmjs.com/package/firebreak-client (`0.1.0`)
- **Docs:** [Decisions](docs/DECISIONS.md) | [Design system](docs/DESIGN_SYSTEM.md) | [Demo script](docs/DEMO_SCRIPT.md)

## Who it is for

- **Soroban DeFi and Blend-adjacent developers:** drop `firebreak-sdk` (5 Rust calls) and `firebreak-client` into a lending vault or escrow to accept regulated SAC collateral without rewriting your vault or exposing healthy users to contagion.
- **Regulated asset issuers and compliance teams:** keep per-borrower approve, freeze, and clawback authority on public, auditable contract addresses without bricking innocent holders.
- **Institutional borrowers and credit desks:** pledge tokenized funds (`tTBILL` Testnet simulation) or regulated stablecoins (`tEUR` Testnet simulation) without absorbing another borrower's compliance shortfall.

## Concrete example

Two borrowers each pledge `500 tTBILL`, and Borrower 2 borrows `250 tUSDC`. When the issuer freezes Borrower 2 and claws back `400 tTBILL` while frozen, a standard pooled vault blocks withdrawals for everyone (`Error(Contract, #11)`) and cuts Borrower 1 down to `300 tTBILL` (a 40% socialized loss). Under Firebreak, only Pod #2 enters sticky `Quarantined` status, `150 tUSDC` of uncovered debt is booked honestly to `FirstLossDeficit`, and Borrower 1 withdraws all `500 tTBILL` intact.

## Problem

Regulated real-world assets (RWAs) and compliant stablecoins on Stellar carry `AUTH_REQUIRED`, `AUTH_REVOCABLE`, and `AUTH_CLAWBACK_ENABLED` flags by law. In standard pooled Soroban lending vaults and DeFi contracts, every borrower's collateral sits at one shared contract address.

- **Almost all classic Stellar RWAs carry clawback:** RedStone Research's October 16, 2026 on-chain Horizon scan found **97.8% of the $1.16B in RWAs issued as classic Stellar assets have clawback enabled**, alongside regulated stablecoins such as `YLDS`, `EURCV`, and `PYUSD`. That compliance requirement keeps almost all RWA issuance on Stellar out of DeFi, even as tokenized RWAs on Stellar passed $5B in 2026.
- **Pooled SAC balances expose every holder at once:** OpenZeppelin's Stellar Contracts docs warn that over a Stellar Asset Contract (SAC), the issuer can freeze or claw back the token contract's pooled balance, affecting every holder simultaneously. A freeze bricks withdrawals for everyone (`Error(Contract, #11)`), and a clawback drains the shared bucket silently with zero contract callback.

Firebreak uses three Stellar Protocol 28 and 30 primitives together to stop that contagion:

- **CAP-85 `ExternalRef` pods (regulated clawback collateral):** Each borrower gets a dedicated pod contract instance referencing one shared `2,491B` Wasm implementation, with 1-tx atomic fleet upgrades and an optional owner-only `pin_to_wasm` opt-out.
- **CAP-87 `ml_dsa_44_verify` (fleet upgrade gate):** Fleet upgrades require both admin auth and a domain-separated, nonce-bound post-quantum ML-DSA-44 co-signature.
- **CAP-84 muxed contract addresses (`W...`, unrestricted cash repayments):** Unrestricted `tUSDC` repayments route into one shared Coordinator cash pool with deterministic per-loan `to_muxed_id` attribution.

All pod addresses, balances, and repayment IDs are public and auditable on Stellar. Firebreak provides segregated custody with zero TEEs, zero ZK, and zero Confidential Tokens.

## Architecture

```mermaid
flowchart LR
  B1[Borrower 1] -->|deposit / borrow / withdraw| C[Firebreak Coordinator]
  B2[Borrower 2] -->|deposit / borrow / withdraw| C
  B1 -->|repay tUSDC via W... muxed id| C
  C -->|CAP-85 ExternalRef| P1[Pod #1 Active v2]
  C -->|CAP-85 ExternalRef pinned| P2[Pod #2 Quarantined v1]
  I[Regulated Issuer] -->|freeze / clawback| P2
  A[Admin + CAP-87 ML-DSA-44] -->|upgrade_pod_fleet + nonce| C
  P1 -.->|500 tTBILL intact| B1
  P2 -.->|400 clawed back, 150 deficit| D[FirstLossDeficit]
```

## Screenshots

| Landing (360x780 mobile) | My Pod (360x780 mobile) | SDK & Deployment (1280x720 desktop) |
| --- | --- | --- |
| ![Firebreak landing mobile](docs/screenshots/landing-mobile.png) | ![Firebreak My Pod mobile](docs/screenshots/mypod-mobile.png) | ![Firebreak SDK desktop](docs/screenshots/sdk-desktop.png) |

## Packages and Contracts

- `contracts/firebreak-sdk`: reusable 5-call Rust SDK (`ensure_pod`, `deposit_to_pod`, `reconcile`, `release_from_pod`, `is_quarantined`).
- `packages/firebreak-client`: TypeScript SDK with Soroban enum and error decoders, CAP-84 `W...` helpers, CAP-87 ML-DSA-44 signing, and MetaMask Pubnet-only guard.
- `contracts/firebreak-pod`: CAP-85 segregated custody pod (built as `v1` and `v2` Wasm).
- `contracts/firebreak-coordinator`: multi-asset Coordinator supporting `tTBILL`, `tEUR`, custom regulated SAC registration, fleet upgrades, and CAP-84 `W...` repayments.
- `contracts/pooled-vault`: intentionally vulnerable pooled-bucket control contract showing freeze and clawback contagion side by side.
- `apps/web`: Vite + React 19 + TypeScript web app with a dedicated landing page (`#/`), Attack Lab replay (`#/lab`), guided My Pod desk (`#/pod`), SDK view (`#/sdk`), and Vercel serverless Testnet faucet (`apps/web/api/faucet.ts`).

## User Guide

1. **Overview (`#/`):** Read the value proposition, compare the live Testnet proof (`500.00 tTBILL` intact vs `300.00 tTBILL` pooled), and pick either `Launch Pod Desk` or `Replay Freeze & Clawback`.
2. **Attack Lab (`#/lab`):** Under `tTBILL`, step through `1 Freeze Pod #2`, `2 Clawback 400`, and `3 Pod #1 Withdraws`, then inspect the verified Protocol 30 refusal and upgrade transactions (`pin_to_wasm`, ML-DSA-44 `upgrade_pod_fleet`, CAP-84 `W...` repayment, `reconcile`, `sweep_quarantined`, and `PooledVault` control withdrawal). Toggle `tEUR` to inspect multi-asset Pod #3 live on the same Coordinator without mislabeled `tTBILL` hashes.
3. **My Pod (`#/pod`):**
   - **Read-only (no wallet needed):** Pod #1 auto-loads on open. Switch to Pod #2 (`Quarantined`, `400.0000000` clawed back), Pod #3 (`tEUR`), or look up any numeric loan ID.
   - **Interactive (Varial on Stellar Testnet):**
     1. Connect Varial and click `Fund with Friendbot` if the Testnet account does not exist yet.
     2. Click `Add Trustlines (Varial)` once, then click `Mint 1,000 tTBILL`, `Mint 1,000 tEUR`, or `Mint 1,000 tUSDC` via `/api/faucet`. To use another Testnet SAC, pick `Use My Own SAC`, enter its `C...` address and symbol, and click `Register Custom SAC (50% LTV)`. Open `Send or receive Testnet tokens` to copy your receive address or send tokens between Testnet wallets.
     3. Click `Create Pod` (deploys in `PendingApproval`), then click `Authorize Pod` for `tTBILL`/`tEUR` (or call `set_authorized(pod, true)` from your own issuer for custom SACs).
     4. Run `Deposit`, `Borrow`, `Repay` (`W...` muxed route), `Withdraw`, `Pin`, and `Reconcile` in order.
4. **SDK (`#/sdk`):** Copy the Rust and TypeScript integration snippets and view live contract addresses and measured fees.

## Live Testnet Deployment (Protocol 30)

Verified end to end via `bash scripts/demo.sh` (`deployments/testnet.json`):

| Item | Address / Hash |
| --- | --- |
| Coordinator (`19,119B`) | `CCFEAP3Q3PLFHX6WILS7QQIOGADKSN5TOMDMN7YKUYMGJFMTFZFAPRX7` |
| PooledVault control (`5,430B`) | `CDW4AOBFK66XEO6CQPJFAEGQESMD77HL673CRENCSHCD6ZEMGKTQZ3UX` |
| `firebreak-pod` v1 Wasm (`2,491B`) | `472a771f95032f73e9b188d9f9cea69fe30c4f37ea3c5fbcee9b8a5816cc4ab9` |
| `firebreak-pod` v2 Wasm (`2,491B`) | `d86e5d45480716388d78c41d5ba77b98db4e457aa6eef3ac19571f7d96c8a610` |
| Regulated `tTBILL` SAC (50% LTV) | `CCVPKTUX5O4NOYLG5KMIP6QPCHGMJUSDEYCRR5SA3H5V2FGYBTSRF5RM` |
| Regulated `tEUR` SAC (50% LTV) | `CA4NRW5XIB65NAUTGIXNFWCTWRE7RVFYS6NYHWXEFMNXK4NFU2DIDBUQ` |
| Unrestricted `tUSDC` SAC (cash pool) | `CAUWTATPR3WPEC6PHP6GJFJ56VHSABCIJOVRXOF7CIDWYSBXJSQXBK3W` |
| Pod #1 (`tTBILL`, Active v2) | `CACQSJPMRTAA5EAJAMNFEXAHVM2DOW4OPU5V3PC5RTHGBJECWVPZHM64` |
| Pod #2 (`tTBILL`, Quarantined v1) | `CAJCYLZFFXPQ3I3NCKW5W6BGDANZLQGJMJ6OPYVMV4BY653INJJA5J74` |
| Pod #3 (`tEUR`) | `CBCPKLH7S4P7VUNJYJVF3GDYHXTG3RIPJROYTXL7RT6VKSQBQDD2TPWS` |
| Pod #1 CAP-84 `W...` address | `WCFEAP3Q3PLFHX6WILS7QQIOGADKSN5TOMDMN7YKUYMGJFMTFZFAOAAAAAAAAAAAAHY4M` |

Measured Horizon `fee_charged` (stroops): CAP-85 `create_pod` `624,680`, owner `pin_to_wasm` `4,194`, CAP-87 ML-DSA-44 `upgrade_pod_fleet` `16,799`, CAP-84 `repay_via_muxed` `9,199`, `reconcile` `5,287`, `sweep_quarantined` `11,819`.

### Key Explorer Transactions (Stellar Expert Testnet)

- Coordinator initialize: [`a2e3e13c...`](https://stellar.expert/explorer/testnet/tx/a2e3e13c63e17e2722abd57bc94036cc4785ebb5a96bbabb4ce8fcdf92545091)
- Pod #1 create (`tTBILL`): [`dc58b8fb...`](https://stellar.expert/explorer/testnet/tx/dc58b8fbdaeb7ae9054c1220341029a4b50ba97b4b712ea82fdd2f7d8013dfc0)
- Pod #2 create (`tTBILL`): [`8e01f648...`](https://stellar.expert/explorer/testnet/tx/8e01f648eed000ab146498f4b109016ac3d504801c128869a3163c28eda02a9a)
- Pod #2 owner `pin_to_wasm`: [`9c2be365...`](https://stellar.expert/explorer/testnet/tx/9c2be365a7543408ee94782e77c606017c8432b5d5b0eabe5f6ad4fb78f43435)
- CAP-87 ML-DSA-44 `upgrade_pod_fleet`: [`627f2cb7...`](https://stellar.expert/explorer/testnet/tx/627f2cb7ea5200ff55d618215a28e077d63c85617476dfc0b3d056b32d45a617)
- CAP-84 `repay_via_muxed`: [`ecb644f4...`](https://stellar.expert/explorer/testnet/tx/ecb644f4c3dbda2c45d35b59e851157ed8304e4efeb640d7c95b5534b7fd10cc)
- Freeze Pod #2: [`b3989e3b...`](https://stellar.expert/explorer/testnet/tx/b3989e3b0ab9ad3064a9776956fa1e2f4bbc4d9ec6ce11ec51445bc5d7bc549e)
- Clawback 400 `tTBILL` from Pod #2: [`142dc857...`](https://stellar.expert/explorer/testnet/tx/142dc857a51b70fcb1ca315e035625f9dd167ee3078d241fc3b94550d1218996)
- Reconcile Pod #2 (`Quarantined`): [`cdf623c8...`](https://stellar.expert/explorer/testnet/tx/cdf623c8906431bd1a33b15508eb05d25975b8389bbb3bc7f161c20425f58090)
- Pod #1 withdraws `500.00 tTBILL` intact: [`b887fcf5...`](https://stellar.expert/explorer/testnet/tx/b887fcf5b685a1e95ad80ade2a0e7a2e7c1f29a203f1fae1ea542ed11bb93a3a)
- Sweep Pod #2 (`150.00 tUSDC` deficit): [`fdfd1958...`](https://stellar.expert/explorer/testnet/tx/fdfd195898c8c12ffed89843ee8530431dc61a2601963a28b3b720f716511ad9)
- PooledVault control withdrawal (`300.00 tTBILL`): [`bf4f1278...`](https://stellar.expert/explorer/testnet/tx/bf4f12781b33bf6177e6948b1105509dfeb5ef88315f5dbddf211b8f74417c76)

## Boundaries (Refusal vs. Success)

| Rule enforced | Refusal verified | Matching success verified |
| --- | --- | --- |
| Unapproved pod cannot accept deposits | Deposit while `PendingApproval` fails with `Error(Contract, #5)` | After issuer auth, Pod #1 deposits `500.00 tTBILL` ([tx](https://stellar.expert/explorer/testnet/tx/a6293a82d5d94fd8b8a739c95c20243dd78e2a14bb21d9d8b4e74a2d87e96c93)) |
| Only pod owner can pin Wasm | Cross-owner `pin_to_wasm` on Pod #2 refused | Pod #2 owner pins to `v1` ([tx](https://stellar.expert/explorer/testnet/tx/9c2be365a7543408ee94782e77c606017c8432b5d5b0eabe5f6ad4fb78f43435)) |
| Fleet upgrade requires valid ML-DSA-44 + fresh nonce | Invalid signature and replayed nonce both refused | Valid upgrade moves Pod #1 to `v2` while Pod #2 stays `v1` ([tx](https://stellar.expert/explorer/testnet/tx/627f2cb7ea5200ff55d618215a28e077d63c85617476dfc0b3d056b32d45a617)) |
| Repayment requires CAP-84 `W...` muxed ID | Plain `C...` transfer refused with `Error(Contract, #10)` | `repay_via_muxed` reduces loan debt to `0` ([tx](https://stellar.expert/explorer/testnet/tx/ecb644f4c3dbda2c45d35b59e851157ed8304e4efeb640d7c95b5534b7fd10cc)) |
| Freeze/clawback stays inside one pod | Pod #2 flips to `Quarantined` after 400 clawback ([tx](https://stellar.expert/explorer/testnet/tx/cdf623c8906431bd1a33b15508eb05d25975b8389bbb3bc7f161c20425f58090)) | Pod #1 withdraws full `500.00 tTBILL` intact ([tx](https://stellar.expert/explorer/testnet/tx/b887fcf5b685a1e95ad80ade2a0e7a2e7c1f29a203f1fae1ea542ed11bb93a3a)) |

## Limits

- **Testnet only, unaudited:** Contracts have not undergone an external security audit. Do not deploy with real funds.
- **Simulated assets:** `tTBILL`, `tEUR`, and `tUSDC` are developer-issued Stellar Testnet assets with no real-world value.
- **Faucet trust boundary:** `apps/web/api/faucet.ts` holds Testnet-only issuer and admin secrets in encrypted Vercel environment variables so browser users can mint demo tokens, authorize `tTBILL`/`tEUR` pods, and register custom Testnet SACs at 50% LTV. A production issuer would run its own KYC/compliance signing infrastructure.
- **Not private:** Pod balances, owners, and `W...` repayment IDs are public on-chain.
- **Wallet support:** Browser signing uses Varial on Stellar Testnet. MetaMask Stellar is Pubnet-only today (`connect-stellar#19`).
- **First-loss deficit accounting:** When a quarantined pod's remaining collateral cannot cover debt, `sweep_quarantined` records the shortfall in `FirstLossDeficit` rather than socializing it across active borrowers. A real protocol needs a funded insurance tranche or backstop auction to clear that deficit.

## Not Built (Scope Discipline)

- No Mainnet deployment or real regulated issuer integrations.
- No automated oracle price feed (LTV is fixed at 50% / `5000` bps for Testnet demonstration).
- No backstop auction or treasury refill logic for clearing `FirstLossDeficit`.
- No governance DAO or multi-party MPC UI for the ML-DSA-44 upgrade key.
- No ZK or privacy layer over pod positions.

## Reproduce

Requires `stellar-cli` `30.1.0` and Node.js 22. Run `scripts/build.sh` before `cargo test --workspace` because coordinator tests load `target/wasm32v1-none/v1/firebreak_pod.wasm` and execute unit, adversarial refusal, and deterministic 64-scenario invariant tests.

```bash
bash scripts/secret-scan.sh
bash scripts/build.sh
cargo test --workspace
npm --prefix packages/firebreak-client test
npm --prefix apps/web run build
bash scripts/demo.sh
```
