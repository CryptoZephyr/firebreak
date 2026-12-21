import {
  Address,
  Asset,
  Contract,
  Horizon,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import {
  disconnect as varialDisconnect,
  getNetworkDetails,
  isConnected,
  requestAccess,
  signTransaction,
} from '@stellar/varial-sdk';
import { DEFAULT_TESTNET_RPC, decodeFirebreakError } from 'firebreak-client';

export interface WalletSession {
  address: string;
  network: string;
  networkPassphrase: string;
}

export async function connectVarialWallet(): Promise<WalletSession> {
  const conn = await isConnected();
  if (!conn.isConnected) {
    throw new Error(
      'Varial extension was not detected in this browser. Install Varial (formerly Freighter) to sign live Testnet transactions.',
    );
  }
  const access = await requestAccess();
  if (access.error) {
    throw new Error(typeof access.error === 'string' ? access.error : 'Varial access was denied.');
  }
  if (!access.address) {
    throw new Error('Varial did not return a public Stellar address.');
  }
  const net = await getNetworkDetails();
  if (net.error) {
    throw new Error(typeof net.error === 'string' ? net.error : 'Could not read Varial network.');
  }
  if (net.networkPassphrase && net.networkPassphrase !== Networks.TESTNET) {
    throw new Error(
      `Switch Varial to Stellar Testnet (${net.network || 'unknown'} selected).`,
    );
  }
  return {
    address: access.address,
    network: net.network || 'TESTNET',
    networkPassphrase: net.networkPassphrase || Networks.TESTNET,
  };
}

export async function disconnectVarialWallet(): Promise<void> {
  try {
    await varialDisconnect();
  } catch {
    // Some extension versions clear session locally only.
  }
}

export interface TestnetAccountInfo {
  exists: boolean;
  xlm: string;
  balances: { code: string; issuer: string; balance: string }[];
}

export async function checkTestnetAccount(address: string): Promise<TestnetAccountInfo> {
  const res = await fetch(`https://horizon-testnet.stellar.org/accounts/${encodeURIComponent(address)}`);
  if (res.status === 404) {
    return { exists: false, xlm: '0', balances: [] };
  }
  if (!res.ok) {
    throw new Error(`Horizon Testnet check failed (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    balances?: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }[];
  };
  const list = data.balances ?? [];
  const native = list.find((b) => b.asset_type === 'native');
  const issued = list
    .filter((b) => b.asset_type !== 'native' && b.asset_code)
    .map((b) => ({
      code: b.asset_code ?? '',
      issuer: b.asset_issuer ?? '',
      balance: b.balance,
    }));
  return {
    exists: true,
    xlm: native?.balance ?? '0',
    balances: issued,
  };
}

export async function fundTestnetAccount(address: string): Promise<void> {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Friendbot funding failed (HTTP ${res.status}).`);
  }
}

export async function addAssetTrustlines(
  address: string,
  assets: { code: string; issuer: string }[],
  networkPassphrase = Networks.TESTNET,
): Promise<string> {
  const horizon = new Horizon.Server('https://horizon-testnet.stellar.org');
  const account = await horizon.loadAccount(address);
  const builder = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase,
  });
  for (const item of assets) {
    builder.addOperation(
      Operation.changeTrust({ asset: new Asset(item.code, item.issuer) }),
    );
  }
  const rawTx = builder.setTimeout(60).build();
  const signed = await signTransaction(rawTx.toXDR(), {
    networkPassphrase,
    address,
  });
  if (signed.error || !signed.signedTxXdr) {
    throw new Error(
      typeof signed.error === 'string' ? signed.error : 'Trustline signing was cancelled.',
    );
  }
  const tx = TransactionBuilder.fromXDR(signed.signedTxXdr, networkPassphrase);
  const submitted = await horizon.submitTransaction(tx);
  return submitted.hash;
}

export async function sendAssetPayment(
  fromAddress: string,
  destination: string,
  assetCode: string,
  assetIssuer: string,
  amount: string,
  networkPassphrase = Networks.TESTNET,
): Promise<string> {
  const horizon = new Horizon.Server('https://horizon-testnet.stellar.org');
  const account = await horizon.loadAccount(fromAddress);
  const tx = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase,
  })
    .addOperation(
      Operation.payment({
        destination,
        asset: new Asset(assetCode, assetIssuer),
        amount,
      }),
    )
    .setTimeout(60)
    .build();

  const signed = await signTransaction(tx.toXDR(), {
    networkPassphrase,
    address: fromAddress,
  });
  if (signed.error || !signed.signedTxXdr) {
    throw new Error(
      typeof signed.error === 'string' ? signed.error : 'Payment signing was cancelled.',
    );
  }
  const built = TransactionBuilder.fromXDR(signed.signedTxXdr, networkPassphrase);
  try {
    const submitted = await horizon.submitTransaction(built);
    return submitted.hash;
  } catch (err) {
    const e = err as { response?: { data?: { extras?: { result_codes?: { operations?: string[] } } } }; message?: string };
    const ops = e?.response?.data?.extras?.result_codes?.operations;
    if (ops?.includes('op_no_trust')) {
      throw new Error(`Destination wallet has not added a ${assetCode} trustline yet.`);
    }
    if (ops?.includes('op_not_authorized')) {
      throw new Error(`Destination wallet is not authorized to hold ${assetCode} yet.`);
    }
    if (ops?.includes('op_underfunded')) {
      throw new Error(`Insufficient ${assetCode} balance in your wallet.`);
    }
    if (ops?.includes('op_no_destination')) {
      throw new Error('Destination Testnet account does not exist yet. Fund it with Friendbot first.');
    }
    throw err;
  }
}

