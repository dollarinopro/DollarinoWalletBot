import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  ArrowUpRight,
  BarChart3,
  Bot,
  Brain,
  Calculator,
  CheckCircle2,
  Clock,
  Download,
  Flame,
  Gem,
  History,
  LineChart,
  Loader2,
  Lock,
  MessageSquare,
  Pause,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Scale,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Target,
  TrendingUp,
  Unlock,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  computeCompoundProjections,
  type ChainId,
  type CompoundAiIntervention,
  type CompoundBacktestResult,
  type CompoundEngineScore,
  type CompoundPlanConfig,
  type CompoundPlanState,
  type CompoundProjectionRow,
  type CopyPosition,
  type MarketRegime,
  type VaultId,
  type WalletSessionState,
} from '@dollarino/core';
import type { Lang } from '../i18n';
import { api } from '../lib/api';
import { fmtFullDateTime, fmtUsd } from '../lib/format';
import { TomanEq } from '../components/TomanContext';
import { SmoothSlider } from '../components/SmoothSlider';
import { IosSwitch } from '../components/IosSwitch';
import { CustomSelect } from '../components/CustomSelect';
import { RenderAiMarkdown } from '../components/CoworkerChatSurface';
import type { LiveChartToken } from '../components/LiveChartModal';

type SubTab = 'scanner' | 'ai' | 'calculator' | 'strategy' | 'backtest' | 'ledger';

const REGIME_META: Record<
  MarketRegime,
  { fa: string; en: string; tone: string; dot: string }
> = {
  bullish: {
    fa: 'صعودی (Bullish)',
    en: 'Bullish',
    tone: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    dot: 'bg-emerald-500',
  },
  sideways: {
    fa: 'رنج / خنثی (Sideways)',
    en: 'Sideways',
    tone: 'bg-sky-500/12 text-sky-600 dark:text-sky-400 border-sky-500/30',
    dot: 'bg-sky-500',
  },
  bearish: {
    fa: 'نزولی / دفاعی (Bearish)',
    en: 'Bearish',
    tone: 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/30',
    dot: 'bg-rose-500',
  },
  high_volatility: {
    fa: 'نوسان شدید (High Vol)',
    en: 'High Volatility',
    tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    dot: 'bg-amber-500',
  },
  liquidity_crisis: {
    fa: 'بحران نقدینگی',
    en: 'Liquidity Crisis',
    tone: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35',
    dot: 'bg-rose-500',
  },
};

function statusBadge(status: CompoundPlanState['status'], isFa: boolean) {
  switch (status) {
    case 'scanning':
      return {
        label: isFa ? 'فعال • در حال اسکن ۳ لایه تحلیلی' : 'ARMED • 3-Layer Strategy Scanning',
        cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
      };
    case 'target_hit_locked':
      return {
        label: isFa ? 'هدف روزانه تکمیل و قفل شد' : 'Daily Target Hit • Locked',
        cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40',
      };
    case 'daily_loss_locked':
      return {
        label: isFa ? 'مدارشکن ضرر روزانه فعال' : 'Daily Loss Lock',
        cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35',
      };
    case 'weekly_dd_locked':
      return {
        label: isFa ? 'مدارشکن هفتگی فعال' : 'Weekly DD Lock',
        cls: 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/40',
      };
    case 'recovery_cooldown':
      return {
        label: isFa ? 'دوره تنفس ریکاوری' : 'Recovery Cooldown',
        cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
      };
    default:
      return {
        label: isFa ? 'خاموش (آماده فعال‌سازی)' : 'OFF (Standby)',
        cls: 'surface-soft text-dim border-[var(--line)]',
      };
  }
}

