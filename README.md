# Firebreak

Firebreak isolates regulated Stellar collateral into per-borrower custody pods so one account freeze or clawback cannot lock up or drain everyone else in the same lending market.

It uses three Stellar Protocol 28 and 30 primitives together:
- **CAP-85 `ExternalRef` pods** for regulated clawback collateral (`tTBILL`, `tEUR`, or any registered regulated SAC). Each borrower gets a dedicated pod contract instance referencing one shared Wasm implementation, with 1-tx atomic fleet upgrades and an optional owner-only `pin_to_wasm` opt-out to immutable Wasm.
- **CAP-87 `ml_dsa_44_verify`** to gate the fleet-upgrade admin switch with a domain-separated, nonce-bound post-quantum ML-DSA-44 co-signature.
- **CAP-84 muxed contract addresses (`W...`)** for unrestricted cash repayments (`tUSDC`), routing every borrower's repayment into one shared Coordinator cash pool with `to_muxed_id` attribution.

All pod addresses, balances, and repayment IDs are public and auditable on Stellar. Firebreak uses segregated custody, not privacy or ZK hiding.

## Backend Packages

- `contracts/firebreak-sdk`: reusable 5-call Rust SDK crate (`ensure_pod`, `deposit_to_pod`, `reconcile`, `release_from_pod`, `is_quarantined`) for Soroban DeFi builders.
- `contracts/firebreak-pod`: CAP-85 segregated custody pod (built as `v1` and `v2` Wasm).
- `contracts/firebreak-coordinator`: multi-asset Coordinator supporting `tTBILL`, `tEUR`, and custom regulated SAC registration, fleet upgrades, and CAP-84 `W...` repayments.
- `contracts/pooled-vault`: intentionally vulnerable pooled-bucket control contract demonstrating freeze and clawback contagion side by side.

## Quickstart

```bash
bash scripts/secret-scan.sh
cargo test --workspace
bash scripts/build.sh
```

Note: Testnet demo assets (`tTBILL`, `tEUR`, `tUSDC`) are developer-issued simulations on Stellar Testnet with no real-world value.
