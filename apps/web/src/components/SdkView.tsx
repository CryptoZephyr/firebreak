import React, { useState } from 'react';
import manifest from '../data/testnet.json';
import { CopyIcon } from './Icons';
import { PushButton } from './PushButton';

const RUST_SNIPPET = `use firebreak_sdk::FirebreakClient;

let sdk = FirebreakClient::new(&env, coordinator_id);
let (loan_id, pod) = sdk.ensure_pod(&owner, &regulated_sac);
sdk.deposit_to_pod(&owner, loan_id, amount);
let (delta, status) = sdk.reconcile(loan_id);
sdk.release_from_pod(&owner, loan_id, amount);
let quarantined = sdk.is_quarantined(loan_id);`;

const TS_SNIPPET = `import { FirebreakClient, checkWalletNetworkCompatibility } from 'firebreak-client';

const client = FirebreakClient.testnet('${manifest.contracts.coordinator}');
const pos = await client.getPosition(1);
const repayW = client.repaymentAddress(1);
const mm = checkWalletNetworkCompatibility('metamask', 'testnet');`;

export function SdkView() {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  };

  return (
    <section className="main-area" style={{ padding: 0, gap: 28 }}>
      <div className="hero-intro">
        <span className="eyebrow">Published Packages · MIT License</span>
        <h1 className="hero-title" style={{ fontSize: 'clamp(1.8rem, 4vw, 2.6rem)' }}>
          Drop Firebreak into any Soroban vault.
        </h1>
        <p className="hero-lead">
          Both packages are live on public registries. Integrate regulated SAC isolation in five Rust calls or inspect positions from TypeScript.
        </p>
      </div>

      <div className="desk-grid">
        <article className="slab-cream" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="eyebrow">Rust · firebreak-sdk</span>
            <PushButton size="sm" variant="volt" onClick={() => copy(RUST_SNIPPET, 'rust')}>
              <CopyIcon />
              {copied === 'rust' ? 'Copied' : 'Copy'}
            </PushButton>
          </div>
          <pre className="code-block"><code>{RUST_SNIPPET}</code></pre>
        </article>

        <article className="slab-cream" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="eyebrow">TypeScript · firebreak-client</span>
            <PushButton size="sm" variant="volt" onClick={() => copy(TS_SNIPPET, 'ts')}>
              <CopyIcon />
              {copied === 'ts' ? 'Copied' : 'Copy'}
            </PushButton>
          </div>
          <pre className="code-block"><code>{TS_SNIPPET}</code></pre>
        </article>
      </div>

      <article className="slab-cream" style={{ display: 'grid', gap: 14 }}>
        <span className="eyebrow">Live Testnet Protocol 30 Deployment</span>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Component</th>
                <th>Contract / Wasm ID</th>
                <th className="num">Size / Fee</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Coordinator</td>
                <td className="mono">{manifest.contracts.coordinator}</td>
                <td className="num">{manifest.contracts.coordinatorBytes.toLocaleString()} B</td>
              </tr>
              <tr>
                <td>PooledVault control</td>
                <td className="mono">{manifest.contracts.pooledVault}</td>
                <td className="num">{manifest.contracts.pooledVaultBytes.toLocaleString()} B</td>
              </tr>
              <tr>
                <td>tTBILL SAC (50% LTV)</td>
                <td className="mono">{manifest.assets.tTBILL.contractId}</td>
                <td className="num">Simulated</td>
              </tr>
              <tr>
                <td>tEUR SAC (50% LTV)</td>
                <td className="mono">{manifest.assets.tEUR.contractId}</td>
                <td className="num">Simulated</td>
              </tr>
              <tr>
                <td>tUSDC SAC (cash pool)</td>
                <td className="mono">{manifest.assets.tUSDC.contractId}</td>
                <td className="num">Unrestricted</td>
              </tr>
              <tr>
                <td>CAP-85 create_pod</td>
                <td className="mono">ExternalRef {manifest.contracts.fleetTag}</td>
                <td className="num">{manifest.feesChargedStroops.createPodCap85} str</td>
              </tr>
              <tr>
                <td>CAP-87 upgrade_pod_fleet</td>
                <td className="mono">ML-DSA-44 + monotonic nonce</td>
                <td className="num">{manifest.feesChargedStroops.upgradePodFleetMlDsa} str</td>
              </tr>
              <tr>
                <td>CAP-84 repay_via_muxed</td>
                <td className="mono">W... attribution</td>
                <td className="num">{manifest.feesChargedStroops.repayViaMuxed} str</td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}
