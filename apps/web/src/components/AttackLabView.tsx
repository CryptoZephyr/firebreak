import React, { useState } from 'react';
import { motion } from 'framer-motion';
import manifest from '../data/testnet.json';
import { CopyIcon, WarningTriangle } from './Icons';
import { PushButton } from './PushButton';
import { StatusChip } from './StatusChip';

const EXPLORER_TX = 'https://stellar.expert/explorer/testnet/tx/';
const shortAddr = (a: string) => `${a.slice(0, 8)}...${a.slice(-4)}`;

type AssetCode = 'tTBILL' | 'tEUR';
type StepIndex = 1 | 2 | 3;

const STEP_META: Record<
  StepIndex,
  {
    label: string;
    txHash: string;
    pooledBalance: string;
    pooledBarPct: number;
    pooledNote: string;
    pod1Balance: string;
    firebreakNote: string;
    pod2Clawed: string;
    pod2Status: 'Active' | 'Quarantined';
    deficit: string;
  }
> = {
  1: {
    label: 'Freeze Pod #2',
    txHash: manifest.txHashes.freezeBob,
    pooledBalance: '500.0000000',
    pooledBarPct: 100,
    pooledNote: 'Pooled vault bricks withdrawals for every borrower in the pool (Error #11).',
    pod1Balance: '500.0000000',
    firebreakNote: 'Pod #1 stays Active and withdrawable.',
    pod2Clawed: '0.0000000',
    pod2Status: 'Quarantined',
    deficit: '0.0000000',
  },
  2: {
    label: 'Clawback 400',
    txHash: manifest.txHashes.clawbackBob,
    pooledBalance: '300.0000000',
    pooledBarPct: 60,
    pooledNote: 'Issuer clawback drains the shared bucket while the pool is frozen.',
    pod1Balance: '500.0000000',
    firebreakNote: 'Shortfall attributed strictly to Pod #2.',
    pod2Clawed: '400.0000000',
    pod2Status: 'Quarantined',
    deficit: '0.0000000',
  },
  3: {
    label: 'Pod #1 Withdraws',
    txHash: manifest.txHashes.aliceWithdrawIntact,
    pooledBalance: '300.0000000',
    pooledBarPct: 60,
    pooledNote: '40% socialized loss (-200.0000000) forced onto the unaffected borrower.',
    pod1Balance: '500.0000000',
    firebreakNote: 'Full 500 withdrawn intact from upgraded v2 Pod #1.',
    pod2Clawed: '400.0000000',
    pod2Status: 'Quarantined',
    deficit: '150.0000000',
  },
};

const PROTOCOL_PROOFS = [
  {
    label: 'Pod #2 pinned to immutable v1',
    detail: 'Owner-only opt-out (cross-owner attempt refused)',
    txHash: manifest.txHashes.bobPin,
  },
  {
    label: 'CAP-87 ML-DSA-44 fleet upgrade to v2',
    detail: 'Pod #1 moved to v2, Pod #2 stayed v1 (bad sig and replay refused)',
    txHash: manifest.txHashes.upgradePodFleet,
  },
  {
    label: 'CAP-84 W... cash repayment',
    detail: 'Plain C... address refused with Error #10',
    txHash: manifest.txHashes.repayViaMuxed,
  },
  {
    label: 'Permissionless reconcile quarantine',
    detail: 'Pod #2 flipped to sticky Quarantined after 400 clawback',
    txHash: manifest.txHashes.reconcileBob,
  },
  {
    label: 'Authorized liquidator sweep + deficit',
    detail: 'Remaining 100 swept, 150 tUSDC booked to FirstLossDeficit',
    txHash: manifest.txHashes.sweepBob,
  },
  {
    label: 'PooledVault control withdrawal',
    detail: 'Healthy borrower received 300.0000000 tTBILL (-40%)',
    txHash: manifest.txHashes.pooledAliceWithdraw,
  },
];

