import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Info,
  Loader2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type {
  AiCouncilDecision,
  CopyRule,
  WalletExecutionMode,
  ExitMode,
  PerTradeMode,
  SimulationConfig,
  SmartTrader,
  SpeedTier,
  TpSlUnit,
  WalletSessionState,
} from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import { fmtUsd, shortAddr } from '../lib/format';
import { ChainLogo } from './BrandLogos';
import { SmoothSlider } from './SmoothSlider';
import { IosSwitch } from './IosSwitch';
import { CustomSelect } from './CustomSelect';
import { AiCouncilVerdictCard } from './AiCouncilVerdictCard';

interface Props {
  open: boolean;
  lang: Lang;
  trader: SmartTrader | null;
  existingRule?: CopyRule | null;
  prefillFromSim?: SimulationConfig | null;
  session: WalletSessionState | null;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}

const PRESETS = [
  {
    id: 'conservative',
    fa: 'کم‌ریسک (محافظه‌کار)',
    en: 'Conservative',
    sl: 10,
    tp1: 15,
    tp1Sell: 50,
    tp2: 35,
    tp2Sell: 30,
    tp3: 70,
    tp3Sell: 20,
    antiRug: 75,
    exit: 'hybrid' as ExitMode,
  },
  {
    id: 'balanced',
    fa: 'متعادل (پیشنهادی)',
    en: 'Balanced',
    sl: 15,
    tp1: 20,
    tp1Sell: 40,
    tp2: 50,
    tp2Sell: 35,
    tp3: 110,
    tp3Sell: 25,
    antiRug: 65,
    exit: 'hybrid' as ExitMode,
  },
  {
    id: 'scalper',
    fa: 'پامپ‌شکار (تهاجمی)',
    en: 'Aggressive',
    sl: 22,
    tp1: 35,
    tp1Sell: 35,
    tp2: 85,
    tp2Sell: 35,
    tp3: 200,
    tp3Sell: 30,
    antiRug: 50,
    exit: 'custom_tpsl' as ExitMode,
  },
];

function computeAccountBaseline(session: WalletSessionState | null, trader: SmartTrader | null) {
  const copyVault = session?.copyVaultBalanceUsd ?? session?.vaultBalanceUsd ?? 0;
  const mainWallet = session?.mainWalletBalanceUsd ?? 0;
  const radarVault = session?.radarVaultBalanceUsd ?? 0;
  const totalAccountUsd = Math.max(0, copyVault + mainWallet + radarVault);
  const deployableUsd = copyVault >= 25 ? copyVault : Math.max(15, copyVault + mainWallet * 0.35);

  const allocatedBudgetUsd = Math.max(15, Math.min(1000, Math.round((deployableUsd * 0.25) / 5) * 5 || 20));
  const perTradeValue = Math.max(5, Math.min(allocatedBudgetUsd, Math.round((allocatedBudgetUsd * 0.3) / 5) * 5 || 5));
  const maxOpenPositions = allocatedBudgetUsd < 40 ? 2 : (trader?.avgHoldMinutes ?? 30) <= 25 ? 4 : 3;
  const slValue = Math.max(10, Math.min(20, Math.round((trader?.maxDrawdownPct ?? 16) * 0.85)));

  return {
    totalAccountUsd,
    deployableUsd,
    allocatedBudgetUsd,
    perTradeValue,
    maxOpenPositions,
    slValue,
  };
}

