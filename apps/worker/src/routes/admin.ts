import { Hono } from 'hono';
import type { Env } from '../env.js';
import {
  deleteFeatureDoc,
  deletePromoCode,
  deleteUserById,
  ensurePlatformHydrated,
  exportPlatformSnapshot,
  getActiveSubscriptionForUser,
  getCloudflareOwnerTelegramIds,
  getGatewayOrder,
  getPlatformSettings,
  getUserById,
  grantUserSubscription,
  importPlatformSnapshot,
  listAllSubscriptions,
  listAllUsers,
  listAuditLogs,
  listFeatureDocs,
  listGatewayOrders,
  listPromoCodes,
  listSubscriptionPlans,
  pruneOldAuditLogs,
  recordAuditLog,
  resolveTelegramBotToken,
  resolveTelegramBotUsername,
  resolveTelegramWebhookSecret,
  revokeUserSubscriptions,
  sanitizeUserForClient,
  saveGatewayOrder,
  savePlatformSettings,
  updateSubscriptionPlan,
  upsertFeatureDoc,
  upsertPromoCode,
  upsertUser,
  type FeatureDocItem,
  type PlatformAdminSettings,
  type PromoCodeRecord,
  type SubscriptionPlanId,
  type UserRole,
} from '../db/platform-store.js';
import {
  deleteAiAgent,
  getStoreTelemetrySummary,
  getWalletSessionState,
  listAiAgents,
  listAllWalletAddresses,
  listCopyRules,
  listPositions,
  patchAiAgent,
  pauseAllBotsForWallets,
  setDemoWalletBalanceUsd,
  upsertAiAgent,
} from '../db/store.js';
import { DEMO_WALLET_ADDRESS_LOWER } from '../services/wallet-auth.js';
import {
  clearUserAiMemory,
  exportAiLearningSnapshot,
  getAiLearningTelemetryForUser,
} from '../services/ai-learning-engine.js';
import { AI_AGENT_ROLE_PRESETS, PROVIDER_DEFAULTS } from '../services/ai-council.js';
import { manualClosePosition } from '../services/copy-engine.js';
import {
  addGlobalBlacklistedToken,
  getGlobalShieldTelemetry,
  removeGlobalBlacklistedToken,
  scanTokenSecurity,
  setGlobalMinSafetyFloor,
} from '../services/security-shield.js';
import type { AiAgentConfig, ChainId } from '@dollarino/core';
import { randomId } from '../services/crypto-utils.js';
import { requireAdmin, resolveSessionUser } from '../services/auth-middleware.js';
import { TelegramBotClient } from '../telegram/client.js';
import {
  type NewsCategory,
  publish24hResultsDigest,
  publishNewsPostToChannel,
  publishSingleTradeResultToChannel,
  syncTelegramBotCommandsAndMenu,
} from '../telegram/publisher.js';
import { verifyGatewayOrderOnChain } from '../services/gateway-verifier.js';

