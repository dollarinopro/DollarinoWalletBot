import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import { executeSignalForUser, type UserBotConfigRow } from '../engine/executor.js';
import { executeSniperBuyForCandidate } from '../engine/listing-sniper.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let db: D1Database;
const realFetch = globalThis.fetch;

const MOCK_SOL_TOKEN = 'So11111111111111111111111111111111111111112';
const MOCK_PAIR_ADDR = '7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm';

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
    SESSION_JWT_SECRET: 'pt01-test-jwt-secret-key-2026-secure',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_BOOTSTRAP_SECRET: 'pt01-bootstrap-secret-only',
    ALLOW_LIVE_TRADING: 'false',
    PUBLIC_WEB_URL: 'https://dollarino.test',
  };
}

describe('PT-01 Global Capital Cap & Cross-Engine Atomic Reservation', () => {
  let env: Env;
  let userId: string;
  let authHeader: string;

  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'dollarino-pt01-db' },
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

      if (url.includes('api.dexscreener.com')) {
        return new Response(
          JSON.stringify({
            pairs: [
              {
                chainId: 'solana',
                dexId: 'raydium',
                url: `https://dexscreener.com/solana/${MOCK_PAIR_ADDR}`,
                pairAddress: MOCK_PAIR_ADDR,
                baseToken: { address: MOCK_SOL_TOKEN, name: 'Wrapped SOL', symbol: 'SOL' },
                quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', name: 'USD Coin', symbol: 'USDC' },
                priceNative: '1',
                priceUsd: '150.00',
                txns: { m5: { buys: 40, sells: 30 }, h1: { buys: 350, sells: 220 }, h24: { buys: 5000, sells: 4200 } },
                volume: { h1: 450000, h24: 9500000 },
                priceChange: { m5: 0.4, h1: 1.9, h24: 4.5 },
                liquidity: { usd: 2500000, base: 10000, quote: 1000000 },
                fdv: 90000000,
                marketCap: 90000000,
                pairCreatedAt: Date.now() - 86400_000 * 30,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('api.rugcheck.xyz')) {
        return new Response(
          JSON.stringify({
            score: 100,
            risks: [],
            rugged: false,
            tokenMeta: { mutable: false },
            markets: [{ lp: { lpLockedPct: 99 } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('api.gopluslabs.io')) {
        return new Response(JSON.stringify({ code: 1, result: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('BTCUSDT') || url.includes('ETHUSDT') || url.includes('SOLUSDT')) {
        const px = url.includes('BTCUSDT') ? 90000 : url.includes('ETHUSDT') ? 2500 : 150;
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

      if (url.includes('fapi.bitunix.com') || url.includes('fapi.binance.com') || url.includes('api.bybit.com')) {
        return new Response(JSON.stringify({ code: 0, data: [] }), { status: 200 });
      }

      if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
        return realFetch(input, init);
      }
      return new Response(JSON.stringify({ ok: false, data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    env = makeEnv();
    userId = 'usr_pt01_cap_tester';
    await db.prepare(
      `INSERT INTO users (id, username, email, password_hash, role, ui_mode, risk_terms_accepted_at)
       VALUES (?, 'pt01_tester', 'pt01@dollarino.test', 'x:y', 'user', 'pro', datetime('now'))`
    )
      .bind(userId)
      .run();
    await ensureUserDefaults(db, userId);

    // Complete onboarding risk ack & initial paper balance 10,000
    await db.prepare(
      `UPDATE bot_configs
       SET trading_mode = 'PAPER',
           paper_balance = '10000',
           trading_mode_selected = 1,
           risk_profile_json = ?,
           max_open_positions = 10,
           margin_pct = 100
       WHERE user_id = ?`
    )
      .bind(JSON.stringify({ preset: 'balanced', riskTermsAcceptedAt: '2026-11-29T00:00:00Z' }), userId)
      .run();

    const jwt = await signJwt(
      { sub: userId, email: 'pt01@dollarino.test', role: 'user', tok_ver: 1, exp: Math.floor(Date.now() / 1000) + 3600 },
      env.SESSION_JWT_SECRET
    );
    authHeader = `Bearer ${jwt}`;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await mf.dispose();
  });

  beforeEach(async () => {
    await db.prepare(`DELETE FROM trades WHERE user_id = ?`).bind(userId).run();
    await db.prepare(`DELETE FROM pending_orders WHERE user_id = ?`).bind(userId).run();
    await db.prepare(`DELETE FROM dex_trades WHERE user_id = ?`).bind(userId).run();
    await db.prepare(`DELETE FROM copy_positions_v2 WHERE user_id = ?`).bind(userId).run();
    await db.prepare(`DELETE FROM copy_follow_rules WHERE user_id = ?`).bind(userId).run();
    await db.prepare(`DELETE FROM perp_dex_orders WHERE user_id = ?`).bind(userId).run();
    await db.prepare(`UPDATE bot_configs SET paper_balance = '10000' WHERE user_id = ?`).bind(userId).run();
  });

  async function api(pathUrl: string, method = 'GET', body?: unknown) {
    const req = new Request(`https://dollarino.test${pathUrl}`, {
      method,
      headers: {
        Authorization: authHeader,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, json };
  }

  it(
    'PT-01 core reproduction: global bot_budget_usd=10 never allows Copy Trade orderSize=20 to lock > $10',
    async () => {
    // 1. Set global cap = $10
    const cfgRes = await api('/api/trading/config', 'PATCH', {
      bot_budget_mode: 'FIXED_USD',
      bot_budget_usd: 10,
      trading_mode: 'PAPER',
    });
    expect(cfgRes.status).toBe(200);

    // 2. Fetch smart wallets and create rule with allocatedMarginUsd=40, orderSizeUsd=20
    const walletsRes = await api('/api/copy-trade/smart-wallets');
    expect(walletsRes.status).toBe(200);
    const wallets = (walletsRes.json.top10 as Array<{ id: string; label?: string }>) || [];
    expect(wallets.length).toBeGreaterThan(0);
    const targetWallet = wallets[0]!;

    const ruleRes = await api('/api/copy-trade/rules', 'POST', {
      traderKind: 'SMART_WALLET',
      traderId: targetWallet.id,
      traderLabel: targetWallet.label || 'QA Wallet',
      chainId: 'solana',
      executionMode: 'PAPER_SIMULATOR',
      allocatedMarginUsd: 40,
      sizingMode: 'FIXED_USD',
      orderSizeUsd: 20,
      maxOpenPositions: 2,
      minSafetyScore: 10,
      minLiquidityUsd: 0,
      isActive: true,
    });
    expect(ruleRes.status).toBe(200);
    const ruleId = (ruleRes.json.rule as { id: string }).id;

    try {
      // 3. Fire test-signal BUY with orderSizeUsd=20 against global cap=10
      const sigRes = await api(`/api/copy-trade/rules/${ruleId}/test-signal`, 'POST', {
        chainId: 'solana',
        tokenAddress: MOCK_SOL_TOKEN,
        tokenSymbol: 'SOL',
        side: 'BUY',
      });

      // Either rejected or strictly capped <= $10; NEVER > $10!
      const dashAfter = await api('/api/trading/dashboard');
      expect(dashAfter.status).toBe(200);
      const usedNum = Number((dashAfter.json.balance as { used?: string }).used || 0);
      const capSummary = dashAfter.json.capitalSummary as {
        effectiveCapitalUsd: number;
        usedMarginUsd: number;
        remainingBudgetUsd: number;
      };
      expect(capSummary.effectiveCapitalUsd).toBe(10);
      expect(usedNum).toBeLessThanOrEqual(10);
      expect(capSummary.usedMarginUsd).toBeLessThanOrEqual(10);

      const openCopy = await db
        .prepare(`SELECT id, margin_usd FROM copy_positions_v2 WHERE user_id = ? AND status = 'OPEN'`)
        .bind(userId)
        .all<{ id: string; margin_usd: number }>();
      const totalCopyMargin = openCopy.results.reduce((s, r) => s + Number(r.margin_usd || 0), 0);
      expect(totalCopyMargin).toBeLessThanOrEqual(10);
      void sigRes;
    } finally {
      // Clean up open copy positions + rule for subsequent tests even on assertion failure
      const openCopy = await db
        .prepare(`SELECT id FROM copy_positions_v2 WHERE user_id = ? AND status = 'OPEN'`)
        .bind(userId)
        .all<{ id: string }>();
      for (const cp of openCopy.results) {
        await api(`/api/copy-trade/positions-v2/${cp.id}/action`, 'POST', { action: 'CLOSE' });
      }
      await api(`/api/copy-trade/rules/${ruleId}`, 'DELETE');
    }
  },
    20_000
  );

  it(
    'PT-01 cross-engine all-five & concurrency: copy + sniper + AI/manual/LIMIT never breach global cap and release cleanly on cancel/close',
    async () => {
    // Global cap = $20 across ALL 5 engines & pending LIMIT
    await api('/api/trading/config', 'PATCH', {
      bot_budget_mode: 'FIXED_USD',
      bot_budget_usd: 20,
      margin_pct: 50,
      max_open_positions: 10,
      trading_mode: 'PAPER',
    });

    const walletsRes = await api('/api/copy-trade/smart-wallets');
    const walletId = ((walletsRes.json.top10 as Array<{ id: string }>)[0]!).id;
    const ruleRes = await api('/api/copy-trade/rules', 'POST', {
      traderKind: 'SMART_WALLET',
      traderId: walletId,
      chainId: 'solana',
      executionMode: 'PAPER_SIMULATOR',
      allocatedMarginUsd: 100,
      sizingMode: 'FIXED_USD',
      orderSizeUsd: 12,
      maxOpenPositions: 5,
      minSafetyScore: 10,
      minLiquidityUsd: 0,
      onlyNewPositions: false,
      isActive: true,
    });
    const ruleId = (ruleRes.json.rule as { id: string }).id;

    // Step A: Open Copy Trade ($12 out of $20 cap -> $8 left)
    const copy1 = await api(`/api/copy-trade/rules/${ruleId}/test-signal`, 'POST', {
      chainId: 'solana',
      tokenAddress: MOCK_SOL_TOKEN,
      tokenSymbol: 'SOL',
      side: 'BUY',
    });
    expect(copy1.status).toBe(200);
    expect(copy1.json.ok).toBe(true);

    // Step B: Now try Central AI / Manual / Strategy signal asking for 50% of $20 ($10), when only $8 remains!
    const aiRes = await executeSignalForUser(
      env,
      userId,
      {
        symbol: 'BTCUSDT',
        direction: 'LONG',
        timeframe: '15m',
        price: '90000',
        stopLoss: '88000',
        tp1: '93000',
        leverage: 5,
      },
      { forceBypassState: true, strategyKey: 'dollarino_v01' }
    );
    // Allowed up to remaining $8 (<= $8), or rejected — total MUST stay <= $20!
    const dashB = await api('/api/trading/dashboard');
    const capB = dashB.json.capitalSummary as { usedMarginUsd: number; remainingBudgetUsd: number };
    expect(capB.usedMarginUsd).toBeLessThanOrEqual(20);

    // Step C: Now try Sniper (budget requested $25) and concurrent Copy + Manual LIMIT when cap is full or near full
    const cfgRow = await db.prepare(`SELECT * FROM bot_configs WHERE user_id = ?`).bind(userId).first<UserBotConfigRow>();
    const [sniperAttempt, copyAttempt, limitAttempt] = await Promise.all([
      executeSniperBuyForCandidate({
        env,
        userId,
        cfg: { ...(cfgRow!), sniper_budget_usd: 15, sniper_max_open_positions: 5 },
        pick: {
          source: 'DEX_BOOM_MEME',
          chainId: 'solana',
          dexId: 'raydium',
          pairAddress: MOCK_PAIR_ADDR,
          tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          symbol: 'TESTCAP',
          name: 'Test Cap',
          priceUsd: 1,
          liquidityUsd: 500000,
          volume24hUsd: 500000,
          change5mPct: 2,
          change1hPct: 5,
          change24hPct: 12,
          buys1h: 25,
          sells1h: 10,
          mcapUsd: 2000000,
          safetyScore: 95,
          isOnCentralizedHint: false,
          riskFlags: [],
          trustWalletSwapUrl: 'https://link.trustwallet.com/open_url',
          dexScreenerUrl: 'https://dexscreener.com',
          ageHours: 48,
        },
        bypassDedupe: true,
      }),
      api(`/api/copy-trade/rules/${ruleId}/test-signal`, 'POST', {
        chainId: 'solana',
        tokenAddress: MOCK_SOL_TOKEN,
        tokenSymbol: 'SOL',
        side: 'BUY',
      }),
      api('/api/trading/orders/manual', 'POST', {
        symbol: 'ETHUSDT',
        direction: 'LONG',
        orderType: 'LIMIT',
        limitPrice: '2200',
        marketType: 'FUTURES',
        marginPct: 50,
        leverage: 3,
        stopLoss: '2000',
        tp1: '2500',
      }),
    ]);

    const dashC = await api('/api/trading/dashboard');
    const capC = dashC.json.capitalSummary as { effectiveCapitalUsd: number; usedMarginUsd: number; remainingBudgetUsd: number };
    expect(capC.usedMarginUsd).toBeLessThanOrEqual(20.01);

    // Verify sum across all tables (trades + copy_positions_v2 + dex_trades + pending_orders) never exceeded $20
    const tradesOpen = await db
      .prepare(`SELECT COALESCE(SUM(CAST(margin_used AS REAL)), 0) AS m FROM trades WHERE user_id = ? AND status = 'OPEN'`)
      .bind(userId)
      .first<{ m: number }>();
    const copyOpen = await db
      .prepare(`SELECT COALESCE(SUM(margin_usd), 0) AS m FROM copy_positions_v2 WHERE user_id = ? AND status = 'OPEN'`)
      .bind(userId)
      .first<{ m: number }>();
    const dexOpen = await db
      .prepare(`SELECT COALESCE(SUM(amount_usd), 0) AS m FROM dex_trades WHERE user_id = ? AND status = 'OPEN'`)
      .bind(userId)
      .first<{ m: number }>();
    const pendingRows = await db
      .prepare(`SELECT price, quantity, leverage, market_type FROM pending_orders WHERE user_id = ? AND status = 'PENDING'`)
      .bind(userId)
      .all<{ price: string; quantity: string; leverage: number; market_type: string }>();
    const pendingSum = pendingRows.results.reduce((s, r) => {
      const lev = r.market_type === 'SPOT' ? 1 : Math.max(1, Number(r.leverage || 1));
      return s + (Number(r.price) * Number(r.quantity)) / lev;
    }, 0);

    const grandTotalCommitted = Number(tradesOpen?.m || 0) + Number(copyOpen?.m || 0) + Number(dexOpen?.m || 0) + pendingSum;
    expect(grandTotalCommitted).toBeLessThanOrEqual(20.01);

    // Also verify DEX direct-buy & Perp DEX order reject overspending above remaining cap
    const directBuyBlocked = await api('/api/dex/direct-buy', 'POST', {
      chainId: 'solana',
      tokenAddress: MOCK_SOL_TOKEN,
      tokenSymbol: 'SOL',
      amountUsd: 15,
      entryPriceUsd: 150,
    });
    expect(directBuyBlocked.status).toBe(400);
    expect(directBuyBlocked.json.code).toBe('BOT_BUDGET_CAP_REACHED');

    const perpBlocked = await api('/api/dex/perp-order', 'POST', {
      venue: 'hyperliquid',
      symbol: 'BTC',
      side: 'LONG',
      leverage: 5,
      marginUsd: 15,
      entryPrice: 90000,
    });
    expect(perpBlocked.status).toBe(400);
    expect(perpBlocked.json.code).toBe('BOT_BUDGET_CAP_REACHED');

    // Step D: Close / cancel everything and verify exact single release back to $20 remaining
    const allOpenTrades = await db.prepare(`SELECT id FROM trades WHERE user_id = ? AND status = 'OPEN'`).bind(userId).all<{ id: string }>();
    for (const t of allOpenTrades.results) {
      const r = await api(`/api/trading/positions/${t.id}/close`, 'POST', {});
      expect(r.status).toBe(200);
    }
    const allOpenCopy = await db.prepare(`SELECT id FROM copy_positions_v2 WHERE user_id = ? AND status = 'OPEN'`).bind(userId).all<{ id: string }>();
    for (const cp of allOpenCopy.results) {
      const r = await api(`/api/copy-trade/positions-v2/${cp.id}/action`, 'POST', { action: 'CLOSE' });
      expect(r.status).toBe(200);
    }
    const allOpenDex = await db.prepare(`SELECT id FROM dex_trades WHERE user_id = ? AND status = 'OPEN'`).bind(userId).all<{ id: string }>();
    for (const d of allOpenDex.results) {
      const r = await api(`/api/trustwallet/dex-trades/${d.id}/close`, 'POST', {});
      expect(r.status).toBe(200);
    }
    const allPending = await db.prepare(`SELECT id FROM pending_orders WHERE user_id = ? AND status = 'PENDING'`).bind(userId).all<{ id: string }>();
    for (const po of allPending.results) {
      const r = await api(`/api/trading/pending/${po.id}`, 'DELETE');
      expect(r.status).toBe(200);
    }

    const dashFinal = await api('/api/trading/dashboard');
    const capFinal = dashFinal.json.capitalSummary as { usedMarginUsd: number; remainingBudgetUsd: number };
    expect(capFinal.usedMarginUsd).toBe(0);
    expect(capFinal.remainingBudgetUsd).toBe(20);

    void aiRes;
    void sniperAttempt;
    void copyAttempt;
    void limitAttempt;
    await api(`/api/copy-trade/rules/${ruleId}`, 'DELETE');
  },
    20_000
  );

  it(
    'PT-01 pending LIMIT reservation + idempotency + single-release lock across engines',
    async () => {
    await api('/api/trading/config', 'PATCH', {
      bot_budget_mode: 'FIXED_USD',
      bot_budget_usd: 20,
      margin_pct: 75,
      max_open_positions: 10,
      trading_mode: 'PAPER',
    });

    // 1. Place a pending LIMIT order reserving 75% of $20 = $15
    const limRes = await api('/api/trading/orders/manual', 'POST', {
      symbol: 'ETHUSDT',
      direction: 'LONG',
      orderType: 'LIMIT',
      limitPrice: '2000',
      marketType: 'FUTURES',
      marginPct: 75,
      leverage: 2,
      stopLoss: '1850',
      tp1: '2300',
    });
    expect(limRes.status).toBe(200);
    expect(limRes.json.ok).toBe(true);
    const pendingOrderId = String(limRes.json.pendingOrderId || '');
    expect(pendingOrderId).toBeTruthy();

    // 2. Dashboard reflects pendingReservedUsd ~ $15 and remainingBudgetUsd ~ $5
    const dashLim = await api('/api/trading/dashboard');
    const capLim = dashLim.json.capitalSummary as {
      effectiveCapitalUsd: number;
      pendingReservedUsd: number;
      usedMarginUsd: number;
      remainingBudgetUsd: number;
    };
    expect(capLim.effectiveCapitalUsd).toBe(20);
    expect(capLim.pendingReservedUsd).toBeGreaterThan(10);
    expect(capLim.usedMarginUsd).toBeCloseTo(capLim.pendingReservedUsd, 1);
    expect(capLim.remainingBudgetUsd).toBeLessThanOrEqual(6);

    // 3. Fire Copy Trade asking for $12 while $15 is reserved on pending LIMIT + duplicate idempotencyKey
    const walletsRes = await api('/api/copy-trade/smart-wallets');
    const walletId = ((walletsRes.json.top10 as Array<{ id: string }>)[0]!).id;
    const ruleRes = await api('/api/copy-trade/rules', 'POST', {
      traderKind: 'SMART_WALLET',
      traderId: walletId,
      chainId: 'solana',
      executionMode: 'PAPER_SIMULATOR',
      allocatedMarginUsd: 100,
      sizingMode: 'FIXED_USD',
      orderSizeUsd: 12,
      maxOpenPositions: 5,
      minSafetyScore: 10,
      minLiquidityUsd: 0,
      onlyNewPositions: false,
      isActive: true,
    });
    const ruleId = (ruleRes.json.rule as { id: string }).id;

    try {
      const idemKey = `pt01-idem-${Date.now()}`;
      const [sigA, sigB] = await Promise.all([
        api(`/api/copy-trade/rules/${ruleId}/test-signal`, 'POST', {
          chainId: 'solana',
          tokenAddress: MOCK_SOL_TOKEN,
          tokenSymbol: 'SOL',
          side: 'BUY',
          idempotencyKey: idemKey,
        }),
        api(`/api/copy-trade/rules/${ruleId}/test-signal`, 'POST', {
          chainId: 'solana',
          tokenAddress: MOCK_SOL_TOKEN,
          tokenSymbol: 'SOL',
          side: 'BUY',
          idempotencyKey: idemKey,
        }),
      ]);

      // Either capped <= remaining (~$5) or cleanly rejected; NEVER exceed $20 combined!
      const copyRows = await db
        .prepare(`SELECT id, margin_usd FROM copy_positions_v2 WHERE user_id = ? AND status = 'OPEN'`)
        .bind(userId)
        .all<{ id: string; margin_usd: number }>();
      expect(copyRows.results.length).toBeLessThanOrEqual(1);
      if (sigA.json.ok && sigB.json.ok) {
        expect(sigB.json.positionId).toBe(sigA.json.positionId);
      }

      const copyMarginSum = copyRows.results.reduce((s, r) => s + Number(r.margin_usd || 0), 0);
      expect(copyMarginSum + capLim.pendingReservedUsd).toBeLessThanOrEqual(20.01);

      // 4. Cancel pending LIMIT twice (single-release check) and verify exact budget release
      const del1 = await api(`/api/trading/pending/${pendingOrderId}`, 'DELETE');
      const del2 = await api(`/api/trading/pending/${pendingOrderId}`, 'DELETE');
      expect(del1.status).toBe(200);
      expect(del2.status).toBe(404);

      for (const cp of copyRows.results) {
        await api(`/api/copy-trade/positions-v2/${cp.id}/action`, 'POST', { action: 'CLOSE' });
      }
      const dashReleased = await api('/api/trading/dashboard');
      const capReleased = dashReleased.json.capitalSummary as {
        pendingReservedUsd: number;
        usedMarginUsd: number;
        remainingBudgetUsd: number;
      };
      expect(capReleased.pendingReservedUsd).toBe(0);
      expect(capReleased.usedMarginUsd).toBe(0);
      expect(capReleased.remainingBudgetUsd).toBe(20);
    } finally {
      await api(`/api/trading/pending/${pendingOrderId}`, 'DELETE').catch(() => {});
      await api(`/api/copy-trade/rules/${ruleId}`, 'DELETE').catch(() => {});
    }
  },
    20_000
  );
});
