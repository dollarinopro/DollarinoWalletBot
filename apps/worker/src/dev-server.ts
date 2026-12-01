import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { ensurePlatformHydrated, getPlatformSettings, resolveTelegramBotToken } from './db/platform-store.js';
import { attachPersistenceBackend, type SerializedStore } from './db/store.js';
import type { Env } from './env.js';
import { createApp } from './index.js';
import { runAutonomousTickForAllWallets } from './services/copy-engine.js';
import { pollTelegramUpdatesOnce } from './telegram/poller.js';
import { syncTelegramBotCommandsAndMenu } from './telegram/publisher.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const devVarsFile = path.join(repoRoot, '.dev.vars');
const dataDir = path.resolve(__dirname, '../data');
const stateFile = path.join(dataDir, 'state.json');

// Load local .dev.vars (mirrors Cloudflare Worker Secrets locally)
if (fs.existsSync(devVarsFile)) {
  for (const line of fs.readFileSync(devVarsFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const localEnv: Env = {
  APP_NAME: process.env.APP_NAME,
  PUBLIC_WEB_URL: process.env.PUBLIC_WEB_URL,
  DEFAULT_CHAIN: process.env.DEFAULT_CHAIN,
  EXECUTION_TICK_SECONDS: process.env.EXECUTION_TICK_SECONDS,
  HELIUS_API_KEY: process.env.HELIUS_API_KEY,
  ALCHEMY_API_KEY: process.env.ALCHEMY_API_KEY,
  GOPLUS_APP_KEY: process.env.GOPLUS_APP_KEY,
  VAULT_ENCRYPTION_SECRET: process.env.VAULT_ENCRYPTION_SECRET,
  OWNER_TELEGRAM_ID: process.env.OWNER_TELEGRAM_ID,
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  TELEGRAM_BOT_USERNAME: process.env.TELEGRAM_BOT_USERNAME,
  TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
};

fs.mkdirSync(dataDir, { recursive: true });

attachPersistenceBackend(
  () => {
    if (!fs.existsSync(stateFile)) return null;
    const raw = fs.readFileSync(stateFile, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as SerializedStore;
  },
  (snapshot) => {
    const tmpFile = `${stateFile}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpFile, stateFile);
  }
);

const app = createApp();
const port = Number(process.env.PORT || 8787);

console.log(`[Dollarino Worker] Starting local autonomous API on http://0.0.0.0:${port} (persisted -> ${stateFile}) ...`);
if (localEnv.OWNER_TELEGRAM_ID) {
  console.log(`[Dollarino Security] Cloudflare-style OWNER_TELEGRAM_ID secret active (${localEnv.OWNER_TELEGRAM_ID})`);
}

serve(
  {
    fetch: (req) => app.fetch(req, localEnv as never),
    hostname: '0.0.0.0',
    port,
  },
  (info) => {
    console.log(`[Dollarino Worker] Listening on http://${info.address}:${info.port}`);
    void ensurePlatformHydrated(localEnv).then(() => {
      const botToken = resolveTelegramBotToken(localEnv);
      if (botToken) {
        const webUrl = getPlatformSettings().telegramSettings.webAppUrl;
        void syncTelegramBotCommandsAndMenu(botToken, webUrl).then((r) => {
          if (r.ok) {
            console.log(
              `[Dollarino Telegram] Bot @${localEnv.TELEGRAM_BOT_USERNAME || getPlatformSettings().telegramSettings.botUsername || 'bot'} synced & polling active`
            );
          }
        });
      }
    });
  }
);

// Mirrors Cloudflare Durable Object 24/7 autonomous execution loop locally (every 15 seconds)
setInterval(async () => {
  try {
    await runAutonomousTickForAllWallets(localEnv);
  } catch (err) {
    console.error('[Autonomous Loop Error]', err);
  }
}, 15_000);

// Local Telegram Bot getUpdates polling fallback (active when pollingEnabled=true and no webhook conflicts)
setInterval(async () => {
  try {
    await pollTelegramUpdatesOnce(localEnv);
  } catch {
    // non-fatal
  }
}, 3_500);
