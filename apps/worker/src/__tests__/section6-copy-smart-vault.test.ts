import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import {
  closeCopyPositionV2,
  executeSmartCopySignalForRule,
  reconcileCopyPositionsV2,
  type CopyFollowRuleRow,
  type CopyPositionV2Row,
} from '../dex/smart-copy.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { computeUnifiedPortfolioAccounting } from '../services/portfolio-accounting.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let rawDb: D1Database;
let fetchSpy: { mockRestore: () => void };
let mockDexPriceUsd = 2.0;


const TEST_JWT_SECRET = 'test-jwt-secret-key-min-32-chars-for-sec6-testing';
const TEST_MASTER_KEY = 'test-master-key-32-chars-min-sec6-testing-key!';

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
    paperBalance?: number;
  }
): Promise<string> {
  const acceptRisk = opts?.acceptRisk !== false;
  const emailVerified = opts?.emailVerified !== false;
  const trustWalletVerified = opts?.trustWalletVerified !== undefined ? opts.trustWalletVerified : emailVerified;
  const paperBalance = opts?.paperBalance ?? 1000;
  const tradingMode = opts?.tradingMode ?? 'PAPER';
  await db
    .prepare(
      `INSERT INTO users (id, username, email, password_hash, role, risk_terms_accepted_at, email_verified, trust_wallet_address, trust_wallet_verified)
       VALUES (?, ?, ?, 'hash_x', 'user', ${acceptRisk ? "datetime('now')" : 'NULL'}, ?, '0x1111111111111111111111111111111111111111', ?)`
    )
    .bind(id, `u_${id}`, `${id}@gmail.com`, emailVerified ? 1 : 0, trustWalletVerified ? 1 : 0)
    .run();
  await ensureUserDefaults(db, id);
  await db
    .prepare(
      `UPDATE bot_configs
       SET bot_state = 'STOPPED',
           trading_mode = ?,
           trading_mode_selected = ?,
           paper_balance = ?,
           custom_paper_balance = ?,
           margin_pct = 10
       WHERE user_id = ?`
    )
    .bind(tradingMode, acceptRisk ? 1 : 0, paperBalance.toFixed(2), String(paperBalance), id)
    .run();
  return signJwt({ sub: id, username: `u_${id}`, role: 'user' }, TEST_JWT_SECRET);
}

