import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  priceDecimalsFor,
  strategyOutputToDollarinoSignal,
  validateSignalDirectionLevels,
  type Candle,
} from '@dollarino/core';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import { TradingBotCoordinator } from '../engine/bot-do.js';
import { executeSignalForUser } from '../engine/executor.js';
import type { Env } from '../env.js';
import { PaperExchangeAdapter } from '../exchanges/paper.js';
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
  XRPUSDT: 2.5,
  DOGEUSDT: 0.2,
  PEPEUSDT: 0.00001234,
};


function makeMeteredDb(inner: D1Database) {
  let prepareCount = 0;
  const sqlLog: string[] = [];

  function wrapStmt(stmt: D1PreparedStatement, sql: string): D1PreparedStatement {
    return new Proxy(stmt, {
      get(target, prop, receiver) {
        if (prop === 'bind') {
          return (...vals: unknown[]) => wrapStmt(target.bind(...vals), sql);
        }
        if (prop === 'first' || prop === 'all' || prop === 'run' || prop === 'raw') {
          return async (...args: unknown[]) => {
            sqlLog.push(sql);
            const fn = target[prop] as (...a: unknown[]) => Promise<unknown>;
            return fn.apply(target, args);
          };
        }
        const v = Reflect.get(target, prop, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
  }

  const db = new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === 'prepare') {
        return (sql: string) => {
          prepareCount++;
          return wrapStmt(target.prepare(sql), sql);
        };
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });

  return {
    db,
    reset() {
      prepareCount = 0;
      sqlLog.length = 0;
    },
    stats() {
      return { prepareCount, sqlCount: sqlLog.length };
    },
  };
}

function makeEnv(dbInstance: D1Database): Env {
  return {
    DB: dbInstance,
    TRADING_BOT_DO: {
      idFromName: (n: string) => n as unknown as DurableObjectId,
      get: () =>
        ({
          fetch: async () => new Response('{"ok":true}'),
        }) as unknown as DurableObjectStub,
    } as unknown as DurableObjectNamespace,
    SESSION_JWT_SECRET: 'section1-regression-secret-2026',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ALLOW_LIVE_TRADING: 'true',
    TELEGRAM_BOT_TOKEN: '999999:SEC1_TEST_TOKEN',
    PUBLIC_WEB_URL: 'https://dollarino.pages.dev',
  };
}

function buildMockKlinesResponse(symbol: string, limit = 120) {
  const base = MOCK_PRICES[symbol] ?? 100;
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  const rows: unknown[] = [];
  for (let i = 0; i < limit; i++) {
    const t = now - (limit - i) * 15 * 60_000;
    const p = base * (0.98 + (i / limit) * 0.02);
    rows.push([t, String(p * 0.999), String(p * 1.002), String(p * 0.998), String(p), '125000']);
  }
  return rows;
}

describe('Section 1 Regression Suite: Atomic Demo Accounting, MY_AI Guard, MANUAL_CONFIRM & Sub-$0.001 Precision', () => {
  beforeAll(async () => {
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('fapi.bitunix.com/api/v1/futures/market/tickers')) {
        const u = new URL(url);
        const sym = u.searchParams.get('symbols') || 'BTCUSDT';
        const px = MOCK_PRICES[sym] ?? 100;
        return new Response(
          JSON.stringify({ code: 0, data: [{ symbol: sym, lastPrice: String(px), open: String(px * 0.99), high: String(px * 1.01), low: String(px * 0.98), quoteVol: '5000000' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('binance.com') && url.includes('ticker/price')) {
        const u = new URL(url);
        const sym = u.searchParams.get('symbol') || 'BTCUSDT';
        const px = MOCK_PRICES[sym] ?? 100;
        return new Response(JSON.stringify({ symbol: sym, price: String(px) }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('binance.com') && url.includes('klines')) {
        const u = new URL(url);
        const sym = u.searchParams.get('symbol') || 'BTCUSDT';
        return new Response(JSON.stringify(buildMockKlinesResponse(sym, 140)), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('api.telegram.org')) {
        return new Response(JSON.stringify({ ok: true, result: { message_id: 101 } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    });

    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'dollarino-sec1-db' },
    });
    rawDb = await mf.getD1Database('DB');

    const here = path.dirname(fileURLToPath(import.meta.url));
    const migDir = path.resolve(here, '../../../../migrations');
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
      for (const stmt of splitSqlStatements(sql)) {
        await rawDb.prepare(stmt).run();
      }
    }
  });

  afterAll(async () => {
    fetchSpy?.mockRestore();
    await mf?.dispose();
  });

  it('1. Serializes concurrent PAPER trade entries, prevents slot-cap burst & preserves paper_balance + margin_used === $10,000', async () => {
    const uid = 'usr_sec1_concurrent';
    await rawDb.prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at)
       VALUES (?, 'sec1_conc', 'sec1_conc@dollarino.test', 'hash', 'user', datetime('now'))`
    ).bind(uid).run();
    await ensureUserDefaults(rawDb, uid);
    await rawDb.prepare(
      `UPDATE bot_configs
       SET bot_state = 'RUNNING_PAPER',
           trading_mode = 'PAPER',
           trading_mode_selected = 1,
           trade_execution_mode = 'AUTO',
           paper_balance = '10000.00',
           custom_paper_balance = 10000,
           margin_pct = 10,
           max_open_positions = 4,
           max_leverage = 5,
           daily_max_loss_pct = 50
       WHERE user_id = ?`
    ).bind(uid).run();

    const env = makeEnv(rawDb);
    const symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT'] as const;

    const results = await Promise.all(
      symbols.map((sym) => {
        const px = MOCK_PRICES[sym]!;
        return executeSignalForUser(
          env,
          uid,
          {
            symbol: sym,
            direction: 'LONG',
            timeframe: '15m',
            price: String(px),
            stopLoss: String(px * 0.97),
            leverage: 5,
            tp1: String(px * 1.03),
          },
          { strategyKey: 'dollarino_v01' }
        );
      })
    );

    const succeeded = results.filter((r) => r.ok);
    expect(succeeded.length).toBe(4);

    const openTrades = await rawDb
      .prepare(`SELECT symbol, margin_used, fees_paid FROM trades WHERE user_id = ? AND status = 'OPEN'`)
      .bind(uid)
      .all<{ symbol: string; margin_used: string; fees_paid: string }>();
    expect(openTrades.results.length).toBe(4);

    const sumMargin = openTrades.results.reduce((acc, t) => acc + Number(t.margin_used), 0);
    const sumFees = openTrades.results.reduce((acc, t) => acc + Number(t.fees_paid || 0), 0);
    const cfg = await rawDb
      .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
      .bind(uid)
      .first<{ paper_balance: string }>();
    const freeBal = Number(cfg?.paper_balance ?? 0);

    // Exact accounting conservation: free + locked margin + entry fees === initial $10,000
    expect(sumMargin).toBeGreaterThan(3950);
    expect(sumMargin).toBeLessThanOrEqual(4000);
    expect(sumMargin + freeBal + sumFees).toBeCloseTo(10000, 1);

    const ledgerRows = await rawDb
      .prepare(`SELECT event_type, amount_usd FROM wallet_ledger WHERE user_id = ?`)
      .bind(uid)
      .all<{ event_type: string; amount_usd: number }>();
    expect(ledgerRows.results.length).toBe(4);
    expect(ledgerRows.results.every((r) => r.event_type === 'TRADE_OPEN' && r.amount_usd < 0)).toBe(true);
  });

  it('2. Exposes myAiTrained=false on dashboard and blocks untrained MY_AI from opening trades in Bot DO', async () => {
    const uid = 'usr_sec1_untrained_myai';
    await rawDb.prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at)
       VALUES (?, 'sec1_myai', 'sec1_myai@dollarino.test', 'hash', 'user', datetime('now'))`
    ).bind(uid).run();
    await ensureUserDefaults(rawDb, uid);
    await rawDb.prepare(
      `UPDATE bot_configs
       SET bot_state = 'RUNNING_PAPER',
           trading_mode = 'PAPER',
           trading_mode_selected = 1,
           paper_balance = '10000.00'
       WHERE user_id = ?`
    ).bind(uid).run();

    const env = makeEnv(rawDb);
    const token = await signJwt({ sub: uid, username: 'sec1_myai', role: 'user' }, env.SESSION_JWT_SECRET);

    // Toggle MY_AI on via API (creates untrained user_ai_agents row with last_trained_at = NULL)
    const toggleRes = await worker.fetch(
      new Request('https://test.local/api/trading/engines/toggle', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ engine: 'MY_AI', enabled: true }),
      }),
      env
    );
    expect(toggleRes.status).toBe(200);

    const dashRes = await worker.fetch(
      new Request('https://test.local/api/trading/dashboard', {
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(dashRes.status).toBe(200);
    const dashJson = (await dashRes.json()) as { myAiTrained?: boolean };
    expect(dashJson.myAiTrained).toBe(false);

    // Instantiate TradingBotCoordinator with in-memory storage mock and runUserTick
    const storageMap = new Map<string, unknown>();
    const doState = {
      storage: {
        get: async (k: string) => storageMap.get(k),
        put: async (k: string, v: unknown) => {
          storageMap.set(k, v);
        },
        delete: async (k: string) => storageMap.delete(k),
        getAlarm: async () => null,
        setAlarm: async () => {},
      },
    } as unknown as DurableObjectState;
    const coordinator = new TradingBotCoordinator(doState, env);
    await (coordinator as unknown as { runUserTick: (userId: string) => Promise<void> }).runUserTick(uid);

    const tradesCount = await rawDb
      .prepare(`SELECT COUNT(*) AS cnt FROM trades WHERE user_id = ?`)
      .bind(uid)
      .first<{ cnt: number }>();
    expect(Number(tradesCount?.cnt || 0)).toBe(0);
  });

  it('3. Queues autonomous entries as PENDING_CONFIRM in MANUAL_CONFIRM mode and executes once via POST /signals/:id/confirm', async () => {
    const uid = 'usr_sec1_manual_confirm';
    await rawDb.prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at)
       VALUES (?, 'sec1_mconf', 'sec1_mconf@dollarino.test', 'hash', 'user', datetime('now'))`
    ).bind(uid).run();
    await ensureUserDefaults(rawDb, uid);
    await rawDb.prepare(
      `UPDATE bot_configs
       SET bot_state = 'RUNNING_PAPER',
           trading_mode = 'PAPER',
           trading_mode_selected = 1,
           trade_execution_mode = 'MANUAL_CONFIRM',
           paper_balance = '10000.00',
           margin_pct = 10,
           max_leverage = 5
       WHERE user_id = ?`
    ).bind(uid).run();

    const env = makeEnv(rawDb);
    const token = await signJwt({ sub: uid, username: 'sec1_mconf', role: 'user' }, env.SESSION_JWT_SECRET);

    // Autonomous signal WITHOUT manualConfirmed must NOT auto-open in PAPER MANUAL_CONFIRM mode
    const autoRes = await executeSignalForUser(
      env,
      uid,
      {
        symbol: 'BTCUSDT',
        direction: 'LONG',
        timeframe: '15m',
        price: '85000',
        stopLoss: '83000',
        leverage: 5,
        tp1: '87500',
      },
      { strategyKey: 'dollarino_v01' }
    );
    expect(autoRes.ok).toBe(false);
    expect(autoRes.error).toContain('MANUAL_CONFIRM_REQUIRED');

    const pendingSig = await rawDb
      .prepare(`SELECT id, status FROM signals WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`)
      .bind(uid)
      .first<{ id: string; status: string }>();
    expect(pendingSig?.status).toBe('PENDING_CONFIRM');

    // Confirm via HTTP route
    const confRes = await worker.fetch(
      new Request(`https://test.local/api/trading/signals/${pendingSig!.id}/confirm`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(confRes.status).toBe(200);
    const confJson = (await confRes.json()) as { ok: boolean; tradeId?: string };
    expect(confJson.ok).toBe(true);
    expect(confJson.tradeId).toBeTruthy();

    // Idempotent second confirm must NOT double-open
    const confAgainRes = await worker.fetch(
      new Request(`https://test.local/api/trading/signals/${pendingSig!.id}/confirm`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(confAgainRes.status).toBe(200);
    const confAgainJson = (await confAgainRes.json()) as { alreadyExecuted?: boolean };
    expect(confAgainJson.alreadyExecuted).toBe(true);

    const openCount = await rawDb
      .prepare(`SELECT COUNT(*) AS cnt FROM trades WHERE user_id = ? AND status = 'OPEN'`)
      .bind(uid)
      .first<{ cnt: number }>();
    expect(Number(openCount?.cnt || 0)).toBe(1);

    // Queue a second signal and dismiss it
    await executeSignalForUser(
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
    const secondSig = await rawDb
      .prepare(`SELECT id FROM signals WHERE user_id = ? AND status = 'PENDING_CONFIRM' LIMIT 1`)
      .bind(uid)
      .first<{ id: string }>();
    expect(secondSig?.id).toBeTruthy();

    const dismissRes = await worker.fetch(
      new Request(`https://test.local/api/trading/signals/${secondSig!.id}/dismiss`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(dismissRes.status).toBe(200);
    const dismissedRow = await rawDb
      .prepare(`SELECT status FROM signals WHERE id = ?`)
      .bind(secondSig!.id)
      .first<{ status: string }>();
    expect(dismissedRow?.status).toBe('DISMISSED');
  });

  it('4. Preserves sub-$0.001 precision on PEPEUSDT signals and accounts partial-TP + DEX margin in PaperExchangeAdapter', async () => {
    expect(priceDecimalsFor(0.00001234)).toBeGreaterThanOrEqual(8);
    const sig = strategyOutputToDollarinoSignal(
      'PEPEUSDT',
      '15m',
      5,
      {
        timestamp: Date.now(),
        closeTime: Date.now(),
        signal: 'LONG',
        trend: 'BULLISH',
        price: 0.00001234,
        stopLoss: 0.0000119,
        tp1: 0.00001271,
        tp2: 0.00001308,
        tp3: 0.00001357,
        atr: 0.0000008,
        rsi: 55,
        reason: 'PEPE breakout',
      }
    );
    expect(sig).not.toBeNull();
    expect(sig!.tp1).not.toBe(sig!.tp2);
    expect(sig!.tp2).not.toBe(sig!.tp3);
    expect(
      validateSignalDirectionLevels(
        sig!.direction,
        Number(sig!.price),
        Number(sig!.stopLoss),
        Number(sig!.tp1),
        sig!.tp2 ? Number(sig!.tp2) : undefined,
        sig!.tp3 ? Number(sig!.tp3) : undefined
      )
    ).toEqual({ valid: true });

    // PaperExchangeAdapter proportional remaining_quantity + DEX margin
    const uid = 'usr_sec1_adapter_bal';
    await rawDb.prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at)
       VALUES (?, 'sec1_adap', 'sec1_adap@dollarino.test', 'hash', 'user', datetime('now'))`
    ).bind(uid).run();
    await ensureUserDefaults(rawDb, uid);
    await rawDb.prepare(`UPDATE bot_configs SET paper_balance = '8500.00' WHERE user_id = ?`).bind(uid).run();
    await rawDb.prepare(
      `INSERT INTO trades (id, user_id, mode, exchange_provider, strategy_key, market_type, symbol, direction, leverage, entry_price, initial_quantity, remaining_quantity, margin_used, initial_stop_loss, current_stop_loss, tp1, client_id, status)
       VALUES ('tr_partial', ?, 'PAPER', 'paper', 'dollarino_v01', 'FUTURES', 'BTCUSDT', 'LONG', 5, '85000', '1', '0.5', '1000', '82000', '82000', '88000', 'cli_tr_partial', 'OPEN')`
    ).bind(uid).run();
    await rawDb.prepare(
      `INSERT INTO dex_trades (id, user_id, chain_id, dex_id, pair_address, token_address, token_symbol, direction, amount_usd, token_qty, entry_price_usd, wallet_address, tx_hash, status)
       VALUES ('dex_p1', ?, 'solana', 'raydium', 'p1', 'tok1', 'BONK', 'BUY', 250, 1000, 0.25, 'PAPER_SIMULATOR', 'PAPER_1', 'OPEN')`
    ).bind(uid).run();

    const adapter = new PaperExchangeAdapter(rawDb, uid);
    const bal = await adapter.getBalance();
    expect(Number(bal.free)).toBeCloseTo(8500, 2);
    // 1000 * (0.5/1) + 250 = 750
    expect(Number(bal.used)).toBeCloseTo(750, 2);
    expect(Number(bal.total)).toBeCloseTo(9250, 2);
  });

  it('5. Returns liveAccounting on /live-ticks with 0 repeat D1 reads, reflects locked equity in recommended-preview, and resets open paper positions on closeOpenPaper', async () => {
    const uid = 'usr_sec1_live_reset';
    await rawDb.prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at)
       VALUES (?, 'sec1_lreset', 'sec1_lreset@dollarino.test', 'hash', 'user', datetime('now'))`
    ).bind(uid).run();
    await ensureUserDefaults(rawDb, uid);
    await rawDb.prepare(
      `UPDATE bot_configs
       SET trading_mode = 'PAPER', trading_mode_selected = 1, paper_balance = '9000.00', custom_paper_balance = 10000
       WHERE user_id = ?`
    ).bind(uid).run();
    await rawDb.prepare(
      `INSERT INTO trades (id, user_id, mode, exchange_provider, strategy_key, market_type, symbol, direction, leverage, entry_price, initial_quantity, remaining_quantity, margin_used, initial_stop_loss, current_stop_loss, tp1, client_id, status)
       VALUES ('tr_open_reset', ?, 'PAPER', 'paper', 'dollarino_v01', 'FUTURES', 'BTCUSDT', 'LONG', 5, '85000', '0.1', '0.1', '1000', '82000', '82000', '88000', 'cli_tr_open_reset', 'OPEN')`
    ).bind(uid).run();

    const metered = makeMeteredDb(rawDb);
    const env = makeEnv(metered.db);
    const token = await signJwt({ sub: uid, username: 'sec1_lreset', role: 'user' }, env.SESSION_JWT_SECRET);
    invalidateLiveTicksCache(metered.db, uid);

    // Recommended preview uses effective walletTotalUsd ($9000 free + $1000 locked = $10,000), not just $9000
    const recRes = await worker.fetch(
      new Request('https://test.local/api/trading/config/recommended-preview?preset=balanced', {
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(recRes.status).toBe(200);
    const recJson = (await recRes.json()) as { capital: { effectiveCapitalUsd: number } };
    expect(recJson.capital.effectiveCapitalUsd).toBeCloseTo(10000, 1);

    // First /live-ticks?poll=1 populates cache and includes liveAccounting
    metered.reset();
    const lt1 = await worker.fetch(
      new Request('https://test.local/api/trading/live-ticks?poll=1', {
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(lt1.status).toBe(200);
    const lt1Json = (await lt1.json()) as {
      liveAccounting?: { freeBalanceUsd: number; lockedMarginUsd: number; totalEquityUsd: number; openPositionsCount: number };
    };
    expect(lt1Json.liveAccounting?.freeBalanceUsd).toBeCloseTo(9000, 1);
    expect(lt1Json.liveAccounting?.lockedMarginUsd).toBeCloseTo(1000, 1);
    expect(lt1Json.liveAccounting?.openPositionsCount).toBe(1);
    expect(metered.stats().sqlCount).toBeGreaterThan(0);

    // Repeat poll hits in-memory cache with 0 D1 queries
    metered.reset();
    const lt2 = await worker.fetch(
      new Request('https://test.local/api/trading/live-ticks?poll=1', {
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(lt2.status).toBe(200);
    expect(metered.stats().sqlCount).toBe(0);

    // Reset Demo wallet WITH closeOpenPaper=true closes open paper trade and cleanly resets paper_balance to $2500
    const resetRes = await worker.fetch(
      new Request('https://test.local/api/trading/wallet/reset', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ balance: 2500, closeOpenPaper: true }),
      }),
      env
    );
    expect(resetRes.status).toBe(200);
    const resetJson = (await resetRes.json()) as { ok: boolean; balanceAfter: number; closedPaperCount: number };
    expect(resetJson.ok).toBe(true);
    expect(resetJson.balanceAfter).toBe(2500);
    expect(resetJson.closedPaperCount).toBe(1);

    const openAfterReset = await rawDb
      .prepare(`SELECT COUNT(*) AS cnt FROM trades WHERE user_id = ? AND status = 'OPEN'`)
      .bind(uid)
      .first<{ cnt: number }>();
    expect(Number(openAfterReset?.cnt || 0)).toBe(0);
  });
});
