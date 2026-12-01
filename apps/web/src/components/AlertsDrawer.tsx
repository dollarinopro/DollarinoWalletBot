import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BellRing, CheckCircle2, Loader2, Plus, Send, ShieldCheck, Sparkles, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import type { AiGuardianReport, BotEvent } from '@dollarino/core';
import { t, type Lang } from '../i18n';
import { fmtTimeAgo, fmtTokenPrice } from '../lib/format';
import {
  getWebNotificationPermission,
  isSiteNotificationsEnabled,
  requestSiteNotificationPermission,
  sendSiteNotification,
  setSiteNotificationsEnabled,
  type SiteNotificationPermission,
} from '../lib/notifications';
import { IosSwitch } from './IosSwitch';

export interface PriceAlertRule {
  id: string;
  symbol: string;
  condition: 'above' | 'below';
  targetPriceUsd: number;
  triggered: boolean;
  createdAt: string;
}

interface AlertsDrawerProps {
  open: boolean;
  lang: Lang;
  alerts: PriceAlertRule[];
  events: BotEvent[];
  guardianReports?: AiGuardianReport[];
  soundEnabled: boolean;
  tickerPrices: Record<string, number>;
  onToggleSound: () => void;
  onAddAlert: (rule: Omit<PriceAlertRule, 'id' | 'triggered' | 'createdAt'>) => void;
  onDeleteAlert: (id: string) => void;
  onRunGuardian?: () => Promise<void>;
  onClose: () => void;
}

const DEFAULT_SYMBOLS = ['BTC', 'ETH', 'SOL', 'BNB', 'PEPE', 'WIF', 'BONK'];

