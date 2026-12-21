import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Address,
  Asset,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';

const HORIZON_URL = 'https://horizon-testnet.stellar.org';
const RPC_URL = 'https://soroban-testnet.stellar.org';
const NETWORK = Networks.TESTNET;
const MAX_MINT = 5000;
const DEFAULT_MINT = 1000;

interface Manifest {
  assets: {
    tTBILL: { contractId: string; issuer: string };
    tEUR: { contractId: string; issuer: string };
    rwaXAU?: { contractId: string; verifier?: string; issuer: string };
    tUSDC: { contractId: string; issuer: string };
  };
  contracts: {
    coordinator: string;
    ozRwa?: string;
    ozVerifier?: string;
  };
}

function loadManifest(): Manifest {
  const candidates = [
    join(process.cwd(), 'src', 'data', 'testnet.json'),
    join(process.cwd(), 'apps', 'web', 'src', 'data', 'testnet.json'),
  ];
  for (const file of candidates) {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as Manifest;
    } catch {
      // try next path
    }
  }
  throw new Error('Could not load Testnet manifest.');
}

async function sendClassicTx(signer: Keypair, ops: ReturnType<typeof Operation.payment>[]) {
  const horizon = new Horizon.Server(HORIZON_URL);
  const account = await horizon.loadAccount(signer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase: NETWORK,
  });
  for (const op of ops) {
    tx.addOperation(op);
  }
  const built = tx.setTimeout(60).build();
  built.sign(signer);
  return horizon.submitTransaction(built);
}

async function simulateRead(sourcePubkey: string, op: ReturnType<Contract['call']>) {
  const server = new rpc.Server(RPC_URL);
  const account = await server.getAccount(sourcePubkey);
  const rawTx = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase: NETWORK,
  })
    .addOperation(op)
    .setTimeout(60)
    .build();
  return server.simulateTransaction(rawTx);
}

