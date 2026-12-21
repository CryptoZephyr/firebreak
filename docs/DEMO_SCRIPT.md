# Firebreak 2m30s Demo Video Script

Record as a single screen capture of `https://firebreak-hq.vercel.app` with Varial installed and set to Stellar Testnet.

## Shot list

### 0:00 to 0:25 | Landing (`#/`)
- **Show:** Default landing page on desktop (`1280x720`). Highlight the proof slab showing `500.00 tTBILL` intact in Firebreak versus `300.00 tTBILL` in Pooled Vault.
- **Say:** "On Stellar, most tokenized RWA collateral has clawback and freeze enabled. In a pooled vault, one issuer action locks up or drains everyone in the market. Firebreak puts each borrower into an isolated Soroban custody pod so a freeze or clawback stays inside one loan."

### 0:25 to 1:00 | Attack Lab (`#/lab`)
- **Show:** Click `Replay Freeze & Clawback`. Step through `1 Freeze Pod #2`, `2 Clawback 400`, and `3 Pod #1 Withdraws`. Toggle `tTBILL` and `tEUR`. Click one Stellar Expert tx link.
- **Say:** "Here is the exact Testnet replay. When Pod #2 is frozen, the pooled vault blocks withdrawals for everyone with error 11. After a 400 unit clawback, the pooled borrower takes a 40 percent loss down to 300. Under Firebreak, Pod #2 is quarantined with a 150 tUSDC first-loss deficit, and Pod #1 withdraws all 500 intact."

### 1:00 to 1:55 | My Pod live flow (`#/pod`)
- **Show:** Open `My Pod`. Show Pod #1 auto-loaded on the right, then switch to Pod #2 (`Quarantined`, `400.0000000` clawed back).
- **Show:** Walk through Steps 1 to 4 with Varial on Testnet:
  1. Connect Varial and click `Fund with Friendbot` if unfunded.
  2. Click `Add Trustlines (Varial)` and `Mint 1,000 tTBILL` (plus `Mint 1,000 tUSDC`). Open `Send or receive Testnet tokens` briefly.
  3. Click `Create tTBILL Pod`, then click `Authorize Pod`.
  4. Click `Deposit`, `Borrow`, `Repay` (W-address), and `Reconcile`.
- **Say:** "Anyone can inspect live Testnet pods without a wallet, or run the full flow in the browser. A serverless Testnet faucet handles demo minting and pod authorization without exposing issuer keys to the client."

### 1:55 to 2:20 | SDK and architecture (`#/sdk`)
- **Show:** Click `SDK`. Show the `firebreak-sdk` Rust snippet, `firebreak-client` TypeScript snippet, and the live Protocol 30 deployment table with measured fees.
- **Say:** "Builders can plug Firebreak into any Soroban vault with five Rust calls from `firebreak-sdk` on crates.io, or inspect and route CAP-84 W-address repayments from `firebreak-client` on npm."

### 2:20 to 2:30 | Close
- **Show:** Back on Landing (`#/`) or GitHub repo showing green CI (`rust`, `web`, `client`).
- **Say:** "Firebreak combines CAP-85 ExternalRef pods, CAP-87 ML-DSA-44 fleet upgrades, and CAP-84 muxed repayments into one audited-ready Testnet build. Links to the repo, live app, and packages are in the description."
