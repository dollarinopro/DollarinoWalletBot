import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  ExternalLink,
  Gift,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Moon,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  User,
  Wallet,
} from 'lucide-react';
import { apiFetch, getApiBase, setStoredToken } from '../lib/api';
import { isAndroidNativeApp, openNativeOrBrowserUrl } from '../lib/mobile-bridge';
import type { Lang } from '../lib/i18n';
import {
  buildTrustWalletDappOpenUrl,
  connectAllWalletChains,
  hasAnyInjectedWallet,
  isMobileWalletPlatform,
  signTrustWalletNonce,
  waitForWalletProviders,
} from '../lib/trustwallet';
import { getTelegramWebApp, isInsideTelegramMiniApp } from '../lib/telegram';
import { DollarinoBrandMark } from '../components/BrandGraphics';
import { WalletLogo } from '../components/BrandLogos';

function GoogleColorLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function AuthPage({
  lang,
  setLang,
  isLight,
  onToggleDaylight,
  initialMode = 'register',
  initial2faToken = null,
  externalError,
  onBack,
  onSuccess,
}: {
  lang: Lang;
  setLang: (l: Lang) => void;
  isLight: boolean;
  onToggleDaylight: () => void;
  initialMode?: 'login' | 'register';
  initial2faToken?: string | null;
  externalError?: string | null;
  onBack?: () => void;
  onSuccess: () => Promise<void> | void;
}) {
  const isFa = lang === 'fa';
  const initialRefParam =
    typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('ref') || '').trim().toUpperCase() : '';
  const [mode, setMode] = useState<'register' | 'login'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [referralCode, setReferralCode] = useState(initialRefParam);
  const [loading, setLoading] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotStep, setForgotStep] = useState<'request' | 'confirm'>('request');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [forgotBusy, setForgotBusy] = useState(false);
  const [walletLoading, setWalletLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [twDappDeepLink, setTwDappDeepLink] = useState<string | null>(null);
  const [apiReady, setApiReady] = useState<boolean | null>(null);
  const [providersLoaded, setProvidersLoaded] = useState(false);
  const [providers, setProviders] = useState<{
    passwordLoginEnabled: boolean;
    publicSignupEnabled: boolean;
    walletAuthEnabled: boolean;
    telegramAuthEnabled: boolean;
    telegramBotConfigured?: boolean;
    googleAuthEnabled: boolean;
    googleConfigured: boolean;
    googleClientId?: string | null;
    botUsername?: string;
    telegramBotUrl?: string;
    defaultAdminReferralCode?: string | null;
  }>({
    passwordLoginEnabled: true,
    publicSignupEnabled: true,
    walletAuthEnabled: true,
    telegramAuthEnabled: true,
    telegramBotConfigured: false,
    googleAuthEnabled: true,
    googleConfigured: false,
    botUsername: '',
    telegramBotUrl: '',
  });
  const [challengeToken, setChallengeToken] = useState<string | null>(initial2faToken);
  const [challengeType, setChallengeType] = useState<'TOTP' | 'SECONDARY_PASSWORD'>('TOTP');
  const [totpCode, setTotpCode] = useState('');
  const [secondaryPwd, setSecondaryPwd] = useState('');
  const [verifying2fa, setVerifying2fa] = useState(false);
  const autoTwSignupTriggeredRef = useRef(false);

  const isSidePanelEmbed =
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('embed') === 'sidepanel' ||
      sessionStorage.getItem('dollarino_embed_sidepanel') === '1' ||
      window.self !== window.top);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initial2faToken) setChallengeToken(initial2faToken);
  }, [initial2faToken]);

  useEffect(() => {
    apiFetch<{ ok: boolean }>('/api/health')
      .then((r) => setApiReady(Boolean(r.ok)))
      .catch(() => setApiReady(false));
    apiFetch<{
      passwordLoginEnabled?: boolean;
      publicSignupEnabled?: boolean;
      walletAuthEnabled?: boolean;
      telegramAuthEnabled?: boolean;
      telegramBotConfigured?: boolean;
      googleAuthEnabled?: boolean;
      googleConfigured?: boolean;
      googleEnabled?: boolean;
      googleClientId?: string | null;
      botUsername?: string;
      telegramBotUsername?: string;
      telegramBotUrl?: string;
      defaultAdminReferralCode?: string | null;
    }>('/api/auth/providers')
      .then((p) => {
        const resolvedBot = (p.botUsername || p.telegramBotUsername || '').replace(/^@/, '');
        const next = {
          passwordLoginEnabled: p.passwordLoginEnabled !== false,
          publicSignupEnabled: p.publicSignupEnabled !== false,
          walletAuthEnabled: p.walletAuthEnabled !== false,
          telegramAuthEnabled: p.telegramAuthEnabled !== false,
          telegramBotConfigured: Boolean(p.telegramBotConfigured),
          googleAuthEnabled: p.googleAuthEnabled !== false,
          googleConfigured: Boolean(p.googleConfigured ?? p.googleEnabled),
          googleClientId: p.googleClientId ?? null,
          botUsername: resolvedBot,
          telegramBotUrl: p.telegramBotUrl || (resolvedBot ? `https://t.me/${resolvedBot}?start=web_auth` : ''),
          defaultAdminReferralCode: p.defaultAdminReferralCode ?? null,
        };
        setProviders(next);
        setProvidersLoaded(true);
        const anyPublicAuth =
          next.publicSignupEnabled || next.walletAuthEnabled || next.telegramAuthEnabled || next.googleAuthEnabled;
        if (!anyPublicAuth) {
          setMode('login');
        }
      })
      .catch(() => setProvidersLoaded(true));
  }, []);

  const cleanRef = referralCode.trim().replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
  const cleanBotUsername = (providers.botUsername || '').replace(/^@/, '');
  const telegramBotUrl = cleanBotUsername
    ? cleanRef
      ? `https://t.me/${cleanBotUsername}?start=${encodeURIComponent(`web_auth__REF_${cleanRef}`)}`
      : `https://t.me/${cleanBotUsername}?start=web_auth`
    : providers.telegramBotUrl || '';
  const insideTelegramMiniApp = isInsideTelegramMiniApp();
  const hasAnyExternalMethod =
    providers.walletAuthEnabled || providers.googleAuthEnabled || providers.telegramAuthEnabled;
  const hasAnySignupMethod =
    providers.publicSignupEnabled ||
    providers.walletAuthEnabled ||
    providers.googleAuthEnabled ||
    providers.telegramAuthEnabled;

  const handleWalletAuth = useCallback(async () => {
    setError(null);
    setTwDappDeepLink(null);
    setWalletLoading(true);
    try {
      await waitForWalletProviders(250);
      if (!hasAnyInjectedWallet()) {
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://dollarino.pages.dev';
        const target = new URL(origin);
        target.searchParams.set('auth_screen', '1');
        target.searchParams.set('auth_mode', 'register');
        target.searchParams.set('tw_signup', '1');
        if (cleanRef) target.searchParams.set('ref', cleanRef);
        const dappUrl = buildTrustWalletDappOpenUrl(target.toString());
        setTwDappDeepLink(dappUrl);
        if (isMobileWalletPlatform() && !isSidePanelEmbed) {
          window.location.href = dappUrl;
          return;
        }
        window.open(dappUrl, '_blank', 'noopener,noreferrer');
        setError(
          isFa
            ? 'سایت داخل مرورگر امن Trust Wallet باز شد. آنجا دکمه Confirm یا Sign را بزنید تا حساب شما متصل شود.'
            : 'Opened Dollarino inside Trust Wallet. Tap Confirm / Sign there to finish connecting.'
        );
        return;
      }

      const all = await connectAllWalletChains();
      if (!all.evmAddress) {
        throw new Error(
          isFa
            ? 'آدرس کیف‌پول دریافت نشد. لطفاً برنامه کیف‌پول خود را باز و تایید کنید.'
            : 'Wallet address was not received. Please unlock your wallet and try again.'
        );
      }

      const nonceRes = await apiFetch<{ ok: boolean; nonce: string; message: string }>('/api/auth/wallet/nonce', {
        method: 'POST',
        body: JSON.stringify({ address: all.evmAddress }),
      });

      const signature = await signTrustWalletNonce(all.evmAddress, nonceRes.message);
      const res = await apiFetch<{
        token?: string;
        requires2fa?: boolean;
        challengeType?: 'TOTP' | 'SECONDARY_PASSWORD';
        challengeToken?: string;
      }>('/api/auth/wallet/verify', {
        method: 'POST',
        body: JSON.stringify({
          address: all.evmAddress,
          signature,
          nonce: nonceRes.nonce,
          solanaAddress: all.solanaAddress || undefined,
          tronAddress: all.tronAddress || undefined,
          tonAddress: all.tonAddress || undefined,
          referralCode: cleanRef || undefined,
        }),
      });

      if (res.requires2fa && res.challengeToken) {
        setChallengeType(res.challengeType || 'TOTP');
        setChallengeToken(res.challengeToken);
        return;
      }
      if (res.token) {
        setStoredToken(res.token);
        await onSuccess();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'USER_REJECTED') {
        setError(isFa ? 'تایید اتصال کیف‌پول توسط شما لغو شد.' : 'Wallet signature was cancelled.');
      } else {
        setError(msg);
      }
    } finally {
      setWalletLoading(false);
    }
  }, [cleanRef, isFa, isSidePanelEmbed, onSuccess]);

  useEffect(() => {
    if (typeof window === 'undefined' || autoTwSignupTriggeredRef.current) return;
    const qp = new URLSearchParams(window.location.search);
    if (qp.get('tw_signup') !== '1') return;
    autoTwSignupTriggeredRef.current = true;
    void waitForWalletProviders(220).then(() => {
      if (!hasAnyInjectedWallet()) return;
      qp.delete('tw_signup');
      const nextQ = qp.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${nextQ ? `?${nextQ}` : ''}`);
      void handleWalletAuth();
    });
  }, [handleWalletAuth]);

  const handleTelegramMiniAppAuth = async () => {
    setError(null);
    const tg = getTelegramWebApp();
    if (!tg?.initData) {
      setError(
        isFa
          ? 'اتصال خودکار ربات تلگرام هنوز در تنظیمات ادمین تکمیل نشده است. همین الان می‌توانید با ایمیل در ۲۰ ثانیه ثبت‌نام کنید.'
          : 'Telegram bot setup is not complete in admin settings yet. You can sign up with email in 20 seconds right here.'
      );
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ token?: string; requires2fa?: boolean; challengeType?: 'TOTP' | 'SECONDARY_PASSWORD'; challengeToken?: string }>(
        '/api/auth/telegram-webapp',
        { method: 'POST', body: JSON.stringify({ initData: tg.initData }) }
      );
      if (res.requires2fa && res.challengeToken) {
        setChallengeType(res.challengeType || 'TOTP');
        setChallengeToken(res.challengeToken);
        return;
      }
      if (res.token) {
        setStoredToken(res.token);
        await onSuccess();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Telegram authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleTelegramMissingNotice = () => {
    setError(
      isFa
        ? 'نام ربات تلگرام هنوز در پنل مدیریت ثبت نشده است. فعلاً با فرم ایمیل در بالا ظرف ۲۰ ثانیه رایگان ثبت‌نام کنید!'
        : 'Telegram bot username is not linked by the site admin yet. Sign up free with Email above in 20 seconds!'
    );
  };

  const handleGoogleAuth = () => {
    setError(null);
    if (!providers.googleAuthEnabled) {
      setError(
        isFa
          ? 'ورود با گوگل در حال حاضر غیرفعال است. می‌توانید با ایمیل ثبت‌نام کنید.'
          : 'Google Sign-In is currently disabled. You can register with Email above.'
      );
      return;
    }
    if (!providers.googleConfigured) {
      setError(
        isFa
          ? 'ورود سریع با گوگل هنوز توسط ادمین سایت راه‌اندازی نشده است. از ثبت‌نام ساده با ایمیل در بالا استفاده کنید!'
          : 'Google Sign-In has not been connected by the site admin yet. Use Email signup above!'
      );
      return;
    }
    setGoogleLoading(true);
    const params = new URLSearchParams();
    if (cleanRef) params.set('ref', cleanRef);
    const isAndroid = isAndroidNativeApp();
    if (isAndroid) params.set('client', 'android');
    if (typeof window !== 'undefined' && window.location.origin) {
      params.set('web_origin', window.location.origin);
    }
    const qs = params.toString();
    const startUrl = `${getApiBase()}/api/auth/google/start${qs ? `?${qs}` : ''}`;
    if (isAndroid && openNativeOrBrowserUrl(startUrl)) {
      setGoogleLoading(false);
      return;
    }
    if (isSidePanelEmbed) {
      window.open(`${window.location.origin}${startUrl}`, '_blank', 'noopener,noreferrer');
      setGoogleLoading(false);
      return;
    }
    window.location.href = startUrl;
  };

  const submitPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const cleanId = identifier.trim();
      if (cleanId.length < 2) {
        throw new Error(isFa ? 'لطفاً ایمیل یا نام کاربری خود را بنویسید.' : 'Please enter your email or username.');
      }
      if (password.length < 1) {
        throw new Error(isFa ? 'رمز عبور را وارد کنید.' : 'Please enter your password.');
      }
      const res = await apiFetch<{
        token?: string;
        requires2fa?: boolean;
        challengeType?: 'TOTP' | 'SECONDARY_PASSWORD';
        challengeToken?: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: cleanId, password }),
      });

      if (res.requires2fa && res.challengeToken) {
        setChallengeType(res.challengeType || 'TOTP');
        setChallengeToken(res.challengeToken);
        return;
      }
      if (res.token) {
        setStoredToken(res.token);
        await onSuccess();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication error');
    } finally {
      setLoading(false);
    }
  };

  const submitQuickDemo = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ token?: string }>('/api/auth/quick-demo', {
        method: 'POST',
      });
      if (res.token) {
        setStoredToken(res.token);
        await onSuccess();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick demo error');
    } finally {
      setLoading(false);
    }
  };

  const submitEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (regUsername.trim().length < 2) {
        throw new Error(isFa ? 'نام کاربری باید حداقل ۲ حرف باشد.' : 'Username must be at least 2 characters.');
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(regEmail.trim())) {
        throw new Error(isFa ? 'لطفاً یک ایمیل معتبر وارد کنید.' : 'Please enter a valid email address.');
      }
      if (regPassword.length < 6) {
        throw new Error(isFa ? 'رمز عبور باید حداقل ۶ حرف یا عدد باشد.' : 'Password must be at least 6 characters.');
      }
      const res = await apiFetch<{ token?: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: regUsername.trim(),
          email: regEmail.trim(),
          password: regPassword,
          referralCode: cleanRef || undefined,
        }),
      });
      if (res.token) {
        setStoredToken(res.token);
        await onSuccess();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration error');
    } finally {
      setLoading(false);
    }
  };

  const submit2faVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setVerifying2fa(true);
    setError(null);
    try {
      const payload =
        challengeType === 'SECONDARY_PASSWORD'
          ? { challengeToken, secondaryPassword: secondaryPwd.trim() }
          : { challengeToken, code: totpCode.trim(), clientTimestampMs: Date.now() };
      const res = await apiFetch<{ ok: boolean; token: string }>('/api/auth/2fa/verify-login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStoredToken(res.token);
      setChallengeToken(null);
      setTotpCode('');
      setSecondaryPwd('');
      await onSuccess();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isFa
            ? challengeType === 'SECONDARY_PASSWORD'
              ? 'رمز دوم امنیتی نامعتبر است'
              : 'کد تایید نامعتبر است'
            : 'Invalid verification code'
      );
    } finally {
      setVerifying2fa(false);
    }
  };

  const shownError = error || externalError;

  const renderTelegramQuickCard = (compact = false) => {
    if (!providers.telegramAuthEnabled) return null;
    if (compact) {
      if (insideTelegramMiniApp) {
        return (
          <button
            type="button"
            onClick={() => void handleTelegramMiniAppAuth()}
            className="flex-1 min-w-[96px] py-2.5 px-2.5 rounded-xl surface-soft hover:bg-sky-500/15 border border-sky-500/30 text-[11px] font-bold text-main flex items-center justify-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5 text-sky-400" />
            <span>{isFa ? 'تلگرام' : 'Telegram'}</span>
          </button>
        );
      }
      if (telegramBotUrl) {
        return (
          <a
            href={telegramBotUrl}
            target="_blank"
            rel="noreferrer"
            className="flex-1 min-w-[96px] py-2.5 px-2.5 rounded-xl surface-soft hover:bg-sky-500/15 border border-sky-500/30 text-[11px] font-bold text-main flex items-center justify-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5 text-sky-400" />
            <span>{isFa ? 'تلگرام' : 'Telegram'}</span>
          </a>
        );
      }
      return (
        <button
          type="button"
          onClick={handleTelegramMissingNotice}
          className="flex-1 min-w-[96px] py-2.5 px-2.5 rounded-xl surface-soft border hairline text-[11px] font-bold text-dim flex items-center justify-center gap-1.5"
        >
          <Send className="w-3.5 h-3.5 text-sky-400" />
          <span>{isFa ? 'تلگرام' : 'Telegram'}</span>
        </button>
      );
    }

    if (insideTelegramMiniApp) {
      return (
        <button
          type="button"
          onClick={() => void handleTelegramMiniAppAuth()}
          disabled={loading}
          className="w-full rounded-2xl p-3.5 bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/35 text-start flex items-center justify-between gap-3 transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 grid place-items-center shrink-0">
              <Send className="w-5 h-5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black text-main">
                {isFa ? 'ورود فوری از همین تلگرام' : 'Continue Inside Telegram'}
              </div>
              <p className="text-[11px] text-dim truncate">
                {isFa ? 'ورود تک‌لمسی و خودکار بدون نیاز به رمز' : 'Instant 1-tap login without a password'}
              </p>
            </div>
          </div>
          <Send className="w-4 h-4 text-sky-400 shrink-0" />
        </button>
      );
    }

    if (telegramBotUrl) {
      return (
        <a
          href={telegramBotUrl}
          target="_blank"
          rel="noreferrer"
          className="w-full rounded-2xl p-3.5 bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/35 text-start flex items-center justify-between gap-3 transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 grid place-items-center shrink-0">
              <Send className="w-5 h-5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black text-main flex items-center gap-1.5 flex-wrap">
                <span>
                  {isFa ? (
                    <>
                      ساخت حساب و ورود با ربات تلگرام{' '}
                      {cleanBotUsername && <span dir="ltr" className="font-mono-num text-sky-400">@{cleanBotUsername}</span>}
                    </>
                  ) : (
                    `Continue with Telegram${cleanBotUsername ? ` (@${cleanBotUsername})` : ''}`
                  )}
                </span>
              </div>
              <p className="text-[11px] text-dim truncate">
                {isFa ? 'بدون نیاز به رمز + دریافت پیام معاملات در تلگرام' : '1-tap access + live trade notifications'}
              </p>
            </div>
          </div>
          <ExternalLink className="w-4 h-4 text-sky-400 shrink-0" />
        </a>
      );
    }

    return (
      <button
        type="button"
        onClick={handleTelegramMissingNotice}
        className="w-full rounded-2xl p-3.5 surface-soft border hairline text-start flex items-center justify-between gap-3 opacity-85 hover:opacity-100 transition"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 grid place-items-center shrink-0">
            <Send className="w-5 h-5 text-sky-400" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-black text-main">
              {isFa ? 'ساخت حساب با ربات تلگرام' : 'Continue with Telegram Bot'}
            </div>
            <p className="text-[11px] text-dim truncate">
              {isFa ? 'به‌زودی فعال می‌شود (فعلاً با ایمیل شروع کنید)' : 'Coming soon (start with email above)'}
            </p>
          </div>
        </div>
        <ExternalLink className="w-4 h-4 text-dim shrink-0" />
      </button>
    );
  };

  return (
    <div dir={isFa ? 'rtl' : 'ltr'} className="min-h-screen app-shell flex flex-col items-center justify-center p-4 py-6">
      <div className="w-full max-w-[470px] space-y-4">
        <div className="flex items-center justify-between text-xs">
          {onBack ? (
            <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-dim hover:text-main font-bold transition">
              <ArrowLeft className={`w-4 h-4 ${isFa ? 'rotate-180' : ''}`} />
              <span>{isFa ? 'بازگشت به صفحه اصلی' : 'Back to Home'}</span>
            </button>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={onToggleDaylight} className="p-2 rounded-xl btn-ghost" aria-label="Toggle theme">
              {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-[#f7c85c]" />}
            </button>
            <button type="button" onClick={() => setLang(isFa ? 'en' : 'fa')} className="px-3 py-2 rounded-xl btn-ghost text-main font-bold inline-flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" style={{ color: 'var(--gold)' }} />
              <span>{isFa ? 'English' : 'فارسی'}</span>
            </button>
          </div>
        </div>

        <div className="panel rounded-[28px] p-5 sm:p-7 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <DollarinoBrandMark size={44} glow />
              <div className="min-w-0">
                <h1 className="font-display font-bold text-xl text-main">Dollarino</h1>
                <p className="text-xs text-dim truncate">
                  {challengeToken
                    ? challengeType === 'SECONDARY_PASSWORD'
                      ? isFa
                        ? 'ورود مرحله دوم حساب مدیر'
                        : 'Admin Second-Step Check'
                      : isFa
                        ? 'کد ۶ رقمی تایید دو مرحله‌ای'
                        : 'Two-Factor Verification'
                    : hasAnySignupMethod
                      ? isFa
                        ? 'ساخت حساب رایگان (۲۰ ثانیه) و ورود'
                        : 'Free Account in 20s & Sign In'
                      : isFa
                        ? 'ورود به حساب کاربری'
                        : 'Sign In to Your Account'}
                </p>
              </div>
            </div>
            {apiReady !== null && (
              <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 ${apiReady ? 'badge-signal' : 'bg-rose-500/15 text-loss'}`}>
                {apiReady ? (isFa ? 'آنلاین' : 'Online') : isFa ? 'آفلاین' : 'Offline'}
              </span>
            )}
          </div>

          {shownError && (
            <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs font-bold text-loss space-y-2 leading-relaxed">
              <p>{shownError}</p>
              {twDappDeepLink && (
                <a
                  href={twDappDeepLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 text-jade border border-emerald-500/40 text-[11px] font-black"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{isFa ? 'باز کردن در Trust Wallet' : 'Open in Trust Wallet'}</span>
                </a>
              )}
            </div>
          )}

          {challengeToken ? (
            <form onSubmit={submit2faVerify} className="space-y-4">
              {challengeType === 'SECONDARY_PASSWORD' ? (
                <>
                  <div className="surface-soft rounded-2xl p-4 border hairline space-y-2">
                    <div className="flex items-center gap-2 text-sm font-black text-main">
                      <KeyRound className="w-4 h-4 text-brand" />
                      <span>{isFa ? 'رمز دوم امنیتی را وارد کنید' : 'Enter Second-Step Password'}</span>
                    </div>
                    <p className="text-[11px] text-dim leading-relaxed">
                      {isFa
                        ? 'پس از تایید، می‌توانید نام کاربری، رمز جدید و کد Google Authenticator را تنظیم کنید.'
                        : 'After verifying, you will set your new login details and Google Authenticator 2FA.'}
                    </p>
                  </div>

                  <div className="relative" dir="ltr">
                    <Lock className="w-4 h-4 text-dim absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="password"
                      autoFocus
                      required
                      dir="ltr"
                      value={secondaryPwd}
                      onChange={(e) => setSecondaryPwd(e.target.value)}
                      placeholder={isFa ? 'رمز دوم امنیتی مدیر' : 'Secondary admin password'}
                      className="field pl-10 pr-3.5 text-sm font-mono-num text-left py-3"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={verifying2fa || secondaryPwd.trim().length < 1}
                    className="btn-gold w-full py-3.5 rounded-2xl text-xs font-black flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {verifying2fa && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isFa ? 'تایید و ادامه' : 'Verify & Continue'}</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="surface-soft rounded-2xl p-4 border hairline space-y-2">
                    <div className="flex items-center gap-2 text-sm font-black text-main">
                      <Smartphone className="w-4 h-4 text-jade" />
                      <span>{isFa ? 'کد ۶ رقمی تایید دو مرحله‌ای' : 'Enter 6-Digit Authenticator Code'}</span>
                    </div>
                    <p className="text-[11px] text-dim leading-relaxed">
                      {isFa
                        ? 'برنامه Google Authenticator (یا Authy) را باز کنید و کد ۶ رقمی حساب دلارینو را وارد نمایید.'
                        : 'Open Google Authenticator and enter the 6-digit code for your Dollarino account.'}
                    </p>
                  </div>

                  <input
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    maxLength={6}
                    dir="ltr"
                    value={totpCode}
                    onChange={(e) =>
                      setTotpCode(
                        e.target.value
                          .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
                          .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
                          .replace(/\D/g, '')
                          .slice(0, 6)
                      )
                    }
                    placeholder="000000"
                    className="field text-center text-2xl font-mono-num tracking-[0.45em] py-3"
                  />

                  <button
                    type="submit"
                    disabled={verifying2fa || totpCode.trim().length !== 6}
                    className="btn-gold w-full py-3.5 rounded-2xl text-xs font-black flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {verifying2fa && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isFa ? 'تایید و ورود' : 'Verify & Sign In'}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setChallengeToken(null);
                  setChallengeType('TOTP');
                  setTotpCode('');
                  setSecondaryPwd('');
                  setError(null);
                }}
                className="w-full py-2 text-[11px] font-bold text-dim hover:text-main"
              >
                {isFa ? 'بازگشت به صفحه ورود' : 'Back to Sign In'}
              </button>
            </form>
          ) : (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={() => void submitQuickDemo()}
                className="w-full py-3 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-400 text-xs font-black flex items-center justify-center gap-2 transition"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>
                  {isFa
                    ? 'ورود فوری ۱-کلیکی به محیط کامل دمو ($10,000 سرمایه آزمایشی بدون ثبت‌نام)'
                    : '1-Click Instant Demo Access ($10,000 Play Balance — No Signup Needed)'}
                </span>
              </button>

              <div className="grid grid-cols-2 p-1 rounded-2xl surface-soft gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`py-2.5 rounded-xl text-xs font-bold transition ${mode === 'login' ? 'btn-gold' : 'text-dim hover:text-main'}`}
                >
                  {isFa ? 'قبلاً حساب دارم (ورود)' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`py-2.5 rounded-xl text-xs font-bold transition ${mode === 'register' ? 'btn-gold' : 'text-dim hover:text-main'}`}
                >
                  {isFa ? 'ساخت حساب رایگان' : 'Create Free Account'}
                </button>
              </div>

              {mode === 'register' ? (
                <div className="space-y-4">
                  {!hasAnySignupMethod && providersLoaded ? (
                    <div className="surface-soft rounded-2xl p-4 border hairline text-xs text-sub leading-relaxed space-y-2.5">
                      <div className="flex items-center gap-2 font-black text-main">
                        <ShieldCheck className="w-4 h-4 text-brand shrink-0" />
                        <span>{isFa ? 'ثبت‌نام موقتاً بسته است' : 'Registration Is Temporarily Closed'}</span>
                      </div>
                      <p className="text-[11px] text-dim">
                        {isFa
                          ? 'در حال حاضر فقط ورود برای کاربران فعلی یا مدیر سایت فعال است.'
                          : 'Only existing account sign-in is enabled right now.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          setError(null);
                        }}
                        className="btn-gold w-full py-2.5 rounded-xl text-xs font-black"
                      >
                        {isFa ? 'رفتن به صفحه ورود' : 'Go to Sign In'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="rounded-2xl p-3.5 bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-main leading-relaxed flex items-start gap-2.5">
                        <Sparkles className="w-4 h-4 text-jade shrink-0 mt-0.5" />
                        <span>
                          {isFa
                            ? 'شروع کاملاً رایگان است! بلافاصله ۱۰,۰۰۰ دلار پول آزمایشی می‌گیری تا بدون هیچ ریسکی تمرین کنی.'
                            : '100% free to start! You get $10,000 in play money right away so you can practice with zero risk.'}
                        </span>
                      </div>

                      {providers.publicSignupEnabled && (
                        <form onSubmit={submitEmailRegister} className="space-y-2.5">
                          <div className="text-[11px] font-bold text-main flex items-center justify-between">
                            <span>{isFa ? 'روش ساده با ایمیل (پیشنهاد برای تازه‌کارها):' : 'Quick Email Signup (Recommended):'}</span>
                            <span className="text-[10px] text-jade font-bold">{isFa ? '۲۰ ثانیه' : '20 sec'}</span>
                          </div>
                          <div className="relative" dir="ltr">
                            <User className="w-4 h-4 text-dim absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              required
                              minLength={2}
                              dir={isFa && !regUsername ? 'rtl' : 'ltr'}
                              value={regUsername}
                              onChange={(e) => setRegUsername(e.target.value)}
                              placeholder={isFa ? 'نام کاربری انگلیسی (مثلاً ali123)' : 'Pick a username (e.g. alex123)'}
                              className={`field pl-10 pr-3.5 text-xs ${isFa && !regUsername ? 'text-right' : 'text-left'}`}
                            />
                          </div>
                          <div className="relative" dir="ltr">
                            <Mail className="w-4 h-4 text-dim absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="email"
                              required
                              dir={isFa && !regEmail ? 'rtl' : 'ltr'}
                              value={regEmail}
                              onChange={(e) => setRegEmail(e.target.value)}
                              placeholder={isFa ? 'ایمیل شما (مثلاً name@gmail.com)' : 'Your email (name@gmail.com)'}
                              className={`field pl-10 pr-3.5 text-xs ${isFa && !regEmail ? 'text-right' : 'text-left'}`}
                            />
                          </div>
                          <div className="relative" dir="ltr">
                            <Lock className="w-4 h-4 text-dim absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="password"
                              required
                              minLength={6}
                              dir={isFa && !regPassword ? 'rtl' : 'ltr'}
                              value={regPassword}
                              onChange={(e) => setRegPassword(e.target.value)}
                              placeholder={isFa ? 'رمز عبور دلخواه (حداقل ۶ حرف یا عدد)' : 'Create password (min 6 chars)'}
                              className={`field pl-10 pr-3.5 text-xs ${isFa && !regPassword ? 'text-right' : 'text-left'}`}
                            />
                          </div>
                          <div className="space-y-1 pt-0.5">
                            <label className="text-[11px] font-bold text-sub flex items-center justify-between">
                              <span>{isFa ? 'کد دعوت از دوست (اختیاری)' : 'Friend Referral Code (Optional)'}</span>
                              {cleanRef && <span className="text-[10px] text-jade font-bold">{isFa ? 'فعال شد ✓' : 'Applied ✓'}</span>}
                            </label>
                            <div className="relative" dir="ltr">
                              <Gift className="w-4 h-4 text-jade absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                type="text"
                                dir={isFa && !referralCode ? 'rtl' : 'ltr'}
                                value={referralCode}
                                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                                placeholder={isFa ? 'کد دعوت از دوست (اگر داری اینجا بنویس)' : 'Friend referral code (optional)'}
                                className={`field pl-10 pr-3.5 text-xs font-mono-num ${isFa && !referralCode ? 'text-right' : 'text-left'}`}
                              />
                            </div>
                          </div>
                          <button
                            type="submit"
                            disabled={loading}
                            className="btn-gold w-full py-3.5 rounded-2xl text-xs font-black flex items-center justify-center gap-2 shadow-lg"
                          >
                            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                            <span>{isFa ? 'ساخت حساب رایگان و دریافت ۱۰,۰۰۰ دلار تمرینی' : 'Create Free Account & Get $10,000 Play Money'}</span>
                          </button>
                        </form>
                      )}

                      {!providers.publicSignupEnabled && (
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-sub block">
                            {isFa ? 'کد دعوت از دوست (اختیاری):' : 'Friend Referral Code (Optional):'}
                          </label>
                          <div className="relative" dir="ltr">
                            <Gift className="w-4 h-4 text-jade absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              dir={isFa && !referralCode ? 'rtl' : 'ltr'}
                              value={referralCode}
                              onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                              placeholder={isFa ? 'کد دعوت از دوست (اگر داری اینجا بنویس)' : 'Optional invite code'}
                              className={`field pl-10 pr-3.5 text-xs font-mono-num ${isFa && !referralCode ? 'text-right' : 'text-left'}`}
                            />
                          </div>
                        </div>
                      )}

                      {hasAnyExternalMethod && (
                        <div className="space-y-2.5 pt-1">
                          <div className="relative py-1 flex items-center justify-center">
                            <div className="border-t hairline w-full" />
                            <span className="px-3 text-[10px] font-bold text-dim bg-[var(--panel)] shrink-0">
                              {isFa ? 'یا ثبت‌نام با یک کلیک از طریق' : 'OR SIGN UP FAST WITH'}
                            </span>
                            <div className="border-t hairline w-full" />
                          </div>

                          {renderTelegramQuickCard(false)}

                          {providers.googleAuthEnabled && (
                            <button
                              type="button"
                              onClick={handleGoogleAuth}
                              disabled={googleLoading}
                              className={`w-full rounded-2xl p-3.5 border text-start flex items-center justify-between gap-3 transition ${
                                providers.googleConfigured
                                  ? 'bg-white/10 hover:bg-white/15 border-white/25'
                                  : 'surface-soft border-white/10 opacity-85 hover:opacity-100'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-xl bg-white grid place-items-center shrink-0 shadow-sm">
                                  <GoogleColorLogo size={20} />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-black text-main">
                                    {isFa ? 'ادامه با حساب گوگل (Gmail)' : 'Continue with Google'}
                                  </div>
                                  <p className="text-[11px] text-dim truncate">
                                    {providers.googleConfigured
                                      ? isFa
                                        ? 'ورود سریع و مطمئن با جیمیل شما'
                                        : 'Instant sign-in with your Gmail'
                                      : isFa
                                        ? 'به‌زودی فعال می‌شود (فعلاً با ایمیل وارد شوید)'
                                        : 'Coming soon (sign in with email above)'}
                                  </p>
                                </div>
                              </div>
                              {googleLoading ? <Loader2 className="w-4 h-4 animate-spin text-main shrink-0" /> : <ExternalLink className="w-4 h-4 text-dim shrink-0" />}
                            </button>
                          )}

                          {providers.walletAuthEnabled && (
                            <button
                              type="button"
                              onClick={() => void handleWalletAuth()}
                              disabled={walletLoading}
                              className="w-full rounded-2xl p-3.5 bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/35 text-start flex items-center justify-between gap-3 transition"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 grid place-items-center shrink-0">
                                  <WalletLogo wallet="trustwallet" size={24} />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-black text-main">
                                    {isFa ? 'اتصال کیف‌پول شخصی (Trust Wallet)' : 'Connect Personal Wallet (Trust Wallet)'}
                                  </div>
                                  <p className="text-[11px] text-dim leading-relaxed">
                                    {isFa ? 'رایگان و بدون کارمزد · برای وقتی خودت کیف‌پول داری' : 'Free & 0 gas · Great if you already have a wallet'}
                                  </p>
                                </div>
                              </div>
                              {walletLoading ? <Loader2 className="w-4 h-4 animate-spin text-jade shrink-0" /> : <Wallet className="w-4 h-4 text-jade shrink-0" />}
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : forgotMode ? (
                <div className="space-y-3.5">
                  <div className="surface-soft rounded-2xl p-3.5 text-[11px] text-sub leading-relaxed space-y-1">
                    <div className="font-black text-main flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-brand" />
                      <span>{isFa ? 'بازیابی رمز عبور فراموش‌شده' : 'Recover Forgotten Password'}</span>
                    </div>
                    <p className="text-dim">
                      {isFa
                        ? 'اگر حساب به تلگرام وصل باشد لینک ورود به ربات ارسال می‌شود؛ وگرنه کد ۶ رقمی به ایمیل فرستاده می‌شود.'
                        : 'If Telegram is linked we send a 1-click bot link; otherwise a 6-digit reset code is emailed.'}
                    </p>
                  </div>

                  {forgotMessage && (
                    <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-jade leading-relaxed">
                      {forgotMessage}
                    </div>
                  )}

                  {forgotStep === 'request' ? (
                    <div className="space-y-3">
                      <div className="relative" dir="ltr">
                        <User className="w-4 h-4 text-dim absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          dir={isFa && !forgotIdentifier ? 'rtl' : 'ltr'}
                          value={forgotIdentifier}
                          onChange={(e) => setForgotIdentifier(e.target.value)}
                          placeholder={isFa ? 'ایمیل یا نام کاربری حساب' : 'Email or username'}
                          className={`field pl-10 pr-3.5 text-xs ${isFa && !forgotIdentifier ? 'text-right' : 'text-left'}`}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={forgotBusy || !forgotIdentifier.trim()}
                        onClick={async () => {
                          setError(null);
                          setForgotMessage(null);
                          setForgotBusy(true);
                          try {
                            const res = await apiFetch<{ ok: boolean; method?: string; message?: string }>(
                              '/api/auth/password-reset/request',
                              {
                                method: 'POST',
                                body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
                              }
                            );
                            setForgotMessage(
                              res.message ||
                                (isFa ? 'لینک یا کد بازیابی ارسال شد.' : 'Recovery message sent.')
                            );
                            if (res.method === 'email_otp') {
                              setForgotStep('confirm');
                            }
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Recovery request failed');
                          } finally {
                            setForgotBusy(false);
                          }
                        }}
                        className="btn-gold w-full py-3 rounded-2xl text-xs font-black flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {forgotBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>{isFa ? 'ارسال لینک / کد بازیابی' : 'Send Recovery Link / Code'}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        maxLength={6}
                        value={forgotCode}
                        onChange={(e) =>
                          setForgotCode(
                            e.target.value
                              .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
                              .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
                              .replace(/\D/g, '')
                              .slice(0, 6)
                          )
                        }
                        placeholder="000000"
                        className="field text-center font-mono-num tracking-[0.4em] text-base"
                      />
                      <input
                        type="password"
                        minLength={6}
                        dir={isFa && !forgotNewPassword ? 'rtl' : 'ltr'}
                        value={forgotNewPassword}
                        onChange={(e) => setForgotNewPassword(e.target.value)}
                        placeholder={isFa ? 'رمز عبور جدید (حداقل ۶ حرف)' : 'New password (min 6 chars)'}
                        className={`field text-xs ${isFa && !forgotNewPassword ? 'text-right' : 'text-left'}`}
                      />
                      <button
                        type="button"
                        disabled={forgotBusy || forgotCode.length !== 6 || forgotNewPassword.length < 6}
                        onClick={async () => {
                          setError(null);
                          setForgotBusy(true);
                          try {
                            const res = await apiFetch<{ ok: boolean; message?: string }>(
                              '/api/auth/password-reset/confirm',
                              {
                                method: 'POST',
                                body: JSON.stringify({
                                  identifier: forgotIdentifier.trim(),
                                  code: forgotCode,
                                  newPassword: forgotNewPassword,
                                }),
                              }
                            );
                            const okText = res.message || (isFa ? 'رمز عبور با موفقیت تغییر یافت! اکنون با رمز جدید وارد شوید.' : 'Password reset! Sign in with your new password.');
                            setForgotMessage(okText);
                            setLoginNotice(okText);
                            setForgotMode(false);
                            setForgotStep('request');
                            setIdentifier(forgotIdentifier.trim());
                            setPassword('');
                            setForgotCode('');
                            setForgotNewPassword('');
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Reset confirm failed');
                          } finally {
                            setForgotBusy(false);
                          }
                        }}
                        className="btn-emerald w-full py-3 rounded-2xl text-xs font-black disabled:opacity-50"
                      >
                        {forgotBusy ? '...' : isFa ? 'ثبت رمز عبور جدید و ورود' : 'Set New Password'}
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setForgotMode(false);
                      setForgotStep('request');
                      setForgotMessage(null);
                      setError(null);
                    }}
                    className="w-full py-2 text-[11px] font-bold text-sub hover:text-main transition"
                  >
                    {isFa ? 'بازگشت به ورود با رمز' : 'Back to Password Sign In'}
                  </button>
                </div>
              ) : (
                <form onSubmit={submitPasswordLogin} className="space-y-3.5">
                  {loginNotice && (
                    <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-jade font-bold">
                      {loginNotice}
                    </div>
                  )}
                  <div className="surface-soft rounded-2xl p-3 text-[11px] text-sub leading-relaxed flex items-start gap-2">
                    <KeyRound className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                    <span>
                      {isFa
                        ? 'اگر قبلاً حساب ساخته‌اید، ایمیل (یا نام کاربری) و رمزتان را وارد کنید:'
                        : 'Already have an account? Enter your email (or username) and password:'}
                    </span>
                  </div>

                  <div className="relative" dir="ltr">
                    <User className="w-4 h-4 text-dim absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      dir={isFa && !identifier ? 'rtl' : 'ltr'}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={isFa ? 'ایمیل یا نام کاربری' : 'Email or username'}
                      className={`field pl-10 pr-3.5 text-xs ${isFa && !identifier ? 'text-right' : 'text-left'}`}
                    />
                  </div>

                  <div className="relative" dir="ltr">
                    <Lock className="w-4 h-4 text-dim absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="password"
                      required
                      dir={isFa && !password ? 'rtl' : 'ltr'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isFa ? 'رمز عبور' : 'Password'}
                      className={`field pl-10 pr-3.5 text-xs ${isFa && !password ? 'text-right' : 'text-left'}`}
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMode(true);
                        setForgotStep('request');
                        setForgotIdentifier(identifier);
                        setForgotMessage(null);
                        setError(null);
                      }}
                      className="text-[11px] font-bold text-brand hover:underline"
                    >
                      {isFa ? 'رمز عبورت را فراموش کرده‌ای؟' : 'Forgot password?'}
                    </button>
                  </div>

                  <button type="submit" disabled={loading} className="btn-gold w-full py-3.5 rounded-2xl text-xs font-black flex items-center justify-center gap-2">
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isFa ? 'ورود به حساب دلارینو' : 'Sign In to Dollarino'}</span>
                  </button>

                  {hasAnyExternalMethod && (
                    <>
                      <div className="relative py-1 flex items-center justify-center">
                        <div className="border-t hairline w-full" />
                        <span className="px-2.5 text-[10px] font-bold text-dim bg-[var(--panel)] shrink-0">
                          {isFa ? 'یا ورود سریع با' : 'OR QUICK SIGN IN WITH'}
                        </span>
                        <div className="border-t hairline w-full" />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {providers.walletAuthEnabled && (
                          <button
                            type="button"
                            onClick={() => void handleWalletAuth()}
                            disabled={walletLoading}
                            className="flex-1 min-w-[96px] py-2.5 px-2.5 rounded-xl surface-soft hover:bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-main flex items-center justify-center gap-1.5"
                          >
                            <WalletLogo wallet="trustwallet" size={16} />
                            <span>{isFa ? 'کیف‌پول' : 'Wallet'}</span>
                          </button>
                        )}
                        {providers.googleAuthEnabled && (
                          <button
                            type="button"
                            onClick={handleGoogleAuth}
                            className="flex-1 min-w-[96px] py-2.5 px-2.5 rounded-xl surface-soft hover:bg-white/15 border border-white/20 text-[11px] font-bold text-main flex items-center justify-center gap-1.5"
                          >
                            <GoogleColorLogo size={15} />
                            <span>Google</span>
                          </button>
                        )}
                        {renderTelegramQuickCard(true)}
                      </div>
                    </>
                  )}
                </form>
              )}
            </>
          )}

          <p className="text-[11px] text-dim flex items-center justify-center gap-1.5 pt-2 border-t hairline text-center">
            <Bot className="w-3.5 h-3.5 text-brand shrink-0" />
            <span>
              {cleanBotUsername
                ? `${isFa ? 'دستیار هوشمند دلارینو' : 'Dollarino Assistant'} · @${cleanBotUsername}`
                : isFa
                  ? 'دلارینو — شروع رایگان با ۱۰,۰۰۰ دلار پول آزمایشی'
                  : 'Dollarino — Start Free With $10,000 Play Money'}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
