import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCustomStrategy, type Candle } from '@dollarino/core';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import { executeSignalForUser } from '../engine/executor.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { compileTrainedRulesToVisualDef, DEFAULT_TRAINED_RULES, extractRulesFromConversation } from '../routes/my-ai.js';
import { handleTelegramUpdate } from '../telegram/handler.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let db: D1Database;
const realFetch = globalThis.fetch;
const sentTelegramPayloads: Array<{ method: string; body: Record<string, unknown> }> = [];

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
    SESSION_JWT_SECRET: 'pt03-test-jwt-secret-key-2026',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_BOOTSTRAP_SECRET: 'pt03-bootstrap-secret-only',
    ALLOW_LIVE_TRADING: 'true',
    PUBLIC_WEB_URL: 'https://dollarino.test',
  };
}

function buildOscillatingCandles(count = 160): Candle[] {
  const start = 1_700_000_000_000;
  return Array.from({ length: count }, (_, i) => {
    const close = 50_000 + Math.sin(i * 0.35) * 1800 + Math.cos(i * 0.12) * 700;
    return {
      timestamp: start + i * 3600_000,
      open: close * 0.997,
      high: close * 1.008,
      low: close * 0.992,
      close,
      volume: 1000 + (i % 9) * 250,
    };
  });
}

