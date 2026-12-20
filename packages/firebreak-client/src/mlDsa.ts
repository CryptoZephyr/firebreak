import { Address } from '@stellar/stellar-sdk';
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';

export const ML_DSA_CONTEXT_TEXT = 'FIREBREAK_FLEET_UPGRADE_V1';
export const ML_DSA_CONTEXT_BYTES = Buffer.from(ML_DSA_CONTEXT_TEXT, 'utf8');

/**
 * Build the exact domain-separated byte payload verified on-chain by
 * `firebreak-coordinator::upgrade_pod_fleet` via Protocol 30 CAP-87 `ml_dsa_44_verify`.
 * Layout: `coordinator_address.to_xdr() || new_wasm_hash (32B) || nonce (u64 BE)`.
 */
export function buildFleetUpgradeMessage(
  coordinatorId: string,
  newWasmHashHex: string,
  nonce: bigint | number,
): Uint8Array {
  const cleanHash = newWasmHashHex.replace(/^0x/, '');
  if (!/^[0-9a-fA-F]{64}$/.test(cleanHash)) {
    throw new Error(`newWasmHashHex must be 32 bytes (64 hex chars), got length ${cleanHash.length}`);
  }
  const addrBytes = new Address(coordinatorId).toScVal().toXDR();
  const hashBytes = Buffer.from(cleanHash, 'hex');
  const nonceBytes = Buffer.alloc(8);
  nonceBytes.writeBigUInt64BE(BigInt(nonce));
  return Buffer.concat([addrBytes, hashBytes, nonceBytes]);
}

export function generateMlDsaKeypair(): { publicKey: Uint8Array; secretKey: Uint8Array } {
  return ml_dsa44.keygen();
}

export function signFleetUpgrade(
  coordinatorId: string,
  newWasmHashHex: string,
  nonce: bigint | number,
  secretKey: Uint8Array,
): Uint8Array {
  const msg = buildFleetUpgradeMessage(coordinatorId, newWasmHashHex, nonce);
  return ml_dsa44.sign(msg, secretKey, { context: ML_DSA_CONTEXT_BYTES });
}

export function verifyFleetUpgradeSignature(
  coordinatorId: string,
  newWasmHashHex: string,
  nonce: bigint | number,
  signature: Uint8Array,
  publicKey: Uint8Array,
): boolean {
  const msg = buildFleetUpgradeMessage(coordinatorId, newWasmHashHex, nonce);
  return ml_dsa44.verify(signature, msg, publicKey, { context: ML_DSA_CONTEXT_BYTES });
}
