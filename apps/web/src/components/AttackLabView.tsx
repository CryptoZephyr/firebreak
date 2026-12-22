import React, { useState } from 'react';
import { motion } from 'framer-motion';
import manifest from '../data/testnet.json';
import { CopyIcon, WarningTriangle } from './Icons';
import { PushButton } from './PushButton';
import { StatusChip } from './StatusChip';

const EXPLORER_TX = 'https://stellar.expert/explorer/testnet/tx/';
const shortAddr = (a: string) => `${a.slice(0, 8)}...${a.slice(-4)}`;
const formatUsd14 = (raw: string) =>
  (Number(raw) / 1e14).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

type AssetCode = 'tTBILL' | 'tEUR' | 'rwaXAU';
type StepIndex = 1 | 2 | 3;
type TbillStep = 0 | StepIndex;

const ASSET_RAIL_LABEL: Record<AssetCode, string> = {
  tTBILL: 'Classic SAC · FixedPar',
  tEUR: 'Classic SAC · Reflector EUR/USD',
  rwaXAU: 'OZ ERC-3643 · Reflector XAU/USD',
};

const TBILL_STEPS: Record<
  TbillStep,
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
  0: {
    label: 'Before',
    txHash: manifest.txHashes.aliceDeposit,
    pooledBalance: '500.0000000',
    pooledBarPct: 100,
    pooledNote: 'You and another borrower each deposit 500 tTBILL. The pooled vault holds all 1,000 in one shared balance.',
    pod1Balance: '500.0000000',
    firebreakNote: "Your 500 sits in Pod #1 and the other borrower's 500 in Pod #2, two separate contract addresses.",
    pod2Clawed: '0.0000000',
    pod2Status: 'Active',
    deficit: '0.0000000',
  },
  1: {
    label: 'Issuer freezes another borrower',
    txHash: manifest.txHashes.freezeBob,
    pooledBalance: '0.0000000',
    pooledBarPct: 0,
    pooledNote: "Freezing the other borrower freezes the shared vault address, so you can't withdraw anything either (Error #11).",
    pod1Balance: '500.0000000',
    firebreakNote: "Only their pod is frozen. Your Pod #1 stays Active and withdrawable.",
    pod2Clawed: '0.0000000',
    pod2Status: 'Quarantined',
    deficit: '0.0000000',
  },
  2: {
    label: 'Issuer claws back 400',
    txHash: manifest.txHashes.clawbackBob,
    pooledBalance: '300.0000000',
    pooledBarPct: 60,
    pooledNote: "The clawback is taken from the shared balance (1,000 to 600), so your share shrinks to 300.",
    pod1Balance: '500.0000000',
    firebreakNote: "The 400 comes out of their pod only. Your 500 is untouched.",
    pod2Clawed: '400.0000000',
    pod2Status: 'Quarantined',
    deficit: '0.0000000',
  },
  3: {
    label: 'You withdraw',
    txHash: manifest.txHashes.aliceWithdrawIntact,
    pooledBalance: '300.0000000',
    pooledBarPct: 60,
    pooledNote: 'You did nothing wrong and still lose 200 (40%) to someone else\'s clawback.',
    pod1Balance: '500.0000000',
    firebreakNote: 'You withdraw the full 500 from Pod #1.',
    pod2Clawed: '400.0000000',
    pod2Status: 'Quarantined',
    deficit: '150.0000000',
  },
};

const RWA_STEPS: Record<
  StepIndex,
  {
    label: string;
    txHash: string;
    pooledNote: string;
    pooledChip: string;
    pod4Note: string;
    pod5Clawed: string;
    pod5Remaining: string;
    pod5Status: 'Active' | 'Quarantined';
  }
