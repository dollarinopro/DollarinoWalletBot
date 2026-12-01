import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpDown,
  ArrowUpFromLine,
  Check,
  Copy,
  ExternalLink,
  Flame,
  LineChart,
  Radar,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Timer,
  Zap,
} from 'lucide-react';
import type { ChainId, DexMemeToken, TokenSecurityReport, VaultId, WalletSessionState } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import { fmtAge, fmtSignedPct, fmtSignedUsd, fmtTokenPrice, fmtUsd } from '../lib/format';
import { TomanEq } from '../components/TomanContext';
import { ChainLogo } from '../components/BrandLogos';
import { CoinIcon } from '../components/CoinIcon';
import { SmoothSlider } from '../components/SmoothSlider';
import type { AiAnalyzeRequest } from '../components/AiAnalyzeModal';
import { IosSwitch } from '../components/IosSwitch';
import { CustomSelect } from '../components/CustomSelect';
import { CompoundModeBar } from '../components/CompoundModeBar';
import { SniperProPanel } from '../components/SniperProPanel';
import type { SettingsSectionId } from './SettingsPage';

const TABS: Array<{ id: 'new' | 'trending' | 'smart_money' | 'safe'; fa: string; en: string }> = [
  { id: 'new', fa: 'تازه‌لیست‌شده‌ها (New)', en: 'New Launches' },
  { id: 'trending', fa: 'ترند و داغ دکس‌اسکنر', en: 'DexScreener Trending' },
  { id: 'smart_money', fa: 'ورود پول هوشمند', en: 'Smart Money Inflow' },
  { id: 'safe', fa: 'امن‌ترین میم‌ها', en: 'Safest Memes' },
];

const CHAINS: Array<{ id: 'all' | ChainId; label: string }> = [
  { id: 'all', label: 'All Chains' },
  { id: 'solana', label: 'Solana' },
  { id: 'ethereum', label: 'Ethereum' },
  { id: 'tron', label: 'Tron' },
  { id: 'bsc', label: 'BNB Chain' },
  { id: 'base', label: 'Base' },
  { id: 'arbitrum', label: 'Arbitrum' },
];

type SortKey =
  | 'hot'
  | 'alpha_desc'
  | 'vol_desc'
  | 'liq_desc'
  | 'ch5m_desc'
  | 'ch1_desc'
  | 'ch24_desc'
  | 'buy_pressure_desc'
  | 'safety_desc'
  | 'age_asc';

type AgeFilter = 'all' | 'lt1h' | 'lt6h' | 'lt24h' | 'gt24h';

