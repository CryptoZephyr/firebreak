import {
  Networks,
  TransactionBuilder,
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

export function formatRpcError(raw: string): string {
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
  const account = await server.getAccount(address);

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
