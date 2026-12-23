// Read-only check of the live Testnet deployment.
// Uses no keys, sends no transactions and writes no files.
//
//   npm --prefix scripts ci
//   npm --prefix scripts run verify

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HORIZON_URL = 'https://horizon-testnet.stellar.org';
const server = new rpc.Server('https://soroban-testnet.stellar.org');
// Contract reads are simulated, so the source is the all-zero account. Nobody holds its key.
const NO_KEY_SOURCE = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const STATUS = ['PendingApproval', 'Active', 'Quarantined'];

const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'deployments/testnet.json'), 'utf8'));
const { contracts, pods, assets, txHashes } = manifest;

// What the README says about each pod. Amounts are in whole tokens.
const EXPECTED_PODS = [
  { loan: 1, pod: pods.aliceTBILL.contractId, asset: 'tTBILL', status: 'Active', version: 2, balance: 0, clawedBack: 0 },
  { loan: 2, pod: pods.bobTBILL.contractId, asset: 'tTBILL', status: 'Quarantined', version: 1, balance: 0, clawedBack: 400 },
  { loan: 3, pod: pods.aliceTEUR.contractId, asset: 'tEUR', status: 'Active', version: 2, balance: 400, clawedBack: 0 },
  { loan: 4, pod: pods.rwaXAUActive.contractId, asset: 'rwaXAU', status: 'Active', version: 2, balance: 2, clawedBack: 0 },
  { loan: 5, pod: pods.rwaXAUQuarantined.contractId, asset: 'rwaXAU', status: 'Quarantined', version: 2, balance: 1, clawedBack: 1 },
];

let failures = 0;
function report(ok, text) {
  if (!ok) failures += 1;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${text}`);
}

async function retry(fn) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
}

const horizon = (route) =>
  retry(async () => {
    const res = await fetch(`${HORIZON_URL}${route}`, { signal: AbortSignal.timeout(20_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Horizon returned ${res.status} for ${route}`);
    return res.json();
  });

const read = (contractId, method, ...args) =>
  retry(async () => {
    const tx = new TransactionBuilder(new Account(NO_KEY_SOURCE, '0'), {
      fee: '100',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(60)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(`${method}: ${sim.error.split('\n')[0]}`);
    return scValToNative(sim.result.retval);
  });

const tokens = (raw) => Number(raw) / 1e7;

async function checkTransactions() {
  const hashes = [...new Set([...readme.matchAll(/explorer\/testnet\/tx\/([0-9a-f]{64})/g)].map((m) => m[1]))];
  console.log(`\n1. Transactions linked in the README (${hashes.length})`);
  const bad = [];
  for (const hash of hashes) {
    const tx = await horizon(`/transactions/${hash}`);
    if (!tx?.successful) bad.push(hash);
  }
  report(hashes.length > 0 && bad.length === 0, `${hashes.length - bad.length} of ${hashes.length} succeeded on Testnet`);
  for (const hash of bad) console.log(`        missing or failed: ${hash}`);
}

async function checkPods() {
  console.log('\n2. Pods #1 to #5, read live from the Coordinator');
  for (const want of EXPECTED_PODS) {
    try {
      const pos = await read(contracts.coordinator, 'position', nativeToScVal(BigInt(want.loan), { type: 'u64' }));
      const got = {
        loan: want.loan,
        pod: pos.pod,
        asset: Object.keys(assets).find((code) => assets[code].contractId === pos.asset),
        status: STATUS[Number(pos.status)],
        version: Number(await read(want.pod, 'version')),
        balance: tokens(await read(want.pod, 'balance')),
        clawedBack: tokens(pos.clawed_back),
      };
      const wrong = Object.keys(want).filter((key) => got[key] !== want[key]);
      report(
        wrong.length === 0,
        `Pod #${want.loan}: ${got.status}, v${got.version}, holds ${got.balance} ${got.asset}, ${got.clawedBack} clawed back`,
      );
      for (const key of wrong) console.log(`        ${key}: expected ${want[key]}, got ${got[key]}`);
    } catch (err) {
      report(false, `Pod #${want.loan}: ${err.message}`);
    }
  }
}

// The one tTBILL movement a transaction made, as Horizon recorded it.
async function tbillMove(hash) {
  const ops = await horizon(`/transactions/${hash}/operations`);
  const moves = (ops?._embedded.records ?? []).flatMap((op) => op.asset_balance_changes ?? []);
  return moves.length === 1 && moves[0].asset_code === 'tTBILL' ? moves[0] : null;
}

const amountOf = (move) => (move ? Number(move.amount) : '(no record of any)');

async function checkComparison() {
  console.log('\n3. The same 400 tTBILL clawback, 500 deposited each');
  const clawback = await tbillMove(txHashes.clawbackBob);
  report(
    clawback?.type === 'clawback' && clawback.from === pods.bobTBILL.contractId && Number(clawback.amount) === 400,
    `Issuer clawed back ${amountOf(clawback)} tTBILL from Pod #2`,
  );
  const firebreak = await tbillMove(txHashes.aliceWithdrawIntact);
  report(
    firebreak?.type === 'transfer' && firebreak.from === pods.aliceTBILL.contractId && Number(firebreak.amount) === 500,
    `Firebreak Pod #1 paid its owner ${amountOf(firebreak)} tTBILL`,
  );
  const pooled = await tbillMove(txHashes.pooledAliceWithdraw);
  report(
    pooled?.type === 'transfer' &&
      pooled.from === contracts.pooledVault &&
      pooled.to === firebreak?.to &&
      Number(pooled.amount) === 300,
    `The pooled vault paid the same owner ${amountOf(pooled)} tTBILL`,
  );
}

console.log('Firebreak read-only check on Stellar Testnet');
console.log(`Coordinator ${contracts.coordinator}`);
try {
  await checkTransactions();
  await checkPods();
  await checkComparison();
} catch (err) {
  report(false, `Could not finish: ${err.message}`);
}
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
