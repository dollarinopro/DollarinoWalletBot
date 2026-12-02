import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Candle } from '@dollarino/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { generateTotpCodeAt, signJwt } from '../crypto.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let db: D1Database;
const realFetch = globalThis.fetch;
let mockLivePrice = 95000;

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
    SESSION_JWT_SECRET: 'qa003-test-jwt-secret-key-2026',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_BOOTSTRAP_SECRET: 'qa003-bootstrap-secret-only',
    ALLOW_LIVE_TRADING: 'true',
    PUBLIC_WEB_URL: 'https://dollarino.test',
  };
}

function buildTrendCandles(basePrice: number, count = 200, stepMs = 900_000, endTs = Date.now() - stepMs): Candle[] {
  const start = endTs - (count - 1) * stepMs;
  const anchorTs = Date.now();
  const priceAt = (t: number) => {
    const hrsFromNow = (t - anchorTs) / 3_600_000; // negative in the past
    // Steady bullish macro trend (+0.12% per hour) across all timeframes so HTF & LTF align BULLISH,
    // with small oscillation and a healthy pullback in the last ~1h so price sits near EMA20 (not extended, RSI ~56)
    const macro = 1 + Math.max(-0.35, hrsFromNow * 0.0012);
    const wave = Math.sin(hrsFromNow * 0.9) * 0.004;
    const pullback = hrsFromNow > -1.2 && hrsFromNow < -0.35 ? -0.008 : 0;
    return basePrice * (macro + wave + pullback);
  };
  return Array.from({ length: count }, (_, i) => {
    const ts = start + i * stepMs;
    const close = priceAt(ts);
    const open = priceAt(ts - stepMs * 0.5);
    return {
      timestamp: ts,
      open,
      high: Math.max(open, close) * 1.0035,
      low: Math.min(open, close) * 0.9965,
      close,
      volume: ts > anchorTs - 3_600_000 ? 4500 : 1800 + (i % 5) * 200,
    };
  });
}

async function seedTestUser(opts: {
  id: string;
  role?: 'user' | 'admin' | 'owner';
  totpEnabled?: 0 | 1;
  paperBalance?: string;
}): Promise<string> {
  const role = opts.role ?? 'user';
  const totp = opts.totpEnabled ?? 0;
  await db
    .prepare(
      `INSERT OR REPLACE INTO users (
         id, email, username, password_hash, role, auth_provider,
         profile_completed, has_custom_password, email_verified, phone_verified,
         risk_terms_accepted_at, totp_enabled, totp_secret
       ) VALUES (?, ?, ?, 'hash_x', ?, 'email', 1, 1, 1, 1, datetime('now'), ?, ?)`
    )
    .bind(
      opts.id,
      `${opts.id}@dollarino.test`,
      opts.id,
      role,
      totp,
      totp ? 'JBSWY3DPEHPK3PXP' : null
    )
    .run();
  await ensureUserDefaults(db, opts.id);
  await db
    .prepare(`UPDATE bot_configs SET trading_mode_selected = 1${opts.paperBalance ? ', paper_balance = ?' : ''} WHERE user_id = ?`)
    .bind(...(opts.paperBalance ? [opts.paperBalance, opts.id] : [opts.id]))
    .run();
  return signJwt(
    { sub: opts.id, email: `${opts.id}@dollarino.test`, username: opts.id, role },
    makeEnv().SESSION_JWT_SECRET
  );
}

