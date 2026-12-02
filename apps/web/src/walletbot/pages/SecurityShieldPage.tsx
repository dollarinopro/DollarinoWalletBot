import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Coins,
  Flame,
  ListChecks,
  Loader2,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sliders,
  Sparkles,
  Trash2,
  UserX,
  Wallet,
} from 'lucide-react';
import type {
  AiCouncilDecision,
  AiExecutionSource,
  AntiScamAutoRules,
  BlockedThreatLog,
  ChainId,
  DexMemeToken,
  SecurityListItem,
  SmartTrader,
  SuspiciousTraderRecord,
  TokenSecurityReport,
} from '@dollarino/core';
import { t, type Lang } from '../i18n';
import { api } from '../lib/api';
import { fmtTimeAgo, fmtUsd, shortAddr } from '../lib/format';
import { ChainLogo } from '../components/BrandLogos';
import { CoinIcon } from '../components/CoinIcon';
import { CustomSelect } from '../components/CustomSelect';
import { IosSwitch } from '../components/IosSwitch';
import { AiCouncilVerdictCard } from '../components/AiCouncilVerdictCard';

interface SecurityShieldPageProps {
  lang: Lang;
  onToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onNotify?: (msg: string, level?: 'success' | 'warn' | 'danger' | 'info') => void;
  onOpenAiSettings?: () => void;
}

const CHAINS: Array<{ id: ChainId; label: string }> = [
  { id: 'solana', label: 'Solana' },
  { id: 'ethereum', label: 'Ethereum' },
  { id: 'tron', label: 'Tron' },
  { id: 'bsc', label: 'BNB Chain' },
  { id: 'base', label: 'Base' },
  { id: 'arbitrum', label: 'Arbitrum' },
];

type ShieldTab = 'scanner' | 'tokens' | 'traders' | 'lists' | 'threats';

