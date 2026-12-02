import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCustomStrategy, evaluateVisualStrategy, priceDecimalsFor, runBacktest, type Candle } from '@dollarino/core';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import { executeSignalForUser } from '../engine/executor.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { compileTrainedRulesToVisualDef, DEFAULT_TRAINED_RULES, extractRulesFromConversation } from '../routes/my-ai.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let db: D1Database;
const realFetch = globalThis.fetch;
let mockTickerPrice = '50000';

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
    SESSION_JWT_SECRET: 'pt04-test-jwt-secret-key-2026',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_BOOTSTRAP_SECRET: 'pt04-bootstrap-secret-only',
    ALLOW_LIVE_TRADING: 'true',
    PUBLIC_WEB_URL: 'https://dollarino.test',
  };
}

/**
 * Exact PT-04 MYAI-PERCENT-CONTRACT fixture:
 * 100 flat candles at open/close = basePrice, parameterized high/low swing (controls ATR),
 * and periodic volume spikes so VOLUME_SPIKE triggers deterministically.
 */
function buildPt04FixtureCandles(opts: {
  count?: number;
  basePrice?: number;
  halfSwing?: number;
  timeframeMs?: number;
}): Candle[] {
  const count = opts.count ?? 100;
  const basePrice = opts.basePrice ?? 100;
  const halfSwing = opts.halfSwing ?? 1; // halfSwing = 1 -> high=101, low=99 -> TR=2 -> ATR=2
  const tfMs = opts.timeframeMs ?? 3600_000;
  const start = 1_700_000_000_000;
  return Array.from({ length: count }, (_, i) => {
    const isSpike = i >= 25 && i % 20 === 0;
    return {
      timestamp: start + i * tfMs,
      open: basePrice,
      high: basePrice + halfSwing,
      low: Math.max(basePrice * 0.1, basePrice - halfSwing),
      close: basePrice,
      volume: isSpike ? 5000 : 1000,
    };
  });
}