describe('QA-003 Regression Suite: D01 (Admin 2FA), D17 (MyAI Persian), D19 (Radar Guard), D22 (Demo Fees), D23 (Reset ROI)', () => {
  let env: Env;

  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'dollarino-qa003-db' },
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

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('fapi.bitunix.com/api/v1/futures/market/tickers')) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: [
              {
                symbol: 'BTCUSDT',
                lastPrice: String(mockLivePrice),
                last: String(mockLivePrice),
                open: String(mockLivePrice * 0.99),
                high: String(mockLivePrice * 1.01),
                low: String(mockLivePrice * 0.985),
                quoteVol: '950000000',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('fapi.bitunix.com/api/v1/futures/market/kline')) {
        const u = new URL(url);
        const interval = u.searchParams.get('interval') || '15m';
        const stepMs = interval === '1h' ? 3_600_000 : interval === '4h' ? 14_400_000 : interval === '1d' ? 86_400_000 : 900_000;
        const limit = Math.min(200, Math.max(20, Number(u.searchParams.get('limit') || '200')));
        const endParam = Number(u.searchParams.get('endTime'));
        const endTs = Number.isFinite(endParam) && endParam > 0 ? endParam : Date.now() - stepMs;
        const candles = buildTrendCandles(mockLivePrice, limit, stepMs, endTs);
        return new Response(
          JSON.stringify({
            code: 0,
            data: candles.map((c) => ({
              time: c.timestamp,
              open: String(c.open),
              high: String(c.high),
              low: String(c.low),
              close: String(c.close),
              baseVol: String(c.volume),
            })),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('bitunix.com') || url.includes('binance.com') || url.includes('coingecko.com')) {
        return new Response(JSON.stringify({ code: 0, data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof globalThis.fetch;

    env = makeEnv();
  });

  beforeEach(() => {
    mockLivePrice = 95000;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await mf.dispose();
  });

  it('D01: blocks /api/admin/* without TOTP, blocks admin /2fa/disable, allows regular user /2fa/disable', async () => {
    const adminNo2faJwt = await seedTestUser({ id: 'qa003_adm_no2fa', role: 'admin', totpEnabled: 0 });
    const adminWith2faJwt = await seedTestUser({ id: 'qa003_adm_2fa', role: 'owner', totpEnabled: 1 });
    const normalUserJwt = await seedTestUser({ id: 'qa003_user_2fa', role: 'user', totpEnabled: 1 });

    // Admin without 2FA must get 403 ADMIN_2FA_REQUIRED on every admin endpoint
    for (const ep of ['/api/admin/overview', '/api/admin/users']) {
      const res = await worker.fetch(
        new Request(`https://dollarino.test${ep}`, {
          headers: { Authorization: `Bearer ${adminNo2faJwt}` },
        }),
        env
      );
      expect(res.status).toBe(403);
      const body = (await res.json()) as { code?: string };
      expect(body.code).toBe('ADMIN_2FA_REQUIRED');
    }

    // Admin with 2FA enabled is allowed into admin routes
    const allowedOv = await worker.fetch(
      new Request('https://dollarino.test/api/admin/overview', {
        headers: { Authorization: `Bearer ${adminWith2faJwt}` },
      }),
      env
    );
    expect(allowedOv.status).toBe(200);

    // Admin cannot disable 2FA
    const admDisable = await worker.fetch(
      new Request('https://dollarino.test/api/auth/2fa/disable', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminWith2faJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: '000000' }),
      }),
      env
    );
    expect(admDisable.status).toBe(403);
    const admDisJson = (await admDisable.json()) as { code?: string };
    expect(admDisJson.code).toBe('ADMIN_2FA_MANDATORY');

    // Regular user CAN disable 2FA with valid TOTP code
    const totpCode = await generateTotpCodeAt('JBSWY3DPEHPK3PXP');
    const usrDisable = await worker.fetch(
      new Request('https://dollarino.test/api/auth/2fa/disable', {
        method: 'POST',
        headers: { Authorization: `Bearer ${normalUserJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpCode }),
      }),
      env
    );
    expect(usrDisable.status).toBe(200);
    const usrDisJson = (await usrDisable.json()) as { enabled?: boolean };
    expect(usrDisJson.enabled).toBe(false);
  });

  it('D17: handles spaceless Persian MyAI input & surfaces riskWarnings in /api/my-ai/chat', async () => {
    const jwt = await seedTestUser({ id: 'qa003_myai_user', role: 'user' });

    const res1 = await worker.fetch(
      new Request('https://dollarino.test/api/my-ai/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'منیکاستراتژیمیخوامتویکندلباشد',
        }),
      }),
      env
    );
    expect(res1.status).toBe(200);
    const j1 = (await res1.json()) as {
      ok: boolean;
      reply?: string;
      rules?: { timeframe?: string };
      riskWarnings?: string[];
    };
    expect(j1.ok).toBe(true);
    expect(typeof j1.reply).toBe('string');
    expect((j1.reply || '').length).toBeGreaterThan(20);
    expect(j1.rules?.timeframe).toBeTruthy();

    // Spaceless Persian-to-ASCII timeframe + leverage + SL + out-of-range leverage warning
    const res2 = await worker.fetch(
      new Request('https://dollarino.test/api/my-ai/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'استراتژیاسکالپ روی BTC تایم فریم5دقیقه اهرم50',
        }),
      }),
      env
    );
    expect(res2.status).toBe(200);
    const j2 = (await res2.json()) as {
      rules?: { timeframe?: string; style?: string };
      riskWarnings?: string[];
    };
    expect(j2.rules?.timeframe).toBe('5m');
    expect(j2.rules?.style).toBe('SCALP');
    expect((j2.riskWarnings || []).some((w) => w.includes('اهرم') || w.includes('leverage'))).toBe(true);

    // Spaceless ASCII timeframe glued after Persian ("تایمفریم1h")
    const res3 = await worker.fetch(
      new Request('https://dollarino.test/api/my-ai/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'یکاستراتژیتوتایمفریم1hبااهرم3وحدضرر2درصدبساز',
        }),
      }),
      env
    );
    expect(res3.status).toBe(200);
    const j3 = (await res3.json()) as {
      rules?: { timeframe?: string; maxLeverage?: number; stopLossPct?: number };
    };
    expect(j3.rules?.timeframe).toBe('1h');
    expect(j3.rules?.maxLeverage).toBe(3);
    expect(j3.rules?.stopLossPct).toBe(2);
  });

  it('D23: computes true cashflow-adjusted paper ROI after wallet reset and balance changes', async () => {
    const jwt = await seedTestUser({ id: 'qa003_d23_user', role: 'user', paperBalance: '10000' });

    // Scenario A: Reset demo wallet from $10,000 down to $5,000, then realize +$500 trade profit
    const resetRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/wallet/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ balance: 5000, closeOpenPaper: true }),
      }),
      env
    );
    expect(resetRes.status).toBe(200);

    // Simulate +$500 realized profit on paper trade
    await db
      .prepare(`UPDATE bot_configs SET paper_balance = '5500.00' WHERE user_id = 'qa003_d23_user'`)
      .run();
    await db
      .prepare(
        `INSERT INTO trades (id, user_id, mode, market_type, exchange_provider, symbol, strategy_key, direction, status, entry_price, exit_price, initial_quantity, remaining_quantity, margin_used, leverage, initial_stop_loss, current_stop_loss, tp1, realized_pnl, client_id, closed_at)
         VALUES ('tr_d23_1', 'qa003_d23_user', 'PAPER', 'FUTURES', 'paper', 'BTCUSDT', 'manual', 'LONG', 'CLOSED', '95000', '97000', '0.1', '0', '500', 10, '93000', '93000', '98000', '500', 'cli_d23_1', datetime('now'))`
      )
      .run();

    const dashA = (await (
      await worker.fetch(
        new Request('https://dollarino.test/api/trading/dashboard', {
          headers: { Authorization: `Bearer ${jwt}` },
        }),
        env
      )
    ).json()) as {
      stats: { totalDeposited: number; allTimePct: number };
    };
    expect(dashA.stats.totalDeposited).toBeCloseTo(5000, 1);
    expect(dashA.stats.allTimePct).toBeCloseTo(10, 1);

    // Scenario B: User resets paper balance to $1,000, then later bumps demo balance to $10,000 with zero trades -> ROI must be ~0%, NOT +900%!
    const jwtB = await seedTestUser({ id: 'qa003_d23_userB', role: 'user', paperBalance: '10000' });
    const reset1k = await worker.fetch(
      new Request('https://dollarino.test/api/trading/wallet/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwtB}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ balance: 1000, closeOpenPaper: true }),
      }),
      env
    );
    expect(reset1k.status).toBe(200);

    const bumpRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/wallet/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwtB}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ balance: 10000, closeOpenPaper: true }),
      }),
      env
    );
    expect(bumpRes.status).toBe(200);

    const dashB = (await (
      await worker.fetch(
        new Request('https://dollarino.test/api/trading/dashboard', {
          headers: { Authorization: `Bearer ${jwtB}` },
        }),
        env
      )
    ).json()) as {
      stats: { totalDeposited: number; allTimePct: number };
    };
    expect(dashB.stats.totalDeposited).toBeCloseTo(10000, 1);
    expect(Math.abs(dashB.stats.allTimePct)).toBeLessThan(0.5);
  });

  it('D22: exposes transparent platform (0%) vs simulated exchange (0.05%/side) fees in preview and closedTrades', async () => {
    const jwt = await seedTestUser({ id: 'qa003_d22_user', role: 'user', paperBalance: '10000' });

    const prevRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          marginPct: 10,
          leverage: 5,
          stopLoss: '93000',
          tp1: '98000',
        }),
      }),
      env
    );
    expect(prevRes.status).toBe(200);
    const prevJson = (await prevRes.json()) as {
      ok: boolean;
      preview: {
        marginUsd: number;
        notionalUsd: number;
        estimatedEntryFeeUsd: number;
        estimatedExitFeeUsd: number;
        estimatedFeesUsd: number;
        serviceFeeRatePct: number;
        serviceFeeUsd: number;
        exchangeFeeRatePctPerSide: number;
        exchangeFeeRoundtripPct: number;
        tradingMode: string;
        feeNoticeFa: string;
      };
    };
    expect(prevJson.ok).toBe(true);
    expect(prevJson.preview.tradingMode).toBe('PAPER');
    expect(prevJson.preview.serviceFeeRatePct).toBe(0);
    expect(prevJson.preview.serviceFeeUsd).toBe(0);
    expect(prevJson.preview.exchangeFeeRatePctPerSide).toBeCloseTo(0.05, 4);
    expect(prevJson.preview.exchangeFeeRoundtripPct).toBeCloseTo(0.1, 4);
    expect(prevJson.preview.estimatedFeesUsd).toBeCloseTo(
      prevJson.preview.estimatedEntryFeeUsd + prevJson.preview.estimatedExitFeeUsd,
      4
    );
    expect(prevJson.preview.estimatedFeesUsd).toBeGreaterThan(0);

    // Insert closed paper trade with fee entries and verify closedTrades[].feeBreakdown in dashboard
    await db
      .prepare(
        `INSERT INTO trades (id, user_id, mode, market_type, exchange_provider, symbol, strategy_key, direction, status, entry_price, exit_price, initial_quantity, remaining_quantity, margin_used, leverage, initial_stop_loss, current_stop_loss, tp1, fees_paid, realized_pnl, client_id, closed_at)
         VALUES ('tr_d22_1', 'qa003_d22_user', 'PAPER', 'FUTURES', 'paper', 'BTCUSDT', 'manual', 'LONG', 'CLOSED', '95000', '96900', '0.1', '0', '1900', 5, '93000', '93000', '98000', '9.595', '90.405', 'cli_d22_1', datetime('now'))`
      )
      .run();

    const dash = (await (
      await worker.fetch(
        new Request('https://dollarino.test/api/trading/dashboard', {
          headers: { Authorization: `Bearer ${jwt}` },
        }),
        env
      )
    ).json()) as {
      closedTrades: Array<{
        id: string;
        fees_paid?: string | number;
        feeBreakdown?: {
          gross: number;
          entryFee: number;
          exitFee: number;
          totalExecutionFee: number;
          serviceFee: number;
          serviceFeeRatePct: number;
          net: number;
        };
      }>;
    };
    const closed = dash.closedTrades.find((t) => t.id === 'tr_d22_1');
    expect(closed?.feeBreakdown).toBeDefined();
    expect(closed!.feeBreakdown!.serviceFeeRatePct).toBe(0);
    expect(closed!.feeBreakdown!.serviceFee).toBe(0);
    expect(closed!.feeBreakdown!.totalExecutionFee).toBeCloseTo(9.595, 2);
    expect(closed!.feeBreakdown!.gross - closed!.feeBreakdown!.totalExecutionFee).toBeCloseTo(
      closed!.feeBreakdown!.net,
      2
    );
  });

  it('D19: scanner emits setup metadata/hash and execute rejects mismatched, SL-invalidated, or unconfirmed stale setups', async () => {
    const jwt = await seedTestUser({ id: 'qa003_d19_user', role: 'user', paperBalance: '10000' });
    await db
      .prepare(`UPDATE bot_configs SET mixer_threshold = 5 WHERE user_id = 'qa003_d19_user'`)
      .run();

    const scanRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/scanner', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: ['BTCUSDT'],
          timeframe: '15m',
          marketType: 'FUTURES',
          strategyKey: 'signal_mixer',
        }),
      }),
      env
    );
    expect(scanRes.status).toBe(200);
    const scanJson = (await scanRes.json()) as {
      results: Array<{
        symbol: string;
        setupTimestamp?: number;
        setupHash?: string;
        scannerVersion?: string;
        signal?: Record<string, unknown>;
        setupPreview?: { marginUsd: number; estimatedFeesUsd: number };
      }>;
    };
    const item = scanJson.results[0];
    expect(item?.symbol).toBe('BTCUSDT');
    expect(typeof item?.setupTimestamp).toBe('number');
    expect(typeof item?.setupHash).toBe('string');
    expect(item?.scannerVersion).toBeTruthy();

    // 1. Tampered/changed setup hash must return 409 SETUP_CHANGED_CONFIRM_REQUIRED
    const changedRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'scanner',
          executeNow: true,
          signal: {
            symbol: 'BTCUSDT',
            direction: 'LONG',
            timeframe: '15m',
            price: '95000',
            stopLoss: '93000',
            tp1: '98000',
            leverage: 5,
          },
          lockedSetup: {
            setupTimestamp: Date.now(),
            setupHash: 'stale_wrong_hash_000',
            expectedEntryPrice: '95000',
            expectedStopLoss: '93000',
          },
        }),
      }),
      env
    );
    expect(changedRes.status).toBe(409);
    const changedJson = (await changedRes.json()) as { code?: string };
    expect(changedJson.code).toBe('SETUP_CHANGED_CONFIRM_REQUIRED');

    // 2. Old signal (> maxAge) without allowStale -> 409 STALE_SIGNAL_REVALIDATION_REQUIRED
    const staleRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'scanner',
          executeNow: true,
          signal: {
            symbol: 'BTCUSDT',
            direction: 'LONG',
            timeframe: '15m',
            price: '95000',
            stopLoss: '93000',
            tp1: '98000',
            leverage: 5,
          },
          lockedSetup: {
            setupTimestamp: Date.now() - 2 * 3600_000,
            barsAgo: 8,
            allowStale: false,
          },
        }),
      }),
      env
    );
    expect(staleRes.status).toBe(409);
    const staleJson = (await staleRes.json()) as { code?: string };
    expect(staleJson.code).toBe('STALE_SIGNAL_REVALIDATION_REQUIRED');

    // 3. Live market below stopLoss -> 409 STALE_SIGNAL_INVALIDATED (even if allowStale is true!)
    mockLivePrice = 92500;
    const invRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'scanner',
          executeNow: true,
          signal: {
            symbol: 'BTCUSDT',
            direction: 'LONG',
            timeframe: '15m',
            price: '95000',
            stopLoss: '93000',
            tp1: '98000',
            leverage: 5,
          },
          lockedSetup: {
            setupTimestamp: Date.now() - 2 * 3600_000,
            barsAgo: 8,
            allowStale: true,
          },
        }),
      }),
      env
    );
    expect(invRes.status).toBe(409);
    const invJson = (await invRes.json()) as { code?: string };
    expect(invJson.code).toBe('STALE_SIGNAL_INVALIDATED');

    // 4. Fresh & valid signal -> executes cleanly (200)
    mockLivePrice = 95050;
    const okRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'scanner',
          executeNow: true,
          signal: {
            symbol: 'BTCUSDT',
            direction: 'LONG',
            timeframe: '15m',
            price: '95000',
            stopLoss: '93000',
            tp1: '98000',
            leverage: 5,
          },
          lockedSetup: {
            setupTimestamp: Date.now(),
            barsAgo: 0,
            expectedEntryPrice: '95000',
            expectedStopLoss: '93000',
          },
        }),
      }),
      env
    );
    expect(okRes.status).toBe(200);
  });
});