export function MemeRadarPage({
  lang,
  session,
  onOpenVaultModal,
  onQuickScalp,
  onOpenChart,
  onAnalyzeWithAi,
  onToggleCompoundRadar,
  onOpenSettings,
}: {
  lang: Lang;
  session?: WalletSessionState | null;
  onOpenVaultModal?: (mode: 'deposit' | 'withdraw' | 'transfer', vault: VaultId) => void;
  onQuickScalp: (token: DexMemeToken) => void;
  onOpenChart?: (token: DexMemeToken) => void;
  onAnalyzeWithAi?: (req: AiAnalyzeRequest) => void;
  onToggleCompoundRadar?: (enabled: boolean) => Promise<void>;
  onOpenSettings?: (section: SettingsSectionId) => void;
}) {
  const isFa = lang === 'fa';
  const [tab, setTab] = useState<'new' | 'trending' | 'smart_money' | 'safe'>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_radar_prefs_v1') || '{}').tab;
      return v === 'new' || v === 'trending' || v === 'smart_money' || v === 'safe' ? v : 'new';
    } catch {
      return 'new';
    }
  });
  const [chain, setChain] = useState<'all' | ChainId>(() => {
    try {
      return JSON.parse(localStorage.getItem('dollarino_radar_prefs_v1') || '{}').chain || 'all';
    } catch {
      return 'all';
    }
  });
  const [search, setSearch] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>(() => {
    try {
      return JSON.parse(localStorage.getItem('dollarino_radar_prefs_v1') || '{}').sortBy || 'hot';
    } catch {
      return 'hot';
    }
  });
  const [minSafety, setMinSafety] = useState<number>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_radar_prefs_v1') || '{}').minSafety;
      return typeof v === 'number' ? v : 0;
    } catch {
      return 0;
    }
  });
  const [minLiquidity, setMinLiquidity] = useState<number>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_radar_prefs_v1') || '{}').minLiquidity;
      return typeof v === 'number' ? v : 0;
    } catch {
      return 0;
    }
  });
  const [minVol24h, setMinVol24h] = useState<number>(0);
  const [minBuyPressure, setMinBuyPressure] = useState<number>(0);
  const [ageFilter, setAgeFilter] = useState<AgeFilter>('all');
  const [onlySmartMoney, setOnlySmartMoney] = useState<boolean>(false);
  const [hideHighRisk, setHideHighRisk] = useState<boolean>(() => {
    try {
      return Boolean(JSON.parse(localStorage.getItem('dollarino_radar_prefs_v1') || '{}').hideHighRisk);
    } catch {
      return false;
    }
  });
  const [onlyWatchlist, setOnlyWatchlist] = useState<boolean>(() => {
    try {
      return Boolean(JSON.parse(localStorage.getItem('dollarino_radar_prefs_v1') || '{}').onlyWatchlist);
    } catch {
      return false;
    }
  });

  const [autoRefresh, setAutoRefresh] = useState<boolean>(() => {
    try {
      return Boolean(JSON.parse(localStorage.getItem('dollarino_radar_prefs_v1') || '{}').autoRefresh);
    } catch {
      return false;
    }
  });
  const [countdown, setCountdown] = useState(15);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        'dollarino_radar_prefs_v1',
        JSON.stringify({ tab, chain, sortBy, minSafety, minLiquidity, hideHighRisk, onlyWatchlist, autoRefresh })
      );
    } catch {
      // ignore
    }
  }, [tab, chain, sortBy, minSafety, minLiquidity, hideHighRisk, onlyWatchlist, autoRefresh]);

  const [watchlist, setWatchlist] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('dollarino_fav_memes');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [tokens, setTokens] = useState<DexMemeToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [latencyMs, setLatencyMs] = useState(0);
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [scanReport, setScanReport] = useState<{ token: string; report: TokenSecurityReport } | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    if (!scanReport) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setScanReport(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [scanReport]);

  const toggleWatch = (addr: string) => {
    setWatchlist((prev) => {
      const next = prev.includes(addr) ? prev.filter((x) => x !== addr) : [...prev, addr];
      try {
        localStorage.setItem('dollarino_fav_memes', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const copyCA = (addr: string) => {
    void navigator.clipboard?.writeText(addr);
    setCopiedAddr(addr);
    window.setTimeout(() => setCopiedAddr(null), 1500);
  };

  const loadTokens = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.getRadarTokens({
          tab,
          chain: chain === 'all' ? undefined : chain,
          q: submittedSearch || undefined,
        });
        setTokens(res.tokens || []);
        setLatencyMs(res.latencyMs || 0);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [tab, chain, submittedSearch]
  );

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  // Hands-free 15-second live stream mode for active meme scalpers
  useEffect(() => {
    if (!autoRefresh) {
      setCountdown(15);
      return;
    }
    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void loadTokens(true);
          return 15;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadTokens]);

  const displayedTokens = useMemo(() => {
    let list = [...tokens];
    if (minSafety > 0) list = list.filter((tk) => tk.safetyScore >= minSafety);
    if (minLiquidity > 0) list = list.filter((tk) => tk.liquidityUsd >= minLiquidity);
    if (minVol24h > 0) list = list.filter((tk) => tk.volume24hUsd >= minVol24h);
    if (minBuyPressure > 0) {
      list = list.filter((tk) => {
        const tot = Math.max(1, tk.buys1h + tk.sells1h);
        return (tk.buys1h / tot) * 100 >= minBuyPressure;
      });
    }
    if (ageFilter === 'lt1h') list = list.filter((tk) => tk.ageMinutes <= 60);
    else if (ageFilter === 'lt6h') list = list.filter((tk) => tk.ageMinutes <= 360);
    else if (ageFilter === 'lt24h') list = list.filter((tk) => tk.ageMinutes <= 1440);
    else if (ageFilter === 'gt24h') list = list.filter((tk) => tk.ageMinutes > 1440);

    if (onlySmartMoney) list = list.filter((tk) => tk.smartMoneyBuyers.length > 0);
    if (hideHighRisk) list = list.filter((tk) => tk.safetyScore >= 60);
    if (onlyWatchlist) list = list.filter((tk) => watchlist.includes(tk.tokenAddress));

    switch (sortBy) {
      case 'alpha_desc':
        list.sort((a, b) => b.alphaScore - a.alphaScore);
        break;
      case 'vol_desc':
        list.sort((a, b) => b.volume24hUsd - a.volume24hUsd);
        break;
      case 'liq_desc':
        list.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
        break;
      case 'ch5m_desc':
        list.sort((a, b) => (b.priceChange5m ?? 0) - (a.priceChange5m ?? 0));
        break;
      case 'ch1_desc':
        list.sort((a, b) => b.priceChange1h - a.priceChange1h);
        break;
      case 'ch24_desc':
        list.sort((a, b) => b.priceChange24h - a.priceChange24h);
        break;
      case 'buy_pressure_desc':
        list.sort((a, b) => {
          const ra = a.buys1h / Math.max(1, a.buys1h + a.sells1h);
          const rb = b.buys1h / Math.max(1, b.buys1h + b.sells1h);
          return rb - ra;
        });
        break;
      case 'safety_desc':
        list.sort((a, b) => b.safetyScore - a.safetyScore);
        break;
      case 'age_asc':
        list.sort((a, b) => a.ageMinutes - b.ageMinutes);
        break;
      default:
        break;
    }
    return list;
  }, [
    tokens,
    minSafety,
    minLiquidity,
    minVol24h,
    minBuyPressure,
    ageFilter,
    onlySmartMoney,
    hideHighRisk,
    onlyWatchlist,
    watchlist,
    sortBy,
  ]);

  const radarStats = useMemo(() => {
    const count = displayedTokens.length;
    const avgBuy =
      count > 0
        ? Math.round(
            displayedTokens.reduce(
              (acc, tk) => acc + (tk.buys1h / Math.max(1, tk.buys1h + tk.sells1h)) * 100,
              0
            ) / count
          )
        : 0;
    const whales = displayedTokens.filter((tk) => tk.smartMoneyBuyers.length > 0).length;
    const safeCount = displayedTokens.filter((tk) => tk.safetyScore >= 70).length;
    return { count, avgBuy, whales, safeCount };
  }, [displayedTokens]);

  const resetProFilters = () => {
    setMinSafety(0);
    setMinLiquidity(0);
    setMinVol24h(0);
    setMinBuyPressure(0);
    setAgeFilter('all');
    setOnlySmartMoney(false);
    setHideHighRisk(false);
    setOnlyWatchlist(false);
    setSortBy('hot');
  };

  // AI Radar Top 3 Safe Alpha / Whale Confluence Spotlight
  const aiTopPicks = useMemo(() => {
    return [...tokens]
      .filter((tk) => tk.safetyScore >= 65 && tk.liquidityUsd >= 15_000)
      .sort((a, b) => {
        const scoreA = a.alphaScore + a.safetyScore * 0.6 + a.smartMoneyBuyers.length * 18;
        const scoreB = b.alphaScore + b.safetyScore * 0.6 + b.smartMoneyBuyers.length * 18;
        return scoreB - scoreA;
      })
      .slice(0, 3);
  }, [tokens]);

  const runScan = async (tok: DexMemeToken) => {
    setScanningId(tok.tokenAddress);
    try {
      const res = await api.scanSecurity(tok.chain, tok.tokenAddress);
      if (res.report) setScanReport({ token: tok.symbol, report: res.report });
    } finally {
      setScanningId(null);
    }
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* V11.7.2 + V4.0 MULTI-CHAIN NEW LISTING SNIPER WORKBENCH */}
      <SniperProPanel isFa={isFa} onQuickSnipe={onQuickScalp} />

      {/* 1B. ISOLATED LIVE DEXSCREENER RADAR VAULT BAR */}
      {session && (
        <section className="panel-elevated rounded-3xl p-3.5 sm:p-4 border border-violet-500/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-violet-500/15 border border-violet-500/35 text-violet-500 dark:text-violet-300 grid place-items-center shrink-0">
              <Radar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-black text-main">
                  {t(lang, 'خزانه اختصاصی رادار زنده دکس‌اسکنر', 'Isolated Live DexScreener Radar Vault')}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-violet-500/15 text-violet-600 dark:text-violet-300">
                  {t(lang, '۱۰۰٪ مجزا از کپی‌ترید و سود مرکب', '100% Isolated')}
                </span>
              </div>
              <div className="flex items-center gap-3 flex-wrap text-[11px] text-sub mt-0.5">
                <span className="inline-flex items-center gap-1">
                  {t(lang, 'نقد آزاد:', 'Free:')}{' '}
                  <strong className="num text-jade font-black">
                    {fmtUsd(session.radarVaultBalanceUsd ?? session.vaults?.radar?.freeBalanceUsd ?? 0, 2)}
                  </strong>
                  <TomanEq usd={session.radarVaultBalanceUsd ?? session.vaults?.radar?.freeBalanceUsd ?? 0} compact lang={lang} className="text-[10px] text-dim" />
                </span>
                <span className="inline-flex items-center gap-1">
                  {t(lang, 'در اسکالپ باز:', 'In Scalps:')}{' '}
                  <strong className="num text-main font-black">
                    {fmtUsd(session.vaults?.radar?.inPositionsUsd ?? 0, 2)}
                  </strong>{' '}
                  ({session.vaults?.radar?.openPositionsCount ?? 0})
                  <TomanEq usd={session.vaults?.radar?.inPositionsUsd ?? 0} compact lang={lang} className="text-[10px] text-dim" />
                </span>
                <span className="inline-flex items-center gap-1">
                  {t(lang, 'سود/زیان رادار:', 'Radar PnL:')}{' '}
                  <strong
                    className={`num font-black ${
                      (session.vaults?.radar?.realizedPnlUsd ?? 0) + (session.vaults?.radar?.unrealizedPnlUsd ?? 0) >= 0
                        ? 'text-jade'
                        : 'text-rose-acc'
                    }`}
                  >
                    {fmtSignedUsd(
                      (session.vaults?.radar?.realizedPnlUsd ?? 0) + (session.vaults?.radar?.unrealizedPnlUsd ?? 0)
                    )}
                  </strong>
                  <TomanEq
                    usd={(session.vaults?.radar?.realizedPnlUsd ?? 0) + (session.vaults?.radar?.unrealizedPnlUsd ?? 0)}
                    signed
                    compact
                    lang={lang}
                    className="text-[10px] text-dim"
                  />
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5 w-full sm:w-auto shrink-0">
            {onOpenVaultModal && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenVaultModal('deposit', 'radar')}
                  className="px-2.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-black inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
                  {t(lang, 'شارژ خزانه', 'Fund')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenVaultModal('withdraw', 'radar')}
                  className="px-2.5 py-2 rounded-xl surface-soft hover:border-[var(--line-strong)] border border-transparent text-main text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
                >
                  <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
                  {t(lang, 'برداشت', 'Withdraw')}
                </button>
              </>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={() => onOpenSettings('dex_radar')}
                className="px-2.5 py-2 rounded-xl surface-soft hover:border-[var(--line-strong)] border border-[var(--line)] text-main text-[11px] font-black inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
              >
                <Settings2 className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                {t(lang, 'تنظیمات', 'Settings')}
              </button>
            )}
          </div>
        </section>
      )}

      {/* 1C. INLINE COMPOUND STRATEGY TOGGLE BAR FOR DEX RADAR */}
      {session && onToggleCompoundRadar && (
        <CompoundModeBar
          lang={lang}
          target="radar"
          strategy={session.compoundStrategy}
          onToggle={onToggleCompoundRadar}
          onOpenSettings={() => onOpenSettings?.('compound_ai')}
        />
      )}

      {/* 1. COMPACT DEX RADAR HERO */}
      <section className="hero-radar-card rounded-[24px] sm:rounded-[28px] p-4 sm:p-6 space-y-3">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 max-w-2xl">
            <img
              src="/images/transparent/sniper-rocket-3d.webp"
              alt="Meme Radar"
              className="w-11 h-11 sm:w-16 sm:h-16 object-contain shrink-0 drop-shadow-2xl animate-float"
            />
            <div>
              <div className="inline-flex items-center gap-1.5 text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 border border-emerald-300/35 mb-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 live-dot" />
                <span>DexScreener LIVE · {latencyMs}ms</span>
              </div>
              <h1 className="text-lg sm:text-2xl font-black tracking-tight">
                {t(lang, 'رادار زنده دکس‌اسکنر', 'Live DexScreener Radar')}
              </h1>
              <p className="hidden sm:block text-xs sm:text-[13px] text-blue-100/85 mt-1">
                {t(
                  lang,
                  'کشف لحظه‌ای میم‌های جدید، ورود پول هوشمند نهنگ‌ها و اسکالپ سریع با حد ضرر و ۳ حد سود.',
                  'Real-time fresh pairs, whale inflow confluence, and 1-click SL/3-TP quick scalp.'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="ios-glass-stat px-2.5 py-1.5 rounded-xl inline-flex items-center gap-2">
              <Timer className="w-3.5 h-3.5 text-emerald-300" />
              <span className="text-[11px] font-extrabold text-white whitespace-nowrap">
                {autoRefresh
                  ? isFa
                    ? `زنده (${countdown}ث)`
                    : `Live (${countdown}s)`
                  : t(lang, 'بروزرسانی زنده', 'Auto-Live')}
              </span>
              <IosSwitch
                checked={autoRefresh}
                onChange={setAutoRefresh}
                accent="emerald"
                size="sm"
                ariaLabel="Auto Refresh"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadTokens()}
              className="ios-glass-btn h-9 w-9 sm:w-auto sm:px-3.5 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{t(lang, 'بروزرسانی', 'Refresh')}</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSubmittedSearch(search.trim());
          }}
          className="relative z-10 flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-blue-200/80 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(
                lang,
                'جستجوی نام توکن (PEPE, WIF, BONK) یا آدرس قرارداد...',
                'Search token (PEPE, WIF, BONK) or contract...'
              )}
              className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-slate-950/60 backdrop-blur-md border border-white/20 text-xs sm:text-sm text-white placeholder:text-blue-200/60 outline-none focus:border-sky-300/70"
            />
          </div>
          <button type="submit" className="ios-glass-gold-btn px-4 rounded-xl text-xs shrink-0">
            {t(lang, 'جستجو', 'Go')}
          </button>
        </form>
      </section>

      {/* 1.5 AI RADAR TOP PICKS & WHALE CONFLUENCE SPOTLIGHT */}
      {!loading && aiTopPicks.length > 0 && (
        <section className="panel rounded-[24px] p-3.5 sm:p-4 border border-emerald-500/30 bg-gradient-to-l from-emerald-500/8 via-cyan-500/6 to-transparent space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/35 grid place-items-center text-emerald-500">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-xs sm:text-sm font-black text-main">
                  {t(lang, 'پیشنهادهای برتر AI رادار (همگرایی نهنگ + امنیت بالا)', 'AI Radar Top Picks (Whale Confluence + High Safety)')}
                </h2>
                <p className="text-[10px] sm:text-[11px] text-sub">
                  {t(lang, 'فیلترشده خودکار بر اساس امنیت قرارداد، نقدینگی و فشار خرید لحظه‌ای', 'Auto-ranked by contract safety, liquidity & live buy pressure')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setMinSafety(70);
                setMinLiquidity(25000);
                setHideHighRisk(true);
                setSortBy('alpha_desc');
              }}
              className="px-3 py-1.5 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/35 text-[11px] font-black text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {t(lang, 'فیلتر هوشمند AI', 'AI Safe Filter')}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {aiTopPicks.map((tk) => (
              <div
                key={`pick-${tk.chain}-${tk.pairAddress}`}
                className="rounded-2xl surface-soft border border-[var(--border-subtle)] p-3 flex items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CoinIcon symbol={tk.symbol} imageUrl={tk.imageUrl} size={34} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-black text-xs text-main truncate">{tk.symbol}</span>
                      <span className="num text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-500/15 text-jade">
                        {tk.safetyScore}/100
                      </span>
                    </div>
                    <div className="num text-[10px] text-sub mt-0.5">
                      <span className={tk.priceChange1h >= 0 ? 'text-jade font-bold' : 'text-loss font-bold'}>
                        1h {fmtSignedPct(tk.priceChange1h)}
                      </span>
                      {' · '}Liq {fmtUsd(tk.liquidityUsd, 0)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {onAnalyzeWithAi && (
                    <button
                      type="button"
                      onClick={() =>
                        onAnalyzeWithAi({
                          entityType: 'token',
                          token: tk,
                          titleHint: `${tk.symbol} (${tk.chain.toUpperCase()})`,
                        })
                      }
                      className="px-2 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[10px] font-black text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      AI
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onQuickScalp(tk)}
                    className="btn-gold px-2.5 py-1.5 rounded-xl text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Zap className="w-3 h-3" />
                    {t(lang, 'اسکلپ', 'Scalp')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 2. PRO DEX RADAR TELEMETRY + 1-CLICK SNIPER PRESETS + ADVANCED FILTERS */}
      <section className="panel rounded-[22px] p-3 sm:p-4 space-y-3">
        {/* Live Telemetry Summary Strip */}
        <div className="grid grid-cols-4 gap-1.5 sm:gap-2 text-center">
          <div className="surface-soft rounded-xl py-1.5 px-2">
            <div className="text-[9.5px] sm:text-[10px] text-dim">{t(lang, 'جفت‌ارز فعال', 'Pairs')}</div>
            <div className="text-xs sm:text-sm font-black num text-main">{radarStats.count}</div>
          </div>
          <div className="surface-soft rounded-xl py-1.5 px-2">
            <div className="text-[9.5px] sm:text-[10px] text-dim">{t(lang, 'فشار خرید', 'Avg Buy')}</div>
            <div className={`text-xs sm:text-sm font-black num ${radarStats.avgBuy >= 52 ? 'text-jade' : 'text-amber-500'}`}>
              {radarStats.avgBuy}%
            </div>
          </div>
          <div className="surface-soft rounded-xl py-1.5 px-2">
            <div className="text-[9.5px] sm:text-[10px] text-dim">{t(lang, 'ورود نهنگ', 'Whales')}</div>
            <div className="text-xs sm:text-sm font-black num text-sky-500">{radarStats.whales}</div>
          </div>
          <div className="surface-soft rounded-xl py-1.5 px-2">
            <div className="text-[9.5px] sm:text-[10px] text-dim">{t(lang, 'امن (۷۰+)', 'Safe 70+')}</div>
            <div className="text-xs sm:text-sm font-black num text-emerald-500">{radarStats.safeCount}</div>
          </div>
        </div>

        {/* 1-Click Pro Sniper Presets */}
        <div className="space-y-1.5">
          <span className="text-[10.5px] font-black text-dim block sm:inline sm:me-2">
            {t(lang, 'فیلتر سریع حرفه‌ای:', 'Pro Presets:')}
          </span>
          <div className="grid grid-cols-2 sm:inline-flex sm:flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAgeFilter('lt6h');
                setMinSafety(70);
                setMinLiquidity(25_000);
                setMinBuyPressure(55);
                setHideHighRisk(true);
                setSortBy('alpha_desc');
              }}
              className="px-2.5 py-2 sm:py-1 rounded-xl text-[10.5px] font-black truncate bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20 transition cursor-pointer"
            >
              {t(lang, '🎯 شکار تازه امن', '🎯 Fresh Safe')}
            </button>
            <button
              type="button"
              onClick={() => {
                setAgeFilter('all');
                setMinBuyPressure(60);
                setMinVol24h(50_000);
                setSortBy('ch5m_desc');
              }}
              className="px-2.5 py-2 sm:py-1 rounded-xl text-[10.5px] font-black truncate bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20 transition cursor-pointer"
            >
              {t(lang, '⚡ مومنتوم ۵ دقیقه‌ای', '⚡ 5m Momentum')}
            </button>
            <button
              type="button"
              onClick={() => {
                setOnlySmartMoney(true);
                setMinSafety(60);
                setSortBy('alpha_desc');
              }}
              className="px-2.5 py-2 sm:py-1 rounded-xl text-[10.5px] font-black truncate bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/30 hover:bg-sky-500/20 transition cursor-pointer"
            >
              {t(lang, '🐋 ورود نهنگ‌ها', '🐋 Whale Inflow')}
            </button>
            {(minSafety > 0 || minLiquidity > 0 || minVol24h > 0 || minBuyPressure > 0 || ageFilter !== 'all' || onlySmartMoney || hideHighRisk || onlyWatchlist) && (
              <button
                type="button"
                onClick={resetProFilters}
                className="px-2.5 py-2 sm:py-1 rounded-xl text-[10.5px] font-black truncate surface-soft text-rose-500 hover:bg-rose-500/10 transition cursor-pointer"
              >
                {t(lang, '✕ پاک‌کردن فیلترها', '✕ Reset')}
              </button>
            )}
          </div>
        </div>

        {/* Category Tabs + Mobile Sort/Filter Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 flex-1">
            {TABS.map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => {
                  setTab(tb.id);
                  setSubmittedSearch('');
                  setSearch('');
                }}
                className={`tab-pill justify-center sm:justify-start !px-2.5 !py-2 sm:!py-1.5 text-[11px] sm:text-xs min-w-0 ${tab === tb.id ? 'tab-pill-active' : ''}`}
              >
                {tb.id === 'trending' && <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                {tb.id === 'smart_money' && <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                {tb.id === 'safe' && <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                <span className="truncate">{isFa ? tb.fa : tb.en}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:hidden gap-1.5">
            <CustomSelect
              size="sm"
              className="w-full"
              value={sortBy}
              onChange={(next) => setSortBy(next as SortKey)}
              ariaLabel={t(lang, 'مرتب‌سازی', 'Sort')}
              options={[
                { value: 'hot', label: t(lang, 'مرتب‌سازی: داغ‌ترین', 'Sort: Hottest') },
                { value: 'alpha_desc', label: t(lang, 'بیشترین امتیاز آلفا', 'Highest Alpha') },
                { value: 'ch5m_desc', label: t(lang, 'مومنتوم ۵ دقیقه', 'Top 5m') },
                { value: 'ch1_desc', label: t(lang, 'رشد ۱ ساعته', 'Top 1h') },
                { value: 'ch24_desc', label: t(lang, 'رشد ۲۴ ساعته', 'Top 24h') },
                { value: 'buy_pressure_desc', label: t(lang, 'فشار خرید', 'Buy Pressure') },
                { value: 'vol_desc', label: t(lang, 'حجم ۲۴ ساعته', '24h Vol') },
                { value: 'liq_desc', label: t(lang, 'نقدینگی', 'Liquidity') },
                { value: 'safety_desc', label: t(lang, 'امتیاز امنیت', 'Safest') },
                { value: 'age_asc', label: t(lang, 'تازه‌لیست‌شده', 'Newest') },
              ]}
            />
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 shrink-0 ${
                filtersOpen || chain !== 'all' || minLiquidity > 0 || minSafety > 0 || hideHighRisk || onlyWatchlist || ageFilter !== 'all'
                  ? 'btn-gold'
                  : 'surface-soft border hairline text-main'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {t(lang, 'فیلتر', 'Filter')}
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOnlyWatchlist((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition ${
                onlyWatchlist ? 'bg-amber-500 text-slate-950 shadow-sm' : 'surface-soft text-sub hover:text-main'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${onlyWatchlist ? 'fill-slate-950' : 'text-amber-400'}`} />
              <span>{t(lang, 'نشان‌شده', 'Saved')}</span>
              <span className="num">({watchlist.length})</span>
            </button>
            <div className="inline-flex items-center gap-1.5 text-xs text-dim">
              <ArrowUpDown className="w-3.5 h-3.5" />
              <CustomSelect
                size="sm"
                value={sortBy}
                onChange={(next) => setSortBy(next as SortKey)}
                ariaLabel={t(lang, 'مرتب‌سازی', 'Sort')}
                options={[
                  { value: 'hot', label: t(lang, 'مرتب‌سازی: داغ‌ترین', 'Sort: Hottest') },
                  { value: 'alpha_desc', label: t(lang, 'بیشترین امتیاز آلفا', 'Highest Alpha') },
                  { value: 'ch5m_desc', label: t(lang, 'بیشترین مومنتوم ۵دقیقه', 'Top 5m Momentum') },
                  { value: 'ch1_desc', label: t(lang, 'بیشترین رشد ۱ساعته', 'Top 1h Gainers') },
                  { value: 'ch24_desc', label: t(lang, 'بیشترین رشد ۲۴ساعته', 'Top 24h Gainers') },
                  { value: 'buy_pressure_desc', label: t(lang, 'بیشترین فشار خرید', 'Highest Buy Pressure') },
                  { value: 'vol_desc', label: t(lang, 'بیشترین حجم ۲۴ساعته', 'Highest 24h Vol') },
                  { value: 'liq_desc', label: t(lang, 'بیشترین نقدینگی', 'Highest Liquidity') },
                  { value: 'safety_desc', label: t(lang, 'بیشترین امتیاز امنیت', 'Safest First') },
                  { value: 'age_asc', label: t(lang, 'تازه‌لیست‌شده‌ترین', 'Newest First') },
                ]}
              />
            </div>
          </div>
        </div>

        <div className={`${filtersOpen ? 'flex' : 'hidden'} sm:flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 pt-2.5 border-t hairline`}>
          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
            {CHAINS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setChain(ch.id)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                  chain === ch.id
                    ? 'bg-[var(--gold)] text-white shadow-sm'
                    : 'surface-soft text-sub hover:text-main'
                }`}
              >
                {ch.id !== 'all' && <ChainLogo chain={ch.id} size={15} />}
                <span>{ch.id === 'all' ? t(lang, 'همه', 'All') : ch.label}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            {/* Pair Age Filter */}
            <CustomSelect
              size="sm"
              className="w-full sm:w-auto"
              value={ageFilter}
              onChange={(next) => setAgeFilter(next as AgeFilter)}
              ariaLabel={t(lang, 'سن جفت‌ارز', 'Pair Age')}
              options={[
                { value: 'all', label: t(lang, 'سن جفت: همه', 'Age: All') },
                { value: 'lt1h', label: t(lang, 'کمتر از ۱ ساعت', '< 1 Hour') },
                { value: 'lt6h', label: t(lang, 'کمتر از ۶ ساعت', '< 6 Hours') },
                { value: 'lt24h', label: t(lang, 'کمتر از ۲۴ ساعت', '< 24 Hours') },
                { value: 'gt24h', label: t(lang, 'بالغ (> ۲۴ ساعت)', 'Mature (> 24h)') },
              ]}
            />

            {/* Min 24h Volume */}
            <CustomSelect
              size="sm"
              className="w-full sm:w-auto"
              value={String(minVol24h)}
              onChange={(next) => setMinVol24h(Number(next))}
              ariaLabel={t(lang, 'حداقل حجم ۲۴ساعته', 'Min 24h Vol')}
              options={[
                { value: '0', label: t(lang, 'حجم ۲۴h: همه', 'Vol 24h: Any') },
                { value: '50000', label: 'Vol $50K+' },
                { value: '250000', label: 'Vol $250K+' },
                { value: '1000000', label: 'Vol $1M+' },
              ]}
            />

            {/* Min Buy Pressure */}
            <CustomSelect
              size="sm"
              className="w-full sm:w-auto col-span-2 sm:col-span-1"
              value={String(minBuyPressure)}
              onChange={(next) => setMinBuyPressure(Number(next))}
              ariaLabel={t(lang, 'فشار خرید', 'Buy Pressure')}
              options={[
                { value: '0', label: t(lang, 'فشار خرید: همه', 'Buy %: Any') },
                { value: '55', label: t(lang, 'فشار خرید ۵۵٪+', 'Buys ≥ 55%') },
                { value: '65', label: t(lang, 'فشار خرید ۶۵٪+', 'Buys ≥ 65%') },
              ]}
            />

            {/* Min Liquidity Quick Chips */}
            <div className="col-span-2 sm:col-span-1 flex flex-wrap items-center gap-1">
              <span className="text-[11px] font-bold text-dim">{t(lang, 'نقدینگی:', 'Liq:')}</span>
              {[
                { val: 0, label: t(lang, 'همه', 'All') },
                { val: 10_000, label: '$10K+' },
                { val: 50_000, label: '$50K+' },
                { val: 100_000, label: '$100K+' },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setMinLiquidity(opt.val)}
                  className={`num px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition ${
                    minLiquidity === opt.val
                      ? 'bg-[var(--gold)] text-white'
                      : 'surface-soft text-sub hover:text-main'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl surface-soft border hairline">
              <span className="text-[11px] font-bold text-dim whitespace-nowrap">
                {t(lang, 'امنیت:', 'Safety:')} <strong className="num text-main">{minSafety}+</strong>
              </span>
              <SmoothSlider
                min={0}
                max={80}
                step={10}
                value={minSafety}
                onChange={setMinSafety}
                accent="jade"
                className="flex-1 sm:w-20"
              />
            </div>

            <div className="px-2.5 py-1.5 rounded-xl surface-soft border hairline flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-main inline-flex items-center gap-1 truncate">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                {t(lang, 'حذف پرریسک‌ها', 'Hide Risky')}
              </span>
              <IosSwitch
                checked={hideHighRisk}
                onChange={setHideHighRisk}
                accent="emerald"
                size="sm"
                ariaLabel={t(lang, 'حذف پرریسک‌ها', 'Hide Risky')}
              />
            </div>

            <button
              type="button"
              onClick={() => setOnlyWatchlist((v) => !v)}
              className={`sm:hidden col-span-2 px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
                onlyWatchlist ? 'bg-amber-500 text-slate-950' : 'surface-soft border hairline text-sub'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              <span>{t(lang, 'فقط نشان‌شده‌ها', 'Saved Only')}</span>
              <span className="num">({watchlist.length})</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4. LIVE TOKENS GRID */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="panel rounded-[24px] p-5 h-60 animate-pulse" />
          ))}
        </div>
      ) : displayedTokens.length === 0 ? (
        <div className="panel rounded-[24px] p-10 text-center text-sm text-dim">
          {onlyWatchlist
            ? t(lang, 'توکنی در لیست نشان‌شده‌های شما نیست. روی ستاره کارت‌ها کلیک کنید.', 'No tokens in your watchlist yet.')
            : t(
                lang,
                'توکنی با این فیلتر پیدا نشد. حداقل امنیت یا نقدینگی را کمتر کنید.',
                'No tokens found for these filters. Try lowering Min Safety or Liquidity.'
              )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {displayedTokens.map((tok) => {
            const safeTone =
              tok.safetyScore >= 70
                ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
                : tok.safetyScore >= 50
                  ? 'bg-amber-500/15 text-amber-900 dark:text-amber-300 border-amber-500/35'
                  : 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/30';
            const totalTx = Math.max(1, tok.buys1h + tok.sells1h);
            const buyRatio = Math.round((tok.buys1h / totalTx) * 100);
            const isStarred = watchlist.includes(tok.tokenAddress);

            return (
              <article
                key={`${tok.chain}-${tok.pairAddress}`}
                className="panel panel-hover rounded-[24px] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative shrink-0">
                        <CoinIcon symbol={tok.symbol} imageUrl={tok.imageUrl} size={42} />
                        <div className="absolute -bottom-1 -end-1 ring-2 ring-[var(--panel)] rounded-full">
                          <ChainLogo chain={tok.chain} size={17} />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-black text-sm text-main truncate">{tok.symbol}</span>
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--gold)]/15 text-[var(--gold)]">
                            {tok.chain === 'solana' ? 'SOL' : tok.chain.toUpperCase()}
                          </span>
                        </div>
                        <div className="text-[11px] text-dim truncate">
                          {tok.name} · {fmtAge(tok.ageMinutes, !isFa)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-1.5 shrink-0">
                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${safeTone}`}
                        >
                          <ShieldCheck className="w-3 h-3" />
                          <span className="num">{tok.safetyScore}/100</span>
                        </span>
                        <span className="text-[9px] font-extrabold text-dim">
                          Alpha <span className="num text-[var(--gold)]">{tok.alphaScore}</span>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleWatch(tok.tokenAddress)}
                        title={t(lang, 'افزودن به نشان‌شده‌ها', 'Watchlist')}
                        className="p-1.5 rounded-lg surface-soft hover:border-[var(--line-strong)] transition"
                      >
                        <Star className={`w-3.5 h-3.5 ${isStarred ? 'fill-amber-400 text-amber-400' : 'text-dim'}`} />
                      </button>
                    </div>
                  </div>

                  {tok.smartMoneyBuyers.length > 0 && (
                    <div className="text-[11px] font-extrabold px-2.5 py-1.5 rounded-xl bg-[var(--gold)]/12 text-[var(--gold)] border border-[var(--gold)]/25 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {t(lang, 'ورود پول هوشمند:', 'Smart Money:')}{' '}
                        {tok.smartMoneyBuyers.map((b) => b.traderName).join('، ')}
                      </span>
                    </div>
                  )}

                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-black text-base text-main num">{fmtTokenPrice(tok.priceUsd)}</span>
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold num">
                      <span
                        className={`px-1.5 py-0.5 rounded-md ${
                          (tok.priceChange5m ?? 0) >= 0
                            ? 'bg-emerald-500/12 text-jade'
                            : 'bg-rose-500/12 text-loss'
                        }`}
                      >
                        5m: {fmtSignedPct(tok.priceChange5m ?? 0)}
                      </span>
                      <span className={tok.priceChange1h >= 0 ? 'text-jade' : 'text-loss'}>
                        1h: {fmtSignedPct(tok.priceChange1h)}
                      </span>
                      <span className={tok.priceChange24h >= 0 ? 'text-jade' : 'text-loss'}>
                        24h: {fmtSignedPct(tok.priceChange24h)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1 text-center surface-soft rounded-xl p-2 text-[10.5px]">
                    <div>
                      <div className="text-[9.5px] text-dim">{t(lang, 'نقدینگی', 'Liq')}</div>
                      <div className="font-black text-main num">{fmtUsd(tok.liquidityUsd, 0)}</div>
                    </div>
                    <div>
                      <div className="text-[9.5px] text-dim">{t(lang, 'حجم ۲۴h', 'Vol 24h')}</div>
                      <div className="font-black text-main num">{fmtUsd(tok.volume24hUsd, 0)}</div>
                    </div>
                    <div>
                      <div className="text-[9.5px] text-dim">MCap</div>
                      <div className="font-black text-main num">{fmtUsd(tok.marketCapUsd, 0)}</div>
                    </div>
                    <div>
                      <div className="text-[9.5px] text-dim">Liq/MC</div>
                      <div className="font-black num text-blue-600 dark:text-sky-300">
                        {tok.marketCapUsd > 0 ? `${Math.min(100, Math.round((tok.liquidityUsd / tok.marketCapUsd) * 100))}%` : '—'}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[10px] font-bold mb-1">
                      <span className="text-jade">
                        {t(lang, 'خرید ۱ساعته:', '1h Buys:')}{' '}
                        <span className="num">
                          {tok.buys1h} ({buyRatio}%)
                        </span>
                      </span>
                      <span className="text-loss">
                        {t(lang, 'فروش:', 'Sells:')} <span className="num">{tok.sells1h}</span>
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-rose-500/35 overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${buyRatio}%` }} />
                    </div>
                  </div>
                </div>

                <div className="flex flex-nowrap items-center gap-1.5 pt-2 border-t hairline">
                  {onAnalyzeWithAi && (
                    <button
                      type="button"
                      onClick={() =>
                        onAnalyzeWithAi({
                          entityType: 'token',
                          token: tok,
                          titleHint: `${tok.symbol} (${tok.chain.toUpperCase()})`,
                        })
                      }
                      className="px-2 py-2 rounded-xl text-[11px] font-black bg-emerald-500/14 hover:bg-emerald-500/22 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>AI</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onQuickScalp(tok)}
                    className="flex-1 min-w-0 btn-gold py-2 px-2 rounded-xl text-[11px] font-black whitespace-nowrap inline-flex items-center justify-center gap-1"
                  >
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t(lang, 'اسکلپ', 'Scalp')}</span>
                  </button>
                  {onOpenChart && (
                    <button
                      type="button"
                      onClick={() => onOpenChart(tok)}
                      title={t(lang, 'چارت زنده کندلی', 'Live Candlestick Chart')}
                      className="btn-ghost px-2 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
                    >
                      <LineChart className="w-3.5 h-3.5 text-blue-500" />
                      <span className="hidden sm:inline">{t(lang, 'چارت', 'Chart')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={scanningId === tok.tokenAddress}
                    onClick={() => void runScan(tok)}
                    className="btn-ghost px-2 py-2 rounded-xl text-[11px] font-extrabold disabled:opacity-60 shrink-0 whitespace-nowrap"
                  >
                    {scanningId === tok.tokenAddress ? '...' : t(lang, 'اسکن', 'Scan')}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyCA(tok.tokenAddress)}
                    title={t(lang, 'کپی آدرس کانترکت', 'Copy CA')}
                    className="btn-ghost p-2 rounded-xl text-sub shrink-0"
                  >
                    {copiedAddr === tok.tokenAddress ? (
                      <Check className="w-4 h-4 text-jade" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                  <a
                    href={tok.url}
                    target="_blank"
                    rel="noreferrer"
                    title="DexScreener"
                    className="btn-ghost p-2 rounded-xl text-sub shrink-0"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Anti-Rug Live Scan Modal (portaled above sticky header) */}
      {scanReport &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-3"
            onClick={() => setScanReport(null)}
          >
            <div
              className="w-full max-w-md panel rounded-[28px] p-5 sm:p-6 space-y-4 border border-[var(--line-strong)] tab-enter"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  {scanReport.report.isHoneypot || scanReport.report.safetyScore < 50 ? (
                    <ShieldAlert className="w-7 h-7 text-loss shrink-0" />
                  ) : (
                    <ShieldCheck className="w-7 h-7 text-jade shrink-0" />
                  )}
                  <div>
                    <h3 className="font-black text-base text-main">
                      {t(lang, 'گزارش زنده سپر ضداسکم', 'Live Anti-Rug Report')} · {scanReport.token}
                    </h3>
                    <div className="text-[11px] text-dim uppercase">
                      {scanReport.report.source} · {scanReport.report.chain}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-sm font-black px-3 py-1 rounded-full num ${
                    scanReport.report.safetyScore >= 70
                      ? 'bg-emerald-500/15 text-jade'
                      : 'bg-rose-500/15 text-loss'
                  }`}
                >
                  {scanReport.report.safetyScore}/100
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="surface-soft rounded-xl p-2.5">
                  <div className="text-dim">Honeypot</div>
                  <div className={`font-black mt-0.5 ${scanReport.report.isHoneypot ? 'text-loss' : 'text-jade'}`}>
                    {scanReport.report.isHoneypot ? t(lang, 'خطرناک!', 'YES!') : t(lang, 'پاک ✓', 'Clean ✓')}
                  </div>
                </div>
                <div className="surface-soft rounded-xl p-2.5">
                  <div className="text-dim">{t(lang, 'مالیات خرید / فروش', 'Buy / Sell Tax')}</div>
                  <div className="font-black text-main num mt-0.5">
                    {scanReport.report.buyTaxPct}% / {scanReport.report.sellTaxPct}%
                  </div>
                </div>
                <div className="surface-soft rounded-xl p-2.5">
                  <div className="text-dim">{t(lang, 'ساخت توکن (Mint)', 'Mintable')}</div>
                  <div className={`font-black mt-0.5 ${scanReport.report.mintable ? 'text-amber' : 'text-jade'}`}>
                    {scanReport.report.mintable ? t(lang, 'فعال', 'Active') : t(lang, 'غیرفعال ✓', 'Revoked ✓')}
                  </div>
                </div>
                <div className="surface-soft rounded-xl p-2.5">
                  <div className="text-dim">{t(lang, 'قفل نقدینگی (LP)', 'LP Locked')}</div>
                  <div className="font-black text-main num mt-0.5">{scanReport.report.lpLockedPct}%</div>
                </div>
              </div>

              {scanReport.report.warnings.length > 0 && (
                <div className="text-xs text-sub surface-soft rounded-xl p-3 space-y-1">
                  {scanReport.report.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => setScanReport(null)}
                className="w-full btn-gold py-2.5 rounded-xl text-xs"
              >
                {t(lang, 'بستن گزارش', 'Close Report')}
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
