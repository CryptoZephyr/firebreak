# Firebreak

[![CI](https://github.com/CryptoZephyr/firebreak/actions/workflows/ci.yml/badge.svg)](https://github.com/CryptoZephyr/firebreak/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/firebreak-client?label=firebreak-client)](https://www.npmjs.com/package/firebreak-client) [![crates.io](https://img.shields.io/crates/v/firebreak-sdk?label=firebreak-sdk)](https://crates.io/crates/firebreak-sdk) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**One frozen borrower shouldn't cost everyone else.**

Firebreak gives every borrower their own Soroban custody pod for regulated Stellar assets. When an issuer freezes or claws back one borrower's collateral, only that loan is hit, and everyone else in the lending pool keeps their collateral and can still withdraw. It's also a toolkit for developers building on Stellar: the `firebreak-sdk` Rust crate and the `firebreak-client` TypeScript package let your own Soroban lending or vault app give each borrower a pod. It runs on Stellar Testnet (Protocol 30), has no token and never pools collateral.

[Watch the video (3:15)](https://youtu.be/hwR_ZoOBUCk) · [Open the app](https://firebreak-hq.vercel.app) · [Watch the clawback replay](https://firebreak-hq.vercel.app/#/lab) · [Read the docs](https://firebreak-hq.vercel.app/#/sdk) · [Rust SDK](https://crates.io/crates/firebreak-sdk) · [TypeScript client](https://www.npmjs.com/package/firebreak-client)

### For judges

No wallet or install is needed for the first two steps.

1. **Watch the clawback replay:** [firebreak-hq.vercel.app/#/lab](https://firebreak-hq.vercel.app/#/lab). Click the three steps in order: the issuer freezes another borrower, claws back `400 tTBILL`, then you withdraw. You'll see the shared pool pay you back `300` while your Firebreak pod returns all `500`, and each step links to its real Testnet transaction.
2. **Inspect the live pods:** [firebreak-hq.vercel.app/#/pod](https://firebreak-hq.vercel.app/#/pod). It opens on Pod #2, the frozen borrower, shown as `Quarantined` with `400 tTBILL` clawed back. Switch to Pod #1, the other borrower: it is still `Active` and reads `0.00` because its owner already withdrew the full `500 tTBILL`, with a link to that withdrawal. Both are read live from the Coordinator.
3. **Check the headline transaction:** [Pod #1 withdraws `500.00 tTBILL` intact](https://stellar.expert/explorer/testnet/tx/b751752e115a6345919728ea62328a7b056e7bb88613a8b3c50109fee70cc2dd) after the [`400 tTBILL` clawback from Pod #2](https://stellar.expert/explorer/testnet/tx/017c198325f901868f84dce53caae09475acb467f2606531870ec81a3f1ae09a).
4. **See the same clawback hit a lending pool:** we ran it against a pool on Blend's unmodified v2 code. There you got back `100` of your `500`, while in Firebreak you kept all `500`. Every transaction is in [docs/BLEND_COMPARISON.md](docs/BLEND_COMPARISON.md). Caveat: it's a pool we deployed, with our asset and our oracle price, and borrowing wasn't tested.
5. **Check it from your terminal:** `npm --prefix scripts ci && npm --prefix scripts run verify` needs only Node.js 22. It confirms that every transaction linked in this README succeeded, that Pods #1 to #5 match the state described here, and that after the same clawback Firebreak paid back `500` and the pooled vault paid back `300`. It's read-only, so it uses no keys and sends no transactions.
6. **Rerun it yourself:** `bash scripts/demo.sh` deploys fresh contracts on Testnet and replays the whole scenario, printing every transaction hash. It needs the tools listed in [How to run](#how-to-run). Testnet fees can jump, so `demo.sh` sends any transaction over the normal fee limit as a fee bump, paid from free Friendbot accounts. A full run on Dec 22, 2026 passed and cost about 13,349 Testnet XLM. If a run fails, the [recorded transactions](#key-explorer-transactions-stellar-expert-testnet) from our run show the key steps.

Project notes: [Decisions](docs/DECISIONS.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Demo script](docs/DEMO_SCRIPT.md)

## Problem

[RedStone's October 16, 2026 data](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) shows 97.8% of the $1.16B in RWAs issued as classic Stellar assets carry clawback flags (`AUTH_CLAWBACK_ENABLED`). Real-world assets on Stellar as a whole [passed $6B on December 17, 2026](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review). When a pool holds these tokens at one address, one issuer freeze or clawback hits everyone sharing it. We [reproduced this on Testnet](docs/BLEND_COMPARISON.md).

In DeFi lending, pooling multiple borrowers' regulated collateral in one vault creates two compounding failures: a single compliance flag bricks withdrawals for healthy borrowers (`Error #11`), and a silent `clawback` or ERC-3643 `forced_transfer` drains the shared bucket with no native on-chain borrower attribution.

## How it works

1. A lending app registers a regulated asset on the Firebreak Coordinator and sends your deposit into a pod created just for your loan. The pod is its own contract address, so your collateral never shares a balance with anyone else's.
2. You borrow `tUSDC` against your pod. The Coordinator checks the loan-to-value limit using a live SEP-40 price, and refuses if the price is stale.
3. The issuer freezes another borrower and claws back their collateral. Because only that borrower's pod holds their tokens, the clawback can't reach yours.
4. Anyone can call `reconcile` on the affected loan. The Coordinator spots the missing collateral, marks that pod `Quarantined` and records the loss against that loan only.
5. A registered liquidator sweeps what is left in the quarantined pod and books any shortfall as a `FirstLossDeficit` on that loan. You withdraw your full deposit as normal.

## Who it is for

- **Soroban lending and vault teams** accepting regulated classic SACs or OpenZeppelin ERC-3643 tokens as collateral without letting one compliance action brick the entire pool.
- **RWA issuers and compliance operators** who need revocable, frozen, and clawback-capable assets usable inside DeFi while targeting only the affected borrower's custody address.
- **Borrowers** posting regulated collateral who want deterministic isolation from another borrower's freeze or clawback, plus an owner-only option (`pin_to_wasm`) to opt out of future fleet upgrades.

## Concrete example

You and another borrower each deposit `500.00 tTBILL` and draw `tUSDC` against it. The issuer freezes the other borrower and claws back `400.00 tTBILL`.

- **Pooled vault control (`CCQSHP3B...KKXE`):** Your withdrawals fail while the vault is frozen (`Error #11`). After the clawback, the shared bucket drops from `1,000` to `600`, so you recover only `300.00 tTBILL` instead of `500.00` (a 40% socialized loss).
- **Firebreak (`CAGI2EVQ...6PR2`):** The other borrower's pod (`Pod #2`) flips to `Quarantined`, the `400.00` shortfall is attributed strictly to `Pod #2`, the remaining `100.00` is swept, and a transparent `150.00 tUSDC` `FirstLossDeficit` is recorded. You withdraw all `500.00 tTBILL` intact from your pod (`Pod #1`).

**Who covers the `150.00` deficit?** No custody design can stop an issuer from seizing collateral. That loss is issuer risk the lender prices in, the same way a TradFi repo lender carries the risk of a regulator seizing collateral. Firebreak's job is to keep the loss on the frozen borrower's loan alone. It attributes the shortfall on-chain with a `ClawbackAttributed` event (loan ID, owner, pod, amount), books the uncovered debt to `FirstLossDeficit` under that loan, and never spills it onto you.

**The same clawback against a Blend pool.** We ran this scenario on Stellar Testnet against a Blend v2 lending pool, using Blend's unmodified code on a pool we deployed, with our own asset, our own oracle price and us as admin. In the pool, the issuer could only freeze or claw back the whole pool. The other borrower withdrew all `500` first and you got back `100`. In Firebreak, the same clawback stayed on the other borrower's pod and you withdrew all `500`. Borrowing wasn't tested. This is a risk of pooling clawback-enabled assets in any shared balance, not a flaw in Blend. Every transaction is in [docs/BLEND_COMPARISON.md](docs/BLEND_COMPARISON.md).

**Why not freeze the whole pool instead?** Pausing a pool after a freeze or clawback can protect lenders, but it also locks out every healthy borrower until the pause ends. With pods, only the affected loan stops and everyone else can still repay and withdraw.

The same isolation applies to OpenZeppelin ERC-3643 tokens (`rwaXAU`). Freezing and running `forced_transfer` on `1.00 rwaXAU` in `Pod #5` quarantines only `Pod #5` while `Pod #4` (`2.00 rwaXAU`) stays `Active`.

## What about 10,000 borrowers?

10,000 loans against clawback-enabled assets would need 10,000 pods. Holding or paying with these assets never creates one.

- **Creating them:** pods point to one shared `2,491B` program (CAP-85), so a new pod doesn't carry its own copy. The fee moves with Testnet storage prices. Creating a pod cost [`0.066 XLM`](https://stellar.expert/explorer/testnet/tx/1d98c09b134c93b0e836b101a58778d9df6b463e9f3e877cc2775225d4e034cd) on Dec 21, 2026, jumped to [`26.6 XLM`](https://stellar.expert/explorer/testnet/tx/5a4b4d39198343ea83d52706f84335d74133ca8922f8f037f3af4738211980de) on Dec 22, and was back to about [`0.04 XLM`](https://stellar.expert/explorer/testnet/tx/21cb9e14ff85d8b64a2e1b447d6def0ac20d2826fa98cbe620b7d469e223c378) a few hours later. We haven't measured Mainnet.
- **Keeping them:** Stellar charges rent for stored data, so every open pod has a small ongoing cost. Firebreak doesn't renew that storage automatically yet, so someone has to pay to extend it. Storage that lapses is archived, and anyone can pay to restore it.
- **Issuer approval:** the issuer has to approve each pod, where a shared pool needs one approval. In our app a server does this when you press Authorize Pod. An issuer could also let a contract approve pods for wallets it has already cleared. We haven't built that.

**Why not pool them?** A clawback hits an address. When everyone shares one address, everyone shares the loss.

## Five Stellar ecosystem primitives

Firebreak combines five primitives across one `2,491B` custody pod Wasm:

- **CAP-85 `ExternalRef` pods:** Each borrower gets a dedicated pod contract instance referencing one shared `2,491B` Wasm implementation, with 1-tx atomic fleet upgrades and an optional owner-only `pin_to_wasm` opt-out.
- **CAP-87 `ml_dsa_44_verify`:** Pods isolate the money, but every non-pinned pod still shares the code. A stolen classic admin key could push bad Wasm to the whole fleet in one tx, which is the same contagion, through code instead of through the issuer. So fleet upgrades require both admin auth and a domain-separated, nonce-bound post-quantum ML-DSA-44 co-signature, and owner-only `pin_to_wasm` lets any borrower opt out of the shared upgrade switch entirely.
- **CAP-84 muxed contract addresses (`W...`):** Unrestricted `tUSDC` cash repayments route into one shared Coordinator cash pool with deterministic per-loan `to_muxed_id` attribution.
- **Dual-rail `AssetKind` (`Sac` + OpenZeppelin ERC-3643 `OzRwa`):** Protects both classic regulated Stellar Asset Contracts and Soroban-native ERC-3643 security tokens under the same pod contract.
- **SEP-40 Dynamic Oracle Pricing (`PriceSource`):** Live Reflector Fiat FX quotes on Testnet (`EUR/USD`, `XAU/USD`, 14 decimals) with fail-closed staleness guards on `borrow`/`withdraw`, fail-open `repay_via_muxed`/`reconcile`, and `liquidate_undercollateralized` at 75% liquidation LTV.

All pod addresses, balances, and repayment IDs are public and auditable on Stellar. Firebreak provides segregated custody, not privacy or ZK hiding.

## Architecture

```mermaid
flowchart LR
  B1[You] -->|deposit / borrow / withdraw| C[Firebreak Coordinator v2]
  B2[Another borrower] -->|deposit / borrow / withdraw| C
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

One clawback, from freeze to your withdrawal:

```mermaid
sequenceDiagram
  actor Issuer
  participant P2 as Other borrower's pod (loan 2)
  actor Anyone
  participant C as Coordinator
  actor L as Registered liquidator
  participant P1 as Your pod (loan 1)
  actor You
  Issuer->>P2: freeze, then claw back 400 tTBILL
  Anyone->>C: reconcile(2)
  C->>P2: read live balance and freeze state
  P2-->>C: 100 tTBILL left, frozen
  C->>C: mark loan 2 Quarantined, emit ClawbackAttributed
  Issuer->>P2: unfreeze so the remainder can move
  L->>C: sweep_quarantined(2)
  C->>P2: release remaining 100 tTBILL to liquidator
  C->>C: book 150 tUSDC FirstLossDeficit on loan 2
  You->>C: withdraw(1, 500)
  C->>P1: release 500 tTBILL
  P1-->>You: 500 tTBILL intact
```

## Screenshots

| Landing (360x780 mobile) | My Pod (360x780 mobile) |
| --- | --- |
| ![Firebreak landing mobile](docs/screenshots/landing-mobile.png) | ![Firebreak My Pod mobile](docs/screenshots/mypod-mobile.png) |

| Attack Lab rwaXAU (1280x720 desktop) | Docs (1280x720 desktop) |
| --- | --- |
| ![Firebreak Attack Lab rwaXAU desktop](docs/screenshots/attack-lab-desktop.png) | ![Firebreak docs desktop](docs/screenshots/sdk-desktop.png) |

## Repository layout

```text
firebreak/
├── contracts/
│   ├── firebreak-coordinator/  Coordinator: assets, pods, loans, reconcile, sweep, fleet upgrades
│   ├── firebreak-pod/          2,491B custody pod, one per borrower and asset (CAP-85)
│   ├── firebreak-sdk/          firebreak-sdk on crates.io: 5-call Rust integration
│   ├── firebreak-oz-rwa/       OpenZeppelin ERC-3643 rwaXAU test token
│   ├── firebreak-oz-verifier/  On-chain IdentityVerifier for rwaXAU
│   └── pooled-vault/           Deliberately vulnerable pooled control for comparison
├── packages/firebreak-client/  firebreak-client on npm: TypeScript reads, builders, decoders
├── apps/web/                   Vite + React app: landing, Attack Lab, My Pod, Docs, faucet API
├── deployments/testnet.json    Live Testnet addresses, tx hashes and measured fees
├── scripts/                    build.sh, demo.sh, verify.mjs, secret-scan.sh
└── docs/                       Decisions, design system, demo script, screenshots
```

## Packages and Contracts

- `contracts/firebreak-sdk` (`0.2.0`): reusable 5-call Rust SDK (`ensure_pod`, `deposit_to_pod`, `reconcile`, `release_from_pod`, `is_quarantined`) plus `AssetKind`, `PriceSource`, `Sep40Config`, `HealthInfo`, and errors `#1` to `#18`.
- `packages/firebreak-client` (`0.2.1`): TypeScript SDK with Soroban enum and error decoders, `getHealth`, `getAssetConfig`, CAP-84 `W...` helpers, CAP-87 ML-DSA-44 signing, and MetaMask Pubnet-only guard.
- `contracts/firebreak-pod`: unchanged `2,491B` CAP-85 segregated custody pod (built as `v1` and `v2` Wasm).
- `contracts/firebreak-coordinator`: multi-asset dual-rail Coordinator (`Sac` + `OzRwa`) with SEP-40 valuation, fail-closed `borrow`/`withdraw`, `liquidate_undercollateralized`, fleet upgrades, and CAP-84 `W...` repayments.
- `contracts/firebreak-oz-rwa` & `contracts/firebreak-oz-verifier`: OpenZeppelin `stellar-tokens` `0.8.0` ERC-3643 `rwaXAU` token and on-chain `IdentityVerifier`.
- `contracts/pooled-vault`: intentionally vulnerable pooled-bucket control contract showing freeze and clawback contagion side by side.
- `apps/web`: Vite + React 19 + TypeScript web app with a dedicated landing page (`#/`), 3-asset Attack Lab (`#/lab`), guided My Pod desk with live SEP-40 health (`#/pod`), developer docs (`#/sdk`, also `#/docs`), and Vercel serverless Testnet faucet (`apps/web/api/faucet.ts`).

## Try it in the app

1. **Overview (`#/`):** Compare `500.00 tTBILL` intact in Firebreak vs `300.00 tTBILL` pooled and launch either My Pod or Attack Lab.
2. **Attack Lab (`#/lab`):** Toggle `tTBILL` (`Sac · FixedPar` 3-step replay + proof table), `tEUR` (`Sac · Reflector EUR/USD` multi-asset card), or `rwaXAU` (`OZ ERC-3643 · Reflector XAU/USD` 3-step replay with Pods #4 and #5).
3. **My Pod (`#/pod`):**
   - **Read-only (no wallet needed):** Pod #2 (`tTBILL Quarantined`) loads on open. Switch to Pod #1 (`tTBILL Active`, already withdrew `500`), Pod #3 (`tEUR Reflector FX`), Pod #4 (`rwaXAU Active`), or Pod #5 (`rwaXAU Quarantined`).
   - **Interactive (Varial on Stellar Testnet):** Run your own pod end to end, from funding to repay and reconcile. Every step is explained in the [walkthrough](#walkthrough-your-own-pod-on-my-pod) below.
4. **Docs (`#/sdk`):** Quickstart for `firebreak-sdk@0.2.0` Rust and `firebreak-client@0.2.1` TypeScript, live Testnet contract IDs and fees, the pod lifecycle, Coordinator and client reference, error codes, admin limits and the security model.

## Walkthrough: your own pod on My Pod

This is every step on the My Pod page (`#/pod`), in plain terms. You need the Varial wallet on Stellar Testnet. Everything uses free Testnet tokens.

**What a pod is.** A pod is a small contract created for one loan. It holds only that loan's collateral, and the Coordinator keeps that loan's debt separately against the same loan ID. If the issuer freezes or claws back tokens in someone else's pod, your pod's balance can't be touched.

1. **Connect.** Press Connect Varial. The app reads your address and checks whether your account exists on Testnet yet.
2. **Fund with Friendbot.** A new Testnet account doesn't exist until it holds XLM. Friendbot sends you free Testnet XLM to pay fees.
3. **Add trustlines.** On Stellar you must opt in before you can hold a classic asset. You sign one transaction that adds trustlines for `tTBILL`, `tEUR` and `tUSDC`. `rwaXAU` is an OpenZeppelin token contract rather than a classic asset, so it needs no trustline.
4. **Mint test tokens.** The faucet server sends you tokens using its Testnet issuer keys, so nothing pops up in your wallet. For `tTBILL` and `tEUR` it also marks your trustline as authorized, because those are regulated assets. For `rwaXAU` it first marks your address as KYC-verified in the `IdentityVerifier` contract, then mints to you.
5. **Create your pod.** You sign `create_pod` for the asset you chose. The Coordinator deploys your pod and gives it a loan ID. The pod starts as `PendingApproval`, so it can't take deposits yet.
6. **Authorize your pod.** The faucet server does this for you, so there's no wallet popup. The issuer approves your pod address to hold the asset (a trustline authorization for `tTBILL` and `tEUR`, a KYC mark in `IdentityVerifier` for `rwaXAU`). That approval is what decides who gets in. The Coordinator admin then calls `authorize_pod` to mark the pod `Active`, but a `reconcile` or your first deposit would do the same once the issuer has approved it.
7. **Deposit.** You move collateral from your wallet into your pod.
8. **Borrow.** You draw `tUSDC` from the shared cash pool. Your total debt can be at most 50% of your collateral's live USD value (the LTV limit). `tTBILL` is priced at $1, while `tEUR` and `rwaXAU` use live Reflector prices. Above 75% the loan can be liquidated.
9. **Repay.** You send `tUSDC` back through `repay_via_muxed`. The payment goes to your loan's own `W...` address, a muxed address that carries your loan ID, so the Coordinator credits the right loan. A plain transfer to the Coordinator is refused with error #10.
10. **Withdraw.** You take collateral back out of your pod. If you still owe `tUSDC`, you can only withdraw down to what keeps you within the LTV limit, and withdrawing pauses if the price feed is stale.
11. **Pin your pod (optional).** You sign `pin_to_wasm` to fix your pod to one known code version. After that, admin fleet upgrades no longer change your pod. Only you can pin your pod, and only you can change its version later.
12. **Reconcile.** You sign `reconcile` for a loan, and anyone can do this for any loan. It is a real on-chain call. The Coordinator compares the pod's live balance and freeze status with its records, and only writes when something changed. A frozen or clawed-back pod becomes `Quarantined` and the shortfall is recorded against that loan. An approved pod still marked `PendingApproval` becomes `Active`. If nothing changed, it stores nothing new and you only pay the network fee, about 0.0006 XLM in our Testnet run on Dec 21, 2026. Testnet fees can change a lot from day to day.
13. **Send.** You can send classic test tokens from your wallet to any Stellar address. The recipient must already have a trustline for that asset, and for `tTBILL` and `tEUR` the issuer must have authorized it, or the payment is refused. To pay down a loan, use Repay instead so the payment reaches the right loan.

## Use the SDK

The [docs page](https://firebreak-hq.vercel.app/#/sdk) has the full reference. These two snippets are enough to start.

**Rust, inside your Soroban lending contract.** Add `firebreak-sdk = "0.2.0"` to `Cargo.toml`, then route each borrower's collateral through their own pod:

```rust
use firebreak_sdk::FirebreakClient;

let sdk = FirebreakClient::new(&env, coordinator_id);

// One pod per borrower and asset (CAP-85 ExternalRef)
let (loan_id, pod) = sdk.ensure_pod(&owner, &regulated_sac);
sdk.deposit_to_pod(&owner, loan_id, amount);

// Pick up any freeze, clawback or KYC change on this loan only
let (delta, status) = sdk.reconcile(loan_id);
if sdk.is_quarantined(loan_id) {
    // stop lending against this loan; other borrowers are untouched
}

sdk.release_from_pod(&owner, loan_id, amount);
```

**TypeScript, from a frontend or backend.** Run `npm install firebreak-client`, then read a live Testnet loan with no signature:

```ts
import { FirebreakClient } from 'firebreak-client';

const client = FirebreakClient.testnet('CAGI2EVQEIQ4N42UR25D3AVGIOWTCUXRZ63PEXQ3DVTACUQ6JPOC6PR2');

const pos = await client.getPosition(2);    // status, collateral, clawed back, debt
const health = await client.getHealth(2);   // SEP-40 price, max debt, healthy
const repayTo = client.repaymentAddress(2); // CAP-84 W... address for this loan
```

Write calls return operations (`buildDepositOp`, `buildBorrowOp`, `buildReconcileOp` and others) that you sign and send with your wallet. `decodeFirebreakError` turns a failed call into one of the errors below.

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

Measured Horizon `fee_charged` on Dec 21, 2026, from the transactions below (stroops): CAP-85 `create_pod` `659,810`, owner `pin_to_wasm` `4,193`, CAP-87 ML-DSA-44 `upgrade_pod_fleet` `16,815`, CAP-84 `repay_via_muxed` `9,213`, `reconcile` `5,571`, `sweep_quarantined` `12,129`.

### Key Explorer Transactions (Stellar Expert Testnet)

- Coordinator initialize: [`376db464...`](https://stellar.expert/explorer/testnet/tx/376db464943dd62d81886d1a3c7e847fccc144d0d10f3f4e091d06b7c4913c89)
- Pod #1 create (`tTBILL`): [`1d98c09b...`](https://stellar.expert/explorer/testnet/tx/1d98c09b134c93b0e836b101a58778d9df6b463e9f3e877cc2775225d4e034cd)
- Pod #2 create (`tTBILL`): [`b28850ca...`](https://stellar.expert/explorer/testnet/tx/b28850ca7189ff12f6b377b1053dd99a64b5b0c6df7ecb5efa1336409a5534b0)
- Pod #3 create (`tEUR`): [`cfc575cc...`](https://stellar.expert/explorer/testnet/tx/cfc575cc1e89a9dc7c12773de91b6f8ebc44f1ccdee29e6370b16990b8108cb2)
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
- OZ `rwaXAU` Pod #5 create: [`c2877844...`](https://stellar.expert/explorer/testnet/tx/c2877844359f44fde64bd4f45dc9cbd3a8ba673d8ea8683528cd0398a426930a)
- OZ `rwaXAU` Pod #5 partial freeze: [`dbb73589...`](https://stellar.expert/explorer/testnet/tx/dbb73589cbf05803f409bcfca452dd6a68ef8e3279df0167bf5e809b0a186271)
- OZ `rwaXAU` Pod #5 `forced_transfer`: [`cd811072...`](https://stellar.expert/explorer/testnet/tx/cd811072c23a14435ece74af88b4ebbbaf67b9c2ea9d57f708dc616d55821534)
- OZ `rwaXAU` Pod #5 reconcile (`Quarantined`): [`76e76849...`](https://stellar.expert/explorer/testnet/tx/76e7684928e16c0637f24401664e38791ca710b98626035ae341f3e379b925f4)

## Boundaries (Refusal vs. Success)

| Rule enforced | Refusal verified | Matching success verified |
| --- | --- | --- |
| A pod the issuer hasn't approved cannot accept deposits | Deposit while `PendingApproval` fails with `Error(Contract, #5)` | After auth/KYC, Pod #1 deposits `500.00 tTBILL` ([tx](https://stellar.expert/explorer/testnet/tx/07241cbcdb3271f3a4ec3eac6a1bd3d4056874c2b4b6b28280a57213238304bf)) |
| Only pod owner can pin Wasm | Cross-owner `pin_to_wasm` on Pod #2 refused | Pod #2 owner pins to `v1` ([tx](https://stellar.expert/explorer/testnet/tx/543e3c671167c59584f0fc626d3740c268c6e797154e65aa0efdc1659df04662)) |
| Fleet upgrade requires valid ML-DSA-44 + fresh nonce | Invalid signature and replayed nonce both refused | Valid upgrade moves Pod #1 to `v2` while Pod #2 stays `v1` ([tx](https://stellar.expert/explorer/testnet/tx/eb4833e1ab4dfc6f24432222a2200cbeb24865b8ae6d64962063424f4a9525dd)) |
| Repayment requires CAP-84 `W...` muxed ID | Plain `C...` transfer refused with `Error(Contract, #10)` | `repay_via_muxed` reduces loan debt to `0` ([tx](https://stellar.expert/explorer/testnet/tx/bf1a402870dc8151633a1ddc3857b14ced69519d04c612918f9b31f7e1eb4e69)) |
| Freeze/clawback stays inside one SAC pod | Pod #2 flips to `Quarantined` after 400 clawback ([tx](https://stellar.expert/explorer/testnet/tx/2dad64087c774b4986fd3925610d9334867d953e3d399fdb4ff448fb9e51bd29)) | Pod #1 withdraws full `500.00 tTBILL` intact ([tx](https://stellar.expert/explorer/testnet/tx/b751752e115a6345919728ea62328a7b056e7bb88613a8b3c50109fee70cc2dd)) |
| Partial freeze/forced transfer stays inside one OZ RWA pod | Pod #5 flips to `Quarantined` with `1.00 rwaXAU` clawed back ([tx](https://stellar.expert/explorer/testnet/tx/76e7684928e16c0637f24401664e38791ca710b98626035ae341f3e379b925f4)) | Pod #4 (`2.00 rwaXAU`) stays `Active` |
| Stale/invalid SEP-40 quotes fail closed | `borrow`/`withdraw` return `#15` (stale) or `#16` (missing/zero) | `repay_via_muxed` and `reconcile` remain live while oracle is stale |

## Admin powers

The Coordinator admin is set once at `initialize`.

- **The admin can** register assets and liquidators, mark pending pods `Active` with `authorize_pod`, and upgrade every unpinned pod in one transaction. That upgrade also needs a fresh, nonce-bound ML-DSA-44 signature.
- **The issuer decides who gets in, not the admin.** `reconcile`, which anyone can call, and every deposit move a `PendingApproval` pod to `Active` as soon as the issuer's check passes: trustline authorization for a classic asset, not frozen and KYC-verified for an ERC-3643 token. `authorize_pod` is a second way to activate a pod, and if the admin uses it on a pod the issuer hasn't approved, the next `reconcile` quarantines that pod.
- **The admin can't** move collateral out of a pod directly. Only the Coordinator's deposit, withdraw, sweep and liquidate paths can release funds, and a direct call to a pod's `release` is refused.
- **The admin can't** upgrade a pod its owner has pinned with `pin_to_wasm`, and nobody can pin someone else's pod.
- **The admin can change a live asset's rules.** Calling `register_asset` again replaces an asset's limits and price source after launch. That could make a pod with debt liquidatable, so borrowers trust the admin on this.
- **Open point:** `create_pod` doesn't require the owner's signature, so anyone can open an empty pod in someone else's name. Such a pod holds nothing until that owner deposits, which only the owner can sign. Adding `owner.require_auth()` would close this and needs a redeploy.

## Common errors

| # | Error | What it means | Fix |
| --- | --- | --- | --- |
| 1 | `AlreadyInitialized` | `initialize` was called twice | Use the existing Coordinator |
| 2 | `NotInitialized` | The Coordinator has no admin yet | Call `initialize` first |
| 3 | `AssetNotRegistered` | The asset is not registered or is inactive | Admin calls `register_asset` |
| 4 | `PodQuarantined` | The pod is Quarantined after a compliance event | Only sweep can move it now |
| 5 | `PodNotAuthorized` | The pod is still PendingApproval | The issuer approves the pod address, then run `reconcile` (or the admin calls `authorize_pod`) |
| 6 | `PodNotFound` | No pod exists for that loan ID | Check the loan ID |
| 7 | `InvalidAmount` | Amount is zero, negative or above the balance | Send a positive amount within the balance |
| 8 | `InsufficientCollateral` | The borrow or withdraw would break the LTV limit | Borrow less, repay first, or add collateral |
| 9 | `InsufficientLiquidity` | The tUSDC cash pool cannot cover the borrow | Borrow less or wait for repayments |
| 10 | `InvalidRepaymentAddress` | The W... address does not point at this Coordinator | Repay with `repaymentAddress(loanId)` |
| 11 | `Unauthorized` | The caller is not the owner, admin or a registered liquidator | Sign with the right account |
| 12 | `PodNotQuarantined` | `sweep_quarantined` was called on a healthy pod | Run `reconcile` first, or use `liquidate_undercollateralized` |
| 13 | `InvalidLtv` | LTV settings are out of range | Set LTV above 0 and no higher than the liquidation LTV, which can't exceed 100% |
| 14 | `InvalidNonce` | The fleet upgrade nonce is not the next one | Read the current nonce and sign the next one |
| 15 | `StaleOraclePrice` | The SEP-40 price is older than `max_age_secs` | Retry once the oracle updates |
| 16 | `InvalidOraclePrice` | The SEP-40 price is zero, negative or missing | Check the oracle feed for that asset |
| 17 | `PositionHealthy` | Liquidation was tried on a healthy position | Nothing to do, the loan is safe |
| 18 | `ArithmeticOverflow` | A checked calculation overflowed | Use smaller amounts |

## Limits

- **Testnet only, unaudited:** Contracts have not undergone an external security audit. Do not deploy with real funds.
- **Simulated assets:** `tTBILL`, `tEUR`, `rwaXAU`, and `tUSDC` are developer-issued Stellar Testnet assets with no real-world value.
- **Faucet trust boundary:** `apps/web/api/faucet.ts` holds Testnet-only issuer and admin secrets in encrypted Vercel environment variables so browser users can mint demo tokens (`tTBILL`, `tEUR`, `rwaXAU` with auto-KYC, `tUSDC`), authorize pods, and register custom Testnet SACs (`50%` LTV, `75%` liquidation LTV, `AssetKind::Sac`, `PriceSource::FixedPar`).
- **No lender deposits:** Lenders can't deposit `tUSDC` into the cash pool yet. The Coordinator has no supply function, interest or lender shares. The `tUSDC` you borrow comes from a pool we seeded with `2,000 tUSDC` during deployment (`scripts/demo.mjs`), topped up only by repayments.
- **Not private:** Pod balances, owners, and `W...` repayment IDs are public on-chain.
- **Wallet support:** Browser signing uses Varial on Stellar Testnet. MetaMask Stellar is Pubnet-only today (`connect-stellar#19`).
- **Quarantine is final:** If the issuer lifts a freeze later, the pod stays `Quarantined` and can only be swept. The owner can't withdraw from it again.
- **Liquidation is simplified:** A registered liquidator receives the pod's whole balance. Anything above the debt isn't returned to the borrower, and the liquidator doesn't pay the debt into the cash pool.
- **First-loss deficit accounting:** Uncovered debt from quarantined or price-liquidated pods books into `FirstLossDeficit` rather than socializing across healthy borrowers. As the [deficit paragraph](#concrete-example) above explains, that loss is issuer risk the lender prices in. A production lender would price it with a funded first-loss tranche or a backstop auction, and neither is built here.

## Not Built (Scope Discipline)

- No Mainnet deployment or live RedStone feed wiring (Testnet uses Reflector Fiat FX; same SEP-40 ABI plugs into RedStone on Mainnet).
- No backstop auction or treasury refill logic for clearing `FirstLossDeficit`.
- No governance DAO or multi-party MPC UI for the ML-DSA-44 upgrade key.
- No ZK or privacy layer over pod positions.

## Run it locally

You need Node.js 22. The contracts also need Rust and `stellar-cli` `30.1.0` (see [How to run](#how-to-run)).

```bash
npm --prefix packages/firebreak-client ci
npm --prefix packages/firebreak-client run build
npm --prefix apps/web ci
npm --prefix apps/web run dev
```

| Page | URL |
| --- | --- |
| Landing | `http://localhost:5173/#/` |
| Attack Lab | `http://localhost:5173/#/lab` |
| My Pod | `http://localhost:5173/#/pod` |
| Docs | `http://localhost:5173/#/sdk` (also `#/docs`) |

The pages read live Testnet state, so they work without any keys. The mint and authorize buttons call `/api/faucet`, which is a Vercel function. Run it with `vercel dev` and the variables below, or use the [live app](https://firebreak-hq.vercel.app) for those steps.

## Environment variables

Copy `.env.example` to `.env`. Use Testnet keys only. These are read by `apps/web/api/faucet.ts` and `scripts/demo.mjs`, and `scripts/demo.mjs` generates fresh keys for any that are unset.

| Variable | Used for |
| --- | --- |
| `FIREBREAK_TESTNET_ADMIN_SECRET` | Coordinator admin: authorizes pods and registers custom Testnet assets |
| `FIREBREAK_TESTNET_ISSUER_SECRET` | Issuer of the regulated test assets (`tTBILL`, `tEUR`, `rwaXAU`): mints, freezes and claws back |
| `FIREBREAK_TESTNET_CASH_ISSUER_SECRET` | Issuer of `tUSDC`, the unrestricted cash asset |

## How to run

Requires `stellar-cli` `30.1.0` and Node.js 22. Run `scripts/build.sh` before `cargo test --workspace` because coordinator tests load `target/wasm32v1-none/v1/firebreak_pod.wasm` (9/9 workspace tests pass, including 64-scenario invariants and adversarial refusals). Build `firebreak-client` before its tests, because they import from its `dist/` output (5/5 pass).

```bash
bash scripts/secret-scan.sh
bash scripts/build.sh
cargo test --workspace
npm --prefix packages/firebreak-client ci
npm --prefix packages/firebreak-client run build
npm --prefix packages/firebreak-client test
npm --prefix apps/web ci
npm --prefix apps/web run build
bash scripts/demo.sh
```

`demo.sh` sends real Testnet transactions, and Testnet fees can jump. It sends any transaction over the normal fee limit as a fee bump, paid from free Friendbot accounts. A full run on Dec 22, 2026 passed and cost about 13,349 Testnet XLM, mostly for the contract uploads. If a run fails, the [recorded transactions](#key-explorer-transactions-stellar-expert-testnet) above show the key steps of our full run.

## License

[MIT](LICENSE)
