import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import { ensureUserCopyVault } from '../dex/smart-copy.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { computeUnifiedPortfolioAccounting } from '../services/portfolio-accounting.js';
import { invalidateRuntimeSnapshot } from '../services/d1-cache.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let db: D1Database;
const realFetch = globalThis.fetch;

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
    SESSION_JWT_SECRET: 'test-jwt-secret-key-dollarino-v1194',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ALLOW_LIVE_TRADING: 'true',
    PUBLIC_WEB_URL: 'https://dollarino.pages.dev',
  };
}

async function seedUser(opts: {
  id: string;
  username: string;
  role?: 'user' | 'admin' | 'owner';
  tradingMode?: 'PAPER' | 'LIVE';
  paperBalance?: string;
  walletBalanceUsdt?: number;
  priorLiveProfitableCount?: number;
  passwordHash?: string;
}) {
  await db
    .prepare(
      `INSERT INTO users (id, email, username, password_hash, role, profile_completed, risk_terms_accepted_at, wallet_balance_usdt, trust_wallet_address, totp_enabled)
       VALUES (?, ?, ?, ?, ?, 1, datetime('now'), ?, ?, ?)`
    )
    .bind(
      opts.id,
      `${opts.username}@test.local`,
      opts.username,
      opts.passwordHash ?? 'hash_secret_keep_me',
      opts.role ?? 'user',
      opts.walletBalanceUsdt ?? 0,
      '0x1111111111111111111111111111111111111111',
      opts.role && opts.role !== 'user' ? 1 : 0
    )
    .run();
  await ensureUserDefaults(db, opts.id);
  for (let i = 0; i < (opts.priorLiveProfitableCount ?? 0); i++) {
    await db
      .prepare(
        `INSERT INTO server_fee_ledger (id, user_id, trade_id, source, symbol, realized_pnl_usd, fee_pct, fee_usd, status)
         VALUES (?, ?, ?, 'PERP_LIVE', 'BTCUSDT', 20, 0, 0, 'FREE_TRIAL')`
      )
      .bind(`sfl_prior_${opts.id}_${i}`, opts.id, `prior_${opts.id}_${i}`)
      .run();
  }
  await db
    .prepare(
      `UPDATE bot_configs
       SET trading_mode = ?, trading_mode_selected = 1, paper_balance = ?, custom_paper_balance = ?
       WHERE user_id = ?`
    )
    .bind(
      opts.tradingMode ?? 'PAPER',
      opts.paperBalance ?? '10000',
      opts.paperBalance ?? '10000',
      opts.id
    )
    .run();
  return signJwt({ sub: opts.id, email: `${opts.username}@test.local`, role: opts.role ?? 'user' }, makeEnv().SESSION_JWT_SECRET);
}

