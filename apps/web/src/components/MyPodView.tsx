import React, { useEffect, useState } from 'react';
import {
  FirebreakClient,
  checkWalletNetworkCompatibility,
  type HealthInfo,
  type PositionInfo,
} from 'firebreak-client';
import manifest from '../data/testnet.json';
import {
  addAssetTrustlines,
  checkTestnetAccount,
  faucetAuthorizePod,
  faucetMint,
  faucetRegisterAsset,
  fundTestnetAccount,
  getSorobanTokenBalance,
  sendAssetPayment,
  signAndSubmitOp,
  type TestnetAccountInfo,
  type WalletSession,
} from '../lib/wallet';
import { fetchPodCount } from '../lib/podCount';
import { CopyIcon } from './Icons';
import { PushButton } from './PushButton';
import { StatusChip } from './StatusChip';

const SCALE = 10_000_000n;
const EXPLORER_TX = 'https://stellar.expert/explorer/testnet/tx/';
const formatUnits = (v: bigint) => (Number(v) / Number(SCALE)).toFixed(7);
const shortAddr = (addr: string, head = 8) => `${addr.slice(0, head)}...${addr.slice(-4)}`;

function parseUnits(raw: string): bigint {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,7})?$/.test(trimmed)) {
    throw new Error('Enter a positive amount with up to 7 decimal places.');
  }
  const [whole, frac = ''] = trimmed.split('.');
  return BigInt(whole) * SCALE + BigInt(frac.padEnd(7, '0'));
}

interface MyPodViewProps {
  wallet: WalletSession | null;
  walletError: string | null;
  connecting: boolean;
  onConnectWallet: () => void;
  initialLoanId?: string | null;
}

const PRESET_PODS = [
  { id: '2', label: "Pod #2 · Frozen borrower", detail: 'tTBILL (Sac · pinned v1, 400 clawed back)' },
  { id: '1', label: "Pod #1 · Innocent borrower · Active", detail: 'tTBILL (Sac · FixedPar, v2, paid out 500 in full)' },
  { id: '3', label: 'Pod #3 · tEUR', detail: 'tEUR (Sac · Reflector EUR/USD)' },
  { id: '4', label: 'Pod #4 · rwaXAU', detail: 'OZ ERC-3643 Active (Reflector XAU/USD)' },
  { id: '5', label: 'Pod #5 · rwaXAU Frozen', detail: 'OZ ERC-3643 Quarantined (forced_transfer)' },
];

