import { useState } from 'react';
import { Bot, CheckCircle2, KeyRound, Mail, Radio, Save, Send, ShieldCheck } from 'lucide-react';
import type { Lang } from '../../i18n';
import { platformApi } from '../../lib/platformApi';

export function AdminProvidersTab({
  lang,
  settings,
  onReload,
  onNotify,
}: {
  lang: Lang;
  settings: any;
  onReload: () => Promise<void>;
  onNotify: (msg: string, ok?: boolean) => void;
}) {
  const isFa = lang === 'fa';
  const [auth, setAuth] = useState(
    settings?.authSettings || {
      telegramEnabled: true,
      googleEnabled: true,
      emailOtpEnabled: true,
      walletAuthEnabled: true,
      passwordEnabled: true,
      publicSignupEnabled: true,
    }
  );

  // Telegram Bot Config
  const [botToken, setBotToken] = useState('');
  const [botUsername, setBotUsername] = useState(settings?.telegramSettings?.botUsername || '');
  const [ownerTelegramId, setOwnerTelegramId] = useState(settings?.telegramSettings?.ownerTelegramId || '');
  const [webAppUrl, setWebAppUrl] = useState(settings?.telegramSettings?.webAppUrl || '');
  const [pollingEnabled, setPollingEnabled] = useState<boolean>(settings?.telegramSettings?.pollingEnabled ?? true);
  const [resultsChannelId, setResultsChannelId] = useState(settings?.telegramSettings?.resultsChannelId || '');
  const [resultsChannelInvite, setResultsChannelInvite] = useState(settings?.telegramSettings?.resultsChannelInvite || '');
  const [resultsEnabled, setResultsEnabled] = useState<boolean>(settings?.telegramSettings?.resultsEnabled ?? true);
  const [results24hDigestEnabled, setResults24hDigestEnabled] = useState<boolean>(
    settings?.telegramSettings?.results24hDigestEnabled ?? true
  );
  const [newsChannelId, setNewsChannelId] = useState(settings?.telegramSettings?.newsChannelId || '');
  const [newsChannelInvite, setNewsChannelInvite] = useState(settings?.telegramSettings?.newsChannelInvite || '');
  const [newsEnabled, setNewsEnabled] = useState<boolean>(settings?.telegramSettings?.newsEnabled ?? true);
  const [communityGroupId, setCommunityGroupId] = useState(settings?.telegramSettings?.communityGroupId || '');
  const [communityGroupInvite, setCommunityGroupInvite] = useState(settings?.telegramSettings?.communityGroupInvite || '');
  const [communityGroupsText, setCommunityGroupsText] = useState<string>(
    Array.isArray(settings?.telegramSettings?.communityGroups)
      ? settings.telegramSettings.communityGroups.join(', ')
      : ''
  );
  const [customBadWordsText, setCustomBadWordsText] = useState<string>(
    Array.isArray(settings?.telegramSettings?.groupMod?.customBadWords)
      ? settings.telegramSettings.groupMod.customBadWords.join(', ')
      : ''
  );
  const [groupMod, setGroupMod] = useState(
    settings?.telegramSettings?.groupMod || {
      antiLink: true,
      antiForward: true,
      antiScam: true,
      antiProfanity: true,
      antiSpam: true,
      welcomeEnabled: true,
      aiAssistant: true,
      customBadWords: [],
      maxWarningsBeforeMute: 3,
    }
  );
  const [newsCategory, setNewsCategory] = useState<'release' | 'bugfix' | 'feature' | 'guide'>('release');
  const [newsVersion, setNewsVersion] = useState('v3.1.0');
  const [newsTitle, setNewsTitle] = useState('');
  const [newsSummary, setNewsSummary] = useState('');
  const [broadcastText, setBroadcastText] = useState('');

  // Google OAuth
  const [googleClientId, setGoogleClientId] = useState(settings?.googleSettings?.clientId || '');
  const [googleClientSecret, setGoogleClientSecret] = useState('');
  const [googleRedirectUri, setGoogleRedirectUri] = useState(
    settings?.googleSettings?.redirectUri || `${window.location.origin}/api/auth/google/callback`
  );

  // Email OTP
  const [emailProvider, setEmailProvider] = useState(settings?.emailSettings?.provider || 'demo_preview');
  const [resendApiKey, setResendApiKey] = useState('');
  const [webhookUrl, setWebhookUrl] = useState(settings?.emailSettings?.webhookUrl || '');
  const [fromAddress, setFromAddress] = useState(
    settings?.emailSettings?.fromAddress || 'Dollarino Wallet <noreply@dollarino.app>'
  );

  // AI & RPC Keys
  const [heliusApiKey, setHeliusApiKey] = useState('');
  const [alchemyApiKey, setAlchemyApiKey] = useState('');
  const [goplusAppKey, setGoplusAppKey] = useState('');
  const [defaultAiProvider, setDefaultAiProvider] = useState(settings?.aiRpcSettings?.defaultAiProvider || 'openai');
  const [defaultAiModel, setDefaultAiModel] = useState(settings?.aiRpcSettings?.defaultAiModel || 'gpt-4o-mini');
  const [defaultAiApiKey, setDefaultAiApiKey] = useState('');

  const [saving, setSaving] = useState(false);

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      await platformApi.admin.updateSettings({
        authSettings: auth,
        telegramSettings: {
          botToken: botToken.trim() || undefined,
          botUsername: botUsername.replace(/^@/, '').trim(),
          ownerTelegramId: ownerTelegramId.trim(),
          webAppUrl: webAppUrl.trim(),
          pollingEnabled,
          resultsChannelId: resultsChannelId.trim(),
          resultsChannelInvite: resultsChannelInvite.trim(),
          resultsEnabled,
          results24hDigestEnabled,
          newsChannelId: newsChannelId.trim(),
          newsChannelInvite: newsChannelInvite.trim(),
          newsEnabled,
          communityGroupId: communityGroupId.trim(),
          communityGroupInvite: communityGroupInvite.trim(),
          communityGroups: communityGroupsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          groupMod: {
            ...groupMod,
            customBadWords: customBadWordsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          },
        },
        googleSettings: {
          clientId: googleClientId.trim(),
          clientSecret: googleClientSecret.trim() || undefined,
          redirectUri: googleRedirectUri.trim(),
        },
        emailSettings: {
          provider: emailProvider,
          resendApiKey: resendApiKey.trim() || undefined,
          webhookUrl: webhookUrl.trim(),
          fromAddress: fromAddress.trim(),
        },
        aiRpcSettings: {
          heliusApiKey: heliusApiKey.trim() || undefined,
          alchemyApiKey: alchemyApiKey.trim() || undefined,
          goplusAppKey: goplusAppKey.trim() || undefined,
          defaultAiProvider,
          defaultAiModel,
          defaultAiApiKey: defaultAiApiKey.trim() || undefined,
        },
      });
      setBotToken('');
      setGoogleClientSecret('');
      setResendApiKey('');
      setHeliusApiKey('');
      setAlchemyApiKey('');
      setGoplusAppKey('');
      setDefaultAiApiKey('');
      onNotify(isFa ? 'تمام کلیدها و تنظیمات ورود ذخیره شد.' : 'All auth & provider settings saved.', true);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Auth Method Toggles */}
      <div className="tg-card p-4 space-y-3">
        <div className="text-xs font-black flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-blue-500" />
          <span>{isFa ? 'روش‌های مجاز ورود و ثبت‌نام کاربران' : 'Enabled Authentication Methods'}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {[
            { key: 'emailOtpEnabled', fa: 'جیمیل + کد تایید (OTP)', en: 'Gmail + OTP' },
            { key: 'telegramEnabled', fa: 'ورود با تلگرام', en: 'Telegram Auth' },
            { key: 'googleEnabled', fa: 'ورود مستقیم گوگل (OAuth)', en: 'Google OAuth' },
            { key: 'walletAuthEnabled', fa: 'ورود با کیف‌پول Web3', en: 'Web3 Wallet Sign-In' },
            { key: 'passwordEnabled', fa: 'نام کاربری / رمز عبور', en: 'Password Login' },
            { key: 'publicSignupEnabled', fa: 'ثبت‌نام آزاد کاربران جدید', en: 'Public Sign-Up Open' },
          ].map((item) => (
            <label
              key={item.key}
              className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center gap-2 text-xs font-bold cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean(auth[item.key])}
                onChange={(e) => setAuth((prev: any) => ({ ...prev, [item.key]: e.target.checked }))}
                className="w-4 h-4 accent-blue-500"
              />
              <span>{isFa ? item.fa : item.en}</span>
            </label>
          ))}
        </div>
      </div>

      {/* 2. Telegram Bot Settings + Test + Webhook + Broadcast */}
      <div className="tg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-black flex items-center gap-2">
            <Bot className="w-4 h-4 text-sky-500" />
            <span>{isFa ? 'پیکربندی ربات تلگرام و پیام همگانی' : 'Telegram Bot & Broadcast'}</span>
          </div>
          {settings?.telegramSettings?.hasBotToken && (
            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              {settings.telegramSettings.botTokenMasked}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="space-y-1">
            <input
              type="password"
              name="tg_bot_token_input"
              autoComplete="new-password"
              data-lpignore="true"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              placeholder={
                settings?.telegramSettings?.botTokenFromEnv
                  ? 'Cloudflare Secret: TELEGRAM_BOT_TOKEN'
                  : settings?.telegramSettings?.hasBotToken
                    ? `${isFa ? 'توکن جدید برای جایگزینی' : 'New Bot Token (leave blank to keep)'}`
                    : 'Bot Token (123456:ABC...)'
              }
              dir="ltr"
              className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
            />
            {settings?.telegramSettings?.botTokenFromEnv ? (
              <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                {isFa ? '🔒 فعال از Cloudflare Secret (TELEGRAM_BOT_TOKEN)' : '🔒 Enforced via Cloudflare Secret TELEGRAM_BOT_TOKEN'}
              </div>
            ) : !settings?.telegramSettings?.hasBotToken && (
              <div className="text-[10px] font-bold text-amber-600 dark:text-amber-300">
                {isFa ? '⚠️ توکن هنوز ذخیره نشده — توکن @BotFather را وارد کرده و «تست» یا «ذخیره» را بزنید.' : '⚠️ Not saved yet — paste @BotFather token and click Test or Save.'}
              </div>
            )}
          </div>
          <input
            type="text"
            value={botUsername}
            onChange={(e) => setBotUsername(e.target.value)}
            placeholder="Bot Username (e.g. DollarinoBot)"
            dir="ltr"
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <div className="space-y-1">
            <input
              type="text"
              value={ownerTelegramId}
              onChange={(e) => setOwnerTelegramId(e.target.value)}
              placeholder={
                settings?.telegramSettings?.ownerTelegramIdFromEnv
                  ? `Cloudflare Secret: ${settings.telegramSettings.ownerTelegramIdEnvMasked || 'SET'}`
                  : isFa
                    ? 'آیدی عددی تلگرام مالک (یا سکرت کلادفلر OWNER_TELEGRAM_ID)'
                    : 'Owner Telegram Numeric ID (or Cloudflare Secret OWNER_TELEGRAM_ID)'
              }
              dir="ltr"
              className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
            />
            {settings?.telegramSettings?.ownerTelegramIdFromEnv && (
              <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                {isFa
                  ? '🔒 مالکیت از Cloudflare Secret (OWNER_TELEGRAM_ID) قفل و احراز می‌شود.'
                  : '🔒 Owner identity enforced via Cloudflare Secret OWNER_TELEGRAM_ID.'}
              </div>
            )}
          </div>
          <input
            type="url"
            value={webAppUrl}
            onChange={(e) => setWebAppUrl(e.target.value)}
            placeholder={isFa ? 'لینک HTTPS مینی‌اپ (https://...)' : 'Mini App HTTPS URL'}
            dir="ltr"
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
        </div>

        {/* Results Channel + News Channel + Community Group */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[var(--glass-border)]">
          <div className="p-3 rounded-xl surface-soft border border-[var(--glass-border)] space-y-2">
            <div className="flex items-center justify-between text-[11px] font-black">
              <span>{isFa ? '📊 کانال نتایج (فقط درصد)' : '📊 Results Channel (% Only)'}</span>
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={resultsEnabled} onChange={(e) => setResultsEnabled(e.target.checked)} className="accent-emerald-500" />
                <span>{isFa ? 'فعال' : 'On'}</span>
              </label>
            </div>
            <input
              type="text"
              value={resultsChannelId}
              onChange={(e) => setResultsChannelId(e.target.value)}
              placeholder="@channel or -100..."
              dir="ltr"
              className="w-full px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
            <input
              type="text"
              value={resultsChannelInvite}
              onChange={(e) => setResultsChannelInvite(e.target.value)}
              placeholder="Invite URL (https://t.me/...)"
              dir="ltr"
              className="w-full px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
            <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={results24hDigestEnabled}
                onChange={(e) => setResults24hDigestEnabled(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>{isFa ? 'خلاصه خودکار هر ۲۴ ساعت' : 'Auto 24h Digest Summary'}</span>
            </label>
          </div>

          <div className="p-3 rounded-xl surface-soft border border-[var(--glass-border)] space-y-2">
            <div className="flex items-center justify-between text-[11px] font-black">
              <span>{isFa ? '📰 کانال اخبار پروژه' : '📰 Project News Channel'}</span>
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={newsEnabled} onChange={(e) => setNewsEnabled(e.target.checked)} className="accent-blue-500" />
                <span>{isFa ? 'فعال' : 'On'}</span>
              </label>
            </div>
            <input
              type="text"
              value={newsChannelId}
              onChange={(e) => setNewsChannelId(e.target.value)}
              placeholder="@news_channel or -100..."
              dir="ltr"
              className="w-full px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
            <input
              type="text"
              value={newsChannelInvite}
              onChange={(e) => setNewsChannelInvite(e.target.value)}
              placeholder="Invite URL (https://t.me/...)"
              dir="ltr"
              className="w-full px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
          </div>

          <div className="p-3 rounded-xl surface-soft border border-[var(--glass-border)] space-y-2">
            <div className="flex items-center justify-between text-[11px] font-black">
              <span>{isFa ? '💬 گروه گفتگو + نگهبان' : '💬 Community Group + Mod'}</span>
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={pollingEnabled} onChange={(e) => setPollingEnabled(e.target.checked)} className="accent-sky-500" />
                <span>{isFa ? 'Polling محلی' : 'Local Polling'}</span>
              </label>
            </div>
            <input
              type="text"
              value={communityGroupId}
              onChange={(e) => setCommunityGroupId(e.target.value)}
              placeholder="Group Chat ID (-100...)"
              dir="ltr"
              className="w-full px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
            <input
              type="text"
              value={communityGroupInvite}
              onChange={(e) => setCommunityGroupInvite(e.target.value)}
              placeholder="Group Invite URL"
              dir="ltr"
              className="w-full px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
            <input
              type="text"
              value={communityGroupsText}
              onChange={(e) => setCommunityGroupsText(e.target.value)}
              placeholder={isFa ? 'آیدی چند گروه (با کاما جدا کنید: -100..., -100...)' : 'Multiple Group IDs (comma separated)'}
              dir="ltr"
              className="w-full px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
            <input
              type="text"
              value={customBadWordsText}
              onChange={(e) => setCustomBadWordsText(e.target.value)}
              placeholder={isFa ? 'کلمات ممنوعه سفارشی (با کاما جدا کنید)' : 'Custom banned words (comma separated)'}
              className="w-full px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
            <div className="flex flex-wrap gap-2 text-[10px] font-bold">
              {(
                [
                  { k: 'antiProfanity', fa: 'ضد فحش' },
                  { k: 'antiSpam', fa: 'ضد اسپم' },
                  { k: 'antiLink', fa: 'ضد لینک' },
                  { k: 'antiForward', fa: 'ضد فوروارد' },
                  { k: 'antiScam', fa: 'ضد اسکم' },
                  { k: 'welcomeEnabled', fa: 'خوشامدگویی' },
                  { k: 'aiAssistant', fa: 'AI گروه' },
                ] as const
              ).map(({ k, fa }) => (
                <label key={k} className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(groupMod[k])}
                    onChange={(e) => setGroupMod((prev: any) => ({ ...prev, [k]: e.target.checked }))}
                    className="accent-blue-500"
                  />
                  <span>{isFa ? fa : k}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void platformApi.admin
                .testTelegramBot(botToken.trim() || undefined, webAppUrl.trim() || undefined)
                .then(async (r) => {
                  if (r.savedToken) setBotToken('');
                  await onReload();
                  onNotify(
                    isFa
                      ? `اتصال به @${r.bot.username || r.bot.first_name} برقرار شد و منو همگام‌سازی گردید ✓`
                      : `Connected to @${r.bot.username || r.bot.first_name} (Menu synced)!`,
                    true
                  );
                })
                .catch((e) => onNotify(e.message, false))
            }
            className="px-3 py-1.5 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-black cursor-pointer"
          >
            {isFa ? 'تست اتصال و همگام‌سازی منو' : 'Test Bot & Sync Menu'}
          </button>
          <button
            type="button"
            onClick={() =>
              void platformApi.admin
                .setTelegramWebhook(undefined, botToken.trim() || undefined, webAppUrl.trim() || undefined)
                .then(async (r) => {
                  setBotToken('');
                  await onReload();
                  onNotify(`Webhook set -> ${r.webhookUrl}`, true);
                })
                .catch((e) => onNotify(e.message, false))
            }
            className="px-3 py-1.5 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-black cursor-pointer"
          >
            {isFa ? 'ثبت Webhook تلگرام' : 'Set Webhook'}
          </button>
          <button
            type="button"
            onClick={() =>
              void platformApi.admin
                .deleteTelegramWebhook()
                .then(() => onNotify(isFa ? 'Webhook حذف و Polling محلی فعال شد.' : 'Webhook cleared; local polling active.', true))
                .catch((e) => onNotify(e.message, false))
            }
            className="px-3 py-1.5 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-black cursor-pointer"
          >
            {isFa ? 'حذف Webhook (حالت Polling)' : 'Clear Webhook (Polling)'}
          </button>
          <button
            type="button"
            onClick={() =>
              void platformApi.admin
                .testTelegramResultCard()
                .then((r) =>
                  onNotify(
                    r.sentChannel ? (isFa ? 'کارت تست درصدی در کانال نتایج منتشر شد!' : 'Test result card sent!') : r.error || 'Failed',
                    r.sentChannel
                  )
                )
                .catch((e) => onNotify(e.message, false))
            }
            className="px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-xs font-black cursor-pointer"
          >
            {isFa ? '🧪 ارسال کارت تست به کانال نتایج' : '🧪 Send Test Result Card'}
          </button>
          <button
            type="button"
            onClick={() =>
              void platformApi.admin
                .triggerTelegram24hDigest()
                .then((r) =>
                  onNotify(
                    r.sent
                      ? isFa
                        ? `گزارش ۲۴ساعته ارسال شد (${r.totalTrades} معامله · ${r.netRoiPct}%)`
                        : `24h Digest sent (${r.totalTrades} trades)`
                      : r.error || 'Failed',
                    r.sent
                  )
                )
                .catch((e) => onNotify(e.message, false))
            }
            className="px-3 py-1.5 rounded-xl bg-blue-500/15 text-blue-500 border border-blue-500/30 text-xs font-black cursor-pointer"
          >
            {isFa ? '📊 ارسال فوری گزارش ۲۴ساعته' : '📊 Send 24h Digest Now'}
          </button>
        </div>

        {/* Project News Channel Publisher */}
        <div className="p-3 rounded-xl surface-soft border border-[var(--glass-border)] space-y-2">
          <div className="text-[11px] font-black">
            {isFa ? '📰 انتشار مستقیم در کانال اخبار پروژه (آپدیت، رفع باگ، معرفی سیستم، آموزش)' : '📰 Publish to Project News Channel'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select
              value={newsCategory}
              onChange={(e) => setNewsCategory(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs font-bold"
            >
              <option value="release">{isFa ? '🚀 آپدیت و نسخه جدید' : '🚀 Release'}</option>
              <option value="bugfix">{isFa ? '🛠️ رفع باگ‌ها' : '🛠️ Bugfix'}</option>
              <option value="feature">{isFa ? '✨ قابلیت / سیستم جدید' : '✨ New Feature'}</option>
              <option value="guide">{isFa ? '📚 آموزش و راهنما' : '📚 Guide'}</option>
            </select>
            <input
              type="text"
              value={newsVersion}
              onChange={(e) => setNewsVersion(e.target.value)}
              placeholder="v3.1.0"
              dir="ltr"
              className="px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
            <input
              type="text"
              value={newsTitle}
              onChange={(e) => setNewsTitle(e.target.value)}
              placeholder={isFa ? 'عنوان خبر...' : 'News title...'}
              className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <textarea
              rows={2}
              value={newsSummary}
              onChange={(e) => setNewsSummary(e.target.value)}
              placeholder={isFa ? 'متن توضیحات، لیست تغییرات یا نکات آموزشی...' : 'Summary, changelog bullets, or tutorial text...'}
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-transparent border border-[var(--glass-border)] text-xs"
            />
            <button
              type="button"
              disabled={!newsTitle.trim() || !newsSummary.trim()}
              onClick={() =>
                void platformApi.admin
                  .publishTelegramNews({
                    category: newsCategory,
                    version: newsVersion.trim() || undefined,
                    title: newsTitle.trim(),
                    summary: newsSummary.trim(),
                  })
                  .then((r) => {
                    if (r.sent) {
                      setNewsTitle('');
                      setNewsSummary('');
                      onNotify(isFa ? 'خبر با موفقیت در کانال اخبار پروژه منتشر شد!' : 'Published to News channel!', true);
                    } else {
                      onNotify(r.error || 'Publish failed', false);
                    }
                  })
                  .catch((e) => onNotify(e.message, false))
              }
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-black shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isFa ? 'ارسال به کانال اخبار' : 'Publish News'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1 border-t border-[var(--glass-border)]">
          <Radio className="w-4 h-4 text-sky-500 shrink-0" />
          <input
            type="text"
            value={broadcastText}
            onChange={(e) => setBroadcastText(e.target.value)}
            placeholder={isFa ? 'ارسال پیام همگانی به تمام کاربران تلگرامی...' : 'Broadcast message to all Telegram users...'}
            className="flex-1 px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <button
            type="button"
            disabled={!broadcastText.trim()}
            onClick={() =>
              void platformApi.admin
                .broadcastTelegram(broadcastText)
                .then((r) => {
                  setBroadcastText('');
                  onNotify(`Sent: ${r.sent} / ${r.totalTargets}`, true);
                })
                .catch((e) => onNotify(e.message, false))
            }
            className="px-3.5 py-2 rounded-xl bg-sky-500 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isFa ? 'ارسال' : 'Send'}</span>
          </button>
        </div>
      </div>

      {/* 3. Google OAuth + Email OTP */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="tg-card p-4 space-y-2.5">
          <div className="text-xs font-black flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-500" />
            <span>{isFa ? 'تنظیمات ورود با جیمیل (Google OAuth)' : 'Google OAuth Credentials'}</span>
          </div>
          <input
            type="text"
            value={googleClientId}
            onChange={(e) => setGoogleClientId(e.target.value)}
            placeholder="Google Client ID"
            dir="ltr"
            className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <input
            type="password"
            value={googleClientSecret}
            onChange={(e) => setGoogleClientSecret(e.target.value)}
            placeholder={
              settings?.googleSettings?.hasClientSecret
                ? `Saved (${settings.googleSettings.clientSecretMasked}) — enter to replace`
                : 'Google Client Secret'
            }
            dir="ltr"
            className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <input
            type="text"
            value={googleRedirectUri}
            onChange={(e) => setGoogleRedirectUri(e.target.value)}
            placeholder="Callback Redirect URI"
            dir="ltr"
            className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
        </div>

        <div className="tg-card p-4 space-y-2.5">
          <div className="text-xs font-black flex items-center gap-2">
            <Mail className="w-4 h-4 text-emerald-500" />
            <span>{isFa ? 'سرویس ارسال کد تایید ایمیل (OTP)' : 'Email OTP Delivery Provider'}</span>
          </div>
          <select
            value={emailProvider}
            onChange={(e) => setEmailProvider(e.target.value)}
            className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-bold"
          >
            <option value="demo_preview">{isFa ? 'پیش‌نمایش داخلی (بدون نیاز به کلید)' : 'Built-in Preview (No Key Needed)'}</option>
            <option value="resend">Resend API (Production)</option>
            <option value="webhook">Custom Email Webhook</option>
          </select>
          {emailProvider === 'resend' && (
            <input
              type="password"
              value={resendApiKey}
              onChange={(e) => setResendApiKey(e.target.value)}
              placeholder={settings?.emailSettings?.hasResendKey ? 'Resend Key Saved — enter to replace' : 're_... Resend API Key'}
              dir="ltr"
              className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
            />
          )}
          {emailProvider === 'webhook' && (
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://your-mailer.example.com/send"
              dir="ltr"
              className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
            />
          )}
          <input
            type="text"
            value={fromAddress}
            onChange={(e) => setFromAddress(e.target.value)}
            placeholder="Dollarino Wallet <noreply@dollarino.app>"
            dir="ltr"
            className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
        </div>
      </div>

      {/* 4. AI & On-Chain RPC Keys */}
      <div className="tg-card p-4 space-y-2.5">
        <div className="text-xs font-black">
          {isFa ? 'کلیدهای اختیاری RPC آن‌چین و موتور AI پلتفرم' : 'Optional On-Chain RPC & Platform AI Keys'}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="password"
            value={heliusApiKey}
            onChange={(e) => setHeliusApiKey(e.target.value)}
            placeholder={settings?.aiRpcSettings?.hasHeliusKey ? 'Helius Key Saved' : 'Helius Solana RPC Key'}
            dir="ltr"
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <input
            type="password"
            value={alchemyApiKey}
            onChange={(e) => setAlchemyApiKey(e.target.value)}
            placeholder={settings?.aiRpcSettings?.hasAlchemyKey ? 'Alchemy Key Saved' : 'Alchemy EVM Key'}
            dir="ltr"
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <input
            type="password"
            value={goplusAppKey}
            onChange={(e) => setGoplusAppKey(e.target.value)}
            placeholder={settings?.aiRpcSettings?.hasGoplusKey ? 'GoPlus Key Saved' : 'GoPlus Security Key'}
            dir="ltr"
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            value={defaultAiProvider}
            onChange={(e) => setDefaultAiProvider(e.target.value)}
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-bold"
          >
            <option value="openai">OpenAI</option>
            <option value="deepseek">DeepSeek</option>
            <option value="anthropic">Anthropic</option>
            <option value="gemini">Gemini</option>
          </select>
          <input
            type="text"
            value={defaultAiModel}
            onChange={(e) => setDefaultAiModel(e.target.value)}
            placeholder="Model (e.g. gpt-4o-mini)"
            dir="ltr"
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <input
            type="password"
            value={defaultAiApiKey}
            onChange={(e) => setDefaultAiApiKey(e.target.value)}
            placeholder={settings?.aiRpcSettings?.hasDefaultAiKey ? 'Default AI Key Saved' : 'Platform AI API Key'}
            dir="ltr"
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
        </div>
      </div>

      <button
        type="button"
        disabled={saving}
        onClick={handleSaveAll}
        className="btn-tg px-6 py-3 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer"
      >
        <Save className="w-4 h-4" />
        <span>{saving ? '...' : isFa ? 'ذخیره تمام تنظیمات ورود، تلگرام و APIها' : 'Save All Providers & Keys'}</span>
      </button>
    </div>
  );
}
