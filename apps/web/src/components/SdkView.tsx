import React, { useState } from 'react';
import { FIREBREAK_ERROR_MESSAGES } from 'firebreak-client';
import manifest from '../data/testnet.json';
import { CopyIcon } from './Icons';
import { PushButton } from './PushButton';

const EXPLORER = 'https://stellar.expert/explorer/testnet';
const REPO = 'https://github.com/CryptoZephyr/firebreak';
const short = (id: string) => `${id.slice(0, 6)}...${id.slice(-6)}`;

const RUST_SNIPPET = `use firebreak_sdk::FirebreakClient;

// Inside your Soroban lending contract
let sdk = FirebreakClient::new(&env, coordinator_id);

// One pod per borrower and asset (CAP-85 ExternalRef)
let (loan_id, pod) = sdk.ensure_pod(&owner, &regulated_sac);
sdk.deposit_to_pod(&owner, loan_id, amount);

// Pick up any freeze, clawback or KYC change on this loan only
let (delta, status) = sdk.reconcile(loan_id);
if sdk.is_quarantined(loan_id) {
    // stop lending against this loan; other borrowers are untouched
}

sdk.release_from_pod(&owner, loan_id, amount);`;

const TS_SNIPPET = `import { FirebreakClient, decodeFirebreakError } from 'firebreak-client';

const client = FirebreakClient.testnet('${manifest.contracts.coordinator}');

// Read state (simulated, no signature needed)
const pos = await client.getPosition(2);      // status, collateral, clawed back, debt
const health = await client.getHealth(2);     // SEP-40 price, max debt, healthy
const repayTo = client.repaymentAddress(2);   // CAP-84 W... address for this loan

// Build an operation, then sign and send it with your wallet
const op = client.buildReconcileOp(2);`;

const APP_STEPS = `1. Open My Pod and connect Varial on Testnet.
2. Fund with Friendbot, add trustlines, mint tTBILL and tUSDC.
3. Create a pod, authorize it, then deposit, borrow, repay, withdraw.
4. Run Reconcile at any time to re-check the issuer's freeze state.`;

type Section = { id: string; label: string };
const SECTIONS: Section[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'quickstart', label: 'Quickstart' },
  { id: 'deployments', label: 'Testnet deployments' },
  { id: 'lifecycle', label: 'Pod lifecycle' },
  { id: 'mechanics', label: 'Stellar mechanics' },
  { id: 'contract-ref', label: 'Coordinator reference' },
  { id: 'client-ref', label: 'TypeScript client' },
  { id: 'errors', label: 'Error codes' },
  { id: 'admin', label: 'Admin powers and limits' },
  { id: 'security', label: 'Security model' },
];

const ERROR_MEANINGS: Record<number, string> = {
  1: 'initialize was called twice.',
  2: 'The Coordinator has no admin yet.',
  3: 'The asset is not registered or is inactive.',
  4: 'The pod is Quarantined after a compliance event.',
  5: 'The pod is still PendingApproval.',
  6: 'No pod exists for that loan ID.',
  7: 'Amount is zero, negative or above the balance.',
  8: 'The borrow or withdraw would exceed the LTV limit.',
  9: 'The tUSDC cash pool cannot cover the borrow.',
  10: 'The W... address does not point at this Coordinator.',
  11: 'The caller is not the owner, admin or a registered liquidator.',
  12: 'sweep_quarantined was called on a pod that is not Quarantined.',
  13: 'LTV settings are out of range.',
  14: 'The fleet upgrade nonce is not the next one.',
  15: 'The SEP-40 price is older than max_age_secs.',
  16: 'The SEP-40 price is zero, negative or missing.',
  17: 'Liquidation was attempted on a healthy position.',
  18: 'A checked calculation overflowed.',
};

