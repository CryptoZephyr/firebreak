# Firebreak Design System

Status: Locked draft (December 20, 2026) based on owner-approved tuned mockup (`firebreak_retro_tuned_v2`).
Applies to: `apps/web` (Vite + React 19 + TypeScript). Zero Tailwind, zero Radix, zero Lucide overload.

## 1. Core Idea

A physical firebreak stops damage from jumping across a boundary. Firebreak applies the same idea to regulated Stellar collateral: each borrower holds a dedicated, auditable custody pod so one freeze or clawback stays inside its own compartment.

The visual tone pairs **consumer fintech warmth** with **retro-tactile hardware craft**: chunky `2px` ink borders, `0`-blur hard offset shadows that visibly compress on press like physical push-keys, calm reading surfaces, and one unmistakable lime action color.

## 2. Color Tokens (Strict 60 / 30 / 10)

Every color in CSS lives in `apps/web/src/styles/tokens.css`. Components never use raw hex literals.

| Role | Token | Hex | Share | Usage |
| --- | --- | --- | --- | --- |
| Page ground | `--bg-apricot` | `#FFE2BE` | 60% | Main viewport canvas, calm warm background for reading and stepping through flows |
| Structural slab | `--slab-violet` | `#4E07C9` | 30% | Primary custody pod cards, Firebreak comparison slab, Connect Wallet button, hero footer |
| Slab pressed | `--slab-violet-press` | `#3D059E` | - | Active/hover state on violet controls |
| Primary action | `--accent-volt` | `#C8FF3E` | 10% | Strictly reserved for primary CTA push buttons (`Borrow tUSDC`, `Create Pod`, `Run Step`) with `--ink` labels and `2px` `--ink` border. Never used for status badges |
| Action pressed | `--accent-volt-press` | `#B2EA28` | - | Pressed state for volt push buttons |
| Light sheet | `--sheet-cream` | `#FFF8F0` | - | High-readability inset panels (Pooled Vault control, code blocks, form inputs) |
| Ink | `--ink` | `#171124` | - | Body text on light surfaces, `2px` borders, hard `0`-blur offset shadows, volt button labels |
| On-violet text | `--on-slab` | `#FFF8F0` | - | Primary text and outlines inside `--slab-violet` cards and footer |
| On-violet muted | `--on-slab-muted` | `#DCCBFF` | - | Secondary labels inside `--slab-violet` cards |
| Secondary text | `--ink-muted` | `#534A5E` | - | Labels and captions on `--bg-apricot` and `--sheet-cream` |

### Semantic Status Tokens (Never Color Alone)

| State | Light surface fg | On-violet fg | Geometric Shape | Meaning |
| --- | --- | --- | --- | --- |
| `PendingApproval` (`0`) | `#7A4200` | `#FFE380` | Hollow dashed circle | Pod deployed, waiting for issuer authorization (`#5` on early deposit) |
| `Active` (`1`) | `#0B6B46` | `#7BF0B8` | Solid filled circle | Authorized pod in good standing |
| `Quarantined` (`2`) | `#9E1A1A` | `#FF9B9B` | Solid filled diamond | Frozen or clawed back; sticky lock prevents front-running sweep |
| Pooled loss warning | `#9E1A1A` | `#FF9B9B` | Warning triangle | Contagion loss or `Error(Contract, #11)` on Pooled Vault control |

### Contrast Checks (WCAG 2.2)

- `--ink` (`#171124`) on `--bg-apricot` (`#FFE2BE`): >14:1 (AAA)
- `--ink` (`#171124`) on `--accent-volt` (`#C8FF3E`): >15:1 (AAA)
- `--on-slab` (`#FFF8F0`) on `--slab-violet` (`#4E07C9`): >8.2:1 (AAA)
- `#7BF0B8` (`Active`) on `--slab-violet` (`#4E07C9`): >6.4:1 (AA+)
- `#FF9B9B` (`Quarantined`) on `--slab-violet` (`#4E07C9`): >5.2:1 (AA)
- `#9E1A1A` (`Quarantined`) on `--sheet-cream` (`#FFF8F0`): >6.5:1 (AA+)
- `#0B6B46` (`Active`) on `--sheet-cream` (`#FFF8F0`): >6.2:1 (AA+)

## 3. Typography (Unused Across Last 10 Builds)

All fonts are SIL Open Font License and bundled locally via `@fontsource` (zero CDN latency, offline-safe):

- **Display / Wordmark / Hero headings:** `Unbounded` (600, 700, 800) - wide retro-modern character for the `FIREBREAK` wordmark, hero title, and primary balance callouts.
- **Body / UI / Controls:** `Bricolage Grotesque` (400, 500, 600) - warm, readable consumer-fintech grotesk (`16px` base body, `1.55` line height).
- **Addresses / Amounts / Fees / Code:** `Fragment Mono` (400, 500) with `font-variant-numeric: tabular-nums slashed-zero` so every collateral column, stroop fee, and contract ID aligns cleanly.

## 4. Retro-Tactile Stack & Motion

