import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { unlockTradingReferralFeeCredit } from '../services/server-fee.js';
import { invalidateSettingsCache } from '../services/settings-cache.js';
import { reconcilePendingFeeAndTreasuryTransactions } from '../services/treasury.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let rawDb: D1Database;
let fetchSpy: { mockRestore: () => void };


const TEST_JWT_SECRET = 'test-jwt-secret-key-min-32-chars-for-sec8-testing';
const TEST_MASTER_KEY = 'test-master-key-32-chars-min-sec8-testing-key!';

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

async function seedUser(db: D1Database, id: string, role: 'user' | 'owner' = 'user'): Promise<string> {
  await db
    .prepare(
      `INSERT INTO users (id, email, username, password_hash, role, auth_provider, profile_completed, has_custom_password, email_verified, phone_verified, risk_terms_accepted_at, referral_code, wallet_balance_usdt, totp_enabled)
       VALUES (?, ?, ?, 'hash', ?, 'email', 1, 1, 1, 1, datetime('now'), ?, 0, ?)`
    )
    .bind(id, `${id}@dollarino.test`, id, role, `DLR${id.slice(-5).toUpperCase()}`, role === 'user' ? 0 : 1)
    .run();
  await ensureUserDefaults(db, id);
  return signJwt({ sub: id, email: `${id}@dollarino.test`, role }, TEST_JWT_SECRET);
}

beforeAll(async () => {
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    return new Response(JSON.stringify({ ok: true, result: null }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  mf = createTestMiniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok"); } };',
    d1Databases: { DB: 'test-sec8-db' },
  });
  rawDb = await mf.getD1Database('DB');

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const migDir = path.resolve(__dirname, '../../../../migrations');
  const files = fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
    for (const stmt of splitSqlStatements(sql)) {
      await rawDb.prepare(stmt).run().catch(() => {});
    }
  }
});

afterAll(async () => {
  fetchSpy?.mockRestore();
  if (mf) await mf.dispose();
});