export function MyPodView({
  wallet,
  walletError,
  connecting,
  onConnectWallet,
  initialLoanId,
}: MyPodViewProps) {
  const [loanInput, setLoanInput] = useState(initialLoanId || '2');
  const [podCount, setPodCount] = useState<number | null>(null);

  const [selectedAsset, setSelectedAsset] = useState<'tTBILL' | 'tEUR' | 'rwaXAU' | 'custom'>('tTBILL');
  const [customSac, setCustomSac] = useState('');
  const [customSymbol, setCustomSymbol] = useState('CUSTOM');
  const [customRegistered, setCustomRegistered] = useState<string | null>(null);
  const [customNotice, setCustomNotice] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState('100');

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [txNotice, setTxNotice] = useState<{ label: string; hash: string } | null>(null);

  const [pos, setPos] = useState<PositionInfo | null>(null);
  useEffect(() => {
    let live = true;
    fetchPodCount(manifest.contracts.coordinator).then((n) => {
      if (live) setPodCount(n);
    });
    return () => {
      live = false;
    };
  }, [pos?.loanId]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [podVer, setPodVer] = useState<number | null>(null);
  const [metaMaskNotice, setMetaMaskNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [acctInfo, setAcctInfo] = useState<TestnetAccountInfo | null>(null);
  const [rwaXauBalance, setRwaXauBalance] = useState('0');
  const [acctLoading, setAcctLoading] = useState(false);
  const [acctError, setAcctError] = useState<string | null>(null);
  const [funding, setFunding] = useState(false);

  const [transferAsset, setTransferAsset] = useState<'tTBILL' | 'tEUR' | 'tUSDC'>('tUSDC');
  const [transferTo, setTransferTo] = useState('');
  const [transferAmount, setTransferAmount] = useState('10');

  const client = FirebreakClient.testnet(manifest.contracts.coordinator);

  const activeAssetId =
    selectedAsset === 'custom'
      ? customSac.trim()
      : manifest.assets[selectedAsset].contractId;

  const refreshAccount = async (address: string) => {
    setAcctLoading(true);
    setAcctError(null);
    try {
      const info = await checkTestnetAccount(address);
      setAcctInfo(info);
      if (info.exists) {
        const xauBal = await getSorobanTokenBalance(manifest.assets.rwaXAU.contractId, address).catch(() => '0');
        setRwaXauBalance(xauBal);
      } else {
        setRwaXauBalance('0');
      }
    } catch (e) {
      setAcctError(e instanceof Error ? e.message : String(e));
    } finally {
      setAcctLoading(false);
    }
  };

  useEffect(() => {
    if (wallet?.address) {
      void refreshAccount(wallet.address);
    } else {
      setAcctInfo(null);
      setRwaXauBalance('0');
      setAcctError(null);
    }
  }, [wallet?.address]);

  const loadPosition = async (overrideId?: string) => {
    const id = (overrideId ?? loanInput).trim();
    if (!/^\d+$/.test(id)) {
      setLoadError('Enter a numeric loan ID such as 1 through 5.');
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const nextPos = await client.getPosition(id);
      const nextVer = await client.getPodVersion(nextPos.pod);
      let nextHealth: HealthInfo | null = null;
      try {
        nextHealth = await client.getHealth(id);
      } catch {
        nextHealth = null;
      }
      setPos(nextPos);
      setPodVer(nextVer);
      setHealth(nextHealth);
      setLoanInput(id);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  // Auto-load initialLoanId, or the frozen borrower's quarantined Pod #2 by default, so the first readout shows the clawback.
  useEffect(() => {
    const targetId = initialLoanId && /^\d+$/.test(initialLoanId) ? initialLoanId : '2';
    void loadPosition(targetId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLoanId]);

  const handleFund = async () => {
    if (!wallet) return;
    setFunding(true);
    setActionError(null);
    try {
      await fundTestnetAccount(wallet.address);
      await refreshAccount(wallet.address);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setFunding(false);
    }
  };

  const handleAddTrustlines = async () => {
    if (!wallet) return;
    setBusyAction('Add Trustlines');
    setActionError(null);
    try {
      const hash = await addAssetTrustlines(wallet.address, [
        { code: 'tTBILL', issuer: manifest.assets.tTBILL.issuer },
        { code: 'tEUR', issuer: manifest.assets.tEUR.issuer },
        { code: 'tUSDC', issuer: manifest.assets.tUSDC.issuer },
      ]);
      setTxNotice({ label: 'Add Trustlines (tTBILL, tEUR, tUSDC)', hash });
      await refreshAccount(wallet.address);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleMint = async (asset: 'tTBILL' | 'tEUR' | 'rwaXAU' | 'tUSDC', amount = 1000) => {
    if (!wallet) return;
    setBusyAction(`Mint ${asset}`);
    setActionError(null);
    try {
      const res = await faucetMint(wallet.address, asset, amount);
      setTxNotice({ label: `Minted ${res.amount} ${res.asset}`, hash: res.txHash });
      await refreshAccount(wallet.address);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const resolveFaucetAsset = (assetId: string): 'tTBILL' | 'tEUR' | 'rwaXAU' | null => {
    if (assetId === manifest.assets.rwaXAU.contractId) return 'rwaXAU';
    if (assetId === manifest.assets.tEUR.contractId) return 'tEUR';
    if (assetId === manifest.assets.tTBILL.contractId) return 'tTBILL';
    return null;
  };

  const handleAuthorizePod = async () => {
    if (!pos) return;
    const assetCode = resolveFaucetAsset(pos.asset);
    if (!assetCode) {
      setActionError('Custom SAC pods must be authorized by your own issuer via set_authorized(pod, true).');
      return;
    }
    setBusyAction('Authorize Pod');
    setActionError(null);
    try {
      const res = await faucetAuthorizePod(pos.loanId.toString(), pos.pod, assetCode);
      setTxNotice({ label: `Authorized Pod #${pos.loanId.toString()}`, hash: res.txHash });
      await loadPosition(pos.loanId.toString());
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegisterCustomSac = async () => {
    const asset = customSac.trim();
    const symbol = customSymbol.trim() || 'CUSTOM';
    if (!/^C[A-Z2-7]{55}$/.test(asset)) {
      setActionError('Enter a valid 56-character C... Testnet SAC address.');
      return;
    }
    if (!/^[A-Za-z0-9_]{1,12}$/.test(symbol)) {
      setActionError('Symbol must be 1 to 12 letters, numbers, or underscores.');
      return;
    }
    setBusyAction('Register Custom SAC');
    setActionError(null);
    setCustomNotice(null);
    try {
      const res = await faucetRegisterAsset(asset, symbol);
      setCustomRegistered(res.asset);
      if (res.alreadyRegistered) {
        setCustomNotice(`${res.symbol} (${res.asset.slice(0, 8)}...${res.asset.slice(-4)}) is already registered on the Coordinator at 50% LTV.`);
      } else if (res.txHash) {
        setTxNotice({ label: `Registered ${res.symbol} (50% LTV)`, hash: res.txHash });
        setCustomNotice(`${res.symbol} registered on Testnet. Now create a pod in Step 3.`);
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendAsset = async () => {
    if (!wallet) return;
    const dest = transferTo.trim();
    if (!/^G[A-Z2-7]{55}$/.test(dest)) {
      setActionError('Enter a valid 56-character Stellar G... destination address.');
      return;
    }
    const amt = Number(transferAmount.trim());
    if (!Number.isFinite(amt) || amt <= 0) {
      setActionError('Enter a positive transfer amount.');
      return;
    }
    setBusyAction('Send Token');
    setActionError(null);
    try {
      const hash = await sendAssetPayment(
        wallet.address,
        dest,
        transferAsset,
        manifest.assets[transferAsset].issuer,
        amt.toFixed(7),
      );
      setTxNotice({ label: `Sent ${amt} ${transferAsset}`, hash });
      setTransferTo('');
      await refreshAccount(wallet.address);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const copyText = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setCopiedKey(null);
    }
  };

  const runSignedAction = async (
    label: string,
    buildOp: (address: string) => ReturnType<typeof client.buildReconcileOp>,
    afterRefreshLoanId?: string,
  ) => {
    if (!wallet) {
      setActionError('Connect Varial on Stellar Testnet in Step 1 first.');
      return;
    }
    if (acctInfo && !acctInfo.exists) {
      setActionError('Fund your wallet with Friendbot in Step 1 before signing transactions.');
      return;
    }
    setBusyAction(label);
    setActionError(null);
    try {
      const op = buildOp(wallet.address);
      const res = await signAndSubmitOp(wallet.address, op);
      setTxNotice({ label, hash: res.hash });
      await refreshAccount(wallet.address);

      if (label === 'Create Pod' && Array.isArray(res.returnValue) && res.returnValue.length >= 1) {
        await loadPosition(String(res.returnValue[0]));
      } else if (afterRefreshLoanId) {
        await loadPosition(afterRefreshLoanId);
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAction = async (
    kind: 'create' | 'deposit' | 'borrow' | 'repay' | 'withdraw' | 'pin' | 'reconcile',
  ) => {
    try {
      if (kind === 'create') {
        if (!/^C[A-Z2-7]{55}$/.test(activeAssetId)) {
          setActionError('Select tTBILL, tEUR, rwaXAU, or enter a valid 56-character C... regulated contract address.');
          return;
        }
        await runSignedAction('Create Pod', (addr) => client.buildCreatePodOp(addr, activeAssetId));
        return;
      }

      const id = pos ? pos.loanId.toString() : loanInput.trim();
      if (!/^\d+$/.test(id)) {
        setActionError('Load a pod first so we know which loan ID to update.');
        return;
      }

      if (kind === 'reconcile') {
        await runSignedAction('Reconcile', () => client.buildReconcileOp(id), id);
        return;
      }

      if (kind === 'pin') {
        if (!pos) {
          setActionError('Load the pod first so we know which pod contract to pin.');
          return;
        }
        await runSignedAction(
          'Pin pod code',
          () => client.buildPinToWasmOp(pos.pod, manifest.contracts.podV1WasmHash),
          id,
        );
        return;
      }

      const units = parseUnits(amountInput);
      if (kind === 'deposit') {
        await runSignedAction('Deposit', (addr) => client.buildDepositOp(addr, id, units), id);
      } else if (kind === 'borrow') {
        await runSignedAction('Borrow tUSDC', (addr) => client.buildBorrowOp(addr, id, units), id);
      } else if (kind === 'repay') {
        await runSignedAction('Repay via W-address', (addr) => client.buildRepayViaMuxedOp(addr, id, units), id);
      } else if (kind === 'withdraw') {
        await runSignedAction('Withdraw', (addr) => client.buildWithdrawOp(addr, id, units), id);
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    }
  };

  const walletFunded = Boolean(wallet && acctInfo?.exists);
  const tokenBalance = (code: string) => {
    const match = acctInfo?.balances.find((b) => b.code === code);
    return match ? match.balance : '0';
  };
  const activeTokenBal =
    selectedAsset === 'custom'
      ? null
      : selectedAsset === 'rwaXAU'
        ? rwaXauBalance
        : tokenBalance(selectedAsset);
  const isPodOwner = Boolean(wallet && pos && pos.owner === wallet.address);
  const isFaucetPod = Boolean(pos && resolveFaucetAsset(pos.asset));
  const createPodFeeXlm = (Number(manifest.feesChargedStroops.createPodCap85) / 1e7).toFixed(3);

  return (
    <section className="view-stack" aria-label="My Pod live desk">
      <div className="page-head">
        <div>
          <p className="kicker">My Pod · Stellar Testnet</p>
          <h1 className="page-title">Inspect a pod or run your own.</h1>
          <p className="page-lead">
            A pod is a dedicated Soroban contract that holds one borrower's collateral. Inspect the deployed Testnet pods on the right immediately, or follow steps 1 to 4 on the left to deploy and manage your own.
          </p>
        </div>
      </div>

      {/* Live readiness strip */}
      <div className="readiness-strip" aria-label="Pod readiness">
        <div className={`readiness-item ${walletFunded ? 'is-done' : 'is-next'}`}>
          <span className="readiness-dot" aria-hidden="true" />
          <span>
            {!wallet
              ? '1. Connect Varial'
              : acctLoading
                ? '1. Checking Testnet balance...'
                : acctInfo?.exists
                  ? `1. Funded (${Number(acctInfo.xlm).toFixed(1)} XLM)`
                  : '1. Wallet unfunded (Account not found)'}
          </span>
        </div>
        <div className={`readiness-item ${pos ? 'is-done' : walletFunded ? 'is-next' : ''}`}>
          <span className="readiness-dot" aria-hidden="true" />
          <span>{pos ? `2. Viewing Pod #${pos.loanId.toString()}` : '2. Pick or create a pod'}</span>
        </div>
        <div className={`readiness-item ${txNotice ? 'is-done' : ''}`}>
          <span className="readiness-dot" aria-hidden="true" />
          <span>{txNotice ? `3. Confirmed: ${txNotice.label}` : '3. Ready to confirm an action'}</span>
        </div>
      </div>

      {(walletError || metaMaskNotice) && (
        <div className="notice-bar notice-error" role="alert">
          <span>{walletError || metaMaskNotice}</span>
        </div>
      )}

      {txNotice && (
        <div className="notice-bar notice-success" role="status">
          <div style={{ display: 'grid', gap: 2 }}>
            <strong>{txNotice.label} confirmed on Testnet</strong>
            <a href={`${EXPLORER_TX}${txNotice.hash}`} target="_blank" rel="noreferrer" className="mono" style={{ fontSize: 13 }}>
              {txNotice.hash.slice(0, 14)}... on Stellar Expert
            </a>
          </div>
          <PushButton size="sm" variant="cream" onClick={() => setTxNotice(null)}>
            Dismiss
          </PushButton>
        </div>
      )}

      <div className="desk-grid">
        {/* LEFT COLUMN: Clear 1 -> 2 -> 3 -> 4 guided flow */}
        <div className="flow-stack">
          {/* Step 1: Wallet & Friendbot */}
          <article className="slab-cream flow-card">
            <div className="flow-head">
              <span className="step-num">1</span>
              <div>
                <strong>Connect &amp; fund your Testnet wallet</strong>
                <p className="flow-sub">
                  New Varial Testnet accounts do not exist on-chain yet, which causes "Account not found". Fund once with Friendbot to get free Testnet XLM for fees.
                </p>
              </div>
            </div>

            <div className="flow-actions">
              <PushButton variant={wallet ? 'cream' : 'volt'} size="sm" disabled={connecting} onClick={onConnectWallet}>
                {connecting ? 'Connecting...' : wallet ? 'Disconnect Varial' : 'Connect Varial'}
              </PushButton>

              {wallet && !acctInfo?.exists && !acctLoading && (
                <PushButton variant="volt" size="sm" disabled={funding} onClick={handleFund}>
                  {funding ? 'Funding...' : 'Fund with Friendbot (Free XLM)'}
                </PushButton>
              )}

              {wallet && (
                <PushButton variant="cream" size="sm" disabled={acctLoading} onClick={() => refreshAccount(wallet.address)}>
                  {acctLoading ? 'Checking...' : 'Refresh Balance'}
                </PushButton>
              )}

              <PushButton
                variant="cream"
                size="sm"
                onClick={() => {
                  const res = checkWalletNetworkCompatibility('metamask', 'testnet');
                  setMetaMaskNotice(res.reason ?? 'Supported.');
                }}
              >
                MetaMask Check
              </PushButton>
            </div>

            {wallet && acctInfo && (
              <div className="wallet-meta mono">
                {acctInfo.exists
                  ? `XLM: ${Number(acctInfo.xlm).toFixed(2)}  |  tTBILL: ${tokenBalance('tTBILL')}  |  tEUR: ${tokenBalance('tEUR')}  |  rwaXAU: ${rwaXauBalance}  |  tUSDC: ${tokenBalance('tUSDC')}`
                  : `Address ${wallet.address.slice(0, 6)}...${wallet.address.slice(-4)} is not on Testnet yet. Click "Fund with Friendbot" above.`}
              </div>
            )}
            {acctError && <p className="inline-err" role="alert">{acctError}</p>}
          </article>

          {/* Step 2: Trustlines & Testnet Faucet */}
          <article className="slab-cream flow-card">
            <div className="flow-head">
              <span className="step-num">2</span>
              <div>
                <strong>Add trustlines &amp; mint Testnet tokens</strong>
                <p className="flow-sub">
                  Classic assets (<code>tTBILL</code>, <code>tEUR</code>, <code>tUSDC</code>) need Varial trustlines once. OpenZeppelin ERC-3643 <code>rwaXAU</code> uses on-chain KYC instead of trustlines. Issuer keys stay strictly server-side.
                </p>
              </div>
            </div>

            <div className="flow-actions">
              {(['tTBILL', 'tEUR', 'rwaXAU', 'custom'] as const).map((choice) => (
                <PushButton
                  key={choice}
                  size="sm"
                  variant={selectedAsset === choice ? 'violet' : 'cream'}
                  onClick={() => setSelectedAsset(choice)}
                >
                  {choice === 'custom' ? 'Use My Own SAC' : choice}
                </PushButton>
              ))}
            </div>

            {selectedAsset === 'custom' ? (
              <div className="field" style={{ display: 'grid', gap: 10 }}>
                <label htmlFor="custom-sac" className="kicker">Your regulated Testnet SAC address (C...)</label>
                <input
                  id="custom-sac"
                  className="input"
                  value={customSac}
                  onChange={(e) => {
                    setCustomSac(e.target.value);
                    setCustomNotice(null);
                  }}
                  placeholder="C..."
                />
                <div className="field" style={{ display: 'grid', gap: 6 }}>
                  <label htmlFor="custom-sac-symbol" className="kicker">Custom SAC symbol (1 to 12 chars)</label>
                  <input
                    id="custom-sac-symbol"
                    aria-label="Custom SAC symbol"
                    className="input"
                    value={customSymbol}
                    maxLength={12}
                    onChange={(e) => setCustomSymbol(e.target.value)}
                    placeholder="CUSTOM"
                  />
                </div>
                <div>
                  <PushButton
                    size="sm"
                    variant="violet"
                    disabled={busyAction !== null}
                    onClick={handleRegisterCustomSac}
                  >
                    {busyAction === 'Register Custom SAC' ? 'Registering...' : 'Register Custom SAC (50% LTV)'}
                  </PushButton>
                </div>
                {customNotice && (
                  <p className="flow-sub" role="status" style={{ color: 'var(--active-fg)', fontWeight: 500 }}>
                    {customNotice}
                  </p>
                )}
                <span className="flow-sub">
                  Registering adds your Testnet SAC to the Coordinator at 50% LTV (75% liquidation LTV) so Create Custom Pod succeeds without AssetNotRegistered (#3). Then your own SAC issuer calls set_authorized(pod, true), and running Reconcile or Deposit moves the pod from PendingApproval to Active.
                </span>
              </div>
            ) : selectedAsset === 'rwaXAU' ? (
              <div className="asset-box">
                <div className="asset-box-row">
                  <span>rwaXAU contract (ERC-3643)</span>
                  <button
                    type="button"
                    className="copy-inline copy-dark"
                    onClick={() => copyText(manifest.assets.rwaXAU.contractId, 'rwa-token')}
                  >
                    <span>{copiedKey === 'rwa-token' ? 'Copied' : shortAddr(manifest.assets.rwaXAU.contractId)}</span>
                    <CopyIcon size={13} />
                  </button>
                </div>
                <div className="asset-box-row">
                  <span>IdentityVerifier</span>
                  <button
                    type="button"
                    className="copy-inline copy-dark"
                    onClick={() => copyText(manifest.assets.rwaXAU.verifier, 'rwa-verifier')}
                  >
                    <span>{copiedKey === 'rwa-verifier' ? 'Copied' : shortAddr(manifest.assets.rwaXAU.verifier)}</span>
                    <CopyIcon size={13} />
                  </button>
                </div>
                <div className="asset-box-row">
                  <span>Your rwaXAU balance</span>
                  <span className="num">{wallet ? rwaXauBalance : 'Connect wallet'}</span>
                </div>
                <span className="flow-sub" style={{ marginTop: 4 }}>
                  No classic trustline needed for rwaXAU. The server faucet calls IdentityVerifier.set_verified and mints 2 Testnet rwaXAU to your wallet (add classic trustlines first if you also mint tUSDC).
                </span>
                <div className="flow-actions" style={{ marginTop: 8 }}>
                  <PushButton
                    size="sm"
                    variant="volt"
                    disabled={!walletFunded || busyAction !== null}
                    onClick={() => handleMint('rwaXAU', 2)}
                  >
                    {busyAction === 'Mint rwaXAU' ? 'Minting...' : 'Mint 2 rwaXAU (KYC + Mint)'}
                  </PushButton>
                  <PushButton
                    size="sm"
                    variant="cream"
                    disabled={!walletFunded || busyAction !== null}
                    onClick={() => handleMint('tUSDC')}
                  >
                    {busyAction === 'Mint tUSDC' ? 'Minting...' : 'Mint 1,000 tUSDC'}
                  </PushButton>
                </div>
                {!walletFunded && (
                  <span className="kicker" style={{ marginTop: 4 }}>Connect &amp; fund your wallet in Step 1 to mint.</span>
                )}
              </div>
            ) : (
              <div className="asset-box">
                <div className="asset-box-row">
                  <span>{selectedAsset} issuer</span>
                  <button
                    type="button"
                    className="copy-inline copy-dark"
                    onClick={() => copyText(manifest.assets[selectedAsset].issuer, 'issuer')}
                  >
                    <span>{copiedKey === 'issuer' ? 'Copied' : shortAddr(manifest.assets[selectedAsset].issuer)}</span>
                    <CopyIcon size={13} />
                  </button>
                </div>
                <div className="asset-box-row">
                  <span>Your {selectedAsset} balance</span>
                  <span className="num">{wallet ? (activeTokenBal ?? '0') : 'Connect wallet'}</span>
                </div>
                <div className="flow-actions" style={{ marginTop: 8 }}>
                  <PushButton
                    size="sm"
                    variant="violet"
                    disabled={!walletFunded || busyAction !== null}
                    onClick={handleAddTrustlines}
                  >
                    {busyAction === 'Add Trustlines' ? 'Signing...' : 'Add Trustlines (Varial)'}
                  </PushButton>
                  <PushButton
                    size="sm"
                    variant="volt"
                    disabled={!walletFunded || busyAction !== null}
                    onClick={() => handleMint(selectedAsset)}
                  >
                    {busyAction === `Mint ${selectedAsset}` ? 'Minting...' : `Mint 1,000 ${selectedAsset}`}
                  </PushButton>
                  <PushButton
                    size="sm"
                    variant="cream"
                    disabled={!walletFunded || busyAction !== null}
                    onClick={() => handleMint('tUSDC')}
                  >
                    {busyAction === 'Mint tUSDC' ? 'Minting...' : 'Mint 1,000 tUSDC'}
                  </PushButton>
                </div>
                {!walletFunded && (
                  <span className="kicker" style={{ marginTop: 4 }}>Connect &amp; fund your wallet in Step 1 to mint.</span>
                )}
              </div>
            )}

            <details className="transfer-panel">
              <summary className="transfer-summary">Send or receive Testnet tokens</summary>
              <div className="transfer-body">
                <div className="asset-box-row">
                  <span>Receive address</span>
                  {wallet ? (
                    <button
                      type="button"
                      className="copy-inline copy-dark"
                      onClick={() => copyText(wallet.address, 'recv')}
                    >
                      <span>{copiedKey === 'recv' ? 'Copied' : shortAddr(wallet.address)}</span>
                      <CopyIcon size={13} />
                    </button>
                  ) : (
                    <span className="kicker">Connect wallet in Step 1</span>
                  )}
                </div>

                <div className="flow-actions">
                  {(['tUSDC', 'tTBILL', 'tEUR'] as const).map((code) => (
                    <PushButton
                      key={code}
                      size="sm"
                      variant={transferAsset === code ? 'violet' : 'cream'}
                      onClick={() => setTransferAsset(code)}
                    >
                      {code}
                    </PushButton>
                  ))}
                </div>

                <div className="field">
                  <label htmlFor="send-dest" className="kicker">Recipient wallet (G...)</label>
                  <input
                    id="send-dest"
                    className="input"
                    value={transferTo}
                    onChange={(e) => setTransferTo(e.target.value)}
                    placeholder="G..."
                  />
                </div>

                <div className="lookup-row">
                  <input
                    aria-label="Send amount"
                    className="input"
                    value={transferAmount}
                    onChange={(e) => setTransferAmount(e.target.value)}
                    placeholder="10"
                  />
                  <PushButton
                    size="sm"
                    variant="violet"
                    disabled={!walletFunded || busyAction !== null}
                    onClick={handleSendAsset}
                  >
                    {busyAction === 'Send Token' ? 'Sending...' : `Send ${transferAsset}`}
                  </PushButton>
                </div>

                <p className="flow-sub">
                  For loan repayments, use Repay in Step 4 so tUSDC routes through the loan W-address. Direct wallet transfers require the recipient to hold a trustline first.
                </p>
              </div>
            </details>
          </article>

          {/* Step 3: Create & authorize your pod */}
          <article className="slab-cream flow-card">
            <div className="flow-head">
              <span className="step-num">3</span>
              <div>
                <strong>Create &amp; authorize your pod</strong>
                <p className="flow-sub">
                  {selectedAsset === 'custom'
                    ? `Creates a CAP-85 pod in PendingApproval status (~${createPodFeeXlm} XLM on Dec 21, 2026; Testnet fees vary). Authorize it from your own SAC issuer, then run Reconcile or Deposit.`
                    : selectedAsset === 'rwaXAU'
                      ? `Creates a CAP-85 pod in PendingApproval status (~${createPodFeeXlm} XLM on Dec 21, 2026; Testnet fees vary). Click Authorize Pod so the server registers the pod in IdentityVerifier and activates it.`
                      : `Creates a CAP-85 pod in PendingApproval status (~${createPodFeeXlm} XLM on Dec 21, 2026; Testnet fees vary). Then click Authorize Pod so the server issuer approves it for deposits.`}
                </p>
              </div>
            </div>

            <div className="flow-actions">
              <PushButton
                size="sm"
                variant="volt"
                disabled={!walletFunded || busyAction !== null}
                onClick={() => handleAction('create')}
              >
                {busyAction === 'Create Pod' ? 'Signing...' : `Create ${selectedAsset === 'custom' ? 'Custom' : selectedAsset} Pod`}
              </PushButton>
              {pos && pos.status === 'PendingApproval' && isFaucetPod && (
                <PushButton
                  size="sm"
                  variant="violet"
                  disabled={busyAction !== null}
                  onClick={handleAuthorizePod}
                >
                  {busyAction === 'Authorize Pod' ? 'Authorizing...' : `Authorize Pod #${pos.loanId.toString()}`}
                </PushButton>
              )}
              {!walletFunded && (
                <span className="kicker">Requires funded wallet from Step 1</span>
              )}
            </div>
            {selectedAsset === 'custom' && customRegistered && customRegistered === customSac.trim() && (
              <p className="flow-sub" style={{ marginTop: 6 }}>
                Custom SAC {customRegistered.slice(0, 8)}...{customRegistered.slice(-4)} is registered at 50% LTV (75% liquidation LTV). After creating the pod, call set_authorized(pod, true) from your own issuer and run Reconcile or Deposit to move it to Active.
              </p>
            )}
          </article>

          {/* Step 4: Guided action rows */}
          <article className="slab-cream flow-card">
            <div className="flow-head">
              <span className="step-num">4</span>
              <div>
                <strong>Run pod actions in order</strong>
                <p className="flow-sub">
                  Actions below apply to the currently loaded pod ({pos ? `Pod #${pos.loanId.toString()}` : 'none loaded'}).
                </p>
              </div>
            </div>

            <div className="field">
              <label htmlFor="action-amount" className="kicker">Amount for deposit, borrow, repay, or withdraw</label>
              <input
                id="action-amount"
                className="input"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="100"
              />
            </div>

            <div className="action-list">
              <div className="action-row">
                <div>
                  <strong>Deposit collateral</strong>
                  <span className="flow-sub">Move regulated tokens from your wallet into the pod.</span>
                </div>
                <PushButton size="sm" variant="cream" disabled={!walletFunded || !pos || !isPodOwner || busyAction !== null} onClick={() => handleAction('deposit')}>
                  {busyAction === 'Deposit' ? 'Signing...' : 'Deposit'}
                </PushButton>
              </div>

              <div className="action-row">
                <div>
                  <strong>Borrow tUSDC</strong>
                  <span className="flow-sub">Draw cash up to 50% LTV of live USD collateral value (75% liquidation threshold).</span>
                </div>
                <PushButton size="sm" variant="cream" disabled={!walletFunded || !pos || !isPodOwner || busyAction !== null} onClick={() => handleAction('borrow')}>
                  {busyAction === 'Borrow tUSDC' ? 'Signing...' : 'Borrow'}
                </PushButton>
              </div>

              <div className="action-row">
                <div>
                  <strong>Repay via W... address</strong>
                  <span className="flow-sub">Send tUSDC into the shared pool tagged to this loan ID.</span>
                </div>
                <PushButton size="sm" variant="cream" disabled={!walletFunded || !pos || busyAction !== null} onClick={() => handleAction('repay')}>
                  {busyAction === 'Repay via W-address' ? 'Signing...' : 'Repay'}
                </PushButton>
              </div>

              <div className="action-row">
                <div>
                  <strong>Withdraw collateral</strong>
                  <span className="flow-sub">Pull collateral back out after debt is repaid.</span>
                </div>
                <PushButton size="sm" variant="cream" disabled={!walletFunded || !pos || !isPodOwner || busyAction !== null} onClick={() => handleAction('withdraw')}>
                  {busyAction === 'Withdraw' ? 'Signing...' : 'Withdraw'}
                </PushButton>
              </div>

              <div className="action-row">
                <div>
                  <strong>Pin this pod's code</strong>
                  <span className="flow-sub">Keeps your pod on its current code version, so admin fleet upgrades skip it. Only you can pin it or change the pin later.</span>
                </div>
                <PushButton size="sm" variant="cream" disabled={!walletFunded || !pos || !isPodOwner || busyAction !== null} onClick={() => handleAction('pin')}>
                  {busyAction === 'Pin pod code' ? 'Signing...' : 'Pin'}
                </PushButton>
              </div>

              <div className="action-row">
                <div>
                  <strong>Reconcile status</strong>
                  <span className="flow-sub">Anyone can call this to sync issuer freezes or clawbacks on-chain.</span>
                </div>
                <PushButton size="sm" variant="violet" disabled={!walletFunded || !pos || busyAction !== null} onClick={() => handleAction('reconcile')}>
                  {busyAction === 'Reconcile' ? 'Signing...' : 'Reconcile'}
                </PushButton>
              </div>
            </div>

            {wallet && pos && !isPodOwner && (
              <p className="kicker">
                Viewing someone else's pod. You can still run Reconcile or Repay, but owner actions require Pod #{pos.loanId.toString()}'s owner wallet.
              </p>
            )}

            {actionError && (
              <p className="inline-err" role="alert">{actionError}</p>
            )}
          </article>
        </div>

        {/* RIGHT COLUMN: Sticky Live Pod Inspector */}
        <aside className="inspector-sticky">
          <article className="slab-cream" style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
            <span className="kicker">Inspect live Testnet pods (no wallet needed)</span>
            <div className="preset-grid">
              {PRESET_PODS.map((p) => {
                const selected = pos?.loanId.toString() === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`preset-btn ${selected ? 'is-selected' : ''}`}
                    onClick={() => loadPosition(p.id)}
                  >
                    <strong>{p.label}</strong>
                    <span>{p.detail}</span>
                  </button>
                );
              })}
            </div>

            <div className="lookup-row">
              <input
                aria-label="Lookup loan ID"
                className="input"
                value={loanInput}
                onChange={(e) => setLoanInput(e.target.value)}
                placeholder={podCount ? `Loan ID (1 to ${podCount})` : 'Loan ID'}
              />
              <PushButton size="sm" variant="violet" disabled={loading} onClick={() => loadPosition()}>
                {loading ? 'Loading...' : 'Load ID'}
              </PushButton>
            </div>
          </article>

          <article className="slab-violet" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
            <div className="slab-top-row">
              <span className="kicker kicker-on-slab">
                {loading
                  ? 'Reading soroban-testnet.stellar.org...'
                  : pos
                    ? `Pod #${pos.loanId.toString()} · Wasm v${podVer ?? '?'}`
                    : 'No pod loaded'}
              </span>
              {!loading && pos && <StatusChip status={pos.status} onSlab />}
            </div>

            {loading ? (
              <div aria-busy="true" aria-label="Loading pod state">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="row-kv">
                    <span className="skeleton skeleton-label" />
                    <span className="skeleton skeleton-val" />
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <div style={{ display: 'grid', gap: 12, paddingTop: 8 }} role="alert">
                <p style={{ margin: 0, color: 'var(--quarantined-on-slab)', fontSize: 14 }}>
                  Could not load Loan #{loanInput}: {loadError}
                </p>
                <div>
                  <PushButton size="sm" variant="outline-light" onClick={() => loadPosition(loanInput)}>
                    Retry RPC Read
                  </PushButton>
                </div>
              </div>
            ) : pos ? (
              <div>
                <div className="row-kv">
                  <span>Pod contract</span>
                  <button
                    type="button"
                    className="copy-inline mono"
                    style={{ fontSize: 12 }}
                    onClick={() => copyText(pos.pod, 'pod')}
                  >
                    <span>{copiedKey === 'pod' ? 'Copied' : shortAddr(pos.pod)}</span>
                    <CopyIcon size={12} />
                  </button>
                </div>
                <div className="row-kv">
                  <span>Owner wallet</span>
                  <span className="mono" style={{ fontSize: 12 }}>{shortAddr(pos.owner)}</span>
                </div>
                <div className="row-kv">
                  <span>Recorded collateral</span>
                  <span className="num">{formatUnits(pos.recordedCollateral)}</span>
                </div>
                <div className="row-kv">
                  <span>Clawed back by issuer</span>
                  <span className="num" style={{ color: pos.clawedBack > 0n ? 'var(--quarantined-on-slab)' : undefined }}>
                    {formatUnits(pos.clawedBack)}
                  </span>
                </div>
                <div className="row-kv">
                  <span>Debt owed (tUSDC)</span>
                  <span className="num">{formatUnits(pos.debt)}</span>
                </div>
                {health && (
                  <>
                    <div className="row-kv">
                      <span>Oracle price (USD)</span>
                      <span className="num">
                        ${(Number(health.oraclePrice) / 10 ** health.oracleDecimals).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="row-kv">
                      <span>Collateral value (USD)</span>
                      <span className="num">
                        ${(Number(health.collateralUsd) / Number(SCALE)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="row-kv">
                      <span>Dynamic max borrow</span>
                      <span className="num" style={{ color: pos.status === 'Quarantined' ? 'var(--quarantined-on-slab)' : undefined }}>
                        {pos.status === 'Quarantined'
                          ? '$0.00 (Quarantined)'
                          : `$${(Number(health.maxDebt) / Number(SCALE)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                      </span>
                    </div>
                    <div className="row-kv">
                      <span>Feed / health</span>
                      <span className="mono" style={{ fontSize: 12, color: health.isStale ? 'var(--pending-on-slab)' : health.healthy ? 'var(--active-on-slab)' : 'var(--quarantined-on-slab)' }}>
                        {health.isStale ? 'Stale quote' : health.healthy ? 'Fresh · Healthy' : 'Unhealthy / Quarantined'}
                      </span>
                    </div>
                  </>
                )}
                <div className="row-kv">
                  <span>Repayment W-address</span>
                  <button
                    type="button"
                    className="copy-inline mono"
                    style={{ fontSize: 12 }}
                    onClick={() => copyText(client.repaymentAddress(pos.loanId), 'waddr')}
                  >
                    <span>{copiedKey === 'waddr' ? 'Copied' : shortAddr(client.repaymentAddress(pos.loanId), 10)}</span>
                    <CopyIcon size={12} />
                  </button>
                </div>
                <p className="slab-note" style={{ marginTop: 12, fontSize: 13 }}>
                  {pos.loanId.toString() === '1'
                    ? "The innocent borrower's pod. It reads 0.00 now because its owner already withdrew the full 500.00 tTBILL after the other borrower was clawed back. That withdrawal is the proof."
                    : pos.loanId.toString() === '2'
                      ? "The frozen borrower's pod. The issuer froze it and clawed back 400.00 tTBILL. It stays Quarantined, its residual 100.00 was swept, and the 150.00 tUSDC Firebreak couldn't recover stays on this loan only (FirstLossDeficit). Pod #1 was never touched."
                      : pos.loanId.toString() === '3'
                        ? 'Pod #3 holds 400.00 tEUR on the classic SAC rail, priced live via Reflector EUR/USD (14 decimals).'
                        : pos.loanId.toString() === '4'
                          ? 'Pod #4 holds 2.00 rwaXAU on OpenZeppelin ERC-3643, staying Active and priced live via Reflector XAU/USD.'
                          : pos.loanId.toString() === '5'
                            ? 'Pod #5 holds 1.00 residual rwaXAU after 1.00 was partially frozen and seized via forced_transfer, keeping Pod #5 Quarantined.'
                            : 'Live Soroban position read directly from the Coordinator and SEP-40 price feed on Stellar Testnet.'}
                </p>
                {pos.loanId.toString() === '1' && (
                  <a
                    href={`${EXPLORER_TX}${manifest.txHashes.aliceWithdrawIntact}`}
                    target="_blank"
                    rel="noreferrer"
                    className="link-on-slab"
                    style={{ fontSize: 13 }}
                  >
                    The full 500.00 tTBILL withdrawal on Stellar Expert
                  </a>
                )}
              </div>
            ) : null}
          </article>
        </aside>
      </div>
    </section>
  );
}
