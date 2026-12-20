import { StrKey } from '@stellar/stellar-sdk';

/**
 * Derive a deterministic Protocol 30 CAP-84 muxed contract repayment address (`W...`)
 * for a given Coordinator contract ID (`C...`) and `loanId`.
 */
export function deriveRepaymentAddress(coordinatorId: string, loanId: bigint | number | string): string {
  const id = BigInt(loanId);
  if (id < 0n || id > 0xffff_ffff_ffff_ffffn) {
    throw new Error(`loanId out of u64 range: ${id.toString()}`);
  }
  const contractBytes = StrKey.decodeContract(coordinatorId);
  const idBytes = Buffer.alloc(8);
  idBytes.writeBigUInt64BE(id);
  return StrKey.encodeMuxedContract(Buffer.concat([contractBytes, idBytes]));
}

export function isMuxedContractAddress(address: string): boolean {
  return StrKey.isValidMuxedContract(address);
}

/**
 * Parse a CAP-84 `W...` address back into `{ coordinatorId, loanId }`.
 */
export function parseRepaymentAddress(wAddress: string): { coordinatorId: string; loanId: bigint } {
  if (!StrKey.isValidMuxedContract(wAddress)) {
    throw new Error(`Invalid CAP-84 muxed contract address (expected W...): ${wAddress}`);
  }
  const raw = Buffer.from(StrKey.decodeMuxedContract(wAddress));
  const coordinatorId = StrKey.encodeContract(raw.subarray(0, 32));
  const loanId = raw.readBigUInt64BE(32);
  return { coordinatorId, loanId };
}
