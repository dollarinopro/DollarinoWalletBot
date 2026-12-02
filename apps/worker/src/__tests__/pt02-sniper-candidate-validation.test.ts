import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let db: D1Database;
const realFetch = globalThis.fetch;

// Valid format addresses for Solana & BSC
const VALID_SOL_TOKEN = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const VALID_SOL_PAIR = 'A8nPhpCJqtqHdqUk35Uj9Hy2YsGXFkCZGuNwvkD3k7VC';
const VALID_BSC_TOKEN = '0x1234567890abcdef1234567890abcdef12345678';
const VALID_BSC_PAIR = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';

type MockBehavior = {
  dexPoolsMode: 'VALID_SOL' | 'VALID_BSC' | 'EMPTY' | 'PRICE_DRIFTED' | 'LOW_LIQ' | 'TOO_OLD';
  safetyMode: 'SAFE' | 'HONEYPOT' | 'HIGH_TAX' | 'UNKNOWN';
};

let mockBehavior: MockBehavior = {
  dexPoolsMode: 'VALID_SOL',
  safetyMode: 'SAFE',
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
    SESSION_JWT_SECRET: 'pt02-test-jwt-secret-key-2026',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_BOOTSTRAP_SECRET: 'pt02-bootstrap-secret-only',
    ALLOW_LIVE_TRADING: 'true',
    PUBLIC_WEB_URL: 'https://dollarino.test',
  };
}

