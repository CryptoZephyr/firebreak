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

- Coordinator (`firebreak-coordinator`, 19,119B): `CCFEAP3Q3PLFHX6WILS7QQIOGADKSN5TOMDMN7YKUYMGJFMTFZFAPRX7`
- Pooled Vault control (`pooled-vault`, 5,430B): `CDW4AOBFK66XEO6CQPJFAEGQESMD77HL673CRENCSHCD6ZEMGKTQZ3UX`
- `firebreak-pod` v1 Wasm (2,491B): `472a771f95032f73e9b188d9f9cea69fe30c4f37ea3c5fbcee9b8a5816cc4ab9`
- `firebreak-pod` v2 Wasm (2,491B): `d86e5d45480716388d78c41d5ba77b98db4e457aa6eef3ac19571f7d96c8a610`
- Regulated `tTBILL` SAC (50% demo LTV): `CCVPKTUX5O4NOYLG5KMIP6QPCHGMJUSDEYCRR5SA3H5V2FGYBTSRF5RM`
- Regulated `tEUR` SAC (50% demo LTV): `CA4NRW5XIB65NAUTGIXNFWCTWRE7RVFYS6NYHWXEFMNXK4NFU2DIDBUQ`
- Unrestricted `tUSDC` SAC (shared cash pool): `CAUWTATPR3WPEC6PHP6GJFJ56VHSABCIJOVRXOF7CIDWYSBXJSQXBK3W`
- `tTBILL` pod #1 (upgraded to v2, Active): `CACQSJPMRTAA5EAJAMNFEXAHVM2DOW4OPU5V3PC5RTHGBJECWVPZHM64`
- `tTBILL` pod #2 (pinned v1, Quarantined): `CAJCYLZFFXPQ3I3NCKW5W6BGDANZLQGJMJ6OPYVMV4BY653INJJA5J74`
- Pod #1 CAP-84 `W...` repayment address: `WCFEAP3Q3PLFHX6WILS7QQIOGADKSN5TOMDMN7YKUYMGJFMTFZFAOAAAAAAAAAAAAHY4M`

Measured Horizon `fee_charged` (stroops): CAP-85 pod deploy `624,680`, owner `pin_to_wasm` `4,194`, CAP-87 ML-DSA-44 fleet upgrade `16,799`, CAP-84 `repay_via_muxed` `9,199`, `reconcile` `5,287`, `sweep_quarantined` `11,819`.

## Quickstart

Requires `stellar-cli` `30.1.0`. Run `scripts/build.sh` before `cargo test --workspace` because coordinator tests load `target/wasm32v1-none/v1/firebreak_pod.wasm`.

```bash
bash scripts/secret-scan.sh
bash scripts/build.sh
cargo test --workspace
bash scripts/demo.sh
```

Note: Testnet demo assets (`tTBILL`, `tEUR`, `tUSDC`) are developer-issued simulations on Stellar Testnet with no real-world value.
