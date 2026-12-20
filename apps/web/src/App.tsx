import React, { useState } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import manifest from './data/testnet.json';
import { AttackLabView } from './components/AttackLabView';
import { FirebreakMark } from './components/Icons';
import { MyPodView } from './components/MyPodView';
import { PushButton } from './components/PushButton';
import { SdkView } from './components/SdkView';

type TabId = 'lab' | 'pod' | 'sdk';

const TABS: { id: TabId; label: string }[] = [
  { id: 'lab', label: 'Attack Lab' },
  { id: 'pod', label: 'My Pod' },
  { id: 'sdk', label: 'SDK' },
];

export function App() {
  const [tab, setTab] = useState<TabId>('lab');
  const [walletStatus, setWalletStatus] = useState<string>('Connect Varial');

  const handleConnect = () => {
    setWalletStatus('Varial (Testnet)');
    setTab('pod');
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
                        layoutId="nav-underline"
                        className="nav-tab-indicator"
                        initial={false}
                        transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <PushButton variant="violet" size="sm" onClick={handleConnect}>
              {walletStatus}
            </PushButton>
          </div>
        </header>

        <main id="top" className="wrap main-area" style={{ flex: 1 }}>
          {tab === 'lab' && (
            <AttackLabView onGoMyPod={() => setTab('pod')} onGoSdk={() => setTab('sdk')} />
          )}
          {tab === 'pod' && <MyPodView />}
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
