import React, { useEffect, useState } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import manifest from './data/testnet.json';
import { AttackLabView } from './components/AttackLabView';
import { FirebreakMark } from './components/Icons';
import { LandingView } from './components/LandingView';
import { MyPodView } from './components/MyPodView';
import { PushButton } from './components/PushButton';
import { SdkView } from './components/SdkView';
import {
  connectVarialWallet,
  disconnectVarialWallet,
  type WalletSession,
} from './lib/wallet';

type TabId = 'home' | 'lab' | 'pod' | 'sdk';

const NAV_TABS: { id: Exclude<TabId, 'home'>; label: string }[] = [
  { id: 'lab', label: 'Attack Lab' },
  { id: 'pod', label: 'My Pod' },
  { id: 'sdk', label: 'Docs' },
];

const parseHashTab = (): TabId => {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash === 'lab' || hash === 'pod' || hash === 'sdk') {
    return hash;
  }
  if (hash === 'docs') {
    return 'sdk';
  }
  return 'home';
};

const shortAddr = (addr: string) => `${addr.slice(0, 4)}...${addr.slice(-4)}`;

/* On narrow screens the wallet button sits beside the logo with the tabs below.
   The DOM order changes too, so keyboard focus follows what is on screen. */
const STACKED_HEADER = '(max-width: 699px)';

function useStackedHeader() {
  const [stacked, setStacked] = useState(() => window.matchMedia(STACKED_HEADER).matches);
  useEffect(() => {
    const query = window.matchMedia(STACKED_HEADER);
    const onChange = () => setStacked(query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return stacked;
}

export function App() {
  const [tab, setTab] = useState<TabId>(parseHashTab);
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);
  const [wallet, setWallet] = useState<WalletSession | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const stackedHeader = useStackedHeader();

  useEffect(() => {
    const onHashChange = () => setTab(parseHashTab());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = (next: TabId) => {
    setTab(next);
    const targetHash = next === 'home' ? '#/' : `#/${next}`;
    if (window.location.hash !== targetHash) {
      window.history.pushState(null, '', targetHash);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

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
      navigate('pod');
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : String(e));
      navigate('pod');
    } finally {
      setConnecting(false);
    }
  };

  const tabs = (
    <nav key="tabs" className="nav-tabs" aria-label="Primary navigation">
      {NAV_TABS.map((t) => {
        const active = tab === t.id;
        return (
          <button
            key={t.id}
            type="button"
            className="nav-tab"
            aria-current={active ? 'page' : undefined}
            onClick={() => navigate(t.id)}
          >
            <span>{t.label}</span>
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
  );

  const walletButton = (
    <PushButton
      key="wallet"
      variant="violet"
      size="sm"
      disabled={connecting}
      onClick={handleWalletClick}
      title={wallet ? 'Click to disconnect Varial' : 'Connect Varial on Stellar Testnet'}
    >
      {connecting
        ? 'Connecting...'
        : wallet
          ? <span><span className="wallet-prefix">Varial </span>{shortAddr(wallet.address)}</span>
          : 'Connect Varial'}
    </PushButton>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <header className="topbar">
          <div className={`wrap topbar-in${stackedHeader ? ' topbar-stacked' : ''}`}>
            <a
              href="#/"
              className="brand"
              aria-current={tab === 'home' ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                navigate('home');
              }}
            >
              <FirebreakMark size={28} />
              <span>FIREBREAK</span>
            </a>

            {stackedHeader ? [walletButton, tabs] : [tabs, walletButton]}
          </div>
        </header>

        <main id="top" className="wrap main-area" style={{ flex: 1 }}>
          {tab === 'home' && (
            <LandingView
              onGoMyPod={() => navigate('pod')}
              onGoLab={() => navigate('lab')}
              onGoSdk={() => navigate('sdk')}
            />
          )}
          {tab === 'lab' && (
            <AttackLabView
              onGoMyPod={() => navigate('pod')}
              onGoSdk={() => navigate('sdk')}
              onInspectPod={(loanId) => {
                setSelectedLoanId(loanId);
                navigate('pod');
              }}
            />
          )}
          {tab === 'pod' && (
            <MyPodView
              wallet={wallet}
              walletError={walletError}
              connecting={connecting}
              onConnectWallet={handleWalletClick}
              initialLoanId={selectedLoanId}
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
              <button type="button" className="footer-link" onClick={() => navigate('home')}>
                Overview
              </button>
              {NAV_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="footer-link"
                  onClick={() => navigate(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="footer-badge">
              Stellar Testnet · Unaudited contracts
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