> = {
  1: {
    label: 'Partial Freeze #5',
    txHash: manifest.txHashes.rwaFreezePartialPod5,
    pooledNote:
      'In a shared ERC-3643 vault contract, freezing tokens on the vault address restricts the pool balance instead of one borrower.',
    pooledChip: 'Pool Freeze Risk',
    pod4Note: 'Pod #4 stays Active with 2.0000000 rwaXAU untouched.',
    pod5Clawed: '0.0000000',
    pod5Remaining: '2.0000000',
    pod5Status: 'Quarantined',
  },
  2: {
    label: 'Forced Transfer #5',
    txHash: manifest.txHashes.rwaForcedTransferPod5,
    pooledNote:
      'forced_transfer pulls tokens from the shared vault balance without borrower auth, obscuring whose collateral was seized.',
    pooledChip: 'Shared Shortfall',
    pod4Note: 'Pod #4 remains isolated at its own C... address.',
    pod5Clawed: '1.0000000',
    pod5Remaining: '1.0000000',
    pod5Status: 'Quarantined',
  },
  3: {
    label: 'Reconcile Pod #5',
    txHash: manifest.txHashes.rwaReconcilePod5,
    pooledNote:
      'Without per-borrower pods, reconciling a forced_transfer cannot cleanly isolate residual collateral and debt per loan.',
    pooledChip: 'Socialized Risk',
    pod4Note: 'Pod #4 stays Active and priced live via Reflector XAU/USD.',
    pod5Clawed: '1.0000000',
    pod5Remaining: '1.0000000',
    pod5Status: 'Quarantined',
  },
};

const TBILL_PROOF_ROWS = [
  { label: 'Pin Pod #2 to v1', hash: manifest.txHashes.bobPin, detail: `${Number(manifest.feesChargedStroops.pinToWasm).toLocaleString()} str` },
  { label: 'ML-DSA-44 fleet upgrade', hash: manifest.txHashes.upgradePodFleet, detail: `${Number(manifest.feesChargedStroops.upgradePodFleetMlDsa).toLocaleString()} str` },
  { label: 'CAP-84 repay via W-address', hash: manifest.txHashes.repayViaMuxed, detail: `${Number(manifest.feesChargedStroops.repayViaMuxed).toLocaleString()} str` },
  { label: 'Reconcile Pod #2', hash: manifest.txHashes.reconcileBob, detail: `${Number(manifest.feesChargedStroops.reconcile).toLocaleString()} str` },
  { label: 'Sweep Pod #2 residual', hash: manifest.txHashes.sweepBob, detail: `${Number(manifest.feesChargedStroops.sweepQuarantined).toLocaleString()} str` },
  { label: 'PooledVault control withdraw', hash: manifest.txHashes.pooledAliceWithdraw, detail: `${manifest.checks.alicePooledWithdrawTokens} tTBILL returned` },
];

