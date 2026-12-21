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
const health = await client.getHealth(4); // Reflector SEP-40 XAU/USD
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
    <section className="view-stack" aria-label="SDK quickstart and deployment">
      <div className="page-head">
        <div>
          <p className="kicker">firebreak-sdk@0.2.0 · firebreak-client@0.2.1 · MIT License</p>
          <h1 className="page-title">Drop Firebreak into any Soroban vault.</h1>
          <p className="page-lead">
            Supports both classic regulated SACs and OpenZeppelin ERC-3643 RWA tokens with live SEP-40 Reflector oracle pricing.
          </p>
        </div>
      </div>

      <div className="desk-grid">
        <article className="slab-cream" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div className="slab-top-row">
            <span className="kicker">Rust · firebreak-sdk</span>
            <PushButton size="sm" variant="volt" onClick={() => copy(RUST_SNIPPET, 'rust')}>
              <CopyIcon />
              {copied === 'rust' ? 'Copied' : 'Copy'}
            </PushButton>
          </div>
          <pre className="code-block"><code>{RUST_SNIPPET}</code></pre>
        </article>

        <article className="slab-cream" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div className="slab-top-row">
            <span className="kicker">TypeScript · firebreak-client</span>
            <PushButton size="sm" variant="volt" onClick={() => copy(TS_SNIPPET, 'ts')}>
              <CopyIcon />
              {copied === 'ts' ? 'Copied' : 'Copy'}
            </PushButton>
          </div>
          <pre className="code-block"><code>{TS_SNIPPET}</code></pre>
        </article>
      </div>

      <article className="slab-cream" style={{ display: 'grid', gap: 14 }}>
        <span className="kicker">Stellar Testnet Protocol 30 deployment</span>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Component</th>
                <th>Contract / Wasm ID</th>
                <th className="num">Rail / Size / Fee</th>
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
                <td>tTBILL SAC (50% / 75% LTV)</td>
                <td className="mono">{manifest.assets.tTBILL.contractId}</td>
                <td className="num">Sac · FixedPar</td>
              </tr>
              <tr>
                <td>tEUR SAC (50% / 75% LTV)</td>
                <td className="mono">{manifest.assets.tEUR.contractId}</td>
                <td className="num">Sac · SEP-40 EUR</td>
              </tr>
              <tr>
                <td>rwaXAU (OZ ERC-3643)</td>
                <td className="mono">{manifest.contracts.ozRwa}</td>
                <td className="num">OzRwa · SEP-40 XAU</td>
              </tr>
              <tr>
                <td>IdentityVerifier (OZ)</td>
                <td className="mono">{manifest.contracts.ozVerifier}</td>
                <td className="num">{manifest.contracts.ozVerifierBytes.toLocaleString()} B</td>
              </tr>
              <tr>
                <td>Reflector Fiat FX Oracle</td>
                <td className="mono">{manifest.contracts.reflectorOracle}</td>
                <td className="num">SEP-40 · 14 dec</td>
              </tr>
              <tr>
                <td>tUSDC SAC (cash pool)</td>
                <td className="mono">{manifest.assets.tUSDC.contractId}</td>
                <td className="num">Unrestricted</td>
              </tr>
              <tr>
                <td>CAP-85 create_pod</td>
                <td className="mono">ExternalRef {manifest.contracts.fleetTag}</td>
                <td className="num">{Number(manifest.feesChargedStroops.createPodCap85).toLocaleString()} str</td>
              </tr>
              <tr>
                <td>CAP-87 upgrade_pod_fleet</td>
                <td className="mono">ML-DSA-44 + monotonic nonce</td>
                <td className="num">{Number(manifest.feesChargedStroops.upgradePodFleetMlDsa).toLocaleString()} str</td>
              </tr>
              <tr>
                <td>CAP-84 repay_via_muxed</td>
                <td className="mono">W... attribution</td>
                <td className="num">{Number(manifest.feesChargedStroops.repayViaMuxed).toLocaleString()} str</td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}
