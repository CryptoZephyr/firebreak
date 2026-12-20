# `@firebreak/client`

TypeScript SDK for integrating Firebreak Protocol 28 and 30 segregated RWA custody pods on Stellar.

It handles:
- Decoding Soroban unit enum discriminants (`0` -> `PendingApproval`, `1` -> `Active`, `2` -> `Quarantined`)
- Deriving and parsing CAP-84 muxed contract repayment addresses (`W...`)
- Building and signing CAP-87 ML-DSA-44 fleet upgrade payloads
- Guarding against MetaMask Stellar's Pubnet-only limitation on Testnet (`MetaMask/connect-stellar#19`)
- Read-only RPC view calls and unsigned Soroban operation builders ready for Varial or server signers

```ts
import { FirebreakClient, checkWalletNetworkCompatibility } from '@firebreak/client';

const client = FirebreakClient.testnet('CCWHBJOVL7SSZ74AISULG7LTWTF5YXVO7ZZL5NE4QDDJU7BYSDT2C7OX');
const pos = await client.getPosition(1);
const repayWAddress = client.repaymentAddress(1);
const metaMaskOk = checkWalletNetworkCompatibility('metamask', 'testnet');
```
