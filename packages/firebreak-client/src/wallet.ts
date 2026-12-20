import type { StellarNetworkName, WalletCompatibility } from './types.js';

/**
 * Recommended explicit wallet IDs for Stellar Testnet.
 *
 * Do NOT pass `defaultModules()` from `@creit.tech/stellar-wallets-kit` 2.7+ on Testnet:
 * it includes MetaMask, which rejects `stellar:testnet` with
 * `Requested scopes are not supported` (see MetaMask/connect-stellar#19).
 */
export const TESTNET_SAFE_WALLET_IDS = ['varial', 'freighter', 'xbull', 'albedo'] as const;

export const METAMASK_TESTNET_ISSUE_URL = 'https://github.com/MetaMask/connect-stellar/issues/19';

export function checkWalletNetworkCompatibility(
  walletId: string,
  network: StellarNetworkName,
): WalletCompatibility {
  const normalized = walletId.trim().toLowerCase();
  if (normalized === 'metamask' && network !== 'pubnet') {
    return {
      supported: false,
      walletId: normalized,
      network,
      reason:
        'MetaMask Stellar is Pubnet-only today and rejects stellar:testnet scopes. Use Varial (formerly Freighter) for Testnet.',
      referenceUrl: METAMASK_TESTNET_ISSUE_URL,
    };
  }
  return {
    supported: true,
    walletId: normalized,
    network,
  };
}

export function assertWalletNetworkSupported(walletId: string, network: StellarNetworkName): void {
  const compat = checkWalletNetworkCompatibility(walletId, network);
  if (!compat.supported) {
    throw new Error(`${compat.reason} (${compat.referenceUrl})`);
  }
}
