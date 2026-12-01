import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Ban,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  History,
  Loader2,
  Play,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  UserMinus,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type { CopyRule, ExitMode, SimulationComparisonResult, SimulationConfig, SmartTrader, TpSlUnit } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import { fmtFullDateTime, fmtSignedPct, fmtSignedUsd, fmtTokenPrice, fmtUsd } from '../lib/format';
import { DualEquityChart, SparklineChart } from '../components/SparklineChart';
import { ChainLogo } from '../components/BrandLogos';
import { CoinIcon } from '../components/CoinIcon';
import { SmoothSlider } from '../components/SmoothSlider';
import type { AiAnalyzeRequest } from '../components/AiAnalyzeModal';
import { IosSwitch } from '../components/IosSwitch';

export function TraderDetailPage({
  lang,
  trader,
  isFollowed = false,
  existingRule = null,
  onBack,
  onStartCopyWithConfig,
  onFollowTraderAi,
  onUnfollowTrader,
  onAnalyzeWithAi,
  onFlagSuspicious,
}: {
  lang: Lang;
  trader: SmartTrader;
  isFollowed?: boolean;
  existingRule?: CopyRule | null;
  onBack: () => void;
  onStartCopyWithConfig: (trader: SmartTrader, simPrefill: SimulationConfig) => void;
  onFollowTraderAi?: (trader: SmartTrader) => Promise<void>;
  onUnfollowTrader?: (rule: CopyRule, trader: SmartTrader) => Promise<void>;
  onAnalyzeWithAi?: (req: AiAnalyzeRequest) => void;
  onFlagSuspicious?: (trader: SmartTrader) => Promise<void>;
}) {
  const isFa = lang === 'fa';
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [tab, setTab] = useState<'simulator' | 'holdings' | 'trades'>('simulator');
  const [aiOptimizing, setAiOptimizing] = useState(false);
  const [aiOptNote, setAiOptNote] = useState<string | null>(null);
  const [flagBusy, setFlagBusy] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  const [timeframeDays, setTimeframeDays] = useState<1 | 7 | 30>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').timeframeDays;
      return v === 1 ? 1 : v === 7 ? 7 : 30;
    } catch {
      return 30;
    }
  });
  const [allocatedBudgetUsd, setAllocatedBudgetUsd] = useState<number>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').allocatedBudgetUsd;
      return typeof v === 'number' && v >= 5 ? v : 100;
    } catch {
      return 100;
    }
  });
  const [perTradeValue, setPerTradeValue] = useState<number>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').perTradeValue;
      return typeof v === 'number' && v >= 1 ? v : 25;
    } catch {
      return 25;
    }
  });
  const [tpslUnit, setTpslUnit] = useState<TpSlUnit>(() => {
    try {
      return JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').tpslUnit === 'usd' ? 'usd' : 'percent';
    } catch {
      return 'percent';
    }
  });
  const [slValue, setSlValue] = useState<number>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').slValue;
      return typeof v === 'number' && v >= 1 ? v : 15;
    } catch {
      return 15;
    }
  });
  const [tp1Target, setTp1Target] = useState<number>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').tp1Target;
      return typeof v === 'number' && v >= 1 ? v : 20;
    } catch {
      return 20;
    }
  });
  const [tp2Target, setTp2Target] = useState<number>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').tp2Target;
      return typeof v === 'number' && v >= 1 ? v : 50;
    } catch {
      return 50;
    }
  });
  const [tp3Target, setTp3Target] = useState<number>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').tp3Target;
      return typeof v === 'number' && v >= 1 ? v : 100;
    } catch {
      return 100;
    }
  });
  const [autoBreakeven, setAutoBreakeven] = useState<boolean>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').autoBreakeven;
      return typeof v === 'boolean' ? v : true;
    } catch {
      return true;
    }
  });
  const [trailingSl, setTrailingSl] = useState<boolean>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').trailingSl;
      return typeof v === 'boolean' ? v : true;
    } catch {
      return true;
    }
  });
  const [perTradeMode, setPerTradeMode] = useState<'fixed_usd' | 'percent_of_budget'>(() => {
    try {
      return JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').perTradeMode === 'percent_of_budget'
        ? 'percent_of_budget'
        : 'fixed_usd';
    } catch {
      return 'fixed_usd';
    }
  });
  const [exitMode, setExitMode] = useState<ExitMode>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dollarino_sim_prefs_v1') || '{}').exitMode;
      return v === 'custom_tpsl' || v === 'mirror_sell' ? v : 'hybrid';
    } catch {
      return 'hybrid';
    }
  });
  const [copyDelaySeconds, setCopyDelaySeconds] = useState<number>(() =>
    trader.chain === 'solana' ? 0.8 : 1.5
  );
  const [slippagePct, setSlippagePct] = useState<number>(1.0);
  const [maxEntryDeviationPct, setMaxEntryDeviationPct] = useState<number>(8);
  const [tp1SellPct, setTp1SellPct] = useState<number>(40);
  const [tp2SellPct, setTp2SellPct] = useState<number>(35);
  const [tp3SellPct, setTp3SellPct] = useState<number>(25);
  const [showAdvancedSim, setShowAdvancedSim] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(
        'dollarino_sim_prefs_v1',
        JSON.stringify({
          timeframeDays,
          allocatedBudgetUsd,
          perTradeValue,
          perTradeMode,
          exitMode,
          tpslUnit,
          slValue,
          tp1Target,
          tp2Target,
          tp3Target,
          autoBreakeven,
          trailingSl,
        })
      );
    } catch {
      // ignore
    }
  }, [
    timeframeDays,
    allocatedBudgetUsd,
    perTradeValue,
    perTradeMode,
    exitMode,
    tpslUnit,
    slValue,
    tp1Target,
    tp2Target,
    tp3Target,
    autoBreakeven,
    trailingSl,
  ]);

  const [simResult, setSimResult] = useState<SimulationComparisonResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const buildConfig = (): SimulationConfig => ({
    timeframeDays,
    allocatedBudgetUsd,
    perTradeMode,
    perTradeValue:
      perTradeMode === 'percent_of_budget'
        ? Math.max(5, Math.min(100, perTradeValue))
        : Math.min(perTradeValue, allocatedBudgetUsd),
    tpslUnit,
    slValue,
    trailingSlEnabled: trailingSl,
    autoBreakevenAfterTp1: autoBreakeven,
    tp1: { target: tp1Target, sellPct: tp1SellPct },
    tp2: { target: tp2Target, sellPct: tp2SellPct },
    tp3: { target: tp3Target, sellPct: tp3SellPct },
    exitMode,
    copyDelaySeconds,
    slippagePct,
    maxEntryDeviationPct,
  });

  const switchUnit = (next: TpSlUnit) => {
    setTpslUnit(next);
    const baseSize = perTradeMode === 'percent_of_budget' ? (allocatedBudgetUsd * Math.min(100, perTradeValue)) / 100 : perTradeValue;
    if (next === 'usd') {
      setSlValue(Math.max(1, Math.round(baseSize * 0.15)));
      setTp1Target(Math.max(1, Math.round(baseSize * 0.25)));
      setTp2Target(Math.max(2, Math.round(baseSize * 0.55)));
      setTp3Target(Math.max(3, Math.round(baseSize * 1.1)));
    } else {
      setSlValue(15);
      setTp1Target(20);
      setTp2Target(50);
      setTp3Target(100);
    }
  };

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setSimLoading(true);
      try {
        const res = await api.simulateTrader(trader.id, buildConfig());
        if (active && res.result) setSimResult(res.result);
      } finally {
        if (active) setSimLoading(false);
      }
    }, 140);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    trader.id,
    timeframeDays,
    allocatedBudgetUsd,
    perTradeValue,
    perTradeMode,
    exitMode,
    tpslUnit,
    slValue,
    tp1Target,
    tp2Target,
    tp3Target,
    tp1SellPct,
    tp2SellPct,
    tp3SellPct,
    copyDelaySeconds,
    slippagePct,
    maxEntryDeviationPct,
    autoBreakeven,
    trailingSl,
  ]);

  const copyAddr = () => {
    void navigator.clipboard?.writeText(trader.address);
    setCopiedAddr(true);
    window.setTimeout(() => setCopiedAddr(false), 1800);
  };

  const handleAiOptimizeSim = async () => {
    setAiOptimizing(true);
    setAiOptNote(null);
    try {
      const res = await api.aiOptimizeTrader(trader.id, timeframeDays);
      const s = res.strategy;
      setAllocatedBudgetUsd(s.allocatedBudgetUsd);
      setPerTradeValue(s.perTradeValue);
      setTpslUnit('percent');
      setSlValue(s.slValue);
      setTp1Target(s.tp1Target);
      setTp2Target(s.tp2Target);
      setTp3Target(s.tp3Target);
      setAutoBreakeven(s.autoBreakevenAfterTp1);
      setTrailingSl(s.trailingSlEnabled);
      setSimResult(res.simulation);
      setAiOptNote(isFa ? s.rationaleFa : s.rationaleEn);
    } finally {
      setAiOptimizing(false);
    }
  };

  const unit = tpslUnit === 'usd' ? '$' : '%';

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="btn-ghost px-3.5 py-2 rounded-xl inline-flex items-center gap-1.5 text-xs font-extrabold"
      >
        <ArrowRight className={`w-4 h-4 ${isFa ? '' : 'rotate-180'}`} />
        {t(lang, 'بازگشت به لیست تریدرها', 'Back to Traders')}
      </button>

      {/* 1. DARK QUANT CONSOLE TRADER HEADER (.console-lab) */}
      <section className="console-lab console-grid rounded-[28px] p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="relative shrink-0">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-700 grid place-items-center shadow-lg border border-white/20">
                <ChainLogo chain={trader.chain} size={32} />
              </div>
              {trader.verified && (
                <span className="absolute -bottom-1 -end-1 w-5 h-5 rounded-full bg-emerald-500 text-white grid place-items-center ring-2 ring-[#0b1636]">
                  <Check className="w-3 h-3" />
                </span>
              )}
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black text-white">{trader.name}</h1>
                <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-blue-500/25 text-blue-200 border border-blue-400/35">
                  {trader.chain}
                </span>
                <span
                  className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 ${
                    trader.copyability.isCopyable
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                  }`}
                >
                  {trader.copyability.isCopyable ? <ShieldCheck className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
                  {isFa ? `امتیاز کپی‌پذیری: ${trader.copyability.score}/100` : `Copyability: ${trader.copyability.score}/100`}
                </span>
              </div>

              <button
                type="button"
                onClick={copyAddr}
                className="inline-flex items-center gap-1.5 text-xs text-blue-200/80 hover:text-white transition"
              >
                <span className="num break-all">{trader.address}</span>
                {copiedAddr ? <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
              </button>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {trader.tags.map((tag) => (
                  <span key={tag} className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-white/10 text-blue-100">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {onAnalyzeWithAi && (
              <button
                type="button"
                onClick={() =>
                  onAnalyzeWithAi({
                    entityType: 'trader',
                    traderId: trader.id,
                    titleHint: trader.name,
                  })
                }
                className="px-4 py-3 rounded-2xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                {t(lang, 'تحلیل کامل AI', 'AI Deep Audit')}
              </button>
            )}
            {onFlagSuspicious && (
              <button
                type="button"
                disabled={flagBusy}
                onClick={async () => {
                  setFlagBusy(true);
                  try {
                    await onFlagSuspicious(trader);
                  } finally {
                    setFlagBusy(false);
                  }
                }}
                className="px-3.5 py-3 rounded-2xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                {t(lang, 'گزارش مشکوک', 'Flag Suspicious')}
              </button>
            )}
            {isFollowed && existingRule ? (
              <>
                <button
                  type="button"
                  disabled={followBusy}
                  onClick={async () => {
                    if (!onUnfollowTrader) return;
                    setFollowBusy(true);
                    try {
                      await onUnfollowTrader(existingRule, trader);
                    } finally {
                      setFollowBusy(false);
                    }
                  }}
                  className="px-4 py-3 rounded-2xl bg-rose-500/25 hover:bg-rose-600 border border-rose-400/50 text-white text-xs sm:text-sm font-black inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  {followBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserMinus className="w-4 h-4" />}
                  {t(lang, 'ترک کردن', 'Unfollow')}
                </button>
                <button
                  type="button"
                  onClick={() => onStartCopyWithConfig(trader, buildConfig())}
                  className="px-4 py-3 rounded-2xl bg-blue-500/25 hover:bg-blue-600 border border-blue-400/50 text-white text-xs sm:text-sm font-black inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Settings2 className="w-4 h-4" />
                  {t(lang, 'تنظیمات', 'Settings')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={followBusy}
                  onClick={async () => {
                    if (onFollowTraderAi) {
                      setFollowBusy(true);
                      try {
                        await onFollowTraderAi(trader);
                      } finally {
                        setFollowBusy(false);
                      }
                    } else {
                      onStartCopyWithConfig(trader, buildConfig());
                    }
                  }}
                  className="ios-glass-emerald-btn px-5 py-3 rounded-2xl text-xs sm:text-sm inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {followBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  {t(lang, 'دنبال کردن هوشمند (AI)', '1-Click AI Follow')}
                </button>
                <button
                  type="button"
                  onClick={() => onStartCopyWithConfig(trader, buildConfig())}
                  className="px-4 py-3 rounded-2xl bg-white/12 hover:bg-white/20 border border-white/25 text-white text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Settings2 className="w-4 h-4" />
                  {t(lang, 'تنظیم دستی', 'Custom Setup')}
                </button>
              </>
            )}
          </div>
        </div>

        {/* 5 KPI Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {[
            { label: t(lang, 'بازده ۲۴ ساعت', '24h ROI'), val: fmtSignedPct(trader.pnl24hPct), cls: trader.pnl24hPct >= 0 ? 'text-emerald-400' : 'text-rose-400' },
            { label: t(lang, 'بازده ۷ روزه', '7D ROI'), val: fmtSignedPct(trader.pnl7dPct), cls: trader.pnl7dPct >= 0 ? 'text-emerald-400' : 'text-rose-400' },
            { label: t(lang, 'بازده ۳۰ روزه', '30D ROI'), val: fmtSignedPct(trader.pnl30dPct), cls: trader.pnl30dPct >= 0 ? 'text-emerald-400' : 'text-rose-400' },
            { label: t(lang, 'وین‌ریت / سود خالص', 'Win / 30D PnL'), val: `${trader.winRatePct}% · ${fmtUsd(trader.pnl30dUsd, 0)}`, cls: 'text-white' },
            { label: t(lang, 'حداکثر افت سرمایه', 'Max Drawdown'), val: `-${trader.maxDrawdownPct}%`, cls: 'text-rose-400' },
          ].map((k) => (
            <div key={k.label} className="ios-glass-stat rounded-2xl p-3">
              <div className="text-[10px] text-blue-200/75">{k.label}</div>
              <div className={`text-sm sm:text-base font-black num mt-0.5 ${k.cls}`}>{k.val}</div>
            </div>
          ))}
        </div>

        {/* Equity Curve Preview + Copyability Audit */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-center">
          <div className="lg:col-span-2 ios-glass-stat rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold text-blue-200/80">
                {t(lang, 'منحنی رشد سرمایه ۳۰ روزه آن‌چین', '30-Day On-Chain Equity Curve')}
              </div>
              <div className="text-xs text-blue-100/75 mt-1">
                {t(lang, 'فاکتور سود:', 'Profit Factor:')}{' '}
                <span className="num font-black text-emerald-300">{trader.profitFactor.toFixed(2)}x</span>
                {' · '}
                {t(lang, 'میانگین نگهداشت:', 'Avg Hold:')}{' '}
                <span className="num font-bold text-white">{trader.avgHoldMinutes}m</span>
                {' · '}
                {t(lang, 'پایداری کپی:', 'Delay Resilience:')}{' '}
                <span className="num font-bold text-sky-300">{trader.copyability.delayResiliencePct}%</span>
              </div>
            </div>
            <SparklineChart data={trader.equityCurve30d} color="#34d399" width={210} height={62} />
          </div>

          <div className="ios-glass-stat rounded-2xl p-3.5 text-xs space-y-1.5">
            <div className="font-extrabold text-amber-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              {t(lang, 'تحلیل آنتی-MEV و ریسک کپی', 'Anti-MEV Copyability Audit')}
            </div>
            <div dir="ltr" className="flex flex-wrap gap-1.5 text-[10px]">
              <span className="px-2 py-0.5 rounded bg-white/10 text-blue-100">
                MEV: <strong className="uppercase">{trader.copyability.mevBotRisk}</strong>
              </span>
              <span className="px-2 py-0.5 rounded bg-white/10 text-blue-100">
                Insider: <strong className="uppercase">{trader.copyability.insiderRisk}</strong>
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                Consistency: <strong className="num">{trader.consistencyScore}/100</strong>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. APPLE SEGMENTED TABS */}
      <div className="panel rounded-2xl sm:rounded-full p-1 grid grid-cols-3 sm:inline-flex items-center gap-1 w-full sm:w-auto">
        <button
          type="button"
          onClick={() => setTab('simulator')}
          className={`tab-pill justify-center !px-1.5 sm:!px-4 !py-2 !gap-1 sm:!gap-2 text-[11px] sm:text-xs min-w-0 ${
            tab === 'simulator' ? 'tab-pill-active' : ''
          }`}
        >
          <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span className="sm:hidden truncate">{t(lang, 'شبیه‌ساز', 'Simulator')}</span>
          <span className="hidden sm:inline whitespace-nowrap">{t(lang, 'شبیه‌ساز ۲۴h / ۷ و ۳۰ روزه', '24h / 7D / 30D Simulator')}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('holdings')}
          className={`tab-pill justify-center !px-1.5 sm:!px-4 !py-2 !gap-1 sm:!gap-2 text-[11px] sm:text-xs min-w-0 ${
            tab === 'holdings' ? 'tab-pill-active' : ''
          }`}
        >
          <Wallet className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span className="sm:hidden truncate">{t(lang, 'دارایی', 'Holdings')}</span>
          <span className="hidden sm:inline whitespace-nowrap">{t(lang, 'دارایی‌های فعلی ولت', 'Holdings')}</span>
          <span className="num shrink-0">({trader.holdings.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('trades')}
          className={`tab-pill justify-center !px-1.5 sm:!px-4 !py-2 !gap-1 sm:!gap-2 text-[11px] sm:text-xs min-w-0 ${
            tab === 'trades' ? 'tab-pill-active' : ''
          }`}
        >
          <History className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span className="sm:hidden truncate">{t(lang, 'معاملات', 'Trades')}</span>
          <span className="hidden sm:inline whitespace-nowrap">{t(lang, 'تاریخچه معاملات', 'Trade History')}</span>
          <span className="num shrink-0">({trader.recentTrades.length})</span>
        </button>
      </div>

      {/* TAB A: INTERACTIVE 24h / 7D / 30D SIMULATOR */}
      {tab === 'simulator' && (
        <div className="space-y-3.5">
          {/* Mobile Instant Live Comparison Strip (visible < lg so mobile users see live impact while editing sliders!) */}
          {simResult && (
            <div className="lg:hidden panel rounded-[22px] p-3 border border-[var(--line-strong)] bg-gradient-to-br from-blue-600/12 via-emerald-500/8 to-transparent">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-black text-[var(--gold)]">
                  {t(lang, 'خروجی زنده شبیه‌ساز', 'Live Simulator Output')}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black inline-flex items-center gap-1 ${
                    simResult.advantageUsd >= 0
                      ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                      : 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                  }`}
                >
                  <span>{t(lang, 'برتری شما:', 'Edge:')}</span>
                  <span dir="ltr" className="num inline-block">{fmtSignedUsd(simResult.advantageUsd)}</span>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="surface-soft rounded-xl p-2">
                  <div className="text-[10px] text-dim">{t(lang, 'تقلید خام تریدر', 'Raw Mirror')}</div>
                  <div className={`text-sm font-black num ${simResult.mirror.netPnlUsd >= 0 ? 'text-jade' : 'text-loss'}`}>
                    {fmtSignedUsd(simResult.mirror.netPnlUsd)}
                  </div>
                  <div className="text-[10px] text-dim num">{fmtSignedPct(simResult.mirror.roiPct)}</div>
                </div>
                <div className="surface-soft rounded-xl p-2 border border-emerald-500/30">
                  <div className="text-[10px] text-dim">{t(lang, 'استراتژی شما', 'Your SL/3-TP')}</div>
                  <div className={`text-sm font-black num ${simResult.custom.netPnlUsd >= 0 ? 'text-jade' : 'text-loss'}`}>
                    {fmtSignedUsd(simResult.custom.netPnlUsd)}
                  </div>
                  <div className="text-[10px] text-dim num">
                    {fmtSignedPct(simResult.custom.roiPct)} · Win {simResult.custom.winRatePct}%
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 panel rounded-[26px] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <img src="/images/transparent/tv-chart-3d.webp" alt="Sim" className="w-9 h-9 object-contain" />
                  <div>
                    <h2 className="font-black text-sm text-main">{t(lang, 'تنظیمات استراتژی شبیه‌ساز', 'Simulator Parameters')}</h2>
                    <p className="text-[11px] text-dim">{t(lang, 'محاسبه با کارمزد دکس، اسلیپیج و تأخیر', 'Includes DEX fees, slippage & delay')}</p>
                  </div>
                </div>

                <div className="flex gap-1 bg-black/5 dark:bg-white/10 p-1 rounded-xl">
                  {([1, 7, 30] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setTimeframeDays(d)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                        timeframeDays === d ? 'tab-pill-active' : 'text-dim'
                      }`}
                    >
                      {d === 1 ? (isFa ? '۲۴ ساعته' : '24h') : isFa ? `${d} روزه` : `${d}D`}
                    </button>
                  ))}
                </div>
              </div>

              {/* 1-CLICK AI OPTIMIZER INSIDE SIMULATOR */}
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/8 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5" />
                    {t(lang, 'بهینه‌سازی خودکار AI متناسب با موجودی', 'Balance-Aware AI Auto-Optimizer')}
                  </span>
                  <button
                    type="button"
                    disabled={aiOptimizing}
                    onClick={() => void handleAiOptimizeSim()}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black inline-flex items-center gap-1 transition cursor-pointer shrink-0"
                  >
                    {aiOptimizing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                    {t(lang, 'تنظیم بهینه AI', 'AI Optimize')}
                  </button>
                </div>
                {aiOptNote && (
                  <div className="text-[11px] font-semibold text-main leading-relaxed flex items-start gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{aiOptNote}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { label: t(lang, 'محافظه‌کار', 'Safe'), sl: 10, tp1: 15, tp2: 35, tp3: 70 },
                  { label: t(lang, 'متعادل', 'Balanced'), sl: 15, tp1: 20, tp2: 50, tp3: 110 },
                  { label: t(lang, 'اسکلپر تهاجمی', 'Degen'), sl: 22, tp1: 35, tp2: 85, tp3: 200 },
                ].map((pr) => (
                  <button
                    key={pr.label}
                    type="button"
                    onClick={() => {
                      setTpslUnit('percent');
                      setSlValue(pr.sl);
                      setTp1Target(pr.tp1);
                      setTp2Target(pr.tp2);
                      setTp3Target(pr.tp3);
                    }}
                    className="px-2 py-1.5 rounded-xl text-[11px] font-extrabold surface-soft border hairline hover:border-[var(--gold)]/50 text-main transition truncate"
                  >
                    {pr.label}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex justify-between text-xs font-bold mb-1">
                    <span className="text-sub">{t(lang, 'بودجه کل اختصاصی:', 'Total Allocated Cap:')}</span>
                    <span className="num font-black text-[var(--gold)]">{fmtUsd(allocatedBudgetUsd, 0)}</span>
                  </div>
                  <SmoothSlider min={10} max={2000} step={10} value={allocatedBudgetUsd} onChange={setAllocatedBudgetUsd} accent="cobalt" />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-bold mb-1 gap-2">
                    <span className="text-sub">{t(lang, 'حجم هر ترید:', 'Size Per Trade:')}</span>
                    <div className="flex items-center gap-1.5">
                      <div className="flex bg-black/5 dark:bg-white/10 p-0.5 rounded-lg text-[10px]">
                        <button
                          type="button"
                          onClick={() => {
                            setPerTradeMode('fixed_usd');
                            setPerTradeValue((v) => Math.max(5, Math.min(allocatedBudgetUsd, v)));
                          }}
                          className={`px-2 py-0.5 rounded font-black ${perTradeMode === 'fixed_usd' ? 'tab-pill-active' : 'text-dim'}`}
                        >
                          $
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPerTradeMode('percent_of_budget');
                            setPerTradeValue((v) => Math.max(5, Math.min(100, v > 100 ? 25 : v)));
                          }}
                          className={`px-2 py-0.5 rounded font-black ${perTradeMode === 'percent_of_budget' ? 'tab-pill-active' : 'text-dim'}`}
                        >
                          %
                        </button>
                      </div>
                      <span className="num font-black text-jade">
                        {perTradeMode === 'percent_of_budget'
                          ? `${Math.max(5, Math.min(100, perTradeValue))}%`
                          : fmtUsd(Math.min(perTradeValue, allocatedBudgetUsd), 0)}
                      </span>
                    </div>
                  </div>
                  <SmoothSlider
                    min={5}
                    max={perTradeMode === 'percent_of_budget' ? 100 : Math.max(10, allocatedBudgetUsd)}
                    step={5}
                    value={
                      perTradeMode === 'percent_of_budget'
                        ? Math.max(5, Math.min(100, perTradeValue))
                        : Math.min(perTradeValue, allocatedBudgetUsd)
                    }
                    onChange={setPerTradeValue}
                    accent="jade"
                  />
                </div>
              </div>

              {/* Exit Strategy Mode */}
              <div className="space-y-1.5 pt-2 border-t hairline">
                <span className="text-[11px] font-extrabold text-sub block">
                  {t(lang, 'حالت خروج معاملات (Exit Mode):', 'Position Exit Mode:')}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'hybrid' as const, fa: 'ترکیبی (پیشنهادی)', en: 'Hybrid' },
                    { id: 'custom_tpsl' as const, fa: 'فقط SL / 3TP', en: 'Only SL/TP' },
                    { id: 'mirror_sell' as const, fa: 'فقط آینه تریدر', en: 'Mirror Exit' },
                  ].map((em) => (
                    <button
                      key={em.id}
                      type="button"
                      onClick={() => setExitMode(em.id)}
                      className={`py-1.5 px-2 rounded-xl text-[10.5px] font-extrabold transition ${
                        exitMode === em.id ? 'tab-pill-active' : 'surface-soft text-dim hover:text-main'
                      }`}
                    >
                      {isFa ? em.fa : em.en}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t hairline">
                <span className="text-xs font-extrabold text-main flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-[var(--gold)]" />
                  {t(lang, 'واحد حد سود / ضرر:', 'TP / SL Unit:')}
                </span>
                <div className="flex gap-1 bg-black/5 dark:bg-white/10 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => switchUnit('percent')}
                    className={`px-3 py-1 rounded-lg text-xs font-extrabold ${tpslUnit === 'percent' ? 'tab-pill-active' : 'text-dim'}`}
                  >
                    {t(lang, 'درصدی (%)', 'Percent (%)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchUnit('usd')}
                    className={`px-3 py-1 rounded-lg text-xs font-extrabold ${tpslUnit === 'usd' ? 'tab-pill-active' : 'text-dim'}`}
                  >
                    {t(lang, 'دلاری ($)', 'USD ($)')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="surface-soft rounded-xl p-2.5 min-w-0">
                  <span className="text-[11px] font-extrabold text-loss block mb-1 truncate">
                    {isFa ? `حد ضرر (SL ${unit})` : `Stop Loss (${unit})`}
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={slValue}
                    onChange={(e) => setSlValue(Math.max(1, Number(e.target.value)))}
                    className="field w-full min-w-0 px-3 py-1.5 text-sm font-black num"
                  />
                </label>
                <label className="surface-soft rounded-xl p-2.5 min-w-0">
                  <span className="text-[11px] font-extrabold text-jade block mb-1 truncate">TP1 ({tp1SellPct}% · {unit})</span>
                  <input
                    type="number"
                    min={1}
                    value={tp1Target}
                    onChange={(e) => setTp1Target(Math.max(1, Number(e.target.value)))}
                    className="field w-full min-w-0 px-3 py-1.5 text-sm font-black num"
                  />
                </label>
                <label className="surface-soft rounded-xl p-2.5 min-w-0">
                  <span className="text-[11px] font-extrabold text-jade block mb-1 truncate">TP2 ({tp2SellPct}% · {unit})</span>
                  <input
                    type="number"
                    min={1}
                    value={tp2Target}
                    onChange={(e) => setTp2Target(Math.max(1, Number(e.target.value)))}
                    className="field w-full min-w-0 px-3 py-1.5 text-sm font-black num"
                  />
                </label>
                <label className="surface-soft rounded-xl p-2.5 min-w-0">
                  <span className="text-[11px] font-extrabold text-jade block mb-1 truncate">TP3 ({tp3SellPct}% · {unit})</span>
                  <input
                    type="number"
                    min={1}
                    value={tp3Target}
                    onChange={(e) => setTp3Target(Math.max(1, Number(e.target.value)))}
                    className="field w-full min-w-0 px-3 py-1.5 text-sm font-black num"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="py-2 px-3 rounded-xl surface-soft border hairline flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-main truncate">
                    {t(lang, 'ریسک‌فری TP1', 'Breakeven')}
                  </span>
                  <IosSwitch
                    checked={autoBreakeven}
                    onChange={setAutoBreakeven}
                    accent="emerald"
                    size="sm"
                    ariaLabel="Auto-Breakeven"
                  />
                </div>
                <div className="py-2 px-3 rounded-xl surface-soft border hairline flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-main truncate">
                    {t(lang, 'حد ضرر متحرک', 'Trailing SL')}
                  </span>
                  <IosSwitch
                    checked={trailingSl}
                    onChange={setTrailingSl}
                    accent="blue"
                    size="sm"
                    ariaLabel="Trailing SL"
                  />
                </div>
              </div>

              {/* Collapsible Advanced Execution Calibration (Delay, Slippage, Sell % Ladder) */}
              <div className="rounded-2xl surface-soft border hairline overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvancedSim((v) => !v)}
                  className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-extrabold text-sub hover:text-main"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Settings2 className="w-3.5 h-3.5 text-blue-500" />
                    {t(lang, 'تنظیمات پیشرفته (تأخیر کپی، اسلیپیج و درصد فروش پله‌ای)', 'Advanced (Copy Delay, Slippage & Sell %)')}
                  </span>
                  {showAdvancedSim ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {showAdvancedSim && (
                  <div className="p-3 pt-1 space-y-2.5 border-t hairline text-[11px]">
                    <div className="grid grid-cols-3 gap-2">
                      <label className="min-w-0">
                        <span className="text-dim block mb-1 truncate">{t(lang, 'تأخیر (ثانیه)', 'Delay (s)')}</span>
                        <input
                          type="number"
                          step="0.2"
                          min={0.2}
                          max={10}
                          value={copyDelaySeconds}
                          onChange={(e) => setCopyDelaySeconds(Math.max(0.2, Number(e.target.value)))}
                          className="field w-full min-w-0 px-2 py-1 text-xs font-black num"
                        />
                      </label>
                      <label className="min-w-0">
                        <span className="text-dim block mb-1 truncate">{t(lang, 'اسلیپیج (%)', 'Slippage %')}</span>
                        <input
                          type="number"
                          step="0.1"
                          min={0.1}
                          max={10}
                          value={slippagePct}
                          onChange={(e) => setSlippagePct(Math.max(0.1, Number(e.target.value)))}
                          className="field w-full min-w-0 px-2 py-1 text-xs font-black num"
                        />
                      </label>
                      <label className="min-w-0">
                        <span className="text-dim block mb-1 truncate">{t(lang, 'سقف انحراف (%)', 'Max Dev %')}</span>
                        <input
                          type="number"
                          min={1}
                          max={40}
                          value={maxEntryDeviationPct}
                          onChange={(e) => setMaxEntryDeviationPct(Math.max(1, Number(e.target.value)))}
                          className="field w-full min-w-0 px-2 py-1 text-xs font-black num"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="min-w-0">
                        <span className="text-dim block mb-1">TP1 %</span>
                        <input
                          type="number"
                          min={5}
                          max={90}
                          value={tp1SellPct}
                          onChange={(e) => setTp1SellPct(Math.max(5, Number(e.target.value)))}
                          className="field w-full min-w-0 px-2 py-1 text-xs font-black num"
                        />
                      </label>
                      <label className="min-w-0">
                        <span className="text-dim block mb-1">TP2 %</span>
                        <input
                          type="number"
                          min={5}
                          max={90}
                          value={tp2SellPct}
                          onChange={(e) => setTp2SellPct(Math.max(5, Number(e.target.value)))}
                          className="field w-full min-w-0 px-2 py-1 text-xs font-black num"
                        />
                      </label>
                      <label className="min-w-0">
                        <span className="text-dim block mb-1">TP3 %</span>
                        <input
                          type="number"
                          min={5}
                          max={90}
                          value={tp3SellPct}
                          onChange={(e) => setTp3SellPct(Math.max(5, Number(e.target.value)))}
                          className="field w-full min-w-0 px-2 py-1 text-xs font-black num"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => onStartCopyWithConfig(trader, buildConfig())}
                className="w-full btn-emerald py-3 rounded-2xl text-xs sm:text-sm inline-flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                {t(lang, 'اعمال همین تنظیمات و شروع ربات ۲۴/۷', 'Apply & Launch 24/7 Bot')}
              </button>
            </div>

            <div className="lg:col-span-7 panel rounded-[26px] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-black text-sm sm:text-base text-main">
                  {timeframeDays === 1
                    ? t(lang, 'نتیجه شبیه‌سازی ۲۴ ساعت گذشته (دقیق)', 'Past 24-Hour Intraday Backtest')
                    : isFa
                      ? `نتیجه شبیه‌سازی ${timeframeDays} روز گذشته (مقایسه دقیق)`
                      : `Past ${timeframeDays}-Day Backtest Comparison`}
                </h2>
                <div className="flex items-center gap-2">
                  {simResult && (
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-black inline-flex items-center gap-1 ${
                        simResult.advantageUsd >= 0
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      <span>{t(lang, 'اختلاف استراتژی:', 'Strategy Edge:')}</span>
                      <span dir="ltr" className="num inline-block">{fmtSignedUsd(simResult.advantageUsd)}</span>
                    </span>
                  )}
                  {simLoading && (
                    <span className="text-[11px] font-bold text-[var(--gold)] animate-pulse">
                      {t(lang, 'محاسبه...', 'Simulating...')}
                    </span>
                  )}
                </div>
              </div>

              {simResult && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="rounded-2xl surface-soft p-4 space-y-2.5">
                      <div className="text-xs font-extrabold text-sub">
                        {t(lang, '۱) کپی دقیق معاملات خود تریدر', '1) Exact Trader Mirror')}
                      </div>
                      <div className={`text-2xl font-black num ${simResult.mirror.netPnlUsd >= 0 ? 'text-jade' : 'text-loss'}`}>
                        {fmtSignedUsd(simResult.mirror.netPnlUsd)}
                        <span className="text-sm font-extrabold ms-2">({fmtSignedPct(simResult.mirror.roiPct)})</span>
                      </div>
                      <div className="text-[11px] text-dim flex flex-wrap gap-3">
                        <span>
                          {t(lang, 'نهایی:', 'Final:')}{' '}
                          <strong className="num text-main">{fmtUsd(simResult.mirror.finalBalanceUsd)}</strong>
                        </span>
                        <span>
                          {t(lang, 'وین‌ریت:', 'Win:')}{' '}
                          <strong className="num text-main">{simResult.mirror.winRatePct}%</strong>
                        </span>
                        <span>
                          PF: <strong className="num text-main">{simResult.mirror.profitFactor}x</strong>
                        </span>
                        <span>
                          DD: <strong className="num text-loss">-{simResult.mirror.maxDrawdownPct}%</strong>
                        </span>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-gradient-to-br from-blue-600/15 via-emerald-500/10 to-transparent border border-[var(--line-strong)] p-4 space-y-2.5">
                      <div className="text-xs font-black text-[var(--gold)]">
                        {t(lang, '۲) با استراتژی SL / 3-TP شخصی شما', '2) With Your Custom SL / 3-TP')}
                      </div>
                      <div className={`text-2xl font-black num ${simResult.custom.netPnlUsd >= 0 ? 'text-jade' : 'text-loss'}`}>
                        {fmtSignedUsd(simResult.custom.netPnlUsd)}
                        <span className="text-sm font-extrabold ms-2">({fmtSignedPct(simResult.custom.roiPct)})</span>
                      </div>
                      <div className="text-[11px] text-dim flex flex-wrap gap-3">
                        <span>
                          {t(lang, 'نهایی:', 'Final:')}{' '}
                          <strong className="num text-main">{fmtUsd(simResult.custom.finalBalanceUsd)}</strong>
                        </span>
                        <span>
                          {t(lang, 'وین‌ریت:', 'Win:')}{' '}
                          <strong className="num text-main">{simResult.custom.winRatePct}%</strong>
                        </span>
                        <span>
                          PF: <strong className="num text-main">{simResult.custom.profitFactor}x</strong>
                        </span>
                        <span>
                          DD: <strong className="num text-loss">-{simResult.custom.maxDrawdownPct}%</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Execution Hit-Rate Breakdown Pills */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-black">
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 num">
                      TP1 ×{simResult.custom.tp1Hits}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 num">
                      TP2 ×{simResult.custom.tp2Hits}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 num">
                      TP3 ×{simResult.custom.tp3Hits}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-blue-500/15 text-blue-600 dark:text-sky-300 num">
                      {t(lang, 'متحرک', 'Trail SL')} ×{simResult.custom.trailingSlHits}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 num">
                      {t(lang, 'ریسک‌فری', 'BE')} ×{simResult.custom.breakevenHits}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-300 num">
                      SL ×{simResult.custom.slHits}
                    </span>
                    {simResult.custom.tradesSkipped > 0 && (
                      <span className="px-2.5 py-1 rounded-xl surface-soft text-dim num">
                        {t(lang, 'ردشده', 'Skipped')} ×{simResult.custom.tradesSkipped}
                      </span>
                    )}
                  </div>

                  {/* Pro Quant Simulation Telemetry Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center">
                    <div className="surface-soft rounded-xl p-2">
                      <div className="text-[10px] text-dim">{t(lang, 'بهترین ترید', 'Best Trade')}</div>
                      <div className="num text-xs font-black text-jade">
                        {fmtSignedUsd(simResult.custom.bestTradeUsd ?? 0)}
                      </div>
                    </div>
                    <div className="surface-soft rounded-xl p-2">
                      <div className="text-[10px] text-dim">{t(lang, 'بدترین ترید', 'Worst Trade')}</div>
                      <div className="num text-xs font-black text-loss">
                        {fmtSignedUsd(simResult.custom.worstTradeUsd ?? 0)}
                      </div>
                    </div>
                    <div className="surface-soft rounded-xl p-2">
                      <div className="text-[10px] text-dim">{t(lang, 'میانگین نگهداری', 'Avg Hold')}</div>
                      <div className="num text-xs font-black text-main">
                        {simResult.custom.avgHoldMinutes ?? trader.avgHoldMinutes}m
                      </div>
                    </div>
                    <div className="surface-soft rounded-xl p-2">
                      <div className="text-[10px] text-dim">{t(lang, 'کارمزد/اسلیپیج', 'DEX Fees')}</div>
                      <div className="num text-xs font-black text-sub">
                        {fmtUsd(simResult.custom.estimatedFeesUsd ?? 0, 2)}
                      </div>
                    </div>
                    <div className="surface-soft rounded-xl p-2">
                      <div className="text-[10px] text-dim">{t(lang, 'امتیاز شارپ', 'Sharpe')}</div>
                      <div className="num text-xs font-black text-[var(--gold)]">
                        {(simResult.custom.sharpeLikeScore ?? 1.5).toFixed(2)}
                      </div>
                    </div>
                    <div className="surface-soft rounded-xl p-2">
                      <div className="text-[10px] text-dim">{t(lang, 'تخمین ماهانه', 'Est. 30D ROI')}</div>
                      <div
                        className={`num text-xs font-black ${
                          (simResult.custom.projectedMonthlyRoiPct ?? simResult.custom.roiPct) >= 0
                            ? 'text-jade'
                            : 'text-loss'
                        }`}
                      >
                        {fmtSignedPct(simResult.custom.projectedMonthlyRoiPct ?? simResult.custom.roiPct)}
                      </div>
                    </div>
                  </div>

                  <DualEquityChart
                    mirror={simResult.mirror.equityCurve}
                    custom={simResult.custom.equityCurve}
                    initialBudgetUsd={allocatedBudgetUsd}
                    mirrorLabel={t(lang, 'کپی دقیق تریدر', 'Exact Mirror')}
                    customLabel={t(lang, 'استراتژی SL/3-TP شما', 'Your SL/3-TP')}
                    deltaLabel={t(lang, 'اختلاف', 'Edge')}
                  />

                  <div className="space-y-2">
                    <div className="text-xs font-extrabold text-sub">
                      {t(lang, 'ریز مقایسه چند معامله اخیر:', 'Recent Trade-by-Trade Comparison:')}
                    </div>
                    <div className="space-y-1.5 max-h-60 overflow-y-auto">
                      {simResult.trades.slice(0, 8).map((st) => (
                        <div
                          key={st.tradeId}
                          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-2 rounded-xl surface-soft text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <CoinIcon symbol={st.tokenSymbol} size={22} />
                            <span className="font-black text-main">{st.tokenSymbol}</span>
                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-black/5 dark:bg-white/10 text-dim font-bold">
                              {st.outcome}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 shrink-0 font-extrabold ms-auto">
                            <span className="text-[11px] text-dim inline-flex items-center gap-1">
                              <span>{t(lang, 'تریدر:', 'Raw:')}</span>
                              <span dir="ltr" className="num inline-block">{fmtSignedUsd(st.mirrorPnlUsd)}</span>
                            </span>
                            <span className={`inline-flex items-center gap-1 ${st.customPnlUsd >= 0 ? 'text-jade' : 'text-loss'}`}>
                              <span>{t(lang, 'شما:', 'You:')}</span>
                              <span dir="ltr" className="num inline-block">{fmtSignedUsd(st.customPnlUsd)}</span>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB B: HOLDINGS */}
      {tab === 'holdings' && (
        <section className="panel rounded-[26px] p-4 sm:p-5">
          <div className="divide-y hairline">
            {trader.holdings.map((h) => (
              <div key={h.tokenAddress} className="py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative">
                    <CoinIcon symbol={h.symbol} size={38} />
                    <div className="absolute -bottom-0.5 -end-0.5 ring-2 ring-[var(--panel)] rounded-full">
                      <ChainLogo chain={h.chain} size={15} />
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="font-black text-sm text-main">{h.symbol}</div>
                    <div className="text-xs text-dim flex items-center gap-1.5 flex-wrap">
                      <span>{h.name}</span>
                      <span>·</span>
                      <span className="num">{fmtTokenPrice(h.currentPriceUsd)}</span>
                    </div>
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <div className="font-black text-sm text-main num">{fmtUsd(h.valueUsd, 0)}</div>
                  <div className={`text-xs font-extrabold num ${h.unrealizedPnlPct >= 0 ? 'text-jade' : 'text-loss'}`}>
                    {fmtSignedPct(h.unrealizedPnlPct)} ({fmtSignedUsd(h.unrealizedPnlUsd)})
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB C: TRADE HISTORY */}
      {tab === 'trades' && (
        <section className="panel rounded-[26px] p-4 sm:p-5">
          {/* Mobile Cards */}
          <div className="sm:hidden space-y-2.5">
            {trader.recentTrades.map((trd) => (
              <div key={trd.id} className="surface-soft rounded-2xl p-3 border hairline space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CoinIcon symbol={trd.tokenSymbol} size={28} />
                    <div>
                      <div className="font-black text-xs text-main">{trd.tokenSymbol}</div>
                      <div className="text-[10px] text-dim uppercase">{trd.chain} · {trd.holdMinutes}m</div>
                    </div>
                  </div>
                  <div className={`text-end num text-xs font-black ${trd.pnlPct >= 0 ? 'text-jade' : 'text-loss'}`}>
                    <div>{fmtSignedPct(trd.pnlPct)}</div>
                    <div className="text-[11px]">{fmtSignedUsd(trd.pnlUsd)}</div>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10.5px] text-dim pt-1.5 border-t hairline">
                  <span className="num">{fmtTokenPrice(trd.entryPriceUsd)} → {fmtTokenPrice(trd.exitPriceUsd)}</span>
                  <span className="num font-bold text-main">{fmtUsd(trd.sizeUsd, 0)}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead>
                <tr className="border-b hairline text-dim">
                  <th className="py-2.5 text-start font-extrabold">{t(lang, 'توکن', 'Token')}</th>
                  <th className="py-2.5 text-start font-extrabold">{t(lang, 'تاریخ و ساعت کامل', 'Full Date & Time')}</th>
                  <th className="py-2.5 text-start font-extrabold">{t(lang, 'ورود → خروج', 'Entry → Exit')}</th>
                  <th className="py-2.5 text-start font-extrabold">{t(lang, 'حجم', 'Size')}</th>
                  <th className="py-2.5 text-start font-extrabold">{t(lang, 'مدت نگهداشت', 'Hold')}</th>
                  <th className="py-2.5 text-end font-extrabold">{t(lang, 'سود/زیان', 'PnL')}</th>
                </tr>
              </thead>
              <tbody className="divide-y hairline">
                {trader.recentTrades.map((trd) => (
                  <tr key={trd.id} className="hover:bg-[var(--soft)] transition">
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <CoinIcon symbol={trd.tokenSymbol} size={26} />
                        <div>
                          <div className="font-black text-main">{trd.tokenSymbol}</div>
                          <div className="text-[10px] text-dim uppercase">{trd.chain}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 num text-[11px] text-sub whitespace-nowrap">
                      {fmtFullDateTime(trd.timestamp, !isFa)}
                    </td>
                    <td className="py-3 num text-sub">
                      {fmtTokenPrice(trd.entryPriceUsd)} → {fmtTokenPrice(trd.exitPriceUsd)}
                    </td>
                    <td className="py-3 num font-bold text-main">{fmtUsd(trd.sizeUsd, 0)}</td>
                    <td className="py-3 num text-sub">{trd.holdMinutes}m</td>
                    <td className={`py-3 text-end num font-black ${trd.pnlPct >= 0 ? 'text-jade' : 'text-loss'}`}>
                      {fmtSignedPct(trd.pnlPct)} ({fmtSignedUsd(trd.pnlUsd)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
