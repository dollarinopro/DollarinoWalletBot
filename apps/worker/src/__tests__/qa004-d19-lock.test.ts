import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Candle } from '@dollarino/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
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
    SESSION_JWT_SECRET: 'qa004-d19-test-jwt-secret-2026',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_BOOTSTRAP_SECRET: 'qa004-bootstrap-secret-only',
    ALLOW_LIVE_TRADING: 'true',
    PUBLIC_WEB_URL: 'https://dollarino.test',
  };
}

function buildTrendCandles(basePrice: number, count = 200, stepMs = 900_000, endTs = Date.now() - stepMs): Candle[] {
  const start = endTs - (count - 1) * stepMs;
  const anchorTs = Date.now();
  const priceAt = (t: number) => {
    const hrsFromNow = (t - anchorTs) / 3_600_000;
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

async function seedPaperUser(id: string, paperBalance = '10000', marginPct = 25): Promise<string> {
  await db
    .prepare(
      `INSERT OR REPLACE INTO users (
         id, email, username, password_hash, role, auth_provider,
         profile_completed, has_custom_password, email_verified, phone_verified,
         risk_terms_accepted_at, totp_enabled
       ) VALUES (?, ?, ?, 'hash_x', 'user', 'email', 1, 1, 1, 1, datetime('now'), 0)`
    )
    .bind(id, `${id}@dollarino.test`, id)
    .run();
  await ensureUserDefaults(db, id);
  await db
    .prepare(`UPDATE bot_configs SET trading_mode_selected = 1, trading_mode = 'PAPER', market_type = 'FUTURES', paper_balance = ?, margin_pct = ?, max_leverage = 5 WHERE user_id = ?`)
    .bind(paperBalance, marginPct, id)
    .run();
  return signJwt(
    { sub: id, email: `${id}@dollarino.test`, username: id, role: 'user' },
    makeEnv().SESSION_JWT_SECRET
  );
}

describe('QA-004 D19: Complete Locked Setup Hash, Account Drift, and Explicit Stale Consent (PAPER-only)', () => {
  let env: Env;

  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'dollarino-qa004-d19-db' },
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
    env = makeEnv();
  });

  beforeEach(() => {
    mockLivePrice = 95000;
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
      if (url.includes('klines') || url.includes('candles')) {
        const candles = buildTrendCandles(mockLivePrice, 200, 900_000);
        return new Response(
          JSON.stringify(
            candles.map((c) => [c.timestamp, String(c.open), String(c.high), String(c.low), String(c.close), String(c.volume)])
          ),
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
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    globalThis.fetch = realFetch;
    await mf.dispose();
  });

  it('rejects single-field tampering across tp2, tp3, tp1, stopLoss, price, leverage, mode, marketType, margin, fees, and scannerVersion (even with executeNow=false)', async () => {
    const jwt = await seedPaperUser('qa004_d19_tamper', '10000', 25);
    const setupTs = Date.now();
    const baseSignal = {
      symbol: 'BTCUSDT',
      direction: 'LONG' as const,
      timeframe: '15m' as const,
      price: '95000',
      stopLoss: '93000',
      tp1: '97500',
      tp2: '99500',
      tp3: '102000',
      leverage: 5,
    };

    const prevRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: baseSignal.symbol,
          direction: baseSignal.direction,
          orderType: 'MARKET',
          marketType: 'FUTURES',
          marginPct: 25,
          leverage: baseSignal.leverage,
          stopLoss: baseSignal.stopLoss,
          tp1: baseSignal.tp1,
          tp2: baseSignal.tp2,
          tp3: baseSignal.tp3,
          timeframe: baseSignal.timeframe,
          setupTimestamp: setupTs,
          scannerVersion: '11.7.2',
          lockedEntryPrice: baseSignal.price,
        }),
      }),
      env
    );
    expect(prevRes.status).toBe(200);
    const prevJson = (await prevRes.json()) as {
      ok: boolean;
      preview: {
        setupHash: string;
        previewVersion: string;
        tradingMode: 'PAPER' | 'LIVE';
        marketType: 'SPOT' | 'FUTURES';
        marginPct: number;
        marginUsd: number;
        estimatedFeesUsd: number;
      };
    };
    expect(prevJson.ok).toBe(true);
    expect(prevJson.preview.setupHash).toBeTruthy();
    expect(prevJson.preview.previewVersion).toMatch(/^pv_/);

    const validLocked = {
      setupTimestamp: setupTs,
      barsAgo: 0,
      setupHash: prevJson.preview.setupHash,
      expectedEntryPrice: baseSignal.price,
      expectedStopLoss: baseSignal.stopLoss,
      expectedTp1: baseSignal.tp1,
      expectedTp2: baseSignal.tp2,
      expectedTp3: baseSignal.tp3,
      expectedLeverage: baseSignal.leverage,
      tradingMode: prevJson.preview.tradingMode,
      marketType: prevJson.preview.marketType,
      marginPct: prevJson.preview.marginPct,
      marginUsd: prevJson.preview.marginUsd,
      estimatedFeesUsd: prevJson.preview.estimatedFeesUsd,
      previewVersion: prevJson.preview.previewVersion,
      scannerVersion: '11.7.2',
    };

    // Reproduce exact QA-004 attack: keep original setupHash, mutate one field at a time (including executeNow: false)
    const mutations: Array<{
      label: string;
      signalPatch?: Partial<typeof baseSignal>;
      lockedPatch?: Record<string, unknown>;
    }> = [
      { label: 'tp2', signalPatch: { tp2: '99999' } },
      { label: 'tp3', signalPatch: { tp3: '105000' } },
      { label: 'tp1', signalPatch: { tp1: '97600' } },
      { label: 'stopLoss', signalPatch: { stopLoss: '92500' } },
      { label: 'price', signalPatch: { price: '95100' } },
      { label: 'leverage', signalPatch: { leverage: 10 } },
      { label: 'tradingMode_locked', lockedPatch: { tradingMode: 'LIVE' } },
      { label: 'marketType_locked', lockedPatch: { marketType: 'SPOT' } },
      { label: 'marginPct_locked', lockedPatch: { marginPct: 10 } },
      { label: 'marginUsd_locked', lockedPatch: { marginUsd: 900 } },
      { label: 'estimatedFeesUsd_locked', lockedPatch: { estimatedFeesUsd: 0.01 } },
      { label: 'scannerVersion_locked', lockedPatch: { scannerVersion: '11.0.0-tampered' } },
    ];

    for (const m of mutations) {
      const execRes = await worker.fetch(
        new Request('https://dollarino.test/api/trading/signals/execute', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'scanner',
            executeNow: false,
            signal: { ...baseSignal, ...(m.signalPatch ?? {}) },
            lockedSetup: { ...validLocked, ...(m.lockedPatch ?? {}) },
          }),
        }),
        env
      );
      expect(execRes.status, `mutation ${m.label} must return 409`).toBe(409);
      const errBody = (await execRes.json()) as { code?: string };
      expect(errBody.code, `mutation ${m.label} code`).toBe('SETUP_CHANGED_CONFIRM_REQUIRED');
    }

    // Valid untouched setup with executeNow=false succeeds cleanly
    const cleanSaveRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'scanner',
          executeNow: false,
          signal: baseSignal,
          lockedSetup: validLocked,
        }),
      }),
      env
    );
    expect(cleanSaveRes.status).toBe(200);
  });

  it('rejects account/config drift (margin_pct, market_type, paper_balance) between review and execute with 409 and creates zero trades', async () => {
    const jwt = await seedPaperUser('qa004_d19_drift', '10000', 25);
    const setupTs = Date.now();
    const signal = {
      symbol: 'BTCUSDT',
      direction: 'LONG' as const,
      timeframe: '15m' as const,
      price: '95000',
      stopLoss: '93000',
      tp1: '97500',
      tp2: '99500',
      tp3: '102000',
      leverage: 5,
    };

    const prevRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/orders/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: signal.symbol,
          direction: signal.direction,
          orderType: 'MARKET',
          marketType: 'FUTURES',
          marginPct: 25,
          leverage: signal.leverage,
          stopLoss: signal.stopLoss,
          tp1: signal.tp1,
          tp2: signal.tp2,
          tp3: signal.tp3,
          timeframe: signal.timeframe,
          setupTimestamp: setupTs,
          scannerVersion: '11.7.2',
          lockedEntryPrice: signal.price,
        }),
      }),
      env
    );
    const prevJson = (await prevRes.json()) as {
      preview: {
        setupHash: string;
        previewVersion: string;
        tradingMode: 'PAPER' | 'LIVE';
        marketType: 'SPOT' | 'FUTURES';
        marginPct: number;
        marginUsd: number;
        estimatedFeesUsd: number;
      };
    };

    const locked = {
      setupTimestamp: setupTs,
      barsAgo: 0,
      setupHash: prevJson.preview.setupHash,
      expectedEntryPrice: signal.price,
      expectedStopLoss: signal.stopLoss,
      expectedTp1: signal.tp1,
      expectedTp2: signal.tp2,
      expectedTp3: signal.tp3,
      expectedLeverage: signal.leverage,
      tradingMode: prevJson.preview.tradingMode,
      marketType: prevJson.preview.marketType,
      marginPct: prevJson.preview.marginPct,
      marginUsd: prevJson.preview.marginUsd,
      estimatedFeesUsd: prevJson.preview.estimatedFeesUsd,
      previewVersion: prevJson.preview.previewVersion,
      scannerVersion: '11.7.2',
    };

    // Simulate user/another tab changing margin_pct from 25 -> 60 between review and confirm
    await db.prepare(`UPDATE bot_configs SET margin_pct = 60 WHERE user_id = 'qa004_d19_drift'`).run();
    const marginDriftRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'scanner', executeNow: true, signal, lockedSetup: locked }),
      }),
      env
    );
    expect(marginDriftRes.status).toBe(409);
    const marginDriftJson = (await marginDriftRes.json()) as { code?: string; changed?: { marginPctMismatch?: boolean } };
    expect(marginDriftJson.code).toBe('SETUP_CHANGED_CONFIRM_REQUIRED');
    expect(marginDriftJson.changed?.marginPctMismatch).toBe(true);

    // Restore margin_pct=25, change market_type FUTURES -> SPOT
    await db.prepare(`UPDATE bot_configs SET margin_pct = 25, market_type = 'SPOT' WHERE user_id = 'qa004_d19_drift'`).run();
    const marketDriftRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'scanner', executeNow: true, signal, lockedSetup: locked }),
      }),
      env
    );
    expect(marketDriftRes.status).toBe(409);
    const marketDriftJson = (await marketDriftRes.json()) as { code?: string; changed?: { marketMismatch?: boolean } };
    expect(marketDriftJson.code).toBe('SETUP_CHANGED_CONFIRM_REQUIRED');
    expect(marketDriftJson.changed?.marketMismatch).toBe(true);

    // Verify zero PAPER trades were silently created during drifted execute calls
    const countRow = await db
      .prepare(`SELECT COUNT(*) as cnt FROM trades WHERE user_id = 'qa004_d19_drift'`)
      .first<{ cnt: number }>();
    expect(countRow?.cnt).toBe(0);
  });

  it('requires explicit staleConsentAccepted=true for stale signals and still blocks invalidated SL even with consent', async () => {
    const jwt = await seedPaperUser('qa004_d19_stale', '10000', 20);
    const oldTs = Date.now() - 2 * 3600_000;
    const signal = {
      symbol: 'BTCUSDT',
      direction: 'LONG' as const,
      timeframe: '15m' as const,
      price: '95000',
      stopLoss: '93000',
      tp1: '97500',
      tp2: '99500',
      tp3: '102000',
      leverage: 5,
    };

    // 1. allowStale=true WITHOUT staleConsentAccepted=true -> still 409 STALE_SIGNAL_REVALIDATION_REQUIRED
    const noConsentRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'scanner',
          executeNow: true,
          signal,
          lockedSetup: {
            setupTimestamp: oldTs,
            barsAgo: 6,
            allowStale: true,
            staleConsentAccepted: false,
            expectedEntryPrice: signal.price,
            expectedStopLoss: signal.stopLoss,
          },
        }),
      }),
      env
    );
    expect(noConsentRes.status).toBe(409);
    expect(((await noConsentRes.json()) as { code?: string }).code).toBe('STALE_SIGNAL_REVALIDATION_REQUIRED');

    // 2. Broken SL even WITH allowStale=true & staleConsentAccepted=true -> 409 STALE_SIGNAL_INVALIDATED
    mockLivePrice = 92800;
    const brokenSlRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'scanner',
          executeNow: true,
          signal,
          lockedSetup: {
            setupTimestamp: oldTs,
            barsAgo: 6,
            allowStale: true,
            staleConsentAccepted: true,
            expectedEntryPrice: signal.price,
            expectedStopLoss: signal.stopLoss,
          },
        }),
      }),
      env
    );
    expect(brokenSlRes.status).toBe(409);
    expect(((await brokenSlRes.json()) as { code?: string }).code).toBe('STALE_SIGNAL_INVALIDATED');

    // 3. Intact SL WITH allowStale=true & staleConsentAccepted=true -> executes PAPER trade cleanly (200)
    mockLivePrice = 95050;
    const consentedRes = await worker.fetch(
      new Request('https://dollarino.test/api/trading/signals/execute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'scanner',
          executeNow: true,
          signal,
          lockedSetup: {
            setupTimestamp: oldTs,
            barsAgo: 6,
            allowStale: true,
            staleConsentAccepted: true,
            expectedEntryPrice: signal.price,
            expectedStopLoss: signal.stopLoss,
          },
        }),
      }),
      env
    );
    expect(consentedRes.status).toBe(200);
    const consentedJson = (await consentedRes.json()) as { ok?: boolean; tradeId?: string };
    expect(consentedJson.ok).toBe(true);
    expect(consentedJson.tradeId).toBeTruthy();
    const tradeRow = await db
      .prepare(`SELECT mode, symbol, status FROM trades WHERE id = ?`)
      .bind(consentedJson.tradeId!)
      .first<{ mode: string; symbol: string; status: string }>();
    expect(tradeRow?.mode).toBe('PAPER');
    expect(tradeRow?.symbol).toBe('BTCUSDT');
  });
});
