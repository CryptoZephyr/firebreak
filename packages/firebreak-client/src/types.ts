export type PodStatus = 'PendingApproval' | 'Active' | 'Quarantined';

/**
 * Soroban encodes unit `#[contracttype]` enums as integer discriminants over RPC.
 * This map converts raw values into explicit string labels.
 */
export const POD_STATUS_BY_CODE: Readonly<Record<number, PodStatus>> = {
  0: 'PendingApproval',
  1: 'Active',
  2: 'Quarantined',
};

export function decodePodStatus(raw: number | string | bigint): PodStatus {
  if (typeof raw === 'string' && (raw === 'PendingApproval' || raw === 'Active' || raw === 'Quarantined')) {
    return raw;
  }
  const code = typeof raw === 'bigint' ? Number(raw) : Number(raw);
  const mapped = POD_STATUS_BY_CODE[code];
  if (!mapped) {
    throw new Error(`Unknown Firebreak PodStatus discriminant: ${String(raw)}`);
  }
  return mapped;
}

export const FIREBREAK_ERROR_MESSAGES: Readonly<Record<number, string>> = {
  1: 'AlreadyInitialized',
  2: 'NotInitialized',
  3: 'AssetNotRegistered',
  4: 'PodQuarantined',
  5: 'PodNotAuthorized',
  6: 'PodNotFound',
  7: 'InvalidAmount',
  8: 'InsufficientCollateral',
  9: 'InsufficientLiquidity',
  10: 'InvalidRepaymentAddress',
  11: 'Unauthorized',
  12: 'PodNotQuarantined',
  13: 'InvalidLtv',
  14: 'InvalidNonce',
  15: 'StaleOraclePrice',
  16: 'InvalidOraclePrice',
  17: 'PositionHealthy',
  18: 'ArithmeticOverflow',
};

export function decodeFirebreakError(code: number): string {
  return FIREBREAK_ERROR_MESSAGES[code] ?? `UnknownError(#${code})`;
}

export type AssetKind = 'Sac' | 'OzRwa';

export const ASSET_KIND_BY_CODE: Readonly<Record<number, AssetKind>> = {
  0: 'Sac',
  1: 'OzRwa',
};

export function decodeAssetKind(raw: number | string | bigint): AssetKind {
  if (raw === 'Sac' || raw === 'OzRwa') return raw;
  const mapped = ASSET_KIND_BY_CODE[Number(raw)];
  if (!mapped) {
    throw new Error(`Unknown Firebreak AssetKind discriminant: ${String(raw)}`);
  }
  return mapped;
}

export interface Sep40Config {
  oracle: string;
  quoteSymbol: string;
  maxAgeSecs: bigint;
}

export type PriceSource =
  | { kind: 'FixedPar' }
  | { kind: 'Sep40'; config: Sep40Config };

export interface AssetConfig {
  asset: string;
  symbol: string;
  ltvBps: number;
  liquidationLtvBps: number;
  assetKind: AssetKind;
  priceSource: PriceSource;
  active: boolean;
}

export interface HealthInfo {
  collateralUsd: bigint;
  maxDebt: bigint;
  debt: bigint;
  oraclePrice: bigint;
  oracleDecimals: number;
  oracleTimestamp: bigint;
  isStale: boolean;
  healthy: boolean;
}

export interface PositionInfo {
  loanId: bigint;
  owner: string;
  asset: string;
  pod: string;
  status: PodStatus;
  recordedCollateral: bigint;
  clawedBack: bigint;
  debt: bigint;
}

export type StellarNetworkName = 'testnet' | 'pubnet' | 'futurenet';

export interface FirebreakClientConfig {
  coordinatorId: string;
  rpcUrl: string;
  networkPassphrase: string;
  network?: StellarNetworkName;
}

export interface WalletCompatibility {
  supported: boolean;
  walletId: string;
  network: StellarNetworkName;
  reason?: string;
  referenceUrl?: string;
}
