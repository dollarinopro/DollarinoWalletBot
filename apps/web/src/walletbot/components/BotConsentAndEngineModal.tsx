import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  Lock,
  Power,
  Radar,
  Scale,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import type { WalletSessionState } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { fmtUsd } from '../lib/format';

export interface SelectedBotEngines {
  copyTrade: boolean;
  dexRadar: boolean;
  compound: boolean;
}

interface BotConsentAndEngineModalProps {
  open: boolean;
  lang: Lang;
  session: WalletSessionState | null;
  activeRulesCount: number;
  aiEngineLabel: string;
  aiEngineIsReal: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirmAndStart: (engines: SelectedBotEngines) => Promise<void> | void;
  onOpenAiSettings?: () => void;
}

export const BotConsentAndEngineModal: React.FC<BotConsentAndEngineModalProps> = ({
  open,
  lang,
  session,
  activeRulesCount,
  aiEngineLabel,
  aiEngineIsReal,
  busy = false,
  onClose,
  onConfirmAndStart,
  onOpenAiSettings,
}) => {
  const isFa = lang !== 'en';
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [engines, setEngines] = useState<SelectedBotEngines>({
    copyTrade: true,
    dexRadar: Boolean(session?.radarSettings?.enabled),
    compound: Boolean(
      session?.compoundStrategy?.enabledOnCopyTrade ||
        session?.compoundStrategy?.enabledOnDexRadar
    ),
  });

  useEffect(() => {
    if (!open) return;
    const saved = session?.activeTradingEngines;
    setAcceptedTerms(Boolean(session?.botTermsAccepted));
    setEngines({
      copyTrade: saved ? Boolean(saved.copyTrade) : true,
      dexRadar: saved ? Boolean(saved.dexRadar) : Boolean(session?.radarSettings?.enabled),
      compound: saved
        ? Boolean(saved.compound)
        : Boolean(
            session?.compoundStrategy?.enabledOnCopyTrade ||
              session?.compoundStrategy?.enabledOnDexRadar
          ),
    });
  }, [open, session]);

  if (!open) return null;

  const anyEngineSelected = engines.copyTrade || engines.dexRadar || engines.compound;
  const canSubmit = acceptedTerms && anyEngineSelected && !busy;

  const toggleEngine = (key: keyof SelectedBotEngines) => {
    setEngines((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bot-consent-title"
      data-testid="bot-consent-modal"
    >
      <div className="panel rounded-[26px] w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden border border-blue-500/30 shadow-2xl">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b hairline flex items-center justify-between gap-3 bg-gradient-to-r from-blue-600/15 via-indigo-600/10 to-emerald-500/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600 to-emerald-500 text-white grid place-items-center shrink-0 shadow-md">
              <Scale className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="bot-consent-title" className="text-sm sm:text-base font-black text-main truncate">
                {t(
                  lang,
                  'قوانین، تعهدنامه ریسک و انتخاب موتور ربات دلارینو',
                  'Dollarino Bot Terms, Risk Rules & Engine Selection'
                )}
              </h2>
              <p className="text-[11px] text-sub truncate">
                {t(
                  lang,
                  'ربات به‌صورت خودکار روشن نمی‌شود؛ ابتدا قوانین را تایید و موتور فعال را مشخص کنید.',
                  'Bot never auto-starts; confirm the rules and pick which engine(s) should run.'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'بستن', 'Close')}
            className="w-8 h-8 rounded-xl surface-soft border hairline grid place-items-center text-sub hover:text-main cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4">
          {/* 1. Rules & Risk Text */}
          <div className="rounded-2xl border border-amber-500/35 bg-amber-500/8 p-3.5 sm:p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-black text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {t(
                  lang,
                  'متن قوانین استفاده و هشدار ریسک معاملات خودکار (الزامی پیش از روشن کردن ربات)',
                  'Mandatory Autonomous Trading Rules & Risk Disclosure'
                )}
              </span>
            </div>

            <div className="rounded-xl surface-soft border hairline p-3 max-h-44 overflow-y-auto space-y-2 text-[11.5px] leading-relaxed text-main">
              <p>
                <strong>1. {t(lang, 'ساختار غیرامانی (Non-Custodial):', 'Non-Custodial Architecture:')}</strong>{' '}
                {t(
                  lang,
                  'کلید خصوصی و عبارت بازیابی کیف‌پول شما هرگز در سرورهای دلارینو ذخیره یا درخواست نمی‌شود. در حالت آزمایشی (Demo) همه معاملات شبیه‌سازی هستند و در حالت واقعی (Live) اجرا تنها از طریق خزانه مجاز و کیف‌پول تاییدشده خودتان انجام می‌شود.',
                  'Your private keys and seed phrase are never stored or requested by Dollarino. Demo mode uses simulated balances, while Live mode executes solely via your verified wallet & scoped vault.'
                )}
              </p>
              <p>
                <strong>2. {t(lang, 'ریسک ذاتی بازار رمزارز و میم‌کوین‌ها:', 'Market Volatility & Risk of Loss:')}</strong>{' '}
                {t(
                  lang,
                  'بازار ارزهای دیجیتال و توکن‌های غیرمتمرکز دارای نوسانات بسیار شدید، ریسک نقدینگی و احتمال ضرر تا سقف سرمایه تخصیص‌داده‌شده است. عملکرد گذشته تریدرها یا تحلیل هوش مصنوعی هیچ تضمینی برای سود قطعی آینده نیست.',
                  'Crypto and DEX meme-coin markets carry severe volatility, slippage, and loss risk up to allocated vault funds. Past trader performance or AI signals do not guarantee future profits.'
                )}
              </p>
              <p>
                <strong>3. {t(lang, 'سپر ضداسکم و مسئولیت تنظیمات:', 'Security Shield & User Responsibility:')}</strong>{' '}
                {t(
                  lang,
                  'سپر امنیتی دلارینو پیش از ورود هر معامله، قرارداد و نقدینگی توکن را بررسی می‌کند؛ با این حال تعیین بودجه خزانه‌ها، حد ضرر (Stop Loss)، سقف ضرر روزانه و روشن/خاموش کردن دستی ربات تماماً بر عهده و مسئولیت کاربر است.',
                  'Dollarino Security Shield audits contracts and liquidity before entry; however, setting vault budgets, stop-loss, daily loss limits, and manually starting/stopping the bot remain your sole responsibility.'
                )}
              </p>
              <p>
                <strong>4. {t(lang, 'کنترل کامل و دکمه توقف اضطراری (Kill Switch):', 'Full Manual Control & Kill Switch:')}</strong>{' '}
                {t(
                  lang,
                  'شما در هر لحظه می‌توانید موتور ربات را خاموش کنید یا با دکمه Kill Switch اجرای تمام قوانین و کلید نشست را فوراً متوقف نمایید.',
                  'You can pause any engine at any time or use the Emergency Kill Switch to immediately halt all autonomous rules and revoke the active session key.'
                )}
              </p>
            </div>
          </div>

          {/* 2. Engine Selection (which engine runs with the bot!) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-xs font-black text-main flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-blue-500" />
                <span>
                  {t(
                    lang,
                    'انتخاب موتور(های) فعال ربات (مشخص کنید ربات با کدام موتور کار کند):',
                    'Select Active Bot Engine(s) (Choose what the bot runs with):'
                  )}
                </span>
              </div>
              <span className="text-[10px] font-bold text-dim">
                {t(
                  lang,
                  `حالت فعلی: ${session?.executionMode === 'live_vault' ? 'حساب واقعی (Live)' : 'دموی امن (Paper)'}`,
                  `Mode: ${session?.executionMode === 'live_vault' ? 'Live Vault' : 'Paper Demo'}`
                )}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Engine 1: Copy-Trade */}
              <button
                type="button"
                data-testid="consent-engine-copy"
                onClick={() => toggleEngine('copyTrade')}
                className={`text-start rounded-2xl p-3 border transition cursor-pointer ${
                  engines.copyTrade
                    ? 'border-blue-500 bg-blue-500/12 shadow-sm'
                    : 'surface-soft hairline opacity-80 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="w-8 h-8 rounded-xl bg-blue-600 text-white grid place-items-center shrink-0">
                    <Bot className="w-4 h-4" />
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-black ${
                      engines.copyTrade
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'surface-soft text-dim'
                    }`}
                  >
                    {engines.copyTrade ? t(lang, 'انتخاب شد', 'Selected') : t(lang, 'خاموش', 'Off')}
                  </span>
                </div>
                <div className="text-xs font-black text-main">
                  {t(lang, 'موتور کپی‌ترید هوشمند', 'Copy-Trade Engine')}
                </div>
                <div className="text-[10.5px] text-sub mt-0.5 leading-snug">
                  {t(
                    lang,
                    `${activeRulesCount} تریدر دنبال‌شده · خزانه ${fmtUsd(session?.vaults?.copy?.freeBalanceUsd ?? session?.copyVaultBalanceUsd ?? 0)}`,
                    `${activeRulesCount} rules · Vault ${fmtUsd(session?.vaults?.copy?.freeBalanceUsd ?? session?.copyVaultBalanceUsd ?? 0)}`
                  )}
                </div>
              </button>

              {/* Engine 2: DEX Radar */}
              <button
                type="button"
                data-testid="consent-engine-radar"
                onClick={() => toggleEngine('dexRadar')}
                className={`text-start rounded-2xl p-3 border transition cursor-pointer ${
                  engines.dexRadar
                    ? 'border-violet-500 bg-violet-500/12 shadow-sm'
                    : 'surface-soft hairline opacity-80 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="w-8 h-8 rounded-xl bg-violet-600 text-white grid place-items-center shrink-0">
                    <Radar className="w-4 h-4" />
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-black ${
                      engines.dexRadar
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'surface-soft text-dim'
                    }`}
                  >
                    {engines.dexRadar ? t(lang, 'انتخاب شد', 'Selected') : t(lang, 'خاموش', 'Off')}
                  </span>
                </div>
                <div className="text-xs font-black text-main">
                  {t(lang, 'موتور رادار دکس زنده', 'DEX Radar Engine')}
                </div>
                <div className="text-[10.5px] text-sub mt-0.5 leading-snug">
                  {t(
                    lang,
                    `شکار توکن + اسکلپ · خزانه ${fmtUsd(session?.vaults?.radar?.freeBalanceUsd ?? session?.radarVaultBalanceUsd ?? 0)}`,
                    `Token scout · Vault ${fmtUsd(session?.vaults?.radar?.freeBalanceUsd ?? session?.radarVaultBalanceUsd ?? 0)}`
                  )}
                </div>
              </button>

              {/* Engine 3: Compound 70/20/10 */}
              <button
                type="button"
                data-testid="consent-engine-compound"
                onClick={() => toggleEngine('compound')}
                className={`text-start rounded-2xl p-3 border transition cursor-pointer ${
                  engines.compound
                    ? 'border-emerald-500 bg-emerald-500/12 shadow-sm'
                    : 'surface-soft hairline opacity-80 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white grid place-items-center shrink-0">
                    <TrendingUp className="w-4 h-4" />
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-black ${
                      engines.compound
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'surface-soft text-dim'
                    }`}
                  >
                    {engines.compound ? t(lang, 'انتخاب شد', 'Selected') : t(lang, 'خاموش', 'Off')}
                  </span>
                </div>
                <div className="text-xs font-black text-main">
                  {t(lang, 'موتور سود مرکب ۷۰/۲۰/۱۰', 'Compound 70/20/10 Engine')}
                </div>
                <div className="text-[10.5px] text-sub mt-0.5 leading-snug">
                  {t(
                    lang,
                    `ذخیره حمایتی + قفل سود · خزانه ${fmtUsd(session?.vaults?.compound?.freeBalanceUsd ?? session?.compoundVaultBalanceUsd ?? 0)}`,
                    `Reserve shield · Vault ${fmtUsd(session?.vaults?.compound?.freeBalanceUsd ?? session?.compoundVaultBalanceUsd ?? 0)}`
                  )}
                </div>
              </button>
            </div>

            {!anyEngineSelected && (
              <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                {t(
                  lang,
                  'لطفاً حداقل یکی از موتورهای معاملاتی بالا را انتخاب کنید تا ربات بداند با چه موتوری کار کند.',
                  'Select at least one trading engine above so the bot knows which engine to run.'
                )}
              </div>
            )}

            {/* Active AI Engine Status Banner */}
            <div className="rounded-2xl p-3 border border-indigo-500/30 bg-indigo-500/8 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white grid place-items-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-dim">
                    {t(lang, 'موتور هوش مصنوعی ناظر بر اجرای ربات:', 'Active AI Supervision Engine:')}
                  </div>
                  <div className="text-xs font-black text-main truncate flex items-center gap-1.5">
                    <span>{aiEngineLabel}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                        aiEngineIsReal
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : 'bg-blue-500/20 text-blue-700 dark:text-blue-300'
                      }`}
                    >
                      {aiEngineIsReal
                        ? t(lang, 'AI واقعی متصل', 'Live External AI')
                        : t(lang, 'کوانت داخلی فعال', 'Built-in Quant')}
                    </span>
                  </div>
                </div>
              </div>
              {onOpenAiSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAiSettings();
                  }}
                  className="px-2.5 py-1.5 rounded-xl surface-soft border hairline text-[10.5px] font-black text-blue-600 dark:text-sky-300 hover:brightness-110 transition cursor-pointer shrink-0"
                >
                  {t(lang, 'تغییر موتور AI', 'Change AI Engine')}
                </button>
              )}
            </div>
          </div>

          {/* 3. Mandatory Confirmation Checkbox */}
          <label
            className={`flex items-start gap-3 rounded-2xl p-3.5 border transition cursor-pointer ${
              acceptedTerms
                ? 'border-emerald-500/50 bg-emerald-500/10'
                : 'border-slate-400/35 surface-soft hover:border-blue-500/45'
            }`}
          >
            <input
              type="checkbox"
              data-testid="bot-consent-checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-emerald-600 rounded cursor-pointer shrink-0"
            />
            <span className="text-xs font-bold text-main leading-relaxed">
              {t(
                lang,
                'متن قوانین، شرایط استفاده غیرامانی و ریسک‌های معاملات خودکار رمزارز را به‌طور کامل مطالعه کردم و می‌پذیرم. درخواست فعال‌سازی دستی ربات با موتور(های) انتخاب‌شده را دارم.',
                'I have read and accept the non-custodial terms and autonomous crypto trading risks, and I manually authorize starting the bot with the selected engine(s).'
              )}
            </span>
          </label>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t hairline flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 surface-soft">
          <div className="flex items-center gap-1.5 text-[10.5px] text-dim justify-center sm:justify-start">
            <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>
              {isFa
                ? 'پیشنهاد امن: ابتدا با حالت دمو (Paper) تست و سپس واقعی کنید.'
                : 'Safety tip: test in Paper Demo before switching to Live.'}
            </span>
          </div>

          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl surface-soft border hairline text-xs font-black text-main hover:brightness-105 cursor-pointer"
            >
              {t(lang, 'انصراف (ربات خاموش بماند)', 'Cancel (Keep Bot OFF)')}
            </button>
            <button
              type="button"
              data-testid="bot-consent-confirm-btn"
              disabled={!canSubmit}
              onClick={() => void onConfirmAndStart(engines)}
              className={`px-4 py-2.5 rounded-xl text-xs font-black inline-flex items-center justify-center gap-2 transition ${
                canSubmit
                  ? 'bg-gradient-to-r from-emerald-600 to-blue-600 hover:brightness-110 text-white shadow-md cursor-pointer'
                  : 'bg-slate-400/30 text-dim cursor-not-allowed'
              }`}
            >
              {acceptedTerms ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              )}
              <Power className="w-3.5 h-3.5 shrink-0" />
              <span>
                {busy
                  ? t(lang, 'در حال فعال‌سازی...', 'Activating...')
                  : t(lang, 'تایید قوانین و روشن کردن ربات', 'Accept Rules & Start Bot')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
