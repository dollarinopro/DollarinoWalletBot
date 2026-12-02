import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Clock, ShieldCheck, X, XCircle } from 'lucide-react';
import type { Lang } from '../lib/i18n';
import { CoinIcon } from './CoinIcon';

export interface PendingTradeConfirmation {
  reviewId?: string;
  symbol: string;
  direction: 'LONG' | 'SHORT';
  orderType: 'MARKET' | 'LIMIT';
  marketType?: 'SPOT' | 'FUTURES';
  entryPrice?: string;
  leverage: number;
  amountUsd?: number;
  notionalUsd?: number;
  estimatedFeesUsd?: number;
  serviceFeeRatePct?: number;
  exchangeFeeRoundtripPct?: number;
  feeNotice?: string;
  riskRewardRatio?: number;
  stopLoss?: string;
  tp1?: string;
  tp2?: string;
  tp3?: string;
  tradingMode: 'PAPER' | 'LIVE';
  isStaleSetup?: boolean;
  barsAgo?: number | null;
  signalAgeSec?: number | null;
  setupTimestamp?: number | null;
  scannerVersion?: string | null;
  staleWarning?: string | null;
  staleConsentRequired?: boolean;
  staleConsentChecked?: boolean;
  loadingPreview?: boolean;
  previewError?: string | null;
}

