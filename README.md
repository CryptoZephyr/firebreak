# Firebreak

Firebreak isolates regulated Stellar collateral into per-borrower custody pods so one account freeze or clawback cannot lock up or drain everyone else in the same lending market.

It uses three Stellar Protocol 28 and 30 primitives together:
- **CAP-85 `ExternalRef` pods** for regulated clawback collateral (`tTBILL`, `tEUR`, or any registered regulated SAC). Each borrower gets a dedicated pod contract instance referencing one shared Wasm implementation, with 1-tx atomic fleet upgrades and an optional owner-only `pin_to_wasm` opt-out to immutable Wasm.
- **CAP-87 `ml_dsa_44_verify`** to gate the fleet-upgrade admin switch with a domain-separated, nonce-bound post-quantum ML-DSA-44 co-signature.
- **CAP-84 muxed contract addresses (`W...`)** for unrestricted cash repayments (`tUSDC`), routing every borrower's repayment into one shared Coordinator cash pool with `to_muxed_id` attribution.

All pod addresses, balances, and repayment IDs are public and auditable on Stellar. Firebreak uses segregated custody, not privacy or ZK hiding.

## Backend Packages

- `contracts/firebreak-sdk`: reusable 5-call Rust SDK crate (`ensure_pod`, `deposit_to_pod`, `reconcile`, `release_from_pod`, `is_quarantined`) for Soroban DeFi builders. Published on crates.io: https://crates.io/crates/firebreak-sdk (`0.1.0`).
- `packages/firebreak-client`: TypeScript client SDK with Soroban enum/error decoders, CAP-84 `W...` helpers, CAP-87 ML-DSA-44 signing, and MetaMask Pubnet-only guard. Published on npm: https://www.npmjs.com/package/firebreak-client (`0.1.0`).
- `contracts/firebreak-pod`: CAP-85 segregated custody pod (built as `v1` and `v2` Wasm).
- `contracts/firebreak-coordinator`: multi-asset Coordinator supporting `tTBILL`, `tEUR`, and custom regulated SAC registration, fleet upgrades, and CAP-84 `W...` repayments.
- `contracts/pooled-vault`: intentionally vulnerable pooled-bucket control contract demonstrating freeze and clawback contagion side by side.

## Live Testnet Deployment (Protocol 30)

Verified end to end on December 20, 2026 via `bash scripts/demo.sh` (`deployments/testnet.json`):

- Coordinator (`firebreak-coordinator`, 17,200B): `CCWHBJOVL7SSZ74AISULG7LTWTF5YXVO7ZZL5NE4QDDJU7BYSDT2C7OX`
- Pooled Vault control (`pooled-vault`, 5,430B): `CDXT6JVE7E4CLTUBNA7IYHK573F5OLMNHYDZBXYGKITACRT3V4CYUWSU`
- `firebreak-pod` v1 Wasm (2,491B): `472a771f95032f73e9b188d9f9cea69fe30c4f37ea3c5fbcee9b8a5816cc4ab9`
- `firebreak-pod` v2 Wasm (2,491B): `d86e5d45480716388d78c41d5ba77b98db4e457aa6eef3ac19571f7d96c8a610`
- Regulated `tTBILL` SAC (70% LTV): `CA4WQT6XV64CRVNTRAL4GFU3DKQD5FWOAQZPTSQO762CPK2Q3DORIWLG`
- Regulated `tEUR` SAC (80% LTV): `CDLA6KG4OHP4AHAKYQKOOXLULH3CBAUKIT6TRQDEKIFJF3OXE7TQJYWE`
- Unrestricted `tUSDC` SAC (shared cash pool): `CD6RCAGMY6LMKZQBBDYNU3DAEILQGJZY4PJXHWETHGKG7TI4GSNB5E6K`
- Alice `tTBILL` pod (loan #1, upgraded to v2): `CDMKRQ3MRUH7JP5TKAGDH7B6VC2GZDBAABCQWU5MA53VRXA5GJLWAXWV`
- Bob `tTBILL` pod (loan #2, pinned v1, quarantined): `CCRG374UXKRVCMUABSZKCVVBBTF7PBEXX43COWMXGOEOPSCTC5ZNG7UM`
- Alice CAP-84 `W...` repayment address: `WCWHBJOVL7SSZ74AISULG7LTWTF5YXVO7ZZL5NE4QDDJU7BYSDT2CAAAAAAAAAAAAEMBU`

Measured Horizon `fee_charged` (stroops): CAP-85 pod deploy `620,209`, owner `pin_to_wasm` `4,194`, CAP-87 ML-DSA-44 fleet upgrade `16,795`, CAP-84 `repay_via_muxed` `9,195`, `reconcile` `3,808`, `sweep_quarantined` `11,094`.

## Quickstart

```bash
bash scripts/secret-scan.sh
cargo test --workspace
bash scripts/build.sh
bash scripts/demo.sh
```

Note: Testnet demo assets (`tTBILL`, `tEUR`, `tUSDC`) are developer-issued simulations on Stellar Testnet with no real-world value.
