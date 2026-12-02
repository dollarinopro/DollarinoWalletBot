import type { CopyPosition } from '@dollarino/core';
import type { Env } from '../env.js';
import {
  getOrCreateTelegramChatPrefs,
  getPlatformSettings,
  hasPublishedResultPosition,
  listAllUsers,
  markResultPositionPublished,
  resolveTelegramBotToken,
  resolveTelegramBotUsername,
  savePlatformSettings,
} from '../db/platform-store.js';
import { listAllWalletAddresses, listPositions } from '../db/store.js';
import {
  fmtPriceUsd,
  fmtSignedPct,
  render24hDigestPctCardPng,
  renderTradeResultPctCardPng,
} from './card-renderer.js';
import { type InlineKeyboardButton, TelegramBotClient } from './client.js';

export function resolvePublicWebAppUrl(
  settings: ReturnType<typeof getPlatformSettings>,
  fallbackOrigin?: string,
  env?: Env
): string {
  const raw = (
    settings.telegramSettings.webAppUrl ||
    env?.PUBLIC_WEB_URL ||
    fallbackOrigin ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  return raw;
}

export function buildChannelCtaKeyboard(
  settings: ReturnType<typeof getPlatformSettings>,
  opts?: { includeNews?: boolean; includeResults?: boolean },
  env?: Env
): InlineKeyboardButton[][] {
  const rows: InlineKeyboardButton[][] = [];
  const webAppUrl = resolvePublicWebAppUrl(settings, undefined, env);
  const botUser = resolveTelegramBotUsername(env);
  const row1: InlineKeyboardButton[] = [];
  if (webAppUrl && webAppUrl.startsWith('https://')) {
    row1.push({ text: '🚀 باز کردن اپ (Mini App)', url: webAppUrl, style: 'primary' });
  }
  if (botUser) {
    row1.push({ text: '🤖 شروع در ربات', url: `https://t.me/${botUser}`, style: 'success' });
  }
  if (row1.length > 0) rows.push(row1);

  const row2: InlineKeyboardButton[] = [];
  if (opts?.includeResults && settings.telegramSettings.resultsChannelInvite) {
    row2.push({ text: '📊 کانال نتایج', url: settings.telegramSettings.resultsChannelInvite });
  }
  if (opts?.includeNews && settings.telegramSettings.newsChannelInvite) {
    row2.push({ text: '📰 کانال اخبار پروژه', url: settings.telegramSettings.newsChannelInvite });
  }
  if (settings.telegramSettings.communityGroupInvite) {
    row2.push({ text: '💬 گروه گفتگو', url: settings.telegramSettings.communityGroupInvite });
  }
  if (row2.length > 0) rows.push(row2);
  return rows;
}

export async function syncTelegramBotCommandsAndMenu(
  botToken: string,
  webAppUrl?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!botToken) return { ok: false, error: 'Missing botToken' };
  try {
    const client = new TelegramBotClient(botToken);
    await client.setMyCommands([
      { command: 'start', description: 'شروع و منوی اصلی دلارینو' },
      { command: 'card', description: 'کارت گرافیکی داشبورد (مثل سایت)' },
      { command: 'menu', description: 'منوی اصلی (ساده / حرفه‌ای)' },
      { command: 'wallet', description: 'کیف پول، خزانه‌ها و پوزیشن‌ها' },
      { command: 'traders', description: 'کپی ترید و برترین نهنگ‌ها' },
      { command: 'radar', description: 'رادار میم‌کوین و اسکلپ سریع' },
      { command: 'shield', description: 'سپر ضدراگ و اسکن امنیتی توکن' },
      { command: 'compound', description: 'استراتژی سود مرکب 70/20/10' },
      { command: 'ai', description: 'دستیار هوش مصنوعی و تحلیل چارت' },
      { command: 'profile', description: 'پروفایل تلگرامی، رفرال و تنظیمات' },
      { command: 'connect', description: 'اتصال کیف‌پول واقعی به حساب کاربری' },
      { command: 'login', description: 'لینک ورود سریع به نسخه وب' },
      { command: 'subscribe', description: 'اشتراک‌ها و درگاه پرداخت مستقیم' },
      { command: 'admin', description: 'پنل مدیریت (ویژه مالک)' },
      { command: 'help', description: 'راهنما و کانال‌های رسمی' },
    ]);
    await client.setChatMenuButton(webAppUrl, '🚀 باز کردن دلارینو');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function strategyLabelFa(source: CopyPosition['source'], compoundManaged?: boolean): string {
  if (compoundManaged || source === 'compound_hunter') return 'سود مرکب هوشمند (70/20/10)';
  if (source === 'quick_scalp') return 'اسکلپ رادار DEX';
  return 'کپی‌ترید اتوماتیک Anti-MEV';
}

function strategyLabelEn(source: CopyPosition['source'], compoundManaged?: boolean): string {
  if (compoundManaged || source === 'compound_hunter') return 'COMPOUND 70/20/10';
  if (source === 'quick_scalp') return 'DEX MEME RADAR';
  return 'COPY TRADE ANTI-MEV';
}

function describeExitReasonFa(reason: string | undefined, win: boolean): string {
  const r = (reason || '').toUpperCase();
  if (r.includes('TP3')) return 'تاچ کامل تارگت نهایی (TP3) با برداشت پلکانی سود';
  if (r.includes('TP2')) return 'تاچ تارگت دوم (TP2) و قفل سود';
  if (r.includes('TP1')) return 'تاچ تارگت اول (TP1) و مدیریت ریسک';
  if (r.includes('PROFIT_LOCK') || r.includes('TRAILING')) return 'فعال‌سازی تریلینگ استاپ و قفل سود در سقف قیمتی';
  if (r.includes('MIRROR')) return 'خروج همگام با کیف‌پول نهنگ مرجع';
  if (r.includes('MANUAL')) return win ? 'بستن دستی در ناحیه سود' : 'خروج دستی برای مدیریت ریسک';
  if (r.includes('STOP') || r.includes('SL') || !win) return 'فعال‌سازی حد ضرر محافظتی (Anti-Rug / SL) جهت حفظ سرمایه';
  return win ? 'بستن موفق موقعیت در سود' : 'خروج کنترلی برای جلوگیری از افت بیشتر';
}

export function computePositionRoiPct(pos: CopyPosition): number {
  if (pos.initialAmountUsd > 0 && Number.isFinite(pos.realizedPnlUsd)) {
    return Number(((pos.realizedPnlUsd / pos.initialAmountUsd) * 100).toFixed(2));
  }
  if (pos.entryPriceUsd > 0 && pos.currentPriceUsd > 0) {
    return Number((((pos.currentPriceUsd - pos.entryPriceUsd) / pos.entryPriceUsd) * 100).toFixed(2));
  }
  return 0;
}

export function buildSingleTradeResultCaptionFa(pos: CopyPosition, roiPct: number): string {
  const win = roiPct >= 0;
  const openedMs = Date.parse(pos.openedAt || '') || Date.now();
  const closedMs = Date.parse(pos.closedAt || pos.updatedAt || '') || Date.now();
  const holdMins = Math.max(1, Math.round((closedMs - openedMs) / 60_000));
  const holdLabel = holdMins < 60 ? `${holdMins} دقیقه` : `${(holdMins / 60).toFixed(1)} ساعت`;
  const modeLabel = pos.mode === 'live_vault' ? '🟢 اجرای واقعی (Live On-Chain)' : '🔵 محیط دمو (Demo Parity)';
  const reasonFa = describeExitReasonFa(pos.closeReason, win);
  const stratFa = strategyLabelFa(pos.source, pos.compoundManaged);
  const pctText = fmtSignedPct(roiPct);

  if (win) {
    return [
      `🚀 **نتیجه معامله موفق | ${pos.tokenSymbol.toUpperCase()} (${pos.chain.toUpperCase()})**`,
      ``,
      `📈 **بازده خالص: ${pctText}**`,
      `🎯 **استراتژی معاملاتی:** ${stratFa}`,
      `🛡️ **نوع اجرا:** ${modeLabel}`,
      ``,
      `💵 **قیمت ورود:** \`${fmtPriceUsd(pos.entryPriceUsd)}\``,
      `🎯 **قیمت خروج:** \`${fmtPriceUsd(pos.currentPriceUsd)}\``,
      `⏱️ **مدت نگهداری:** ${holdLabel}`,
      `✅ **نحوه خروج:** ${reasonFa}`,
      pos.traderName ? `🐋 **تریدر مرجع:** ${pos.traderName}` : '',
      ``,
      `🔒 _در کانال نتایج، به احترام حریم خصوصی کاربران، فقط درصد بازده منتشر می‌شود و هیچ مبلغ دلاری افشا نمی‌گردد._`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `🛡️ **گزارش خروج محافظتی (مدیریت ریسک) | ${pos.tokenSymbol.toUpperCase()} (${pos.chain.toUpperCase()})**`,
    ``,
    `📉 **نتیجه معامله: ${pctText}**`,
    `🎯 **استراتژی معاملاتی:** ${stratFa}`,
    `🛡️ **نوع اجرا:** ${modeLabel}`,
    ``,
    `💵 **قیمت ورود:** \`${fmtPriceUsd(pos.entryPriceUsd)}\``,
    `🛑 **قیمت خروج:** \`${fmtPriceUsd(pos.currentPriceUsd)}\``,
    `⏱️ **مدت نگهداری:** ${holdLabel}`,
    `📌 **دلیل خروج:** ${reasonFa}`,
    pos.traderName ? `🐋 **تریدر مرجع:** ${pos.traderName}` : '',
    ``,
    `💡 _شفافیت کامل در سود و ضرر: سپر ریسک دلارینو مانع از دراوداون سنگین شد. فقط درصد نتیجه ثبت شده است._`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function publishSingleTradeResultToChannel(
  env: Env,
  pos: CopyPosition
): Promise<{ sentChannel: boolean; sentDmCount: number; error?: string }> {
  if (!pos || pos.status !== 'closed') return { sentChannel: false, sentDmCount: 0 };
  if (pos.closeReason === 'CONSOLIDATED_MERGE') return { sentChannel: false, sentDmCount: 0 };
  if (hasPublishedResultPosition(pos.id)) return { sentChannel: false, sentDmCount: 0 };

  markResultPositionPublished(pos.id);

  const settings = getPlatformSettings();
  const tg = settings.telegramSettings;
  const botToken = resolveTelegramBotToken(env);
  if (!botToken) return { sentChannel: false, sentDmCount: 0 };

  const client = new TelegramBotClient(botToken);
  const roiPct = computePositionRoiPct(pos);
  const openedMs = Date.parse(pos.openedAt || '') || Date.now();
  const closedMs = Date.parse(pos.closedAt || pos.updatedAt || '') || Date.now();
  const holdMinutes = Math.max(1, Math.round((closedMs - openedMs) / 60_000));
  const verifyUrl = resolvePublicWebAppUrl(settings) || 'https://dollarino.app';

  let sentChannel = false;
  let error: string | undefined;

  if (tg.resultsEnabled && tg.resultsChannelId) {
    try {
      const png = await renderTradeResultPctCardPng({
        tokenSymbol: pos.tokenSymbol,
        chain: pos.chain,
        strategyLabel: strategyLabelEn(pos.source, pos.compoundManaged),
        executionMode: pos.mode,
        roiPct,
        entryPriceUsd: pos.entryPriceUsd,
        exitPriceUsd: pos.currentPriceUsd,
        holdMinutes,
        exitReason: pos.closeReason || (roiPct >= 0 ? 'TAKE_PROFIT' : 'STOP_LOSS'),
        traderName: pos.traderName,
        verifyUrl,
        closedAtIso: pos.closedAt,
      });
      const caption = buildSingleTradeResultCaptionFa(pos, roiPct);
      const kb = buildChannelCtaKeyboard(settings, { includeNews: true }, env);
      await client.sendPhotoBytes(tg.resultsChannelId, png, caption, kb.length ? kb : undefined);
      sentChannel = true;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  // Also send Personal DM Alert to users linked to this wallet
  let sentDmCount = 0;
  try {
    const walletLow = (pos.walletAddress || '').toLowerCase();
    const users = listAllUsers().filter(
      (u) =>
        u.telegramId &&
        !u.isBlocked &&
        ((u.primaryWallet || '').toLowerCase() === walletLow ||
          (u.linkedEvmWallet || '').toLowerCase() === walletLow ||
          (u.linkedSolanaWallet || '').toLowerCase() === walletLow ||
          (u.linkedTronWallet || '').toLowerCase() === walletLow)
    );
    for (const u of users) {
      if (!u.telegramId) continue;
      const prefs = getOrCreateTelegramChatPrefs(u.telegramId);
      if (!prefs.dmTradeAlerts) continue;
      const icon = roiPct >= 0 ? '🟢' : '🔴';
      const dmText =
        prefs.lang === 'en'
          ? `${icon} **Trade Closed: ${pos.tokenSymbol}** (${pos.chain.toUpperCase()})\nROI: **${fmtSignedPct(roiPct)}**\nExit: \`${fmtPriceUsd(pos.currentPriceUsd)}\` · Reason: ${pos.closeReason || 'CLOSED'}`
          : `${icon} **بسته شدن معامله شخصی: ${pos.tokenSymbol}** (${pos.chain.toUpperCase()})\nبازده: **${fmtSignedPct(roiPct)}**\nقیمت خروج: \`${fmtPriceUsd(pos.currentPriceUsd)}\`\nدلیل: ${describeExitReasonFa(pos.closeReason, roiPct >= 0)}`;
      await client.sendMessage(u.telegramId, dmText).catch(() => undefined);
      sentDmCount++;
    }
  } catch {
    // non-fatal
  }

  return { sentChannel, sentDmCount, error };
}

export async function publish24hResultsDigest(
  env: Env,
  opts?: { force?: boolean; customSampleIfEmpty?: boolean }
): Promise<{ sent: boolean; totalTrades: number; netRoiPct: number; error?: string }> {
  const settings = getPlatformSettings();
  const tg = settings.telegramSettings;
  const botToken = resolveTelegramBotToken(env);
  if (!botToken || !tg.resultsChannelId) {
    return { sent: false, totalTrades: 0, netRoiPct: 0, error: 'Missing botToken or resultsChannelId' };
  }
  if (!opts?.force && !tg.results24hDigestEnabled) {
    return { sent: false, totalTrades: 0, netRoiPct: 0, error: '24h digest disabled' };
  }

  const nowMs = Date.now();
  const sinceMs = nowMs - 24 * 60 * 60 * 1000;
  const wallets = await listAllWalletAddresses(env);
  const allClosed: CopyPosition[] = [];
  for (const w of wallets) {
    const closed = await listPositions(env, w, 'closed').catch(() => []);
    for (const p of closed) {
      if (p.closeReason === 'CONSOLIDATED_MERGE') continue;
      const t = Date.parse(p.closedAt || p.updatedAt || '');
      if (Number.isFinite(t) && t >= sinceMs) {
        allClosed.push(p);
      }
    }
  }

  if (allClosed.length === 0 && !opts?.customSampleIfEmpty) {
    return { sent: false, totalTrades: 0, netRoiPct: 0, error: 'No closed trades in the last 24h' };
  }

  // Compute strictly percentage-only metrics
  const rois =
    allClosed.length > 0
      ? allClosed.map((p) => ({ symbol: p.tokenSymbol, roi: computePositionRoiPct(p), reason: p.closeReason || '' }))
      : [
          { symbol: 'SOL-PEPE', roi: 28.4, reason: 'TP2_HIT' },
          { symbol: 'WIF-AI', roi: 14.2, reason: 'TP1_HIT' },
          { symbol: 'BASE-DOGE', roi: -3.8, reason: 'STOP_LOSS' },
        ];

  const totalTrades = rois.length;
  const winTrades = rois.filter((r) => r.roi >= 0).length;
  const winRatePct = Number(((winTrades / totalTrades) * 100).toFixed(1));
  const netRoiPct = Number(rois.reduce((s, r) => s + r.roi, 0).toFixed(2));
  const avgTradePct = Number((netRoiPct / totalTrades).toFixed(2));
  const best = rois.reduce((a, b) => (b.roi > a.roi ? b : a), rois[0]);
  const shieldedSlTrades = rois.filter((r) => r.roi < 0).length;
  const dateLabel = new Date().toISOString().slice(0, 10);
  const verifyUrl = resolvePublicWebAppUrl(settings) || 'https://dollarino.app';

  try {
    const png = await render24hDigestPctCardPng({
      netRoiPct,
      avgTradePct,
      winRatePct,
      bestTradeSymbol: best.symbol,
      bestTradePct: best.roi,
      totalTrades,
      winTrades,
      shieldedSlTrades,
      dateLabel,
      verifyUrl,
    });

    const caption = [
      `📊 **گزارش جامع عملکرد ۲۴ ساعته ربات دلارینو (${dateLabel})**`,
      ``,
      `🔥 **برآیند درصد بازده ۲۴ ساعت:** **${fmtSignedPct(netRoiPct)}**`,
      `🏆 **نرخ برد (Win Rate):** **${winRatePct.toFixed(1)}%** (${winTrades} برد از ${totalTrades} معامله)`,
      `💎 **بهترین معامله ۲۴ ساعت:** ${best.symbol.toUpperCase()} با **${fmtSignedPct(best.roi)}**`,
      `📈 **میانگین بازده هر پوزیشن:** **${fmtSignedPct(avgTradePct)}**`,
      `🛡️ **خروج‌های محافظتی حد ضرر:** ${shieldedSlTrades} معامله کنترل‌شده`,
      allClosed.length === 0 ? `🧪 _گزارش تستی نمونه (در ۲۴ ساعت اخیر معامله بسته‌شده واقعی ثبت نشده بود)_` : '',
      ``,
      `🔒 _این گزارش به‌صورت خودکار هر ۲۴ ساعت فقط بر پایه درصد بازده منتشر می‌شود (بدون افشای موجودی دلاری)._`,
    ]
      .filter(Boolean)
      .join('\n');

    const client = new TelegramBotClient(botToken);
    const kb = buildChannelCtaKeyboard(settings, { includeNews: true }, env);
    await client.sendPhotoBytes(tg.resultsChannelId, png, caption, kb.length ? kb : undefined);
    await savePlatformSettings(env, {
      telegramSettings: {
        ...tg,
        last24hDigestAt: new Date().toISOString(),
      },
    });
    return { sent: true, totalTrades, netRoiPct };
  } catch (err) {
    return {
      sent: false,
      totalTrades,
      netRoiPct,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function maybeRunScheduled24hDigest(env: Env): Promise<void> {
  const settings = getPlatformSettings();
  const tg = settings.telegramSettings;
  if (!resolveTelegramBotToken(env) || !tg.resultsEnabled || !tg.results24hDigestEnabled || !tg.resultsChannelId) return;
  const lastMs = tg.last24hDigestAt ? Date.parse(tg.last24hDigestAt) : 0;
  const twentyFourHoursMs = 24 * 60 * 60 * 1000;
  if (Number.isFinite(lastMs) && Date.now() - lastMs < twentyFourHoursMs) return;
  await publish24hResultsDigest(env, { force: false, customSampleIfEmpty: false }).catch(() => undefined);
}

export type NewsCategory = 'release' | 'bugfix' | 'feature' | 'guide';

export interface ProjectNewsPublishInput {
  category: NewsCategory;
  version?: string;
  title: string;
  summary: string;
  bullets?: string[];
  linkUrl?: string;
}

const NEWS_CATEGORY_HEADER: Record<NewsCategory, { emoji: string; labelFa: string }> = {
  release: { emoji: '🚀', labelFa: 'آپدیت و نسخه جدید پروژه' },
  bugfix: { emoji: '🛠️', labelFa: 'رفع باگ‌ها و بهبود پایداری' },
  feature: { emoji: '✨', labelFa: 'معرفی قابلیت و سیستم جدید' },
  guide: { emoji: '📚', labelFa: 'آموزش و راهنمای استفاده' },
};

export async function publishNewsPostToChannel(
  env: Env,
  input: ProjectNewsPublishInput
): Promise<{ sent: boolean; messageId?: number; error?: string }> {
  const settings = getPlatformSettings();
  const tg = settings.telegramSettings;
  const botToken = resolveTelegramBotToken(env);
  if (!botToken || !tg.newsChannelId) {
    return { sent: false, error: 'Missing botToken or newsChannelId' };
  }
  const meta = NEWS_CATEGORY_HEADER[input.category] || NEWS_CATEGORY_HEADER.release;
  const verBadge = input.version ? ` \`${input.version}\`` : '';
  const bulletsText =
    input.bullets && input.bullets.length > 0
      ? '\n\n' + input.bullets.map((b) => `• ${b.trim()}`).join('\n')
      : '';

  const text = [
    `${meta.emoji} **${meta.labelFa}**${verBadge}`,
    ``,
    `📌 **${input.title.trim()}**`,
    ``,
    input.summary.trim() + bulletsText,
    ``,
    `🌐 _برای استفاده فوری از طریق Mini App یا ربات تلگرام اقدام کنید:_`,
  ].join('\n');

  try {
    const client = new TelegramBotClient(botToken);
    const kb = buildChannelCtaKeyboard(settings, { includeResults: true }, env);
    if (input.linkUrl && input.linkUrl.startsWith('https://')) {
      kb.unshift([{ text: '📖 مطالعه مستندات کامل', url: input.linkUrl }]);
    }
    const res = await client.sendMessage(tg.newsChannelId, text, {
      inlineKeyboard: kb.length ? kb : undefined,
      disablePreview: false,
    });
    return { sent: true, messageId: res.message_id };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}