beforeAll(async () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const migrationsDir = path.resolve(__dirname, '../../../../migrations');
  mf = createTestMiniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok"); } }',
    d1Databases: { DB: 'test-sec6-db' },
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
        pairAddress: 'pair_sec6_sol',
        baseToken: { address: 'MintSec6Token1111111111111111111111111111', symbol: 'SEC6', name: 'Section Six' },
        quoteToken: { address: 'So11111111111111111111111111111111111111112', symbol: 'SOL' },
        priceUsd: String(mockDexPriceUsd),
        liquidity: { usd: 350000 },
        volume: { h24: 220000 },
        txns: { m5: { buys: 20, sells: 5 } },
      };
      if (url.includes('/token-pairs/v1/')) {
        return new Response(JSON.stringify([pairObj]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ pairs: [pairObj] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('rugcheck.xyz') || url.includes('gopluslabs.io') || url.includes('honeypot.is')) {
      return new Response(JSON.stringify({ score: 900, risks: [] }), {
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

describe('Section 6 — Smart Copy V2, Confirm/Dismiss Guards, Partial 50% Ledger, Reconcile & Profit Card', () => {
  it('handles CLOSE_50 + CLOSE in PAPER_SIMULATOR without losing partial margin/PnL or drifting multi-position rule margin, and blocks concurrent double close', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec6_paper_partial';
    const jwt = await seedUser(rawDb, uid, { tradingMode: 'PAPER', paperBalance: 1000 });

    await rawDb
      .prepare(
        `INSERT INTO copy_follow_rules (
           id, user_id, trader_kind, trader_id, trader_label, chain_id, execution_mode,
           allocated_margin_usd, used_margin_usd, sizing_mode, order_size_usd
         ) VALUES ('rule_sec6_p1', ?, 'SMART_WALLET', 'sw_1', 'Whale Sec6', 'solana', 'PAPER_SIMULATOR', 500, 0, 'FIXED_USD', 100)`
      )
      .bind(uid)
      .run();

    const rule = await rawDb
      .prepare(`SELECT * FROM copy_follow_rules WHERE id = 'rule_sec6_p1'`)
      .first<CopyFollowRuleRow>();

    mockDexPriceUsd = 2.0;
    const p1 = await executeSmartCopySignalForRule(env, rule!, {
      chainId: 'solana',
      tokenAddress: 'MintSec6Token1111111111111111111111111111',
      tokenSymbol: 'SEC6',
      side: 'BUY',
    });
    expect(p1.ok).toBe(true);

    // Open a second position on the same rule ($100) so rule used_margin_usd = $200
    const p2 = await executeSmartCopySignalForRule(env, rule!, {
      chainId: 'solana',
      tokenAddress: 'MintSec6Token2222222222222222222222222222',
      tokenSymbol: 'SEC6B',
      side: 'BUY',
    });
    expect(p2.ok).toBe(true);

    const balAfterOpens = await rawDb
      .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
      .bind(uid)
      .first<{ paper_balance: string }>();
    expect(Number(balAfterOpens?.paper_balance)).toBeCloseTo(800, 2);

    const ruleAfterOpens = await rawDb
      .prepare(`SELECT used_margin_usd FROM copy_follow_rules WHERE id = 'rule_sec6_p1'`)
      .first<{ used_margin_usd: number }>();
    expect(Number(ruleAfterOpens?.used_margin_usd)).toBeCloseTo(200, 2);

    // Price doubles (+100%) -> CLOSE_50 on p1 frees $50 margin + $50 profit = +$100 credit => paper_balance = 900
    mockDexPriceUsd = 4.0;
    const c50Res = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/copy-trade/positions-v2/${p1.positionId}/action`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CLOSE_50' }),
      }),
      env
    );
    expect(c50Res.status).toBe(200);
    const c50Json = (await c50Res.json()) as { remainingPct: number; realizedLegUsd: number };
    expect(c50Json.remainingPct).toBe(50);
    expect(c50Json.realizedLegUsd).toBeCloseTo(50, 2);

    const balAfter50 = await rawDb
      .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
      .bind(uid)
      .first<{ paper_balance: string }>();
    expect(Number(balAfter50?.paper_balance)).toBeCloseTo(900, 2);

    const ruleAfter50 = await rawDb
      .prepare(`SELECT used_margin_usd FROM copy_follow_rules WHERE id = 'rule_sec6_p1'`)
      .first<{ used_margin_usd: number }>();
    expect(Number(ruleAfter50?.used_margin_usd)).toBeCloseTo(150, 2);

    // Unified accounting matches 100% (Free 900 + Locked 150 = 1050 = 1000 start + 50 realized)
    const acctMid = await computeUnifiedPortfolioAccounting(env, uid, {
      tradingMode: 'PAPER',
      freeBalanceUsd: 900,
    });
    expect(acctMid.lockedMarginUsd).toBeCloseTo(150, 2);
    expect(acctMid.modes.copy.realizedPnlUsd).toBeCloseTo(50, 2);
    expect(acctMid.reconciliationOk).toBe(true);

    // Concurrent double-CLOSE on p1 at $4.0 (+100% on remaining $50 -> +$50 profit, $100 credit => bal 1000)
    const [clsA, clsB] = await Promise.all([
      worker.fetch(
        new Request(`https://dollarino.pages.dev/api/copy-trade/positions-v2/${p1.positionId}/action`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'CLOSE' }),
        }),
        env
      ),
      worker.fetch(
        new Request(`https://dollarino.pages.dev/api/copy-trade/positions-v2/${p1.positionId}/action`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'CLOSE' }),
        }),
        env
      ),
    ]);
    const statuses = [clsA.status, clsB.status].sort();
    expect(statuses).toEqual([200, 409]);

    const balAfterFullClose = await rawDb
      .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
      .bind(uid)
      .first<{ paper_balance: string }>();
    expect(Number(balAfterFullClose?.paper_balance)).toBeCloseTo(1000, 2);

    // Crucial: p2 ($100) is still OPEN, so used_margin_usd MUST be $100 (not $50!)
    const ruleAfterFullClose = await rawDb
      .prepare(`SELECT used_margin_usd FROM copy_follow_rules WHERE id = 'rule_sec6_p1'`)
      .first<{ used_margin_usd: number }>();
    expect(Number(ruleAfterFullClose?.used_margin_usd)).toBeCloseTo(100, 2);

    // Verified Profit Card on PAPER_SIMULATOR copy position must NEVER mark isVerifiedReal=true or mode='LIVE'
    const cardRes = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/copy-trade/positions-v2/${p1.positionId}/profit-card`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      env
    );
    expect(cardRes.status).toBe(200);
    const cardJson = (await cardRes.json()) as { cardId: string; imageUrl: string };
    expect(cardJson.imageUrl).toBe(`/api/public/card-image/${cardJson.cardId}`);
    const imgRes = await worker.fetch(new Request(`https://dollarino.pages.dev${cardJson.imageUrl}`), env);
    expect(imgRes.status).toBe(200);
    const cardRow = await rawDb
      .prepare(`SELECT mode, payload_json FROM verified_profit_cards WHERE id = ?`)
      .bind(cardJson.cardId)
      .first<{ mode: string; payload_json: string }>();
    expect(cardRow?.mode).toBe('PAPER');
    expect(JSON.parse(cardRow!.payload_json).isVerifiedReal).toBe(false);

    // Wallet Reset (closeOpenPaper=true) closes p2 and resets used_margin_usd to 0
    const resetRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/wallet/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ balanceUsd: 1000, closeOpenPaper: true }),
      }),
      env
    );
    expect(resetRes.status).toBe(200);
    const ruleAfterReset = await rawDb
      .prepare(`SELECT used_margin_usd FROM copy_follow_rules WHERE id = 'rule_sec6_p1'`)
      .first<{ used_margin_usd: number }>();
    expect(Number(ruleAfterReset?.used_margin_usd)).toBeCloseTo(0, 2);
  });

  it('guards CONFIRM & DISMISS against double-execution/double-margin-release and enforces LIVE onboarding/verification gates', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec6_confirm_dismiss';
    const jwt = await seedUser(rawDb, uid, { tradingMode: 'PAPER', paperBalance: 1000 });

    await rawDb
      .prepare(
        `INSERT INTO copy_follow_rules (
           id, user_id, trader_kind, trader_id, trader_label, chain_id, execution_mode,
           allocated_margin_usd, used_margin_usd, sizing_mode, order_size_usd
         ) VALUES ('rule_sec6_cd', ?, 'SMART_WALLET', 'sw_cd', 'CD Trader', 'solana', 'TRUST_ONE_CLICK', 500, 120, 'FIXED_USD', 60)`
      )
      .bind(uid)
      .run();

    await rawDb
      .prepare(
        `INSERT INTO copy_positions_v2 (
           id, user_id, rule_id, trader_kind, trader_id, trader_label, execution_mode,
           chain_id, dex_name, token_address, token_symbol, token_name, direction,
           margin_usd, entry_price_usd, current_price_usd, remaining_pct, status
         ) VALUES
           ('cpos_cd_pend1', ?, 'rule_sec6_cd', 'SMART_WALLET', 'sw_cd', 'CD Trader', 'TRUST_ONE_CLICK', 'solana', 'Jupiter', 'MintCD1', 'CD1', 'CD1', 'BUY', 60, 1.0, 1.0, 100, 'PENDING_TRUST_SIGN'),
           ('cpos_cd_open1', ?, 'rule_sec6_cd', 'SMART_WALLET', 'sw_cd', 'CD Trader', 'PAPER_SIMULATOR', 'solana', 'Jupiter', 'MintCD2', 'CD2', 'CD2', 'BUY', 60, 1.0, 1.0, 100, 'OPEN')`
      )
      .bind(uid, uid)
      .run();

    // DISMISS on PENDING_TRUST_SIGN works once and frees $60 (120 -> 60)
    const d1 = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/copy-trade/positions-v2/cpos_cd_pend1/action', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'DISMISS' }),
      }),
      env
    );
    expect(d1.status).toBe(200);

    // Second DISMISS on already closed row returns 409 and MUST NOT double-decrement used_margin_usd
    const d2 = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/copy-trade/positions-v2/cpos_cd_pend1/action', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'DISMISS' }),
      }),
      env
    );
    expect(d2.status).toBe(409);

    // CONFIRM on already closed row returns 409 (cannot reopen CLOSED position!)
    const confClosed = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/copy-trade/positions-v2/cpos_cd_pend1/action', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CONFIRM' }),
      }),
      env
    );
    expect(confClosed.status).toBe(409);

    // DISMISS on OPEN paper position returns 409 (must use CLOSE)
    const dOpen = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/copy-trade/positions-v2/cpos_cd_open1/action', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'DISMISS' }),
      }),
      env
    );
    expect(dOpen.status).toBe(409);

    const rAfter = await rawDb
      .prepare(`SELECT used_margin_usd FROM copy_follow_rules WHERE id = 'rule_sec6_cd'`)
      .first<{ used_margin_usd: number }>();
    expect(Number(rAfter?.used_margin_usd)).toBeCloseTo(60, 2);

    // LIVE mode unverified user blocked cleanly by executeSmartCopySignalForRule
    const liveUid = 'sec6_live_unverified';
    await seedUser(rawDb, liveUid, {
      tradingMode: 'LIVE',
      acceptRisk: true,
      emailVerified: false,
      trustWalletVerified: false,
    });
    await rawDb
      .prepare(
        `INSERT INTO copy_follow_rules (
           id, user_id, trader_kind, trader_id, trader_label, chain_id, execution_mode,
           allocated_margin_usd, sizing_mode, order_size_usd
         ) VALUES ('rule_sec6_live', ?, 'SMART_WALLET', 'sw_1', 'Live Gate', 'solana', 'AUTO_COPY_VAULT', 500, 'FIXED_USD', 50)`
      )
      .bind(liveUid)
      .run();
    const liveRule = await rawDb
      .prepare(`SELECT * FROM copy_follow_rules WHERE id = 'rule_sec6_live'`)
      .first<CopyFollowRuleRow>();
    const liveExec = await executeSmartCopySignalForRule(env, liveRule!, {
      chainId: 'solana',
      tokenAddress: 'MintSec6Token1111111111111111111111111111',
      tokenSymbol: 'SEC6',
      side: 'BUY',
    });
    expect(liveExec.ok).toBe(false);
    expect(['LIVE_VERIFICATION_REQUIRED', 'EMAIL_VERIFICATION_REQUIRED', 'TRUST_WALLET_VERIFICATION_REQUIRED']).toContain(
      liveExec.status
    );
  });

  it('does not trigger false break-even/trailing stop when 0, reconciles after rule deletion via LEFT JOIN, and handles site-trader confirm-publish', async () => {
    const env = buildMockEnv(rawDb);
    const uid = 'sec6_reconcile_edge';
    const jwt = await seedUser(rawDb, uid, { tradingMode: 'PAPER', paperBalance: 900 });

    // Rule with break_even_pct = 0 and trailing_activate_pct = 0 at flat 0% PnL should stay OPEN!
    await rawDb
      .prepare(
        `INSERT INTO copy_follow_rules (
           id, user_id, trader_kind, trader_id, trader_label, chain_id, execution_mode,
           allocated_margin_usd, used_margin_usd, sizing_mode, order_size_usd,
           break_even_pct, trailing_activate_pct, stop_loss_pct, tp1_pct
         ) VALUES ('rule_zero_be', ?, 'SMART_WALLET', 'sw_z', 'Zero BE', 'solana', 'PAPER_SIMULATOR', 500, 100, 'FIXED_USD', 100, 0, 0, 20, 50)`
      )
      .bind(uid)
      .run();

    await rawDb
      .prepare(
        `INSERT INTO copy_positions_v2 (
           id, user_id, rule_id, trader_kind, trader_id, trader_label, execution_mode,
           chain_id, dex_name, token_address, token_symbol, token_name, direction,
           margin_usd, entry_price_usd, current_price_usd, remaining_pct, status, tx_hash
         ) VALUES (
           'cpos_zero_be', ?, 'rule_zero_be', 'SMART_WALLET', 'sw_z', 'Zero BE', 'PAPER_SIMULATOR',
           'solana', 'Raydium', 'MintSec6Token1111111111111111111111111111', 'SEC6', 'Section Six', 'BUY',
           100, 2.0, 2.0, 100, 'OPEN', 'paper_copy_z'
         )`
      )
      .bind(uid)
      .run();

    mockDexPriceUsd = 2.0; // 0% PnL
    await reconcileCopyPositionsV2(env, uid);

    const posAfterFlat = await rawDb
      .prepare(`SELECT status, remaining_pct FROM copy_positions_v2 WHERE id = 'cpos_zero_be'`)
      .first<CopyPositionV2Row>();
    expect(posAfterFlat?.status).toBe('OPEN');
    expect(posAfterFlat?.remaining_pct).toBe(100);

    // Delete the rule -> LEFT JOIN still reconciles Stop-Loss (-25% <= -15% default SL) and credits paper_balance!
    await rawDb.prepare(`DELETE FROM copy_follow_rules WHERE id = 'rule_zero_be'`).run();
    mockDexPriceUsd = 1.5; // -25% PnL
    const updCount = await reconcileCopyPositionsV2(env, uid);
    expect(updCount).toBe(1);

    const posAfterSl = await rawDb
      .prepare(`SELECT status, pnl_usd FROM copy_positions_v2 WHERE id = 'cpos_zero_be'`)
      .first<CopyPositionV2Row>();
    expect(posAfterSl?.status).toBe('CLOSED');
    expect(Number(posAfterSl?.pnl_usd)).toBeCloseTo(-25, 2);

    const cfgAfterSl = await rawDb
      .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
      .bind(uid)
      .first<{ paper_balance: string }>();
    expect(Number(cfgAfterSl?.paper_balance)).toBeCloseTo(975, 2);

    // Site Trader pendingConfirmations & /trades/:id/confirm-publish { approve: false } flow
    await rawDb
      .prepare(
        `INSERT INTO copy_traders (id, user_id, display_name, specialty, win_rate, roi_30d_pct, is_verified, is_active)
         VALUES ('ct_sec6_pub', ?, 'Sec6 Owner Trader', 'SOL', 75, 40, 1, 1)`
      )
      .bind(uid)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO copy_trader_trades (id, trader_id, symbol, direction, leverage, entry_price, status, publish_status)
         VALUES ('ctt_sec6_pend', 'ct_sec6_pub', 'SOLUSDT', 'LONG', 5, '180', 'OPEN', 'PENDING_CONFIRM')`
      )
      .run();

    const tradersRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/copy-trade/traders', {
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      env
    );
    expect(tradersRes.status).toBe(200);
    const tradersJson = (await tradersRes.json()) as {
      pendingConfirmations: Array<{ id: string }>;
    };
    expect(tradersJson.pendingConfirmations.some((x) => x.id === 'ctt_sec6_pend')).toBe(true);

    const rejectPub = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/copy-trade/trades/ctt_sec6_pend/confirm-publish', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ approve: false }),
      }),
      env
    );
    expect(rejectPub.status).toBe(200);
    const rejectJson = (await rejectPub.json()) as { ok: boolean; published: boolean };
    expect(rejectJson.ok).toBe(true);
    expect(rejectJson.published).toBe(false);
  });
});