export const StrategyDrawer: React.FC<Props> = ({
  open,
  lang,
  trader,
  existingRule,
  prefillFromSim,
  session,
  onClose,
  onSubmit,
}) => {
  const isFa = lang === 'fa';
  const [simpleView, setSimpleView] = useState(false);
  const [allocatedBudgetUsd, setAllocatedBudgetUsd] = useState(25);
  const [perTradeMode, setPerTradeMode] = useState<PerTradeMode>('fixed_usd');
  const [perTradeValue, setPerTradeValue] = useState(10);
  const [maxOpenPositions, setMaxOpenPositions] = useState(2);
  const [tpslUnit, setTpslUnit] = useState<TpSlUnit>('percent');
  const [slValue, setSlValue] = useState(15);
  const [trailingSlEnabled, setTrailingSlEnabled] = useState(true);
  const [autoBreakevenAfterTp1, setAutoBreakevenAfterTp1] = useState(true);
  const [tp1Target, setTp1Target] = useState(20);
  const [tp1SellPct, setTp1SellPct] = useState(40);
  const [tp2Target, setTp2Target] = useState(50);
  const [tp2SellPct, setTp2SellPct] = useState(35);
  const [tp3Target, setTp3Target] = useState(110);
  const [tp3SellPct, setTp3SellPct] = useState(25);
  const [exitMode, setExitMode] = useState<ExitMode>('hybrid');
  const [speedTier, setSpeedTier] = useState<SpeedTier>('turbo');
  const [maxSlippagePct, setMaxSlippagePct] = useState(1.5);
  const [maxEntryDeviationPct, setMaxEntryDeviationPct] = useState(6);
  const [antiRugMinScore, setAntiRugMinScore] = useState(65);
  const [mode, setMode] = useState<WalletExecutionMode>('paper');
  const [saving, setSaving] = useState(false);
  const [aiTuning, setAiTuning] = useState(false);
  const [autoCalibrated, setAutoCalibrated] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [aiDecision, setAiDecision] = useState<AiCouncilDecision | null>(null);

  const initKeyRef = useRef<string | null>(null);
  const userEditedRef = useRef(false);

  const markEdited = () => {
    userEditedRef.current = true;
  };

  useEffect(() => {
    if (!open || !trader) {
      initKeyRef.current = null;
      return;
    }
    const nextKey = `${trader.id}|${existingRule?.id || ''}|${prefillFromSim ? 'sim' : 'new'}`;
    if (initKeyRef.current === nextKey) return;
    initKeyRef.current = nextKey;
    userEditedRef.current = false;
    setAutoCalibrated(false);
    setAiNote(null);
    setAiDecision(null);

    if (prefillFromSim) {
      setAllocatedBudgetUsd(prefillFromSim.allocatedBudgetUsd);
      setPerTradeMode(prefillFromSim.perTradeMode);
      setPerTradeValue(prefillFromSim.perTradeValue);
      setTpslUnit(prefillFromSim.tpslUnit);
      setSlValue(prefillFromSim.slValue);
      setTrailingSlEnabled(prefillFromSim.trailingSlEnabled);
      setAutoBreakevenAfterTp1(prefillFromSim.autoBreakevenAfterTp1);
      setTp1Target(prefillFromSim.tp1.target);
      setTp1SellPct(prefillFromSim.tp1.sellPct);
      setTp2Target(prefillFromSim.tp2.target);
      setTp2SellPct(prefillFromSim.tp2.sellPct);
      setTp3Target(prefillFromSim.tp3.target);
      setTp3SellPct(prefillFromSim.tp3.sellPct);
      setExitMode(prefillFromSim.exitMode);
      setMaxSlippagePct(prefillFromSim.slippagePct);
      setMaxEntryDeviationPct(prefillFromSim.maxEntryDeviationPct);
      setSpeedTier(session?.antiMevProtection ? 'anti_mev' : 'turbo');
      setMode(session?.executionMode || 'paper');
      return;
    }

    if (existingRule) {
      setAllocatedBudgetUsd(existingRule.allocatedBudgetUsd);
      setPerTradeMode(existingRule.perTradeMode);
      setPerTradeValue(existingRule.perTradeValue);
      setMaxOpenPositions(existingRule.maxOpenPositions);
      setTpslUnit(existingRule.tpslUnit);
      setSlValue(existingRule.slValue);
      setTrailingSlEnabled(existingRule.trailingSlEnabled);
      setAutoBreakevenAfterTp1(existingRule.autoBreakevenAfterTp1);
      setTp1Target(existingRule.tp1Target);
      setTp1SellPct(existingRule.tp1SellPct);
      setTp2Target(existingRule.tp2Target);
      setTp2SellPct(existingRule.tp2SellPct);
      setTp3Target(existingRule.tp3Target);
      setTp3SellPct(existingRule.tp3SellPct);
      setExitMode(existingRule.exitMode);
      setSpeedTier(existingRule.speedTier);
      setMaxSlippagePct(existingRule.maxSlippagePct);
      setMaxEntryDeviationPct(existingRule.maxEntryDeviationPct);
      setAntiRugMinScore(existingRule.antiRugMinScore);
      setMode(existingRule.mode);
      return;
    }

    // New trader rule: immediately seed with account-calibrated baseline, then auto-tune via AI!
    const base = computeAccountBaseline(session, trader);
    setAllocatedBudgetUsd(base.allocatedBudgetUsd);
    setPerTradeMode('fixed_usd');
    setPerTradeValue(base.perTradeValue);
    setMaxOpenPositions(base.maxOpenPositions);
    setTpslUnit('percent');
    setSlValue(base.slValue);
    setTrailingSlEnabled(true);
    setAutoBreakevenAfterTp1(true);
    setTp1Target(20);
    setTp1SellPct(40);
    setTp2Target(50);
    setTp2SellPct(35);
    setTp3Target(110);
    setTp3SellPct(25);
    setExitMode('hybrid');
    setAntiRugMinScore(session?.sleepSafeMode ? 75 : 65);
    setSpeedTier(session?.antiMevProtection ? 'anti_mev' : 'turbo');
    setMaxSlippagePct(session?.defaultSlippagePct ?? 1.5);
    setMaxEntryDeviationPct(6);
    setMode(session?.executionMode || 'paper');

    let cancelled = false;
    setAiTuning(true);
    void api
      .aiOptimizeTrader(trader.id, 30)
      .then((res) => {
        if (cancelled || userEditedRef.current) return;
        const s = res.strategy;
        setAllocatedBudgetUsd(s.allocatedBudgetUsd);
        setPerTradeMode(s.perTradeMode);
        setPerTradeValue(s.perTradeValue);
        setMaxOpenPositions(s.maxOpenPositions);
        setTpslUnit('percent');
        setSlValue(s.slValue);
        setTrailingSlEnabled(s.trailingSlEnabled);
        setAutoBreakevenAfterTp1(s.autoBreakevenAfterTp1);
        setTp1Target(s.tp1Target);
        setTp1SellPct(s.tp1SellPct);
        setTp2Target(s.tp2Target);
        setTp2SellPct(s.tp2SellPct);
        setTp3Target(s.tp3Target);
        setTp3SellPct(s.tp3SellPct);
        setExitMode(s.exitMode);
        setMaxSlippagePct(s.maxSlippagePct);
        setMaxEntryDeviationPct(s.maxEntryDeviationPct);
        setAntiRugMinScore(s.antiRugMinScore);
        setAutoCalibrated(true);
        setAiNote(isFa ? s.rationaleFa : s.rationaleEn);
        if (res.councilDecision || s.councilDecision) {
          setAiDecision(res.councilDecision || s.councilDecision || null);
        }
      })
      .catch(() => {
        // Keep account-calibrated baseline silently if AI request fails
      })
      .finally(() => {
        if (!cancelled) setAiTuning(false);
      });

    return () => {
      cancelled = true;
    };
    // Intentionally omit `session` so 12s background polling NEVER resets in-progress edits!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trader?.id, existingRule?.id, prefillFromSim]);

  const rrStats = useMemo(() => {
    const tradeUsd =
      perTradeMode === 'fixed_usd'
        ? Math.min(allocatedBudgetUsd, perTradeValue)
        : (allocatedBudgetUsd * perTradeValue) / 100;
    const totalSell = Math.max(1, tp1SellPct + tp2SellPct + tp3SellPct);
    const maxRiskUsd = tpslUnit === 'percent' ? (tradeUsd * slValue) / 100 : Math.min(tradeUsd, slValue);
    const weightedRewardUsd =
      tpslUnit === 'percent'
        ? (tradeUsd * (tp1Target * tp1SellPct + tp2Target * tp2SellPct + tp3Target * tp3SellPct)) / (100 * totalSell)
        : (tp1Target * tp1SellPct + tp2Target * tp2SellPct + tp3Target * tp3SellPct) / totalSell;
    const rr = maxRiskUsd > 0 ? weightedRewardUsd / maxRiskUsd : 0;
    return { tradeUsd, maxRiskUsd, weightedRewardUsd, rr };
  }, [allocatedBudgetUsd, perTradeMode, perTradeValue, tpslUnit, slValue, tp1Target, tp1SellPct, tp2Target, tp2SellPct, tp3Target, tp3SellPct]);

  useEffect(() => {
    if (!open || !trader) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, trader, onClose]);

  if (!open || !trader) return null;

  const unitSign = tpslUnit === 'percent' ? '%' : '$';
  const totalWalletRef =
    (session?.mainWalletBalanceUsd || 0) +
    (session?.copyVaultBalanceUsd ?? session?.vaultBalanceUsd ?? 0) +
    (session?.radarVaultBalanceUsd || 0);
  const tpSum = Math.round(tp1SellPct + tp2SellPct + tp3SellPct);

  const calcStepPreview = (target: number, sellPct: number) => {
    const principalUsd = (rrStats.tradeUsd * sellPct) / 100;
    const profitUsd =
      tpslUnit === 'percent' ? (principalUsd * target) / 100 : (target * sellPct) / 100;
    const cashOutUsd = principalUsd + profitUsd;
    return { principalUsd, profitUsd, cashOutUsd };
  };

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    markEdited();
    setTpslUnit('percent');
    setSlValue(p.sl);
    setTp1Target(p.tp1);
    setTp1SellPct(p.tp1Sell);
    setTp2Target(p.tp2);
    setTp2SellPct(p.tp2Sell);
    setTp3Target(p.tp3);
    setTp3SellPct(p.tp3Sell);
    setAntiRugMinScore(p.antiRug);
    setExitMode(p.exit);
    setAiNote(null);
  };

  const handleAiAutoConfigure = async () => {
    setAiTuning(true);
    setAiNote(null);
    setAiDecision(null);
    try {
      const res = await api.aiOptimizeTrader(trader.id, 30);
      const s = res.strategy;
      userEditedRef.current = false;
      setAllocatedBudgetUsd(s.allocatedBudgetUsd);
      setPerTradeMode(s.perTradeMode);
      setPerTradeValue(s.perTradeValue);
      setMaxOpenPositions(s.maxOpenPositions);
      setTpslUnit('percent');
      setSlValue(s.slValue);
      setTrailingSlEnabled(s.trailingSlEnabled);
      setAutoBreakevenAfterTp1(s.autoBreakevenAfterTp1);
      setTp1Target(s.tp1Target);
      setTp1SellPct(s.tp1SellPct);
      setTp2Target(s.tp2Target);
      setTp2SellPct(s.tp2SellPct);
      setTp3Target(s.tp3Target);
      setTp3SellPct(s.tp3SellPct);
      setExitMode(s.exitMode);
      setMaxSlippagePct(s.maxSlippagePct);
      setMaxEntryDeviationPct(s.maxEntryDeviationPct);
      setAntiRugMinScore(s.antiRugMinScore);
      setAutoCalibrated(true);
      setAiNote(isFa ? s.rationaleFa : s.rationaleEn);
      if (res.councilDecision || s.councilDecision) {
        setAiDecision(res.councilDecision || s.councilDecision || null);
      }
    } catch {
      setAiNote(t(lang, 'خطا در بهینه‌سازی AI — می‌توانید دستی تنظیم کنید.', 'AI tuning unavailable — adjust manually.'));
    } finally {
      setAiTuning(false);
    }
  };

  const switchUnit = (next: TpSlUnit) => {
    if (next === tpslUnit) return;
    markEdited();
    setTpslUnit(next);
    if (next === 'usd') {
      const refSize = Math.max(2, rrStats.tradeUsd);
      setSlValue(Math.max(0.5, Number((refSize * 0.15).toFixed(2))));
      setTp1Target(Math.max(0.5, Number((refSize * 0.2).toFixed(2))));
      setTp2Target(Math.max(1, Number((refSize * 0.5).toFixed(2))));
      setTp3Target(Math.max(2, Number((refSize * 1.1).toFixed(2))));
    } else {
      setSlValue(15);
      setTp1Target(20);
      setTp2Target(50);
      setTp3Target(110);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSubmit({
        traderId: trader.id,
        traderName: trader.name,
        traderAddress: trader.address,
        chain: trader.chain,
        mode,
        allocatedBudgetUsd,
        perTradeMode,
        perTradeValue,
        maxOpenPositions,
        tpslUnit,
        slValue,
        trailingSlEnabled,
        autoBreakevenAfterTp1,
        tp1Target,
        tp1SellPct,
        tp2Target,
        tp2SellPct,
        tp3Target,
        tp3SellPct,
        exitMode,
        maxSlippagePct,
        maxEntryDeviationPct,
        speedTier,
        antiRugMinScore,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const tpCards = [
    {
      key: 'TP1',
      titleFa: 'پله اول · سیو سود سریع',
      titleEn: 'TP1 · Quick Profit Lock',
      target: tp1Target,
      setTarget: (v: number) => {
        markEdited();
        setTp1Target(v);
      },
      sell: tp1SellPct,
      setSell: (v: number) => {
        markEdited();
        setTp1SellPct(v);
      },
    },
    {
      key: 'TP2',
      titleFa: 'پله دوم · رشد میانی',
      titleEn: 'TP2 · Mid Growth Exit',
      target: tp2Target,
      setTarget: (v: number) => {
        markEdited();
        setTp2Target(v);
      },
      sell: tp2SellPct,
      setSell: (v: number) => {
        markEdited();
        setTp2SellPct(v);
      },
    },
    {
      key: 'TP3',
      titleFa: 'پله سوم · اوج پامپ',
      titleEn: 'TP3 · Moonbag / Peak',
      target: tp3Target,
      setTarget: (v: number) => {
        markEdited();
        setTp3Target(v);
      },
      sell: tp3SellPct,
      setSell: (v: number) => {
        markEdited();
        setTp3SellPct(v);
      },
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/75 backdrop-blur-md sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="panel flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px] border border-[var(--line-strong)] tab-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Liquid Glass Cosmic Header */}
        <div
          className="px-5 py-4 text-white shrink-0 border-b border-white/15"
          style={{
            background:
              'linear-gradient(135deg, rgba(11, 59, 184, 0.96) 0%, rgba(16, 40, 125, 0.96) 55%, rgba(11, 18, 32, 0.98) 100%)',
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <div
                  className="flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-lg border border-white/25"
                  style={{
                    background: `linear-gradient(135deg, ${trader.avatarGradient[0]}, ${trader.avatarGradient[1]})`,
                  }}
                >
                  <Bot className="w-5 h-5" />
                </div>
                <div className="absolute -bottom-1 -end-1 ring-2 ring-slate-950 rounded-full bg-slate-950">
                  <ChainLogo chain={trader.chain} size={17} />
                </div>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-black text-white truncate">
                    {t(lang, 'تنظیم کپی‌ترید تمام‌خودکار ۲۴/۷', 'Configure 24/7 Copy-Trade Bot')}
                  </h2>
                  <span className="rounded-full bg-white/15 border border-white/25 px-2 py-0.5 text-[10px] font-black uppercase">
                    {trader.chain}
                  </span>
                </div>
                <p className="text-[11px] text-blue-100/85 truncate mt-0.5">
                  {trader.name} · <span className="num">{shortAddr(trader.address)}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSimpleView((v) => !v)}
                className="rounded-xl px-2.5 py-1.5 bg-white/12 hover:bg-white/20 text-[11px] font-black text-white transition border border-white/15"
              >
                {simpleView
                  ? t(lang, 'نمای کامل', 'Full Controls')
                  : t(lang, 'نمای ساده', 'Simple View')}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="rounded-xl p-2 bg-white/10 hover:bg-white/20 text-white transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Live Risk:Reward Preview Strip */}
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="ios-glass-stat rounded-xl py-2 px-2">
              <div className="text-[10px] text-blue-200/80">{t(lang, 'حداکثر ریسک هر ترید', 'Max Risk / Trade')}</div>
              <div className="text-xs sm:text-sm font-black text-rose-300 num">-{fmtUsd(rrStats.maxRiskUsd)}</div>
            </div>
            <div className="ios-glass-stat rounded-xl py-2 px-2">
              <div className="text-[10px] text-blue-200/80">{t(lang, 'سود هدف وزنی (۳ پله)', 'Weighted 3-TP Gain')}</div>
              <div className="text-xs sm:text-sm font-black text-emerald-300 num">+{fmtUsd(rrStats.weightedRewardUsd)}</div>
            </div>
            <div className="ios-glass-stat rounded-xl py-2 px-2">
              <div className="text-[10px] text-blue-200/80">{t(lang, 'نسبت سود به ریسک', 'Risk : Reward')}</div>
              <div className="text-xs sm:text-sm font-black text-amber-300 num">1 : {rrStats.rr.toFixed(2)}</div>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* AI Balance-Aware Auto-Tune Banner */}
          <div className="rounded-2xl border border-emerald-500/35 bg-gradient-to-l from-emerald-500/12 via-cyan-500/10 to-indigo-500/10 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-black text-main flex items-center gap-1.5 flex-wrap">
                  <Bot className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>
                    {t(lang, 'تنظیم خودکار هوشمند متناسب با حساب شما', 'Account-Calibrated AI Auto-Config')}
                  </span>
                  {autoCalibrated && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-black text-emerald-600 dark:text-emerald-300">
                      <CheckCircle2 className="w-3 h-3" />
                      {t(lang, 'پرشده بر اساس موجودی', 'Auto-filled from balance')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-sub mt-0.5 leading-relaxed">
                  {t(
                    lang,
                    `کل موجودی حساب شما (${fmtUsd(totalWalletRef)}) و تاریخچه این تریدر بررسی می‌شود تا امن‌ترین حجم خرید، حد ضرر و ۳ پله سود پر شود (همه‌چیز قابل تغییر است).`,
                    `Calibrates budget, SL & 3 profit steps to your total equity (${fmtUsd(totalWalletRef)}) and trader history (fully editable).`
                  )}
                </p>
              </div>
              <button
                type="button"
                data-testid="strategy-ai-tune-btn"
                disabled={aiTuning}
                onClick={handleAiAutoConfigure}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-md transition shrink-0 cursor-pointer"
              >
                {aiTuning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {aiTuning
                  ? t(lang, 'در حال محاسبه با AI...', 'Optimizing...')
                  : t(lang, 'تنظیم با هوش مصنوعی', 'Configure with AI')}
              </button>
            </div>
            {aiDecision ? (
              <AiCouncilVerdictCard decision={aiDecision} compact />
            ) : aiNote ? (
              <div className="rounded-xl bg-[var(--panel)] border border-emerald-500/30 px-3 py-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 leading-relaxed flex items-start gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{aiNote}</span>
              </div>
            ) : null}
          </div>

          {/* Plain-Language Live Summary Card — ZERO confusion */}
          <div className="rounded-2xl border border-blue-500/30 bg-blue-500/8 p-3.5 space-y-1.5">
            <div className="text-[11px] font-black text-blue-600 dark:text-sky-300 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0" />
              {t(lang, 'این ربات دقیقاً چه کار می‌کند؟ (ترجمه ساده تنظیمات فعلی)', 'What This Bot Actually Does (Plain Summary)')}
            </div>
            <p className="text-[11.5px] text-main font-semibold leading-relaxed">
              {isFa ? (
                <>
                  هر بار این تریدر خرید بزند، ربات معادل{' '}
                  <span className="num font-black text-blue-600 dark:text-sky-300">{fmtUsd(rrStats.tradeUsd)}</span>{' '}
                  می‌خرد (حداکثر <span className="num font-black">{maxOpenPositions}</span> معامله همزمان، با سقف بودجه{' '}
                  <span className="num font-black">{fmtUsd(allocatedBudgetUsd)}</span>). اگر قیمت{' '}
                  <span className="num font-black text-loss">
                    -{slValue}
                    {unitSign} ({fmtUsd(rrStats.maxRiskUsd)})
                  </span>{' '}
                  افت کند خودکار می‌بندد؛ و در سودهای{' '}
                  <span className="num font-black text-jade">
                    +{tp1Target}
                    {unitSign} / +{tp2Target}
                    {unitSign} / +{tp3Target}
                    {unitSign}
                  </span>{' '}
                  پله‌ای نقد می‌کند
                  {autoBreakevenAfterTp1 ? ' (بعد از پله اول ریسک معامله صفر می‌شود)' : ''}.
                </>
              ) : (
                <>
                  Each time this trader buys, your bot invests{' '}
                  <span className="num font-black">{fmtUsd(rrStats.tradeUsd)}</span> (max{' '}
                  <span className="num font-black">{maxOpenPositions}</span> open trades, cap{' '}
                  <span className="num font-black">{fmtUsd(allocatedBudgetUsd)}</span>). Exits at{' '}
                  <span className="num font-black text-loss">
                    -{slValue}
                    {unitSign}
                  </span>{' '}
                  stop-loss or scales out in 3 profit steps ({tp1Target}/{tp2Target}/{tp3Target}
                  {unitSign}).
                </>
              )}
            </p>
          </div>

          {/* Pro One-Click Presets */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-sub inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[var(--gold)]" />
              {t(lang, 'حالت آماده ریسک:', 'Quick Risk Profile:')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold surface-soft border hairline hover:border-[var(--gold)]/50 text-main transition cursor-pointer"
                >
                  {isFa ? p.fa : p.en}
                </button>
              ))}
            </div>
          </div>

          {/* 1. Isolated Budget Box */}
          <div className="rounded-2xl border border-[var(--gold)]/35 bg-[var(--gold)]/8 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-black text-main">
                {t(lang, '۱. بودجه اختصاصی و حجم هر معامله', '1. Isolated Budget & Trade Size')}
              </span>
              <span className="rounded-lg bg-[var(--panel)] border hairline px-2.5 py-1 text-[11px] font-bold text-[var(--gold)]">
                {t(lang, 'کل موجودی حساب:', 'Total Account:')} <span className="num">{fmtUsd(totalWalletRef)}</span>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex justify-between text-[11px]">
                  <span className="font-bold text-sub">{t(lang, 'حداکثر پول درگیر برای این تریدر ($)', 'Max Capital Cap ($)')}</span>
                  <span className="font-black text-[var(--gold)] num">${allocatedBudgetUsd}</span>
                </div>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  step={1}
                  value={allocatedBudgetUsd}
                  onChange={(e) => {
                    markEdited();
                    setAllocatedBudgetUsd(Math.max(1, Number(e.target.value)));
                  }}
                  className="field num w-full rounded-xl px-3 py-2 text-sm font-black"
                />
                <SmoothSlider
                  min={5}
                  max={Math.max(250, Math.min(2000, Math.round(totalWalletRef)))}
                  step={5}
                  value={Math.min(Math.max(250, Math.min(2000, Math.round(totalWalletRef))), allocatedBudgetUsd)}
                  onChange={(v) => {
                    markEdited();
                    setAllocatedBudgetUsd(v);
                    if (perTradeMode === 'fixed_usd' && perTradeValue > v) setPerTradeValue(Math.max(1, Math.round(v / 2)));
                  }}
                  accent="cobalt"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[15, 25, 50, 100, 250].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        markEdited();
                        setAllocatedBudgetUsd(v);
                        if (perTradeMode === 'fixed_usd' && perTradeValue > v) setPerTradeValue(Math.max(1, Math.round(v / 2)));
                      }}
                      className={`num rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition ${
                        allocatedBudgetUsd === v ? 'bg-[var(--gold)] text-white shadow-sm' : 'panel text-sub hover:text-main'
                      }`}
                    >
                      ${v}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-sub">{t(lang, 'مبلغ هر خرید تکی', 'Amount Per Buy')}</label>
                  <div className="flex rounded-lg panel p-0.5 text-[10px] font-extrabold">
                    <button
                      type="button"
                      onClick={() => {
                        markEdited();
                        setPerTradeMode('fixed_usd');
                        setPerTradeValue(Math.min(allocatedBudgetUsd, Math.max(5, Math.round(allocatedBudgetUsd * 0.3))));
                      }}
                      className={`rounded-md px-2 py-0.5 ${perTradeMode === 'fixed_usd' ? 'bg-[var(--gold)] text-white' : 'text-dim'}`}
                    >
                      $ {t(lang, 'دلار ثابت', 'Fixed $')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        markEdited();
                        setPerTradeMode('percent_of_budget');
                        setPerTradeValue(35);
                      }}
                      className={`rounded-md px-2 py-0.5 ${perTradeMode === 'percent_of_budget' ? 'bg-[var(--gold)] text-white' : 'text-dim'}`}
                    >
                      % {t(lang, 'درصد بودجه', '% Cap')}
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  min={1}
                  max={perTradeMode === 'percent_of_budget' ? 100 : allocatedBudgetUsd}
                  step={1}
                  value={perTradeValue}
                  onChange={(e) => {
                    markEdited();
                    setPerTradeValue(Math.max(1, Number(e.target.value)));
                  }}
                  className="field num w-full rounded-xl px-3 py-2 text-sm font-black"
                />
                <div className="flex items-center justify-between text-[11px] text-sub pt-1">
                  <span>{t(lang, 'حداکثر معامله همزمان:', 'Max concurrent trades:')}</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          markEdited();
                          setMaxOpenPositions(n);
                        }}
                        className={`num rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                          maxOpenPositions === n ? 'bg-[var(--gold)] text-white' : 'panel text-sub'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {!simpleView && (
            <>
              {/* 2. SL & 3 Take-Profits (% or $) */}
              <div className="rounded-2xl border hairline surface-soft p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <SlidersHorizontal className="h-4 w-4 text-[var(--gold)]" />
                      <span className="text-xs font-black text-main">
                        {t(lang, '۲. حد ضرر و فروش پله‌ای در سود (۳ مرحله)', '2. Stop-Loss & 3-Step Take-Profit')}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-dim mt-0.5">
                      {t(
                        lang,
                        'به جای فروش یکجا، سود در ۳ پله ذخیره می‌شود تا هم سود اولیه قفل شود و هم شانس رشدهای بزرگ حفظ بماند.',
                        'Scales out in 3 profit steps to lock early gains while keeping upside exposure.'
                      )}
                    </p>
                  </div>
                  <div className="flex rounded-xl border hairline panel p-0.5 text-[11px] font-extrabold">
                    <button
                      type="button"
                      onClick={() => switchUnit('percent')}
                      className={`rounded-lg px-3 py-1 transition ${
                        tpslUnit === 'percent' ? 'bg-[var(--gold)] text-white' : 'text-dim'
                      }`}
                    >
                      {t(lang, 'بر اساس درصد (%)', 'Percent (%)')}
                    </button>
                    <button
                      type="button"
                      onClick={() => switchUnit('usd')}
                      className={`rounded-lg px-3 py-1 transition ${
                        tpslUnit === 'usd' ? 'bg-[var(--gold)] text-white' : 'text-dim'
                      }`}
                    >
                      {t(lang, 'بر اساس دلار ($)', 'Dollar ($)')}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 space-y-1">
                    <label className="text-[11px] font-black text-loss block">
                      {t(lang, `حد ضرر خودکار (-${unitSign})`, `Auto Stop-Loss (-${unitSign})`)}
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0.5}
                      value={slValue}
                      onChange={(e) => {
                        markEdited();
                        setSlValue(Math.max(0.5, Number(e.target.value)));
                      }}
                      className="field num w-full rounded-lg px-2.5 py-1.5 text-sm font-black text-loss"
                    />
                    <p className="text-[10px] text-rose-300/90 leading-snug">
                      {t(
                        lang,
                        `اگر ضرر به -${fmtUsd(rrStats.maxRiskUsd)} رسید خودکار می‌بندد.`,
                        `Auto-closes if loss hits -${fmtUsd(rrStats.maxRiskUsd)}.`
                      )}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border hairline panel p-3">
                    <div>
                      <p className="text-[11px] font-extrabold text-main">{t(lang, 'ریسک‌فری بعد از پله ۱', 'Breakeven after TP1')}</p>
                      <p className="text-[10px] text-dim leading-snug mt-0.5">
                        {t(lang, 'بعد فروش پله اول، حد ضرر می‌آید روی قیمت خرید (صفرضرر)', 'Moves SL to entry after TP1 hits')}
                      </p>
                    </div>
                    <IosSwitch
                      checked={autoBreakevenAfterTp1}
                      onChange={(v) => {
                        markEdited();
                        setAutoBreakevenAfterTp1(v);
                      }}
                      accent="blue"
                      size="sm"
                      ariaLabel="Auto-Breakeven after TP1"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border hairline panel p-3">
                    <div>
                      <p className="text-[11px] font-extrabold text-main">{t(lang, 'حد ضرر تعقیبی (Trailing)', 'Trailing Stop-Loss')}</p>
                      <p className="text-[10px] text-dim leading-snug mt-0.5">
                        {t(lang, 'همگام با رشد قیمت بالا می‌آید تا سود نپرد', 'Follows pumps upward to lock gains')}
                      </p>
                    </div>
                    <IosSwitch
                      checked={trailingSlEnabled}
                      onChange={(v) => {
                        markEdited();
                        setTrailingSlEnabled(v);
                      }}
                      accent="emerald"
                      size="sm"
                      ariaLabel="Trailing Stop-Loss"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {tpCards.map((tp) => {
                    const preview = calcStepPreview(tp.target, tp.sell);
                    return (
                      <div key={tp.key} className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-black text-jade">
                            {isFa ? tp.titleFa : tp.titleEn}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 items-end">
                          <div className="flex flex-col justify-end">
                            <label className="text-[10px] font-bold text-sub block whitespace-nowrap">
                              {t(lang, `در سود (+${unitSign})`, `At (+${unitSign})`)}
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              min={0.5}
                              value={tp.target}
                              onChange={(e) => tp.setTarget(Math.max(0.5, Number(e.target.value)))}
                              className="field num mt-1 w-full rounded-lg px-2 py-1.5 text-xs font-black"
                            />
                          </div>
                          <div className="flex flex-col justify-end">
                            <label className="text-[10px] font-bold text-sub block whitespace-nowrap">
                              {t(lang, 'چند٪ بفروشد؟', 'Sell %')}
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={tp.sell}
                              onChange={(e) => tp.setSell(Math.max(0, Math.min(100, Number(e.target.value))))}
                              className="field num mt-1 w-full rounded-lg px-2 py-1.5 text-xs font-black"
                            />
                          </div>
                        </div>
                        <div className="rounded-lg bg-[var(--panel)]/85 border border-emerald-500/20 px-2 py-1.5 text-[10px] leading-snug text-sub">
                          {isFa ? (
                            <>
                              در <span className="num font-black text-jade">+{tp.target}{unitSign}</span>:{' '}
                              <span className="num font-black text-main">{tp.sell}%</span> معامله (
                              <span className="num font-black text-jade">{fmtUsd(preview.cashOutUsd)}</span> با{' '}
                              <span className="num font-black text-jade">+{fmtUsd(preview.profitUsd)}</span> سود) نقد می‌شود
                            </>
                          ) : (
                            <>
                              At <span className="num font-black text-jade">+{tp.target}{unitSign}</span>: sells{' '}
                              <span className="num font-black">{tp.sell}%</span> ({fmtUsd(preview.cashOutUsd)} / +{fmtUsd(preview.profitUsd)})
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-dim">
                  {t(lang, 'جمع کل فروش در ۳ پله (ایده‌آل = ۱۰۰٪):', 'Total 3-step sell allocation (ideal = 100%):')}{' '}
                  <span className={`num font-black ${tpSum === 100 ? 'text-jade' : 'text-amber'}`}>{tpSum}%</span>
                </p>
              </div>

              {/* 3. Exit Mode, Speed & Anti-Rug Shield */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border hairline surface-soft p-3.5 space-y-2.5">
                  <p className="text-xs font-black text-main">{t(lang, '۳. قانون خروج و سرعت اجرا', '3. Exit Rule & Speed')}</p>
                  <CustomSelect
                    fullWidth
                    size="sm"
                    value={exitMode}
                    onChange={(next) => {
                      markEdited();
                      setExitMode(next as ExitMode);
                    }}
                    ariaLabel={t(lang, 'حالت خروج', 'Exit Mode')}
                    options={[
                      { value: 'hybrid', label: t(lang, 'ترکیبی هوشمند (اولین از SL/3TP یا فروش تریدر)', 'Hybrid (First of SL/3TP or Trader Sell)') },
                      { value: 'custom_tpsl', label: t(lang, 'فقط طبق حد ضرر و ۳ پله سود خودم', 'Strictly My SL & 3 TPs Only') },
                      { value: 'mirror_sell', label: t(lang, 'فروش دقیقاً همزمان با خروج تریدر', 'Mirror Trader Exits Exactly') },
                    ]}
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'fast', label: 'Fast' },
                        { id: 'turbo', label: 'Turbo' },
                        { id: 'anti_mev', label: 'Anti-MEV' },
                      ] as const
                    ).map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => {
                          markEdited();
                          setSpeedTier(sp.id);
                        }}
                        className={`rounded-xl py-1.5 text-[11px] font-extrabold transition ${
                          speedTier === sp.id ? 'bg-[var(--gold)] text-white shadow-sm' : 'panel text-sub hover:text-main'
                        }`}
                      >
                        {sp.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border hairline surface-soft p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-jade" />
                    <p className="text-xs font-black text-main">{t(lang, '۴. سپر ضداسکم و فیلتر خرید', '4. Anti-Rug & Entry Guard')}</p>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-sub block">{t(lang, 'نمره امنیت', 'Min Safety')}</label>
                      <input
                        type="number"
                        min={0}
                        max={95}
                        value={antiRugMinScore}
                        onChange={(e) => {
                          markEdited();
                          setAntiRugMinScore(Number(e.target.value));
                        }}
                        className="field num mt-1 w-full rounded-lg px-2 py-1.5 text-xs font-bold"
                      />
                      <span className="text-[9.5px] text-dim block mt-0.5">{t(lang, 'از ۱۰۰ امتیاز', 'Out of 100')}</span>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-sub block">{t(lang, 'اسلیپیج %', 'Slippage %')}</label>
                      <input
                        type="number"
                        step="0.5"
                        min={0.2}
                        max={15}
                        value={maxSlippagePct}
                        onChange={(e) => {
                          markEdited();
                          setMaxSlippagePct(Number(e.target.value));
                        }}
                        className="field num mt-1 w-full rounded-lg px-2 py-1.5 text-xs font-bold"
                      />
                      <span className="text-[9.5px] text-dim block mt-0.5">{t(lang, 'نوسان مجاز خرید', 'Max price gap')}</span>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-sub block">{t(lang, 'جهش مجاز %', 'Max Chase %')}</label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={maxEntryDeviationPct}
                        onChange={(e) => {
                          markEdited();
                          setMaxEntryDeviationPct(Number(e.target.value));
                        }}
                        className="field num mt-1 w-full rounded-lg px-2 py-1.5 text-xs font-bold"
                      />
                      <span className="text-[9.5px] text-dim block mt-0.5">{t(lang, 'پامپ شد نخر', 'Skip late pump')}</span>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* 4. Execution Mode */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border hairline surface-soft px-4 py-3">
            <div>
              <p className="text-xs font-black text-main">{t(lang, 'حالت اجرای ربات ۲۴/۷', '24/7 Bot Execution Mode')}</p>
              <p className="text-[11px] text-dim">
                {mode === 'paper'
                  ? t(lang, 'تمرین زنده با دیتای واقعی بازار (بدون ریسک مالی)', 'Live market data with zero financial risk')
                  : t(lang, 'اجرای واقعی از طریق خزانه هوشمند ایزوله (Smart Vault)', 'Live on-chain execution via Personal Smart Vault')}
              </p>
            </div>
            <div className="flex rounded-xl border hairline panel p-0.5 text-[11px] font-extrabold">
              <button
                type="button"
                onClick={() => {
                  markEdited();
                  setMode('paper');
                }}
                className={`rounded-lg px-3 py-1.5 ${mode === 'paper' ? 'bg-[var(--gold)] text-white' : 'text-dim'}`}
              >
                {t(lang, 'تمرین زنده (Paper)', 'Live Paper')}
              </button>
              <button
                type="button"
                onClick={() => {
                  markEdited();
                  setMode('live_vault');
                }}
                className={`rounded-lg px-3 py-1.5 ${mode === 'live_vault' ? 'bg-emerald-500 text-white' : 'text-dim'}`}
              >
                {t(lang, 'خزانه واقعی (Vault)', 'Live Vault')}
              </button>
            </div>
          </div>
        </div>

        {/* Footer CTA */}
        <div className="flex items-center justify-between gap-3 border-t hairline px-5 py-4 shrink-0">
          <div className="hidden text-[11px] text-sub sm:block">
            <span className="inline-flex items-center gap-1 font-bold text-jade">
              <Zap className="h-3.5 w-3.5" />
              {t(lang, 'پس از فعال‌سازی می‌توانید گوشی و اینترنت را خاموش کنید', 'Runs 24/7 on Cloudflare Edge even when offline')}
            </span>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <button type="button" onClick={onClose} className="btn-ghost rounded-2xl px-4 py-2.5 text-xs font-bold">
              {t(lang, 'انصراف', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="btn-gold flex flex-1 items-center justify-center gap-2 rounded-2xl px-6 py-2.5 text-xs disabled:opacity-50 sm:flex-initial"
            >
              <Bot className="h-4 w-4" />
              {saving
                ? t(lang, 'در حال فعال‌سازی...', 'Activating...')
                : t(lang, 'استارت ربات کپی‌ترید ۲۴/۷', 'Start 24/7 Copy-Trade Bot')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