describe('PT-02 Sniper Server-Side Candidate Provenance, Quote & Safety Re-Verification', () => {
  let env: Env;
  let paperUid: string;
  let paperAuth: string;
  let liveUid: string;
  let liveAuth: string;

  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'dollarino-pt02-db' },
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

      // 1. DexScreener token boosts / profiles / pools / search / token-pairs
      if (url.includes('api.dexscreener.com')) {
        if (url.includes('/token-boosts/') || url.includes('/token-profiles/')) {
          return new Response(
            JSON.stringify([
              {
                chainId: 'solana',
                tokenAddress: VALID_SOL_TOKEN,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.includes('/metas/trending/')) {
          return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }

        if (mockBehavior.dexPoolsMode === 'EMPTY') {
          if (url.includes('/token-pairs/') || url.includes('/tokens/v1/')) {
            return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
          }
          return new Response(JSON.stringify({ pairs: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }

        const isBsc = mockBehavior.dexPoolsMode === 'VALID_BSC';
        const priceUsd = mockBehavior.dexPoolsMode === 'PRICE_DRIFTED' ? '0.60' : '0.25';
        const liqUsd = mockBehavior.dexPoolsMode === 'LOW_LIQ' ? 8_000 : 250_000;
        const ageMs = mockBehavior.dexPoolsMode === 'TOO_OLD' ? 86400_000 * 50 : 3600_000 * 2;
        const pairObj = {
          chainId: isBsc ? 'bsc' : 'solana',
          dexId: isBsc ? 'pancakeswap' : 'raydium',
          url: `https://dexscreener.com/${isBsc ? 'bsc' : 'solana'}/${isBsc ? VALID_BSC_PAIR : VALID_SOL_PAIR}`,
          pairAddress: isBsc ? VALID_BSC_PAIR : VALID_SOL_PAIR,
          baseToken: {
            address: isBsc ? VALID_BSC_TOKEN : VALID_SOL_TOKEN,
            name: isBsc ? 'Valid BSC Gem' : 'Bonk Safe Gem',
            symbol: isBsc ? 'BSCGEM' : 'SAFEGEM',
          },
          quoteToken: { address: 'USDT', name: 'Tether USD', symbol: 'USDT' },
          priceNative: '1',
          priceUsd,
          txns: { m5: { buys: 35, sells: 10 }, h1: { buys: 260, sells: 90 }, h24: { buys: 2400, sells: 900 } },
          volume: { m5: 42000, h1: 210000, h24: 1850000 },
          priceChange: { m5: 6.5, h1: 22.0, h24: 55.0 },
          liquidity: { usd: liqUsd, base: 500000, quote: liqUsd / 2 },
          fdv: 3_500_000,
          marketCap: 3_500_000,
          pairCreatedAt: Date.now() - ageMs,
          info: { websites: [{ url: 'https://safegem.example' }], socials: [{ type: 'twitter', url: 'https://x.com/safegem' }] },
        };

        if (url.includes('/token-pairs/') || url.includes('/tokens/v1/')) {
          return new Response(JSON.stringify([pairObj]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({ pairs: [pairObj] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      // 2. GoPlus token security
      if (url.includes('api.gopluslabs.io')) {
        if (mockBehavior.safetyMode === 'UNKNOWN') {
          return new Response(JSON.stringify({ code: 1, result: {} }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const addrKey = url.includes('solana') ? VALID_SOL_TOKEN : VALID_BSC_TOKEN.toLowerCase();
        const isHp = mockBehavior.safetyMode === 'HONEYPOT' ? '1' : '0';
        const tax = mockBehavior.safetyMode === 'HIGH_TAX' ? '0.25' : '0.01';
        return new Response(
          JSON.stringify({
            code: 1,
            result: {
              [addrKey]: {
                is_honeypot: isHp,
                is_mintable: '0',
                cannot_sell_all: '0',
                buy_tax: tax,
                sell_tax: tax,
                lp_holders: [{ is_locked: 1, percent: '0.95' }],
                holders: [{ percent: '0.05' }],
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // 3. RugCheck for Solana
      if (url.includes('api.rugcheck.xyz')) {
        if (mockBehavior.safetyMode === 'UNKNOWN') {
          return new Response(JSON.stringify({}), { status: 503 });
        }
        return new Response(
          JSON.stringify({
            score: mockBehavior.safetyMode === 'HONEYPOT' ? 10000 : 120,
            risks: mockBehavior.safetyMode === 'HONEYPOT' ? [{ name: 'Freeze Authority', level: 'danger' }] : [],
            rugged: mockBehavior.safetyMode === 'HONEYPOT',
            tokenMeta: { mutable: false },
            markets: [{ lp: { lpLockedPct: 95 } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('api.honeypot.is')) {
        if (mockBehavior.safetyMode === 'UNKNOWN') {
          return new Response(JSON.stringify({}), { status: 503 });
        }
        return new Response(
          JSON.stringify({
            honeypotResult: { isHoneypot: mockBehavior.safetyMode === 'HONEYPOT' },
            simulationResult: {
              buyTax: mockBehavior.safetyMode === 'HIGH_TAX' ? 25 : 1,
              sellTax: mockBehavior.safetyMode === 'HIGH_TAX' ? 25 : 1,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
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

    paperUid = 'usr_pt02_paper';
    await db.prepare(
      `INSERT INTO users (id, username, email, password_hash, role, ui_mode, risk_terms_accepted_at)
       VALUES (?, 'pt02_paper', 'pt02_paper@dollarino.test', 'x:y', 'user', 'pro', datetime('now'))`
    )
      .bind(paperUid)
      .run();
    await ensureUserDefaults(db, paperUid);
    await db.prepare(
      `UPDATE bot_configs
       SET trading_mode = 'PAPER',
           paper_balance = '10000',
           trading_mode_selected = 1,
           risk_profile_json = ?
       WHERE user_id = ?`
    )
      .bind(JSON.stringify({ preset: 'balanced', riskTermsAcceptedAt: '2026-11-29T00:00:00Z' }), paperUid)
      .run();
    paperAuth = `Bearer ${await signJwt(
      { sub: paperUid, email: 'pt02_paper@dollarino.test', role: 'user', tok_ver: 1, exp: Math.floor(Date.now() / 1000) + 3600 },
      env.SESSION_JWT_SECRET
    )}`;

    liveUid = 'usr_pt02_live';
    await db.prepare(
      `INSERT INTO users (id, username, email, password_hash, role, ui_mode, email_verified, risk_terms_accepted_at, trust_wallet_verified, trust_wallet_address)
       VALUES (?, 'pt02_live', 'pt02_live@dollarino.test', 'x:y', 'user', 'pro', 1, datetime('now'), 1, '0x71C7656EC7ab88b098defB751B7401B5f6d8976F')`
    )
      .bind(liveUid)
      .run();
    await ensureUserDefaults(db, liveUid);
    await db.prepare(
      `UPDATE bot_configs
       SET trading_mode = 'LIVE',
           trading_mode_selected = 1,
           risk_profile_json = ?
       WHERE user_id = ?`
    )
      .bind(JSON.stringify({ preset: 'balanced', riskTermsAcceptedAt: '2026-11-29T00:00:00Z' }), liveUid)
      .run();
    liveAuth = `Bearer ${await signJwt(
      { sub: liveUid, email: 'pt02_live@dollarino.test', role: 'user', tok_ver: 1, exp: Math.floor(Date.now() / 1000) + 3600 },
      env.SESSION_JWT_SECRET
    )}`;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await mf.dispose();
  });

  beforeEach(async () => {
    mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'SAFE' };
    await db.prepare(`DELETE FROM dex_trades WHERE user_id IN (?, ?)`).bind(paperUid, liveUid).run();
    await db.prepare(`DELETE FROM signals WHERE user_id IN (?, ?)`).bind(paperUid, liveUid).run();
    await db.prepare(`DELETE FROM new_listing_events`).run();
    await db
      .prepare(
        `UPDATE bot_configs
         SET paper_balance = '10000',
             sniper_budget_usd = 25,
             sniper_min_safety_score = 75,
             sniper_min_liquidity_usd = 25000,
             sniper_max_pair_age_hours = 24,
             sniper_max_pair_age_minutes = 1440,
             sniper_max_tax_pct = 5,
             sniper_max_open_positions = 3,
             sniper_networks_json = '["solana","bsc","base"]'
         WHERE user_id IN (?, ?)`
      )
      .bind(paperUid, liveUid)
      .run();
  });

  async function api(auth: string, pathUrl: string, method = 'GET', body?: unknown) {
    const req = new Request(`https://dollarino.test${pathUrl}`, {
      method,
      headers: {
        Authorization: auth,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, json };
  }

  it(
    'PT-02 core reproduction: rejects forged QA_UNSAFE candidate payload with zero DB/balance side effects',
    async () => {
      // Configure strict sniper criteria matching Pro-Trader Report PT-02
      await db
        .prepare(
          `UPDATE bot_configs
           SET sniper_min_safety_score = 95,
               sniper_min_liquidity_usd = 100000,
               sniper_max_open_positions = 1,
               sniper_max_pair_age_hours = 24,
               sniper_max_pair_age_minutes = 1440
           WHERE user_id = ?`
        )
        .bind(paperUid)
        .run();

      const res = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'QA_UNSAFE',
          chainId: 'solana',
          tokenAddress: 'QA-NOT-A-TOKEN',
          pairAddress: 'QA-NOT-A-PAIR',
          priceUsd: 1,
          safetyScore: 0,
          liquidityUsd: 0,
          ageHours: 1000,
          riskFlags: ['QA invalid candidate'],
        },
      });

      expect(res.status).toBe(400);
      expect(res.json.ok).not.toBe(true);

      // Even with all optional string fields supplied (dexId, name, source), forged payload is still rejected
      const resFull = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'QA_UNSAFE',
          name: 'QA Unsafe Full',
          dexId: 'raydium',
          source: 'DEX_BOOM_MEME',
          chainId: 'solana',
          tokenAddress: 'QA-NOT-A-TOKEN',
          pairAddress: 'QA-NOT-A-PAIR',
          priceUsd: 1,
          safetyScore: 0,
          liquidityUsd: 0,
          ageHours: 1000,
          riskFlags: ['QA invalid candidate'],
        },
      });
      expect(resFull.status).toBe(400);
      expect(resFull.json.code).toBe('INVALID_TOKEN_ADDRESS');

      const trades = await db.prepare(`SELECT id FROM dex_trades WHERE user_id = ?`).bind(paperUid).all();
      expect(trades.results.length).toBe(0);

      const cfg = await db
        .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
        .bind(paperUid)
        .first<{ paper_balance: string }>();
      expect(Number(cfg?.paper_balance)).toBe(10000);
    },
    15_000
  );

  it(
    'PT-02 rejects chain/address mismatches, unverified quotes, unknown safety, honeypot/high tax & client tampering',
    async () => {
      // 1. Chain/address mismatch (0x EVM address sent under chainId=solana)
      const mismatch1 = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'BADCHAIN',
          chainId: 'solana',
          tokenAddress: VALID_BSC_TOKEN,
          pairAddress: VALID_BSC_PAIR,
          priceUsd: 0.25,
          safetyScore: 99,
          liquidityUsd: 500000,
        },
      });
      expect(mismatch1.status).toBe(400);

      // 2. Valid format address, but live quote unavailable (EMPTY pool feed -> Fail-Closed)
      mockBehavior = { dexPoolsMode: 'EMPTY', safetyMode: 'SAFE' };
      const noQuote = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'NOQUOTE',
          chainId: 'solana',
          tokenAddress: VALID_SOL_TOKEN,
          pairAddress: VALID_SOL_PAIR,
          priceUsd: 0.25,
          safetyScore: 99,
          liquidityUsd: 500000,
        },
      });
      expect(noQuote.status).toBe(400);

      // 3. Valid quote, but UNKNOWN on-chain security sources -> Fail-Closed
      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'UNKNOWN' };
      const unknownSafety = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'SAFEGEM',
          chainId: 'solana',
          tokenAddress: VALID_SOL_TOKEN,
          pairAddress: VALID_SOL_PAIR,
          priceUsd: 0.25,
          safetyScore: 99,
          liquidityUsd: 500000,
        },
      });
      expect(unknownSafety.status).toBe(400);

      // 4. Honeypot or high tax (25% > 5%) even if client lied about safetyScore=99
      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'HONEYPOT' };
      const honeypotRes = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'SAFEGEM',
          chainId: 'solana',
          tokenAddress: VALID_SOL_TOKEN,
          pairAddress: VALID_SOL_PAIR,
          priceUsd: 0.25,
          safetyScore: 99,
          liquidityUsd: 500000,
        },
      });
      expect(honeypotRes.status).toBe(400);

      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'HIGH_TAX' };
      const highTaxRes = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'SAFEGEM',
          chainId: 'solana',
          tokenAddress: VALID_SOL_TOKEN,
          pairAddress: VALID_SOL_PAIR,
          priceUsd: 0.25,
          safetyScore: 99,
          liquidityUsd: 500000,
        },
      });
      expect(highTaxRes.status).toBe(400);

      // 5. Server returns low liquidity ($8k < $25k) even though client claimed $500k
      mockBehavior = { dexPoolsMode: 'LOW_LIQ', safetyMode: 'SAFE' };
      const tamperedLiq = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'SAFEGEM',
          chainId: 'solana',
          tokenAddress: VALID_SOL_TOKEN,
          pairAddress: VALID_SOL_PAIR,
          priceUsd: 0.25,
          safetyScore: 99,
          liquidityUsd: 500000,
        },
      });
      expect(tamperedLiq.status).toBe(400);

      // 6. Server returns pair too old (50d > 24h) even though client claimed ageHours=1
      mockBehavior = { dexPoolsMode: 'TOO_OLD', safetyMode: 'SAFE' };
      const tooOld = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'SAFEGEM',
          chainId: 'solana',
          tokenAddress: VALID_SOL_TOKEN,
          pairAddress: VALID_SOL_PAIR,
          priceUsd: 0.25,
          safetyScore: 99,
          liquidityUsd: 500000,
          ageHours: 1,
        },
      });
      expect(tooOld.status).toBe(400);

      // 7. Unknown/forged candidateId rejected
      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'SAFE' };
      const fakeIdRes = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidateId: 'cand_forged_nonexistent_123',
      });
      expect(fakeIdRes.status).toBe(400);

      // Ensure ZERO trades & ZERO balance changes after all rejections
      const tradesAfterReject = await db.prepare(`SELECT id FROM dex_trades WHERE user_id = ?`).bind(paperUid).all();
      expect(tradesAfterReject.results.length).toBe(0);
    },
    15_000
  );

  it(
    'PT-02 scan-now issues candidateId with provenance/TTL; stale quote & tampering fail, valid candidateId executes in PAPER & LIVE',
    async () => {
      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'SAFE' };

      // 1. Scan via server to obtain server-provenance candidateId
      const scanRes = await api(paperAuth, '/api/trading/sniper/scan-now', 'POST', {
        execute: false,
        networks: ['solana'],
        minLiquidityUsd: 25000,
        minSafetyScore: 70,
        maxPairAgeMinutes: 1440,
      });
      expect(scanRes.status).toBe(200);
      const candidates = (scanRes.json.candidates as Array<Record<string, unknown>>) || [];
      expect(candidates.length).toBeGreaterThan(0);
      const picked = candidates[0]!;
      expect(typeof picked.candidateId).toBe('string');
      expect(picked.provenance).toBeTruthy();
      expect(Number(picked.expiresAtMs)).toBeGreaterThan(Date.now());

      // 2. If live quote drifted dramatically (> 25%) from discovered quote -> STALE_QUOTE rejected!
      mockBehavior = { dexPoolsMode: 'PRICE_DRIFTED', safetyMode: 'SAFE' };
      const staleRes = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidateId: picked.candidateId,
      });
      expect(staleRes.status).toBe(400);
      expect(staleRes.json.code).toBe('STALE_QUOTE');

      // 3. Client tries sending candidateId along with tampered low priceUsd -> rejected!
      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'SAFE' };
      const tamperedPrice = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidateId: picked.candidateId,
        candidate: {
          ...picked,
          priceUsd: 0.0001,
        },
      });
      expect(tamperedPrice.status).toBe(400);

      // 4. Clean buy using ONLY candidateId -> succeeds at exact server-verified price ($0.25) in PAPER
      const cleanPaperBuy = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidateId: picked.candidateId,
      });
      expect(cleanPaperBuy.status).toBe(200);
      expect(cleanPaperBuy.json.ok).toBe(true);
      const pTrade = await db
        .prepare(`SELECT amount_usd, entry_price_usd, status FROM dex_trades WHERE id = ?`)
        .bind(cleanPaperBuy.json.tradeId)
        .first<{ amount_usd: number; entry_price_usd: number; status: string }>();
      expect(pTrade?.status).toBe('OPEN');
      expect(Number(pTrade?.entry_price_usd)).toBeCloseTo(0.25, 4);

      // 5. Same server-side verification parity in LIVE mode: cross-user, unsafe, unknown & expired blocked; valid -> PENDING_SIGN
      const liveScan = await api(liveAuth, '/api/trading/sniper/scan-now', 'POST', {
        execute: false,
        networks: ['solana'],
        minLiquidityUsd: 25000,
        minSafetyScore: 70,
        maxPairAgeMinutes: 1440,
      });
      const liveCand = ((liveScan.json.candidates as Array<Record<string, unknown>>) || [])[0]!;
      expect(typeof liveCand.candidateId).toBe('string');

      // Cross-user candidateId rejected
      const crossUser = await api(liveAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidateId: picked.candidateId,
      });
      expect(crossUser.status).toBe(400);
      expect(crossUser.json.code).toBe('UNKNOWN_OR_EXPIRED_CANDIDATE');

      // LIVE rejects HONEYPOT & UNKNOWN safety identically to PAPER
      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'HONEYPOT' };
      const liveUnsafe = await api(liveAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidateId: liveCand.candidateId,
      });
      expect(liveUnsafe.status).toBe(400);
      expect(liveUnsafe.json.code).toBe('HONEYPOT_OR_DANGER_TOKEN');

      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'UNKNOWN' };
      const liveUnknown = await api(liveAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidateId: liveCand.candidateId,
      });
      expect(liveUnknown.status).toBe(400);
      expect(liveUnknown.json.code).toBe('SAFETY_DATA_UNAVAILABLE');

      // Valid LIVE candidate succeeds -> PENDING_SIGN
      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'SAFE' };
      const liveBuy = await api(liveAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidateId: liveCand.candidateId,
      });
      expect(liveBuy.status).toBe(200);
      expect(liveBuy.json.ok).toBe(true);
      const lTrade = await db
        .prepare(`SELECT status, entry_price_usd FROM dex_trades WHERE id = ?`)
        .bind(liveBuy.json.tradeId)
        .first<{ status: string; entry_price_usd: number }>();
      expect(lTrade?.status).toBe('PENDING_SIGN');
      expect(Number(lTrade?.entry_price_usd)).toBeCloseTo(0.25, 4);

      // 6. Expired candidateId (> 5 minutes TTL) rejected with STALE_CANDIDATE
      const realNow = Date.now();
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(realNow + 6 * 60_000);
      let expiredRes: { status: number; json: Record<string, unknown> };
      try {
        expiredRes = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
          candidateId: liveCand.candidateId,
        });
      } finally {
        nowSpy.mockRestore();
      }
      expect(expiredRes.status).toBe(400);
      expect(expiredRes.json.code).toMatch(/STALE_CANDIDATE|UNKNOWN_OR_EXPIRED_CANDIDATE/);
    },
    15_000
  );

  it(
    'PT-02 enforces sniper_networks_json and re-verifies sniper signal confirmation server-side',
    async () => {
      // Restrict allowed networks to ['bsc'] only, then try buying a valid Solana token
      await db
        .prepare(`UPDATE bot_configs SET sniper_networks_json = '["bsc"]' WHERE user_id = ?`)
        .bind(paperUid)
        .run();
      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'SAFE' };
      const blockedNet = await api(paperAuth, '/api/trading/sniper/buy-candidate', 'POST', {
        candidate: {
          symbol: 'SAFEGEM',
          chainId: 'solana',
          tokenAddress: VALID_SOL_TOKEN,
          pairAddress: VALID_SOL_PAIR,
          priceUsd: 0.25,
        },
      });
      expect(blockedNet.status).toBe(400);
      expect(blockedNet.json.code).toBe('NETWORK_NOT_ALLOWED');

      // Restore ['solana','bsc'] and test signal confirmation endpoint (/api/trading/signals/:id/confirm)
      await db
        .prepare(`UPDATE bot_configs SET sniper_networks_json = '["solana","bsc"]' WHERE user_id = ?`)
        .bind(paperUid)
        .run();

      const badSigId = 'sig_pt02_bad';
      await db
        .prepare(
          `INSERT INTO signals (id, user_id, symbol, direction, timeframe, price, stop_loss, leverage, tp1, status, source, raw_text)
           VALUES (?, ?, 'SAFEGEM', 'LONG', '15m', '0.25', '0.20', 1, '0.35', 'PENDING_CONFIRM', ?, 'sniper')`
        )
        .bind(badSigId, paperUid, `sniper:solana:${VALID_SOL_TOKEN}`)
        .run();

      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'HONEYPOT' };
      const badConfirm = await api(paperAuth, `/api/trading/signals/${badSigId}/confirm`, 'POST', {});
      expect(badConfirm.status).toBe(400);
      const badSigRow = await db.prepare(`SELECT status FROM signals WHERE id = ?`).bind(badSigId).first<{ status: string }>();
      expect(badSigRow?.status).toBe('FAILED');

      const goodSigId = 'sig_pt02_good';
      await db
        .prepare(
          `INSERT INTO signals (id, user_id, symbol, direction, timeframe, price, stop_loss, leverage, tp1, status, source, raw_text)
           VALUES (?, ?, 'SAFEGEM', 'LONG', '15m', '0.24', '0.20', 1, '0.35', 'PENDING_CONFIRM', ?, 'sniper')`
        )
        .bind(goodSigId, paperUid, `sniper:solana:${VALID_SOL_TOKEN}`)
        .run();

      mockBehavior = { dexPoolsMode: 'VALID_SOL', safetyMode: 'SAFE' };
      const goodConfirm = await api(paperAuth, `/api/trading/signals/${goodSigId}/confirm`, 'POST', {});
      expect(goodConfirm.status).toBe(200);
      expect(goodConfirm.json.ok).toBe(true);
      const confirmedTrade = await db
        .prepare(`SELECT entry_price_usd, status FROM dex_trades WHERE id = ?`)
        .bind(goodConfirm.json.tradeId)
        .first<{ entry_price_usd: number; status: string }>();
      expect(confirmedTrade?.status).toBe('OPEN');
      // Must use live server quote ($0.25), not stale signal price ($0.24)
      expect(Number(confirmedTrade?.entry_price_usd)).toBeCloseTo(0.25, 4);
    },
    15_000
  );
});
