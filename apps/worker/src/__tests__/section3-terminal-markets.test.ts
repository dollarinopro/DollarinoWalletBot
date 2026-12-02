import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import { reconcileOpenPositionsForUser } from '../engine/executor.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let rawDb: D1Database;
let fetchSpy: { mockRestore: () => void };
let doStartHits = 0;

const MOCK_PRICES: Record<string, number> = {
  BTCUSDT: 85000,
  ETHUSDT: 2800,
  SOLUSDT: 160,
  BNBUSDT: 600,
  PEPEUSDT: 0.0000084,
};


function makeFakeKlines(closePx: number, count = 60): unknown[] {
  const now = Date.now();
  return Array.from({ length: count }, (_, idx) => {
    const openTs = now - (count - idx) * 15 * 60_000;
    const c = closePx * (1 + Math.sin(idx * 0.2) * 0.002);
    return [
      openTs,
      (c * 0.999).toFixed(8),
      (c * 1.003).toFixed(8),
      (c * 0.997).toFixed(8),
      c.toFixed(8),
      '12000',
      openTs + 15 * 60_000 - 1,
      '1000000',
      45,
      '6000',
      '500000',
      '0',
    ];
  });
}

const TEST_JWT_SECRET = 'test-jwt-secret-key-min-32-chars-for-sec3-testing';

function buildMockEnv(db: D1Database): Env {
  return {
    DB: db,
    TRADING_BOT_DO: {
      idFromName: () => ({ toString: () => 'global-coordinator' } as DurableObjectId),
      get: () =>
        ({
          fetch: async (req: Request | string) => {
            const url = typeof req === 'string' ? req : req.url;
            if (url.includes('/start')) doStartHits++;
            return new Response('{"ok":true}', { status: 200 });
          },
        }) as unknown as DurableObjectStub,
    } as unknown as DurableObjectNamespace,
    SESSION_JWT_SECRET: TEST_JWT_SECRET,
    MASTER_ENCRYPTION_KEY: 'test-master-key-32-chars-min-sec3-testing-key!',
  };
}

