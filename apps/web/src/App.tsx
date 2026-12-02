import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Info,
  LogIn,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type { LookId } from './components/AppearanceModal';
import { AppInlineTabLoader, AppSplashLoader } from './components/AppSplashLoader';
import { FloatingAiChat } from './components/FloatingAiChat';
import { FloatingToastHost } from './components/FloatingToastHost';
import { Layout, type UiMode } from './components/Layout';
import { LiveVerificationModal } from './components/LiveVerificationModal';
import { QuickLauncherModal } from './components/QuickWidgetsBar';
import type { ExchangeMarket } from './components/SymbolPickerModal';
import { apiFetch, ApiError, setStoredToken } from './lib/api';
import { setLiveUsdtIrt } from './lib/format';
import type { Lang } from './lib/i18n';
import { restoreTerminalSessionState } from './lib/multichart-state';
import { pushFloatingToast } from './lib/toast';
import { APP_VERSION } from './lib/version';
import { getTelegramWebApp, initTelegramMiniApp, isInsideTelegramMiniApp } from './lib/telegram';
import {
  getNativeBridge,
  isAndroidNativeApp,
  registerAndroidDeviceWithBackend,
  startAndroidForegroundNotificationLoop,
  syncNativeAuthSession,
  triggerNativeHaptic,
} from './lib/mobile-bridge';
import {
  connectAndPersistAllTrustWallets,
  isMobileWalletPlatform,
  launchTrustWalletUrl,
  requestTrustWalletDappHandoff,
  type TrustWalletDappHandoff,
} from './lib/trustwallet';
import type { AuthUserInfo, DashboardPayload, NavTab, SiteMaintenanceInfo, UserPopupMessage } from './lib/types';

const AuthPage = lazy(() => import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const OverviewPage = lazy(() => import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const CompleteProfileGate = lazy(() => import('./components/CompleteProfileGate').then((m) => ({ default: m.CompleteProfileGate })));
const AdminSecuritySetupGate = lazy(() => import('./components/AdminSecuritySetupGate').then((m) => ({ default: m.AdminSecuritySetupGate })));
const OnboardingAcademyModal = lazy(() => import('./components/OnboardingAcademyModal').then((m) => ({ default: m.OnboardingAcademyModal })));
const PwaInstallModal = lazy(() => import('./components/PwaInstallModal').then((m) => ({ default: m.PwaInstallModal })));
const SupportModal = lazy(() => import('./components/SupportModal').then((m) => ({ default: m.SupportModal })));
const TrustWalletDirectModal = lazy(() => import('./components/TrustWalletDirectModal').then((m) => ({ default: m.TrustWalletDirectModal })));
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const AiChatPage = lazy(() => import('./pages/AiChatPage').then((m) => ({ default: m.AiChatPage })));
const CopyConnectPage = lazy(() => import('./pages/CopyConnectPage').then((m) => ({ default: m.CopyConnectPage })));
const DexTrustPage = lazy(() => import('./pages/DexTrustPage').then((m) => ({ default: m.DexTrustPage })));
const FaqPage = lazy(() => import('./pages/FaqPage').then((m) => ({ default: m.FaqPage })));
const MarketsPage = lazy(() => import('./pages/MarketsPage').then((m) => ({ default: m.MarketsPage })));
const MyAiPage = lazy(() => import('./pages/MyAiPage').then((m) => ({ default: m.MyAiPage })));
const PortfolioPage = lazy(() => import('./pages/PortfolioPage').then((m) => ({ default: m.PortfolioPage })));
const RadarLabPage = lazy(() => import('./pages/RadarLabPage').then((m) => ({ default: m.RadarLabPage })));
const ServicesPage = lazy(() => import('./pages/ServicesPage').then((m) => ({ default: m.ServicesPage })));
const SubscriptionPage = lazy(() => import('./pages/SubscriptionPage').then((m) => ({ default: m.SubscriptionPage })));
const TerminalPage = lazy(() => import('./pages/TerminalPage').then((m) => ({ default: m.TerminalPage })));
const VerifyCardPage = lazy(() => import('./pages/VerifyCardPage').then((m) => ({ default: m.VerifyCardPage })));
const WeeklyCardPage = lazy(() => import('./pages/WeeklyCardPage').then((m) => ({ default: m.WeeklyCardPage })));
const WalletBotWorkspace = lazy(() => import('./walletbot/App'));

function safeLsGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeLsSet(key: string, val: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, val);
  } catch {}
}

function safeSsGet(key: string): string | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSsSet(key: string, val: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(key, val);
  } catch {}
}

function applyLookToRoot(look: LookId) {
  const root = document.documentElement;
  root.setAttribute('data-theme', look);
  const isLight = look === 'paper';
  root.classList.toggle('theme-light', isLight);
  root.classList.toggle('dark', !isLight);
  root.style.colorScheme = isLight ? 'light' : 'dark';
  safeLsSet('dollarino_look', look);
  safeLsSet('dollarino_theme', isLight ? 'light' : 'dark');
}