describe('Section 8 — Services, Pricing/Treasury Sync, Gift Codes, Referral Isolation & Auth Hardening', () => {
  it('supports WALLET fee-credit gift codes (debt-first + prepaid credit without wallet inflation) and atomic usage limit', async () => {
    const env = buildMockEnv(rawDb);
    const ownerJwt = await seedUser(rawDb, 'usr_sec8_own1', 'owner');
    const u1Jwt = await seedUser(rawDb, 'usr_sec8_gift1');
    const u2Jwt = await seedUser(rawDb, 'usr_sec8_gift2');

    // Seed $2.50 accrued fee debt on u1
    await rawDb
      .prepare(
        `INSERT INTO server_fee_ledger (id, user_id, trade_id, source, symbol, realized_pnl_usd, fee_pct, fee_usd, status, note)
         VALUES ('fee_sec8_debt1', 'usr_sec8_gift1', 'trd_sec8_1', 'PERP_LIVE', 'ETHUSDT', 83.33, 3, 2.5, 'ACCRUED', 'open debt')`
      )
      .run();

    // Admin creates a WALLET fee-credit gift code ($12.50, maxUses=1)
    const createRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/subscriptions/admin/gift-codes', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: 'SEC8FEE12',
          codeType: 'WALLET',
          creditUsdt: 12.5,
          maxUses: 1,
        }),
      }),
      env
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { codeType: string; creditUsdt: number };
    expect(created.codeType).toBe('WALLET');
    expect(created.creditUsdt).toBe(12.5);

    // Concurrent redemption -> exactly one wins, second gets 400
    const [r1, r2] = await Promise.all([
      worker.fetch(
        new Request('https://dollarino.pages.dev/api/subscriptions/redeem-gift', {
          method: 'POST',
          headers: { Authorization: `Bearer ${u1Jwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: 'SEC8FEE12' }),
        }),
        env
      ),
      worker.fetch(
        new Request('https://dollarino.pages.dev/api/subscriptions/redeem-gift', {
          method: 'POST',
          headers: { Authorization: `Bearer ${u2Jwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: 'SEC8FEE12' }),
        }),
        env
      ),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 400]);

    const winnerRes = r1.status === 200 ? r1 : r2;
    const winnerId = r1.status === 200 ? 'usr_sec8_gift1' : 'usr_sec8_gift2';
    const wJson = (await winnerRes.json()) as { ok: boolean; codeType: string; creditUsd: number; addedCreditUsd: number };
    expect(wJson.codeType).toBe('WALLET');
    expect(wJson.creditUsd).toBe(12.5);

    const uRow = await rawDb
      .prepare(`SELECT fee_prepaid_credit_usd, wallet_balance_usdt, fee_lock_status FROM users WHERE id = ?`)
      .bind(winnerId)
      .first<{ fee_prepaid_credit_usd: number; wallet_balance_usdt: number; fee_lock_status: string }>();

    if (winnerId === 'usr_sec8_gift1') {
      expect(Number(uRow?.fee_prepaid_credit_usd)).toBeCloseTo(10, 2);
      const debtRow = await rawDb.prepare(`SELECT status FROM server_fee_ledger WHERE id = 'fee_sec8_debt1'`).first<{ status: string }>();
      expect(debtRow?.status).toBe('SETTLED_ONCHAIN');
    } else {
      expect(Number(uRow?.fee_prepaid_credit_usd)).toBeCloseTo(12.5, 2);
    }
    // Must NEVER inflate simulated/spot wallet_balance_usdt
    expect(Number(uRow?.wallet_balance_usdt)).toBe(0);
    expect(uRow?.fee_lock_status).toBe('ACTIVE');
  });

  it('syncs /server-fees/prepay receiver, prevents treasury vs fee-ledger double-credit, preserves open LIVE bots on REJECT/LOCK, and blocks PAPER_SIMULATOR referral unlock', async () => {
    const env = buildMockEnv(rawDb);
    const ownerJwt = await seedUser(rawDb, 'usr_sec8_own2', 'owner');
    const u1Jwt = await seedUser(rawDb, 'usr_sec8_tr1');
    const u2Jwt = await seedUser(rawDb, 'usr_sec8_tr2');

    const receiver = '0xAbCdEf012345678901234567890123456789AbCd';
    await rawDb
      .prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('treasury_evm_receiver', ?)`)
      .bind(receiver)
      .run();
    invalidateSettingsCache(rawDb);

    // 1. User submits $20 prepay TX -> invoice & treasury_deposits store exact receiverAddress
    const txHashA = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1111';
    const prepayRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/subscriptions/server-fees/prepay', {
        method: 'POST',
        headers: { Authorization: `Bearer ${u1Jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ network: 'BEP20', asset: 'USDT', amountUsd: 20, txHash: txHashA }),
      }),
      env
    );
    expect(prepayRes.status).toBe(200);
    const prepayJson = (await prepayRes.json()) as {
      status: string;
      invoice: { id: string; receiverAddress: string | null };
    };
    expect(prepayJson.status).toBe('PENDING_VERIFY');
    expect(prepayJson.invoice.receiverAddress).toBe(receiver);

    const tdRowA = await rawDb
      .prepare(`SELECT id, receiver_address FROM treasury_deposits WHERE id = ?`)
      .bind(prepayJson.invoice.id)
      .first<{ id: string; receiver_address: string }>();
    expect(tdRowA?.receiver_address).toBe(receiver);

    // 2. Admin approves via /api/admin/treasury/deposits/:id/decide -> credits $20 ONCE (no wallet_balance_usdt inflation), syncs server_fee_ledger, blocks duplicate /fee-report/ledger/:id/decide
    const decA = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/admin/treasury/deposits/${tdRowA!.id}/decide`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ approve: true }),
      }),
      env
    );
    expect(decA.status).toBe(200);

    const u1AfterA = await rawDb
      .prepare(`SELECT fee_prepaid_credit_usd, wallet_balance_usdt FROM users WHERE id = 'usr_sec8_tr1'`)
      .first<{ fee_prepaid_credit_usd: number; wallet_balance_usdt: number }>();
    expect(Number(u1AfterA?.fee_prepaid_credit_usd)).toBeCloseTo(20, 2);
    expect(Number(u1AfterA?.wallet_balance_usdt)).toBe(0);

    const ledgerA = await rawDb
      .prepare(`SELECT id, status FROM server_fee_ledger WHERE user_id = 'usr_sec8_tr1' AND tx_hash = ?`)
      .bind(txHashA)
      .first<{ id: string; status: string }>();
    expect(ledgerA?.status).toBe('SETTLED_PREPAID');

    // Duplicate approval via /fee-report/ledger/:id/decide MUST return 409 (already decided!)
    const dupLedgerDec = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/admin/fee-report/ledger/${ledgerA!.id}/decide`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ approve: true }),
      }),
      env
    );
    expect(dupLedgerDec.status).toBe(409);

    // 3. Submit another $15 prepay on u1, approve via /admin/server-fees/:userId/action (APPROVE_SETTLEMENT) -> treasury_deposits MUST also become CONFIRMED!
    const txHashB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2222';
    const prepayResB = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/subscriptions/server-fees/prepay', {
        method: 'POST',
        headers: { Authorization: `Bearer ${u1Jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ network: 'BEP20', asset: 'USDT', amountUsd: 15, txHash: txHashB }),
      }),
      env
    );
    expect(prepayResB.status).toBe(200);

    const approveAction = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/subscriptions/admin/server-fees/usr_sec8_tr1/action', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'APPROVE_SETTLEMENT' }),
      }),
      env
    );
    expect(approveAction.status).toBe(200);

    const tdRowB = await rawDb
      .prepare(`SELECT status, credited_to_wallet FROM treasury_deposits WHERE tx_hash = ?`)
      .bind(txHashB)
      .first<{ status: string; credited_to_wallet: number }>();
    expect(tdRowB?.status).toBe('CONFIRMED');
    expect(tdRowB?.credited_to_wallet).toBe(1);

    // Invoice endpoint reflects CONFIRMED
    const invListRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/subscriptions/invoices', {
        headers: { Authorization: `Bearer ${u1Jwt}` },
      }),
      env
    );
    const invJson = (await invListRes.json()) as { invoices: Array<{ txHash: string; status: string }> };
    expect(invJson.invoices.find((i) => i.txHash === txHashB)?.status).toBe('CONFIRMED');

    // Subsequent cron reconcile must NOT double-credit ($20 + $15 = $35)
    await reconcilePendingFeeAndTreasuryTransactions(rawDb);
    const u1AfterB = await rawDb
      .prepare(`SELECT fee_prepaid_credit_usd FROM users WHERE id = 'usr_sec8_tr1'`)
      .first<{ fee_prepaid_credit_usd: number }>();
    expect(Number(u1AfterB?.fee_prepaid_credit_usd)).toBeCloseTo(35, 2);

    // 4. REJECT_TX / LOCK with open LIVE position MUST NOT stop bot_configs (TP/SL stay managed!), and clears tx_hash on ACCRUED debt
    await rawDb
      .prepare(`UPDATE bot_configs SET trading_mode = 'LIVE', bot_state = 'RUNNING_LIVE' WHERE user_id = 'usr_sec8_tr2'`)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO trades (id, user_id, mode, market_type, exchange_provider, symbol, strategy_key, direction, status, entry_price, initial_quantity, remaining_quantity, leverage, margin_used, current_stop_loss, initial_stop_loss, tp1, client_id)
         VALUES ('trd_sec8_open_live', 'usr_sec8_tr2', 'LIVE', 'FUTURES', 'kcex', 'BTCUSDT', 'dollarino_v01', 'LONG', 'OPEN', '90000', '0.01', '0.01', 5, '180', '88000', '88000', '92000', 'cli_sec8_open')`
      )
      .run();
    await rawDb
      .prepare(
        `INSERT INTO server_fee_ledger (id, user_id, trade_id, source, symbol, realized_pnl_usd, fee_pct, fee_usd, status, note)
         VALUES ('fee_sec8_tr2', 'usr_sec8_tr2', 'trd_sec8_win', 'PERP_LIVE', 'BTCUSDT', 100, 3, 3.0, 'ACCRUED', 'debt')`
      )
      .run();

    const fakeTx = '0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc3333';
    await worker.fetch(
      new Request('https://dollarino.pages.dev/api/subscriptions/server-fees/settle', {
        method: 'POST',
        headers: { Authorization: `Bearer ${u2Jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ network: 'BEP20', txHash: fakeTx }),
      }),
      env
    );

    await worker.fetch(
      new Request('https://dollarino.pages.dev/api/subscriptions/admin/server-fees/usr_sec8_tr2/action', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REJECT_TX' }),
      }),
      env
    );

    const tr2Bot = await rawDb
      .prepare(`SELECT bot_state FROM bot_configs WHERE user_id = 'usr_sec8_tr2'`)
      .first<{ bot_state: string }>();
    expect(tr2Bot?.bot_state).toBe('RUNNING_LIVE');

    const feeRowAfterReject = await rawDb
      .prepare(`SELECT status, tx_hash FROM server_fee_ledger WHERE id = 'fee_sec8_tr2'`)
      .first<{ status: string; tx_hash: string | null }>();
    expect(feeRowAfterReject?.status).toBe('ACCRUED');
    expect(feeRowAfterReject?.tx_hash).toBeNull();

    const tdRejectRow = await rawDb
      .prepare(`SELECT status FROM treasury_deposits WHERE tx_hash = ?`)
      .bind(fakeTx)
      .first<{ status: string }>();
    expect(tdRejectRow?.status).toBe('REJECTED');

    // 5. PAPER_SIMULATOR perp order must NEVER satisfy $10+ real balance check in unlockTradingReferralFeeCredit
    await seedUser(rawDb, 'usr_sec8_ref_parent');
    await seedUser(rawDb, 'usr_sec8_ref_child');
    await rawDb
      .prepare(`INSERT INTO referrals (id, referrer_user_id, referred_user_id, referral_code, status, fraud_flag) VALUES ('ref_sec8_1', 'usr_sec8_ref_parent', 'usr_sec8_ref_child', 'DLRPARENT', 'PENDING', 0)`)
      .run();
    await rawDb
      .prepare(
        `INSERT INTO perp_dex_orders (id, user_id, venue, symbol, side, leverage, margin_usd, entry_price, status, execution_kind)
         VALUES ('perp_sec8_paper', 'usr_sec8_ref_child', 'hyperliquid', 'BTCUSDT', 'LONG', 5, 500, 90000, 'OPEN', 'PAPER_SIMULATOR')`
      )
      .run();

    const refRes = await unlockTradingReferralFeeCredit(rawDb, 'usr_sec8_ref_child', {
      tradeId: 'trd_sec8_fake_bal',
      mode: 'LIVE',
      feeUsd: 0.6,
      realizedPnlUsd: 20,
    });
    expect(refRes.granted).toBe(false);
    expect(refRes.reason).toBe('MIN_10_USD_REQUIRED');

    // 6. Cron reconcile on FAILED (reverted) TX preserves trading fee debt as ACCRUED with tx_hash=NULL (never wipes debt as REJECTED)
    await seedUser(rawDb, 'usr_sec8_revert');
    await rawDb
      .prepare(
        `INSERT INTO server_fee_ledger (id, user_id, trade_id, source, symbol, realized_pnl_usd, fee_pct, fee_usd, status, tx_hash, note)
         VALUES ('fee_sec8_rev', 'usr_sec8_revert', 'trd_sec8_rev', 'PERP_LIVE', 'ETHUSDT', 100, 3, 3.0, 'PENDING_VERIFY', '0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd4444', 'pending')`
      )
      .run();
    await rawDb
      .prepare(
        `INSERT INTO treasury_deposits (id, user_id, category, asset, network, receiver_address, amount_usd, tx_hash, status)
         VALUES ('td_sec8_rev', 'usr_sec8_revert', 'FEE_SETTLEMENT', 'USDT', 'BEP20', ?, 3.0, '0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd4444', 'PENDING_VERIFY')`
      )
      .bind(receiver)
      .run();

    fetchSpy.mockRestore();
    const failSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('bsc') || url.includes('rpc') || url.includes('publicnode') || url.includes('ankr')) {
        return new Response(
          JSON.stringify({ jsonrpc: '2.0', id: 1, result: { status: '0x0', logs: [] } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ ok: true, result: null }), { status: 200 });
    });

    await reconcilePendingFeeAndTreasuryTransactions(rawDb);
    failSpy.mockRestore();
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(JSON.stringify({ ok: true, result: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const revLedger = await rawDb
      .prepare(`SELECT status, tx_hash FROM server_fee_ledger WHERE id = 'fee_sec8_rev'`)
      .first<{ status: string; tx_hash: string | null }>();
    expect(revLedger?.status).toBe('ACCRUED');
    expect(revLedger?.tx_hash).toBeNull();
    const revTd = await rawDb.prepare(`SELECT status FROM treasury_deposits WHERE id = 'td_sec8_rev'`).first<{ status: string }>();
    expect(revTd?.status).toBe('REJECTED');
  });

  it('hardens /register has_custom_password, /profile username 409 & password checks, /upgrade-demo disposable email, and full /account deletion cleanup', async () => {
    const env = buildMockEnv(rawDb);
    await rawDb
      .prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('telegram_only_signup', 'false'), ('allow_direct_email_signup', 'true'), ('auth_public_signup_enabled', 'true')`)
      .run();
    invalidateSettingsCache(rawDb);

    // 1. Register user A and user B via public /register -> sets has_custom_password = 1
    const regA = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.71', 'User-Agent': 'AgentA' },
        body: JSON.stringify({ email: 'sec8a@dollarino.test', username: 'Sec8Alpha', password: 'Password123!' }),
      }),
      env
    );
    expect(regA.status).toBe(201);
    const aJson = (await regA.json()) as { token: string; user: { id: string } };

    const aDb = await rawDb
      .prepare(`SELECT has_custom_password FROM users WHERE id = ?`)
      .bind(aJson.user.id)
      .first<{ has_custom_password: number }>();
    expect(aDb?.has_custom_password).toBe(1);

    const regB = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.72', 'User-Agent': 'AgentB' },
        body: JSON.stringify({ email: 'sec8b@dollarino.test', username: 'Sec8Bravo', password: 'Password123!' }),
      }),
      env
    );
    expect(regB.status).toBe(201);

    // 2. PATCH /profile changing username to existing Sec8Bravo returns 409 (not 500)
    const dupNameRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/profile', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${aJson.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'Sec8Bravo' }),
      }),
      env
    );
    expect(dupNameRes.status).toBe(409);

    // 3. PATCH /profile changing password without currentPassword MUST return 401
    const noCurPwd = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/profile', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${aJson.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: 'NewPassword456!' }),
      }),
      env
    );
    expect(noCurPwd.status).toBe(401);

    // 4. POST /upgrade-demo rejects disposable email
    const demoUserJwt = await seedUser(rawDb, 'usr_sec8_demo_up');
    const badUpgrade = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/upgrade-demo', {
        method: 'POST',
        headers: { Authorization: `Bearer ${demoUserJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'throwaway@mailinator.com', username: 'CleanDemo1', password: 'Password123!' }),
      }),
      env
    );
    expect(badUpgrade.status).toBe(400);

    // 5. DELETE /account requires password for email user and cleans up child tables (notes, perp, copy_v2, server_fee_ledger)
    const badDelete = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/account', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${aJson.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmText: 'DELETE' }),
      }),
      env
    );
    expect(badDelete.status).toBe(401);

    await rawDb
      .prepare(`INSERT INTO account_notes (id, user_id, title, content) VALUES ('note_sec8_del', ?, 'hi', 'world')`)
      .bind(aJson.user.id)
      .run();

    const goodDelete = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/account', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${aJson.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmText: 'DELETE', password: 'Password123!' }),
      }),
      env
    );
    expect(goodDelete.status).toBe(200);

    const remainingNote = await rawDb
      .prepare(`SELECT id FROM account_notes WHERE user_id = ?`)
      .bind(aJson.user.id)
      .first();
    expect(remainingNote).toBeNull();
  });
});
