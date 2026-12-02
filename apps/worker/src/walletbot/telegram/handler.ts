import type { ChainId, CopyPosition, DexMemeToken } from '@dollarino/core';
import type { Env } from '../env.js';
import {
  findTelegramPrefsByReferralCode,
  findUserByTelegramId,
  getActiveSubscriptionForUser,
  getCloudflareOwnerTelegramIds,
  getEffectiveOwnerTelegramIds,
  getOrCreateTelegramChatPrefs,
  getPlatformSettings,
  getPromoCode,
  grantUserSubscription,
  listSubscriptionPlans,
  resolveTelegramBotToken,
  resolveTelegramBotUsername,
  saveTelegramChatPrefs,
  upsertPromoCode,
  upsertUser,
  type TelegramChatPrefs,
  type UserRecord,
} from '../db/platform-store.js';
import {
  deleteCopyRule,
  getCompoundStrategyState,
  getOrCreateWalletSession,
  getWalletSessionState,
  listCopyRules,
  listPositions,
  saveCompoundStrategyState,
  setDemoWalletBalanceUsd,
  updateWalletRow,
  upsertCopyRule,
} from '../db/store.js';
const registerTelegramBotLoginApproval = (_code?: string, _info?: Record<string, unknown>): boolean => true;
import { runCoworkerChat } from '../services/ai-coworker.js';
import {
  createOrUpdateCopyRule,
  engageKillSwitch,
  manualClosePosition,
  openQuickScalpPosition,
} from '../services/copy-engine.js';
import { randomId } from '../services/crypto-utils.js';
import { fetchLiveMemeRadar } from '../services/dexscreener.js';
import { scanTokenSecurity } from '../services/security-shield.js';
import { getAllSmartTraders, getTraderByIdOrAddress } from '../services/traders.js';
import {
  DEMO_WALLET_ADDRESS_LOWER,
  isValidEvmAddress,
  isValidSolanaAddress,
  isValidTronAddress,
} from '../services/wallet-auth.js';
import { handleAdminCallback, handleAdminStepInput, isTelegramOwner, renderAdminPanel } from './admin-menu.js';
import { fmtPriceUsd, fmtSignedPct, renderBotDashboardCardPng } from './card-renderer.js';
import { type InlineKeyboardButton, type ReplyKeyboardButton, TelegramBotClient } from './client.js';
import { handleGroupMessage } from './group-moderator.js';
import { computePositionRoiPct, resolvePublicWebAppUrl } from './publisher.js';

// Ephemeral cache for radar tokens per chat so inline callback buttons stay under 64 bytes
const chatRadarCache = new Map<string, DexMemeToken[]>();

function isValidTokenAddress(txt: string): { chain: ChainId; address: string } | null {
  const s = txt.trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(s)) return { chain: 'ethereum', address: s };
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return { chain: 'solana', address: s };
  return null;
}

