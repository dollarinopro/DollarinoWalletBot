import type { Env } from '../env.js';
import { getPlatformSettings, isOwnerTelegramId, savePlatformSettings } from '../db/platform-store.js';
import { runCoworkerChat } from '../services/ai-coworker.js';
import { TelegramBotClient } from './client.js';

const LINK_REGEX = /(?:https?:\/\/|t\.me\/|telegram\.me\/|bit\.ly\/|tinyurl\.com\/|@[a-zA-Z0-9_]{5,})/i;
const SCAM_KEYWORDS = [
  'seed phrase',
  'private key',
  'send sol to receive',
  'send eth to claim',
  'double your crypto',
  'airdrop claim now',
  'validate your wallet',
  'rectify wallet',
  'پاس‌فریز',
  'عبارت بازیابی',
  'کلید خصوصی',
  'ارسال کن دو برابر',
  'تایید ولت',
  'دریافت ایردراپ رایگان',
];

// Normalized Persian & English profanity/insult/toxic list
const PROFANITY_TERMS = [
  // Persian severe & moderate insults / swears (normalized)
  'کیر',
  'کص',
  'کسکش',
  'کونی',
  'جنده',
  'قحبه',
  'حرومزاده',
  'حرامزاده',
  'بی‌شرف',
  'بیشرف',
  'بیناموس',
  'بی‌ناموس',
  'پدرسگ',
  'مادرجنده',
  'مادرقهوه',
  'سگ‌پدر',
  'گوزو',
  'عنتر',
  'لاشی',
  'دیوث',
  'کثافت',
  'خفه شو',
  'خفه‌شو',
  'گمشو',
  'عوضی',
  'احمق',
  'اسکل',
  'چاقال',
  'حرومی',
  'تخم سگ',
  'ننه جنده',
  'ریدم',
  'گوه',
  'گه خوردی',
  // English swears / toxic terms
  'fuck',
  'fucking',
  'motherfucker',
  'bitch',
  'asshole',
  'bastard',
  'whore',
  'slut',
  'cunt',
  'dickhead',
  'retard',
  'scammer',
  'stfu',
];

// In-memory rate-limit & warnings tracker per group+user
const floodHistory = new Map<string, number[]>();
const userWarnings = new Map<string, number>();

