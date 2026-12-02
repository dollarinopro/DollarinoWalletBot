import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { compileTrainedRulesToVisualDef, DEFAULT_TRAINED_RULES, extractRulesFromConversation } from '../routes/my-ai.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let rawDb: D1Database;
let fetchSpy: { mockRestore: () => void };

const MOCK_PRICES: Record<string, number> = {
  BTCUSDT: 85000,
  ETHUSDT: 2800,
  SOLUSDT: 160,
  BNBUSDT: 600,
  XRPUSDT: 2.4,
  PEPEUSDT: 0.0000084,
};


const TEST_JWT_SECRET = 'test-jwt-secret-key-min-32-chars-for-sec4-testing';

function buildMockEnv(db: D1Database): Env {
  return {
    DB: db,
    TRADING_BOT_DO: {
      idFromName: () => ({ toString: () => 'global-coordinator' } as DurableObjectId),
      get: () =>
        ({
          fetch: async () => new Response('{"ok":true}', { status: 200 }),
        }) as unknown as DurableObjectStub,
    } as unknown as DurableObjectNamespace,
    SESSION_JWT_SECRET: TEST_JWT_SECRET,
    MASTER_ENCRYPTION_KEY: 'test-master-key-32-chars-min-sec4-testing-key!',
  };
}

