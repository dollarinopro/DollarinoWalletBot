import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Shield } from 'lucide-react';
import type {
  AiCompoundRiskProfile,
  AiGuardianReport,
  BotEvent,
  CopyPosition,
  CopyRule,
  DexMemeToken,
  WalletExecutionMode,
  SimulationConfig,
  SmartTrader,
  SuspiciousTraderRecord,
  VaultId,
  WalletGuardrails,
  WalletSessionState,
} from '@dollarino/core';
import type { Lang } from './i18n';
import { t } from './i18n';
import { ApiError, api, getStoredWalletAddress, isDemoWalletAddress, setAuthToken, setStoredWalletAddress } from './lib/api';
import { platformApi, type AuthUserProfile } from './lib/platformApi';
import { sendSiteNotification } from './lib/notifications';
import { mapChainIdHexToChain, subscribeEvmWalletEvents } from './lib/web3';
import {
  isRealPersonalWallet,
  loadPersonalWallets,
  removePersonalWallet,
  savePersonalWallets,
  upsertPersonalWallet,
  type SavedPersonalWallet,
} from './lib/walletBook';
import { AppShell, type NavTab } from './components/AppShell';
import { CommandPalette } from './components/CommandPalette';
import { CurrencyCalculatorModal } from './components/CurrencyCalculatorModal';
import type { LiveTickerItem } from './components/LiveTickerBar';
import { TomanProvider } from './components/TomanContext';
import { WalletConnectModal } from './components/WalletConnectModal';
import { KillSwitchModal } from './components/KillSwitchModal';
import { StrategyDrawer } from './components/StrategyDrawer';
import { QuickScalpModal } from './components/QuickScalpModal';
import { EditPositionTpSlModal } from './components/EditPositionTpSlModal';
import { SmartBundleModal } from './components/SmartBundleModal';
import { LiveChartModal, type LiveChartToken } from './components/LiveChartModal';
import { AlertsDrawer, type PriceAlertRule } from './components/AlertsDrawer';
import { ToastHost, type ToastItem } from './components/ToastHost';
import { FloatingAiOrb } from './components/FloatingAiOrb';
import { AiAnalyzeModal, type AiAnalyzeRequest } from './components/AiAnalyzeModal';
import { ProfitCardVerifyModal } from './components/ProfitCardVerifyModal';
import { VaultTransferModal, type VaultModalMode } from './components/VaultTransferModal';
import { SubscriptionModal } from './components/SubscriptionModal';
import { AccountSecurityCard } from './components/AccountSecurityCard';
import { BotConsentAndEngineModal, type SelectedBotEngines } from './components/BotConsentAndEngineModal';
import { WalletHomePage } from './pages/WalletHomePage';
import { TradersPage } from './pages/TradersPage';
import { MemeRadarPage } from './pages/MemeRadarPage';
import type { SettingsSectionId } from './pages/SettingsPage';

const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage').then((m) => ({ default: m.AuthPage }))
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((m) => ({ default: m.AdminPage }))
);

