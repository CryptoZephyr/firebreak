import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  Address,
  Asset,
  AuthClawbackEnabledFlag,
  AuthRequiredFlag,
  AuthRevocableFlag,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const RPC_URL = 'https://soroban-testnet.stellar.org';
const HORIZON_URL = 'https://horizon-testnet.stellar.org';
const FRIENDBOT_URL = 'https://friendbot.stellar.org';
const NETWORK_PASSPHRASE = Networks.TESTNET;
const FLEET_TAG = 'FIREBREAK_POD';
const ML_DSA_CONTEXT = Buffer.from('FIREBREAK_FLEET_UPGRADE_V1', 'utf8');
const SCALE = 10_000_000n;

const POD_STATUS = { 0: 'PendingApproval', 1: 'Active', 2: 'Quarantined' };

const server = new rpc.Server(RPC_URL);
const horizon = new (await import('@stellar/stellar-sdk')).Horizon.Server(HORIZON_URL);

const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');

async function fund(kp, label) {
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(kp.publicKey())}`);
  if (!res.ok) {
    if (res.status === 400) {
      const check = await fetch(`https://horizon-testnet.stellar.org/accounts/${encodeURIComponent(kp.publicKey())}`);
      if (check.ok) {
        console.log(`  already funded ${label}: ${kp.publicKey()}`);
        return;
      }
    }
    throw new Error(`Friendbot failed for ${label}: ${res.status}`);
  }
  console.log(`  funded ${label}: ${kp.publicKey()}`);
}

// Testnet fees can jump far past the uint32 fee field of a plain
// transaction. Those transactions go out inside a fee-bump transaction
// (int64 fee), paid by a throwaway fee payer. Any account that runs short
// is topped up by merging fresh Friendbot accounts into it.
const UINT32_MAX = 4294967295n;
const INCLUSION_FEE = 100000n;
const BALANCE_MARGIN = 50n * SCALE;
const feePayer = Keypair.random();
const feeStats = { friendbotAccounts: 0, feeBumps: 0, stroopsCharged: 0n };

function addFee(feeCharged) {
  if (feeCharged != null) feeStats.stroopsCharged += BigInt(feeCharged);
}

async function nativeBalance(publicKey) {
  try {
    const acct = await horizon.loadAccount(publicKey);
    const native = acct.balances.find((b) => b.asset_type === 'native');
    return BigInt(Math.round(Number(native.balance) * 1e7));
  } catch {
    return null;
  }
}

async function friendbot(kp) {
  for (let i = 0; i < 5; i++) {
    const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(kp.publicKey())}`);
    if (res.ok) {
      feeStats.friendbotAccounts += 1;
      return;
    }
    await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
  }
  throw new Error(`Friendbot failed for ${kp.publicKey()}`);
}

async function ensureBalance(kp, neededStroops, label) {
  let balance = await nativeBalance(kp.publicKey());
  if (balance === null) {
    await friendbot(kp);
    balance = await nativeBalance(kp.publicKey());
  }
  while (balance < neededStroops + BALANCE_MARGIN) {
    const donor = Keypair.random();
    await friendbot(donor);
    const res = await sendClassic(donor, [Operation.accountMerge({ destination: kp.publicKey() })]);
    console.log(`  topped up ${label} with a merged Friendbot account tx=${res.hash}`);
    balance = await nativeBalance(kp.publicKey());
  }
}

async function sendClassic(sourceKp, ops, memoText) {
  const account = await horizon.loadAccount(sourceKp.publicKey());
  const tb = new TransactionBuilder(account, {
    fee: '1000',
    networkPassphrase: NETWORK_PASSPHRASE,
  }).setTimeout(60);
  for (const op of ops) tb.addOperation(op);
  if (memoText) tb.addMemo((await import('@stellar/stellar-sdk')).Memo.text(memoText));
  const tx = tb.build();
  tx.sign(sourceKp);
  const res = await horizon.submitTransaction(tx);
  const detail = await horizon.transactions().transaction(res.hash).call();
  addFee(detail.fee_charged);
  return { hash: res.hash, feeCharged: detail.fee_charged, ledger: detail.ledger_attr };
}

async function waitForTx(hash) {
  for (let i = 0; i < 40; i++) {
    const res = await server.getTransaction(hash);
    if (res.status === 'SUCCESS') return res;
    if (res.status === 'FAILED') return res;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out waiting for tx ${hash}`);
}

async function getHorizonFee(hash) {
  try {
    const detail = await horizon.transactions().transaction(hash).call();
    return detail.fee_charged;
  } catch {
    return null;
  }
}

