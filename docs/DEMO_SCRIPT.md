# Firebreak 2m30s Demo Video Script

Record as a single screen capture of `https://firebreak-hq.vercel.app` with Varial installed and set to Stellar Testnet.

## Shot list

### 0:00 to 0:25 | Problem & Landing (`#/`)
- **Show:** Default landing page on desktop (`1280x720`). Highlight the proof slab showing `500.00 tTBILL` intact in Firebreak versus `300.00 tTBILL` in Pooled Vault, and the Protocol 28 and 30 fee ledger (`CAP-85`, `CAP-87`, `CAP-84`).
- **Say:** "RedStone's October 2026 scan found 97.8 percent of the 1.16 billion dollars in classic Stellar RWAs have clawback enabled, and OpenZeppelin warns that over a pooled SAC balance one freeze or clawback hits every holder at once. Firebreak puts each borrower into a dedicated Soroban custody pod for regulated collateral, gates fleet upgrades with ML-DSA-44, and routes unrestricted tUSDC repayments through CAP-84 W-addresses."

### 0:25 to 1:05 | Attack Lab (`#/lab`)
- **Show:** Click `Replay Freeze & Clawback`. Step through `1 Freeze Pod #2`, `2 Clawback 400`, and `3 Pod #1 Withdraws`. Point out the verified on-chain refusal and Protocol 30 proof links (`pin_to_wasm`, ML-DSA-44 `upgrade_pod_fleet`, CAP-84 `W...` repayment, `reconcile`, `sweep_quarantined` booking `150 tUSDC FirstLossDeficit`, and PooledVault control `300` withdrawal). Open one Stellar Expert tx link, then toggle to `tEUR` to show multi-asset Pod #3 live on the same Coordinator.
- **Say:** "Here is the exact Testnet replay. Freezing Pod #2 bricks withdrawals in the pooled vault with error 11, and a 400-unit clawback cuts the healthy borrower down to 300. Under Firebreak, Pod #2 is quarantined with a 150 tUSDC first-loss deficit, Pod #1 withdraws all 500 intact from upgraded v2 while Pod #2 stays pinned on v1, and tEUR runs as a second regulated market on the same Coordinator."

### 1:05 to 1:55 | My Pod live flow (`#/pod`)
- **Show:** Open `My Pod`. Show Pod #1, Pod #2 (`Quarantined`, `400.0000000` clawed back), and Pod #3 (`tEUR`) read-only on the right without a wallet.
- **Show:** Walk through Steps 1 to 4 with Varial on Testnet:
  1. Connect Varial, show the honest MetaMask Pubnet-only check (`connect-stellar#19`), and click `Fund with Friendbot` if unfunded.
  2. Click `Add Trustlines (Varial)` and `Mint 1,000 tTBILL` (plus `Mint 1,000 tUSDC`). Briefly point out `Use My Own SAC` (registering a custom Testnet SAC at 50% LTV via `/api/faucet`) and `Send or receive Testnet tokens`.
  3. Click `Create tTBILL Pod`, then click `Authorize Pod`.
  4. Click `Deposit`, `Borrow`, `Repay` (`W...` address), `Pin`, and `Reconcile`.
- **Say:** "Anyone can inspect live Testnet pods without a wallet, or run the full flow in the browser. A serverless Testnet faucet handles demo minting, pod authorization, and custom SAC registration without exposing issuer keys to the client."

### 1:55 to 2:20 | SDK and architecture (`#/sdk`)
- **Show:** Click `SDK`. Show the `firebreak-sdk@0.1.0` 5-call Rust snippet (crates.io), `firebreak-client@0.1.0` TypeScript snippet (npm), and the live Protocol 30 deployment table with measured fees.
- **Say:** "Builders can plug Firebreak into any Soroban vault with five Rust calls from `firebreak-sdk` on crates.io, or inspect and route CAP-84 W-address repayments from `firebreak-client` on npm."

### 2:20 to 2:30 | Close
- **Show:** Back on Landing (`#/`) or public GitHub repo showing green CI (`rust`, `client`, `web`).
- **Say:** "Firebreak is MIT-licensed and reproducible with `scripts/demo.sh` on Stellar Testnet Protocol 30. It is an unaudited Testnet simulation with public, auditable pod addresses and no privacy or ZK claims. Links to the repo, live app, and packages are in the description."
