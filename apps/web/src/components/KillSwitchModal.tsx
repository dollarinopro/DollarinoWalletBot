import { useEffect } from 'react';
import { AlertTriangle, PauseCircle, ShieldAlert, X, ZapOff } from 'lucide-react';
import type { Lang } from '../i18n';
import { t } from '../i18n';

export function KillSwitchModal({
  open,
  lang,
  activeBotsCount,
  openPositionsCount,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  lang: Lang;
  activeBotsCount: number;
  openPositionsCount: number;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (closeAllOpen: boolean) => Promise<void>;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="panel w-full max-w-md rounded-t-[28px] sm:rounded-[28px] overflow-hidden border border-rose-500/40 tab-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="p-5 text-white relative"
          style={{
            background:
              'linear-gradient(135deg, rgba(159, 18, 57, 0.96) 0%, rgba(127, 29, 29, 0.94) 55%, rgba(15, 23, 42, 0.98) 100%)',
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 grid place-items-center shrink-0">
                <ShieldAlert className="w-6 h-6 text-rose-200" />
              </div>
              <div>
                <h2 className="text-base font-black">
                  {t(lang, 'کلید توقف اضطراری (Kill Switch)', 'Emergency Kill Switch')}
                </h2>
                <p className="text-[11px] text-rose-100/85 mt-0.5">
                  {t(
                    lang,
                    'دسترسی ربات ابری (Session Key) بلافاصله باطل و تمام ربات‌ها متوقف می‌شوند.',
                    'Instantly revokes the cloud Session Key and pauses all autonomous bots.'
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 bg-white/10 hover:bg-white/20 text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 text-center text-xs">
            <div className="rounded-xl bg-black/25 border border-white/15 p-2.5">
              <div className="text-[10px] text-rose-200/80">{t(lang, 'ربات‌های فعال', 'Active Bots')}</div>
              <div className="text-lg font-black num">{activeBotsCount}</div>
            </div>
            <div className="rounded-xl bg-black/25 border border-white/15 p-2.5">
              <div className="text-[10px] text-rose-200/80">{t(lang, 'پوزیشن‌های باز', 'Open Positions')}</div>
              <div className="text-lg font-black num">{openPositionsCount}</div>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-3">
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3 flex items-start gap-2.5 text-xs text-sub">
            <AlertTriangle className="w-4 h-4 text-amber shrink-0 mt-0.5" />
            <span>
              {t(
                lang,
                'کیف‌پول اصلی شما در هر دو حالت کاملاً دست‌نخورده و امن باقی می‌ماند. نحوه برخورد با پوزیشن‌های باز را انتخاب کنید:',
                'Your main wallet remains 100% untouched either way. Choose how to handle open positions:'
              )}
            </span>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm(false)}
            className="w-full p-3.5 rounded-2xl border border-amber-500/35 bg-amber-500/12 hover:bg-amber-500/20 text-start transition flex items-center justify-between gap-3 disabled:opacity-50"
          >
            <div className="flex items-center gap-3">
              <PauseCircle className="w-5 h-5 text-amber shrink-0" />
              <div>
                <div className="text-xs sm:text-sm font-black text-main">
                  {t(lang, '۱) توقف ربات‌ها و لغو Session Key', '1) Pause Bots & Revoke Session Key')}
                </div>
                <div className="text-[11px] text-dim mt-0.5">
                  {t(
                    lang,
                    'پوزیشن‌های باز حفظ می‌شوند تا خودتان مدیریت کنید.',
                    'Keep existing open positions for manual management.'
                  )}
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm(true)}
            className="w-full p-3.5 rounded-2xl border border-rose-500/45 bg-rose-500/15 hover:bg-rose-500/25 text-start transition flex items-center justify-between gap-3 disabled:opacity-50"
          >
            <div className="flex items-center gap-3">
              <ZapOff className="w-5 h-5 text-loss shrink-0" />
              <div>
                <div className="text-xs sm:text-sm font-black text-loss">
                  {t(
                    lang,
                    `۲) توقف کامل + بستن فوری همه (${openPositionsCount}) پوزیشن باز`,
                    `2) Full Kill + Market-Close All (${openPositionsCount}) Open Positions`
                  )}
                </div>
                <div className="text-[11px] text-dim mt-0.5">
                  {t(
                    lang,
                    'همه پوزیشن‌ها فوراً فروخته شده و کل موجودی به خزانه آزاد برمی‌گردد.',
                    'Liquidates all open trades immediately and returns funds to your free vault.'
                  )}
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full btn-ghost py-2.5 rounded-xl text-xs font-extrabold"
          >
            {t(lang, 'انصراف و بازگشت', 'Cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}
