# Clawback in a Blend pool vs in Firebreak pods

The same issuer freeze and clawback, run on Stellar Testnet against a Blend v2 lending pool and against two Firebreak pods. It was run on 22 Dec 2026 with `scripts/blend-comparison/run.sh`, and the full output is in `scripts/blend-comparison/run-2026-12-22.log`.

This shows a risk of pooling clawback-enabled assets in any shared contract balance. It is not a flaw in Blend. Blend behaves exactly as designed, and a pool's issuer controls are outside its control.

## What was set up, and what wasn't

- **Blend's code, unmodified.** The pool was deployed through Blend's own Testnet pool factory (`CDV6RX4C...NTF6`, from [blend-utils testnet.contracts.json](https://github.com/blend-capital/blend-utils/blob/main/testnet.contracts.json)), so it runs Blend's v2 lending pool wasm (`a41fc53d...350e`). The price feed is Blend's own mock oracle wasm (`66c0b87b...08be`).
- **Our setup.** We deployed the pool, we're its admin, we created the asset and its issuer, and we set the oracle price (1.00). It isn't one of Blend's existing pools, and nobody else's funds were involved.
- **On-Ice, no backstop.** The pool was set to Blend's On-Ice status, which needs no backstop deposit. On-Ice allows supplying and withdrawing collateral and blocks borrowing. **Borrowing wasn't tested.**
- **A fresh asset.** `FBX8297` was issued by a throwaway Testnet account with auth required, revocable and clawback enabled, like a regulated RWA. Firebreak's live pods and demo assets weren't touched, and Firebreak's contracts weren't changed. The asset was added to the live Coordinator as a custom Testnet asset through the app's own `register_asset` faucet ([tx](https://stellar.expert/explorer/testnet/tx/67de39e3f478819b5983d31f10e8ecfe5754c94d53fc3670ad434bbe270d1671)).
- **Throwaway wallets.** Four fresh Friendbot-funded Testnet accounts: issuer `GBJPIGI3...LKD3Z`, pool admin `GD2IEZFL...OXV4N`, you `GDI45NYM...ADRD7`, and another borrower `GAWUGWXH...6KKPZ`.

## Result

| | Blend v2 pool | Firebreak pods |
| --- | --- | --- |
| What the issuer can target | Only the whole pool address | Only the other borrower's pod |
| After the freeze | Your withdrawal is refused (SAC `#11`, balance deauthorized) | Your pod is untouched |
| Who absorbs the 400 clawback | Whoever withdraws last. The other borrower withdrew all 500 first, and you could only get back 100 | The other borrower's loan. Their pod is `Quarantined` with 400 attributed to it |
| What you get back | 100 of 500. The pool still records 400 of collateral for you that no tokens back | All 500 |

## Every step, in order

### Blend pool `CCQH6QYK...UDAQ`

| Step | Result |
| --- | --- |
| Deploy mock oracle, set data, set price 1.00 | [0fe9da9c](https://stellar.expert/explorer/testnet/tx/0fe9da9c733430875eacf7ca460278856db4674ed8bd67f4b2dc6476faaa13e4), [05ccd2af](https://stellar.expert/explorer/testnet/tx/05ccd2afc8e49ee3d3216261056bc9091ccb9417f4696f34ae64d0089e6c9259), [c5864894](https://stellar.expert/explorer/testnet/tx/c5864894a670baba48d307c5877ab93cb33ead2a4df3d22263b6d904850bb14c) |
| Deploy pool through Blend's factory | [e7e640dc](https://stellar.expert/explorer/testnet/tx/e7e640dc9ca484860623a61af55447a2f12450ec73cd0c7c51f65e383a0ae7b7) |
| Add the asset as a reserve, set On-Ice | [d7b98eb0](https://stellar.expert/explorer/testnet/tx/d7b98eb0f94eaa3d0cb9608e20b445d854b07290fc758dbb1980973763d58452), [47efee0d](https://stellar.expert/explorer/testnet/tx/47efee0db672885a9e662a1064d0c93fcdd0253420a6378c39513460581cd546), [21ce9bc6](https://stellar.expert/explorer/testnet/tx/21ce9bc6b714d0212a7bc0a7452b916c81cfb9f6b56c94b97b4d71065764581c) |
| You supply 500 before the issuer authorizes the pool | **Refused** at simulation: SAC `Error(Contract, #11)`, so no tx was sent |
| Issuer authorizes the pool address | [0245a493](https://stellar.expert/explorer/testnet/tx/0245a493f88ec5f4c5e3a06cb56a121a6e120906f10b5029652239a1d167dce8) |
| You supply 500 as collateral | [fd74db6b](https://stellar.expert/explorer/testnet/tx/fd74db6b9210284f80a6733938ef9d5b48bc74cdca657f9007c549b09a580d75) |
| Other borrower supplies 500 | [8e47f7d3](https://stellar.expert/explorer/testnet/tx/8e47f7d3daac297c5246fd84237e69b64ce910fab78c7f7551f5930aca1dac2f) |
| Issuer freezes the pool | [540117d4](https://stellar.expert/explorer/testnet/tx/540117d4394bb280936e6613d15243a82d20dc825fe65e864a9897919928ec93) |
| You withdraw 500 while frozen | **Refused**: SAC `Error(Contract, #11)` |
| Issuer claws back 400 from the pool | [8046ffb6](https://stellar.expert/explorer/testnet/tx/8046ffb63836162974f2a7b4adb1deaef7e31dfc97b2758ad6cbba165231d020) |
| Issuer unfreezes the pool | [47684be7](https://stellar.expert/explorer/testnet/tx/47684be77c4b27775ae527ec3d3bc1f307b13e66cdec3a6f9b59c863b5edd59e) |
| Other borrower withdraws 500 | [ab525e36](https://stellar.expert/explorer/testnet/tx/ab525e36cb8beb7e7bafd52ff0cfb481a56bb4bd0d7a1b91aaa960a28ec3bac2) |
| You withdraw 500 | **Refused**: SAC `Error(Contract, #10)`, the pool holds only 100 |
| You withdraw the 100 left | [cf7d4786](https://stellar.expert/explorer/testnet/tx/cf7d4786b297de4f0a80f3e63dc012af186da65550f8fcb8968e3a21cd488c99). The pool still records 400 of your collateral |

### Firebreak pods (live Coordinator `CAGI2EVQ...6PR2`)

| Step | Result |
| --- | --- |
| Create your pod (loan 15) and the other borrower's pod (loan 16) | [f69f119b](https://stellar.expert/explorer/testnet/tx/f69f119be69b108a33fe891f7c23c578417acc314ce1bcc17453c18880b0c61f), [e061dae3](https://stellar.expert/explorer/testnet/tx/e061dae38fae271d781078bcbdf190741554d8df4edccbb1ae94e5ec4dac697d) |
| Issuer authorizes both pod addresses | [6f5d4fb6](https://stellar.expert/explorer/testnet/tx/6f5d4fb6cd794d73ab487a5cab17ba8caf94b40677b9c353e0d2f82a7e37b880), [29e6fa4d](https://stellar.expert/explorer/testnet/tx/29e6fa4da516a29bfafbdd28a73102c7a29f0c70d938993d45e8eacc0c458dcd) |
| Reconcile both pods to `Active` | [2205fe05](https://stellar.expert/explorer/testnet/tx/2205fe05f6e9116fe9db58659bb54681d72aaad035c8255cfab9712a471776aa), [e5867c3f](https://stellar.expert/explorer/testnet/tx/e5867c3fac1da1afcdd12c1fb008f6870d88c0ccb70476009568b94ab563e860) |
| You deposit 500 | [a5386b88](https://stellar.expert/explorer/testnet/tx/a5386b88b753620877cd1cb8ad1978f4adcc4f94629ebc7561d74f889f42d390) |
| Other borrower deposits 500 | [70d926bf](https://stellar.expert/explorer/testnet/tx/70d926bf08a78386ab0df8b98ecbfea71438f18833cc51b219dee63869b66c5b) |
| Issuer freezes only the other borrower's pod | [5aaa315a](https://stellar.expert/explorer/testnet/tx/5aaa315affdf5ecb33d1a99411e3e22812190e8305c772db7bbdb3c7296b8f26) |
| Issuer claws back 400 from that pod | [81d164f8](https://stellar.expert/explorer/testnet/tx/81d164f8a0531e31382351b2e06040bde365ff90624c06ac749a4ad41a956461) |
| Reconcile that pod: `Quarantined`, 400 attributed to loan 16 | [68d31f3a](https://stellar.expert/explorer/testnet/tx/68d31f3af5c489dd89cfe76d437fced1c928331e927993a88db0dcb0c2d1bada) |
| You withdraw 500 | [75345254](https://stellar.expert/explorer/testnet/tx/75345254aa6715313e9e9c84d0b1ddb11c7adf7d4072b4a406f06a8aad64e8a2) |
| Other borrower withdraws 100 | **Refused**: Firebreak `Error(Contract, #4)`, pod quarantined |

## Run it again

```bash
git clone --depth 1 https://github.com/blend-capital/blend-utils
ORACLE_WASM=blend-utils/src/external/oracle.wasm bash scripts/blend-comparison/run.sh
```

It needs `stellar-cli` 30.x and creates its own Testnet keys with Friendbot, stored only in your local `stellar` config. It uses a new random asset code each run. Blend sources read for this test: blend-contracts-v2 `0bf9b74` and blend-utils `b05242d`.