describe('Dollarino V11.9.4 Overhaul Verification Suite', () => {
  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'test-v1194-db' },
    });
    db = await mf.getD1Database('DB');
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const migDir = path.resolve(dir, '../../../../migrations');
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files) {
      const sql = fs.readFileSync(path.join(migDir, f), 'utf8');
      for (const stmt of splitSqlStatements(sql)) {
        await db.prepare(stmt).run();
      }
    }
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('ticker/price') || url.includes('fapi.bitunix.com') || url.includes('toobit.com')) {
        return new Response(
          JSON.stringify({ symbol: 'BTCUSDT', price: '100000.00', lastPrice: '100000.00', code: 0, data: [{ symbol: 'BTCUSDT', lastPrice: '100000.00', last: '100000.00' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('geckoterminal') || url.includes('dexscreener')) {
        return new Response(JSON.stringify({ pairs: [], data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await mf.dispose();
  });

  it('1. Reflects entry fees in trades.realized_pnl immediately, reconciles equity, and handles SPOT optional SL/TP cleanly', async () => {
    const env = makeEnv();
    const token = await seedUser({ id: 'usr_v1194_fin', username: 'v1194_fin', paperBalance: '10000' });

    // SPOT SHORT must return HTTP 400 cleanly (never HTTP 200 ok:false)
    const badSpotShort = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'SHORT',
          orderType: 'MARKET',
          marketType: 'SPOT',
          marginPct: 10,
          leverage: 1,
        }),
      }),
      env
    );
    expect(badSpotShort.status).toBe(400);

    // SPOT LONG without stopLoss/tp1 succeeds with protective defaults
    const spotBuyRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'SPOT',
          marginPct: 10,
          leverage: 1,
        }),
      }),
      env
    );
    expect(spotBuyRes.status).toBe(200);
    const spotJson = (await spotBuyRes.json()) as { ok: boolean; tradeId?: string };
    expect(spotJson.ok).toBe(true);
    expect(spotJson.tradeId).toBeTruthy();

    const openRow = await db
      .prepare(`SELECT realized_pnl, fees_paid, margin_used, initial_stop_loss, tp1 FROM trades WHERE id = ?`)
      .bind(spotJson.tradeId!)
      .first<{
        realized_pnl: string;
        fees_paid: string;
        margin_used: string;
        initial_stop_loss: string;
        tp1: string;
      }>();
    expect(Number(openRow?.fees_paid || 0)).toBeGreaterThan(0);
    expect(Number(openRow?.realized_pnl || 0)).toBeCloseTo(-Number(openRow?.fees_paid || 0), 3);
    expect(Number(openRow?.initial_stop_loss || 0)).toBeGreaterThan(0);
    expect(Number(openRow?.tp1 || 0)).toBeGreaterThan(Number(openRow?.initial_stop_loss || 0));

    // Accounting reconciliation with entry fee already tracked in realized_pnl
    const cfgRow = await db.prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`).bind('usr_v1194_fin').first<{ paper_balance: string }>();
    const acctOpen = await computeUnifiedPortfolioAccounting(env, 'usr_v1194_fin', {
      tradingMode: 'PAPER',
      freeBalanceUsd: Number(cfgRow?.paper_balance || 0),
      livePrices: { BTCUSDT: 100000 },
      walletStartingUsd: 10000,
    });
    expect(acctOpen.reconciliationOk).toBe(true);
    expect(Math.abs(acctOpen.reconciliationDiffUsd)).toBeLessThan(0.05);

    // Close manually -> entry fee + exit fee summed cleanly into fees_paid
    const closeRes = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/trading/positions/${spotJson.tradeId}/close`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env
    );
    expect(closeRes.status).toBe(200);
    const closedRow = await db
      .prepare(`SELECT status, realized_pnl, fees_paid FROM trades WHERE id = ?`)
      .bind(spotJson.tradeId!)
      .first<{ status: string; realized_pnl: string; fees_paid: string }>();
    expect(closedRow?.status).toBe('CLOSED');
    expect(Number(closedRow?.fees_paid || 0)).toBeGreaterThan(Number(openRow?.fees_paid || 0));
  });

  it('2. Charges 3% LIVE profit-share fee on manual close and batch close past free tier', async () => {
    const env = makeEnv();
    const token = await seedUser({
      id: 'usr_v1194_live3',
      username: 'v1194_live3',
      tradingMode: 'LIVE',
      walletBalanceUsdt: 500,
      priorLiveProfitableCount: 3, // Past 3 free profitable trades
    });

    // Seed two open profitable LIVE trades (entry at $80,000 while mock live ticker is $100,000)
    await db
      .prepare(
        `INSERT INTO trades (id, user_id, mode, exchange_provider, symbol, direction, market_type, strategy_key, client_id, leverage, initial_quantity, remaining_quantity, margin_used, entry_price, initial_stop_loss, current_stop_loss, tp1, status, realized_pnl, fees_paid)
         VALUES
           ('tr_live_man', 'usr_v1194_live3', 'LIVE', 'hyperliquid', 'BTCUSDT', 'LONG', 'FUTURES', 'manual', 'cli_live_man', 5, '0.01', '0.01', '160', '80000', '75000', '75000', '110000', 'OPEN', '-0.40', '0.40'),
           ('tr_live_bat', 'usr_v1194_live3', 'LIVE', 'hyperliquid', 'BTCUSDT', 'LONG', 'FUTURES', 'manual', 'cli_live_bat', 5, '0.01', '0.01', '160', '80000', '75000', '75000', '110000', 'OPEN', '-0.40', '0.40')`
      )
      .run();

    const manClose = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/positions/tr_live_man/close', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env
    );
    expect(manClose.status).toBe(200);

    const batClose = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/positions/close-batch', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'ALL_PROFITABLE' }),
      }),
      env
    );
    expect(batClose.status).toBe(200);

    const fees = await db
      .prepare(`SELECT trade_id, fee_usd, fee_pct FROM server_fee_ledger WHERE user_id = ? AND trade_id IN ('tr_live_man', 'tr_live_bat') ORDER BY created_at ASC`)
      .bind('usr_v1194_live3')
      .all<{ trade_id: string; fee_usd: number; fee_pct: number }>();
    expect(fees.results.length).toBe(2);
    expect(fees.results[0]!.fee_pct).toBe(3);
    expect(fees.results[0]!.fee_usd).toBeGreaterThan(5);
    expect(fees.results[1]!.fee_usd).toBeGreaterThan(5);
  });

  it('3. Deducts 0.30% DEX swap fee in direct-buy, enforces LIVE onboarding gate, and closes PERP_DEX PAPER cleanly', async () => {
    const env = makeEnv();
    const token = await seedUser({ id: 'usr_v1194_dex', username: 'v1194_dex', paperBalance: '2000' });

    const buyRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/dex/direct-buy', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId: 'solana',
          tokenAddress: 'So11111111111111111111111111111111111111112',
          tokenSymbol: 'SOL',
          amountUsd: 100,
          entryPriceUsd: 100,
        }),
      }),
      env
    );
    expect(buyRes.status).toBe(200);
    const buyJson = (await buyRes.json()) as { tradeId: string; mode: string; tokenQty: number };
    expect(buyJson.mode).toBe('PAPER');

    const dexRow = await db
      .prepare(`SELECT token_qty, tx_hash, entry_price_usd, peak_price_usd FROM dex_trades WHERE id = ?`)
      .bind(buyJson.tradeId)
      .first<{ token_qty: number; tx_hash: string; entry_price_usd: number; peak_price_usd: number }>();
    expect(dexRow?.tx_hash?.startsWith('PAPER_')).toBe(true);
    // 0.30% AMM swap fee means $100 buys 0.9970 tokens at $100
    expect(Number(dexRow?.token_qty || 0)).toBeCloseTo(0.997, 4);
    expect(Number(dexRow?.peak_price_usd || 0)).toBeCloseTo(100, 2);

    // Seed a PAPER perp_dex_order and close it
    await db
      .prepare(
        `INSERT INTO perp_dex_orders (id, user_id, venue, symbol, side, leverage, margin_usd, entry_price, execution_kind, status)
         VALUES ('perp_paper_1', 'usr_v1194_dex', 'hyperliquid', 'BTC-PERP', 'LONG', 5, 100, 80000, 'PAPER', 'OPEN')`
      )
      .run();
    const perpClose = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/dex/perp-orders/perp_paper_1/close', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env
    );
    expect(perpClose.status).toBe(200);
    const perpJson = (await perpClose.json()) as { status: string; pnlUsd: number; exitPrice: number };
    expect(perpJson.status).toBe('CLOSED');
    expect(perpJson.exitPrice).toBeCloseTo(100000, 0);
    expect(perpJson.pnlUsd).toBeCloseTo(125, 1);

    // Verify LIVE user without accepted risk terms is blocked on direct-buy
    await db.prepare(`UPDATE users SET risk_terms_accepted_at = NULL WHERE id = 'usr_v1194_dex'`).run();
    await db.prepare(`UPDATE bot_configs SET trading_mode = 'LIVE' WHERE user_id = 'usr_v1194_dex'`).run();
    const blockedLiveBuy = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/dex/direct-buy', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId: 'solana',
          tokenAddress: 'So11111111111111111111111111111111111111112',
          tokenSymbol: 'SOL',
          amountUsd: 20,
          entryPriceUsd: 100,
        }),
      }),
      env
    );
    expect(blockedLiveBuy.status).toBe(403);
  });

  it('4. Serves unified multi-engine trade reports & UTF-8 CSV/JSON export', async () => {
    const env = makeEnv();
    const token = await seedUser({ id: 'usr_v1194_rep', username: 'v1194_rep', paperBalance: '5000' });

    await db
      .prepare(
        `INSERT INTO trades (id, user_id, mode, exchange_provider, symbol, direction, market_type, strategy_key, client_id, leverage, initial_quantity, remaining_quantity, margin_used, entry_price, exit_price, initial_stop_loss, current_stop_loss, tp1, status, realized_pnl, fees_paid, exit_reason, closed_at)
         VALUES ('rep_tr_1', 'usr_v1194_rep', 'PAPER', 'paper', 'ETHUSDT', 'LONG', 'FUTURES', 'manual', 'cli_rep_1', 5, '1', '0', '400', '2000', '2200', '1900', '1900', '2300', 'CLOSED', '196.00', '4.00', 'TP1_MANUAL', datetime('now'))`
      )
      .run();
    await db
      .prepare(
        `INSERT INTO dex_trades (id, user_id, chain_id, pair_address, token_address, token_symbol, direction, amount_usd, token_qty, entry_price_usd, exit_price_usd, status, tx_hash, note, realized_pnl_usd, realized_pnl_pct, closed_at)
         VALUES ('rep_dex_1', 'usr_v1194_rep', 'solana', '0xpair_bonk', '0xmint', 'BONK', 'BUY', 100, 1000, 0.1, 0.12, 'CLOSED', 'PAPER_REP_1', 'اسنایپر دمو', 20, 20, datetime('now'))`
      )
      .run();

    const repRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/reports?mode=PAPER&period=30D&status=ALL', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(repRes.status).toBe(200);
    const repJson = (await repRes.json()) as {
      ok: boolean;
      report: {
        summary: { totalClosedTrades: number; netPnlUsd: number; wins: number };
        byEngine: Array<{ engine: string; trades: number; netPnlUsd: number }>;
        trades: Array<{ id: string }>;
      };
    };
    expect(repJson.ok).toBe(true);
    expect(repJson.report.summary.totalClosedTrades).toBe(2);
    expect(repJson.report.summary.wins).toBe(2);
    expect(repJson.report.summary.netPnlUsd).toBeCloseTo(216, 1);
    expect(repJson.report.trades.length).toBe(2);

    const csvRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/reports/export?format=csv&mode=PAPER&period=ALL&status=ALL', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    expect(Array.from(csvBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder().decode(csvBytes);
    expect(csvText).toContain('ID,Engine,Mode,Symbol');
    expect(csvText).toContain('ETHUSDT');
    expect(csvText).toContain('BONK');
  });

  it('5. Enforces Admin security guards (RBAC wallet, settings blocklist, redacted restore protection, atomic fee decision, GET /users)', async () => {
    const env = makeEnv();
    const adminToken = await seedUser({ id: 'usr_v1194_adm', username: 'v1194_adm', role: 'admin' });
    const ownerToken = await seedUser({ id: 'usr_v1194_own', username: 'v1194_own', role: 'owner' });
    const victimToken = await seedUser({
      id: 'usr_v1194_vic',
      username: 'v1194_vic',
      passwordHash: 'super_real_bcrypt_hash',
    });
    expect(victimToken).toBeTruthy();

    // GET /api/admin/users works and filters
    const usersRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/users?search=v1194_vic', {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    expect(usersRes.status).toBe(200);
    const usersJson = (await usersRes.json()) as { users: Array<{ id: string }> };
    expect(usersJson.users.some((u) => u.id === 'usr_v1194_vic')).toBe(true);

    // Non-owner admin cannot adjust user wallet; Owner can + creates audit/ledger
    const nonOwnerAdj = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/users/usr_v1194_vic/wallet', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountUsdt: 50 }),
      }),
      env
    );
    expect(nonOwnerAdj.status).toBe(403);

    const ownerAdj = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/users/usr_v1194_vic/wallet', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountUsdt: 50, note: 'Test credit' }),
      }),
      env
    );
    expect(ownerAdj.status).toBe(200);
    const aud = await db.prepare(`SELECT action FROM admin_audit_logs WHERE target_id = 'usr_v1194_vic'`).first<{ action: string }>();
    expect(aud?.action).toBe('ADJUST_USER_WALLET');

    // PUT /settings ignores internal blocked keys & invalid keys
    await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/settings', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: {
            telegram_bot_token_enc: 'hacked_token',
            bad_evil_key_999: 'nope',
            welcome_text: 'خوش آمدید به دلارینو',
          },
        }),
      }),
      env
    );
    const blockedKeyRow = await db.prepare(`SELECT value FROM system_settings WHERE key = 'telegram_bot_token_enc'`).first<{ value: string }>();
    const badKeyRow = await db.prepare(`SELECT value FROM system_settings WHERE key = 'bad_evil_key_999'`).first<{ value: string }>();
    const okKeyRow = await db.prepare(`SELECT value FROM system_settings WHERE key = 'welcome_text'`).first<{ value: string }>();
    expect(blockedKeyRow?.value ?? null).not.toBe('hacked_token');
    expect(badKeyRow).toBeNull();
    expect(okKeyRow?.value).toBe('خوش آمدید به دلارینو');

    // Database restore: rejects REPLACE with excludeSecrets=1; MERGE preserves existing password_hash
    const backupRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/database/backup?excludeSecrets=1', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      }),
      env
    );
    const backupJson = (await backupRes.json()) as Record<string, unknown>;
    const badReplace = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/database/restore', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'REPLACE', confirmPhrase: 'RESTORE_REPLACE_DB', backup: backupJson }),
      }),
      env
    );
    expect(badReplace.status).toBe(400);

    const safeMerge = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/database/restore', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'MERGE', backup: backupJson }),
      }),
      env
    );
    expect(safeMerge.status).toBe(200);
    const victimHashAfter = await db
      .prepare(`SELECT password_hash FROM users WHERE id = 'usr_v1194_vic'`)
      .first<{ password_hash: string }>();
    expect(victimHashAfter?.password_hash).toBe('super_real_bcrypt_hash');

    // Atomic fee-report ledger decision prevents double-credit
    await db
      .prepare(
        `INSERT INTO server_fee_ledger (id, user_id, source, symbol, realized_pnl_usd, fee_usd, status, tx_hash)
         VALUES ('sfl_atomic_1', 'usr_v1194_vic', 'PREPAY_CREDIT', 'USDT', 0, 25, 'PENDING_VERIFY', '0xtx_atomic_1')`
      )
      .run();
    const dec1 = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/fee-report/ledger/sfl_atomic_1/decide', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'APPROVE' }),
      }),
      env
    );
    expect(dec1.status).toBe(200);
    const dec2 = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/fee-report/ledger/sfl_atomic_1/decide', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'APPROVE' }),
      }),
      env
    );
    expect(dec2.status).toBe(409);
  });

  it('6. Persists public live-proof snapshot in runtime_snapshots and keeps ensureUserCopyVault race-safe', async () => {
    const env = makeEnv();
    await seedUser({ id: 'usr_v1194_vault', username: 'v1194_vault' });
    await invalidateRuntimeSnapshot(db);

    const proof1 = await worker.fetch(new Request('https://dollarino.pages.dev/api/public/live-proof'), env);
    expect(proof1.status).toBe(200);
    const snapRow = await db.prepare(`SELECT key FROM runtime_snapshots WHERE key = 'public_live_proof_v1'`).first<{ key: string }>();
    expect(snapRow?.key).toBe('public_live_proof_v1');

    // Concurrent vault creation should succeed cleanly without UNIQUE failure
    const [v1, v2] = await Promise.all([
      ensureUserCopyVault(env, 'usr_v1194_vault'),
      ensureUserCopyVault(env, 'usr_v1194_vault'),
    ]);
    expect(v1.evmAddress).toBeTruthy();
    expect(v1.evmAddress).toBe(v2.evmAddress);
  });
});
