import { rpc, scValToNative, xdr } from '@stellar/stellar-sdk';
import { DEFAULT_TESTNET_RPC } from 'firebreak-client';

// The SDK hands back ledger entries either as XDR objects (accessor methods)
// or as plain decoded objects, depending on the build. Accept both.
type Loose = Record<string, unknown>;
const field = (o: unknown, name: string): unknown => {
  if (!o || typeof o !== 'object') return undefined;
  const v = (o as Loose)[name];
  return typeof v === 'function' ? (v as () => unknown).call(o) : v;
};
const toNative = (v: unknown): unknown => {
  if (v instanceof xdr.ScVal) return scValToNative(v as unknown as Parameters<typeof scValToNative>[0]);
  if (v && typeof v === 'object') {
    const o = v as Loose;
    if ('vec' in o && Array.isArray(o.vec)) return o.vec.map(toNative);
    if ('symbol' in o) return String(o.symbol);
    if ('u64' in o) return BigInt(o.u64 as string);
  }
  return v;
};

/**
 * Reads the Coordinator's NextLoanId from its instance storage and returns the
 * number of pods created so far (NextLoanId - 1). Returns null if the read fails.
 */
export async function fetchPodCount(coordinatorId: string, rpcUrl = DEFAULT_TESTNET_RPC): Promise<number | null> {
  try {
    const server = new rpc.Server(rpcUrl);
    const entry = await server.getContractData(
      coordinatorId,
      xdr.ScVal.scvLedgerKeyContractInstance(),
      rpc.Durability.Persistent,
    );
    const instance = field(field(field(entry.val, 'contractData'), 'val'), 'instance');
    const storage = field(instance, 'storage');
    if (!Array.isArray(storage)) return null;
    for (const e of storage) {
      const key = toNative(field(e, 'key'));
      if (Array.isArray(key) && key[0] === 'NextLoanId') {
        const count = Number(toNative(field(e, 'val'))) - 1;
        return Number.isFinite(count) && count > 0 ? count : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}