async function invoke(sourceKp, op, { allowFailure = false, label = 'invoke' } = {}) {
  const account = await server.getAccount(sourceKp.publicKey());
  const rawTx = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(op)
    .setTimeout(300)
    .build();

  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim)) {
    if (allowFailure) {
      return { ok: false, simError: sim.error, hash: null, feeCharged: null };
    }
    throw new Error(`${label} simulation failed: ${sim.error}`);
  }

  const minResourceFee = sim.minResourceFee ?? null;
  const builder = rpc.assembleTransaction(rawTx, sim);
  const resourceFee = BigInt(builder.sorobanData.resourceFee);
  let sent;
  if (INCLUSION_FEE + resourceFee <= UINT32_MAX) {
    await ensureBalance(sourceKp, INCLUSION_FEE + resourceFee, label);
    const prepared = builder.build();
    prepared.sign(sourceKp);
    sent = await server.sendTransaction(prepared);
  } else {
    // Build with a zero resource fee to get past the SDK's uint32 check,
    // then put the real resource fee back into the envelope. The fee-bump
    // wrapper pays inclusion plus the full resource fee.
    builder.sorobanData.resourceFee = 0n;
    const env = builder.build().toEnvelope();
    env.value.tx.ext.value.resourceFee = resourceFee;
    const inner = new Transaction(env, NETWORK_PASSPHRASE);
    inner.sign(sourceKp);
    await ensureBalance(feePayer, 2n * INCLUSION_FEE + resourceFee, 'fee payer');
    const bump = TransactionBuilder.buildFeeBumpTransaction(feePayer, INCLUSION_FEE.toString(), inner, NETWORK_PASSPHRASE);
    bump.sign(feePayer);
    feeStats.feeBumps += 1;
    console.log(`  ${label}: fee-bumped, resource fee ${Number(resourceFee) / 1e7} XLM`);
    sent = await server.sendTransaction(bump);
  }
  if (sent.status === 'ERROR') {
    throw new Error(`${label} sendTransaction error: ${JSON.stringify(sent.errorResult)}`);
  }
  const done = await waitForTx(sent.hash);
  const feeCharged = await getHorizonFee(sent.hash);
  addFee(feeCharged);
  if (done.status === 'FAILED') {
    if (allowFailure) {
      return { ok: false, hash: sent.hash, feeCharged, minResourceFee, ledger: done.ledger };
    }
    throw new Error(`${label} failed on-chain: ${sent.hash}`);
  }
  const ret = done.returnValue ? scValToNative(done.returnValue) : null;
  return {
    ok: true,
    hash: sent.hash,
    feeCharged,
    minResourceFee,
    ledger: done.ledger,
    returnValue: ret,
    rawReturn: done.returnValue ?? null,
    resultMetaXdr: done.resultMetaXdr ?? null,
  };
}

async function uploadWasm(sourceKp, wasmPath, label) {
  const buf = fs.readFileSync(wasmPath);
  const hashHex = sha256Hex(buf);
  const op = Operation.uploadContractWasm({ wasm: buf });
  const res = await invoke(sourceKp, op, { label: `upload ${label}` });
  console.log(`  uploaded ${label} (${buf.length}B): ${hashHex} tx=${res.hash}`);
  return { hashHex, size: buf.length, tx: res.hash, feeCharged: res.feeCharged };
}

async function deployContract(sourceKp, wasmHashHex, args = [], label = 'contract') {
  const op = Operation.createCustomContract({
    address: new Address(sourceKp.publicKey()),
    wasmHash: Buffer.from(wasmHashHex, 'hex'),
    args,
  });
  const res = await invoke(sourceKp, op, { label: `deploy ${label}` });
  const contractId = res.returnValue;
  console.log(`  deployed ${label}: ${contractId} tx=${res.hash}`);
  return { contractId, tx: res.hash, feeCharged: res.feeCharged };
}

async function deploySac(sourceKp, asset, label) {
  const op = Operation.createStellarAssetContract({ asset });
  try {
    const res = await invoke(sourceKp, op, { label: `deploy SAC ${label}` });
    const contractId = res.returnValue;
    console.log(`  deployed SAC ${label}: ${contractId} tx=${res.hash}`);
    return { contractId, tx: res.hash, feeCharged: res.feeCharged };
  } catch (err) {
    if (String(err).includes('ExistingValue')) {
      const contractId = asset.contractId(Networks.TESTNET);
      console.log(`  existing SAC ${label}: ${contractId}`);
      return { contractId, tx: null, feeCharged: '0' };
    }
    throw err;
  }
}

function buildFleetUpgradeMessage(coordinatorId, newWasmHashHex, nonce) {
  const addrBytes = new Address(coordinatorId).toScVal().toXDR();
  const hashBytes = Buffer.from(newWasmHashHex, 'hex');
  const nonceBytes = Buffer.alloc(8);
  nonceBytes.writeBigUInt64BE(BigInt(nonce));
  return Buffer.concat([addrBytes, hashBytes, nonceBytes]);
}

