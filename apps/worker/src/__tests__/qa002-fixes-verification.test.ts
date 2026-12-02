import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { listSelectableAIModels } from '../ai/assistant.js';
import { runAutonomousAITrader } from '../ai/providers.js';
import { ensureUserDefaults } from '../auth.js';
import { executeSignalForUser, reconcileOpenPositionsForUser } from '../engine/executor.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { invalidateSettingsCache } from '../services/settings-cache.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let db: D1Database;
const realFetch = globalThis.fetch;

const MOCK_PRICES: Record<string, number> = {
  BTCUSDT: 90000,
  ETHUSDT: 2500,
  SOLUSDT: 150,
};

function makeEnv(): Env {
  return {
    DB: db,
    TRADING_BOT_DO: {
      idFromName: (n: string) => n as unknown as DurableObjectId,
      get: () =>
        ({
          fetch: async () => new Response('{"ok":true}'),
        }) as unknown as DurableObjectStub,
    } as unknown as DurableObjectNamespace,
    SESSION_JWT_SECRET: 'qa002-test-jwt-secret-key-2026',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_BOOTSTRAP_SECRET: 'qa002-bootstrap-secret-only',
    ALLOW_LIVE_TRADING: 'true',
    PUBLIC_WEB_URL: 'https://dollarino.test',
  };
}

