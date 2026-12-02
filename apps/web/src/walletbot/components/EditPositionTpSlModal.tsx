import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Shield, Sliders, Target, X } from 'lucide-react';
import type { CopyPosition } from '@dollarino/core';
import { t, type Lang } from '../i18n';
import { fmtTokenPrice, fmtUsd } from '../lib/format';
import { SmoothSlider } from './SmoothSlider';
import { IosSwitch } from './IosSwitch';

interface EditPositionTpSlModalProps {
  position: CopyPosition | null;
  lang: Lang;
  onClose: () => void;
  onSave: (
    positionId: string,
    patch: {
      slValue?: number;
      tp1Target?: number;
      tp2Target?: number;
      tp3Target?: number;
      trailingSlEnabled?: boolean;
      autoBreakevenAfterTp1?: boolean;
      moveSlToBreakevenNow?: boolean;
    }
  ) => Promise<void>;
}

export const EditPositionTpSlModal: React.FC<EditPositionTpSlModalProps> = ({
  position,
  lang,
  onClose,
  onSave,
}) => {
  const [sl, setSl] = useState(12);
  const [tp1, setTp1] = useState(25);
  const [tp2, setTp2] = useState(55);
  const [tp3, setTp3] = useState(120);
  const [trailing, setTrailing] = useState(true);
  const [autoBe, setAutoBe] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!position) return;
    setSl(position.slValue);
    setTp1(position.tp1Target);
    setTp2(position.tp2Target);
    setTp3(position.tp3Target);
    setTrailing(position.trailingSlEnabled);
    setAutoBe(position.autoBreakevenAfterTp1);
    // Re-initialize ONLY when switching to a different position id, never on live 12s polling
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position?.id]);

  useEffect(() => {
    if (!position) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [position, onClose]);

  if (!position) return null;

  const isPct = position.tpslUnit === 'percent';
  const suffix = isPct ? '%' : '$';

  const handleSave = async (moveToBe = false) => {
    setSaving(true);
    try {
      await onSave(position.id, {
        slValue: sl,
        tp1Target: tp1,
        tp2Target: tp2,
        tp3Target: tp3,
        trailingSlEnabled: trailing,
        autoBreakevenAfterTp1: autoBe,
        moveSlToBreakevenNow: moveToBe,
      });
      onClose();
    } finally {
      setSaving(false);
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
      <div className="panel-elevated w-full max-w-lg rounded-[26px] p-5 sm:p-6 my-auto animate-fade-up">
        <div className="flex items-start justify-between gap-3 pb-4 border-b hairline">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-300">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-main">
                {t(lang, `ویرایش زنده SL / 3-TP پوزیشن ${position.tokenSymbol}`, `Live SL / 3-TP Editor · ${position.tokenSymbol}`)}
              </h3>
              <p className="text-[11px] text-sub mt-0.5 num">
                {t(lang, 'ورود', 'Entry')}: {fmtTokenPrice(position.entryPriceUsd)} ·{' '}
                {t(lang, 'فعلی', 'Current')}: {fmtTokenPrice(position.currentPriceUsd)} ·{' '}
                {fmtUsd(position.remainingAmountUsd)}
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
          <div className="rounded-2xl p-3.5 bg-emerald-500/[0.08] border border-emerald-500/25 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <Shield className="w-4 h-4" />
                {t(lang, 'ریسک‌فری آنی (Move SL to Entry)', 'Instant Risk-Free Breakeven')}
              </div>
              <p className="text-[11px] text-sub mt-0.5">
                {t(lang, 'حد ضرر همین الان دقیقاً روی نقطه ورود منتقل می‌شود.', 'Moves Stop-Loss immediately to your exact entry price.')}
              </p>
            </div>
            <button
              type="button"
              disabled={saving || position.breakevenActive}
              onClick={() => handleSave(true)}
              className="btn-emerald px-3 py-2 rounded-xl text-xs font-extrabold shrink-0 disabled:opacity-45"
            >
              {position.breakevenActive
                ? t(lang, 'ریسک‌فری فعال', 'Active')
                : t(lang, 'ریسک‌فری کن', 'Move to BE')}
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-main">{t(lang, 'حد ضرر (Stop-Loss)', 'Stop-Loss')}</span>
              <span className="font-extrabold text-loss num">-{sl}{suffix}</span>
            </div>
            <SmoothSlider
              value={sl}
              min={2}
              max={isPct ? 45 : Math.max(20, Math.round(position.initialAmountUsd * 0.8))}
              step={1}
              accent="rose"
              onChange={setSl}
            />
          </div>

          <div className="space-y-3 pt-1">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-main">{t(lang, 'پله ۱ سود (TP1)', 'Take-Profit 1 (TP1)')}</span>
                <span className="font-extrabold text-jade num">+{tp1}{suffix}</span>
              </div>
              <SmoothSlider
                value={tp1}
                min={5}
                max={isPct ? 150 : Math.max(50, Math.round(position.initialAmountUsd * 2))}
                step={1}
                accent="jade"
                onChange={(v) => {
                  setTp1(v);
                  if (tp2 <= v) setTp2(v + 15);
                }}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-main">{t(lang, 'پله ۲ سود (TP2)', 'Take-Profit 2 (TP2)')}</span>
                <span className="font-extrabold text-blue-700 dark:text-sky-300 num">+{tp2}{suffix}</span>
              </div>
              <SmoothSlider
                value={tp2}
                min={Math.max(10, tp1 + 5)}
                max={isPct ? 300 : Math.max(100, Math.round(position.initialAmountUsd * 4))}
                step={5}
                accent="cobalt"
                onChange={(v) => {
                  setTp2(v);
                  if (tp3 <= v) setTp3(v + 30);
                }}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-main">{t(lang, 'پله ۳ سود (TP3)', 'Take-Profit 3 (TP3)')}</span>
                <span className="font-extrabold text-amber-800 dark:text-amber-300 num">+{tp3}{suffix}</span>
              </div>
              <SmoothSlider
                value={tp3}
                min={Math.max(20, tp2 + 10)}
                max={isPct ? 600 : Math.max(200, Math.round(position.initialAmountUsd * 8))}
                step={10}
                accent="amber"
                onChange={setTp3}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="px-3 py-2.5 rounded-xl surface-soft border hairline flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-main">{t(lang, 'ریسک‌فری بعد TP1', 'Auto Breakeven')}</span>
              <IosSwitch checked={autoBe} onChange={setAutoBe} accent="emerald" size="sm" ariaLabel="Auto Breakeven" />
            </div>
            <div className="px-3 py-2.5 rounded-xl surface-soft border hairline flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-main">{t(lang, 'تریلینگ استاپ', 'Trailing SL')}</span>
              <IosSwitch checked={trailing} onChange={setTrailing} accent="blue" size="sm" ariaLabel="Trailing SL" />
            </div>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t hairline flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost px-4 py-2.5 rounded-xl text-xs font-bold">
            {t(lang, 'انصراف', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(false)}
            className="btn-gold px-5 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Target className="w-4 h-4" />
            {saving ? t(lang, 'در حال اعمال...', 'Saving...') : t(lang, 'ذخیره سطوح جدید SL/TP', 'Save New SL/TP')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
