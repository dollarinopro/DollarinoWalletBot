import type { Env } from '../env.js';
import {
  exportPlatformSnapshot,
  getOrCreateTelegramChatPrefs,
  getPlatformSettings,
  isOwnerTelegramId,
  listAllTelegramChatIds,
  listAllUsers,
  savePlatformSettings,
  saveTelegramChatPrefs,
} from '../db/platform-store.js';
import { listAllWalletAddresses, listPositions, pauseAllBotsForWallets } from '../db/store.js';
import { type InlineKeyboardButton, TelegramBotClient } from './client.js';
import {
  type NewsCategory,
  publish24hResultsDigest,
  publishNewsPostToChannel,
  publishSingleTradeResultToChannel,
  syncTelegramBotCommandsAndMenu,
} from './publisher.js';

export function isTelegramOwner(telegramId: string | number, env?: Env): boolean {
  return isOwnerTelegramId(telegramId, env);
}

export async function renderAdminPanel(
  env: Env,
  client: TelegramBotClient,
  chatId: string | number,
  messageId?: number
): Promise<void> {
  const settings = getPlatformSettings();
  const tg = settings.telegramSettings;
  const users = listAllUsers();
  const wallets = await listAllWalletAddresses(env);
  let openCount = 0;
  let closedCount = 0;
  for (const w of wallets) {
    const pos = await listPositions(env, w).catch(() => []);
    for (const p of pos) {
      if (p.status === 'open') openCount++;
      else if (p.status === 'closed' && p.closeReason !== 'CONSOLIDATED_MERGE') closedCount++;
    }
  }

  const text = [
    `👑 **پنل مدیریت جامع ربات دلارینو (Owner / Admin)**`,
    ``,
    `👥 **کاربران ثبت‌نام‌شده:** ${users.length} نفر`,
    `🤖 **کاربران تلگرام:** ${listAllTelegramChatIds().length} چت`,
    `💼 **ولت‌های فعال:** ${wallets.length} · پوزیشن باز: ${openCount} · بسته‌شده: ${closedCount}`,
    ``,
    `📢 **کانال نتایج:** ${tg.resultsChannelId || 'تنظیم نشده'} (${tg.resultsEnabled ? '✅ فعال' : '⏸️ خاموش'})`,
    `⏰ **خلاصه ۲۴ ساعته:** ${tg.results24hDigestEnabled ? '✅ خودکار فعال' : '⏸️ خاموش'}`,
    `📰 **کانال اخبار پروژه:** ${tg.newsChannelId || 'تنظیم نشده'} (${tg.newsEnabled ? '✅ فعال' : '⏸️ خاموش'})`,
    `🛡️ **نگهبان گروه:** لینک ${tg.groupMod.antiLink ? '✅' : '❌'} · فوروارد ${tg.groupMod.antiForward ? '✅' : '❌'} · ضداسکم ${tg.groupMod.antiScam ? '✅' : '❌'} · AI ${tg.groupMod.aiAssistant ? '✅' : '❌'}`,
    `🔒 **قفل سایت:** ${settings.siteLockEnabled ? '🔴 فعال' : '🟢 باز'}`,
  ].join('\n');

  const kb: InlineKeyboardButton[][] = [
    [
      { text: '📰 ارسال خبر به کانال پروژه', callback_data: 'adm:news_menu', style: 'primary' },
      { text: '📊 ارسال گزارش ۲۴ساعته الان', callback_data: 'adm:digest_now', style: 'success' },
    ],
    [
      { text: '🧪 تست کارت نتیجه در کانال', callback_data: 'adm:test_result_card' },
      { text: '📣 ارسال همگانی به کاربران', callback_data: 'adm:broadcast_prompt' },
    ],
    [
      { text: '🛡️ تنظیمات نگهبان گروه', callback_data: 'adm:mod_menu' },
      { text: '👥 لیست کاربران و قفل ربات', callback_data: 'adm:users_menu' },
    ],
    [
      { text: '🔄 همگام‌سازی منو و Mini App', callback_data: 'adm:sync_menu' },
      { text: '💾 دریافت فایل Backup JSON', callback_data: 'adm:backup_json' },
    ],
    [
      { text: settings.siteLockEnabled ? '🔓 باز کردن قفل سایت' : '🔒 قفل اضطراری سایت', callback_data: 'adm:toggle_sitelock', style: 'danger' },
      { text: '🏠 بازگشت به منو', callback_data: 'nav:home' },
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

export async function handleAdminCallback(
  env: Env,
  client: TelegramBotClient,
  chatId: string | number,
  userId: string,
  messageId: number,
  data: string,
  callbackQueryId: string
): Promise<boolean> {
  if (!data.startsWith('adm:')) return false;
  if (!isTelegramOwner(userId, env)) {
    await client.answerCallbackQuery(callbackQueryId, '⛔ دسترسی فقط برای مالک/ادمین مجاز است.', true);
    return true;
  }

  const prefs = getOrCreateTelegramChatPrefs(userId);
  const settings = getPlatformSettings();
  const tg = settings.telegramSettings;

  if (data === 'adm:panel') {
    await client.answerCallbackQuery(callbackQueryId);
    await renderAdminPanel(env, client, chatId, messageId);
    return true;
  }

  if (data === 'adm:digest_now') {
    await client.answerCallbackQuery(callbackQueryId, '⏳ در حال ساخت و ارسال گزارش ۲۴ ساعته...');
    const res = await publish24hResultsDigest(env, { force: true, customSampleIfEmpty: true });
    await client.sendMessage(
      chatId,
      res.sent
        ? `✅ گزارش ۲۴ ساعته با موفقیت به کانال نتایج ارسال شد!\n📊 تعداد معاملات: ${res.totalTrades} · برآیند درصد: ${res.netRoiPct >= 0 ? '+' : ''}${res.netRoiPct.toFixed(2)}%`
        : `⚠️ خطا در ارسال گزارش ۲۴ ساعته: ${res.error || 'نامشخص'}`
    );
    return true;
  }

  if (data === 'adm:test_result_card') {
    await client.answerCallbackQuery(callbackQueryId, '🧪 در حال ساخت کارت تست درصدی...');
    const samplePos = {
      id: `test_${Date.now()}`,
      walletAddress: '0xdemo',
      source: 'copy_bot' as const,
      mode: 'paper' as const,
      chain: 'solana' as const,
      tokenAddress: 'So11111111111111111111111111111111111111112',
      tokenSymbol: 'BONKAI',
      tokenName: 'Bonk AI Test',
      entryPriceUsd: 0.00042,
      currentPriceUsd: 0.00056,
      highestPriceUsd: 0.00058,
      initialAmountUsd: 100,
      remainingAmountUsd: 0,
      remainingPct: 0,
      realizedPnlUsd: 33.4,
      unrealizedPnlUsd: 0,
      tpslUnit: 'percent' as const,
      slPriceUsd: 0.00037,
      slValue: 12,
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      breakevenActive: true,
      tp1PriceUsd: 0.00048,
      tp1Target: 15,
      tp1SellPct: 40,
      tp1Hit: true,
      tp2PriceUsd: 0.00055,
      tp2Target: 30,
      tp2SellPct: 40,
      tp2Hit: true,
      tp3PriceUsd: 0.00065,
      tp3Target: 55,
      tp3SellPct: 20,
      tp3Hit: false,
      safetyScore: 94,
      status: 'closed' as const,
      closeReason: 'TP2_HIT',
      openedAt: new Date(Date.now() - 48 * 60_000).toISOString(),
      closedAt: new Date().toISOString(),
      createdAt: new Date(Date.now() - 48 * 60_000).toISOString(),
      updatedAt: new Date().toISOString(),
      traderName: 'SolanaWhale #1',
    };
    const res = await publishSingleTradeResultToChannel(env, samplePos as never);
    await client.sendMessage(
      chatId,
      res.sentChannel
        ? `✅ کارت تستی درصد نتیجه در کانال نتایج منتشر شد!`
        : `⚠️ ارسال به کانال انجام نشد: ${res.error || 'شناسه کانال نتایج تنظیم نشده یا خاموش است.'}`
    );
    return true;
  }

  if (data === 'adm:news_menu') {
    await client.answerCallbackQuery(callbackQueryId);
    const kb: InlineKeyboardButton[][] = [
      [{ text: '🚀 آپدیت و نسخه جدید (Release)', callback_data: 'adm:news_cat:release', style: 'primary' }],
      [{ text: '🛠️ رفع باگ و بهبودها (Bugfix)', callback_data: 'adm:news_cat:bugfix' }],
      [{ text: '✨ معرفی قابلیت/سیستم جدید (Feature)', callback_data: 'adm:news_cat:feature', style: 'success' }],
      [{ text: '📚 آموزش و راهنمای استفاده (Guide)', callback_data: 'adm:news_cat:guide' }],
      [{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm:panel' }],
    ];
    await client.editMessageText(
      chatId,
      messageId,
      `📰 **انتشار پست در کانال اخبار پروژه**\n\nدسته خبر را انتخاب کنید تا پیام شما مستقیماً با فرمت حرفه‌ای و دکمه‌های Mini App در کانال اخبار منتشر شود:`,
      kb
    );
    return true;
  }

  if (data.startsWith('adm:news_cat:')) {
    const cat = data.split(':')[2] as NewsCategory;
    prefs.pendingStep = `admin_news:${cat}`;
    saveTelegramChatPrefs(prefs);
    await client.answerCallbackQuery(callbackQueryId);
    await client.sendMessage(
      chatId,
      `✍️ **متن خبر (${cat}) را ارسال کنید:**\n\nفرمت پیشنهادی (خط اول عنوان، خطوط بعدی توضیحات یا لیست بولت):\n\`نسخه v3.1.2 منتشر شد\`\n\`موتور اسکلپ و کانال نتایج با کارت‌های درصدی فعال گردید.\`\n\n(برای لغو \`/cancel\` بفرستید)`
    );
    return true;
  }

  if (data === 'adm:broadcast_prompt') {
    prefs.pendingStep = 'admin_broadcast';
    saveTelegramChatPrefs(prefs);
    await client.answerCallbackQuery(callbackQueryId);
    await client.sendMessage(
      chatId,
      `📣 **پیام همگانی را بنویسید:**\nاین پیام برای همه کاربران ربات (${listAllTelegramChatIds().length} چت) ارسال می‌شود. برای لغو \`/cancel\` بفرستید.`
    );
    return true;
  }

  if (data === 'adm:mod_menu') {
    await client.answerCallbackQuery(callbackQueryId);
    const m = tg.groupMod;
    const groupCount = new Set([...(tg.communityGroups || []), ...(tg.communityGroupId ? [tg.communityGroupId] : [])]).size;
    const kb: InlineKeyboardButton[][] = [
      [
        { text: `ضد فحش و توهین: ${m.antiProfanity ? '✅' : '❌'}`, callback_data: 'adm:mod_toggle:antiProfanity' },
        { text: `ضد اسپم/فلاد: ${m.antiSpam ? '✅' : '❌'}`, callback_data: 'adm:mod_toggle:antiSpam' },
      ],
      [
        { text: `ضد لینک: ${m.antiLink ? '✅' : '❌'}`, callback_data: 'adm:mod_toggle:antiLink' },
        { text: `ضد فوروارد: ${m.antiForward ? '✅' : '❌'}`, callback_data: 'adm:mod_toggle:antiForward' },
      ],
      [
        { text: `ضد اسکم: ${m.antiScam ? '✅' : '❌'}`, callback_data: 'adm:mod_toggle:antiScam' },
        { text: `خوشامدگویی: ${m.welcomeEnabled ? '✅' : '❌'}`, callback_data: 'adm:mod_toggle:welcomeEnabled' },
      ],
      [{ text: `دستیار AI گروه: ${m.aiAssistant ? '✅' : '❌'}`, callback_data: 'adm:mod_toggle:aiAssistant' }],
      [{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm:panel' }],
    ];
    await client.editMessageText(
      chatId,
      messageId,
      `🛡️ **تنظیمات نگهبان هوشمند گروه (${groupCount} گروه ثبت‌شده)**\n💡 برای ثبت سریع یک گروه جدید، ربات را ادمین گروه کنید و داخل همان گروه دستور \`/addgroup\` را بفرستید.`,
      kb
    );
    return true;
  }

  if (data.startsWith('adm:mod_toggle:')) {
    const key = data.split(':')[2] as keyof typeof tg.groupMod;
    if (key in tg.groupMod && typeof tg.groupMod[key] === 'boolean') {
      await savePlatformSettings(env, {
        telegramSettings: {
          ...tg,
          groupMod: { ...tg.groupMod, [key]: !tg.groupMod[key] },
        },
      });
    }
    await client.answerCallbackQuery(callbackQueryId, '✅ تنظیمات بروزرسانی شد');
    return handleAdminCallback(env, client, chatId, userId, messageId, 'adm:mod_menu', callbackQueryId);
  }

  if (data === 'adm:users_menu') {
    await client.answerCallbackQuery(callbackQueryId);
    const users = listAllUsers().slice(0, 12);
    const lines = users.map(
      (u, idx) =>
        `${idx + 1}. **${u.displayName || u.username || u.email || u.id}** · نقش: \`${u.role}\` · تلگرام: \`${u.telegramId || '—'}\` · ${u.isBlocked ? '🚫 مسدود' : '✅ فعال'}`
    );
    const kb: InlineKeyboardButton[][] = [
      [{ text: '🛑 توقف اضطراری کل ربات‌های کاربران', callback_data: 'adm:pause_all_bots', style: 'danger' }],
      [{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm:panel' }],
    ];
    await client.editMessageText(
      chatId,
      messageId,
      `👥 **لیست کاربران اخیر (${listAllUsers().length} نفر):**\n\n${lines.join('\n') || 'کاربری یافت نشد.'}`,
      kb
    );
    return true;
  }

  if (data === 'adm:pause_all_bots') {
    const wallets = await listAllWalletAddresses(env);
    const paused = await pauseAllBotsForWallets(env, wallets);
    await client.answerCallbackQuery(callbackQueryId, `🛑 ${paused} ربات متوقف شد`, true);
    return true;
  }

  if (data === 'adm:sync_menu') {
    const res = await syncTelegramBotCommandsAndMenu(tg.botToken, tg.webAppUrl);
    await client.answerCallbackQuery(
      callbackQueryId,
      res.ok ? '✅ منو و دکمه Mini App همگام شد' : `❌ خطا: ${res.error}`,
      true
    );
    return true;
  }

  if (data === 'adm:backup_json') {
    await client.answerCallbackQuery(callbackQueryId, '💾 در حال آماده‌سازی فایل بک‌آپ...');
    const snap = exportPlatformSnapshot();
    const json = JSON.stringify(snap, null, 2);
    await client.sendDocumentText(
      chatId,
      `dollarino-backup-${new Date().toISOString().slice(0, 10)}.json`,
      json,
      `💾 بک‌آپ کامل پلتفرم (${snap.users.length} کاربر)`
    );
    return true;
  }

  if (data === 'adm:toggle_sitelock') {
    await savePlatformSettings(env, { siteLockEnabled: !settings.siteLockEnabled });
    await client.answerCallbackQuery(callbackQueryId, '✅ وضعیت قفل سایت تغییر کرد');
    await renderAdminPanel(env, client, chatId, messageId);
    return true;
  }

  return false;
}

export async function handleAdminStepInput(
  env: Env,
  client: TelegramBotClient,
  chatId: string | number,
  userId: string,
  text: string
): Promise<boolean> {
  const prefs = getOrCreateTelegramChatPrefs(userId);
  if (!prefs.pendingStep || !prefs.pendingStep.startsWith('admin_')) return false;
  if (!isTelegramOwner(userId)) {
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);
    return false;
  }

  if (text.trim() === '/cancel') {
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);
    await client.sendMessage(chatId, '❌ عملیات ادمین لغو شد.');
    return true;
  }

  if (prefs.pendingStep.startsWith('admin_news:')) {
    const category = prefs.pendingStep.split(':')[1] as NewsCategory;
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);

    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const title = lines[0] || 'اطلاعیه جدید دلارینو';
    const rest = lines.slice(1);
    const bullets = rest.filter((l) => l.startsWith('-') || l.startsWith('•')).map((l) => l.replace(/^[-•]\s*/, ''));
    const summaryLines = rest.filter((l) => !l.startsWith('-') && !l.startsWith('•'));

    const res = await publishNewsPostToChannel(env, {
      category,
      title,
      summary: summaryLines.join('\n') || title,
      bullets,
    });
    await client.sendMessage(
      chatId,
      res.sent
        ? `✅ خبر با موفقیت در کانال اخبار پروژه منتشر شد! (Message #${res.messageId})`
        : `⚠️ خطا در انتشار خبر: ${res.error || 'شناسه کانال اخبار تنظیم نشده است.'}`
    );
    return true;
  }

  if (prefs.pendingStep === 'admin_broadcast') {
    prefs.pendingStep = null;
    saveTelegramChatPrefs(prefs);

    const targets = listAllTelegramChatIds();
    let okCount = 0;
    for (const tid of targets) {
      try {
        await client.sendMessage(tid, `📢 **اطلاعیه رسمی دلارینو:**\n\n${text}`);
        okCount++;
      } catch {
        // ignore unreachable chat
      }
    }
    await client.sendMessage(chatId, `✅ پیام همگانی به **${okCount}** از ${targets.length} کاربر ارسال شد.`);
    return true;
  }

  return false;
}
