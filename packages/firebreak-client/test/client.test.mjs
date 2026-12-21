import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  FirebreakClient,
  assertWalletNetworkSupported,
  checkWalletNetworkCompatibility,
  decodeAssetKind,
  decodeFirebreakError,
  decodePodStatus,
  deriveRepaymentAddress,
  generateMlDsaKeypair,
  isMuxedContractAddress,
  parseRepaymentAddress,
  signFleetUpgrade,
  verifyFleetUpgradeSignature,
} from '../dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../deployments/testnet.json'), 'utf8'),
);

test('decodes Soroban integer enum discriminants and Firebreak errors', () => {
  assert.equal(decodePodStatus(0), 'PendingApproval');
  assert.equal(decodePodStatus(1), 'Active');
  assert.equal(decodePodStatus(2), 'Quarantined');
  assert.equal(decodePodStatus('Quarantined'), 'Quarantined');
  assert.equal(decodeAssetKind(0), 'Sac');
  assert.equal(decodeAssetKind(1), 'OzRwa');
  assert.equal(decodeAssetKind('OzRwa'), 'OzRwa');
  assert.throws(() => decodeAssetKind(99));
  assert.equal(decodeFirebreakError(5), 'PodNotAuthorized');
  assert.equal(decodeFirebreakError(10), 'InvalidRepaymentAddress');
  assert.equal(decodeFirebreakError(15), 'StaleOraclePrice');
  assert.equal(decodeFirebreakError(16), 'InvalidOraclePrice');
  assert.equal(decodeFirebreakError(17), 'PositionHealthy');
  assert.equal(decodeFirebreakError(18), 'ArithmeticOverflow');
  assert.throws(() => decodePodStatus(99));
});

test('derives and parses CAP-84 W... address matching live testnet manifest', () => {
  const derived = deriveRepaymentAddress(manifest.contracts.coordinator, manifest.muxedRepayment.aliceLoanId);
  assert.equal(derived, manifest.muxedRepayment.wAddress);
  assert.equal(isMuxedContractAddress(derived), true);
  assert.equal(isMuxedContractAddress(manifest.contracts.coordinator), false);

  const parsed = parseRepaymentAddress(derived);
  assert.equal(parsed.coordinatorId, manifest.contracts.coordinator);
  assert.equal(parsed.loanId, BigInt(manifest.muxedRepayment.aliceLoanId));
});

test('signs and verifies CAP-87 ML-DSA-44 fleet upgrade payload', () => {
  const { publicKey, secretKey } = generateMlDsaKeypair();
  const sig = signFleetUpgrade(manifest.contracts.coordinator, manifest.contracts.podV2WasmHash, 1n, secretKey);
  assert.equal(publicKey.length, 1312);
  assert.equal(sig.length, 2420);
  assert.equal(
    verifyFleetUpgradeSignature(manifest.contracts.coordinator, manifest.contracts.podV2WasmHash, 1n, sig, publicKey),
    true,
  );
  // Wrong nonce must fail verification.
  assert.equal(
    verifyFleetUpgradeSignature(manifest.contracts.coordinator, manifest.contracts.podV2WasmHash, 2n, sig, publicKey),
    false,
  );
});

test('flags MetaMask as Pubnet-only on Testnet and allows Varial', () => {
  const mmTestnet = checkWalletNetworkCompatibility('metamask', 'testnet');
  assert.equal(mmTestnet.supported, false);
  assert.match(mmTestnet.reason ?? '', /Pubnet-only/i);
  assert.throws(() => assertWalletNetworkSupported('metamask', 'testnet'));

  assert.equal(checkWalletNetworkCompatibility('metamask', 'pubnet').supported, true);
  assert.equal(checkWalletNetworkCompatibility('varial', 'testnet').supported, true);
});

test('reads live Firebreak state from Stellar Testnet Protocol 30', async () => {
  const client = FirebreakClient.testnet(manifest.contracts.coordinator);

  const alice = await client.getPosition(1);
  assert.equal(alice.pod, manifest.pods.aliceTBILL.contractId);
  assert.equal(alice.status, 'Active');
  assert.equal(alice.debt, 0n);

  const bob = await client.getPosition(2);
  assert.equal(bob.pod, manifest.pods.bobTBILL.contractId);
  assert.equal(bob.status, 'Quarantined');
  assert.equal(bob.clawedBack, 400n * 10_000_000n);

  const aliceVer = await client.getPodVersion(alice.pod);
  const bobVer = await client.getPodVersion(bob.pod);
  assert.equal(aliceVer, 2);
  assert.equal(bobVer, 1);

  const deficit = await client.getFirstLossDeficit();
  assert.equal(deficit, 150n * 10_000_000n);

  const ttbillCfg = await client.getAssetConfig(manifest.assets.tTBILL.contractId);
  assert.equal(ttbillCfg.symbol, 'tTBILL');
  assert.equal(ttbillCfg.ltvBps, 5000);
  assert.equal(ttbillCfg.liquidationLtvBps, 7500);
  assert.equal(ttbillCfg.assetKind, 'Sac');

  const eur = await client.getPosition(3);
  assert.equal(eur.pod, manifest.pods.aliceTEUR.contractId);
  assert.equal(eur.status, 'Active');
  assert.equal(eur.recordedCollateral, 400n * 10_000_000n);

  const rwaActive = await client.getPosition(4);
  assert.equal(rwaActive.pod, manifest.pods.rwaXAUActive.contractId);
  assert.equal(rwaActive.status, 'Active');
  assert.equal(rwaActive.recordedCollateral, 2n * 10_000_000n);

  const rwaQuar = await client.getPosition(5);
  assert.equal(rwaQuar.pod, manifest.pods.rwaXAUQuarantined.contractId);
  assert.equal(rwaQuar.status, 'Quarantined');
  assert.equal(rwaQuar.clawedBack, 1n * 10_000_000n);
  assert.equal(rwaQuar.recordedCollateral, 1n * 10_000_000n);

  const h4 = await client.getHealth(4);
  assert.equal(h4.healthy, true);
  assert.equal(h4.isStale, false);
  assert.equal(h4.oracleDecimals, 14);
  assert.equal(h4.oraclePrice > 0n, true);
  assert.equal(h4.collateralUsd > 0n, true);
  assert.equal(h4.maxDebt > 0n, true);

  const h5 = await client.getHealth(5);
  assert.equal(h5.healthy, false);

  const teurCfg = await client.getAssetConfig(manifest.assets.tEUR.contractId);
  assert.equal(teurCfg.assetKind, 'Sac');
  assert.equal(teurCfg.priceSource.kind, 'Sep40');
  assert.equal(teurCfg.liquidationLtvBps, 7500);

  const rwaCfg = await client.getAssetConfig(manifest.assets.rwaXAU.contractId);
  assert.equal(rwaCfg.assetKind, 'OzRwa');
  assert.equal(rwaCfg.priceSource.kind, 'Sep40');
  assert.equal(rwaCfg.liquidationLtvBps, 7500);
});
