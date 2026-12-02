import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { listUnifiedClosedTrades } from '../services/profit-cards.js';
import { recordProfitShareServerFee } from '../services/server-fee.js';
import { buildComprehensiveTradeReport, tradeReportToCsv } from '../services/trade-reports.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let rawDb: D1Database;
let fetchSpy: { mockRestore: () => void };


const TEST_JWT_SECRET = 'test-jwt-secret-key-min-32-chars-for-sec7-testing';
const TEST_MASTER_KEY = 'test-master-key-32-chars-min-sec7-testing-key!';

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
  opts?: { tradingMode?: 'PAPER' | 'LIVE'; paperBalance?: number }
): Promise<string> {
  const tradingMode = opts?.tradingMode ?? 'PAPER';
  const paperBalance = opts?.paperBalance ?? 5000;
  await db
    .prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at, email_verified, trust_wallet_address, trust_wallet_verified)
       VALUES (?, ?, ?, 'hash_x', 'user', datetime('now'), 1, '0x2222222222222222222222222222222222222222', 1)`
    )
    .bind(id, `u_${id}`, `${id}@gmail.com`)
    .run();
  await ensureUserDefaults(db, id);
  await db
    .prepare(
      `UPDATE bot_configs
       SET bot_state = 'STOPPED',
           trading_mode = ?,
           trading_mode_selected = 1,
           paper_balance = ?,
           custom_paper_balance = ?,
           margin_pct = 10
       WHERE user_id = ?`
    )
    .bind(tradingMode, paperBalance.toFixed(2), String(paperBalance), id)
    .run();
  return signJwt({ sub: id, username: `u_${id}`, role: 'user' }, TEST_JWT_SECRET);
}

beforeAll(async () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const migrationsDir = path.resolve(__dirname, '../../../../migrations');
  mf = createTestMiniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok"); } }',
    d1Databases: { DB: 'test-sec7-db' },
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
    if (url.includes('dexscreener.com')) {
      const pairObj = {
        chainId: 'solana',
        dexId: 'raydium',
        pairAddress: 'pair_sec7_sol',
        baseToken: { address: 'MintSec7Token1111111111111111111111111111', symbol: 'SEC7', name: 'Section Seven' },
        quoteToken: { address: 'So11111111111111111111111111111111111111112', symbol: 'SOL' },
        priceUsd: '2.0',
        liquidity: { usd: 450000 },
        volume: { h24: 280000 },
        txns: { m5: { buys: 15, sells: 3 } },
      };
      if (url.includes('/token-pairs/v1/')) {
        return new Response(JSON.stringify([pairObj]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ pairs: [pairObj] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('api.binance.com') || url.includes('api.bybit.com') || url.includes('coingecko.com')) {
      return new Response(JSON.stringify({ symbol: 'BTCUSDT', price: '65000' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
});

afterAll(async () => {
  fetchSpy?.mockRestore();
  await mf?.dispose();
});

describe('Section 7 — Portfolio 5-Engine Accounting, Reports/CSV, Profit Cards & 3% Server Fees', () => {
  it('merges all 5 engines in /dashboard charts & profitFactor without double-counting smartCopy partial pnl_usd in unrealized_pnl_usd', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec7_dash_5eng';
    const jwt = await seedUser(rawDb, uid, { tradingMode: 'PAPER', paperBalance: 5000 });

    // 1) Closed CEX Futures (+60) & Closed CEX Spot (-20)
    await rawDb
      .prepare(
        `INSERT INTO trades (id, user_id, mode, exchange_provider, market_type, symbol, strategy_key, direction, leverage, entry_price, exit_price, initial_quantity, remaining_quantity, margin_used, initial_stop_loss, current_stop_loss, tp1, tp2, tp3, realized_pnl, status, exit_reason, client_id, opened_at, closed_at)
         VALUES
         ('tr_cex_f1', ?, 'PAPER', 'paper', 'FUTURES', 'BTCUSDT', 'dollarino_v01', 'LONG', 5, '60000', '61200', '0.05', '0', '600', '58000', '58000', '61200', '62000', '63000', '60', 'CLOSED', 'TP1', 'cli_s7_f1', '2026-11-10T10:00:00Z', '2026-11-10T12:00:00Z'),
         ('tr_cex_s1', ?, 'PAPER', 'paper', 'SPOT', 'ETHUSDT', 'dollarino_v01', 'LONG', 1, '3000', '2900', '0.2', '0', '600', '2850', '2850', '3150', '3250', '3350', '-20', 'CLOSED', 'STOP_LOSS', 'cli_s7_s1', '2026-11-11T10:00:00Z', '2026-11-11T12:00:00Z')`
      )
      .bind(uid, uid)
      .run();

    // 2) Closed PAPER DEX Sniper (+40) + Cancelled DEX row (must NOT count in open or settled)
    await rawDb
      .prepare(
        `INSERT INTO dex_trades (id, user_id, chain_id, token_address, token_symbol, pair_address, direction, amount_usd, token_qty, entry_price_usd, exit_price_usd, status, tx_hash, note, realized_pnl_usd, realized_pnl_pct, opened_at, closed_at)
         VALUES
         ('dex_s7_win', ?, 'solana', 'MintSec7Token1111111111111111111111111111', 'SEC7', 'pair_sec7_sol', 'BUY', 200, 100, 2.0, 2.4, 'CLOSED', 'paper_dex_s7_1', '[SNIPER] auto sniper win', 40, 20, '2026-11-12T10:00:00Z', '2026-11-12T12:00:00Z'),
         ('dex_s7_canc', ?, 'solana', 'MintSec7Token1111111111111111111111111111', 'SEC7', 'pair_sec7_sol', 'BUY', 150, 75, 2.0, NULL, 'CANCELLED', 'paper_dex_s7_c', 'cancelled swap', 0, 0, '2026-11-12T13:00:00Z', '2026-11-12T13:05:00Z')`
      )
      .bind(uid, uid)
      .run();

    // 3) Smart Copy V2: 1 OPEN partial position (50% remaining, entry 1.0 -> live 2.0 => +100% on $50 remaining = +$50 unrealized, NOT +$50+$20) + 1 CLOSED (+30) + 1 CANCELLED
    await rawDb
      .prepare(
        `INSERT INTO copy_positions_v2 (id, rule_id, user_id, trader_kind, trader_id, trader_label, chain_id, dex_name, token_address, token_symbol, token_name, direction, execution_mode, margin_usd, remaining_pct, entry_price_usd, current_price_usd, pnl_usd, pnl_pct, status, tx_hash, opened_at, closed_at)
         VALUES
         ('cp_s7_open', 'rule_s7', ?, 'SMART_WALLET', 'sw_s7', 'Whale 7', 'solana', 'raydium', 'MintSec7Token1111111111111111111111111111', 'SEC7', 'Section Seven', 'BUY', 'PAPER_SIMULATOR', 100, 50, 1.0, 2.0, 20, 40, 'OPEN', 'paper_cp_s7_o', '2026-11-13T09:00:00Z', NULL),
         ('cp_s7_closed', 'rule_s7', ?, 'SMART_WALLET', 'sw_s7', 'Whale 7', 'solana', 'raydium', 'MintSec7Token1111111111111111111111111111', 'SEC7', 'Section Seven', 'BUY', 'PAPER_SIMULATOR', 100, 0, 1.5, 1.95, 30, 30, 'CLOSED', 'paper_cp_s7_c', '2026-11-13T10:00:00Z', '2026-11-13T12:00:00Z'),
         ('cp_s7_canc', 'rule_s7', ?, 'SMART_WALLET', 'sw_s7', 'Whale 7', 'solana', 'raydium', 'MintSec7Token1111111111111111111111111111', 'SEC7', 'Section Seven', 'BUY', 'PAPER_SIMULATOR', 100, 100, 2.0, 2.0, 0, 0, 'CANCELLED', NULL, '2026-11-13T14:00:00Z', '2026-11-13T14:05:00Z')`
      )
      .bind(uid, uid, uid)
      .run();

    // 4) Closed PAPER Perp DEX order (+50)
    await rawDb
      .prepare(
        `INSERT INTO perp_dex_orders (id, user_id, venue, symbol, side, leverage, margin_usd, entry_price, exit_price, pnl_usd, execution_kind, status, created_at, closed_at)
         VALUES ('perp_s7_c1', ?, 'hyperliquid', 'SOL-PERP', 'LONG', 5, 100, 150, 165, 50, 'PAPER', 'CLOSED', '2026-11-14T10:00:00Z', '2026-11-14T12:00:00Z')`
      )
      .bind(uid)
      .run();

    const res = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/dashboard?includeClosed=1', {
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      env
    );
    expect(res.status).toBe(200);
    const dash = (await res.json()) as {
      stats: { totalTrades: number; winRate: number; totalPnl: number; unrealizedPnl: number; profitFactor: number };
      smartCopyPositions: Array<{ id: string; unrealized_pnl_usd: number }>;
      charts: {
        equityCurve: Array<{ label: string; equity: number; pnl: number }>;
        dailyPnl: Array<{ bucket: string; pnl: number }>;
      };
      portfolioBreakdown: {
        openPositionsCount: number;
        closedTradesCount: number;
        realizedPnlUsd: number;
        unrealizedPnlUsd: number;
        reconciliationOk: boolean;
      };
    };

    const openCp = dash.smartCopyPositions.find((p) => p.id === 'cp_s7_open');
    expect(openCp).toBeDefined();
    // 50% of $100 margin * 100% price rise = $50 unrealized (must NOT include already-realized $20!)
    expect(openCp!.unrealized_pnl_usd).toBeCloseTo(50, 2);
    expect(dash.stats.unrealizedPnl).toBeCloseTo(50, 2);

    // 5 closed trades (+160) + partial realized (+20) from open Smart Copy position = +180
    expect(dash.portfolioBreakdown.closedTradesCount).toBe(5);
    expect(dash.portfolioBreakdown.openPositionsCount).toBe(1);
    expect(dash.portfolioBreakdown.reconciliationOk).toBe(true);
    expect(dash.portfolioBreakdown.realizedPnlUsd).toBeCloseTo(180, 2);
    expect(dash.stats.totalTrades).toBe(5);
    expect(dash.stats.winRate).toBeCloseTo(80, 1);
    expect(dash.stats.totalPnl).toBeCloseTo(180, 2);
    // Gross wins across closed trades = 60 + 40 + 30 + 50 = 180; Gross losses = 20 => PF = 9.0
    expect(dash.stats.profitFactor).toBeCloseTo(9.0, 2);
    // Equity curve must have Start + 5 closed trades + Live Now = 7 points
    expect(dash.charts.equityCurve.length).toBe(7);
    expect(dash.charts.dailyPnl.reduce((s, d) => s + d.pnl, 0)).toBeCloseTo(160, 2);
  });

  it('produces consistent multi-engine trade reports, excludes CANCELLED rows, zeroes PAPER 3% fees, and neutralizes CSV formula injection', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec7_report_csv';
    const jwt = await seedUser(rawDb, uid, { tradingMode: 'PAPER', paperBalance: 2000 });

    // Seed CEX trade with formula-injection payload in symbol & exit_reason
    await rawDb
      .prepare(
        `INSERT INTO trades (id, user_id, mode, exchange_provider, market_type, symbol, strategy_key, direction, leverage, entry_price, exit_price, initial_quantity, remaining_quantity, margin_used, initial_stop_loss, current_stop_loss, tp1, tp2, tp3, realized_pnl, status, exit_reason, client_id, opened_at, closed_at)
         VALUES ('tr_csv_inj', ?, 'PAPER', 'paper', 'FUTURES', '=CMD|CALC!A0', 'dollarino_v01', 'LONG', 3, '100', '110', '1', '0', '100', '95', '95', '110', '120', '130', '10', 'CLOSED', '+IMPORTXML("evil")', 'cli_csv_inj', datetime('now', '-2 hours'), datetime('now', '-1 hour'))`
      )
      .bind(uid)
      .run();

    // Seed CANCELLED DEX trade + FAILED Copy trade that must be excluded from openTradesCount
    await rawDb
      .prepare(
        `INSERT INTO dex_trades (id, user_id, chain_id, token_address, token_symbol, pair_address, direction, amount_usd, token_qty, entry_price_usd, status, tx_hash, note, opened_at)
         VALUES ('dex_csv_canc', ?, 'base', '0x1111111111111111111111111111111111111111', 'BASEX', 'pair_b', 'BUY', 50, 50, 1.0, 'CANCELLED', 'paper_b1', 'cancelled', datetime('now', '-1 hour'))`
      )
      .bind(uid)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO copy_positions_v2 (id, rule_id, user_id, trader_kind, trader_id, trader_label, chain_id, dex_name, token_address, token_symbol, token_name, direction, execution_mode, margin_usd, remaining_pct, entry_price_usd, current_price_usd, status, tx_hash, opened_at)
         VALUES ('cp_csv_fail', 'rule_c', ?, 'SMART_WALLET', 'sw_c', '@Evil=Formula', 'solana', 'raydium', 'MintX', 'FAILX', 'Fail Token', 'BUY', 'PAPER_SIMULATOR', 50, 100, 1.0, 1.0, 'FAILED', 'paper_f1', datetime('now', '-1 hour'))`
      )
      .bind(uid)
      .run();

    const rep = await buildComprehensiveTradeReport(env, uid, { mode: 'PAPER', period: 'ALL', engine: 'ALL', status: 'ALL' });
    expect(rep.summary.openTradesCount).toBe(0);
    expect(rep.summary.totalClosedTrades).toBe(1);
    expect(rep.summary.wins).toBe(1);
    expect(rep.summary.losses).toBe(0);
    expect(rep.summary.serverFeeAccruedOrPaidUsd).toBe(0);

    const csv = tradeReportToCsv(rep);
    expect(csv).toContain("'=CMD|CALC!A0");
    expect(csv).toContain("'+IMPORTXML(\"\"evil\"\")");
    expect(csv).not.toMatch(/,=CMD\|/m);
    expect(csv).not.toMatch(/,\+IMPORTXML/m);

    const dlRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/reports/export?mode=PAPER&period=ALL&format=csv', {
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      env
    );
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('content-type')).toContain('text/csv');
    const dlText = await dlRes.text();
    expect(dlText).toContain("'=CMD|CALC!A0");
  });

  it('prevents PAPER DEX/Copy leakage into LIVE profit cards, includes closed PERP in LIVE cards, verifies signatures/revocation, and enforces 3% fee after 3 free LIVE wins', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec7_cards_fees';
    const jwt = await seedUser(rawDb, uid, { tradingMode: 'LIVE', paperBalance: 1000 });

    // PAPER DEX & PAPER Copy closed trades must NOT appear under mode='LIVE'
    await rawDb
      .prepare(
        `INSERT INTO dex_trades (id, user_id, chain_id, token_address, token_symbol, pair_address, direction, amount_usd, token_qty, entry_price_usd, exit_price_usd, status, tx_hash, realized_pnl_usd, realized_pnl_pct, opened_at, closed_at)
         VALUES ('dex_paper_leak', ?, 'solana', 'MintPaper', 'PAPR', 'pair_p', 'BUY', 100, 50, 2.0, 3.0, 'CLOSED', 'paper_leak_1', 50, 50, datetime('now', '-3 hours'), datetime('now', '-2 hours'))`
      )
      .bind(uid)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO copy_positions_v2 (id, rule_id, user_id, trader_kind, trader_id, trader_label, chain_id, dex_name, token_address, token_symbol, token_name, direction, execution_mode, margin_usd, remaining_pct, entry_price_usd, current_price_usd, pnl_usd, pnl_pct, status, tx_hash, opened_at, closed_at)
         VALUES ('cp_paper_leak', 'rule_pl', ?, 'SMART_WALLET', 'sw_pl', 'Paper Whale', 'solana', 'raydium', 'MintPaper', 'PAPR', 'Paper Token', 'BUY', 'PAPER_SIMULATOR', 100, 0, 1.0, 1.5, 50, 50, 'CLOSED', 'paper_cp_leak', datetime('now', '-3 hours'), datetime('now', '-2 hours'))`
      )
      .bind(uid)
      .run();

    // LIVE closed Perp DEX order MUST appear under LIVE & PERP
    await rawDb
      .prepare(
        `INSERT INTO perp_dex_orders (id, user_id, venue, symbol, side, leverage, margin_usd, entry_price, exit_price, pnl_usd, execution_kind, external_order_id, status, created_at, closed_at)
         VALUES ('perp_live_1', ?, 'hyperliquid', 'BTC-PERP', 'LONG', 10, 200, 60000, 61500, 50, 'ONCHAIN_AGENT', '0xhl_live_1', 'CLOSED', datetime('now', '-2 hours'), datetime('now', '-1 hour'))`
      )
      .bind(uid)
      .run();

    const livePerpTrades = await listUnifiedClosedTrades(rawDb, uid, { mode: 'LIVE', tradeSource: 'PERP' });
    expect(livePerpTrades.map((t) => t.id)).toContain('perp_live_1');

    const liveAllTrades = await listUnifiedClosedTrades(rawDb, uid, { mode: 'LIVE', tradeSource: 'ALL' });
    expect(liveAllTrades.map((t) => t.id)).not.toContain('dex_paper_leak');
    expect(liveAllTrades.map((t) => t.id)).not.toContain('cp_paper_leak');
    expect(liveAllTrades.map((t) => t.id)).toContain('perp_live_1');

    // Issue LIVE Profit Card for perp_live_1
    const issueRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/cards/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({
          mode: 'LIVE',
          tradeSource: 'PERP',
          period: 'TRADE',
          tradeId: 'perp_live_1',
          cardStyle: 'gold',
        }),
      }),
      env
    );
    expect(issueRes.status).toBe(200);
    const issuedJson = (await issueRes.json()) as {
      card: { id: string; isVerifiedReal: boolean; mode: string; netPnlUsd: number; verifyPath: string };
    };
    expect(issuedJson.card.mode).toBe('LIVE');
    expect(issuedJson.card.isVerifiedReal).toBe(true);
    expect(issuedJson.card.netPnlUsd).toBeCloseTo(50, 2);

    // Public verification passes before tampering
    const verifyOkRes = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/public/verify-card/${issuedJson.card.id}`),
      env
    );
    expect(verifyOkRes.status).toBe(200);
    const verifyOk = (await verifyOkRes.json()) as { valid: boolean; card: { isVerifiedReal: boolean } };
    expect(verifyOk.valid).toBe(true);
    expect(verifyOk.card.isVerifiedReal).toBe(true);

    // Public card image endpoint renders valid SVG or PNG without 404
    const imgRes = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/public/card-image/${issuedJson.card.id}?layout=vertical`),
      env
    );
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get('content-type') || '').toMatch(/image\/(svg\+xml|png)/);

    // Tampering with net_pnl_usd invalidates HMAC verification
    await rawDb
      .prepare(`UPDATE verified_profit_cards SET net_pnl_usd = 99999 WHERE id = ?`)
      .bind(issuedJson.card.id)
      .run();
    const verifyTampered = (await (
      await worker.fetch(new Request(`https://dollarino.pages.dev/api/public/verify-card/${issuedJson.card.id}`), env)
    ).json()) as { valid: boolean; card: { isVerifiedReal: boolean } };
    expect(verifyTampered.valid).toBe(false);
    expect(verifyTampered.card.isVerifiedReal).toBe(false);

    // Restore PnL then mark revoked -> also invalid with clear revoked flag
    await rawDb
      .prepare(`UPDATE verified_profit_cards SET net_pnl_usd = 50, revoked = 1 WHERE id = ?`)
      .bind(issuedJson.card.id)
      .run();
    const verifyRevoked = (await (
      await worker.fetch(new Request(`https://dollarino.pages.dev/api/public/verify-card/${issuedJson.card.id}`), env)
    ).json()) as { valid: boolean; revoked: boolean; error?: string };
    expect(verifyRevoked.valid).toBe(false);
    expect(verifyRevoked.revoked).toBe(true);
    expect(verifyRevoked.error).toContain('ابطال');

    // 3% Server Profit-Share Fee: PAPER -> 0; first 3 LIVE wins -> 0 (WAIVED_FREE_TRIAL); 4th LIVE win -> 3%
    const paperFee = await recordProfitShareServerFee(rawDb, {
      userId: uid,
      tradeId: 'fee_paper_1',
      source: 'DEX_LIVE',
      symbol: 'SOL',
      mode: 'PAPER',
      realizedPnlUsd: 500,
    });
    expect(paperFee.recorded).toBe(false);

    for (let i = 1; i <= 3; i++) {
      const f = await recordProfitShareServerFee(rawDb, {
        userId: uid,
        tradeId: `fee_free_${i}`,
        source: 'PERP_LIVE',
        symbol: 'BTCUSDT',
        mode: 'LIVE',
        realizedPnlUsd: 100,
      });
      expect(f.feeUsd).toBe(0);
    }

    const fourthFee = await recordProfitShareServerFee(rawDb, {
      userId: uid,
      tradeId: 'fee_paid_4',
      source: 'COPY_V2_LIVE',
      symbol: 'SEC7',
      mode: 'LIVE',
      realizedPnlUsd: 200,
    });
    expect(fourthFee.recorded).toBe(true);
    expect(fourthFee.feeUsd).toBeCloseTo(6, 2); // 3% of $200 = $6.00

    const feeRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/subscriptions/server-fees', {
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      env
    );
    expect(feeRes.status).toBe(200);
    const feeJson = (await feeRes.json()) as {
      profitSharePct: number;
      freeTradesRemaining: number;
      accruedFeeUsd: number;
    };
    expect(feeJson.profitSharePct).toBe(3);
    expect(feeJson.freeTradesRemaining).toBe(0);
    expect(feeJson.accruedFeeUsd).toBeCloseTo(6, 2);
  });
});