- **Framework:** Vite + React 19 + TypeScript (lean bundle matching `tach` and `bulkhead`).
- **Styling:** Hand-authored `tokens.css` + `retro.css` + CSS Modules. Zero Tailwind, zero Radix UI, zero Lucide icon spam.
- **Icons:** Small inline custom SVGs (`firebreak-mark.svg`, status shapes, copy icon, warning triangle) at one consistent `2px` stroke weight.
- **Reactive buttons:** Powered by `framer-motion` spring physics (`stiffness: 520, damping: 28`):
  - Default raised state: `border: 2px solid var(--ink); box-shadow: 4px 4px 0 var(--ink);`
  - Hover: lifts subtly (`translate(-1px, -1px)`, shadow `5px 5px 0 var(--ink)`)
  - Press (`whileTap`): compresses flush (`translate(3px, 3px)`, shadow `1px 1px 0 var(--ink)`)
  - Tab indicator: shared-layout spring pill underline moving cleanly between `Attack Lab`, `My Pod`, and `SDK`.
  - Respects `prefers-reduced-motion: reduce` (drops translate animation while keeping crisp border/shadow contrast).
- **Spacing & Radii:** `8px` spacing grid; `10px` slab radius, `8px` button and input radius, `4px` status chip radius. Zero `rounded-2xl` / `rounded-3xl`, zero blurred drop shadows, zero `backdrop-filter` glass.

## 5. Layout & Surfaces

### Top Navigation (`#FFE2BE` ground, `2px` bottom rule)

- Left: compact geometric cutline mark (`#4E07C9` + `#C8FF3E`) + `FIREBREAK` wordmark in `Unbounded`.
- Center: three tabs (`Attack Lab`, `My Pod`, `SDK`). Active tab gets a crisp `--slab-violet` underline and small `--ink` indicator chip (never `--accent-volt`, keeping lime reserved strictly for action buttons).
- Right: solid `--slab-violet` `Connect Varial` push button (explicit Varial module config on Testnet; MetaMask clearly shown as Pubnet-only per `MetaMask/connect-stellar#19`).

### Surface 1: Attack Lab (`/`)

- Asset toggle: `tTBILL (50% LTV)` and `tEUR (50% LTV)`.
- Left hero slab (`--slab-violet`): live Protected Pod #1 readout (`500.00 tTBILL`), `Active` chip (`#7BF0B8` dot), plain one-line summary, chunky `--accent-volt` `Borrow tUSDC` CTA, outlined `Repay` button, bottom receipt line `CCVV3I45...AFSB` with copy button.
- Right interactive step bar (`1 Freeze Pod #2` -> `2 Clawback 400` -> `3 Pod #1 Withdraws`):
  - **Pooled Vault (`--sheet-cream`)**: shows the unaffected borrower dropping from `500.00` to `300.00 tTBILL` in oxblood `#9E1A1A` with warning triangle.
  - **Firebreak (`--slab-violet`)**: shows Pod #1 keeping `500.00 tTBILL` intact with `#7BF0B8` dot, plus Pod #2's quarantined row (`#FF9B9B` diamond, `400.00 tTBILL` clawed back, `150.00 tUSDC FirstLossDeficit`).
- Every action links straight to its real Stellar Expert Testnet transaction hash from `deployments/testnet.json`.

### Surface 2: My Pod (`/pod`)

- Connect Varial on Stellar Testnet (explicit notice: MetaMask extension rejects `stellar:testnet`).
- Select `tTBILL`, `tEUR`, or paste a custom regulated SAC address.
- Live status chip (`PendingApproval` `#5` / `Active` / `Quarantined` `#4`) plus pod version (`v1`, `v2`, `Pinned`).
- Reactive action keys: `Create Pod`, `Deposit`, `Borrow tUSDC`, `Repay via W...`, `Pin to Immutable Wasm`, `Withdraw`, `Reconcile`.

### Surface 3: SDK (`/sdk`)

- Copyable 5-call Rust `firebreak-sdk@0.1.0` snippet (crates.io) and `firebreak-client@0.1.0` TypeScript snippet (npm).
- Verified live Testnet Protocol 30 contract table (`Coordinator`, `PooledVault`, `tTBILL`, `tEUR`, `tUSDC`, `pod_v1`/`v2` hashes, measured Horizon `fee_charged` stroops) and `./scripts/demo.sh` repro command.

### Simple Hero Footer (`--slab-violet` full-width band)

- Left: bold `FIREBREAK` wordmark + one-line description (`Segregated RWA custody pods on Stellar`).
- Center: three working links only (`Attack Lab`, `My Pod`, `SDK`).
- Right: bordered hairline badge `Testnet Simulation · Unaudited Prototype · CCVV3I45...AFSB`.
- Zero fake newsletter boxes, zero dead `#` legal links, zero invented APY or audit badges.

## 6. Mandatory Honesty & Accessibility Rules

- Mobile-first: zero horizontal scroll at `360px` width; `48px` minimum touch target on buttons.
- Visible `:focus-visible` outline (`2px solid var(--accent-volt)` on violet, `2px solid var(--slab-violet)` on cream/apricot, `2px` offset).
- Always state `Stellar Testnet Simulation` and `Unaudited Prototype`.
- Never call pods "private" (always "segregated", "dedicated", or "isolated").
- Never display invented APY, fake TVL, mock audit links, or raw `BENJI`/`EURCV` tickers on Testnet.
- Zero em dashes anywhere in UI copy or docs.