function decodeMuxedIdFromMeta(resultMetaXdr) {
  if (!resultMetaXdr) return null;
  try {
    const events = resultMetaXdr.v4?.().sorobanMeta?.()?.events?.() ?? resultMetaXdr.v3?.().sorobanMeta?.()?.events?.() ?? [];
    for (const ev of events) {
      const val = ev.body().v0().data();
      if (val.switch().name === 'scvMap') {
        const obj = scValToNative(val);
        if (obj && typeof obj === 'object' && 'to_muxed_id' in obj) {
          return String(obj.to_muxed_id);
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function main() {
  console.log('=== Firebreak Protocol 30 Testnet Deployment & Verification ===');
  const issuer = process.env.FIREBREAK_TESTNET_ISSUER_SECRET
    ? Keypair.fromSecret(process.env.FIREBREAK_TESTNET_ISSUER_SECRET)
    : Keypair.random();
  const cashIssuer = process.env.FIREBREAK_TESTNET_CASH_ISSUER_SECRET
    ? Keypair.fromSecret(process.env.FIREBREAK_TESTNET_CASH_ISSUER_SECRET)
    : Keypair.random();
  const admin = process.env.FIREBREAK_TESTNET_ADMIN_SECRET
    ? Keypair.fromSecret(process.env.FIREBREAK_TESTNET_ADMIN_SECRET)
    : Keypair.random();
  const alice = Keypair.random();
  const bob = Keypair.random();
  const liquidator = Keypair.random();

  await Promise.all([
    fund(issuer, 'issuer (regulated)'),
    fund(cashIssuer, 'cashIssuer (unrestricted)'),
    fund(admin, 'admin'),
    fund(alice, 'alice'),
    fund(bob, 'bob'),
    fund(liquidator, 'liquidator'),
  ]);

  const tTBILL = new Asset('tTBILL', issuer.publicKey());
  const tEUR = new Asset('tEUR', issuer.publicKey());
  const tUSDC = new Asset('tUSDC', cashIssuer.publicKey());

  // 1. Set AuthRequired | AuthRevocable | AuthClawbackEnabled ONLY on regulated issuer.
  const flagsTx = await sendClassic(issuer, [
    Operation.setOptions({
      setFlags: AuthRequiredFlag | AuthRevocableFlag | AuthClawbackEnabledFlag,
    }),
  ]);
  console.log(`1. issuer regulated flags set: ${flagsTx.hash}`);

  // 2. Trustlines + authorize regulated assets + mint simulated balances.
  await sendClassic(alice, [
    Operation.changeTrust({ asset: tTBILL }),
    Operation.changeTrust({ asset: tEUR }),
    Operation.changeTrust({ asset: tUSDC }),
  ]);
  await sendClassic(bob, [
    Operation.changeTrust({ asset: tTBILL }),
    Operation.changeTrust({ asset: tUSDC }),
  ]);
  await sendClassic(admin, [Operation.changeTrust({ asset: tUSDC })]);
  await sendClassic(liquidator, [Operation.changeTrust({ asset: tTBILL })]);

  const mintTx = await sendClassic(issuer, [
    Operation.setTrustLineFlags({
      trustor: alice.publicKey(),
      asset: tTBILL,
      flags: { authorized: true },
    }),
    Operation.setTrustLineFlags({
      trustor: alice.publicKey(),
      asset: tEUR,
      flags: { authorized: true },
    }),
    Operation.setTrustLineFlags({
      trustor: bob.publicKey(),
      asset: tTBILL,
      flags: { authorized: true },
    }),
    Operation.payment({ destination: alice.publicKey(), asset: tTBILL, amount: '1000' }),
    Operation.payment({ destination: alice.publicKey(), asset: tEUR, amount: '1000' }),
    Operation.payment({ destination: bob.publicKey(), asset: tTBILL, amount: '1000' }),
  ]);
  const mintCashTx = await sendClassic(cashIssuer, [
    Operation.payment({ destination: alice.publicKey(), asset: tUSDC, amount: '500' }),
    Operation.payment({ destination: admin.publicKey(), asset: tUSDC, amount: '5000' }),
  ]);
  console.log(`2. regulated balances minted: ${mintTx.hash} | tUSDC minted: ${mintCashTx.hash}`);

  // 3. Deploy SACs.
  const ttbillSac = await deploySac(admin, tTBILL, 'tTBILL');
  const teurSac = await deploySac(admin, tEUR, 'tEUR');
  const tusdcSac = await deploySac(admin, tUSDC, 'tUSDC');

  // 4. Upload Wasm artifacts.
  const podV1 = await uploadWasm(admin, path.join(ROOT, 'target/wasm32v1-none/v1/firebreak_pod.wasm'), 'firebreak-pod v1');
  const podV2 = await uploadWasm(admin, path.join(ROOT, 'target/wasm32v1-none/v2/firebreak_pod.wasm'), 'firebreak-pod v2');
  const coordWasm = await uploadWasm(admin, path.join(ROOT, 'target/wasm32v1-none/out/firebreak_coordinator.wasm'), 'firebreak-coordinator');
  const pooledWasm = await uploadWasm(admin, path.join(ROOT, 'target/wasm32v1-none/out/pooled_vault.wasm'), 'pooled-vault');
  const ozVerifierWasm = await uploadWasm(admin, path.join(ROOT, 'target/wasm32v1-none/out/firebreak_oz_verifier.wasm'), 'firebreak-oz-verifier');
  const ozRwaWasm = await uploadWasm(admin, path.join(ROOT, 'target/wasm32v1-none/out/firebreak_oz_rwa.wasm'), 'firebreak-oz-rwa');

  // 5. Generate ephemeral CAP-87 ML-DSA-44 keypair (in-memory only, secret never saved).
  const mlDsaKeys = ml_dsa44.keygen();
  const mlDsaPkBuf = Buffer.from(mlDsaKeys.publicKey);
  console.log(`  generated ML-DSA-44 keypair (pk=${mlDsaPkBuf.length}B)`);

  // 6. Deploy & initialize FirebreakCoordinator, PooledVault, OZ IdentityVerifier, and rwaXAU.
  const REFLECTOR_ORACLE = 'CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W';
  const coordDep = await deployContract(admin, coordWasm.hashHex, [], 'firebreak-coordinator');
  const pooledDep = await deployContract(admin, pooledWasm.hashHex, [], 'pooled-vault');
  const ozVerifierDep = await deployContract(admin, ozVerifierWasm.hashHex, [], 'firebreak-oz-verifier');
  const ozRwaDep = await deployContract(admin, ozRwaWasm.hashHex, [], 'firebreak-oz-rwa (rwaXAU)');

  const coord = new Contract(coordDep.contractId);
  const pooled = new Contract(pooledDep.contractId);
  const ozVerifier = new Contract(ozVerifierDep.contractId);
  const ozRwa = new Contract(ozRwaDep.contractId);
  const tusdcContract = new Contract(tusdcSac.contractId);

  await invoke(
    admin,
    ozVerifier.call('initialize', new Address(issuer.publicKey()).toScVal()),
    { label: 'ozVerifier.initialize' },
  );
  await invoke(
    admin,
    ozRwa.call(
      'initialize',
      new Address(issuer.publicKey()).toScVal(),
      new Address(ozVerifierDep.contractId).toScVal(),
      nativeToScVal(7, { type: 'u32' }),
      nativeToScVal('Firebreak RWA Gold', { type: 'string' }),
      nativeToScVal('rwaXAU', { type: 'string' }),
    ),
    { label: 'ozRwa.initialize' },
  );

  const initRes = await invoke(
    admin,
    coord.call(
      'initialize',
      new Address(admin.publicKey()).toScVal(),
      new Address(tusdcSac.contractId).toScVal(),
      nativeToScVal(Buffer.from(podV1.hashHex, 'hex'), { type: 'bytes' }),
      nativeToScVal(FLEET_TAG, { type: 'string' }),
      nativeToScVal(mlDsaPkBuf, { type: 'bytes' }),
    ),
    { label: 'coordinator.initialize' },
  );

  const fixedParScVal = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('FixedPar')]);
  const sep40ScVal = (quoteSymbol, maxAgeSecs = 86400n) =>
    xdr.ScVal.scvVec([
      xdr.ScVal.scvSymbol('Sep40'),
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('max_age_secs'),
          val: nativeToScVal(maxAgeSecs, { type: 'u64' }),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('oracle'),
          val: new Address(REFLECTOR_ORACLE).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('quote_symbol'),
          val: nativeToScVal(quoteSymbol, { type: 'symbol' }),
        }),
      ]),
    ]);

  // Register tTBILL (Sac, FixedPar), tEUR (Sac, Reflector EUR/USD), rwaXAU (OzRwa, Reflector XAU/USD).
  await invoke(
    admin,
    coord.call(
      'register_asset',
      new Address(ttbillSac.contractId).toScVal(),
      nativeToScVal('tTBILL', { type: 'symbol' }),
      nativeToScVal(5000, { type: 'u32' }),
      nativeToScVal(7500, { type: 'u32' }),
      nativeToScVal(0, { type: 'u32' }),
      fixedParScVal,
    ),
    { label: 'register_asset tTBILL (Sac/FixedPar)' },
  );
  await invoke(
    admin,
    coord.call(
      'register_asset',
      new Address(teurSac.contractId).toScVal(),
      nativeToScVal('tEUR', { type: 'symbol' }),
      nativeToScVal(5000, { type: 'u32' }),
      nativeToScVal(7500, { type: 'u32' }),
      nativeToScVal(0, { type: 'u32' }),
      sep40ScVal('EUR'),
    ),
    { label: 'register_asset tEUR (Sac/Reflector EUR)' },
  );
  await invoke(
    admin,
    coord.call(
      'register_asset',
      new Address(ozRwaDep.contractId).toScVal(),
      nativeToScVal('rwaXAU', { type: 'symbol' }),
      nativeToScVal(5000, { type: 'u32' }),
      nativeToScVal(7500, { type: 'u32' }),
      nativeToScVal(1, { type: 'u32' }),
      sep40ScVal('XAU'),
    ),
    { label: 'register_asset rwaXAU (OzRwa/Reflector XAU)' },
  );
  await invoke(
    admin,
    coord.call('register_liquidator', new Address(liquidator.publicKey()).toScVal()),
    { label: 'register_liquidator' },
  );

  // Seed shared tUSDC cash pool on Coordinator (2,000 tUSDC).
  await invoke(
    admin,
    tusdcContract.call(
      'transfer',
      new Address(admin.publicKey()).toScVal(),
      new Address(coordDep.contractId).toScVal(),
      nativeToScVal(2000n * SCALE, { type: 'i128' }),
    ),
    { label: 'seed cash pool' },
  );

  // Initialize PooledVault control with tTBILL.
  await invoke(
    admin,
    pooled.call('initialize', new Address(ttbillSac.contractId).toScVal()),
    { label: 'pooled_vault.initialize' },
  );

  // 7. Create CAP-85 ExternalRef pods for Alice (tTBILL #1, tEUR #3) and Bob (tTBILL #2).
  const alicePodRes = await invoke(
    admin,
    coord.call('create_pod', new Address(alice.publicKey()).toScVal(), new Address(ttbillSac.contractId).toScVal()),
    { label: 'create_pod Alice tTBILL' },
  );
  const [aliceLoanId, alicePodId] = alicePodRes.returnValue;

  const bobPodRes = await invoke(
    admin,
    coord.call('create_pod', new Address(bob.publicKey()).toScVal(), new Address(ttbillSac.contractId).toScVal()),
    { label: 'create_pod Bob tTBILL' },
  );
  const [bobLoanId, bobPodId] = bobPodRes.returnValue;

  const aliceEurPodRes = await invoke(
    admin,
    coord.call('create_pod', new Address(alice.publicKey()).toScVal(), new Address(teurSac.contractId).toScVal()),
    { label: 'create_pod Alice tEUR' },
  );
  const [aliceEurLoanId, aliceEurPodId] = aliceEurPodRes.returnValue;

  console.log(`3. CAP-85 pods created: Alice#${aliceLoanId}=${alicePodId}, Bob#${bobLoanId}=${bobPodId}, AliceEUR#${aliceEurLoanId}=${aliceEurPodId}`);

  // Pre-auth deposit check: MUST fail with Error(Contract, #5) PodNotAuthorized.
  const preAuthFail = await invoke(
    alice,
    coord.call(
      'deposit',
      new Address(alice.publicKey()).toScVal(),
      nativeToScVal(BigInt(aliceLoanId), { type: 'u64' }),
      nativeToScVal(500n * SCALE, { type: 'i128' }),
    ),
    { allowFailure: true, label: 'pre-auth deposit' },
  );
  const preAuthPos = await invoke(
    admin,
    coord.call('position', nativeToScVal(BigInt(aliceLoanId), { type: 'u64' })),
    { label: 'check pre-auth status' },
  );
  const preAuthStatus = POD_STATUS[preAuthPos.returnValue.status] ?? String(preAuthPos.returnValue.status);

  // Authorize all three pods on Coordinator and on regulated SAC issuers.
  for (const id of [aliceLoanId, bobLoanId, aliceEurLoanId]) {
    await invoke(admin, coord.call('authorize_pod', nativeToScVal(BigInt(id), { type: 'u64' })), { label: `authorize_pod #${id}` });
  }
  const ttbillContractAuth = new Contract(ttbillSac.contractId);
  const teurContractAuth = new Contract(teurSac.contractId);
  for (const [label, addr] of [
    ['alicePod', alicePodId],
    ['bobPod', bobPodId],
    ['pooledVault', pooledDep.contractId],
    ['liquidator', liquidator.publicKey()],
  ]) {
    await invoke(
      issuer,
      ttbillContractAuth.call('set_authorized', new Address(addr).toScVal(), nativeToScVal(true, { type: 'bool' })),
      { label: `tTBILL set_authorized ${label}` },
    );
  }
  await invoke(
    issuer,
    teurContractAuth.call('set_authorized', new Address(aliceEurPodId).toScVal(), nativeToScVal(true, { type: 'bool' })),
    { label: 'tEUR set_authorized aliceEurPod' },
  );

  // Deposit collateral into segregated pods + PooledVault control (500 each).
  const aliceDepRes = await invoke(
    alice,
    coord.call(
      'deposit',
      new Address(alice.publicKey()).toScVal(),
      nativeToScVal(BigInt(aliceLoanId), { type: 'u64' }),
      nativeToScVal(500n * SCALE, { type: 'i128' }),
    ),
    { label: 'Alice deposit tTBILL' },
  );
  await invoke(
    bob,
    coord.call(
      'deposit',
      new Address(bob.publicKey()).toScVal(),
      nativeToScVal(BigInt(bobLoanId), { type: 'u64' }),
      nativeToScVal(500n * SCALE, { type: 'i128' }),
    ),
    { label: 'Bob deposit tTBILL' },
  );
  await invoke(
    alice,
    coord.call(
      'deposit',
      new Address(alice.publicKey()).toScVal(),
      nativeToScVal(BigInt(aliceEurLoanId), { type: 'u64' }),
      nativeToScVal(400n * SCALE, { type: 'i128' }),
    ),
    { label: 'Alice deposit tEUR' },
  );
  await invoke(
    alice,
    pooled.call('deposit', new Address(alice.publicKey()).toScVal(), nativeToScVal(500n * SCALE, { type: 'i128' })),
    { label: 'Alice deposit PooledVault' },
  );
  await invoke(
    bob,
    pooled.call('deposit', new Address(bob.publicKey()).toScVal(), nativeToScVal(500n * SCALE, { type: 'i128' })),
    { label: 'Bob deposit PooledVault' },
  );

  // Alice borrows 200 tUSDC against tTBILL; Bob borrows 250 tUSDC.
  await invoke(
    alice,
    coord.call(
      'borrow',
      new Address(alice.publicKey()).toScVal(),
      nativeToScVal(BigInt(aliceLoanId), { type: 'u64' }),
      nativeToScVal(200n * SCALE, { type: 'i128' }),
    ),
    { label: 'Alice borrow 200 tUSDC' },
  );
  await invoke(
    bob,
    coord.call(
      'borrow',
      new Address(bob.publicKey()).toScVal(),
      nativeToScVal(BigInt(bobLoanId), { type: 'u64' }),
      nativeToScVal(250n * SCALE, { type: 'i128' }),
    ),
    { label: 'Bob borrow 250 tUSDC' },
  );

  // 8. CAP-85 owner-only pin_to_wasm: Alice trying to pin Bob fails; Bob pins bobPod to v1.
  const bobPod = new Contract(bobPodId);
  const alicePod = new Contract(alicePodId);
  const alicePinBobFail = await invoke(
    alice,
    bobPod.call('pin_to_wasm', nativeToScVal(Buffer.from(podV1.hashHex, 'hex'), { type: 'bytes' })),
    { allowFailure: true, label: 'Alice pin Bob pod (expect fail)' },
  );
  const bobPinRes = await invoke(
    bob,
    bobPod.call('pin_to_wasm', nativeToScVal(Buffer.from(podV1.hashHex, 'hex'), { type: 'bytes' })),
    { label: 'Bob pin bobPod to v1' },
  );
  console.log(`4. CAP-85 pin_to_wasm: Alice->Bob refused=${!alicePinBobFail.ok}, Bob pin tx=${bobPinRes.hash}`);

  // 9. CAP-87 ML-DSA-44 fleet upgrade (bad sig refused -> valid sig upgrades fleet v1->v2 -> replay refused).
  const msgV2 = buildFleetUpgradeMessage(coordDep.contractId, podV2.hashHex, 1);
  const validSig = Buffer.from(ml_dsa44.sign(msgV2, mlDsaKeys.secretKey, { context: ML_DSA_CONTEXT }));
  const badSig = Buffer.from(validSig);
  badSig[0] ^= 0xff;

  const badSigFail = await invoke(
    admin,
    coord.call(
      'upgrade_pod_fleet',
      nativeToScVal(Buffer.from(podV2.hashHex, 'hex'), { type: 'bytes' }),
      nativeToScVal(1n, { type: 'u64' }),
      nativeToScVal(badSig, { type: 'bytes' }),
    ),
    { allowFailure: true, label: 'upgrade_pod_fleet bad sig' },
  );

  const upgradeRes = await invoke(
    admin,
    coord.call(
      'upgrade_pod_fleet',
      nativeToScVal(Buffer.from(podV2.hashHex, 'hex'), { type: 'bytes' }),
      nativeToScVal(1n, { type: 'u64' }),
      nativeToScVal(validSig, { type: 'bytes' }),
    ),
    { label: 'upgrade_pod_fleet valid sig' },
  );

  const replayFail = await invoke(
    admin,
    coord.call(
      'upgrade_pod_fleet',
      nativeToScVal(Buffer.from(podV2.hashHex, 'hex'), { type: 'bytes' }),
      nativeToScVal(1n, { type: 'u64' }),
      nativeToScVal(validSig, { type: 'bytes' }),
    ),
    { allowFailure: true, label: 'upgrade_pod_fleet replay' },
  );

  const aliceVerAfter = (await invoke(admin, alicePod.call('version'), { label: 'alicePod.version' })).returnValue;
  const bobVerAfter = (await invoke(admin, bobPod.call('version'), { label: 'bobPod.version' })).returnValue;
  console.log(`5. CAP-87 fleet upgrade: badSigRefused=${!badSigFail.ok}, replayRefused=${!replayFail.ok}, aliceVer=${aliceVerAfter}, bobVer=${bobVerAfter}, tx=${upgradeRes.hash}`);

  // 10. CAP-84 W... muxed cash repayments.
  const coordRaw = StrKey.decodeContract(coordDep.contractId);
  const wAliceStr = StrKey.encodeMuxedContract(
    Buffer.concat([coordRaw, Buffer.from(BigInt(aliceLoanId).toString(16).padStart(16, '0'), 'hex')]),
  );

  const plainRepayFail = await invoke(
    alice,
    coord.call(
      'repay_via_muxed',
      new Address(alice.publicKey()).toScVal(),
      new Address(coordDep.contractId).toScVal(),
      nativeToScVal(200n * SCALE, { type: 'i128' }),
    ),
    { allowFailure: true, label: 'repay plain C... (expect fail)' },
  );

  const directMuxedRes = await invoke(
    alice,
    tusdcContract.call(
      'transfer',
      new Address(alice.publicKey()).toScVal(),
      new Address(wAliceStr).toScVal(),
      nativeToScVal(50n * SCALE, { type: 'i128' }),
    ),
    { label: 'direct SAC transfer to W_alice' },
  );
  const directMuxedId = decodeMuxedIdFromMeta(directMuxedRes.resultMetaXdr);

  const repayRes = await invoke(
    alice,
    coord.call(
      'repay_via_muxed',
      new Address(alice.publicKey()).toScVal(),
      new Address(wAliceStr).toScVal(),
      nativeToScVal(200n * SCALE, { type: 'i128' }),
    ),
    { label: 'repay_via_muxed W_alice 200' },
  );
  const alicePosAfterRepay = (await invoke(admin, coord.call('position', nativeToScVal(BigInt(aliceLoanId), { type: 'u64' })), { label: 'alice pos' })).returnValue;
  console.log(`6. CAP-84 W... repay: plainCRefused=${!plainRepayFail.ok}, directMuxedId=${directMuxedId}, aliceDebt=${alicePosAfterRepay.debt}, tx=${repayRes.hash}`);

  // 11. Post-upgrade regulated SAC freeze + clawback while frozen on Bob & PooledVault.
  const ttbillContract = new Contract(ttbillSac.contractId);
  const freezeBobRes = await invoke(
    issuer,
    ttbillContract.call('set_authorized', new Address(bobPodId).toScVal(), nativeToScVal(false, { type: 'bool' })),
    { label: 'freeze bobPod' },
  );
  const clawBobRes = await invoke(
    issuer,
    ttbillContract.call('clawback', new Address(bobPodId).toScVal(), nativeToScVal(400n * SCALE, { type: 'i128' })),
    { label: 'clawback bobPod 400' },
  );
  const reconcileBobRes = await invoke(
    admin,
    coord.call('reconcile', nativeToScVal(BigInt(bobLoanId), { type: 'u64' })),
    { label: 'reconcile bobPod' },
  );
  const [bobDelta, bobStatusRaw] = reconcileBobRes.returnValue;
  const bobStatus = POD_STATUS[bobStatusRaw] ?? String(bobStatusRaw);

  // Alice withdraws ALL 500 tTBILL intact from her upgraded v2 pod!
  const aliceWithdrawRes = await invoke(
    alice,
    coord.call(
      'withdraw',
      new Address(alice.publicKey()).toScVal(),
      nativeToScVal(BigInt(aliceLoanId), { type: 'u64' }),
      nativeToScVal(500n * SCALE, { type: 'i128' }),
    ),
    { label: 'Alice withdraw 500 intact' },
  );

  // Unfreeze bobPod so liquidator can sweep remaining 100 tTBILL and book 150 deficit.
  await invoke(
    issuer,
    ttbillContract.call('set_authorized', new Address(bobPodId).toScVal(), nativeToScVal(true, { type: 'bool' })),
    { label: 'unfreeze bobPod for sweep' },
  );
  const sweepRes = await invoke(
    liquidator,
    coord.call('sweep_quarantined', new Address(liquidator.publicKey()).toScVal(), nativeToScVal(BigInt(bobLoanId), { type: 'u64' })),
    { label: 'sweep_quarantined bobPod' },
  );
  const deficitAfter = (await invoke(admin, coord.call('first_loss_deficit'), { label: 'first_loss_deficit' })).returnValue;

  // PooledVault baseline: clawback 400 from shared bucket -> Alice only gets 300 back!
  await invoke(
    issuer,
    ttbillContract.call('clawback', new Address(pooledDep.contractId).toScVal(), nativeToScVal(400n * SCALE, { type: 'i128' })),
    { label: 'clawback pooledVault 400' },
  );
  const pooledAliceWithdraw = await invoke(
    alice,
    pooled.call('withdraw', new Address(alice.publicKey()).toScVal(), nativeToScVal(500n * SCALE, { type: 'i128' })),
    { label: 'Alice withdraw pooledVault' },
  );

  console.log(`7. Isolation proof: bobStatus=${bobStatus}, bobClawedBack=${bobDelta}, aliceFirebreakWithdraw=500, alicePooledWithdraw=${Number(pooledAliceWithdraw.returnValue) / Number(SCALE)}, deficit=${Number(deficitAfter) / Number(SCALE)}`);

  // 8. Live OpenZeppelin v0.8.0 ERC-3643 (rwaXAU) + Reflector XAU/USD proof.
  const rwaPod1Res = await invoke(
    admin,
    coord.call('create_pod', new Address(alice.publicKey()).toScVal(), new Address(ozRwaDep.contractId).toScVal()),
    { label: 'create_pod rwaXAU #4' },
  );
  const [rwaLoan1, rwaPod1Id] = rwaPod1Res.returnValue;

  const rwaPod2Res = await invoke(
    admin,
    coord.call('create_pod', new Address(bob.publicKey()).toScVal(), new Address(ozRwaDep.contractId).toScVal()),
    { label: 'create_pod rwaXAU #5' },
  );
  const [rwaLoan2, rwaPod2Id] = rwaPod2Res.returnValue;

  for (const target of [alice.publicKey(), bob.publicKey(), liquidator.publicKey(), rwaPod1Id, rwaPod2Id]) {
    await invoke(
      issuer,
      ozVerifier.call(
        'set_verified',
        new Address(target).toScVal(),
        nativeToScVal(true, { type: 'bool' }),
        new Address(issuer.publicKey()).toScVal(),
      ),
      { label: 'ozVerifier.set_verified' },
    );
  }

  await invoke(
    issuer,
    ozRwa.call(
      'mint',
      new Address(alice.publicKey()).toScVal(),
      nativeToScVal(10n * SCALE, { type: 'i128' }),
      new Address(issuer.publicKey()).toScVal(),
    ),
    { label: 'ozRwa.mint alice' },
  );
  await invoke(
    issuer,
    ozRwa.call(
      'mint',
      new Address(bob.publicKey()).toScVal(),
      nativeToScVal(10n * SCALE, { type: 'i128' }),
      new Address(issuer.publicKey()).toScVal(),
    ),
    { label: 'ozRwa.mint bob' },
  );

  await invoke(
    alice,
    coord.call('deposit', new Address(alice.publicKey()).toScVal(), nativeToScVal(rwaLoan1, { type: 'u64' }), nativeToScVal(2n * SCALE, { type: 'i128' })),
    { label: 'deposit rwaXAU #4' },
  );
  await invoke(
    bob,
    coord.call('deposit', new Address(bob.publicKey()).toScVal(), nativeToScVal(rwaLoan2, { type: 'u64' }), nativeToScVal(2n * SCALE, { type: 'i128' })),
    { label: 'deposit rwaXAU #5' },
  );

  const rwaHealth4 = await invoke(
    alice,
    coord.call('health', nativeToScVal(rwaLoan1, { type: 'u64' })),
    { label: 'health rwaXAU #4 (Reflector XAU)' },
  );
  const rwaFreezeRes = await invoke(
    issuer,
    ozRwa.call(
      'freeze_partial_tokens',
      new Address(rwaPod2Id).toScVal(),
      nativeToScVal(1n * SCALE, { type: 'i128' }),
      new Address(issuer.publicKey()).toScVal(),
    ),
    { label: 'ozRwa.freeze_partial_tokens #5' },
  );
  const rwaForcedRes = await invoke(
    issuer,
    ozRwa.call(
      'forced_transfer',
      new Address(rwaPod2Id).toScVal(),
      new Address(liquidator.publicKey()).toScVal(),
      nativeToScVal(1n * SCALE, { type: 'i128' }),
      new Address(issuer.publicKey()).toScVal(),
    ),
    { label: 'ozRwa.forced_transfer #5' },
  );
  const rwaReconcile5Res = await invoke(
    admin,
    coord.call('reconcile', nativeToScVal(rwaLoan2, { type: 'u64' })),
    { label: 'reconcile rwaXAU #5' },
  );
  const rwaPos4 = (await invoke(admin, coord.call('position', nativeToScVal(rwaLoan1, { type: 'u64' })), { label: 'position #4' })).returnValue;
  const rwaPos5 = (await invoke(admin, coord.call('position', nativeToScVal(rwaLoan2, { type: 'u64' })), { label: 'position #5' })).returnValue;
  console.log(`8. OZ rwaXAU proof: pod4Status=${rwaPos4.status}, pod5Status=${rwaPos5.status}, pod5ClawedBack=${rwaPos5.clawed_back}`);

  // Write public deployment manifest (zero secret keys).
  const outDir = path.join(ROOT, 'deployments');
  fs.mkdirSync(outDir, { recursive: true });
  const manifest = {
    network: 'testnet',
    protocol: 30,
    timestamp: new Date().toISOString(),
    oracles: {
      reflectorFiatFx: {
        contractId: REFLECTOR_ORACLE,
        decimals: 14,
        resolutionSecs: 300,
        base: 'USD',
      },
    },
    assets: {
      tTBILL: { code: 'tTBILL', contractId: ttbillSac.contractId, issuer: issuer.publicKey(), regulated: true, assetKind: 'Sac', priceSource: 'FixedPar', ltvBps: 5000, liquidationLtvBps: 7500 },
      tEUR: { code: 'tEUR', contractId: teurSac.contractId, issuer: issuer.publicKey(), regulated: true, assetKind: 'Sac', priceSource: 'Sep40:EUR', ltvBps: 5000, liquidationLtvBps: 7500 },
      rwaXAU: { code: 'rwaXAU', contractId: ozRwaDep.contractId, verifier: ozVerifierDep.contractId, issuer: issuer.publicKey(), regulated: true, assetKind: 'OzRwa', priceSource: 'Sep40:XAU', ltvBps: 5000, liquidationLtvBps: 7500 },
      tUSDC: { code: 'tUSDC', contractId: tusdcSac.contractId, issuer: cashIssuer.publicKey(), regulated: false },
    },
    contracts: {
      coordinator: coordDep.contractId,
      pooledVault: pooledDep.contractId,
      ozRwa: ozRwaDep.contractId,
      ozVerifier: ozVerifierDep.contractId,
      reflectorOracle: REFLECTOR_ORACLE,
      podV1WasmHash: podV1.hashHex,
      podV2WasmHash: podV2.hashHex,
      podV1Bytes: podV1.size,
      podV2Bytes: podV2.size,
      coordinatorBytes: coordWasm.size,
      pooledVaultBytes: pooledWasm.size,
      ozRwaBytes: ozRwaWasm.size,
      ozVerifierBytes: ozVerifierWasm.size,
      fleetTag: FLEET_TAG,
    },
    pods: {
      aliceTBILL: { loanId: String(aliceLoanId), contractId: alicePodId, versionAfterUpgrade: aliceVerAfter },
      bobTBILL: { loanId: String(bobLoanId), contractId: bobPodId, versionAfterUpgrade: bobVerAfter, status: bobStatus },
      aliceTEUR: { loanId: String(aliceEurLoanId), contractId: aliceEurPodId },
      rwaXAUActive: { loanId: String(rwaLoan1), contractId: rwaPod1Id, status: 'Active' },
      rwaXAUQuarantined: { loanId: String(rwaLoan2), contractId: rwaPod2Id, status: 'Quarantined' },
    },
    muxedRepayment: {
      aliceLoanId: String(aliceLoanId),
      wAddress: wAliceStr,
      directTransferTx: directMuxedRes.hash,
      directMuxedIdObserved: directMuxedId,
      repayTx: repayRes.hash,
    },
    checks: {
      preAuthRefusedWithError5: !preAuthFail.ok && String(preAuthFail.simError).includes('#5'),
      preAuthStatus,
      alicePinBobRefused: !alicePinBobFail.ok,
      badMlDsaSigRefused: !badSigFail.ok,
      replayMlDsaRefused: !replayFail.ok,
      fleetUpgradeIsolatedToNonPinned: aliceVerAfter === 2 && bobVerAfter === 1,
      plainCRepayRefused: !plainRepayFail.ok,
      bobQuarantinedAfterClawback: bobStatus === 'Quarantined',
      aliceFirebreakWithdrawIntact: aliceWithdrawRes.ok,
      alicePooledWithdrawTokens: Number(pooledAliceWithdraw.returnValue) / Number(SCALE),
      firstLossDeficitTokens: Number(deficitAfter) / Number(SCALE),
      rwaXauPod4Active: Number(rwaPos4.status) === 1,
      rwaXauPod5Quarantined: Number(rwaPos5.status) === 2,
      rwaXauHealthOraclePrice: String(rwaHealth4.returnValue?.oracle_price ?? '0'),
    },
    feesChargedStroops: {
      createPodCap85: alicePodRes.feeCharged,
      pinToWasm: bobPinRes.feeCharged,
      upgradePodFleetMlDsa: upgradeRes.feeCharged,
      directMuxedTransfer: directMuxedRes.feeCharged,
      repayViaMuxed: repayRes.feeCharged,
      reconcile: reconcileBobRes.feeCharged,
      sweepQuarantined: sweepRes.feeCharged,
    },
    txHashes: {
      issuerFlags: flagsTx.hash,
      mintBalances: mintTx.hash,
      initialize: initRes.hash,
      aliceCreatePod: alicePodRes.hash,
      bobCreatePod: bobPodRes.hash,
      aliceEurCreatePod: aliceEurPodRes.hash,
      aliceDeposit: aliceDepRes.hash,
      bobPin: bobPinRes.hash,
      upgradePodFleet: upgradeRes.hash,
      directMuxedTransfer: directMuxedRes.hash,
      repayViaMuxed: repayRes.hash,
      freezeBob: freezeBobRes.hash,
      clawbackBob: clawBobRes.hash,
      reconcileBob: reconcileBobRes.hash,
      aliceWithdrawIntact: aliceWithdrawRes.hash,
      sweepBob: sweepRes.hash,
      pooledAliceWithdraw: pooledAliceWithdraw.hash,
      rwaCreatePod4: rwaPod1Res.hash,
      rwaCreatePod5: rwaPod2Res.hash,
      rwaFreezePartialPod5: rwaFreezeRes.hash,
      rwaForcedTransferPod5: rwaForcedRes.hash,
      rwaReconcilePod5: rwaReconcile5Res.hash,
    },
  };

  const outPath = path.join(outDir, 'testnet.json');
  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Saved public deployment manifest to ${outPath}`);
  console.log(`Fees: ${Number(feeStats.stroopsCharged) / 1e7} XLM charged, ${feeStats.feeBumps} fee-bumped transactions, ${feeStats.friendbotAccounts} extra Friendbot accounts`);
}

main().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
