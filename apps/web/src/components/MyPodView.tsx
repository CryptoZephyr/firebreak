import React, { useState } from 'react';
import {
  FirebreakClient,
  checkWalletNetworkCompatibility,
  type PositionInfo,
} from 'firebreak-client';
import manifest from '../data/testnet.json';
import { signAndSubmitOp, type WalletSession } from '../lib/wallet';
import { PushButton } from './PushButton';
import { StatusChip } from './StatusChip';

const SCALE = 10_000_000n;
const EXPLORER_TX = 'https://stellar.expert/explorer/testnet/tx/';
const formatUnits = (v: bigint) => (Number(v) / Number(SCALE)).toFixed(7);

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
}

export function MyPodView({
  wallet,
  walletError,
  connecting,
  onConnectWallet,
}: MyPodViewProps) {
  const [loanInput, setLoanInput] = useState('1');
  const [selectedAsset, setSelectedAsset] = useState<'tTBILL' | 'tEUR' | 'custom'>('tTBILL');
  const [customSac, setCustomSac] = useState('');
  const [amountInput, setAmountInput] = useState('100');

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [txNotice, setTxNotice] = useState<{ label: string; hash: string } | null>(null);

  const [pos, setPos] = useState<PositionInfo | null>(null);
  const [podVer, setPodVer] = useState<number | null>(null);
  const [metaMaskNotice, setMetaMaskNotice] = useState<string | null>(null);

  const client = FirebreakClient.testnet(manifest.contracts.coordinator);

  const activeAssetId =
    selectedAsset === 'custom'
      ? customSac.trim()
      : manifest.assets[selectedAsset].contractId;

  const loadPosition = async (overrideId?: string) => {
    const id = (overrideId ?? loanInput).trim();
    if (!/^\d+$/.test(id)) {
      setLoadError('Enter a numeric loan ID such as 1, 2, or 3.');
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const nextPos = await client.getPosition(id);
      const nextVer = await client.getPodVersion(nextPos.pod);
      setPos(nextPos);
      setPodVer(nextVer);
      setLoanInput(id);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const runSignedAction = async (
    label: string,
    buildOp: (address: string) => ReturnType<typeof client.buildReconcileOp>,
    afterRefreshLoanId?: string,
  ) => {
    if (!wallet) {
      setActionError('Connect Varial on Stellar Testnet first to sign transactions.');
      return;
    }
    setBusyAction(label);
    setActionError(null);
    try {
      const op = buildOp(wallet.address);
      const res = await signAndSubmitOp(wallet.address, op);
      setTxNotice({ label, hash: res.hash });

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
          setActionError('Select tTBILL/tEUR or enter a valid 56-character C... regulated SAC address.');
          return;
        }
        await runSignedAction('Create Pod', (addr) => client.buildCreatePodOp(addr, activeAssetId));
        return;
      }

      const id = loanInput.trim();
      if (!/^\d+$/.test(id)) {
        setActionError('Enter a numeric loan ID first.');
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
          'Pin to Immutable Wasm',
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

  return (
    <section className="view-stack" aria-label="My Pod live desk">
      <div className="page-head">
        <div>
          <p className="kicker">My Pod · Stellar Testnet</p>
          <h1 className="page-title">Inspect or manage a pod live.</h1>
          <p className="page-lead">
            Query any loan directly from Testnet RPC without a wallet, or connect Varial to sign transactions. Form inputs stay local to this browser until you submit.
          </p>
        </div>
      </div>

      {/* Activation readiness derived from live state */}
      <div className="readiness-strip" aria-label="Pod readiness">
        <div className={`readiness-item ${wallet ? 'is-done' : 'is-next'}`}>
          <span className="readiness-dot" aria-hidden="true" />
          <span>{wallet ? `Wallet: ${wallet.address.slice(0, 6)}...${wallet.address.slice(-4)}` : 'Wallet not connected (read-only)'}</span>
        </div>
        <div className={`readiness-item ${pos ? 'is-done' : wallet ? 'is-next' : ''}`}>
          <span className="readiness-dot" aria-hidden="true" />
          <span>{pos ? `Pod #${pos.loanId.toString()} loaded` : 'No pod loaded'}</span>
        </div>
        <div className={`readiness-item ${txNotice ? 'is-done' : ''}`}>
          <span className="readiness-dot" aria-hidden="true" />
          <span>{txNotice ? `Tx proof: ${txNotice.label}` : 'No tx submitted this session'}</span>
        </div>
      </div>

      <div className="notice-bar">
        <span>
          {wallet
            ? `Signer ready: Varial on ${wallet.network}. Keys stay inside the extension.`
            : 'Signing uses Varial on Testnet. MetaMask Stellar is Pubnet-only (connect-stellar#19).'}
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <PushButton variant={wallet ? 'cream' : 'violet'} size="sm" disabled={connecting} onClick={onConnectWallet}>
            {connecting ? 'Connecting...' : wallet ? 'Disconnect Varial' : 'Connect Varial'}
          </PushButton>
          <PushButton
            variant="cream"
            size="sm"
            onClick={() => {
              const res = checkWalletNetworkCompatibility('metamask', 'testnet');
              setMetaMaskNotice(res.reason ?? 'Supported.');
            }}
          >
            Check MetaMask Guard
          </PushButton>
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
        <article className="slab-cream" style={{ display: 'grid', gap: 18 }}>
          <span className="kicker">Read live position (no wallet required)</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <PushButton size="sm" variant={loanInput === '1' && pos?.loanId === 1n ? 'violet' : 'cream'} onClick={() => loadPosition('1')}>
              Pod #1 · tTBILL
            </PushButton>
            <PushButton size="sm" variant={loanInput === '2' && pos?.loanId === 2n ? 'violet' : 'cream'} onClick={() => loadPosition('2')}>
              Pod #2 · Frozen
            </PushButton>
            <PushButton size="sm" variant={loanInput === '3' && pos?.loanId === 3n ? 'violet' : 'cream'} onClick={() => loadPosition('3')}>
              Pod #3 · tEUR
            </PushButton>
          </div>

          <div className="field">
            <label htmlFor="loan-id" className="kicker">Loan ID</label>
            <input
              id="loan-id"
              className="input"
              value={loanInput}
              onChange={(e) => setLoanInput(e.target.value)}
              placeholder="1"
            />
          </div>

          <PushButton variant="volt" disabled={loading} onClick={() => loadPosition()}>
            {loading ? 'Syncing RPC...' : 'Read Live Pod State'}
          </PushButton>

          <hr className="slab-divider" />

          <span className="kicker">Signed pod actions (requires Varial on Testnet)</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {(['tTBILL', 'tEUR', 'custom'] as const).map((choice) => (
              <PushButton
                key={choice}
                size="sm"
                variant={selectedAsset === choice ? 'violet' : 'cream'}
                onClick={() => setSelectedAsset(choice)}
              >
                {choice === 'custom' ? 'Custom SAC' : choice}
              </PushButton>
            ))}
          </div>

          {selectedAsset === 'custom' && (
            <div className="field">
              <label htmlFor="custom-sac" className="kicker">Custom Regulated SAC (C...)</label>
              <input
                id="custom-sac"
                className="input"
                value={customSac}
                onChange={(e) => setCustomSac(e.target.value)}
                placeholder={manifest.assets.tTBILL.contractId}
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="action-amount" className="kicker">Amount (up to 7 decimals)</label>
            <input
              id="action-amount"
              className="input"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="100"
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <PushButton size="sm" variant="volt" disabled={busyAction !== null} onClick={() => handleAction('create')}>
              {busyAction === 'Create Pod' ? 'Signing...' : 'Create Pod'}
            </PushButton>
            <PushButton size="sm" variant="cream" disabled={busyAction !== null} onClick={() => handleAction('deposit')}>
              {busyAction === 'Deposit' ? 'Signing...' : 'Deposit'}
            </PushButton>
            <PushButton size="sm" variant="cream" disabled={busyAction !== null} onClick={() => handleAction('borrow')}>
              {busyAction === 'Borrow tUSDC' ? 'Signing...' : 'Borrow tUSDC'}
            </PushButton>
            <PushButton size="sm" variant="cream" disabled={busyAction !== null} onClick={() => handleAction('repay')}>
              {busyAction === 'Repay via W-address' ? 'Signing...' : 'Repay W...'}
            </PushButton>
            <PushButton size="sm" variant="cream" disabled={busyAction !== null} onClick={() => handleAction('withdraw')}>
              {busyAction === 'Withdraw' ? 'Signing...' : 'Withdraw'}
            </PushButton>
            <PushButton size="sm" variant="cream" disabled={busyAction !== null} onClick={() => handleAction('pin')}>
              {busyAction === 'Pin to Immutable Wasm' ? 'Signing...' : 'Pin to Wasm'}
            </PushButton>
            <PushButton size="sm" variant="violet" disabled={busyAction !== null} onClick={() => handleAction('reconcile')}>
              {busyAction === 'Reconcile' ? 'Signing...' : 'Reconcile'}
            </PushButton>
          </div>

          {actionError && (
            <p role="alert" style={{ margin: 0, color: 'var(--quarantined-fg)', fontSize: 14 }}>
              {actionError}
            </p>
          )}
        </article>

        <article className="slab-violet" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <div className="slab-top-row">
            <span className="kicker kicker-on-slab">
              {loading
                ? 'Syncing from Testnet RPC...'
                : pos
                  ? `Pod #${pos.loanId.toString()} · v${podVer ?? '?'}`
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
          ) : !pos ? (
            <p className="slab-note" style={{ marginTop: 8 }}>
              Choose Pod #1, Pod #2, or Pod #3 on the left to fetch live Protocol 30 state from soroban-testnet.stellar.org. Your existing pods stay safe even if a read fails.
            </p>
          ) : (
            <div>
              <div className="row-kv">
                <span>Pod address</span>
                <span className="mono" style={{ fontSize: 12 }}>{pos.pod.slice(0, 10)}...{pos.pod.slice(-6)}</span>
              </div>
              <div className="row-kv">
                <span>Owner</span>
                <span className="mono" style={{ fontSize: 12 }}>{pos.owner.slice(0, 8)}...{pos.owner.slice(-6)}</span>
              </div>
              <div className="row-kv">
                <span>Recorded collateral</span>
                <span className="num">{formatUnits(pos.recordedCollateral)}</span>
              </div>
              <div className="row-kv">
                <span>Clawed back</span>
                <span className="num" style={{ color: pos.clawedBack > 0n ? 'var(--quarantined-on-slab)' : undefined }}>
                  {formatUnits(pos.clawedBack)}
                </span>
              </div>
              <div className="row-kv">
                <span>Debt (tUSDC)</span>
                <span className="num">{formatUnits(pos.debt)}</span>
              </div>
              <div className="row-kv">
                <span>CAP-84 W-address</span>
                <span className="mono" style={{ fontSize: 12 }}>
                  {client.repaymentAddress(pos.loanId).slice(0, 12)}...{client.repaymentAddress(pos.loanId).slice(-6)}
                </span>
              </div>
            </div>
          )}
        </article>
      </div>
    </section>
  );
}
