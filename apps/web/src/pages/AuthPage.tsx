import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Crown,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  Wallet,
} from 'lucide-react';
import type { Lang } from '../i18n';
import {
  platformApi,
  type AuthProvidersPayload,
  type AuthUserProfile,
} from '../lib/platformApi';
import { setAuthToken } from '../lib/api';
import {
  connectEvmWallet,
  connectSolanaWallet,
  connectTronWallet,
  signEvmPersonalMessage,
  signSolanaOwnershipMessage,
  signTronOwnershipMessage,
} from '../lib/web3';
import { ChainLogo, DollarinoBrandMark, WalletLogo } from '../components/BrandLogos';

type AuthTab = 'email_otp' | 'telegram' | 'wallet' | 'password';

function TelegramSvg({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0Zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635Z" />
    </svg>
  );
}

export function AuthPage({
  lang,
  theme = 'cosmic',
  initialMode = 'login',
  reasonMessage,
  onToggleLang,
  onToggleTheme,
  onBack,
  onSuccess,
}: {
  lang: Lang;
  theme?: 'cosmic' | 'paper';
  initialMode?: 'login' | 'register';
  reasonMessage?: string | null;
  onToggleLang?: () => void;
  onToggleTheme?: () => void;
  onBack?: () => void;
  onSuccess: (user: AuthUserProfile, options?: { isOwnerBootstrap?: boolean }) => void;
}) {
  const isFa = lang === 'fa';
  const [providersInfo, setProvidersInfo] = useState<AuthProvidersPayload | null>(null);
  const [tab, setTab] = useState<AuthTab>('email_otp');
  const [pwdMode, setPwdMode] = useState<'login' | 'register'>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPwd, setShowPwd] = useState(false);

  // Email OTP state
  const [otpEmail, setOtpEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpPreviewCode, setOtpPreviewCode] = useState<string | null>(null);

  // Password state
  const [identifier, setIdentifier] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [password, setPassword] = useState('');

  // 2FA challenge state
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // Telegram Bot link polling
  const [tgDeepLink, setTgDeepLink] = useState<string | null>(null);
  const [tgPollCode, setTgPollCode] = useState<string | null>(null);
  const tgPollRef = useRef<number | null>(null);

  useEffect(() => {
    void platformApi
      .getProviders()
      .then((res) => setProvidersInfo(res))
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const authToken = params.get('authToken');
    const authChallenge = params.get('authChallenge');
    const authError = params.get('authError');
    if (authToken) {
      setAuthToken(authToken);
      window.history.replaceState({}, '', window.location.pathname);
      void platformApi.getMe().then((me) => {
        if (me.user) onSuccess(me.user);
      });
    } else if (authChallenge) {
      setChallengeToken(authChallenge);
      window.history.replaceState({}, '', window.location.pathname);
    } else if (authError) {
      setError(decodeURIComponent(authError));
      window.history.replaceState({}, '', window.location.pathname);
    }

    return () => {
      if (tgPollRef.current) window.clearInterval(tgPollRef.current);
    };
  }, []);

  useEffect(() => {
    if (!tgPollCode) return;
    if (tgPollRef.current) window.clearInterval(tgPollRef.current);
    tgPollRef.current = window.setInterval(async () => {
      try {
        const res = await platformApi.pollTelegramBotLink(tgPollCode);
        if (res.requires2fa && res.challengeToken) {
          setTgPollCode(null);
          setChallengeToken(res.challengeToken);
        } else if (res.user) {
          setTgPollCode(null);
          onSuccess(res.user);
        } else if (res.status === 'expired') {
          setTgPollCode(null);
          setError(isFa ? 'لینک ورود تلگرام منقضی شد. دوباره تلاش کنید.' : 'Telegram link expired.');
        }
      } catch {
        // ignore transient poll errors
      }
    }, 2500);
    return () => {
      if (tgPollRef.current) window.clearInterval(tgPollRef.current);
    };
  }, [tgPollCode]);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await platformApi.sendEmailOtp(otpEmail);
      setOtpSent(true);
      if (res.previewCode) {
        setOtpPreviewCode(res.previewCode);
        setNotice(
          isFa
            ? 'کد تایید تولید شد (سرویس ارسال ایمیل اختصاصی هنوز در پنل مدیریت تنظیم نشده است، کد پیش‌نمایش زیر نمایش داده شده).'
            : 'Verification code generated (custom email provider not yet configured in Admin Panel).'
        );
      } else {
        setOtpPreviewCode(null);
        setNotice(isFa ? 'کد ۶ رقمی به جیمیل شما ارسال شد.' : 'A 6-digit code was sent to your email.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP send error');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await platformApi.verifyEmailOtp(otpEmail, otpCode);
      if (res.requires2fa && res.challengeToken) {
        setChallengeToken(res.challengeToken);
      } else if (res.user) {
        onSuccess(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verify error');
    } finally {
      setBusy(false);
    }
  };

  const handleWalletSignIn = async (family: 'evm' | 'solana' | 'tron', pref?: 'trustwallet' | 'metamask' | 'phantom' | 'tronlink' | 'okx') => {
    setBusy(true);
    setError(null);
    try {
      if (family === 'evm') {
        const conn = await connectEvmWallet(pref || 'trustwallet');
        const { challenge } = await platformApi.requestWalletAuthNonce(conn.address);
        const signature = await signEvmPersonalMessage(conn.provider, conn.address, challenge.message);
        const res = await platformApi.verifyWalletSignIn({
          walletAddress: conn.address,
          signature,
          nonce: challenge.nonce,
          provider: conn.providerName,
        });
        if (res.requires2fa && res.challengeToken) setChallengeToken(res.challengeToken);
        else if (res.user) onSuccess(res.user);
      } else if (family === 'solana') {
        const conn = await connectSolanaWallet(pref || 'phantom');
        const { challenge } = await platformApi.requestWalletAuthNonce(conn.address);
        const signature = await signSolanaOwnershipMessage(conn.provider, challenge.message);
        const res = await platformApi.verifyWalletSignIn({
          walletAddress: conn.address,
          signature,
          nonce: challenge.nonce,
          provider: conn.providerName,
        });
        if (res.requires2fa && res.challengeToken) setChallengeToken(res.challengeToken);
        else if (res.user) onSuccess(res.user);
      } else {
        const conn = await connectTronWallet();
        const { challenge } = await platformApi.requestWalletAuthNonce(conn.address);
        const signature = await signTronOwnershipMessage(conn.tronWeb, challenge.message);
        const res = await platformApi.verifyWalletSignIn({
          walletAddress: conn.address,
          signature,
          nonce: challenge.nonce,
          provider: conn.providerName,
        });
        if (res.requires2fa && res.challengeToken) setChallengeToken(res.challengeToken);
        else if (res.user) onSuccess(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wallet login failed');
    } finally {
      setBusy(false);
    }
  };

  const handleTelegramStart = async () => {
    setBusy(true);
    setError(null);
    try {
      const tgWebApp = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp;
      if (tgWebApp?.initData) {
        const res = await platformApi.telegramWebAppAuth(tgWebApp.initData);
        if (res.requires2fa && res.challengeToken) {
          setChallengeToken(res.challengeToken);
          return;
        }
        if (res.user) {
          onSuccess(res.user);
          return;
        }
      }
      const link = await platformApi.startTelegramBotLink();
      setTgDeepLink(link.deepLink);
      setTgPollCode(link.code);
      window.open(link.deepLink, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Telegram auth failed');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (pwdMode === 'register') {
        const res = await platformApi.registerPassword({
          email: regEmail,
          username: regUsername || undefined,
          password,
        });
        if (res.user) onSuccess(res.user);
      } else {
        const res = await platformApi.loginPassword({ identifier, password });
        if (res.requires2fa && res.challengeToken) setChallengeToken(res.challengeToken);
        else if (res.user) onSuccess(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auth failed');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setBusy(true);
    setError(null);
    try {
      const res = await platformApi.verify2faLogin(challengeToken, totpCode);
      if (res.user) onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid 2FA code');
    } finally {
      setBusy(false);
    }
  };

  const p = providersInfo?.providers;

  return (
    <div dir={isFa ? 'rtl' : 'ltr'} className="min-h-screen app-shell w-full text-main flex flex-col">
      {/* Top Minimal Glass Bar */}
      <header
        className="sticky top-0 z-30 border-b border-[var(--glass-border)] backdrop-blur-xl"
        style={{ background: 'var(--header-glass)' }}
      >
        <div className="max-w-5xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="h-9 px-3 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-extrabold flex items-center gap-1.5 text-sub hover:text-main cursor-pointer"
              >
                {isFa ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
                <span>{isFa ? 'صفحه اصلی' : 'Landing'}</span>
              </button>
            )}
            <div className="flex items-center gap-2">
              <DollarinoBrandMark size={32} />
              <span className="text-sm font-black hidden sm:inline">
                {isFa ? 'دلارینو ولت' : 'Dollarino Wallet'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {onToggleLang && (
              <button
                type="button"
                onClick={onToggleLang}
                className="h-9 px-2.5 rounded-xl surface-soft border border-[var(--glass-border)] text-[11px] font-black flex items-center gap-1 text-sub hover:text-main cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-blue-500" />
                <span>{isFa ? 'EN' : 'FA'}</span>
              </button>
            )}
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                className="w-9 h-9 rounded-xl surface-soft border border-[var(--glass-border)] grid place-items-center text-sub hover:text-main cursor-pointer"
              >
                {theme === 'cosmic' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-blue-600" />}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-3 sm:p-6">
        <div className="w-full max-w-[460px] space-y-4">
          {reasonMessage && (
            <div className="panel rounded-2xl p-3.5 border-blue-500/40 bg-blue-500/10 text-xs font-bold text-blue-700 dark:text-sky-200 flex items-center gap-2.5">
              <Lock className="w-4 h-4 shrink-0 text-blue-500" />
              <span>{reasonMessage}</span>
            </div>
          )}

          {/* Main Authentication Card */}
          <div className="panel rounded-[28px] p-5 sm:p-6 space-y-5">
            <div className="flex items-center gap-3.5">
              <DollarinoBrandMark size={46} />
              <div>
                <h1 className="text-base sm:text-lg font-black leading-tight">
                  {isFa ? 'ورود و ثبت‌نام در دلارینو ولت' : 'Sign In to Dollarino Wallet'}
                </h1>
                <p className="text-[11.5px] text-dim mt-0.5">
                  {isFa
                    ? 'پس از ورود، دسترسی فوری به دمو رایگان و کیف‌پول باز می‌شود'
                    : 'Sign in once to unlock Free Demo, Wallet Sync & 24/7 Bots'}
                </p>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-xs font-bold leading-relaxed">
                {error}
              </div>
            )}

            {notice && (
              <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-bold leading-relaxed">
                {notice}
              </div>
            )}

            {challengeToken ? (
              <form onSubmit={handleVerify2fa} className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-black text-blue-500">
                  <ShieldCheck className="w-4 h-4" />
                  <span>{isFa ? 'تایید دوعاملی Google Authenticator' : 'Google Authenticator 2FA Verification'}</span>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  dir="ltr"
                  className="w-full text-center tracking-[0.45em] text-xl font-black num py-3.5 field"
                  required
                />
                <button
                  type="submit"
                  disabled={busy || totpCode.length !== 6}
                  className="w-full btn-cobalt py-3 rounded-xl text-xs font-black cursor-pointer"
                >
                  {busy ? '...' : isFa ? 'تایید و ورود' : 'Verify & Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChallengeToken(null);
                    setTotpCode('');
                  }}
                  className="w-full py-2 text-xs font-bold text-dim hover:text-main cursor-pointer"
                >
                  {isFa ? 'بازگشت' : 'Back'}
                </button>
              </form>
            ) : (
              <>
                {/* Google OAuth Quick Button */}
                {p?.googleEnabled !== false && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (!p?.googleConfigured) {
                        setError(
                          isFa
                            ? 'ورود مستقیم Google OAuth هنوز توسط مدیر در پنل تنظیم نشده است. می‌توانید از تب «جیمیل + کد تایید» استفاده کنید.'
                            : 'Google OAuth Client ID is not configured in Admin Panel yet. Use Gmail + OTP below.'
                        );
                        return;
                      }
                      window.location.href = '/api/auth/google/start';
                    }}
                    className="w-full h-11 px-4 rounded-2xl bg-white dark:bg-white/95 text-slate-900 border border-slate-300/80 shadow-sm hover:brightness-95 flex items-center justify-center gap-2.5 text-xs font-black transition cursor-pointer"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                      <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                    </svg>
                    <span>{isFa ? 'ادامه با حساب جیمیل (Google)' : 'Continue with Google'}</span>
                  </button>
                )}

                <div className="flex items-center gap-3 text-[10.5px] font-bold text-dim">
                  <div className="flex-1 h-px bg-[var(--glass-border)]" />
                  <span>{isFa ? 'یا انتخاب روش ورود' : 'OR CHOOSE METHOD'}</span>
                  <div className="flex-1 h-px bg-[var(--glass-border)]" />
                </div>

                {/* Clean 4-Method Segmented Control */}
                <div className="grid grid-cols-4 gap-1.5 p-1.5 rounded-2xl surface-soft">
                  {[
                    { id: 'email_otp' as const, label: isFa ? 'جیمیل OTP' : 'Gmail OTP', icon: <Mail className="w-4 h-4" /> },
                    { id: 'telegram' as const, label: isFa ? 'تلگرام' : 'Telegram', icon: <TelegramSvg className="w-4 h-4" /> },
                    { id: 'wallet' as const, label: isFa ? 'کیف‌پول' : 'Wallet', icon: <Wallet className="w-4 h-4" /> },
                    { id: 'password' as const, label: isFa ? 'رمز عبور' : 'Password', icon: <KeyRound className="w-4 h-4" /> },
                  ].map((m) => {
                    const active = tab === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setTab(m.id);
                          setError(null);
                        }}
                        className={`py-2.5 px-1.5 rounded-xl text-[10.5px] font-black flex flex-col items-center justify-center gap-1.5 transition cursor-pointer ${
                          active
                            ? 'btn-cobalt shadow-sm'
                            : 'text-sub hover:text-main hover:bg-black/5 dark:hover:bg-white/5'
                        }`}
                      >
                        {m.icon}
                        <span className="truncate max-w-full">{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Tab 1: Gmail + OTP */}
                {tab === 'email_otp' && (
                  <div className="space-y-3">
                    {!otpSent ? (
                      <form onSubmit={handleSendOtp} className="space-y-3">
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold text-sub">
                            {isFa
                              ? 'جیمیل خود را وارد کنید (ورود یا ثبت‌نام بدون نیاز به رمز):'
                              : 'Enter your Gmail address for instant passwordless verification:'}
                          </label>
                          <div className="relative">
                            <Mail className="w-4 h-4 text-dim absolute top-1/2 -translate-y-1/2 start-3.5" />
                            <input
                              type="email"
                              value={otpEmail}
                              onChange={(e) => setOtpEmail(e.target.value)}
                              placeholder="name@gmail.com"
                              dir="ltr"
                              className="w-full ps-10 pe-3.5 py-3 field text-xs"
                              required
                            />
                          </div>
                        </div>
                        <button
                          type="submit"
                          disabled={busy}
                          className="w-full btn-cobalt py-3 rounded-2xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
                        >
                          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                          <span>{isFa ? 'ارسال کد تایید ۶ رقمی' : 'Send 6-Digit Verification Code'}</span>
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleVerifyOtp} className="space-y-3">
                        {otpPreviewCode && (
                          <div className="p-3 rounded-2xl bg-blue-500/12 border border-blue-500/30 flex items-center justify-between text-xs">
                            <span className="font-bold text-blue-600 dark:text-sky-300">
                              {isFa ? 'کد تایید (کلیک برای کپی خودکار):' : 'Preview Code (click to autofill):'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setOtpCode(otpPreviewCode)}
                              className="font-black num text-sm tracking-widest px-3 py-1 rounded-xl bg-blue-600 text-white cursor-pointer"
                            >
                              {otpPreviewCode}
                            </button>
                          </div>
                        )}
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="000000"
                          dir="ltr"
                          className="w-full text-center tracking-[0.45em] text-lg font-black num py-3 field"
                          required
                        />
                        <button
                          type="submit"
                          disabled={busy || otpCode.length !== 6}
                          className="w-full btn-cobalt py-3 rounded-2xl text-xs font-black cursor-pointer"
                        >
                          {busy ? '...' : isFa ? 'تایید کد و ورود به دلارینو' : 'Verify & Enter Dollarino'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setOtpCode('');
                          }}
                          className="w-full py-1.5 text-[11px] font-bold text-dim hover:text-main cursor-pointer"
                        >
                          {isFa ? 'تغییر ایمیل / ارسال مجدد' : 'Change email / resend'}
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* Tab 2: Telegram */}
                {tab === 'telegram' && (
                  <div className="space-y-3.5 text-center">
                    <div className="surface-soft rounded-2xl p-4 space-y-2">
                      <div className="w-12 h-12 rounded-2xl bg-[#229ED9]/15 text-[#229ED9] mx-auto grid place-items-center">
                        <TelegramSvg className="w-6 h-6" />
                      </div>
                      <div className="text-xs font-black">
                        {isFa ? 'ورود سریع و یک‌کلیکی با تلگرام' : 'Instant One-Tap Telegram Login'}
                      </div>
                      <p className="text-[11px] text-sub leading-relaxed">
                        {isFa
                          ? 'ربات رسمی دلارینو باز می‌شود؛ با زدن دکمه Start به‌طور خودکار وارد حساب خود می‌شوید.'
                          : 'Opens the official Dollarino Telegram Bot — tap Start to authenticate automatically.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleTelegramStart}
                      className="w-full py-3 rounded-2xl bg-[#229ED9] hover:bg-[#1e8ec4] text-white text-xs font-black flex items-center justify-center gap-2 shadow-lg shadow-[#229ED9]/25 transition cursor-pointer"
                    >
                      <TelegramSvg className="w-4 h-4" />
                      <span>{isFa ? 'اتصال و ورود با تلگرام' : 'Continue with Telegram'}</span>
                    </button>
                    {tgDeepLink && (
                      <div className="p-3 rounded-2xl surface-soft border border-[#229ED9]/35 space-y-1.5 text-xs">
                        <div className="flex items-center justify-center gap-2 font-bold text-[#229ED9]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{isFa ? 'در انتظار زدن Start در ربات تلگرام...' : 'Waiting for /start in Telegram Bot...'}</span>
                        </div>
                        <a
                          href={tgDeepLink}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] underline text-blue-500 font-bold"
                        >
                          {isFa ? 'باز کردن مجدد ربات تلگرام' : 'Re-open Telegram Bot'}
                        </a>
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 3: Real Brand Wallet Sign-In */}
                {tab === 'wallet' && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] text-sub leading-relaxed">
                      {isFa
                        ? 'ورود مستقیم با امضای رمزنگاری بدون کارمزد (Zero-Gas) از کیف‌پول شخصی:'
                        : 'Zero-gas cryptographic wallet login across EVM, Solana & TRON:'}
                    </p>

                    {[
                      {
                        wallet: 'trustwallet' as const,
                        title: 'Trust Wallet / EVM',
                        sub: isFa ? 'اتریوم، BSC، Base، آربیتروم' : 'Ethereum, BSC, Base, Arbitrum',
                        chains: ['ethereum', 'bsc', 'base'] as const,
                        onClick: () => void handleWalletSignIn('evm', 'trustwallet'),
                      },
                      {
                        wallet: 'metamask' as const,
                        title: 'MetaMask / OKX / Rabby',
                        sub: isFa ? 'تمامی ولت‌های مرورگر EVM' : 'All EVM Browser Extensions',
                        chains: ['ethereum', 'bsc'] as const,
                        onClick: () => void handleWalletSignIn('evm', 'metamask'),
                      },
                      {
                        wallet: 'phantom' as const,
                        title: 'Phantom / Solana',
                        sub: isFa ? 'شبکه سولانا (SOL / SPL)' : 'Solana Network (Ed25519)',
                        chains: ['solana'] as const,
                        onClick: () => void handleWalletSignIn('solana', 'phantom'),
                      },
                      {
                        wallet: 'tronlink' as const,
                        title: 'TronLink / TRON',
                        sub: isFa ? 'شبکه ترون (TRX / TRC20)' : 'TRON Network (TRC20)',
                        chains: ['tron'] as const,
                        onClick: () => void handleWalletSignIn('tron'),
                      },
                    ].map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        disabled={busy}
                        onClick={item.onClick}
                        className="w-full p-3 rounded-2xl surface-soft border border-[var(--glass-border)] hover:border-blue-500/50 transition flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <WalletLogo wallet={item.wallet} size={36} />
                          <div className="text-start min-w-0">
                            <div className="text-xs font-black text-main truncate">{item.title}</div>
                            <div className="text-[10.5px] text-dim truncate">{item.sub}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="flex items-center -space-x-1 rtl:space-x-reverse">
                            {item.chains.map((c) => (
                              <ChainLogo key={c} chain={c} size={18} />
                            ))}
                          </div>
                          {isFa ? <ChevronLeft className="w-4 h-4 text-dim" /> : <ChevronRight className="w-4 h-4 text-dim" />}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* Tab 4: Username/Email + Password */}
                {tab === 'password' && (
                  <form onSubmit={handlePasswordSubmit} className="space-y-3">
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl surface-soft">
                      <button
                        type="button"
                        onClick={() => setPwdMode('login')}
                        className={`py-2 rounded-lg text-xs font-black transition cursor-pointer ${
                          pwdMode === 'login' ? 'bg-blue-500 text-white shadow-sm' : 'text-dim hover:text-main'
                        }`}
                      >
                        {isFa ? 'ورود به حساب' : 'Sign In'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPwdMode('register')}
                        className={`py-2 rounded-lg text-xs font-black transition cursor-pointer ${
                          pwdMode === 'register' ? 'bg-blue-500 text-white shadow-sm' : 'text-dim hover:text-main'
                        }`}
                      >
                        {isFa ? 'ثبت‌نام جدید' : 'Create Account'}
                      </button>
                    </div>

                    {pwdMode === 'register' ? (
                      <>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-dim absolute top-1/2 -translate-y-1/2 start-3.5" />
                          <input
                            type="email"
                            value={regEmail}
                            onChange={(e) => setRegEmail(e.target.value)}
                            placeholder={isFa ? 'جیمیل / ایمیل' : 'Gmail / Email'}
                            dir="ltr"
                            className="w-full ps-10 pe-3.5 py-2.5 field text-xs"
                            required
                          />
                        </div>
                        <div className="relative">
                          <User className="w-4 h-4 text-dim absolute top-1/2 -translate-y-1/2 start-3.5" />
                          <input
                            type="text"
                            value={regUsername}
                            onChange={(e) => setRegUsername(e.target.value)}
                            placeholder={isFa ? 'نام کاربری (اختیاری)' : 'Username (optional)'}
                            dir="ltr"
                            className="w-full ps-10 pe-3.5 py-2.5 field text-xs"
                          />
                        </div>
                      </>
                    ) : (
                      <div className="relative">
                        <User className="w-4 h-4 text-dim absolute top-1/2 -translate-y-1/2 start-3.5" />
                        <input
                          type="text"
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder={isFa ? 'ایمیل یا نام کاربری (مثلاً owner)' : 'Email or username (e.g. owner)'}
                          dir="ltr"
                          className="w-full ps-10 pe-3.5 py-2.5 field text-xs"
                          required
                        />
                      </div>
                    )}

                    <div className="relative">
                      <Lock className="w-4 h-4 text-dim absolute top-1/2 -translate-y-1/2 start-3.5" />
                      <input
                        type={showPwd ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isFa ? 'رمز عبور (حداقل ۶ کاراکتر)' : 'Password (6+ chars)'}
                        dir="ltr"
                        className="w-full ps-10 pe-10 py-2.5 field text-xs"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        className="absolute top-1/2 -translate-y-1/2 end-3 text-dim hover:text-main cursor-pointer"
                      >
                        {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full btn-cobalt py-3 rounded-2xl text-xs font-black cursor-pointer"
                    >
                      {busy
                        ? '...'
                        : pwdMode === 'register'
                          ? isFa
                            ? 'ایجاد حساب کاربری و ورود'
                            : 'Create Account & Continue'
                          : isFa
                            ? 'ورود با رمز عبور'
                            : 'Sign In'}
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