export const SecurityShieldPage: React.FC<SecurityShieldPageProps> = ({
  lang,
  onToast: onToastProp,
  onNotify,
  onOpenAiSettings,
}) => {
  const onToast = useCallback(
    (msg: string, type?: 'success' | 'error' | 'info') => {
      if (onToastProp) {
        onToastProp(msg, type);
      } else if (onNotify) {
        onNotify(msg, type === 'error' ? 'danger' : type);
      }
    },
    [onNotify, onToastProp]
  );
  const isFa = lang === 'fa';
  const [subTab, setSubTab] = useState<ShieldTab>('scanner');

  // Universal Scanner state (Memecoin, Coin/Token, OR Trader Wallet)
  const [targetType, setTargetType] = useState<'auto' | 'token' | 'trader'>('auto');
  const [chain, setChain] = useState<ChainId>('solana');
  const [queryInput, setQueryInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [auditResult, setAuditResult] = useState<{
    targetType: 'token' | 'trader';
    chain: ChainId;
    safetyScore: number;
    verdict: 'safe' | 'caution' | 'danger';
    riskSignals: string[];
    report?: TokenSecurityReport;
    trader?: SmartTrader;
    executionSource: AiExecutionSource;
    councilDecision: AiCouncilDecision;
  } | null>(null);

  // Batch token scanner
  const [batchText, setBatchText] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchResults, setBatchResults] = useState<Array<{ symbol: string; report: TokenSecurityReport }>>([]);

  // Live memecoin/token risk radar + wallet spam filter
  const [radarTokens, setRadarTokens] = useState<DexMemeToken[]>([]);
  const [dustFilteredCount, setDustFilteredCount] = useState(0);
  const [tokensLoading, setTokensLoading] = useState(false);

  // Suspicious & Scam Traders
  const [suspiciousTraders, setSuspiciousTraders] = useState<SuspiciousTraderRecord[]>([]);
  const [allTraders, setAllTraders] = useState<SmartTrader[]>([]);
  const [tradersLoading, setTradersLoading] = useState(false);
  const [busyTraderId, setBusyTraderId] = useState<string | null>(null);

  // Lists, Threats & Auto-Block Rules
  const [items, setItems] = useState<SecurityListItem[]>([]);
  const [threats, setThreats] = useState<BlockedThreatLog[]>([]);
  const [rules, setRules] = useState<AntiScamAutoRules>({
    autoBlockHoneypot: true,
    maxBuyTaxPct: 10,
    maxSellTaxPct: 10,
    minLpLockedPct: 40,
    maxTop10HolderPct: 55,
    autoQuarantineSuspiciousTraders: true,
    autoHideSpamDust: true,
    minSafeTokenScore: 60,
  });
  const [newListAddr, setNewListAddr] = useState('');
  const [newListSymbol, setNewListSymbol] = useState('');
  const [newListChain, setNewListChain] = useState<ChainId>('solana');
  const [newListType, setNewListType] = useState<'blacklist' | 'whitelist'>('blacklist');

  const refreshCore = useCallback(async () => {
    try {
      const [secRes, suspRes, rulesRes] = await Promise.all([
        api.getSecurityLists(),
        api.getSuspiciousTraders(),
        api.getAntiScamRules(),
      ]);
      setItems(secRes.items || []);
      setThreats(secRes.threats || []);
      setSuspiciousTraders(suspRes.items || []);
      if (rulesRes.rules) setRules(rulesRes.rules);
    } catch {
      // silent
    }
  }, []);

  const loadTokensAndDust = useCallback(async () => {
    setTokensLoading(true);
    try {
      const [radRes, assetRes] = await Promise.all([
        api.getRadarTokens({ tab: 'new' }).catch(() => ({ tokens: [] as DexMemeToken[] })),
        api.getWalletAssets().catch(() => ({ filteredDustCount: 0 })),
      ]);
      setRadarTokens(radRes.tokens || []);
      setDustFilteredCount(assetRes.filteredDustCount || 0);
    } finally {
      setTokensLoading(false);
    }
  }, []);

  const loadTradersAudit = useCallback(async () => {
    setTradersLoading(true);
    try {
      const [trRes, suspRes] = await Promise.all([
        api.getTraders({ sort: 'pnl24h' }),
        api.getSuspiciousTraders(),
      ]);
      setAllTraders(trRes.traders || []);
      setSuspiciousTraders(suspRes.items || []);
    } finally {
      setTradersLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshCore();
    void loadTokensAndDust();
    void loadTradersAudit();
  }, [refreshCore, loadTokensAndDust, loadTradersAudit]);

  const riskyMemecoins = useMemo(() => {
    return [...radarTokens].sort((a, b) => a.safetyScore - b.safetyScore);
  }, [radarTokens]);

  const riskyTraders = useMemo(() => {
    return [...allTraders]
      .filter(
        (tr) =>
          !tr.copyability.isCopyable ||
          tr.copyability.score < 70 ||
          tr.copyability.mevBotRisk !== 'low' ||
          tr.maxDrawdownPct >= 25
      )
      .sort((a, b) => a.copyability.score - b.copyability.score);
  }, [allTraders]);

  const activeSuspicious = useMemo(
    () => suspiciousTraders.filter((s) => s.status !== 'restored'),
    [suspiciousTraders]
  );

  const runUniversalAudit = async (override?: {
    query: string;
    targetType?: 'auto' | 'token' | 'trader';
    chain?: ChainId;
    symbol?: string;
  }) => {
    const q = (override?.query ?? queryInput).trim();
    if (!q) {
      onToast(t(lang, 'لطفاً آدرس میم‌کوین، توکن یا کیف‌پول تریدر را وارد کنید.', 'Enter a token, meme, or trader wallet address.'), 'error');
      return;
    }
    const useType = override?.targetType ?? targetType;
    const useChain = override?.chain ?? chain;
    if (override) {
      setQueryInput(q);
      if (override.targetType) setTargetType(override.targetType);
      if (override.chain) setChain(override.chain);
      setSubTab('scanner');
    }
    setScanning(true);
    try {
      const res = await api.runAntiScamCouncilAudit({
        targetType: useType,
        chain: useChain,
        query: q,
        symbol: override?.symbol,
      });
      setAuditResult(res);
      await refreshCore();
      onToast(
        res.verdict === 'danger'
          ? t(lang, `⛔ هشدار اسکم/خطر بالا (${res.safetyScore}/100) شناسایی شد!`, `⛔ High Scam Risk (${res.safetyScore}/100) detected!`)
          : res.verdict === 'caution'
            ? t(lang, `⚠️ نیاز به احتیاط (${res.safetyScore}/100)`, `⚠️ Caution advised (${res.safetyScore}/100)`)
            : t(lang, `✅ اسکن ضداسکم کامل شد (${res.safetyScore}/100)`, `✅ Security scan clean (${res.safetyScore}/100)`),
        res.verdict === 'danger' ? 'error' : res.verdict === 'caution' ? 'info' : 'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Scan failed', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleBatchScan = async () => {
    const lines = batchText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 10);
    if (!lines.length) return;
    setBatchBusy(true);
    try {
      const payload = lines.map((line) => {
        const parts = line.split(/[\s,|]+/).filter(Boolean);
        const addr = parts[0] || '';
        const maybeChain = parts[1]?.toLowerCase() as ChainId | undefined;
        const inferred: ChainId =
          maybeChain && ['solana', 'ethereum', 'tron', 'bsc', 'base', 'arbitrum'].includes(maybeChain)
            ? maybeChain
            : /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr)
              ? 'tron'
              : /^0x[a-fA-F0-9]{40}$/.test(addr)
                ? 'ethereum'
                : 'solana';
        return { address: addr, chain: inferred, symbol: parts[2] };
      });
      const res = await api.batchScanSecurity(payload);
      setBatchResults(res.results || []);
      await refreshCore();
      onToast(t(lang, `${res.results.length} قرارداد اسکن شد ✓`, `Scanned ${res.results.length} contracts ✓`), 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Batch scan failed', 'error');
    } finally {
      setBatchBusy(false);
    }
  };

  const handleAddList = async (
    tokenAddress: string,
    itemChain: ChainId,
    listType: 'blacklist' | 'whitelist',
    symbol?: string
  ) => {
    if (!tokenAddress.trim()) return;
    try {
      const res = await api.upsertSecurityListItem({
        tokenAddress: tokenAddress.trim(),
        chain: itemChain,
        symbol: symbol?.trim() || undefined,
        listType,
      });
      setItems(res.items || []);
      onToast(
        listType === 'blacklist'
          ? t(lang, 'به لیست سیاه ضداسکم اضافه شد ✓', 'Added to Anti-Scam Blacklist ✓')
          : t(lang, 'به لیست سفید ایمن اضافه شد ✓', 'Added to Trusted Whitelist ✓'),
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed', 'error');
    }
  };

  const handleUpdateRule = async (patch: Partial<AntiScamAutoRules>) => {
    setRules((prev) => ({ ...prev, ...patch }));
    try {
      const res = await api.updateAntiScamRules(patch);
      if (res.rules) setRules(res.rules);
      onToast(t(lang, 'قوانین سپر ضداسکم ذخیره شد ✓', 'Anti-Scam rules saved ✓'), 'success');
    } catch {
      onToast(t(lang, 'خطا در ذخیره قوانین ضداسکم', 'Failed to save rules'), 'error');
    }
  };

  const handleFlagTrader = async (trader: SmartTrader) => {
    setBusyTraderId(trader.id);
    try {
      await api.flagSuspiciousTrader({
        traderId: trader.id,
        reasonFa: `قرنطینه دستی در سپر ضداسکم — امتیاز کپی‌پذیری ${trader.copyability.score}/100 | ریسک MEV: ${trader.copyability.mevBotRisk}`,
        reasonEn: `Flagged in Anti-Scam Shield — copyability ${trader.copyability.score}/100`,
      });
      await loadTradersAudit();
      onToast(t(lang, `تریدر ${trader.name} قرنطینه و مسدود شد ✓`, `${trader.name} quarantined ✓`), 'info');
    } finally {
      setBusyTraderId(null);
    }
  };

  const handleUpdateSuspStatus = async (traderId: string, status: 'permanently_blocked' | 'restored') => {
    setBusyTraderId(traderId);
    try {
      await api.updateSuspiciousTraderStatus(traderId, status);
      await loadTradersAudit();
      onToast(
        status === 'permanently_blocked'
          ? t(lang, 'تریدر به‌طور دائم مسدود شد ✓', 'Trader permanently blocked ✓')
          : t(lang, 'تریدر از قرنطینه آزاد شد ✓', 'Trader restored ✓'),
        'success'
      );
    } finally {
      setBusyTraderId(null);
    }
  };

  const blacklisted = items.filter((i) => i.listType === 'blacklist');
  const whitelisted = items.filter((i) => i.listType === 'whitelist');

  return (
    <div className="space-y-4">
      {/* 1. UNIFIED ANTI-SCAM SHIELD HERO */}
      <section className="hero-shield-card rounded-[26px] p-4 sm:p-6 space-y-4">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 max-w-2xl">
            <img
              src="/images/transparent/trust-shield-3d.webp"
              alt="Anti-Scam Shield"
              className="w-12 h-12 sm:w-16 sm:h-16 object-contain shrink-0 drop-shadow-2xl animate-float"
            />
            <div>
              <div className="inline-flex items-center gap-1.5 text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 border border-emerald-300/35 mb-1">
                <ShieldCheck className="w-3 h-3" />
                <span>GoPlus · RugCheck · MEV Guard · Multi-AI Scam Detective</span>
              </div>
              <h1 className="text-lg sm:text-2xl font-black tracking-tight">
                {t(lang, 'سپر جامع ضداسکم و ضداسپم دلارینو', 'Unified Anti-Scam & Spam Shield')}
              </h1>
              <p className="text-xs text-blue-100/85 mt-1 leading-relaxed">
                {t(
                  lang,
                  'مرکز یکپارچه کشف کلاهبرداری برای میم‌کوین‌ها، ارزها/توکن‌ها، تریدرهای مشکوک و توکن‌های اسپم کیف‌پول.',
                  'All-in-one scam & spam protection for memecoins, coins/tokens, suspicious traders, and wallet dust.'
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void refreshCore();
              void loadTokensAndDust();
              void loadTradersAudit();
            }}
            className="ios-glass-btn px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t(lang, 'اسکن مجدد کل سیستم', 'Re-Scan All')}
          </button>
        </div>

        {/* 4 Unified Protection KPI Tiles */}
        <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="ios-glass-stat rounded-2xl p-2.5">
            <div className="text-[10px] text-blue-100/75">{t(lang, 'میم/ارز پرخطر رصدشده', 'Risky Tokens')}</div>
            <div className="text-base sm:text-lg font-black text-amber-300 num">
              {riskyMemecoins.filter((m) => m.safetyScore < 60).length}
            </div>
          </div>
          <div className="ios-glass-stat rounded-2xl p-2.5">
            <div className="text-[10px] text-blue-100/75">{t(lang, 'تریدر مشکوک / قرنطینه', 'Flagged Traders')}</div>
            <div className="text-base sm:text-lg font-black text-rose-300 num">
              {activeSuspicious.length + riskyTraders.length}
            </div>
          </div>
          <div className="ios-glass-stat rounded-2xl p-2.5">
            <div className="text-[10px] text-blue-100/75">{t(lang, 'اسپم/داست فیلترشده', 'Spam Dust Filtered')}</div>
            <div className="text-base sm:text-lg font-black text-sky-300 num">{dustFilteredCount}</div>
          </div>
          <div className="ios-glass-stat rounded-2xl p-2.5">
            <div className="text-[10px] text-blue-100/75">{t(lang, 'تهدیدات مسدودشده', 'Threats Blocked')}</div>
            <div className="text-base sm:text-lg font-black text-emerald-300 num">
              {threats.length + blacklisted.length}
            </div>
          </div>
        </div>
      </section>

      {/* 2. 5 CLEAN SUB-TABS COVERING EVERYTHING ANTI-SCAM */}
      <section className="panel rounded-2xl p-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar">
        {[
          { id: 'scanner' as ShieldTab, icon: Search, fa: 'اسکنر همه‌کاره', en: 'Universal Scan', badge: undefined },
          {
            id: 'tokens' as ShieldTab,
            icon: Coins,
            fa: 'میم‌کوین و ارزها',
            en: 'Memes & Coins',
            badge: riskyMemecoins.filter((m) => m.safetyScore < 60).length,
          },
          {
            id: 'traders' as ShieldTab,
            icon: UserX,
            fa: 'تریدرهای مشکوک',
            en: 'Scam Traders',
            badge: activeSuspicious.length + riskyTraders.length,
          },
          {
            id: 'lists' as ShieldTab,
            icon: ListChecks,
            fa: 'لیست سیاه و قوانین',
            en: 'Lists & Rules',
            badge: items.length,
          },
          {
            id: 'threats' as ShieldTab,
            icon: ShieldAlert,
            fa: 'گزارش تهدیدات',
            en: 'Threat Log',
            badge: threats.length,
          },
        ].map((tb) => {
          const Icon = tb.icon;
          const active = subTab === tb.id;
          return (
            <button
              key={tb.id}
              type="button"
              onClick={() => setSubTab(tb.id)}
              className={`flex-1 min-w-fit px-3 py-2.5 rounded-xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                active ? 'btn-gold shadow-sm' : 'text-sub hover:text-main'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{isFa ? tb.fa : tb.en}</span>
              {typeof tb.badge === 'number' && tb.badge > 0 && (
                <span
                  className={`num text-[10px] px-1.5 py-0.2 rounded-full ${
                    active ? 'bg-white/25 text-white' : 'surface-soft text-dim'
                  }`}
                >
                  {tb.badge}
                </span>
              )}
            </button>
          );
        })}
      </section>

      {/* ==================== SUB-TAB 1: UNIVERSAL FORENSIC SCANNER (MEME + COIN + TRADER) ==================== */}
      {subTab === 'scanner' && (
        <section className="panel rounded-[26px] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-black text-main flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-500" />
                {t(lang, 'اسکنر هوشمند ضداسکم (میم‌کوین + ارز + کیف‌پول تریدر)', 'Universal Anti-Scam Scanner (Meme · Coin · Trader)')}
              </h2>
              <p className="text-[11px] text-sub mt-0.5">
                {t(
                  lang,
                  'آدرس قرارداد هر میم‌کوین یا ارز، یا آدرس کیف‌پول هر تریدری را وارد کنید تا همزمان توسط GoPlus/RugCheck و شورای کارآگاه هوش مصنوعی بررسی شود.',
                  'Paste any memecoin/token contract OR trader wallet for live GoPlus/RugCheck + Multi-AI Scam Detective forensic analysis.'
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="sm:col-span-3">
              <CustomSelect
                size="sm"
                value={targetType}
                onChange={(v) => setTargetType(v as 'auto' | 'token' | 'trader')}
                ariaLabel="Target Type"
                options={[
                  { value: 'auto', label: t(lang, 'نوع: تشخیص خودکار', 'Type: Auto-Detect') },
                  { value: 'token', label: t(lang, 'میم‌کوین / ارز (قرارداد)', 'Memecoin / Token CA') },
                  { value: 'trader', label: t(lang, 'کیف‌پول تریدر', 'Trader Wallet') },
                ]}
              />
            </div>
            <div className="sm:col-span-3">
              <CustomSelect
                size="sm"
                value={chain}
                onChange={(v) => setChain(v as ChainId)}
                ariaLabel="Chain"
                options={CHAINS.map((c) => ({ value: c.id, label: c.label }))}
              />
            </div>
            <div className="sm:col-span-6 flex gap-2">
              <input
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void runUniversalAudit();
                }}
                dir="ltr"
                placeholder="0x... / Solana Mint / TRON T... / Trader ID"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl surface-soft border hairline text-xs font-mono text-main outline-none focus:border-blue-500"
              />
              <button
                type="button"
                disabled={scanning}
                onClick={() => void runUniversalAudit()}
                className="btn-gold px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
              >
                {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>{scanning ? t(lang, 'اسکن...', 'Scanning...') : t(lang, 'اسکن ضداسکم', 'Scan Now')}</span>
              </button>
            </div>
          </div>

          {/* 1-Click Sample Quick Scans */}
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
            <span className="text-dim font-bold">{t(lang, 'اسکن سریع نمونه:', 'Quick Test:')}</span>
            <button
              type="button"
              onClick={() =>
                void runUniversalAudit({
                  query: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
                  targetType: 'token',
                  chain: 'solana',
                  symbol: 'BONK',
                })
              }
              className="px-2.5 py-1 rounded-lg surface-soft hover:border-blue-500/40 border hairline font-bold text-main cursor-pointer"
            >
              BONK (Solana)
            </button>
            <button
              type="button"
              onClick={() =>
                void runUniversalAudit({
                  query: '0x6982508145454Ce325dDbE47a25d4ec3d2311933',
                  targetType: 'token',
                  chain: 'ethereum',
                  symbol: 'PEPE',
                })
              }
              className="px-2.5 py-1 rounded-lg surface-soft hover:border-blue-500/40 border hairline font-bold text-main cursor-pointer"
            >
              PEPE (Ethereum)
            </button>
            {allTraders[0] && (
              <button
                type="button"
                onClick={() =>
                  void runUniversalAudit({
                    query: allTraders[0]!.id,
                    targetType: 'trader',
                    chain: allTraders[0]!.chain,
                  })
                }
                className="px-2.5 py-1 rounded-lg surface-soft hover:border-blue-500/40 border hairline font-bold text-main cursor-pointer"
              >
                {t(lang, `تریدر: ${allTraders[0]!.name}`, `Trader: ${allTraders[0]!.name}`)}
              </button>
            )}
          </div>

          {/* Audit Result Display */}
          {auditResult && (
            <div className="rounded-2xl border hairline surface-soft p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <ChainLogo chain={auditResult.chain} size={28} />
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black text-main">
                        {auditResult.targetType === 'trader'
                          ? auditResult.trader?.name || shortAddr(queryInput)
                          : shortAddr(auditResult.report?.tokenAddress || queryInput)}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-black ${
                          auditResult.verdict === 'safe'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : auditResult.verdict === 'caution'
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {auditResult.verdict === 'safe'
                          ? t(lang, '✅ ایمن / قابل اعتماد', '✅ Safe')
                          : auditResult.verdict === 'caution'
                            ? t(lang, '⚠️ نیاز به احتیاط', '⚠️ Caution')
                            : t(lang, '⛔ خطر اسکم / راگ‌پول', '⛔ High Scam Risk')}
                      </span>
                    </div>
                    <div className="text-[11px] text-sub">
                      {auditResult.targetType === 'trader'
                        ? t(lang, 'نوع ممیزی: کیف‌پول تریدر و ریسک MEV', 'Audit Type: Trader Wallet & MEV Forensic')
                        : t(
                            lang,
                            `منبع آن‌چین: ${auditResult.report?.source.toUpperCase()} · شبکه ${auditResult.chain.toUpperCase()}`,
                            `On-Chain Source: ${auditResult.report?.source.toUpperCase()} · ${auditResult.chain.toUpperCase()}`
                          )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="px-3.5 py-1.5 rounded-2xl panel border hairline text-center">
                    <div className="text-[9.5px] text-dim">{t(lang, 'امتیاز امنیت', 'Safety Score')}</div>
                    <div
                      className={`text-lg font-black num ${
                        auditResult.safetyScore >= 70
                          ? 'text-emerald-500'
                          : auditResult.safetyScore >= 45
                            ? 'text-amber-500'
                            : 'text-rose-500'
                      }`}
                    >
                      {auditResult.safetyScore}/100
                    </div>
                  </div>
                  {auditResult.targetType === 'token' && auditResult.report && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleAddList(auditResult.report!.tokenAddress, auditResult.chain, 'blacklist')
                      }
                      className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      {t(lang, 'لیست سیاه', 'Blacklist')}
                    </button>
                  )}
                  {auditResult.targetType === 'trader' && auditResult.trader && (
                    <button
                      type="button"
                      onClick={() => void handleFlagTrader(auditResult.trader!)}
                      className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      {t(lang, 'قرنطینه تریدر', 'Quarantine')}
                    </button>
                  )}
                </div>
              </div>

              {/* Token Metrics Grid */}
              {auditResult.report && (
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center">
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">{t(lang, 'هانی‌پات', 'Honeypot')}</div>
                    <div className={`text-xs font-black ${auditResult.report.isHoneypot ? 'text-rose-500' : 'text-emerald-500'}`}>
                      {auditResult.report.isHoneypot ? t(lang, 'خطر!', 'YES!') : t(lang, 'خیر ✓', 'NO ✓')}
                    </div>
                  </div>
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">{t(lang, 'مالیات خرید', 'Buy Tax')}</div>
                    <div className="text-xs font-black num text-main">{auditResult.report.buyTaxPct}%</div>
                  </div>
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">{t(lang, 'مالیات فروش', 'Sell Tax')}</div>
                    <div className="text-xs font-black num text-main">{auditResult.report.sellTaxPct}%</div>
                  </div>
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">{t(lang, 'قفل LP', 'LP Locked')}</div>
                    <div className="text-xs font-black num text-main">{auditResult.report.lpLockedPct}%</div>
                  </div>
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">Top-10</div>
                    <div className="text-xs font-black num text-main">{auditResult.report.top10HolderPct}%</div>
                  </div>
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">Mint/Freeze</div>
                    <div className={`text-xs font-black ${auditResult.report.mintable || auditResult.report.freezeAuthority ? 'text-amber-500' : 'text-emerald-500'}`}>
                      {auditResult.report.mintable || auditResult.report.freezeAuthority ? t(lang, 'فعال ⚠️', 'Active ⚠️') : t(lang, 'لغو ✓', 'Revoked ✓')}
                    </div>
                  </div>
                </div>
              )}

              {/* Trader Metrics Grid */}
              {auditResult.trader && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">{t(lang, 'کپی‌پذیری', 'Copyability')}</div>
                    <div className="text-xs font-black num text-main">{auditResult.trader.copyability.score}/100</div>
                  </div>
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">{t(lang, 'ریسک MEV', 'MEV Risk')}</div>
                    <div className="text-xs font-black uppercase text-main">{auditResult.trader.copyability.mevBotRisk}</div>
                  </div>
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">{t(lang, 'نرخ برد', 'Win Rate')}</div>
                    <div className="text-xs font-black num text-main">{auditResult.trader.winRatePct}%</div>
                  </div>
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">Max DD</div>
                    <div className="text-xs font-black num text-rose-500">-{auditResult.trader.maxDrawdownPct}%</div>
                  </div>
                  <div className="panel rounded-xl p-2 border hairline">
                    <div className="text-[10px] text-dim">{t(lang, 'میانگین نگهداشت', 'Avg Hold')}</div>
                    <div className="text-xs font-black num text-main">{auditResult.trader.avgHoldMinutes}m</div>
                  </div>
                </div>
              )}

              {auditResult.riskSignals.length > 0 && (
                <div className="rounded-xl bg-rose-500/8 border border-rose-500/25 p-3 space-y-1">
                  <div className="text-[11px] font-black text-rose-600 dark:text-rose-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {t(lang, 'هشدارها و نشانه‌های ریسک شناسایی‌شده:', 'Detected Risk & Scam Signals:')}
                  </div>
                  <ul className="space-y-0.5 text-[11px] text-main">
                    {auditResult.riskSignals.map((w, idx) => (
                      <li key={idx}>• {w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Honest Multi-AI Scam Detective Council Verdict */}
              <AiCouncilVerdictCard
                decision={auditResult.councilDecision}
                onOpenAiSettings={onOpenAiSettings}
              />
            </div>
          )}
        </section>
      )}

      {/* ==================== SUB-TAB 2: MEMECOINS, COINS & WALLET SPAM MONITOR ==================== */}
      {subTab === 'tokens' && (
        <div className="space-y-4">
          {/* Wallet Spam / Dust Filter Banner */}
          <section className="panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border border-sky-500/25">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-500 grid place-items-center shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-black text-main">
                  {t(lang, 'فیلتر خودکار توکن‌های اسپم، ایردراپ فیشینگ و داست کیف‌پول', 'Wallet Phishing Airdrop & Spam Dust Filter')}
                </div>
                <p className="text-[11px] text-sub mt-0.5">
                  {t(
                    lang,
                    `توکن‌های بی‌ارزش (زیر ۰.۱۰ دلار) و ایردراپ‌های مشکوک کیف‌پول به صورت خودکار مخفی می‌شوند (${dustFilteredCount} مورد فیلترشده).`,
                    `Zero-value phishing airdrops & sub-$0.10 dust tokens are automatically quarantined (${dustFilteredCount} filtered).`
                  )}
                </p>
              </div>
            </div>
            <IosSwitch
              checked={rules.autoHideSpamDust}
              onChange={(v) => void handleUpdateRule({ autoHideSpamDust: v })}
              accent="emerald"
              ariaLabel="Auto Hide Wallet Spam Dust"
            />
          </section>

          {/* Live Risky Memecoins & Tokens Feed */}
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-black text-main flex items-center gap-2">
                <Flame className="w-4 h-4 text-rose-500" />
                {t(lang, 'رصدخانه ریسک میم‌کوین‌ها و ارزهای دکس (پرخطرترین‌ها اول)', 'Live DEX Memecoin & Token Risk Monitor (Riskiest First)')}
              </h2>
              <button
                type="button"
                onClick={() => void loadTokensAndDust()}
                className="px-2.5 py-1.5 rounded-xl surface-soft text-[11px] font-black text-main inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${tokensLoading ? 'animate-spin' : ''}`} />
                {t(lang, 'بروزرسانی', 'Refresh')}
              </button>
            </div>

            {tokensLoading ? (
              <div className="py-8 text-center text-xs text-dim">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-500" />
                {t(lang, 'در حال اسکن میم‌کوین‌ها و ارزها...', 'Scanning memecoins & tokens...')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {riskyMemecoins.slice(0, 12).map((tk) => {
                  const isDanger = tk.safetyScore < 55;
                  return (
                    <div
                      key={`${tk.chain}-${tk.pairAddress}`}
                      className={`rounded-2xl p-3 border flex items-center justify-between gap-2.5 ${
                        isDanger
                          ? 'bg-rose-500/[0.06] border-rose-500/30'
                          : 'surface-soft border-[var(--border-subtle)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CoinIcon symbol={tk.symbol} imageUrl={tk.imageUrl} size={36} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-black text-main truncate">{tk.symbol}</span>
                            <ChainLogo chain={tk.chain} size={14} />
                            <span
                              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full num ${
                                tk.safetyScore >= 70
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                  : tk.safetyScore >= 55
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                              }`}
                            >
                              {tk.safetyScore}/100
                            </span>
                          </div>
                          <div className="text-[10.5px] text-sub truncate mt-0.5">
                            {t(lang, 'نقدینگی:', 'Liq:')} {fmtUsd(tk.liquidityUsd, 0)} ·{' '}
                            {tk.riskFlags?.[0] || t(lang, 'بدون هشدار بحرانی', 'No critical flag')}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void runUniversalAudit({
                              query: tk.tokenAddress,
                              targetType: 'token',
                              chain: tk.chain,
                              symbol: tk.symbol,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-xl bg-blue-600/12 hover:bg-blue-600 hover:text-white text-blue-700 dark:text-blue-300 text-[10.5px] font-black transition cursor-pointer"
                        >
                          {t(lang, 'اسکن عمیق', 'Deep Scan')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAddList(tk.tokenAddress, tk.chain, 'blacklist', tk.symbol)}
                          title={t(lang, 'افزودن به لیست سیاه', 'Add to Blacklist')}
                          className="p-1.5 rounded-xl bg-rose-500/12 hover:bg-rose-600 hover:text-white text-rose-600 dark:text-rose-300 transition cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Batch Token Scanner */}
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-black text-main flex items-center gap-2">
              <Radar className="w-4 h-4 text-blue-500" />
              {t(lang, 'اسکن دسته‌ای قراردادها (حداکثر ۱۰ آدرس همزمان)', 'Batch Contract Scanner (Up to 10 Contracts)')}
            </h3>
            <textarea
              rows={3}
              dir="ltr"
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder={'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 solana BONK\n0x6982508145454Ce325dDbE47a25d4ec3d2311933 ethereum PEPE'}
              className="w-full p-3 rounded-xl surface-soft border hairline text-xs font-mono text-main outline-none"
            />
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleBatchScan()}
              className="btn-gold px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              {batchBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              {t(lang, 'شروع اسکن دسته‌ای', 'Run Batch Scan')}
            </button>
            {batchResults.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {batchResults.map(({ symbol, report }) => (
                  <div
                    key={`${report.chain}-${report.tokenAddress}`}
                    className="rounded-xl surface-soft border hairline p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black text-main flex items-center gap-1.5">
                        <span>{symbol}</span>
                        <span className="text-[10px] text-dim uppercase">{report.chain}</span>
                      </div>
                      <div className="text-[10.5px] text-sub truncate">
                        {report.warnings[0] || t(lang, 'قرارداد سالم است', 'Contract looks clean')}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-black num shrink-0 ${
                        report.safetyScore >= 70
                          ? 'bg-emerald-500/15 text-emerald-600'
                          : report.safetyScore >= 50
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                            : 'bg-rose-500/15 text-rose-600'
                      }`}
                    >
                      {report.safetyScore}/100
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== SUB-TAB 3: SUSPICIOUS & SCAM TRADERS GUARD ==================== */}
      {subTab === 'traders' && (
        <div className="space-y-4">
          {/* Quarantined & Blocked Traders */}
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-black text-main flex items-center gap-2">
                <ShieldOff className="w-4 h-4 text-rose-500" />
                {t(lang, `تریدرهای قرنطینه‌شده و مسدود (${suspiciousTraders.length})`, `Quarantined & Blocked Traders (${suspiciousTraders.length})`)}
              </h2>
              <button
                type="button"
                onClick={() => void loadTradersAudit()}
                className="px-2.5 py-1.5 rounded-xl surface-soft text-[11px] font-black text-main inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${tradersLoading ? 'animate-spin' : ''}`} />
                {t(lang, 'بروزرسانی', 'Refresh')}
              </button>
            </div>

            {suspiciousTraders.length === 0 ? (
              <div className="rounded-2xl surface-soft p-6 text-center text-xs text-sub">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-1.5 opacity-80" />
                {t(
                  lang,
                  'در حال حاضر هیچ تریدر قرنطینه‌شده‌ای در حساب شما ثبت نشده است. تریدرهای پرریسک یا MEV را می‌توانید از لیست زیر مسدود کنید.',
                  'No quarantined traders yet. You can quarantine any high-risk / MEV trader from the live audit list below.'
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {suspiciousTraders.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-rose-500/30 bg-rose-500/[0.05] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-black text-main truncate">{item.traderName}</div>
                        <div className="text-[10.5px] font-mono text-dim">{shortAddr(item.traderAddress)} · {item.chain.toUpperCase()}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-600 dark:text-rose-300 shrink-0">
                        {item.status === 'permanently_blocked'
                          ? t(lang, 'مسدود دائم', 'Blocked')
                          : item.status === 'restored'
                            ? t(lang, 'آزادشده', 'Restored')
                            : t(lang, 'قرنطینه', 'Quarantined')}
                      </span>
                    </div>
                    <ul className="text-[11px] text-sub space-y-0.5">
                      {(isFa ? item.reasonsFa : item.reasonsEn).slice(0, 3).map((r, i) => (
                        <li key={i}>• {r}</li>
                      ))}
                    </ul>
                    <div className="flex items-center gap-2 pt-1">
                      {item.status !== 'permanently_blocked' && (
                        <button
                          type="button"
                          disabled={busyTraderId === item.traderId}
                          onClick={() => void handleUpdateSuspStatus(item.traderId, 'permanently_blocked')}
                          className="flex-1 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          {t(lang, 'مسدود دائم', 'Block Permanently')}
                        </button>
                      )}
                      {item.status !== 'restored' && (
                        <button
                          type="button"
                          disabled={busyTraderId === item.traderId}
                          onClick={() => void handleUpdateSuspStatus(item.traderId, 'restored')}
                          className="flex-1 py-1.5 rounded-xl surface-soft hover:border-blue-500/40 border hairline text-main text-[11px] font-black inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {t(lang, 'بازگردانی', 'Restore')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Live Fleet Anti-Scam / MEV Risk Audit */}
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-black text-main flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              {t(lang, 'ممیزی زنده تریدرهای پرریسک / MEV / غیرقابل کپی', 'Live High-Risk / MEV Bot Trader Audit')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {riskyTraders.slice(0, 10).map((tr) => (
                <div
                  key={tr.id}
                  className="rounded-2xl surface-soft border border-amber-500/25 p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <ChainLogo chain={tr.chain} size={16} />
                      <span className="text-xs font-black text-main truncate">{tr.name}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[9.5px] font-black bg-rose-500/15 text-rose-600 dark:text-rose-300">
                        MEV: {tr.copyability.mevBotRisk}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-sub mt-0.5">
                      {t(lang, 'کپی‌پذیری:', 'Copy:')} <strong>{tr.copyability.score}/100</strong> · DD:{' '}
                      <strong className="text-rose-500">-{tr.maxDrawdownPct}%</strong> · Hold: {tr.avgHoldMinutes}m
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void runUniversalAudit({
                          query: tr.id,
                          targetType: 'trader',
                          chain: tr.chain,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-xl bg-blue-600/12 hover:bg-blue-600 hover:text-white text-blue-700 dark:text-blue-300 text-[10.5px] font-black transition cursor-pointer"
                    >
                      {t(lang, 'اسکن AI', 'AI Audit')}
                    </button>
                    <button
                      type="button"
                      disabled={busyTraderId === tr.id}
                      onClick={() => void handleFlagTrader(tr)}
                      className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-600 hover:text-white text-rose-600 dark:text-rose-300 text-[10.5px] font-black transition cursor-pointer"
                    >
                      {t(lang, 'قرنطینه', 'Quarantine')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ==================== SUB-TAB 4: BLACKLIST / WHITELIST & AUTO-BLOCK RULES ==================== */}
      {subTab === 'lists' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Auto-Block Anti-Scam Rules */}
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-black text-main flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-500" />
              {t(lang, 'قوانین مسدودسازی خودکار ضداسکم و اسپم', 'Automated Anti-Scam & Spam Rules')}
            </h2>

            <div className="divide-y divide-[var(--border-subtle)] rounded-2xl surface-soft px-3.5">
              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-black text-main">{t(lang, 'مسدودسازی خودکار هانی‌پات (Honeypot)', 'Auto-Block Honeypots')}</div>
                  <div className="text-[10.5px] text-sub">{t(lang, 'جلوگیری قطعی از خرید توکن‌های غیرقابل فروش', 'Block any unsellable scam contract')}</div>
                </div>
                <IosSwitch
                  checked={rules.autoBlockHoneypot}
                  onChange={(v) => void handleUpdateRule({ autoBlockHoneypot: v })}
                  accent="emerald"
                />
              </div>

              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-black text-main">{t(lang, 'قرنطینه خودکار تریدرهای مشکوک و MEV', 'Auto-Quarantine Scam/MEV Traders')}</div>
                  <div className="text-[10.5px] text-sub">{t(lang, 'توقف فوری کپی تریدرهایی که الگوی کلاهبرداری دارند', 'Auto-pause traders exhibiting scam/rug patterns')}</div>
                </div>
                <IosSwitch
                  checked={rules.autoQuarantineSuspiciousTraders}
                  onChange={(v) => void handleUpdateRule({ autoQuarantineSuspiciousTraders: v })}
                  accent="emerald"
                />
              </div>

              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-black text-main">{t(lang, 'مخفی‌سازی اسپم و ایردراپ داست کیف‌پول', 'Auto-Hide Wallet Spam / Dust')}</div>
                  <div className="text-[10.5px] text-sub">{t(lang, 'فیلتر خودکار توکن‌های زیر ۰.۱۰ دلار و اسپم‌ها', 'Hide sub-$0.10 spam tokens automatically')}</div>
                </div>
                <IosSwitch
                  checked={rules.autoHideSpamDust}
                  onChange={(v) => void handleUpdateRule({ autoHideSpamDust: v })}
                  accent="emerald"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="surface-soft rounded-xl p-2.5">
                <label className="text-[10px] font-bold text-dim block mb-1">{t(lang, 'حداکثر مالیات خرید٪', 'Max Buy Tax %')}</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={rules.maxBuyTaxPct}
                  onChange={(e) => setRules((r) => ({ ...r, maxBuyTaxPct: Number(e.target.value) }))}
                  onBlur={() => void handleUpdateRule({ maxBuyTaxPct: rules.maxBuyTaxPct })}
                  dir="ltr"
                  className="w-full px-2 py-1 rounded-lg panel border hairline text-xs font-black num text-main"
                />
              </div>
              <div className="surface-soft rounded-xl p-2.5">
                <label className="text-[10px] font-bold text-dim block mb-1">{t(lang, 'حداکثر مالیات فروش٪', 'Max Sell Tax %')}</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={rules.maxSellTaxPct}
                  onChange={(e) => setRules((r) => ({ ...r, maxSellTaxPct: Number(e.target.value) }))}
                  onBlur={() => void handleUpdateRule({ maxSellTaxPct: rules.maxSellTaxPct })}
                  dir="ltr"
                  className="w-full px-2 py-1 rounded-lg panel border hairline text-xs font-black num text-main"
                />
              </div>
              <div className="surface-soft rounded-xl p-2.5">
                <label className="text-[10px] font-bold text-dim block mb-1">{t(lang, 'حداقل امتیاز امنیت', 'Min Safety')}</label>
                <input
                  type="number"
                  min={10}
                  max={95}
                  value={rules.minSafeTokenScore}
                  onChange={(e) => setRules((r) => ({ ...r, minSafeTokenScore: Number(e.target.value) }))}
                  onBlur={() => void handleUpdateRule({ minSafeTokenScore: rules.minSafeTokenScore })}
                  dir="ltr"
                  className="w-full px-2 py-1 rounded-lg panel border hairline text-xs font-black num text-main"
                />
              </div>
            </div>
          </section>

          {/* Blacklist & Whitelist Manager */}
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-black text-main flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-blue-500" />
              {t(lang, `مدیریت لیست سیاه (${blacklisted.length}) و سفید (${whitelisted.length})`, `Blacklist (${blacklisted.length}) & Whitelist (${whitelisted.length})`)}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                value={newListAddr}
                onChange={(e) => setNewListAddr(e.target.value)}
                dir="ltr"
                placeholder={t(lang, 'آدرس توکن یا ولت...', 'Token or wallet address...')}
                className="sm:col-span-5 px-3 py-2 rounded-xl surface-soft border hairline text-xs font-mono text-main"
              />
              <input
                value={newListSymbol}
                onChange={(e) => setNewListSymbol(e.target.value)}
                placeholder={t(lang, 'نماد', 'Symbol')}
                className="sm:col-span-2 px-2.5 py-2 rounded-xl surface-soft border hairline text-xs text-main"
              />
              <div className="sm:col-span-2">
                <CustomSelect
                  size="sm"
                  value={newListChain}
                  onChange={(v) => setNewListChain(v as ChainId)}
                  options={CHAINS.map((c) => ({ value: c.id, label: c.label }))}
                />
              </div>
              <div className="sm:col-span-3 flex gap-1">
                <button
                  type="button"
                  onClick={() => {
                    void handleAddList(newListAddr, newListChain, newListType, newListSymbol);
                    setNewListAddr('');
                    setNewListSymbol('');
                  }}
                  className="flex-1 btn-gold py-2 rounded-xl text-xs font-black cursor-pointer"
                >
                  {newListType === 'blacklist' ? t(lang, 'مسدود', 'Block') : t(lang, 'ایمن', 'Allow')}
                </button>
                <button
                  type="button"
                  onClick={() => setNewListType((x) => (x === 'blacklist' ? 'whitelist' : 'blacklist'))}
                  className="px-2 py-2 rounded-xl surface-soft border hairline text-[10px] font-black text-main cursor-pointer"
                >
                  {newListType === 'blacklist' ? '⚫' : '⚪'}
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {items.length === 0 ? (
                <div className="text-center py-6 text-xs text-dim">
                  {t(lang, 'هنوز موردی در لیست سیاه یا سفید ثبت نشده است.', 'No blacklisted or whitelisted items yet.')}
                </div>
              ) : (
                items.map((it) => (
                  <div
                    key={`${it.chain}-${it.tokenAddress}`}
                    className="rounded-xl surface-soft border hairline px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <ChainLogo chain={it.chain} size={16} />
                      <span
                        className={`px-2 py-0.2 rounded-full text-[9.5px] font-black ${
                          it.listType === 'blacklist'
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        }`}
                      >
                        {it.listType === 'blacklist' ? t(lang, 'سیاه', 'BL') : t(lang, 'سفید', 'WL')}
                      </span>
                      <span className="text-xs font-black text-main truncate">
                        {it.symbol || shortAddr(it.tokenAddress)}
                      </span>
                      <span className="text-[10px] font-mono text-dim truncate" dir="ltr">
                        {shortAddr(it.tokenAddress)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await api.removeSecurityListItem(it.tokenAddress, it.chain);
                        setItems(res.items || []);
                      }}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* ==================== SUB-TAB 5: THREAT & SPAM LOG ==================== */}
      {subTab === 'threats' && (
        <section className="panel rounded-[26px] p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-black text-main flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-500" />
            {t(lang, `گزارش تهدیدات، راگ‌پول‌ها و اسپم‌های مسدودشده (${threats.length})`, `Blocked Scam & Spam Threats Log (${threats.length})`)}
          </h2>
          {threats.length === 0 ? (
            <div className="rounded-2xl surface-soft p-8 text-center text-xs text-sub">
              <ShieldCheck className="w-8 h-8 text-emerald-500 mx-auto mb-2 opacity-80" />
              {t(lang, 'تا این لحظه هیچ تهدید یا هانی‌پاتی به کیف‌پول شما نفوذ نکرده است.', 'No threats recorded yet — your shield is actively watching.')}
            </div>
          ) : (
            <div className="space-y-2">
              {threats.map((th) => (
                <div
                  key={th.id}
                  className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.04] p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <ChainLogo chain={th.chain} size={16} />
                      <span className="text-xs font-black text-main">{th.tokenSymbol}</span>
                      <span className="text-[10px] font-mono text-dim" dir="ltr">
                        {shortAddr(th.tokenAddress)}
                      </span>
                      <span className="px-2 py-0.2 rounded-full text-[10px] font-black bg-rose-500/15 text-rose-600 dark:text-rose-300 num">
                        {th.safetyScore}/100
                      </span>
                    </div>
                    <div className="text-[11px] text-sub">{th.reasons.join(' · ')}</div>
                  </div>
                  <span className="text-[10px] text-dim shrink-0">{fmtTimeAgo(th.blockedAt, !isFa)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
