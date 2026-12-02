import { useState } from 'react';
import { Loader2, Settings2, Sparkles, ShieldCheck, TrendingUp } from 'lucide-react';
import type { CompoundStrategyState } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { fmtUsd } from '../lib/format';
import { IosSwitch } from './IosSwitch';

/**
 * Compact Inline Compound Strategy Bar attached directly to Copy-Trade & DEX Radar.
 * Replaces the old standalone Compound card/page with the user's exact strategy:
 *  - Allocated Capital ($50) -> Active Trade Stake ($10) + Backing Reserve ($40)
 *  - Profit Lock Trigger (3%) + Trend Trailing without losing the locked 3%
 *  - Profit Split (30% compounds into active trade / 70% into backing reserve)
 *  - AI Compound Optimizer indicator + direct jump to Telegram Settings -> Compound + AI
 */
export function CompoundModeBar({
  lang,
  target,
  strategy,
  onToggle,
  onOpenSettings,
}: {
  lang: Lang;
  target: 'copy' | 'radar';
  strategy?: CompoundStrategyState | null;
  onToggle: (enabled: boolean) => Promise<void>;
  onOpenSettings: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const enabled =
    target === 'copy'
      ? Boolean(strategy?.enabledOnCopyTrade)
      : Boolean(strategy?.enabledOnDexRadar);

  const engineCfg =
    target === 'radar'
      ? strategy?.dexRadarConfig
      : strategy?.copyTradeConfig;

  const allocated = engineCfg?.allocatedCapitalUsd ?? strategy?.allocatedCapitalUsd ?? 50;
  const activeStake = engineCfg?.activeTradeStakeUsd ?? strategy?.activeTradeStakeUsd ?? (target === 'radar' ? 8 : 10);
  const reserve = engineCfg?.reserveBackingUsd ?? strategy?.reserveBackingUsd ?? (target === 'radar' ? 42 : 40);
  const lockPct = engineCfg?.profitLockTriggerPct ?? strategy?.profitLockTriggerPct ?? (target === 'radar' ? 18 : 12);
  const trailPct = engineCfg?.trailingRetracePct ?? strategy?.trailingRetracePct ?? (target === 'radar' ? 7 : 5);
  const reinvestPct = engineCfg?.reinvestToTradePct ?? strategy?.reinvestToTradePct ?? (target === 'radar' ? 25 : 30);
  const reservePct = engineCfg?.reserveSharePct ?? strategy?.reserveSharePct ?? (target === 'radar' ? 75 : 70);
  const aiOn = strategy?.aiEnabled ?? true;

  const handleToggle = async (next: boolean) => {
    setBusy(true);
    try {
      await onToggle(next);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`rounded-2xl p-3 sm:p-3.5 border transition-colors ${
        enabled
          ? 'bg-emerald-500/8 border-emerald-500/40'
          : 'surface-soft border-[var(--line)]'
      }`}
    >
      {/* Top Row: Always side-by-side (Title + Switch + Settings Button) */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl grid place-items-center shrink-0 ${
              enabled ? 'bg-emerald-500 text-white shadow-sm' : 'bg-blue-500/12 text-blue-600 dark:text-sky-300'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs sm:text-[13px] font-black text-main">
                {target === 'radar'
                  ? t(lang, 'حالت سود مرکب رادار دکس', 'DEX Radar Compound Mode')
                  : t(lang, 'حالت سود مرکب کپی‌ترید', 'Copy-Trade Compound Mode')}
              </span>
              {enabled && aiOn && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-black bg-violet-500/15 text-violet-700 dark:text-violet-300">
                  <Sparkles className="w-2.5 h-2.5" />
                  AI
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-dim truncate">
              {enabled
                ? t(
                    lang,
                    `قفل سود +${lockPct}% (تریلینگ میم‌کوین ${trailPct}%) · ${reinvestPct}% ترید / ${reservePct}% پشتوانه`,
                    `+${lockPct}% lock (${trailPct}% meme trail) · ${reinvestPct}% trade / ${reservePct}% reserve`
                  )
                : target === 'radar'
                  ? t(
                      lang,
                      'روشن کنید تا استراتژی سود مرکب اختصاصی رادار روی اسکلپ میم‌کوین‌ها اعمال شود',
                      'Enable independent DEX Radar Compound sizing & meme-volatility profit lock'
                    )
                  : t(
                      lang,
                      'روشن کنید تا استراتژی سود مرکب اختصاصی کپی‌ترید روی معاملات نهنگ‌ها اعمال شود',
                      'Enable independent Copy-Trade Compound sizing & meme-volatility profit lock'
                    )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            title={t(lang, 'تنظیمات سود مرکب و هوش مصنوعی', 'Compound & AI Settings')}
            className="h-8 px-2.5 rounded-xl surface-soft border hairline text-[10.5px] font-extrabold text-sub hover:text-main inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t(lang, 'تنظیمات', 'Tune')}</span>
          </button>
          {busy ? (
            <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
          ) : (
            <IosSwitch
              checked={enabled}
              accent="emerald"
              size="sm"
              ariaLabel={t(lang, 'تغییر وضعیت سود مرکب', 'Toggle Compound Mode')}
              onChange={(v) => void handleToggle(v)}
            />
          )}
        </div>
      </div>

      {/* Live Compact Metrics Grid when Compound Mode is ON */}
      {enabled && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2.5 pt-2.5 border-t border-emerald-500/20">
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--panel)] border border-[var(--line)]">
            <div className="text-[9.5px] font-bold text-dim">{t(lang, 'موجودی تخصیصی', 'Allocated')}</div>
            <div className="text-xs font-black num text-main">{fmtUsd(allocated, 2)}</div>
          </div>
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--panel)] border border-[var(--line)]">
            <div className="text-[9.5px] font-bold text-dim">{t(lang, 'ترید فعال / پشتوانه', 'Active / Reserve')}</div>
            <div className="text-xs font-black num text-emerald-600 dark:text-emerald-300">
              {fmtUsd(activeStake, 2)} <span className="text-dim font-normal">/</span> {fmtUsd(reserve, 2)}
            </div>
          </div>
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--panel)] border border-[var(--line)]">
            <div className="text-[9.5px] font-bold text-dim">{t(lang, 'قفل سود + تریلینگ میم‌کوین', 'Lock + Meme Trail')}</div>
            <div className="text-xs font-black num text-blue-600 dark:text-sky-300 inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />+{lockPct}% / {trailPct}%
            </div>
          </div>
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--panel)] border border-[var(--line)]">
            <div className="text-[9.5px] font-bold text-dim">{t(lang, 'تقسیم سود', 'Profit Split')}</div>
            <div className="text-xs font-black num text-main">
              {reinvestPct}% / {reservePct}%
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
