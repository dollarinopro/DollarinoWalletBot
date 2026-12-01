import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  Calculator,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  TrendingUp,
  X,
} from 'lucide-react';
import { t, type Lang } from '../i18n';
import { IosSwitch } from './IosSwitch';
import { formatTomanExact, formatTomanSmart, useToman } from './TomanContext';

const COINS = [
  { id: 'USDT', label: 'USDT / دلار' },
  { id: 'BTC', label: 'BTC' },
  { id: 'ETH', label: 'ETH' },
  { id: 'SOL', label: 'SOL' },
  { id: 'BNB', label: 'BNB' },
  { id: 'TON', label: 'TON' },
] as const;

export const CurrencyCalculatorModal: React.FC<{ lang: Lang }> = ({ lang }) => {
  const isFa = lang === 'fa';
  const {
    showToman,
    setShowToman,
    usdtToman,
    liveUsdtToman,
    customRate,
    setCustomRate,
    rate,
    loadingRate,
    refreshRate,
    calculatorOpen,
    setCalculatorOpen,
  } = useToman();

  const [tab, setTab] = useState<'convert' | 'pnl'>('convert');
  const [selectedCoin, setSelectedCoin] = useState<string>('USDT');
  const [coinAmountStr, setCoinAmountStr] = useState<string>('100');
  const [tomanAmountStr, setTomanAmountStr] = useState<string>(() =>
    String(Math.round(100 * usdtToman))
  );
  const [lastEdited, setLastEdited] = useState<'coin' | 'toman'>('coin');
  const [customRateInput, setCustomRateInput] = useState<string>(customRate ? String(customRate) : '');
  const [copied, setCopied] = useState(false);

  // PnL Simulator tab state
  const [capitalUsd, setCapitalUsd] = useState<string>('100');
  const [roiPct, setRoiPct] = useState<string>('25');

  const coinUsdPrice = useMemo(() => {
    if (selectedCoin === 'USDT') return 1;
    return rate?.cryptoUsdPrices?.[selectedCoin] ?? (
      selectedCoin === 'BTC' ? 91500 :
      selectedCoin === 'ETH' ? 3142 :
      selectedCoin === 'SOL' ? 186.4 :
      selectedCoin === 'BNB' ? 624.2 :
      selectedCoin === 'TON' ? 5.42 : 1
    );
  }, [selectedCoin, rate]);

  const effectiveCoinAmount = useMemo(() => {
    if (lastEdited === 'coin') {
      const v = Number(coinAmountStr.replace(/,/g, ''));
      return Number.isFinite(v) && v >= 0 ? v : 0;
    }
    const tm = Number(tomanAmountStr.replace(/,/g, ''));
    if (!Number.isFinite(tm) || tm <= 0 || usdtToman <= 0 || coinUsdPrice <= 0) return 0;
    return tm / (usdtToman * coinUsdPrice);
  }, [lastEdited, coinAmountStr, tomanAmountStr, usdtToman, coinUsdPrice]);

  const effectiveUsd = effectiveCoinAmount * coinUsdPrice;
  const effectiveToman = Math.round(effectiveUsd * usdtToman);
  const effectiveRial = effectiveToman * 10;

  const pnlStats = useMemo(() => {
    const cap = Math.max(0, Number(capitalUsd.replace(/,/g, '')) || 0);
    const pct = Number(roiPct) || 0;
    const profitUsd = (cap * pct) / 100;
    const finalUsd = cap + profitUsd;
    return { cap, pct, profitUsd, finalUsd };
  }, [capitalUsd, roiPct]);

  if (!calculatorOpen) return null;

  const applyCoinAmount = (val: string) => {
    setLastEdited('coin');
    setCoinAmountStr(val);
    const num = Number(val.replace(/,/g, ''));
    if (Number.isFinite(num) && num >= 0) {
      setTomanAmountStr(String(Math.round(num * coinUsdPrice * usdtToman)));
    }
  };

  const applyTomanAmount = (val: string) => {
    setLastEdited('toman');
    setTomanAmountStr(val);
    const num = Number(val.replace(/,/g, ''));
    if (Number.isFinite(num) && num >= 0 && usdtToman > 0 && coinUsdPrice > 0) {
      const cAmt = num / (usdtToman * coinUsdPrice);
      setCoinAmountStr(cAmt >= 1 ? cAmt.toFixed(2) : cAmt.toFixed(6));
    }
  };

  const handleCopy = () => {
    const summary = `${effectiveCoinAmount.toFixed(selectedCoin === 'USDT' ? 2 : 4)} ${selectedCoin} = $${effectiveUsd.toFixed(2)} = ${effectiveToman.toLocaleString('en-US')} Toman (USDT @ ${usdtToman.toLocaleString('en-US')})`;
    void navigator.clipboard?.writeText(summary);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return createPortal(
    <div
      dir={isFa ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-3 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCalculatorOpen(false);
      }}
    >
      <div className="panel w-full max-w-xl rounded-[28px] p-4 sm:p-6 border border-blue-500/30 shadow-2xl space-y-4 my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-emerald-500 text-white grid place-items-center shadow-lg shrink-0">
              <Calculator className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-main truncate">
                {t(lang, 'ماشین‌حساب ارزی آنلاین دلارینو (تتر ⇄ تومان)', 'Dollarino Live Currency & Toman Calculator')}
              </h2>
              <div className="flex items-center gap-2 flex-wrap text-[10.5px] text-sub mt-0.5">
                <span className="inline-flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 live-dot" />
                  {isFa ? rate?.sourceNameFa || 'نرخ آنلاین تتر (مرجع ارزدیجیتال)' : rate?.sourceNameEn || 'Live USDT/IRT Rate'}
                </span>
                <a
                  href={rate?.arzdigitalUrl || 'https://arzdigital.com/coins/tether/'}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-blue-500 hover:underline font-bold"
                >
                  <span>arzdigital.com</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCalculatorOpen(false)}
            aria-label="Close"
            className="h-9 w-9 rounded-xl surface-soft grid place-items-center text-sub hover:text-main cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Tether Rate Banner */}
        <div className="rounded-2xl p-3.5 bg-gradient-to-r from-emerald-500/12 via-blue-500/10 to-indigo-500/12 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <div className="text-[10px] font-bold text-dim">
              {customRate
                ? t(lang, 'نرخ دستی فعال (تتر به تومان)', 'Custom Override Rate Active')
                : t(lang, 'قیمت لحظه‌ای هر تتر (USDT)', 'Live 1 USDT Rate')}
            </div>
            <div className="flex items-baseline gap-2 mt-0.5 flex-wrap">
              <span className="num text-xl sm:text-2xl font-black text-main">
                {usdtToman.toLocaleString('en-US')}
              </span>
              <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-300">
                {t(lang, 'تومان', 'IRT')}
              </span>
              {rate && (
                <span
                  dir="ltr"
                  className={`num text-[10.5px] font-black px-2 py-0.5 rounded-full ${
                    rate.change24hPct >= 0
                      ? 'bg-emerald-500/18 text-emerald-600 dark:text-emerald-300'
                      : 'bg-rose-500/18 text-rose-600 dark:text-rose-300'
                  }`}
                >
                  {rate.change24hPct >= 0 ? '+' : ''}
                  {rate.change24hPct}%
                </span>
              )}
            </div>
            {rate && (
              <div className="text-[10px] text-dim num mt-1">
                {t(
                  lang,
                  `کف ۲۴ساعت: ${rate.low24hToman.toLocaleString('en-US')} · سقف ۲۴ساعت: ${rate.high24hToman.toLocaleString('en-US')} ت`,
                  `24h Low: ${rate.low24hToman.toLocaleString('en-US')} · High: ${rate.high24hToman.toLocaleString('en-US')} IRT`
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={loadingRate}
            onClick={() => {
              setCustomRate(null);
              setCustomRateInput('');
              void refreshRate(true);
            }}
            className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingRate ? 'animate-spin' : ''}`} />
            {t(lang, 'بروزرسانی آنلاین', 'Refresh Live')}
          </button>
        </div>

        {/* Mode Tabs: Converter vs Trade Profit Calculator */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl surface-soft border hairline">
          <button
            type="button"
            onClick={() => setTab('convert')}
            className={`py-2 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
              tab === 'convert' ? 'bg-blue-600 text-white shadow-sm' : 'text-sub hover:text-main'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            {t(lang, 'تبدیل ارز ⇄ تومان', 'Currency Converter')}
          </button>
          <button
            type="button"
            onClick={() => setTab('pnl')}
            className={`py-2 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
              tab === 'pnl' ? 'bg-emerald-600 text-white shadow-sm' : 'text-sub hover:text-main'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            {t(lang, 'محاسبه سود و زیان تومانی', 'Trade PnL in Toman')}
          </button>
        </div>

        {tab === 'convert' ? (
          <div className="space-y-3.5">
            {/* Coin Quick Selector */}
            <div className="flex flex-wrap items-center gap-1.5">
              {COINS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCoin(c.id);
                    setLastEdited('coin');
                  }}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black transition cursor-pointer border ${
                    selectedCoin === c.id
                      ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                      : 'surface-soft border-transparent text-sub hover:text-main'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Two-Way Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="surface-soft rounded-2xl p-3 border hairline block">
                <div className="flex items-center justify-between text-[11px] font-bold text-sub">
                  <span>{t(lang, `مقدار ${selectedCoin}`, `${selectedCoin} Amount`)}</span>
                  <span className="num text-[10px] text-dim">1 {selectedCoin} = ${coinUsdPrice.toLocaleString('en-US')}</span>
                </div>
                <input
                  type="number"
                  min={0}
                  step="any"
                  dir="ltr"
                  value={lastEdited === 'coin' ? coinAmountStr : effectiveCoinAmount.toFixed(selectedCoin === 'USDT' ? 2 : 5)}
                  onChange={(e) => applyCoinAmount(e.target.value)}
                  className="w-full bg-transparent text-lg font-black num text-main outline-none mt-1.5"
                />
              </label>

              <label className="surface-soft rounded-2xl p-3 border border-emerald-500/30 block">
                <div className="flex items-center justify-between text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
                  <span>{t(lang, 'معادل به تومان (IRT)', 'Equivalent in Toman')}</span>
                  <span className="num text-[10px] text-dim">{formatTomanSmart(effectiveUsd, usdtToman, { compact: true, lang })}</span>
                </div>
                <input
                  type="number"
                  min={0}
                  step="10000"
                  dir="ltr"
                  value={lastEdited === 'toman' ? tomanAmountStr : String(effectiveToman)}
                  onChange={(e) => applyTomanAmount(e.target.value)}
                  className="w-full bg-transparent text-lg font-black num text-main outline-none mt-1.5"
                />
              </label>
            </div>

            {/* Quick Presets */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold text-dim">{t(lang, 'سریع دلاری:', 'Quick USD:')}</span>
                {[10, 50, 100, 500, 1000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setSelectedCoin('USDT');
                      applyCoinAmount(String(v));
                    }}
                    className="px-2.5 py-1 rounded-lg surface-soft hover:border-[var(--line-strong)] border border-transparent text-[11px] font-black num text-main cursor-pointer"
                  >
                    ${v}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold text-dim">{t(lang, 'سریع تومانی:', 'Quick Toman:')}</span>
                {[
                  { v: 1_000_000, lbl: '۱ میلیون' },
                  { v: 10_000_000, lbl: '۱۰ میلیون' },
                  { v: 50_000_000, lbl: '۵۰ میلیون' },
                  { v: 100_000_000, lbl: '۱۰۰ میلیون' },
                ].map((p) => (
                  <button
                    key={p.v}
                    type="button"
                    onClick={() => applyTomanAmount(String(p.v))}
                    className="px-2.5 py-1 rounded-lg surface-soft hover:border-[var(--line-strong)] border border-transparent text-[11px] font-extrabold text-main cursor-pointer"
                  >
                    {p.lbl}
                  </button>
                ))}
              </div>
            </div>

            {/* Result Summary Card — Crisp Theme-Native Contrast in Both Light & Dark Modes */}
            <div className="rounded-2xl p-3.5 bg-gradient-to-br from-emerald-50 via-blue-50/70 to-indigo-50/70 dark:from-slate-950/90 dark:via-slate-900/85 dark:to-slate-950/95 border border-emerald-500/30 dark:border-white/12 text-slate-900 dark:text-white space-y-2 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-600 dark:text-blue-200/85">{t(lang, 'ارزش دلاری:', 'USD Value:')}</span>
                <span dir="ltr" className="num text-sm font-black text-slate-950 dark:text-white">${effectiveUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-200/90">{t(lang, 'معادل دقیق تومانی:', 'Exact Toman:')}</span>
                <span className="inline-flex items-center gap-1 text-base font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                  <bdi dir="ltr">{effectiveToman.toLocaleString('en-US')}</bdi>
                  <span>{t(lang, 'تومان', 'IRT')}</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300/85">
                <span>{t(lang, 'معادل ریالی:', 'In Rials:')}</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <bdi dir="ltr">{effectiveRial.toLocaleString('en-US')}</bdi>
                  <span>{t(lang, 'ریال', 'IRR')}</span>
                </span>
              </div>
              <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 flex justify-end">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 dark:bg-white/10 dark:hover:bg-white/20 border border-slate-200 dark:border-white/15 text-slate-800 dark:text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? t(lang, 'کپی شد', 'Copied') : t(lang, 'کپی نتیجه', 'Copy Result')}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* TAB 2: TRADE PROFIT / LOSS TOMAN CALCULATOR */
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <label className="surface-soft rounded-2xl p-3 border hairline block">
                <span className="text-[11px] font-bold text-sub block">{t(lang, 'سرمایه معامله (دلار)', 'Position Capital (USD)')}</span>
                <input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={capitalUsd}
                  onChange={(e) => setCapitalUsd(e.target.value)}
                  className="w-full bg-transparent text-lg font-black num text-main outline-none mt-1"
                />
                <span className="text-[10px] text-dim num">
                  {formatTomanSmart(pnlStats.cap, usdtToman, { compact: true, lang })}
                </span>
              </label>

              <label className="surface-soft rounded-2xl p-3 border hairline block">
                <span className="text-[11px] font-bold text-sub block">{t(lang, 'درصد سود یا ضرر (%)', 'Profit / Loss (%)')}</span>
                <input
                  type="number"
                  dir="ltr"
                  value={roiPct}
                  onChange={(e) => setRoiPct(e.target.value)}
                  className={`w-full bg-transparent text-lg font-black num outline-none mt-1 ${
                    pnlStats.pct >= 0 ? 'text-jade' : 'text-loss'
                  }`}
                />
                <div className="flex gap-1 mt-1 flex-wrap">
                  {[-15, 10, 25, 50, 100].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setRoiPct(String(p))}
                      className="px-1.5 py-0.5 rounded bg-slate-500/15 text-[9.5px] font-black num text-sub hover:text-main cursor-pointer"
                    >
                      {p > 0 ? `+${p}%` : `${p}%`}
                    </button>
                  ))}
                </div>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className={`rounded-2xl p-3.5 border ${pnlStats.profitUsd >= 0 ? 'bg-emerald-500/10 border-emerald-500/35' : 'bg-rose-500/10 border-rose-500/35'}`}>
                <div className="text-[10.5px] font-bold text-sub">{t(lang, 'سود/زیان خالص معامله', 'Net Trade PnL')}</div>
                <div dir="ltr" className={`num text-lg font-black mt-1 ${pnlStats.profitUsd >= 0 ? 'text-jade' : 'text-loss'}`}>
                  {pnlStats.profitUsd >= 0 ? '+' : '-'}${Math.abs(pnlStats.profitUsd).toFixed(2)}
                </div>
                <div className={`num text-xs font-black mt-0.5 ${pnlStats.profitUsd >= 0 ? 'text-jade' : 'text-loss'}`}>
                  {formatTomanExact(pnlStats.profitUsd, usdtToman, { signed: true, unit: lang })}
                </div>
              </div>

              <div className="rounded-2xl p-3.5 surface-soft border hairline">
                <div className="text-[10.5px] font-bold text-sub">{t(lang, 'ارزش نهایی سرمایه', 'Final Capital')}</div>
                <div dir="ltr" className="num text-lg font-black text-main mt-1">
                  ${pnlStats.finalUsd.toFixed(2)}
                </div>
                <div className="num text-xs font-black text-blue-600 dark:text-sky-300 mt-0.5">
                  {formatTomanExact(pnlStats.finalUsd, usdtToman, { unit: lang })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Optional Custom Rate Override + Global Site Toman Toggle */}
        <div className="pt-3 border-t hairline space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <input
                type="number"
                dir="ltr"
                value={customRateInput}
                onChange={(e) => setCustomRateInput(e.target.value)}
                placeholder={t(lang, `نرخ دلخواه تتر (مثلاً ${liveUsdtToman})`, `Custom rate (e.g. ${liveUsdtToman})`)}
                className="flex-1 h-8 px-2.5 rounded-xl surface-soft border hairline text-xs num text-main outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const n = Number(customRateInput);
                  if (n >= 50_000 && n <= 2_000_000) setCustomRate(n);
                }}
                className="px-2.5 h-8 rounded-xl surface-soft border hairline text-[11px] font-black text-main hover:border-[var(--line-strong)] cursor-pointer"
              >
                {t(lang, 'اعمال نرخ', 'Apply')}
              </button>
              {customRate && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomRate(null);
                    setCustomRateInput('');
                  }}
                  title={t(lang, 'بازگشت به نرخ آنلاین', 'Reset to live rate')}
                  className="h-8 w-8 rounded-xl surface-soft border hairline grid place-items-center text-sub hover:text-main cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl surface-soft px-3.5 py-2.5 border hairline">
            <div className="text-xs font-black text-main">
              {t(lang, 'نمایش معادل تومانی کنار همه مبالغ دلاری سایت', 'Show Toman Equivalent on All USD Amounts')}
            </div>
            <IosSwitch
              checked={showToman}
              accent="emerald"
              size="sm"
              ariaLabel={t(lang, 'فعال/غیرفعال کردن معادل تومانی', 'Toggle Toman Equivalents')}
              onChange={(next) => setShowToman(next)}
            />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
