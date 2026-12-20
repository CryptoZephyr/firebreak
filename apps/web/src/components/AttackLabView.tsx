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
    pooledAlice: string;
    pooledBarPct: number;
    pooledNote: string;
    firebreakAlice: string;
    firebreakNote: string;
    bobClawed: string;
    bobStatus: 'Active' | 'Quarantined';
    deficit: string;
  }
> = {
  1: {
    label: 'Freeze Bob',
    txHash: manifest.txHashes.freezeBob,
    pooledAlice: '500.0000000',
    pooledBarPct: 100,
    pooledNote: 'Pooled vault bricks withdrawals for everyone (Error #11).',
    firebreakAlice: '500.0000000',
    firebreakNote: 'Alice pod remains Active and withdrawable.',
    bobClawed: '0.0000000',
    bobStatus: 'Quarantined',
    deficit: '0.0000000',
  },
  2: {
    label: 'Clawback 400',
    txHash: manifest.txHashes.clawbackBob,
    pooledAlice: '300.0000000',
    pooledBarPct: 60,
    pooledNote: 'Clawback drains the shared bucket while frozen.',
    firebreakAlice: '500.0000000',
    firebreakNote: 'Shortfall attributed strictly to Bob pod #2.',
    bobClawed: '400.0000000',
    bobStatus: 'Quarantined',
    deficit: '0.0000000',
  },
  3: {
    label: 'Alice Withdraws',
    txHash: manifest.txHashes.aliceWithdrawIntact,
    pooledAlice: '300.0000000',
    pooledBarPct: 60,
    pooledNote: '40% socialized loss (-200.0000000) forced on Alice.',
    firebreakAlice: '500.0000000',
    firebreakNote: 'Full 500 withdrawn intact from upgraded v2 pod.',
    bobClawed: '400.0000000',
    bobStatus: 'Quarantined',
    deficit: '150.0000000',
  },
};

