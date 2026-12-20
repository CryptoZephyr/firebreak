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
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
      setError('Enter a numeric loan ID such as 1 or 2.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const nextPos = await client.getPosition(id);
      const nextVer = await client.getPodVersion(nextPos.pod);
      setPos(nextPos);
      setPodVer(nextVer);
      setLoanInput(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
      setError('Connect Varial on Stellar Testnet first to sign transactions.');
      return;
    }
    setBusyAction(label);
    setError(null);
    setTxNotice(null);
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
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAction = async (kind: 'create' | 'deposit' | 'borrow' | 'repay' | 'withdraw' | 'pin' | 'reconcile') => {
    try {
      if (kind === 'create') {
        if (!/^C[A-Z2-7]{55}$/.test(activeAssetId)) {
          setError('Select tTBILL/tEUR or enter a valid 56-character C... regulated SAC address.');
          return;
        }
        await runSignedAction('Create Pod', (addr) => client.buildCreatePodOp(addr, activeAssetId));
        return;
      }

      const id = loanInput.trim();
      if (!/^\d+$/.test(id)) {
        setError('Enter a numeric loan ID first.');
        return;
      }

      if (kind === 'reconcile') {
        await runSignedAction('Reconcile', () => client.buildReconcileOp(id), id);
        return;
      }

      if (kind === 'pin') {
        if (!pos) {
          setError('Load the pod first so we know which pod contract to pin.');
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
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section className="main-area" style={{ padding: 0, gap: 28 }}>
      <div className="hero-intro">
        <span className="eyebrow">Live Borrower Pod Desk · Stellar Testnet Protocol 30</span>
        <h1 className="hero-title" style={{ fontSize: 'clamp(1.8rem, 4vw, 2.6rem)' }}>
          Inspect or manage any pod live.
        </h1>
        <p className="hero-lead">
          Read live on-chain positions via firebreak-client or connect Varial (formerly Freighter) to sign Create Pod, Deposit, Borrow, Repay via W-address, Pin to Wasm, Withdraw, and Reconcile transactions.
        </p>
      </div>

      <div className="notice-bar">
        <span>
          {wallet
            ? `Connected to Varial (${wallet.network}): ${wallet.address.slice(0, 6)}...${wallet.address.slice(-6)}`
            : 'Primary Testnet signer: Varial (formerly Freighter). MetaMask Stellar is Pubnet-only today (connect-stellar#19).'}
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <PushButton variant="violet" size="sm" disabled={connecting} onClick={onConnectWallet}>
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
        <div className="notice-bar" style={{ borderColor: 'var(--quarantined-fg)', color: 'var(--quarantined-fg)' }}>
          <span>{walletError || metaMaskNotice}</span>
        </div>
      )}

      {txNotice && (
        <div className="notice-bar" style={{ borderColor: 'var(--active-fg)', color: 'var(--active-fg)' }}>
          <span>{txNotice.label} confirmed on Testnet.</span>
          <a href={`${EXPLORER_TX}${txNotice.hash}`} target="_blank" rel="noreferrer" className="mono">
            {txNotice.hash.slice(0, 12)}... on Stellar Expert
          </a>
        </div>
      )}

      <div className="desk-grid">
        <article className="slab-cream" style={{ display: 'grid', gap: 18 }}>
          <span className="eyebrow">1. Query Position (No wallet needed)</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <PushButton size="sm" variant={loanInput === '1' ? 'violet' : 'cream'} onClick={() => loadPosition('1')}>
              Load Alice #1
            </PushButton>
            <PushButton size="sm" variant={loanInput === '2' ? 'violet' : 'cream'} onClick={() => loadPosition('2')}>
              Load Bob #2
            </PushButton>
            <PushButton size="sm" variant={loanInput === '3' ? 'violet' : 'cream'} onClick={() => loadPosition('3')}>
              Load Alice tEUR #3
            </PushButton>
          </div>

          <div className="field">
            <label htmlFor="loan-id" className="eyebrow">Loan ID</label>
            <input
              id="loan-id"
              className="input"
              value={loanInput}
              onChange={(e) => setLoanInput(e.target.value)}
              placeholder="1"
            />
          </div>

          <PushButton variant="volt" disabled={loading} onClick={() => loadPosition()}>
            {loading ? 'Reading RPC...' : 'Read Live Pod State'}
          </PushButton>

          <hr style={{ border: 0, borderTop: '1.5px solid rgba(23, 17, 36, 0.14)', margin: '4px 0' }} />

          <span className="eyebrow">2. Signed Actions (Varial on Testnet)</span>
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
              <label htmlFor="custom-sac" className="eyebrow">Custom Regulated SAC (C...)</label>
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
            <label htmlFor="action-amount" className="eyebrow">Amount (token units, up to 7 decimals)</label>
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

          {error && (
            <p style={{ margin: 0, color: 'var(--quarantined-fg)', fontSize: 14 }}>
              {error}
            </p>
          )}
        </article>

        <article className="slab-violet" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="eyebrow eyebrow-on-slab">
              {pos ? `Pod #${pos.loanId.toString()} · v${podVer ?? '?'}` : 'No pod loaded yet'}
            </span>
            {pos && <StatusChip status={pos.status} onSlab />}
          </div>

          {!pos ? (
            <p style={{ margin: '12px 0 0', color: 'var(--on-slab-muted)' }}>
              Pick Alice #1, Bob #2, or Alice tEUR #3 to fetch live Protocol 30 state straight from soroban-testnet.stellar.org. Connect Varial to submit real signed transactions.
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