async function seedUser(db: D1Database, id: string, opts?: { acceptRisk?: boolean; paperBalance?: number; execMode?: 'AUTO' | 'MANUAL_CONFIRM' }): Promise<string> {
  const acceptRisk = opts?.acceptRisk !== false;
  const paperBalance = opts?.paperBalance ?? 10000;
  const execMode = opts?.execMode ?? 'AUTO';
  await db
    .prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at, email_verified)
       VALUES (?, ?, ?, 'hash_x', 'user', ${acceptRisk ? "datetime('now')" : 'NULL'}, 1)`
    )
    .bind(id, `u_${id}`, `${id}@gmail.com`)
    .run();
  await ensureUserDefaults(db, id);
  await db
    .prepare(
      `UPDATE bot_configs
       SET bot_state = 'STOPPED',
           trading_mode = 'PAPER',
           trading_mode_selected = ?,
           paper_balance = ?,
           custom_paper_balance = ?,
           margin_pct = 10,
           trade_execution_mode = ?
       WHERE user_id = ?`
    )
    .bind(acceptRisk ? 1 : 0, paperBalance.toFixed(2), String(paperBalance), execMode, id)
    .run();
  return signJwt({ sub: id, username: `u_${id}`, role: 'user' }, TEST_JWT_SECRET);
}

beforeAll(async () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const migrationsDir = path.resolve(__dirname, '../../../../migrations');
  mf = createTestMiniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok"); } }',
    d1Databases: { DB: 'test-sec4-db' },
  });
  rawDb = await mf.getD1Database('DB');

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const f of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, f), 'utf8');
    for (const st of splitSqlStatements(sql)) {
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
      const limit = Math.min(360, Number(u.searchParams.get('limit') || 200));
      const px = MOCK_PRICES[sym] ?? 100;
      const now = Date.now();
      return new Response(
        JSON.stringify({
          code: 0,
          data: Array.from({ length: limit }, (_, idx) => {
            const c = px * (1 + Math.sin(idx * 0.25) * 0.015);
            return {
              time: now - (limit - idx) * 15 * 60_000,
              open: String(c * 0.998),
              high: String(c * 1.005),
              low: String(c * 0.995),
              close: String(c),
              baseVol: String(1200 + (idx % 7) * 300),
            };
          }),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: false, error: 'unexpected external fetch' }), { status: 404 });
  });
});

afterAll(async () => {
  fetchSpy?.mockRestore();
  await mf?.dispose();
});

describe('Section 4 — AI Chat, Vision, My AI Training, Backtester & Model Control', () => {
  it('extracts Persian numerals & Persian coin names and compiles correct RSI_BELOW/RSI_ABOVE polarity', () => {
    const prompt = 'سبک اسکلپ ۱۵ دقیقه روی بیت‌کوین و اتریوم با EMA 9/21 و RSI زیر ۲۸، حد ضرر ۱.۵٪ و حد سود ۶٪ و اهرم ۴x';
    const { next } = extractRulesFromConversation(prompt, DEFAULT_TRAINED_RULES);

    expect(next.style).toBe('SCALP');
    expect(next.timeframe).toBe('15m');
    expect(next.symbols).toContain('BTCUSDT');
    expect(next.symbols).toContain('ETHUSDT');
    expect(next.indicators).toContain('EMA_CROSS');
    expect(next.indicators).toContain('RSI');
    expect(next.emaFast).toBe(9);
    expect(next.emaSlow).toBe(21);
    expect(next.rsiOversold).toBe(28);
    expect(next.stopLossPct).toBe(1.5);
    expect(next.takeProfitPct).toBe(6);
    expect(next.maxLeverage).toBe(4);

    const visual = compileTrainedRulesToVisualDef(next, 'Test Agent');
    const longRsi = visual.longRules.find((r) => r.id === 'ai_l_rsi');
    const shortRsi = visual.shortRules.find((r) => r.id === 'ai_s_rsi');
    expect(longRsi?.kind).toBe('RSI_BELOW');
    expect(shortRsi?.kind).toBe('RSI_ABOVE');
  });

  it('enforces untrained My AI guard, supports Persian chat training, backtesting, multi-engine activation & reset', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec4_myai_user';
    const token = await seedUser(rawDb, uid, { acceptRisk: true, paperBalance: 8500 });

    // Enable STRATEGY first so we verify My AI activation keeps other engines concurrently enabled
    await worker.fetch(
      new Request('https://test.local/api/trading/engines/toggle', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ engine: 'STRATEGY', enabled: true }),
      }),
      env
    );

    const initGet = await worker.fetch(
      new Request('https://test.local/api/my-ai', { headers: { authorization: `Bearer ${token}` } }),
      env
    );
    expect(initGet.status).toBe(200);
    const initJson = (await initGet.json()) as { agent: { isTrained: boolean } };
    expect(initJson.agent.isTrained).toBe(false);

    // Activating an untrained My AI must return 400 MY_AI_UNTRAINED
    const blockedAct = await worker.fetch(
      new Request('https://test.local/api/my-ai/activate', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ active: true, startBot: true }),
      }),
      env
    );
    expect(blockedAct.status).toBe(400);
    const blockedBody = (await blockedAct.json()) as { code?: string };
    expect(blockedBody.code).toBe('MY_AI_UNTRAINED');

    // Train My AI via chat using Persian digits and coin alias
    const chatRes = await worker.fetch(
      new Request('https://test.local/api/my-ai/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({
          message: 'استراتژی سوئینگ ۱ ساعته روی سولانا و BTC با EMA 9/21 و RSI زیر ۳۳، حد ضرر ۱.۵٪ و حد سود ۴.۵٪ و اهرم ۶x',
        }),
      }),
      env
    );
    expect(chatRes.status).toBe(200);
    const chatJson = (await chatRes.json()) as {
      ok: boolean;
      isTrained: boolean;
      rules: { timeframe: string; symbols: string[]; maxLeverage: number; stopLossPct: number; takeProfitPct: number };
    };
    expect(chatJson.ok).toBe(true);
    expect(chatJson.isTrained).toBe(true);
    expect(chatJson.rules.timeframe).toBe('1h');
    expect(chatJson.rules.symbols).toContain('SOLUSDT');
    expect(chatJson.rules.maxLeverage).toBe(6);
    expect(chatJson.rules.stopLossPct).toBe(1.5);

    // Run live test / backtest using user's paperBalance
    const testRes = await worker.fetch(
      new Request('https://test.local/api/my-ai/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ symbol: 'sol' }),
      }),
      env
    );
    expect(testRes.status).toBe(200);
    const testJson = (await testRes.json()) as { ok: boolean; symbol: string; initialBalance: number; backtest: { metrics: { totalTrades: number } } | null };
    expect(testJson.ok).toBe(true);
    expect(testJson.symbol).toBe('SOLUSDT');
    expect(testJson.initialBalance).toBe(8500);
    expect(testJson.backtest).not.toBeNull();

    // Now activation succeeds and keeps STRATEGY enabled concurrently
    const actRes = await worker.fetch(
      new Request('https://test.local/api/my-ai/activate', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ active: true, startBot: true }),
      }),
      env
    );
    expect(actRes.status).toBe(200);
    const cfgRow = await rawDb
      .prepare(`SELECT active_engines_json, bot_state, entry_timeframe FROM bot_configs WHERE user_id = ?`)
      .bind(uid)
      .first<{ active_engines_json: string; bot_state: string; entry_timeframe: string }>();
    const engines = JSON.parse(cfgRow!.active_engines_json) as string[];
    expect(engines).toContain('MY_AI');
    expect(engines).toContain('STRATEGY');
    expect(cfgRow!.bot_state).toBe('RUNNING_PAPER');
    expect(cfgRow!.entry_timeframe).toBe('1h');

    // Reset reverts to blank untrained state and disables MY_AI engine
    const resetRes = await worker.fetch(
      new Request('https://test.local/api/my-ai/reset', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(resetRes.status).toBe(200);
    const resetJson = (await resetRes.json()) as { isTrained: boolean };
    expect(resetJson.isTrained).toBe(false);
    const afterResetAgent = await rawDb
      .prepare(`SELECT is_active_for_trading, last_trained_at FROM user_ai_agents WHERE user_id = ?`)
      .bind(uid)
      .first<{ is_active_for_trading: number; last_trained_at: string | null }>();
    expect(afterResetAgent?.is_active_for_trading).toBe(0);
    expect(afterResetAgent?.last_trained_at).toBeNull();
  });

  it('supports AI assistant chat, model switching, BYOAI SSRF guard & CRUD, Chart AI normalization, and Pine Script backtest', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec4_chat_user';
    const token = await seedUser(rawDb, uid, { acceptRisk: true, paperBalance: 10000 });

    // SSRF guard on personal AI Base URL
    const ssrfRes = await worker.fetch(
      new Request('https://test.local/api/connections/ai', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({
          provider: 'openai_compatible',
          model: 'gpt-4o-mini',
          baseUrl: 'http://127.0.0.1:8080/v1',
          apiKey: 'sk-test-ssrf-blocked-1234',
        }),
      }),
      env
    );
    expect(ssrfRes.status).toBe(400);

    // Valid personal AI key creation + visibility in selectable models + deletion
    const addByo = await worker.fetch(
      new Request('https://test.local/api/connections/ai', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({
          provider: 'openai',
          model: 'gpt-4o-mini',
          label: 'My Test Vision Model',
          apiKey: 'sk-valid-key-masked-9999',
        }),
      }),
      env
    );
    expect(addByo.status).toBe(200);
    const addJson = (await addByo.json()) as { id: string };

    const modelsRes = await worker.fetch(
      new Request('https://test.local/api/ai-assistant/models', { headers: { authorization: `Bearer ${token}` } }),
      env
    );
    expect(modelsRes.status).toBe(200);
    const modelsJson = (await modelsRes.json()) as { models: Array<{ id: string; source: string; supportsVision: boolean }> };
    expect(modelsJson.models.some((m) => m.id === 'dollarino-live-ai')).toBe(true);
    expect(modelsJson.models.some((m) => m.source === 'USER' && m.supportsVision)).toBe(true);

    // Chat via built-in live AI assistant
    const chatRes = await worker.fetch(
      new Request('https://test.local/api/ai-assistant/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({
          modelId: 'dollarino-live-ai',
          message: 'تحلیل لحظه‌ای بیت‌کوین و ستاپ ورود',
          currentSymbol: 'BTCUSDT',
        }),
      }),
      env
    );
    expect(chatRes.status).toBe(200);
    const chatData = (await chatRes.json()) as { sessionId: string; reply: string; modelId: string };
    expect(chatData.sessionId).toBeTruthy();
    expect(chatData.reply.length).toBeGreaterThan(20);

    // Cleanup BYOAI key
    const delByo = await worker.fetch(
      new Request(`https://test.local/api/connections/ai/${addJson.id}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(delByo.status).toBe(200);

    // Chart AI normalizes lowercase symbol and persists chat
    const chartRes = await worker.fetch(
      new Request('https://test.local/api/chart-ai/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ symbol: 'btc', timeframe: '15m', prompt: 'Key levels and setup' }),
      }),
      env
    );
    expect(chartRes.status).toBe(200);
    const chartJson = (await chartRes.json()) as { chatId: string; analysis: { summary: string } };
    expect(chartJson.chatId).toBeTruthy();
    expect(chartJson.analysis.summary.length).toBeGreaterThan(10);

    // Pine Script evaluation & backtest endpoint
    const pineCode = [
      '//@version=5',
      'strategy("Sec4 EMA RSI", overlay=true)',
      'f = ta.ema(close, 9)',
      's = ta.ema(close, 21)',
      'if ta.crossover(f, s)',
      '    strategy.entry("L", strategy.long)',
      'if ta.crossunder(f, s)',
      '    strategy.entry("S", strategy.short)',
    ].join('\n');
    const evalRes = await worker.fetch(
      new Request('https://test.local/api/trading/strategies/evaluate', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ language: 'pine', code: pineCode, symbol: 'BTCUSDT', timeframe: '15m' }),
      }),
      env
    );
    expect(evalRes.status).toBe(200);
    const evalJson = (await evalRes.json()) as { valid: boolean; backtestSummary: { metrics: { totalTrades: number }; equityCurve: Array<{ equity: number }> } | null };
    expect(evalJson.valid).toBe(true);
    expect(evalJson.backtestSummary).not.toBeNull();
  });

  it('enforces onboarding gate on /ai-agent/run and /ai-scan-now with autoExecute', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec4_gate_user';
    const token = await seedUser(rawDb, uid, { acceptRisk: false, paperBalance: 5000 });

    const runBlocked = await worker.fetch(
      new Request('https://test.local/api/trading/ai-agent/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ symbol: 'BTCUSDT', timeframe: '15m', executeIfSignal: true }),
      }),
      env
    );
    expect(runBlocked.status).toBe(403);

    const scanBlocked = await worker.fetch(
      new Request('https://test.local/api/trading/ai-scan-now', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ symbol: 'BTCUSDT', timeframe: '15m', autoExecute: true }),
      }),
      env
    );
    expect(scanBlocked.status).toBe(403);
  });
});