export const AlertsDrawer: React.FC<AlertsDrawerProps> = ({
  open,
  lang,
  alerts,
  events,
  guardianReports = [],
  soundEnabled,
  tickerPrices,
  onToggleSound,
  onAddAlert,
  onDeleteAlert,
  onRunGuardian,
  onClose,
}) => {
  const [tab, setTab] = useState<'alerts' | 'feed' | 'guardian'>('guardian');
  const [symbol, setSymbol] = useState('SOL');
  const [condition, setCondition] = useState<'above' | 'below'>('above');
  const [target, setTarget] = useState('200');
  const [auditBusy, setAuditBusy] = useState(false);
  const [notifPerm, setNotifPerm] = useState<SiteNotificationPermission>(() => getWebNotificationPermission());
  const [siteNotifOn, setSiteNotifOn] = useState<boolean>(() => isSiteNotificationsEnabled());
  const [testNotice, setTestNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setNotifPerm(getWebNotificationPermission());
    setSiteNotifOn(isSiteNotificationsEnabled());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleToggleSiteNotif = async (next: boolean) => {
    setTestNotice(null);
    if (next) {
      const res = await requestSiteNotificationPermission();
      setNotifPerm(res.permission);
      setSiteNotifOn(res.enabled);
      if (res.enabled) {
        await sendSiteNotification({
          title: t(lang, 'دلارینو ولت • نوتفیکیشن فعال شد ✓', 'Dollarino Wallet • Notifications Enabled ✓'),
          body: t(
            lang,
            'اعلان معاملات، سیو سود، قفل سود ۳٪ و هشدارهای ضداسکم روی مرورگر و موبایل شما ارسال می‌شود.',
            'Trade executions, TP/SL hits, profit locks, and anti-scam alerts will notify your device.'
          ),
          level: 'success',
          force: true,
        });
        setTestNotice(t(lang, 'نوتفیکیشن مرورگر فعال و تایید شد ✓', 'Browser notifications enabled ✓'));
      } else if (res.permission === 'denied') {
        setTestNotice(
          t(
            lang,
            'دسترسی نوتفیکیشن در تنظیمات مرورگر مسدود است؛ از کنار نوار آدرس آن را Allow کنید.',
            'Notifications are blocked in browser settings; enable Allow from the address bar.'
          )
        );
      }
    } else {
      setSiteNotificationsEnabled(false);
      setSiteNotifOn(false);
    }
  };

  const handleSendTestNotif = async () => {
    let perm = getWebNotificationPermission();
    if (perm === 'default') {
      const req = await requestSiteNotificationPermission();
      perm = req.permission;
      setNotifPerm(req.permission);
      setSiteNotifOn(req.enabled);
    }
    const res = await sendSiteNotification({
      title: t(lang, 'تست نوتفیکیشن زنده دلارینو ولت 🔔', 'Dollarino Live Test Notification 🔔'),
      body: t(
        lang,
        'سپر ضداسکم، ربات کپی‌ترید و شورای هوش مصنوعی آماده ارسال اعلان فوری هستند.',
        'Anti-Scam Shield, Copy-Trade Bot, and Multi-AI Council alerts are active.'
      ),
      level: 'info',
      force: true,
    });
    setTestNotice(
      res.deliveredOs
        ? t(lang, 'نوتفیکیشن واقعی مرورگر ارسال شد ✓', 'Real browser notification sent ✓')
        : t(
            lang,
            'مرورگر مجوز نمایش سیستم را نداد؛ لطفاً دسترسی Notification سایت را Allow کنید.',
            'Browser did not grant system permission; please allow Notifications for this site.'
          )
    );
  };

  if (!open) return null;

  const symbols = Array.from(new Set([...Object.keys(tickerPrices), ...DEFAULT_SYMBOLS])).slice(0, 12);
  const currentRefPrice = tickerPrices[symbol];

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(target);
    if (!symbol.trim() || !Number.isFinite(num) || num <= 0) return;
    onAddAlert({ symbol: symbol.trim().toUpperCase(), condition, targetPriceUsd: num });
    setTarget('');
  };

  return createPortal(
    <div
      dir={lang === 'fa' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[90] flex justify-end bg-slate-950/60 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-elevated w-full max-w-md h-full p-5 flex flex-col animate-fade-up border-s hairline">
        <div className="flex items-center justify-between gap-3 pb-4 border-b hairline">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-blue-600/15 text-blue-600 dark:text-blue-300 flex items-center justify-center">
              <BellRing className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-main">
                {t(lang, 'مرکز هشدارهای قیمتی و سیگنال‌ها', 'Smart Price Alerts & Feed')}
              </h3>
              <p className="text-[11px] text-sub">
                {t(lang, 'هشدار زنده قیمت + گزارش لحظه‌ای اجرای ربات', 'Live target watchers + real-time bot events')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl surface-soft border hairline" title={t(lang, 'صدای اعلان', 'Sound Alert')}>
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-blue-500" /> : <VolumeX className="w-3.5 h-3.5 text-sub" />}
              <IosSwitch checked={soundEnabled} onChange={() => onToggleSound()} accent="blue" size="sm" ariaLabel="Sound Alerts" />
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-xl surface-soft flex items-center justify-center text-sub hover:text-main"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Real Site / Browser Web Notifications Control Bar */}
        <div className="mt-3 rounded-2xl border border-blue-500/25 bg-blue-500/[0.06] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-black text-main flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span>{t(lang, 'نوتفیکیشن سایت و مرورگر', 'Site & Browser Notifications')}</span>
              </div>
              <div className="text-[10.5px] text-sub mt-0.5">
                {notifPerm === 'granted' && siteNotifOn
                  ? t(lang, 'فعال ✓ اعلان‌های مهم روی مرورگر و موبایل ارسال می‌شود', 'Active ✓ Alerts delivered to your device')
                  : notifPerm === 'denied'
                    ? t(lang, 'مسدود در مرورگر — از تنظیمات سایت Allow کنید', 'Blocked in browser — enable in site settings')
                    : t(lang, 'دریافت اعلان فوری معاملات، سود مرکب و ضداسکم', 'Get instant trade, compound & scam alerts')}
              </div>
            </div>
            <IosSwitch
              checked={siteNotifOn && notifPerm === 'granted'}
              onChange={(v) => void handleToggleSiteNotif(v)}
              accent="emerald"
              size="sm"
              ariaLabel="Site Notifications"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold text-dim inline-flex items-center gap-1">
              <CheckCircle2 className={`w-3 h-3 ${notifPerm === 'granted' ? 'text-emerald-500' : 'text-amber-500'}`} />
              {notifPerm === 'granted'
                ? t(lang, 'مجوز مرورگر: تایید شده', 'Permission: Granted')
                : notifPerm === 'denied'
                  ? t(lang, 'مجوز مرورگر: مسدود', 'Permission: Denied')
                  : t(lang, 'مجوز مرورگر: در انتظار تایید', 'Permission: Pending')}
            </span>
            <button
              type="button"
              onClick={() => void handleSendTestNotif()}
              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10.5px] font-black inline-flex items-center gap-1 transition cursor-pointer"
            >
              <Send className="w-3 h-3" />
              {t(lang, 'تست نوتفیکیشن', 'Test Alert')}
            </button>
          </div>
          {testNotice && (
            <div className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 rounded-lg px-2.5 py-1.5">
              {testNotice}
            </div>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1 p-1 rounded-xl surface-soft">
          <button
            type="button"
            onClick={() => setTab('guardian')}
            className={`py-2 rounded-lg text-[11px] font-extrabold transition ${
              tab === 'guardian' ? 'bg-emerald-600 text-white' : 'text-sub hover:text-main'
            }`}
          >
            {t(lang, `گزارش AI (${guardianReports.length})`, `AI Reports (${guardianReports.length})`)}
          </button>
          <button
            type="button"
            onClick={() => setTab('feed')}
            className={`py-2 rounded-lg text-[11px] font-extrabold transition ${
              tab === 'feed' ? 'tab-pill-active' : 'text-sub hover:text-main'
            }`}
          >
            {t(lang, `لاگ ربات (${Math.min(events.length, 20)})`, `Bot (${Math.min(events.length, 20)})`)}
          </button>
          <button
            type="button"
            onClick={() => setTab('alerts')}
            className={`py-2 rounded-lg text-[11px] font-extrabold transition ${
              tab === 'alerts' ? 'tab-pill-active' : 'text-sub hover:text-main'
            }`}
          >
            {t(lang, `قیمت (${alerts.length})`, `Price (${alerts.length})`)}
          </button>
        </div>

        {tab === 'guardian' ? (
          <div className="mt-4 flex-1 overflow-y-auto space-y-3">
            {onRunGuardian && (
              <button
                type="button"
                disabled={auditBusy}
                onClick={async () => {
                  setAuditBusy(true);
                  try {
                    await onRunGuardian();
                  } finally {
                    setAuditBusy(false);
                  }
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {auditBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {t(lang, 'اجرای اسکن نگهبان ۲۴/۷ و دریافت گزارش کار جدید', 'Run 24/7 AI Guardian Shift Audit Now')}
              </button>
            )}

            {guardianReports.length === 0 ? (
              <div className="surface-soft rounded-2xl p-6 text-center space-y-2">
                <ShieldCheck className="w-8 h-8 text-emerald-500 mx-auto" />
                <div className="text-xs font-black text-main">
                  {t(lang, 'هنوز گزارش شیفتی ثبت نشده است', 'No AI shift reports yet')}
                </div>
                <p className="text-[11px] text-sub">
                  {t(lang, 'دکمه بالا را بزنید تا نگهبان ۲۴/۷ وضعیت تریدرها، سودها و ریسک‌ها را بررسی و گزارش کند.', 'Tap above to run a live portfolio & scam-trader audit.')}
                </p>
              </div>
            ) : (
              guardianReports.map((rep) => (
                <div
                  key={rep.id}
                  className={`rounded-2xl p-3.5 border space-y-2 ${
                    rep.level === 'danger'
                      ? 'bg-rose-500/8 border-rose-500/35'
                      : rep.level === 'success'
                        ? 'bg-emerald-500/8 border-emerald-500/30'
                        : 'surface-soft border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      {rep.kind.replace('_', ' ')}
                    </span>
                    <span className="text-[10px] text-sub">{fmtTimeAgo(rep.createdAt, lang === 'en')}</span>
                  </div>
                  <div className="text-xs font-black text-main">
                    {lang === 'fa' ? rep.titleFa : rep.titleEn}
                  </div>
                  <p className="text-[11px] text-sub leading-relaxed">
                    {lang === 'fa' ? rep.summaryFa : rep.summaryEn}
                  </p>
                  <ul className="space-y-1 text-[10px] text-main pt-1 border-t hairline">
                    {(lang === 'fa' ? rep.actionsTakenFa : rep.actionsTakenEn).map((a, idx) => (
                      <li key={idx}>• {a}</li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        ) : tab === 'alerts' ? (
          <div className="mt-4 flex-1 overflow-y-auto space-y-4">
            <form onSubmit={handleCreate} className="surface-soft rounded-2xl p-3.5 space-y-3">
              <div className="flex items-center justify-between text-xs font-extrabold text-main">
                <span>{t(lang, 'افزودن هشدار قیمت جدید', 'New Price Target Alert')}</span>
                {currentRefPrice && (
                  <span className="text-[11px] font-mono text-sub num">
                    {symbol}: {fmtTokenPrice(currentRefPrice)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1">
                {symbols.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => {
                      setSymbol(sym);
                      const p = tickerPrices[sym];
                      if (p) setTarget(String(Number((p * (condition === 'above' ? 1.05 : 0.95)).toPrecision(4))));
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition ${
                      symbol === sym ? 'tab-pill-active' : 'panel text-sub hover:text-main'
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCondition('above')}
                  className={`py-2 rounded-xl text-xs font-bold border transition ${
                    condition === 'above'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-jade'
                      : 'panel text-sub'
                  }`}
                >
                  {t(lang, 'بالاتر از', 'Crosses Above')} (<span dir="ltr">≥</span>)
                </button>
                <button
                  type="button"
                  onClick={() => setCondition('below')}
                  className={`py-2 rounded-xl text-xs font-bold border transition ${
                    condition === 'below'
                      ? 'bg-rose-500/15 border-rose-500/40 text-loss'
                      : 'panel text-sub'
                  }`}
                >
                  {t(lang, 'پایین‌تر از', 'Drops Below')} (<span dir="ltr">≤</span>)
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="number"
                  step="any"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder={t(lang, 'قیمت هدف (USD)', 'Target Price USD')}
                  className="panel flex-1 px-3 py-2 rounded-xl text-xs font-mono font-bold text-main num outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  className="btn-gold px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t(lang, 'ثبت', 'Add')}
                </button>
              </div>
            </form>

            {alerts.length === 0 ? (
              <div className="surface-soft rounded-2xl p-6 text-center text-xs text-sub">
                <Bell className="w-6 h-6 mx-auto mb-2 opacity-50" />
                {t(lang, 'هنوز هشدار قیمتی ثبت نکرده‌اید.', 'No price alerts configured yet.')}
              </div>
            ) : (
              <div className="space-y-2">
                {alerts.map((al) => (
                  <div
                    key={al.id}
                    className={`rounded-2xl p-3.5 flex items-center justify-between gap-2 border ${
                      al.triggered ? 'bg-emerald-500/10 border-emerald-500/40' : 'surface-soft'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold text-main">{al.symbol}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full num ${
                            al.condition === 'above'
                              ? 'bg-emerald-500/15 text-jade'
                              : 'bg-rose-500/15 text-loss'
                          }`}
                        >
                          {al.condition === 'above' ? '≥' : '≤'} {fmtTokenPrice(al.targetPriceUsd)}
                        </span>
                        {al.triggered && (
                          <span className="text-[10px] font-extrabold text-jade">
                            {t(lang, '✓ فعال شد!', '✓ TRIGGERED')}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-sub mt-1 num">
                        {tickerPrices[al.symbol]
                          ? `${t(lang, 'قیمت فعلی', 'Now')}: ${fmtTokenPrice(tickerPrices[al.symbol])}`
                          : t(lang, 'در انتظار آپدیت قیمت زنده...', 'Watching live ticker...')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteAlert(al.id)}
                      className="w-7 h-7 rounded-lg panel flex items-center justify-center text-loss hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 flex-1 overflow-y-auto space-y-2">
            {events.slice(0, 20).map((ev) => (
              <div key={ev.id} className="surface-soft rounded-2xl p-3">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                      ev.level === 'success'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : ev.level === 'danger'
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : ev.level === 'warn'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    }`}
                  >
                    {ev.category.toUpperCase()}
                  </span>
                  <span className="text-[10px] text-sub">{fmtTimeAgo(ev.createdAt, lang === 'en')}</span>
                </div>
                <div className="text-xs font-bold text-main mt-1.5">{ev.title}</div>
                <div className="text-[11px] text-sub mt-0.5 leading-relaxed">{ev.detail}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
