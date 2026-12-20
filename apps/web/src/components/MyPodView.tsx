import React, { useState } from 'react';
import {
  FirebreakClient,
  checkWalletNetworkCompatibility,
  type PositionInfo,
} from 'firebreak-client';
import manifest from '../data/testnet.json';
import { PushButton } from './PushButton';
import { StatusChip } from './StatusChip';

const SCALE = 10_000_000;
const formatUnits = (v: bigint) => (Number(v) / SCALE).toFixed(7);

export function MyPodView() {
  const [loanInput, setLoanInput] = useState('1');
  const [customSac, setCustomSac] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState<PositionInfo | null>(null);
  const [podVer, setPodVer] = useState<number | null>(null);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);

  const client = FirebreakClient.testnet(manifest.contracts.coordinator);

  const loadPosition = async (overrideId?: string) => {
    const id = overrideId ?? loanInput.trim();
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

  const checkMetaMask = () => {
    const res = checkWalletNetworkCompatibility('metamask', 'testnet');
    setWalletNotice(res.reason ?? 'Supported.');
  };

  return (
    <section className="main-area" style={{ padding: 0, gap: 28 }}>
      <div className="hero-intro">
        <span className="eyebrow">Live Borrower Pod Inspector · Stellar Testnet Protocol 30</span>
        <h1 className="hero-title" style={{ fontSize: 'clamp(1.8rem, 4vw, 2.6rem)' }}>
          Inspect any pod live on chain.
        </h1>
        <p className="hero-lead">
          Query live positions directly from the Coordinator contract using the published firebreak-client SDK. Pod addresses and balances are public and auditable on Stellar.
        </p>
      </div>

      <div className="notice-bar">
        <span>
          Primary Testnet signer: Varial (formerly Freighter). MetaMask Stellar is Pubnet-only today (issue connect-stellar#19).
        </span>
        <PushButton variant="cream" size="sm" onClick={checkMetaMask}>
          Check MetaMask Guard
        </PushButton>
      </div>
      {walletNotice && (
        <div className="notice-bar" style={{ borderColor: 'var(--quarantined-fg)', color: 'var(--quarantined-fg)' }}>
          <span>{walletNotice}</span>
        </div>
      )}

      <div className="desk-grid">
        <article className="slab-cream" style={{ display: 'grid', gap: 18 }}>
          <span className="eyebrow">Query Position</span>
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

          <div className="field">
            <label htmlFor="custom-sac" className="eyebrow">Custom Regulated SAC (optional)</label>
            <input
              id="custom-sac"
              className="input"
              value={customSac}
              onChange={(e) => setCustomSac(e.target.value)}
              placeholder={manifest.assets.tTBILL.contractId}
            />
          </div>

          <PushButton variant="volt" disabled={loading} onClick={() => loadPosition()}>
            {loading ? 'Reading RPC...' : 'Read Live Pod State'}
          </PushButton>

          {error && (
            <p style={{ margin: 0, color: 'var(--quarantined-fg)', fontSize: 14 }}>
              {error}
            </p>
          )}
        </article>

        <article className="slab-violet" style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="eyebrow eyebrow-on-slab">
              {pos ? `Pod #${pos.loanId.toString()} · v${podVer ?? '?'}` : 'No pod loaded yet'}
            </span>
            {pos && <StatusChip status={pos.status} onSlab />}
          </div>

          {!pos ? (
            <p style={{ margin: '12px 0 0', color: 'var(--on-slab-muted)' }}>
              Pick Alice #1, Bob #2, or Alice tEUR #3 to fetch live Protocol 30 state straight from soroban-testnet.stellar.org.
            </p>
          ) : (
            <div>
              <div className="row-kv">
                <span>Pod address</span>
                <span className="mono" style={{ fontSize: 12 }}>{pos.pod.slice(0, 10)}...{pos.pod.slice(-6)}</span>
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
