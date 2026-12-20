import React, { useState } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import manifest from './data/testnet.json';
import { AttackLabView } from './components/AttackLabView';
import { FirebreakMark } from './components/Icons';
import { MyPodView } from './components/MyPodView';
import { PushButton } from './components/PushButton';
import { SdkView } from './components/SdkView';
import {
  connectVarialWallet,
  disconnectVarialWallet,
  type WalletSession,
} from './lib/wallet';

type TabId = 'lab' | 'pod' | 'sdk';

const TABS: { id: TabId; label: string }[] = [
  { id: 'lab', label: 'Attack Lab' },
  { id: 'pod', label: 'My Pod' },
  { id: 'sdk', label: 'SDK' },
];

const shortAddr = (addr: string) => `${addr.slice(0, 4)}...${addr.slice(-4)}`;

export function App() {
  const [tab, setTab] = useState<TabId>('lab');
  const [wallet, setWallet] = useState<WalletSession | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);

  const handleWalletClick = async () => {
    if (wallet) {
      await disconnectVarialWallet();
      setWallet(null);
      setWalletError(null);
      return;
    }
    setConnecting(true);
    setWalletError(null);
    try {
      const session = await connectVarialWallet();
      setWallet(session);
      setTab('pod');
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : String(e));
      setTab('pod');
    } finally {
      setConnecting(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <header className="topbar">
          <div className="wrap topbar-in">
            <a
              href="#top"
              className="brand"
              onClick={(e) => {
                e.preventDefault();
                setTab('lab');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <FirebreakMark size={28} />
              <span>FIREBREAK</span>
            </a>

            <nav className="nav-tabs" aria-label="Primary navigation">
              {TABS.map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className="nav-tab"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setTab(t.id)}
                  >
                    <span>{t.label}</span>
                    {active && <span className="nav-tab-chip">Active</span>}
                    {active && (
                      <motion.span
                        className="nav-tab-indicator"
                        initial={{ opacity: 0, scaleX: 0.7 }}
                        animate={{ opacity: 1, scaleX: 1 }}
                        transition={{ duration: 0.16, ease: 'easeOut' }}
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <PushButton
              variant="violet"
              size="sm"
              disabled={connecting}
              onClick={handleWalletClick}
              title={wallet ? 'Click to disconnect Varial' : 'Connect Varial on Stellar Testnet'}
            >
              {connecting
                ? 'Connecting...'
                : wallet
                  ? `Varial ${shortAddr(wallet.address)}`
                  : 'Connect Varial'}
            </PushButton>
          </div>
        </header>

        <main id="top" className="wrap main-area" style={{ flex: 1 }}>
          {tab === 'lab' && (
            <AttackLabView onGoMyPod={() => setTab('pod')} onGoSdk={() => setTab('sdk')} />
          )}
          {tab === 'pod' && (
            <MyPodView
              wallet={wallet}
              walletError={walletError}
              connecting={connecting}
              onConnectWallet={handleWalletClick}
            />
          )}
          {tab === 'sdk' && <SdkView />}
        </main>

        <footer className="hero-footer">
          <div className="wrap footer-in">
            <div className="footer-brand">
              <div className="footer-wordmark">FIREBREAK</div>
              <span style={{ color: 'var(--on-slab-muted)', fontSize: 15 }}>
                Segregated RWA custody pods on Stellar Protocol 28 & 30.
              </span>
            </div>

            <div className="footer-links">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="footer-link"
                  onClick={() => {
                    setTab(t.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="footer-badge">
              Testnet Simulation · Unaudited Prototype
              <br />
              Coordinator: {manifest.contracts.coordinator.slice(0, 8)}...{manifest.contracts.coordinator.slice(-4)}
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
export default App;