describe('QA-002 Security, Order Validation, Accounting & Builtin AI Verification', () => {
  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'dollarino-qa002-db' },
    });
    db = await mf.getD1Database('DB');

    const here = path.dirname(fileURLToPath(import.meta.url));
    const migDir = path.resolve(here, '../../../../migrations');
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
      for (const stmt of splitSqlStatements(sql)) {
        await db.prepare(stmt).run();
      }
    }

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      for (const [sym, px] of Object.entries(MOCK_PRICES)) {
        if (url.includes(sym)) {
          if (url.includes('kline') || url.includes('klines')) {
            const now = Math.floor(Date.now() / 1000) * 1000;
            const rows = Array.from({ length: 120 }, (_, idx) => {
              const t = now - (120 - idx) * 900_000;
              return [t, String(px * 0.995), String(px * 1.005), String(px * 0.99), String(px), '1000'];
            });
            return new Response(JSON.stringify({ code: 0, data: rows }), { status: 200 });
          }
          return new Response(
            JSON.stringify({
              code: 0,
              price: String(px),
              data: [{ lastPrice: String(px), last: String(px), open: String(px * 0.99), high: String(px * 1.02), low: String(px * 0.98) }],
              result: { list: [{ lastPrice: String(px) }] },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }
      if (url.includes('fapi.bitunix.com') || url.includes('fapi.binance.com') || url.includes('api.bybit.com')) {
        return new Response(JSON.stringify({ code: 0, data: [] }), { status: 200 });
      }
      return realFetch(input, init);
    }) as typeof fetch;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await mf?.dispose();
  });

  it('D02 & D05: Validates MARKET/LIMIT SL, TP, leverage bounds & provides side-effect-free /orders/preview', async () => {
    const env = makeEnv();
    const reg = await worker.fetch(
      new Request('https://dollarino.test/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'qa002_trader',
          email: 'qa002_trader@example.com',
          password: 'StrongPassword#2026',
        }),
      }),
      env
    );
    expect(reg.status).toBe(201);
    const { token, user } = (await reg.json()) as { token: string; user: { id: string } };

    // Accept risk terms + select PAPER mode, keep bot config max_leverage=5
    await worker.fetch(
      new Request('https://dollarino.test/api/trading/accept-risk-terms', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env
    );
    await db
      .prepare(`UPDATE bot_configs SET trading_mode = 'PAPER', trading_mode_selected = 1, max_leverage = 5, paper_balance = '10000' WHERE user_id = ?`)
      .bind(user.id)
      .run();

    // 1. MARKET FUTURES LONG without SL/TP -> 400
    const noSl = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          leverage: 5,
          marginPct: 10,
        }),
      }),
      env
    );
    expect(noSl.status).toBe(400);

    // 2. MARKET FUTURES LONG with SL >= live price (91000 >= 90000) -> 400
    const wrongSl = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          leverage: 5,
          marginPct: 10,
          stopLoss: '91000',
          tp1: '95000',
        }),
      }),
      env
    );
    expect(wrongSl.status).toBe(400);

    // 3. MARKET FUTURES SHORT with TP1 >= live price (92000 >= 90000) -> 400
    const wrongTpShort = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'SHORT',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          leverage: 5,
          marginPct: 10,
          stopLoss: '92000',
          tp1: '91000',
        }),
      }),
      env
    );
    expect(wrongTpShort.status).toBe(400);

    // 4. Excessive leverage > spec.maxLeverage (500x) or < 1 -> 400
    const badLevHigh = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          leverage: 500,
          marginPct: 10,
          stopLoss: '88000',
          tp1: '94000',
        }),
      }),
      env
    );
    expect(badLevHigh.status).toBe(400);

    const badSpotLev = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'SPOT',
          leverage: 3,
          marginPct: 10,
        }),
      }),
      env
    );
    expect(badSpotLev.status).toBe(400);

    // 5. Preview endpoint honors manual leverage (15x > bot config 5x, <= spec maxLeverage) & creates 0 trades
    const previewRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          leverage: 15,
          marginPct: 10,
          stopLoss: '88000',
          tp1: '94000',
        }),
      }),
      env
    );
    expect(previewRes.status).toBe(200);
    const previewJson = (await previewRes.json()) as {
      ok: boolean;
      preview: { leverage: number; marginUsd: number; approved: boolean; riskRewardRatio: number; estimatedLiquidationPrice: number | null };
    };
    expect(previewJson.ok).toBe(true);
    expect(previewJson.preview.approved).toBe(true);
    expect(previewJson.preview.leverage).toBe(15);
    expect(previewJson.preview.marginUsd).toBeGreaterThan(950);
    expect(previewJson.preview.riskRewardRatio).toBe(2);
    expect(previewJson.preview.estimatedLiquidationPrice).toBeGreaterThan(80000);

    const tradeCountAfterPreview = await db.prepare(`SELECT COUNT(*) as c FROM trades WHERE user_id = ?`).bind(user.id).first<{ c: number }>();
    expect(tradeCountAfterPreview?.c).toBe(0);

    // 6. Confirm manual FUTURES trade at 15x actually persists 15x leverage (D05)
    const manualOk = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          leverage: 15,
          marginPct: 10,
          stopLoss: '88000',
          tp1: '94000',
        }),
      }),
      env
    );
    expect(manualOk.status).toBe(200);
    const openedRow = await db.prepare(`SELECT leverage FROM trades WHERE user_id = ?`).bind(user.id).first<{ leverage: number }>();
    expect(openedRow?.leverage).toBe(15);
  });

  it('D04: Reconciles PAPER round-trip open -> TP1 partial -> final close without losing dust margin', async () => {
    const env = makeEnv();
    const uid = 'usr_qa002_d04';
    await db
      .prepare(`INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at) VALUES (?, 'qa002_d04', 'qa002_d04@test.com', 'h', 'user', datetime('now'))`)
      .bind(uid)
      .run();
    await ensureUserDefaults(db, uid);
    await db
      .prepare(
        `UPDATE bot_configs
         SET bot_state = 'RUNNING_PAPER', trading_mode = 'PAPER', trading_mode_selected = 1,
             trade_execution_mode = 'AUTO', paper_balance = '10000.00', custom_paper_balance = 10000,
             margin_pct = 20, max_leverage = 5, daily_max_loss_pct = 50
         WHERE user_id = ?`
      )
      .bind(uid)
      .run();

    MOCK_PRICES.ETHUSDT = 2000;
    const openRes = await executeSignalForUser(
      env,
      uid,
      {
        symbol: 'ETHUSDT',
        direction: 'LONG',
        timeframe: '15m',
        price: '2000',
        stopLoss: '1900',
        tp1: '2100',
        tp2: '2200',
        tp3: '2300',
        leverage: 5,
      },
      { strategyKey: 'dollarino_v01' }
    );
    expect(openRes.ok).toBe(true);
    const tradeId = openRes.tradeId!;

    // Trigger TP1 (50% partial close)
    MOCK_PRICES.ETHUSDT = 2110;
    await reconcileOpenPositionsForUser(env, uid);

    const afterTp1 = await db
      .prepare(`SELECT status, remaining_quantity, realized_pnl FROM trades WHERE id = ?`)
      .bind(tradeId)
      .first<{ status: string; remaining_quantity: string; realized_pnl: string }>();
    expect(afterTp1?.status).toBe('OPEN');
    expect(Number(afterTp1?.remaining_quantity)).toBeGreaterThan(0);

    // Trigger TP3 (full close remaining quantity including any dust)
    MOCK_PRICES.ETHUSDT = 2310;
    await reconcileOpenPositionsForUser(env, uid);

    const afterTp3 = await db
      .prepare(`SELECT status, remaining_quantity, realized_pnl FROM trades WHERE id = ?`)
      .bind(tradeId)
      .first<{ status: string; remaining_quantity: string; realized_pnl: string }>();
    expect(afterTp3?.status).toBe('CLOSED');
    expect(Number(afterTp3?.remaining_quantity)).toBe(0);

    const cfgEnd = await db.prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`).bind(uid).first<{ paper_balance: string }>();
    const expectedFinalBalance = 10000 + Number(afterTp3?.realized_pnl || 0);
    // Zero dust-margin loss: final balance equals initial + exact realized_pnl
    expect(Number(cfgEnd?.paper_balance)).toBeCloseTo(expectedFinalBalance, 1);
  });

  it('D10 & D11: Builtin AI fallback tagged provider=builtin/isFallback=true & maintenance blocks revoked admin JWT', async () => {
    const env = makeEnv();

    // D10: Builtin AI tags
    const modelsRes = await listSelectableAIModels(env, 'nonexistent_user');
    const builtinModel = modelsRes.models.find((m) => m.id === 'dollarino-live-ai');
    expect(builtinModel?.provider).toBe('builtin');

    const aiRes = await runAutonomousAITrader(env, 'nonexistent_user', {
      symbol: 'BTCUSDT',
      timeframe: '15m',
      higherTimeframe: '1h',
      maxLeverage: 10,
      minConfidence: 65,
      candles: Array.from({ length: 60 }, (_, idx) => ({
        timestamp: 1_700_000_000_000 + idx * 900_000,
        open: 89500 + idx * 10,
        high: 89700 + idx * 10,
        low: 89400 + idx * 10,
        close: 89600 + idx * 10,
        volume: 100,
      })),
    });
    expect(aiRes.provider).toBe('builtin');
    expect(aiRes.isFallback).toBe(true);

    // D11: Maintenance bypass rejects revoked admin JWT
    const uid = 'usr_qa002_admin';
    await db
      .prepare(
        `INSERT INTO users (id, username, email, password_hash, role, must_change_credentials, has_custom_password, totp_enabled, token_version)
         VALUES (?, 'qa_owner', 'qa_owner@example.com', 'h', 'owner', 0, 1, 0, 1)`
      )
      .bind(uid)
      .run();
    const { signJwt } = await import('../crypto.js');
    const adminJwt = await signJwt({ sub: uid, role: 'owner', tok_ver: 1 }, env.SESSION_JWT_SECRET);

    await db
      .prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('site_maintenance_mode', 'true')`)
      .run();
    invalidateSettingsCache();

    // Active token bypasses maintenance
    const okBefore = await worker.fetch(
      new Request('https://dollarino.test/api/trading/markets', {
        headers: { Authorization: `Bearer ${adminJwt}` },
      }),
      env
    );
    expect(okBefore.status).toBe(200);

    // Logout revokes token -> maintenance middleware MUST reject with 503 SITE_MAINTENANCE
    await worker.fetch(
      new Request('https://dollarino.test/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminJwt}` },
      }),
      env
    );
    const blockedAfterLogout = await worker.fetch(
      new Request('https://dollarino.test/api/trading/markets', {
        headers: { Authorization: `Bearer ${adminJwt}` },
      }),
      env
    );
    expect(blockedAfterLogout.status).toBe(503);

    await db.prepare(`DELETE FROM system_settings WHERE key = 'site_maintenance_mode'`).run();
    invalidateSettingsCache();
  });

  it('QA-002 D01/D02/D15/D17/D20/FTU-03: enforces strict bootstrap-owner, manual/limit validation, sanitized OHLC candles, Persian My-AI parsing & JSON body guards', async () => {
    const env = makeEnv();

    // D20: null / scalar / array / malformed JSON bodies MUST return 400 (never 500)
    for (const rawBody of ['null', '123', '"hello"', '[1,2]', '{bad-json']) {
      const badJsonRes = await worker.fetch(
        new Request('https://dollarino.test/api/support/message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: rawBody,
        }),
        env
      );
      expect(badJsonRes.status).toBe(400);
    }

    // D01: bootstrap-owner rejects JWT/MASTER secrets, rejects 8-char password, and requires 2FA before admin routes
    await db.prepare(`DELETE FROM users`).run();
    await db.prepare(`DELETE FROM system_settings WHERE key = 'bootstrap_locked'`).run();
    invalidateSettingsCache(db);

    const jwtSecretReject = await worker.fetch(
      new Request('https://dollarino.test/api/auth/bootstrap-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@dollarino.test',
          username: 'qa_boot_owner',
          password: 'StrongPassword#2026',
          bootstrapSecret: env.SESSION_JWT_SECRET,
        }),
      }),
      env
    );
    expect(jwtSecretReject.status).toBe(403);

    const weakPwdReject = await worker.fetch(
      new Request('https://dollarino.test/api/auth/bootstrap-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@dollarino.test',
          username: 'qa_boot_owner',
          password: 'Short8!!',
          bootstrapSecret: env.ADMIN_BOOTSTRAP_SECRET,
        }),
      }),
      env
    );
    expect(weakPwdReject.status).toBe(400);

    const bootOk = await worker.fetch(
      new Request('https://dollarino.test/api/auth/bootstrap-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@dollarino.test',
          username: 'qa_boot_owner',
          password: 'StrongOwner#2026',
          bootstrapSecret: env.ADMIN_BOOTSTRAP_SECRET,
        }),
      }),
      env
    );
    expect(bootOk.status).toBe(201);
    const bootData = (await bootOk.json()) as { token: string };

    const adminBlocked = await worker.fetch(
      new Request('https://dollarino.test/api/admin/overview', {
        headers: { Authorization: `Bearer ${bootData.token}` },
      }),
      env
    );
    expect(adminBlocked.status).toBe(403);

    // Register normal trader for D02, D15, D17, FTU-03 checks
    const reg = await worker.fetch(
      new Request('https://dollarino.test/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'qa002_edge_user',
          email: 'qa002_edge@example.com',
          password: 'StrongPassword#2026',
        }),
      }),
      env
    );
    expect(reg.status).toBe(201);
    const { token, user } = (await reg.json()) as { token: string; user: { id: string } };
    await worker.fetch(
      new Request('https://dollarino.test/api/trading/accept-risk-terms', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradingMode: 'PAPER' }),
      }),
      env
    );

    // D02 edge cases:
    const badMarginPct = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marginPct: 0.000001,
          stopLoss: '88000',
          tp1: '95000',
        }),
      }),
      env
    );
    expect(badMarginPct.status).toBe(400);

    const bogusMarginMode = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marginMode: 'BOGUS',
          marginPct: 5,
          stopLoss: '88000',
          tp1: '95000',
        }),
      }),
      env
    );
    expect(bogusMarginMode.status).toBe(400);

    const fakeSymbolLimit = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'NOTAREALCOINUSDT',
          direction: 'LONG',
          orderType: 'LIMIT',
          limitPrice: '10',
          stopLoss: '8',
          tp1: '15',
        }),
      }),
      env
    );
    expect(fakeSymbolLimit.status).toBe(400);

    const disorderedTp = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marginPct: 5,
          stopLoss: '88000',
          tp1: '92000',
          tp2: '94000',
          tp3: '93000',
        }),
      }),
      env
    );
    expect(disorderedTp.status).toBe(400);

    const microLimitPrice = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'LIMIT',
          limitPrice: '1e-9',
          stopLoss: '5e-10',
          tp1: '2e-9',
        }),
      }),
      env
    );
    expect(microLimitPrice.status).toBe(400);

    // D15: invalid timeframe -> 400; nonexistent symbol -> 404; valid symbol returns valid OHLC invariant
    const badTfRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/market/klines?symbol=BTCUSDT&timeframe=INVALID', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(badTfRes.status).toBe(400);

    const fakeKlineRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/market/klines?symbol=NOTAREALCOINUSDT&timeframe=15m', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(fakeKlineRes.status).toBe(404);

    // D15 sanitizeCandlesOHLC invariant on corrupted upstream values
    const { sanitizeCandlesOHLC } = await import('../exchanges/markets.js');
    const fixedCandles = sanitizeCandlesOHLC([
      { timestamp: 1_700_000_000_000, open: 105, high: 100, low: 102, close: 98, volume: 50 },
      { timestamp: 1_700_000_900_000, open: 0, high: 100, low: 90, close: 95, volume: 10 },
    ]);
    expect(fixedCandles).toHaveLength(1);
    expect(fixedCandles[0]!.high).toBe(105);
    expect(fixedCandles[0]!.low).toBe(98);

    // D17: My-AI Persian multi-word "فقط معاملات لانگ" direction parsing
    const chatRes = await worker.fetch(
      new Request('https://dollarino.test/api/my-ai/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'فقط معاملات لانگ باز کن روی بیت‌کوین در تایم‌فریم ۱۵ دقیقه و به هیچ وجه شورت نگیر' }),
      }),
      env
    );
    expect(chatRes.status).toBe(200);
    const chatJson = (await chatRes.json()) as { rules: { directionMode: string; timeframe: string } };
    expect(chatJson.rules.directionMode).toBe('LONG_ONLY');

    // FTU-03: PATCH /config merges risk_profile_json without wiping seenEngineGuides
    await worker.fetch(
      new Request('https://dollarino.test/api/trading/engines/guide-seen', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine: 'CENTRAL_AI' }),
      }),
      env
    );
    await worker.fetch(
      new Request('https://dollarino.test/api/trading/config', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ risk_profile_json: { preset: 'SAFE_CALM' } }),
      }),
      env
    );
    const cfgRow = await db.prepare(`SELECT risk_profile_json FROM bot_configs WHERE user_id = ?`).bind(user.id).first<{ risk_profile_json: string }>();
    const rp = JSON.parse(cfgRow!.risk_profile_json) as { preset?: string; seenEngineGuides?: string[] };
    expect(rp.preset).toBe('SAFE_CALM');
    expect(rp.seenEngineGuides).toContain('CENTRAL_AI');
  });
});