const CONTRACT_FNS: [string, string, string][] = [
  ['create_pod(owner, asset)', 'Anyone', 'Deploys a CAP-85 pod for owner and asset. Starts PendingApproval.'],
  ['authorize_pod(loan_id)', 'Admin', 'Moves a pod to Active once the issuer has authorized it.'],
  ['deposit(owner, loan_id, amount)', 'Owner', 'Reconciles first, then moves collateral into the pod.'],
  ['borrow(owner, loan_id, amount)', 'Owner', 'Lends tUSDC up to ltv_bps of the priced collateral.'],
  ['repay_via_muxed(payer, target, amount)', 'Payer', 'Repays the loan encoded in a CAP-84 W... address.'],
  ['withdraw(owner, loan_id, amount)', 'Owner', 'Releases collateral the debt does not need. Fails closed on stale prices.'],
  ['reconcile(loan_id)', 'Anyone', 'Compares the pod with the issuer state and quarantines it on any freeze or clawback.'],
  ['sweep_quarantined(liquidator, loan_id)', 'Liquidator', 'Recovers what is left in a Quarantined pod and books any FirstLossDeficit.'],
  ['liquidate_undercollateralized(liquidator, loan_id)', 'Liquidator', 'Liquidates an Active position past liquidation_ltv_bps after a price drop.'],
  ['upgrade_pod_fleet(hash, nonce, sig)', 'Admin + ML-DSA-44', 'Upgrades every unpinned pod. Needs the next nonce and a valid post-quantum signature.'],
  ['position / health / asset_config', 'Read', 'Position, SEP-40 health and asset settings for any loan.'],
  ['pool_cash_balance / first_loss_deficit / upgrade_nonce', 'Read', 'Pool-wide state.'],
];

const CLIENT_FNS: [string, string][] = [
  ['FirebreakClient.testnet(coordinatorId, rpcUrl?)', 'Client bound to Stellar Testnet RPC.'],
  ['getPosition(loanId)', 'Owner, asset, pod, status, recorded collateral, clawed back, debt.'],
  ['getHealth(loanId)', 'Collateral in USD, max debt, oracle price and timestamp, is_stale, healthy.'],
  ['getAssetConfig(assetId)', 'LTVs, asset kind (Sac or OzRwa) and price source.'],
  ['getPodVersion(podId) / getPodBalance(podId)', 'Wasm version and live token balance of a pod.'],
  ['getPoolCashBalance() / getFirstLossDeficit() / getUpgradeNonce()', 'Pool-wide reads.'],
  ['repaymentAddress(loanId)', 'The CAP-84 W... address that routes a payment to this loan.'],
  ['buildCreatePodOp, buildDepositOp, buildBorrowOp', 'Unsigned operations for your wallet to sign.'],
  ['buildRepayViaMuxedOp, buildWithdrawOp, buildReconcileOp', 'Unsigned operations for your wallet to sign.'],
  ['buildPinToWasmOp(podId, wasmHashHex)', 'Owner opts a pod out of future fleet upgrades.'],
  ['decodeFirebreakError(code)', 'Turns a contract error number into its name.'],
  ['deriveRepaymentAddress / parseRepaymentAddress', 'Build or read W... addresses without a client.'],
];

type CopyProps = { id: string; code: string; copied: string | null; onCopy: (text: string, id: string) => void };

function CopyBlock({ id, code, copied, onCopy }: CopyProps) {
  return (
    <div className="docs-snippet">
      <div className="slab-top-row">
        <span className="kicker">{id}</span>
        <PushButton size="sm" variant="cream" onClick={() => onCopy(code, id)}>
          <CopyIcon />
          {copied === id ? 'Copied' : 'Copy'}
        </PushButton>
      </div>
      <pre className="code-block"><code>{code}</code></pre>
    </div>
  );
}

