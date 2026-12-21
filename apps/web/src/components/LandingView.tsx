import React, { useState } from 'react';
import manifest from '../data/testnet.json';
import { CopyIcon } from './Icons';
import { PushButton } from './PushButton';
import { StatusChip } from './StatusChip';

const EXPLORER_TX = 'https://stellar.expert/explorer/testnet/tx/';
const shortAddr = (a: string) => `${a.slice(0, 8)}...${a.slice(-4)}`;

interface LandingViewProps {
  onGoMyPod: () => void;
  onGoLab: () => void;
  onGoSdk: () => void;
}

const ACTIVATION_STEPS = [
  {
    step: '1',
    title: 'Connect Varial on Testnet',
    detail: 'Link the Varial extension to sign Soroban transactions. Keys never leave your browser.',
  },
  {
    step: '2',
    title: 'Create or inspect a pod',
    detail: 'Deploy a segregated pod for tTBILL, tEUR, or OZ ERC-3643 rwaXAU, or query live on-chain positions without a wallet.',
  },
  {
    step: '3',
    title: 'Verify on Stellar Expert',
    detail: 'Every deposit, pin, repayment, and reconcile returns a Testnet transaction hash you can audit.',
  },
];

const PROTOCOL_SPECS = [
  {
    cap: 'CAP-85 · Protocol 28',
    name: 'ExternalRef custody pods',
    detail: `Each borrower position references one ${manifest.contracts.podV1Bytes.toLocaleString()}B Wasm. Owners can opt out permanently with pin_to_wasm.`,
    metricLabel: 'Create / pin fee',
    metricValue: `${Number(manifest.feesChargedStroops.createPodCap85).toLocaleString()} / ${Number(manifest.feesChargedStroops.pinToWasm).toLocaleString()} str`,
  },
  {
    cap: 'CAP-87 · Protocol 30',
    name: 'ML-DSA-44 fleet upgrades',
    detail: 'Upgrades require a domain-separated post-quantum signature and monotonic nonce, blocking replays.',
    metricLabel: 'Fleet upgrade fee',
    metricValue: `${Number(manifest.feesChargedStroops.upgradePodFleetMlDsa).toLocaleString()} str`,
  },
  {
    cap: 'CAP-84 · Protocol 30',
    name: 'Muxed W... cash routing',
    detail: 'Unrestricted tUSDC repayments settle into one shared pool with per-loan W... attribution.',
    metricLabel: 'repay_via_muxed fee',
    metricValue: `${Number(manifest.feesChargedStroops.repayViaMuxed).toLocaleString()} str`,
  },
];

export function LandingView({ onGoMyPod, onGoLab, onGoSdk }: LandingViewProps) {
  const [copied, setCopied] = useState(false);

  const copyCoordinator = async () => {
    try {
      await navigator.clipboard.writeText(manifest.contracts.coordinator);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="landing-stack">
      <section className="landing-hero" aria-label="Firebreak overview">
        <div className="landing-hero-copy">
          <p className="kicker">Stellar Testnet · Protocol 28 & 30</p>
          <h1 className="hero-title">Segregated custody for regulated Stellar assets.</h1>
          <p className="hero-lead">
            97.8% of $1.16B in classic Stellar RWAs carry clawback flags. Put each borrower in a dedicated Soroban pod so an issuer freeze or clawback stays inside one loan instead of draining the whole lending pool.
          </p>

          <div className="pod-actions">
            <PushButton variant="volt" onClick={onGoMyPod}>
              Launch Pod Desk
            </PushButton>
            <PushButton variant="cream" onClick={onGoLab}>
              Replay Freeze & Clawback
            </PushButton>
          </div>
        </div>

        <aside className="slab-violet landing-proof-slab" aria-label="Live Testnet proof summary">
          <div className="slab-top-row">
            <span className="kicker kicker-on-slab">Pod #{manifest.pods.aliceTBILL.loanId} · v{manifest.pods.aliceTBILL.versionAfterUpgrade}</span>
            <StatusChip status="Active" onSlab />
          </div>

          <div className="pod-balance mono">500.00 tTBILL</div>
          <p className="slab-note">
            Withdrawn intact on Testnet after Pod #{manifest.pods.bobTBILL.loanId} was frozen and clawed back for 400.00 tTBILL.
          </p>

          <div className="proof-split">
            <div className="proof-row">
              <span>Pooled vault control</span>
              <span className="num proof-loss">300.00 tTBILL</span>
            </div>
            <div className="proof-row">
              <span>Firebreak Pod #{manifest.pods.aliceTBILL.loanId}</span>
              <span className="num proof-safe">500.00 tTBILL</span>
            </div>
          </div>

          <div className="receipt-bar">
            <button
              type="button"
              className="copy-inline"
              onClick={copyCoordinator}
              title="Copy Coordinator contract ID"
            >
              <span>{copied ? 'Copied Coordinator' : shortAddr(manifest.contracts.coordinator)}</span>
              <CopyIcon size={13} />
            </button>
            <a
              href={`${EXPLORER_TX}${manifest.txHashes.aliceWithdrawIntact}`}
              target="_blank"
              rel="noreferrer"
              className="link-on-slab"
            >
              Inspect live tx
            </a>
          </div>
        </aside>
      </section>

      <section className="activation-band" aria-label="How to get started">
        <div className="section-head">
          <h2 className="section-title">From first visit to verified pod</h2>
          <p className="section-sub">
            You can inspect live pods immediately or sign transactions with Varial on Testnet.
          </p>
        </div>

        <ol className="path-list">
          {ACTIVATION_STEPS.map((item) => (
            <li key={item.step} className="path-item">
              <span className="step-num">{item.step}</span>
              <div className="path-body">
                <strong>{item.title}</strong>
                <span>{item.detail}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="spec-band" aria-label="Protocol primitives and measured fees">
        <div className="spec-intro">
          <h2 className="section-title">Built on three Stellar upgrades</h2>
          <p className="section-sub">
            Fees below come directly from the deployed Testnet run on soroban-testnet.stellar.org.
          </p>
          <div style={{ marginTop: 18 }}>
            <PushButton variant="cream" size="sm" onClick={onGoSdk}>
              Read SDK Quickstart
            </PushButton>
          </div>
        </div>

        <div className="slab-cream spec-ledger">
          {PROTOCOL_SPECS.map((spec) => (
            <div key={spec.cap} className="spec-row">
              <div className="spec-copy">
                <span className="kicker">{spec.cap}</span>
                <strong className="spec-name">{spec.name}</strong>
                <p className="spec-detail">{spec.detail}</p>
              </div>
              <div className="spec-metric">
                <span className="kicker">{spec.metricLabel}</span>
                <span className="num spec-val">{spec.metricValue}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