export async function getSorobanTokenBalance(
  tokenContractId: string,
  accountAddress: string,
  rpcUrl = DEFAULT_TESTNET_RPC,
  networkPassphrase = Networks.TESTNET,
): Promise<string> {
  const server = new rpc.Server(rpcUrl);
  const account = await server.getAccount(accountAddress);
  const token = new Contract(tokenContractId);
  const rawTx = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase,
  })
    .addOperation(token.call('balance', new Address(accountAddress).toScVal()))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) {
    return '0';
  }
  const raw = BigInt(scValToNative(sim.result.retval));
  const whole = raw / 10_000_000n;
  const frac = (raw % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
  return frac ? `${whole.toString()}.${frac}` : whole.toString();
}

export async function faucetMint(
  address: string,
  asset: 'tTBILL' | 'tEUR' | 'rwaXAU' | 'tUSDC',
  amount = 1000,
): Promise<{ txHash: string; asset: string; amount: number }> {
  const res = await fetch('/api/faucet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'mint', address, asset, amount }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    txHash?: string;
    asset?: string;
    amount?: number;
  };
  if (!res.ok || !data.txHash) {
    throw new Error(data.error || `Faucet mint failed (HTTP ${res.status}).`);
  }
  return { txHash: data.txHash, asset: data.asset ?? asset, amount: data.amount ?? amount };
}

export async function faucetAuthorizePod(
  loanId: string,
  podAddress: string,
  asset: 'tTBILL' | 'tEUR' | 'rwaXAU',
): Promise<{ txHash: string; status: string }> {
  const res = await fetch('/api/faucet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'authorize_pod', loanId, podAddress, asset }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    txHash?: string;
    status?: string;
  };
  if (!res.ok || !data.txHash) {
    throw new Error(data.error || `Pod authorization failed (HTTP ${res.status}).`);
  }
  return { txHash: data.txHash, status: data.status ?? 'Active' };
}

export async function faucetRegisterAsset(
  asset: string,
  symbol = 'CUSTOM',
): Promise<{
  txHash: string | null;
  alreadyRegistered: boolean;
  asset: string;
  symbol: string;
  ltvBps: number;
}> {
  const res = await fetch('/api/faucet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'register_asset', asset, symbol }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    txHash?: string;
    alreadyRegistered?: boolean;
    asset?: string;
    symbol?: string;
    ltvBps?: number;
  };
  if (!res.ok) {
    throw new Error(data.error || `Asset registration failed (HTTP ${res.status}).`);
  }
  return {
    txHash: data.txHash ?? null,
    alreadyRegistered: Boolean(data.alreadyRegistered),
    asset: data.asset ?? asset,
    symbol: data.symbol ?? symbol,
    ltvBps: data.ltvBps ?? 5000,
  };
}

export function formatRpcError(raw: string): string {
  if (/not found/i.test(raw) && /account/i.test(raw)) {
    return 'This Testnet wallet has not been funded yet. Click "Fund with Friendbot" in Step 1 to activate it with free Testnet XLM.';
  }
  const match = raw.match(/Error\(Contract,\s*#(\d+)\)/);
  if (match) {
    const code = Number(match[1]);
    return `${decodeFirebreakError(code)} (Contract error #${code})`;
  }
  return raw;
}

export async function signAndSubmitOp(
  address: string,
  op: xdr.Operation,
  rpcUrl = DEFAULT_TESTNET_RPC,
  networkPassphrase = Networks.TESTNET,
): Promise<{ hash: string; returnValue: unknown }> {
  const server = new rpc.Server(rpcUrl);
  let account;
  try {
    account = await server.getAccount(address);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(formatRpcError(msg));
  }

  const rawTx = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase,
  })
    .addOperation(op)
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(formatRpcError(sim.error));
  }

  const prepared = rpc.assembleTransaction(rawTx, sim).build();
  const signed = await signTransaction(prepared.toXDR(), {
    networkPassphrase,
    address,
  });
  if (signed.error || !signed.signedTxXdr) {
    throw new Error(
      typeof signed.error === 'string' ? signed.error : 'Transaction signing was cancelled.',
    );
  }

  const tx = TransactionBuilder.fromXDR(signed.signedTxXdr, networkPassphrase);
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR') {
    throw new Error('Soroban RPC rejected the submitted transaction.');
  }

  for (let i = 0; i < 40; i++) {
    const res = await server.getTransaction(sent.hash);
    if (res.status === 'SUCCESS') {
      return {
        hash: sent.hash,
        returnValue: res.returnValue ? scValToNative(res.returnValue) : null,
      };
    }
    if (res.status === 'FAILED') {
      throw new Error(`Transaction failed on-chain (${sent.hash}).`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out waiting for transaction confirmation (${sent.hash}).`);
}