function normalizeForFilter(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200b\u064b-\u065f._\-*+~`'"|\\/]/g, '')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's');
}

function isScamText(text: string): boolean {
  const low = text.toLowerCase();
  return SCAM_KEYWORDS.some((kw) => low.includes(kw));
}

export function containsProfanity(text: string, customWords: string[] = []): boolean {
  const normalized = normalizeForFilter(text);
  const rawLow = text.toLowerCase();
  const terms = [...PROFANITY_TERMS, ...(customWords || []).map((w) => w.trim()).filter(Boolean)];
  for (const term of terms) {
    const tNorm = normalizeForFilter(term);
    if (!tNorm) continue;
    // English short words check word-boundary; Persian/multi-char check normalized containment
    if (/^[a-z]+$/.test(tNorm) && tNorm.length <= 5) {
      const re = new RegExp(`\\b${tNorm}\\b`, 'i');
      if (re.test(rawLow) || re.test(normalized)) return true;
    } else if (normalized.includes(tNorm) || rawLow.includes(term.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function isFlooding(chatId: string | number, userId: number): boolean {
  const key = `${chatId}:${userId}`;
  const now = Date.now();
  const list = (floodHistory.get(key) || []).filter((ts) => now - ts < 8000);
  list.push(now);
  floodHistory.set(key, list);
  return list.length > 5;
}

async function issueWarningOrMute(
  client: TelegramBotClient,
  chatId: string | number,
  from: { id: number; first_name?: string; username?: string },
  reasonFa: string,
  maxWarnings: number
): Promise<void> {
  const key = `${chatId}:${from.id}`;
  const count = (userWarnings.get(key) || 0) + 1;
  userWarnings.set(key, count);
  const display = from.first_name || (from.username ? `@${from.username}` : 'کاربر');
  const limit = Math.max(1, maxWarnings || 3);

  if (count >= limit) {
    userWarnings.set(key, 0);
    const until = Math.floor(Date.now() / 1000) + 24 * 3600;
    await client.restrictChatMember(chatId, from.id, until);
    await client
      .sendMessage(
        chatId,
        `🔇 کاربر **${display}** به دلیل تکرار تخلف (${reasonFa}) و رسیدن به سقف **${limit} اخطار**، به مدت ۲۴ ساعت محدود (Mute) شد.`
      )
      .catch(() => undefined);
  } else {
    await client
      .sendMessage(
        chatId,
        `⚠️ اخطار **${count}/${limit}** برای **${display}**: پیام به دلیل **${reasonFa}** حذف شد. در صورت تکرار دسترسی ارسال پیام محدود می‌شود.`
      )
      .catch(() => undefined);
  }
}

export async function handleGroupMessage(
  env: Env,
  client: TelegramBotClient,
  msg: Record<string, unknown>,
  botUsername: string
): Promise<boolean> {
  const chat = msg.chat as { id: number; type?: string; title?: string } | undefined;
  if (!chat || (chat.type !== 'group' && chat.type !== 'supergroup')) return false;

  const settings = getPlatformSettings();
  const tg = settings.telegramSettings;
  const mod = tg.groupMod;
  const from = msg.from as { id: number; first_name?: string; username?: string; is_bot?: boolean } | undefined;
  const msgId = msg.message_id as number;
  const text = String(msg.text || msg.caption || '').trim();
  const isOwner = Boolean(from && isOwnerTelegramId(from.id, env));

  // Owner group management commands right inside any group
  if (isOwner && text.startsWith('/addgroup')) {
    const cid = String(chat.id);
    const groups = Array.from(new Set([...(tg.communityGroups || []), cid]));
    await savePlatformSettings(env, {
      telegramSettings: {
        ...tg,
        communityGroupId: tg.communityGroupId || cid,
        communityGroups: groups,
      },
    });
    await client
      .sendMessage(
        chat.id,
        `✅ این گروه (**${chat.title || cid}**) با موفقیت به لیست گروه‌های رسمی دلارینو اضافه شد!\n🛡️ سپر ضد فحش، ضد لینک، ضد اسکم، ضد اسپم و دستیار هوش مصنوعی فعال است.`
      )
      .catch(() => undefined);
    return true;
  }

  if (isOwner && text.startsWith('/removegroup')) {
    const cid = String(chat.id);
    const groups = (tg.communityGroups || []).filter((g) => g !== cid);
    await savePlatformSettings(env, {
      telegramSettings: {
        ...tg,
        communityGroupId: tg.communityGroupId === cid ? groups[0] || '' : tg.communityGroupId,
        communityGroups: groups,
      },
    });
    await client.sendMessage(chat.id, `🗑️ این گروه از لیست گروه‌های رسمی دلارینو حذف شد.`).catch(() => undefined);
    return true;
  }

  // Welcome new members
  const newMembers = msg.new_chat_members as Array<{ id: number; first_name?: string; is_bot?: boolean }> | undefined;
  if (mod.welcomeEnabled && Array.isArray(newMembers) && newMembers.length > 0) {
    const humans = newMembers.filter((m) => !m.is_bot);
    if (humans.length > 0) {
      const names = humans.map((m) => m.first_name || 'دوست عزیز').join('، ');
      const botUser = (botUsername || tg.botUsername || '').replace(/^@/, '');
      await client
        .sendMessage(
          chat.id,
          `👋 خوش آمدی **${names}** به جامعه رسمی **دلارینو والت (Dollarino Wallet)**!\n\n🛡️ قوانین گروه:\n• ارسال لینک تبلیغاتی، فوروارد، اسپم و الفاظ رکیک ممنوع است.\n• تیم دلارینو هیچ‌گاه درخواست Seed Phrase یا Private Key نمی‌کند.\n\n🤖 برای تحلیل توکن یا فعال‌سازی ربات، وارد ربات شوید یا عبارت \`/ask\` / منشن ربات را ارسال کنید.`,
          botUser
            ? { inlineKeyboard: [[{ text: '🤖 ورود به ربات دلارینو', url: `https://t.me/${botUser}` }]] }
            : undefined
        )
        .catch(() => undefined);
    }
    return true;
  }

  if (!isOwner && !from?.is_bot && from) {
    // 1. Anti-Scam / Phishing check (immediate delete + 24h mute)
    if (mod.antiScam && text && isScamText(text)) {
      await client.deleteMessage(chat.id, msgId);
      const until = Math.floor(Date.now() / 1000) + 24 * 3600;
      await client.restrictChatMember(chat.id, from.id, until);
      await client
        .sendMessage(
          chat.id,
          `🚨 پیام مشکوک/فیشینگ حذف شد و کاربر به مدت ۲۴ ساعت محدود گردید.\n⚠️ هرگز عبارت بازیابی یا کلید خصوصی خود را با کسی به اشتراک نگذارید.`
        )
        .catch(() => undefined);
      return true;
    }

    // 2. Anti-Profanity / Anti-Swearing check (delete + warning -> mute)
    if (mod.antiProfanity && text && containsProfanity(text, mod.customBadWords || [])) {
      await client.deleteMessage(chat.id, msgId);
      await issueWarningOrMute(
        client,
        chat.id,
        from,
        'استفاده از الفاظ نامناسب / توهین',
        mod.maxWarningsBeforeMute ?? 3
      );
      return true;
    }

    // 3. Anti-Spam / Flood check
    if (mod.antiSpam && isFlooding(chat.id, from.id)) {
      await client.deleteMessage(chat.id, msgId);
      await issueWarningOrMute(
        client,
        chat.id,
        from,
        'ارسال رگباری پیام (اسپم/فلاد)',
        mod.maxWarningsBeforeMute ?? 3
      );
      return true;
    }

    // 4. Anti-Forward check
    if (mod.antiForward && (msg.forward_date || msg.forward_origin || msg.forward_from || msg.forward_from_chat)) {
      await client.deleteMessage(chat.id, msgId);
      return true;
    }

    // 5. Anti-Link check (allow dollarino / dexscreener links only)
    if (mod.antiLink && text && LINK_REGEX.test(text)) {
      const lower = text.toLowerCase();
      const allowed = lower.includes('dexscreener.com') || lower.includes('dollarino');
      if (!allowed) {
        await client.deleteMessage(chat.id, msgId);
        await issueWarningOrMute(
          client,
          chat.id,
          from,
          'ارسال لینک غیرمجاز',
          mod.maxWarningsBeforeMute ?? 3
        );
        return true;
      }
    }
  }

  // 6. AI Group Assistant (per-user isolated memory + continuous market learning!)
  if (mod.aiAssistant && text && !from?.is_bot) {
    const cleanBot = (botUsername || tg.botUsername || '').replace(/^@/, '').toLowerCase();
    const replyFrom = (msg.reply_to_message as { from?: { is_bot?: boolean; username?: string } } | undefined)?.from;
    const isReplyToBot = Boolean(replyFrom?.is_bot && (!cleanBot || (replyFrom.username || '').toLowerCase() === cleanBot));
    const isMention = Boolean(cleanBot && text.toLowerCase().includes(`@${cleanBot}`));
    const isAskCmd = text.startsWith('/ask');

    if (isReplyToBot || isMention || isAskCmd) {
      const prompt = text.replace(new RegExp(`@${cleanBot}`, 'gi'), '').replace(/^\/ask\s*/i, '').trim();
      if (!prompt) return true;
      const isolatedUserKey = from ? `tg_user_${from.id}` : `tg_group_${chat.id}`;
      const res = await runCoworkerChat(env, isolatedUserKey, {
        message: prompt,
        activeTab: 'telegram_group',
        lang: 'fa',
      }).catch(() => null);
      if (res?.assistantMessage?.content) {
        await client
          .sendMessage(chat.id, `🤖 **دستیار دلارینو:**\n\n${res.assistantMessage.content.slice(0, 3400)}`)
          .catch(() => undefined);
      }
      return true;
    }
  }

  return true;
}