export function AttackLabView({
  onGoMyPod,
  onGoSdk,
  onInspectPod,
}: {
  onGoMyPod: () => void;
  onGoSdk: () => void;
  onInspectPod: (loanId: string) => void;
}) {
  const [asset, setAsset] = useState<AssetCode>('tTBILL');
  const [step, setStep] = useState<StepIndex>(3);
  const [copied, setCopied] = useState<string | null>(null);

  const info = STEP_META[step];

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  };

  return (
    <section className="view-stack" aria-label="Attack Lab side-by-side replay">
      <div className="page-head">
        <div>
          <p className="kicker">Attack Lab · Stellar Testnet</p>
          <h1 className="page-title">Compare pooled vs. segregated custody.</h1>
          <p className="page-lead">
            {asset === 'tTBILL'
              ? 'Step through the live tTBILL freeze and 400-unit clawback executed against Pod #2, then inspect each transaction hash on Stellar Expert.'
              : 'Inspect the second regulated stablecoin market (tEUR, 50% LTV) registered on the same Firebreak Coordinator alongside the tTBILL run.'}
          </p>
        </div>

        <div className="asset-toggle" role="group" aria-label="Collateral asset">
          {(['tTBILL', 'tEUR'] as AssetCode[]).map((code) => (
            <PushButton
              key={code}
              size="sm"
              variant={asset === code ? 'violet' : 'cream'}
              onClick={() => setAsset(code)}
            >
              {code} · 50% LTV
            </PushButton>
          ))}
        </div>
      </div>

      {asset === 'tTBILL' ? (
        <>
          <div className="step-strip" role="group" aria-label="Replay steps">
            {([1, 2, 3] as StepIndex[]).map((n) => (
              <motion.button
                key={n}
                type="button"
                whileTap={{ x: 2, y: 2, boxShadow: '1px 1px 0 #171124' }}
                transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                className={`step-btn ${step === n ? 'is-current' : ''}`}
                onClick={() => setStep(n)}
              >
                <span className="step-num">{n}</span>
                <span>{STEP_META[n].label}</span>
              </motion.button>
            ))}
          </div>

          <div className="desk-grid">
            <article className="slab-cream lab-panel">
              <div className="slab-top-row">
                <span className="kicker">Pooled Vault Control</span>
                <span className="chip chip-quarantined">
                  <WarningTriangle size={12} />
                  {step === 1 ? 'Frozen #11' : 'Pool Exposed'}
                </span>
              </div>
              <div className="row-kv" style={{ marginTop: 10 }}>
                <strong>Unaffected borrower withdraws</strong>
                <span
                  className="num"
                  style={{
                    color: step === 1 ? 'var(--ink)' : 'var(--quarantined-fg)',
                    fontWeight: 600,
                  }}
                >
                  {info.pooledBalance} tTBILL
                </span>
              </div>
              <div className="bar-track" aria-hidden="true">
                <div className="bar-fill-loss" style={{ width: `${info.pooledBarPct}%` }} />
              </div>
              <p className="panel-note">{info.pooledNote}</p>

              <div className="panel-foot-links">
                <button
                  type="button"
                  className="copy-inline copy-dark"
                  onClick={() => handleCopy(manifest.contracts.pooledVault, 'pooled')}
                >
                  <span>{copied === 'pooled' ? 'Copied control contract' : `Control: ${shortAddr(manifest.contracts.pooledVault)}`}</span>
                  <CopyIcon size={13} />
                </button>
              </div>
            </article>

            <article className="slab-violet lab-panel">
              <div className="slab-top-row">
                <span className="kicker kicker-on-slab">Firebreak Segregated Pods</span>
                <StatusChip status="Active" onSlab />
              </div>
              <div className="row-kv" style={{ marginTop: 10 }}>
                <strong>Pod #{manifest.pods.aliceTBILL.loanId} withdraws</strong>
                <span className="num" style={{ color: 'var(--active-on-slab)', fontWeight: 600 }}>
                  {info.pod1Balance} tTBILL
                </span>
              </div>
              <div className="bar-track" aria-hidden="true">
                <div className="bar-fill-safe" style={{ width: '100%' }} />
              </div>
              <p className="slab-note" style={{ marginTop: 10 }}>{info.firebreakNote}</p>

              <div className="quarantine-inset">
                <div style={{ display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14 }}>Pod #{manifest.pods.bobTBILL.loanId}</strong>
                    <StatusChip status={info.pod2Status} onSlab />
                  </div>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--on-slab-muted)' }}>
                    Clawed back: {info.pod2Clawed} tTBILL
                  </span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="num" style={{ fontSize: 14, color: 'var(--quarantined-on-slab)' }}>
                    {info.deficit} tUSDC
                  </div>
                  <div className="kicker kicker-on-slab" style={{ fontSize: 10 }}>
                    FirstLossDeficit
                  </div>
                </div>
              </div>

              <div className="receipt-bar">
                <span>Step {step}: {info.label}</span>
                <a
                  href={`${EXPLORER_TX}${info.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="link-on-slab"
                >
                  {info.txHash.slice(0, 10)}... on Stellar Expert
                </a>
              </div>
            </article>
          </div>

          <article className="slab-cream" style={{ display: 'grid', gap: 12 }}>
            <span className="kicker">Verified on-chain refusals &amp; Protocol 30 proofs (tTBILL run)</span>
            <div className="table-scroll">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Check</th>
                    <th>Outcome</th>
                    <th className="num">Stellar Expert Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {PROTOCOL_PROOFS.map((proof) => (
                    <tr key={proof.txHash}>
                      <td><strong>{proof.label}</strong></td>
                      <td>{proof.detail}</td>
                      <td className="num">
                        <a
                          href={`${EXPLORER_TX}${proof.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mono"
                        >
                          {proof.txHash.slice(0, 10)}...
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      ) : (
        <div className="desk-grid">
          <article className="slab-cream lab-panel">
            <div className="slab-top-row">
              <span className="kicker">Multi-Asset Regulated Market</span>
              <span className="chip chip-active">50% LTV</span>
            </div>
            <p className="panel-note" style={{ marginTop: 10 }}>
              The freeze and 400-unit clawback stress test ran on tTBILL (Pods #1 and #2 vs PooledVault). tEUR is registered on the exact same Coordinator as a second regulated stablecoin market carrying AUTH_REQUIRED, AUTH_REVOCABLE, and AUTH_CLAWBACK_ENABLED flags.
            </p>
            <div className="row-kv" style={{ marginTop: 10 }}>
              <strong>tEUR SAC</strong>
              <button
                type="button"
                className="copy-inline copy-dark mono"
                style={{ fontSize: 12 }}
                onClick={() => handleCopy(manifest.assets.tEUR.contractId, 'teur-sac')}
              >
                <span>{copied === 'teur-sac' ? 'Copied SAC' : shortAddr(manifest.assets.tEUR.contractId)}</span>
                <CopyIcon size={12} />
              </button>
            </div>
            <div className="row-kv">
              <strong>Coordinator</strong>
              <span className="mono" style={{ fontSize: 12 }}>
                {shortAddr(manifest.contracts.coordinator)}
              </span>
            </div>
            <div className="panel-foot-links" style={{ marginTop: 12 }}>
              <PushButton variant="cream" size="sm" onClick={() => setAsset('tTBILL')}>
                Back to tTBILL replay
              </PushButton>
            </div>
          </article>

          <article className="slab-violet lab-panel">
            <div className="slab-top-row">
              <span className="kicker kicker-on-slab">Pod #{manifest.pods.aliceTEUR.loanId} · tEUR</span>
              <StatusChip status="Active" onSlab />
            </div>
            <div className="row-kv" style={{ marginTop: 10 }}>
              <strong>Deposited collateral</strong>
              <span className="num" style={{ color: 'var(--active-on-slab)', fontWeight: 600 }}>
                400.0000000 tEUR
              </span>
            </div>
            <div className="row-kv">
              <strong>Clawed back</strong>
              <span className="num">0.0000000 tEUR</span>
            </div>
            <div className="row-kv">
              <strong>Pod contract</strong>
              <button
                type="button"
                className="copy-inline mono"
                style={{ fontSize: 12 }}
                onClick={() => handleCopy(manifest.pods.aliceTEUR.contractId, 'pod3')}
              >
                <span>{copied === 'pod3' ? 'Copied pod' : shortAddr(manifest.pods.aliceTEUR.contractId)}</span>
                <CopyIcon size={12} />
              </button>
            </div>
            <p className="slab-note" style={{ marginTop: 10 }}>
              Unaffected by Pod #2's tTBILL freeze and clawback on the shared Coordinator.
            </p>
            <div className="receipt-bar">
              <a
                href={`${EXPLORER_TX}${manifest.txHashes.aliceEurCreatePod}`}
                target="_blank"
                rel="noreferrer"
                className="link-on-slab"
              >
                Create tx {manifest.txHashes.aliceEurCreatePod.slice(0, 10)}...
              </a>
              <PushButton
                variant="volt"
                size="sm"
                onClick={() => onInspectPod(manifest.pods.aliceTEUR.loanId)}
              >
                Inspect Pod #{manifest.pods.aliceTEUR.loanId} live
              </PushButton>
            </div>
          </article>
        </div>
      )}

      <div className="next-action-bar">
        <div>
          <strong>Ready to inspect live pod state?</strong>
          <span className="next-action-sub">
            Query Pod #1, Pod #2, or Pod #3 on Testnet, or connect Varial to deploy your own.
          </span>
        </div>
        <div className="pod-actions" style={{ marginTop: 0 }}>
          <PushButton variant="volt" size="sm" onClick={onGoMyPod}>
            Open My Pod
          </PushButton>
          <PushButton variant="cream" size="sm" onClick={onGoSdk}>
            SDK Quickstart
          </PushButton>
        </div>
      </div>
    </section>
  );
}
