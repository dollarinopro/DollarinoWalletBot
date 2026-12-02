import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Lang } from '../lib/i18n';
import { clearFloatingToasts } from '../lib/toast';
import {
  connectTrustWalletEvm,
  hasAnyInjectedWallet,
  launchTrustWalletUrl,
  requestTrustWalletDappHandoff,
  signTrustWalletNonce,
} from '../lib/trustwallet';
import type { LiveAccountVerificationStatus } from '../lib/types';

function normalizeOtpInput(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\D/g, '')
    .slice(0, 6);
}

export function LiveVerificationPanel({
  lang,
  initialStatus,
  onVerified,
  compact = false,
}: {
  lang: Lang;
  initialStatus?: LiveAccountVerificationStatus | null;
  onVerified?: (nextStatus: LiveAccountVerificationStatus) => Promise<void> | void;
  compact?: boolean;
}) {
  const isFa = lang === 'fa';
  const [status, setStatus] = useState<LiveAccountVerificationStatus | null>(initialStatus ?? null);
  const [loadingStatus, setLoadingStatus] = useState(!initialStatus);

  // Email OTP state
  const [emailInput, setEmailInput] = useState(initialStatus?.emailAddress || '');
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);

  // Telegram Phone KYC state
  const [tgDeepLink, setTgDeepLink] = useState<string | null>(null);
  const [tgCode, setTgCode] = useState<string | null>(null);
  const [tgBusy, setTgBusy] = useState(false);

  // Wallet Signature state
  const [walletBusy, setWalletBusy] = useState(false);

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const refreshStatus = async (silent = false) => {
    if (!silent) setLoadingStatus(true);
    try {
      const res = await apiFetch<{ ok: boolean; verification: LiveAccountVerificationStatus }>('/api/auth/verification-status');
      setStatus(res.verification);
      if (res.verification.emailAddress && !emailInput) {
        setEmailInput(res.verification.emailAddress);
      }
      if (res.verification.verified && onVerified) {
        await onVerified(res.verification);
      }
    } catch {
      /* ignore transient fetch */
    } finally {
      if (!silent) setLoadingStatus(false);
    }
  };

  useEffect(() => {
    void refreshStatus(!initialStatus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialStatus) {
      setStatus(initialStatus);
      if (initialStatus.emailAddress && !emailInput) {
        setEmailInput(initialStatus.emailAddress);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialStatus]);

  const handleSendEmailOtp = async () => {
    setFeedback(null);
    setEmailBusy(true);
    try {
      const cleanEmail = emailInput.trim().toLowerCase();
      const res = await apiFetch<{
        ok: boolean;
        alreadyVerified?: boolean;
        email?: string;
        message?: string;
        verification?: LiveAccountVerificationStatus;
      }>('/api/auth/email/send-code', {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail || undefined }),
      });
      if (res.alreadyVerified && res.verification) {
        setStatus(res.verification);
        setFeedback({ ok: true, text: isFa ? 'ایمیل شما قبلاً تایید شده است ✅' : 'Email already verified!' });
        if (onVerified) await onVerified(res.verification);
      } else {
        setOtpSentTo(res.email || cleanEmail);
        setFeedback({
          ok: true,
          text: res.message || (isFa ? 'کد ۶ رقمی تایید به ایمیل شما ارسال شد.' : '6-digit verification code sent.'),
        });
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Failed to send code' });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    const clean = normalizeOtpInput(otpCode);
    if (clean.length !== 6) {
      setFeedback({ ok: false, text: isFa ? 'لطفاً کد ۶ رقمی ایمیل را وارد کنید.' : 'Enter the 6-digit code.' });
      return;
    }
    setFeedback(null);
    setEmailBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message?: string;
        verification: LiveAccountVerificationStatus;
      }>('/api/auth/email/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: clean }),
      });
      setStatus(res.verification);
      setOtpSentTo(null);
      setOtpCode('');
      setFeedback({ ok: true, text: res.message || (isFa ? 'ایمیل تایید شد ✅' : 'Email verified!') });
      if (onVerified) await onVerified(res.verification);
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Verification failed' });
    } finally {
      setEmailBusy(false);
    }
  };

  const handlePrepareTelegramVerify = async () => {
    setFeedback(null);
    setTgBusy(true);
    try {
      if (status?.telegramLinked && status.botUsername) {
        const directUrl = `https://t.me/${status.botUsername}?start=VERIFY_PHONE`;
        setTgDeepLink(directUrl);
        window.open(directUrl, '_blank', 'noopener,noreferrer');
      } else {
        const res = await apiFetch<{
          code: string;
          command?: string;
          deepLink?: string | null;
          deepLinkUrl?: string;
          botUsername?: string;
        }>('/api/auth/telegram-link-code', { method: 'POST', body: JSON.stringify({}) });
        setTgCode(res.code);
        const link =
          res.deepLink ||
          res.deepLinkUrl ||
          (res.botUsername ? `https://t.me/${res.botUsername}?start=${encodeURIComponent(res.code)}` : '');
        if (link) {
          setTgDeepLink(link);
          window.open(link, '_blank', 'noopener,noreferrer');
        } else {
          setFeedback({
            ok: true,
            text: isFa
              ? `کد اتصال ساخته شد: \u200E${res.command || `/link ${res.code}`}\u200E — این دستور را در ربات تلگرام دلارینو ارسال کنید.`
              : `Link code ready: ${res.command || `/link ${res.code}`} — send it in the Dollarino Telegram bot.`,
          });
        }
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Telegram link error' });
    } finally {
      setTgBusy(false);
    }
  };

  const handleVerifyWalletSignature = async () => {
    setFeedback(null);
    setWalletBusy(true);
    try {
      if (!hasAnyInjectedWallet()) {
        const handoff = await requestTrustWalletDappHandoff(20000714);
        launchTrustWalletUrl(handoff.universalLink, handoff.deepLink);
        setFeedback({
          ok: true,
          text: isFa
            ? 'در حال باز کردن سایت داخل اپ Trust Wallet برای امضای تایید مالکیت...'
            : 'Opening inside Trust Wallet browser for ownership signature...',
        });
        return;
      }
      const { address } = await connectTrustWalletEvm();
      const nonceRes = await apiFetch<{ nonce: string; message: string }>('/api/trustwallet/nonce', {
        method: 'POST',
      });
      const signature = await signTrustWalletNonce(address, nonceRes.message);
      await apiFetch('/api/trustwallet/connect', {
        method: 'POST',
        body: JSON.stringify({
          evmAddress: address,
          signature,
          signedMessage: nonceRes.message,
        }),
      });
      setFeedback({
        ok: true,
        text: isFa ? 'مالکیت کیف‌پول با موفقیت امضا و تایید شد ✅' : 'Wallet ownership verified!',
      });
      await refreshStatus(true);
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Wallet signature failed' });
    } finally {
      setWalletBusy(false);
    }
  };

  if (loadingStatus && !status) {
    return (
      <div className="panel rounded-2xl p-4 flex items-center justify-center gap-2 text-xs text-dim">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>{isFa ? 'در حال بررسی وضعیت تایید حساب...' : 'Checking verification status...'}</span>
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${compact ? '' : 'panel rounded-[24px] p-4 sm:p-5 border hairline'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className={`w-5 h-5 ${status?.verified ? 'text-jade' : 'text-amber-400'}`} />
          <div>
            <h3 className="text-xs sm:text-sm font-black text-main">
              {status?.verified
                ? isFa
                  ? 'حساب شما برای معاملات واقعی (LIVE) تایید شده است'
                  : 'Account Verified for LIVE Trading'
                : isFa
                  ? 'تایید هویت برای فعال‌سازی پول واقعی (LIVE)'
                  : 'Verify Your Account for LIVE Trading'}
            </h3>
            <p className="text-[11px] text-dim leading-relaxed">
              {status?.verified
                ? isFa
                  ? 'یکی از روش‌های احراز هویت شما تایید شده و دسترسی ترید واقعی باز است.'
                  : 'Real-money mode is unlocked.'
                : isFa
                  ? 'برای جلوگیری از اکانت‌های فیک، کافی است فقط یکی از ۳ روش زیر را تایید کنید (حساب دمو $10,000 همیشه آزاد است):'
                  : 'Complete any 1 of these 3 checks to unlock real-money trading ($10,000 Demo always stays open):'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refreshStatus()}
          className="px-2.5 py-1.5 rounded-xl surface-soft text-[11px] font-bold text-sub hover:text-main inline-flex items-center gap-1"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
          <span>{isFa ? 'بروزرسانی' : 'Refresh'}</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-2xl text-[11px] font-bold leading-relaxed ${
            feedback.ok ? 'bg-emerald-500/15 text-jade border border-emerald-500/30' : 'bg-rose-500/15 text-loss border border-rose-500/30'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="space-y-2.5">
        {/* Method 1: Email / Gmail OTP */}
        <div className={`rounded-2xl p-3.5 border space-y-2.5 ${status?.emailVerified ? 'bg-emerald-500/10 border-emerald-500/30' : 'surface-soft hairline'}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mail className={`w-4 h-4 ${status?.emailVerified ? 'text-jade' : 'text-brand'}`} />
              <span className="text-xs font-black text-main">
                {isFa ? '۱) تایید ایمیل / جیمیل با کد ۶ رقمی' : '1) Email / Gmail 6-Digit Code'}
              </span>
            </div>
            {status?.emailVerified ? (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-jade text-[10px] font-black inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>{isFa ? 'تاییدشده' : 'Verified'}</span>
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                {isFa ? 'تاییدنشده' : 'Unverified'}
              </span>
            )}
          </div>

          {!status?.emailVerified && (
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  dir="ltr"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="name@gmail.com"
                  className="field flex-1 text-xs text-left"
                />
                <button
                  type="button"
                  disabled={emailBusy}
                  onClick={() => void handleSendEmailOtp()}
                  className="btn-cobalt px-3.5 py-2 rounded-xl text-[11px] font-black shrink-0 inline-flex items-center justify-center gap-1.5"
                >
                  {emailBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{otpSentTo ? (isFa ? 'ارسال مجدد کد' : 'Resend Code') : isFa ? 'ارسال کد ۶ رقمی' : 'Send 6-Digit Code'}</span>
                </button>
              </div>
              {status?.emailOtpConfigured === false && (
                <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-500/15 border border-amber-500/30 rounded-xl px-2.5 py-2 leading-relaxed">
                  {isFa
                    ? 'ارسال خودکار کد ایمیل به‌زودی فعال می‌شود؛ هم‌اکنون می‌توانید با روش ۲ (تلگرام + شماره تماس رایگان) یا روش ۳ (امضای کیف‌پول) یا ورود با Google فوراً تایید شوید.'
                    : 'Automatic email delivery will be enabled soon; right now you can verify instantly via Telegram + Phone (Method 2), Wallet Signature (Method 3), or Google sign-in.'}
                </p>
              )}
              {otpSentTo && (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(normalizeOtpInput(e.target.value))}
                    placeholder="123456"
                    className="field flex-1 text-center font-mono-num tracking-[0.35em] text-sm"
                  />
                  <button
                    type="button"
                    disabled={emailBusy || otpCode.length !== 6}
                    onClick={() => void handleVerifyEmailOtp()}
                    className="btn-emerald px-4 py-2 rounded-xl text-[11px] font-black shrink-0"
                  >
                    {isFa ? 'تایید کد ایمیل' : 'Verify Code'}
                  </button>
                </div>
              )}
            </div>
          )}
          {status?.emailVerified && status.emailAddress && (
            <p dir="ltr" className="text-[11px] text-dim font-mono-num">{status.emailAddress}</p>
          )}
        </div>

        {/* Method 2: Telegram + Bot Phone Verification */}
        <div className={`rounded-2xl p-3.5 border space-y-2 ${status?.telegramPhoneVerified ? 'bg-emerald-500/10 border-emerald-500/30' : 'surface-soft hairline'}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Send className={`w-4 h-4 ${status?.telegramPhoneVerified ? 'text-jade' : 'text-[#38BDF8]'}`} />
              <span className="text-xs font-black text-main">
                {isFa ? '۲) اتصال تلگرام و تایید شماره تماس با ربات (رایگان و آنی)' : '2) Telegram + Phone KYC via Bot (Free & Instant)'}
              </span>
            </div>
            {status?.telegramPhoneVerified ? (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-jade text-[10px] font-black inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>{status.phoneNumberMasked || (isFa ? 'تاییدشده' : 'Verified')}</span>
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                {isFa ? 'بدون نیاز به ایمیل' : 'No Email Needed'}
              </span>
            )}
          </div>

          {!status?.telegramPhoneVerified && (
            <div className="space-y-2">
              <p className="text-[11px] text-dim leading-relaxed">
                {status?.telegramLinked
                  ? isFa
                    ? 'تلگرام شما متصل است؛ فقط یک بار در ربات دکمه «اشتراک‌گذاری شماره تماس من» را بزنید:'
                    : 'Your Telegram is linked — tap the share-contact button once inside the bot:'
                  : isFa
                    ? 'ربات تلگرام را باز کنید، Start را بزنید و دکمه اشتراک‌گذاری شماره تماس خود را لمس کنید:'
                    : 'Open the Telegram bot, tap Start, and share your Telegram phone number:'}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={() => void handlePrepareTelegramVerify()}
                  className="btn-cobalt px-3.5 py-2 rounded-xl text-[11px] font-black inline-flex items-center gap-1.5"
                >
                  {tgBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Smartphone className="w-3.5 h-3.5" />}
                  <span>
                    {status?.telegramLinked
                      ? isFa
                        ? 'تایید شماره تماس در ربات'
                        : 'Verify Phone in Bot'
                      : isFa
                        ? 'اتصال تلگرام و تایید شماره'
                        : 'Link Telegram & Verify Phone'}
                  </span>
                </button>
                {tgDeepLink && (
                  <a
                    href={tgDeepLink}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded-xl surface-soft border hairline text-[11px] font-bold text-main inline-flex items-center gap-1"
                  >
                    <span>{isFa ? 'باز کردن ربات' : 'Open Bot'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {tgCode && (
                  <span dir="ltr" className="text-[11px] font-mono-num text-jade font-bold">
                    {tgCode}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Method 3: Cryptographic Wallet Ownership Signature */}
        <div className={`rounded-2xl p-3.5 border space-y-2 ${status?.trustWalletVerified ? 'bg-emerald-500/10 border-emerald-500/30' : 'surface-soft hairline'}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wallet className={`w-4 h-4 ${status?.trustWalletVerified ? 'text-jade' : 'text-emerald-400'}`} />
              <span className="text-xs font-black text-main">
                {isFa ? '۳) امضای مالکیت کیف‌پول (Trust Wallet / MetaMask)' : '3) Sign Wallet Ownership (0 Gas)'}
              </span>
            </div>
            {status?.trustWalletVerified ? (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-jade text-[10px] font-black inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>{isFa ? 'امضاشده' : 'Signed'}</span>
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] font-bold">
                {isFa ? 'بدون کارمزد شبکه' : '0 Fee'}
              </span>
            )}
          </div>

          {!status?.trustWalletVerified && (
            <div className="space-y-2">
              <p className="text-[11px] text-dim leading-relaxed">
                {isFa
                  ? 'اگر قبلاً فقط آدرس کیف‌پول را تایپ کرده‌اید، یک امضای رایگان (بدون جابه‌جایی پول) برای اثبات مالکیت انجام دهید:'
                  : 'Sign a free zero-gas message proving this personal wallet belongs to you:'}
              </p>
              <button
                type="button"
                disabled={walletBusy}
                onClick={() => void handleVerifyWalletSignature()}
                className="btn-emerald px-3.5 py-2 rounded-xl text-[11px] font-black inline-flex items-center gap-1.5"
              >
                {walletBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{isFa ? 'امضای رایگان و تایید کیف‌پول' : 'Sign & Verify Wallet'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function LiveVerificationModal({
  open,
  lang,
  initialStatus,
  onClose,
  onVerified,
}: {
  open: boolean;
  lang: Lang;
  initialStatus?: LiveAccountVerificationStatus | null;
  onClose: () => void;
  onVerified?: (nextStatus: LiveAccountVerificationStatus) => Promise<void> | void;
}) {
  const isFa = lang === 'fa';

  useEffect(() => {
    if (open) clearFloatingToasts();
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      dir={isFa ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[210] bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[85dvh] overflow-y-auto panel rounded-[28px] border border-white/15 p-4 sm:p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b hairline">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-jade" />
            <h2 className="text-sm font-black text-main">
              {isFa ? 'تایید هویت حساب واقعی (Live Verification)' : 'Real-Money Account Verification'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl surface-soft grid place-items-center text-dim hover:text-main"
            aria-label={isFa ? 'بستن' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <LiveVerificationPanel
          lang={lang}
          initialStatus={initialStatus}
          compact
          onVerified={async (next) => {
            if (onVerified) await onVerified(next);
          }}
        />

        <div className="flex items-center justify-end gap-2 pt-2 border-t hairline">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl surface-soft text-xs font-bold text-main hover:bg-white/10"
          >
            {isFa ? 'بستن (ادامه با دمو یا بعداً)' : 'Close'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
