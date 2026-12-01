import { Hono } from 'hono';
import type { Env } from '../env.js';
import {
  ensurePlatformHydrated,
  getPlatformSettings,
  listFeatureDocs,
  listSubscriptionPlans,
  resolveTelegramBotUsername,
  resolveTelegramWebhookSecret,
} from '../db/platform-store.js';
import { timingSafeEqual } from '../services/crypto-utils.js';
import { handleTelegramUpdate } from '../telegram/handler.js';

export function createPublicDocsRoutes() {
  const app = new Hono<{ Bindings: Env }>();

  app.get('/docs/features', async (c) => {
    await ensurePlatformHydrated(c.env ?? {});
    const settings = getPlatformSettings();
    const docs = listFeatureDocs(true);
    const plans = listSubscriptionPlans().filter((p) => p.isActive);
    return c.json({
      ok: true,
      version: '3.1.0',
      siteLockEnabled: settings.siteLockEnabled,
      maintenanceMessageFa: settings.maintenanceMessageFa,
      maintenanceMessageEn: settings.maintenanceMessageEn,
      requireSubscriptionForLiveBots: settings.requireSubscriptionForLiveBots,
      docs,
      plans,
    });
  });

  // Full Telegram Bot Webhook (handles commands, Mini App login, AI + Chart Vision, Trade/Radar/Shield/Admin)
  app.post('/telegram/webhook', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const expectedSecret = resolveTelegramWebhookSecret(env);
    if (expectedSecret) {
      const got = (c.req.header('x-telegram-bot-api-secret-token') || '').trim();
      if (!timingSafeEqual(got, expectedSecret)) {
        return c.json({ ok: false, error: 'Unauthorized webhook secret' }, 401);
      }
    }
    const update = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const reqOrigin = new URL(c.req.url).origin;
    await handleTelegramUpdate(
      reqOrigin.startsWith('https://') && !env.PUBLIC_WEB_URL ? { ...env, PUBLIC_WEB_URL: reqOrigin } : env,
      update,
      resolveTelegramBotUsername(env)
    ).catch((err) => {
      console.error('[Telegram Webhook Error]', err);
    });
    return c.json({ ok: true });
  });

  return app;
}