function maskSecret(val: string): string {
  const s = (val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function sanitizeSettingsForAdmin(s: PlatformAdminSettings, env?: Env) {
  const cfOwnerIds = getCloudflareOwnerTelegramIds(env);
  const cfBotToken = Boolean((env?.TELEGRAM_BOT_TOKEN ?? process.env.TELEGRAM_BOT_TOKEN ?? '').trim());
  const effBotToken = resolveTelegramBotToken(env);
  const effBotUsername = resolveTelegramBotUsername(env);
  const effWebhookSecret = resolveTelegramWebhookSecret(env);
  return {
    ...s,
    telegramSettings: {
      botUsername: effBotUsername,
      ownerTelegramId: s.telegramSettings.ownerTelegramId,
      ownerTelegramIdFromEnv: cfOwnerIds.length > 0,
      ownerTelegramIdEnvMasked: cfOwnerIds.length > 0 ? cfOwnerIds.map((id) => maskSecret(id)).join(', ') : '',
      botTokenFromEnv: cfBotToken,
      webhookSecret: effWebhookSecret ? maskSecret(effWebhookSecret) : '',
      hasBotToken: Boolean(effBotToken),
      botTokenMasked: maskSecret(effBotToken),
      webAppUrl: s.telegramSettings.webAppUrl,
      pollingEnabled: s.telegramSettings.pollingEnabled,
      resultsChannelId: s.telegramSettings.resultsChannelId,
      resultsChannelInvite: s.telegramSettings.resultsChannelInvite,
      resultsEnabled: s.telegramSettings.resultsEnabled,
      results24hDigestEnabled: s.telegramSettings.results24hDigestEnabled,
      last24hDigestAt: s.telegramSettings.last24hDigestAt,
      newsChannelId: s.telegramSettings.newsChannelId,
      newsChannelInvite: s.telegramSettings.newsChannelInvite,
      newsEnabled: s.telegramSettings.newsEnabled,
      communityGroupId: s.telegramSettings.communityGroupId,
      communityGroupInvite: s.telegramSettings.communityGroupInvite,
      communityGroups: s.telegramSettings.communityGroups || [],
      groupMod: s.telegramSettings.groupMod,
    },
    googleSettings: {
      clientId: s.googleSettings.clientId,
      redirectUri: s.googleSettings.redirectUri,
      hasClientSecret: Boolean(s.googleSettings.clientSecret.trim()),
      clientSecretMasked: maskSecret(s.googleSettings.clientSecret),
    },
    emailSettings: {
      provider: s.emailSettings.provider,
      webhookUrl: s.emailSettings.webhookUrl,
      fromAddress: s.emailSettings.fromAddress,
      hasResendKey: Boolean(s.emailSettings.resendApiKey.trim()),
      resendApiKeyMasked: maskSecret(s.emailSettings.resendApiKey),
    },
    aiRpcSettings: {
      defaultAiProvider: s.aiRpcSettings.defaultAiProvider,
      defaultAiBaseUrl: s.aiRpcSettings.defaultAiBaseUrl,
      defaultAiModel: s.aiRpcSettings.defaultAiModel,
      hasHeliusKey: Boolean(s.aiRpcSettings.heliusApiKey.trim()),
      hasAlchemyKey: Boolean(s.aiRpcSettings.alchemyApiKey.trim()),
      hasGoplusKey: Boolean(s.aiRpcSettings.goplusAppKey.trim()),
      hasDefaultAiKey: Boolean(s.aiRpcSettings.defaultAiApiKey.trim()),
    },
  };
}

export function createAdminRoutes() {
  const app = new Hono<{ Bindings: Env }>();
  app.use('*', requireAdmin);

  // 1) Overview & Live Telemetry
  app.get('/overview', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const users = listAllUsers();
    const subs = listAllSubscriptions();
    const orders = listGatewayOrders();
    const settings = getPlatformSettings();
    const storeTelemetry = getStoreTelemetrySummary();

    const nowMs = Date.now();
    const activeSubs = subs.filter((s) => s.status === 'active' && Date.parse(s.expiresAt) > nowMs);
    const confirmedOrders = orders.filter((o) => o.status === 'confirmed');
    const totalRevenueUsd = confirmedOrders.reduce((sum, o) => sum + o.finalUsd, 0);

    return c.json({
      ok: true,
      metrics: {
        totalUsers: users.length,
        activeSubscribers: new Set(activeSubs.map((s) => s.userId)).size,
        blockedUsers: users.filter((u) => u.isBlocked).length,
        totpUsers: users.filter((u) => u.totpEnabled).length,
        confirmedOrdersCount: confirmedOrders.length,
        watchingOrdersCount: orders.filter((o) => o.status === 'watching_chain').length,
        totalRevenueUsd: Math.round(totalRevenueUsd * 100) / 100,
        ...storeTelemetry,
      },
      readiness: {
        d1Bound: Boolean(env.DB),
        telegramBotConfigured: Boolean(resolveTelegramBotToken(env)),
        ownerTelegramSecretSet: getCloudflareOwnerTelegramIds(env).length > 0,
        googleOauthConfigured: Boolean(settings.googleSettings.clientId.trim() && settings.googleSettings.clientSecret.trim()),
        emailOtpConfigured: settings.emailSettings.provider !== 'demo_preview',
        evmGatewayWalletSet: Boolean(settings.gatewaySettings.receiverEvm.trim()),
        solanaGatewayWalletSet: Boolean(settings.gatewaySettings.receiverSolana.trim()),
        tronGatewayWalletSet: Boolean(settings.gatewaySettings.receiverTron.trim()),
        siteLockEnabled: settings.siteLockEnabled,
        requireSubscriptionForLiveBots: settings.requireSubscriptionForLiveBots,
      },
      aiLearningGlobal: getAiLearningTelemetryForUser('admin_overview').global,
      recentAuditLogs: listAuditLogs(30),
    });
  });

  // 2) Users & Bot Control
  app.get('/users', async (c) => {
    await ensurePlatformHydrated(c.env ?? {});
    const users = listAllUsers().map((u) => sanitizeUserForClient(u));
    return c.json({ ok: true, users });
  });

  app.patch('/users/:id', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const target = getUserById(c.req.param('id'));
    if (!target) return c.json({ ok: false, error: 'کاربر یافت نشد.' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      isBlocked?: boolean;
      role?: UserRole;
      displayName?: string;
    };
    if (target.role === 'owner' && body.isBlocked) {
      return c.json({ ok: false, error: 'امکان مسدود کردن مالک اصلی وجود ندارد.' }, 400);
    }
    if (typeof body.isBlocked === 'boolean') target.isBlocked = body.isBlocked;
    if (body.role && actor?.role === 'owner' && target.role !== 'owner') {
      target.role = body.role === 'admin' ? 'admin' : 'user';
    }
    if (body.displayName?.trim()) target.displayName = body.displayName.trim();
    await upsertUser(env, target);
    await recordAuditLog(env, {
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.username || actor?.email || 'admin',
      action: 'ADMIN_USER_UPDATED',
      targetId: target.id,
      detailJson: JSON.stringify(body),
    });
    return c.json({ ok: true, user: sanitizeUserForClient(target) });
  });

  app.post('/users/:id/grant-subscription', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const target = getUserById(c.req.param('id'));
    if (!target) return c.json({ ok: false, error: 'کاربر یافت نشد.' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      planId?: SubscriptionPlanId;
      customDays?: number;
      note?: string;
    };
    const sub = await grantUserSubscription(env, {
      userId: target.id,
      planId: body.planId || '1m',
      customDays: body.customDays,
      source: 'admin_grant',
      grantedBy: actor?.id ?? 'admin',
      note: body.note || 'Granted by Admin Panel',
    });
    await recordAuditLog(env, {
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.username || actor?.email || 'admin',
      action: 'ADMIN_GRANT_SUBSCRIPTION',
      targetId: target.id,
      detailJson: JSON.stringify({ planId: sub.planId, expiresAt: sub.expiresAt }),
    });
    return c.json({ ok: true, subscription: sub, user: sanitizeUserForClient(target) });
  });

  app.post('/users/:id/revoke-subscription', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const target = getUserById(c.req.param('id'));
    if (!target) return c.json({ ok: false, error: 'کاربر یافت نشد.' }, 404);
    const count = await revokeUserSubscriptions(env, target.id);
    await recordAuditLog(env, {
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.username || actor?.email || 'admin',
      action: 'ADMIN_REVOKE_SUBSCRIPTION',
      targetId: target.id,
      detailJson: JSON.stringify({ revokedCount: count }),
    });
    return c.json({ ok: true, revokedCount: count, user: sanitizeUserForClient(target) });
  });

  app.post('/users/:id/pause-bots', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const target = getUserById(c.req.param('id'));
    if (!target) return c.json({ ok: false, error: 'کاربر یافت نشد.' }, 404);
    const wallets = [
      target.primaryWallet,
      target.linkedEvmWallet,
      target.linkedSolanaWallet,
      target.linkedTronWallet,
    ].filter((w): w is string => Boolean(w));
    const paused = await pauseAllBotsForWallets(env, wallets);
    await recordAuditLog(env, {
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.username || actor?.email || 'admin',
      action: 'ADMIN_PAUSE_USER_BOTS',
      targetId: target.id,
      detailJson: JSON.stringify({ paused }),
    });
    return c.json({ ok: true, paused });
  });

  app.post('/users/:id/telegram-dm', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const target = getUserById(c.req.param('id'));
    if (!target) return c.json({ ok: false, error: 'کاربر یافت نشد.' }, 404);
    if (!target.telegramId) return c.json({ ok: false, error: 'این کاربر به تلگرام متصل نیست.' }, 400);
    const token = resolveTelegramBotToken(env);
    if (!token) return c.json({ ok: false, error: 'توکن ربات تلگرام تنظیم نشده است.' }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { message?: string };
    const text = (body.message || '').trim();
    if (!text) return c.json({ ok: false, error: 'متن پیام الزامی است.' }, 400);
    try {
      const client = new TelegramBotClient(token);
      await client.sendMessage(target.telegramId, `👑 **پیام مستقیم از مدیریت دلارینو:**\n\n${text}`);
      await recordAuditLog(env, {
        actorUserId: actor?.id ?? null,
        actorLabel: actor?.username || actor?.email || 'admin',
        action: 'ADMIN_SEND_TELEGRAM_DM',
        targetId: target.id,
        detailJson: JSON.stringify({ telegramId: target.telegramId }),
      });
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در ارسال پیام تلگرام' }, 502);
    }
  });

  app.delete('/users/:id', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const target = getUserById(c.req.param('id'));
    if (!target) return c.json({ ok: false, error: 'کاربر یافت نشد.' }, 404);
    if (target.role === 'owner') {
      return c.json({ ok: false, error: 'حساب مالک اصلی قابل حذف نیست.' }, 400);
    }
    await deleteUserById(env, target.id);
    await recordAuditLog(env, {
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.username || actor?.email || 'admin',
      action: 'ADMIN_DELETE_USER',
      targetId: target.id,
      detailJson: JSON.stringify({ email: target.email, username: target.username }),
    });
    return c.json({ ok: true });
  });

  // 3) Settings (Auth, Telegram, Google, Email OTP, Gateway Wallets/Assets, AI/RPC, Site Lock)
  app.get('/settings', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const plans = listSubscriptionPlans();
    return c.json({ ok: true, settings: sanitizeSettingsForAdmin(settings, env), plans });
  });

  app.patch('/settings', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const actor = await resolveSessionUser(c);
    const cur = getPlatformSettings();
    const body = (await c.req.json().catch(() => ({}))) as Partial<PlatformAdminSettings>;

    // Preserve secrets if client sent empty string on masked secret inputs
    const nextTelegram = body.telegramSettings
      ? {
          ...cur.telegramSettings,
          ...body.telegramSettings,
          botToken:
            body.telegramSettings.botToken && !body.telegramSettings.botToken.includes('••••')
              ? body.telegramSettings.botToken.trim()
              : cur.telegramSettings.botToken,
          webhookSecret:
            body.telegramSettings.webhookSecret && !body.telegramSettings.webhookSecret.includes('••••')
              ? body.telegramSettings.webhookSecret.trim()
              : cur.telegramSettings.webhookSecret,
        }
      : cur.telegramSettings;

    const nextGoogle = body.googleSettings
      ? {
          ...cur.googleSettings,
          ...body.googleSettings,
          clientSecret:
            body.googleSettings.clientSecret && !body.googleSettings.clientSecret.includes('••••')
              ? body.googleSettings.clientSecret.trim()
              : cur.googleSettings.clientSecret,
        }
      : cur.googleSettings;

    const nextEmail = body.emailSettings
      ? {
          ...cur.emailSettings,
          ...body.emailSettings,
          resendApiKey:
            body.emailSettings.resendApiKey && !body.emailSettings.resendApiKey.includes('••••')
              ? body.emailSettings.resendApiKey.trim()
              : cur.emailSettings.resendApiKey,
        }
      : cur.emailSettings;

    const nextAiRpc = body.aiRpcSettings
      ? {
          ...cur.aiRpcSettings,
          ...body.aiRpcSettings,
          heliusApiKey:
            body.aiRpcSettings.heliusApiKey && !body.aiRpcSettings.heliusApiKey.includes('••••')
              ? body.aiRpcSettings.heliusApiKey.trim()
              : cur.aiRpcSettings.heliusApiKey,
          alchemyApiKey:
            body.aiRpcSettings.alchemyApiKey && !body.aiRpcSettings.alchemyApiKey.includes('••••')
              ? body.aiRpcSettings.alchemyApiKey.trim()
              : cur.aiRpcSettings.alchemyApiKey,
          goplusAppKey:
            body.aiRpcSettings.goplusAppKey && !body.aiRpcSettings.goplusAppKey.includes('••••')
              ? body.aiRpcSettings.goplusAppKey.trim()
              : cur.aiRpcSettings.goplusAppKey,
          defaultAiApiKey:
            body.aiRpcSettings.defaultAiApiKey && !body.aiRpcSettings.defaultAiApiKey.includes('••••')
              ? body.aiRpcSettings.defaultAiApiKey.trim()
              : cur.aiRpcSettings.defaultAiApiKey,
        }
      : cur.aiRpcSettings;

    const saved = await savePlatformSettings(env, {
      ...body,
      telegramSettings: nextTelegram,
      googleSettings: nextGoogle,
      emailSettings: nextEmail,
      aiRpcSettings: nextAiRpc,
    });

    await recordAuditLog(env, {
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.username || actor?.email || 'admin',
      action: 'ADMIN_SETTINGS_UPDATED',
      targetId: 'platform_config',
      detailJson: JSON.stringify({ keys: Object.keys(body) }),
    });

    return c.json({ ok: true, settings: sanitizeSettingsForAdmin(saved, env) });
  });

  // 4) Plans, Promo Codes & Gateway Orders
  app.patch('/plans/:id', async (c) => {
    const env = c.env ?? {};
    const id = c.req.param('id') as SubscriptionPlanId;
    const body = (await c.req.json().catch(() => ({}))) as {
      priceUsd?: number;
      durationDays?: number;
      nameFa?: string;
      nameEn?: string;
      badgeFa?: string;
      badgeEn?: string;
      isActive?: boolean;
    };
    const updated = await updateSubscriptionPlan(env, id, body);
    if (!updated) return c.json({ ok: false, error: 'پلن یافت نشد.' }, 404);
    return c.json({ ok: true, plan: updated });
  });

  app.get('/promos', (c) => {
    return c.json({ ok: true, promos: listPromoCodes() });
  });

  app.post('/promos', async (c) => {
    const env = c.env ?? {};
    const body = (await c.req.json().catch(() => ({}))) as Partial<PromoCodeRecord>;
    const code = (body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code || code.length < 3) {
      return c.json({ ok: false, error: 'کد تخفیف حداقل باید ۳ کاراکتر انگلیسی باشد.' }, 400);
    }
    const promo = await upsertPromoCode(env, {
      code,
      discountPct: Math.max(0, Math.min(100, Math.round(Number(body.discountPct ?? 20)))),
      grantPlanId: body.grantPlanId || null,
      maxUses: Math.max(1, Math.round(Number(body.maxUses ?? 100))),
      usedCount: Number(body.usedCount ?? 0),
      isActive: body.isActive !== false,
      expiresAt: body.expiresAt || null,
      createdAt: new Date().toISOString(),
    });
    return c.json({ ok: true, promo });
  });

  app.delete('/promos/:code', async (c) => {
    const ok = await deletePromoCode(c.env ?? {}, c.req.param('code'));
    return c.json({ ok });
  });

  app.get('/gateway/orders', (c) => {
    const orders = listGatewayOrders().map((o) => {
      const u = getUserById(o.userId);
      return {
        ...o,
        userLabel: u?.email || u?.username || u?.telegramUsername || o.userId,
      };
    });
    return c.json({ ok: true, orders });
  });

  app.post('/gateway/orders/:id/recheck', async (c) => {
    const env = c.env ?? {};
    const order = getGatewayOrder(c.req.param('id'));
    if (!order) return c.json({ ok: false, error: 'سفارش یافت نشد.' }, 404);
    if (order.status === 'confirmed') return c.json({ ok: true, confirmed: true, order });
    const settings = getPlatformSettings();
    const res = await verifyGatewayOrderOnChain(order, settings.gatewaySettings.tolerancePct);
    if (res.confirmed) {
      const nowIso = new Date().toISOString();
      order.status = 'confirmed';
      order.detectedTxHash = res.txHash || null;
      order.detectedAmountRaw = res.amountRaw || order.expectedAmountRaw;
      order.detectedAt = nowIso;
      order.confirmedAt = nowIso;
      await saveGatewayOrder(env, order);
      await grantUserSubscription(env, {
        userId: order.userId,
        planId: order.planId,
        source: 'gateway',
        paymentIntentId: order.id,
        note: 'Admin recheck confirmed on-chain',
      });
    }
    return c.json({ ok: true, confirmed: res.confirmed, order, reason: res.reason });
  });

  app.post('/gateway/orders/:id/confirm', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const order = getGatewayOrder(c.req.param('id'));
    if (!order) return c.json({ ok: false, error: 'سفارش یافت نشد.' }, 404);
    if (order.status !== 'confirmed') {
      const nowIso = new Date().toISOString();
      order.status = 'confirmed';
      order.confirmedAt = nowIso;
      await saveGatewayOrder(env, order);
      await grantUserSubscription(env, {
        userId: order.userId,
        planId: order.planId,
        source: 'admin_grant',
        paymentIntentId: order.id,
        grantedBy: actor?.id ?? 'admin',
        note: 'Manually verified by Admin',
      });
      await recordAuditLog(env, {
        actorUserId: actor?.id ?? null,
        actorLabel: actor?.username || actor?.email || 'admin',
        action: 'ADMIN_FORCE_CONFIRM_ORDER',
        targetId: order.id,
        detailJson: JSON.stringify({ userId: order.userId, planId: order.planId }),
      });
    }
    return c.json({ ok: true, order });
  });

  // 5) Telegram Bot Test, Webhook Setup & Broadcast
  app.post('/telegram/test', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const body = (await c.req.json().catch(() => ({}))) as { botToken?: string; webAppUrl?: string };
    const inlineToken =
      body.botToken && !body.botToken.includes('••••') && body.botToken.includes(':')
        ? body.botToken.trim()
        : '';
    const token = inlineToken || resolveTelegramBotToken(env);
    if (!token) {
      return c.json(
        {
          ok: false,
          error:
            'توکن ربات تلگرام ذخیره نشده است. لطفاً توکن BotFather را در کادر بالا وارد کنید و دکمه «ذخیره» یا «تست» را بزنید.',
        },
        400
      );
    }
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
        signal: AbortSignal.timeout(6000),
      });
      const json = (await res.json()) as {
        ok: boolean;
        result?: { username?: string; first_name?: string; id?: number };
        description?: string;
      };
      if (!json.ok || !json.result) {
        return c.json({ ok: false, error: json.description || 'توکن ربات تلگرام نامعتبر است.' }, 400);
      }
      if (inlineToken || (json.result.username && !settings.telegramSettings.botUsername)) {
        await savePlatformSettings(env, {
          telegramSettings: {
            ...settings.telegramSettings,
            botToken: inlineToken || settings.telegramSettings.botToken,
            botUsername: json.result.username || settings.telegramSettings.botUsername,
            webAppUrl: body.webAppUrl?.trim() || settings.telegramSettings.webAppUrl,
          },
        });
      }
      const syncRes = await syncTelegramBotCommandsAndMenu(
        token,
        body.webAppUrl?.trim() || settings.telegramSettings.webAppUrl
      );
      return c.json({ ok: true, bot: json.result, menuSynced: syncRes.ok, savedToken: Boolean(inlineToken) });
    } catch {
      return c.json({ ok: false, error: 'عدم دسترسی به سرور تلگرام.' }, 502);
    }
  });

  app.post('/telegram/sync-menu', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const token = resolveTelegramBotToken(env);
    if (!token) {
      return c.json({ ok: false, error: 'توکن ربات تلگرام ذخیره نشده است.' }, 400);
    }
    const settings = getPlatformSettings();
    const res = await syncTelegramBotCommandsAndMenu(token, settings.telegramSettings.webAppUrl);
    return c.json({ ok: res.ok, synced: res.ok, error: res.error });
  });

  app.post('/telegram/set-webhook', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const body = (await c.req.json().catch(() => ({}))) as { webhookUrl?: string; botToken?: string; webAppUrl?: string };
    const inlineToken =
      body.botToken && !body.botToken.includes('••••') && body.botToken.includes(':')
        ? body.botToken.trim()
        : '';
    const token = inlineToken || resolveTelegramBotToken(env);
    if (!token) {
      return c.json(
        {
          ok: false,
          error:
            'توکن ربات تلگرام تنظیم نشده است. توکن را از @BotFather گرفته، در کادر وارد کنید و دوباره بزنید.',
        },
        400
      );
    }
    if (inlineToken) {
      await savePlatformSettings(env, {
        telegramSettings: {
          ...settings.telegramSettings,
          botToken: inlineToken,
          webAppUrl: body.webAppUrl?.trim() || settings.telegramSettings.webAppUrl,
        },
      });
    }
    const targetUrl = (body.webhookUrl || `${new URL(c.req.url).origin}/api/telegram/webhook`).trim();
    try {
      const client = new TelegramBotClient(token);
      const ok = await client.setWebhook(targetUrl, resolveTelegramWebhookSecret(env) || undefined);
      await syncTelegramBotCommandsAndMenu(token, body.webAppUrl?.trim() || settings.telegramSettings.webAppUrl);
      return c.json({ ok, webhookUrl: targetUrl });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در ثبت Webhook تلگرام.' }, 502);
    }
  });

  app.post('/telegram/delete-webhook', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const token = resolveTelegramBotToken(env);
    if (!token) return c.json({ ok: false, error: 'توکن ربات تلگرام تنظیم نشده است.' }, 400);
    try {
      const client = new TelegramBotClient(token);
      const ok = await client.deleteWebhook(false);
      await savePlatformSettings(env, {
        telegramSettings: { ...settings.telegramSettings, pollingEnabled: true },
      });
      return c.json({ ok, pollingEnabled: true });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در حذف Webhook.' }, 502);
    }
  });

  app.post('/telegram/test-result', async (c) => {
    await ensurePlatformHydrated(c.env ?? {});
    const env = c.env ?? {};
    const body = (await c.req.json().catch(() => ({}))) as {
      tokenSymbol?: string;
      chain?: string;
      roiPct?: number;
    };
    const roi = typeof body.roiPct === 'number' && Number.isFinite(body.roiPct) ? body.roiPct : 34.8;
    const entry = 0.00042;
    const exit = Number((entry * (1 + roi / 100)).toFixed(6));
    const samplePos = {
      id: `adm_test_${Date.now()}`,
      walletAddress: '0xdemo',
      source: 'copy_bot' as const,
      mode: 'paper' as const,
      chain: (body.chain || 'solana') as 'solana',
      tokenAddress: 'So11111111111111111111111111111111111111112',
      tokenSymbol: (body.tokenSymbol || 'DOLLARINO').toUpperCase(),
      tokenName: 'Dollarino Test Result',
      entryPriceUsd: entry,
      currentPriceUsd: exit,
      highestPriceUsd: Math.max(entry, exit),
      initialAmountUsd: 100,
      remainingAmountUsd: 0,
      remainingPct: 0,
      realizedPnlUsd: roi,
      unrealizedPnlUsd: 0,
      tpslUnit: 'percent' as const,
      slPriceUsd: entry * 0.85,
      slValue: 15,
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      breakevenActive: true,
      tp1PriceUsd: entry * 1.15,
      tp1Target: 15,
      tp1SellPct: 40,
      tp1Hit: roi >= 15,
      tp2PriceUsd: entry * 1.3,
      tp2Target: 30,
      tp2SellPct: 40,
      tp2Hit: roi >= 30,
      tp3PriceUsd: entry * 1.6,
      tp3Target: 60,
      tp3SellPct: 20,
      tp3Hit: roi >= 60,
      safetyScore: 96,
      status: 'closed' as const,
      closeReason: roi >= 0 ? 'TP2_HIT' : 'STOP_LOSS',
      openedAt: new Date(Date.now() - 36 * 60_000).toISOString(),
      closedAt: new Date().toISOString(),
      createdAt: new Date(Date.now() - 36 * 60_000).toISOString(),
      updatedAt: new Date().toISOString(),
      traderName: 'Dollarino Alpha Whale',
    };
    const res = await publishSingleTradeResultToChannel(env, samplePos as never);
    return c.json({ ok: res.sentChannel, ...res });
  });

  app.post('/telegram/digest-24h', async (c) => {
    await ensurePlatformHydrated(c.env ?? {});
    const res = await publish24hResultsDigest(c.env ?? {}, { force: true, customSampleIfEmpty: true });
    return c.json({ ok: res.sent, ...res });
  });

  app.post('/telegram/publish-news', async (c) => {
    await ensurePlatformHydrated(c.env ?? {});
    const body = (await c.req.json().catch(() => ({}))) as {
      category?: NewsCategory;
      version?: string;
      title?: string;
      summary?: string;
      bullets?: string[];
      linkUrl?: string;
    };
    if (!body.title?.trim() || !body.summary?.trim()) {
      return c.json({ ok: false, error: 'عنوان و متن خبر الزامی است.' }, 400);
    }
    const res = await publishNewsPostToChannel(c.env ?? {}, {
      category: body.category || 'release',
      version: body.version?.trim(),
      title: body.title.trim(),
      summary: body.summary.trim(),
      bullets: Array.isArray(body.bullets) ? body.bullets.filter((x) => x.trim()) : undefined,
      linkUrl: body.linkUrl?.trim(),
    });
    return c.json({ ok: res.sent, ...res });
  });

  app.post('/telegram/broadcast', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const token = resolveTelegramBotToken(env);
    if (!token) return c.json({ ok: false, error: 'توکن ربات تلگرام تنظیم نشده است.' }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { message?: string };
    const text = (body.message || '').trim();
    if (!text) return c.json({ ok: false, error: 'متن پیام الزامی است.' }, 400);
    const tgUsers = listAllUsers().filter((u) => u.telegramId && !u.isBlocked);
    let sent = 0;
    let failed = 0;
    for (const u of tgUsers.slice(0, 100)) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: u.telegramId, text }),
          signal: AbortSignal.timeout(3500),
        });
        if (res.ok) sent++;
        else failed++;
      } catch {
        failed++;
      }
    }
    return c.json({ ok: true, sent, failed, totalTargets: tgUsers.length });
  });

  // 6) Living Feature Docs CRUD
  app.get('/docs', (c) => {
    return c.json({ ok: true, docs: listFeatureDocs(false) });
  });

  app.post('/docs', async (c) => {
    const env = c.env ?? {};
    const body = (await c.req.json().catch(() => ({}))) as Partial<FeatureDocItem>;
    if (!body.titleFa?.trim() && !body.titleEn?.trim()) {
      return c.json({ ok: false, error: 'عنوان ویژگی الزامی است.' }, 400);
    }
    const id = body.id?.trim() || randomId('doc_');
    const doc = await upsertFeatureDoc(env, {
      id,
      slug: (body.slug || body.titleEn || id).toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
      category: body.category || 'wallet',
      version: body.version?.trim() || 'v3.1.0',
      titleFa: (body.titleFa || body.titleEn || '').trim(),
      titleEn: (body.titleEn || body.titleFa || '').trim(),
      summaryFa: (body.summaryFa || '').trim(),
      summaryEn: (body.summaryEn || '').trim(),
      detailsFa: (body.detailsFa || body.summaryFa || '').trim(),
      detailsEn: (body.detailsEn || body.summaryEn || '').trim(),
      badge: body.badge?.trim() || undefined,
      icon: body.icon || 'sparkles',
      sortOrder: Number(body.sortOrder ?? 10),
      isPublished: body.isPublished !== false,
      updatedAt: new Date().toISOString(),
    });
    return c.json({ ok: true, doc });
  });

  app.delete('/docs/:id', async (c) => {
    const ok = await deleteFeatureDoc(c.env ?? {}, c.req.param('id'));
    return c.json({ ok });
  });

  // 7) Backup, Restore & Audit Logs
  app.get('/backup', (c) => {
    return c.json({
      ok: true,
      exportedAt: new Date().toISOString(),
      platformState: exportPlatformSnapshot(),
    });
  });

  app.post('/restore', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { platformState?: any };
    if (!body.platformState) return c.json({ ok: false, error: 'فایل بکاپ معتبر نیست.' }, 400);
    importPlatformSnapshot(body.platformState);
    return c.json({ ok: true });
  });

  app.post('/audit/prune', async (c) => {
    const removed = await pruneOldAuditLogs(c.env ?? {}, 30);
    return c.json({ ok: true, removed });
  });

  // 8) User Deep Inspector, Demo Balance Adjustment & Isolated AI Memory Reset
  app.get('/users/:id/details', async (c) => {
    const env = c.env ?? {};
    const user = getUserById(c.req.param('id'));
    if (!user) return c.json({ ok: false, error: 'کاربر یافت نشد.' }, 404);

    const primaryWallet =
      user.primaryWallet ||
      user.linkedEvmWallet ||
      user.linkedSolanaWallet ||
      user.linkedTronWallet ||
      (user.telegramId ? `tg_${user.telegramId}` : `usr_${user.id}`);

    const walletAddresses = Array.from(
      new Set([
        user.primaryWallet,
        user.linkedEvmWallet,
        user.linkedSolanaWallet,
        user.linkedTronWallet,
        user.telegramId ? `tg_${user.telegramId}` : null,
        primaryWallet,
      ])
    ).filter((x): x is string => Boolean(x));

    const wallets: Array<{
      walletAddress: string;
      executionMode: string;
      killSwitchEngaged: boolean;
      mainWalletBalanceUsd: number;
      copyVaultBalanceUsd: number;
      radarVaultBalanceUsd: number;
      activeRulesCount: number;
      totalRulesCount: number;
      openPositionsCount: number;
      closedPositionsCount: number;
      unrealizedPnlUsd: number;
    }> = [];

    for (const w of walletAddresses) {
      try {
        const [sessionState, rules, openPos, closedPos] = await Promise.all([
          getWalletSessionState(env, w),
          listCopyRules(env, w),
          listPositions(env, w, 'open'),
          listPositions(env, w, 'closed'),
        ]);
        wallets.push({
          walletAddress: w,
          executionMode: sessionState.executionMode,
          killSwitchEngaged: Boolean(sessionState.killSwitchEngaged),
          mainWalletBalanceUsd: Number(sessionState.mainWalletBalanceUsd || 0),
          copyVaultBalanceUsd: Number(sessionState.copyVaultBalanceUsd || 0),
          radarVaultBalanceUsd: Number(sessionState.radarVaultBalanceUsd || 0),
          activeRulesCount: rules.filter((r) => r.status === 'active').length,
          totalRulesCount: rules.length,
          openPositionsCount: openPos.length,
          closedPositionsCount: closedPos.length,
          unrealizedPnlUsd: Number(
            openPos.reduce((acc, p) => acc + Number(p.unrealizedPnlUsd || 0), 0).toFixed(2)
          ),
        });
      } catch {
        // skip unreadable wallet
      }
    }

    const aiMemory = getAiLearningTelemetryForUser(primaryWallet);

    return c.json({
      ok: true,
      user: sanitizeUserForClient(user),
      primaryWallet,
      wallets,
      aiMemory,
    });
  });

  app.post('/users/:id/demo-balance', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const user = getUserById(c.req.param('id'));
    if (!user) return c.json({ ok: false, error: 'کاربر یافت نشد.' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      walletAddress?: string;
      mainWalletBalanceUsd?: number;
      copyVaultBalanceUsd?: number;
      radarVaultBalanceUsd?: number;
    };
    const targetWallet =
      body.walletAddress?.trim() ||
      user.primaryWallet ||
      user.linkedEvmWallet ||
      user.linkedSolanaWallet ||
      user.linkedTronWallet ||
      (user.telegramId ? `tg_${user.telegramId}` : `usr_${user.id}`);

    const updated = await setDemoWalletBalanceUsd(env, targetWallet, {
      mainWalletBalanceUsd:
        body.mainWalletBalanceUsd !== undefined ? Number(body.mainWalletBalanceUsd) : undefined,
      copyVaultBalanceUsd:
        body.copyVaultBalanceUsd !== undefined ? Number(body.copyVaultBalanceUsd) : undefined,
      radarVaultBalanceUsd:
        body.radarVaultBalanceUsd !== undefined ? Number(body.radarVaultBalanceUsd) : undefined,
    });

    await recordAuditLog(env, {
      actorUserId: actor?.id || null,
      actorLabel: actor?.displayName || 'Admin',
      action: 'user_demo_balance_adjusted',
      targetId: user.id,
      detailJson: JSON.stringify({ wallet: targetWallet, main: updated.mainWalletBalanceUsd }),
    });

    return c.json({ ok: true, walletAddress: targetWallet, session: updated });
  });

  app.post('/users/:id/clear-ai-memory', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const user = getUserById(c.req.param('id'));
    if (!user) return c.json({ ok: false, error: 'کاربر یافت نشد.' }, 404);
    const targetWallet =
      user.primaryWallet ||
      user.linkedEvmWallet ||
      user.linkedSolanaWallet ||
      user.linkedTronWallet ||
      (user.telegramId ? `tg_${user.telegramId}` : `usr_${user.id}`);
    const cleared = clearUserAiMemory(targetWallet);
    await recordAuditLog(env, {
      actorUserId: actor?.id || null,
      actorLabel: actor?.displayName || 'Admin',
      action: 'user_ai_memory_cleared',
      targetId: user.id,
      detailJson: JSON.stringify({ wallet: targetWallet }),
    });
    return c.json({ ok: true, cleared });
  });

  // 9) Live Platform Bots, Positions, Global Kill Switch & AI Learning Monitor
  app.get('/monitor', async (c) => {
    const env = c.env ?? {};
    const wallets = await listAllWalletAddresses(env);
    const openPositions: Array<{
      id: string;
      walletAddress: string;
      tokenSymbol: string;
      tokenName: string;
      chain: string;
      mode: string;
      source: string;
      traderName: string;
      initialAmountUsd: number;
      entryPriceUsd: number;
      currentPriceUsd: number;
      unrealizedPnlUsd: number;
      unrealizedPnlPct: number;
      openedAt: string;
    }> = [];
    const activeRules: Array<{
      id: string;
      walletAddress: string;
      traderName: string;
      chain: string;
      mode: string;
      allocatedBudgetUsd: number;
      status: string;
    }> = [];

    for (const w of wallets.slice(0, 120)) {
      try {
        const [sessionState, rules, openPos] = await Promise.all([
          getWalletSessionState(env, w),
          listCopyRules(env, w),
          listPositions(env, w, 'open'),
        ]);
        for (const r of rules) {
          if (r.status === 'active') {
            activeRules.push({
              id: r.id,
              walletAddress: w,
              traderName: r.traderName || r.traderId,
              chain: String(r.chain || 'all'),
              mode: sessionState.executionMode,
              allocatedBudgetUsd: Number(r.allocatedBudgetUsd || 0),
              status: r.status,
            });
          }
        }
        for (const p of openPos) {
          const initUsd = Number(p.initialAmountUsd || 0);
          const uPnlUsd = Number(p.unrealizedPnlUsd || 0);
          const uPnlPct = initUsd > 0 ? (uPnlUsd / initUsd) * 100 : 0;
          openPositions.push({
            id: p.id,
            walletAddress: w,
            tokenSymbol: p.tokenSymbol,
            tokenName: p.tokenName,
            chain: String(p.chain),
            mode: p.mode,
            source: p.source,
            traderName: p.traderName || p.traderId || 'Bot',
            initialAmountUsd: initUsd,
            entryPriceUsd: Number(p.entryPriceUsd || 0),
            currentPriceUsd: Number(p.currentPriceUsd || 0),
            unrealizedPnlUsd: uPnlUsd,
            unrealizedPnlPct: Number(uPnlPct.toFixed(2)),
            openedAt: p.openedAt,
          });
        }
      } catch {
        // skip
      }
    }

    const aiSnapshot = exportAiLearningSnapshot();
    const aiTelemetry = getAiLearningTelemetryForUser(DEMO_WALLET_ADDRESS_LOWER);

    return c.json({
      ok: true,
      walletsScanned: wallets.length,
      activeRules,
      openPositions,
      aiGlobal: {
        ...aiTelemetry.global,
        iqScore: aiTelemetry.global.intelligenceScore,
        chainCalibration: aiSnapshot.globalMemory.chainCalibration || {},
        recentLessons: (aiSnapshot.globalMemory.marketLessons || []).slice(0, 15),
        tokensTracked: Object.keys(aiSnapshot.globalMemory.tokenMemory || {}).length,
      },
    });
  });

  app.post('/monitor/positions/:wallet/:id/close', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const wallet = decodeURIComponent(c.req.param('wallet'));
    const posId = c.req.param('id');
    try {
      const closed = await manualClosePosition(env, wallet, posId, 100);
      await recordAuditLog(env, {
        actorUserId: actor?.id || null,
        actorLabel: actor?.displayName || 'Admin',
        action: 'admin_force_close_position',
        targetId: posId,
        detailJson: JSON.stringify({ wallet, symbol: closed.tokenSymbol, pnl: Number(closed.realizedPnlUsd || 0).toFixed(2) }),
      });
      return c.json({ ok: true, position: closed });
    } catch (err: any) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Failed to close position' }, 400);
    }
  });

  app.post('/monitor/global-kill-switch', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const wallets = await listAllWalletAddresses(env);
    const pausedRules = await pauseAllBotsForWallets(env, wallets);
    await recordAuditLog(env, {
      actorUserId: actor?.id || null,
      actorLabel: actor?.displayName || 'Admin',
      action: 'global_kill_switch_triggered',
      targetId: null,
      detailJson: JSON.stringify({ wallets: wallets.length, pausedRules }),
    });
    return c.json({ ok: true, walletsCount: wallets.length, pausedRules });
  });

  // 10) Central Multi-AI Council Models Manager (Admin/Owner Only)
  app.get('/ai/models', (c) => {
    const agents = listAiAgents(DEMO_WALLET_ADDRESS_LOWER, false);
    return c.json({
      ok: true,
      agents,
      rolePresets: AI_AGENT_ROLE_PRESETS,
      providers: PROVIDER_DEFAULTS,
    });
  });

  app.post('/ai/models', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const body = (await c.req.json().catch(() => ({}))) as Partial<AiAgentConfig>;
    if (!body.name?.trim() || !body.provider || !body.model?.trim()) {
      return c.json({ ok: false, error: 'نام مدل، ارائه‌دهنده و شناسه مدل الزامی است.' }, 400);
    }
    const preset = AI_AGENT_ROLE_PRESETS.find((p) => p.role === body.role) || AI_AGENT_ROLE_PRESETS[AI_AGENT_ROLE_PRESETS.length - 1]!;
    const saved = upsertAiAgent(DEMO_WALLET_ADDRESS_LOWER, {
      id: body.id,
      name: body.name.trim(),
      provider: body.provider,
      model: body.model.trim(),
      baseUrl: body.baseUrl?.trim() || undefined,
      apiKey: body.apiKey?.trim() || undefined,
      role: body.role || preset.role,
      roleTitleFa: body.roleTitleFa?.trim() || preset.roleTitleFa,
      roleTitleEn: body.roleTitleEn?.trim() || preset.roleTitleEn,
      strategyPrompt: body.strategyPrompt?.trim() || preset.defaultPromptFa,
      scopes: Array.isArray(body.scopes) && body.scopes.length ? body.scopes : ['copy_trade', 'dex_radar', 'compound', 'anti_scam', 'portfolio', 'chat'],
      weight: body.weight ?? 50,
      temperature: body.temperature ?? 0.35,
      enabled: body.enabled !== false,
    });
    await recordAuditLog(env, {
      actorUserId: actor?.id || null,
      actorLabel: actor?.displayName || 'Admin',
      action: 'admin_ai_model_saved',
      targetId: saved.id,
      detailJson: JSON.stringify({ provider: saved.provider, model: saved.model }),
    });
    return c.json({ ok: true, agent: saved, agents: listAiAgents(DEMO_WALLET_ADDRESS_LOWER, false) });
  });

  app.patch('/ai/models/:id', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Partial<AiAgentConfig>;
    const updated = patchAiAgent(DEMO_WALLET_ADDRESS_LOWER, c.req.param('id'), body);
    if (!updated) return c.json({ ok: false, error: 'مدل یافت نشد.' }, 404);
    return c.json({ ok: true, agent: updated, agents: listAiAgents(DEMO_WALLET_ADDRESS_LOWER, false) });
  });

  app.delete('/ai/models/:id', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const id = c.req.param('id');
    const deleted = deleteAiAgent(DEMO_WALLET_ADDRESS_LOWER, id);
    if (deleted) {
      await recordAuditLog(env, {
        actorUserId: actor?.id || null,
        actorLabel: actor?.displayName || 'Admin',
        action: 'admin_ai_model_deleted',
        targetId: id,
        detailJson: null,
      });
    }
    return c.json({ ok: deleted, agents: listAiAgents(DEMO_WALLET_ADDRESS_LOWER, false) });
  });

  // 11) Quick Anti-Scam Token Security Scan & Global Security Shield Management inside Admin Panel
  app.post('/security/scan', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { chain?: ChainId; tokenAddress?: string };
    if (!body.tokenAddress?.trim()) {
      return c.json({ ok: false, error: 'آدرس قرارداد توکن الزامی است.' }, 400);
    }
    const report = await scanTokenSecurity(body.chain || 'solana', body.tokenAddress.trim());
    return c.json({ ok: true, report });
  });

  app.get('/security/shield', (c) => {
    return c.json({ ok: true, ...getGlobalShieldTelemetry() });
  });

  app.post('/security/blacklist', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      chain?: ChainId;
      tokenAddress?: string;
      tokenSymbol?: string;
      reason?: string;
    };
    if (!body.tokenAddress?.trim()) {
      return c.json({ ok: false, error: 'آدرس توکن برای لیست سیاه الزامی است.' }, 400);
    }
    const item = addGlobalBlacklistedToken({
      chain: body.chain || 'solana',
      tokenAddress: body.tokenAddress.trim(),
      tokenSymbol: body.tokenSymbol?.trim(),
      reason: body.reason?.trim(),
      addedBy: actor?.displayName || actor?.username || 'Admin',
    });
    await recordAuditLog(env, {
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.displayName || 'Admin',
      action: 'admin_global_blacklist_added',
      targetId: `${item.chain}:${item.tokenAddress}`,
      detailJson: JSON.stringify({ symbol: item.tokenSymbol, reason: item.reason }),
    });
    return c.json({ ok: true, item, ...getGlobalShieldTelemetry() });
  });

  app.delete('/security/blacklist/:chain/:address', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const chain = c.req.param('chain') as ChainId;
    const address = c.req.param('address');
    const removed = removeGlobalBlacklistedToken(chain, address);
    if (removed) {
      await recordAuditLog(env, {
        actorUserId: actor?.id ?? null,
        actorLabel: actor?.displayName || 'Admin',
        action: 'admin_global_blacklist_removed',
        targetId: `${chain}:${address}`,
        detailJson: null,
      });
    }
    return c.json({ ok: removed, ...getGlobalShieldTelemetry() });
  });

  app.patch('/security/floor', async (c) => {
    const env = c.env ?? {};
    const actor = await resolveSessionUser(c);
    const body = (await c.req.json().catch(() => ({}))) as { minSafetyScore?: number };
    const score = Number(body.minSafetyScore);
    if (!Number.isFinite(score)) {
      return c.json({ ok: false, error: 'عدد معتبر وارد کنید.' }, 400);
    }
    setGlobalMinSafetyFloor(score);
    await recordAuditLog(env, {
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.displayName || 'Admin',
      action: 'admin_global_shield_floor_updated',
      targetId: 'global_shield',
      detailJson: JSON.stringify({ minSafetyScore: score }),
    });
    return c.json({ ok: true, ...getGlobalShieldTelemetry() });
  });

  return app;
}