function EquitySparkline({ points, accent = '#10B981' }: { points: number[]; accent?: string }) {
  if (!points || points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(0.01, max - min);
  const w = 520;
  const h = 130;
  const pad = 10;
  const coords = points.map((v, i) => {
    const x = pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `${pad},${h - pad} ${coords.join(' ')} ${w - pad},${h - pad}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-32 overflow-visible" role="img" aria-label="Equity curve">
      <defs>
        <linearGradient id="compoundEqGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity="0.34" />
          <stop offset="100%" stopColor={accent} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <polygon points={area} fill="url(#compoundEqGrad)" />
      <polyline points={coords.join(' ')} fill="none" stroke={accent} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CompoundPlanPage({
  lang,
  session,
  onOpenVaultModal,
  positions = [],
  onToast,
  onPlanStateSync,
  onSessionRefresh,
  onOpenChart,
  onClosePosition,
}: {
  lang: Lang;
  session?: WalletSessionState | null;
  onOpenVaultModal?: (mode: 'deposit' | 'withdraw' | 'transfer', vault: VaultId) => void;
  positions?: CopyPosition[];
  onToast: (kind: 'success' | 'error' | 'info', msg: string) => void;
  onPlanStateSync?: (plan: CompoundPlanState) => void;
  onSessionRefresh?: () => void;
  onOpenChart?: (token: LiveChartToken) => void;
  onClosePosition?: (posId: string, pct: number) => void;
}) {
  const isFa = lang === 'fa';
  const [subTab, setSubTab] = useState<SubTab>('scanner');
  const [plan, setPlan] = useState<CompoundPlanState | null>(null);
  const [projections, setProjections] = useState<CompoundProjectionRow[]>([]);
  const [pendingAi, setPendingAi] = useState<Omit<CompoundAiIntervention, 'id' | 'applied' | 'triggeredBy' | 'createdAt'> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [backtestDays, setBacktestDays] = useState<30 | 90>(90);
  const [backtest, setBacktest] = useState<CompoundBacktestResult | null>(null);
  const [backtesting, setBacktesting] = useState(false);

  // Explicit user confirmation modal/panel before turning AI Autopilot ON
  const [confirmAiOpen, setConfirmAiOpen] = useState(false);

  // Dedicated Compound Profit Plan AI Strategist state
  const [aiAdvisor, setAiAdvisor] = useState<{
    reply: string;
    healthScore: number;
    diagnostics: Array<{
      severity: 'good' | 'warn' | 'critical';
      titleFa: string;
      titleEn: string;
      detailFa: string;
      detailEn: string;
    }>;
    recommendedPatch?: Partial<CompoundPlanConfig> & { resetLocks?: boolean };
    recommendedLabelFa?: string;
    recommendedLabelEn?: string;
  } | null>(null);
  const [aiChatInput, setAiChatInput] = useState('');
  const [aiChatBusy, setAiChatBusy] = useState(false);
  const [aiHistory, setAiHistory] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);

  // Interactive Compound Calculator local preview state
  const [calcCapital, setCalcCapital] = useState(50);
  const [calcDailyPct, setCalcDailyPct] = useState(3);
  const [calcRealisticMode, setCalcRealisticMode] = useState(true);
  const [manualBuyingKey, setManualBuyingKey] = useState<string | null>(null);
  const calcTouchedRef = useRef(false);
  const onToastRef = useRef(onToast);
  const onPlanStateSyncRef = useRef(onPlanStateSync);
  const onSessionRefreshRef = useRef(onSessionRefresh);
  onToastRef.current = onToast;
  onPlanStateSyncRef.current = onPlanStateSync;
  onSessionRefreshRef.current = onSessionRefresh;

  const openCompoundPositions = useMemo(
    () =>
      positions.filter(
        (p) => p.status === 'open' && p.source === 'compound_hunter'
      ),
    [positions]
  );

  // Editable Strategy Form draft
  const [draft, setDraft] = useState<CompoundPlanConfig | null>(null);

  const loadPlan = useCallback(async () => {
    try {
      const res = await api.getCompoundPlan();
      setPlan(res.plan);
      setProjections(res.projections);
      setPendingAi(res.pendingAiProposal);
      setDraft((prev) => prev ?? res.plan.config);
      if (!calcTouchedRef.current) {
        setCalcCapital(Math.round(res.plan.currentEquityUsd));
        setCalcDailyPct(res.plan.config.dailyTargetPct);
      }
      onPlanStateSyncRef.current?.(res.plan);
    } catch (err) {
      onToastRef.current('error', err instanceof Error ? err.message : 'خطا در بارگذاری پلن سود مرکب');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlan();
  }, [loadPlan]);

  const handleManualBuySignal = async (sig: CompoundEngineScore) => {
    const key = `${sig.chain}:${sig.tokenAddress}`;
    setManualBuyingKey(key);
    try {
      const res = await api.executeCompoundSignal({
        chain: sig.chain,
        tokenAddress: sig.tokenAddress,
      });
      setPlan(res.plan);
      setProjections(res.projections);
      setPendingAi(res.pendingAiProposal);
      onPlanStateSyncRef.current?.(res.plan);
      onSessionRefreshRef.current?.();
      onToastRef.current(
        'success',
        isFa
          ? `خرید دستی پلن سود مرکب روی ${sig.symbol} ($${res.position.initialAmountUsd}) با محافظ ضد-شدو انجام شد.`
          : `Manual Compound Buy on ${sig.symbol} ($${res.position.initialAmountUsd}) executed with Wick-Guard.`
      );
    } catch (err) {
      onToastRef.current(
        'error',
        err instanceof Error ? err.message : 'خطا در اجرای خرید دستی سود مرکب'
      );
    } finally {
      setManualBuyingKey(null);
    }
  };

  const askCompoundAi = useCallback(
    async (opts?: { message?: string; autoApplyRecommended?: boolean; silent?: boolean }) => {
      if (!opts?.silent) setAiChatBusy(true);
      const userPrompt = opts?.message?.trim();
      if (userPrompt) {
        setAiHistory((prev) => [...prev, { role: 'user', text: userPrompt }]);
      }
      try {
        const res = await api.compoundAiAdvisor({
          message: userPrompt,
          lang: isFa ? 'fa' : 'en',
          autoApplyRecommended: opts?.autoApplyRecommended,
        });
        setAiAdvisor(res.advisor);
        setPlan(res.plan);
        setProjections(res.projections);
        setPendingAi(res.pendingAiProposal);
        setDraft((prev) => prev ?? res.plan.config);
        onPlanStateSyncRef.current?.(res.plan);
        if (userPrompt || opts?.autoApplyRecommended) {
          setAiHistory((prev) => [...prev, { role: 'assistant', text: res.advisor.reply }]);
        }
        if (opts?.autoApplyRecommended) {
          setDraft(res.plan.config);
          onToastRef.current(
            'success',
            isFa
              ? 'بهینه‌سازی هوشمند AI روی پلن سود مرکب اعمال شد (SL ضد-شدو و کالیبراسیون کامل).'
              : 'AI Compound Optimization applied cleanly.'
          );
          onSessionRefreshRef.current?.();
        }
      } catch (err) {
        if (!opts?.silent) {
          onToastRef.current('error', err instanceof Error ? err.message : 'خطا در هوش مصنوعی سود مرکب');
        }
      } finally {
        if (!opts?.silent) setAiChatBusy(false);
      }
    },
    [isFa]
  );

  // Auto-load initial Compound AI Health Audit once plan loads
  useEffect(() => {
    if (plan && !aiAdvisor) {
      void askCompoundAi({ silent: true });
    }
  }, [plan, aiAdvisor, askCompoundAi]);

  const handlePatch = async (patch: Partial<CompoundPlanConfig> & { resetLocks?: boolean }, successMsg?: string) => {
    setSaving(true);
    try {
      const res = await api.updateCompoundPlan(patch);
      setPlan(res.plan);
      setProjections(res.projections);
      setPendingAi(res.pendingAiProposal);
      setDraft(res.plan.config);
      setCalcCapital(Math.round(res.plan.currentEquityUsd));
      setCalcDailyPct(res.plan.config.dailyTargetPct);
      onPlanStateSync?.(res.plan);
      onSessionRefresh?.();
      void askCompoundAi({ silent: true });
      if (successMsg) onToast('success', successMsg);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'ذخیره تنظیمات ناموفق بود');
    } finally {
      setSaving(false);
    }
  };

  const handleScan = async (executeIfQualified: boolean) => {
    setScanning(true);
    try {
      const res = await api.scanCompoundPlan({ executeIfQualified, runAiCheck: true });
      setPlan(res.plan);
      setProjections(res.projections);
      setPendingAi(res.pendingAiProposal);
      setDraft(res.plan.config);
      onPlanStateSync?.(res.plan);
      onSessionRefresh?.();
      if (res.executedPosition) {
        onToast(
          'success',
          isFa
            ? `سیگنال تایید ۳ لایه استراتژی روی ${res.executedPosition.tokenSymbol} با مبلغ $${res.executedPosition.initialAmountUsd} اجرا شد.`
            : `3-Layer Strategy signal executed on ${res.executedPosition.tokenSymbol} ($${res.executedPosition.initialAmountUsd}).`
        );
      } else {
        const approvedCount = res.signals.filter((s) => s.verdict === 'approved').length;
        onToast(
          'info',
          isFa
            ? `اسکن ۳ لایه تحلیلی تکمیل شد: ${res.signals.length} توکن بررسی و ${approvedCount} فرصت واجد شرایط (امتیاز +${res.plan.config.minConsensusScore}) یافت شد.`
            : `3-Layer Strategy scan done: ${res.signals.length} audited, ${approvedCount} qualified.`
        );
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'اسکن بازار با خطا مواجه شد');
    } finally {
      setScanning(false);
    }
  };

  const handleRunBacktest = useCallback(
    async (days: 30 | 90) => {
      setBacktesting(true);
      setBacktestDays(days);
      try {
        const res = await api.runCompoundBacktest(days, draft || undefined);
        setBacktest(res.backtest);
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : 'خطا در اجرای بک‌تست');
      } finally {
        setBacktesting(false);
      }
    },
    [draft, onToast]
  );

  useEffect(() => {
    if (subTab === 'backtest' && !backtest && !backtesting && plan) {
      void handleRunBacktest(90);
    }
  }, [subTab, backtest, backtesting, plan, handleRunBacktest]);

  const handleApplyAiProposal = async () => {
    setSaving(true);
    try {
      const res = await api.applyCompoundAiProposal('apply');
      setPlan(res.plan);
      if (res.projections) setProjections(res.projections);
      setPendingAi(res.pendingAiProposal);
      setDraft(res.plan.config);
      onPlanStateSync?.(res.plan);
      onToast(
        'success',
        isFa ? 'پیشنهاد بهینه‌سازی AI با تایید شما روی پلن اعمال شد.' : 'AI strategy adaptation applied with your approval.'
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در اعمال پیشنهاد AI');
    } finally {
      setSaving(false);
    }
  };

  const handleResetCycle = async () => {
    setSaving(true);
    try {
      const res = await api.resetCompoundPlan(draft?.allocatedCapitalUsd || plan?.config.allocatedCapitalUsd || 50);
      setPlan(res.plan);
      setProjections(res.projections);
      setDraft(res.plan.config);
      onPlanStateSync?.(res.plan);
      onToast('success', isFa ? 'چرخه حسابداری و قفل‌های پلن سود مرکب ریست شد.' : 'Compound cycle reset cleanly.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'ریست ناموفق بود');
    } finally {
      setSaving(false);
    }
  };

  // Realistic mode discounts pure daily compounding for ~63% win-rate + zero-trade days + fees (~0.62x effective net daily rate)
  const effectiveCalcDailyPct = calcRealisticMode ? Number((calcDailyPct * 0.62).toFixed(2)) : calcDailyPct;

  const liveCalcRows = useMemo(
    () => computeCompoundProjections(calcCapital, effectiveCalcDailyPct),
    [calcCapital, effectiveCalcDailyPct]
  );

  const liveCalcCurve = useMemo(() => {
    const pts: number[] = [];
    const r = Math.max(0.1, effectiveCalcDailyPct) / 100;
    for (let d = 0; d <= 90; d += 3) {
      pts.push(Math.min(1e9, calcCapital * Math.pow(1 + r, d)));
    }
    return pts;
  }, [calcCapital, effectiveCalcDailyPct]);

  const handleExportLedgerCsv = () => {
    if (!plan) return;
    const headers = ['id', 'createdAt', 'kind', 'title', 'detail', 'equityAfterUsd', 'hwmAfterUsd', 'recoveryDebtAfterUsd'];
    const rows = plan.ledger.map((e) => [
      e.id,
      e.createdAt,
      e.kind,
      `"${(isFa ? e.titleFa : e.titleEn).replace(/"/g, '""')}"`,
      `"${(isFa ? e.detailFa : e.detailEn).replace(/"/g, '""')}"`,
      e.equityAfterUsd.toFixed(2),
      e.hwmAfterUsd.toFixed(2),
      e.recoveryDebtAfterUsd.toFixed(2),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dollarino-compound-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('success', isFa ? 'فایل CSV دفتر کل حسابداری سود مرکب دانلود شد.' : 'Compound Ledger CSV exported.');
  };

  if (loading || !plan || !draft) {
    return (
      <div className="panel rounded-3xl p-8 text-center text-dim animate-pulse">
        {isFa ? 'در حال بارگذاری استراتژی معاملاتی سود مرکب دلارینو...' : 'Loading Dollarino Compound Trading Strategy...'}
      </div>
    );
  }

  const cfg = plan.config;
  const stBadge = statusBadge(plan.status, isFa);
  const regMeta = REGIME_META[plan.marketRegime] || REGIME_META.sideways;
  const targetProgressPct =
    cfg.dailyTargetPct > 0
      ? Math.max(0, Math.min(100, (Math.max(0, plan.todayNetPnlPct) / cfg.dailyTargetPct) * 100))
      : 0;
  const dailyTargetUsd = (plan.todayStartEquityUsd * cfg.dailyTargetPct) / 100;
  const compoundVaultFree = session?.compoundVaultBalanceUsd ?? session?.vaults?.compound?.freeBalanceUsd ?? plan.currentEquityUsd;
  const compoundVaultInPos = session?.vaults?.compound?.inPositionsUsd ?? 0;
  const compoundVaultEq = session?.vaults?.compound?.totalEquityUsd ?? plan.currentEquityUsd;

  return (
    <div className="space-y-4">
      {/* ==================== 0. ISOLATED COMPOUND VAULT DEDICATED BAR ==================== */}
      {session && (
        <section className="panel-elevated rounded-3xl p-3.5 sm:p-4 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 dark:text-emerald-300 grid place-items-center shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-black text-main">
                  {isFa ? 'خزانه اختصاصی پلن سود مرکب' : 'Isolated Compound Plan Vault'}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  {isFa ? '۱۰۰٪ جدا از کپی‌ترید و رادار دکس' : '100% Isolated from Copy & Radar'}
                </span>
              </div>
              <div className="flex items-center gap-3 flex-wrap text-[11px] text-sub mt-0.5">
                <span className="inline-flex items-center gap-1">
                  {isFa ? 'ارزش خزانه:' : 'Vault Equity:'}{' '}
                  <strong className="num text-main font-black">{fmtUsd(compoundVaultEq)}</strong>
                  <TomanEq usd={compoundVaultEq} compact lang={lang} className="text-[10px] text-dim" />
                </span>
                <span className="inline-flex items-center gap-1">
                  {isFa ? 'نقد آزاد:' : 'Free Cash:'}{' '}
                  <strong className="num text-emerald-600 dark:text-emerald-400 font-black">{fmtUsd(compoundVaultFree)}</strong>
                  <TomanEq usd={compoundVaultFree} compact lang={lang} className="text-[10px] text-dim" />
                </span>
                <span className="inline-flex items-center gap-1">
                  {isFa ? 'درگیر در معامله:' : 'In Trades:'}{' '}
                  <strong className="num text-main font-black">{fmtUsd(compoundVaultInPos)}</strong>
                  <TomanEq usd={compoundVaultInPos} compact lang={lang} className="text-[10px] text-dim" />
                </span>
                {(plan.totalProfitSkimmedToMainUsd || 0) > 0 && (
                  <span className="text-amber-600 dark:text-amber-300 font-bold inline-flex items-center gap-1">
                    <Gem className="w-3.5 h-3.5" />
                    {isFa ? 'سود قفل‌شده به کیف‌پول اصلی:' : 'Skimmed to Main:'}{' '}
                    <strong className="num">+{fmtUsd(plan.totalProfitSkimmedToMainUsd)}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          {onOpenVaultModal && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onOpenVaultModal('deposit', 'compound')}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black inline-flex items-center gap-1 transition cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                {isFa ? 'شارژ خزانه سود مرکب' : 'Fund Compound Vault'}
              </button>
              <button
                type="button"
                onClick={() => onOpenVaultModal('withdraw', 'compound')}
                className="px-2.5 py-1.5 rounded-xl surface-soft hover:border-[var(--line-strong)] border border-transparent text-main text-[11px] font-extrabold inline-flex items-center gap-1 transition cursor-pointer"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                {isFa ? 'برداشت' : 'Withdraw'}
              </button>
              <button
                type="button"
                title={isFa ? 'انتقال بین خزانه‌ها' : 'Transfer between vaults'}
                onClick={() => onOpenVaultModal('transfer', 'compound')}
                className="h-8 w-8 rounded-xl surface-soft hover:border-[var(--line-strong)] border border-transparent text-sub hover:text-main grid place-items-center transition cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* ==================== 1. MASTER COMMAND HERO ==================== */}
      <section className="panel-elevated rounded-3xl p-5 sm:p-6 border hairline relative overflow-hidden">
        <div
          className="pointer-events-none absolute -top-24 end-0 w-72 h-72 rounded-full blur-3xl opacity-20"
          style={{ background: cfg.enabled ? 'radial-gradient(circle, #10B981, transparent 70%)' : 'radial-gradient(circle, var(--gold), transparent 70%)' }}
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35">
                <TrendingUp className="w-3.5 h-3.5" />
                {isFa ? 'استراتژی معاملاتی سود مرکب • ۳ لایه تحلیلی AI' : 'Dollarino Compound Strategy • 3-Layer AI Audit'}
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${stBadge.cls}`}>
                {cfg.enabled && plan.status === 'scanning' && <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />}
                {stBadge.label}
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${regMeta.tone}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${regMeta.dot}`} />
                {isFa ? `رژیم بازار: ${regMeta.fa}` : `Regime: ${regMeta.en}`}
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-black text-main tracking-tight">
              {isFa
                ? 'استراتژی معاملاتی سود مرکب با وتوی امنیتی و ریکاوری هوشمند'
                : 'Compound Trading Strategy with Security Veto & Smart Recovery'}
            </h1>
            <p className="text-xs sm:text-sm text-sub max-w-2xl leading-relaxed">
              {isFa ? plan.statusReasonFa : plan.statusReasonEn}
            </p>
          </div>

          {/* Master ON/OFF iOS Switch + Quick Scan Actions */}
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <div
              className={`inline-flex items-center gap-3 px-4 py-2 rounded-2xl border transition-all ${
                cfg.enabled
                  ? 'bg-emerald-500/12 border-emerald-500/40'
                  : 'surface-soft border-[var(--line-strong)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <Power className={`w-4 h-4 ${cfg.enabled ? 'text-emerald-500' : 'text-dim'}`} />
                <div className="text-start">
                  <div className="text-xs font-black text-main leading-tight">
                    {isFa ? 'پلن سود مرکب' : 'Compound Plan'}
                  </div>
                  <div className={`text-[10px] font-bold ${cfg.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-dim'}`}>
                    {cfg.enabled ? (isFa ? 'روشن و آماده' : 'Active') : isFa ? 'خاموش' : 'Off'}
                  </div>
                </div>
              </div>
              <IosSwitch
                checked={cfg.enabled}
                busy={saving}
                accent="emerald"
                size="lg"
                ariaLabel={isFa ? 'روشن و خاموش کردن پلن سود مرکب' : 'Toggle Compound Plan'}
                onChange={(next) =>
                  void handlePatch(
                    { enabled: next },
                    next
                      ? isFa
          ? `پلن سود مرکب روشن شد — هدف روزانه +${cfg.dailyTargetPct}% با توقف خودکار پس از تکمیل هدف.`
          : `Compound Plan ARMED — +${cfg.dailyTargetPct}% daily auto-shutoff target.`
                      : isFa
                        ? 'پلن سود مرکب خاموش شد.'
                        : 'Compound Plan turned OFF.'
                  )
                }
              />
            </div>

            <button
              type="button"
              disabled={scanning}
              onClick={() => handleScan(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl surface-soft border hairline text-xs font-extrabold text-main hover:border-[var(--brand)] transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {isFa ? 'اسکن ۳ لایه استراتژی' : '3-Layer Strategy Scan'}
            </button>

            {cfg.enabled && plan.status === 'scanning' && (
              <button
                type="button"
                disabled={scanning}
                onClick={() => handleScan(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition shadow-sm"
              >
                <Zap className="w-3.5 h-3.5" />
                {isFa ? 'شکار و اجرا' : 'Hunt & Execute'}
              </button>
            )}

            {(plan.status === 'target_hit_locked' ||
              plan.status === 'daily_loss_locked' ||
              plan.status === 'weekly_dd_locked' ||
              plan.status === 'recovery_cooldown') && (
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  handlePatch(
                    { resetLocks: true, enabled: true },
                    isFa ? 'قفل امروز باز شد و شکارچی دوباره فعال گردید.' : 'Lock cleared — Hunter resumed.'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-xs font-extrabold"
              >
                <Unlock className="w-3.5 h-3.5" />
                {isFa ? 'بازگشایی قفل' : 'Unlock'}
              </button>
            )}
          </div>
        </div>

        {/* Daily Target Picker + Progress Bar + Opt-In AI Autopilot Strip */}
        <div className="relative z-10 mt-5 pt-4 border-t hairline grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Daily Target Progress & Quick Presets */}
          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-[var(--gold)]" />
                <span className="text-xs font-extrabold text-main">
                  {isFa ? 'هدف سود خالص روزانه (توقف خودکار پس از تکمیل):' : 'Daily Net Target (Auto-Shutoff):'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {[1, 2, 2.5, 3, 5, 8].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      handlePatch(
                        { dailyTargetPct: pct },
                        isFa ? `هدف سود روزانه روی +${pct}% تنظیم شد.` : `Daily target set to +${pct}%.`
                      )
                    }
                    className={`num px-2.5 py-1 rounded-xl text-[11px] font-black border transition ${
                      cfg.dailyTargetPct === pct
                        ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm'
                        : 'surface-soft text-sub border-[var(--line)] hover:text-main'
                    }`}
                  >
                    +{pct}%
                  </button>
                ))}
              </div>
            </div>

            <div className="h-2.5 w-full rounded-full surface-soft overflow-hidden border hairline">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${targetProgressPct}%`,
                  background:
                    plan.status === 'target_hit_locked'
                      ? 'linear-gradient(90deg, #F59E0B, #10B981)'
                      : 'linear-gradient(90deg, #2563EB, #10B981)',
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-sub">
              <span className="inline-flex items-center gap-1.5">
                <span>{isFa ? 'سود خالص امروز:' : 'Today Net PnL:'}</span>
                <strong
                  dir="ltr"
                  style={{ unicodeBidi: 'isolate' }}
                  className={`num inline-block ${plan.todayNetPnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}
                >
                  {plan.todayNetPnlUsd >= 0 ? '+' : '-'}${Math.abs(plan.todayNetPnlUsd).toFixed(2)} (
                  {plan.todayNetPnlPct >= 0 ? '+' : ''}
                  {plan.todayNetPnlPct}%)
                </strong>
              </span>
              <span className="num">
                {isFa ? 'سقف هدف امروز:' : 'Target:'} <strong>+{fmtUsd(dailyTargetUsd)} (+{cfg.dailyTargetPct}%)</strong> •{' '}
                {isFa ? `معاملات امروز: ${plan.todayTradesCount}/${cfg.maxTradesPerDay}` : `Trades: ${plan.todayTradesCount}/${cfg.maxTradesPerDay}`}
              </span>
            </div>
          </div>

          {/* STRICT OPT-IN AI Autopilot Control */}
          <div className="lg:col-span-5 surface-soft rounded-2xl p-3.5 border hairline space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className={`w-8 h-8 rounded-xl grid place-items-center shrink-0 ${cfg.aiAutopilotAllowed ? 'bg-violet-500/18 text-violet-500' : 'panel text-dim'}`}>
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-black text-main truncate">
                    {isFa ? 'دخالت و بهینه‌سازی خودکار AI' : 'Opt-in AI Strategy Autopilot'}
                  </div>
                  <div className="text-[10px] text-dim truncate">
                    {cfg.aiAutopilotAllowed
                      ? isFa
                        ? 'مجاز با تایید شما (تطبیق با رژیم بازار)'
                        : 'Authorized by you (regime-adaptive)'
                      : isFa
                        ? 'خاموش — AI فقط پیشنهاد می‌دهد، تغییری نمی‌دهد'
                        : 'OFF — AI advises only, zero auto-edits'}
                  </div>
                </div>
              </div>

              <IosSwitch
                checked={cfg.aiAutopilotAllowed}
                busy={saving}
                accent="violet"
                size="md"
                ariaLabel={isFa ? 'دخالت و بهینه‌سازی خودکار AI' : 'Opt-in AI Strategy Autopilot'}
                onChange={(next) => {
                  if (!next) {
                    void handlePatch(
                      { aiAutopilotAllowed: false },
                      isFa ? 'دخالت خودکار AI روی پلن سود مرکب خاموش شد.' : 'AI Autopilot turned OFF.'
                    );
                  } else {
                    setConfirmAiOpen(true);
                  }
                }}
              />
            </div>

            {confirmAiOpen && !cfg.aiAutopilotAllowed && (
              <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/35 space-y-2 text-[11px]">
                <div className="font-black text-main">
                  {isFa
                    ? 'تایید نهایی مجوز دخالت AI در پلن سود مرکب'
                    : 'Confirm AI Permission for Compound Plan'}
                </div>
                <p className="text-sub leading-relaxed">
                  {isFa
                    ? 'با تایید شما، AI مجاز است بر اساس رژیم بازار (صعودی/نزولی/نوسانی) امتیاز اجماع، سبک ورود و ریسک هر معامله را تنظیم کند. قوانین ایمنی مطلق (وتوی امنیت، عدم اهرم، سقف ضرر روزانه/هفتگی و ممنوعیت ترید اجباری) هرگز توسط AI قابل حذف نیستند.'
                    : 'With your explicit confirmation, AI may tune consensus thresholds, entry style, and per-trade risk (0.2%–0.75%) by market regime. Immutable safety laws (Security Veto, zero leverage, daily/weekly loss caps) can NEVER be overridden.'}
                </p>
                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setConfirmAiOpen(false)}
                    className="px-2.5 py-1 rounded-lg panel text-sub font-bold"
                  >
                    {isFa ? 'انصراف' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmAiOpen(false);
                      void handlePatch(
                        { aiAutopilotAllowed: true },
        isFa
          ? 'مجوز دخالت هوشمند AI با تایید شما برای این پلن فعال شد.'
          : 'AI Autopilot authorized for Compound Plan.'
                      );
                    }}
                    className="px-3 py-1 rounded-lg bg-violet-500 text-white font-black"
                  >
                    {isFa ? 'تایید می‌کنم و روشن کن' : 'Confirm & Enable'}
                  </button>
                </div>
              </div>
            )}

            {pendingAi && !cfg.aiAutopilotAllowed && !confirmAiOpen && (
              <div className="p-2.5 rounded-xl bg-violet-500/8 border border-violet-500/25 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold text-main truncate">
                    {isFa ? pendingAi.headlineFa : pendingAi.headlineEn}
                  </div>
                  <div className="text-[10px] text-sub truncate">
                    {pendingAi.changes.map((c) => `${c.field}: ${String(c.from)} → ${String(c.to)}`).join(' • ')}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleApplyAiProposal}
                  className="px-2.5 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500 hover:text-white text-violet-600 dark:text-violet-300 text-[10px] font-black shrink-0 transition"
                >
                  {isFa ? 'اعمال با تایید من' : 'Approve'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Dedicated Compound AI Health Bar & 1-Click Fix */}
        {aiAdvisor && (
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-violet-600/14 via-blue-600/10 to-amber-500/12 border border-violet-500/35 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-violet-600/20 border border-violet-500/40 text-violet-500 dark:text-violet-300 grid place-items-center shrink-0">
                <Brain className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-main flex items-center gap-2 flex-wrap">
                  <span>{isFa ? 'مشاور هوش مصنوعی اختصاصی سود مرکب' : 'Dedicated Compound AI Advisor'}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black num ${
                      aiAdvisor.healthScore >= 85
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {isFa ? `امتیاز سلامت ${aiAdvisor.healthScore}/100` : `Health ${aiAdvisor.healthScore}/100`}
                  </span>
                </div>
                <p className="text-[11px] text-sub truncate mt-0.5">
                  {isFa
                    ? aiAdvisor.diagnostics.find((d) => d.severity !== 'good')?.detailFa ||
                      aiAdvisor.diagnostics[0]?.detailFa ||
                      'تنظیمات ضد-شدو SL (۱۲٪)، محافظ ورود ۹۰ ثانیه‌ای و تریلینگ پس از TP1 فعال است.'
                    : aiAdvisor.diagnostics.find((d) => d.severity !== 'good')?.detailEn ||
                      aiAdvisor.diagnostics[0]?.detailEn ||
                      'Wick-Safe SL (12%), 90s entry Wick-Guard & post-TP1 trailing active.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSubTab('ai')}
                className="px-3 py-2 rounded-xl surface-soft border border-[var(--line-strong)] hover:border-violet-500/45 text-[11px] font-extrabold text-main transition cursor-pointer inline-flex items-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5 text-violet-500" />
                {isFa ? 'گفتگو با AI سود مرکب' : 'Ask Compound AI'}
              </button>
              {aiAdvisor.recommendedPatch && (
                <button
                  type="button"
                  disabled={aiChatBusy}
                  onClick={() => void askCompoundAi({ autoApplyRecommended: true })}
                  className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-black inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  {aiChatBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {isFa ? 'بهینه‌سازی ۱ کلیکی AI' : '1-Click AI Fix'}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* ==================== 2. 70/20/10 THREE-LAYER CAPITAL SHIELD & ACCOUNTING STRIP ==================== */}
      <section className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="panel rounded-2xl p-4 border hairline">
            <div className="flex items-center justify-between text-[11px] text-dim font-bold">
              <span>{isFa ? 'سرمایه مرکب خزانه (Equity)' : 'Compound Equity'}</span>
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <div className="num text-xl font-black text-main mt-1">{fmtUsd(plan.currentEquityUsd)}</div>
            <div className="num text-[11px] text-sub mt-1">
              HWM: <strong>{fmtUsd(plan.highWaterMarkUsd)}</strong> • {isFa ? 'شروع:' : 'Init:'} {fmtUsd(plan.initialEquityUsd)}
            </div>
          </div>

          <div className="panel rounded-2xl p-4 border border-amber-500/30 bg-amber-500/[0.04]">
            <div className="flex items-center justify-between text-[11px] text-dim font-bold">
              <span>{isFa ? `ذخیره محافظتی (${cfg.reserveRatioPct}%)` : `Safety Reserve (${cfg.reserveRatioPct}%)`}</span>
              <Lock className="w-3.5 h-3.5 text-[var(--gold)]" />
            </div>
            <div className="num text-xl font-black text-main mt-1">{fmtUsd(plan.reserveCapitalUsd)}</div>
            <div className="text-[11px] text-sub mt-1">
              {isFa ? 'سپر قفل‌شده ضد-مارتینگل' : 'Locked Zero-Martingale Shield'}
            </div>
          </div>

          <div className="panel rounded-2xl p-4 border border-sky-500/30 bg-sky-500/[0.04]">
            <div className="flex items-center justify-between text-[11px] text-dim font-bold">
              <span>{isFa ? `لایه اصلی Core (${cfg.coreCapitalRatioPct ?? 20}%)` : `Core Layer (${cfg.coreCapitalRatioPct ?? 20}%)`}</span>
              <ShieldCheck className="w-3.5 h-3.5 text-sky-500" />
            </div>
            <div className="num text-xl font-black text-main mt-1">{fmtUsd(plan.coreCapitalUsd ?? plan.activeCapitalUsd * 0.67)}</div>
            <div className="text-[11px] text-sub mt-1">
              {isFa ? 'لیکوئید (≥$100K) • SL -7% • TP +10/20/35%' : 'Liquid ≥$100K • SL -7% • TP +10/20/35%'}
            </div>
          </div>

          <div className="panel rounded-2xl p-4 border border-violet-500/30 bg-violet-500/[0.04]">
            <div className="flex items-center justify-between text-[11px] text-dim font-bold">
              <span>{isFa ? `لایه آلفا Sniper (${cfg.alphaCapitalRatioPct ?? 10}%)` : `Alpha Sniper (${cfg.alphaCapitalRatioPct ?? 10}%)`}</span>
              <Flame className="w-3.5 h-3.5 text-violet-500" />
            </div>
            <div className="num text-xl font-black text-main mt-1">{fmtUsd(plan.alphaCapitalUsd ?? plan.activeCapitalUsd * 0.33)}</div>
            <div className="text-[11px] text-sub mt-1">
              {plan.marketRegime === 'bearish' && cfg.regimeFilterEnabled !== false
                ? isFa
                  ? 'متوقف در بازار نزولی'
                  : 'Paused in Bearish'
                : isFa
                  ? '۳ لایه تحلیلی • SL -11% • TP +22/45/85%'
                  : '3-Layer AI • SL -11% • TP +22/45/85%'}
            </div>
          </div>

          <div className={`panel rounded-2xl p-4 border col-span-2 lg:col-span-1 ${plan.recoveryMode ? 'border-amber-500/45 bg-amber-500/5' : 'hairline'}`}>
            <div className="flex items-center justify-between text-[11px] text-dim font-bold">
              <span>{isFa ? 'بدهی ریکاوری / ترمز' : 'Recovery & Brake'}</span>
              <ShieldAlert className={`w-3.5 h-3.5 ${plan.recoveryMode ? 'text-amber-500' : 'text-emerald-500'}`} />
            </div>
            <div className={`num text-xl font-black mt-1 ${plan.recoveryMode ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {plan.recoveryMode ? fmtUsd(plan.recoveryDebtUsd) : isFa ? 'سالم ($0)' : 'Healthy ($0)'}
            </div>
            <div className="text-[11px] text-sub mt-1">
              {plan.recoveryMode
                ? isFa
                  ? `کاهش ۳۵٪ ریسک • ضرر متوالی: ${plan.consecutiveLosses}/${cfg.consecutiveLossesCooldown}`
                  : `-35% risk • Streak: ${plan.consecutiveLosses}/${cfg.consecutiveLossesCooldown}`
                : isFa
                  ? `قفل سود اصلی: ${cfg.weeklyProfitSkimPct ?? 15}% بالای HWM`
                  : `Skim to Main: ${cfg.weeklyProfitSkimPct ?? 15}% > HWM`}
            </div>
          </div>
        </div>

        {/* 5 Live Institutional Protection Rules Banner */}
        <div className="panel rounded-2xl p-3 border hairline flex flex-wrap items-center gap-2 text-[11px]">
          <span className="font-black text-main inline-flex items-center gap-1.5 pe-1">
            <Sparkles className="w-3.5 h-3.5 text-[var(--gold)]" />
            {isFa ? '۵ قانون طلایی خزانه سود مرکب:' : '5 Core Compound Vault Laws:'}
          </span>
          <span className={`px-2.5 py-1 rounded-xl font-bold border inline-flex items-center gap-1 ${cfg.regimeFilterEnabled !== false ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' : 'surface-soft hairline text-dim'}`}>
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            {isFa ? 'سپر رژیم نزولی (توقف آلفا و نصف‌کردن حجم)' : 'Bearish Regime Shield'}
          </span>
          <span className={`px-2.5 py-1 rounded-xl font-bold border inline-flex items-center gap-1 ${cfg.profitRatchetEnabled !== false ? 'bg-amber-500/12 border-amber-500/30 text-amber-700 dark:text-amber-300' : 'surface-soft hairline text-dim'}`}>
            <Lock className="w-3.5 h-3.5 shrink-0" />
            {isFa ? `قفل سود روزانه (${plan.dailyProfitFloorPct ? `کف فعال +${plan.dailyProfitFloorPct}%` : 'روز سبز منفی نمی‌شود'})` : 'Daily Profit Ratchet'}
          </span>
          <span className="px-2.5 py-1 rounded-xl font-bold bg-sky-500/12 border border-sky-500/30 text-sky-700 dark:text-sky-300 inline-flex items-center gap-1">
            <Pause className="w-3.5 h-3.5 shrink-0" />
            {isFa ? `ترمز ضد-تیلت (${cfg.consecutiveLossesCooldown} ضرر ← ${cfg.cooldownMinutesAfterLossStreak ?? 120}دقیقه + ۵۰٪ حجم)` : 'Anti-Tilt Cooldown'}
          </span>
          <span className="px-2.5 py-1 rounded-xl font-bold bg-violet-500/12 border border-violet-500/30 text-violet-700 dark:text-violet-300 inline-flex items-center gap-1">
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            {isFa ? `گیت امید ریاضی مثبت (EV ≥ +${cfg.minNetExpectancyPct ?? 1.2}% · R:R ≥ ${cfg.minRiskReward}x)` : `Net EV ≥ +${cfg.minNetExpectancyPct ?? 1.2}%`}
          </span>
          <span className="px-2.5 py-1 rounded-xl font-bold bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
            <Gem className="w-3.5 h-3.5 shrink-0" />
            {isFa ? `انتقال ${cfg.weeklyProfitSkimPct ?? 15}% سود جدید به کیف‌پول اصلی` : `Auto-Skim ${cfg.weeklyProfitSkimPct ?? 15}% → Main`}
          </span>
        </div>
      </section>

      {/* ==================== 2B. LIVE OPEN COMPOUND POSITIONS STRIP ==================== */}
      {openCompoundPositions.length > 0 && (
        <section className="rounded-3xl p-4 bg-gradient-to-br from-amber-500/14 via-amber-500/6 to-emerald-500/8 border-2 border-amber-500/50 space-y-3 shadow-[0_10px_28px_rgba(245,158,11,0.12)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-amber-500" />
              <h3 className="text-xs sm:text-sm font-black text-main">
                {isFa
                  ? `پوزیشن‌های باز پلن سود مرکب (${openCompoundPositions.length})`
                  : `Live Open Compound Positions (${openCompoundPositions.length})`}
              </h3>
            </div>
            <span className="text-[10.5px] text-sub font-bold">
              {isFa ? 'محافظ ۹۰ ثانیه‌ای ضد-شدو • تریلینگ فقط پس از TP1' : '90s Entry Wick-Guard • Post-TP1 Trailing'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {openCompoundPositions.map((pos) => {
              const pnlPct =
                pos.initialAmountUsd > 0
                  ? ((pos.unrealizedPnlUsd + pos.realizedPnlUsd) / pos.initialAmountUsd) * 100
                  : 0;
              return (
                <div
                  key={pos.id}
                  className="panel rounded-2xl p-3.5 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-black text-sm text-main">{pos.tokenSymbol}</span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[9.5px] font-black uppercase">
                        {pos.chain}
                      </span>
                      <span className="num text-[11px] font-bold text-sub">• {fmtUsd(pos.remainingAmountUsd)}</span>
                    </div>
                    <div className="num text-[10.5px] text-dim mt-0.5">
                      SL -{pos.slValue}% • TP1 +{pos.tp1Target}% •{' '}
                      <span
                        dir="ltr"
                        className={`font-black ${pos.unrealizedPnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}
                      >
                        {pos.unrealizedPnlUsd >= 0 ? '+' : '-'}${Math.abs(pos.unrealizedPnlUsd).toFixed(2)} (
                        {pnlPct >= 0 ? '+' : ''}
                        {pnlPct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="num text-[10px] text-dim mt-0.5 inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{fmtFullDateTime(pos.openedAt, !isFa)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {onOpenChart && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenChart({
                            chain: pos.chain,
                            pairAddress: pos.pairAddress,
                            tokenAddress: pos.tokenAddress,
                            symbol: pos.tokenSymbol,
                            name: pos.tokenName,
                            priceUsd: pos.currentPriceUsd,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-600 hover:text-white border border-indigo-500/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-black inline-flex items-center gap-1 transition cursor-pointer"
                      >
                        <LineChart className="w-3.5 h-3.5" />
                        {isFa ? 'چارت AI' : 'AI Chart'}
                      </button>
                    )}
                    {onClosePosition && (
                      <>
                        <button
                          type="button"
                          onClick={() => onClosePosition(pos.id, 50)}
                          className="px-2.5 py-1.5 rounded-xl bg-amber-500/16 hover:bg-amber-500 hover:text-slate-950 border border-amber-500/45 text-amber-800 dark:text-amber-300 text-[11px] font-black transition cursor-pointer"
                        >
                          {isFa ? '۵۰٪' : '50%'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onClosePosition(pos.id, 100)}
                          className="px-2.5 py-1.5 rounded-xl bg-rose-600/18 hover:bg-rose-600 hover:text-white border border-rose-500/50 text-rose-700 dark:text-rose-200 text-[11px] font-black inline-flex items-center gap-1 transition cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          {isFa ? 'بستن' : 'Close'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================== 3. SUB-NAVIGATION TABS ==================== */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            { id: 'scanner', icon: Activity, fa: 'اسکنر زنده استراتژی', en: 'Strategy Live Scanner' },
            { id: 'ai', icon: Brain, fa: 'دستیار AI سود مرکب', en: 'Compound AI Strategist' },
            { id: 'calculator', icon: Calculator, fa: 'جدول سود مرکب', en: 'Compound Math' },
            { id: 'strategy', icon: Sliders, fa: 'قوانین استراتژی و ریسک', en: 'Strategy & Risk' },
            { id: 'backtest', icon: BarChart3, fa: 'بک‌تست ۳۰/۹۰ روزه', en: '30D/90D Backtest' },
            { id: 'ledger', icon: History, fa: 'دفتر کل و لاگ AI', en: 'Ledger & AI Log' },
          ] as Array<{ id: SubTab; icon: typeof Activity; fa: string; en: string }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-extrabold whitespace-nowrap border transition cursor-pointer ${
                active
                  ? tab.id === 'ai'
                    ? 'bg-violet-600 text-white border-violet-500 shadow-sm'
                    : 'bg-blue-600 text-white border-blue-500 shadow-sm'
                  : 'panel text-sub border-[var(--line)] hover:text-main'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {isFa ? tab.fa : tab.en}
            </button>
          );
        })}
      </div>

      {/* ==================== TAB AI: DEDICATED COMPOUND PROFIT AI STRATEGIST ==================== */}
      {subTab === 'ai' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Live AI Diagnostics & 1-Click Optimizer */}
          <div className="lg:col-span-5 space-y-3">
            <div className="panel rounded-3xl p-5 border border-violet-500/35 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-violet-600/18 border border-violet-500/40 text-violet-500 grid place-items-center shrink-0">
                    <Brain className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-main">
                      {isFa ? 'هوش مصنوعی اختصاصی سود مرکب' : 'Dedicated Compound AI Strategist'}
                    </h2>
                    <p className="text-[11px] text-dim">
                      {isFa ? 'پایش زنده SL، نوسان میم‌کوین، ریکاوری و اجماع' : 'Live SL, volatility, recovery & consensus audit'}
                    </p>
                  </div>
                </div>
                {aiAdvisor && (
                  <div className="text-center px-3 py-1.5 rounded-2xl bg-violet-500/15 border border-violet-500/35">
                    <div className="text-[9.5px] font-bold text-sub">{isFa ? 'سلامت' : 'Health'}</div>
                    <div className="num text-base font-black text-violet-600 dark:text-violet-300">
                      {aiAdvisor.healthScore}/100
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {(aiAdvisor?.diagnostics || []).map((diag, i) => (
                  <div
                    key={i}
                    className={`rounded-2xl p-3 border text-xs ${
                      diag.severity === 'critical'
                        ? 'bg-rose-500/10 border-rose-500/35'
                        : diag.severity === 'warn'
                          ? 'bg-amber-500/10 border-amber-500/35'
                          : 'bg-emerald-500/10 border-emerald-500/30'
                    }`}
                  >
                    <div className="font-black text-main inline-flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          diag.severity === 'critical'
                            ? 'bg-rose-500'
                            : diag.severity === 'warn'
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                        }`}
                      />
                      <span>{isFa ? diag.titleFa : diag.titleEn}</span>
                    </div>
                    <p className="text-[11px] text-sub mt-1 leading-relaxed">
                      {isFa ? diag.detailFa : diag.detailEn}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {aiAdvisor?.recommendedPatch && (
                  <button
                    type="button"
                    disabled={aiChatBusy}
                    onClick={() => void askCompoundAi({ autoApplyRecommended: true })}
                    className="flex-1 py-2.5 px-3.5 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
                  >
                    {aiChatBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {isFa ? aiAdvisor.recommendedLabelFa || 'اعمال بهینه‌سازی AI' : aiAdvisor.recommendedLabelEn || 'Apply AI Fix'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={aiChatBusy}
                  onClick={() => void askCompoundAi({ message: isFa ? 'گزارش کامل وضعیت و سلامت پلن سود مرکب من رو بده' : 'Audit my Compound Plan health' })}
                  className="py-2.5 px-3.5 rounded-2xl surface-soft border border-[var(--line-strong)] hover:border-violet-500/45 text-xs font-extrabold text-main inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${aiChatBusy ? 'animate-spin' : ''}`} />
                  {isFa ? 'بروزرسانی تحلیل' : 'Refresh Audit'}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Interactive Compound AI Strategist Chat */}
          <div className="lg:col-span-7 panel rounded-3xl p-5 border hairline flex flex-col justify-between gap-4 min-h-[420px]">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b hairline">
                <span className="text-xs font-black text-main flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-violet-500" />
                  {isFa ? 'مشاور تخصصی AI پلن سود مرکب' : 'Interactive Compound Plan AI Advisor'}
                </span>
                <span className="text-[10.5px] text-dim">
                  {isFa ? 'آگاه از کل معاملات، SL/TP و سیگنال‌های ۳ لایه استراتژی' : 'Live-aware of trades, SL/TP & 3-Layer Strategy signals'}
                </span>
              </div>

              {/* Quick 1-Tap Expert Prompts */}
              <div className="flex flex-wrap gap-1.5">
                {[
                  { fa: 'چرا زود استاپ می‌خورد و چطور درستش کنیم؟', en: 'Why did SL trigger early & how to fix it?' },
                  { fa: 'بهترین فرصت زنده استراتژی الان کدومه؟', en: 'What is the best live 3-layer strategy signal right now?' },
                  { fa: 'وضعیت کل پلن سود مرکب و ریکاوری ۲۰/۸۰ رو تحلیل کن', en: 'Audit full Compound Plan & 20/80 recovery status' },
                ].map((q) => (
                  <button
                    key={q.en}
                    type="button"
                    disabled={aiChatBusy}
                    onClick={() => void askCompoundAi({ message: isFa ? q.fa : q.en })}
                    className="px-3 py-1.5 rounded-xl surface-soft hover:bg-violet-500/12 border border-[var(--line)] hover:border-violet-500/40 text-[11px] font-bold text-main transition cursor-pointer"
                  >
                    {isFa ? q.fa : q.en}
                  </button>
                ))}
              </div>

              {/* Chat Thread */}
              <div className="space-y-3 max-h-[340px] overflow-y-auto pe-1">
                {aiHistory.length === 0 && aiAdvisor?.reply && (
                  <div className="rounded-2xl surface-soft p-3.5 border hairline text-xs leading-relaxed">
                    <RenderAiMarkdown text={aiAdvisor.reply} />
                  </div>
                )}
                {aiHistory.map((m, idx) => (
                  <div
                    key={idx}
                    className={`rounded-2xl p-3.5 text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-blue-600 text-white font-bold ms-8'
                        : 'surface-soft border hairline me-4'
                    }`}
                  >
                    {m.role === 'user' ? m.text : <RenderAiMarkdown text={m.text} />}
                  </div>
                ))}
                {aiChatBusy && (
                  <div className="rounded-2xl surface-soft p-3 border hairline text-xs text-sub inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-500" />
                    {isFa ? 'هوش مصنوعی در حال بررسی داده‌های زنده پلن سود مرکب...' : 'Analyzing live Compound Plan telemetry...'}
                  </div>
                )}
              </div>
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!aiChatInput.trim() || aiChatBusy) return;
                const txt = aiChatInput.trim();
                setAiChatInput('');
                void askCompoundAi({ message: txt });
              }}
              className="flex items-center gap-2 pt-2 border-t hairline"
            >
              <input
                type="text"
                value={aiChatInput}
                onChange={(e) => setAiChatInput(e.target.value)}
                placeholder={
                  isFa
                    ? 'هر سوالی درباره پلن سود مرکب، SL/TP، ریکاوری یا سیگنال‌ها داری بپرس...'
                    : 'Ask anything about Compound Plan SL/TP, recovery, or live signals...'
                }
                className="field flex-1 !py-2.5 text-xs"
              />
              <button
                type="submit"
                disabled={aiChatBusy || !aiChatInput.trim()}
                className="h-10 px-4 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-45 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                {isFa ? 'ارسال' : 'Send'}
              </button>
            </form>
          </div>
        </section>
      )}

      {/* ==================== TAB 1: 3-ENGINE LIVE SCANNER ==================== */}
      {subTab === 'scanner' && (
        <section className="space-y-3">
          <div className="panel rounded-2xl p-4 border hairline flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs text-sub">
              <span>
                {isFa ? 'کل بررسی‌شده:' : 'Discovered:'} <strong className="num text-main">{plan.tokensDiscoveredTotal}</strong>
              </span>
              <span>
                {isFa ? 'قبولی امنیت:' : 'Passed Security:'}{' '}
                <strong className="num text-emerald-600 dark:text-emerald-400">{plan.passedSecurityTotal}</strong>
              </span>
              <span>
                {isFa ? `سیگنال امتیاز +${cfg.minConsensusScore}:` : `Qualified Signals (≥${cfg.minConsensusScore}):`}{' '}
                <strong className="num text-[var(--gold)]">{plan.qualifiedSignalsTotal}</strong>
              </span>
              <span>
                {isFa ? 'اجراشده:' : 'Executed:'} <strong className="num text-main">{plan.executedTradesTotal}</strong>
              </span>
            </div>
            <div className="text-[11px] text-dim num">
              {plan.lastScanAt
                ? `${isFa ? 'آخرین اسکن:' : 'Last scan:'} ${fmtFullDateTime(plan.lastScanAt, !isFa)}`
                : isFa
                  ? 'برای دریافت امتیاز زنده ۳ لایه تحلیلی روی «اسکن ۳ لایه استراتژی» کلیک کنید.'
                  : 'Click Strategy Scan to audit live DEX opportunities.'}
            </div>
          </div>

          {plan.lastSignals.length === 0 ? (
            <div className="panel rounded-3xl p-8 border hairline text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl surface-soft mx-auto grid place-items-center text-[var(--gold)]">
                <Bot className="w-6 h-6" />
              </div>
              <div className="font-black text-main text-base">
                {isFa ? 'آماده اسکن زنده بازار با ۳ لایه تحلیلی AI' : 'Ready for Live 3-Layer Opportunity Audit'}
              </div>
              <p className="text-xs text-sub max-w-lg mx-auto leading-relaxed">
                {isFa
                  ? 'لایه تکنیکال + حجم (۴۵ امتیاز)، لایه آن‌چین پول هوشمند + نقدینگی (۳۵ امتیاز) و لایه امنیت ضدراگ با وتوی قطعی (۲۰ امتیاز) هر توکن زنده دکس‌اسکنر را مستقل داوری می‌کنند. اگر فرصت باکیفیتی نباشد، استراتژی صفر معامله باز می‌کند!'
                  : 'Technical+Flow (45), On-chain Smart Money+Liquidity (35), and Security+Hard Veto (20) independently score every live DEX pair. Zero trades are opened on weak days.'}
              </p>
              <button
                type="button"
                disabled={scanning}
                onClick={() => handleScan(false)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-sm"
              >
                <Play className="w-3.5 h-3.5" />
                {scanning ? (isFa ? 'در حال اسکن زنده...' : 'Scanning...') : isFa ? 'شروع اسکن زنده استراتژی' : 'Run Live Strategy Scan'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {plan.lastSignals.map((sig: CompoundEngineScore) => {
                const isApproved = sig.verdict === 'approved';
                const isVetoed = sig.securityVote.status === 'veto';
                return (
                  <div
                    key={`${sig.chain}:${sig.tokenAddress}`}
                    className={`panel rounded-2xl p-4 border space-y-3 ${
                      isApproved
                        ? 'border-emerald-500/45 bg-emerald-500/5'
                        : isVetoed
                          ? 'border-rose-500/30'
                          : 'hairline'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {sig.imageUrl ? (
                          <img src={sig.imageUrl} alt={sig.symbol} className="w-9 h-9 rounded-xl object-cover shrink-0 border hairline" />
                        ) : (
                          <div className="w-9 h-9 rounded-xl surface-soft grid place-items-center font-black text-xs text-main shrink-0">
                            {sig.symbol.slice(0, 3)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-sm text-main truncate">{sig.symbol}</span>
                            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded surface-soft text-dim">
                              {sig.chain}
                            </span>
                            <span
                              className={`text-[10px] font-black px-1.5 py-0.5 rounded inline-flex items-center gap-1 ${
                                sig.strategyTier === 'core_compound'
                                  ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
                                  : 'bg-violet-500/15 text-violet-600 dark:text-violet-300'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  sig.strategyTier === 'core_compound' ? 'bg-sky-500' : 'bg-violet-500'
                                }`}
                              />
                              {sig.strategyTier === 'core_compound'
                                ? isFa
                                  ? 'لایه Core ۲۰٪'
                                  : 'Core 20%'
                                : isFa
                                  ? 'لایه Alpha ۱۰٪'
                                  : 'Alpha 10%'}
                            </span>
                            {typeof sig.netExpectancyPct === 'number' && (
                              <span
                                className={`num text-[10px] font-black px-1.5 py-0.5 rounded ${
                                  sig.netExpectancyPct >= (cfg.minNetExpectancyPct ?? 1.2)
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-rose-500/12 text-rose-500'
                                }`}
                              >
                                EV {sig.netExpectancyPct >= 0 ? '+' : ''}
                                {sig.netExpectancyPct}%
                              </span>
                            )}
                          </div>
                          <div className="num text-[11px] text-sub">
                            Liq {fmtUsd(sig.liquidityUsd)} • 1h Vol {fmtUsd(sig.volume1hUsd)} • B/S {sig.buySellRatio}x
                          </div>
                        </div>
                      </div>

                      <div className="text-end shrink-0">
                        <div
                          className={`num text-lg font-black ${
                            sig.totalScore >= cfg.minConsensusScore && !isVetoed
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isVetoed
                                ? 'text-rose-500'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {sig.totalScore}
                          <span className="text-[11px] text-dim font-bold">/100</span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full ${
                            isApproved
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                              : isVetoed
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                : 'surface-soft text-sub'
                          }`}
                        >
                          {isApproved ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : isVetoed ? (
                            <ShieldAlert className="w-3 h-3" />
                          ) : null}
                          {isApproved
                            ? isFa
                              ? 'تایید اجماع ۳ لایه تحلیلی'
                              : '3-Layer Strategy Approved'
                            : isVetoed
                              ? isFa
                                ? 'وتوی قطعی امنیت'
                                : 'Security Veto'
                              : sig.verdict === 'watchlist'
                                ? isFa
                                  ? 'واچ‌لیست'
                                  : 'Watchlist'
                                : isFa
                                  ? 'رد فیلتر'
                                  : 'Filtered Out'}
                        </span>
                      </div>
                    </div>

                    {/* 5 Weighted Component Bars */}
                    <div className="grid grid-cols-5 gap-1.5 text-center">
                      {[
                        { lbl: isFa ? 'مومنتوم' : 'Mom', val: sig.momentumScore, max: 25 },
                        { lbl: isFa ? 'حجم' : 'Flow', val: sig.volumeFlowScore, max: 20 },
                        { lbl: isFa ? 'هوشمند' : 'Smart', val: sig.smartMoneyScore, max: 20 },
                        { lbl: isFa ? 'نقدینگی' : 'Liq', val: sig.liquidityScore, max: 15 },
                        { lbl: isFa ? 'امنیت' : 'Sec', val: sig.securityScore20, max: 20 },
                      ].map((m) => (
                        <div key={m.lbl} className="surface-soft rounded-xl py-1.5 px-1 border hairline">
                          <div className="text-[9px] text-dim font-bold">{m.lbl}</div>
                          <div className="num text-[11px] font-black text-main">
                            {m.val}/{m.max}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* 3 Independent AI Votes */}
                    <div className="space-y-1.5 text-[11px]">
                      <div className="flex items-start gap-2">
                        <span className={`px-1.5 py-0.5 rounded font-black text-[10px] shrink-0 ${sig.technicalVote.direction === 'buy' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'surface-soft text-sub'}`}>
                          AI-1 {sig.technicalVote.direction.toUpperCase()}
                        </span>
                        <span className="text-sub">{isFa ? sig.technicalVote.reasonFa : sig.technicalVote.reasonEn}</span>
                      </div>
                      <div className="flex items-start gap-2">
                        <span className={`px-1.5 py-0.5 rounded font-black text-[10px] shrink-0 ${sig.onchainVote.direction === 'buy' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'surface-soft text-sub'}`}>
                          AI-2 {sig.onchainVote.direction.toUpperCase()}
                        </span>
                        <span className="text-sub">{isFa ? sig.onchainVote.reasonFa : sig.onchainVote.reasonEn}</span>
                      </div>
                      <div className="flex items-start gap-2">
                        <span className={`px-1.5 py-0.5 rounded font-black text-[10px] shrink-0 ${sig.securityVote.status === 'pass' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'}`}>
                          AI-3 {sig.securityVote.status === 'pass' ? 'PASS' : 'VETO'}
                        </span>
                        <span className={isVetoed ? 'text-rose-500 font-bold' : 'text-sub'}>
                          {isFa ? sig.securityVote.reasonFa : sig.securityVote.reasonEn}
                        </span>
                      </div>
                    </div>

                    {/* Formula Sizing, AI Chart & Cost Footer */}
                    <div className="pt-2 border-t hairline flex flex-wrap items-center justify-between gap-2 text-[11px] text-sub">
                      <span className="num">
                        {isFa ? 'حجم فرمولی:' : 'Formula Size:'} <strong className="text-main">{fmtUsd(sig.recommendedPositionUsd)}</strong> •{' '}
                        R:R <strong className="text-main">{sig.riskRewardRatio}x</strong> •{' '}
                        {isFa ? 'هزینه:' : 'Cost:'} <strong>{sig.estimatedRoundTripCostPct}%</strong>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="num text-[10px] text-dim">
                          SL -{sig.recommendedSlPct}% | TP +{sig.recommendedTp1Pct}%/{sig.recommendedTp2Pct}%/{sig.recommendedTp3Pct}%
                        </span>
                        {!isVetoed && (
                          <button
                            type="button"
                            disabled={manualBuyingKey === `${sig.chain}:${sig.tokenAddress}`}
                            onClick={() => void handleManualBuySignal(sig)}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            {manualBuyingKey === `${sig.chain}:${sig.tokenAddress}` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Zap className="w-3 h-3" />
                            )}
                            {isFa
                              ? `خرید دستی ($${Math.max(2, Math.round(sig.recommendedPositionUsd))})`
                              : `Manual Buy ($${Math.max(2, Math.round(sig.recommendedPositionUsd))})`}
                          </button>
                        )}
                        {onOpenChart && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenChart({
                                chain: sig.chain,
                                pairAddress: sig.pairAddress,
                                tokenAddress: sig.tokenAddress,
                                symbol: sig.symbol,
                                name: sig.name,
                                priceUsd: sig.priceUsd,
                                liquidityUsd: sig.liquidityUsd,
                                volume24hUsd: sig.volume24hUsd,
                                change1hPct: sig.priceChange1h,
                                change5mPct: sig.priceChange5m,
                              })
                            }
                            className="px-2.5 py-1.5 rounded-xl bg-indigo-500/12 hover:bg-indigo-600 hover:text-white text-indigo-600 dark:text-indigo-300 text-[10.5px] font-black inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                          >
                            <LineChart className="w-3 h-3" />
                            {isFa ? 'چارت AI' : 'AI Chart'}
                          </button>
                        )}
                      </div>
                    </div>

                    {sig.vetoReasonFa && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 bg-rose-500/8 border border-rose-500/20 rounded-xl px-2.5 py-1.5 font-bold">
                        {isFa ? sig.vetoReasonFa : sig.vetoReasonEn}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 2: COMPOUND GROWTH CALCULATOR ==================== */}
      {subTab === 'calculator' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 panel rounded-3xl p-5 border hairline space-y-4">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-[var(--gold)]" />
              <h2 className="font-black text-main text-base">
                {isFa ? 'ماشین‌حساب تعاملی سود مرکب' : 'Interactive Compound Growth Model'}
              </h2>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex justify-between items-center text-xs font-bold mb-1.5 gap-2">
                  <span className="text-sub">{isFa ? 'سرمایه اولیه ($)' : 'Starting Capital ($)'}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="num font-black text-main">{fmtUsd(calcCapital)}</span>
                    <input
                      type="number"
                      min={10}
                      max={50000}
                      step={10}
                      aria-label={isFa ? 'مبلغ سرمایه اولیه' : 'Starting capital'}
                      value={calcCapital}
                      onChange={(e) => {
                        calcTouchedRef.current = true;
                        setCalcCapital(Math.max(10, Math.min(50000, Number(e.target.value) || 10)));
                      }}
                      className="w-20 px-2 py-0.5 rounded-lg surface-soft border border-[var(--line)] text-xs font-mono font-black text-main num text-center"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[50, 100, 250, 500, 1000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        calcTouchedRef.current = true;
                        setCalcCapital(amt);
                      }}
                      className={`num px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer transition ${
                        calcCapital === amt
                          ? 'bg-blue-600 text-white border-blue-500'
                          : 'surface-soft text-sub border-[var(--line)] hover:border-blue-500/40'
                      }`}
                    >
                      ${amt}
                    </button>
                  ))}
                </div>
                <SmoothSlider
                  min={10}
                  max={5000}
                  step={10}
                  value={Math.min(5000, calcCapital)}
                  onChange={(v) => {
                    calcTouchedRef.current = true;
                    setCalcCapital(v);
                  }}
                  accent="cobalt"
                  ariaLabel={isFa ? 'اسلایدر سرمایه اولیه' : 'Starting capital slider'}
                />
              </div>

              <div>
                <div className="flex justify-between items-center text-xs font-bold mb-1.5 gap-2">
                  <span className="text-sub">{isFa ? 'هدف سود خالص روزانه (%)' : 'Daily Net Profit Target (%)'}</span>
                  <span className="num font-black text-[var(--gold)]">+{calcDailyPct}% / {isFa ? 'روز' : 'day'}</span>
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[1, 2, 3, 5, 8, 10].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        calcTouchedRef.current = true;
                        setCalcDailyPct(pct);
                      }}
                      className={`num px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer transition ${
                        calcDailyPct === pct
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'surface-soft text-sub border-[var(--line)] hover:border-amber-500/40'
                      }`}
                    >
                      +{pct}%
                    </button>
                  ))}
                </div>
                <SmoothSlider
                  min={0.5}
                  max={10}
                  step={0.5}
                  value={calcDailyPct}
                  onChange={(v) => {
                    calcTouchedRef.current = true;
                    setCalcDailyPct(v);
                  }}
                  accent="amber"
                  ariaLabel={isFa ? 'اسلایدر هدف سود خالص روزانه' : 'Daily target slider'}
                />
              </div>

              <div className="surface-soft rounded-2xl p-3 border hairline flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-black text-main">
                    {isFa ? 'حالت واقع‌گرایانه (با احتساب روزهای بدون معامله و کارمزد)' : 'Realistic Model (Zero-Trade Days & Fees)'}
                  </div>
                  <div className="text-[10.5px] text-dim mt-0.5">
                    {calcRealisticMode
                      ? isFa
                        ? `نرخ موثر خالص: +${effectiveCalcDailyPct}%/روز (۶۲٪ هدف اسمی با فرض ۶۳٪ Win Rate)`
                        : `Effective net rate: +${effectiveCalcDailyPct}%/day (62% of nominal target)`
                      : isFa
                        ? `حالت تئوری ۱۰۰٪ ریاضی: +${calcDailyPct}% هر روز بدون استثنا`
                        : `Pure theoretical 100% math: +${calcDailyPct}% every single day`}
                  </div>
                </div>
                <IosSwitch
                  checked={calcRealisticMode}
                  onChange={setCalcRealisticMode}
                  accent="emerald"
                  size="sm"
                  ariaLabel={isFa ? 'حالت واقع‌گرایانه ماشین حساب' : 'Realistic calculator mode'}
                />
              </div>
            </div>

            <div className="surface-soft rounded-2xl p-3.5 border hairline space-y-1.5">
              <div className="text-[11px] font-extrabold text-sub">
                {isFa ? 'منحنی رشد ریاضی ۹۰ روزه' : '90-Day Mathematical Curve'}
              </div>
              <EquitySparkline points={liveCalcCurve} accent="#F59E0B" />
            </div>

            <div className="flex items-start gap-2 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <span>
                {isFa
                  ? 'شفافیت ریاضی: این جدول صرفاً فرمول سود مرکب ریاضی است و به معنی سود تضمینی روزانه نیست. در روزهای نامساعد بازار، سیستم هیچ معامله اجباری باز نمی‌کند تا اصل سرمایه حفظ شود.'
                  : 'Honest Math Disclaimer: This projection is pure compound arithmetic, NOT guaranteed returns. On poor market days the engine opens zero trades.'}
              </span>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() =>
                handlePatch(
                  { allocatedCapitalUsd: calcCapital, dailyTargetPct: calcDailyPct },
                  isFa
                    ? `سرمایه $${calcCapital} و هدف روزانه +${calcDailyPct}% روی پلن ذخیره شد.`
                    : `Applied $${calcCapital} & +${calcDailyPct}% daily target.`
                )
              }
              className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition shadow-sm"
            >
              {isFa ? 'اعمال این سرمایه و درصد هدف روی پلن فعال' : 'Apply Capital & Target to Active Plan'}
            </button>
          </div>

          <div className="lg:col-span-7 panel rounded-3xl p-5 border hairline overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-black text-main text-base">
                {isFa
                  ? `جدول رشد مرکب ${fmtUsd(calcCapital)} با نرخ موثر +${effectiveCalcDailyPct}% روزانه`
                  : `Compound Table: ${fmtUsd(calcCapital)} @ +${effectiveCalcDailyPct}%/day`}
              </h3>
              <span className="text-[11px] text-dim font-bold">
                {calcRealisticMode
                  ? isFa
                    ? 'مدل واقع‌گرایانه (۶۳٪ WR + کارمزد) • ۲۰/۸۰'
                    : 'Realistic (63% WR + Fees) • 20/80'
                  : isFa
                    ? 'تئوری محض ۱۰۰٪ • ۲۰/۸۰'
                    : 'Pure Theoretical • 20/80'}
              </span>
            </div>

            <table className="w-full text-xs">
              <thead>
                <tr className="border-b hairline text-dim text-start">
                  <th className="py-2.5 px-2 text-start font-extrabold">{isFa ? 'بازه زمانی' : 'Horizon'}</th>
                  <th className="py-2.5 px-2 text-start font-extrabold">{isFa ? 'سرمایه نهایی (تئوری)' : 'Projected Equity'}</th>
                  <th className="py-2.5 px-2 text-start font-extrabold">{isFa ? 'سود کل خالص' : 'Total Profit'}</th>
                  <th className="py-2.5 px-2 text-start font-extrabold">{isFa ? 'درصد رشد' : 'Growth %'}</th>
                </tr>
              </thead>
              <tbody className="divide-y hairline">
                {liveCalcRows.map((row) => (
                  <tr key={row.days} className="hover:bg-[var(--surface-soft)]/50 transition">
                    <td className="py-3 px-2 font-black text-main">{isFa ? row.labelFa : row.labelEn}</td>
                    <td className="py-3 px-2 num font-black text-emerald-600 dark:text-emerald-400">
                      {fmtUsd(row.projectedEquityUsd)}
                    </td>
                    <td className="py-3 px-2 num font-bold text-main">+{fmtUsd(row.totalProfitUsd)}</td>
                    <td className="py-3 px-2 num font-extrabold text-[var(--gold)]">
                      +{row.growthPct.toLocaleString()}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {projections.length > 0 && (
              <div className="mt-4 pt-3 border-t hairline flex flex-wrap items-center justify-between gap-2 text-[11px] text-sub">
                <span>
                  {isFa ? 'پیش‌بینی ۳۰ روزه پلن فعلی شما:' : 'Your current live plan 30D math:'}{' '}
                  <strong className="num text-main">
                    {fmtUsd(projections.find((p) => p.days === 30)?.projectedEquityUsd || 0)}
                  </strong>
                </span>
                <span>
                  {isFa ? 'قانون Debt-First:' : 'Debt-First Rule:'}{' '}
                  {isFa ? 'در افت سرمایه ابتدا Recovery Debt تسویه می‌شود سپس تقسیم ۲۰/۸۰ انجام می‌گردد.' : 'Profits clear Recovery Debt first, then compound 20/80.'}
                </span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ==================== TAB 3: STRATEGY, RISK & RECOVERY RULES ==================== */}
      {subTab === 'strategy' && (
        <section className="space-y-4">
          {/* 3 Calibrated One-Click Risk Presets */}
          <div className="panel rounded-3xl p-4 border hairline space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-black text-main flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-[var(--gold)]" />
                {isFa ? 'پروفیل‌های آماده و کالیبره‌شده ریسک (اعمال ۱ کلیکی)' : 'Calibrated Risk Presets (1-Click Apply)'}
              </div>
              <span className="text-[10.5px] text-dim">
                {isFa ? 'بدون اهرم • ۲۰/۸۰ محافظتی • Debt-First' : '0x Leverage • 20/80 Split • Debt-First'}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {[
                {
                  id: 'conservative',
                  faTitle: 'سپر محافظه‌کار ۷۵/۲۰/۵ (+1.5%/روز)',
                  enTitle: 'Conservative 75/20/5 (+1.5%/day)',
                  faDesc: '۷۵٪ ذخیره · ۲۰٪ Core · ۵٪ Alpha • سقف ضرر ۲.۵٪ • قفل سود ۲۰٪ به کیف‌پول اصلی • اجماع +۸۵',
                  enDesc: '75% Reserve · 20% Core · 5% Alpha • 2.5% daily cap • 20% profit skim • ≥85 score',
                  patch: {
                    dailyTargetPct: 1.5,
                    riskPerTradePct: 0.75,
                    dailyLossLimitPct: 2.5,
                    weeklyDrawdownLimitPct: 6,
                    minConsensusScore: 85,
                    maxTradesPerDay: 3,
                    maxOpenPositions: 1,
                    slPct: 8,
                    tp1Pct: 12,
                    tp2Pct: 24,
                    tp3Pct: 45,
                    coreCapitalRatioPct: 20,
                    alphaCapitalRatioPct: 5,
                    activeCapitalRatioPct: 25,
                    reserveRatioPct: 75,
                    weeklyProfitSkimPct: 20,
                    regimeFilterEnabled: true,
                    profitRatchetEnabled: true,
                  },
                },
                {
                  id: 'balanced',
                  faTitle: 'استاندارد ۷۰/۲۰/۱۰ دلارینو (+2.5%/روز)',
                  enTitle: 'Institutional 70/20/10 (+2.5%/day)',
                  faDesc: '۷۰٪ ذخیره · ۲۰٪ Core · ۱۰٪ Alpha • قفل سود روزانه + سپر رژیم نزولی • قفل سود ۱۵٪ • ریسک ۱٪',
                  enDesc: '70% Reserve · 20% Core · 10% Alpha • Profit Ratchet + Bearish Shield • 15% skim • 1% risk',
                  patch: {
                    dailyTargetPct: 2.5,
                    riskPerTradePct: 1.0,
                    dailyLossLimitPct: 3.0,
                    weeklyDrawdownLimitPct: 7.5,
                    minConsensusScore: 82,
                    maxTradesPerDay: 4,
                    maxOpenPositions: 2,
                    slPct: 9,
                    tp1Pct: 14,
                    tp2Pct: 28,
                    tp3Pct: 55,
                    coreCapitalRatioPct: 20,
                    alphaCapitalRatioPct: 10,
                    activeCapitalRatioPct: 30,
                    reserveRatioPct: 70,
                    weeklyProfitSkimPct: 15,
                    regimeFilterEnabled: true,
                    profitRatchetEnabled: true,
                  },
                },
                {
                  id: 'dynamic',
                  faTitle: 'رشد پویا ۶۰/۲۵/۱۵ (+4%/روز)',
                  enTitle: 'Growth 60/25/15 (+4%/day)',
                  faDesc: '۶۰٪ ذخیره · ۲۵٪ Core · ۱۵٪ Alpha • ریسک ۱.۵٪ • سقف ضرر ۴.۵٪ • قفل سود ۱۰٪ • حداکثر ۳ پوزیشن',
                  enDesc: '60% Reserve · 25% Core · 15% Alpha • 1.5% risk • 4.5% daily cap • 10% skim',
                  patch: {
                    dailyTargetPct: 4,
                    riskPerTradePct: 1.5,
                    dailyLossLimitPct: 4.5,
                    weeklyDrawdownLimitPct: 10,
                    minConsensusScore: 79,
                    maxTradesPerDay: 6,
                    maxOpenPositions: 3,
                    slPct: 10,
                    tp1Pct: 16,
                    tp2Pct: 32,
                    tp3Pct: 65,
                    coreCapitalRatioPct: 25,
                    alphaCapitalRatioPct: 15,
                    activeCapitalRatioPct: 40,
                    reserveRatioPct: 60,
                    weeklyProfitSkimPct: 10,
                    regimeFilterEnabled: true,
                    profitRatchetEnabled: true,
                  },
                },
              ].map((preset) => {
                const isSelected =
                  draft.dailyTargetPct === preset.patch.dailyTargetPct &&
                  draft.riskPerTradePct === preset.patch.riskPerTradePct &&
                  draft.slPct === preset.patch.slPct;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      const next = { ...draft, ...preset.patch };
                      setDraft(next);
                      void handlePatch(
                        { ...preset.patch, resetLocks: true },
                        isFa ? `پروفیل ${preset.faTitle} روی پلن اعمال شد.` : `Applied ${preset.enTitle} preset.`
                      );
                    }}
                    className={`text-start rounded-2xl p-3 border transition cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600/12 border-blue-500/50 shadow-sm'
                        : 'surface-soft border-[var(--line)] hover:border-blue-500/35'
                    }`}
                  >
                    <div className="text-xs font-black text-main">{isFa ? preset.faTitle : preset.enTitle}</div>
                    <div className="text-[10.5px] text-sub mt-1 leading-relaxed">
                      {isFa ? preset.faDesc : preset.enDesc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Capital, Style & Daily Target */}
            <div className="panel rounded-3xl p-5 border hairline space-y-4">
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-[var(--brand)]" />
                <h3 className="font-black text-main text-sm">
                  {isFa ? 'تنظیمات پایه، شبکه و سرمایه ۲۰/۸۰' : 'Core Engine, Chain & 20/80 Capital Split'}
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <span className="text-sub font-bold block">{isFa ? 'شبکه هدف' : 'Target Chain'}</span>
                  <CustomSelect
                    fullWidth
                    size="sm"
                    value={draft.chain}
                    onChange={(next) => setDraft({ ...draft, chain: next as ChainId | 'all' })}
                    ariaLabel={isFa ? 'شبکه هدف' : 'Target Chain'}
                    options={[
                      { value: 'solana', label: isFa ? 'Solana (پیش‌فرض)' : 'Solana (Default)' },
                      { value: 'base', label: 'Base' },
                      { value: 'bsc', label: 'BNB Chain' },
                      { value: 'ethereum', label: 'Ethereum' },
                      { value: 'arbitrum', label: 'Arbitrum' },
                      { value: 'all', label: isFa ? 'همه شبکه‌ها' : 'All Chains' },
                    ]}
                  />
                </div>

                <div className="space-y-1">
                  <span className="text-sub font-bold block">{isFa ? 'سبک استراتژی' : 'Strategy Style'}</span>
                  <CustomSelect
                    fullWidth
                    size="sm"
                    value={draft.strategyStyle}
                    onChange={(next) =>
                      setDraft({ ...draft, strategyStyle: next as CompoundPlanConfig['strategyStyle'] })
                    }
                    ariaLabel={isFa ? 'سبک استراتژی' : 'Strategy Style'}
                    options={[
                      { value: 'hybrid', label: isFa ? 'ترکیبی (Early + Breakout)' : 'Hybrid (Early + Breakout)' },
                      { value: 'early_momentum', label: isFa ? 'اوایل مومنتوم' : 'Early Momentum' },
                      { value: 'breakout', label: isFa ? 'بریک‌اوت تاییدشده' : 'Momentum Breakout' },
                    ]}
                  />
                </div>

                <label className="space-y-1">
                  <span className="text-sub font-bold">{isFa ? 'سرمایه تخصیصی ($)' : 'Allocated Capital ($)'}</span>
                  <input
                    type="number"
                    min={10}
                    max={50000}
                    value={draft.allocatedCapitalUsd}
                    onChange={(e) => setDraft({ ...draft, allocatedCapitalUsd: Number(e.target.value) || 50 })}
                    className="w-full num px-3 py-2 rounded-xl surface-soft border hairline text-main font-bold"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-sub font-bold">{isFa ? 'سهم سرمایه فعال (%)' : 'Active Capital Ratio (%)'}</span>
                  <input
                    type="number"
                    min={10}
                    max={50}
                    value={draft.activeCapitalRatioPct}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        activeCapitalRatioPct: Number(e.target.value) || 20,
                        reserveRatioPct: 100 - (Number(e.target.value) || 20),
                      })
                    }
                    className="w-full num px-3 py-2 rounded-xl surface-soft border hairline text-main font-bold"
                  />
                </label>
              </div>

              <div className="space-y-3 pt-2 border-t hairline text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-main font-bold">
                    {isFa ? 'توقف خودکار پس از رسیدن به هدف سود روزانه' : 'Auto-Shutoff when Daily Profit Target Hit'}
                  </span>
                  <IosSwitch
                    checked={draft.stopAfterDailyTarget}
                    onChange={(next) => setDraft({ ...draft, stopAfterDailyTarget: next })}
                    accent="emerald"
                    size="sm"
                    ariaLabel="Auto-Shutoff on Daily Target"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-main font-bold">
                    {isFa ? 'کالیبراسیون نوسانی TP/SL (Adaptive Volatility)' : 'Adaptive Volatility TP/SL'}
                  </span>
                  <IosSwitch
                    checked={draft.adaptiveVolatilityTpSl}
                    onChange={(next) => setDraft({ ...draft, adaptiveVolatilityTpSl: next })}
                    accent="blue"
                    size="sm"
                    ariaLabel="Adaptive Volatility TP/SL"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-main font-bold">
                    {isFa ? 'گیت سود خالص پس از کارمزد و اسلیپیج' : 'Net-of-Fee Profit Gate'}
                  </span>
                  <IosSwitch
                    checked={draft.netFeeProfitGateEnabled}
                    onChange={(next) => setDraft({ ...draft, netFeeProfitGateEnabled: next })}
                    accent="amber"
                    size="sm"
                    ariaLabel="Net-of-Fee Profit Gate"
                  />
                </div>
              </div>
            </div>

            {/* Risk Manager, Consensus & Staged Exits */}
            <div className="panel rounded-3xl p-5 border hairline space-y-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-emerald-500" />
                <h3 className="font-black text-main text-sm">
                  {isFa ? 'محدودیت ریسک، اجماع ۳ لایه تحلیلی و خروج پلکانی' : 'Risk Limits, 3-Layer Consensus & Staged Exits'}
                </h3>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                {[
                  { k: 'riskPerTradePct', fa: 'ریسک معامله (%)', en: 'Risk/Trade %', step: 0.05 },
                  { k: 'dailyLossLimitPct', fa: 'سقف ضرر روزانه (%)', en: 'Daily Loss %', step: 0.25 },
                  { k: 'weeklyDrawdownLimitPct', fa: 'سقف افت هفتگی (%)', en: 'Weekly DD %', step: 0.5 },
                  { k: 'minConsensusScore', fa: 'حداقل امتیاز (/100)', en: 'Min Score /100', step: 1 },
                  { k: 'minSecurityScore', fa: 'حداقل امنیت (/20)', en: 'Min Sec /20', step: 1 },
                  { k: 'maxTradesPerDay', fa: 'سقف معامله روزانه', en: 'Max Trades/Day', step: 1 },
                  { k: 'slPct', fa: 'حد ضرر SL (%)', en: 'Stop Loss %', step: 0.5 },
                  { k: 'tp1Pct', fa: 'تارگت TP1 (%)', en: 'TP1 %', step: 0.5 },
                  { k: 'tp2Pct', fa: 'تارگت TP2 (%)', en: 'TP2 %', step: 1 },
                  { k: 'tp3Pct', fa: 'تارگت TP3 (%)', en: 'TP3 %', step: 1 },
                  { k: 'minLiquidityUsd', fa: 'حداقل نقدینگی ($)', en: 'Min Liq ($)', step: 5000 },
                  { k: 'maxSlippagePct', fa: 'سقف اسلیپیج (%)', en: 'Max Slip %', step: 0.1 },
                ].map((f) => (
                  <label key={f.k} className="space-y-1">
                    <span className="text-[11px] text-sub font-bold block truncate">{isFa ? f.fa : f.en}</span>
                    <input
                      type="number"
                      step={f.step}
                      value={Number(draft[f.k as keyof CompoundPlanConfig])}
                      onChange={(e) =>
                        setDraft({ ...draft, [f.k]: Number(e.target.value) } as CompoundPlanConfig)
                      }
                      className="w-full num px-2.5 py-1.5 rounded-xl surface-soft border hairline text-main font-black"
                    />
                  </label>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t hairline">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleResetCycle}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl surface-soft border hairline text-xs font-bold text-sub hover:text-main"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {isFa ? 'ریست چرخه حسابداری' : 'Reset Cycle'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    handlePatch(
                      draft,
                        isFa ? 'تمام قوانین استراتژی و ریسک پلن سود مرکب ذخیره شد.' : 'Strategy & risk rules saved.'
                    )
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-emerald-500 text-white text-xs font-black shadow-sm hover:bg-emerald-600"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {isFa ? 'ذخیره تنظیمات استراتژی' : 'Save Strategy Rules'}
                </button>
              </div>
            </div>
          </div>

          {/* Immutable Safety Laws Banner */}
          <div className="panel rounded-2xl p-4 border border-emerald-500/30 bg-emerald-500/5">
            <div className="text-xs font-black text-emerald-700 dark:text-emerald-300 mb-2 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              {isFa ? '۵ قانون ایمنی شکست‌ناپذیر (حتی با AI Autopilot قابل لغو نیستند)' : '5 Immutable Safety Laws (Never Overridden)'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[11px] text-sub">
              <div>1. {isFa ? 'وتوی قطعی امنیت ضدراگ و هانی‌پات' : 'Hard Anti-Rug Security Veto'}</div>
              <div>2. {isFa ? 'صفر اهرم (0x Leverage) و بدون مارتینگل' : 'Zero Leverage & Zero Martingale'}</div>
              <div>3. {isFa ? 'مدارشکن خودکار ضرر روزانه و هفتگی' : 'Hard Daily & Weekly Loss Breakers'}</div>
              <div>4. {isFa ? 'بدون معامله اجباری در روزهای بد' : 'Zero Forced Quota on Weak Days'}</div>
              <div>5. {isFa ? 'حفظ پایش پوزیشن باز در حالت توقف' : 'Open-Position Monitoring Always Live'}</div>
            </div>
          </div>
        </section>
      )}

      {/* ==================== TAB 4: 30D / 90D MULTI-REGIME BACKTESTER ==================== */}
      {subTab === 'backtest' && (
        <section className="space-y-4">
          <div className="panel rounded-3xl p-5 border hairline space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-black text-main text-base">
                  {isFa ? 'بک‌تست چندرژیمی ۳۰ و ۹۰ روزه (با کارمزد و اسلیپیج واقعی)' : '30D & 90D Multi-Regime Strategy Backtester'}
                </h2>
                <p className="text-xs text-sub mt-0.5">
                  {isFa
                    ? 'ارزیابی استراتژی فعلی روی روزهای صعودی، رنج، نزولی و پرنوسان همراه با روزهای بدون معامله و گیت‌های قبولی کمی.'
                    : 'Evaluates your active config across Bullish, Sideways, Bearish, and High-Vol cycles including zero-trade days and fees.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {([30, 90] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    disabled={backtesting}
                    onClick={() => handleRunBacktest(d)}
                    className={`px-4 py-2 rounded-xl text-xs font-black border transition ${
                      backtestDays === d
                        ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                        : 'surface-soft text-sub border-[var(--line)]'
                    }`}
                  >
                    {isFa ? `بک‌تست ${d} روزه` : `${d}D Backtest`}
                  </button>
                ))}
              </div>
            </div>

            {backtesting || !backtest ? (
              <div className="py-10 text-center text-xs text-dim animate-pulse">
                {isFa ? 'در حال شبیه‌سازی چندرژیمی...' : 'Running multi-regime simulation...'}
              </div>
            ) : (
              <>
                {/* 4 Quantitative Acceptance Gates */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {[
                    {
                      ok: backtest.gates.profitFactorOk,
                      label: isFa ? 'Profit Factor > 1.3' : 'Profit Factor > 1.3',
                      val: `${backtest.profitFactor}x`,
                    },
                    {
                      ok: backtest.gates.maxDrawdownOk,
                      label: isFa ? 'Max Drawdown < 10%' : 'Max DD < 10%',
                      val: `-${backtest.maxDrawdownPct}%`,
                    },
                    {
                      ok: backtest.gates.expectancyPositive,
                      label: isFa ? 'امید ریاضی مثبت' : 'Positive Expectancy',
                      val: `${backtest.expectancyUsd >= 0 ? '+' : ''}${fmtUsd(backtest.expectancyUsd)}/tr`,
                    },
                    {
                      ok: backtest.gates.enoughSampleTrades,
                      label: isFa ? 'حجم نمونه آماری' : 'Sample Trades',
                      val: `${backtest.totalTrades} ${isFa ? 'معامله' : 'trades'}`,
                    },
                  ].map((g) => (
                    <div
                      key={g.label}
                      className={`rounded-2xl p-3 border ${
                        g.ok ? 'bg-emerald-500/8 border-emerald-500/30' : 'bg-rose-500/8 border-rose-500/30'
                      }`}
                    >
                      <div className="text-[10px] font-bold text-sub">{g.label}</div>
                      <div className="flex items-center justify-between mt-1">
                        <span className="num text-sm font-black text-main">{g.val}</span>
                        <span className={`text-[10px] font-black ${g.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                          {g.ok ? 'PASS ✓' : 'REVIEW'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Equity Curve + Summary KPIs */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  <div className="lg:col-span-8 surface-soft rounded-2xl p-4 border hairline">
                    <div className="flex items-center justify-between text-xs mb-2">
                      <span className="font-extrabold text-main">
                        {isFa ? `منحنی سرمایه ${backtest.days} روزه` : `${backtest.days}-Day Equity Curve`}
                      </span>
                      <span className={`num font-black ${backtest.netPnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                        {fmtUsd(backtest.initialEquityUsd)} → {fmtUsd(backtest.finalEquityUsd)} ({backtest.roiPct >= 0 ? '+' : ''}
                        {backtest.roiPct}%)
                      </span>
                    </div>
                    <EquitySparkline points={backtest.equityCurve} accent={backtest.netPnlUsd >= 0 ? '#10B981' : '#F43F5E'} />
                  </div>

                  <div className="lg:col-span-4 space-y-2 text-xs">
                    {[
                      { fa: 'نرخ برد (Win Rate)', en: 'Win Rate', v: `${backtest.winRatePct}%` },
                      { fa: 'روزهای تکمیل هدف روزانه', en: 'Target-Hit Days', v: `${backtest.targetHitDays} ${isFa ? 'روز' : 'd'}` },
                      { fa: 'روزهای بدون معامله (Zero-Trade)', en: 'Zero-Trade Days', v: `${backtest.zeroTradeDays} ${isFa ? 'روز' : 'd'}` },
                      { fa: 'روزهای مدارشکن ضرر', en: 'Loss-Limit Days', v: `${backtest.lossLimitDays} ${isFa ? 'روز' : 'd'}` },
                      { fa: 'کل کارمزد و اسلیپیج تخمینی', en: 'Est. Fees & Slippage', v: fmtUsd(backtest.estimatedTotalFeesUsd) },
                      { fa: 'میانگین زمان نگهداری', en: 'Avg Hold Time', v: `${backtest.avgHoldMinutes} min` },
                    ].map((row) => (
                      <div key={row.en} className="flex items-center justify-between surface-soft px-3 py-2 rounded-xl border hairline">
                        <span className="text-sub font-bold">{isFa ? row.fa : row.en}</span>
                        <span className="num font-black text-main">{row.v}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Per-Regime Breakdown */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {backtest.regimeBreakdown.map((rb) => {
                    const rm = REGIME_META[rb.regime];
                    return (
                      <div key={rb.regime} className="surface-soft rounded-2xl p-3 border hairline">
                        <div className="text-[11px] font-black text-main">{isFa ? rm.fa : rm.en}</div>
                        <div className="num text-[11px] text-sub mt-1">
                          {rb.days}d • {rb.trades} {isFa ? 'ترید' : 'tr'} • WR {rb.winRatePct}%
                        </div>
                        <div className={`num text-sm font-black mt-1 ${rb.netPnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                          {rb.netPnlUsd >= 0 ? '+' : ''}
                          {fmtUsd(rb.netPnlUsd)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* ==================== TAB 5: IMMUTABLE LEDGER & AI AUDIT LOG ==================== */}
      {subTab === 'ledger' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 panel rounded-3xl p-5 border hairline space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-main text-sm flex items-center gap-2">
                <History className="w-4 h-4 text-[var(--brand)]" />
                {isFa ? 'دفتر کل حسابداری Debt-First و رویدادها' : 'Immutable Debt-First Accounting Ledger'}
              </h3>
              <div className="flex items-center gap-2">
                <span className="num text-[11px] text-dim">{plan.ledger.length} {isFa ? 'ثبت' : 'entries'}</span>
                <button
                  type="button"
                  onClick={handleExportLedgerCsv}
                  disabled={plan.ledger.length === 0}
                  className="px-2.5 py-1.5 rounded-xl surface-soft hover:bg-blue-500/15 border hairline text-[11px] font-black text-main inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5 text-blue-500" />
                  {isFa ? 'خروجی CSV' : 'Export CSV'}
                </button>
              </div>
            </div>

            {plan.ledger.length === 0 ? (
              <div className="py-8 text-center text-xs text-dim">
                {isFa
                  ? 'هنوز رویدادی ثبت نشده است. با فعال‌سازی استراتژی و اجرای اسکن ۳ لایه تحلیلی، تمام تسویه‌ها، قفل‌های هدف و آزادسازی ذخیره اینجا ثبت می‌شوند.'
                  : 'No ledger events yet. Entries, settlements, target locks, and recovery releases appear here.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pe-1">
                {plan.ledger.map((e) => (
                  <div key={e.id} className="surface-soft rounded-2xl p-3 border hairline flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-main">{isFa ? e.titleFa : e.titleEn}</div>
                      <div className="text-[11px] text-sub mt-0.5">{isFa ? e.detailFa : e.detailEn}</div>
                    </div>
                    <div className="text-end shrink-0">
                      <div className="num text-xs font-black text-main">Eq {fmtUsd(e.equityAfterUsd)}</div>
                      <div className="num text-[10px] text-dim mt-0.5">
                        {fmtFullDateTime(e.createdAt, !isFa)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 panel rounded-3xl p-5 border hairline space-y-3">
            <h3 className="font-black text-main text-sm flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-500" />
              {isFa ? 'لاگ دخالت‌های AI (با مجوز کاربر)' : 'Authorized AI Intervention Log'}
            </h3>

            {plan.aiInterventions.length === 0 ? (
              <div className="py-8 text-center text-xs text-dim leading-relaxed">
                {isFa
                  ? 'هیچ تغییر خودکاری توسط AI ثبت نشده است. AI فقط در صورت روشن بودن کلید «دخالت خودکار AI» یا کلیک روی «اعمال با تایید من» تغییری ثبت می‌کند.'
                  : 'No AI interventions yet. AI only modifies parameters when Autopilot is explicitly enabled or approved.'}
              </div>
            ) : (
              <div className="space-y-2">
                {plan.aiInterventions.map((ai) => (
                  <div key={ai.id} className="surface-soft rounded-2xl p-3 border hairline space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-main">{isFa ? ai.headlineFa : ai.headlineEn}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                    </div>
                    <p className="text-[11px] text-sub">{isFa ? ai.rationaleFa : ai.rationaleEn}</p>
                    <div className="num text-[10px] text-violet-600 dark:text-violet-300 font-bold">
                      {ai.changes.map((c) => `${c.field}: ${String(c.from)}→${String(c.to)}`).join(' • ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
