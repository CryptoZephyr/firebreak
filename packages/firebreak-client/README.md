# `firebreak-client`

TypeScript SDK (`0.2.1`) for integrating Firebreak Protocol 28 and 30 segregated RWA custody pods on Stellar.

It handles:
- Decoding Soroban unit enum discriminants (`0` -> `PendingApproval`, `1` -> `Active`, `2` -> `Quarantined`, plus `AssetKind`: `Sac` / `OzRwa`)
- Reading live SEP-40 oracle health and dynamic borrow capacity (`getHealth`, `getAssetConfig`, `PriceSource`: `FixedPar` or `Sep40`)
- Deriving and parsing CAP-84 muxed contract repayment addresses (`W...`)
- Building and signing CAP-87 ML-DSA-44 fleet upgrade payloads
- Guarding against MetaMask Stellar's Pubnet-only limitation on Testnet (`MetaMask/connect-stellar#19`)
- Read-only RPC view calls and unsigned Soroban operation builders ready for Varial or server signers

```ts
import {
  FirebreakClient,
  checkWalletNetworkCompatibility,
  type AssetKind,
  type PriceSource,
} from 'firebreak-client';

const client = FirebreakClient.testnet('CAGI2EVQEIQ4N42UR25D3AVGIOWTCUXRZ63PEXQ3DVTACUQ6JPOC6PR2');
const pos = await client.getPosition(1);
const health = await client.getHealth(4); // Reflector SEP-40 XAU/USD on rwaXAU Pod #4
const assetCfg = await client.getAssetConfig(pos.asset);
const rail: AssetKind = assetCfg.assetKind;
const pricing: PriceSource = assetCfg.priceSource;
const repayWAddress = client.repaymentAddress(1);
const metaMaskOk = checkWalletNetworkCompatibility('metamask', 'testnet');
```