async function seedUser(db: D1Database, id: string, paperBalance = 10000): Promise<string> {
  await db
    .prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at, email_verified)
       VALUES (?, ?, ?, 'hash_x', 'user', datetime('now'), 1)`
    )
    .bind(id, `u_${id}`, `${id}@gmail.com`)
    .run();
  await ensureUserDefaults(db, id);
  await db
    .prepare(
      `UPDATE bot_configs SET bot_state = 'STOPPED', trading_mode = 'PAPER', trading_mode_selected = 1, paper_balance = ?, custom_paper_balance = ?, margin_pct = 10, trade_execution_mode = 'AUTO' WHERE user_id = ?`
    )
    .bind(paperBalance.toFixed(2), String(paperBalance), id)
    .run();
  return signJwt({ sub: id, username: `u_${id}`, role: 'user' }, TEST_JWT_SECRET);
}

beforeAll(async () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const migrationsDir = path.resolve(__dirname, '../../../../migrations');
  mf = createTestMiniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok"); } }',
    d1Databases: { DB: 'test-sec3-db' },
  });
  rawDb = await mf.getD1Database('DB');

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const f of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, f), 'utf8');
    const stmts = splitSqlStatements(sql);
    for (const st of stmts) {
      await rawDb.prepare(st).run();
    }
  }

  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('fapi.bitunix.com/api/v1/futures/market/tickers')) {
      const u = new URL(url);
      const sym = u.searchParams.get('symbols') || 'BTCUSDT';
      const px = MOCK_PRICES[sym] ?? 100;
      return new Response(
        JSON.stringify({
          code: 0,
          data: [{ symbol: sym, lastPrice: String(px), open: String(px * 0.99), high: String(px * 1.01), low: String(px * 0.98), quoteVol: '5000000' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('fapi.bitunix.com/api/v1/futures/market/depth')) {
      const u = new URL(url);
      const sym = u.searchParams.get('symbol') || 'BTCUSDT';
      const px = MOCK_PRICES[sym] ?? 100;
      return new Response(
        JSON.stringify({
          code: 0,
          data: {
            bids: [[String(px * 0.999), '1.2'], [String(px * 0.998), '2.5']],
            asks: [[String(px * 1.001), '1.1'], [String(px * 1.002), '2.2']],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('fapi.bitunix.com/api/v1/futures/market/kline')) {
      const u = new URL(url);
      const sym = u.searchParams.get('symbol') || 'BTCUSDT';
      const px = MOCK_PRICES[sym] ?? 100;
      const now = Date.now();
      return new Response(
        JSON.stringify({
          code: 0,
          data: Array.from({ length: 60 }, (_, idx) => ({
            time: now - (60 - idx) * 15 * 60_000,
            open: String(px * 0.999),
            high: String(px * 1.003),
            low: String(px * 0.997),
            close: String(px),
            baseVol: '1000',
          })),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('binance.com') || url.includes('bybit.com') || url.includes('okx.com')) {
      const symMatch = url.match(/symbol=([A-Z0-9]+)/);
      const sym = symMatch?.[1] || 'BTCUSDT';
      const px = MOCK_PRICES[sym] ?? 100;
      if (url.includes('/klines')) {
        return new Response(JSON.stringify(makeFakeKlines(px)), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/depth')) {
        return new Response(
          JSON.stringify({
            bids: [[String(px * 0.999), '1.2'], [String(px * 0.998), '2.5']],
            asks: [[String(px * 1.001), '1.1'], [String(px * 1.002), '2.2']],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('ticker/price') || url.includes('ticker/24hr')) {
        return new Response(
          JSON.stringify({ symbol: sym, price: String(px), lastPrice: String(px), highPrice: String(px * 1.02), lowPrice: String(px * 0.98), priceChangePercent: '1.25', quoteVolume: '9000000' }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('arzdigital.com')) {
      return new Response('تتر <span>92,500</span> تومان', { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (url.includes('api.telegram.org')) {
      return new Response(JSON.stringify({ ok: true, result: { message_id: 303 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});

afterAll(async () => {
  fetchSpy?.mockRestore();
  await mf?.dispose();
});

describe('Section 3: Terminal Manual/Limit Orders, Partial Close, Order Lifecycle & Markets API', () => {
  it('1. LIMIT orders validate price & SL/TP direction, never fall through to MARKET, wake DO, and preserve market_type + margin_pct on fill', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec3_limit_user';
    const jwt = await seedUser(rawDb, uid, 10000);
    const beforeHits = doStartHits;

    // 1a. Missing limitPrice MUST return 400 (never execute MARKET!)
    const missingPxRes = await worker.fetch(
      new Request('https://example.com/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'LIMIT',
          marketType: 'FUTURES',
          leverage: 5,
          marginPct: 20,
          limitPrice: '',
          stopLoss: '79000',
          tp1: '84000',
        }),
      }),
      env
    );
    expect(missingPxRes.status).toBe(400);
    const openCountAfterBad = await rawDb
      .prepare(`SELECT COUNT(*) as c FROM trades WHERE user_id = ?`)
      .bind(uid)
      .first<{ c: number }>();
    expect(openCountAfterBad?.c).toBe(0);

    // 1b. Invalid SL >= limitPrice for LONG LIMIT must return 400
    const badSlRes = await worker.fetch(
      new Request('https://example.com/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'LIMIT',
          marketType: 'SPOT',
          leverage: 1,
          marginPct: 25,
          limitPrice: '80000',
          stopLoss: '81000',
          tp1: '88000',
        }),
      }),
      env
    );
    expect(badSlRes.status).toBe(400);

    // 1c. Valid SPOT LIMIT 25% queues pending_orders, wakes DO, and returns limit_price in /dashboard
    const okLimitRes = await worker.fetch(
      new Request('https://example.com/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'LIMIT',
          marketType: 'SPOT',
          leverage: 1,
          marginPct: 25,
          limitPrice: '80000',
          stopLoss: '76000',
          tp1: '88000',
        }),
      }),
      env
    );
    expect(okLimitRes.status).toBe(200);
    const okData = (await okLimitRes.json()) as { ok: boolean; pendingOrderId: string };
    expect(okData.ok).toBe(true);
    expect(okData.pendingOrderId).toBeTruthy();
    expect(doStartHits).toBeGreaterThan(beforeHits);

    const dashRes = await worker.fetch(
      new Request('https://example.com/api/trading/dashboard', {
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      env
    );
    expect(dashRes.status).toBe(200);
    const dashData = (await dashRes.json()) as {
      pendingOrders: Array<{ id: string; limit_price: string; market_type: string; margin_pct: number }>;
    };
    expect(dashData.pendingOrders.length).toBe(1);
    expect(dashData.pendingOrders[0]!.limit_price).toBe('80000');
    expect(dashData.pendingOrders[0]!.market_type).toBe('SPOT');
    expect(dashData.pendingOrders[0]!.margin_pct).toBe(25);

    // 1d. Guard: transient 0 price MUST NOT fill LONG LIMIT order!
    const origBtc = MOCK_PRICES.BTCUSDT ?? 85000;
    MOCK_PRICES.BTCUSDT = 0;
    await reconcileOpenPositionsForUser(env, uid);
    const stillPending = await rawDb
      .prepare(`SELECT status FROM pending_orders WHERE id = ?`)
      .bind(okData.pendingOrderId)
      .first<{ status: string }>();
    expect(stillPending?.status).toBe('PENDING');

    // 1e. Live price drops to target (79500 <= 80000) -> fills preserving SPOT + 25% ($2,500 margin!)
    MOCK_PRICES.BTCUSDT = 79500;
    const processed = await reconcileOpenPositionsForUser(env, uid);
    expect(processed).toBeGreaterThanOrEqual(1);

    const filledOrder = await rawDb
      .prepare(`SELECT status FROM pending_orders WHERE id = ?`)
      .bind(okData.pendingOrderId)
      .first<{ status: string }>();
    expect(filledOrder?.status).toBe('FILLED');

    const filledTrade = await rawDb
      .prepare(`SELECT market_type, leverage, margin_used, status FROM trades WHERE user_id = ? LIMIT 1`)
      .bind(uid)
      .first<{ market_type: string; leverage: number; margin_used: string; status: string }>();
    expect(filledTrade?.status).toBe('OPEN');
    expect(filledTrade?.market_type).toBe('SPOT');
    expect(filledTrade?.leverage).toBe(1);
    // Margin used MUST reflect 25% of $10,000 (~$2,500), NOT cfg default 10% ($1,000)!
    expect(Number(filledTrade?.margin_used)).toBeGreaterThan(2400);

    // 1f. Attempting to DELETE an already-FILLED order returns 404 and leaves status='FILLED'
    const delFilled = await worker.fetch(
      new Request(`https://example.com/api/trading/pending/${okData.pendingOrderId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      env
    );
    expect(delFilled.status).toBe(404);
    const checkStatus = await rawDb
      .prepare(`SELECT status FROM pending_orders WHERE id = ?`)
      .bind(okData.pendingOrderId)
      .first<{ status: string }>();
    expect(checkStatus?.status).toBe('FILLED');

    MOCK_PRICES.BTCUSDT = origBtc;
  });

  it('2. POST /positions/:id/partial-close executes fractional close (50%), credits paper balance + ledger, then closes remainder cleanly', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec3_partial_user';
    const jwt = await seedUser(rawDb, uid, 10000);
    MOCK_PRICES.ETHUSDT = 2500;

    // Open a manual MARKET trade with 20% ($2,000) & 5x leverage
    const openRes = await worker.fetch(
      new Request('https://example.com/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'ETHUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          marginMode: 'CROSS',
          leverage: 5,
          marginPct: 20,
          stopLoss: '2350',
          tp1: '2750',
        }),
      }),
      env
    );
    expect(openRes.status).toBe(200);
    const openJson = (await openRes.json()) as { ok: boolean; tradeId: string };
    expect(openJson.ok).toBe(true);
    expect(openJson.tradeId).toBeTruthy();

    // Check marginMode saved as CROSS
    const cfgRow = await rawDb
      .prepare(`SELECT margin_mode, paper_balance FROM bot_configs WHERE user_id = ?`)
      .bind(uid)
      .first<{ margin_mode: string; paper_balance: string }>();
    expect(cfgRow?.margin_mode).toBe('CROSS');
    const balAfterOpen = Number(cfgRow?.paper_balance);
    expect(balAfterOpen).toBeLessThan(8100);

    // Invalid partial close pct -> 400
    const badPctRes = await worker.fetch(
      new Request(`https://example.com/api/trading/positions/${openJson.tradeId}/partial-close`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ closePct: 5 }),
      }),
      env
    );
    expect(badPctRes.status).toBe(400);

    // Move ETH price up 10% -> $2750, partial close 50%
    MOCK_PRICES.ETHUSDT = 2750;
    const partRes = await worker.fetch(
      new Request(`https://example.com/api/trading/positions/${openJson.tradeId}/partial-close`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ closePct: 50 }),
      }),
      env
    );
    expect(partRes.status).toBe(200);
    const partJson = (await partRes.json()) as {
      ok: boolean;
      fullyClosed: boolean;
      closedPct: number;
      remainingQty: string;
      chunkPnl: number;
    };
    expect(partJson.ok).toBe(true);
    expect(partJson.fullyClosed).toBe(false);
    expect(partJson.closedPct).toBe(50);
    expect(partJson.chunkPnl).toBeGreaterThan(400);
    expect(Number(partJson.remainingQty)).toBeGreaterThan(1.5);

    const midTrade = await rawDb
      .prepare(`SELECT status, remaining_quantity, realized_pnl FROM trades WHERE id = ?`)
      .bind(openJson.tradeId)
      .first<{ status: string; remaining_quantity: string; realized_pnl: string }>();
    expect(midTrade?.status).toBe('OPEN');
    expect(Number(midTrade?.realized_pnl)).toBeGreaterThan(400);

    const ledgerPart = await rawDb
      .prepare(`SELECT event_type, amount_usd FROM wallet_ledger WHERE user_id = ? AND event_type = 'PARTIAL_CLOSE'`)
      .bind(uid)
      .first<{ event_type: string; amount_usd: number }>();
    expect(ledgerPart?.event_type).toBe('PARTIAL_CLOSE');
    expect(Number(ledgerPart?.amount_usd)).toBeGreaterThan(400);

    // Close remaining 100% via partial-close endpoint
    const fullRes = await worker.fetch(
      new Request(`https://example.com/api/trading/positions/${openJson.tradeId}/partial-close`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ closePct: 100 }),
      }),
      env
    );
    expect(fullRes.status).toBe(200);
    const fullJson = (await fullRes.json()) as { ok: boolean; fullyClosed: boolean; realizedPnl: number };
    expect(fullJson.ok).toBe(true);
    expect(fullJson.fullyClosed).toBe(true);
    expect(fullJson.realizedPnl).toBeGreaterThan(800);

    const endTrade = await rawDb
      .prepare(`SELECT status, remaining_quantity FROM trades WHERE id = ?`)
      .bind(openJson.tradeId)
      .first<{ status: string; remaining_quantity: string }>();
    expect(endTrade?.status).toBe('CLOSED');
    expect(Number(endTrade?.remaining_quantity)).toBe(0);
  });

  it('3. SPOT SHORT rejected, pending order DELETE cancels PENDING cleanly, Market Overview & Alerts & USDT-IRT rate work', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec3_market_user';
    const jwt = await seedUser(rawDb, uid, 5000);

    // SPOT SHORT rejected with 400
    const spotShort = await worker.fetch(
      new Request('https://example.com/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'SOLUSDT',
          direction: 'SHORT',
          orderType: 'MARKET',
          marketType: 'SPOT',
          leverage: 1,
          stopLoss: '180',
          tp1: '130',
        }),
      }),
      env
    );
    expect(spotShort.status).toBe(400);

    // Queue SOL LIMIT & cancel cleanly via DELETE
    const limRes = await worker.fetch(
      new Request('https://example.com/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'SOLUSDT',
          direction: 'LONG',
          orderType: 'LIMIT',
          marketType: 'FUTURES',
          leverage: 5,
          limitPrice: '145',
          stopLoss: '138',
          tp1: '165',
        }),
      }),
      env
    );
    const limJson = (await limRes.json()) as { pendingOrderId: string };
    expect(limJson.pendingOrderId).toBeTruthy();

    const delOk = await worker.fetch(
      new Request(`https://example.com/api/trading/pending/${limJson.pendingOrderId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      env
    );
    expect(delOk.status).toBe(200);

    // Market overview for memecoin PEPEUSDT
    const ovRes = await worker.fetch(
      new Request('https://example.com/api/trading/market/overview?symbol=PEPEUSDT&timeframe=15m', {
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      env
    );
    expect(ovRes.status).toBe(200);
    const ovJson = (await ovRes.json()) as { market24h: { symbol: string }; candles: unknown[] };
    expect(ovJson.market24h.symbol).toBe('PEPEUSDT');
    expect(ovJson.candles.length).toBeGreaterThan(10);

    // Public USDT-IRT rate endpoint
    const irtRes = await worker.fetch(new Request('https://example.com/api/public/usdt-irt-rate'), env);
    expect(irtRes.status).toBe(200);
    const irtJson = (await irtRes.json()) as { usdtIrt: number };
    expect(irtJson.usdtIrt).toBeGreaterThan(30_000);
  });
});
