import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AtSign,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Edit3,
  ExternalLink,
  Gift,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Mail,
  Save,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import type { Lang } from '../i18n';
import { platformApi, type AuthUserProfile, type TelegramProfilePrefs } from '../lib/platformApi';

function getAvatarColor(seed: string) {
  const palettes = [
    'from-sky-500 to-blue-600',
    'from-indigo-500 to-purple-600',
    'from-emerald-500 to-teal-600',
    'from-amber-500 to-orange-600',
    'from-pink-500 to-rose-600',
  ];
  let sum = 0;
  for (let i = 0; i < seed.length; i++) sum += seed.charCodeAt(i);
  return palettes[sum % palettes.length];
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'D';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export function AccountSecurityCard({
  lang,
  user,
  connectedWalletAddress,
  onOpenAuth,
  onOpenSubscribe,
  onOpenAdmin,
  onUserUpdated,
  onLoggedOut,
}: {
  lang: Lang;
  user: AuthUserProfile | null;
  connectedWalletAddress?: string;
  onOpenAuth: () => void;
  onOpenSubscribe: () => void;
  onOpenAdmin?: () => void;
  onUserUpdated: (user: AuthUserProfile | null) => void;
  onLoggedOut: () => void;
}) {
  const isFa = lang === 'fa';
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; needsReauth?: boolean } | null>(null);
  const [prefs, setPrefs] = useState<TelegramProfilePrefs | null>(null);

  // Telegram-style Profile Edit State
  const [editingProfile, setEditingProfile] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // TOTP 2FA State
  const [totpSetup, setTotpSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // Delete Account State
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');

  // Wallet-Signup / Account Completion & Verification Flows
  const [completionPanel, setCompletionPanel] = useState<'none' | 'email' | 'password' | 'telegram'>('none');
  const [linkEmail, setLinkEmail] = useState(user?.email || '');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailOtpPreview, setEmailOtpPreview] = useState<string | null>(null);
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdUsername, setPwdUsername] = useState(user?.username || '');
  const [tgLinkUrl, setTgLinkUrl] = useState<string | null>(null);
  const [tgLinkCode, setTgLinkCode] = useState<string | null>(null);
  const tgLinkPollRef = useRef<number | null>(null);

  useEffect(() => {
    if (!tgLinkCode) return;
    if (tgLinkPollRef.current) window.clearInterval(tgLinkPollRef.current);
    tgLinkPollRef.current = window.setInterval(async () => {
      try {
        const res = await platformApi.pollProfileTelegramLink(tgLinkCode);
        if (res.status === 'linked' && res.user) {
          setTgLinkCode(null);
          setTgLinkUrl(null);
          setCompletionPanel('none');
          onUserUpdated(res.user);
          setMsg({
            ok: true,
            text: isFa ? 'اکانت تلگرام با موفقیت به حساب شما متصل شد ✓' : 'Telegram account linked ✓',
          });
        } else if (res.status === 'expired') {
          setTgLinkCode(null);
        }
      } catch {
        // ignore transient poll errors
      }
    }, 2500);
    return () => {
      if (tgLinkPollRef.current) window.clearInterval(tgLinkPollRef.current);
    };
  }, [tgLinkCode, isFa]);

  useEffect(() => {
    if (!user) {
      setPrefs(null);
      return;
    }
    setEditDisplayName(user.displayName || '');
    setEditUsername(user.username || user.telegramUsername || '');
    setEditBio(user.bio || '');
    void platformApi
      .getProfile()
      .then((res) => {
        setPrefs(res.profilePrefs);
        if (res.user) {
          setEditDisplayName(res.user.displayName || '');
          setEditUsername(res.user.username || res.user.telegramUsername || '');
          setEditBio(res.user.bio || '');
        }
      })
      .catch(() => undefined);
  }, [user?.id]);

  const copyText = (key: string, val: string, label: string) => {
    void navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    setMsg({ ok: true, text: label });
    setTimeout(() => setCopiedKey(null), 1600);
  };

  if (!user) {
    return (
      <div className="tg-card overflow-hidden">
        <div className="bg-gradient-to-r from-[#2AABEE] to-[#229ED9] p-4 sm:p-5 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-white/20 backdrop-blur grid place-items-center shrink-0 border border-white/30">
              <UserCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="text-sm font-black">
                {isFa ? 'پروفایل تلگرامی دلارینو' : 'Dollarino Telegram Profile'}
              </div>
              <p className="text-[11px] text-white/90">
                {isFa
                  ? 'حالت دمو رایگان است. با تلگرام، جیمیل یا کیف‌پول وارد شوید تا پروفایل شخصی، دعوت دوستان و اشتراک فعال شود.'
                  : 'Sign in with Telegram, Google, OTP, or Wallet to unlock your synced Telegram-style profile & live bots.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-4 py-2 rounded-xl bg-white text-[#1d8cc4] text-xs font-black shadow-sm cursor-pointer hover:bg-white/95"
          >
            {isFa ? 'ورود / ثبت‌نام' : 'Sign In / Register'}
          </button>
        </div>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await platformApi.updateProfile({
        displayName: editDisplayName.trim(),
        username: editUsername.trim(),
        bio: editBio.trim(),
      });
      onUserUpdated(res.user);
      setPrefs(res.profilePrefs);
      setEditingProfile(false);
      setMsg({ ok: true, text: isFa ? 'پروفایل شما با موفقیت ذخیره شد ✓' : 'Profile updated ✓' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Profile update failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDmAlerts = async () => {
    if (!prefs) return;
    setBusy(true);
    try {
      const res = await platformApi.updateProfile({ dmTradeAlerts: !prefs.dmTradeAlerts });
      setPrefs(res.profilePrefs);
      setMsg({
        ok: true,
        text: res.profilePrefs.dmTradeAlerts
          ? isFa
            ? 'اعلان خصوصی معاملات در تلگرام فعال شد ✓'
            : 'Telegram DM trade alerts enabled ✓'
          : isFa
            ? 'اعلان خصوصی معاملات در تلگرام خاموش شد'
            : 'Telegram DM trade alerts muted',
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Toggle failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleStart2fa = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await platformApi.setup2fa();
      const qrDataUrl = await QRCode.toDataURL(res.otpauthUri, { width: 180, margin: 1 });
      setTotpSetup({ secret: res.secret, qrDataUrl });
      setTotpCode('');
    } catch (err: any) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : '2FA setup error',
        needsReauth: err?.status === 401,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await platformApi.enable2fa(totpCode);
      setTotpSetup(null);
      setTotpCode('');
      onUserUpdated(res.user);
      setMsg({ ok: true, text: isFa ? 'تایید دوعاملی Google Authenticator فعال شد!' : 'Google Authenticator 2FA enabled!' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Invalid code' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await platformApi.disable2fa(totpCode);
      setTotpCode('');
      onUserUpdated(res.user);
      setMsg({ ok: true, text: isFa ? 'تایید دوعاملی غیرفعال شد.' : '2FA disabled.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Invalid code' });
    } finally {
      setBusy(false);
    }
  };

  const handleLinkCurrentWallet = async () => {
    if (!connectedWalletAddress || connectedWalletAddress.toLowerCase().startsWith('0xde00')) {
      setMsg({ ok: false, text: isFa ? 'ابتدا یک کیف‌پول واقعی متصل کنید.' : 'Connect a real wallet first.' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await platformApi.linkWallet(connectedWalletAddress);
      onUserUpdated(res.user);
      setMsg({ ok: true, text: isFa ? 'کیف‌پول به حساب شما لینک شد.' : 'Wallet linked to account.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Link error' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await platformApi.deleteAccount(deleteConfirm);
      onUserUpdated(null);
      onLoggedOut();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Delete failed' });
    } finally {
      setBusy(false);
    }
  };

  const activeHandle = user.username || user.telegramUsername;
  const avatarGradient = getAvatarColor(user.id || user.displayName);

  return (
    <div className="space-y-4">
      {/* Telegram-Style Hero Profile Card */}
      <div className="tg-card overflow-hidden">
        {/* Telegram Gradient Header Banner */}
        <div className="relative h-20 sm:h-24 bg-gradient-to-r from-[#2563eb] via-[#2AABEE] to-[#0ea5e9] p-3.5 flex items-start justify-between">
          <div className="flex items-center gap-1.5">
            {user.role === 'owner' && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-400/25 border border-amber-200/40 text-amber-100 text-[10px] font-black inline-flex items-center gap-1 backdrop-blur">
                <Crown className="w-3 h-3" />
                {isFa ? 'مالک پلتفرم' : 'OWNER'}
              </span>
            )}
            {user.role === 'admin' && (
              <span className="px-2.5 py-0.5 rounded-full bg-white/20 border border-white/30 text-white text-[10px] font-black inline-flex items-center gap-1 backdrop-blur">
                <Shield className="w-3 h-3" />
                ADMIN
              </span>
            )}
            {user.activeSubscription ? (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-400/25 border border-emerald-200/40 text-emerald-50 text-[10px] font-black inline-flex items-center gap-1 backdrop-blur">
                <Sparkles className="w-3 h-3" />
                {isFa ? `اشتراک ${user.activeSubscription.planId}` : `PRO ${user.activeSubscription.planId}`}
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-black/20 text-white/90 text-[10px] font-bold backdrop-blur">
                {isFa ? 'نسخه رایگان (دمو)' : 'Free Demo'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEditingProfile((v) => !v)}
              className="px-2.5 py-1 rounded-xl bg-white/20 hover:bg-white/30 text-white text-[11px] font-black inline-flex items-center gap-1 backdrop-blur cursor-pointer transition"
            >
              {editingProfile ? <X className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
              <span>{editingProfile ? (isFa ? 'بستن' : 'Close') : isFa ? 'ویرایش پروفایل' : 'Edit'}</span>
            </button>
            <button
              type="button"
              onClick={() => void platformApi.logout().then(onLoggedOut)}
              className="p-1.5 rounded-xl bg-white/20 hover:bg-rose-500/70 text-white backdrop-blur cursor-pointer transition"
              title={isFa ? 'خروج از حساب' : 'Logout'}
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Avatar + Name + Bio + Telegram-Style Quick Action Pills */}
        <div className="px-4 sm:px-5 pb-4 -mt-10 relative z-10 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-end gap-3 min-w-0">
              <div className="relative shrink-0">
                {user.telegramPhotoUrl ? (
                  <img
                    src={user.telegramPhotoUrl}
                    alt={user.displayName}
                    className="w-20 h-20 rounded-full object-cover border-4 border-[var(--panel-solid)] shadow-lg bg-slate-800"
                  />
                ) : (
                  <div
                    className={`w-20 h-20 rounded-full bg-gradient-to-br ${avatarGradient} border-4 border-[var(--panel-solid)] shadow-lg grid place-items-center text-white text-2xl font-black`}
                  >
                    {getInitials(user.displayName)}
                  </div>
                )}
                <span
                  title={isFa ? 'آنلاین' : 'Online'}
                  className="absolute bottom-1 end-1 w-4 h-4 rounded-full bg-emerald-500 border-2 border-[var(--panel-solid)]"
                />
              </div>

              <div className="pb-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-base sm:text-lg font-black text-main truncate">{user.displayName}</h3>
                  {user.telegramId && <CheckCircle2 className="w-4 h-4 text-[#2AABEE] shrink-0" />}
                </div>
                <div className="text-xs text-sub flex items-center gap-2 flex-wrap">
                  {activeHandle && (
                    <span className="text-[#2AABEE] font-bold" dir="ltr">
                      @{activeHandle}
                    </span>
                  )}
                  <span className="text-[11px] text-emerald-500 font-bold">
                    • {isFa ? 'آنلاین و همگام با ربات' : 'online · synced'}
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Telegram Action Buttons */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={onOpenSubscribe}
                className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-300 text-xs font-black flex items-center gap-1 cursor-pointer"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>{isFa ? 'اشتراک PRO' : 'PRO Plan'}</span>
              </button>
              {prefs?.botUsername && (
                <a
                  href={`https://t.me/${prefs.botUsername}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-[#2AABEE]/15 border border-[#2AABEE]/35 text-[#229ED9] dark:text-sky-300 text-xs font-black flex items-center gap-1"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>@{prefs.botUsername}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {(user.role === 'owner' || user.role === 'admin') && onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="px-3 py-1.5 rounded-xl bg-blue-500/15 border border-blue-500/35 text-blue-600 dark:text-sky-300 text-xs font-black flex items-center gap-1 cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{isFa ? 'پنل مدیریت' : 'Admin'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Bio line */}
          {user.bio && !editingProfile && (
            <div className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs text-sub leading-relaxed">
              {user.bio}
            </div>
          )}

          {/* Inline Telegram-Style Profile Editor */}
          {editingProfile && (
            <form
              onSubmit={handleSaveProfile}
              className="p-3.5 rounded-2xl surface-soft border border-[#2AABEE]/35 space-y-2.5"
            >
              <div className="text-xs font-black text-[#229ED9] dark:text-sky-300">
                {isFa ? 'ویرایش اطلاعات پروفایل تلگرامی' : 'Edit Telegram Profile Info'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  placeholder={isFa ? 'نام نمایشی' : 'Display Name'}
                  maxLength={48}
                  required
                  className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
                />
                <div className="relative">
                  <AtSign className="w-3.5 h-3.5 text-dim absolute start-3 top-2.5" />
                  <input
                    type="text"
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                    placeholder="username"
                    maxLength={32}
                    dir="ltr"
                    className="w-full ps-8 pe-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
                  />
                </div>
              </div>
              <textarea
                rows={2}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                placeholder={isFa ? 'بیوگرافی کوتاه شما (مثلاً: تریدر میم‌کوین و استراتژی مرکب)...' : 'Short bio (up to 140 chars)...'}
                maxLength={140}
                className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="px-3 py-1.5 rounded-xl surface-soft text-xs font-bold text-dim cursor-pointer"
                >
                  {isFa ? 'انصراف' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="btn-tg px-4 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isFa ? 'ذخیره تغییرات' : 'Save Profile'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {msg && (
        <div
          className={`p-3 rounded-2xl text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
            msg.ok ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300' : 'bg-rose-500/12 text-rose-500'
          }`}
        >
          <span>{msg.text}</span>
          {msg.needsReauth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-3 py-1 rounded-lg bg-rose-500 text-white text-[11px] font-black cursor-pointer"
            >
              {isFa ? 'ورود مجدد' : 'Sign In Again'}
            </button>
          )}
        </div>
      )}

      {/* Compact 2x2 Account & Sync Telemetry Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {user.telegramId && (
          <button
            type="button"
            onClick={() => copyText('tgid', user.telegramId!, isFa ? 'آیدی عددی تلگرام کپی شد ✓' : 'Telegram ID copied ✓')}
            className="tg-card p-3 flex items-center gap-3 text-start cursor-pointer hover:border-[#2AABEE]/45 transition"
          >
            <span className="w-9 h-9 rounded-xl bg-[#2AABEE] text-white grid place-items-center shrink-0">
              <Bot className="w-4 h-4" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-dim">{isFa ? 'آیدی تلگرام' : 'Telegram ID'}</div>
              <div className="text-xs font-black text-main num truncate" dir="ltr">
                {user.telegramId}
              </div>
            </div>
            {copiedKey === 'tgid' ? <Check className="w-4 h-4 text-emerald-500 shrink-0" /> : <Copy className="w-4 h-4 text-dim shrink-0" />}
          </button>
        )}

        {user.email && (
          <div className="tg-card p-3 flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-indigo-500 text-white grid place-items-center shrink-0">
              <UserCheck className="w-4 h-4" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-dim">{isFa ? 'ایمیل حساب' : 'Account Email'}</div>
              <div className="text-xs font-black text-main truncate" dir="ltr">
                {user.email}
              </div>
            </div>
            {user.emailVerified && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[10px] font-black shrink-0">
                {isFa ? 'تایید' : 'Verified'}
              </span>
            )}
          </div>
        )}

        {user.primaryWallet && (
          <button
            type="button"
            onClick={() => copyText('wallet', user.primaryWallet!, isFa ? 'آدرس کیف‌پول کپی شد ✓' : 'Wallet copied ✓')}
            className="tg-card p-3 flex items-center gap-3 text-start cursor-pointer hover:border-emerald-500/45 transition"
          >
            <span className="w-9 h-9 rounded-xl bg-emerald-500 text-white grid place-items-center shrink-0">
              <Wallet className="w-4 h-4" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-dim">{isFa ? 'کیف‌پول متصل' : 'Linked Wallet'}</div>
              <div className="text-xs font-black text-main num truncate" dir="ltr">
                {user.primaryWallet}
              </div>
            </div>
            {copiedKey === 'wallet' ? <Check className="w-4 h-4 text-emerald-500 shrink-0" /> : <Copy className="w-4 h-4 text-dim shrink-0" />}
          </button>
        )}

        {prefs && (
          <div className="tg-card p-3 flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-amber-500 text-white grid place-items-center shrink-0">
              <Gift className="w-4 h-4" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-dim flex items-center gap-1.5">
                <span>{isFa ? 'کد دعوت' : 'Invite Code'}</span>
                <span className="px-1.5 py-0.2 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[9.5px] font-black">
                  {prefs.referralCount} {isFa ? 'دعوت' : 'refs'}
                </span>
              </div>
              <div className="text-xs font-black text-main truncate" dir="ltr">
                {prefs.referralCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                copyText(
                  'ref',
                  prefs.referralLink || prefs.referralCode,
                  isFa ? 'لینک دعوت تلگرامی کپی شد ✓' : 'Referral link copied ✓'
                )
              }
              className="px-2.5 py-1.5 rounded-xl surface-soft border border-[var(--glass-border)] text-[11px] font-black flex items-center gap-1 cursor-pointer shrink-0"
            >
              {copiedKey === 'ref' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{isFa ? 'کپی' : 'Copy'}</span>
            </button>
          </div>
        )}

        {prefs && (
          <div className="tg-card p-3 flex items-center gap-3 sm:col-span-2">
            <span className="w-9 h-9 rounded-xl bg-sky-500 text-white grid place-items-center shrink-0">
              <Bell className="w-4 h-4" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-black text-main">
                {isFa ? 'اعلان خصوصی معاملات در تلگرام (DM)' : 'Telegram DM Trade Alerts'}
              </div>
              <div className="text-[11px] text-dim truncate">
                {isFa ? 'ارسال سود/زیان بسته‌شدن پوزیشن به پی‌وی شما' : 'Receive closed position PnL cards in Telegram DM'}
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleDmAlerts}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-black cursor-pointer transition shrink-0 ${
                prefs.dmTradeAlerts
                  ? 'bg-emerald-500 text-white shadow-sm'
                  : 'surface-soft border border-[var(--glass-border)] text-dim'
              }`}
            >
              {prefs.dmTradeAlerts ? (isFa ? 'روشن' : 'ON') : isFa ? 'خاموش' : 'OFF'}
            </button>
          </div>
        )}
      </div>

      {/* Dual-Column Security & Verification Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5 items-start">
      {/* Account Completion & Verification Checklist (especially helpful for Wallet-signed-up users) */}
      {(() => {
        const hasWallet = Boolean(user.primaryWallet && !user.primaryWallet.toLowerCase().startsWith('0xde00'));
        const hasEmail = Boolean(user.email && user.emailVerified);
        const hasTelegram = Boolean(user.telegramId);
        const hasPassword = Boolean(user.hasPassword);
        const has2fa = Boolean(user.totpEnabled);
        const scoreCount = [hasWallet, hasEmail, hasTelegram, hasPassword, has2fa].filter(Boolean).length;
        const pct = Math.round((scoreCount / 5) * 100);

        return (
          <div className="tg-card p-4 space-y-3 border border-blue-500/25">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-black text-main flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-500" />
                  <span>
                    {isFa ? 'تکمیل پروفایل و تایید هویت دلارینو' : 'Dollarino Account Completion & Verification'}
                  </span>
                </div>
                <p className="text-[11px] text-dim mt-0.5">
                  {user.authProvider === 'wallet' && !hasEmail
                    ? isFa
                      ? 'شما با کیف‌پول وارد شده‌اید؛ برای بازیابی حساب در همه دستگاه‌ها، ایمیل، تلگرام یا رمز عبور را تکمیل کنید.'
                      : 'Registered via wallet — verify your email, Telegram, or recovery password for cross-device backup.'
                    : isFa
                      ? 'همگام‌سازی کامل کیف‌پول، ایمیل، تلگرام و امنیت چندلایه روی تمام دستگاه‌ها'
                      : 'Multi-layer account recovery & cross-device wallet synchronization'}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-blue-500/15 text-blue-600 dark:text-sky-300 text-[11px] font-black num shrink-0">
                {pct}%
              </span>
            </div>

            <div className="w-full h-1.5 rounded-full surface-soft overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-emerald-500 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {/* 1. Wallet Ownership */}
              <div className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Wallet className={`w-4 h-4 shrink-0 ${hasWallet ? 'text-emerald-500' : 'text-amber-500'}`} />
                  <div className="min-w-0">
                    <div className="font-black text-main truncate">{isFa ? 'مالکیت کیف‌پول' : 'Wallet Ownership'}</div>
                    <div className="text-[10.5px] text-dim truncate">
                      {hasWallet ? (isFa ? 'امضا و همگام‌سازی شده' : 'Verified & synced') : isFa ? 'بدون ولت دائمی' : 'No wallet linked'}
                    </div>
                  </div>
                </div>
                {hasWallet ? (
                  <span className="text-[10px] font-black text-emerald-500">✓</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleLinkCurrentWallet}
                    className="px-2 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-black cursor-pointer"
                  >
                    {isFa ? 'اتصال' : 'Link'}
                  </button>
                )}
              </div>

              {/* 2. Email OTP Verification */}
              <div className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Mail className={`w-4 h-4 shrink-0 ${hasEmail ? 'text-emerald-500' : 'text-blue-500'}`} />
                  <div className="min-w-0">
                    <div className="font-black text-main truncate">{isFa ? 'تایید ایمیل (OTP)' : 'Verified Email'}</div>
                    <div className="text-[10.5px] text-dim truncate" dir="ltr">
                      {hasEmail ? user.email : isFa ? 'ثبت‌نشده' : 'Not verified'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLinkEmail(user.email || '');
                    setEmailOtpSent(false);
                    setCompletionPanel((p) => (p === 'email' ? 'none' : 'email'));
                  }}
                  className="px-2 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-[10px] font-black cursor-pointer shrink-0"
                >
                  {hasEmail ? (isFa ? 'تغییر' : 'Edit') : isFa ? 'تایید ایمیل' : 'Verify'}
                </button>
              </div>

              {/* 3. Telegram Sync */}
              <div className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Bot className={`w-4 h-4 shrink-0 ${hasTelegram ? 'text-emerald-500' : 'text-[#2AABEE]'}`} />
                  <div className="min-w-0">
                    <div className="font-black text-main truncate">{isFa ? 'اتصال تلگرام' : 'Telegram Sync'}</div>
                    <div className="text-[10.5px] text-dim truncate" dir="ltr">
                      {hasTelegram ? `@${user.telegramUsername || user.telegramId}` : isFa ? 'متصل نشده' : 'Not linked'}
                    </div>
                  </div>
                </div>
                {hasTelegram ? (
                  <span className="text-[10px] font-black text-emerald-500">✓</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setMsg(null);
                      try {
                        const res = await platformApi.startProfileTelegramLink();
                        setTgLinkUrl(res.deepLink);
                        setTgLinkCode(res.code);
                        setCompletionPanel('telegram');
                        window.open(res.deepLink, '_blank', 'noopener,noreferrer');
                      } catch (err) {
                        setMsg({ ok: false, text: err instanceof Error ? err.message : 'Telegram link error' });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="px-2 py-1 rounded-lg bg-[#2AABEE] text-white text-[10px] font-black cursor-pointer shrink-0"
                  >
                    {isFa ? 'اتصال ربات' : 'Link Bot'}
                  </button>
                )}
              </div>

              {/* 4. Recovery Password & @username */}
              <div className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound className={`w-4 h-4 shrink-0 ${hasPassword ? 'text-emerald-500' : 'text-amber-500'}`} />
                  <div className="min-w-0">
                    <div className="font-black text-main truncate">{isFa ? 'رمز عبور بازیابی' : 'Recovery Password'}</div>
                    <div className="text-[10.5px] text-dim truncate">
                      {hasPassword ? (isFa ? 'تنظیم شده ✓' : 'Configured ✓') : isFa ? 'تنظیم‌نشده' : 'Not set'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPwdUsername(user.username || '');
                    setPwdNew('');
                    setPwdCurrent('');
                    setCompletionPanel((p) => (p === 'password' ? 'none' : 'password'));
                  }}
                  className="px-2 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-[10px] font-black cursor-pointer shrink-0"
                >
                  {hasPassword ? (isFa ? 'تغییر' : 'Change') : isFa ? 'تنظیم رمز' : 'Set Password'}
                </button>
              </div>
            </div>

            {/* Inline Email OTP Form */}
            {completionPanel === 'email' && (
              <div className="p-3 rounded-2xl surface-soft border border-blue-500/35 space-y-2.5">
                <div className="text-xs font-black text-blue-500">
                  {isFa ? 'تایید و اتصال جیمیل با کد ۶ رقمی (OTP)' : 'Link & Verify Email via 6-Digit OTP'}
                </div>
                {!emailOtpSent ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="email"
                      value={linkEmail}
                      onChange={(e) => setLinkEmail(e.target.value)}
                      placeholder="name@gmail.com"
                      dir="ltr"
                      className="flex-1 px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy || !linkEmail.includes('@')}
                      onClick={async () => {
                        setBusy(true);
                        setMsg(null);
                        try {
                          const r = await platformApi.sendProfileEmailOtp(linkEmail);
                          setEmailOtpSent(true);
                          setEmailOtpPreview(r.previewCode || null);
                        } catch (err) {
                          setMsg({ ok: false, text: err instanceof Error ? err.message : 'OTP send failed' });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="btn-cobalt px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer"
                    >
                      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isFa ? 'ارسال کد' : 'Send Code'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {emailOtpPreview && (
                      <div className="text-[11px] font-bold text-blue-500 flex items-center justify-between">
                        <span>{isFa ? 'کد پیش‌نمایش:' : 'Preview Code:'}</span>
                        <button
                          type="button"
                          onClick={() => setEmailOtpCode(emailOtpPreview)}
                          className="px-2.5 py-0.5 rounded-lg bg-blue-600 text-white font-black num cursor-pointer"
                        >
                          {emailOtpPreview}
                        </button>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={emailOtpCode}
                        onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        dir="ltr"
                        className="flex-1 px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs num text-center tracking-widest"
                      />
                      <button
                        type="button"
                        disabled={busy || emailOtpCode.length !== 6}
                        onClick={async () => {
                          setBusy(true);
                          setMsg(null);
                          try {
                            const r = await platformApi.verifyProfileEmailOtp(linkEmail, emailOtpCode);
                            onUserUpdated(r.user);
                            setCompletionPanel('none');
                            setEmailOtpSent(false);
                            setEmailOtpCode('');
                            setMsg({ ok: true, text: isFa ? 'ایمیل شما تایید و ثبت شد ✓' : 'Email verified ✓' });
                          } catch (err) {
                            setMsg({ ok: false, text: err instanceof Error ? err.message : 'Verify failed' });
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="btn-cobalt px-4 py-2 rounded-xl text-xs font-black cursor-pointer"
                      >
                        {isFa ? 'تایید' : 'Verify'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Inline Set Recovery Password Form */}
            {completionPanel === 'password' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  setMsg(null);
                  try {
                    const r = await platformApi.setProfilePassword({
                      currentPassword: user.hasPassword ? pwdCurrent : undefined,
                      newPassword: pwdNew,
                      username: pwdUsername.trim() || undefined,
                    });
                    onUserUpdated(r.user);
                    setCompletionPanel('none');
                    setPwdNew('');
                    setPwdCurrent('');
                    setMsg({ ok: true, text: isFa ? 'رمز عبور بازیابی ذخیره شد ✓' : 'Password saved ✓' });
                  } catch (err) {
                    setMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to save password' });
                  } finally {
                    setBusy(false);
                  }
                }}
                className="p-3 rounded-2xl surface-soft border border-amber-500/35 space-y-2"
              >
                <div className="text-xs font-black text-amber-500">
                  {isFa ? 'تنظیم نام کاربری و رمز عبور بازیابی (حداقل ۸ کاراکتر)' : 'Set Username & Recovery Password (min 8 chars)'}
                </div>
                {user.hasPassword && (
                  <input
                    type="password"
                    value={pwdCurrent}
                    onChange={(e) => setPwdCurrent(e.target.value)}
                    placeholder={isFa ? 'رمز عبور فعلی' : 'Current Password'}
                    dir="ltr"
                    required
                    className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
                  />
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={pwdUsername}
                    onChange={(e) => setPwdUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                    placeholder={isFa ? 'نام کاربری (اختیاری)' : 'Username (optional)'}
                    dir="ltr"
                    className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
                  />
                  <input
                    type="password"
                    minLength={8}
                    value={pwdNew}
                    onChange={(e) => setPwdNew(e.target.value)}
                    placeholder={isFa ? 'رمز عبور جدید (حداقل ۸ حرف)' : 'New Password (8+ chars)'}
                    dir="ltr"
                    required
                    className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCompletionPanel('none')}
                    className="px-3 py-1.5 rounded-xl surface-soft text-xs font-bold text-dim cursor-pointer"
                  >
                    {isFa ? 'بستن' : 'Cancel'}
                  </button>
                  <button type="submit" disabled={busy || pwdNew.length < 8} className="btn-cobalt px-4 py-1.5 rounded-xl text-xs font-black cursor-pointer">
                    {isFa ? 'ذخیره رمز عبور' : 'Save Password'}
                  </button>
                </div>
              </form>
            )}

            {/* Inline Telegram Bot Link Pending */}
            {completionPanel === 'telegram' && tgLinkUrl && (
              <div className="p-3 rounded-2xl surface-soft border border-[#2AABEE]/40 space-y-2 text-xs">
                <div className="font-black text-[#229ED9] dark:text-sky-300 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{isFa ? 'در انتظار تایید Start داخل ربات تلگرام...' : 'Waiting for Start inside Telegram bot...'}</span>
                </div>
                <a
                  href={tgLinkUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2AABEE] text-white font-black"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>{isFa ? 'باز کردن ربات تلگرام' : 'Open Telegram Bot'}</span>
                </a>
              </div>
            )}
          </div>
        );
      })()}

      {/* Google Authenticator 2FA + Security Actions */}
      <div className="tg-card p-4 space-y-3">
        <div className="surface-soft rounded-2xl p-3.5 border border-[var(--glass-border)] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black">
              <ShieldCheck className={`w-4 h-4 ${user.totpEnabled ? 'text-emerald-500' : 'text-blue-500'}`} />
              <span>{isFa ? 'تایید دوعاملی Google Authenticator (TOTP)' : 'Google Authenticator 2FA'}</span>
            </div>
            <span
              className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                user.totpEnabled ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-500/15 text-dim'
              }`}
            >
              {user.totpEnabled ? (isFa ? 'فعال' : 'Active') : isFa ? 'غیرفعال' : 'Off'}
            </span>
          </div>

          {user.totpEnabled ? (
            <form onSubmit={handleDisable2fa} className="flex items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={isFa ? 'کد ۶ رقمی برای غیرفعال‌سازی' : '6-digit code to disable'}
                className="flex-1 px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs num"
                required
              />
              <button
                type="submit"
                disabled={busy || totpCode.length !== 6}
                className="px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-500 text-xs font-black cursor-pointer"
              >
                {isFa ? 'غیرفعال‌سازی' : 'Disable'}
              </button>
            </form>
          ) : totpSetup ? (
            <form onSubmit={handleEnable2fa} className="space-y-2.5">
              <div className="flex flex-col sm:flex-row items-center gap-3">
                <img src={totpSetup.qrDataUrl} alt="2FA QR" className="w-36 h-36 rounded-xl bg-white p-1.5 border" />
                <div className="space-y-2 flex-1 min-w-0">
                  <p className="text-[11px] text-sub">
                    {isFa
                      ? 'کد QR را با برنامه Google Authenticator اسکن کنید یا کلید زیر را دستی وارد کنید:'
                      : 'Scan QR in Google Authenticator or copy the setup secret:'}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <code className="text-[11px] font-mono px-2 py-1 rounded bg-black/10 dark:bg-white/10 truncate flex-1">
                      {totpSetup.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText('totp', totpSetup.secret, isFa ? 'کلید مخفی کپی شد' : 'Secret copied')}
                      className="p-1.5 rounded-lg surface-soft border border-[var(--glass-border)] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={isFa ? 'کد ۶ رقمی تایید' : '6-digit code'}
                  className="flex-1 px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs num"
                  required
                />
                <button type="submit" disabled={busy || totpCode.length !== 6} className="btn-tg px-4 py-2 rounded-xl text-xs font-black cursor-pointer">
                  {isFa ? 'تایید و فعال‌سازی' : 'Activate'}
                </button>
                <button
                  type="button"
                  onClick={() => setTotpSetup(null)}
                  className="px-3 py-2 rounded-xl surface-soft text-xs text-dim cursor-pointer"
                >
                  {isFa ? 'انصراف' : 'Cancel'}
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleStart2fa}
              className="w-full py-2 rounded-xl surface-soft border border-[var(--glass-border)] hover:border-blue-500 text-xs font-extrabold cursor-pointer"
            >
              {isFa ? 'راه‌اندازی تایید دوعاملی Google Authenticator' : 'Setup Google Authenticator 2FA'}
            </button>
          )}
        </div>

        {/* Wallet Link & Delete Account */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={handleLinkCurrentWallet}
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5 text-blue-500" />
            <span>{isFa ? 'اتصال کیف‌پول فعلی به حساب کاربری' : 'Link Connected Wallet to Account'}</span>
          </button>

          {user.role !== 'owner' && (
            <button
              type="button"
              onClick={() => setShowDeleteBox((v) => !v)}
              className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isFa ? 'حذف دائمی حساب کاربری' : 'Delete Account'}</span>
            </button>
          )}
        </div>

        {showDeleteBox && user.role !== 'owner' && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 space-y-2">
            <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">
              {isFa
                ? 'این عملیات غیرقابل بازگشت است و تمام داده‌های حساب شما حذف می‌شود. برای تایید عبارت DELETE را تایپ کنید:'
                : 'This permanently deletes your account. Type DELETE to confirm:'}
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder="DELETE"
                dir="ltr"
                className="flex-1 px-3 py-2 rounded-xl surface-soft border border-rose-500/30 text-xs"
              />
              <button
                type="button"
                disabled={busy || deleteConfirm.trim().toUpperCase() !== 'DELETE'}
                onClick={handleDeleteAccount}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-black cursor-pointer"
              >
                {isFa ? 'حذف قطعی' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