export function AttackLabView({
  onGoMyPod,
  onGoSdk,
  onInspectPod,
}: {
  onGoMyPod: () => void;
  onGoSdk: () => void;
  onInspectPod?: (loanId: string) => void;
}) {
  const [asset, setAsset] = useState<AssetCode>('tTBILL');
  const [step, setStep] = useState<TbillStep>(0);
  const [rwaStep, setRwaStep] = useState<StepIndex>(1);
  const [copied, setCopied] = useState<string | null>(null);

  const tbillInfo = TBILL_STEPS[step];
  const rwaInfo = RWA_STEPS[rwaStep];
  const xauPriceUsd = Number(manifest.checks.rwaXauHealthOraclePrice) / 1e14;
  const xauPod4ValueUsd = (xauPriceUsd * 2).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  };

  const inspectPod = (loanId: string) => {
    if (onInspectPod) {
      onInspectPod(loanId);
    } else {
      onGoMyPod();
    }
  };

  return (
    <section className="view-stack" aria-label="Attack Lab side-by-side replay">
      <div className="page-head">
        <div>
          <p className="kicker">Attack Lab · {ASSET_RAIL_LABEL[asset]}</p>
          <h1 className="page-title">
            {asset === 'tTBILL' ? 'Another borrower gets clawed back. What do you lose?' : 'Compare pooled vs. segregated custody.'}
          </h1>
          <p className="page-lead">
            {asset === 'rwaXAU'
              ? 'Step through OpenZeppelin ERC-3643 partial token freeze and forced_transfer executed against Pod #5 on Testnet, priced live via Reflector XAU/USD.'
              : asset === 'tEUR'
                ? 'Inspect the multi-asset classic SAC rail for tEUR priced via Reflector EUR/USD. The freeze and clawback control replay runs on tTBILL.'
                : 'You and another borrower each lock 500 tTBILL. The issuer freezes the other borrower and claws back 400. Click through each step to see what you get back from a shared pool versus your own Firebreak pod. Every step links to the real Testnet transaction.'}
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

      {asset === 'tTBILL' && (
        <>
          <div className="step-strip step-strip-4" role="group" aria-label="Replay steps">
            {([0, 1, 2, 3] as TbillStep[]).map((n) => (
              <motion.button
                key={n}
                type="button"
                whileTap={{ x: 2, y: 2, boxShadow: '1px 1px 0 #171124' }}
                transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                className={`step-btn ${step === n ? 'is-current' : ''}`}
                onClick={() => setStep(n)}
              >
                <span className="step-num">{n}</span>
                <span>{TBILL_STEPS[n].label}</span>
              </motion.button>
            ))}
          </div>

          <div className="desk-grid">
            <article className="slab-cream lab-panel">
              <div className="slab-top-row">
                <span className="kicker">Shared pool (control contract)</span>
                {step === 0 ? (
                  <span className="chip chip-active">Normal</span>
                ) : (
                  <span className="chip chip-quarantined">
                    <WarningTriangle size={12} />
                    {step === 1 ? 'Frozen #11' : 'Pool Exposed'}
                  </span>
                )}
              </div>
              <div className="row-kv" style={{ marginTop: 10 }}>
                <strong>{step === 1 ? 'You can withdraw' : 'You get back'}</strong>
                <span
                  className="num"
                  style={{
                    color: step === 0 ? 'var(--ink)' : 'var(--quarantined-fg)',
                    fontWeight: 600,
                  }}
                >
                  {step === 1 ? '0 (blocked)' : `${tbillInfo.pooledBalance} tTBILL`}
                </span>
              </div>
              <div className="bar-track" aria-hidden="true">
                <div className={step === 0 ? 'bar-fill-safe' : 'bar-fill-loss'} style={{ width: `${tbillInfo.pooledBarPct}%` }} />
              </div>
              <p className="panel-note">{tbillInfo.pooledNote}</p>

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
                <span className="kicker kicker-on-slab">Firebreak pods (one per borrower)</span>
                <StatusChip status="Active" onSlab />
              </div>
              <div className="row-kv" style={{ marginTop: 10 }}>
                <strong>{step === 1 ? 'You can withdraw' : 'You get back'} (Pod #{manifest.pods.aliceTBILL.loanId})</strong>
                <span className="num" style={{ color: 'var(--active-on-slab)', fontWeight: 600 }}>
                  {tbillInfo.pod1Balance} tTBILL
                </span>
              </div>
              <div className="bar-track" aria-hidden="true">
                <div className="bar-fill-safe" style={{ width: '100%' }} />
              </div>
              <p className="slab-note" style={{ marginTop: 10 }}>{tbillInfo.firebreakNote}</p>

              <div className="quarantine-inset">
                <div style={{ display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14 }}>Other borrower (Pod #{manifest.pods.bobTBILL.loanId})</strong>
                    <StatusChip status={tbillInfo.pod2Status} onSlab />
                  </div>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--on-slab-muted)' }}>
                    Clawed back: {tbillInfo.pod2Clawed} tTBILL
                  </span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="num" style={{ fontSize: 14, color: 'var(--quarantined-on-slab)' }}>
                    {tbillInfo.deficit} tUSDC
                  </div>
                  <div className="kicker kicker-on-slab" style={{ fontSize: 10 }}>
                    FirstLossDeficit
                  </div>
                </div>
              </div>
              {step === 3 && (
                <p className="slab-note" style={{ marginTop: 8, fontSize: 13 }}>
                  The 150.00 tUSDC the frozen borrower's remaining collateral can't cover is issuer risk the lender prices in. Firebreak keeps it on the frozen borrower's loan only and never spreads it to you.
                </p>
              )}

              <div className="receipt-bar">
                <span>{step === 0 ? 'Before: you deposit 500' : `Step ${step}: ${tbillInfo.label}`}</span>
                <a
                  href={`${EXPLORER_TX}${tbillInfo.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="link-on-slab"
                >
                  {tbillInfo.txHash.slice(0, 10)}... on Stellar Expert
                </a>
              </div>

              <div className="pod-actions" style={{ marginTop: 12 }}>
                <PushButton size="sm" variant="outline-light" onClick={() => inspectPod(manifest.pods.aliceTBILL.loanId)}>
                  Inspect your pod
                </PushButton>
                <PushButton size="sm" variant="outline-light" onClick={() => inspectPod(manifest.pods.bobTBILL.loanId)}>
                  Inspect the frozen pod
                </PushButton>
              </div>
            </article>
          </div>

          <article className="slab-cream" style={{ display: 'grid', gap: 12 }}>
            <span className="kicker">Deployment #4 tTBILL proof transactions</span>
            <div className="table-scroll">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Step</th>
                    <th>Stellar Expert Tx</th>
                    <th className="num">Measured Fee / Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {TBILL_PROOF_ROWS.map((row) => (
                    <tr key={row.hash}>
                      <td>{row.label}</td>
                      <td className="mono">
                        <a href={`${EXPLORER_TX}${row.hash}`} target="_blank" rel="noreferrer">
                          {row.hash.slice(0, 12)}...{row.hash.slice(-6)}
                        </a>
                      </td>
                      <td className="num">{row.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}

      {asset === 'tEUR' && (
        <div className="desk-grid">
          <article className="slab-cream lab-panel">
            <div className="slab-top-row">
              <span className="kicker">Multi-asset SAC + Reflector FX</span>
              <span className="chip chip-active">No freeze run</span>
            </div>
            <p className="panel-note" style={{ marginTop: 12 }}>
              tEUR proves Firebreak registers a second regulated classic SAC with separate LTV and live SEP-40 EUR/USD oracle pricing. No freeze or clawback was executed against Pod #3 in Deployment #4.
            </p>
            <div className="row-kv" style={{ marginTop: 10 }}>
              <span>tEUR SAC</span>
              <button
                type="button"
                className="copy-inline copy-dark"
                onClick={() => handleCopy(manifest.assets.tEUR.contractId, 'teur')}
              >
                <span>{copied === 'teur' ? 'Copied' : shortAddr(manifest.assets.tEUR.contractId)}</span>
                <CopyIcon size={13} />
              </button>
            </div>
            <div className="row-kv">
              <span>Reflector Fiat FX Oracle</span>
              <button
                type="button"
                className="copy-inline copy-dark"
                onClick={() => handleCopy(manifest.contracts.reflectorOracle, 'reflector')}
              >
                <span>{copied === 'reflector' ? 'Copied' : shortAddr(manifest.contracts.reflectorOracle)}</span>
                <CopyIcon size={13} />
              </button>
            </div>
            <div className="row-kv">
              <span>Price feed</span>
              <span className="mono" style={{ fontSize: 12 }}>SEP-40 EUR/USD · 14 dec · 300s</span>
            </div>
          </article>

          <article className="slab-violet lab-panel">
            <div className="slab-top-row">
              <span className="kicker kicker-on-slab">Pod #{manifest.pods.aliceTEUR.loanId} · tEUR</span>
              <StatusChip status="Active" onSlab />
            </div>
            <div className="row-kv" style={{ marginTop: 10 }}>
              <strong>Recorded collateral</strong>
              <span className="num" style={{ color: 'var(--active-on-slab)', fontWeight: 600 }}>
                400.0000000 tEUR
              </span>
            </div>
            <div className="row-kv">
              <span>Pod contract</span>
              <button
                type="button"
                className="copy-inline"
                onClick={() => handleCopy(manifest.pods.aliceTEUR.contractId, 'pod3')}
              >
                <span>{copied === 'pod3' ? 'Copied' : shortAddr(manifest.pods.aliceTEUR.contractId)}</span>
                <CopyIcon size={13} />
              </button>
            </div>
            <div className="receipt-bar">
              <span>Pod #3 create tx</span>
              <a
                href={`${EXPLORER_TX}${manifest.txHashes.aliceEurCreatePod}`}
                target="_blank"
                rel="noreferrer"
                className="link-on-slab"
              >
                {manifest.txHashes.aliceEurCreatePod.slice(0, 10)}... on Stellar Expert
              </a>
            </div>
            <div className="pod-actions" style={{ marginTop: 12 }}>
              <PushButton size="sm" variant="volt" onClick={() => inspectPod(manifest.pods.aliceTEUR.loanId)}>
                Inspect Pod #{manifest.pods.aliceTEUR.loanId} live
              </PushButton>
            </div>
          </article>
        </div>
      )}

      {asset === 'rwaXAU' && (
        <>
          <div className="step-strip" role="group" aria-label="ERC-3643 replay steps">
            {([1, 2, 3] as StepIndex[]).map((n) => (
              <motion.button
                key={n}
                type="button"
                whileTap={{ x: 2, y: 2, boxShadow: '1px 1px 0 #171124' }}
                transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                className={`step-btn ${rwaStep === n ? 'is-current' : ''}`}
                onClick={() => setRwaStep(n)}
              >
                <span className="step-num">{n}</span>
                <span>{RWA_STEPS[n].label}</span>
              </motion.button>
            ))}
          </div>

          <div className="desk-grid">
            <article className="slab-cream lab-panel">
              <div className="slab-top-row">
                <span className="kicker">OpenZeppelin ERC-3643 Rail</span>
                <span className="chip chip-quarantined">
                  <WarningTriangle size={12} />
                  {rwaInfo.pooledChip}
                </span>
              </div>
              <p className="panel-note" style={{ marginTop: 10 }}>{rwaInfo.pooledNote}</p>
              <div className="row-kv" style={{ marginTop: 10 }}>
                <span>rwaXAU token</span>
                <button
                  type="button"
                  className="copy-inline copy-dark"
                  onClick={() => handleCopy(manifest.contracts.ozRwa, 'ozRwa')}
                >
                  <span>{copied === 'ozRwa' ? 'Copied' : shortAddr(manifest.contracts.ozRwa)}</span>
                  <CopyIcon size={13} />
                </button>
              </div>
              <div className="row-kv">
                <span>IdentityVerifier</span>
                <button
                  type="button"
                  className="copy-inline copy-dark"
                  onClick={() => handleCopy(manifest.contracts.ozVerifier, 'ozVerifier')}
                >
                  <span>{copied === 'ozVerifier' ? 'Copied' : shortAddr(manifest.contracts.ozVerifier)}</span>
                  <CopyIcon size={13} />
                </button>
              </div>
              <div className="row-kv">
                <span>Reflector XAU/USD</span>
                <button
                  type="button"
                  className="copy-inline copy-dark"
                  onClick={() => handleCopy(manifest.contracts.reflectorOracle, 'rwaOracle')}
                >
                  <span>{copied === 'rwaOracle' ? 'Copied' : shortAddr(manifest.contracts.reflectorOracle)}</span>
                  <CopyIcon size={13} />
                </button>
              </div>
              <div className="row-kv">
                <span>Manifest XAU/USD quote</span>
                <span className="num">${formatUsd14(manifest.checks.rwaXauHealthOraclePrice)}</span>
              </div>
            </article>

            <article className="slab-violet lab-panel">
              <div className="slab-top-row">
                <span className="kicker kicker-on-slab">Pod #{manifest.pods.rwaXAUActive.loanId} · rwaXAU</span>
                <StatusChip status="Active" onSlab />
              </div>
              <div className="row-kv" style={{ marginTop: 10 }}>
                <strong>Pod #{manifest.pods.rwaXAUActive.loanId} collateral</strong>
                <span className="num" style={{ color: 'var(--active-on-slab)', fontWeight: 600 }}>
                  2.0000000 rwaXAU (${xauPod4ValueUsd})
                </span>
              </div>
              <div className="bar-track" aria-hidden="true">
                <div className="bar-fill-safe" style={{ width: '100%' }} />
              </div>
              <p className="slab-note" style={{ marginTop: 10 }}>{rwaInfo.pod4Note}</p>

              <div className="quarantine-inset">
                <div style={{ display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14 }}>Pod #{manifest.pods.rwaXAUQuarantined.loanId}</strong>
                    <StatusChip status={rwaInfo.pod5Status} onSlab />
                  </div>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--on-slab-muted)' }}>
                    Forced transfer: {rwaInfo.pod5Clawed} rwaXAU
                  </span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="num" style={{ fontSize: 14, color: 'var(--quarantined-on-slab)' }}>
                    {rwaInfo.pod5Remaining} rwaXAU
                  </div>
                  <div className="kicker kicker-on-slab" style={{ fontSize: 10 }}>
                    Residual in Pod #5
                  </div>
                </div>
              </div>

              <div className="receipt-bar">
                <span>Step {rwaStep}: {rwaInfo.label}</span>
                <a
                  href={`${EXPLORER_TX}${rwaInfo.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="link-on-slab"
                >
                  {rwaInfo.txHash.slice(0, 10)}... on Stellar Expert
                </a>
              </div>

              <div className="pod-actions" style={{ marginTop: 12 }}>
                <PushButton size="sm" variant="outline-light" onClick={() => inspectPod(manifest.pods.rwaXAUActive.loanId)}>
                  Inspect Pod #{manifest.pods.rwaXAUActive.loanId}
                </PushButton>
                <PushButton size="sm" variant="outline-light" onClick={() => inspectPod(manifest.pods.rwaXAUQuarantined.loanId)}>
                  Inspect Pod #{manifest.pods.rwaXAUQuarantined.loanId}
                </PushButton>
              </div>
            </article>
          </div>

          <article className="slab-cream" style={{ display: 'grid', gap: 12 }}>
            <span className="kicker">Deployment #4 rwaXAU setup and compliance transactions</span>
            <div className="table-scroll">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Step</th>
                    <th>Stellar Expert Tx</th>
                    <th className="num">Pod / Effect</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Create Pod #4 (Active)</td>
                    <td className="mono">
                      <a href={`${EXPLORER_TX}${manifest.txHashes.rwaCreatePod4}`} target="_blank" rel="noreferrer">
                        {manifest.txHashes.rwaCreatePod4.slice(0, 12)}...{manifest.txHashes.rwaCreatePod4.slice(-6)}
                      </a>
                    </td>
                    <td className="num">2.0000000 rwaXAU</td>
                  </tr>
                  <tr>
                    <td>Create Pod #5 (Target)</td>
                    <td className="mono">
                      <a href={`${EXPLORER_TX}${manifest.txHashes.rwaCreatePod5}`} target="_blank" rel="noreferrer">
                        {manifest.txHashes.rwaCreatePod5.slice(0, 12)}...{manifest.txHashes.rwaCreatePod5.slice(-6)}
                      </a>
                    </td>
                    <td className="num">2.0000000 rwaXAU</td>
                  </tr>
                  <tr>
                    <td>Partial freeze Pod #5</td>
                    <td className="mono">
                      <a href={`${EXPLORER_TX}${manifest.txHashes.rwaFreezePartialPod5}`} target="_blank" rel="noreferrer">
                        {manifest.txHashes.rwaFreezePartialPod5.slice(0, 12)}...{manifest.txHashes.rwaFreezePartialPod5.slice(-6)}
                      </a>
                    </td>
                    <td className="num">1.0000000 frozen</td>
                  </tr>
                  <tr>
                    <td>forced_transfer Pod #5</td>
                    <td className="mono">
                      <a href={`${EXPLORER_TX}${manifest.txHashes.rwaForcedTransferPod5}`} target="_blank" rel="noreferrer">
                        {manifest.txHashes.rwaForcedTransferPod5.slice(0, 12)}...{manifest.txHashes.rwaForcedTransferPod5.slice(-6)}
                      </a>
                    </td>
                    <td className="num">1.0000000 seized</td>
                  </tr>
                  <tr>
                    <td>Reconcile Pod #5</td>
                    <td className="mono">
                      <a href={`${EXPLORER_TX}${manifest.txHashes.rwaReconcilePod5}`} target="_blank" rel="noreferrer">
                        {manifest.txHashes.rwaReconcilePod5.slice(0, 12)}...{manifest.txHashes.rwaReconcilePod5.slice(-6)}
                      </a>
                    </td>
                    <td className="num">Quarantined</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}

      <div className="next-action-bar">
        <div>
          <strong>Ready to inspect live pod state?</strong>
          <span className="next-action-sub">
            Query Pods #1 to #5 on Testnet, or connect Varial to deploy your own.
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