async function invokeContract(signer: Keypair, op: ReturnType<Contract['call']>) {
  const server = new rpc.Server(RPC_URL);
  const account = await server.getAccount(signer.publicKey());
  const rawTx = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase: NETWORK,
  })
    .addOperation(op)
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(sim.error);
  }

  const prepared = rpc.assembleTransaction(rawTx, sim).build();
  prepared.sign(signer);

  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') {
    throw new Error('Soroban RPC rejected the transaction.');
  }

  for (let i = 0; i < 30; i++) {
    const res = await server.getTransaction(sent.hash);
    if (res.status === 'SUCCESS') {
      return sent.hash;
    }
    if (res.status === 'FAILED') {
      throw new Error(`Contract invocation failed on-chain (${sent.hash}).`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out confirming transaction (${sent.hash}).`);
}

function parseHorizonError(err: unknown): string {
  const e = err as { response?: { data?: { extras?: { result_codes?: { operations?: string[] } } } }; message?: string };
  const opCodes = e?.response?.data?.extras?.result_codes?.operations;
  if (opCodes?.includes('op_no_trust')) {
    return 'Trustline missing. Click "Add Trustlines" in Step 2 with Varial first, then click Mint again.';
  }
  if (opCodes?.includes('op_no_destination')) {
    return 'Testnet account not found. Click "Fund with Friendbot" in Step 1 first.';
  }
  if (opCodes?.includes('op_not_authorized')) {
    return 'Trustline is not authorized yet. Retry Mint so the issuer can approve it.';
  }
  return e?.message || 'Transaction failed.';
}

export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Use POST.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
    const manifest = loadManifest();
    const action = body.action as string;

    if (action === 'mint') {
      const address = String(body.address ?? '').trim();
      const assetCode = String(body.asset ?? '').trim() as 'tTBILL' | 'tEUR' | 'tUSDC' | 'rwaXAU';
      const rawAmount = Number(body.amount ?? DEFAULT_MINT);

      if (!/^G[A-Z2-7]{55}$/.test(address)) {
        return res.status(400).json({ error: 'Provide a valid Stellar G... public address.' });
      }
      if (
        assetCode !== 'tTBILL' &&
        assetCode !== 'tEUR' &&
        assetCode !== 'tUSDC' &&
        assetCode !== 'rwaXAU'
      ) {
        return res.status(400).json({ error: 'Asset must be tTBILL, tEUR, rwaXAU, or tUSDC.' });
      }
      if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > MAX_MINT) {
        return res.status(400).json({ error: `Amount must be between 1 and ${MAX_MINT}.` });
      }

      if (assetCode === 'rwaXAU') {
        const issuerSecret = process.env.FIREBREAK_TESTNET_ISSUER_SECRET;
        const rwaId = manifest.assets.rwaXAU?.contractId ?? manifest.contracts.ozRwa;
        const verifierId = manifest.assets.rwaXAU?.verifier ?? manifest.contracts.ozVerifier;
        if (!issuerSecret || !rwaId || !verifierId) {
          return res.status(503).json({ error: 'rwaXAU faucet is not configured on this deployment.' });
        }
        const issuer = Keypair.fromSecret(issuerSecret);
        const verifier = new Contract(verifierId);
        const rwa = new Contract(rwaId);
        await invokeContract(
          issuer,
          verifier.call(
            'set_verified',
            new Address(address).toScVal(),
            nativeToScVal(true, { type: 'bool' }),
            new Address(issuer.publicKey()).toScVal(),
          ),
        );
        const amountStroops = BigInt(Math.round(rawAmount * 10_000_000));
        const txHash = await invokeContract(
          issuer,
          rwa.call(
            'mint',
            new Address(address).toScVal(),
            nativeToScVal(amountStroops, { type: 'i128' }),
            new Address(issuer.publicKey()).toScVal(),
          ),
        );
        return res.status(200).json({ ok: true, action: 'mint', asset: 'rwaXAU', amount: rawAmount, txHash });
      }

      const amountStr = rawAmount.toFixed(7);

      if (assetCode === 'tUSDC') {
        const cashSecret = process.env.FIREBREAK_TESTNET_CASH_ISSUER_SECRET;
        if (!cashSecret) {
          return res.status(503).json({ error: 'tUSDC faucet secret is not configured on this deployment.' });
        }
        const cashIssuer = Keypair.fromSecret(cashSecret);
        const asset = new Asset('tUSDC', cashIssuer.publicKey());
        const tx = await sendClassicTx(cashIssuer, [
          Operation.payment({ destination: address, asset, amount: amountStr }),
        ]);
        return res.status(200).json({ ok: true, action: 'mint', asset: 'tUSDC', amount: rawAmount, txHash: tx.hash });
      }

      const issuerSecret = process.env.FIREBREAK_TESTNET_ISSUER_SECRET;
      if (!issuerSecret) {
        return res.status(503).json({ error: 'Regulated asset faucet secret is not configured on this deployment.' });
      }
      const issuer = Keypair.fromSecret(issuerSecret);
      const asset = new Asset(assetCode, issuer.publicKey());

      const tx = await sendClassicTx(issuer, [
        Operation.setTrustLineFlags({
          trustor: address,
          asset,
          flags: { authorized: true },
        }),
        Operation.payment({
          destination: address,
          asset,
          amount: amountStr,
        }),
      ]);

      return res.status(200).json({ ok: true, action: 'mint', asset: assetCode, amount: rawAmount, txHash: tx.hash });
    }

    if (action === 'authorize_pod') {
      const loanId = String(body.loanId ?? '').trim();
      const podAddress = String(body.podAddress ?? '').trim();
      const assetCode = String(body.asset ?? 'tTBILL').trim() as 'tTBILL' | 'tEUR' | 'rwaXAU';

      if (!/^\d+$/.test(loanId)) {
        return res.status(400).json({ error: 'Provide a numeric loanId.' });
      }
      if (!/^C[A-Z2-7]{55}$/.test(podAddress)) {
        return res.status(400).json({ error: 'Provide a valid C... pod contract address.' });
      }
      if (assetCode !== 'tTBILL' && assetCode !== 'tEUR' && assetCode !== 'rwaXAU') {
        return res.status(400).json({ error: 'Asset must be tTBILL, tEUR, or rwaXAU.' });
      }

      const issuerSecret = process.env.FIREBREAK_TESTNET_ISSUER_SECRET;
      const adminSecret = process.env.FIREBREAK_TESTNET_ADMIN_SECRET;
      if (!issuerSecret || !adminSecret) {
        return res.status(503).json({ error: 'Pod authorization secrets are not configured on this deployment.' });
      }

      const issuer = Keypair.fromSecret(issuerSecret);
      const admin = Keypair.fromSecret(adminSecret);
      const coord = new Contract(manifest.contracts.coordinator);

      let sacTxHash = '';
      if (assetCode === 'rwaXAU') {
        const verifierId = manifest.assets.rwaXAU?.verifier ?? manifest.contracts.ozVerifier;
        if (!verifierId) {
          return res.status(503).json({ error: 'OZ IdentityVerifier is not configured on this deployment.' });
        }
        const verifier = new Contract(verifierId);
        sacTxHash = await invokeContract(
          issuer,
          verifier.call(
            'set_verified',
            new Address(podAddress).toScVal(),
            nativeToScVal(true, { type: 'bool' }),
            new Address(issuer.publicKey()).toScVal(),
          ),
        );
      } else {
        const sac = new Contract(manifest.assets[assetCode].contractId);
        sacTxHash = await invokeContract(
          issuer,
          sac.call('set_authorized', new Address(podAddress).toScVal(), nativeToScVal(true, { type: 'bool' })),
        );
      }

      const authTxHash = await invokeContract(
        admin,
        coord.call('authorize_pod', nativeToScVal(BigInt(loanId), { type: 'u64' })),
      );

      return res.status(200).json({
        ok: true,
        action: 'authorize_pod',
        loanId,
        podAddress,
        status: 'Active',
        sacTxHash,
        txHash: authTxHash,
      });
    }

    if (action === 'register_asset') {
      const asset = String(body.asset ?? '').trim();
      const rawSymbol = String(body.symbol ?? '').trim();
      const symbol = rawSymbol || 'CUSTOM';

      if (!/^C[A-Z2-7]{55}$/.test(asset)) {
        return res.status(400).json({ error: 'Provide a valid 56-character C... Testnet SAC address.' });
      }
      if (!/^[A-Za-z0-9_]{1,12}$/.test(symbol)) {
        return res.status(400).json({ error: 'Symbol must be 1 to 12 letters, numbers, or underscores.' });
      }

      const adminSecret = process.env.FIREBREAK_TESTNET_ADMIN_SECRET;
      if (!adminSecret) {
        return res.status(503).json({ error: 'Admin secret is not configured on this deployment.' });
      }

      const admin = Keypair.fromSecret(adminSecret);
      const coord = new Contract(manifest.contracts.coordinator);

      const existingSim = await simulateRead(
        admin.publicKey(),
        coord.call('asset_config', new Address(asset).toScVal()),
      );
      if (!rpc.Api.isSimulationError(existingSim)) {
        return res.status(200).json({
          ok: true,
          action: 'register_asset',
          alreadyRegistered: true,
          asset,
          symbol,
          ltvBps: 5000,
        });
      }

      const tokenSim = await simulateRead(
        admin.publicKey(),
        new Contract(asset).call('decimals'),
      );
      if (rpc.Api.isSimulationError(tokenSim)) {
        return res.status(400).json({
          error: 'Address does not respond as a Soroban token or SAC contract on Stellar Testnet.',
        });
      }

      const txHash = await invokeContract(
        admin,
        coord.call(
          'register_asset',
          new Address(asset).toScVal(),
          nativeToScVal(symbol, { type: 'symbol' }),
          nativeToScVal(5000, { type: 'u32' }),
          nativeToScVal(7500, { type: 'u32' }),
          nativeToScVal(0, { type: 'u32' }),
          xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('FixedPar')]),
        ),
      );

      return res.status(200).json({
        ok: true,
        action: 'register_asset',
        alreadyRegistered: false,
        asset,
        symbol,
        ltvBps: 5000,
        liquidationLtvBps: 7500,
        txHash,
      });
    }

    return res.status(400).json({ error: 'Unknown action. Use "mint", "authorize_pod", or "register_asset".' });
  } catch (err) {
    return res.status(400).json({ error: parseHorizonError(err) });
  }
}
