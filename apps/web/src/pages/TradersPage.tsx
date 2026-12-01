import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpDown,
  ArrowUpFromLine,
  Ban,
  BarChart3,
  Bot,
  CheckCircle2,
  ExternalLink,
  Flame,
  Globe,
  Layers,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trophy,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import type { ChainId, CopyRule, SmartTrader, SuspiciousTraderRecord, VaultId, WalletSessionState } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import { fmtSignedPct, fmtSignedUsd, fmtUsd, shortAddr } from '../lib/format';
import { TomanEq } from '../components/TomanContext';
import { SparklineChart } from '../components/SparklineChart';
import { ChainLogo } from '../components/BrandLogos';
import type { AiAnalyzeRequest } from '../components/AiAnalyzeModal';
import { IosSwitch } from '../components/IosSwitch';
import { CustomSelect } from '../components/CustomSelect';
import type { VaultModalMode } from '../components/VaultTransferModal';
import { CompoundModeBar } from '../components/CompoundModeBar';
import type { SettingsSectionId } from './SettingsPage';

const SORTS: Array<{ id: string; fa: string; en: string }> = [
  { id: 'pnl24h', fa: 'پربازده ۲۴ ساعته', en: 'Top 24h PnL' },
  { id: 'pnl30d', fa: 'بیشترین سود ۳۰ روزه', en: 'Top 30D PnL' },
  { id: 'winrate', fa: 'بالاترین نرخ برد (Win Rate)', en: 'Highest Win Rate' },
  { id: 'consistent', fa: 'پایدارترین / کمترین افت', en: 'Most Consistent' },
  { id: 'copyable', fa: 'بیشترین کپی‌پذیری (ضد-MEV)', en: 'Highest Copyability' },
  { id: 'profitFactor', fa: 'بهترین فاکتور سود (PF)', en: 'Best Profit Factor' },
  { id: 'scalpers', fa: 'بهترین اسکلپرها', en: 'Best Scalpers' },
  { id: 'trades30d', fa: 'فعال‌ترین (تعداد ترید)', en: 'Most Active' },
  { id: 'followers', fa: 'محبوب‌ترین (دنبال‌کننده)', en: 'Most Followed' },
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

const STYLES: Array<{ id: 'all' | 'scalper' | 'swing' | 'whale'; fa: string; en: string }> = [
  { id: 'all', fa: 'همه سبک‌ها', en: 'All Styles' },
  { id: 'scalper', fa: 'اسکلپر سریع', en: 'Scalper' },
  { id: 'swing', fa: 'سوئینگ میان‌مدت', en: 'Swing' },
  { id: 'whale', fa: 'نهنگ سرمایه‌دار', en: 'Whale' },
];

function explorerWalletUrl(chain: ChainId, address: string): string {
  switch (chain) {
    case 'solana':
      return `https://solscan.io/account/${address}`;
    case 'tron':
      return `https://tronscan.org/#/address/${address}`;
    case 'base':
      return `https://basescan.org/address/${address}`;
    case 'bsc':
      return `https://bscscan.com/address/${address}`;
    case 'arbitrum':
      return `https://arbiscan.io/address/${address}`;
    case 'ethereum':
    default:
      return `https://etherscan.io/address/${address}`;
  }
}

export function TradersPage({
  lang,
  session,
  hideBalances = false,
  rules = [],
  suspiciousTraders = [],
  onSelectTrader,
  onQuickCopy,
  onFollowTraderAi,
  onUnfollowTrader,
  onOpenSmartBundle,
  onAnalyzeWithAi,
  onToggleRule,
  onBulkToggleRules,
  onEditRule,
  onOpenVaultModal,
  onSuspiciousChanged,
  onToggleCompoundCopy,
  onOpenSettings,
  onToast,
}: {
  lang: Lang;
  session?: WalletSessionState;
  hideBalances?: boolean;
  rules?: CopyRule[];
  suspiciousTraders?: SuspiciousTraderRecord[];
  onSelectTrader: (trader: SmartTrader) => void;
  onQuickCopy: (trader: SmartTrader) => void;
  onFollowTraderAi?: (trader: SmartTrader) => Promise<void>;
  onUnfollowTrader?: (rule: CopyRule, trader: SmartTrader) => Promise<void>;
  onOpenSmartBundle?: (traders: SmartTrader[]) => void;
  onAnalyzeWithAi?: (req: AiAnalyzeRequest) => void;
  onToggleRule?: (rule: CopyRule) => Promise<void>;
  onBulkToggleRules?: (status: 'active' | 'paused') => Promise<void>;
  onEditRule?: (rule: CopyRule) => void;
  onOpenVaultModal?: (mode: VaultModalMode, vault: VaultId) => void;
  onSuspiciousChanged?: () => Promise<void> | void;
  onToggleCompoundCopy?: (enabled: boolean) => Promise<void>;
  onOpenSettings?: (section: SettingsSectionId) => void;
  onToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const isFa = lang === 'fa';
  const [busyFollowId, setBusyFollowId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [sectionTab, setSectionTab] = useState<'discover' | 'followed' | 'suspicious'>('discover');
  const [sort, setSort] = useState<string>(() => {
    try {
      return JSON.parse(localStorage.getItem('dollarino_traders_prefs_v1') || '{}').sort || 'pnl24h';
    } catch {
      return 'pnl24h';
    }
  });
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>(() => {
    try {
      return JSON.parse(localStorage.getItem('dollarino_traders_prefs_v1') || '{}').sortDir === 'asc'
        ? 'asc'
        : 'desc';
    } catch {
      return 'desc';
    }
  });
  const [chain, setChain] = useState<'all' | ChainId>(() => {
    try {
      return JSON.parse(localStorage.getItem('dollarino_traders_prefs_v1') || '{}').chain || 'all';
    } catch {
      return 'all';
    }
  });
  const [query, setQuery] = useState('');
  const [minWinRate, setMinWinRate] = useState<number>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_traders_prefs_v1') || '{}').minWinRate;
      return typeof v === 'number' ? v : 0;
    } catch {
      return 0;
    }
  });
  const [maxDrawdown, setMaxDrawdown] = useState<number>(0);
  const [minProfitFactor, setMinProfitFactor] = useState<number>(0);
  const [style, setStyle] = useState<'all' | 'scalper' | 'swing' | 'whale'>('all');
  const [onlyCopyable, setOnlyCopyable] = useState<boolean>(() => {
    try {
      return Boolean(JSON.parse(localStorage.getItem('dollarino_traders_prefs_v1') || '{}').onlyCopyable);
    } catch {
      return false;
    }
  });
  const [onlyFavs, setOnlyFavs] = useState<boolean>(() => {
    try {
      return Boolean(JSON.parse(localStorage.getItem('dollarino_traders_prefs_v1') || '{}').onlyFavs);
    } catch {
      return false;
    }
  });
  const [showFollowedInDiscover, setShowFollowedInDiscover] = useState<boolean>(true);
  const [refreshingOnline, setRefreshingOnline] = useState(false);
  const [aiPicking, setAiPicking] = useState(false);
  const [sourceMeta, setSourceMeta] = useState<{
    total?: number;
    onlineDiscovered: number;
    livePoolsSynced?: number;
    lastRefreshedAt: string | null;
    sources: string[];
    chainCounts?: Record<string, number>;
  } | null>(null);
  const [suspBusyId, setSuspBusyId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        'dollarino_traders_prefs_v1',
        JSON.stringify({ sort, sortDir, chain, minWinRate, onlyCopyable, onlyFavs })
      );
    } catch {
      // ignore
    }
  }, [sort, sortDir, chain, minWinRate, onlyCopyable, onlyFavs]);

  const [favIds, setFavIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('dollarino_fav_traders');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  useEffect(() => {
    if (!compareOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCompareOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compareOpen]);

  const [traders, setTraders] = useState<SmartTrader[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const toggleFav = (id: string) => {
    setFavIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem('dollarino_fav_traders', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const fetchTraders = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await api.getTraders({
        sort,
        sortDir,
        chain: chain === 'all' ? undefined : chain,
        copyableOnly: onlyCopyable || sort === 'copyable' ? true : undefined,
        minWinRate: minWinRate > 0 ? minWinRate : undefined,
        maxDrawdown: maxDrawdown > 0 ? maxDrawdown : undefined,
        minProfitFactor: minProfitFactor > 0 ? minProfitFactor : undefined,
        style: style !== 'all' ? style : undefined,
        search: query.trim() || undefined,
      });
      setTraders(res.traders || []);
      if (res.meta) setSourceMeta(res.meta);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Failed to load traders');
    } finally {
      setLoading(false);
    }
  }, [sort, sortDir, chain, onlyCopyable, minWinRate, maxDrawdown, minProfitFactor, style, query]);

  const activeFilterCount =
    (chain !== 'all' ? 1 : 0) +
    (onlyCopyable ? 1 : 0) +
    (onlyFavs ? 1 : 0) +
    (minWinRate > 0 ? 1 : 0) +
    (maxDrawdown > 0 ? 1 : 0) +
    (minProfitFactor > 0 ? 1 : 0) +
    (style !== 'all' ? 1 : 0);

  const resetAllFilters = () => {
    setChain('all');
    setOnlyCopyable(false);
    setOnlyFavs(false);
    setMinWinRate(0);
    setMaxDrawdown(0);
    setMinProfitFactor(0);
    setStyle('all');
    setQuery('');
    setShowFollowedInDiscover(true);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void fetchTraders(), 150);
    return () => window.clearTimeout(timer);
  }, [fetchTraders]);

  const handleRefreshOnline = async () => {
    setRefreshingOnline(true);
    try {
      const res = await api.refreshTradersOnline();
      if (res.meta) setSourceMeta(res.meta);
      await fetchTraders();
      onToast?.(
        t(
          lang,
          `لیست تریدرها از منابع زنده (${res.sources.join(' + ')}) بروزرسانی شد (${res.discoveredCount} تریدر جدید آنلاین).`,
          `Refreshed live from ${res.sources.join(' + ')} (${res.discoveredCount} online traders).`
        ),
        'success'
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Refresh failed', 'error');
    } finally {
      setRefreshingOnline(false);
    }
  };

  const handleAiPickBestTrader = async () => {
    setAiPicking(true);
    try {
      const rec = await api.recommendBestTrader();
      if (onAnalyzeWithAi && rec.bestTrader) {
        onAnalyzeWithAi({
          entityType: 'trader',
          traderId: rec.bestTrader.id,
          titleHint: rec.bestTrader.name,
        });
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'AI pick failed', 'error');
    } finally {
      setAiPicking(false);
    }
  };

  const followedTraderIds = useMemo(() => new Set(rules.map((r) => r.traderId)), [rules]);
  const ruleByTraderId = useMemo(() => {
    const m = new Map<string, CopyRule>();
    for (const r of rules) m.set(r.traderId, r);
    return m;
  }, [rules]);
  const activeSuspicious = useMemo(
    () => suspiciousTraders.filter((s) => s.status !== 'restored'),
    [suspiciousTraders]
  );
  const suspiciousIds = useMemo(() => new Set(activeSuspicious.map((s) => s.traderId)), [activeSuspicious]);

  // DISCOVER list: excludes quarantined suspicious traders; optionally hides already-followed traders
  const discoverTraders = useMemo(() => {
    return traders.filter((tr) => {
      if (!showFollowedInDiscover && followedTraderIds.has(tr.id)) return false;
      if (suspiciousIds.has(tr.id)) return false;
      if (onlyFavs && !favIds.includes(tr.id)) return false;
      return true;
    });
  }, [traders, showFollowedInDiscover, followedTraderIds, suspiciousIds, onlyFavs, favIds]);

  // FOLLOWED list: matches user's CopyRules to trader profiles
  const followedItems = useMemo(() => {
    return rules.map((rule) => ({
      rule,
      trader: traders.find((tr) => tr.id === rule.traderId) || null,
    }));
  }, [rules, traders]);

  const displayedTraders = discoverTraders;

  const comparedTraders = useMemo(
    () => traders.filter((tr) => compareIds.includes(tr.id)),
    [traders, compareIds]
  );

  const looksLikeAddress =
    /^0x[a-fA-F0-9]{12,}$/.test(query.trim()) ||
    (/^[1-9A-HJ-NP-Za-km-z]{28,50}$/.test(query.trim()) && !query.trim().includes(' '));

  const inspectAddress = async (addrOverride?: string) => {
    const addr = (addrOverride || query).trim();
    if (!addr) return;
    setInspectBusy(true);
    try {
      const detectedChain: ChainId = addr.startsWith('0x') ? (chain === 'all' ? 'bsc' : chain) : 'solana';
      const res = await api.getTraderDetail(addr, detectedChain);
      if (res.trader) onSelectTrader(res.trader);
    } finally {
      setInspectBusy(false);
    }
  };

  const activeCopyRulesCount = rules.filter((r) => r.status === 'active').length;
  const totalAllocatedBudgetUsd = rules
    .filter((r) => r.status === 'active')
    .reduce((acc, r) => acc + (r.allocatedBudgetUsd || 0), 0);
  const copyVaultFree = session?.copyVaultBalanceUsd ?? session?.vaults?.copy?.freeBalanceUsd ?? 0;
  const copyVaultInPos = session?.vaults?.copy?.inPositionsUsd ?? 0;
  const copyVaultOpenCount = session?.vaults?.copy?.openPositionsCount ?? 0;
  const copyVaultPnl =
    (session?.vaults?.copy?.realizedPnlUsd ?? 0) + (session?.vaults?.copy?.unrealizedPnlUsd ?? 0);
  const maskVal = (val: string) => (hideBalances ? '•••••' : val);

  return (
    <div className="space-y-4">
      {/* 0. ISOLATED COPY-TRADE VAULT BAR (Matches Radar & Compound Vaults!) */}
      {session && (
        <section className="panel-elevated rounded-3xl p-3.5 sm:p-4 border border-blue-500/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-blue-500/15 border border-blue-500/35 text-blue-600 dark:text-sky-300 grid place-items-center shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-black text-main">
                  {t(lang, 'خزانه اختصاصی کپی‌ترید نهنگ‌ها', 'Isolated Whale Copy-Trade Vault')}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-500/15 text-blue-600 dark:text-sky-300">
                  {t(lang, '۱۰۰٪ مجزا از رادار و سود مرکب', '100% Isolated')}
                </span>
                {rules.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 num">
                    {activeCopyRulesCount}/{rules.length} {t(lang, 'ربات فعال', 'active bots')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 sm:gap-4 flex-wrap text-[11px] text-sub mt-0.5">
                <span className="inline-flex items-center gap-1">
                  {t(lang, 'نقد آزاد:', 'Free:')}{' '}
                  <strong className="num text-jade font-black">{maskVal(fmtUsd(copyVaultFree, 2))}</strong>
                  <TomanEq usd={copyVaultFree} compact hidden={hideBalances} lang={lang} className="text-[10px] text-dim" />
                </span>
                <span className="inline-flex items-center gap-1">
                  {t(lang, 'در معامله باز:', 'In Trades:')}{' '}
                  <strong className="num text-main font-black">{maskVal(fmtUsd(copyVaultInPos, 2))}</strong>{' '}
                  ({copyVaultOpenCount})
                  <TomanEq usd={copyVaultInPos} compact hidden={hideBalances} lang={lang} className="text-[10px] text-dim" />
                </span>
                <span className="inline-flex items-center gap-1">
                  {t(lang, 'سود/زیان کپی:', 'Copy PnL:')}{' '}
                  <strong className={`num font-black ${copyVaultPnl >= 0 ? 'text-jade' : 'text-rose-acc'}`}>
                    {maskVal(fmtSignedUsd(copyVaultPnl))}
                  </strong>
                  <TomanEq usd={copyVaultPnl} signed compact hidden={hideBalances} lang={lang} className="text-[10px] text-dim" />
                </span>
                {totalAllocatedBudgetUsd > 0 && (
                  <span className="hidden md:inline">
                    {t(lang, 'بودجه تخصیص‌یافته:', 'Allocated:')}{' '}
                    <strong className="num text-main font-black">{maskVal(fmtUsd(totalAllocatedBudgetUsd, 0))}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5 w-full sm:w-auto">
            {onOpenVaultModal && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenVaultModal('deposit', 'copy')}
                  className="px-2.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-black inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
                  {t(lang, 'شارژ خزانه', 'Fund')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenVaultModal('withdraw', 'copy')}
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
                onClick={() => onOpenSettings('copy_trade')}
                className="px-2.5 py-2 rounded-xl surface-soft hover:border-[var(--line-strong)] border border-[var(--line)] text-main text-[11px] font-black inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
              >
                <Settings2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                {t(lang, 'تنظیمات', 'Settings')}
              </button>
            )}
          </div>
        </section>
      )}

      {/* 0.5 INLINE COMPOUND STRATEGY TOGGLE BAR FOR COPY-TRADE */}
      {session && onToggleCompoundCopy && (
        <CompoundModeBar
          lang={lang}
          target="copy"
          strategy={session.compoundStrategy}
          onToggle={onToggleCompoundCopy}
          onOpenSettings={() => onOpenSettings?.('compound_ai')}
        />
      )}

      {/* 1. COMPACT SIGNATURE TROPHY HERO */}
      <section className="hero-trophy-card rounded-[24px] sm:rounded-[28px] p-4 sm:p-6 space-y-3">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 max-w-2xl">
            <img
              src="/images/transparent/trophy-copy-3d.webp"
              alt="Top Traders"
              className="w-11 h-11 sm:w-16 sm:h-16 object-contain shrink-0 drop-shadow-2xl animate-float"
            />
            <div>
              <h1 className="text-lg sm:text-2xl font-black tracking-tight">
                {t(lang, 'کشف تریدرهای برتر و نهنگ‌ها', 'Top On-Chain Traders & Whales')}
              </h1>
              <p className="hidden sm:block text-xs sm:text-[13px] text-blue-100/85 mt-1 leading-relaxed">
                {t(
                  lang,
                  'امتیاز کپی‌پذیری (ضد-MEV) و شبیه‌ساز سود ۳۰ روزه را قبل از شروع کپی بررسی کنید.',
                  'Verify Anti-MEV copyability and backtest 30D custom SL/3-TP returns before copying.'
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5 w-full sm:w-auto">
            <button
              type="button"
              disabled={refreshingOnline}
              onClick={() => void handleRefreshOnline()}
              className="px-2.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-black text-[11px] sm:text-xs transition inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${refreshingOnline ? 'animate-spin' : ''}`} />
              {refreshingOnline ? t(lang, 'کشف...', '...') : t(lang, 'بروزرسانی', 'Refresh')}
            </button>
            <button
              type="button"
              disabled={aiPicking}
              onClick={() => void handleAiPickBestTrader()}
              className="px-2.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] sm:text-xs shadow-md transition inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
            >
              {aiPicking ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Sparkles className="w-3.5 h-3.5 shrink-0" />}
              {t(lang, 'انتخاب AI', 'AI Pick')}
            </button>
            {onOpenSmartBundle && discoverTraders.length >= 2 && (
              <button
                type="button"
                onClick={() => onOpenSmartBundle(discoverTraders)}
                className="px-2.5 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-950 font-black text-[11px] sm:text-xs shadow-md hover:brightness-105 transition inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                {t(lang, 'سبد ۳ تریدر', '3-Bundle')}
              </button>
            )}
          </div>
        </div>

        {sourceMeta && (
          <div className="relative z-10 flex flex-wrap items-center gap-2 text-[10px] font-bold text-blue-100/90">
            <span className="px-2.5 py-0.5 rounded-full bg-white/12 border border-white/15 inline-flex items-center gap-1">
              <Globe className="w-3 h-3 text-sky-300" />
              {t(lang, 'منابع زنده:', 'Live Sources:')} {sourceMeta.sources.join(' · ')}
            </span>
            {typeof sourceMeta.total === 'number' && sourceMeta.total > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-blue-400/20 text-blue-100 border border-blue-300/30 num">
                {sourceMeta.total} {t(lang, 'تریدر تاییدشده', 'verified traders')}
              </span>
            )}
            {sourceMeta.onlineDiscovered > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 border border-emerald-300/30 num">
                +{sourceMeta.onlineDiscovered} {t(lang, 'ولت کشف‌شده زنده آن‌چین', 'live on-chain wallets')}
              </span>
            )}
          </div>
        )}

        <div className="relative z-10 flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-blue-200/80 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && looksLikeAddress) void inspectAddress();
              }}
              placeholder={t(
                lang,
                'جستجوی نام تریدر یا آدرس ولت...',
                'Search trader or paste wallet address...'
              )}
              className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-slate-950/60 backdrop-blur-md border border-white/20 text-xs sm:text-sm text-white placeholder:text-blue-200/60 outline-none focus:border-amber-300/70"
            />
          </div>
          {looksLikeAddress && (
            <button
              type="button"
              disabled={inspectBusy}
              onClick={() => void inspectAddress()}
              className="ios-glass-gold-btn px-4 py-2.5 rounded-xl text-xs inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {inspectBusy ? '...' : t(lang, 'بررسی آن‌چین', 'Inspect')}
            </button>
          )}
        </div>
      </section>

      {/* 1.5 MAIN 3-SECTION TABS: DISCOVER | FOLLOWED | SUSPICIOUS WATCHLIST */}
      <section className="panel rounded-2xl p-1.5 grid grid-cols-3 gap-1">
        <button
          type="button"
          onClick={() => setSectionTab('discover')}
          className={`py-2.5 px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer ${
            sectionTab === 'discover' ? 'btn-gold shadow-sm' : 'text-sub hover:text-main'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
          <span className="truncate">{t(lang, 'کشف', 'Discover')}</span>
          <span className={`num text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${sectionTab === 'discover' ? 'bg-white/20 text-white' : 'surface-soft text-dim'}`}>
            {discoverTraders.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSectionTab('followed')}
          className={`py-2.5 px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer ${
            sectionTab === 'followed' ? 'bg-emerald-600 text-white shadow-sm' : 'text-sub hover:text-main'
          }`}
        >
          <UserCheck className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
          <span className="truncate">{t(lang, 'دنبال‌شده', 'Followed')}</span>
          <span className={`num text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${sectionTab === 'followed' ? 'bg-white/20 text-white' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'}`}>
            {rules.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSectionTab('suspicious')}
          className={`py-2.5 px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer ${
            sectionTab === 'suspicious' ? 'bg-rose-600 text-white shadow-sm' : 'text-sub hover:text-main'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
          <span className="truncate">{t(lang, 'مشکوک', 'Watchlist')}</span>
          <span className={`num text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${sectionTab === 'suspicious' ? 'bg-white/20 text-white' : activeSuspicious.length > 0 ? 'bg-rose-500/20 text-rose-500' : 'surface-soft text-dim'}`}>
            {activeSuspicious.length}
          </span>
        </button>
      </section>

      {/* ==================== TAB B: FOLLOWED TRADERS ==================== */}
      {sectionTab === 'followed' && (
        <section className="space-y-3.5">
          {followedItems.length === 0 ? (
            <div className="panel rounded-3xl p-10 text-center space-y-3">
              <UserCheck className="w-10 h-10 mx-auto text-emerald-500 opacity-80" />
              <div className="text-sm font-black text-main">
                {t(lang, 'هنوز هیچ تریدری را دنبال نکرده‌اید', 'No followed traders yet')}
              </div>
              <p className="text-xs text-dim max-w-md mx-auto">
                {t(
                  lang,
                  'از تب «کشف تریدرها» یک تریدر برتر را انتخاب کنید (یا روی «انتخاب بهترین با AI» بزنید). پس از دنبال کردن، تریدر به این بخش منتقل می‌شود تا لیست کشف تمیز بماند.',
                  'Pick a verified trader from Discover (or click AI Best Pick). Once followed, they move here so your Discover feed stays uncluttered.'
                )}
              </p>
              <button
                type="button"
                onClick={() => setSectionTab('discover')}
                className="btn-gold px-5 py-2.5 rounded-xl text-xs font-black"
              >
                {t(lang, 'رفتن به کشف تریدرها', 'Browse Discover')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {followedItems.map(({ rule, trader }) => {
                const isActive = rule.status === 'active';
                const pnlPos = rule.realizedPnlUsd >= 0;
                return (
                  <article key={rule.id} className="panel rounded-[26px] p-4 sm:p-5 space-y-3.5 border border-emerald-500/25">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 grid place-items-center shrink-0">
                          <ChainLogo chain={rule.chain} size={22} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="font-black text-sm text-main truncate">{rule.traderName}</h3>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                              ✓ {t(lang, 'دنبال‌شده', 'Followed')}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${isActive ? 'bg-blue-500/15 text-blue-600 dark:text-blue-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                              {isActive ? t(lang, 'ربات فعال', 'Active') : t(lang, 'متوقف', 'Paused')}
                            </span>
                          </div>
                          <div className="text-[11px] text-dim num mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span>{shortAddr(rule.traderAddress)} · {rule.chain.toUpperCase()}</span>
                            {trader?.dataSource && (
                              <span className="px-1.5 py-0.2 rounded-md bg-slate-500/10 text-[9.5px] font-bold text-sub">
                                {trader.dataSource}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="text-end shrink-0">
                        <div className={`num text-sm font-black ${pnlPos ? 'text-jade' : 'text-loss'}`}>
                          {fmtSignedUsd(rule.realizedPnlUsd)}
                        </div>
                        <div className="text-[10px] text-dim num">
                          {rule.totalTrades} {t(lang, 'ترید', 'trades')}
                          {rule.realizedPnlUsd < 0 && rule.realizedPnlUsd > -1 ? ` · ${t(lang, 'بسته‌شده/کارمزد', 'realized/fee')}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 surface-soft rounded-2xl p-2.5 text-center">
                      <div>
                        <div className="text-[10px] text-dim">{t(lang, 'بودجه تخصیصی', 'Budget')}</div>
                        <div className="num text-xs font-black text-main">${rule.allocatedBudgetUsd}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-dim">{t(lang, 'هر معامله', 'Per Trade')}</div>
                        <div className="num text-xs font-black text-main">${rule.perTradeValue}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-dim">SL / TP1</div>
                        <div className="num text-xs font-black text-main">-{rule.slValue}% / +{rule.tp1Target}%</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t hairline">
                      {onAnalyzeWithAi && (
                        <button
                          type="button"
                          onClick={() => onAnalyzeWithAi({ entityType: 'trader', traderId: rule.traderId, titleHint: rule.traderName })}
                          className="px-2.5 py-2 rounded-xl text-[11px] font-black bg-emerald-500/14 hover:bg-emerald-500/22 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {t(lang, 'تحلیل AI', 'AI')}
                        </button>
                      )}
                      {trader && (
                        <button
                          type="button"
                          onClick={() => onSelectTrader(trader)}
                          className="px-2.5 py-2 rounded-xl text-[11px] font-extrabold btn-ghost inline-flex items-center gap-1"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          {t(lang, 'شبیه‌ساز', 'Simulate')}
                        </button>
                      )}
                      {onEditRule && (
                        <button
                          type="button"
                          onClick={() => onEditRule(rule)}
                          className="flex-1 py-2 rounded-xl text-[11px] font-black bg-blue-500/14 hover:bg-blue-600 hover:text-white border border-blue-500/35 text-blue-700 dark:text-blue-300 inline-flex items-center justify-center gap-1 transition cursor-pointer"
                        >
                          <Settings2 className="w-3.5 h-3.5" />
                          {t(lang, 'تنظیمات', 'Settings')}
                        </button>
                      )}
                      {onUnfollowTrader && (
                        <button
                          type="button"
                          disabled={busyFollowId === rule.traderId}
                          onClick={async () => {
                            setBusyFollowId(rule.traderId);
                            try {
                              await onUnfollowTrader(
                                rule,
                                trader ||
                                  ({
                                    id: rule.traderId,
                                    name: rule.traderName,
                                    address: rule.traderAddress,
                                    chain: rule.chain,
                                  } as SmartTrader)
                              );
                            } finally {
                              setBusyFollowId(null);
                            }
                          }}
                          className="px-3 py-2 rounded-xl text-[11px] font-black bg-rose-600/16 hover:bg-rose-600 hover:text-white border border-rose-500/45 text-rose-700 dark:text-rose-200 inline-flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-50"
                        >
                          {busyFollowId === rule.traderId ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <UserMinus className="w-3.5 h-3.5" />
                          )}
                          {t(lang, 'ترک کردن', 'Unfollow')}
                        </button>
                      )}
                      {onToggleRule && (
                        <div className="px-2.5 py-1 rounded-xl surface-soft border hairline inline-flex items-center gap-2">
                          <span className="text-[10px] font-black text-sub">
                            {isActive ? t(lang, 'فعال', 'ON') : t(lang, 'متوقف', 'OFF')}
                          </span>
                          <IosSwitch
                            checked={isActive}
                            accent="emerald"
                            size="sm"
                            ariaLabel={isActive ? 'Active rule' : 'Paused rule'}
                            onChange={() => void onToggleRule(rule)}
                          />
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB C: SUSPICIOUS / AI QUARANTINED TRADERS ==================== */}
      {sectionTab === 'suspicious' && (
        <section className="space-y-3.5">
          <div className="panel rounded-2xl p-4 border border-rose-500/30 bg-rose-500/6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-xs sm:text-sm font-black text-main">
                  {t(lang, 'لیست قرنطینه تریدرهای مشکوک و کلاهبردار (نگهبان ۲۴/۷ AI)', 'Suspicious & Quarantined Traders (24/7 AI Watchdog)')}
                </div>
                <p className="text-[11px] text-sub leading-relaxed">
                  {t(
                    lang,
                    'هر زمان تریدری که دنبال می‌کنید رفتار مشکوک، افت سرمایه سنگین، روند ضرر پیاپی، خرید توکن اسکم یا الگوی MEV نشان دهد، هوش مصنوعی فوراً ربات او را متوقف کرده و با دلایل دقیق و منطقی به اینجا منتقل می‌کند.',
                    'Whenever a followed trader shows MEV abuse, severe drawdown, rug-token entries, or loss streaks, AI immediately pauses their copy bot and logs full forensic reasons here.'
                  )}
                </p>
              </div>
            </div>
          </div>

          {suspiciousTraders.length === 0 ? (
            <div className="panel rounded-3xl p-10 text-center space-y-2.5">
              <ShieldCheck className="w-10 h-10 mx-auto text-emerald-500" />
              <div className="text-sm font-black text-main">
                {t(lang, 'هیچ تریدر مشکوکی ثبت نشده است — همه تریدرها سالم‌اند!', 'No suspicious traders detected — all clear!')}
              </div>
              <p className="text-xs text-dim max-w-md mx-auto">
                {t(
                  lang,
                  'نگهبان هوشمند ۲۴/۷ به‌طور پیوسته عملکرد تمام تریدرهای دنبال‌شده را رصد می‌کند و در صورت مشاهده کوچک‌ترین تخلف یا خطر، فوراً اینجا گزارش می‌دهد.',
                  'The 24/7 AI Guardian continuously monitors all followed traders and automatically quarantines any threat here.'
                )}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {suspiciousTraders.map((item) => {
                const reasons = isFa ? item.reasonsFa : item.reasonsEn;
                const isRestored = item.status === 'restored';
                const isBlocked = item.status === 'permanently_blocked';
                return (
                  <article
                    key={item.id}
                    className={`panel rounded-[26px] p-4 sm:p-5 space-y-3 border ${
                      isRestored ? 'border-emerald-500/25 opacity-75' : 'border-rose-500/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                          <h3 className="font-black text-sm text-main truncate">{item.traderName}</h3>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/15 text-rose-600 dark:text-rose-300 uppercase">
                            {item.severity === 'critical'
                              ? t(lang, 'خطر بحرانی', 'CRITICAL')
                              : t(lang, 'ریسک بالا', 'HIGH RISK')} · {item.riskScore}/100
                          </span>
                        </div>
                        <div className="text-[11px] text-dim num mt-0.5">
                          {shortAddr(item.traderAddress)} · {item.chain.toUpperCase()}
                        </div>
                      </div>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-lg surface-soft text-sub shrink-0">
                        {isRestored
                          ? t(lang, 'بازگردانی‌شده', 'Restored')
                          : isBlocked
                            ? t(lang, 'مسدود دائم', 'Blocked')
                            : t(lang, 'قرنطینه AI', 'Quarantined')}
                      </span>
                    </div>

                    <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3 space-y-1.5">
                      <div className="text-[11px] font-black text-rose-700 dark:text-rose-300">
                        {t(lang, 'دلایل دقیق و منطقی شناسایی AI:', 'AI Forensic Evidence & Logical Reasons:')}
                      </div>
                      <ul className="space-y-1 text-[11px] text-main leading-relaxed">
                        {reasons.map((r, i) => (
                          <li key={i}>• {r}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="text-[11px] font-bold text-sub surface-soft rounded-xl px-3 py-2 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>{isFa ? item.actionTakenFa : item.actionTakenEn}</span>
                    </div>

                    <div className="flex items-center gap-2 pt-1 border-t hairline">
                      {!isBlocked && (
                        <button
                          type="button"
                          disabled={suspBusyId === item.traderId}
                          onClick={async () => {
                            setSuspBusyId(item.traderId);
                            try {
                              await api.updateSuspiciousTraderStatus(item.traderId, 'permanently_blocked');
                              await onSuspiciousChanged?.();
                              onToast?.(t(lang, 'تریدر به‌طور دائم مسدود شد.', 'Trader permanently blocked.'), 'info');
                            } finally {
                              setSuspBusyId(null);
                            }
                          }}
                          className="flex-1 py-2 rounded-xl text-[11px] font-black bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          {t(lang, 'مسدودسازی دائم', 'Block Permanently')}
                        </button>
                      )}
                      {!isRestored && (
                        <button
                          type="button"
                          disabled={suspBusyId === item.traderId}
                          onClick={async () => {
                            setSuspBusyId(item.traderId);
                            try {
                              await api.updateSuspiciousTraderStatus(item.traderId, 'restored');
                              await onSuspiciousChanged?.();
                              onToast?.(t(lang, 'تریدر به لیست کشف بازگردانده شد', 'Trader restored to Discover'), 'success');
                            } finally {
                              setSuspBusyId(null);
                            }
                          }}
                          className="flex-1 py-2 rounded-xl text-[11px] font-extrabold btn-ghost inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {t(lang, 'بازگردانی به لیست', 'Restore Trader')}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB A: DISCOVER TRADERS ==================== */}
      {sectionTab === 'discover' && (
      <>
      {/* 2. DISPLAY SORT ORDER FILTER + COLLAPSIBLE PRO FILTERS */}
      <section className="panel rounded-[22px] p-3 sm:p-4 space-y-2.5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] sm:flex sm:flex-wrap items-center justify-between gap-1.5 sm:gap-2">
          {/* Explicit Display Order (ترتیب نمایش) Selector + Asc/Desc Toggle */}
          <div className="contents sm:flex sm:items-center sm:gap-2 sm:flex-1 sm:min-w-0">
            <span className="hidden sm:inline-flex text-[11px] font-black text-sub items-center gap-1 shrink-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-blue-500" />
              {t(lang, 'ترتیب نمایش:', 'Sort By:')}
            </span>
            <div className="min-w-0 sm:w-56">
              <CustomSelect
                size="sm"
                fullWidth
                value={sort}
                onChange={(next) => setSort(next)}
                ariaLabel={t(lang, 'فیلتر ترتیب نمایش تریدرها', 'Trader Display Sort Order')}
                options={SORTS.map((s) => ({ value: s.id, label: isFa ? s.fa : s.en }))}
              />
            </div>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              title={t(lang, 'تغییر جهت مرتب‌سازی (نزولی / صعودی)', 'Toggle Sort Direction')}
              className="px-2.5 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-black text-main hover:border-blue-500/50 transition inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span>{sortDir === 'desc' ? t(lang, 'نزولی ↓', 'High ↓') : t(lang, 'صعودی ↑', 'Low ↑')}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className={`sm:hidden px-2.5 py-1.5 rounded-xl text-[11px] font-black inline-flex items-center gap-1 shrink-0 whitespace-nowrap ${
                filtersOpen || activeFilterCount > 0 ? 'btn-gold' : 'surface-soft border hairline text-main'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t(lang, 'فیلتر', 'Filter')}</span>
              {activeFilterCount > 0 && (
                <span className="num px-1.5 py-0.2 rounded-full bg-white/25 text-[10px] font-black">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setOnlyFavs((v) => !v)}
              className={`hidden sm:inline-flex px-3 py-1.5 rounded-xl text-xs font-extrabold items-center gap-1.5 shrink-0 transition ${
                onlyFavs ? 'bg-amber-500 text-slate-950 shadow-sm' : 'surface-soft text-sub hover:text-main'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${onlyFavs ? 'fill-slate-950' : 'text-amber-400'}`} />
              <span>{t(lang, 'نشان‌شده', 'Saved')}</span>
              <span className="num">({favIds.length})</span>
            </button>
          </div>
        </div>

        {/* Quick Sort Presets: clean 2x2 grid on mobile (zero edge clipping), inline pills on desktop */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
          {[
            { id: 'pnl24h', fa: 'پربازده ۲۴ساعت', en: 'Top 24h' },
            { id: 'pnl30d', fa: 'سود ۳۰ روزه', en: 'Top 30D' },
            { id: 'winrate', fa: 'بهترین نرخ برد', en: 'Win Rate' },
            { id: 'copyable', fa: 'کپی‌پذیر ضد-MEV', en: 'Copyable' },
            { id: 'consistent', fa: 'پایدارترین', en: 'Consistent', desktopOnly: true },
            { id: 'profitFactor', fa: 'بهترین PF', en: 'Best PF', desktopOnly: true },
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSort(c.id)}
              className={`${c.desktopOnly ? 'hidden sm:inline-flex' : 'inline-flex'} items-center justify-center sm:justify-start gap-1.5 px-2.5 py-2 sm:py-1.5 rounded-xl text-[11px] font-black transition cursor-pointer min-w-0 ${
                sort === c.id
                  ? 'tab-pill-active text-white'
                  : 'surface-soft border hairline text-sub hover:text-main'
              }`}
            >
              {c.id === 'pnl24h' && <Flame className={`w-3.5 h-3.5 shrink-0 ${sort === c.id ? 'text-amber-300' : 'text-amber-400'}`} />}
              {c.id === 'copyable' && <ShieldCheck className={`w-3.5 h-3.5 shrink-0 ${sort === c.id ? 'text-emerald-300' : 'text-emerald-400'}`} />}
              <span className="truncate">{isFa ? c.fa : c.en}</span>
            </button>
          ))}
        </div>

        <div className={`${filtersOpen ? 'flex' : 'hidden'} sm:flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 pt-2.5 border-t hairline`}>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar w-full sm:w-auto pb-0.5">
            {CHAINS.map((ch) => {
              const cnt = sourceMeta?.chainCounts?.[ch.id];
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setChain(ch.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer ${
                    chain === ch.id
                      ? 'bg-[var(--gold)] text-white shadow-sm'
                      : 'surface-soft text-sub hover:text-main'
                  }`}
                >
                  {ch.id !== 'all' && <ChainLogo chain={ch.id} size={15} />}
                  <span>{ch.id === 'all' ? t(lang, 'همه', 'All') : ch.label}</span>
                  {typeof cnt === 'number' && cnt > 0 && (
                    <span
                      className={`num text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                        chain === ch.id ? 'bg-white/25 text-white' : 'bg-black/10 dark:bg-white/10 text-dim'
                      }`}
                    >
                      {cnt}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <CustomSelect
              size="sm"
              className="w-full sm:w-auto"
              value={style}
              onChange={(next) => setStyle(next as 'all' | 'scalper' | 'swing' | 'whale')}
              ariaLabel={t(lang, 'سبک معامله', 'Trading Style')}
              options={STYLES.map((st) => ({ value: st.id, label: isFa ? st.fa : st.en }))}
            />

            <CustomSelect
              size="sm"
              className="w-full sm:w-auto"
              value={String(minWinRate)}
              onChange={(next) => setMinWinRate(Number(next))}
              ariaLabel={t(lang, 'وین‌ریت', 'Win Rate')}
              options={[
                { value: '0', label: t(lang, 'همه وین‌ریت‌ها', 'Any Win Rate') },
                { value: '65', label: t(lang, 'وین‌ریت ۶۵٪+', 'Win Rate 65%+') },
                { value: '75', label: t(lang, 'وین‌ریت ۷۵٪+', 'Win Rate 75%+') },
                { value: '80', label: t(lang, 'وین‌ریت ۸۰٪+', 'Win Rate 80%+') },
              ]}
            />

            <CustomSelect
              size="sm"
              className="w-full sm:w-auto"
              value={String(maxDrawdown)}
              onChange={(next) => setMaxDrawdown(Number(next))}
              ariaLabel={t(lang, 'افت سرمایه', 'Max Drawdown')}
              options={[
                { value: '0', label: t(lang, 'هر افت سرمایه (DD)', 'Any Max DD') },
                { value: '15', label: t(lang, 'حداکثر DD ۱۵٪', 'Max DD ≤ 15%') },
                { value: '22', label: t(lang, 'حداکثر DD ۲۲٪', 'Max DD ≤ 22%') },
              ]}
            />

            <CustomSelect
              size="sm"
              className="w-full sm:w-auto"
              value={String(minProfitFactor)}
              onChange={(next) => setMinProfitFactor(Number(next))}
              ariaLabel={t(lang, 'فاکتور سود', 'Profit Factor')}
              options={[
                { value: '0', label: t(lang, 'هر فاکتور سود', 'Any PF') },
                { value: '2', label: t(lang, 'PF بالای 2.0x', 'PF ≥ 2.0x') },
                { value: '3', label: t(lang, 'PF بالای 3.0x', 'PF ≥ 3.0x') },
              ]}
            />

            <div className="px-2.5 py-1.5 rounded-xl surface-soft border hairline flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-main inline-flex items-center gap-1 truncate">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                {t(lang, 'کپی‌پذیر', 'Copyable')}
              </span>
              <IosSwitch
                checked={onlyCopyable || sort === 'copyable'}
                accent="emerald"
                size="sm"
                ariaLabel={t(lang, 'فقط کپی‌پذیر', 'Copyable Only')}
                onChange={(next) => setOnlyCopyable(next)}
              />
            </div>

            <div className="px-2.5 py-1.5 rounded-xl surface-soft border hairline flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-main inline-flex items-center gap-1 truncate">
                <UserCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                {t(lang, 'دنبال‌شده‌ها', 'Followed')}
              </span>
              <IosSwitch
                checked={showFollowedInDiscover}
                accent="blue"
                size="sm"
                ariaLabel={t(lang, 'نمایش تریدرهای دنبال‌شده در لیست', 'Show followed traders in discovery')}
                onChange={setShowFollowedInDiscover}
              />
            </div>

            <button
              type="button"
              onClick={() => setOnlyFavs((v) => !v)}
              className={`sm:hidden col-span-2 px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
                onlyFavs ? 'bg-amber-500 text-slate-950' : 'surface-soft border hairline text-sub'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              <span>{t(lang, 'فقط نشان‌شده‌ها', 'Saved Only')}</span>
              <span className="num">({favIds.length})</span>
            </button>
          </div>
        </div>
      </section>

      {/* 3. TRADER CARDS GRID */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="panel rounded-[26px] p-5 h-72 animate-pulse" />
          ))}
        </div>
      ) : fetchError ? (
        <div className="panel rounded-[26px] p-8 text-center space-y-3 border border-rose-500/30">
          <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
          <p className="font-black text-main text-sm">
            {t(lang, 'خطا در دریافت لیست تریدرها از سرور', 'Unable to load traders from server')}
          </p>
          <p className="text-xs text-dim num">{fetchError}</p>
          <button
            type="button"
            onClick={() => void fetchTraders()}
            className="btn-gold px-5 py-2.5 rounded-2xl text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t(lang, 'تلاش مجدد', 'Retry')}
          </button>
        </div>
      ) : displayedTraders.length === 0 ? (
        <div className="panel rounded-[26px] p-8 sm:p-10 text-center space-y-3">
          <p className="font-black text-main">
            {onlyFavs
              ? t(lang, 'هنوز تریدری را نشان‌گذاری نکرده‌اید.', 'Your trader watchlist is empty.')
              : t(lang, 'تریدری با این فیلتر پیدا نشد.', 'No traders match these filters.')}
          </p>
          <p className="text-xs text-dim">
            {looksLikeAddress
              ? t(
                  lang,
                  'دکمه زیر را بزنید تا این آدرس کیف‌پول به‌صورت زنده روی شبکه بررسی شود.',
                  'Click below to live-inspect this wallet address on-chain via RPC.'
                )
              : t(
                  lang,
                  'فیلترها را ساده‌تر کنید یا آدرس یک کیف‌پول را مستقیم در کادر بالا وارد کنید.',
                  'Relax filters or paste any on-chain wallet address above to inspect it directly.'
                )}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {(activeFilterCount > 0 || query.trim() !== '' || !showFollowedInDiscover) && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="btn-ghost px-4 py-2.5 rounded-2xl text-xs font-black inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t(lang, 'پاک‌سازی همه فیلترها', 'Reset Filters')}
              </button>
            )}
            {looksLikeAddress && (
              <button
                type="button"
                disabled={inspectBusy}
              onClick={() => void inspectAddress()}
              className="btn-gold px-5 py-2.5 rounded-2xl text-xs inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-4 h-4" />
              {inspectBusy ? '...' : t(lang, 'بازرسی زنده این کیف‌پول', 'Inspect This Wallet Live')}
            </button>
          )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {displayedTraders.map((tr, idx) => {
            const medalBg =
              idx === 0
                ? 'linear-gradient(135deg, #fde047, #d97706)'
                : idx === 1
                  ? 'linear-gradient(135deg, #e2e8f0, #64748b)'
                  : idx === 2
                    ? 'linear-gradient(135deg, #b45309, #7c2d12)'
                    : 'linear-gradient(135deg, #1d4ed8, #3730a3)';
            const medalText = idx <= 1 ? '#0b1220' : '#ffffff';
            const isFav = favIds.includes(tr.id);
            const isCompared = compareIds.includes(tr.id);

            return (
              <article
                key={tr.id}
                className={`panel panel-hover rounded-[26px] p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  isCompared ? 'ring-2 ring-[var(--gold)]' : ''
                }`}
              >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        <div
                          style={{ background: medalBg, color: medalText }}
                          className="w-11 h-11 rounded-2xl font-black text-sm grid place-items-center shadow-lg num"
                        >
                          #{idx + 1}
                        </div>
                        <div className="absolute -bottom-1 -end-1 ring-2 ring-[var(--panel)] rounded-full">
                          <ChainLogo chain={tr.chain} size={18} />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-black text-sm sm:text-[15px] text-main truncate">{tr.name}</h3>
                          {tr.verified && <CheckCircle2 className="w-4 h-4 text-[var(--gold)] shrink-0" />}
                        </div>
                        <div className="text-[11px] text-dim num flex items-center gap-1.5 flex-wrap">
                          <a
                            href={explorerWalletUrl(tr.chain, tr.address)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            title={t(lang, 'مشاهده ولت واقعی در اکسپلورر شبکه', 'Verify wallet on block explorer')}
                            className="inline-flex items-center gap-1 hover:text-[var(--gold)] transition"
                          >
                            <span>{shortAddr(tr.address)}</span>
                            <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                          </a>
                          <span>·</span>
                          <span className="uppercase font-extrabold text-[var(--gold)]">{tr.chain}</span>
                          {followedTraderIds.has(tr.id) && (
                            <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[9.5px] font-black">
                              {t(lang, 'در حال کپی ✓', 'Following ✓')}
                            </span>
                          )}
                        </div>
                        {tr.dataSource && (
                          <div className="text-[9.5px] font-bold text-sub truncate mt-0.5 inline-flex items-center gap-1">
                            <Zap className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                            <span>{tr.dataSource}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleFav(tr.id)}
                        title={t(lang, 'افزودن به نشان‌شده‌ها', 'Watchlist')}
                        className="p-1.5 rounded-lg surface-soft hover:border-[var(--line-strong)] transition"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            isFav ? 'fill-amber-400 text-amber-400' : 'text-dim'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleCompare(tr.id)}
                        title={t(lang, 'مقایسه کنار هم', 'Compare Side-by-Side')}
                        className={`p-1.5 rounded-lg transition ${
                          isCompared
                            ? 'bg-[var(--gold)] text-white'
                            : 'surface-soft text-dim hover:text-main'
                        }`}
                      >
                        <Scale className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${
                        tr.copyability.isCopyable
                          ? 'bg-emerald-500/15 text-jade border border-emerald-500/25'
                          : 'bg-rose-500/15 text-loss border border-rose-500/25'
                      }`}
                    >
                      {tr.copyability.isCopyable
                        ? isFa
                          ? `کپی‌پذیر ${tr.copyability.score}/100`
                          : `Copyable ${tr.copyability.score}/100`
                        : 'MEV Risk'}
                    </div>
                    <span className="text-[10px] font-bold text-dim">
                      {t(lang, 'فاکتور سود:', 'Profit Factor:')}{' '}
                      <strong className="num text-main">{tr.profitFactor.toFixed(2)}x</strong>
                    </span>
                  </div>

                  <div className="rounded-2xl surface-soft p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[10px] font-bold text-dim">{t(lang, 'بازدهی ۳۰ روزه', '30D Return')}</div>
                      <div className={`text-xl font-black num ${tr.pnl30dPct >= 0 ? 'text-jade' : 'text-loss'}`}>
                        {fmtSignedPct(tr.pnl30dPct)}
                      </div>
                      <div className="text-[11px] font-bold text-sub mt-0.5">
                        {t(lang, 'سود ۳۰ روز:', '30D PnL:')}{' '}
                        <span className="num text-main">{fmtUsd(tr.pnl30dUsd, 0)}</span>
                      </div>
                    </div>
                    <div className="w-28 sm:w-32 shrink-0">
                      <SparklineChart
                        data={tr.equityCurve30d}
                        color={tr.pnl30dPct >= 0 ? '#10b981' : '#f43f5e'}
                        width={130}
                        height={48}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    <div className="surface-soft rounded-xl py-2 px-1">
                      <div className="text-[10px] text-dim">24h</div>
                      <div className={`text-xs font-black num ${tr.pnl24hPct >= 0 ? 'text-jade' : 'text-loss'}`}>
                        {fmtSignedPct(tr.pnl24hPct)}
                      </div>
                    </div>
                    <div className="surface-soft rounded-xl py-2 px-1">
                      <div className="text-[10px] text-dim">{t(lang, 'وین‌ریت', 'Win')}</div>
                      <div className="text-xs font-black text-main num">{tr.winRatePct}%</div>
                    </div>
                    <div className="surface-soft rounded-xl py-2 px-1">
                      <div className="text-[10px] text-dim">{t(lang, 'ترید ۳۰د', 'Trades')}</div>
                      <div className="text-xs font-black text-main num">{tr.trades30d}</div>
                    </div>
                    <div className="surface-soft rounded-xl py-2 px-1">
                      <div className="text-[10px] text-dim">Max DD</div>
                      <div className="text-xs font-black text-loss num">-{tr.maxDrawdownPct}%</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {tr.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-sub"
                      >
                        {tag}
                      </span>
                    ))}
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--gold)]/12 text-[var(--gold)] inline-flex items-center gap-1">
                      <Zap className="w-3 h-3" />
                      {isFa ? `میانگین نگهداشت ${tr.avgHoldMinutes}د` : `Avg ${tr.avgHoldMinutes}m`}
                    </span>
                  </div>
                </div>

                {/* CLEAR ACTION BAR: SIM | AI | SETTINGS (with AI Config inside!) | FOLLOW / UNFOLLOW */}
                {(() => {
                  const myRule = rules.find((r) => r.traderId === tr.id);
                  const isBusy = busyFollowId === tr.id;
                  return (
                    <div className="flex items-center gap-1.5 pt-2 border-t hairline">
                      <button
                        type="button"
                        onClick={() => onSelectTrader(tr)}
                        title={t(lang, 'شبیه‌ساز بازدهی ۳۰ روزه', '30D Backtest Simulator')}
                        className="px-2 py-2.5 btn-ghost rounded-xl text-[10.5px] font-extrabold whitespace-nowrap inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                        <span className="hidden xs:inline sm:inline">{t(lang, 'شبیه‌ساز', 'Sim')}</span>
                      </button>

                      {onAnalyzeWithAi && (
                        <button
                          type="button"
                          onClick={() =>
                            onAnalyzeWithAi({
                              entityType: 'trader',
                              traderId: tr.id,
                              titleHint: tr.name,
                            })
                          }
                          title={t(lang, 'تحلیل هوشمند', 'AI Audit')}
                          className="px-2 py-2.5 rounded-xl text-[10.5px] font-black whitespace-nowrap bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>{t(lang, 'تحلیل', 'Audit')}</span>
                        </button>
                      )}

                      {/* Dedicated SETTINGS button placed RIGHT BEFORE Follow (contains "تنظیم با هوش مصنوعی" inside!) */}
                      <button
                        type="button"
                        data-testid={`trader-settings-btn-${tr.id}`}
                        onClick={() => onQuickCopy(tr)}
                        title={t(lang, 'تنظیمات کپی‌ترید و تنظیم با هوش مصنوعی', 'Copy Settings & AI Auto-Configure')}
                        className="px-2.5 py-2.5 rounded-xl text-[10.5px] font-black whitespace-nowrap bg-blue-500/14 hover:bg-blue-600 hover:text-white border border-blue-500/35 text-blue-700 dark:text-blue-300 inline-flex items-center justify-center gap-1 shrink-0 transition cursor-pointer"
                      >
                        <Settings2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{t(lang, 'تنظیمات', 'Settings')}</span>
                      </button>

                      {myRule ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            if (!onUnfollowTrader) return;
                            setBusyFollowId(tr.id);
                            try {
                              await onUnfollowTrader(myRule, tr);
                            } finally {
                              setBusyFollowId(null);
                            }
                          }}
                          className="flex-1 py-2.5 px-2.5 rounded-xl text-[10.5px] font-black whitespace-nowrap bg-rose-600/16 hover:bg-rose-600 hover:text-white border border-rose-500/45 text-rose-700 dark:text-rose-200 inline-flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <UserMinus className="w-3.5 h-3.5 shrink-0" />}
                          <span>{t(lang, 'ترک کردن', 'Unfollow')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid={`trader-follow-btn-${tr.id}`}
                          disabled={isBusy}
                          onClick={async () => {
                            if (onFollowTraderAi) {
                              setBusyFollowId(tr.id);
                              try {
                                await onFollowTraderAi(tr);
                              } finally {
                                setBusyFollowId(null);
                              }
                            } else {
                              onQuickCopy(tr);
                            }
                          }}
                          className={`flex-1 py-2.5 px-2.5 rounded-xl text-[10.5px] font-black whitespace-nowrap inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 ${
                            tr.copyability.isCopyable
                              ? 'btn-gold'
                              : 'bg-rose-500/16 hover:bg-rose-500/24 border border-rose-500/35 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <UserPlus className="w-3.5 h-3.5 shrink-0" />}
                          <span>
                            {tr.copyability.isCopyable
                              ? t(lang, 'دنبال کردن', 'Follow')
                              : t(lang, 'پرخطر (MEV)', 'Risky (MEV)')}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })()}
              </article>
            );
          })}
        </div>
      )}
      </>
      )}

      {/* Floating Side-by-Side Comparison Bar */}
      {comparedTraders.length >= 2 && (
        <div className="fixed bottom-24 lg:bottom-6 inset-x-4 z-40 max-w-2xl mx-auto">
          <div className="dl-glass rounded-2xl px-4 py-3 flex items-center justify-between gap-3 shadow-2xl border border-[var(--gold)]/40">
            <div className="flex items-center gap-2 min-w-0">
              <Scale className="w-4 h-4 text-[var(--gold)] shrink-0" />
              <span className="text-xs font-black text-main truncate">
                {t(lang, 'آماده مقایسه:', 'Comparing:')}{' '}
                {comparedTraders.map((tr) => tr.name).join(' · ')}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="btn-ghost px-2.5 py-1.5 rounded-xl text-[11px] font-bold"
              >
                {t(lang, 'پاک', 'Clear')}
              </button>
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                className="btn-gold px-4 py-1.5 rounded-xl text-xs"
              >
                {t(lang, 'مقایسه جدول', 'Compare')} (<span className="num">{comparedTraders.length}</span>)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Side-by-Side Comparison Modal (portaled to body so it sits cleanly above sticky header) */}
      {compareOpen &&
        comparedTraders.length >= 2 &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-3"
            onClick={() => setCompareOpen(false)}
          >
            <div
              className="panel w-full max-w-4xl rounded-[28px] p-5 sm:p-6 border border-[var(--line-strong)] max-h-[90vh] overflow-y-auto space-y-4 tab-enter"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Scale className="w-5 h-5 text-[var(--gold)]" />
                  <h2 className="font-black text-base text-main">
                    {t(lang, 'مقایسه حرفه‌ای تریدرها کنار هم', 'Side-by-Side Pro Trader Comparison')}
                  </h2>
                </div>
                <button type="button" aria-label="Close" onClick={() => setCompareOpen(false)} className="btn-ghost p-2 rounded-xl">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start border-collapse">
                  <thead>
                    <tr className="border-b hairline">
                      <th className="py-2.5 px-3 text-dim font-bold">{t(lang, 'شاخص', 'Metric')}</th>
                      {comparedTraders.map((tr) => (
                        <th key={tr.id} className="py-2.5 px-3 font-black text-main">
                          <div className="flex items-center gap-2">
                            <ChainLogo chain={tr.chain} size={18} />
                            <span>{tr.name}</span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y hairline">
                    {[
                      {
                        label: t(lang, 'بازدهی ۲۴ ساعته', '24h ROI'),
                        render: (tr: SmartTrader) => (
                          <span className={`font-black num ${tr.pnl24hPct >= 0 ? 'text-jade' : 'text-loss'}`}>
                            {fmtSignedPct(tr.pnl24hPct)}
                          </span>
                        ),
                      },
                      {
                        label: t(lang, 'بازدهی ۳۰ روزه', '30D ROI'),
                        render: (tr: SmartTrader) => (
                          <span className={`font-black num ${tr.pnl30dPct >= 0 ? 'text-jade' : 'text-loss'}`}>
                            {fmtSignedPct(tr.pnl30dPct)} ({fmtUsd(tr.pnl30dUsd, 0)})
                          </span>
                        ),
                      },
                      {
                        label: t(lang, 'نرخ برد (Win Rate)', 'Win Rate'),
                        render: (tr: SmartTrader) => <span className="font-black num text-main">{tr.winRatePct}%</span>,
                      },
                      {
                        label: t(lang, 'حداکثر افت سرمایه (Max DD)', 'Max Drawdown'),
                        render: (tr: SmartTrader) => <span className="font-black num text-loss">-{tr.maxDrawdownPct}%</span>,
                      },
                      {
                        label: t(lang, 'فاکتور سود (Profit Factor)', 'Profit Factor'),
                        render: (tr: SmartTrader) => <span className="font-black num text-jade">{tr.profitFactor.toFixed(2)}x</span>,
                      },
                      {
                        label: t(lang, 'امتیاز کپی‌پذیری (ضد-MEV)', 'Copyability Score'),
                        render: (tr: SmartTrader) => (
                          <span className={`font-black num ${tr.copyability.isCopyable ? 'text-jade' : 'text-loss'}`}>
                            {tr.copyability.score}/100 ({tr.copyability.isCopyable ? 'Safe' : 'MEV Risk'})
                          </span>
                        ),
                      },
                      {
                        label: t(lang, 'میانگین نگهداشت', 'Avg Hold Time'),
                        render: (tr: SmartTrader) => <span className="font-bold num text-sub">{tr.avgHoldMinutes} min</span>,
                      },
                      {
                        label: t(lang, 'تعداد معاملات ۳۰ روزه', '30D Trades'),
                        render: (tr: SmartTrader) => <span className="font-bold num text-main">{tr.trades30d}</span>,
                      },
                    ].map((row) => (
                      <tr key={row.label} className="hover:bg-[var(--soft)]">
                        <td className="py-2.5 px-3 font-bold text-sub">{row.label}</td>
                        {comparedTraders.map((tr) => (
                          <td key={tr.id} className="py-2.5 px-3">
                            {row.render(tr)}
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr>
                      <td className="py-3 px-3 font-bold text-sub">{t(lang, 'اقدام', 'Action')}</td>
                      {comparedTraders.map((tr) => (
                        <td key={tr.id} className="py-3 px-3">
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setCompareOpen(false);
                                onSelectTrader(tr);
                              }}
                              className="btn-ghost px-2.5 py-1.5 rounded-xl text-[11px] font-bold"
                            >
                              {t(lang, 'شبیه‌ساز', 'Sim')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCompareOpen(false);
                                onQuickCopy(tr);
                              }}
                              className="btn-gold px-3 py-1.5 rounded-xl text-[11px]"
                            >
                              {t(lang, 'کپی ۲۴/۷', 'Copy 24/7')}
                            </button>
                          </div>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