const TraderDetailPage = lazy(() =>
  import('./pages/TraderDetailPage').then((m) => ({ default: m.TraderDetailPage }))
);
const SecurityShieldPage = lazy(() =>
  import('./pages/SecurityShieldPage').then((m) => ({ default: m.SecurityShieldPage }))
);
const AiCoworkerPage = lazy(() =>
  import('./pages/AiCoworkerPage').then((m) => ({ default: m.AiCoworkerPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const PublicVerifyPage = lazy(() =>
  import('./pages/PublicVerifyPage').then((m) => ({ default: m.PublicVerifyPage }))
);
const QuantTerminalPage = lazy(() =>
  import('./pages/QuantTerminalPage').then((m) => ({ default: m.QuantTerminalPage }))
);
const CompoundPlanPage = lazy(() =>
  import('./pages/CompoundPlanPage').then((m) => ({ default: m.CompoundPlanPage }))
);

const BASE_TICKER_ITEMS: LiveTickerItem[] = [
  { symbol: 'BTC', price: 96420, changePct24h: 2.4 },
  { symbol: 'ETH', price: 3142, changePct24h: 1.9 },
  { symbol: 'SOL', price: 186.4, changePct24h: 4.8, chain: 'solana' },
  { symbol: 'BNB', price: 624.2, changePct24h: 2.3, chain: 'bsc' },
  { symbol: 'PEPE', price: 0.0000184, changePct24h: 11.2, chain: 'ethereum' },
  { symbol: 'TON', price: 5.42, changePct24h: 3.1 },
];

const ALERTS_STORAGE_KEY = 'dollarino_price_alerts_v1';

function playSoftChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
  } catch {
    // ignore audio autoplay block
  }
}

export interface WalletBotWorkspaceProps {
  embedded?: boolean;
  forcedLang?: Lang;
  forcedDark?: boolean;
  initialTab?: NavTab;
  externalWalletAddress?: string | null;
}

export default function App({
  embedded = false,
  forcedLang,
  forcedDark,
  initialTab,
  externalWalletAddress,
}: WalletBotWorkspaceProps = {}) {
  const [tab, setTab] = useState<NavTab>(() => {
    if (initialTab) return initialTab;
    try {
      const fromUrl = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
      const candidate = fromUrl || localStorage.getItem('dollarino_active_tab_v1');
      if (
        candidate === 'wallet' ||
        candidate === 'quant' ||
        candidate === 'traders' ||
        candidate === 'compound' ||
        candidate === 'radar' ||
        candidate === 'shield' ||
        candidate === 'ai' ||
        candidate === 'vault'
      ) {
        return candidate;
      }
    } catch {
      // ignore
    }
    return 'wallet';
  });
  const [selectedTrader, setSelectedTrader] = useState<SmartTrader | null>(null);

  useEffect(() => {
    if (initialTab) {
      setSelectedTrader(null);
      setTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (externalWalletAddress && externalWalletAddress.trim()) {
      setStoredWalletAddress(externalWalletAddress.trim());
    }
  }, [externalWalletAddress]);

  useEffect(() => {
    try {
      localStorage.setItem('dollarino_active_tab_v1', tab);
    } catch {
      // ignore
    }
  }, [tab]);

  const [lang, setLang] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem('dollarino_copy_lang');
      if (saved === 'en' || saved === 'fa') return saved;
      const tgLang = (window as any)?.Telegram?.WebApp?.initDataUnsafe?.user?.language_code;
      const browserLangs = [
        tgLang,
        ...(Array.isArray(navigator.languages) ? navigator.languages : []),
        navigator.language,
      ]
        .filter(Boolean)
        .map((x) => String(x).toLowerCase());
      if (browserLangs.some((code) => code.startsWith('fa') || code.startsWith('prs'))) {
        return 'fa';
      }
      if (browserLangs.length > 0) return 'en';
    } catch {
      // ignore
    }
    return 'fa';
  });
  const [theme, setTheme] = useState<'cosmic' | 'paper'>(() => {
    try {
      return localStorage.getItem('dollarino_copy_theme') === 'paper' ? 'paper' : 'cosmic';
    } catch {
      return 'cosmic';
    }
  });

  const [personalWallets, setPersonalWallets] = useState<SavedPersonalWallet[]>(() => loadPersonalWallets());
  const [vaultModal, setVaultModal] = useState<{ open: boolean; mode: VaultModalMode; vault: VaultId }>({
    open: false,
    mode: 'deposit',
    vault: 'copy',
  });
  const [alerts, setAlerts] = useState<PriceAlertRule[]>(() => {
    try {
      const raw = localStorage.getItem(ALERTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PriceAlertRule[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [
      {
        id: 'al-default-sol',
        symbol: 'SOL',
        condition: 'above',
        targetPriceUsd: 205,
        triggered: false,
        createdAt: new Date().toISOString(),
      },
    ];
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dollarino_sound_v1') !== 'off';
    } catch {
      return true;
    }
  });
  const [hideBalances, setHideBalances] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dollarino_privacy_balances_v1') === 'on';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('dollarino_sound_v1', soundEnabled ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [soundEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem('dollarino_privacy_balances_v1', hideBalances ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [hideBalances]);

  const [session, setSession] = useState<WalletSessionState | null>(null);
  const [authUser, setAuthUser] = useState<AuthUserProfile | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [screenView, setScreenView] = useState<'landing' | 'app' | 'auth' | 'admin'>(embedded ? 'app' : 'landing');
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>('login');
  const [subModalOpen, setSubModalOpen] = useState(false);
  const pendingAdminAfterAuthRef = useRef(false);

  const openAuthScreen = useCallback(
    (mode: 'login' | 'register' = 'login', reason?: string | null, returnToAdmin = false) => {
      pendingAdminAfterAuthRef.current = returnToAdmin;
      setAuthInitialMode(mode);
      setAuthReason(reason ?? null);
      setScreenView('auth');
    },
    []
  );

  const enterAppScreen = useCallback(() => {
    if (!authUser) {
      openAuthScreen(
        'register',
        lang === 'fa'
          ? 'برای دسترسی به حالت دموی رایگان و ترید، ابتدا وارد حساب خود شوید یا در چند ثانیه ثبت‌نام کنید.'
          : 'Please sign in or register in seconds to access the Free Demo & trading terminal.'
      );
      return;
    }
    try {
      localStorage.setItem('dollarino_entered_app_v1', '1');
    } catch {
      // ignore
    }
    setScreenView('app');
  }, [authUser, lang, openAuthScreen]);

  const syncServerLinkedWallets = useCallback((user: AuthUserProfile | null) => {
    if (!user) return;
    const candidates = [
      user.primaryWallet,
      user.linkedEvmWallet,
      user.linkedSolanaWallet,
      user.linkedTronWallet,
    ].filter((w): w is string => Boolean(w && !isDemoWalletAddress(w)));
    if (candidates.length === 0) return;

    const unique = Array.from(new Set(candidates.map((w) => w.trim())));
    setPersonalWallets((prev) => {
      let next = prev;
      for (const addr of unique) {
        const already = next.some((p) => p.address.toLowerCase() === addr.toLowerCase());
        if (!already) {
          const isEvm = /^0x[a-fA-F0-9]{40}$/.test(addr);
          const isTron = /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr);
          next = upsertPersonalWallet(next, {
            label: isEvm ? 'حساب EVM همگام‌سازی‌شده' : isTron ? 'حساب TRON همگام‌سازی‌شده' : 'حساب Solana همگام‌سازی‌شده',
            address: addr,
            chain: isEvm ? 'bsc' : isTron ? 'tron' : 'solana',
            provider: isEvm ? 'trust_wallet' : isTron ? 'tron_injected' : 'solana_injected',
            customBalanceUsd: 0,
            isRealConnected: true,
            ownershipStatus: 'verified_owner',
          });
        }
      }
      return next;
    });

    const currentStored = getStoredWalletAddress();
    const targetPrimary = unique[0];
    if (targetPrimary && (isDemoWalletAddress(currentStored) || !currentStored)) {
      const isEvm = /^0x[a-fA-F0-9]{40}$/.test(targetPrimary);
      const isTron = /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(targetPrimary);
      setStoredWalletAddress(targetPrimary);
      void api
        .connectWallet({
          walletAddress: targetPrimary,
          provider: isEvm ? 'trust_wallet' : isTron ? 'tron_injected' : 'solana_injected',
        })
        .catch(() => undefined);
    }
  }, []);

  const refreshAuthUser = useCallback(async () => {
    try {
      try {
        const tg = (window as any)?.Telegram?.WebApp;
        if (tg) {
          tg.ready?.();
          tg.expand?.();
        }
        const params = new URLSearchParams(window.location.search);
        const urlToken = params.get('authToken');
        if (urlToken) {
          setAuthToken(urlToken);
          params.delete('authToken');
          const nextQs = params.toString();
          window.history.replaceState({}, '', `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}`);
        }
      } catch {
        // ignore
      }
      let res = await platformApi.getMe();
      let u = res.authenticated ? res.user : null;

      // Auto-authenticate inside Telegram Mini App when initData is supplied
      if (!u) {
        const tgInitData = (window as any)?.Telegram?.WebApp?.initData;
        if (typeof tgInitData === 'string' && tgInitData.length > 10) {
          try {
            const tgRes = await platformApi.telegramWebAppAuth(tgInitData);
            if (tgRes.user) {
              u = tgRes.user;
              localStorage.setItem('dollarino_entered_app_v1', '1');
            }
          } catch {
            // fall back to landing / auth page
          }
        }
      }

      setAuthUser(u);
      if (u) {
        syncServerLinkedWallets(u);
      }
      if (u && localStorage.getItem('dollarino_entered_app_v1') === '1') {
        setScreenView((prev) => (prev === 'landing' ? 'app' : prev));
      }
      if (!u) {
        setScreenView((prev) => (prev === 'app' || prev === 'admin' ? 'landing' : prev));
      }
    } catch {
      setAuthUser(null);
      setScreenView((prev) => (prev === 'app' || prev === 'admin' ? 'landing' : prev));
    } finally {
      setAuthLoaded(true);
    }
  }, [syncServerLinkedWallets]);

  useEffect(() => {
    if (embedded) {
      setAuthLoaded(true);
      setScreenView('app');
      return;
    }
    void refreshAuthUser();
  }, [embedded, refreshAuthUser]);

  useEffect(() => {
    if (forcedLang) setLang(forcedLang);
  }, [forcedLang]);

  useEffect(() => {
    if (typeof forcedDark === 'boolean') setTheme(forcedDark ? 'cosmic' : 'paper');
  }, [forcedDark]);

  // Strict Auth Guard: Demo & App are never accessible without signing in
  useEffect(() => {
    if (!embedded && authLoaded && !authUser && (screenView === 'app' || screenView === 'admin')) {
      setScreenView('landing');
    }
  }, [embedded, authLoaded, authUser, screenView]);
  const [rules, setRules] = useState<CopyRule[]>([]);
  const [positions, setPositions] = useState<CopyPosition[]>([]);
  const [guardianReports, setGuardianReports] = useState<AiGuardianReport[]>([]);
  const [suspiciousTraders, setSuspiciousTraders] = useState<SuspiciousTraderRecord[]>([]);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('root');
  const [aiAnalyzeReq, setAiAnalyzeReq] = useState<AiAnalyzeRequest | null>(null);
  const [events, setEvents] = useState<BotEvent[]>([]);
  const [tradersCache, setTradersCache] = useState<SmartTrader[]>([]);
  const [tickerItems, setTickerItems] = useState<LiveTickerItem[]>(BASE_TICKER_ITEMS);
  const [tickLoading, setTickLoading] = useState(false);

  const [connectOpen, setConnectOpen] = useState(false);
  const [connectModalTab, setConnectModalTab] = useState<'list' | 'add' | 'assets' | 'swap'>('list');
  const [pendingLiveSwitch, setPendingLiveSwitch] = useState(false);
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyCode, setVerifyCode] = useState('');
  const [publicVerifyOpen, setPublicVerifyOpen] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('verify');
    } catch {
      return false;
    }
  });
  const [publicVerifyCode, setPublicVerifyCode] = useState<string>(() => {
    try {
      return typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('verify')?.trim() || ''
        : '';
    } catch {
      return '';
    }
  });
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [killModalOpen, setKillModalOpen] = useState(false);
  const [killBusy, setKillBusy] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [bundleOpen, setBundleOpen] = useState(false);
  const [bundleTraders, setBundleTraders] = useState<SmartTrader[]>([]);
  const [botConsentOpen, setBotConsentOpen] = useState(false);
  const [botConsentBusy, setBotConsentBusy] = useState(false);
  const [aiCouncilEngineInfo, setAiCouncilEngineInfo] = useState<{ label: string; isReal: boolean }>({
    label: 'موتور دوگانه داخلی کوانت + تکنیکال دلارینو',
    isReal: false,
  });
  const [editingPos, setEditingPos] = useState<CopyPosition | null>(null);
  const [chartTarget, setChartTarget] = useState<{
    token: LiveChartToken;
    rawRadarToken?: DexMemeToken;
  } | null>(null);
  const [strategyTarget, setStrategyTarget] = useState<{
    trader: SmartTrader;
    existingRule?: CopyRule | null;
    simPrefill?: SimulationConfig | null;
  } | null>(null);
  const [scalpToken, setScalpToken] = useState<DexMemeToken | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const d = document.documentElement;
    d.setAttribute('data-theme', theme);
    d.classList.toggle('theme-light', theme === 'paper');
    d.classList.toggle('dark', theme === 'cosmic');
    d.lang = lang;
    d.dir = lang === 'en' ? 'ltr' : 'rtl';
  }, [theme, lang]);

  useEffect(() => {
    try {
      localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(alerts));
    } catch {
      // ignore
    }
  }, [alerts]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const notify = useCallback(
    (msg: string, level: 'success' | 'warn' | 'danger' | 'info' = 'info') => {
      pushToast({
        type: level === 'danger' ? 'error' : level,
        title: msg,
      });
    },
    [pushToast]
  );

  const stateReqSeqRef = useRef(0);
  const mutationLockUntilRef = useRef(0);
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const initialEventsHydratedRef = useRef(false);

  const applyOptimisticSessionPatch = useCallback(
    (nextOrPatch: WalletSessionState | Partial<WalletSessionState>) => {
      stateReqSeqRef.current += 1;
      mutationLockUntilRef.current = Date.now() + 3500;
      setSession((prev) => {
        if (!prev) return 'walletAddress' in nextOrPatch ? (nextOrPatch as WalletSessionState) : prev;
        return { ...prev, ...nextOrPatch };
      });
    },
    []
  );

  const refreshGuardianData = useCallback(async () => {
    try {
      const gRes = await api.getAiGuardianReports();
      setGuardianReports(gRes.reports || []);
      setSuspiciousTraders(gRes.suspicious || []);
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshWalletState = useCallback(
    async (force = false) => {
      if (!force && Date.now() < mutationLockUntilRef.current) return;
      const seq = ++stateReqSeqRef.current;
      try {
        const data = await api.getWalletState();
        if (seq !== stateReqSeqRef.current) return; // Discard stale in-flight poll
        setSession(data.session);
        setRules(data.rules);
        setPositions(data.positions);
        setEvents(data.events);

        // Dispatch real Site / Browser Web Notifications for brand-new critical or trade events
        if (!initialEventsHydratedRef.current) {
          for (const ev of data.events) seenEventIdsRef.current.add(ev.id);
          initialEventsHydratedRef.current = true;
        } else {
          for (const ev of data.events.slice(0, 6)) {
            if (!seenEventIdsRef.current.has(ev.id)) {
              seenEventIdsRef.current.add(ev.id);
              if (ev.level === 'danger' || ev.level === 'warn' || ev.level === 'success') {
                void sendSiteNotification({
                  title: ev.title,
                  body: ev.detail,
                  level: ev.level,
                  tag: `dollarino-ev-${ev.id}`,
                });
              }
            }
          }
        }
        void refreshGuardianData();
      } catch {
        // silent retry on next poll
      }
    },
    [refreshGuardianData]
  );

  const handleSetDemoBalance = useCallback(
    async (mainWalletBalanceUsd: number) => {
      try {
        mutationLockUntilRef.current = Date.now() + 3500;
        const res = await api.setDemoBalance({ mainWalletBalanceUsd });
        if (res.session) applyOptimisticSessionPatch(res.session);
        await refreshWalletState(true);
        pushToast({
          type: 'success',
          title: t(
            lang,
            `موجودی کیف‌پول دمو روی $${mainWalletBalanceUsd.toLocaleString('en-US')} تنظیم شد ✓`,
            `Demo Wallet balance set to $${mainWalletBalanceUsd.toLocaleString('en-US')} ✓`
          ),
        });
      } catch (e) {
        pushToast({ type: 'error', title: e instanceof Error ? e.message : 'Failed to update demo balance' });
      }
    },
    [applyOptimisticSessionPatch, lang, pushToast, refreshWalletState]
  );

  const handleToggleCompoundTarget = useCallback(
    async (target: 'copy' | 'radar', enabled: boolean) => {
      try {
        mutationLockUntilRef.current = Date.now() + 3500;
        const res = await api.updateCompoundStrategy(
          target === 'copy' ? { enabledOnCopyTrade: enabled } : { enabledOnDexRadar: enabled }
        );
        if (res.session) applyOptimisticSessionPatch(res.session);
        await refreshWalletState(true);
        pushToast({
          type: enabled ? 'success' : 'info',
          title: enabled
            ? target === 'copy'
              ? t(lang, 'سود مرکب روی کپی‌ترید فعال شد ✓', 'Compound Strategy enabled on Copy-Trade ✓')
              : t(lang, 'سود مرکب روی رادار دکس فعال شد ✓', 'Compound Strategy enabled on DEX Radar ✓')
            : target === 'copy'
              ? t(lang, 'سود مرکب روی کپی‌ترید خاموش شد', 'Compound Strategy disabled on Copy-Trade')
              : t(lang, 'سود مرکب روی رادار دکس خاموش شد', 'Compound Strategy disabled on DEX Radar'),
        });
      } catch (e) {
        pushToast({ type: 'error', title: e instanceof Error ? e.message : 'Compound toggle failed' });
      }
    },
    [lang, pushToast, refreshWalletState]
  );

  const openSettingsSection = useCallback((sec: SettingsSectionId) => {
    setSelectedTrader(null);
    setSettingsSection(sec);
    setTab('vault');
  }, []);

  const handleRunGuardianNow = useCallback(async () => {
    try {
      const res = await api.runAiGuardianNow();
      setGuardianReports(res.reports || []);
      setSuspiciousTraders(res.suspicious || []);
      if (res.session) setSession(res.session);
      await refreshWalletState();
      pushToast({
        type: res.quarantinedNow.length > 0 ? 'warn' : 'success',
        title:
          res.quarantinedNow.length > 0
            ? t(
                lang,
                `نگهبان AI: ${res.quarantinedNow.length} تریدر مشکوک متوقف و قرنطینه شد.`,
                `AI Guardian quarantined ${res.quarantinedNow.length} suspicious trader(s).`
              )
            : res.breakevenProtectedCount > 0
              ? t(
                  lang,
                  `نگهبان AI: ${res.breakevenProtectedCount} پوزیشن سودده بیمه سر‌به‌سر شد.`,
                  `AI Guardian locked ${res.breakevenProtectedCount} position(s) at Breakeven.`
                )
              : t(lang, 'گزارش نگهبان ۲۴/۷: تمام ربات‌ها و پوزیشن‌ها سالم‌اند.', '24/7 AI Audit: Portfolio Healthy.'),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'Guardian scan failed' });
    }
  }, [lang, pushToast, refreshWalletState]);

  const handleToggleSleepSafe = useCallback(
    async (enabled: boolean) => {
      try {
        const res = await api.setSleepSafeMode(enabled);
        if (res.session) setSession(res.session);
        if (res.reports) setGuardianReports(res.reports);
        await refreshWalletState();
        pushToast({
          type: 'success',
          title: enabled
            ? t(lang, 'حالت خواب آسوده ۲۴/۷ فعال شد (قفل سود ۲۵٪ + نگهبان AI روشن)', '24/7 Sleep Safe Activated!')
            : t(lang, 'حالت خواب آسوده خاموش شد', 'Sleep Safe Mode disabled'),
        });
      } catch (e) {
        pushToast({ type: 'error', title: e instanceof Error ? e.message : 'Sleep Safe update failed' });
      }
    },
    [lang, pushToast, refreshWalletState]
  );

  const handleFlagSuspiciousTrader = useCallback(
    async (trader: SmartTrader) => {
      try {
        const res = await api.flagSuspiciousTrader({ traderId: trader.id });
        setSuspiciousTraders(res.items || []);
        await refreshWalletState();
        setSelectedTrader(null);
        pushToast({
          type: 'warn',
          title: t(lang, `«${trader.name}» متوقف و به لیست مشکوک‌ها منتقل شد.`, `"${trader.name}" moved to Suspicious Watchlist.`),
        });
      } catch (e) {
        pushToast({ type: 'error', title: e instanceof Error ? e.message : 'Flag failed' });
      }
    },
    [lang, pushToast, refreshWalletState]
  );

  // Visibility-aware polling (pauses in background tabs to eliminate mobile CPU/battery lag)
  useEffect(() => {
    void refreshWalletState();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshWalletState();
    }, 25_000);
    const onVis = () => {
      if (!document.hidden) void refreshWalletState();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refreshWalletState]);

  // Hydrate Live Ticker with real DexScreener hot tokens + Top Traders
  useEffect(() => {
    void api
      .getRadarTokens({ tab: 'trending' })
      .then((res) => {
        const liveHot: LiveTickerItem[] = (res.tokens || []).slice(0, 8).map((tk) => ({
          symbol: tk.symbol,
          price: tk.priceUsd,
          changePct24h: tk.priceChange24h,
          imageUrl: tk.imageUrl,
          chain: tk.chain,
          isLiveMeme: true,
        }));
        if (liveHot.length > 0) setTickerItems([...BASE_TICKER_ITEMS, ...liveHot]);
      })
      .catch(() => {});

    void api
      .getTraders({ sort: 'pnl30d' })
      .then((res) => setTradersCache(res.traders || []))
      .catch(() => {});
  }, []);

  // Sync active AI Engine label so Home, Settings & Bot Consent Modal clearly show which AI engine is active
  useEffect(() => {
    let cancelled = false;
    void api
      .getAiAgents()
      .then((res) => {
        if (cancelled) return;
        const agents = res.agents || [];
        const enabledAgents = agents.filter((a) => a.enabled);
        const exclusiveId = session?.exclusiveExternalAiModelId;
        const exclusiveAgent =
          session?.useExclusiveExternalAi && enabledAgents.length > 0
            ? enabledAgents.find((a) => a.id === exclusiveId) || enabledAgents[0]
            : null;
        if (exclusiveAgent) {
          setAiCouncilEngineInfo({
            label: `${exclusiveAgent.name} (${exclusiveAgent.provider})`,
            isReal: true,
          });
        } else if (enabledAgents.length > 0) {
          setAiCouncilEngineInfo({
            label:
              lang === 'en'
                ? `Multi-AI Council (${enabledAgents.length} Live Models)`
                : `شورای چند هوش مصنوعی (${enabledAgents.length} مدل زنده)`,
            isReal: true,
          });
        } else {
          setAiCouncilEngineInfo({
            label:
              lang === 'en'
                ? 'Dollarino Built-in Dual Quant + Technical AI'
                : 'موتور دوگانه داخلی کوانت + تکنیکال دلارینو',
            isReal: false,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [lang, session?.walletAddress, session?.useExclusiveExternalAi, session?.exclusiveExternalAiModelId]);

  const tickerPrices = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of tickerItems) {
      map[item.symbol.toUpperCase()] = item.price;
    }
    for (const pos of positions) {
      if (pos.currentPriceUsd > 0) map[pos.tokenSymbol.toUpperCase()] = pos.currentPriceUsd;
    }
    return map;
  }, [tickerItems, positions]);

  // Evaluate Price Alerts against live ticker prices
  useEffect(() => {
    let triggeredAny: PriceAlertRule | null = null;
    setAlerts((prev) => {
      let changed = false;
      const next = prev.map((al) => {
        if (al.triggered) return al;
        const p = tickerPrices[al.symbol.toUpperCase()];
        if (!p) return al;
        const hit = al.condition === 'above' ? p >= al.targetPriceUsd : p <= al.targetPriceUsd;
        if (hit) {
          changed = true;
          triggeredAny = al;
          return { ...al, triggered: true };
        }
        return al;
      });
      return changed ? next : prev;
    });
    if (triggeredAny) {
      const hitRule: PriceAlertRule = triggeredAny;
      if (soundEnabled) playSoftChime();
      const alertTitle = t(lang, `هشدار قیمت ${hitRule.symbol} فعال شد!`, `Price Alert Hit: ${hitRule.symbol}!`);
      const alertBody = `${hitRule.symbol} ${hitRule.condition === 'above' ? '≥' : '≤'} $${hitRule.targetPriceUsd}`;
      pushToast({
        type: 'success',
        title: alertTitle,
        detail: alertBody,
      });
      void sendSiteNotification({
        title: alertTitle,
        body: alertBody,
        tag: `price-alert-${hitRule.id}`,
      });
    }
  }, [tickerPrices, soundEnabled, lang, pushToast]);

  const toggleTheme = () => {
    const next = theme === 'cosmic' ? 'paper' : 'cosmic';
    setTheme(next);
    try {
      localStorage.setItem('dollarino_copy_theme', next);
    } catch {
      // ignore
    }
  };

  const toggleLang = () => {
    const next: Lang = lang === 'fa' ? 'en' : 'fa';
    setLang(next);
    try {
      localStorage.setItem('dollarino_copy_lang', next);
    } catch {
      // ignore
    }
  };

  // Handle public Profit Card verification link: /?verify=DLV-...
  useEffect(() => {
    const syncVerifyFromUrl = () => {
      try {
        const sp = new URLSearchParams(window.location.search);
        if (sp.has('verify')) {
          setPublicVerifyCode(sp.get('verify')?.trim() || '');
          setPublicVerifyOpen(true);
        } else {
          setPublicVerifyOpen(false);
        }
      } catch {
        // ignore
      }
    };
    syncVerifyFromUrl();
    window.addEventListener('popstate', syncVerifyFromUrl);
    return () => window.removeEventListener('popstate', syncVerifyFromUrl);
  }, []);

  const openPublicVerifyPage = useCallback((code?: string) => {
    const clean = (code || '').trim().toUpperCase();
    setPublicVerifyCode(clean);
    setPublicVerifyOpen(true);
    try {
      const nextUrl = clean
        ? `${window.location.pathname}?verify=${encodeURIComponent(clean)}`
        : `${window.location.pathname}?verify`;
      window.history.pushState({}, '', nextUrl);
    } catch {
      // ignore
    }
  }, []);

  const closePublicVerifyPage = useCallback(() => {
    setPublicVerifyOpen(false);
    try {
      if (window.location.search.includes('verify')) {
        window.history.pushState({}, '', window.location.pathname);
      }
    } catch {
      // ignore
    }
  }, []);

  // Listen to live Trust Wallet / MetaMask account & network switch events (EIP-1193)
  useEffect(() => {
    return subscribeEvmWalletEvents(
      (accounts) => {
        const nextAddr = accounts[0];
        if (!nextAddr) return;
        const current = session?.walletAddress?.toLowerCase();
        if (current && nextAddr.toLowerCase() !== current) {
          pushToast({
            type: 'info',
            title: t(lang, 'حساب فعال داخل کیف‌پول شما تغییر کرد', 'Active Wallet Account Changed'),
            detail: t(
              lang,
              `حساب جدید شناسایی شد (${nextAddr.slice(0, 6)}…${nextAddr.slice(-4)}). برای تایید مالکیت و همگام‌سازی، اتصال کیف‌پول را باز کنید.`,
              `New account detected (${nextAddr.slice(0, 6)}…${nextAddr.slice(-4)}). Open Wallet Hub to sign & switch.`
            ),
          });
        }
      },
      (chainIdHex) => {
        const nextChain = mapChainIdHexToChain(chainIdHex);
        pushToast({
          type: 'info',
          title: t(lang, `شبکه کیف‌پول به ${nextChain.toUpperCase()} تغییر کرد`, `Wallet Network Switched to ${nextChain.toUpperCase()}`),
        });
      }
    );
  }, [lang, session?.walletAddress]);

  // Personal Multi-Wallet Activate & Add handlers
  const handleActivatePersonalWallet = async (wallet: SavedPersonalWallet, forceUpdateBalance = false) => {
    stateReqSeqRef.current += 1;
    setStoredWalletAddress(wallet.address);
    await api.connectWallet({
      walletAddress: wallet.address,
      provider: wallet.provider,
      mainWalletBalanceUsd: wallet.customBalanceUsd,
      forceUpdateBalance,
    });
    await refreshWalletState();
    const isVerifiedReal = wallet.ownershipStatus === 'verified_owner';
    if (pendingLiveSwitch && isVerifiedReal) {
      setPendingLiveSwitch(false);
      try {
        const res = await api.updateWalletMode({ executionMode: 'live_vault' });
        if (res?.session) setSession(res.session);
        await refreshWalletState();
        pushToast({
          type: 'success',
          title: t(lang, `کیف‌پول «${wallet.label}» متصل و حساب واقعی (Live Vault) فعال شد.`, `"${wallet.label}" verified & Real Live Vault activated.`),
          detail: t(lang, 'مالکیت با امضای رمزنگاری تایید و موجودی واقعی آن‌چین همگام‌سازی شد.', 'Cryptographic ownership verified & live on-chain balance synced.'),
        });
        return;
      } catch {
        // fall through to normal toast
      }
    }
    pushToast({
      type: 'success',
      title: t(lang, `کیف‌پول «${wallet.label}» فعال شد!`, `Switched to "${wallet.label}"!`),
      detail: t(lang, 'خزانه هوشمند، ربات‌ها و تاریخچه اختصاصی این کیف‌پول بارگذاری شد.', 'Isolated Smart Vault, bots, and telemetry loaded.'),
    });
  };

  const handleAddAndActivatePersonalWallet = async (entry: Omit<SavedPersonalWallet, 'id' | 'addedAt'>) => {
    const updated = upsertPersonalWallet(personalWallets, entry);
    setPersonalWallets(updated);
    const added = updated.find((w) => w.address.toLowerCase() === entry.address.trim().toLowerCase()) || updated[0];
    if (authUser && entry.address && !isDemoWalletAddress(entry.address) && entry.ownershipStatus === 'verified_owner') {
      void platformApi
        .linkWallet({ walletAddress: entry.address, setAsPrimary: true })
        .then((res) => {
          if (res?.user) setAuthUser(res.user);
        })
        .catch(() => undefined);
    }
    await handleActivatePersonalWallet(added, true);
  };

  const handleRemovePersonalWallet = (id: string) => {
    const updated = removePersonalWallet(personalWallets, id);
    setPersonalWallets(updated);
    pushToast({ type: 'info', title: t(lang, 'کیف‌پول از لیست حذف شد', 'Wallet removed from list') });
  };

  const activeWalletLabel = useMemo(() => {
    const addr = session?.walletAddress?.toLowerCase() || '';
    return personalWallets.find((w) => w.address.toLowerCase() === addr)?.label;
  }, [personalWallets, session?.walletAddress]);

  const vaultLabel = (v: VaultId) =>
    v === 'compound'
      ? t(lang, 'خزانه سود مرکب', 'Compound Vault')
      : v === 'radar'
        ? t(lang, 'خزانه رادار دکس‌اسکنر', 'Radar Vault')
        : t(lang, 'خزانه کپی‌ترید', 'Copy-Trade Vault');

  const handleDepositVault = async (amountUsd: number, vault: VaultId = 'copy') => {
    try {
      await api.depositVault(amountUsd, vault);
      await refreshWalletState();
      pushToast({
        type: 'success',
        title: t(lang, `مبلغ $${amountUsd} به ${vaultLabel(vault)} واریز شد`, `Deposited $${amountUsd} to ${vaultLabel(vault)}`),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در واریز' });
    }
  };

  const handleWithdrawVault = async (amountUsd: number, vault: VaultId = 'copy') => {
    try {
      await api.withdrawVault(amountUsd, vault);
      await refreshWalletState();
      pushToast({
        type: 'success',
        title: t(
          lang,
          `مبلغ $${amountUsd} از ${vaultLabel(vault)} به کیف‌پول اصلی برگشت`,
          `Withdrew $${amountUsd} from ${vaultLabel(vault)} to Main Wallet`
        ),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در برداشت' });
    }
  };

  const handleTransferVault = async (fromVault: VaultId, toVault: VaultId, amountUsd: number) => {
    try {
      await api.transferVault(fromVault, toVault, amountUsd);
      await refreshWalletState();
      pushToast({
        type: 'success',
        title: t(
          lang,
          `مبلغ $${amountUsd} از ${vaultLabel(fromVault)} به ${vaultLabel(toVault)} منتقل شد`,
          `Transferred $${amountUsd} from ${vaultLabel(fromVault)} to ${vaultLabel(toVault)}`
        ),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در انتقال بین خزانه‌ها' });
    }
  };

  const handleTriggerTick = async () => {
    setTickLoading(true);
    try {
      const seq = ++stateReqSeqRef.current;
      const res = await api.triggerBotTick(true);
      if (seq === stateReqSeqRef.current) {
        setSession(res.session);
        setRules(res.rules);
        setPositions(res.positions);
        setEvents(res.events);
      }
      if (soundEnabled && (res.tick.triggeredEvents > 0 || res.tick.newEntries > 0)) playSoftChime();
      pushToast({
        type: 'success',
        title: t(lang, `چرخه ربات در ${res.tick.latencyMs}ms اجرا شد`, `Autonomous Tick Executed (${res.tick.latencyMs}ms)`),
        detail: t(
          lang,
          `${res.tick.checkedPositions} پوزیشن رصد شد · ${res.tick.newEntries} ورود جدید · ${res.tick.triggeredEvents} رویداد SL/TP`,
          `Checked ${res.tick.checkedPositions} positions · ${res.tick.newEntries} new entries · ${res.tick.triggeredEvents} SL/TP hits`
        ),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در اجرای تیک' });
    } finally {
      setTickLoading(false);
    }
  };

  const handleSaveCopyRule = async (payload: Record<string, unknown>) => {
    try {
      const res = await api.saveCopyRule(payload);
      await refreshWalletState();
      setSelectedTrader(null);
      setTab('wallet');
      pushToast({
        type: 'success',
        title: t(lang, `کپی‌ترید ${res.rule.traderName} استارت خورد!`, `24/7 Copy-Trade Active for ${res.rule.traderName}!`),
        detail: t(
          lang,
          `سقف بودجه اختصاصی: $${res.rule.allocatedBudgetUsd} · ربات ابری حتی با اینترنت خاموش فعال است.`,
          `Strict cap: $${res.rule.allocatedBudgetUsd} · Cloud engine runs 24/7 even when offline.`
        ),
      });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SUBSCRIPTION_REQUIRED') {
        setSubModalOpen(true);
        pushToast({ type: 'warn', title: e.message });
      } else {
        pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در ذخیره استراتژی' });
      }
    }
  };

  const handleActivateSmartBundle = async (
    allocations: Array<{
      trader: SmartTrader;
      budgetUsd: number;
      perTradeUsd: number;
      slValue: number;
      tp1: number;
      tp2: number;
      tp3: number;
    }>
  ) => {
    let created = 0;
    for (const item of allocations) {
      await api.saveCopyRule({
        traderId: item.trader.id,
        traderName: item.trader.name,
        traderAddress: item.trader.address,
        chain: item.trader.chain,
        allocatedBudgetUsd: item.budgetUsd,
        perTradeMode: 'fixed_usd',
        perTradeValue: item.perTradeUsd,
        tpslUnit: 'percent',
        slValue: item.slValue,
        tp1Target: item.tp1,
        tp1SellPct: 40,
        tp2Target: item.tp2,
        tp2SellPct: 35,
        tp3Target: item.tp3,
        tp3SellPct: 25,
        trailingSlEnabled: true,
        autoBreakevenAfterTp1: true,
        exitMode: 'hybrid',
        antiRugMinScore: 68,
        speedTier: 'fast',
        executionMode: session?.executionMode || 'paper',
      });
      created += 1;
    }
    await refreshWalletState();
    setTab('wallet');
    if (soundEnabled) playSoftChime();
    pushToast({
      type: 'success',
      title: t(lang, `سبد هوشمند ${created} تریدر با موفقیت فعال شد!`, `Smart ${created}-Trader Bundle Activated!`),
      detail: t(lang, 'بودجه به‌صورت خودکار بین تریدرهای ضد-MEV تقسیم و ربات‌ها روشن شدند.', 'Capital auto-diversified across verified Anti-MEV traders.'),
    });
  };

  const handleUpdatePositionTpSl = async (
    positionId: string,
    patch: {
      slValue?: number;
      tp1Target?: number;
      tp2Target?: number;
      tp3Target?: number;
      trailingSlEnabled?: boolean;
      autoBreakevenAfterTp1?: boolean;
      moveSlToBreakevenNow?: boolean;
    }
  ) => {
    try {
      await api.updatePositionTpSl(positionId, patch);
      await refreshWalletState();
      pushToast({
        type: 'success',
        title: patch.moveSlToBreakevenNow
          ? t(lang, 'پوزیشن با موفقیت ریسک‌فری شد (SL = نقطه ورود)', 'Position Moved to Risk-Free Breakeven!')
          : t(lang, 'سطوح جدید SL / 3-TP روی پوزیشن اعمال شد', 'Updated Live SL / 3-TP Levels'),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در ویرایش پوزیشن' });
    }
  };

  const handleToggleRule = async (rule: CopyRule) => {
    const next = rule.status === 'active' ? 'paused' : 'active';
    try {
      await api.toggleCopyRuleStatus(rule.id, next);
      await refreshWalletState();
      pushToast({
        type: 'info',
        title:
          next === 'active'
            ? t(lang, `ربات ${rule.traderName} فعال شد`, `Resumed ${rule.traderName}`)
            : t(lang, `ربات ${rule.traderName} متوقف شد`, `Paused ${rule.traderName}`),
      });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SUBSCRIPTION_REQUIRED') {
        setSubModalOpen(true);
        pushToast({ type: 'warn', title: e.message });
      } else {
        pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در تغییر وضعیت ربات' });
      }
    }
  };

  const handleEditRule = async (rule: CopyRule) => {
    try {
      const res = await api.getTraderDetail(rule.traderId);
      setStrategyTarget({ trader: res.trader, existingRule: rule, simPrefill: null });
    } catch {
      pushToast({ type: 'error', title: t(lang, 'اطلاعات تریدر بارگذاری نشد', 'Could not load trader') });
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    await api.deleteCopyRule(ruleId);
    await refreshWalletState();
    pushToast({ type: 'info', title: t(lang, 'ربات کپی‌ترید حذف شد', 'Copy-trade rule deleted') });
  };

  const handleBulkSetRulesStatus = async (status: 'active' | 'paused') => {
    try {
      const res = await api.bulkSetCopyRulesStatus(status);
      if (res.session) setSession(res.session);
      setRules(res.rules);
      await refreshWalletState();
      pushToast({
        type: status === 'active' ? 'success' : 'info',
        title:
          status === 'active'
            ? t(lang, `همه ${res.updatedCount} ربات کپی‌ترید با یک کلیک روشن شدند ✓`, `Enabled all ${res.updatedCount} copy bots ✓`)
            : t(lang, `همه ${res.updatedCount} ربات کپی‌ترید متوقف شدند`, `Paused all ${res.updatedCount} copy bots`),
      });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SUBSCRIPTION_REQUIRED') {
        setSubModalOpen(true);
        pushToast({ type: 'warn', title: e.message });
      } else {
        pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در تغییر وضعیت ربات‌ها' });
      }
    }
  };

  const handleFollowTraderAi = async (trader: SmartTrader) => {
    try {
      const vaultBal = Math.max(
        20,
        (session?.copyVaultBalanceUsd ?? session?.vaultBalanceUsd ?? 0) +
          (session?.mainWalletBalanceUsd ?? 0) * 0.25
      );
      let allocatedBudgetUsd = Math.max(15, Math.min(250, Math.round(vaultBal * 0.22)));
      let perTradeValue = Math.max(5, Math.round(allocatedBudgetUsd * 0.3));
      let maxOpenPositions = 3;
      let slValue = Math.max(10, Math.min(20, Math.round((trader.maxDrawdownPct || 16) * 0.85)));
      let tp1Target = 22;
      let tp1SellPct = 40;
      let tp2Target = 50;
      let tp2SellPct = 35;
      let tp3Target = 100;
      let tp3SellPct = 25;
      let exitMode: 'hybrid' | 'custom_tpsl' | 'mirror_sell' = 'hybrid';
      let antiRugMinScore = 68;
      let maxSlippagePct = session?.defaultSlippagePct ?? 1.5;
      let maxEntryDeviationPct = 6;
      let trailingSlEnabled = true;
      let autoBreakevenAfterTp1 = true;

      try {
        const opt = await api.aiOptimizeTrader(trader.id, 30);
        const st = opt?.strategy;
        if (st) {
          allocatedBudgetUsd = Math.max(5, Math.round(st.allocatedBudgetUsd || allocatedBudgetUsd));
          perTradeValue = Math.max(2, Math.min(allocatedBudgetUsd, Math.round(st.perTradeValue || perTradeValue)));
          maxOpenPositions = Math.max(1, Math.min(5, Math.round(st.maxOpenPositions || maxOpenPositions)));
          slValue = Math.max(4, Math.min(35, Math.round(st.slValue || slValue)));
          tp1Target = Math.max(5, Math.round(st.tp1Target || tp1Target));
          tp1SellPct = Math.max(10, Math.round(st.tp1SellPct || tp1SellPct));
          tp2Target = Math.max(tp1Target + 10, Math.round(st.tp2Target || tp2Target));
          tp2SellPct = Math.max(10, Math.round(st.tp2SellPct || tp2SellPct));
          tp3Target = Math.max(tp2Target + 15, Math.round(st.tp3Target || tp3Target));
          tp3SellPct = Math.max(5, Math.round(st.tp3SellPct || tp3SellPct));
          exitMode = st.exitMode || exitMode;
          antiRugMinScore = Math.max(35, Math.min(95, Math.round(st.antiRugMinScore || antiRugMinScore)));
          maxSlippagePct = Number(st.maxSlippagePct || maxSlippagePct);
          maxEntryDeviationPct = Number(st.maxEntryDeviationPct || maxEntryDeviationPct);
          trailingSlEnabled = Boolean(st.trailingSlEnabled ?? true);
          autoBreakevenAfterTp1 = Boolean(st.autoBreakevenAfterTp1 ?? true);
        } else if (opt?.bestConfig) {
          allocatedBudgetUsd = Math.max(15, Math.min(Math.round(vaultBal * 0.45), Math.round(opt.bestConfig.allocatedBudgetUsd || allocatedBudgetUsd)));
          perTradeValue = Math.max(5, Math.min(allocatedBudgetUsd, Math.round(opt.bestConfig.perTradeValue || perTradeValue)));
          slValue = Math.max(10, Math.min(25, Math.round(opt.bestConfig.slValue || slValue)));
          tp1Target = Math.max(15, Math.round(opt.bestConfig.tp1?.target || tp1Target));
          tp2Target = Math.max(tp1Target + 12, Math.round(opt.bestConfig.tp2?.target || tp2Target));
          tp3Target = Math.max(tp2Target + 20, Math.round(opt.bestConfig.tp3?.target || tp3Target));
          trailingSlEnabled = Boolean(opt.bestConfig.trailingSlEnabled ?? true);
          autoBreakevenAfterTp1 = Boolean(opt.bestConfig.autoBreakevenAfterTp1 ?? true);
        }
      } catch {
        // Smart heuristic AI fallback already initialized above
      }

      await api.saveCopyRule({
        traderId: trader.id,
        traderName: trader.name,
        traderAddress: trader.address,
        chain: trader.chain,
        allocatedBudgetUsd,
        perTradeMode: 'fixed_usd',
        perTradeValue,
        maxOpenPositions,
        tpslUnit: 'percent',
        slValue,
        tp1Target,
        tp1SellPct,
        tp2Target,
        tp2SellPct,
        tp3Target,
        tp3SellPct,
        trailingSlEnabled,
        autoBreakevenAfterTp1,
        exitMode,
        maxSlippagePct,
        maxEntryDeviationPct,
        antiRugMinScore,
        speedTier: session?.antiMevProtection ? 'anti_mev' : 'fast',
        executionMode: session?.executionMode || 'paper',
      });
      await refreshWalletState();
      if (soundEnabled) playSoftChime();
      pushToast({
        type: 'success',
        title: t(lang, `${trader.name} با تنظیمات هوشمند AI دنبال شد.`, `AI-Followed ${trader.name}.`),
        detail: t(
          lang,
          `بودجه $${allocatedBudgetUsd} · معامله $${perTradeValue} · SL -${slValue}% · TP +${tp1Target}%/+${tp2Target}%/+${tp3Target}% · برای ویرایش روی «تنظیمات» کلیک کنید.`,
          `Budget $${allocatedBudgetUsd} · Trade $${perTradeValue} · SL -${slValue}% · TP +${tp1Target}%/+${tp2Target}%/+${tp3Target}%`
        ),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در دنبال کردن تریدر' });
    }
  };

  const handleUnfollowTrader = async (rule: CopyRule, trader: SmartTrader) => {
    try {
      await api.deleteCopyRule(rule.id);
      await refreshWalletState();
      pushToast({
        type: 'info',
        title: t(lang, `${trader.name} با موفقیت ترک شد`, `Unfollowed ${trader.name}`),
        detail: t(
          lang,
          'دیگر معامله جدیدی از این تریدر کپی نمی‌شود. پوزیشن‌های باز فعلی همچنان زیر نظر SL/TP هستند.',
          'No new entries will be copied. Existing open positions remain protected by SL/TP.'
        ),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در ترک کردن تریدر' });
    }
  };

  const handleQuickScalp = async (payload: Record<string, unknown>) => {
    try {
      const res = await api.quickScalp(payload);
      await refreshWalletState();
      setTab('wallet');
      pushToast({
        type: 'success',
        title: t(
          lang,
          `خرید سریع ${res.position.tokenSymbol} با موفقیت انجام شد (${res.latencyMs}ms)`,
          `Quick Scalp ${res.position.tokenSymbol} Opened (${res.latencyMs}ms)`
        ),
        detail: t(
          lang,
          `امتیاز امنیت تاییدشده: ${res.securityScore}/100 · مدیریت SL و ۳ حد سود فعال شد.`,
          `Verified safety: ${res.securityScore}/100 · Auto SL & 3-TP armed.`
        ),
      });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SUBSCRIPTION_REQUIRED') {
        setSubModalOpen(true);
        pushToast({ type: 'warn', title: e.message });
      } else {
        pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خرید مسدود یا ناموفق شد' });
      }
      throw e;
    }
  };

  const handleClosePosition = async (posId: string, pct: number) => {
    try {
      await api.closePosition(posId, pct);
      await refreshWalletState();
      pushToast({
        type: 'success',
        title: t(lang, `فروش ${pct}% پوزیشن انجام و مبلغ به خزانه برگشت`, `Sold ${pct}% & returned funds to Vault`),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در فروش' });
    }
  };

  const handleCloseAllPositions = async (filter: 'all' | 'profitable' | 'losing' = 'all') => {
    try {
      const res = await api.closeAllPositions(filter);
      await refreshWalletState();
      const filterLabelFa =
        filter === 'profitable'
          ? 'معاملات سودده'
          : filter === 'losing'
            ? 'معاملات ضررده'
            : 'همه پوزیشن‌های باز';
      const filterLabelEn =
        filter === 'profitable'
          ? 'profitable positions'
          : filter === 'losing'
            ? 'losing positions'
            : 'all open positions';
      pushToast({
        type: res.closedCount > 0 ? 'success' : 'info',
        title:
          res.closedCount > 0
            ? t(
                lang,
                `${res.closedCount} معامله از «${filterLabelFa}» بسته شد و $${res.returnedUsd} به خزانه برگشت`,
                `Closed ${res.closedCount} ${filterLabelEn} ($${res.returnedUsd} returned to Vault)`
              )
            : t(lang, `هیچ معامله‌ای در دسته «${filterLabelFa}» باز نبود.`, `No open ${filterLabelEn} found.`),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در بستن پوزیشن‌ها' });
    }
  };

  const handleConsolidatePositions = async () => {
    try {
      const res = await api.consolidatePositions();
      await refreshWalletState();
      pushToast({
        type: 'success',
        title: t(
          lang,
          `${res.absorbedPositions} پوزیشن تکراری در ${res.mergedGroups} توکن با میانگین قیمت ادغام شد ✓`,
          `Merged ${res.absorbedPositions} duplicate positions into ${res.mergedGroups} tokens ✓`
        ),
      });
    } catch (e) {
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در ادغام پوزیشن‌ها' });
    }
  };

  const handleEmergencyKill = async (closeAllOpen = false) => {
    setKillBusy(true);
    try {
      const res = await api.engageKillSwitch(closeAllOpen);
      await refreshWalletState();
      setKillModalOpen(false);
      pushToast({
        type: 'warn',
        title: t(lang, 'توقف اضطراری (Kill Switch) فعال شد!', 'Emergency Kill Switch Activated!'),
        detail: t(
          lang,
          `${res.pausedRules} ربات متوقف و کلید نشست باطل شد${res.closedPositions > 0 ? ` · ${res.closedPositions} پوزیشن بسته شد` : ''}.`,
          `${res.pausedRules} bots paused & session key revoked${res.closedPositions > 0 ? ` · ${res.closedPositions} positions closed` : ''}.`
        ),
      });
    } finally {
      setKillBusy(false);
    }
  };

  const handleUpdateMode = async (
    patch: {
      executionMode?: WalletExecutionMode;
      autoLoopEnabled?: boolean;
      sessionKeyActive?: boolean;
      dailyLossLimitUsd?: number;
      antiMevProtection?: boolean;
      defaultSlippagePct?: number;
    } & Partial<WalletGuardrails>
  ) => {
    // MANDATORY RULES & ENGINE CONSENT GATE:
    // Never turn ON the autonomous bot unless the user has explicitly read & accepted the rules!
    if (
      patch.autoLoopEnabled === true &&
      !patch.botTermsAccepted &&
      !session?.botTermsAccepted
    ) {
      setBotConsentOpen(true);
      pushToast({
        type: 'info',
        title: t(
          lang,
          'ابتدا قوانین را تایید و موتور فعال ربات را انتخاب کنید',
          'Read & Accept Rules + Select Bot Engine First'
        ),
      });
      return;
    }

    // STRICT REAL ACCOUNT WALLET GATE:
    // Refuse silently switching to Real (live_vault) unless the active wallet is a cryptographically verified real wallet!
    if (
      patch.executionMode === 'live_vault' &&
      (!isRealPersonalWallet(personalWallets, session?.walletAddress) ||
        session?.ownershipStatus !== 'verified_owner')
    ) {
      setPendingLiveSwitch(true);
      setConnectModalTab('list');
      setConnectOpen(true);
      pushToast({
        type: 'warn',
        title: t(
          lang,
          'تایید امضای کیف‌پول واقعی الزامی است',
          'Cryptographic Wallet Ownership Proof Required'
        ),
        detail: t(
          lang,
          'برای ورود به حالت «حساب واقعی (Real)» باید کیف‌پول واقعی (Trust Wallet / MetaMask / Phantom) متصل و پیام احراز مالکیت (بدون کارمزد) امضا شده باشد.',
          'Real Live mode requires a signed real wallet (Trust Wallet / MetaMask / Phantom). Connect & sign below.'
        ),
      });
      return;
    }
    applyOptimisticSessionPatch(patch);
    let res: { session: WalletSessionState };
    try {
      res = await api.updateWalletMode(patch);
    } catch (e) {
      await refreshWalletState(true);
      if (e instanceof ApiError && e.code === 'SUBSCRIPTION_REQUIRED') {
        setSubModalOpen(true);
        pushToast({ type: 'warn', title: e.message });
        return;
      }
      pushToast({ type: 'error', title: e instanceof Error ? e.message : 'خطا در بروزرسانی حالت' });
      return;
    }
    if (res?.session) applyOptimisticSessionPatch(res.session);
    await refreshWalletState(true);
    if (
      patch.dailyLossLimitUsd !== undefined ||
      patch.antiMevProtection !== undefined ||
      patch.defaultSlippagePct !== undefined ||
      patch.duplicateTokenPolicy !== undefined ||
      patch.maxPerTokenExposurePct !== undefined ||
      patch.maxPerTokenExposureUsd !== undefined ||
      patch.maxTotalOpenPositions !== undefined ||
      patch.minFreeVaultReservePct !== undefined ||
      patch.postSlCooldownMinutes !== undefined ||
      patch.maxEntryChasePct1h !== undefined ||
      patch.autoJournalOnClose !== undefined
    ) {
      pushToast({
        type: 'success',
        title: t(lang, 'تنظیمات ریسک و همپوشانی ۲۴/۷ ذخیره شد', '24/7 Risk & Overlap Guardrails Saved'),
      });
    } else if (patch.executionMode) {
      pushToast({
        type: 'info',
        title:
          patch.executionMode === 'live_vault'
            ? t(lang, 'حالت خزانه واقعی (Smart Vault) فعال شد', 'Switched to Live Smart Vault Mode')
            : t(lang, 'حالت تمرین زنده (Paper Vault) فعال شد', 'Switched to Live Paper Mode'),
      });
    } else if (patch.autoLoopEnabled !== undefined) {
      pushToast({
        type: patch.autoLoopEnabled ? 'success' : 'info',
        title: patch.autoLoopEnabled
          ? t(lang, 'موتور ۲۴/۷ ابری روشن شد!', '24/7 Autonomous Cloud Engine Started!')
          : t(lang, 'موتور ۲۴/۷ و همه ربات‌های فعال موقتاً متوقف شدند', '24/7 Engine & Active Bots Safely Paused'),
        detail: patch.autoLoopEnabled
          ? t(lang, 'اگر ربات‌های کپی‌ترید متوقف هستند، با یک کلیک روی «روشن کردن همه» آن‌ها را فعال کنید.', 'If copy bots are paused, use the 1-click "Enable All Bots" button to resume them together.')
          : t(lang, 'برای بازگشت سریع هنگام روشن کردن مجدد، دکمه ۱ کلیکی «روشن کردن همه» در دسترس است.', 'When turning back ON, use the 1-click "Enable All Bots" button to resume all together.'),
      });
    }
  };

  const handleExportBackup = async () => {
    try {
      const serverRes = await api.exportWalletBackup();
      const snapshot = {
        ...serverRes.backup,
        clientWallets: personalWallets,
        clientAlerts: alerts,
      };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dollarino-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({
        type: 'success',
        title: t(lang, 'بکاپ کامل JSON (خزانه، ربات‌ها، ژورنال و لیست امنیتی) ذخیره شد', 'Full JSON Backup Downloaded'),
      });
    } catch {
      const fallback = {
        app: 'Dollarino Wallet',
        exportedAt: new Date().toISOString(),
        clientWallets: personalWallets,
        clientAlerts: alerts,
        session,
      };
      const blob = new Blob([JSON.stringify(fallback, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dollarino-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handleImportBackup = async (rawJson: string) => {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const walletsArr = (parsed.clientWallets ?? parsed.wallets) as SavedPersonalWallet[] | undefined;
      if (Array.isArray(walletsArr) && walletsArr.length > 0) {
        savePersonalWallets(walletsArr);
        setPersonalWallets(walletsArr);
      }
      const alertsArr = (parsed.clientAlerts ?? parsed.alerts) as PriceAlertRule[] | undefined;
      if (Array.isArray(alertsArr)) {
        setAlerts(alertsArr);
      }
      if (parsed.schema || parsed.session || parsed.rules || parsed.journalEntries) {
        await api.restoreWalletBackup(parsed);
        await refreshWalletState();
      } else if (parsed.guardrails && typeof parsed.guardrails === 'object') {
        await handleUpdateMode(parsed.guardrails as Partial<WalletGuardrails>);
      }
      pushToast({
        type: 'success',
        title: t(lang, 'بکاپ کامل با موفقیت بازیابی و همگام‌سازی شد!', 'Full Backup Restored Successfully!'),
      });
    } catch {
      pushToast({
        type: 'error',
        title: t(lang, 'فرمت فایل JSON نامعتبر است', 'Invalid JSON backup file'),
      });
    }
  };

  const handleToggleGlobalBot = () => {
    if (!session) return;
    if (!session.autoLoopEnabled && !session.botTermsAccepted) {
      setBotConsentOpen(true);
      return;
    }
    void handleUpdateMode({
      autoLoopEnabled: !session.autoLoopEnabled,
      sessionKeyActive: !session.autoLoopEnabled ? true : session.sessionKeyActive,
    });
  };

  const handleConfirmBotConsentAndStart = async (engines: SelectedBotEngines) => {
    setBotConsentBusy(true);
    try {
      const nowIso = new Date().toISOString();
      await handleUpdateMode({
        botTermsAccepted: true,
        botTermsAcceptedAt: nowIso,
        activeTradingEngines: engines,
        autoLoopEnabled: true,
        sessionKeyActive: true,
      });

      // Keep Radar & Compound toggles aligned with user's chosen engines
      try {
        await api.updateRadarSettings({ enabled: engines.dexRadar });
      } catch {
        // non-fatal
      }
      if (engines.compound && session?.compoundStrategy) {
        const cs = session.compoundStrategy;
        const enableCopy = engines.copyTrade ? true : cs.enabledOnCopyTrade;
        const enableRadar = engines.dexRadar ? true : cs.enabledOnDexRadar;
        if (!cs.enabledOnCopyTrade && !cs.enabledOnDexRadar) {
          try {
            await api.updateCompoundStrategy({
              enabledOnCopyTrade: enableCopy || !engines.dexRadar,
              enabledOnDexRadar: enableRadar,
            });
          } catch {
            // non-fatal
          }
        }
      }
      await refreshWalletState(true);
      setBotConsentOpen(false);
    } finally {
      setBotConsentBusy(false);
    }
  };

  const handleToggleTradingEngine = async (
    engine: 'copyTrade' | 'dexRadar' | 'compound',
    next: boolean
  ) => {
    if (!session) return;
    if (next && !session.botTermsAccepted) {
      setBotConsentOpen(true);
      pushToast({
        type: 'info',
        title: t(
          lang,
          'برای فعال‌سازی موتور ربات ابتدا متن قوانین را تایید کنید',
          'Please accept the rules before activating a bot engine'
        ),
      });
      return;
    }
    const current = session.activeTradingEngines ?? {
      copyTrade: true,
      dexRadar: Boolean(session.radarSettings?.enabled),
      compound: Boolean(
        session.compoundStrategy?.enabledOnCopyTrade ||
          session.compoundStrategy?.enabledOnDexRadar
      ),
    };
    const updated = { ...current, [engine]: next };
    await handleUpdateMode({ activeTradingEngines: updated });
    if (engine === 'dexRadar') {
      try {
        await api.updateRadarSettings({ enabled: next });
      } catch {
        // non-fatal
      }
    } else if (engine === 'compound') {
      try {
        await api.updateCompoundStrategy({
          enabledOnCopyTrade: next ? updated.copyTrade || !updated.dexRadar : false,
          enabledOnDexRadar: next ? updated.dexRadar : false,
        });
      } catch {
        // non-fatal
      }
    }
    await refreshWalletState(true);
    pushToast({
      type: next ? 'success' : 'info',
      title: t(
        lang,
        `موتور ${engine === 'copyTrade' ? 'کپی‌ترید' : engine === 'dexRadar' ? 'رادار دکس' : 'سود مرکب'} ${next ? 'فعال شد ✓' : 'خاموش شد'}`,
        `${engine === 'copyTrade' ? 'Copy-Trade' : engine === 'dexRadar' ? 'DEX Radar' : 'Compound'} engine ${next ? 'enabled ✓' : 'disabled'}`
      ),
    });
  };

  const handleToggleAutoGuardian = useCallback(
    async (enabled: boolean) => {
      await handleUpdateMode({ aiAutoGuardianEnabled: enabled });
    },
    [handleUpdateMode]
  );

  const handleConfigureFullAccountAi = useCallback(
    async (riskProfile: AiCompoundRiskProfile = 'balanced') => {
      try {
        mutationLockUntilRef.current = Date.now() + 4500;
        const res = await api.configureFullAccountWithAi(riskProfile);
        if (res.session) applyOptimisticSessionPatch(res.session);
        await refreshWalletState(true);
        pushToast({
          type: 'success',
          title: t(
            lang,
            'تنظیم کامل کل حساب بر اساس موجودی با هوش مصنوعی اعمال شد ✓',
            'Full Account AI Configuration applied ✓'
          ),
          detail: lang === 'fa' ? res.summaryFa : res.summaryEn,
        });
        return res;
      } catch (e) {
        pushToast({
          type: 'error',
          title: e instanceof Error ? e.message : 'Account AI configuration failed',
        });
        return null;
      }
    },
    [applyOptimisticSessionPatch, lang, pushToast, refreshWalletState]
  );

  const handleOpenTraderByIdOrAddr = async (idOrAddr: string) => {
    try {
      const res = await api.getTraderDetail(idOrAddr);
      if (res.trader) {
        setSelectedTrader(res.trader);
        setTab('traders');
      }
    } catch {
      pushToast({ type: 'error', title: t(lang, 'اطلاعات کیف‌پول پیدا نشد', 'Wallet not found') });
    }
  };

  const openPositionsCount = positions.filter((p) => p.status === 'open').length;
  const activeRulesCount = rules.filter((r) => r.status === 'active').length;
  const activeAlertsCount = alerts.filter((a) => !a.triggered).length;

  if (publicVerifyOpen) {
    return (
      <TomanProvider>
        <Suspense
          fallback={
            <div className="min-h-screen app-shell grid place-items-center p-6 text-xs font-bold text-dim">
              {t(lang, 'در حال بارگذاری سامانه استعلام عمومی...', 'Loading Public Verification Portal...')}
            </div>
          }
        >
          <PublicVerifyPage
            initialCode={publicVerifyCode}
            lang={lang}
            onToggleLang={toggleLang}
            onBackToApp={closePublicVerifyPage}
          />
        </Suspense>
      </TomanProvider>
    );
  }

  if (screenView === 'landing') {
    return (
      <TomanProvider>
        <Suspense
          fallback={
            <div className="min-h-screen app-shell grid place-items-center p-6 text-xs font-bold text-dim">
              {t(lang, 'در حال بارگذاری صفحه معرفی...', 'Loading Dollarino Wallet...')}
            </div>
          }
        >
          <LandingPage
            lang={lang}
            theme={theme}
            user={authUser}
            tickerItems={tickerItems}
            onToggleLang={toggleLang}
            onToggleTheme={toggleTheme}
            onEnterDemo={enterAppScreen}
            onOpenAuth={(mode = 'login') => openAuthScreen(mode)}
            onOpenSubscribe={() => setSubModalOpen(true)}
            onOpenAdmin={() => setScreenView('admin')}
          />
        </Suspense>
        <SubscriptionModal
          open={subModalOpen}
          lang={lang}
          user={authUser}
          connectedWalletAddress={session?.walletAddress}
          onClose={() => setSubModalOpen(false)}
          onOpenAuth={() => {
            setSubModalOpen(false);
            openAuthScreen('register');
          }}
          onSubscribed={() => {
            void refreshAuthUser();
            pushToast({
              type: 'success',
              title: t(lang, 'اشتراک ویژه با موفقیت فعال شد!', 'Pro Subscription Activated!'),
            });
          }}
        />
        <ToastHost toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))} />
      </TomanProvider>
    );
  }

  if (screenView === 'auth') {
    return (
      <TomanProvider>
        <Suspense
          fallback={
            <div className="min-h-screen app-shell grid place-items-center p-6 text-xs font-bold text-dim">
              {t(lang, 'در حال بارگذاری صفحه ورود...', 'Loading Authentication...')}
            </div>
          }
        >
          <AuthPage
            lang={lang}
            theme={theme}
            initialMode={authInitialMode}
            reasonMessage={authReason}
            onToggleLang={toggleLang}
            onToggleTheme={toggleTheme}
            onBack={() => {
              setAuthReason(null);
              setScreenView('landing');
            }}
            onSuccess={(user: AuthUserProfile, options) => {
              setAuthUser(user);
              syncServerLinkedWallets(user);
              void refreshWalletState(true);
              setAuthReason(null);
              try {
                localStorage.setItem('dollarino_entered_app_v1', '1');
              } catch {
                // ignore
              }
              const goAdmin =
                Boolean(options?.isOwnerBootstrap) ||
                (pendingAdminAfterAuthRef.current && (user.role === 'owner' || user.role === 'admin'));
              pendingAdminAfterAuthRef.current = false;
              if (goAdmin) {
                setScreenView('admin');
              } else {
                setScreenView('app');
              }
              pushToast({
                type: 'success',
                title: t(lang, `خوش آمدید ${user.displayName}!`, `Welcome ${user.displayName}!`),
                detail:
                  user.authProvider === 'wallet' && !user.emailVerified
                    ? t(
                        lang,
                        'برای امنیت و بازیابی بین دستگاه‌ها، می‌توانید از تنظیمات ← حساب کاربری ایمیل و تلگرام خود را هم تایید کنید.',
                        'Tip: Complete Email OTP, Telegram, or Password recovery in Settings -> Account Security.'
                      )
                    : undefined,
              });
            }}
          />
        </Suspense>
        <ToastHost toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))} />
      </TomanProvider>
    );
  }

  if (screenView === 'admin' && authUser && (authUser.role === 'owner' || authUser.role === 'admin')) {
    return (
      <TomanProvider>
        <Suspense
          fallback={
            <div className="min-h-screen app-shell grid place-items-center p-6 text-xs font-bold text-dim">
              {t(lang, 'در حال بارگذاری پنل مدیریت...', 'Loading Admin Panel...')}
            </div>
          }
        >
          <AdminPage
            lang={lang}
            currentUser={authUser}
            onBack={() => setScreenView('app')}
            onRequireReauth={() =>
              openAuthScreen(
                'login',
                t(lang, 'برای باز کردن پنل مدیریت، لطفاً دوباره وارد حساب مدیر شوید.', 'Please sign in again to access Admin Panel.'),
                true
              )
            }
          />
        </Suspense>
        <ToastHost toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))} />
      </TomanProvider>
    );
  }

  return (
    <TomanProvider>
      <AppShell
        embedded={embedded}
        lang={lang}
        dark={theme === 'cosmic'}
        page={tab}
        walletAddress={session?.walletAddress || getStoredWalletAddress()}
        walletLabel={activeWalletLabel}
        isWalletConnected={isRealPersonalWallet(personalWallets, session?.walletAddress)}
        walletsCount={personalWallets.length}
        alertsCount={activeAlertsCount}
        vaultBalanceUsd={session?.vaultBalanceUsd ?? 0}
        activeRulesCount={activeRulesCount}
        openPositionsCount={openPositionsCount}
        autoLoopEnabled={session?.autoLoopEnabled ?? false}
        activeEngineSummary={
          session
            ? t(
                lang,
                `موتور: ${[
                  (session.activeTradingEngines?.copyTrade ?? true) ? 'کپی' : null,
                  (session.activeTradingEngines?.dexRadar ?? Boolean(session.radarSettings?.enabled)) ? 'رادار' : null,
                  (session.activeTradingEngines?.compound ?? Boolean(session.compoundStrategy?.enabledOnCopyTrade || session.compoundStrategy?.enabledOnDexRadar)) ? 'مرکب' : null,
                ].filter(Boolean).join('+') || 'خاموش'}`,
                `Engine: ${[
                  (session.activeTradingEngines?.copyTrade ?? true) ? 'Copy' : null,
                  (session.activeTradingEngines?.dexRadar ?? Boolean(session.radarSettings?.enabled)) ? 'Radar' : null,
                  (session.activeTradingEngines?.compound ?? Boolean(session.compoundStrategy?.enabledOnCopyTrade || session.compoundStrategy?.enabledOnDexRadar)) ? 'Compound' : null,
                ].filter(Boolean).join('+') || 'None'}`
              )
            : undefined
        }
        executionMode={session?.executionMode || 'paper'}
        hideBalances={hideBalances}
        tickerItems={tickerItems}
        headerAdminSlot={
          authUser && (authUser.role === 'owner' || authUser.role === 'admin') ? (
            <button
              type="button"
              onClick={() => setScreenView('admin')}
              title={t(lang, 'ورود به پنل مدیریت سایت', 'Open Site Admin Panel')}
              className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-xl bg-amber-500/18 hover:bg-amber-500/28 border border-amber-500/50 text-amber-600 dark:text-amber-300 text-[11px] font-black transition cursor-pointer shrink-0"
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xs:inline sm:inline">{t(lang, 'پنل مدیر', 'Admin')}</span>
            </button>
          ) : null
        }
        sidebarUserSlot={
          <div className="surface-soft rounded-2xl p-2.5 border border-[var(--glass-border)] space-y-1.5">
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (authUser) {
                    setSelectedTrader(null);
                    setSettingsSection('root');
                    setTab('vault');
                  } else {
                    setAuthInitialMode('login');
                    setScreenView('auth');
                  }
                }}
                className="flex-1 flex items-center gap-2 text-start px-1.5 py-1 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer min-w-0"
              >
                {authUser ? (
                  <>
                    <span className="relative shrink-0">
                      {authUser.telegramPhotoUrl ? (
                        <img
                          src={authUser.telegramPhotoUrl}
                          alt={authUser.displayName}
                          className="w-7 h-7 rounded-full object-cover border border-[#2AABEE]/50"
                        />
                      ) : (
                        <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#2AABEE] to-[#1A73E8] text-white text-[10px] font-black grid place-items-center">
                          {(authUser.displayName || 'D').slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <span className="absolute -bottom-0.5 -end-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-[var(--panel-solid)]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11px] font-black text-main truncate">{authUser.displayName}</span>
                      {(authUser.username || authUser.telegramUsername) && (
                        <span className="block text-[9.5px] font-bold text-[#229ED9] dark:text-sky-400 truncate" dir="ltr">
                          @{authUser.username || authUser.telegramUsername}
                        </span>
                      )}
                    </span>
                  </>
                ) : (
                  <span className="text-[11px] font-black truncate">{t(lang, 'ورود / ثبت‌نام', 'Sign In / Up')}</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSubModalOpen(true)}
                className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[10px] font-black cursor-pointer shrink-0"
              >
                {authUser?.activeSubscription ? 'VIP ✓' : t(lang, 'اشتراک', 'PRO')}
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setScreenView('landing')}
                className="flex-1 px-2 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-[10px] font-bold text-sub hover:text-main cursor-pointer"
              >
                {t(lang, 'معرفی و داکیومنت', 'Landing & Docs')}
              </button>
              {authUser && (authUser.role === 'owner' || authUser.role === 'admin') && (
                <button
                  type="button"
                  onClick={() => setScreenView('admin')}
                  className="px-2 py-1 rounded-lg bg-blue-500/15 text-blue-600 dark:text-sky-300 text-[10px] font-black cursor-pointer"
                >
                  {t(lang, 'پنل مدیر', 'Admin')}
                </button>
              )}
            </div>
          </div>
        }
        onNavigate={(nextTab) => {
          setSelectedTrader(null);
          if (nextTab === 'vault') setSettingsSection('root');
          setTab(nextTab);
        }}
        onToggleTheme={toggleTheme}
        onToggleLang={toggleLang}
        onToggleHideBalances={() => setHideBalances((v) => !v)}
        onOpenConnect={() => {
          setConnectModalTab('list');
          setConnectOpen(true);
        }}
        onOpenAlerts={() => setAlertsOpen(true)}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onToggleBot={handleToggleGlobalBot}
        onChangeExecutionMode={(mode) => void handleUpdateMode({ executionMode: mode })}
        onKillSwitch={() => setKillModalOpen(true)}
        onSelectTickerItem={() => {
          setSelectedTrader(null);
          setTab('radar');
        }}
      >
        <Suspense
          fallback={
            <div className="panel rounded-[28px] p-10 text-center text-xs font-bold text-dim">
              {t(lang, 'در حال بارگذاری...', 'Loading...')}
            </div>
          }
        >
        {!session ? (
          <div className="panel rounded-[28px] p-12 text-center space-y-3">
            <img src="/logo-sm.webp" alt="Dollarino" className="w-16 h-16 mx-auto animate-float" />
            <div className="text-sm font-black text-main">
              {t(lang, 'در حال همگام‌سازی کیف‌پول هوشمند دلارینو...', 'Syncing Dollarino Smart Wallet...')}
            </div>
          </div>
        ) : selectedTrader ? (
          <TraderDetailPage
            lang={lang}
            trader={selectedTrader}
            isFollowed={rules.some((r) => r.traderId === selectedTrader.id)}
            existingRule={rules.find((r) => r.traderId === selectedTrader.id) || null}
            onBack={() => setSelectedTrader(null)}
            onStartCopyWithConfig={(trader, simPrefill) =>
              setStrategyTarget({
                trader,
                existingRule: rules.find((r) => r.traderId === trader.id) || null,
                simPrefill,
              })
            }
            onFollowTraderAi={handleFollowTraderAi}
            onUnfollowTrader={handleUnfollowTrader}
            onAnalyzeWithAi={(req) => setAiAnalyzeReq(req)}
            onFlagSuspicious={handleFlagSuspiciousTrader}
          />
        ) : tab === 'wallet' ? (
          <WalletHomePage
            lang={lang}
            session={session}
            walletLabel={activeWalletLabel}
            rules={rules}
            positions={positions}
            traders={tradersCache}
            ticking={tickLoading}
            onManualTick={() => void handleTriggerTick()}
            onDepositVault={handleDepositVault}
            onWithdrawVault={handleWithdrawVault}
            onOpenVaultModal={(mode, vault) => setVaultModal({ open: true, mode, vault })}
            onManualSell={handleClosePosition}
            onCloseAllPositions={handleCloseAllPositions}
            onOpenWalletAssets={() => {
              setPendingLiveSwitch(false);
              setConnectModalTab('assets');
              setConnectOpen(true);
            }}
            onConsolidatePositions={handleConsolidatePositions}
            onEditPositionTpSl={(pos) => setEditingPos(pos)}
            onOpenPositionChart={(pos) =>
              setChartTarget({
                token: {
                  chain: pos.chain,
                  pairAddress: pos.pairAddress,
                  tokenAddress: pos.tokenAddress,
                  symbol: pos.tokenSymbol,
                  name: pos.tokenName,
                  priceUsd: pos.currentPriceUsd,
                },
              })
            }
            onToggleRule={handleToggleRule}
            onBulkSetRulesStatus={handleBulkSetRulesStatus}
            onDeleteRule={handleDeleteRule}
            onEditRule={(rule) => void handleEditRule(rule)}
            onNavigate={(nextTab) => {
              setSelectedTrader(null);
              if (nextTab === 'vault') setSettingsSection('root');
              setTab(nextTab);
            }}
            onKillSwitch={() => setKillModalOpen(true)}
            onAnalyzeWithAi={(req) => setAiAnalyzeReq(req)}
            onToggleSleepSafe={handleToggleSleepSafe}
            onToggleAutoGuardian={handleToggleAutoGuardian}
            onRunGuardian={handleRunGuardianNow}
            onConfigureAccountAi={handleConfigureFullAccountAi}
            suspiciousCount={suspiciousTraders.filter((s) => s.status !== 'restored').length}
            hideBalances={hideBalances}
            onToggleBot={handleToggleGlobalBot}
            onSetDemoBalance={handleSetDemoBalance}
            onOpenProfitCardStudio={() => openSettingsSection('profit_card')}
            onOpenPublicVerify={openPublicVerifyPage}
            aiEngineLabel={aiCouncilEngineInfo.label}
            aiEngineIsReal={aiCouncilEngineInfo.isReal}
            onOpenBotConsent={() => setBotConsentOpen(true)}
            onToggleTradingEngine={handleToggleTradingEngine}
            onOpenAiSettings={() => openSettingsSection('ai_council')}
          />
        ) : tab === 'quant' ? (
          <QuantTerminalPage
            lang={lang}
            dark={theme === 'cosmic'}
            vaultFreeUsd={session?.radarVaultBalanceUsd ?? session?.vaultBalanceUsd ?? 250}
            onRefreshWallet={refreshWalletState}
            onNotify={pushToast}
            onOpenVaultTransfer={() => setVaultModal({ open: true, mode: 'deposit', vault: 'radar' })}
          />
        ) : tab === 'traders' ? (
          <TradersPage
            lang={lang}
            session={session}
            hideBalances={hideBalances}
            rules={rules}
            suspiciousTraders={suspiciousTraders}
            onSelectTrader={(tr) => setSelectedTrader(tr)}
            onQuickCopy={(tr) =>
              setStrategyTarget({
                trader: tr,
                existingRule: rules.find((r) => r.traderId === tr.id) || null,
                simPrefill: null,
              })
            }
            onFollowTraderAi={handleFollowTraderAi}
            onUnfollowTrader={handleUnfollowTrader}
            onOpenSmartBundle={(list) => {
              setBundleTraders(list.length ? list : tradersCache);
              setBundleOpen(true);
            }}
            onAnalyzeWithAi={(req) => setAiAnalyzeReq(req)}
            onToggleRule={handleToggleRule}
            onBulkToggleRules={handleBulkSetRulesStatus}
            onEditRule={(rule) => void handleEditRule(rule)}
            onOpenVaultModal={(mode, vault) => setVaultModal({ open: true, mode, vault })}
            onSuspiciousChanged={refreshGuardianData}
            onToggleCompoundCopy={(en) => handleToggleCompoundTarget('copy', en)}
            onOpenSettings={openSettingsSection}
            onToast={(msg, type) => pushToast({ type: type || 'info', title: msg })}
          />
        ) : tab === 'compound' ? (
          <CompoundPlanPage
            lang={lang}
            session={session}
            positions={positions}
            onOpenVaultModal={(mode, vault) => setVaultModal({ open: true, mode, vault })}
            onToast={(kind, msg) => pushToast({ type: kind, title: msg })}
            onSessionRefresh={refreshWalletState}
            onOpenChart={(tok) => setChartTarget({ token: tok })}
            onClosePosition={handleClosePosition}
          />
        ) : tab === 'radar' ? (
          <MemeRadarPage
            lang={lang}
            session={session}
            onOpenVaultModal={(mode, vault) => setVaultModal({ open: true, mode, vault })}
            onQuickScalp={(tok) => setScalpToken(tok)}
            onAnalyzeWithAi={(req) => setAiAnalyzeReq(req)}
            onToggleCompoundRadar={(en) => handleToggleCompoundTarget('radar', en)}
            onOpenSettings={openSettingsSection}
            onOpenChart={(tok) =>
              setChartTarget({
                rawRadarToken: tok,
                token: {
                  chain: tok.chain,
                  pairAddress: tok.pairAddress,
                  tokenAddress: tok.tokenAddress,
                  symbol: tok.symbol,
                  name: tok.name,
                  priceUsd: tok.priceUsd,
                  change5mPct: tok.priceChange5m,
                  change1hPct: tok.priceChange1h,
                  change24hPct: tok.priceChange24h,
                  liquidityUsd: tok.liquidityUsd,
                  volume24hUsd: tok.volume24hUsd,
                  fdvUsd: tok.marketCapUsd,
                  url: tok.url,
                },
              })
            }
          />
        ) : tab === 'shield' ? (
          <SecurityShieldPage
            lang={lang}
            onNotify={notify}
            onOpenAiSettings={() => openSettingsSection('ai_council')}
          />
        ) : tab === 'ai' ? (
          <AiCoworkerPage
            lang={lang}
            session={session}
            positions={positions}
            guardianReports={guardianReports}
            onRunGuardian={handleRunGuardianNow}
            onNavigate={(nextTab) => {
              setSelectedTrader(null);
              setTab(nextTab);
            }}
            onRefreshWallet={refreshWalletState}
            onNotify={notify}
          />
        ) : (
          <SettingsPage
            lang={lang}
            dark={theme === 'cosmic'}
            hideBalances={hideBalances}
            canManageAi={Boolean(authUser && (authUser.role === 'owner' || authUser.role === 'admin'))}
            session={session}
            rules={rules}
            positions={positions}
            traders={tradersCache}
            events={events}
            initialSection={settingsSection}
            onConsumeInitialSection={() => setSettingsSection('root')}
            onToggleTheme={toggleTheme}
            onToggleLang={toggleLang}
            onToggleHideBalances={() => setHideBalances((v) => !v)}
            onUpdateMode={handleUpdateMode}
            onBulkSetRulesStatus={handleBulkSetRulesStatus}
            onEditCopyRule={(rule) => void handleEditRule(rule)}
            onNavigateToTraders={() => setTab('traders')}
            onKillSwitch={() => setKillModalOpen(true)}
            onOpenConnect={() => {
              setPendingLiveSwitch(false);
              setConnectModalTab('list');
              setConnectOpen(true);
            }}
            onOpenVerifyCard={() => openPublicVerifyPage('')}
            onOpenPublicVerify={openPublicVerifyPage}
            onExportBackup={() => void handleExportBackup()}
            onImportBackup={handleImportBackup}
            onSessionPatched={applyOptimisticSessionPatch}
            onRefreshState={() => refreshWalletState(true)}
            onNotify={notify}
            onOpenBotConsent={() => setBotConsentOpen(true)}
            aiEngineLabel={aiCouncilEngineInfo.label}
            authSlot={
              <AccountSecurityCard
                lang={lang}
                user={authUser}
                connectedWalletAddress={session?.walletAddress}
                onOpenAuth={() => {
                  setAuthInitialMode('login');
                  setScreenView('auth');
                }}
                onOpenSubscribe={() => setSubModalOpen(true)}
                onOpenAdmin={() => setScreenView('admin')}
                onUserUpdated={(updated) => setAuthUser(updated)}
                onLoggedOut={() => {
                  setAuthUser(null);
                  setScreenView('landing');
                }}
              />
            }
          />
        )}
        </Suspense>
      </AppShell>

      {/* Global Liquid-Glass AssistiveTouch Floating AI Orb (matches Dollarino!) */}
      <FloatingAiOrb
        lang={lang}
        activeTab={tab}
        onNavigate={(nextTab) => {
          setSelectedTrader(null);
          setTab(nextTab);
        }}
        onRefreshWallet={refreshWalletState}
        onNotify={notify}
      />

      <CommandPalette
        open={paletteOpen}
        lang={lang}
        traders={tradersCache}
        autoLoopEnabled={session?.autoLoopEnabled ?? true}
        onClose={() => setPaletteOpen(false)}
        onNavigate={(nextTab) => {
          setSelectedTrader(null);
          setTab(nextTab);
        }}
        onSelectTrader={(idOrAddr) => void handleOpenTraderByIdOrAddr(idOrAddr)}
        onToggleBot={handleToggleGlobalBot}
        onKillSwitch={() => setKillModalOpen(true)}
      />

      <KillSwitchModal
        open={killModalOpen}
        lang={lang}
        activeBotsCount={activeRulesCount}
        openPositionsCount={openPositionsCount}
        busy={killBusy}
        onClose={() => setKillModalOpen(false)}
        onConfirm={handleEmergencyKill}
      />

      <WalletConnectModal
        open={connectOpen}
        lang={lang}
        activeAddress={session?.walletAddress || ''}
        session={session}
        wallets={personalWallets}
        initialTab={connectModalTab}
        requireForLiveNotice={pendingLiveSwitch}
        onClose={() => {
          setConnectOpen(false);
          setPendingLiveSwitch(false);
        }}
        onActivateWallet={handleActivatePersonalWallet}
        onAddAndActivateWallet={handleAddAndActivatePersonalWallet}
        onRemoveWallet={handleRemovePersonalWallet}
        onSyncSession={refreshWalletState}
      />

      <ProfitCardVerifyModal
        open={verifyModalOpen}
        initialCode={verifyCode}
        lang={lang}
        onClose={() => {
          setVerifyModalOpen(false);
          if (window.location.search.includes('verify=')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }}
      />

      <AlertsDrawer
        open={alertsOpen}
        lang={lang}
        alerts={alerts}
        events={events}
        guardianReports={guardianReports}
        soundEnabled={soundEnabled}
        tickerPrices={tickerPrices}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        onRunGuardian={handleRunGuardianNow}
        onAddAlert={(rule) => {
          setAlerts((prev) => [
            { ...rule, id: `al_${Date.now()}`, triggered: false, createdAt: new Date().toISOString() },
            ...prev,
          ]);
          pushToast({
            type: 'success',
            title: t(lang, `هشدار قیمت ${rule.symbol} ثبت شد`, `Price Alert Added for ${rule.symbol}`),
          });
        }}
        onDeleteAlert={(id) => setAlerts((prev) => prev.filter((x) => x.id !== id))}
        onClose={() => setAlertsOpen(false)}
      />

      <AiAnalyzeModal
        open={Boolean(aiAnalyzeReq)}
        request={aiAnalyzeReq}
        lang={lang}
        onClose={() => setAiAnalyzeReq(null)}
        onActionExecuted={(msg) => {
          pushToast({ type: 'success', title: msg });
          void refreshWalletState();
          void refreshGuardianData();
        }}
      />

      <EditPositionTpSlModal
        position={editingPos}
        lang={lang}
        onClose={() => setEditingPos(null)}
        onSave={handleUpdatePositionTpSl}
      />

      <SmartBundleModal
        open={bundleOpen}
        lang={lang}
        traders={bundleTraders.length ? bundleTraders : tradersCache}
        vaultFreeUsd={session?.copyVaultBalanceUsd ?? session?.vaultBalanceUsd ?? 100}
        onClose={() => setBundleOpen(false)}
        onActivateBundle={handleActivateSmartBundle}
      />

      <LiveChartModal
        token={chartTarget?.token || null}
        theme={theme}
        lang={lang}
        vaultFreeUsd={session?.radarVaultBalanceUsd ?? 50}
        onClose={() => setChartTarget(null)}
        onExecuteChartBuy={handleQuickScalp}
        onQuickScalp={
          chartTarget?.rawRadarToken
            ? () => setScalpToken(chartTarget.rawRadarToken || null)
            : undefined
        }
      />

      {strategyTarget && session && (
        <StrategyDrawer
          open={Boolean(strategyTarget)}
          lang={lang}
          trader={strategyTarget.trader}
          session={session}
          existingRule={strategyTarget.existingRule}
          prefillFromSim={strategyTarget.simPrefill}
          onClose={() => setStrategyTarget(null)}
          onSubmit={handleSaveCopyRule}
        />
      )}

      {scalpToken && session && (
        <QuickScalpModal
          open={Boolean(scalpToken)}
          lang={lang}
          token={scalpToken}
          vaultFreeUsd={session.radarVaultBalanceUsd ?? session.vaultBalanceUsd}
          onClose={() => setScalpToken(null)}
          onSubmit={handleQuickScalp}
        />
      )}

      {session && (
        <VaultTransferModal
          open={vaultModal.open}
          lang={lang}
          session={session}
          initialMode={vaultModal.mode}
          initialVault={vaultModal.vault}
          onClose={() => setVaultModal((prev) => ({ ...prev, open: false }))}
          onDeposit={handleDepositVault}
          onWithdraw={handleWithdrawVault}
          onTransfer={handleTransferVault}
        />
      )}

      <SubscriptionModal
        open={subModalOpen}
        lang={lang}
        user={authUser}
        connectedWalletAddress={session?.walletAddress}
        onClose={() => setSubModalOpen(false)}
        onOpenAuth={() => {
          setSubModalOpen(false);
          setAuthInitialMode('register');
          setScreenView('auth');
        }}
        onSubscribed={() => {
          void refreshAuthUser();
          pushToast({
            type: 'success',
            title: t(lang, 'اشتراک ویژه با موفقیت فعال شد!', 'Pro Subscription Activated!'),
          });
        }}
      />

      <BotConsentAndEngineModal
        open={botConsentOpen}
        lang={lang}
        session={session}
        activeRulesCount={activeRulesCount}
        aiEngineLabel={aiCouncilEngineInfo.label}
        aiEngineIsReal={aiCouncilEngineInfo.isReal}
        busy={botConsentBusy}
        onClose={() => setBotConsentOpen(false)}
        onConfirmAndStart={handleConfirmBotConsentAndStart}
        onOpenAiSettings={() => openSettingsSection('ai_council')}
      />

      <CurrencyCalculatorModal lang={lang} />

      <ToastHost toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))} />
    </TomanProvider>
  );
}
