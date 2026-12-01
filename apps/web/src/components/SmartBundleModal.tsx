import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Layers, ShieldCheck, Sparkles, X, Zap } from 'lucide-react';
import type { SmartTrader } from '@dollarino/core';
import { t, type Lang } from '../i18n';
import { fmtSignedPct, fmtUsd } from '../lib/format';
import { ChainBadge } from './CoinIcon';
import { SmoothSlider } from './SmoothSlider';

interface SmartBundleModalProps {
  open: boolean;
  lang: Lang;
  traders: SmartTrader[];
  vaultFreeUsd: number;
  onClose: () => void;
  onActivateBundle: (
    allocations: Array<{
      trader: SmartTrader;
      budgetUsd: number;
      perTradeUsd: number;
      slValue: number;
      tp1: number;
      tp2: number;
      tp3: number;
    }>
  ) => Promise<void>;
}

type RiskTier = 'conservative' | 'balanced' | 'alpha';

export const SmartBundleModal: React.FC<SmartBundleModalProps> = ({
  open,
  lang,
  traders,
  vaultFreeUsd,
  onClose,
  onActivateBundle,
}) => {
  const [totalBudget, setTotalBudget] = useState<number>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_bundle_prefs_v1') || '{}');
      if (typeof p.totalBudget === 'number' && p.totalBudget >= 30) return p.totalBudget;
    } catch {
      // ignore
    }
    return Math.min(90, Math.max(30, Math.floor(vaultFreeUsd * 0.6) || 60));
  });
  const [tier, setTier] = useState<RiskTier>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_bundle_prefs_v1') || '{}');
      if (p.tier === 'conservative' || p.tier === 'balanced' || p.tier === 'alpha') return p.tier;
    } catch {
      // ignore
    }
    return 'balanced';
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('dollarino_bundle_prefs_v1', JSON.stringify({ totalBudget, tier }));
    } catch {
      // ignore
    }
  }, [totalBudget, tier]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const selectedBundle = useMemo(() => {
    const safePool = traders
      .filter((tr) => tr.copyability?.isCopyable !== false && tr.copyability?.mevBotRisk !== 'high')
      .sort((a, b) => (b.copyability?.score ?? 80) - (a.copyability?.score ?? 80));
    const chosen: SmartTrader[] = [];
    const usedChains = new Set<string>();
    for (const tr of safePool) {
      if (chosen.length >= 3) break;
      if (!usedChains.has(tr.chain)) {
        chosen.push(tr);
        usedChains.add(tr.chain);
      }
    }
    for (const tr of safePool) {
      if (chosen.length >= 3) break;
      if (!chosen.includes(tr)) chosen.push(tr);
    }

    const weights = chosen.length === 3 ? [0.4, 0.35, 0.25] : chosen.map(() => 1 / Math.max(1, chosen.length));
    const profile =
      tier === 'conservative'
        ? { sl: 9, tp1: 20, tp2: 45, tp3: 90, split: 0.35 }
        : tier === 'balanced'
          ? { sl: 12, tp1: 30, tp2: 65, tp3: 140, split: 0.45 }
          : { sl: 18, tp1: 45, tp2: 110, tp3: 240, split: 0.55 };

    return chosen.map((trader, idx) => {
      const budgetUsd = Math.max(10, Math.round(totalBudget * weights[idx]));
      const perTradeUsd = Math.max(5, Math.round(budgetUsd * profile.split));
      return {
        trader,
        weightPct: Math.round(weights[idx] * 100),
        budgetUsd,
        perTradeUsd,
        slValue: profile.sl,
        tp1: profile.tp1,
        tp2: profile.tp2,
        tp3: profile.tp3,
      };
    });
  }, [traders, totalBudget, tier]);

  if (!open) return null;

  const handleLaunch = async () => {
    if (selectedBundle.length === 0) return;
    setBusy(true);
    try {
      await onActivateBundle(selectedBundle);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      dir={lang === 'fa' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-elevated w-full max-w-2xl rounded-[28px] p-5 sm:p-6 my-auto animate-fade-up">
        <div className="flex items-start justify-between gap-3 pb-4 border-b hairline">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-blue-600/25">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-main">
                {t(lang, 'ساخت سبد هوشمند چندتریدری (Smart Bundle)', 'Smart Multi-Trader Portfolio Bundle')}
              </h3>
              <p className="text-xs text-sub mt-0.5">
                {t(
                  lang,
                  'تقسیم خودکار سرمایه بین ۳ تریدر برتر ضد-MEV در شبکه‌های مختلف با ۱ کلیک',
                  'Auto-diversify across the top 3 Anti-MEV verified multi-chain smart wallets in 1 click'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full surface-soft flex items-center justify-center text-sub hover:text-main"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-main">
                {t(lang, 'کل بودجه سبد هوشمند (از خزانه آزاد)', 'Total Bundle Capital')}
              </span>
              <span className="font-extrabold text-[var(--gold)] num">{fmtUsd(totalBudget)}</span>
            </div>
            <SmoothSlider
              value={totalBudget}
              min={30}
              max={Math.max(120, Math.round(vaultFreeUsd || 200))}
              step={10}
              accent="cobalt"
              onChange={setTotalBudget}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'conservative', fa: 'محافظه‌کار (SL -9%)', en: 'Conservative' },
                { id: 'balanced', fa: 'متعادل (SL -12%)', en: 'Balanced' },
                { id: 'alpha', fa: 'آلفا پرریسک (SL -18%)', en: 'High-Alpha' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTier(opt.id)}
                className={`py-2.5 px-3 rounded-xl text-xs font-extrabold transition ${
                  tier === opt.id ? 'tab-pill-active shadow-sm' : 'surface-soft text-sub hover:text-main'
                }`}
              >
                {t(lang, opt.fa, opt.en)}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            {selectedBundle.map((item) => (
              <div key={item.trader.id} className="surface-soft rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-600/15 text-blue-800 dark:text-sky-300 font-extrabold text-xs flex items-center justify-center num">
                    {item.weightPct}%
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-extrabold text-main">{item.trader.name}</span>
                      <ChainBadge chain={item.trader.chain} />
                      <span className="text-[10px] font-bold text-jade inline-flex items-center gap-0.5">
                        <ShieldCheck className="w-3 h-3" /> Safe
                      </span>
                    </div>
                    <div className="text-[11px] text-sub mt-0.5 num">
                      ROI 30D: <b className="text-jade">{fmtSignedPct(item.trader.pnl30dPct)}</b> · WR:{' '}
                      <b>{item.trader.winRatePct}%</b> · SL -{item.slValue}% / TP +{item.tp1}/{item.tp2}/{item.tp3}%
                    </div>
                  </div>
                </div>
                <div className="text-end num">
                  <div className="text-sm font-extrabold text-main">{fmtUsd(item.budgetUsd)}</div>
                  <div className="text-[11px] text-sub">
                    {t(lang, `ورودی ${fmtUsd(item.perTradeUsd)}`, `${fmtUsd(item.perTradeUsd)} / trade`)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 pt-4 border-t hairline flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-sub flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            {t(lang, '۳ ربات با ضد-راگ، تریلینگ استاپ و ریسک‌فری خودکار فعال می‌شوند.', 'Activates 3 diversified Anti-Rug bots with Trailing SL & Auto-Breakeven.')}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost px-4 py-2.5 rounded-xl text-xs font-bold">
              {t(lang, 'انصراف', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={busy || selectedBundle.length === 0}
              onClick={handleLaunch}
              className="btn-gold px-5 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Zap className="w-4 h-4" />
              {busy
                ? t(lang, 'در حال فعال‌سازی ۳ ربات...', 'Activating 3 Bots...')
                : t(lang, `فعال‌سازی سبد (${fmtUsd(totalBudget)})`, `Launch Bundle (${fmtUsd(totalBudget)})`)}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