export function AttackLabView({
  onGoMyPod,
  onGoSdk,
}: {
  onGoMyPod: () => void;
  onGoSdk: () => void;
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
    <>
      <section className="hero-intro">
        <span className="eyebrow">Stellar Testnet Protocol 30 · Unaudited Prototype</span>
        <h1 className="hero-title">Segregated custody for regulated Stellar assets.</h1>
        <p className="hero-lead">
          Each borrower gets a dedicated, auditable Soroban pod so an issuer freeze or clawback stays inside one compartment instead of draining everyone in the pool.
        </p>
      </section>

      <section className="hero-grid" aria-label="Protected pod and Attack Lab">
        {/* Left Hero Slab (30% electric violet structural card) */}
        <article className="slab-violet">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span className="eyebrow eyebrow-on-slab">
              Protected Pod #{manifest.pods.aliceTBILL.loanId} · CAP-85 v{manifest.pods.aliceTBILL.versionAfterUpgrade}
            </span>
            <StatusChip status="Active" onSlab />
          </div>

          <div className="pod-balance mono">500.00 {asset}</div>
          <p style={{ margin: 0, color: 'var(--on-slab-muted)', maxWidth: '42ch' }}>
            Your balance stays untouched when another borrower is frozen or clawed back on the same lending market.
          </p>

          <div className="pod-actions">
            <PushButton variant="volt" onClick={onGoMyPod}>
              Open My Pod
            </PushButton>
            <PushButton
              variant="outline-light"
              onClick={() => handleCopy(manifest.muxedRepayment.wAddress, 'waddr')}
            >
              <CopyIcon />
              {copied === 'waddr' ? 'Copied W-address' : 'Copy W-address'}
            </PushButton>
          </div>

          <div className="receipt-bar">
            <button
              type="button"
              className="copy-inline"
              onClick={() => handleCopy(manifest.contracts.coordinator, 'coord')}
              title="Copy Coordinator contract ID"
            >
              <span>{shortAddr(manifest.contracts.coordinator)}</span>
              <CopyIcon size={13} />
              {copied === 'coord' && <span style={{ color: 'var(--active-on-slab)' }}>Copied</span>}
            </button>
            <a
              href={`${EXPLORER_TX}${manifest.txHashes.aliceWithdrawIntact}`}
              target="_blank"
              rel="noreferrer"
              style={{ color: 'var(--on-slab)' }}
            >
              View live tx
            </a>
          </div>
        </article>

        {/* Right Attack Lab */}
        <div className="lab-col">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span className="eyebrow">Attack Lab · Side-by-Side Replay</span>
            <div className="asset-toggle" role="group" aria-label="Collateral asset">
              {(['tTBILL', 'tEUR'] as AssetCode[]).map((code) => (
                <PushButton
                  key={code}
                  size="sm"
                  variant={asset === code ? 'violet' : 'cream'}
                  onClick={() => setAsset(code)}
                >
                  {code} (50% LTV)
                </PushButton>
              ))}
            </div>
          </div>

          <div className="step-strip" role="group" aria-label="Attack simulation steps">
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

          {/* Pooled Vault Control Slab */}
          <div className="slab-cream">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="eyebrow">Pooled Vault Control</span>
              <span className="chip chip-quarantined">
                <WarningTriangle size={12} />
                {step === 1 ? 'Frozen #11' : 'Pool Exposed'}
              </span>
            </div>
            <div className="row-kv" style={{ marginTop: 8 }}>
              <strong>Alice withdraws</strong>
              <span className="num" style={{ color: step === 1 ? 'var(--ink)' : 'var(--quarantined-fg)', fontWeight: 600 }}>
                {info.pooledAlice} {asset}
              </span>
            </div>
            <div className="bar-track" aria-hidden="true">
              <div className="bar-fill-loss" style={{ width: `${info.pooledBarPct}%` }} />
            </div>
            <p style={{ margin: '10px 0 0', fontSize: 14, color: 'var(--ink-muted)' }}>
              {info.pooledNote}
            </p>
          </div>

          {/* Firebreak Segregated Comparison Slab */}
          <div className="slab-violet" style={{ padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="eyebrow eyebrow-on-slab">Firebreak Segregated Pods</span>
              <StatusChip status="Active" onSlab />
            </div>
            <div className="row-kv" style={{ marginTop: 8 }}>
              <strong>Alice withdraws</strong>
              <span className="num" style={{ color: 'var(--active-on-slab)', fontWeight: 600 }}>
                {info.firebreakAlice} {asset}
              </span>
            </div>
            <div className="bar-track" aria-hidden="true">
              <div className="bar-fill-safe" style={{ width: '100%' }} />
            </div>
            <p style={{ margin: '10px 0 0', fontSize: 14, color: 'var(--on-slab-muted)' }}>
              {info.firebreakNote}
            </p>

            <div className="bob-inset">
              <div style={{ display: 'grid', gap: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 14 }}>Bob Pod #{manifest.pods.bobTBILL.loanId}</strong>
                  <StatusChip status={info.bobStatus} onSlab />
                </div>
                <span className="mono" style={{ fontSize: 12, color: 'var(--on-slab-muted)' }}>
                  Clawed back: {info.bobClawed} {asset}
                </span>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="mono" style={{ fontSize: 14, color: 'var(--quarantined-on-slab)' }}>
                  {info.deficit} tUSDC
                </div>
                <div className="eyebrow eyebrow-on-slab" style={{ fontSize: 10 }}>
                  FirstLossDeficit
                </div>
              </div>
            </div>

            <div className="receipt-bar" style={{ marginTop: 14, paddingTop: 12 }}>
              <span>Step {step}: {info.label}</span>
              <a
                href={`${EXPLORER_TX}${info.txHash}`}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--on-slab)' }}
              >
                {info.txHash.slice(0, 10)}... on Stellar Expert
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Protocol 28 & 30 Primitives (real measured Horizon fees) */}
      <section aria-label="Stellar Protocol 28 and 30 primitives">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
          <div>
            <span className="eyebrow">Built on recent Stellar updates</span>
            <h2 style={{ font: '700 clamp(1.4rem, 3vw, 1.9rem)/1.15 var(--font-display)', margin: '6px 0 0' }}>
              Three CAPs, one clear split.
            </h2>
          </div>
          <PushButton variant="cream" size="sm" onClick={onGoSdk}>
            Read SDK Quickstart
          </PushButton>
        </div>

        <div className="proto-grid">
          <article className="slab-cream">
            <span className="eyebrow">Protocol 28 · CAP-85</span>
            <h3 className="proto-card-title">ExternalRef Pods</h3>
            <p style={{ margin: 0, fontSize: 15, color: 'var(--ink-muted)' }}>
              Regulated collateral sits in per-borrower pods referencing one 2,491B Wasm. Borrowers can opt out permanently with owner-only pin_to_wasm.
            </p>
            <div className="proto-fee">
              <span>Pod deploy / pin</span>
              <span className="num">621,523 / 4,194</span>
            </div>
          </article>

          <article className="slab-cream">
            <span className="eyebrow">Protocol 30 · CAP-87</span>
            <h3 className="proto-card-title">ML-DSA-44 Gate</h3>
            <p style={{ margin: 0, fontSize: 15, color: 'var(--ink-muted)' }}>
              Fleet upgrades require a domain-separated post-quantum signature and monotonic nonce, blocking compromised admin keys and replays.
            </p>
            <div className="proto-fee">
              <span>1-tx fleet upgrade</span>
              <span className="num">16,799 stroops</span>
            </div>
          </article>

          <article className="slab-cream">
            <span className="eyebrow">Protocol 30 · CAP-84</span>
            <h3 className="proto-card-title">Muxed W... Cash</h3>
            <p style={{ margin: 0, fontSize: 15, color: 'var(--ink-muted)' }}>
              Unrestricted tUSDC repayments route into one shared cash pool with per-loan W... attribution. Plain C... transfers fail with error #10.
            </p>
            <div className="proto-fee">
              <span>repay_via_muxed</span>
              <span className="num">9,199 stroops</span>
            </div>
          </article>
        </div>
      </section>
    </>
  );
}