describe('PT-04 MyAI Explicit PERCENT vs ATR Risk Contract, TP Split & Gap/Rounding Accuracy', () => {
  let env: Env;
  let userId: string;
  let authHeader: string;

  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'dollarino-pt04-db' },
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
      if (url.includes('fapi.bitunix.com/api/v1/futures/market/kline')) {
        const candles = buildPt04FixtureCandles({ count: 120, basePrice: Number(mockTickerPrice), halfSwing: Number(mockTickerPrice) * 0.01 });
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
      if (url.includes('fapi.bitunix.com/api/v1/futures/market/tickers') || url.includes('api.binance.com/api/v3/ticker')) {
        return new Response(JSON.stringify({ code: 0, price: mockTickerPrice, data: [{ symbol: 'BTCUSDT', lastPrice: mockTickerPrice }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
        return realFetch(input, init);
      }
      return new Response(JSON.stringify({ ok: false }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    env = makeEnv();
    userId = 'usr_pt04_user';
    await db
      .prepare(
        `INSERT INTO users (id, username, email, password_hash, role, ui_mode, risk_terms_accepted_at)
         VALUES (?, 'pt04_user', 'pt04_user@dollarino.test', 'x:y', 'user', 'pro', datetime('now'))`
      )
      .bind(userId)
      .run();
    await ensureUserDefaults(db, userId);
    await db
      .prepare(
        `UPDATE bot_configs
         SET trading_mode = 'PAPER',
             paper_balance = '10000',
             trading_mode_selected = 1,
             direction_mode = 'BOTH',
             risk_profile_json = ?
         WHERE user_id = ?`
      )
      .bind(JSON.stringify({ preset: 'balanced', riskTermsAcceptedAt: '2026-11-29T00:00:00Z' }), userId)
      .run();

    authHeader = `Bearer ${await signJwt(
      { sub: userId, email: 'pt04_user@dollarino.test', role: 'user', tok_ver: 1, exp: Math.floor(Date.now() / 1000) + 3600 },
      env.SESSION_JWT_SECRET
    )}`;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await mf.dispose();
  });

  beforeEach(async () => {
    mockTickerPrice = '50000';
    await db.prepare(`DELETE FROM trades WHERE user_id = ?`).bind(userId).run();
    await db.prepare(`UPDATE bot_configs SET direction_mode = 'BOTH', bot_state = 'STOPPED' WHERE user_id = ?`).bind(userId).run();
    await worker.fetch(
      new Request('https://dollarino.test/api/my-ai/reset', {
        method: 'POST',
        headers: { Authorization: authHeader },
      }),
      env
    );
  });

  async function api(pathUrl: string, method = 'GET', body?: unknown) {
    const res = await worker.fetch(
      new Request(`https://dollarino.test${pathUrl}`, {
        method,
        headers: {
          Authorization: authHeader,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }),
      env
    );
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  }

  it('PT-04 MYAI-PERCENT-CONTRACT: enforces exact 2% SL & explicit TP splits across different ATR regimes, unlike ATR mode', () => {
    const percentRules = {
      ...DEFAULT_TRAINED_RULES,
      directionMode: 'LONG_ONLY' as const,
      indicators: ['VOLUME'],
      riskMode: 'PERCENT' as const,
      stopLossPct: 2,
      takeProfitPct: 4,
    };

    const visualPercent = compileTrainedRulesToVisualDef(percentRules, 'PT04 Percent');
    expect(visualPercent.riskMode).toBe('PERCENT');
    expect(visualPercent.stopLossPct).toBe(2);
    expect(visualPercent.tp1Pct).toBe(4);
    expect(visualPercent.tpClosePcts).toEqual([50, 30, 20]);

    // Test across 3 different ATR regimes: tiny ATR (0.4), report fixture ATR (2.0), high ATR (8.0)
    for (const halfSwing of [0.2, 1.0, 4.0]) {
      const candles = buildPt04FixtureCandles({ count: 100, basePrice: 100, halfSwing });
      const evalRes = evaluateVisualStrategy(visualPercent, candles, '1h');
      const longSigs = evalRes.signals.filter((s) => s.signal === 'LONG');
      expect(longSigs.length).toBe(3);

      for (const sig of longSigs) {
        expect(sig.price).toBe(100);
        // Must be EXACT 2% SL (98) and EXACT 4% TP1 (104), NEVER 96.4 (3.6%)!
        expect(sig.stopLoss).toBe(98);
        expect(sig.tp1).toBe(104);
        expect(sig.tp2).toBe(106);
        expect(sig.tp3).toBe(108);
        expect(sig.riskMode).toBe('PERCENT');
        expect(sig.tpClosePcts).toEqual([50, 30, 20]);
      }
    }

    // Compare against explicit ATR mode: SL scales with ATR and clearly reports riskMode='ATR'
    const atrRules = {
      ...DEFAULT_TRAINED_RULES,
      directionMode: 'LONG_ONLY' as const,
      indicators: ['VOLUME'],
      riskMode: 'ATR' as const,
      slAtrMult: 1.8,
      stopLossPct: 2,
      takeProfitPct: 4,
    };
    const visualAtr = compileTrainedRulesToVisualDef(atrRules, 'PT04 ATR');
    expect(visualAtr.riskMode).toBe('ATR');

    const lowAtrRes = evaluateVisualStrategy(visualAtr, buildPt04FixtureCandles({ basePrice: 100, halfSwing: 0.2 }), '1h');
    const highAtrRes = evaluateVisualStrategy(visualAtr, buildPt04FixtureCandles({ basePrice: 100, halfSwing: 4.0 }), '1h');
    const lowSl = lowAtrRes.signals.find((s) => s.signal === 'LONG')!.stopLoss!;
    const highSl = highAtrRes.signals.find((s) => s.signal === 'LONG')!.stopLoss!;
    expect(lowSl).toBeCloseTo(99.28, 1);
    expect(highSl).toBeCloseTo(85.6, 1);
    expect(highSl).toBeLessThan(lowSl);
  });

  it('PT-04 verifies SHORT direction, leverage invariance, and tick rounding precision across price scales', () => {
    const shortRules = {
      ...DEFAULT_TRAINED_RULES,
      directionMode: 'SHORT_ONLY' as const,
      indicators: ['VOLUME'],
      riskMode: 'PERCENT' as const,
      stopLossPct: 2,
      takeProfitPct: 4,
      maxLeverage: 10,
    };
    const visualShort = compileTrainedRulesToVisualDef(shortRules, 'PT04 Short');

    // Check SHORT at 100 with 10x leverage -> SL price distance stays 2% (102), TP1 stays 4% (96)
    const shortCandles = buildPt04FixtureCandles({ count: 100, basePrice: 100, halfSwing: 2 });
    const shortRes = evaluateVisualStrategy(visualShort, shortCandles, '1h');
    const shortSig = shortRes.signals.find((s) => s.signal === 'SHORT')!;
    expect(shortSig).toBeTruthy();
    expect(shortSig.stopLoss).toBe(102);
    expect(shortSig.tp1).toBe(96);

    // Check tick tolerance across large (85000.55), mid (123.4567), and micro meme (0.00000842) prices
    for (const basePrice of [85000.55, 123.4567, 0.00000842]) {
      const dec = priceDecimalsFor(basePrice);
      const tick = 10 ** -dec;
      const candles = buildPt04FixtureCandles({ count: 80, basePrice, halfSwing: basePrice * 0.015 });
      const evalRes = evaluateCustomStrategy('visual', JSON.stringify(visualShort), candles, '15m');
      const sig = evalRes.signals.find((s) => s.signal === 'SHORT')!;
      expect(sig).toBeTruthy();
      const expectedSl = basePrice * 1.02;
      expect(Math.abs(sig.stopLoss! - expectedSl)).toBeLessThanOrEqual(tick + 1e-12);
      const actualSlPct = ((sig.stopLoss! - basePrice) / basePrice) * 100;
      expect(actualSlPct).toBeCloseTo(2.0, 2);
    }
  });

  it('PT-04 preserves exact 2% SL under entry gaps in both backtester and live execution order placement', async () => {
    const percentRules = {
      ...DEFAULT_TRAINED_RULES,
      directionMode: 'LONG_ONLY' as const,
      indicators: ['VOLUME'],
      riskMode: 'PERCENT' as const,
      stopLossPct: 2,
      takeProfitPct: 4,
      tp1ClosePct: 100,
      tp2ClosePct: 0,
      tp3ClosePct: 0,
    };
    const visualDef = compileTrainedRulesToVisualDef(percentRules, 'PT04 Gap');
    const candles = buildPt04FixtureCandles({ count: 80, basePrice: 100, halfSwing: 1 });
    const preEval = evaluateVisualStrategy(visualDef, candles, '1h');
    const firstSig = preEval.signals.find((s) => s.signal === 'LONG')!;
    const sigIdx = candles.findIndex((c) => c.timestamp === firstSig.timestamp);
    expect(sigIdx).toBeGreaterThanOrEqual(30);

    // Force an extreme downward gap at entry bar (sigIdx + 1) below initial 98 SL (open = 95)
    // followed by stop-loss hit at bar sigIdx + 2 (low = 92)
    candles[sigIdx + 1] = { ...candles[sigIdx + 1]!, open: 95, high: 95.5, low: 94.5, close: 95 };
    candles[sigIdx + 2] = { ...candles[sigIdx + 2]!, open: 94.5, high: 95, low: 92, close: 92.5 };

    const bt = runBacktest(candles, [], {
      symbol: 'BTCUSDT',
      strategyKey: 'my_custom_ai',
      timeframe: '1h',
      initialBalance: 10000,
      marginPct: 10,
      leverage: 1,
      tp1ClosePct: 100,
      tp2ClosePct: 0,
      tp3ClosePct: 0,
      autoBreakevenOnTp1: true,
      moveSlToTp1OnTp2: true,
      feeRateBps: 0,
      slippageBps: 0,
      customSignals: preEval.signals,
    });
    expect(bt.trades.length).toBeGreaterThanOrEqual(1);
    const firstTrade = bt.trades[0]!;
    // Entry is at gapped open 95; SL re-anchored to exact 2% below 95 (= 93.1), NOT stale 98 (>= 95)!
    expect(firstTrade.entryPrice).toBe(95);
    expect(firstTrade.exitReason).toBe('SL');
    expect(firstTrade.exitPrice).toBeCloseTo(93.1, 4);

    // Live execution gap test via executeSignalForUser:
    // Save PERCENT rules into user_ai_agents with 2% SL, 4% TP and custom split 40/30/30
    await api('/api/my-ai/chat', 'POST', {
      message: 'فقط معاملات لانگ روی BTC تایم فریم 1h حد ضرر 2 درصد حد سود 4 درصد خروج 40/30/30 اهرم 3',
    });

    // Simulate +4% upward gap between signal price (50000) and live execution price (52000)
    mockTickerPrice = '52000';
    const execRes = await executeSignalForUser(
      env,
      userId,
      {
        symbol: 'BTCUSDT',
        direction: 'LONG',
        timeframe: '1h',
        price: '50000',
        stopLoss: '49000',
        tp1: '52000',
        tp2: '53000',
        tp3: '54000',
        leverage: 3,
        riskMode: 'PERCENT',
        slPct: '2',
        tp1Pct: '4',
        tp2Pct: '6',
        tp3Pct: '8',
      },
      { strategyKey: 'my_custom_ai', forceBypassState: true }
    );
    expect(execRes.ok).toBe(true);
    expect(execRes.tradeId).toBeTruthy();

    const row = await db
      .prepare(`SELECT entry_price, initial_stop_loss, current_stop_loss, tp1, tp2, tp3 FROM trades WHERE id = ? LIMIT 1`)
      .bind(execRes.tradeId!)
      .first<{ entry_price: string; initial_stop_loss: string; current_stop_loss: string; tp1: string; tp2: string; tp3: string }>();
    expect(Number(row?.entry_price)).toBe(52000);
    // Exact 2% below 52000 = 50960; exact 4% above 52000 = 54080
    expect(Number(row?.initial_stop_loss)).toBe(50960);
    expect(Number(row?.current_stop_loss)).toBe(50960);
    expect(Number(row?.tp1)).toBe(54080);
  });

  it('PT-04 supports PERCENT vs ATR mode switching, rejects bad TP splits, reports ATR distance honestly, and syncs bot_configs', async () => {
    // 1. Train in PERCENT mode
    const chatPercent = await api('/api/my-ai/chat', 'POST', {
      message: 'فقط معاملات لانگ روی BTC تایم فریم 1h حد ضرر 2 درصد حد سود 4 درصد اهرم 3',
    });
    expect(chatPercent.status).toBe(200);
    const pRules = chatPercent.json.rules as { riskMode: string; stopLossPct: number; takeProfitPct: number; tp1ClosePct: number };
    expect(pRules.riskMode).toBe('PERCENT');
    expect(pRules.stopLossPct).toBe(2);
    expect(pRules.takeProfitPct).toBe(4);
    expect(pRules.tp1ClosePct).toBe(50);
    const pSummary = chatPercent.json.structuredSummary as {
      riskMode: string;
      stopLossSummaryFa: string;
      tpTargets: Array<{ target: string; pct: number | null; closePct: number }>;
    };
    expect(pSummary.riskMode).toBe('PERCENT');
    expect(pSummary.stopLossSummaryFa).toContain('2%');
    expect(pSummary.tpTargets[0]).toMatchObject({ target: 'TP1', pct: 4, closePct: 50 });

    // 2. Reject invalid TP exit split via /risk-config
    const badSplit = await api('/api/my-ai/risk-config', 'POST', { tpClosePcts: [50, 30, 10] });
    expect(badSplit.status).toBe(400);

    // 3. Switch explicitly to ATR mode via chat and verify honest non-fixed-percent summary + /test ATR readout
    const chatAtr = await api('/api/my-ai/chat', 'POST', {
      message: 'حالت ATR با حد ضرر 1.5 ATR و خروج 40/30/30',
    });
    expect(chatAtr.status).toBe(200);
    const aRules = chatAtr.json.rules as { riskMode: string; slAtrMult: number; tp1ClosePct: number; tp2ClosePct: number; tp3ClosePct: number };
    expect(aRules.riskMode).toBe('ATR');
    expect(aRules.slAtrMult).toBe(1.5);
    expect(aRules.tp1ClosePct).toBe(40);
    expect(aRules.tp2ClosePct).toBe(30);
    expect(aRules.tp3ClosePct).toBe(30);

    const aSummary = chatAtr.json.structuredSummary as { riskMode: string; stopLossSummaryFa: string };
    expect(aSummary.riskMode).toBe('ATR');
    expect(aSummary.stopLossSummaryFa).toContain('1.5× ATR');
    expect(aSummary.stopLossSummaryFa).not.toContain('دقیقاً');

    const testRes = await api('/api/my-ai/test', 'POST', { symbol: 'BTCUSDT' });
    expect(testRes.status).toBe(200);
    expect(testRes.json.riskMode).toBe('ATR');
    expect(Number(testRes.json.estimatedAtrPct)).toBeGreaterThan(0);

    // 4. Activate and confirm tp1/tp2/tp3 close percentages are synced to bot_configs
    const actRes = await api('/api/my-ai/activate', 'POST', { active: true, startBot: true });
    expect(actRes.status).toBe(200);
    const cfg = await db
      .prepare(`SELECT tp1_close_pct, tp2_close_pct, tp3_close_pct FROM bot_configs WHERE user_id = ?`)
      .bind(userId)
      .first<{ tp1_close_pct: number; tp2_close_pct: number; tp3_close_pct: number }>();
    expect(cfg?.tp1_close_pct).toBe(40);
    expect(cfg?.tp2_close_pct).toBe(30);
    expect(cfg?.tp3_close_pct).toBe(30);

    // 5. Verify direct extractRulesFromConversation handles single-target & explicit percent restore
    const { next: restored } = extractRulesFromConversation('تک تارگت با حالت درصد ثابت حد ضرر 2 درصد حد سود 5 درصد', DEFAULT_TRAINED_RULES);
    expect(restored.riskMode).toBe('PERCENT');
    expect(restored.tp1ClosePct).toBe(100);
    expect(restored.tp2ClosePct).toBe(0);
    expect(restored.tp3ClosePct).toBe(0);
  });
});
