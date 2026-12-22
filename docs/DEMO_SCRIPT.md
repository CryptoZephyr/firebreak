# Firebreak 2m30s Demo Video Script

Record as a single screen capture of `https://firebreak-hq.vercel.app` with Varial installed and set to Stellar Testnet.

## Shot list

### 0:00 to 0:25 | Problem & Landing (`#/`)
- **Show:** Default landing page on desktop (`1280x720`). Highlight the proof slab showing `500.00 tTBILL` intact in Firebreak versus `300.00 tTBILL` in Pooled Vault, and the Protocol 28 and 30 fee ledger (`CAP-85`, `CAP-87`, `CAP-84`).
- **Say:** "RedStone's October 2026 scan found 97.8 percent of the 1.16 billion dollars in classic Stellar RWAs have clawback enabled, and OpenZeppelin warns that over a pooled SAC balance one freeze or clawback hits every holder at once. Firebreak puts each borrower into a dedicated Soroban custody pod for classic SACs and OpenZeppelin ERC-3643 tokens, prices collateral live via SEP-40, gates fleet upgrades with ML-DSA-44, and routes unrestricted tUSDC repayments through CAP-84 W-addresses."

### 0:25 to 1:10 | Attack Lab (`#/lab`)
- **Show:** Click `Watch the clawback replay`. Under `tTBILL`, start on `0 Before` and step through `1 Issuer freezes another borrower`, `2 Issuer claws back 400`, and `3 You withdraw`. Point out the Deployment #4 proof table (`pin_to_wasm`, ML-DSA-44 `upgrade_pod_fleet`, CAP-84 `W...` repayment, `reconcile`, `sweep_quarantined` booking `150 tUSDC FirstLossDeficit`, and PooledVault control `300` withdrawal). Toggle to `tEUR` to show live Pod #3 priced via Reflector EUR/USD. Toggle to `rwaXAU` and step through `1 Partial Freeze #5`, `2 Forced Transfer #5`, and `3 Reconcile Pod #5`.
- **Say:** "Here is the exact Testnet replay on Deployment 4. On tTBILL, freezing Pod 2 bricks the pooled vault with error 11 and a 400-unit clawback cuts the healthy borrower down to 300, while Firebreak lets Pod 1 withdraw all 500 intact from upgraded v2. On the OpenZeppelin ERC-3643 rail, partial freeze and forced transfer on Pod 5 quarantine only Pod 5 while Pod 4 stays active and priced live from Reflector XAU/USD."

### 1:10 to 1:55 | My Pod live flow (`#/pod`)
- **Show:** Open `My Pod`. Click through Pods #1, #2 (`tTBILL Quarantined`), #3 (`tEUR Reflector EUR/USD`), #4 (`rwaXAU Active`), and #5 (`rwaXAU Quarantined`) read-only on the right without a wallet, highlighting live SEP-40 USD collateral value and health status.
- **Show:** Walk through Steps 1 to 4 with Varial on Testnet:
  1. Connect Varial, show the MetaMask Pubnet-only check (`connect-stellar#19`), and click `Fund with Friendbot` if unfunded.
  2. Switch between `tTBILL`, `tEUR`, `rwaXAU` (auto-KYC + `Mint 2 rwaXAU`), and `Use My Own SAC` (`register_asset` at 50% LTV / 75% liquidation LTV).
  3. Click `Create Pod` (`PendingApproval`), then click `Authorize Pod`.
  4. Click `Deposit`, `Borrow`, `Repay` (`W...` address), `Pin`, and `Reconcile`.
- **Say:** "Anyone can inspect all five live Testnet pods and live Reflector USD health without a wallet, or run the full flow in the browser. A serverless Testnet faucet handles classic minting, ERC-3643 KYC plus mint, pod authorization, and custom SAC registration without exposing issuer keys."

### 1:55 to 2:20 | Docs and architecture (`#/sdk`)
- **Show:** Click `Docs`. Use the Contents list to jump to Quickstart, then Testnet deployments. Show the `firebreak-sdk@0.2.0` 5-call Rust snippet (crates.io), `firebreak-client@0.2.1` TypeScript snippet (npm), and the live Protocol 30 Deployment #4 table (`Coordinator`, `PooledVault`, `rwaXAU`, `IdentityVerifier`, Reflector Fiat FX Oracle, and measured stroop fees).
- **Say:** "Builders can plug Firebreak into any Soroban vault with five Rust calls from `firebreak-sdk` 0.2.0 on crates.io, or inspect positions, SEP-40 health, and CAP-84 W-address repayments from `firebreak-client` 0.2.1 on npm."

### 2:20 to 2:30 | Close
- **Show:** Back on Landing (`#/`) or public GitHub repo showing green CI (`rust`, `client`, `web`).
- **Say:** "Firebreak is MIT-licensed and reproducible with `scripts/demo.sh` on Stellar Testnet Protocol 30. It is an unaudited Testnet simulation with public, auditable pod addresses and no privacy or ZK claims. Links to the repo, live app, and packages are in the description."