export async function ensureTelegramUserAndWallet(
  env: Env,
  from: { id: number | string; username?: string; first_name?: string; last_name?: string },
  refCode?: string
): Promise<{ user: UserRecord; prefs: TelegramChatPrefs; walletAddress: string; isNew: boolean }> {
  const tgId = String(from.id);
  const prefs = getOrCreateTelegramChatPrefs(tgId);
  let user = findUserByTelegramId(tgId);
  let isNew = false;

  const isOwnerTg = isTelegramOwner(tgId, env);
  const cfOwnerIds = getCloudflareOwnerTelegramIds(env);

  if (!user) {
    isNew = true;
    const nowIso = new Date().toISOString();
    const display = [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || from.username || `TG-${tgId.slice(-4)}`;
    // Each Telegram user gets a dedicated isolated demo sandbox wallet unless they link a real wallet!
    const tgHex = BigInt(tgId).toString(16).padStart(40, '0').slice(-40);
    const isolatedDemoWallet = `0xde00${tgHex.slice(4)}`.toLowerCase();

    user = {
      id: randomId('usr_'),
      email: null,
      username: from.username ? `${from.username.toLowerCase()}_${tgId.slice(-3)}` : `tg_${tgId}`,
      displayName: display,
      passwordHash: null,
      role: isOwnerTg ? 'owner' : 'user',
      isBlocked: false,
      authProvider: 'telegram',
      emailVerified: false,
      telegramId: tgId,
      telegramUsername: from.username || null,
      telegramPhotoUrl: null,
      primaryWallet: isolatedDemoWallet,
      linkedEvmWallet: null,
      linkedSolanaWallet: null,
      linkedTronWallet: null,
      totpEnabled: false,
      totpSecret: null,
      tokenVersion: 1,
      lastLoginAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await upsertUser(env, user);

    if (refCode) {
      const inviter = findTelegramPrefsByReferralCode(refCode);
      if (inviter && inviter.telegramId !== tgId && !prefs.referredBy) {
        prefs.referredBy = inviter.telegramId;
        inviter.referralCount = (inviter.referralCount || 0) + 1;
        saveTelegramChatPrefs(inviter);
        saveTelegramChatPrefs(prefs);
      }
    }
  } else {
    let changed = false;
    if (from.username && user.telegramUsername !== from.username) {
      user.telegramUsername = from.username;
      changed = true;
    }
    if (isOwnerTg && user.role !== 'owner') {
      user.role = 'owner';
      changed = true;
    } else if (cfOwnerIds.length > 0 && !isOwnerTg && user.role === 'owner') {
      user.role = 'user';
      changed = true;
    }
    if (changed) {
      user.updatedAt = new Date().toISOString();
      await upsertUser(env, user);
    }
  }

  const walletAddress = (prefs.activeWallet || user.primaryWallet || DEMO_WALLET_ADDRESS_LOWER).toLowerCase();
  await getOrCreateWalletSession(env, walletAddress);
  return { user, prefs, walletAddress, isNew };
}

function buildPersistentReplyKeyboard(prefs: TelegramChatPrefs, webAppUrl: string): ReplyKeyboardButton[][] {
  const isEn = prefs.lang === 'en';
  const rows: ReplyKeyboardButton[][] = [
    [
      { text: isEn ? '🏠 Dashboard' : '🏠 داشبورد اصلی' },
      { text: isEn ? '💼 Wallet & Vault' : '💼 کیف‌پول و خزانه' },
    ],
    [
      { text: isEn ? '🐋 Copy Trade' : '🐋 کپی نهنگ‌ها' },
      { text: isEn ? '📡 DEX Radar' : '📡 رادار میم‌کوین' },
    ],
    [
      { text: isEn ? '🛡️ Token Scan' : '🛡️ سپر ضداسکم' },
      { text: isEn ? '🤖 AI & Chart' : '🤖 هوش مصنوعی' },
    ],
    [
      { text: isEn ? '💎 Compound' : '💎 سود مرکب' },
      { text: isEn ? '👤 Profile & VIP' : '👤 پروفایل و تنظیمات' },
    ],
  ];
  if (webAppUrl && webAppUrl.startsWith('https://')) {
    rows.unshift([{ text: isEn ? '🚀 Open Web Mini App' : '🚀 ورود به مینی‌اپ وب دلارینو', web_app: { url: webAppUrl } }]);
  }
  return rows;
}

async function renderMainMenu(
  env: Env,
  client: TelegramBotClient,
  chatId: string | number,
  user: UserRecord,
  prefs: TelegramChatPrefs,
  walletAddress: string,
  messageId?: number
): Promise<void> {
  const settings = getPlatformSettings();
  const webAppUrl = resolvePublicWebAppUrl(settings, undefined, env);
  const session = await getWalletSessionState(env, walletAddress);
  const openPos = await listPositions(env, walletAddress, 'open');
  const rules = await listCopyRules(env, walletAddress);
  const activeRules = rules.filter((r) => r.status === 'active').length;
  const sub = getActiveSubscriptionForUser(user.id);
  const compound = getCompoundStrategyState(walletAddress);
  const isEn = prefs.lang === 'en';
  const isPro = prefs.uiMode === 'pro';

  const modeBadge = session.executionMode === 'live_vault' ? (isEn ? '🟢 LIVE' : '🟢 واقعی (Live)') : isEn ? '🔵 DEMO' : '🔵 دمو (Demo)';
  const planText = sub ? `${sub.planId.toUpperCase()} ✅` : isEn ? 'Free Trial' : 'رایگان (Free)';

  const text = isEn
    ? [
        `💎 **Dollarino Wallet — Autonomous DEX & Copy-Trade Bot**`,
        `Mode: **${isPro ? 'PRO' : 'SIMPLE'}** · Execution: **${modeBadge}** · Plan: **${planText}**`,
        ``,
        `💰 **Main Balance:** \`$${session.mainWalletBalanceUsd.toFixed(2)}\``,
        `🏦 **Copy Vault:** \`$${session.copyVaultBalanceUsd.toFixed(2)}\` · **Radar Vault:** \`$${session.radarVaultBalanceUsd.toFixed(2)}\``,
        `📈 **Open Positions:** ${openPos.length} · **Active Copy Bots:** ${activeRules} · **Compound 70/20/10:** ${compound.enabledOnCopyTrade || compound.enabledOnDexRadar ? '✅ ON' : '⏸️ OFF'}`,
        ``,
        `💡 _Send any token contract address to scan Anti-Rug security, send a chart photo for AI technical analysis, or pick an option below:_`,
      ].join('\n')
    : [
        `💎 **ربات جامع دلارینو والت (Dollarino Wallet v3.1)**`,
        `حالت نمایش: **${isPro ? 'حرفه‌ای (Pro)' : 'ساده (Simple)'}** · اجرا: **${modeBadge}** · اشتراک: **${planText}**`,
        ``,
        `💰 **موجودی کیف‌پول اصلی:** \`$${session.mainWalletBalanceUsd.toFixed(2)}\``,
        `🏦 **خزانه کپی‌ترید:** \`$${session.copyVaultBalanceUsd.toFixed(2)}\` · **خزانه رادار DEX:** \`$${session.radarVaultBalanceUsd.toFixed(2)}\``,
        `📈 **پوزیشن‌های باز:** ${openPos.length} · **ربات‌های فعال:** ${activeRules} · **سود مرکب:** ${compound.enabledOnCopyTrade || compound.enabledOnDexRadar ? '✅ روشن' : '⏸️ خاموش'}`,
        ``,
        `💡 _همین‌جا آدرس قرارداد هر توکن را بفرستید تا اسکن ضدراگ شود، یا عکس چارت بفرستید تا AI نقاط ورود/خروج را تحلیل کند:_`,
      ].join('\n');

  const kb: InlineKeyboardButton[][] = [];
  if (webAppUrl && webAppUrl.startsWith('https://')) {
    kb.push([{ text: isEn ? '🚀 Open Dollarino Web Mini App' : '🚀 باز کردن نسخه وب / مینی‌اپ دلارینو', web_app: { url: webAppUrl }, style: 'primary' }]);
  }

  kb.push([{ text: isEn ? '📸 Visual Dashboard Card (Web UI)' : '📸 دریافت کارت گرافیکی داشبورد (مثل سایت)', callback_data: 'nav:card', style: 'primary' }]);

  if (isPro) {
    kb.push([
      { text: isEn ? '💼 Wallet & Trades' : '💼 کیف‌پول و خزانه', callback_data: 'nav:wallet' },
      { text: isEn ? '🐋 Copy Traders' : '🐋 تریدرها و کپی', callback_data: 'nav:traders' },
    ]);
    kb.push([
      { text: isEn ? '📡 Live Radar' : '📡 رادار میم‌کوین', callback_data: 'nav:radar' },
      { text: isEn ? '🛡️ Anti-Rug Shield' : '🛡️ سپر ضداسکم', callback_data: 'nav:shield' },
    ]);
    kb.push([
      { text: isEn ? '💎 Compound 70/20/10' : '💎 سود مرکب 70/20/10', callback_data: 'nav:compound' },
      { text: isEn ? '🤖 AI & Chart' : '🤖 دستیار AI و چارت', callback_data: 'nav:ai' },
    ]);
    kb.push([
      { text: isEn ? '💳 Plans & VIP' : '💳 اشتراک و درگاه', callback_data: 'nav:subscribe' },
      { text: isEn ? '📢 Channels' : '📢 کانال‌های رسمی', callback_data: 'nav:channels' },
    ]);
    kb.push([
      { text: isEn ? '👤 Profile & Settings' : '👤 پروفایل و تنظیمات', callback_data: 'nav:settings' },
      { text: '🧩 حالت ساده', callback_data: 'act:toggle_ui' },
    ]);
  } else {
    kb.push([
      { text: isEn ? '💼 My Wallet' : '💼 کیف‌پول و معاملات', callback_data: 'nav:wallet', style: 'success' },
      { text: isEn ? '🐋 Copy Whales' : '🐋 کپی نهنگ‌ها', callback_data: 'nav:traders', style: 'primary' },
    ]);
    kb.push([
      { text: isEn ? '📡 Hot Memes' : '📡 شکار میم‌کوین', callback_data: 'nav:radar' },
      { text: isEn ? '🛡️ Safety Scan' : '🛡️ اسکن امنیتی', callback_data: 'nav:shield' },
    ]);
    kb.push([
      { text: isEn ? '🤖 Ask AI / Chart' : '🤖 هوش مصنوعی / چارت', callback_data: 'nav:ai' },
      { text: isEn ? '💳 VIP Plans' : '💳 اشتراک و درگاه', callback_data: 'nav:subscribe' },
    ]);
    kb.push([
      { text: isEn ? '👤 Profile & Settings' : '👤 پروفایل و تنظیمات', callback_data: 'nav:settings' },
      { text: '🎛️ حالت حرفه‌ای', callback_data: 'act:toggle_ui' },
    ]);
  }

  if (isTelegramOwner(user.telegramId || '', env)) {
    kb.push([{ text: '👑 پنل مدیریت کل (Admin)', callback_data: 'adm:panel', style: 'danger' }]);
  }

  if (messageId) {
    await client.editMessageText(chatId, messageId, text, kb).catch(() =>
      client.sendMessage(chatId, text, { inlineKeyboard: kb })
    );
  } else {
    await client.sendMessage(chatId, text, { inlineKeyboard: kb });
  }
}

async function sendDashboardVisualCard(
  env: Env,
  client: TelegramBotClient,
  chatId: string | number,
  user: UserRecord,
  prefs: TelegramChatPrefs,
  walletAddress: string
): Promise<void> {
  const settings = getPlatformSettings();
  const webAppUrl = resolvePublicWebAppUrl(settings, undefined, env);
  const session = await getWalletSessionState(env, walletAddress);
  const openPos = await listPositions(env, walletAddress, 'open');
  const rules = await listCopyRules(env, walletAddress);
  const activeBotsCount = rules.filter((r) => r.status === 'active').length;
  const sub = getActiveSubscriptionForUser(user.id);
  const compound = getCompoundStrategyState(walletAddress);
  const totalUsd = session.mainWalletBalanceUsd + session.copyVaultBalanceUsd + session.radarVaultBalanceUsd;

  const png = await renderBotDashboardCardPng({
    displayName: user.displayName,
    handle: user.username || user.telegramUsername,
    roleLabel: user.role.toUpperCase(),
    planLabel: sub ? `VIP ${sub.planId.toUpperCase()}` : 'FREE SANDBOX',
    executionMode: session.executionMode,
    mainBalanceUsd: session.mainWalletBalanceUsd,
    copyVaultUsd: session.copyVaultBalanceUsd,
    radarVaultUsd: session.radarVaultBalanceUsd,
    openPositionsCount: openPos.length,
    activeBotsCount,
    compoundActive: compound.enabledOnCopyTrade || compound.enabledOnDexRadar,
    killSwitchEngaged: session.killSwitchEngaged,
    webUrl: webAppUrl || 'https://dollarino.app',
  });

  const caption =
    prefs.lang === 'en'
      ? `💎 **Dollarino Web-Synced Dashboard Card**\nTotal Isolated Portfolio: \`$${totalUsd.toFixed(2)}\`\nUse the quick buttons below to jump into any module:`
      : `💎 **نمای داشبورد دلاری (هماهنگ با رابط سایت دلارینو)**\nارزش کل خزانه‌ها: \`$${totalUsd.toFixed(2)}\` · پوزیشن‌های باز: ${openPos.length}\nاز دکمه‌های زیر مستقیماً وارد بخش مورد نظر شوید:`;

  const kb: InlineKeyboardButton[][] = [
    [
      { text: '💼 کیف‌پول و خزانه', callback_data: 'nav:wallet' },
      { text: '🐋 کپی نهنگ‌ها', callback_data: 'nav:traders' },
    ],
    [
      { text: '📡 رادار میم‌کوین', callback_data: 'nav:radar' },
      { text: '🏠 منوی اصلی', callback_data: 'nav:home' },
    ],
  ];
  await client.sendPhotoBytes(chatId, png, caption, kb);
}

async function renderWalletSection(
  env: Env,
  client: TelegramBotClient,
  chatId: string | number,
  prefs: TelegramChatPrefs,
  walletAddress: string,
  messageId?: number
): Promise<void> {
  const session = await getWalletSessionState(env, walletAddress);
  const openPos = await listPositions(env, walletAddress, 'open');
  const closedPos = await listPositions(env, walletAddress, 'closed');
  const validClosed = closedPos.filter((p) => p.closeReason !== 'CONSOLIDATED_MERGE').slice(0, 5);
  const isEn = prefs.lang === 'en';

  const openLines = openPos.slice(0, 6).map((p, i) => {
    const pct = p.initialAmountUsd > 0 ? ((p.unrealizedPnlUsd + p.realizedPnlUsd) / p.initialAmountUsd) * 100 : 0;
    return `${i + 1}. **${p.tokenSymbol}** (${p.chain}) · \`${fmtSignedPct(pct)}\` · ورودی: \`${fmtPriceUsd(p.entryPriceUsd)}\``;
  });

  const closedLines = validClosed.map((p) => {
    const roi = computePositionRoiPct(p);
    return `• ${p.tokenSymbol}: **${fmtSignedPct(roi)}** (${p.closeReason || 'CLOSED'})`;
  });

  const text = isEn
    ? [
        `💼 **Wallet & Sub-Vaults**`,
        `Address: \`${walletAddress.slice(0, 8)}...${walletAddress.slice(-6)}\``,
        `Mode: **${session.executionMode.toUpperCase()}** · Kill Switch: ${session.killSwitchEngaged ? '🔴 ENGAGED' : '🟢 OFF'}`,
        ``,
        `💰 Main Balance: \`$${session.mainWalletBalanceUsd.toFixed(2)}\``,
        `🏦 Copy-Trade Vault: \`$${session.copyVaultBalanceUsd.toFixed(2)}\``,
        `📡 DEX Radar Vault: \`$${session.radarVaultBalanceUsd.toFixed(2)}\``,
        ``,
        `📈 **Open Positions (${openPos.length}):**`,
        openLines.length ? openLines.join('\n') : '_No open positions right now._',
        closedLines.length ? `\n🏁 **Recent Closed:**\n${closedLines.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : [
        `💼 **کیف‌پول و خزانه‌های ایزوله دلارینو**`,
        `آدرس: \`${walletAddress.slice(0, 8)}...${walletAddress.slice(-6)}\``,
        `حالت اجرا: **${session.executionMode === 'live_vault' ? '🟢 واقعی (Live)' : '🔵 دمو (Demo)'}** · کیل‌سوئیچ: ${session.killSwitchEngaged ? '🔴 قفل اضطراری' : '🟢 آزاد'}`,
        ``,
        `💰 موجودی اصلی: \`$${session.mainWalletBalanceUsd.toFixed(2)}\``,
        `🏦 خزانه کپی‌ترید: \`$${session.copyVaultBalanceUsd.toFixed(2)}\``,
        `📡 خزانه رادار DEX: \`$${session.radarVaultBalanceUsd.toFixed(2)}\``,
        ``,
        `📈 **پوزیشن‌های باز (${openPos.length}):**`,
        openLines.length ? openLines.join('\n') : '_در حال حاضر پوزیشن بازی ندارید._',
        closedLines.length ? `\n🏁 **آخرین معاملات بسته‌شده:**\n${closedLines.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

  const kb: InlineKeyboardButton[][] = [];
  for (const p of openPos.slice(0, 4)) {
    kb.push([{ text: `❌ بستن کامل ${p.tokenSymbol}`, callback_data: `pos:close:${p.id}`, style: 'danger' }]);
  }
  kb.push([
    { text: '💵 شارژ دمو $1,000', callback_data: 'wal:demo_bal:1000' },
    { text: '💵 شارژ دمو $5,000', callback_data: 'wal:demo_bal:5000' },
  ]);
  kb.push([
    {
      text: session.executionMode === 'live_vault' ? '🔵 سوئیچ به دمو' : '🟢 سوئیچ به واقعی',
      callback_data: 'wal:toggle_mode',
    },
    { text: '🛑 Kill Switch', callback_data: 'wal:killswitch', style: 'danger' },
  ]);
  kb.push([
    { text: '🔄 بروزرسانی', callback_data: 'nav:wallet' },
    { text: '🏠 بازگشت به منو', callback_data: 'nav:home' },
  ]);

  if (messageId) {
    await client.editMessageText(chatId, messageId, text, kb).catch(() =>
      client.sendMessage(chatId, text, { inlineKeyboard: kb })
    );
  } else {
    await client.sendMessage(chatId, text, { inlineKeyboard: kb });
  }
}

async function renderTradersSection(
  env: Env,
  client: TelegramBotClient,
  chatId: string | number,
  walletAddress: string,
  messageId?: number
): Promise<void> {
  const traders = getAllSmartTraders().slice(0, 5);
  const rules = await listCopyRules(env, walletAddress);

  const traderLines = traders.map(
    (t, i) =>
      `${i + 1}. **${t.name}** (${t.chain.toUpperCase()})\n   Win Rate: **${t.winRatePct.toFixed(1)}%** · 7D ROI: **+${t.pnl7dPct.toFixed(1)}%** · پایداری: ${t.consistencyScore}/100`
  );
  const ruleLines = rules.map(
    (r) => `• ${r.traderName}: ${r.status === 'active' ? '🟢 فعال' : '⏸️ متوقف'} (بودجه $${r.allocatedBudgetUsd})`
  );

  const text = [
    `🐋 **کپی‌ترید هوشمند Anti-MEV (برترین نهنگ‌ها)**`,
    ``,
    traderLines.join('\n\n'),
    ruleLines.length ? `\n🤖 **قوانین کپی‌ترید شما (${rules.length}):**\n${ruleLines.join('\n')}` : '',
    ``,
    `💡 _با زدن دکمه زیر، ربات با حد ضرر محافظتی (SL 15%) و ۳ تارگت سود (TP1/TP2/TP3) به صورت ۲۴/۷ فعال می‌شود:_`,
  ]
    .filter(Boolean)
    .join('\n');

  const kb: InlineKeyboardButton[][] = traders.map((t) => [
    { text: `⚡ کپی خودکار ${t.name} ($100)`, callback_data: `tr:copy:${t.id}`, style: 'primary' },
  ]);
  for (const r of rules.slice(0, 3)) {
    kb.push([
      {
        text: `${r.status === 'active' ? '⏸️ توقف' : '▶️ ادامه'} ${r.traderName}`,
        callback_data: `tr:toggle:${r.id}`,
      },
      { text: `🗑️ حذف`, callback_data: `tr:del:${r.id}`, style: 'danger' },
    ]);
  }
  kb.push([{ text: '🏠 بازگشت به منو', callback_data: 'nav:home' }]);

  if (messageId) {
    await client.editMessageText(chatId, messageId, text, kb).catch(() =>
      client.sendMessage(chatId, text, { inlineKeyboard: kb })
    );
  } else {
    await client.sendMessage(chatId, text, { inlineKeyboard: kb });
  }
}

async function renderRadarSection(
  client: TelegramBotClient,
  chatId: string | number,
  messageId?: number
): Promise<void> {
  const radarRes = await fetchLiveMemeRadar({ chain: 'all' }).catch(() => ({ tokens: [] as DexMemeToken[] }));
  const tokens = (radarRes.tokens || []).slice(0, 5);
  chatRadarCache.set(String(chatId), tokens);

  const lines = tokens.map(
    (tk, i) =>
      `${i + 1}. **${tk.symbol}** (${tk.chain.toUpperCase()}) · \`${fmtPriceUsd(tk.priceUsd)}\` · 24h: **${fmtSignedPct(tk.priceChange24h)}**\n   🛡️ امنیت: ${tk.safetyScore}/100 · نقدینگی: $${Math.round(tk.liquidityUsd / 1000)}k`
  );

  const text = [
    `📡 **رادار زنده میم‌کوین‌های DEX (DexScreener Live)**`,
    ``,
    lines.length ? lines.join('\n\n') : '⏳ در حال دریافت داده‌های زنده بازار...',
    ``,
    `⚡ _برای خرید سریع اسکلپ ($25 از خزانه رادار با SL/TP خودکار) یکی از توکن‌ها را انتخاب کنید:_`,
  ].join('\n');

  const kb: InlineKeyboardButton[][] = tokens.map((tk, idx) => [
    { text: `⚡ اسکلپ $25 روی ${tk.symbol}`, callback_data: `rad:buy:${idx}`, style: 'success' },
    { text: `🛡️ اسکن ${tk.symbol}`, callback_data: `rad:scan:${idx}` },
  ]);
  kb.push([
    { text: '🔄 اسکن مجدد بازار', callback_data: 'nav:radar' },
    { text: '🏠 بازگشت به منو', callback_data: 'nav:home' },
  ]);

  if (messageId) {
    await client.editMessageText(chatId, messageId, text, kb).catch(() =>
      client.sendMessage(chatId, text, { inlineKeyboard: kb })
    );
  } else {
    await client.sendMessage(chatId, text, { inlineKeyboard: kb });
  }
}

async function renderCompoundSection(
  client: TelegramBotClient,
  chatId: string | number,
  walletAddress: string,
  messageId?: number
): Promise<void> {
  const cs = getCompoundStrategyState(walletAddress);
  const enabled = cs.enabledOnCopyTrade || cs.enabledOnDexRadar;
  const copyCfg = cs.copyTradeConfig!;
  const radarCfg = cs.dexRadarConfig!;

  const text = [
    `💎 **استراتژی هوشمند سود مرکب (70% Reinvest / 20% Reserve / 10% Take)**`,
    ``,
    `📌 **وضعیت کلی:** ${enabled ? '🟢 فعال روی ربات‌ها' : '⏸️ غیرفعال'}`,
    `🤖 **کپی‌ترید:** ${cs.enabledOnCopyTrade ? '✅ روشن' : '❌ خاموش'} · سرمایه فعال: \`$${copyCfg.activeTradeStakeUsd.toFixed(2)}\` · ذخیره: \`$${copyCfg.reserveBackingUsd.toFixed(2)}\``,
    `📡 **رادار DEX:** ${cs.enabledOnDexRadar ? '✅ روشن' : '❌ خاموش'} · سرمایه فعال: \`$${radarCfg.activeTradeStakeUsd.toFixed(2)}\` · ذخیره: \`$${radarCfg.reserveBackingUsd.toFixed(2)}\``,
    ``,
    `🔒 **قفل سود (Profit Lock):** فعال در +${copyCfg.profitLockTriggerPct}% با تریلینگ ${copyCfg.trailingRetracePct}%`,
    `📊 **چرخه رشد:** ${copyCfg.reinvestToTradePct}% سود به حجم معامله بعدی اضافه و ${copyCfg.reserveSharePct}% در خزانه ذخیره ایزوله قفل می‌شود.`,
  ].join('\n');

  const kb: InlineKeyboardButton[][] = [
    [
      {
        text: cs.enabledOnCopyTrade ? '⏸️ خاموش کردن روی کپی‌ترید' : '✅ فعال‌سازی روی کپی‌ترید',
        callback_data: 'cmp:toggle_copy',
        style: cs.enabledOnCopyTrade ? 'danger' : 'success',
      },
    ],
    [
      {
        text: cs.enabledOnDexRadar ? '⏸️ خاموش کردن روی رادار' : '✅ فعال‌سازی روی رادار',
        callback_data: 'cmp:toggle_radar',
        style: cs.enabledOnDexRadar ? 'danger' : 'success',
      },
    ],
    [{ text: '🏠 بازگشت به منو', callback_data: 'nav:home' }],
  ];

  if (messageId) {
    await client.editMessageText(chatId, messageId, text, kb).catch(() =>
      client.sendMessage(chatId, text, { inlineKeyboard: kb })
    );
  } else {
    await client.sendMessage(chatId, text, { inlineKeyboard: kb });
  }
}

async function renderSubscriptionsSection(
  env: Env,
  client: TelegramBotClient,
  chatId: string | number,
  user: UserRecord,
  prefs: TelegramChatPrefs,
  messageId?: number
): Promise<void> {
  const settings = getPlatformSettings();
  const plans = listSubscriptionPlans().filter((p) => p.isActive);
  const sub = getActiveSubscriptionForUser(user.id);
  const webAppUrl = resolvePublicWebAppUrl(settings, undefined, env);

  const planLines = plans.map(
    (p) =>
      `• **${p.nameFa}** (${p.durationDays} روز): **$${p.priceUsd}**${p.badgeFa ? ` _(${p.badgeFa})_` : ''}`
  );

  const text = [
    `💳 **اشتراک‌ها و درگاه پرداخت مستقیم روی شبکه (Direct Wallet Gateway)**`,
    ``,
    sub
      ? `✅ **اشتراک فعال شما:** پلن \`${sub.planId.toUpperCase()}\` · انقضا: \`${sub.expiresAt.slice(0, 10)}\``
      : `ℹ️ **وضعیت فعلی:** نسخه رایگان (دمو کامل + ابزارهای اسکن فعال؛ برای ربات معاملاتی Live اشتراک تهیه کنید)`,
    ``,
    `📋 **پلن‌های موجود:**`,
    planLines.join('\n'),
    ``,
    `🎁 کد تخفیف یا هدیه دارید؟ دکمه زیر را بزنید و کد را وارد کنید!`,
  ].join('\n');

  const kb: InlineKeyboardButton[][] = [];
  if (webAppUrl && webAppUrl.startsWith('https://')) {
    kb.push([{ text: '💎 پرداخت مستقیم در Mini App (USDT/USDC/SOL/BNB)', web_app: { url: webAppUrl }, style: 'primary' }]);
  }
  kb.push([{ text: '🎁 ثبت کد تخفیف / اشتراک (Promo Code)', callback_data: 'sub:promo_prompt', style: 'success' }]);
  kb.push([{ text: '🏠 بازگشت به منو', callback_data: 'nav:home' }]);

  void prefs;
  if (messageId) {
    await client.editMessageText(chatId, messageId, text, kb).catch(() =>
      client.sendMessage(chatId, text, { inlineKeyboard: kb })
    );
  } else {
    await client.sendMessage(chatId, text, { inlineKeyboard: kb });
  }
}

async function renderSettingsAndSupportSection(
  env: Env,
  client: TelegramBotClient,
  chatId: string | number,
  user: UserRecord,
  prefs: TelegramChatPrefs,
  messageId?: number
): Promise<void> {
  const botUser = resolveTelegramBotUsername(env);
  const refLink = botUser ? `https://t.me/${botUser}?start=ref_${prefs.referralCode}` : prefs.referralCode;
  const sub = getActiveSubscriptionForUser(user.id);
  const activeHandle = user.username || user.telegramUsername;

  const text = [
    `👤 **پروفایل تلگرامی، امنیت و پشتیبانی دلارینو**`,
    ``,
    `🪪 **نام:** ${user.displayName}${activeHandle ? ` (@${activeHandle})` : ''}`,
    `👑 **نقش:** \`${user.role.toUpperCase()}\` · **اشتراک:** ${sub ? `✅ ${sub.planId.toUpperCase()}` : 'رایگان (Demo)'}`,
    user.bio ? `📝 **بیوگرافی:** ${user.bio}` : '',
    `🔐 **تایید دو مرحله‌ای (Google 2FA):** ${user.totpEnabled ? '✅ فعال' : '⚠️ غیرفعال (در مینی‌اپ فعال کنید)'}`,
    `🔔 **هشدار DM بسته شدن معاملات:** ${prefs.dmTradeAlerts ? '✅ روشن' : '🔕 خاموش'}`,
    `🌐 **زبان ربات:** ${prefs.lang === 'fa' ? '🇮🇷 فارسی' : '🇬🇧 English'}`,
    `🤝 **دعوت دوستان (Referral):** ${prefs.referralCount} نفر دعوت شده`,
    `🔗 **لینک دعوت اختصاصی شما:**\n${refLink}`,
  ]
    .filter(Boolean)
    .join('\n');

  const kb: InlineKeyboardButton[][] = [
    [
      {
        text: prefs.dmTradeAlerts ? '🔔 هشدار DM معاملات: روشن (خاموش کردن)' : '🔕 هشدار DM معاملات: خاموش (روشن کردن)',
        callback_data: 'set:toggle_dm',
      },
    ],
    [{ text: '💬 ارسال پیام مستقیم به پشتیبانی / ادمین', callback_data: 'set:support_prompt', style: 'primary' }],
    [
      { text: prefs.lang === 'fa' ? '🇬🇧 English' : '🇮🇷 فارسی', callback_data: 'set:toggle_lang' },
      { text: '📢 کانال‌های رسمی', callback_data: 'nav:channels' },
    ],
    [
      { text: '💳 اشتراک و درگاه', callback_data: 'nav:subscribe' },
      { text: '🏠 منوی اصلی', callback_data: 'nav:home' },
    ],
  ];

  if (messageId) {
    await client.editMessageText(chatId, messageId, text, kb).catch(() =>
      client.sendMessage(chatId, text, { inlineKeyboard: kb })
    );
  } else {
    await client.sendMessage(chatId, text, { inlineKeyboard: kb });
  }
}

async function renderChannelsSection(
  client: TelegramBotClient,
  chatId: string | number,
  messageId?: number
): Promise<void> {
  const tg = getPlatformSettings().telegramSettings;
  const text = [
    `📢 **کانال‌ها و جامعه رسمی دلارینو والت**`,
    ``,
    `📊 **کانال نتایج (درصدی و شفاف):** انتشار خودکار کارت سود/ضرر هر معامله و خلاصه ۲۴ ساعته فقط با درصد (بدون افشای موجودی دلاری).`,
    `📰 **کانال اخبار پروژه:** انتشار لیست آپدیت‌ها، رفع باگ‌ها، معرفی سیستم‌های جدید و آموزش‌های گام‌به‌گام.`,
    `💬 **گروه گفتگو و پشتیبانی:** پرسش و پاسخ با تریدرها و دستیار هوشمند AI.`,
  ].join('\n');

  const kb: InlineKeyboardButton[][] = [];
  if (tg.resultsChannelInvite) kb.push([{ text: '📊 عضویت در کانال نتایج', url: tg.resultsChannelInvite, style: 'success' }]);
  if (tg.newsChannelInvite) kb.push([{ text: '📰 عضویت در کانال اخبار پروژه', url: tg.newsChannelInvite, style: 'primary' }]);
  if (tg.communityGroupInvite) kb.push([{ text: '💬 ورود به گروه گفتگو', url: tg.communityGroupInvite }]);
  kb.push([{ text: '🏠 بازگشت به منو', callback_data: 'nav:home' }]);

  if (messageId) {
    await client.editMessageText(chatId, messageId, text, kb).catch(() =>
      client.sendMessage(chatId, text, { inlineKeyboard: kb })
    );
  } else {
    await client.sendMessage(chatId, text, { inlineKeyboard: kb });
  }
}

async function runSecurityScanReply(
  client: TelegramBotClient,
  chatId: string | number,
  chain: ChainId,
  address: string
): Promise<void> {
  const rep = await scanTokenSecurity(chain, address);
  const verdictIcon = rep.isHoneypot ? '🚨 خطر هانی‌پات!' : rep.safetyScore >= 70 ? '🟢 ایمن / مناسب' : '🟡 ریسک متوسط';
  const text = [
    `🛡️ **نتیجه اسکن امنیتی Anti-Rug Shield**`,
    `شبکه: \`${chain.toUpperCase()}\` · قرارداد: \`${address.slice(0, 8)}...${address.slice(-6)}\``,
    ``,
    `${verdictIcon} — **امتیاز امنیت: ${rep.safetyScore}/100**`,
    `• Honeypot: ${rep.isHoneypot ? '❌ بله (فروش قفل است!)' : '✅ خیر'}`,
    `• Mintable: ${rep.mintable ? '⚠️ بله' : '✅ خیر'}`,
    `• مالیات خرید / فروش: ${rep.buyTaxPct.toFixed(1)}% / ${rep.sellTaxPct.toFixed(1)}%`,
    `• قفل نقدینگی (LP Lock): ${rep.lpLockedPct.toFixed(0)}%`,
  ].join('\n');
  await client.sendMessage(chatId, text, {
    inlineKeyboard: [[{ text: '🏠 بازگشت به منو', callback_data: 'nav:home' }]],
  });
}

export async function handleTelegramUpdate(
  env: Env,
  update: Record<string, unknown>,
  botUsernameHint?: string
): Promise<void> {
  const settings = getPlatformSettings();
  const botToken = resolveTelegramBotToken(env);
  if (!botToken) return;
  const client = new TelegramBotClient(botToken);
  const botUsername = botUsernameHint || settings.telegramSettings.botUsername || '';
  const webAppUrl = resolvePublicWebAppUrl(settings, undefined, env);

  // 1. Callback Query
  const cb = update.callback_query as
    | {
        id: string;
        from: { id: number; username?: string; first_name?: string; last_name?: string };
        message?: { chat: { id: number }; message_id: number };
        data?: string;
      }
    | undefined;

  if (cb && cb.message) {
    const chatId = cb.message.chat.id;
    const msgId = cb.message.message_id;
    const data = cb.data || '';
    const { user, prefs, walletAddress } = await ensureTelegramUserAndWallet(env, cb.from);

    if (data.startsWith('adm:')) {
      await handleAdminCallback(env, client, chatId, String(cb.from.id), msgId, data, cb.id);
      return;
    }

    if (data === 'nav:home') {
      await client.answerCallbackQuery(cb.id);
      await renderMainMenu(env, client, chatId, user, prefs, walletAddress, msgId);
      return;
    }
    if (data === 'nav:card') {
      await client.answerCallbackQuery(cb.id, '📸 در حال ساخت کارت داشبورد...');
      await sendDashboardVisualCard(env, client, chatId, user, prefs, walletAddress);
      return;
    }
    if (data === 'nav:wallet') {
      await client.answerCallbackQuery(cb.id);
      await renderWalletSection(env, client, chatId, prefs, walletAddress, msgId);
      return;
    }
    if (data === 'nav:traders') {
      await client.answerCallbackQuery(cb.id);
      await renderTradersSection(env, client, chatId, walletAddress, msgId);
      return;
    }
    if (data === 'nav:radar') {
      await client.answerCallbackQuery(cb.id, '📡 در حال دریافت داده‌های زنده DEX...');
      await renderRadarSection(client, chatId, msgId);
      return;
    }
    if (data === 'nav:compound') {
      await client.answerCallbackQuery(cb.id);
      await renderCompoundSection(client, chatId, walletAddress, msgId);
      return;
    }
    if (data === 'nav:subscribe') {
      await client.answerCallbackQuery(cb.id);
      await renderSubscriptionsSection(env, client, chatId, user, prefs, msgId);
      return;
    }
    if (data === 'nav:settings') {
      await client.answerCallbackQuery(cb.id);
      await renderSettingsAndSupportSection(env, client, chatId, user, prefs, msgId);
      return;
    }
    if (data === 'nav:channels') {
      await client.answerCallbackQuery(cb.id);
      await renderChannelsSection(client, chatId, msgId);
      return;
    }
    if (data === 'nav:shield') {
      prefs.pendingStep = 'scan_token';
      saveTelegramChatPrefs(prefs);
      await client.answerCallbackQuery(cb.id);
      await client.sendMessage(
        chatId,
        `🛡️ **اسکن امنیتی توکن (Anti-Rug Shield)**\n\nآدرس قرارداد (Contract Address) توکن را روی EVM یا Solana ارسال کنید تا Honeypot، مالیات و قفل نقدینگی بررسی شود:`
      );
      return;
    }
    if (data === 'nav:ai') {
      prefs.pendingStep = 'ai_chat';
      saveTelegramChatPrefs(prefs);
      await client.answerCallbackQuery(cb.id);
      await client.sendMessage(
        chatId,
        `🤖 **دستیار هوش مصنوعی و تحلیل چارت دلارینو**\n\nسوال خود را تایپ کنید (مثلاً درباره استراتژی، وضعیت پرتفو یا توکن خاص) **یا اسکرین‌شات چارت را بفرستید** تا تحلیل کامل Entry / SL / TP دریافت کنید!`
      );
      return;
    }

    if (data === 'act:toggle_ui') {
      prefs.uiMode = prefs.uiMode === 'simple' ? 'pro' : 'simple';
      saveTelegramChatPrefs(prefs);
      await client.answerCallbackQuery(cb.id, prefs.uiMode === 'pro' ? '🎛️ حالت حرفه‌ای فعال شد' : '🧩 حالت ساده فعال شد');
      await renderMainMenu(env, client, chatId, user, prefs, walletAddress, msgId);
      return;
    }

    if (data.startsWith('wal:demo_bal:')) {
      const amt = Number(data.split(':')[2] || 1000);
      await setDemoWalletBalanceUsd(env, walletAddress, { mainWalletBalanceUsd: amt });
      await client.answerCallbackQuery(cb.id, `✅ موجودی دمو روی $${amt} تنظیم شد`, true);
      await renderWalletSection(env, client, chatId, prefs, walletAddress, msgId);
      return;
    }

    if (data === 'wal:toggle_mode') {
      const cur = await getWalletSessionState(env, walletAddress);
      const next = cur.executionMode === 'live_vault' ? 'paper' : 'live_vault';
      await updateWalletRow(env, walletAddress, { executionMode: next });
      await client.answerCallbackQuery(cb.id, `✅ حالت اجرا تغییر کرد به ${next.toUpperCase()}`);
      await renderWalletSection(env, client, chatId, prefs, walletAddress, msgId);
      return;
    }

    if (data === 'wal:killswitch') {
      const res = await engageKillSwitch(env, walletAddress, false);
      await client.answerCallbackQuery(cb.id, `🛑 کیل‌سوئیچ فعال شد (${res.pausedRules} ربات متوقف)`, true);
      await renderWalletSection(env, client, chatId, prefs, walletAddress, msgId);
      return;
    }

    if (data.startsWith('pos:close:')) {
      const posId = data.slice('pos:close:'.length);
      try {
        const closed = await manualClosePosition(env, walletAddress, posId, 100);
        await client.answerCallbackQuery(cb.id, `✅ پوزیشن ${closed.tokenSymbol} بسته شد`, true);
        await renderWalletSection(env, client, chatId, prefs, walletAddress, msgId);
      } catch (err) {
        await client.answerCallbackQuery(cb.id, err instanceof Error ? err.message : 'خطا در بستن پوزیشن', true);
      }
      return;
    }

    if (data.startsWith('tr:copy:')) {
      const traderId = data.slice('tr:copy:'.length);
      const trader = getTraderByIdOrAddress(traderId);
      if (!trader) {
        await client.answerCallbackQuery(cb.id, 'تریدر یافت نشد', true);
        return;
      }
      await createOrUpdateCopyRule(env, walletAddress, {
        traderId: trader.id,
        traderName: trader.name,
        traderAddress: trader.address,
        chain: trader.chain,
        allocatedBudgetUsd: 100,
        perTradeMode: 'fixed_usd',
        perTradeValue: 25,
        tpslUnit: 'percent',
        slValue: 15,
        trailingSlEnabled: true,
        autoBreakevenAfterTp1: true,
        tp1Target: 20,
        tp1SellPct: 40,
        tp2Target: 45,
        tp2SellPct: 40,
        tp3Target: 85,
        tp3SellPct: 20,
        exitMode: 'hybrid',
      });
      await client.answerCallbackQuery(cb.id, `✅ کپی‌ترید ${trader.name} فعال شد ($100)`, true);
      await renderTradersSection(env, client, chatId, walletAddress, msgId);
      return;
    }

    if (data.startsWith('tr:toggle:')) {
      const ruleId = data.slice('tr:toggle:'.length);
      const rules = await listCopyRules(env, walletAddress);
      const r = rules.find((x) => x.id === ruleId);
      if (r) {
        r.status = r.status === 'active' ? 'paused' : 'active';
        r.updatedAt = new Date().toISOString();
        await upsertCopyRule(env, r);
      }
      await client.answerCallbackQuery(cb.id, '✅ وضعیت قانون کپی‌ترید تغییر کرد');
      await renderTradersSection(env, client, chatId, walletAddress, msgId);
      return;
    }

    if (data.startsWith('tr:del:')) {
      const ruleId = data.slice('tr:del:'.length);
      await deleteCopyRule(env, walletAddress, ruleId);
      await client.answerCallbackQuery(cb.id, '🗑️ قانون کپی‌ترید حذف شد');
      await renderTradersSection(env, client, chatId, walletAddress, msgId);
      return;
    }

    if (data.startsWith('rad:buy:') || data.startsWith('rad:scan:')) {
      const idx = Number(data.split(':')[2] || 0);
      const cached = chatRadarCache.get(String(chatId)) || [];
      const tk = cached[idx];
      if (!tk) {
        await client.answerCallbackQuery(cb.id, 'لطفا رادار را رفرش کنید', true);
        return;
      }
      if (data.startsWith('rad:scan:')) {
        await client.answerCallbackQuery(cb.id, '🛡️ در حال اسکن...');
        await runSecurityScanReply(client, chatId, tk.chain, tk.tokenAddress);
        return;
      }
      try {
        const res = await openQuickScalpPosition(env, walletAddress, {
          chain: tk.chain,
          tokenAddress: tk.tokenAddress,
          tokenSymbol: tk.symbol,
          tokenName: tk.name,
          tokenImage: tk.imageUrl,
          pairAddress: tk.pairAddress,
          priceUsd: tk.priceUsd,
          liquidityUsd: tk.liquidityUsd,
          amountUsd: 25,
          tpslUnit: 'percent',
          slValue: 15,
          tp1Target: 20,
          tp1SellPct: 40,
          tp2Target: 45,
          tp2SellPct: 40,
          tp3Target: 85,
          tp3SellPct: 20,
          trailingSlEnabled: true,
          autoBreakevenAfterTp1: true,
        });
        await client.answerCallbackQuery(cb.id, `✅ خرید $25 ${res.position.tokenSymbol} انجام شد!`, true);
        await renderWalletSection(env, client, chatId, prefs, walletAddress);
      } catch (err) {
        await client.answerCallbackQuery(cb.id, err instanceof Error ? err.message : 'خطا در خرید اسکلپ', true);
      }
      return;
    }

    if (data === 'cmp:toggle_copy' || data === 'cmp:toggle_radar') {
      const cs = getCompoundStrategyState(walletAddress);
      if (data === 'cmp:toggle_copy') {
        saveCompoundStrategyState(walletAddress, { enabledOnCopyTrade: !cs.enabledOnCopyTrade });
      } else {
        saveCompoundStrategyState(walletAddress, { enabledOnDexRadar: !cs.enabledOnDexRadar });
      }
      await client.answerCallbackQuery(cb.id, '✅ تنظیمات سود مرکب بروزرسانی شد');
      await renderCompoundSection(client, chatId, walletAddress, msgId);
      return;
    }

    if (data === 'sub:promo_prompt') {
      prefs.pendingStep = 'promo_code';
      saveTelegramChatPrefs(prefs);
      await client.answerCallbackQuery(cb.id);
      await client.sendMessage(chatId, `🎁 **کد تخفیف یا کد اشتراک هدیه را ارسال کنید:**\n(برای لغو \`/cancel\` بفرستید)`);
      return;
    }

    if (data === 'set:toggle_dm') {
      prefs.dmTradeAlerts = !prefs.dmTradeAlerts;
      saveTelegramChatPrefs(prefs);
      await client.answerCallbackQuery(cb.id, prefs.dmTradeAlerts ? '🔔 هشدار DM روشن شد' : '🔕 هشدار DM خاموش شد');
      await renderSettingsAndSupportSection(env, client, chatId, user, prefs, msgId);
      return;
    }

    if (data === 'set:toggle_lang') {
      prefs.lang = prefs.lang === 'fa' ? 'en' : 'fa';
      saveTelegramChatPrefs(prefs);
      await client.answerCallbackQuery(cb.id, prefs.lang === 'fa' ? '🇮🇷 زبان فارسی شد' : '🇬🇧 Language set to English');
      await renderSettingsAndSupportSection(env, client, chatId, user, prefs, msgId);
      return;
    }

    if (data === 'set:support_prompt') {
      prefs.pendingStep = 'support_ticket';
      saveTelegramChatPrefs(prefs);
      await client.answerCallbackQuery(cb.id);
      await client.sendMessage(
        chatId,
        `💬 **پیام پشتیبانی خود را بنویسید:**\nپیام شما مستقیم به مالک/ادمین ارسال می‌شود و پاسخ هوش مصنوعی نیز فوراً ارائه می‌گردد.`
      );
      return;
    }

    await client.answerCallbackQuery(cb.id);
    return;
  }

  // 2. Message updates (Group vs Private)
  const msg = update.message as Record<string, unknown> | undefined;
  if (!msg) return;
  const chat = msg.chat as { id: number; type?: string } | undefined;
  if (!chat) return;

  if (chat.type === 'group' || chat.type === 'supergroup') {
    await handleGroupMessage(env, client, msg, botUsername);
    return;
  }

  const from = msg.from as { id: number; username?: string; first_name?: string; last_name?: string } | undefined;
  if (!from) return;

  const text = String(msg.text || msg.caption || '').trim();
  const refArg = text.startsWith('/start ref_') ? text.replace('/start ref_', '').trim() : undefined;
  const { user, prefs, walletAddress } = await ensureTelegramUserAndWallet(env, from, refArg);

  // Admin text step handler
  if (await handleAdminStepInput(env, client, chat.id, String(from.id), text)) {
    return;
  }

  // Handle One-Click Website Login Challenge & Account Telegram Linking
  if (text.startsWith('/start login_') || text.startsWith('/start connect_')) {
    const isBind = text.startsWith('/start connect_');
    const code = text.replace(isBind ? '/start connect_' : '/start login_', '').trim();
    const ok = registerTelegramBotLoginApproval(code, {
      id: String(from.id),
      username: from.username,
      firstName: from.first_name,
    });
    await client.sendMessage(
      chat.id,
      ok
        ? isBind
          ? '🔗 **اتصال تلگرام به حساب کاربری Dollarino Wallet تایید شد!**\nاکنون می‌توانید به سایت برگردید و اعلان‌های لحظه‌ای و همگام‌سازی کامل داشته باشید.'
          : '✅ **ورود شما به وب‌اپ Dollarino Wallet تایید شد!**\nاکنون به صفحه سایت برگردید؛ یا از دکمه زیر منوی کامل ربات را باز کنید.'
        : '⏳ این لینک منقضی شده است. لطفاً در سایت دوباره تلاش کنید.',
      { replyKeyboard: buildPersistentReplyKeyboard(prefs, webAppUrl) }
    );
    return;
  }

  // Handle Photos (AI Chart Technical Analysis!)
  const photos = msg.photo as Array<{ file_id: string }> | undefined;
  if (Array.isArray(photos) && photos.length > 0) {
    const largest = photos[photos.length - 1];
    await client.sendMessage(chat.id, '📊 در حال دانلود و تحلیل چارت با هوش مصنوعی دلارینو...');
    try {
      const { dataUrl } = await client.downloadFileAsDataUrl(largest.file_id);
      const aiRes = await runCoworkerChat(env, walletAddress, {
        message: text || 'لطفاً این تصویر چارت را تحلیل کن و نقاط ورود، حد ضرر و تارگت‌های سود را مشخص کن.',
        imageDataUrl: dataUrl,
        activeTab: 'telegram_chart',
        lang: prefs.lang,
      });
      await client.sendMessage(chat.id, `📈 **تحلیل چارت AI دلارینو:**\n\n${aiRes.assistantMessage.content.slice(0, 3800)}`);
    } catch (err) {
      await client.sendMessage(chat.id, `⚠️ خطا در تحلیل تصویر: ${err instanceof Error ? err.message : 'نامشخص'}`);
    }
    return;
  }

  // Handle slash commands & reply keyboard buttons
  if (
    text === '/start' ||
    text.startsWith('/start ') ||
    text === '/menu' ||
    text === '🏠 منوی اصلی' ||
    text === '🏠 داشبورد اصلی' ||
    text === '🏠 Menu' ||
    text === '🏠 Dashboard'
  ) {
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);
    await client.sendMessage(chat.id, '⚡ کیبورد سریع دلارینو فعال شد.', {
      replyKeyboard: buildPersistentReplyKeyboard(prefs, webAppUrl),
    });
    await sendDashboardVisualCard(env, client, chat.id, user, prefs, walletAddress).catch(() => undefined);
    await renderMainMenu(env, client, chat.id, user, prefs, walletAddress);
    return;
  }

  if (text === '/card') {
    await sendDashboardVisualCard(env, client, chat.id, user, prefs, walletAddress);
    return;
  }

  if (text === '/admin') {
    if (isTelegramOwner(from.id, env)) {
      await renderAdminPanel(env, client, chat.id);
    } else {
      await client.sendMessage(
        chat.id,
        '⛔ دسترسی به پنل مدیریت فقط برای مالک تاییدشده در سکرت کلادفلر (`OWNER_TELEGRAM_ID`) مجاز است.'
      );
    }
    return;
  }

  if (text === '/wallet' || text === '💼 کیف‌پول و خزانه' || text === '💼 Wallet & Vault' || text === '💼 Wallet & Vaults') {
    await renderWalletSection(env, client, chat.id, prefs, walletAddress);
    return;
  }
  if (text === '/traders' || text === '🐋 کپی نهنگ‌ها' || text === '🐋 کپی‌ترید نهنگ‌ها' || text === '🐋 Copy Trade') {
    await renderTradersSection(env, client, chat.id, walletAddress);
    return;
  }
  if (text === '/radar' || text === '📡 رادار میم‌کوین' || text === '📡 DEX Radar') {
    await renderRadarSection(client, chat.id);
    return;
  }
  if (text === '/compound' || text === '💎 سود مرکب' || text === '💎 Compound') {
    await renderCompoundSection(client, chat.id, walletAddress);
    return;
  }
  if (text === '/subscribe' || text === '💳 اشتراک و درگاه' || text === '💳 Subscription') {
    await renderSubscriptionsSection(env, client, chat.id, user, prefs);
    return;
  }
  if (
    text === '/profile' ||
    text === '/settings' ||
    text === '👤 پروفایل و تنظیمات' ||
    text === '👤 Profile & VIP' ||
    text === '⚙️ تنظیمات و پشتیبانی' ||
    text === '⚙️ Settings'
  ) {
    await renderSettingsAndSupportSection(env, client, chat.id, user, prefs);
    return;
  }
  if (text === '/shield' || text === '🛡️ سپر ضداسکم' || text === '🛡️ اسکن امنیتی توکن' || text === '🛡️ Token Scan' || text === '🛡️ Anti-Rug Scan') {
    prefs.pendingStep = 'scan_token';
    saveTelegramChatPrefs(prefs);
    await client.sendMessage(chat.id, `🛡️ آدرس قرارداد توکن (EVM یا Solana) را ارسال کنید تا سپر ضدراگ آن را اسکن کند:`);
    return;
  }
  if (text === '/ai' || text === '🤖 هوش مصنوعی' || text === '🤖 هوش مصنوعی / چارت' || text === '🤖 AI & Chart') {
    prefs.pendingStep = 'ai_chat';
    saveTelegramChatPrefs(prefs);
    await client.sendMessage(chat.id, `🤖 سوال ترید خود را بپرسید یا عکس چارت را ارسال کنید:`);
    return;
  }
  if (text === '/help') {
    await renderChannelsSection(client, chat.id);
    return;
  }

  if (text === '/login') {
    const kb: InlineKeyboardButton[][] = [];
    if (webAppUrl && webAppUrl.startsWith('https://')) {
      kb.push([{ text: '🚀 ورود خودکار در Mini App دلارینو', web_app: { url: webAppUrl }, style: 'primary' }]);
    }
    await client.sendMessage(
      chat.id,
      [
        `🔐 **ورود مستقیم و یکپارچه به حساب دلارینو**`,
        `شناسه تلگرام شما: \`${from.id}\``,
        user.primaryWallet
          ? `کیف‌پول متصل‌شده به حساب: \`${user.primaryWallet}\``
          : `💡 برای اتصال کیف‌پول به حساب (جهت همگام‌سازی در همه دستگاه‌ها) دستور \`/connect\` را بزنید.`,
        webAppUrl
          ? `\nدکمه زیر را لمس کنید تا **مینی‌اپ وب دلارینو** با حساب شما به‌صورت خودکار باز و لاگین شود:`
          : `\nدر صفحه ورود سایت روی دکمه **«تلگرام»** کلیک کنید تا با همین ربات متصل شوید.`,
      ].join('\n'),
      { inlineKeyboard: kb }
    );
    return;
  }

  if (text === '/connect' || text.startsWith('/connect ')) {
    const arg = text.replace('/connect', '').trim();
    if (!arg) {
      prefs.pendingStep = 'connect_wallet' as any;
      saveTelegramChatPrefs(prefs);
      await client.sendMessage(
        chat.id,
        [
          `🔗 **اتصال دائمی کیف‌پول شخصی به حساب دلارینو**`,
          `آدرس عمومی کیف‌پول خود (EVM \`0x...\`, Solana یا TRON \`T...\`) را ارسال کنید.`,
          `\n✅ پس از ثبت، این کیف‌پول روی **اکانت سروری شما** ذخیره می‌شود و هر زمان با هر سیستم یا مرورگری وارد سایت شوید به صورت خودکار متصل خواهد بود!`,
          `(برای لغو \`/cancel\` بفرستید)`,
        ].join('\n')
      );
      return;
    }
    const cleanAddr = arg.trim();
    if (!isValidEvmAddress(cleanAddr) && !isValidSolanaAddress(cleanAddr) && !isValidTronAddress(cleanAddr)) {
      await client.sendMessage(chat.id, '❌ آدرس کیف‌پول معتبر نیست. لطفاً آدرس صحیح EVM (`0x...`), Solana یا TRON (`T...`) وارد کنید.');
      return;
    }
    user.primaryWallet = cleanAddr;
    if (isValidEvmAddress(cleanAddr)) user.linkedEvmWallet = cleanAddr;
    else if (isValidSolanaAddress(cleanAddr)) user.linkedSolanaWallet = cleanAddr;
    else if (isValidTronAddress(cleanAddr)) user.linkedTronWallet = cleanAddr;
    await upsertUser(env, user);
    prefs.activeWallet = cleanAddr;
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);
    await getOrCreateWalletSession(env, cleanAddr);
    await client.sendMessage(
      chat.id,
      `✅ **کیف‌پول با موفقیت به حساب شما متصل شد!**\nآدرس: \`${cleanAddr}\`\nاین کیف‌پول اکنون بین ربات تلگرام و تمام دستگاه‌های وب شما همگام‌سازی شده است.`,
      {
        inlineKeyboard: [[{ text: '💼 مشاهده خزانه و موجودی', callback_data: 'nav:wallet', style: 'primary' }]],
      }
    );
    return;
  }

  if (text === '/cancel') {
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);
    await client.sendMessage(chat.id, '❌ عملیات لغو شد.');
    return;
  }

  // Handle pending wallet connect step
  if ((prefs.pendingStep as string) === 'connect_wallet' && text) {
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);
    const cleanAddr = text.trim();
    if (!isValidEvmAddress(cleanAddr) && !isValidSolanaAddress(cleanAddr) && !isValidTronAddress(cleanAddr)) {
      await client.sendMessage(chat.id, '❌ آدرس کیف‌پول معتبر نیست. لطفاً آدرس صحیح EVM (`0x...`), Solana یا TRON (`T...`) بفرستید یا `/connect` را دوباره بزنید.');
      return;
    }
    user.primaryWallet = cleanAddr;
    if (isValidEvmAddress(cleanAddr)) user.linkedEvmWallet = cleanAddr;
    else if (isValidSolanaAddress(cleanAddr)) user.linkedSolanaWallet = cleanAddr;
    else if (isValidTronAddress(cleanAddr)) user.linkedTronWallet = cleanAddr;
    await upsertUser(env, user);
    prefs.activeWallet = cleanAddr;
    saveTelegramChatPrefs(prefs);
    await getOrCreateWalletSession(env, cleanAddr);
    await client.sendMessage(
      chat.id,
      `✅ **کیف‌پول روی حساب شما ثبت و همگام شد!**\nآدرس: \`${cleanAddr}\`\nاز این پس روی سایت و هر دستگاه دیگری که با اکانت خود وارد شوید، این کیف‌پول متصل خواهد بود.`,
      {
        inlineKeyboard: [[{ text: '💼 مشاهده کیف‌پول', callback_data: 'nav:wallet', style: 'primary' }]],
      }
    );
    return;
  }

  // Handle pending interactive steps
  if (prefs.pendingStep === 'promo_code' && text) {
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);
    const promo = getPromoCode(text.trim().toUpperCase());
    if (!promo || !promo.isActive || promo.usedCount >= promo.maxUses) {
      await client.sendMessage(chat.id, '❌ این کد تخفیف/اشتراک معتبر نیست یا ظرفیت آن تکمیل شده است.');
      return;
    }
    if (promo.grantPlanId || promo.discountPct >= 100) {
      await grantUserSubscription(env, {
        userId: user.id,
        planId: promo.grantPlanId || '1m',
        source: 'promo',
        grantedBy: `promo:${promo.code}`,
      });
      promo.usedCount += 1;
      await upsertPromoCode(env, promo);
      await client.sendMessage(chat.id, `🎉 تبریک! اشتراک هدیه با کد \`${promo.code}\` برای شما فعال شد!`);
    } else {
      await client.sendMessage(
        chat.id,
        `✅ کد تخفیف \`${promo.code}\` تایید شد (${promo.discountPct}% تخفیف). هنگام پرداخت در Mini App این کد را وارد کنید.`
      );
    }
    return;
  }

  if (prefs.pendingStep === 'support_ticket' && text) {
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);
    const ownerIds = getEffectiveOwnerTelegramIds(env);
    for (const ownerId of ownerIds) {
      await client
        .sendMessage(
          ownerId,
          `📩 **تیکت پشتیبانی جدید از کاربر تلگرام**\nکاربر: ${user.displayName} (@${from.username || '—'} · \`${from.id}\`)\n\nمتن:\n${text}`
        )
        .catch(() => undefined);
    }
    await client.sendMessage(chat.id, `✅ پیام شما با موفقیت برای تیم پشتیبانی و مالک ارسال شد. به‌زودی پاسخ داده می‌شود.`);
    return;
  }

  // Auto-detect Token Contract Address anywhere in chat!
  const tokenMatch = isValidTokenAddress(text);
  if (tokenMatch) {
    await runSecurityScanReply(client, chat.id, tokenMatch.chain, tokenMatch.address);
    return;
  }

  // Default: Route any free-form text directly to AI Coworker!
  if (text.length >= 2) {
    const aiRes = await runCoworkerChat(env, walletAddress, {
      message: text,
      activeTab: 'telegram_bot',
      lang: prefs.lang,
    });
    await client.sendMessage(chat.id, aiRes.assistantMessage.content.slice(0, 3800));
  }
}