function formatAgeLabel(ageSec: number | null | undefined, barsAgo: number | null | undefined, isFa: boolean): string {
  if (ageSec !== undefined && ageSec !== null && Number.isFinite(ageSec) && ageSec >= 0) {
    if (ageSec < 60) return isFa ? `${ageSec} ثانیه پیش` : `${ageSec}s ago`;
    const mins = Math.floor(ageSec / 60);
    if (mins < 60) return isFa ? `${mins} دقیقه پیش` : `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    return isFa ? `${hrs} ساعت پیش` : `${hrs}h ago`;
  }
  if (barsAgo !== undefined && barsAgo !== null && barsAgo > 0) {
    return isFa ? `${barsAgo} کندل پیش` : `${barsAgo} bar(s) ago`;
  }
  return isFa ? 'لحظه‌ای' : 'Live';
}

export function ConfirmTradeSheet({
  open,
  lang,
  order,
  busy,
  onToggleStaleConsent,
  onRetryPreview,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  lang: Lang;
  order: PendingTradeConfirmation | null;
  busy?: boolean;
  onToggleStaleConsent?: (checked: boolean) => void;
  onRetryPreview?: () => void;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}) {
  if (!open || !order || typeof document === 'undefined') return null;
  const isFa = lang === 'fa';
  const isLong = order.direction === 'LONG';
  const needsStaleConsent = Boolean((order.isStaleSetup || order.staleConsentRequired) && onToggleStaleConsent);
  const staleBlocked = needsStaleConsent && !order.staleConsentChecked;
  const previewBlocked = Boolean(order.loadingPreview) || Boolean(order.previewError);
  const confirmDisabled = Boolean(busy) || previewBlocked || staleBlocked;

  return createPortal(
    <div
      dir={isFa ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[220] bg-black/70 backdrop-blur-md p-4 grid place-items-center overflow-y-auto"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="pop-in w-full max-w-md panel !bg-[var(--panel)] rounded-[32px] p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CoinIcon symbol={order.symbol} size={42} />
            <div>
              <p className="text-[11px] font-black uppercase tracking-wider" style={{ color: 'var(--gold-soft)' }}>
                {isFa ? 'بازبینی نهایی قبل از اجرا' : 'FINAL TRADE REVIEW'} · {order.marketType || 'FUTURES'}
              </p>
              <h3 className="font-display font-bold text-xl text-main">{order.symbol}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="h-9 w-9 grid place-items-center rounded-full btn-ghost"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className={`rounded-2xl p-4 border flex items-center justify-between ${
            isLong ? 'bg-jade/12 border-jade/30' : 'bg-rose-500/12 border-rose-500/30'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {isLong ? <ArrowUpRight className="w-6 h-6 text-jade" /> : <ArrowDownRight className="w-6 h-6 text-loss" />}
            <div>
              <p className={`font-black text-sm ${isLong ? 'text-jade' : 'text-loss'}`}>
                {isLong
                  ? isFa
                    ? 'پیش‌بینی افزایش قیمت (خرید / LONG)'
                    : 'Price Going UP (Buy / LONG)'
                  : isFa
                    ? 'پیش‌بینی کاهش قیمت (فروش / SHORT)'
                    : 'Price Going DOWN (Sell / SHORT)'}
              </p>
              <p className="text-[11px] text-sub">
                {order.tradingMode === 'PAPER'
                  ? isFa
                    ? 'در حساب شبیه‌ساز متصل به قیمت واقعی بازار'
                    : 'Simulated live-quote execution'
                  : isFa
                    ? 'در حساب واقعی صرافی متصل شما'
                    : 'Live Connected Exchange Account'}
              </p>
            </div>
          </div>
          <span dir="ltr" className="font-num font-black text-base px-2.5 py-1 rounded-xl surface-soft border hairline text-main">
            {order.leverage}×
          </span>
        </div>

        <div className="surface-soft rounded-2xl p-4 space-y-2.5 text-xs">
          {order.entryPrice && (
            <div className="flex items-center justify-between">
              <span className="text-dim">{order.orderType === 'LIMIT' ? (isFa ? 'قیمت سفارش لیمیت' : 'Limit Entry') : isFa ? 'قیمت فعلی بازار' : 'Market Price'}</span>
              <span dir="ltr" className="font-num font-bold text-main">${order.entryPrice}</span>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-dim">{isFa ? 'سرمایه درگیر (مارجین واقعی)' : 'Margin at Risk'}</span>
            <span dir="ltr" className="font-num font-bold text-main">
              {order.loadingPreview && order.amountUsd === undefined
                ? isFa ? 'در حال محاسبه...' : 'Calculating...'
                : order.amountUsd !== undefined
                  ? `$${order.amountUsd.toFixed(2)} USDT`
                  : '—'}
            </span>
          </div>
          {order.notionalUsd !== undefined && order.notionalUsd > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-dim">{isFa ? 'ارزش کل پوزیشن (با اهرم)' : 'Notional Position Size'}</span>
              <span dir="ltr" className="font-num font-bold text-sub">${order.notionalUsd.toFixed(2)} USDT</span>
            </div>
          )}
          {order.stopLoss && (
            <div className="flex items-center justify-between">
              <span className="text-dim">{isFa ? 'سپر محافظت خودکار (حد ضرر)' : 'Auto Stop-Loss Protection'}</span>
              <span dir="ltr" className="font-num font-bold text-loss">${order.stopLoss}</span>
            </div>
          )}
          {order.tp1 && (
            <div className="flex items-center justify-between">
              <span className="text-dim">{isFa ? 'تارگت سود اول (ریسک‌فری)' : 'Take Profit 1 (+Break-Even)'}</span>
              <span dir="ltr" className="font-num font-bold text-jade">${order.tp1}</span>
            </div>
          )}
          {(order.tp2 || order.tp3) && (
            <div className="flex items-center justify-between">
              <span className="text-dim">{isFa ? 'تارگت‌های بعدی' : 'TP2 / TP3'}</span>
              <span dir="ltr" className="font-num font-bold text-jade">
                {[order.tp2, order.tp3].filter(Boolean).map((x) => `$${x}`).join(' · ')}
              </span>
            </div>
          )}
          {order.riskRewardRatio !== undefined && order.riskRewardRatio > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-dim">{isFa ? 'نسبت ریسک به پاداش (TP1)' : 'Risk / Reward (TP1)'}</span>
              <span dir="ltr" className="font-num font-bold text-main">1 : {order.riskRewardRatio}</span>
            </div>
          )}
          <div className="pt-2 border-t hairline space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-dim">{isFa ? 'کارمزد سرویس دلارینو' : 'Dollarino Service Fee'}</span>
              <span className="font-num font-bold text-jade">
                {order.tradingMode === 'PAPER'
                  ? isFa ? '۰٪ ($0)' : '0% ($0)'
                  : `${order.serviceFeeRatePct ?? 0}%`}
              </span>
            </div>
            {order.estimatedFeesUsd !== undefined && (
              <div className="flex items-center justify-between">
                <span className="text-dim">
                  {order.tradingMode === 'PAPER'
                    ? isFa ? 'کارمزد اجرای شبیه‌سازی‌شده (رفت‌وبرگشت)' : 'Simulated Exchange Execution Fee (RT)'
                    : isFa ? 'کارمزد تخمینی صرافی (رفت‌وبرگشت)' : 'Estimated Exchange Fee (RT)'}
                </span>
                <span dir="ltr" className="font-num font-bold text-amber-400">
                  ~${order.estimatedFeesUsd.toFixed(2)} ({order.exchangeFeeRoundtripPct ?? 0.1}%)
                </span>
              </div>
            )}
          </div>
          {(order.setupTimestamp || order.scannerVersion || order.signalAgeSec !== undefined) && (
            <div className="pt-2 border-t hairline flex items-center justify-between text-[10px] text-dim">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {order.setupTimestamp
                  ? `${new Date(order.setupTimestamp).toLocaleTimeString(isFa ? 'fa-IR' : 'en-US')} (${formatAgeLabel(order.signalAgeSec, order.barsAgo, isFa)})`
                  : formatAgeLabel(order.signalAgeSec, order.barsAgo, isFa)}
              </span>
              {order.scannerVersion && <span dir="ltr">Scanner v{order.scannerVersion}</span>}
            </div>
          )}
        </div>

        {order.previewError && (
          <div className="rounded-2xl p-3 bg-rose-500/12 border border-rose-500/40 text-[11px] text-loss space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-loss" />
              <span>{order.previewError}</span>
            </div>
            {onRetryPreview && (
              <button
                type="button"
                onClick={onRetryPreview}
                className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-[11px] font-bold transition"
              >
                {isFa ? 'محاسبه مجدد پیش‌نمایش' : 'Retry Preview'}
              </button>
            )}
          </div>
        )}

        {(order.isStaleSetup || order.staleConsentRequired || order.staleWarning) && (
          <div className="rounded-2xl p-3 bg-amber-500/12 border border-amber-500/35 text-[11px] text-amber-300 space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                {order.staleWarning ||
                  (isFa
                    ? `هشدار تازگی ستاپ: این سیگنال مربوط به ${formatAgeLabel(order.signalAgeSec, order.barsAgo, true)} است و اجرای آن روی قیمت لحظه‌ای بازار انجام می‌شود.`
                    : `Stale Setup Notice: Generated ${formatAgeLabel(order.signalAgeSec, order.barsAgo, false)}. Confirming executes at current live market price.`)}
              </span>
            </div>
            {onToggleStaleConsent && (
              <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1 border-t border-amber-500/25 min-h-[36px]">
                <input
                  type="checkbox"
                  checked={Boolean(order.staleConsentChecked)}
                  onChange={(e) => onToggleStaleConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-amber-400 shrink-0"
                />
                <span className="text-[11px] font-bold text-amber-200 leading-relaxed">
                  {isFa
                    ? 'می‌پذیرم که این ستاپ قدیمی است و مایل به ثبت سفارش بر اساس قیمت لحظه‌ای و سطوح بالا هستم.'
                    : 'I understand this setup is stale and explicitly consent to execute at live market price.'}
                </span>
              </label>
            )}
          </div>
        )}

        <p className="text-[11px] text-dim flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-jade shrink-0" />
          <span>
            {order.loadingPreview
              ? isFa
                ? 'در حال دریافت پیش‌نمایش قطعی و قفل پارامترها از سرور...'
                : 'Calculating live server preview and locking setup...'
              : staleBlocked
                ? isFa
                  ? 'برای ادامه، ابتدا تاییدیه سیگنال قدیمی بالا را علامت بزنید.'
                  : 'Check the stale-setup consent box above to proceed.'
                : isFa
                  ? 'تا زمانی که دکمه سبز پایین را نزنید، هیچ سفارشی ثبت نمی‌شود.'
                  : 'No order is placed until you explicitly tap Confirm below.'}
          </span>
        </p>

        <div className="grid grid-cols-[1fr_1.4fr] gap-2.5">
          <button type="button" onClick={onCancel} className="btn-ghost py-3.5 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5">
            <XCircle className="w-4 h-4 text-loss" />
            <span>{isFa ? 'نه، منصرف شدم' : 'Cancel'}</span>
          </button>
          <button
            type="button"
            disabled={confirmDisabled}
            onClick={() => void onConfirm()}
            className="btn-emerald py-3.5 rounded-2xl text-sm font-black inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{busy || order.loadingPreview ? '...' : isFa ? 'تایید می‌کنم' : 'Confirm'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