describe('PT-03 MyAI Persian/English Direction Parsing, Ambiguity Guard & Execution Hard Guard', () => {
  let env: Env;
  let userId: string;
  let authHeader: string;

  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'dollarino-pt03-db' },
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
        const candles = buildOscillatingCandles(200);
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
        return new Response(JSON.stringify({ code: 0, price: '50000', data: [{ symbol: 'BTCUSDT', lastPrice: '50000' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.telegram.org/bot')) {
        const methodName = url.split('/').pop() || 'unknown';
        let parsedBody: Record<string, unknown> = {};
        if (typeof init?.body === 'string') {
          try {
            parsedBody = JSON.parse(init.body) as Record<string, unknown>;
          } catch {
            // ignore
          }
        }
        sentTelegramPayloads.push({ method: methodName, body: parsedBody });
        return new Response(JSON.stringify({ ok: true, result: { message_id: sentTelegramPayloads.length } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('hilinkup') || url.includes('/chat/completions')) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    'قوانین شما ثبت شد.\n<RULES_JSON>{"directionMode":"BOTH","timeframe":"1h","stopLossPct":2}</RULES_JSON>',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
        return realFetch(input, init);
      }
      return new Response(JSON.stringify({ ok: false }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    env = makeEnv();
    userId = 'usr_pt03_user';
    await db
      .prepare(
        `INSERT INTO users (id, username, email, password_hash, role, ui_mode, telegram_id, risk_terms_accepted_at)
         VALUES (?, 'pt03_user', 'pt03_user@dollarino.test', 'x:y', 'user', 'pro', '99001122', datetime('now'))`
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
      { sub: userId, email: 'pt03_user@dollarino.test', role: 'user', tok_ver: 1, exp: Math.floor(Date.now() / 1000) + 3600 },
      env.SESSION_JWT_SECRET
    )}`;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await mf.dispose();
  });

  beforeEach(async () => {
    sentTelegramPayloads.length = 0;
    await db.prepare(`DELETE FROM trades WHERE user_id = ?`).bind(userId).run();
    await db.prepare(`UPDATE users SET telegram_state = NULL WHERE id = ?`).bind(userId).run();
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
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, json };
  }

  it('PT-03 core reproduction: parses "فقط معاملات لانگ روی BTC تایم فریم 1h حد ضرر 2 درصد حد سود 4 درصد اهرم 3" as LONG_ONLY', async () => {
    const prompt = 'فقط معاملات لانگ روی BTC تایم فریم 1h حد ضرر 2 درصد حد سود 4 درصد اهرم 3';
    const chatRes = await api('/api/my-ai/chat', 'POST', { message: prompt });
    expect(chatRes.status).toBe(200);
    const chatRules = chatRes.json.rules as {
      directionMode: string;
      timeframe: string;
      symbols: string[];
      stopLossPct: number;
      takeProfitPct: number;
      maxLeverage: number;
    };
    expect(chatRules.directionMode).toBe('LONG_ONLY');
    expect(chatRules.timeframe).toBe('1h');
    expect(chatRules.symbols).toContain('BTCUSDT');
    expect(chatRules.stopLossPct).toBe(2);
    expect(chatRules.takeProfitPct).toBe(4);
    expect(chatRules.maxLeverage).toBe(3);

    const getRes = await api('/api/my-ai');
    expect(getRes.status).toBe(200);
    const agent = getRes.json.agent as { isTrained: boolean; rules: { directionMode: string } };
    expect(agent.isTrained).toBe(true);
    expect(agent.rules.directionMode).toBe('LONG_ONLY');
  });

  it('PT-03 handles Arabic Yeh/Kaf, ZWNJ, Persian synonyms, English short-only, negation & contradictory inputs', async () => {
    // 1. "فقط خرید" & Arabic Kaf/Yeh + ZWNJ
    const p1 = extractRulesFromConversation('فقط\u200cخرید روي بيت\u200cكوين تايم ۱۵ دقيقه اهرم ۳', DEFAULT_TRAINED_RULES);
    expect(p1.next.directionMode).toBe('LONG_ONLY');
    expect(p1.next.symbols).toContain('BTCUSDT');
    expect(p1.next.timeframe).toBe('15m');
    expect(p1.next.maxLeverage).toBe(3);

    // 2. Short-only English & Persian
    const p2 = extractRulesFromConversation('short-only on SOL 1h SL 2% TP 5%', DEFAULT_TRAINED_RULES);
    expect(p2.next.directionMode).toBe('SHORT_ONLY');
    expect(p2.next.symbols).toContain('SOLUSDT');

    const p3 = extractRulesFromConversation('فقط معاملات شورت روی اتریوم ۴ ساعته', DEFAULT_TRAINED_RULES);
    expect(p3.next.directionMode).toBe('SHORT_ONLY');
    expect(p3.next.symbols).toContain('ETHUSDT');
    expect(p3.next.timeframe).toBe('4h');

    // 3. Explicit negation of opposite side -> LONG_ONLY / SHORT_ONLY
    const p4 = extractRulesFromConversation('به هیچ وجه لانگ باز نکن فقط روی BTC 1h', DEFAULT_TRAINED_RULES);
    expect(p4.next.directionMode).toBe('SHORT_ONLY');

    // 4. Negation of exclusivity ("فقط معاملات لانگ باز نکن") is ambiguous -> MUST ask clarification, NOT expand to BOTH!
    const chatAmbiguous = await api('/api/my-ai/chat', 'POST', {
      message: 'فقط معاملات لانگ باز نکن',
    });
    expect(chatAmbiguous.status).toBe(200);
    expect(chatAmbiguous.json.needsClarification).toBe(true);
    expect(typeof chatAmbiguous.json.clarificationQuestion).toBe('string');

    // Activation must be blocked while clarification is pending
    const blockedActivate = await api('/api/my-ai/activate', 'POST', { active: true, startBot: false });
    expect(blockedActivate.status).toBe(400);

    // 5. Contradictory command ("فقط لانگ و فقط شورت") -> MUST NOT expand to BOTH, MUST ask clarification!
    // First train valid LONG_ONLY
    await api('/api/my-ai/chat', 'POST', { message: 'فقط معاملات لانگ روی BTC تایم 1h حد ضرر 2% حد سود 4% اهرم 3' });
    const contradiction = await api('/api/my-ai/chat', 'POST', {
      message: 'فقط لانگ و فقط شورت بگیر',
    });
    expect(contradiction.status).toBe(200);
    expect(contradiction.json.needsClarification).toBe(true);
    expect((contradiction.json.rules as { directionMode: string }).directionMode).toBe('LONG_ONLY');
  });

  it('PT-03 enforces directionMode as a hard guard at compiler/evaluator and order execution levels', async () => {
    // Train LONG_ONLY via MyAI chat
    const chatRes = await api('/api/my-ai/chat', 'POST', {
      message: 'فقط معاملات لانگ روی BTC تایم فریم 1h حد ضرر 2 درصد حد سود 4 درصد اهرم 3',
    });
    expect(chatRes.status).toBe(200);

    // Visual compiler + evaluator must produce zero SHORT signals for LONG_ONLY
    const rules = chatRes.json.rules as Parameters<typeof compileTrainedRulesToVisualDef>[0];
    const visualDef = compileTrainedRulesToVisualDef(rules, 'PT03 Long Only');
    expect(visualDef.shortRules).toHaveLength(0);
    expect(visualDef.longRules.length).toBeGreaterThan(0);

    const evalRes = evaluateCustomStrategy('visual', JSON.stringify(visualDef), buildOscillatingCandles(200), '1h');
    const shortSignals = evalRes.signals.filter((s) => s.signal === 'SHORT');
    expect(shortSignals).toHaveLength(0);

    // Hard guard in executeSignalForUser: even if bot_configs.direction_mode is stale ('BOTH'),
    // a SHORT signal from my_custom_ai MUST be rejected!
    await db.prepare(`UPDATE bot_configs SET direction_mode = 'BOTH', bot_state = 'RUNNING_PAPER' WHERE user_id = ?`).bind(userId).run();

    const shortExec = await executeSignalForUser(
      env,
      userId,
      {
        symbol: 'BTCUSDT',
        direction: 'SHORT',
        timeframe: '1h',
        price: '50000',
        stopLoss: '51000',
        tp1: '48000',
        tp2: '47000',
        tp3: '46000',
        leverage: 3,
      },
      { strategyKey: 'my_custom_ai', forceBypassState: true }
    );
    expect(shortExec.ok).toBe(false);
    expect(shortExec.error).toMatch(/LONG_ONLY|DIRECTION_FILTERED/);

    const openTradesAfterShort = await db.prepare(`SELECT id FROM trades WHERE user_id = ?`).bind(userId).all();
    expect(openTradesAfterShort.results).toHaveLength(0);

    // LONG signal on the same setup succeeds
    const longExec = await executeSignalForUser(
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
      },
      { strategyKey: 'my_custom_ai', forceBypassState: true }
    );
    expect(longExec.ok).toBe(true);
  });

  it('PT-03 blocks ambiguous activation across API, execution & Telegram and syncs direction upon clarification', async () => {
    // 1. Ambiguous negated exclusivity ("فقط معاملات لانگ باز نکن") sets needsClarification & blocks activate + execution
    const ambRes = await api('/api/my-ai/chat', 'POST', {
      message: 'فقط معاملات لانگ باز نکن',
    });
    expect(ambRes.status).toBe(200);
    expect(ambRes.json.needsClarification).toBe(true);
    expect(ambRes.json.isTrained).toBe(false);
    expect(String(ambRes.json.clarificationQuestion || '')).not.toBe('');
    expect(ambRes.json.structuredSummary).toBeTruthy();

    const blockedAct = await api('/api/my-ai/activate', 'POST', { active: true, startBot: true });
    expect(blockedAct.status).toBe(400);
    expect(blockedAct.json.code).toBe('MY_AI_NEEDS_CLARIFICATION');

    const blockedExec = await executeSignalForUser(
      env,
      userId,
      {
        symbol: 'BTCUSDT',
        direction: 'LONG',
        timeframe: '15m',
        price: '50000',
        stopLoss: '49000',
        tp1: '52000',
        tp2: '53000',
        tp3: '54000',
        leverage: 3,
      },
      { strategyKey: 'my_custom_ai', forceBypassState: true }
    );
    expect(blockedExec.ok).toBe(false);
    expect(blockedExec.error).toContain('MY_AI_NEEDS_CLARIFICATION');

    // 2. Telegram tg_myai_activate also rejects ambiguous rules and asks for clarification
    await handleTelegramUpdate(env, 'pt03-tg-token', {
      update_id: 3001,
      callback_query: {
        id: 'cq_pt03_blocked',
        from: { id: 99001122, first_name: 'PT03', username: 'pt03_user' },
        message: { chat: { id: 99001122, type: 'private' }, message_id: 11 },
        data: 'tg_myai_activate',
      },
    });
    expect(sentTelegramPayloads.some((p) => String(p.body.text || '').includes('شفاف‌سازی'))).toBe(true);

    // 3. Explicit clarification via API resolves needsClarification -> SHORT_ONLY & unlocks activation
    const clearRes = await api('/api/my-ai/chat', 'POST', {
      message: 'فقط شورت با EMA 9/21 روی BTC تایم فریم 15m اهرم 4',
    });
    expect(clearRes.status).toBe(200);
    expect(clearRes.json.needsClarification).toBe(false);
    expect((clearRes.json.rules as { directionMode: string }).directionMode).toBe('SHORT_ONLY');
    expect((clearRes.json.structuredSummary as { directionLabelFa: string }).directionLabelFa).toContain('SHORT_ONLY');

    const getRes = await api('/api/my-ai');
    expect(getRes.status).toBe(200);
    expect((getRes.json.agent as { needsClarification: boolean; isTrained: boolean }).needsClarification).toBe(false);
    expect((getRes.json.agent as { needsClarification: boolean; isTrained: boolean }).isTrained).toBe(true);

    const actOk = await api('/api/my-ai/activate', 'POST', { active: true, startBot: true });
    expect(actOk.status).toBe(200);

    const cfgAfterApi = await db
      .prepare(`SELECT direction_mode, entry_timeframe, max_leverage FROM bot_configs WHERE user_id = ?`)
      .bind(userId)
      .first<{ direction_mode: string; entry_timeframe: string; max_leverage: number }>();
    expect(cfgAfterApi?.direction_mode).toBe('SHORT_ONLY');
    expect(cfgAfterApi?.entry_timeframe).toBe('15m');
    expect(cfgAfterApi?.max_leverage).toBe(4);

    // 4. Telegram AWAIT_MYAI_TEACH + tg_myai_activate syncs LONG_ONLY to bot_configs
    sentTelegramPayloads.length = 0;
    await db
      .prepare(`UPDATE users SET telegram_state = ? WHERE id = ?`)
      .bind(JSON.stringify({ step: 'AWAIT_MYAI_TEACH' }), userId)
      .run();

    await handleTelegramUpdate(env, 'pt03-tg-token', {
      update_id: 3002,
      message: {
        message_id: 12,
        chat: { id: 99001122, type: 'private' },
        from: { id: 99001122, first_name: 'PT03', username: 'pt03_user' },
        text: 'فقط معاملات لانگ روی ETH تایم فریم 1h اهرم 3',
      },
    });
    expect(sentTelegramPayloads.some((p) => String(p.body.text || '').includes('LONG_ONLY'))).toBe(true);

    await handleTelegramUpdate(env, 'pt03-tg-token', {
      update_id: 3003,
      callback_query: {
        id: 'cq_pt03_activate',
        from: { id: 99001122, first_name: 'PT03', username: 'pt03_user' },
        message: { chat: { id: 99001122, type: 'private' }, message_id: 13 },
        data: 'tg_myai_activate',
      },
    });

    const cfgAfterTg = await db
      .prepare(`SELECT strategy_key, direction_mode, entry_timeframe, max_leverage FROM bot_configs WHERE user_id = ?`)
      .bind(userId)
      .first<{ strategy_key: string; direction_mode: string; entry_timeframe: string; max_leverage: number }>();
    expect(cfgAfterTg?.strategy_key).toBe('my_custom_ai');
    expect(cfgAfterTg?.direction_mode).toBe('LONG_ONLY');
    expect(cfgAfterTg?.entry_timeframe).toBe('1h');
    expect(cfgAfterTg?.max_leverage).toBe(3);
  });

  it('PT-03 prevents LLM <RULES_JSON> from overriding explicit directionMode to BOTH', async () => {
    const envWithMockAi: Env = { ...env, HILINKUP_API_KEY: 'pt03-mock-llm-key' };
    const res = await worker.fetch(
      new Request('https://dollarino.test/api/my-ai/chat', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: 'فقط معاملات لانگ روی BTC تایم فریم 1h اهرم 3',
        }),
      }),
      envWithMockAi
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      rules: { directionMode: string; timeframe: string };
    };
    expect(json.ok).toBe(true);
    // Even though the mocked LLM returned <RULES_JSON>{"directionMode":"BOTH"}</RULES_JSON>,
    // explicit LONG_ONLY from user instruction MUST NOT be overridden!
    expect(json.rules.directionMode).toBe('LONG_ONLY');
    expect(json.rules.timeframe).toBe('1h');
  });
});
