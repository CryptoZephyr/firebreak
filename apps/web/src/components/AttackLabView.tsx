import React, { useState } from 'react';
import { motion } from 'framer-motion';
import manifest from '../data/testnet.json';
import { CopyIcon, WarningTriangle } from './Icons';
import { PushButton } from './PushButton';
import { StatusChip } from './StatusChip';

const EXPLORER_TX = 'https://stellar.expert/explorer/testnet/tx/';
const shortAddr = (a: string) => `${a.slice(0, 8)}...${a.slice(-4)}`;

type AssetCode = 'tTBILL' | 'tEUR' | 'rwaXAU';
type StepIndex = 1 | 2 | 3;

const ASSET_RAIL_LABEL: Record<AssetCode, string> = {
  tTBILL: 'Classic SAC · FixedPar',
  tEUR: 'Classic SAC · Reflector EUR/USD',
  rwaXAU: 'OZ ERC-3643 · Reflector XAU/USD',
};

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

export function AttackLabView({
  onGoMyPod,
  onGoSdk,
  onInspectPod: _onInspectPod,
}: {
  onGoMyPod: () => void;
  onGoSdk: () => void;
  onInspectPod?: (loanId: string) => void;
}) {
  const [asset, setAsset] = useState<AssetCode>('tTBILL');
  const [step, setStep] = useState<StepIndex>(3);
  const [copied, setCopied] = useState<string | null>(null);

  const info = STEP_META[step];
  const isRwa = asset === 'rwaXAU';
  const stepLabel = (n: StepIndex) => {
    if (!isRwa) return STEP_META[n].label;
    if (n === 1) return 'Partial Freeze #5';
    if (n === 2) return 'Forced Transfer #5';
    return 'Pod #4 Active';
  };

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
          <p className="kicker">Attack Lab · {ASSET_RAIL_LABEL[asset]}</p>
          <h1 className="page-title">Compare pooled vs. segregated custody.</h1>
          <p className="page-lead">
            {isRwa
              ? 'Step through OpenZeppelin ERC-3643 partial token freeze and forced_transfer executed against Pod #5 on Testnet, priced live via Reflector XAU/USD.'
              : 'Step through the live freeze and 400-unit clawback executed against Pod #2, then inspect each transaction hash on Stellar Expert.'}
          </p>
        </div>

        <div className="asset-toggle" role="group" aria-label="Collateral asset">
          {(['tTBILL', 'tEUR', 'rwaXAU'] as AssetCode[]).map((code) => (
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
            <span>{stepLabel(n)}</span>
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
              {info.pooledBalance} {asset}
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
              {info.pod1Balance} {asset}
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
                Clawed back: {info.pod2Clawed} {asset}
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
