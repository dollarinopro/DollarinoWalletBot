import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { encryptVaultJson, signJwt } from '../crypto.js';
import { reconcilePerpDexOrders } from '../dex/perp-dex.js';
import type { UserBotConfigRow } from '../engine/executor.js';
import { executeSniperBuyForCandidate, type SniperCandidate } from '../engine/listing-sniper.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let rawDb: D1Database;
let fetchSpy: { mockRestore: () => void };
let hlCloseCalls = 0;


const TEST_JWT_SECRET = 'test-jwt-secret-key-min-32-chars-for-sec5-testing';
const TEST_MASTER_KEY = 'test-master-key-32-chars-min-sec5-testing-key!';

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
    MASTER_ENCRYPTION_KEY: TEST_MASTER_KEY,
  };
}

async function seedUser(
  db: D1Database,
  id: string,
  opts?: {
    tradingMode?: 'PAPER' | 'LIVE';
    acceptRisk?: boolean;
    emailVerified?: boolean;
    trustWalletVerified?: boolean;
    freeTradesUsed?: number;
    paperBalance?: number;
    execMode?: 'AUTO' | 'MANUAL_CONFIRM';
  }
): Promise<string> {
  const acceptRisk = opts?.acceptRisk !== false;
  const emailVerified = opts?.emailVerified !== false;
  const trustWalletVerified = opts?.trustWalletVerified !== undefined ? opts.trustWalletVerified : emailVerified;
  const freeTradesUsed = opts?.freeTradesUsed ?? 0;
  const paperBalance = opts?.paperBalance ?? 1000;
  const execMode = opts?.execMode ?? 'AUTO';
  const tradingMode = opts?.tradingMode ?? 'PAPER';
  await db
    .prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at, email_verified, trust_wallet_address, trust_wallet_verified)
       VALUES (?, ?, ?, 'hash_x', 'user', ${acceptRisk ? "datetime('now')" : 'NULL'}, ?, '0x1111111111111111111111111111111111111111', ?)`
    )
    .bind(id, `u_${id}`, `${id}@gmail.com`, emailVerified ? 1 : 0, trustWalletVerified ? 1 : 0)
    .run();
  await ensureUserDefaults(db, id);
  for (let i = 0; i < freeTradesUsed; i++) {
    await db
      .prepare(
        `INSERT INTO server_fee_ledger (id, user_id, trade_id, source, symbol, realized_pnl_usd, fee_pct, fee_usd, status)
         VALUES (?, ?, ?, 'PERP_LIVE', 'BTCUSDT', 20, 0, 0, 'FREE_TRIAL')`
      )
      .bind(`sfl_prior_${id}_${i}`, id, `prior_${id}_${i}`)
      .run();
  }
  await db
    .prepare(
      `UPDATE bot_configs
       SET bot_state = ?,
           trading_mode = ?,
           trading_mode_selected = ?,
           paper_balance = ?,
           custom_paper_balance = ?,
           margin_pct = 10,
           trade_execution_mode = ?,
           sniper_max_open_positions = 2
       WHERE user_id = ?`
    )
    .bind(
      tradingMode === 'LIVE' ? 'RUNNING_LIVE' : 'RUNNING_PAPER',
      tradingMode,
      acceptRisk ? 1 : 0,
      paperBalance.toFixed(2),
      String(paperBalance),
      execMode,
      id
    )
    .run();
  return signJwt({ sub: id, username: `u_${id}`, role: 'user' }, TEST_JWT_SECRET);
}

beforeAll(async () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const migrationsDir = path.resolve(__dirname, '../../../../migrations');
  mf = createTestMiniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok"); } }',
    d1Databases: { DB: 'test-sec5-db' },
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

  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.includes('api.hyperliquid.xyz/info')) {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      if (bodyStr.includes('clearinghouseState')) {
        return new Response(
          JSON.stringify({
            marginSummary: { accountValue: '500' },
            withdrawable: '400',
            assetPositions: [{ position: { coin: 'SOL', szi: '10', entryPx: '100', unrealizedPnl: '200', leverage: { value: 5 } } }],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify([
          { universe: [{ name: 'BTC', maxLeverage: 50, szDecimals: 4 }, { name: 'SOL', maxLeverage: 20, szDecimals: 2 }] },
          [{ markPx: '90000', funding: '0.0001', openInterest: '1000', dayNtlVlm: '1000000' }, { markPx: '120', funding: '0.0001', openInterest: '5000', dayNtlVlm: '500000' }],
        ]),
        { status: 200 }
      );
    }

    if (url.includes('api.hyperliquid.xyz/exchange')) {
      hlCloseCalls += 1;
      return new Response(
        JSON.stringify({
          status: 'ok',
          response: { data: { statuses: [{ filled: { oid: 555000 + hlCloseCalls, totalSz: '10', avgPx: '120' } }] } },
        }),
        { status: 200 }
      );
    }

    if (url.includes('fapi.bitunix.com/api/v1/futures/market/tickers')) {
      return new Response(
        JSON.stringify({ code: 0, data: [{ symbol: 'BTCUSDT', lastPrice: '90000', last: '90000' }, { symbol: 'SOLUSDT', lastPrice: '120', last: '120' }] }),
        { status: 200 }
      );
    }

    if (url.includes('api.binance.com') && url.includes('ticker/price')) {
      return new Response(JSON.stringify({ symbol: 'SOLUSDT', price: '120' }), { status: 200 });
    }

    if (url.includes('api.dexscreener.com')) {
      return new Response(
        JSON.stringify([
          {
            chainId: 'bsc',
            dexId: 'pancakeswap',
            pairAddress: '0xpair_sec5',
            baseToken: { address: '0xtoken_sec5', name: 'Sec5Gem', symbol: 'SEC5' },
            quoteToken: { address: '0xusdt', name: 'USDT', symbol: 'USDT' },
            priceUsd: '0.025',
            liquidity: { usd: 90000 },
            volume: { h24: 250000 },
          },
        ]),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({}), { status: 200 });
  });
});

afterAll(async () => {
  fetchSpy?.mockRestore();
  await mf?.dispose();
});

describe('Section 5 — DEX Radar, Listing Sniper, Perp DEX & Trust Wallet E2E Hardening', () => {
  it('1. reconciles Perp DEX TP/SL atomically once, records exit_price/pnl_usd/closed_at & LIVE server fee', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec5_perp_reconcile';
    const token = await seedUser(rawDb, uid, { tradingMode: 'LIVE', freeTradesUsed: 3 });

    const encSecret = await encryptVaultJson(
      { agentPrivateKey: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
      TEST_MASTER_KEY
    );
    await rawDb
      .prepare(
        `INSERT INTO perp_dex_connections (id, user_id, venue, master_address, agent_address, encrypted_agent_secret, is_active)
         VALUES ('pconn_sec5', ?, 'hyperliquid', '0x1111111111111111111111111111111111111111', '0x2222222222222222222222222222222222222222', ?, 1)`
      )
      .bind(uid, encSecret)
      .run();

    // SOL markPrice = 120 >= tp_price = 115 -> triggers TP close
    await rawDb
      .prepare(
        `INSERT INTO perp_dex_orders (id, user_id, venue, symbol, side, leverage, margin_usd, entry_price, tp_price, sl_price, execution_kind, external_order_id, status)
         VALUES ('perp_tp_sec5', ?, 'hyperliquid', 'SOL', 'LONG', 5, 100, 100, 115, 90, 'HYPERLIQUID_AGENT_LIVE', '444111', 'FILLED')`
      )
      .bind(uid)
      .run();

    hlCloseCalls = 0;
    const [c1, c2] = await Promise.all([
      reconcilePerpDexOrders(env, uid),
      reconcilePerpDexOrders(env, uid),
    ]);
    expect(c1 + c2).toBe(1);
    expect(hlCloseCalls).toBe(1);

    const closedRow = await rawDb
      .prepare(`SELECT status, exit_price, pnl_usd, closed_at, note FROM perp_dex_orders WHERE id = 'perp_tp_sec5'`)
      .first<{ status: string; exit_price: number | null; pnl_usd: number | null; closed_at: string | null; note: string | null }>();
    expect(closedRow?.status).toBe('CLOSED');
    expect(Number(closedRow?.exit_price)).toBeCloseTo(120, 2);
    // $100 margin * 5x * +20% = +$100
    expect(Number(closedRow?.pnl_usd)).toBeCloseTo(100, 1);
    expect(closedRow?.closed_at).toBeTruthy();
    expect(closedRow?.note).toContain('PERP_TP');

    const feeCount = await rawDb
      .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(fee_usd), 0) AS total_fee FROM server_fee_ledger WHERE user_id = ? AND trade_id = 'perp_tp_sec5'`)
      .bind(uid)
      .first<{ cnt: number; total_fee: number }>();
    expect(feeCount?.cnt).toBe(1);
    expect(Number(feeCount?.total_fee)).toBeCloseTo(3, 1);

    // Concurrent manual close on another open LIVE perp order must execute once
    await rawDb
      .prepare(
        `INSERT INTO perp_dex_orders (id, user_id, venue, symbol, side, leverage, margin_usd, entry_price, execution_kind, external_order_id, status)
         VALUES ('perp_man_sec5', ?, 'hyperliquid', 'SOL', 'LONG', 5, 100, 100, 'HYPERLIQUID_AGENT_LIVE', '444112', 'OPEN')`
      )
      .bind(uid)
      .run();
    hlCloseCalls = 0;
    const [m1, m2] = await Promise.all([
      worker.fetch(
        new Request('https://dollarino.pages.dev/api/dex/perp-orders/perp_man_sec5/close', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }),
        env
      ),
      worker.fetch(
        new Request('https://dollarino.pages.dev/api/dex/perp-orders/perp_man_sec5/close', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }),
        env
      ),
    ]);
    expect(m1.status).toBe(200);
    expect(m2.status).toBe(200);
    expect(hlCloseCalls).toBe(1);
    const feeManual = await rawDb
      .prepare(`SELECT COUNT(*) AS cnt FROM server_fee_ledger WHERE user_id = ? AND trade_id = 'perp_man_sec5'`)
      .bind(uid)
      .first<{ cnt: number }>();
    expect(feeManual?.cnt).toBe(1);
  });

  it('2. handles PAPER mode atomically in /trustwallet/dex-trades, aligns ?mode= filter, & guards /confirm', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec5_tw_paper';
    const token = await seedUser(rawDb, uid, { tradingMode: 'PAPER', paperBalance: 500 });

    // POST /dex-trades in PAPER mode debits paper_balance, sets PAPER_ tx_hash + peak_price_usd + OPEN status
    const createRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trustwallet/dex-trades', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId: 'bsc',
          tokenAddress: '0xtoken_sec5',
          tokenSymbol: 'SEC5',
          amountUsd: 100,
          entryPriceUsd: 0.02,
        }),
      }),
      env
    );
    expect(createRes.status).toBe(200);
    const createJson = (await createRes.json()) as { mode: string; tradeId: string; status: string; paperBalanceUsd: number };
    expect(createJson.mode).toBe('PAPER');
    expect(createJson.status).toBe('OPEN');
    expect(createJson.paperBalanceUsd).toBeCloseTo(400, 2);

    const dbRow = await rawDb
      .prepare(`SELECT tx_hash, peak_price_usd, status FROM dex_trades WHERE id = ?`)
      .bind(createJson.tradeId)
      .first<{ tx_hash: string; peak_price_usd: number; status: string }>();
    expect(dbRow?.tx_hash?.startsWith('PAPER_')).toBe(true);
    expect(Number(dbRow?.peak_price_usd)).toBeCloseTo(0.02, 5);

    // Seed a sim_ row + fallback live row to verify GET /dex-trades?mode=PAPER matches isPaperDexTradeRow
    await rawDb
      .prepare(
        `INSERT INTO dex_trades (id, user_id, chain_id, pair_address, token_address, token_symbol, amount_usd, token_qty, entry_price_usd, tx_hash, status, note)
         VALUES ('dext_sim_sec5', ?, 'solana', 'PairSim5', 'SoSim5', 'SIM5', 50, 100, 0.5, 'sim_sec5_hash', 'OPEN', 'شبیه‌ساز'),
                ('dext_live_sec5', ?, 'ethereum', '0xPairLive5', '0xLive5', 'LIVE5', 50, 10, 5.0, '0xreallivehash5', 'OPEN', 'Live swap')`
      )
      .bind(uid, uid)
      .run();

    const listPaper = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trustwallet/dex-trades?mode=PAPER', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    const listPaperJson = (await listPaper.json()) as { trades: Array<{ id: string; mode: string }> };
    const paperIds = new Set(listPaperJson.trades.map((t) => t.id));
    expect(paperIds.has(createJson.tradeId)).toBe(true);
    expect(paperIds.has('dext_sim_sec5')).toBe(true);
    expect(paperIds.has('dext_live_sec5')).toBe(false);

    // Concurrent double-close on PAPER dex trade credits paper_balance only once ($400 + $100 * 1.25 = $525)
    const [cl1, cl2] = await Promise.all([
      worker.fetch(
        new Request(`https://dollarino.pages.dev/api/trustwallet/dex-trades/${createJson.tradeId}/close`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ exitPriceUsd: 0.025 }),
        }),
        env
      ),
      worker.fetch(
        new Request(`https://dollarino.pages.dev/api/trustwallet/dex-trades/${createJson.tradeId}/close`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ exitPriceUsd: 0.025 }),
        }),
        env
      ),
    ]);
    expect(cl1.status).toBe(200);
    expect(cl2.status).toBe(200);
    const balAfterClose = await rawDb
      .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
      .bind(uid)
      .first<{ paper_balance: string }>();
    expect(Number(balAfterClose?.paper_balance)).toBeCloseTo(525, 2);

    // /confirm refuses to resurrect a CLOSED trade
    const resurrectRes = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/trustwallet/dex-trades/${createJson.tradeId}/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ txHash: '0xresurrect' }),
      }),
      env
    );
    expect(resurrectRes.status).toBe(409);
  });

  it('3. enforces LIVE gates on /trustwallet/dex-trades & sniper, sets peak_price_usd, and caps PENDING_SIGN spam', async () => {
    const env = buildMockEnv(rawDb);

    // A) Unverified LIVE user is blocked with 403 LIVE_VERIFICATION_REQUIRED on both /trustwallet/dex-trades & /sniper/buy-candidate
    const unvUid = 'sec5_live_unverified';
    const unvToken = await seedUser(rawDb, unvUid, { tradingMode: 'LIVE', emailVerified: false, trustWalletVerified: false, acceptRisk: true });

    const blockedTw = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trustwallet/dex-trades', {
        method: 'POST',
        headers: { Authorization: `Bearer ${unvToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ chainId: 'bsc', tokenAddress: '0xtoken_sec5', tokenSymbol: 'SEC5', amountUsd: 50, entryPriceUsd: 0.025 }),
      }),
      env
    );
    expect(blockedTw.status).toBe(403);
    expect(((await blockedTw.json()) as { code: string }).code).toBe('LIVE_VERIFICATION_REQUIRED');

    const blockedSniperBuy = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/sniper/buy-candidate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${unvToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate: { symbol: 'SEC5', tokenAddress: '0xtoken_sec5', chainId: 'bsc', priceUsd: 0.025 },
        }),
      }),
      env
    );
    expect(blockedSniperBuy.status).toBe(403);
    expect(((await blockedSniperBuy.json()) as { code: string }).code).toBe('LIVE_VERIFICATION_REQUIRED');

    // B) Verified LIVE user sets peak_price_usd on /direct-buy and sniper caps PENDING_SIGN at sniper_max_open_positions (2)
    const verUid = 'sec5_live_verified';
    const verToken = await seedUser(rawDb, verUid, { tradingMode: 'LIVE', emailVerified: true, acceptRisk: true });

    const directLive = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/dex/direct-buy', {
        method: 'POST',
        headers: { Authorization: `Bearer ${verToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId: 'bsc',
          tokenAddress: '0xtoken_direct_live',
          tokenSymbol: 'DLIVE',
          amountUsd: 40,
          entryPriceUsd: 0.05,
          txHash: '0xvalid_live_tx_hash_123456',
        }),
      }),
      env
    );
    expect(directLive.status).toBe(200);
    const directJson = (await directLive.json()) as { tradeId: string };
    const directRow = await rawDb
      .prepare(`SELECT peak_price_usd, status FROM dex_trades WHERE id = ?`)
      .bind(directJson.tradeId)
      .first<{ peak_price_usd: number; status: string }>();
    expect(directRow?.status).toBe('OPEN');
    expect(Number(directRow?.peak_price_usd)).toBeCloseTo(0.05, 5);

    const cfgRow = await rawDb.prepare(`SELECT * FROM bot_configs WHERE user_id = ?`).bind(verUid).first<UserBotConfigRow>();
    const makeCand = (idx: number): SniperCandidate => ({
      symbol: `SNIP${idx}`,
      name: `Snip ${idx}`,
      tokenAddress: `0xsnip_tok_${idx}`,
      pairAddress: `0xsnip_pair_${idx}`,
      chainId: 'bsc',
      dexId: 'pancakeswap',
      source: 'DEX_BOOM_MEME',
      priceUsd: 0.01 * idx,
      liquidityUsd: 50000,
      mcapUsd: 200000,
      volume5mUsd: 10000,
      volume1hUsd: 50000,
      volume24hUsd: 120000,
      change5mPct: 12,
      change1hPct: 45,
      change24hPct: 95,
      buys1h: 40,
      sells1h: 12,
      ageMinutes: 4,
      ageHours: 0.07,
      safetyScore: 85,
      isOnCentralizedHint: false,
      riskFlags: [],
      trustWalletSwapUrl: 'https://link.trustwallet.com/open_url',
      dexScreenerUrl: 'https://dexscreener.com',
    });

    const s1 = await executeSniperBuyForCandidate({ env, userId: verUid, cfg: cfgRow!, pick: makeCand(1) });
    const s2 = await executeSniperBuyForCandidate({ env, userId: verUid, cfg: cfgRow!, pick: makeCand(2) });
    const s3 = await executeSniperBuyForCandidate({ env, userId: verUid, cfg: cfgRow!, pick: makeCand(3) });
    expect(s1.ok).toBe(true);
    expect(s2.ok).toBe(true);
    expect(s3.ok).toBe(false);
    expect(s3.reason).toBe('SNIPER_MAX_OPEN_POSITIONS_REACHED');

    const s1Row = await rawDb
      .prepare(`SELECT peak_price_usd, status FROM dex_trades WHERE id = ?`)
      .bind(s1.tradeId)
      .first<{ peak_price_usd: number; status: string }>();
    expect(s1Row?.status).toBe('PENDING_SIGN');
    expect(Number(s1Row?.peak_price_usd)).toBeCloseTo(0.01, 5);
  });
});
