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

const STORY_STEPS = [
  { step: '1', text: 'You and another borrower each lock 500 tTBILL as loan collateral.' },
  { step: '2', text: 'The issuer freezes the other borrower and claws back 400 tTBILL.' },
  { step: '3', text: 'In a shared pool, you get back 300. In your own Firebreak pod, you keep all 500.' },
];

const ACTIVATION_STEPS = [
  {
    step: '1',
    title: 'Watch the clawback replay',
    detail: 'Step through the real Testnet freeze and clawback, pooled vault next to Firebreak pods. No wallet needed.',
  },
  {
    step: '2',
    title: 'Inspect the live pods',
    detail: "Open the frozen borrower's quarantined pod with the 400 clawback on record, and the pod that paid out in full, read straight from Testnet.",
  },
  {
    step: '3',
    title: 'Run your own pod',
    detail: 'Connect Varial on Testnet to create a pod, deposit, borrow, and repay. Every action returns a transaction hash you can audit.',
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
          <p className="kicker">Firebreak · RWA lending on Stellar Testnet</p>
          <h1 className="hero-title">One frozen borrower shouldn't cost everyone else.</h1>
          <p className="hero-lead">
            Regulated Stellar assets can be frozen or clawed back by their issuer. In a shared lending pool, one clawback hits every borrower. Firebreak gives each borrower their own Soroban pod, so the loss stays on one loan.
          </p>

          <ol className="story-list" aria-label="What happens in a clawback">
            {STORY_STEPS.map((item) => (
              <li key={item.step} className="story-item">
                <span className="step-num">{item.step}</span>
                <span>{item.text}</span>
              </li>
            ))}
          </ol>

          <div className="pod-actions">
            <PushButton variant="volt" onClick={onGoLab}>
              Watch the clawback replay
            </PushButton>
            <PushButton variant="cream" onClick={onGoMyPod}>
              Open live pods
            </PushButton>
          </div>
          <p className="hero-footnote">
            97.8% of the $1.16B in RWAs issued as classic Stellar assets have clawback enabled.{' '}
            <a href="https://www.redstone.finance/research/next-phase-rwa-stellar-2026/" target="_blank" rel="noreferrer">
              Source: RedStone, Oct 2026
            </a>
          </p>
        </div>

        <aside className="slab-violet landing-proof-slab" aria-label="Live Testnet proof summary">
          <div className="slab-top-row">
            <span className="kicker kicker-on-slab">Pod #{manifest.pods.aliceTBILL.loanId} · v{manifest.pods.aliceTBILL.versionAfterUpgrade}</span>
            <StatusChip status="Active" onSlab />
          </div>

          <div className="pod-balance mono">500.00 tTBILL</div>
          <p className="slab-note">
            Your pod. Withdrawn intact on Testnet after another borrower's pod (Pod #{manifest.pods.bobTBILL.loanId}) was frozen and clawed back for 400.00 tTBILL.
          </p>

          <div className="proof-split">
            <div className="proof-row">
              <span>Shared pool: you get back</span>
              <span className="num proof-loss">300.00 tTBILL</span>
            </div>
            <div className="proof-row">
              <span>Firebreak pod: you get back</span>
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
          <h2 className="section-title">See it, check it, then run it</h2>
          <p className="section-sub">
            The first two steps need no wallet. Step 3 signs real Testnet transactions with Varial.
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
          <h2 className="section-title">How it's built: three Stellar upgrades</h2>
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
