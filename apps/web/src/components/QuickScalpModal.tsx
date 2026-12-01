import React, { useEffect, useState } from 'react';
import { Loader2, ShieldCheck, Sparkles, X, Zap } from 'lucide-react';
import type { DexMemeToken, TpSlUnit } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import { fmtTokenPrice, fmtUsd } from '../lib/format';
import { ChainLogo } from './BrandLogos';
import { CoinIcon } from './CoinIcon';
import { SmoothSlider } from './SmoothSlider';
import { IosSwitch } from './IosSwitch';

interface Props {
  open: boolean;
  lang: Lang;
  token: DexMemeToken | null;
  vaultFreeUsd: number;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}

export const QuickScalpModal: React.FC<Props> = ({ open, lang, token, vaultFreeUsd, onClose, onSubmit }) => {
  const [amountUsd, setAmountUsd] = useState<number>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_scalp_prefs_v1') || '{}');
      return typeof p.amountUsd === 'number' ? p.amountUsd : 10;
    } catch {
      return 10;
    }
  });
  const [tpslUnit, setTpslUnit] = useState<TpSlUnit>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_scalp_prefs_v1') || '{}');
      return p.tpslUnit === 'usd' ? 'usd' : 'percent';
    } catch {
      return 'percent';
    }
  });
  const [slValue, setSlValue] = useState<number>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_scalp_prefs_v1') || '{}');
      return typeof p.slValue === 'number' ? p.slValue : 15;
    } catch {
      return 15;
    }
  });
  const [tp1Target, setTp1Target] = useState<number>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_scalp_prefs_v1') || '{}');
      return typeof p.tp1Target === 'number' ? p.tp1Target : 25;
    } catch {
      return 25;
    }
  });
  const [tp2Target, setTp2Target] = useState<number>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_scalp_prefs_v1') || '{}');
      return typeof p.tp2Target === 'number' ? p.tp2Target : 60;
    } catch {
      return 60;
    }
  });
  const [tp3Target, setTp3Target] = useState<number>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_scalp_prefs_v1') || '{}');
      return typeof p.tp3Target === 'number' ? p.tp3Target : 120;
    } catch {
      return 120;
    }
  });
  const [trailingSlEnabled, setTrailingSlEnabled] = useState<boolean>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_scalp_prefs_v1') || '{}');
      return typeof p.trailingSlEnabled === 'boolean' ? p.trailingSlEnabled : true;
    } catch {
      return true;
    }
  });
  const [autoBreakevenAfterTp1, setAutoBreakevenAfterTp1] = useState<boolean>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('dollarino_scalp_prefs_v1') || '{}');
      return typeof p.autoBreakevenAfterTp1 === 'boolean' ? p.autoBreakevenAfterTp1 : true;
    } catch {
      return true;
    }
  });
  const [busy, setBusy] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiHint, setAiHint] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        'dollarino_scalp_prefs_v1',
        JSON.stringify({
          amountUsd,
          tpslUnit,
          slValue,
          tp1Target,
          tp2Target,
          tp3Target,
          trailingSlEnabled,
          autoBreakevenAfterTp1,
        })
      );
    } catch {
      // ignore
    }
  }, [amountUsd, tpslUnit, slValue, tp1Target, tp2Target, tp3Target, trailingSlEnabled, autoBreakevenAfterTp1]);

  useEffect(() => {
    if (!open || !token) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, token, onClose]);

  if (!open || !token) return null;

  const sign = tpslUnit === 'percent' ? '%' : '$';

  const handleBuy = async () => {
    setBusy(true);
    try {
      await onSubmit({
        chain: token.chain,
        tokenAddress: token.tokenAddress,
        tokenSymbol: token.symbol,
        tokenName: token.name,
        tokenImage: token.imageUrl,
        pairAddress: token.pairAddress,
        priceUsd: token.priceUsd,
        liquidityUsd: token.liquidityUsd,
        amountUsd,
        tpslUnit,
        slValue,
        tp1Target,
        tp1SellPct: 40,
        tp2Target,
        tp2SellPct: 35,
        tp3Target,
        tp3SellPct: 25,
        trailingSlEnabled,
        autoBreakevenAfterTp1,
        antiRugMinScore: 40,
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleAiTuneScalp = async () => {
    setAiLoading(true);
    setAiHint(null);
    try {
      const res = await api.analyzeWithAi({ entityType: 'token', token });
      const rec = res.analysis.recommendedScalp;
      if (rec) {
        setTpslUnit('percent');
        setAmountUsd(rec.amountUsd);
        setSlValue(rec.slPct);
        setTp1Target(rec.tp1Pct);
        setTp2Target(rec.tp2Pct);
        setTp3Target(rec.tp3Pct);
        setTrailingSlEnabled(rec.trailingSlEnabled);
        setAutoBreakevenAfterTp1(rec.autoBreakevenAfterTp1);
      }
      setAiHint(lang === 'fa' ? res.analysis.headlineFa : res.analysis.headlineEn);
    } catch {
      setAiHint(t(lang, 'خطا در تحلیل AI', 'AI sizing failed'));
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/70 backdrop-blur-md sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="panel w-full max-w-md rounded-t-[28px] p-5 sm:rounded-[28px] border border-[var(--line-strong)] tab-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="relative">
              <CoinIcon symbol={token.symbol} imageUrl={token.imageUrl} size={42} />
              <div className="absolute -bottom-1 -end-1 ring-2 ring-[var(--panel)] rounded-full">
                <ChainLogo chain={token.chain} size={17} />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black text-main">
                  {t(lang, 'اسکلپ سریع', 'Quick Scalp')} {token.symbol}
                </h3>
                <span className="rounded-md bg-[var(--gold)]/15 px-1.5 py-0.5 text-[10px] font-black text-[var(--gold)] uppercase">
                  {token.chain === 'solana' ? 'SOL' : token.chain}
                </span>
              </div>
              <p className="num text-xs text-dim">{fmtTokenPrice(token.priceUsd)}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost rounded-xl p-2 text-dim">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          {/* AI Quick Scalp Auto-Sizer */}
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/8 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                {t(lang, 'چیدمان هوشمند حجم و SL/TP متناسب با موجودی', 'Balance-Aware AI Scalp Sizing')}
              </span>
              <button
                type="button"
                disabled={aiLoading}
                onClick={handleAiTuneScalp}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black inline-flex items-center gap-1 transition cursor-pointer shrink-0"
              >
                {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                {t(lang, 'تنظیم AI', 'AI Tune')}
              </button>
            </div>
            {aiHint && (
              <div className="text-[11px] font-semibold text-main leading-snug flex items-start gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                <span>{aiHint}</span>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-extrabold text-sub">{t(lang, 'مبلغ خرید از خزانه ($)', 'Scalp Amount ($)')}</span>
              <span className="text-[11px] text-dim">
                {t(lang, 'آزاد خزانه:', 'Vault free:')} <strong className="num text-main">{fmtUsd(vaultFreeUsd)}</strong>
              </span>
            </div>
            <input
              type="number"
              min={1}
              max={Math.max(1, vaultFreeUsd)}
              value={amountUsd}
              onChange={(e) => setAmountUsd(Math.max(1, Number(e.target.value)))}
              className="field num w-full rounded-xl px-3 py-2.5 text-sm font-black"
            />
            <div className="mt-2">
              <SmoothSlider
                min={5}
                max={Math.max(50, Math.min(200, Math.floor(vaultFreeUsd || 50)))}
                step={5}
                value={amountUsd}
                onChange={setAmountUsd}
                accent="cobalt"
              />
            </div>
            <div className="mt-2 flex gap-1.5">
              {[5, 10, 25, 50].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setAmountUsd(v)}
                  className={`num flex-1 rounded-xl py-1.5 text-xs font-extrabold transition ${
                    amountUsd === v ? 'bg-[var(--gold)] text-white shadow-sm' : 'surface-soft text-sub hover:text-main'
                  }`}
                >
                  ${v}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-sub">{t(lang, 'تنظیم SL و ۳ حد سود', 'Auto SL & 3 TPs')}</span>
            <div className="flex rounded-xl border hairline surface-soft p-0.5 text-[11px] font-black">
              <button
                type="button"
                onClick={() => {
                  setTpslUnit('percent');
                  setSlValue(15);
                  setTp1Target(25);
                  setTp2Target(60);
                  setTp3Target(120);
                }}
                className={`rounded-lg px-2.5 py-0.5 ${tpslUnit === 'percent' ? 'bg-[var(--gold)] text-white' : 'text-dim'}`}
              >
                %
              </button>
              <button
                type="button"
                onClick={() => {
                  setTpslUnit('usd');
                  setSlValue(Number((amountUsd * 0.15).toFixed(2)));
                  setTp1Target(Number((amountUsd * 0.25).toFixed(2)));
                  setTp2Target(Number((amountUsd * 0.6).toFixed(2)));
                  setTp3Target(Number((amountUsd * 1.2).toFixed(2)));
                }}
                className={`rounded-lg px-2.5 py-0.5 ${tpslUnit === 'usd' ? 'bg-[var(--gold)] text-white' : 'text-dim'}`}
              >
                $
              </button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className="text-[10px] font-black text-loss">SL (-{sign})</label>
              <input
                type="number"
                step="0.5"
                value={slValue}
                onChange={(e) => setSlValue(Math.max(0.5, Number(e.target.value)))}
                className="field num mt-1 w-full rounded-xl px-2 py-1.5 text-xs font-bold text-loss"
              />
            </div>
            <div>
              <label className="text-[10px] font-black text-jade">TP1 (+{sign})</label>
              <input
                type="number"
                step="0.5"
                value={tp1Target}
                onChange={(e) => setTp1Target(Math.max(0.5, Number(e.target.value)))}
                className="field num mt-1 w-full rounded-xl px-2 py-1.5 text-xs font-bold text-jade"
              />
            </div>
            <div>
              <label className="text-[10px] font-black text-jade">TP2 (+{sign})</label>
              <input
                type="number"
                step="0.5"
                value={tp2Target}
                onChange={(e) => setTp2Target(Math.max(0.5, Number(e.target.value)))}
                className="field num mt-1 w-full rounded-xl px-2 py-1.5 text-xs font-bold text-jade"
              />
            </div>
            <div>
              <label className="text-[10px] font-black text-jade">TP3 (+{sign})</label>
              <input
                type="number"
                step="0.5"
                value={tp3Target}
                onChange={(e) => setTp3Target(Math.max(0.5, Number(e.target.value)))}
                className="field num mt-1 w-full rounded-xl px-2 py-1.5 text-xs font-bold text-jade"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="flex items-center justify-between gap-2 surface-soft rounded-xl p-2.5">
              <span className="font-bold text-main text-[11px]">{t(lang, 'حد ضرر متحرک', 'Trailing SL')}</span>
              <IosSwitch
                checked={trailingSlEnabled}
                onChange={setTrailingSlEnabled}
                accent="emerald"
                size="sm"
                ariaLabel="Trailing SL"
              />
            </div>
            <div className="flex items-center justify-between gap-2 surface-soft rounded-xl p-2.5">
              <span className="font-bold text-main text-[11px]">{t(lang, 'ریسک‌فری بعد TP1', 'Breakeven TP1')}</span>
              <IosSwitch
                checked={autoBreakevenAfterTp1}
                onChange={setAutoBreakevenAfterTp1}
                accent="blue"
                size="sm"
                ariaLabel="Auto Breakeven"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-emerald-500/12 border border-emerald-500/25 p-2.5 text-[11px] font-bold text-jade">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              {t(
                lang,
                `اسکن ضداسکم قبل از ورود فعال است (امتیاز فعلی: ${token.safetyScore}/100)`,
                `Pre-trade Anti-Rug shield armed (Score: ${token.safetyScore}/100)`
              )}
            </span>
          </div>

          <button
            type="button"
            disabled={busy || amountUsd > vaultFreeUsd}
            onClick={() => void handleBuy()}
            className="w-full btn-gold py-3 rounded-2xl text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 disabled:cursor-not-allowed disabled:saturate-50"
          >
            <Zap className="w-4 h-4" />
            {busy
              ? t(lang, 'در حال اجرای اسکلپ و اسکن امنیتی...', 'Scanning & Executing Scalp...')
              : t(lang, `اجرای اسکلپ سریع ($${amountUsd})`, `Execute Quick Scalp ($${amountUsd})`)}
          </button>
        </div>
      </div>
    </div>
  );
};
