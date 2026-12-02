import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import { executeSignalForUser } from '../engine/executor.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { invalidateLiveTicksCache } from '../routes/trading.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let rawDb: D1Database;
let fetchSpy: { mockRestore: () => void };

const MOCK_PRICES: Record<string, number> = {
  BTCUSDT: 85000,
  ETHUSDT: 2800,
  SOLUSDT: 160,
  BNBUSDT: 600,
};


function makeFakeKlines(closePx: number, count = 60): unknown[] {
  const now = Date.now();
  return Array.from({ length: count }, (_, idx) => {
    const openTs = now - (count - idx) * 15 * 60_000;
    const c = closePx * (1 + Math.sin(idx * 0.2) * 0.002);
    return [
      openTs,
      (c * 0.999).toFixed(6),
      (c * 1.003).toFixed(6),
      (c * 0.997).toFixed(6),
      c.toFixed(6),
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

const TEST_JWT_SECRET = 'test-jwt-secret-key-min-32-chars-for-sec2-testing';

function buildMockEnv(db: D1Database): Env {
  return {
    DB: db,
    TRADING_BOT_DO: {
      idFromName: () => ({ toString: () => 'global-coordinator' } as DurableObjectId),
      get: () => ({ fetch: async () => new Response('{"ok":true}', { status: 200 }) } as unknown as DurableObjectStub),
    } as unknown as DurableObjectNamespace,
    SESSION_JWT_SECRET: TEST_JWT_SECRET,
    MASTER_ENCRYPTION_KEY: 'test-master-key-32-chars-min-sec2-testing-key!',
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
      `UPDATE bot_configs SET bot_state = 'RUNNING_PAPER', trading_mode = 'PAPER', trading_mode_selected = 1, paper_balance = ?, custom_paper_balance = ?, trade_execution_mode = 'AUTO' WHERE user_id = ?`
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
    d1Databases: { DB: 'test-sec2-db' },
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
    if (url.includes('binance.com') || url.includes('bybit.com') || url.includes('okx.com')) {
      const symMatch = url.match(/symbol=([A-Z0-9]+)/);
      const sym = symMatch?.[1] || 'BTCUSDT';
      const px = MOCK_PRICES[sym] ?? 100;
      if (url.includes('/klines')) {
        return new Response(JSON.stringify(makeFakeKlines(px)), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('ticker/price') || url.includes('ticker/24hr')) {
        return new Response(
          JSON.stringify({ symbol: sym, price: String(px), lastPrice: String(px), priceChangePercent: '1.25', quoteVolume: '9000000' }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('dexscreener.com')) {
      const mockPair = {
        chainId: 'solana',
        dexId: 'raydium',
        pairAddress: 'pair_mock_1',
        baseToken: { address: 'SoMockToken11111111111111111111111111111111', symbol: 'MOCK', name: 'Mock Token' },
        priceUsd: '1.20',
        liquidity: { usd: 150000 },
      };
      if (url.includes('/tokens/v1/')) {
        return new Response(JSON.stringify([mockPair]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ pairs: [mockPair] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('api.telegram.org')) {
      return new Response(JSON.stringify({ ok: true, result: { message_id: 202 } }), {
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

describe('Section 2: Pro Mode Actions, Multi-Engine Stop/Kill-Switch, TP/SL Validation & Popups', () => {
  it('1. PATCH /positions/:id/tpsl validates direction ordering, permits breakeven SL, clears TP2/TP3 when null, and invalidates cache', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec2_tpsl_user';
    const token = await seedUser(rawDb, uid, 10000);

    const openRes = await executeSignalForUser(
      env,
      uid,
      {
        symbol: 'BTCUSDT',
        direction: 'LONG',
        timeframe: '15m',
        price: '85000',
        stopLoss: '83000',
        leverage: 5,
        tp1: '87000',
        tp2: '89000',
        tp3: '91000',
      },
      { strategyKey: 'dollarino_v01' }
    );
    expect(openRes.ok).toBe(true);
    const tradeId = openRes.tradeId!;

    // Reject LONG SL >= TP1
    const badSlRes = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/trading/positions/${tradeId}/tpsl`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ stopLoss: '88000', tp1: '87000' }),
      }),
      env
    );
    expect(badSlRes.status).toBe(400);

    // Reject TP2 <= TP1
    const badTp2Res = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/trading/positions/${tradeId}/tpsl`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ stopLoss: '84000', tp1: '87000', tp2: '86500' }),
      }),
      env
    );
    expect(badTp2Res.status).toBe(400);

    // Allow trailing/breakeven SL >= entry (still < TP1), AND clear tp2/tp3 via null
    const goodRes = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/trading/positions/${tradeId}/tpsl`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ stopLoss: '85500', tp1: '88000', tp2: null, tp3: null }),
      }),
      env
    );
    expect(goodRes.status).toBe(200);

    const row = await rawDb
      .prepare('SELECT current_stop_loss, tp1, tp2, tp3 FROM trades WHERE id = ?')
      .bind(tradeId)
      .first<{ current_stop_loss: string; tp1: string; tp2: string | null; tp3: string | null }>();
    expect(row?.current_stop_loss).toBe('85500');
    expect(row?.tp1).toBe('88000');
    expect(row?.tp2).toBeNull();
    expect(row?.tp3).toBeNull();
  });

  it('2. POST /bot/stop (settleOpen: true) & POST /bot/kill-switch settle CEX, DEX, Copy V2, Perp & pending orders atomically', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec2_stop_kill_user';
    const token = await seedUser(rawDb, uid, 10000);

    // Open 1 CEX trade via executor (debits margin + open fee)
    const cexOpen = await executeSignalForUser(
      env,
      uid,
      {
        symbol: 'ETHUSDT',
        direction: 'LONG',
        timeframe: '15m',
        price: '2800',
        stopLoss: '2700',
        leverage: 5,
        tp1: '2950',
      },
      { strategyKey: 'dollarino_v01' }
    );
    expect(cexOpen.ok).toBe(true);

    // Insert 1 PAPER DEX trade ($200 margin) + 1 PAPER Copy V2 trade ($150 margin) + debit paper_balance for them
    await rawDb
      .prepare(`UPDATE bot_configs SET paper_balance = CAST(CAST(paper_balance AS REAL) - 350 AS TEXT) WHERE user_id = ?`)
      .bind(uid)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO dex_trades (id, user_id, chain_id, dex_id, pair_address, token_address, token_symbol, direction, amount_usd, token_qty, entry_price_usd, tx_hash, status)
         VALUES ('dex_sec2_1', ?, 'solana', 'raydium', 'pair_mock_1', 'SoMockToken11111111111111111111111111111111', 'MOCK', 'BUY', 200, 200, 1.00, 'paper_sim_dex_sec2', 'OPEN')`
      )
      .bind(uid)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO copy_positions_v2 (id, user_id, rule_id, trader_kind, trader_id, trader_label, execution_mode, chain_id, dex_name, token_address, token_symbol, token_name, direction, margin_usd, entry_price_usd, current_price_usd, qty_tokens, remaining_pct, status, tx_hash)
         VALUES ('cp_sec2_1', ?, 'rule_1', 'WHALE_WALLET', 'wh_1', 'Whale Alpha', 'PAPER_SIMULATOR', 'solana', 'raydium', 'SoMockToken11111111111111111111111111111111', 'MOCK', 'Mock Token', 'BUY', 150, 1.00, 1.20, 150, 100, 'OPEN', 'paper_sim_cp_sec2')`
      )
      .bind(uid)
      .run();

    // Stop Bot with settleOpen: true -> must close all 3 across CEX, DEX & Copy V2!
    const stopRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/bot/stop', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ settleOpen: true }),
      }),
      env
    );
    expect(stopRes.status).toBe(200);
    const stopBody = (await stopRes.json()) as {
      ok: boolean;
      settlement: { positionsSettledOnStop: number };
    };
    expect(stopBody.ok).toBe(true);
    expect(stopBody.settlement.positionsSettledOnStop).toBe(3);

    const openRemCex = await rawDb.prepare(`SELECT COUNT(*) as c FROM trades WHERE user_id = ? AND status = 'OPEN'`).bind(uid).first<{ c: number }>();
    const openRemDex = await rawDb.prepare(`SELECT COUNT(*) as c FROM dex_trades WHERE user_id = ? AND status = 'OPEN'`).bind(uid).first<{ c: number }>();
    const openRemCopy = await rawDb.prepare(`SELECT COUNT(*) as c FROM copy_positions_v2 WHERE user_id = ? AND status = 'OPEN'`).bind(uid).first<{ c: number }>();
    expect(openRemCex?.c).toBe(0);
    expect(openRemDex?.c).toBe(0);
    expect(openRemCopy?.c).toBe(0);

    // Balance after settling profitable DEX (+20% on $200 = +$40) & Copy (+20% on $150 = +$30) - small CEX fees should exceed $10,000!
    const balAfterStop = await rawDb.prepare(`SELECT CAST(paper_balance AS REAL) as b FROM bot_configs WHERE user_id = ?`).bind(uid).first<{ b: number }>();
    expect(balAfterStop!.b).toBeGreaterThan(10050);

    // Now test KILL SWITCH across pending orders + PENDING_SIGN dex + OPEN dex + OPEN copy + OPEN perp!
    await rawDb
      .prepare(`UPDATE bot_configs SET bot_state = 'RUNNING_PAPER', paper_balance = '10000' WHERE user_id = ?`)
      .bind(uid)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO pending_orders (id, user_id, mode, exchange_provider, symbol, strategy_key, direction, order_type, price, quantity, leverage, stop_loss, tp1, status)
         VALUES ('po_kill_1', ?, 'PAPER', 'paper', 'BTCUSDT', 'dollarino_v01', 'LONG', 'LIMIT', '80000', '0.01', 5, '78000', '84000', 'PENDING')`
      )
      .bind(uid)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO dex_trades (id, user_id, chain_id, dex_id, pair_address, token_address, token_symbol, direction, amount_usd, token_qty, entry_price_usd, tx_hash, status)
         VALUES ('dex_kill_open', ?, 'solana', 'raydium', 'pair_mock_1', 'SoMockToken11111111111111111111111111111111', 'MOCK', 'BUY', 100, 100, 1.00, 'paper_sim_dex_k', 'OPEN'),
                ('dex_kill_pending', ?, 'solana', 'raydium', 'pair_mock_1', 'SoMockToken11111111111111111111111111111111', 'MOCK', 'BUY', 100, 100, 1.00, NULL, 'PENDING_SIGN')`
      )
      .bind(uid, uid)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO perp_dex_orders (id, user_id, venue, symbol, side, leverage, margin_usd, entry_price, execution_kind, status)
         VALUES ('perp_kill_1', ?, 'hyperliquid', 'SOLUSDT', 'LONG', 5, 100, 160, 'PAPER', 'SUBMITTED')`
      )
      .bind(uid)
      .run();

    const killRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/bot/kill-switch', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(killRes.status).toBe(200);
    const killBody = (await killRes.json()) as { ok: boolean; closedCount: number };
    expect(killBody.ok).toBe(true);
    expect(killBody.closedCount).toBe(2); // 1 OPEN dex + 1 SUBMITTED perp

    const pendingLeft = await rawDb.prepare(`SELECT COUNT(*) as c FROM pending_orders WHERE user_id = ? AND status = 'PENDING'`).bind(uid).first<{ c: number }>();
    const dexPendingLeft = await rawDb.prepare(`SELECT COUNT(*) as c FROM dex_trades WHERE user_id = ? AND status = 'PENDING_SIGN'`).bind(uid).first<{ c: number }>();
    const dexOpenLeft = await rawDb.prepare(`SELECT COUNT(*) as c FROM dex_trades WHERE user_id = ? AND status = 'OPEN'`).bind(uid).first<{ c: number }>();
    const perpOpenLeft = await rawDb.prepare(`SELECT COUNT(*) as c FROM perp_dex_orders WHERE user_id = ? AND status NOT IN ('CLOSED', 'CANCELLED')`).bind(uid).first<{ c: number }>();
    expect(pendingLeft?.c).toBe(0);
    expect(dexPendingLeft?.c).toBe(0);
    expect(dexOpenLeft?.c).toBe(0);
    expect(perpOpenLeft?.c).toBe(0);
  });

  it('3. Popups appear on /dashboard, disappear immediately after POST /popups/:id/ack, and notifications clear on read', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec2_popup_user';
    const token = await seedUser(rawDb, uid, 10000);

    await rawDb
      .prepare(
        `INSERT INTO user_popup_messages (id, title_fa, body_fa, severity, target_scope, target_user_id, dismissible, is_active)
         VALUES ('pop_sec2_1', 'اعلان مهم بخش ۲', 'تست پاپ‌آپ واقعی', 'INFO', 'USER', ?, 1, 1)`
      )
      .bind(uid)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO notifications (id, user_id, category, title, body, is_read)
         VALUES ('ntf_sec2_1', ?, 'SYSTEM', 'تیتر تست', 'متن اعلان تست', 0)`
      )
      .bind(uid)
      .run();

    invalidateLiveTicksCache(rawDb, uid);

    const dash1 = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(dash1.status).toBe(200);
    const d1 = (await dash1.json()) as { pendingPopups: Array<{ id: string }> };
    expect(d1.pendingPopups.some((p) => p.id === 'pop_sec2_1')).toBe(true);

    const ackRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/popups/pop_sec2_1/ack', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(ackRes.status).toBe(200);

    // Subsequent dashboard fetch must NOT serve stale cached popup
    const dash2 = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    const d2 = (await dash2.json()) as { pendingPopups: Array<{ id: string }> };
    expect(d2.pendingPopups.some((p) => p.id === 'pop_sec2_1')).toBe(false);

    // Notifications unread -> read
    const n1 = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/notifications', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(((await n1.json()) as { unread: number }).unread).toBe(1);

    await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/notifications/read', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );

    const n2 = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/notifications', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(((await n2.json()) as { unread: number }).unread).toBe(0);
  });
});