export function App() {
  const [isSidePanelEmbed] = useState<boolean>(() => {
    const qp = new URLSearchParams(window.location.search);
    if (qp.get('embed') === 'sidepanel' || qp.get('simple_only') === '1') {
      safeSsSet('dollarino_embed_sidepanel', '1');
      return true;
    }
    return safeSsGet('dollarino_embed_sidepanel') === '1';
  });
  const [lang, setLang] = useState<Lang>(() => (safeLsGet('dollarino_lang') === 'en' ? 'en' : 'fa'));
  const [look, setLook] = useState<LookId>(() => {
    const saved = safeLsGet('dollarino_look');
    if (saved === 'paper' || saved === 'cosmic') return saved;
    if (saved === 'obsidian' || saved === 'midnight') return 'cosmic';
    return 'paper';
  });
  const [uiMode, setUiMode] = useState<UiMode>(() => {
    const qp = new URLSearchParams(window.location.search);
    if (qp.get('embed') === 'sidepanel' || qp.get('simple_only') === '1' || qp.get('ui_mode') === 'simple' || safeSsGet('dollarino_embed_sidepanel') === '1') {
      return 'simple';
    }
    const saved = safeLsGet('dollarino_ui_mode');
    if (saved === 'simple' || saved === 'pro') return saved;
    return 'simple';
  });

  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [publicScreen, setPublicScreen] = useState<'landing' | 'auth'>(() => {
    const qp = new URLSearchParams(window.location.search);
    return qp.get('auth_screen') === '1' || qp.get('tw_signup') === '1' || qp.get('embed') === 'sidepanel' ? 'auth' : 'landing';
  });
  const [authMode, setAuthMode] = useState<'login' | 'register'>(() => {
    const qp = new URLSearchParams(window.location.search);
    return qp.get('auth_mode') === 'login' ? 'login' : 'register';
  });
  const [pending2faToken, setPending2faToken] = useState<string | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  const [academyOpen, setAcademyOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(() => {
    const qp = new URLSearchParams(window.location.search);
    return qp.get('install') === '1' || qp.get('install') === 'true';
  });
  const [walletConnecting, setWalletConnecting] = useState(false);
  const [twModalOpen, setTwModalOpen] = useState(false);
  const [twHandoff, setTwHandoff] = useState<TrustWalletDappHandoff | null>(null);
  const [twMobileLaunched, setTwMobileLaunched] = useState(false);
  const [twModalError, setTwModalError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const qp = new URLSearchParams(window.location.search);
    const tab = qp.get('tab');
    const quick = qp.get('quick');
    if (quick === 'dex' || tab === 'dex') return 'dex';
    if (quick === 'report') return 'portfolio';
    if (tab === 'sniper') {
      safeSsSet('dollarino_copy_subtab', 'sniper');
      return 'copy';
    }
    if (tab === 'cards') return 'card';
    if (
      tab &&
      [
        'overview',
        'aichat',
        'myai',
        'terminal',
        'quantdesk',
        'markets',
        'dex',
        'vaults',
        'whales',
        'compound',
        'dexradar',
        'shield',
        'coworker',
        'radar',
        'copy',
        'portfolio',
        'services',
        'card',
        'pricing',
        'faq',
        'admin',
      ].includes(tab)
    ) {
      return tab as NavTab;
    }
    return 'overview';
  });
  const [quickAction, setQuickAction] = useState<string | null>(() => {
    const q = new URLSearchParams(window.location.search).get('quick');
    return q === 'bot-toggle' || q === 'kill-switch' ? q : null;
  });
  const [marketType, setMarketType] = useState<'SPOT' | 'FUTURES'>('FUTURES');
  const [terminalSymbol, setTerminalSymbol] = useState<string>(
    () => restoreTerminalSessionState('BTCUSDT', '15m').symbol
  );
  const [terminalTradeOverlay, setTerminalTradeOverlay] = useState<import('./lib/types').TerminalTradeOverlay | null>(null);
  const [marketFocusSymbol, setMarketFocusSymbol] = useState<string | null>(null);
  const [marketFocusNonce, setMarketFocusNonce] = useState(0);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [markets, setMarkets] = useState<ExchangeMarket[]>([]);
  const [siteMaintenance, setSiteMaintenance] = useState<SiteMaintenanceInfo | null>(null);
  const [maintenanceAdminBypass, setMaintenanceAdminBypass] = useState(false);
  const [popupAckBusy, setPopupAckBusy] = useState(false);
  const [globalLiveVerifyOpen, setGlobalLiveVerifyOpen] = useState(false);

  useEffect(() => {
    const onOpenLiveVerify = () => setGlobalLiveVerifyOpen(true);
    window.addEventListener('dollarino:open-live-verify', onOpenLiveVerify);
    return () => window.removeEventListener('dollarino:open-live-verify', onOpenLiveVerify);
  }, []);

  useEffect(() => {
    const onRequireRiskTerms = (ev: Event) => {
      const detail = (ev as CustomEvent<{ routed?: boolean }>).detail;
      if (detail?.routed) return;
      if (activeTab !== 'overview') {
        setActiveTab('overview');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('dollarino:require-risk-terms', { detail: { routed: true } }));
        }, 80);
      }
    };
    window.addEventListener('dollarino:require-risk-terms', onRequireRiskTerms);
    return () => window.removeEventListener('dollarino:require-risk-terms', onRequireRiskTerms);
  }, [activeTab]);

  const checkSiteStatus = useCallback(async () => {
    try {
      const res = await apiFetch<{ ok?: boolean; maintenance?: SiteMaintenanceInfo }>('/api/public/site-status');
      if (res?.maintenance) {
        setSiteMaintenance(res.maintenance);
      }
    } catch {
      // ignore transient offline
    }
  }, []);

  useEffect(() => {
    void checkSiteStatus();
    const iv = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void checkSiteStatus();
    }, 60_000);
    const onMaintEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<SiteMaintenanceInfo> & { maintenance?: boolean }>).detail;
      setSiteMaintenance((prev) => ({
        enabled: true,
        titleFa: detail?.titleFa || prev?.titleFa || 'سایت در حال بروزرسانی فنی است',
        titleEn: detail?.titleEn || prev?.titleEn || 'Scheduled Platform Maintenance',
        messageFa: detail?.messageFa || prev?.messageFa || 'پلتفرم دلارینو موقتاً در حال بروزرسانی است.',
        messageEn: detail?.messageEn || prev?.messageEn || 'Dollarino is temporarily under maintenance.',
        eta: detail?.eta ?? prev?.eta ?? '',
        updatedAt: prev?.updatedAt ?? null,
      }));
    };
    window.addEventListener('dollarino:site-maintenance', onMaintEvent);
    return () => {
      clearInterval(iv);
      window.removeEventListener('dollarino:site-maintenance', onMaintEvent);
    };
  }, [checkSiteStatus]);

  const acknowledgePopup = useCallback(async (popup: UserPopupMessage, targetRoute?: string | null) => {
    setPopupAckBusy(true);
    try {
      await apiFetch(`/api/trading/popups/${popup.id}/ack`, { method: 'POST' }).catch(() => {});
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              pendingPopups: (prev.pendingPopups || []).filter((p) => p.id !== popup.id),
            }
          : prev
      );
      if (targetRoute) {
        const mapped = targetRoute === 'subscription' ? 'pricing' : targetRoute;
        const allowed: NavTab[] = ['overview', 'aichat', 'myai', 'terminal', 'markets', 'dex', 'radar', 'copy', 'portfolio', 'services', 'card', 'pricing', 'faq', 'admin'];
        if (allowed.includes(mapped as NavTab)) {
          setActiveTab(mapped as NavTab);
        }
      }
    } finally {
      setPopupAckBusy(false);
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (user && !isSidePanelEmbed) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', activeTab);
        window.history.replaceState(null, '', url.pathname + url.search);
      } catch {
        // ignore history errors in sandboxed frames
      }
    }
  }, [activeTab, user, isSidePanelEmbed]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('dir', lang === 'fa' ? 'rtl' : 'ltr');
    root.setAttribute('lang', lang);
    try {
      localStorage.setItem('dollarino_lang', lang);
    } catch {
      // ignore storage errors
    }
  }, [lang]);
  const [verifyCardId, setVerifyCardId] = useState<string | null>(() => {
    const m = window.location.pathname.match(/^\/verify-card\/([A-Za-z0-9_-]+)/);
    return m?.[1] ?? null;
  });

  useEffect(() => {
    applyLookToRoot(look);
    getNativeBridge()?.setStatusBarStyle?.(look !== 'paper');
  }, [look]);

  useEffect(() => {
    initTelegramMiniApp(look === 'paper' ? '#F3F7FF' : '#040917');
  }, [look]);

  useEffect(() => {
    if (!isAndroidNativeApp()) return;
    const stopLoop = startAndroidForegroundNotificationLoop((tab) => {
      setActiveTab(tab);
    });
    window.__dollarinoHandleAndroidBack = () => {
      if (supportOpen) {
        setSupportOpen(false);
        return true;
      }
      if (academyOpen) {
        setAcademyOpen(false);
        return true;
      }
      if (installOpen) {
        setInstallOpen(false);
        return true;
      }
      if (twModalOpen) {
        setTwModalOpen(false);
        return true;
      }
      if (user && activeTab !== 'overview') {
        setActiveTab('overview');
        triggerNativeHaptic('light');
        return true;
      }
      if (!user && publicScreen === 'auth') {
        setPublicScreen('landing');
        return true;
      }
      return false;
    };
    return () => {
      stopLoop();
      delete window.__dollarinoHandleAndroidBack;
    };
  }, [supportOpen, academyOpen, installOpen, twModalOpen, user, activeTab, publicScreen]);

  useEffect(() => {
    if (!user || !isAndroidNativeApp()) return;
    syncNativeAuthSession({ id: user.id, username: user.username });
    void registerAndroidDeviceWithBackend();
  }, [user?.id]);

  useEffect(() => {
    if (!user || Boolean(user.must_change_credentials) || isSidePanelEmbed) return;
    const qp = new URLSearchParams(window.location.search);
    if (qp.get('tw_autoconnect') === '1') return;
    const hasTw = Boolean(
      user.trust_wallet_address || user.trust_wallet_tron || user.trust_wallet_solana || user.trust_wallet_ton
    );
    const seenKey = `dollarino_academy_done_${user.id}`;
    if (!hasTw && !localStorage.getItem(seenKey) && activeTab !== 'admin') {
      setAcademyOpen(true);
    }
  }, [user, activeTab, isSidePanelEmbed]);

  const handleSetLang = (l: Lang) => {
    setLang(l);
    localStorage.setItem('dollarino_lang', l);
  };

  const handleSetUiMode = (next: UiMode) => {
    if (isSidePanelEmbed) {
      setUiMode('simple');
      return;
    }
    setUiMode(next);
    localStorage.setItem('dollarino_ui_mode', next);
    if (user) {
      void apiFetch('/api/auth/ui-preferences', {
        method: 'PATCH',
        body: JSON.stringify({ uiMode: next }),
      }).catch(() => {});
    }
  };

  const handleSelectLook = (next: LookId) => {
    setLook(next);
    applyLookToRoot(next);
  };

  const handleToggleDaylight = () => {
    handleSelectLook(look === 'paper' ? 'cosmic' : 'paper');
  };

  const loadSessionAndDashboard = useCallback(async () => {
    try {
      setAuthError(null);
      const urlParams = new URLSearchParams(window.location.search);
      const tgLoginToken = urlParams.get('tg_login');
      const tgWidgetHash = urlParams.get('hash');
      const tgWidgetId = urlParams.get('id');
      const googleToken = urlParams.get('google_token') || urlParams.get('auth_token');
      const google2fa = urlParams.get('google_2fa') || urlParams.get('twofa_token');
      const googleError = urlParams.get('google_error') || urlParams.get('auth_error');

      if (googleError) {
        setAuthError(googleError);
        setPublicScreen('auth');
        setAuthMode('login');
        urlParams.delete('google_error');
        urlParams.delete('auth_error');
        const nextQuery = urlParams.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`);
      } else if (google2fa) {
        setPending2faToken(google2fa);
        setPublicScreen('auth');
        setAuthMode('login');
        urlParams.delete('google_2fa');
        urlParams.delete('twofa_token');
        const nextQuery = urlParams.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`);
      } else if (googleToken) {
        setStoredToken(googleToken);
        urlParams.delete('google_token');
        urlParams.delete('auth_token');
        const nextQuery = urlParams.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`);
      } else if (tgLoginToken) {
        const magicRes = await apiFetch<{ token?: string; user?: AuthUserInfo; requires2fa?: boolean; challengeToken?: string }>('/api/auth/telegram-magic-login', {
          method: 'POST',
          body: JSON.stringify({ token: tgLoginToken }),
        });
        urlParams.delete('tg_login');
        urlParams.delete('install');
        const nextQuery = urlParams.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`);
        if (magicRes.requires2fa && magicRes.challengeToken) {
          setPending2faToken(magicRes.challengeToken);
          setPublicScreen('auth');
          setAuthMode('login');
          setUser(null);
          setDashboard(null);
          return;
        }
        if (magicRes.token) setStoredToken(magicRes.token);
      } else if (tgWidgetHash && tgWidgetId) {
        const widgetPayload: Record<string, string> = {};
        for (const k of ['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date', 'hash']) {
          const v = urlParams.get(k);
          if (v) widgetPayload[k] = v;
        }
        const widgetRes = await apiFetch<{ token?: string; user?: AuthUserInfo; requires2fa?: boolean; challengeToken?: string }>('/api/auth/telegram-login-widget', {
          method: 'POST',
          body: JSON.stringify(widgetPayload),
        });
        for (const k of ['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date', 'hash']) {
          urlParams.delete(k);
        }
        const nextQuery = urlParams.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`);
        if (widgetRes.requires2fa && widgetRes.challengeToken) {
          setPending2faToken(widgetRes.challengeToken);
          setPublicScreen('auth');
          setAuthMode('login');
          setUser(null);
          setDashboard(null);
          return;
        }
        if (widgetRes.token) setStoredToken(widgetRes.token);
      }

      let me: { user: AuthUserInfo } | null = null;
      const sess = await apiFetch<{ authenticated: boolean; user: AuthUserInfo | null }>('/api/auth/session');
      if (sess.authenticated && sess.user) {
        me = { user: sess.user };
      } else if (isInsideTelegramMiniApp()) {
        const tg = getTelegramWebApp();
        if (tg?.initData) {
          const authRes = await apiFetch<{ token?: string; user?: AuthUserInfo; requires2fa?: boolean; challengeToken?: string }>('/api/auth/telegram-webapp', {
            method: 'POST',
            body: JSON.stringify({ initData: tg.initData }),
          });
          if (authRes.requires2fa && authRes.challengeToken) {
            setPending2faToken(authRes.challengeToken);
            setPublicScreen('auth');
            setAuthMode('login');
            setUser(null);
            setDashboard(null);
            return;
          }
          if (authRes.token && authRes.user) {
            setStoredToken(authRes.token);
            me = { user: authRes.user };
          }
        }
      }
      if (!me) {
        setUser(null);
        setDashboard(null);
        return;
      }
      setUser(me.user);
      if (me.user.role?.toLowerCase() !== 'owner' && me.user.role?.toLowerCase() !== 'admin') {
        setMaintenanceAdminBypass(false);
      }
      if ((me.user.role === 'owner' || me.user.role === 'admin') && Boolean(me.user.must_change_credentials)) {
        setDashboard(null);
        return;
      }
      if (isSidePanelEmbed) {
        setUiMode('simple');
      } else if (me.user.ui_mode === 'simple' || me.user.ui_mode === 'pro') {
        setUiMode(me.user.ui_mode);
        localStorage.setItem('dollarino_ui_mode', me.user.ui_mode);
      }
      const dashPromise = apiFetch<DashboardPayload>('/api/trading/dashboard');
      const futuresMktsPromise = apiFetch<{ markets: ExchangeMarket[] }>('/api/trading/markets?marketType=FUTURES').catch(() => ({ markets: [] }));
      const dash = await dashPromise;
      if (dash.iranRate?.usdtIrt) {
        setLiveUsdtIrt(dash.iranRate.usdtIrt, dash.iranRate.source);
      } else {
        apiFetch<{ usdtIrt?: number; source?: string }>('/api/public/usdt-irt-rate')
          .then((r) => {
            if (r?.usdtIrt) setLiveUsdtIrt(r.usdtIrt, r.source);
          })
          .catch(() => {});
      }
      const activeMkt: 'SPOT' | 'FUTURES' = dash.config?.market_type === 'SPOT' ? 'SPOT' : 'FUTURES';
      setMarketType(activeMkt);
      setDashboard(dash);
      if (dash.config?.symbol) setTerminalSymbol((prev) => prev || dash.config.symbol);
      void (activeMkt === 'FUTURES'
        ? futuresMktsPromise
        : apiFetch<{ markets: ExchangeMarket[] }>('/api/trading/markets?marketType=SPOT').catch(() => ({ markets: [] }))
      ).then((mkts) => {
        if (mkts.markets.length) setMarkets(mkts.markets);
      });
    } catch (err) {
      setUser(null);
      setDashboard(null);
      const msg = err instanceof Error ? err.message : '';
      if (msg && !msg.includes('Authentication required')) setAuthError(msg);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    void loadSessionAndDashboard();
  }, [loadSessionAndDashboard]);

  useEffect(() => {
    const onTokenUpdated = () => {
      void loadSessionAndDashboard();
    };
    const on2faRequired = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tempToken?: string }>).detail;
      if (detail?.tempToken) {
        setPending2faToken(detail.tempToken);
        setPublicScreen('auth');
      }
    };
    window.addEventListener('dollarino:auth-token-updated', onTokenUpdated);
    window.addEventListener('dollarino:auth-2fa-required', on2faRequired);
    return () => {
      window.removeEventListener('dollarino:auth-token-updated', onTokenUpdated);
      window.removeEventListener('dollarino:auth-2fa-required', on2faRequired);
    };
  }, [loadSessionAndDashboard]);

  // Deploy-parity guard: the Pages frontend and the Worker API are deployed separately.
  // When the Worker still runs an older build, brand-new routes 404
  // (e.g. `/api/trading/accept-risk-terms`) and the UI silently looks broken.
  // Detect it early, tell the user precisely what to do, and self-heal once.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const health = await apiFetch<{ ok?: boolean; version?: string }>('/api/health');
        if (cancelled) return;
        const apiVersion = String(health?.version ?? '').trim();
        if (!apiVersion || apiVersion === APP_VERSION) return;

        const bannerKey = `dollarino_api_version_mismatch_${apiVersion}`;
        if (safeSsGet(bannerKey) === '1') return;
        safeSsSet(bannerKey, '1');

        const payload = {
          uiVersion: APP_VERSION,
          apiVersion,
          message: lang === 'fa'
            ? `سرویس API روی نسخه ${apiVersion} است ولی رابط کاربری ${APP_VERSION} — بخشی از قابلیت‌ها ۴۰۴ می‌دهند.`
            : `API service is on ${apiVersion} while the UI is ${APP_VERSION} — some features will 404.`,
        };
        console.warn('[dollarino] deploy parity mismatch', payload);

        pushFloatingToast(
          lang === 'fa'
            ? `نسخه سرور (${apiVersion}) با رابط کاربری (${APP_VERSION}) هم‌خوان نیست. برای رفع موقت، حافظه نهان را پاک کنید یا اپراتور باید Worker را دوباره دیپلوی کند.`
            : `Server build (${apiVersion}) does not match the UI (${APP_VERSION}). Hard-refresh, or the operator must redeploy the Worker.`,
          'warn',
          9000,
          {
            label: lang === 'fa' ? 'بروزرسانی اپ' : 'Reload app',
            onClick: () => {
              if ('caches' in window) {
                void window.caches.keys().then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))));
              }
              for (const reg of [navigator.serviceWorker?.controller]) reg?.postMessage?.({ type: 'SKIP_WAITING' });
              window.location.reload();
            },
          }
        );
      } catch {
        // `/api/health` itself failing means the Worker/Pages proxy is unreachable;
        // login and dashboard calls already surface that error.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lang]);

  const hasActivePositionsRef = useRef(false);
  const lastTickSigRef = useRef('');
  useEffect(() => {
    hasActivePositionsRef.current = Boolean(
      dashboard &&
        (dashboard.openTrades.length > 0 ||
          dashboard.dexTrades?.some((d) => d.status === 'OPEN') ||
          dashboard.smartCopyPositions?.some((p) => p.status === 'OPEN') ||
          dashboard.perpOrders?.some((o) => o.status !== 'CLOSED' && o.status !== 'CANCELLED'))
    );
  }, [dashboard]);

  useEffect(() => {
    if (!user || Boolean(user.must_change_credentials)) return;
    let cancelled = false;
    let tickInFlight = false;
    let tickTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleTick = () => {
      if (cancelled) return;
      const delayMs = hasActivePositionsRef.current ? 12_000 : 60_000;
      tickTimer = setTimeout(() => {
        if (cancelled) return;
        if (tickInFlight || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) {
          scheduleTick();
          return;
        }
        tickInFlight = true;
        void apiFetch<{
          ok: boolean;
          tradingMode?: 'PAPER' | 'LIVE';
          balance?: DashboardPayload['balance'];
          openTrades?: DashboardPayload['openTrades'];
          dexTrades?: DashboardPayload['dexTrades'];
          smartCopyPositions?: DashboardPayload['smartCopyPositions'];
          perpOrders?: DashboardPayload['perpOrders'];
          totalUnrealizedPnl?: number;
          liveAccounting?: {
            freeBalanceUsd: number;
            lockedMarginUsd: number;
            unrealizedPnlUsd: number;
            totalEquityUsd: number;
            openPositionsCount: number;
            byMode: Record<'futures' | 'spot' | 'dex' | 'sniper' | 'copy', { openCount: number; lockedUsd: number; unrealizedPnlUsd: number }>;
          };
        }>('/api/trading/live-ticks?poll=1')
          .then((t) => {
            if (cancelled || !t?.ok) return;
            const sig = JSON.stringify([
              t.balance?.free,
              t.balance?.total,
              t.liveAccounting?.totalEquityUsd ?? 0,
              t.totalUnrealizedPnl ?? 0,
              t.openTrades?.length ?? 0,
              t.dexTrades?.length ?? 0,
              t.smartCopyPositions?.length ?? 0,
              t.perpOrders?.length ?? 0,
            ]);
            const hasAny =
              (t.openTrades?.length ?? 0) > 0 ||
              (t.dexTrades?.length ?? 0) > 0 ||
              (t.smartCopyPositions?.length ?? 0) > 0 ||
              (t.perpOrders?.length ?? 0) > 0;
            if (!hasAny && sig === lastTickSigRef.current) return;
            lastTickSigRef.current = sig;
            setDashboard((prev) => {
              if (!prev) return prev;
              const la = t.liveAccounting;
              const nextPortfolio =
                prev.portfolioBreakdown && la
                  ? {
                      ...prev.portfolioBreakdown,
                      freeBalanceUsd: la.freeBalanceUsd,
                      lockedMarginUsd: la.lockedMarginUsd,
                      unrealizedPnlUsd: la.unrealizedPnlUsd,
                      totalEquityUsd: la.totalEquityUsd,
                      openPositionsCount: la.openPositionsCount,
                      totalOpenCount: la.openPositionsCount,
                      modes: {
                        futures: { ...prev.portfolioBreakdown.modes.futures, ...la.byMode.futures },
                        spot: { ...prev.portfolioBreakdown.modes.spot, ...la.byMode.spot },
                        dex: { ...prev.portfolioBreakdown.modes.dex, ...la.byMode.dex },
                        sniper: { ...prev.portfolioBreakdown.modes.sniper, ...la.byMode.sniper },
                        copy: { ...prev.portfolioBreakdown.modes.copy, ...la.byMode.copy },
                      },
                    }
                  : prev.portfolioBreakdown;
              const pendingReservedKeep = Math.max(
                0,
                Number(prev.capitalSummary?.pendingReservedUsd ?? prev.portfolioBreakdown?.pendingReservedUsd ?? 0)
              );
              const nextCapital =
                prev.capitalSummary && la
                  ? (() => {
                      const nextUsedMargin = Number((la.lockedMarginUsd + pendingReservedKeep).toFixed(2));
                      return {
                        ...prev.capitalSummary,
                        walletFreeUsd: la.freeBalanceUsd,
                        walletTotalUsd: Number((la.freeBalanceUsd + la.lockedMarginUsd).toFixed(2)),
                        lockedMarginUsd: la.lockedMarginUsd,
                        pendingReservedUsd: pendingReservedKeep,
                        usedMarginUsd: nextUsedMargin,
                        remainingBudgetUsd: Number(
                          Math.max(
                            0,
                            Math.min(
                              la.freeBalanceUsd - pendingReservedKeep,
                              prev.capitalSummary.effectiveCapitalUsd - nextUsedMargin
                            )
                          ).toFixed(2)
                        ),
                      };
                    })()
                  : prev.capitalSummary;
              const nextWallet =
                prev.walletSummary && la && t.tradingMode === 'PAPER'
                  ? {
                      ...prev.walletSummary,
                      demoBalanceUsd: Number((la.freeBalanceUsd + la.lockedMarginUsd).toFixed(2)),
                    }
                  : prev.walletSummary;
              return {
                ...prev,
                balance: t.balance ?? prev.balance,
                openTrades: t.openTrades ?? prev.openTrades,
                dexTrades: t.dexTrades ?? prev.dexTrades,
                smartCopyPositions: t.smartCopyPositions ?? prev.smartCopyPositions,
                perpOrders: t.perpOrders ?? prev.perpOrders,
                portfolioBreakdown: nextPortfolio,
                capitalSummary: nextCapital,
                walletSummary: nextWallet,
                stats: {
                  ...prev.stats,
                  unrealizedPnl: t.totalUnrealizedPnl ?? prev.stats.unrealizedPnl,
                },
              };
            });
          })
          .catch(() => {})
          .finally(() => {
            tickInFlight = false;
            scheduleTick();
          });
      }, delayMs);
    };
    scheduleTick();

    const iv = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void apiFetch<DashboardPayload>('/api/trading/dashboard?lite=1')
        .then((d) => {
          if (d.iranRate?.usdtIrt) setLiveUsdtIrt(d.iranRate.usdtIrt, d.iranRate.source);
          setDashboard((prev) =>
            prev && (d.charts?.equityCurve?.length ?? 0) <= 2 && (prev.charts?.equityCurve?.length ?? 0) > 2
              ? { ...d, charts: prev.charts, mixerSnapshot: d.mixerSnapshot ?? prev.mixerSnapshot }
              : d
          );
        })
        .catch(() => {});
    }, 120_000);
    return () => {
      cancelled = true;
      if (tickTimer) clearTimeout(tickTimer);
      clearInterval(iv);
    };
  }, [user]);

  // Public Tether/Toman rate polling while unauthenticated (logged-in users already receive iranRate via /dashboard?lite=1)
  useEffect(() => {
    if (user) return;
    const pollRate = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void apiFetch<{ usdtIrt?: number; usdtIrr?: number; source?: string }>('/api/public/usdt-irt-rate')
        .then((r) => {
          if (r?.usdtIrt && r.usdtIrt >= 30_000) {
            setLiveUsdtIrt(r.usdtIrt, r.source);
          }
        })
        .catch(() => {});
    };
    const rateIv = setInterval(pollRate, 90_000);
    return () => clearInterval(rateIv);
  }, [user]);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setStoredToken(null);
    setUser(null);
    setDashboard(null);
    setPublicScreen('landing');
  };

  const handleTopbarStartStop = async () => {
    if (!dashboard) return;
    const prevState = dashboard.config.bot_state;
    const running = prevState.startsWith('RUNNING');
    const modeSelected =
      dashboard.tradingModeSelected === true || Number(dashboard.config.trading_mode_selected ?? 0) === 1;
    const riskAccepted = Boolean(dashboard.riskTermsAcceptedAt || user?.risk_terms_accepted_at);
    if (!running && (!modeSelected || !riskAccepted)) {
      setActiveTab('overview');
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('dollarino:require-risk-terms'));
      }, 60);
      return;
    }
    let parsedEngines: string[] = [];
    try {
      const raw = dashboard.config.active_engines_json ? JSON.parse(dashboard.config.active_engines_json) : [];
      if (Array.isArray(raw)) parsedEngines = raw.filter((x) => typeof x === 'string');
    } catch {
      parsedEngines = [];
    }
    if (!running && parsedEngines.length === 0) {
      setActiveTab('overview');
      pushFloatingToast(
        lang === 'fa'
          ? 'همه موتورها به‌صورت پیش‌فرض خاموش هستند؛ لطفاً ابتدا در پیشخوان حداقل یک موتور را انتخاب و روشن کنید.'
          : 'All engines start OFF by default. Please select and enable at least one engine in Overview first.',
        'warn',
        5000
      );
      return;
    }
    const optimisticState = running ? 'STOPPED' : dashboard.config.trading_mode === 'LIVE' ? 'RUNNING_LIVE' : 'RUNNING_PAPER';
    setDashboard((cur) => (cur ? { ...cur, config: { ...cur.config, bot_state: optimisticState } } : cur));
    try {
      if (running) {
        await apiFetch('/api/trading/bot/stop', { method: 'POST', body: JSON.stringify({ settleOpen: false }) });
        pushFloatingToast(
          lang === 'fa' ? '⏸ ربات معاملاتی متوقف شد' : '⏸ Trading bot stopped',
          'warn'
        );
      } else {
        await apiFetch('/api/trading/bot/start', {
          method: 'POST',
          body: JSON.stringify({
            scanScope: dashboard.config.scan_scope || 'ALL_MARKET',
            activeEngines: parsedEngines,
            acceptRiskTerms: true,
          }),
        });
        pushFloatingToast(
          lang === 'fa' ? 'ربات معاملاتی با موفقیت روشن شد' : 'Trading bot is now active',
          'success'
        );
      }
      await loadSessionAndDashboard();
    } catch (err) {
      setDashboard((cur) => (cur ? { ...cur, config: { ...cur.config, bot_state: prevState } } : cur));
      if (err instanceof ApiError && err.status === 403) {
        setActiveTab('overview');
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('dollarino:require-risk-terms'));
        }, 60);
        pushFloatingToast(err.message, 'warn');
      } else if (err instanceof ApiError && err.status === 402) {
        pushFloatingToast(
          err.message ||
            (lang === 'fa'
              ? 'حساب واقعی نیازمند تسویه کارمزد ۳٪ سودهای قبلی است (دمو رایگان است).'
              : 'Live mode requires settling overdue 3% profit-share fees (Demo stays free).'),
          'warn'
        );
        setActiveTab('pricing');
      } else {
        pushFloatingToast(err instanceof Error ? err.message : 'Action failed', 'error');
      }
    }
  };

  const handleKillSwitch = async () => {
    await apiFetch('/api/trading/bot/kill-switch', { method: 'POST' });
    await loadSessionAndDashboard();
  };

  const handleDirectConnectWallet = useCallback(async () => {
    setWalletConnecting(true);
    setTwModalError(null);
    try {
      const res = await connectAndPersistAllTrustWallets();
      await loadSessionAndDashboard();
      setTwModalOpen(false);
      setAcademyOpen(false);
      pushFloatingToast(
        lang === 'fa'
          ? `کیف‌پول Trust Wallet به تمام شبکه‌ها متصل شد: ${res.connectedFamilies.join(' + ')}`
          : `Trust Wallet connected across all chains: ${res.connectedFamilies.join(' + ')}`,
        'success',
        5500
      );
      setActiveTab('dex');
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (code === 'USER_REJECTED') {
        pushFloatingToast(
          lang === 'fa'
            ? 'درخواست اتصال در کیف‌پول تایید نشد؛ برای اتصال دوباره دکمه ولت را بزنید.'
            : 'Wallet connection request was rejected. Tap Wallet to retry.',
          'warn',
          5000,
          { label: lang === 'fa' ? 'مدیریت Trust Wallet' : 'Trust Wallet', onClick: () => setActiveTab('dex') }
        );
        setTwModalError(
          lang === 'fa'
            ? 'اتصال توسط کاربر لغو شد — دکمه «اتصال افزونه مرورگر» یا «باز کردن Trust Wallet» را بزنید.'
            : 'Connection was canceled — retry browser wallet or open Trust Wallet App.'
        );
      } else {
        try {
          const handoff = await requestTrustWalletDappHandoff();
          setTwHandoff(handoff);
          const mobile = isMobileWalletPlatform();
          setTwMobileLaunched(mobile);
          setTwModalOpen(true);
          if (mobile) {
            launchTrustWalletUrl(handoff.universalLink, handoff.deepLink);
          }
        } catch (handoffErr) {
          setTwHandoff(null);
          setTwMobileLaunched(false);
          setTwModalError(handoffErr instanceof Error ? handoffErr.message : 'Unable to start Trust Wallet link');
          setTwModalOpen(true);
        }
      }
    } finally {
      setWalletConnecting(false);
    }
  }, [lang, loadSessionAndDashboard]);

  // Auto-connect ALL chains when opened via Trust Wallet DApp handoff (`?tw_autoconnect=1`)
  useEffect(() => {
    if (!user) return;
    const qp = new URLSearchParams(window.location.search);
    if (qp.get('tw_autoconnect') !== '1') return;

    qp.delete('tw_autoconnect');
    const qs = qp.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    setAcademyOpen(false);

    let cancelled = false;
    void (async () => {
      setWalletConnecting(true);
      await new Promise((r) => setTimeout(r, 260));
      if (cancelled) return;
      try {
        const res = await connectAndPersistAllTrustWallets();
        if (cancelled) return;
        await loadSessionAndDashboard();
        pushFloatingToast(
          lang === 'fa'
            ? `تمامی آدرس‌های کیف‌پول Trust Wallet متصل شد: ${res.connectedFamilies.join(' + ')}`
            : `Trust Wallet connected across all chains: ${res.connectedFamilies.join(' + ')}`,
          'success',
          5500
        );
        setActiveTab('dex');
      } catch {
        if (!cancelled) setActiveTab('dex');
      } finally {
        if (!cancelled) setWalletConnecting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, lang, loadSessionAndDashboard]);

  const handleChangeMarketType = useCallback(async (nextMkt: 'SPOT' | 'FUTURES') => {
    setMarketType(nextMkt);
    const mkts = await apiFetch<{ markets: ExchangeMarket[] }>(`/api/trading/markets?marketType=${nextMkt}`).catch(() => ({ markets: [] }));
    if (mkts.markets.length) setMarkets(mkts.markets);
  }, []);

  const openTerminalWithSymbol = (
    sym?: string,
    mkt?: 'SPOT' | 'FUTURES',
    overlay?: import('./lib/types').TerminalTradeOverlay | null
  ) => {
    if (sym) setTerminalSymbol(sym);
    if (overlay !== undefined) setTerminalTradeOverlay(overlay);
    else if (sym) setTerminalTradeOverlay(null);
    if (mkt && mkt !== marketType) void handleChangeMarketType(mkt);
    setActiveTab('terminal');
  };

  const openMarketsWithSymbol = (sym: string) => {
    setTerminalSymbol(sym);
    setMarketFocusSymbol(sym);
    setMarketFocusNonce((n) => n + 1);
    setActiveTab('markets');
  };

  if (verifyCardId) {
    return (
      <Suspense fallback={<AppSplashLoader lang={lang} stage="card" />}>
        <VerifyCardPage
          cardId={verifyCardId}
          lang={lang}
          onBackHome={() => {
            window.history.pushState({}, '', '/');
            setVerifyCardId(null);
          }}
        />
      </Suspense>
    );
  }

  if (!authChecked) {
    return <AppSplashLoader lang={lang} stage="auth" />;
  }

  const isAdminSession = Boolean(
    user && (user.role?.toLowerCase() === 'owner' || user.role?.toLowerCase() === 'admin')
  );
  const maintenanceBlocked = Boolean(
    siteMaintenance?.enabled && !isAdminSession && !maintenanceAdminBypass
  );

  if (maintenanceBlocked) {
    const isFa = lang === 'fa';
    return (
      <div
        dir={isFa ? 'rtl' : 'ltr'}
        className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-canvas text-main relative overflow-hidden"
      >
        <div className="max-w-lg w-full panel rounded-3xl p-6 sm:p-8 border border-amber-500/35 shadow-2xl space-y-5 text-center relative z-10">
          <div className="w-16 h-16 rounded-3xl bg-amber-500/15 border border-amber-500/35 text-amber-400 grid place-items-center mx-auto shadow-lg">
            <Wrench className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/15 text-loss text-[11px] font-black border border-rose-500/30">
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>{isFa ? 'حالت تعمیرات و بروزرسانی' : 'Scheduled Maintenance Mode'}</span>
            </span>
            <h1 className="font-display font-black text-xl sm:text-2xl text-main">
              {isFa ? siteMaintenance?.titleFa : siteMaintenance?.titleEn}
            </h1>
            <p className="text-xs sm:text-sm text-sub leading-relaxed whitespace-pre-line">
              {isFa ? siteMaintenance?.messageFa : siteMaintenance?.messageEn}
            </p>
            {siteMaintenance?.eta && (
              <div className="surface-soft rounded-2xl px-4 py-2.5 border hairline text-xs font-bold text-amber-400 inline-block">
                {isFa ? 'زمان تخمینی بازگشت: ' : 'Estimated Return: '}
                <span>{siteMaintenance.eta}</span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={async () => {
                await checkSiteStatus();
                await loadSessionAndDashboard();
              }}
              className="px-4 py-2.5 rounded-xl btn-cobalt text-xs font-black inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isFa ? 'بررسی مجدد وضعیت سایت' : 'Check Status Again'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetLang(isFa ? 'en' : 'fa')}
              className="px-3.5 py-2.5 rounded-xl surface-soft border hairline text-xs font-bold text-main"
            >
              {isFa ? 'English' : 'فارسی'}
            </button>
          </div>
          <div className="pt-3 border-t hairline flex flex-wrap items-center justify-between gap-2 text-[11px] text-dim">
            {user ? (
              <button type="button" onClick={() => void handleLogout()} className="hover:text-loss font-bold">
                {isFa ? `خروج از حساب (${user.username})` : `Sign out (${user.username})`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMaintenanceAdminBypass(true);
                  setAuthMode('login');
                  setPublicScreen('auth');
                }}
                className="inline-flex items-center gap-1 hover:text-brand font-bold"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{isFa ? 'ورود مدیر / ادمین' : 'Admin Sign In'}</span>
              </button>
            )}
            <span dir="ltr" className="font-mono-num">Dollarino {APP_VERSION}</span>
          </div>
        </div>
        <FloatingToastHost dir={isFa ? 'rtl' : 'ltr'} />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Suspense fallback={<AppSplashLoader lang={lang} stage="auth" />}>
        {publicScreen === 'landing' ? (
          <LandingPage
            lang={lang}
            setLang={handleSetLang}
            look={look}
            onToggleDaylight={handleToggleDaylight}
            onGoAuth={(mode) => {
              setAuthMode(mode);
              setPublicScreen('auth');
            }}
            onOpenSupport={() => setSupportOpen(true)}
          />
        ) : (
          <AuthPage
            lang={lang}
            setLang={handleSetLang}
            isLight={look === 'paper'}
            onToggleDaylight={handleToggleDaylight}
            initialMode={authMode}
            initial2faToken={pending2faToken}
            externalError={authError}
            onBack={
              isSidePanelEmbed
                ? undefined
                : () => {
                    setPending2faToken(null);
                    setPublicScreen('landing');
                  }
            }
            onSuccess={() => {
              setPending2faToken(null);
              return loadSessionAndDashboard();
            }}
          />
        )}
        </Suspense>
        {supportOpen && (
          <Suspense fallback={null}>
            <SupportModal
              open={supportOpen}
              lang={lang}
              authenticated={false}
              onClose={() => setSupportOpen(false)}
              onGoToAuth={() => {
                setSupportOpen(false);
                setAuthMode('login');
                setPublicScreen('auth');
              }}
            />
          </Suspense>
        )}
        {publicScreen === 'landing' && (
          <FloatingAiChat
            lang={lang}
            authenticated={false}
            onGoAuth={() => {
              setAuthMode('login');
              setPublicScreen('auth');
            }}
          />
        )}
        <FloatingToastHost dir={lang === 'fa' ? 'rtl' : 'ltr'} />
      </>
    );
  }

  if ((user.role === 'owner' || user.role === 'admin') && Boolean(user.must_change_credentials)) {
    return (
      <Suspense fallback={<AppSplashLoader lang={lang} stage="desk" />}>
        <AdminSecuritySetupGate
          lang={lang}
          user={user}
          onCompleted={(updated) => {
            setUser(updated);
            setActiveTab('admin');
            void loadSessionAndDashboard();
          }}
          onLogout={handleLogout}
        />
      </Suspense>
    );
  }

  if (Number(user.profile_completed ?? 1) === 0) {
    return (
      <Suspense fallback={<AppSplashLoader lang={lang} stage="desk" />}>
        <CompleteProfileGate
          lang={lang}
          user={user}
          onCompleted={(updated) => {
            setUser(updated);
            void loadSessionAndDashboard();
          }}
          onLogout={handleLogout}
        />
      </Suspense>
    );
  }

  if (!dashboard) {
    return (
      <>
        <AppSplashLoader
          lang={lang}
          stage="desk"
          error={authError || null}
          onRetry={() => void loadSessionAndDashboard()}
          onBack={() => void handleLogout()}
        />
        {supportOpen && (
          <Suspense fallback={null}>
            <SupportModal
              open={supportOpen}
              lang={lang}
              authenticated={Boolean(user)}
              onClose={() => setSupportOpen(false)}
            />
          </Suspense>
        )}
        <FloatingAiChat
          lang={lang}
          authenticated={Boolean(user)}
          onNavigate={setActiveTab}
        />
      </>
    );
  }

  return (
    <>
    <Layout
      lang={lang}
      setLang={handleSetLang}
      currentLook={look}
      onSelectLook={handleSelectLook}
      uiMode={isSidePanelEmbed ? 'simple' : uiMode}
      onToggleUiMode={isSidePanelEmbed ? undefined : handleSetUiMode}
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      user={user}
      entitlement={dashboard.entitlement}
      botState={dashboard.config.bot_state}
      tradingMode={dashboard.config.trading_mode}
      activeExchangeLabel={dashboard.activeExchange?.label || dashboard.activeExchange?.provider || 'Exchange'}
      freeBalance={dashboard.balance.free || '0'}
      markets={markets}
      openTradesCount={
        dashboard.openTrades.length +
        (dashboard.dexTrades?.filter((d) => d.status === 'OPEN').length || 0) +
        (dashboard.smartCopyPositions?.filter((p) => p.status === 'OPEN').length || 0) +
        (dashboard.perpOrders?.filter((o) => o.status !== 'CLOSED' && o.status !== 'CANCELLED').length || 0)
      }
      recentSignalsCount={dashboard.recentSignals.length}
      onStartStop={handleTopbarStartStop}
      onKillSwitch={handleKillSwitch}
      onSelectSymbolForTerminal={openTerminalWithSymbol}
      onSelectSymbolForMarket={openMarketsWithSymbol}
      onRefresh={loadSessionAndDashboard}
      onOpenSupport={() => setSupportOpen(true)}
      onOpenAcademy={() => setAcademyOpen(true)}
      onDirectConnectWallet={handleDirectConnectWallet}
      walletConnecting={walletConnecting}
      onLogout={handleLogout}
    >
      <Suspense fallback={<AppInlineTabLoader lang={lang} />}>
      {activeTab === 'overview' && (
        <OverviewPage
          lang={lang}
          uiMode={isSidePanelEmbed ? 'simple' : uiMode}
          onToggleUiMode={isSidePanelEmbed ? undefined : handleSetUiMode}
          user={user}
          data={dashboard}
          markets={markets}
          onNavigate={setActiveTab}
          onSelectTerminalSymbol={openTerminalWithSymbol}
          onRefresh={loadSessionAndDashboard}
          onOpenAcademy={() => setAcademyOpen(true)}
          onUpgradeUser={(u) => setUser(u)}
        />
      )}
      {activeTab === 'aichat' && (
        <AiChatPage
          lang={lang}
          data={dashboard}
          onRefresh={loadSessionAndDashboard}
          onNavigate={setActiveTab}
          onSelectSymbolForTerminal={openTerminalWithSymbol}
        />
      )}
      {activeTab === 'myai' && (
        <MyAiPage
          lang={lang}
          hasPaidPlan={Boolean(dashboard.entitlement?.hasPaidPlan)}
          onNavigate={setActiveTab}
          onRefresh={loadSessionAndDashboard}
        />
      )}
      {activeTab === 'dex' && (
        <DexTrustPage
          lang={lang}
          user={user}
          onUserRefresh={loadSessionAndDashboard}
          onNavigate={setActiveTab}
        />
      )}
      {activeTab === 'terminal' && (
        <TerminalPage
          lang={lang}
          uiMode={isSidePanelEmbed ? 'simple' : uiMode}
          onToggleUiMode={isSidePanelEmbed ? undefined : handleSetUiMode}
          symbol={terminalSymbol}
          setSymbol={setTerminalSymbol}
          tradeOverlay={terminalTradeOverlay}
          onClearTradeOverlay={() => setTerminalTradeOverlay(null)}
          marketType={marketType}
          onChangeMarketType={handleChangeMarketType}
          data={dashboard}
          markets={markets}
          onRefresh={loadSessionAndDashboard}
        />
      )}
      {activeTab === 'markets' && (
        <MarketsPage
          lang={lang}
          uiMode={isSidePanelEmbed ? 'simple' : uiMode}
          markets={markets}
          iranRate={dashboard.iranRate?.usdtIrt}
          marketType={marketType}
          walletEvmAddress={user.trust_wallet_address}
          focusSymbol={marketFocusSymbol}
          focusNonce={marketFocusNonce}
          onClearFocus={() => setMarketFocusSymbol(null)}
          onChangeMarketType={handleChangeMarketType}
          onTradeSymbol={(sym) => openTerminalWithSymbol(sym, marketType)}
          onRefresh={loadSessionAndDashboard}
        />
      )}
      {activeTab === 'radar' && (
        <RadarLabPage
          lang={lang}
          data={dashboard}
          markets={markets}
          onTradeSymbol={(sym) => openTerminalWithSymbol(sym)}
          onRefresh={loadSessionAndDashboard}
        />
      )}
      {(activeTab === 'vaults' ||
        activeTab === 'whales' ||
        activeTab === 'compound' ||
        activeTab === 'quantdesk' ||
        activeTab === 'dexradar' ||
        activeTab === 'shield' ||
        activeTab === 'coworker') && (
        <WalletBotWorkspace
          embedded
          forcedLang={lang}
          forcedDark={look !== 'paper'}
          externalWalletAddress={user.trust_wallet_address || user.trust_wallet_solana || user.trust_wallet_tron}
          initialTab={
            activeTab === 'whales'
              ? 'traders'
              : activeTab === 'compound'
                ? 'compound'
                : activeTab === 'quantdesk'
                  ? 'quant'
                  : activeTab === 'dexradar'
                    ? 'radar'
                    : activeTab === 'shield'
                      ? 'shield'
                      : activeTab === 'coworker'
                        ? 'ai'
                        : 'wallet'
          }
        />
      )}
      {activeTab === 'copy' && (
        <CopyConnectPage
          lang={lang}
          uiMode={uiMode}
          isAdmin={user.role === 'owner' || user.role === 'admin'}
          user={user}
          data={dashboard}
          entitlement={dashboard.entitlement}
          onNavigate={setActiveTab}
          onRefresh={loadSessionAndDashboard}
        />
      )}
      {activeTab === 'portfolio' && (
        <PortfolioPage
          lang={lang}
          iranRate={dashboard.iranRate?.usdtIrt}
          data={dashboard}
          onOpenTerminal={openTerminalWithSymbol}
          onRefresh={loadSessionAndDashboard}
        />
      )}
      {activeTab === 'services' && (
        <ServicesPage
          lang={lang}
          uiMode={isSidePanelEmbed ? 'simple' : uiMode}
          onToggleUiMode={isSidePanelEmbed ? undefined : handleSetUiMode}
          currentLook={look}
          onToggleDaylight={handleToggleDaylight}
          user={user}
          data={dashboard}
          onNavigate={setActiveTab}
          onUpdateUser={(u) => setUser(u)}
          onRefresh={loadSessionAndDashboard}
          onOpenSupport={() => setSupportOpen(true)}
          onLogout={handleLogout}
        />
      )}
      {activeTab === 'card' && (
        <WeeklyCardPage
          lang={lang}
          username={user.username || user.email.split('@')[0] || 'Trader'}
          data={dashboard}
        />
      )}
      {activeTab === 'pricing' && (
        <SubscriptionPage lang={lang} user={user} onRefreshDashboard={loadSessionAndDashboard} onNavigate={setActiveTab} />
      )}
      {activeTab === 'faq' && <FaqPage lang={lang} />}
      {activeTab === 'admin' && (user.role.toUpperCase() === 'ADMIN' || user.role.toUpperCase() === 'OWNER') && (
        Boolean(user.totp_enabled) ? (
          <AdminPage lang={lang} currentUser={user} onUserUpdated={() => void loadSessionAndDashboard()} />
        ) : (
          <div className="panel rounded-3xl p-6 max-w-xl mx-auto text-center space-y-4">
            <h2 className="text-lg font-black text-main">
              {lang === 'fa' ? 'فعال‌سازی الزامی تایید دوعاملی (2FA) ادمین' : 'Mandatory Admin 2FA Required'}
            </h2>
            <p className="text-xs text-sub leading-relaxed">
              {lang === 'fa'
                ? 'برای حفاظت دائمی از پنل مدیریت و خزانه، دسترسی ادمین فقط با فعال بودن Google Authenticator (2FA) مجاز است.'
                : 'To protect admin controls and treasury operations, Google Authenticator 2FA must remain enabled for Admin/Owner accounts.'}
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('services')}
              className="btn-gold px-5 py-2.5 rounded-xl text-xs font-black"
            >
              {lang === 'fa' ? 'تنظیم و فعال‌سازی 2FA در حساب کاربری' : 'Configure 2FA in Account Security'}
            </button>
          </div>
        )
      )}
      </Suspense>
    </Layout>
    {supportOpen && (
      <Suspense fallback={null}>
        <SupportModal
          open={supportOpen}
          lang={lang}
          authenticated
          onClose={() => setSupportOpen(false)}
        />
      </Suspense>
    )}
    {academyOpen && (
      <Suspense fallback={null}>
        <OnboardingAcademyModal
          open={academyOpen}
          lang={lang}
          user={user}
          initialExecMode={dashboard.config.trade_execution_mode === 'AUTO' ? 'AUTO' : 'MANUAL_CONFIRM'}
          onClose={() => setAcademyOpen(false)}
          onDone={loadSessionAndDashboard}
        />
      </Suspense>
    )}
    <FloatingAiChat
      lang={lang}
      authenticated
      activeTab={activeTab}
      currentSymbol={terminalSymbol}
      tradingMode={dashboard.config.trading_mode}
      freeBalanceUsd={Number(dashboard.balance.free || 0)}
      defaultLeverage={Number(dashboard.config.max_leverage || 5)}
      onNavigate={setActiveTab}
      onSelectSymbolForTerminal={openTerminalWithSymbol}
      onRefresh={loadSessionAndDashboard}
    />
    {installOpen && (
      <Suspense fallback={null}>
        <PwaInstallModal
          lang={lang}
          onClose={() => {
            setInstallOpen(false);
            const qp = new URLSearchParams(window.location.search);
            if (qp.has('install')) {
              qp.delete('install');
              const qs = qp.toString();
              window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
            }
          }}
        />
      </Suspense>
    )}
    <QuickLauncherModal
      action={quickAction}
      lang={lang}
      dashboard={dashboard}
      onToggleBot={handleTopbarStartStop}
      onKillSwitch={handleKillSwitch}
      onNavigate={(t) => setActiveTab(t)}
      onClose={() => {
        setQuickAction(null);
        const qp = new URLSearchParams(window.location.search);
        if (qp.has('quick')) {
          qp.delete('quick');
          const qs = qp.toString();
          window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
        }
      }}
    />
    {twModalOpen && (
      <Suspense fallback={null}>
        <TrustWalletDirectModal
          open={twModalOpen}
          lang={lang}
          handoff={twHandoff}
          mobileLaunched={twMobileLaunched}
          busyRetry={walletConnecting}
          errorText={twModalError}
          onRetryInjected={handleDirectConnectWallet}
          onConnected={async () => {
            await loadSessionAndDashboard();
            setTwModalOpen(false);
            setAcademyOpen(false);
            pushFloatingToast(
              lang === 'fa'
                ? 'کیف‌پول Trust Wallet همگام‌سازی و متصل شد!'
                : 'Trust Wallet synced and connected!',
              'success',
              5500
            );
            setActiveTab('dex');
          }}
          onGoToWalletPage={() => {
            setTwModalOpen(false);
            setActiveTab('dex');
          }}
          onClose={() => setTwModalOpen(false)}
        />
      </Suspense>
    )}
    {isAdminSession && siteMaintenance?.enabled && (
      <div
        dir={lang === 'fa' ? 'rtl' : 'ltr'}
        className="fixed bottom-4 start-4 z-[95] max-w-sm rounded-2xl bg-rose-600 text-white px-3.5 py-2.5 shadow-xl border border-rose-300/40 flex items-center justify-between gap-3 text-xs"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Wrench className="w-4 h-4 shrink-0" />
          <span className="font-black truncate">
            {lang === 'fa' ? 'سایت در حالت تعمیرات است (فقط ادمین)' : 'Maintenance Mode Active (Admin Only)'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('admin')}
          className="px-2.5 py-1 rounded-xl bg-white/20 hover:bg-white/30 font-black shrink-0"
        >
          {lang === 'fa' ? 'مدیریت' : 'Manage'}
        </button>
      </div>
    )}
    {(() => {
      const activePopup = dashboard?.pendingPopups?.[0];
      if (!activePopup) return null;
      const isFa = lang === 'fa';
      const sev = String(activePopup.severity || 'INFO').toUpperCase();
      const sevStyle =
        sev === 'URGENT'
          ? {
              border: 'border-rose-500/45',
              badge: 'bg-rose-500/20 text-rose-400 border-rose-500/35',
              iconBg: 'bg-rose-500/15 text-rose-400',
              Icon: ShieldAlert,
            }
          : sev === 'WARNING'
            ? {
                border: 'border-amber-500/45',
                badge: 'bg-amber-500/20 text-amber-400 border-amber-500/35',
                iconBg: 'bg-amber-500/15 text-amber-400',
                Icon: AlertTriangle,
              }
            : sev === 'SUCCESS'
              ? {
                  border: 'border-emerald-500/45',
                  badge: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/35',
                  iconBg: 'bg-emerald-500/15 text-emerald-400',
                  Icon: CheckCircle2,
                }
              : sev === 'MAINTENANCE'
                ? {
                    border: 'border-violet-500/45',
                    badge: 'bg-violet-500/20 text-violet-300 border-violet-500/35',
                    iconBg: 'bg-violet-500/15 text-violet-300',
                    Icon: Wrench,
                  }
                : {
                    border: 'border-sky-500/45',
                    badge: 'bg-sky-500/20 text-sky-400 border-sky-500/35',
                    iconBg: 'bg-sky-500/15 text-sky-400',
                    Icon: Info,
                  };
      const PopupIcon = sevStyle.Icon;
      const canDismiss = activePopup.dismissible !== 0;
      const title = isFa ? activePopup.title_fa : activePopup.title_en || activePopup.title_fa;
      const body = isFa ? activePopup.body_fa : activePopup.body_en || activePopup.body_fa;
      return (
        <div
          dir={isFa ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[115] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className={`max-w-md w-full panel rounded-3xl p-5 sm:p-6 border ${sevStyle.border} shadow-2xl space-y-4 tab-enter`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-11 h-11 rounded-2xl ${sevStyle.iconBg} grid place-items-center shrink-0`}>
                  <PopupIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${sevStyle.badge}`}>
                    <Sparkles className="w-3 h-3" />
                    <span>{sev}</span>
                  </span>
                  <h3 className="text-sm sm:text-base font-black text-main mt-1">{title}</h3>
                </div>
              </div>
              {canDismiss && (
                <button
                  type="button"
                  disabled={popupAckBusy}
                  onClick={() => void acknowledgePopup(activePopup)}
                  className="w-8 h-8 rounded-xl surface-soft border hairline grid place-items-center text-dim hover:text-main shrink-0"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <p className="text-xs sm:text-sm text-sub leading-relaxed whitespace-pre-line">{body}</p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t hairline">
              {activePopup.cta_label_fa && activePopup.cta_route && (
                <button
                  type="button"
                  disabled={popupAckBusy}
                  onClick={() => void acknowledgePopup(activePopup, activePopup.cta_route)}
                  className="px-4 py-2 rounded-xl btn-cobalt text-xs font-black inline-flex items-center gap-1.5"
                >
                  <span>{activePopup.cta_label_fa}</span>
                  {isFa ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                </button>
              )}
              <button
                type="button"
                disabled={popupAckBusy}
                onClick={() => void acknowledgePopup(activePopup)}
                className="px-4 py-2 rounded-xl btn-emerald text-xs font-black inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{isFa ? 'متوجه شدم' : 'Got it'}</span>
              </button>
            </div>
          </div>
        </div>
      );
    })()}
    <LiveVerificationModal
      open={globalLiveVerifyOpen}
      lang={lang}
      initialStatus={dashboard?.accountVerification}
      onClose={() => setGlobalLiveVerifyOpen(false)}
      onVerified={async () => {
        setGlobalLiveVerifyOpen(false);
        await loadSessionAndDashboard();
      }}
    />
    <FloatingToastHost dir={lang === 'fa' ? 'rtl' : 'ltr'} />
    </>
  );
}
export default App;