const ContractLink = ({ id }: { id: string }) => (
  <a className="mono docs-addr" href={`${EXPLORER}/contract/${id}`} target="_blank" rel="noreferrer" title={id}>
    {short(id)}
  </a>
);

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

  // The app uses hash routes (#/sdk), so in-page links scroll instead of changing the hash.
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const c = manifest.contracts;
  const a = manifest.assets;
  const fees = manifest.feesChargedStroops;
  const stroops = (v: string | number) => `${Number(v).toLocaleString()} stroops`;

  return (
    <section className="view-stack" aria-label="Firebreak documentation">
      <div className="page-head">
        <div>
          <p className="kicker">For developers · firebreak-sdk 0.2.0 · firebreak-client 0.2.1 · MIT</p>
          <h1 className="page-title">Documentation</h1>
          <p className="page-lead">
            How to give each borrower their own custody pod, and what the contracts guarantee when an issuer freezes or claws back.
          </p>
        </div>
      </div>

      <div className="docs-layout">
        <aside className="docs-nav" aria-label="Documentation sections">
          <div className="slab-cream docs-side">
            <p className="kicker">Contents</p>
            <ol className="docs-nav-list">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <button type="button" className="docs-nav-link" onClick={() => jump(s.id)}>
                    {s.label}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </aside>

        <div className="docs-main">
          <article id="overview" className="slab-cream docs-section">
            <h2 className="docs-h2">Overview</h2>
            <p>
              Regulated Stellar assets can be frozen or clawed back by their issuer. In a shared lending pool, one clawback hits every
              borrower. Firebreak gives each borrower and asset a dedicated Soroban pod, so an issuer action lands on one loan and the
              rest of the book keeps working.
            </p>
            <ul className="docs-list">
              <li><strong>Coordinator.</strong> One contract that registers assets, creates pods, lends tUSDC and keeps each loan's books.</li>
              <li><strong>Pods.</strong> One small contract per borrower and asset that holds only that borrower's collateral.</li>
              <li><strong>Reconcile.</strong> A permissionless check that compares each pod with the issuer's live state and quarantines it on any change.</li>
            </ul>
          </article>

          <article id="quickstart" className="slab-cream docs-section">
            <h2 className="docs-h2">Quickstart</h2>
            <p>Pick the path that matches what you're building.</p>
            <h3 className="docs-h3">Option A: Rust, inside your Soroban contract</h3>
            <p>Add <code>firebreak-sdk</code> to your contract and route collateral through pods instead of one shared balance.</p>
            <CopyBlock id="rust" code={RUST_SNIPPET} copied={copied} onCopy={copy} />
            <h3 className="docs-h3">Option B: TypeScript, from a frontend or backend</h3>
            <p>
              Run <code>npm install firebreak-client @stellar/stellar-sdk</code>, then read positions and build operations for your wallet to sign.
            </p>
            <CopyBlock id="typescript" code={TS_SNIPPET} copied={copied} onCopy={copy} />
            <h3 className="docs-h3">Option C: No code, on the live Testnet app</h3>
            <CopyBlock id="my-pod" code={APP_STEPS} copied={copied} onCopy={copy} />
          </article>

          <article id="deployments" className="slab-cream docs-section">
            <h2 className="docs-h2">Testnet deployments</h2>
            <p>Stellar Testnet, Protocol {manifest.protocol}. Every contract ID links to Stellar Expert.</p>
            <div className="table-scroll">
              <table className="ledger-table">
                <thead>
                  <tr><th>Contract</th><th>ID</th><th>Notes</th></tr>
                </thead>
                <tbody>
                  <tr><td>Coordinator</td><td><ContractLink id={c.coordinator} /></td><td>{c.coordinatorBytes.toLocaleString()} B Wasm</td></tr>
                  <tr><td>PooledVault (control)</td><td><ContractLink id={c.pooledVault} /></td><td>Shared-pool baseline for the replay</td></tr>
                  <tr><td>tTBILL SAC</td><td><ContractLink id={a.tTBILL.contractId} /></td><td>Regulated · FixedPar · 50% / 75% LTV</td></tr>
                  <tr><td>tEUR SAC</td><td><ContractLink id={a.tEUR.contractId} /></td><td>Regulated · SEP-40 EUR · 50% / 75% LTV</td></tr>
                  <tr><td>rwaXAU (OZ ERC-3643)</td><td><ContractLink id={c.ozRwa} /></td><td>Regulated · SEP-40 XAU · 50% / 75% LTV</td></tr>
                  <tr><td>IdentityVerifier (OZ)</td><td><ContractLink id={c.ozVerifier} /></td><td>KYC registry for rwaXAU</td></tr>
                  <tr>
                    <td>Reflector Fiat FX</td>
                    <td><ContractLink id={c.reflectorOracle} /></td>
                    <td>SEP-40 · {manifest.oracles.reflectorFiatFx.decimals} decimals · {manifest.oracles.reflectorFiatFx.resolutionSecs}s resolution</td>
                  </tr>
                  <tr><td>tUSDC SAC</td><td><ContractLink id={a.tUSDC.contractId} /></td><td>Unrestricted cash pool asset</td></tr>
                  <tr><td>Pod Wasm v1</td><td className="mono" title={c.podV1WasmHash}>{short(c.podV1WasmHash)}</td><td>Pin target · {c.podV1Bytes.toLocaleString()} B</td></tr>
                  <tr><td>Pod Wasm v2</td><td className="mono" title={c.podV2WasmHash}>{short(c.podV2WasmHash)}</td><td>Current fleet · {c.podV2Bytes.toLocaleString()} B</td></tr>
                </tbody>
              </table>
            </div>
            <h3 className="docs-h3">Measured Testnet fees</h3>
            <div className="table-scroll">
              <table className="ledger-table">
                <thead><tr><th>Call</th><th>Protocol 30 feature</th><th className="num">Fee charged</th></tr></thead>
                <tbody>
                  <tr><td className="mono">create_pod</td><td>CAP-85 ExternalRef</td><td className="num">{stroops(fees.createPodCap85)}</td></tr>
                  <tr><td className="mono">upgrade_pod_fleet</td><td>CAP-87 ML-DSA-44</td><td className="num">{stroops(fees.upgradePodFleetMlDsa)}</td></tr>
                  <tr><td className="mono">repay_via_muxed</td><td>CAP-84 W... address</td><td className="num">{stroops(fees.repayViaMuxed)}</td></tr>
                  <tr><td className="mono">reconcile</td><td>Compliance check</td><td className="num">{stroops(fees.reconcile)}</td></tr>
                </tbody>
              </table>
            </div>
          </article>

          <article id="lifecycle" className="slab-cream docs-section">
            <h2 className="docs-h2">Pod lifecycle</h2>
            <ul className="docs-list">
              <li>
                <strong>PendingApproval.</strong> Set by <code>create_pod</code>. Deposits fail with error 5 until the issuer approves the pod
                address. After that, a <code>reconcile</code> (anyone can call it) or the owner's first deposit makes it Active. The admin's
                <code>authorize_pod</code> is a second way, and a pod it activates without issuer approval is quarantined on the next reconcile.
              </li>
              <li><strong>Active.</strong> Deposit, borrow, repay and withdraw work as normal. Every deposit runs a reconcile first.</li>
              <li>
                <strong>Quarantined.</strong> Set by <code>reconcile</code> when the issuer freezes, partially freezes, revokes KYC, claws back or
                force-transfers. Borrowing stops on that loan only, with error 4.
              </li>
              <li>
                <strong>Recovery.</strong> A registered liquidator calls <code>sweep_quarantined</code>. Whatever the remaining collateral can't
                cover is booked to <code>FirstLossDeficit</code> against that loan and never spread to other borrowers.
              </li>
            </ul>
          </article>

          <article id="mechanics" className="slab-cream docs-section">
            <h2 className="docs-h2">Stellar mechanics</h2>
            <dl className="docs-dl">
              <dt>CAP-85 ExternalRef pods and pinning</dt>
              <dd>
                Pods share a fleet tag (<code>{c.fleetTag}</code>), so one admin call can upgrade them all. An owner can call{' '}
                <code>pin_to_wasm</code> on their own pod to keep it on a known Wasm and opt out of future upgrades.
              </dd>
              <dt>CAP-84 W... repayment addresses</dt>
              <dd>
                Each loan has a muxed contract address built from the Coordinator ID and the loan ID. <code>repay_via_muxed</code> reads the
                loan from the address itself, so a payer can't credit the wrong loan by mistake.
              </dd>
              <dt>CAP-87 ML-DSA-44 fleet upgrades</dt>
              <dd>
                <code>upgrade_pod_fleet</code> needs the admin, the next nonce and an ML-DSA-44 signature with the context{' '}
                <code>FIREBREAK_FLEET_UPGRADE_V1</code>. A stolen admin key alone can't push new pod code, and a replayed signature fails with
                error 14.
              </dd>
              <dt>SEP-40 pricing with Reflector</dt>
              <dd>
                tEUR and rwaXAU are priced from Reflector. A price older than <code>max_age_secs</code> marks health as stale, and borrowing or
                withdrawing against open debt fails closed with error 15.
              </dd>
              <dt>Classic SAC and OpenZeppelin ERC-3643 assets</dt>
              <dd>
                Both are supported. Reconcile reads the SAC's authorization and balance, and for OZ RWA tokens also the frozen state, frozen
                amount and identity verifier, so freezes, partial freezes, KYC revocations, clawbacks and <code>forced_transfer</code> are all
                caught.
              </dd>
            </dl>
          </article>

          <article id="contract-ref" className="slab-cream docs-section">
            <h2 className="docs-h2">Coordinator reference</h2>
            <div className="table-scroll">
              <table className="ledger-table">
                <thead><tr><th>Function</th><th>Who signs</th><th>What it does</th></tr></thead>
                <tbody>
                  {CONTRACT_FNS.map(([fn, who, what]) => (
                    <tr key={fn}><td className="mono">{fn}</td><td>{who}</td><td>{what}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <article id="client-ref" className="slab-cream docs-section">
            <h2 className="docs-h2">TypeScript client</h2>
            <p>Package <code>firebreak-client</code>. Reads are simulated against Soroban RPC, and writes come back as unsigned operations.</p>
            <div className="table-scroll">
              <table className="ledger-table">
                <thead><tr><th>Method</th><th>Returns or does</th></tr></thead>
                <tbody>
                  {CLIENT_FNS.map(([fn, what]) => (
                    <tr key={fn}><td className="mono">{fn}</td><td>{what}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <article id="errors" className="slab-cream docs-section">
            <h2 className="docs-h2">Error codes</h2>
            <p>Contract errors arrive as <code>Error(Contract, #n)</code>. Decode them with <code>decodeFirebreakError(n)</code>.</p>
            <div className="table-scroll">
              <table className="ledger-table">
                <thead><tr><th className="num">#</th><th>Name</th><th>Meaning</th></tr></thead>
                <tbody>
                  {Object.entries(FIREBREAK_ERROR_MESSAGES).map(([code, name]) => (
                    <tr key={code}>
                      <td className="num mono">{code}</td>
                      <td className="mono">{name}</td>
                      <td>{ERROR_MEANINGS[Number(code)]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <article id="admin" className="slab-cream docs-section">
            <h2 className="docs-h2">Admin powers and limits</h2>
            <ul className="docs-list">
              <li><strong>Can.</strong> Register assets and liquidators, mark pending pods Active with <code>authorize_pod</code>, and upgrade unpinned pods with an ML-DSA-44 signature and the next nonce.</li>
              <li><strong>Can't.</strong> Move collateral out of a pod directly. Only the Coordinator's deposit, withdraw, sweep and liquidate paths can, and a direct call to a pod's release is rejected.</li>
              <li><strong>Doesn't decide who gets in.</strong> The issuer does. Once the issuer approves a pod address, anyone can make that pod Active with <code>reconcile</code>.</li>
              <li><strong>Can't.</strong> Upgrade a pod its owner has pinned. Nobody can pin someone else's pod.</li>
              <li><strong>Can.</strong> Change a live asset's limits and price source by calling <code>register_asset</code> again. That could make a pod with debt liquidatable, so borrowers trust the admin on this.</li>
              <li><strong>Quarantine is final.</strong> If the issuer lifts a freeze later, the pod stays Quarantined and can only be swept.</li>
              <li><strong>Liquidation is simplified.</strong> A registered liquidator receives the pod's whole balance. Anything above the debt isn't returned to the borrower, and the liquidator doesn't pay the debt into the cash pool.</li>
              <li><strong>Scale.</strong> 10,000 loans need 10,000 pods. They share one program, but each needs issuer approval and has a small storage cost that isn't renewed automatically yet.</li>
              <li><strong>Note.</strong> <code>create_pod</code> doesn't require the owner's signature, so anyone can open an empty pod in someone else's name. It holds nothing until that owner deposits.</li>
            </ul>
          </article>

          <article id="security" className="slab-cream docs-section">
            <h2 className="docs-h2">Security model</h2>
            <ul className="docs-list">
              <li><strong>Isolation.</strong> Each pod is its own contract address, so an issuer freeze or clawback can only reach that one balance.</li>
              <li><strong>Fail closed.</strong> Stale or invalid oracle prices block borrowing and withdrawing against open debt.</li>
              <li><strong>Permissionless reconcile.</strong> Anyone can trigger the compliance check, so a frozen pod can't stay Active by being ignored.</li>
              <li><strong>Tests.</strong> 9 Rust tests, including 64 deterministic isolation scenarios and adversarial access refusals, plus 5 client tests.</li>
              <li><strong>Status.</strong> Testnet only. The contracts are unaudited.</li>
            </ul>
          </article>
        </div>

        <aside className="docs-toc" aria-label="Quick links">
          <div className="slab-cream docs-side">
            <p className="kicker">Quick links</p>
            <ul className="docs-nav-list">
              <li><a href="#/lab">Attack Lab replay</a></li>
              <li><a href="#/pod">My Pod (live Testnet)</a></li>
              <li><a href={`${EXPLORER}/contract/${c.coordinator}`} target="_blank" rel="noreferrer">Coordinator on Stellar Expert</a></li>
              <li><a href={REPO} target="_blank" rel="noreferrer">Source on GitHub</a></li>
              <li><a href="https://www.npmjs.com/package/firebreak-client" target="_blank" rel="noreferrer">firebreak-client on npm</a></li>
            </ul>
          </div>
        </aside>
      </div>
    </section>
  );
}
