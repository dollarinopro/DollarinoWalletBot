import type { Env } from '../env.js';
import {
  getPlatformSettings,
  getTelegramUpdateOffset,
  resolveTelegramBotToken,
  resolveTelegramBotUsername,
  setTelegramUpdateOffset,
} from '../db/platform-store.js';
import { TelegramBotClient } from './client.js';
import { handleTelegramUpdate } from './handler.js';

let pollingInFlight = false;
let lastPolledAt = 0;

export async function pollTelegramUpdatesOnce(env: Env): Promise<number> {
  const settings = getPlatformSettings();
  const tg = settings.telegramSettings;
  const botToken = resolveTelegramBotToken(env);
  if (!botToken || !tg.pollingEnabled) return 0;
  if (pollingInFlight) return 0;
  // Throttle to at most once every 2.5s
  if (Date.now() - lastPolledAt < 2500) return 0;

  pollingInFlight = true;
  lastPolledAt = Date.now();
  try {
    const client = new TelegramBotClient(botToken);
    const offset = getTelegramUpdateOffset();
    const updates = await client.getUpdates(offset > 0 ? offset : undefined, 0).catch(() => []);
    if (!Array.isArray(updates) || updates.length === 0) return 0;

    const botUsername = resolveTelegramBotUsername(env);
    let maxId = offset;
    for (const upd of updates) {
      const uid = Number((upd as { update_id?: number }).update_id || 0);
      if (uid >= maxId) maxId = uid + 1;
      await handleTelegramUpdate(env, upd, botUsername).catch(() => undefined);
    }
    if (maxId > offset) {
      setTelegramUpdateOffset(maxId);
    }
    return updates.length;
  } finally {
    pollingInFlight = false;
  }
}
