import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { invalidateSettingsCache } from '../services/settings-cache.js';
import { handleTelegramUpdate } from '../telegram/handler.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let rawDb: D1Database;
const capturedTgCalls: Array<{ method: string; body: Record<string, unknown>; multipartDoc?: string }> = [];


const TEST_JWT_SECRET = 'test-jwt-secret-key-min-32-chars-for-sec9-testing';
const TEST_MASTER_KEY = 'test-master-key-32-chars-min-sec9-testing-key!';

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
    TELEGRAM_BOT_TOKEN: '123456:TEST_BOT_TOKEN_SEC9',
    OWNER_TELEGRAM_ID: '944021185',
    PUBLIC_WEB_URL: 'https://dollarino.pages.dev',
    ALLOW_LIVE_TRADING: 'true',
  };
}

async function seedUser(
  db: D1Database,
  id: string,
  opts: {
    role?: 'user' | 'admin' | 'owner';
    telegramId?: string;
    permsJson?: string;
    walletUsd?: number;
    phoneVerified?: number;
    riskTerms?: boolean;
  } = {}
): Promise<string> {
  const role = opts.role ?? 'user';
  await db
    .prepare(
      `INSERT INTO users (id, email, username, password_hash, role, auth_provider, profile_completed, has_custom_password, email_verified, phone_verified, risk_terms_accepted_at, telegram_id, telegram_admin_perms, referral_code, wallet_balance_usdt, totp_enabled)
       VALUES (?, ?, ?, 'hash', ?, 'email', 1, 1, 1, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      `${id}@dollarino.test`,
      id,
      role,
      opts.phoneVerified ?? 1,
      opts.riskTerms === false ? null : new Date().toISOString(),
      opts.telegramId ?? null,
      opts.permsJson ?? '{}',
      `D9${id.slice(-6).toUpperCase()}`,
      opts.walletUsd ?? 0,
      role === 'user' ? 0 : 1
    )
    .run();
  await ensureUserDefaults(db, id);
  return signJwt({ sub: id, email: `${id}@dollarino.test`, username: id, role }, TEST_JWT_SECRET);
}

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://api.telegram.org/')) {
      const method = url.split('/').pop() || '';
      let body: Record<string, unknown> = {};
      let multipartDoc: string | undefined;
      if (typeof init?.body === 'string') {
        try {
          body = JSON.parse(init.body) as Record<string, unknown>;
        } catch {
          /* ignore */
        }
      } else if (init?.body && typeof (init.body as FormData).get === 'function') {
        const fd = init.body as FormData;
        const doc = fd.get('document');
        if (doc && typeof (doc as Blob).text === 'function') {
          multipartDoc = await (doc as Blob).text();
        }
      }
      capturedTgCalls.push({ method, body, multipartDoc });
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 900 + capturedTgCalls.length, username: 'DollarinoTestBot' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('dexscreener.com') || url.includes('geckoterminal.com')) {
      return new Response(
        JSON.stringify({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              pairAddress: 'pair_sec9',
              url: 'https://dexscreener.com/solana/pair_sec9',
              baseToken: { address: 'Sec9TokenAddr111111111111111111111111111111', name: 'Sec9', symbol: 'SEC9' },
              quoteToken: { symbol: 'SOL' },
              priceUsd: '0.25',
              liquidity: { usd: 500000 },
              volume: { h24: 1200000 },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: true, result: null }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  mf = createTestMiniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok"); } }',
    d1Databases: { DB: 'test-sec9-db' },
  });
  rawDb = await mf.getD1Database('DB');

  const dir = path.dirname(fileURLToPath(import.meta.url));
  const migDir = path.resolve(dir, '../../../../migrations');
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    const sql = fs.readFileSync(path.join(migDir, f), 'utf8');
    for (const stmt of splitSqlStatements(sql)) {
      await rawDb.prepare(stmt).run();
    }
  }
  await rawDb
    .prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('require_telegram_phone_kyc', 'false')`)
    .run();
  invalidateSettingsCache(rawDb);
});

afterAll(async () => {
  vi.restoreAllMocks();
  await mf?.dispose();
});

describe('Section 9: Telegram Bot & Admin Panel Security, Concurrency, Contracts', () => {
  it('enforces granular hasPerm in Telegram admin-menu, blocks self-block, secures atomic tx_approve, and neutralizes CSV formula injection', async () => {
    const env = buildMockEnv(rawDb);
    await seedUser(rawDb, 'usr_sec9_owner', { role: 'owner', telegramId: '944021185' });
    await seedUser(rawDb, 'usr_sec9_subadm', {
      role: 'admin',
      telegramId: '55110022',
      permsJson: JSON.stringify({ users: false, finance: false, broadcast: false, settings: false, stats: false }),
    });
    await seedUser(rawDb, 'usr_sec9_target', { role: 'user', telegramId: '55110033', walletUsd: 10 });

    // Sub-admin with all false perms is blocked from user VIP, charge, settings, CSV report, support, and step-state injection
    for (const cb of [
      'adm:u_vip:usr_sec9_target',
      'adm:u_charge:usr_sec9_target',
      'adm:u_block:usr_sec9_target',
      'adm:tx:ALL:0',
      'adm:gift_toggle:ANY',
      'adm:toggle_phone_kyc',
      'adm:set:key:usdt_trc20_wallet',
      'adm:rep:month:csv',
      'adm:support',
      'adm:sup_close:tkt_1',
    ]) {
      capturedTgCalls.length = 0;
      await handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
        update_id: 1001,
        callback_query: {
          id: `cq_${cb}`,
          from: { id: 55110022, first_name: 'SubAdm' },
          message: { message_id: 10, chat: { id: 55110022, type: 'private' } },
          data: cb,
        },
      });
      const ans = capturedTgCalls.find((c) => c.method === 'answerCallbackQuery');
      expect(ans?.body.show_alert).toBe(true);
    }

    // Even if sub-admin had stale ADM_CHARGE_USER state, text handler blocks it and does NOT credit wallet
    await rawDb
      .prepare(`UPDATE users SET telegram_state = ? WHERE id = 'usr_sec9_subadm'`)
      .bind(JSON.stringify({ step: 'ADM_CHARGE_USER', targetUserId: 'usr_sec9_target' }))
      .run();
    await handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
      update_id: 1002,
      message: { message_id: 11, from: { id: 55110022, first_name: 'SubAdm' }, chat: { id: 55110022, type: 'private' }, text: '500' },
    });
    const targetAfterBlockedCharge = await rawDb
      .prepare(`SELECT wallet_balance_usdt FROM users WHERE id = 'usr_sec9_target'`)
      .first<{ wallet_balance_usdt: number }>();
    expect(Number(targetAfterBlockedCharge?.wallet_balance_usdt)).toBe(10);

    // Sub-admin granted ONLY users permission cannot self-block
    await rawDb
      .prepare(`UPDATE users SET telegram_admin_perms = '{"users":true}' WHERE id = 'usr_sec9_subadm'`)
      .run();
    capturedTgCalls.length = 0;
    await handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
      update_id: 1003,
      callback_query: {
        id: 'cq_self_blk',
        from: { id: 55110022, first_name: 'SubAdm' },
        message: { message_id: 12, chat: { id: 55110022, type: 'private' } },
        data: 'adm:u_block:usr_sec9_subadm',
      },
    });
    const selfRow = await rawDb.prepare(`SELECT is_blocked FROM users WHERE id = 'usr_sec9_subadm'`).first<{ is_blocked: number }>();
    expect(selfRow?.is_blocked).toBe(0);

    // Owner concurrent adm:tx_approve: on wallet_charge credits ONLY ONCE
    await rawDb
      .prepare(
        `INSERT INTO user_subscriptions (id, user_id, plan_code, status, payment_method, amount_usd)
         VALUES ('sub_sec9_wc1', 'usr_sec9_target', 'wallet_charge', 'PENDING_REVIEW', 'USDT_TRC20', 40)`
      )
      .run();
    await Promise.all([
      handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
        update_id: 1004,
        callback_query: {
          id: 'cq_tx_app_1',
          from: { id: 944021185, first_name: 'Owner' },
          message: { message_id: 13, chat: { id: 944021185, type: 'private' } },
          data: 'adm:tx_approve:sub_sec9_wc1',
        },
      }),
      handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
        update_id: 1005,
        callback_query: {
          id: 'cq_tx_app_2',
          from: { id: 944021185, first_name: 'Owner' },
          message: { message_id: 13, chat: { id: 944021185, type: 'private' } },
          data: 'adm:tx_approve:sub_sec9_wc1',
        },
      }),
    ]);
    const targetAfterTx = await rawDb
      .prepare(`SELECT wallet_balance_usdt FROM users WHERE id = 'usr_sec9_target'`)
      .first<{ wallet_balance_usdt: number }>();
    expect(Number(targetAfterTx?.wallet_balance_usdt)).toBeCloseTo(50, 2);

    // CSV formula injection escaping in adm:rep:month:csv
    await seedUser(rawDb, 'usr_sec9_csv', { role: 'user', telegramId: '55110044' });
    await rawDb.prepare(`UPDATE users SET username = '=cmd|''/C calc''!A0' WHERE id = 'usr_sec9_csv'`).run();
    await rawDb
      .prepare(
        `INSERT INTO user_subscriptions (id, user_id, plan_code, status, payment_method, amount_usd)
         VALUES ('sub_sec9_csv1', 'usr_sec9_csv', 'pro_monthly', 'ACTIVE', 'USDT_TRC20', 25)`
      )
      .run();
    capturedTgCalls.length = 0;
    await handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
      update_id: 1006,
      callback_query: {
        id: 'cq_csv',
        from: { id: 944021185, first_name: 'Owner' },
        message: { message_id: 14, chat: { id: 944021185, type: 'private' } },
        data: 'adm:rep:month:csv',
      },
    });
    const docCall = capturedTgCalls.find((c) => c.method === 'sendDocument');
    expect(docCall?.multipartDoc).toBeTruthy();
    expect(docCall!.multipartDoc!).toContain(`"'=cmd`);
  });

  it('prevents Telegram cross-user signal/copy-trade hijacking, double-spend wallet payment, gift-code race, and unverified LIVE starts', async () => {
    const env = buildMockEnv(rawDb);
    await seedUser(rawDb, 'usr_sec9_a', { role: 'user', telegramId: '66001101', walletUsd: 30 });
    await seedUser(rawDb, 'usr_sec9_b', { role: 'user', telegramId: '66001102', walletUsd: 100 });

    // 1. Cross-user signal hijack blocked on manual_trade / manual_confirm / confirm_trade
    await rawDb
      .prepare(
        `INSERT INTO signals (id, user_id, source, symbol, direction, timeframe, price, stop_loss, leverage, tp1, raw_text, status)
         VALUES ('sig_priv_a', 'usr_sec9_a', 'ai_chart_vision', 'BTCUSDT', 'LONG', '15m', '90000', '88000', 5, '93000', 'BTCUSDT LONG 90000', 'NEW')`
      )
      .run();
    capturedTgCalls.length = 0;
    await handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
      update_id: 2001,
      callback_query: {
        id: 'cq_hijack_sig',
        from: { id: 66001102, first_name: 'B' },
        message: { message_id: 20, chat: { id: 66001102, type: 'private' } },
        data: 'confirm_trade:sig_priv_a',
      },
    });
    const sigAfterHijack = await rawDb.prepare(`SELECT status FROM signals WHERE id = 'sig_priv_a'`).first<{ status: string }>();
    expect(sigAfterHijack?.status).toBe('NEW');
    expect(capturedTgCalls.some((c) => c.method === 'answerCallbackQuery' && c.body.show_alert === true)).toBe(true);

    // 2. Copy-trade publish confirmation blocked for unrelated user
    await rawDb
      .prepare(
        `INSERT INTO copy_traders (id, display_name, handle, specialty, win_rate, roi_30d_pct, user_id, telegram_id, is_active, is_verified)
         VALUES ('ct_sec9_1', 'TraderA', '@tradera', 'Perps', 70, 40, 'usr_sec9_a', '66001101', 1, 1)`
      )
      .run();
    await rawDb
      .prepare(
        `INSERT INTO copy_trader_trades (id, trader_id, symbol, direction, leverage, entry_price, status, publish_status)
         VALUES ('ctt_sec9_1', 'ct_sec9_1', 'ETHUSDT', 'LONG', 5, '3000', 'OPEN', 'PENDING')`
      )
      .run();
    await handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
      update_id: 2002,
      callback_query: {
        id: 'cq_copy_hijack',
        from: { id: 66001102, first_name: 'B' },
        message: { message_id: 21, chat: { id: 66001102, type: 'private' } },
        data: 'copy_pub_yes:ctt_sec9_1',
      },
    });
    const cttStatus = await rawDb.prepare(`SELECT publish_status FROM copy_trader_trades WHERE id = 'ctt_sec9_1'`).first<{ publish_status: string }>();
    expect(cttStatus?.publish_status).toBe('PENDING');

    // 3. sub_pay_wallet concurrent clicks cannot overdraft wallet or double-credit fee_prepaid_credit_usd
    await rawDb
      .prepare(
        `INSERT INTO user_subscriptions (id, user_id, plan_code, status, payment_method, amount_usd)
         VALUES ('sub_pay_race', 'usr_sec9_a', 'pro_monthly', 'PENDING_REVIEW', 'USDT_TRC20', 25)`
      )
      .run();
    await Promise.all([
      handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
        update_id: 2003,
        callback_query: {
          id: 'cq_spw_1',
          from: { id: 66001101, first_name: 'A' },
          message: { message_id: 22, chat: { id: 66001101, type: 'private' } },
          data: 'sub_pay_wallet:sub_pay_race',
        },
      }),
      handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
        update_id: 2004,
        callback_query: {
          id: 'cq_spw_2',
          from: { id: 66001101, first_name: 'A' },
          message: { message_id: 22, chat: { id: 66001101, type: 'private' } },
          data: 'sub_pay_wallet:sub_pay_race',
        },
      }),
    ]);
    const userAAfterPay = await rawDb
      .prepare(`SELECT wallet_balance_usdt, fee_prepaid_credit_usd FROM users WHERE id = 'usr_sec9_a'`)
      .first<{ wallet_balance_usdt: number; fee_prepaid_credit_usd: number }>();
    expect(Number(userAAfterPay?.wallet_balance_usdt)).toBeCloseTo(5, 2);
    expect(Number(userAAfterPay?.fee_prepaid_credit_usd)).toBeCloseTo(25, 2);

    // 4. AWAIT_GIFT_CODE concurrent same-user redemption succeeds ONLY ONCE
    await rawDb
      .prepare(
        `INSERT INTO gift_codes (code, code_type, plan_code, duration_days, credit_usdt, max_uses, uses_count, is_active)
         VALUES ('SEC9RACE10', 'WALLET', 'wallet_charge', 0, 10, 5, 0, 1)`
      )
      .run();
    await rawDb
      .prepare(`UPDATE users SET telegram_state = ? WHERE id = 'usr_sec9_b'`)
      .bind(JSON.stringify({ step: 'AWAIT_GIFT_CODE' }))
      .run();
    await Promise.all([
      handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
        update_id: 2005,
        message: { message_id: 23, from: { id: 66001102, first_name: 'B' }, chat: { id: 66001102, type: 'private' }, text: 'SEC9RACE10' },
      }),
      handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
        update_id: 2006,
        message: { message_id: 24, from: { id: 66001102, first_name: 'B' }, chat: { id: 66001102, type: 'private' }, text: 'SEC9RACE10' },
      }),
    ]);
    const giftRow = await rawDb.prepare(`SELECT uses_count FROM gift_codes WHERE code = 'SEC9RACE10'`).first<{ uses_count: number }>();
    const userBCredit = await rawDb
      .prepare(`SELECT fee_prepaid_credit_usd FROM users WHERE id = 'usr_sec9_b'`)
      .first<{ fee_prepaid_credit_usd: number }>();
    expect(giftRow?.uses_count).toBe(1);
    expect(Number(userBCredit?.fee_prepaid_credit_usd)).toBeCloseTo(10, 2);

    // 5. LIVE verification & onboarding gates enforced on tg_myai_activate, tg_wiz_go:auto, and tg_dex_buy
    await seedUser(rawDb, 'usr_sec9_nolive', {
      role: 'user',
      telegramId: '66001103',
      phoneVerified: 0,
      riskTerms: false,
    });
    await rawDb.prepare(`UPDATE bot_configs SET trading_mode = 'LIVE' WHERE user_id = 'usr_sec9_nolive'`).run();

    for (const cb of ['tg_myai_activate', 'tg_wiz_go:auto', 'tg_dex_buy:solana:Sec9TokenAddr111111111111111111111111111111']) {
      await handleTelegramUpdate(env, env.TELEGRAM_BOT_TOKEN!, {
        update_id: 2007,
        callback_query: {
          id: `cq_nolive_${cb}`,
          from: { id: 66001103, first_name: 'NoLive' },
          message: { message_id: 25, chat: { id: 66001103, type: 'private' } },
          data: cb,
        },
      });
    }
    const cfgNoLive = await rawDb.prepare(`SELECT bot_state FROM bot_configs WHERE user_id = 'usr_sec9_nolive'`).first<{ bot_state: string }>();
    const dexNoLive = await rawDb.prepare(`SELECT COUNT(*) AS cnt FROM dex_trades WHERE user_id = 'usr_sec9_nolive'`).first<{ cnt: number }>();
    expect(cfgNoLive?.bot_state).toBe('STOPPED');
    expect(dexNoLive?.cnt).toBe(0);
  });

  it('enforces owner-only RBAC on infra/treasury/DB routes, returns overview serverFees contract, handles atomic order/fee review, and preserves data integrity on restore/wipe/delete', async () => {
    const env = buildMockEnv(rawDb);
    const ownerJwt = await seedUser(rawDb, 'usr_sec9_adm_own', { role: 'owner', telegramId: '944021186' });
    const subAdminJwt = await seedUser(rawDb, 'usr_sec9_adm_sub', { role: 'admin', telegramId: '77001101' });
    await seedUser(rawDb, 'usr_sec9_usr1', { role: 'user', telegramId: '77001102', walletUsd: 10 });

    // 1. Sub-admin gets 403 on owner-only endpoints
    const ownerOnlyCalls: Array<[string, Record<string, unknown>]> = [
      ['/api/admin/telegram/bot-token', { clearOverride: true }],
      ['/api/admin/treasury/connect-wallet', { evmAddress: '0x1111111111111111111111111111111111111111' }],
      ['/api/admin/treasury/import-mnemonic', { mnemonic: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about' }],
      ['/api/admin/treasury/receivers', { evm: '0x1111111111111111111111111111111111111111' }],
      ['/api/admin/users/usr_sec9_usr1/fee-credit', { amountUsd: 5 }],
      ['/api/admin/users/usr_sec9_usr1/reset-fee-debt', {}],
      ['/api/admin/ai-engines', { provider: 'openai', model: 'gpt-4o-mini', apiKey: 'sk-test' }],
      ['/api/admin/ai-engines/discover-models', { baseUrl: 'https://evil.example/v1', slotOrder: 1 }],
      ['/api/admin/onchain-apis', { provider: 'helius', apiKey: 'hk-test' }],
      ['/api/admin/database/wipe', { mode: 'OPERATIONAL_RESET', confirmPhrase: 'RESET_OPERATIONAL_DATA' }],
    ];
    for (const [ep, payload] of ownerOnlyCalls) {
      const r = await worker.fetch(
        new Request(`https://dollarino.pages.dev${ep}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${subAdminJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        env
      );
      expect(r.status).toBe(403);
    }

    const badBannerRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/banners', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title_fa: 'بنر تست',
          subtitle_fa: 'توضیح تست',
          cta_target: 'javascript:alert(1)',
        }),
      }),
      env
    );
    expect(badBannerRes.status).toBe(400);

    // 2. /api/admin/overview includes both stats.serverFeeAccruedUsd and stats.serverFees.accruedFeeUsd
    await rawDb
      .prepare(
        `INSERT INTO server_fee_ledger (id, user_id, source, symbol, realized_pnl_usd, fee_pct, fee_usd, status)
         VALUES ('fee_ov_sec9', 'usr_sec9_usr1', 'LIVE_TRADE', 'BTCUSDT', 200, 3, 6.0, 'ACCRUED')`
      )
      .run();
    const ovRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/overview', {
        headers: { Authorization: `Bearer ${ownerJwt}` },
      }),
      env
    );
    expect(ovRes.status).toBe(200);
    const ovJson = (await ovRes.json()) as {
      stats: { serverFeeAccruedUsd: number; serverFees: { totalFeeUsd: number; accruedFeeUsd: number } };
    };
    expect(ovJson.stats.serverFeeAccruedUsd).toBeGreaterThanOrEqual(6);
    expect(ovJson.stats.serverFees.accruedFeeUsd).toBe(ovJson.stats.serverFeeAccruedUsd);

    // 3. /api/subscriptions/admin/orders/:id/review atomic concurrent approval
    await rawDb
      .prepare(
        `INSERT INTO user_subscriptions (id, user_id, plan_code, status, payment_method, amount_usd)
         VALUES ('sub_rev_race', 'usr_sec9_usr1', 'pro_monthly', 'PENDING_REVIEW', 'USDT_TRC20', 29)`
      )
      .run();
    const [rev1, rev2] = await Promise.all([
      worker.fetch(
        new Request('https://dollarino.pages.dev/api/subscriptions/admin/orders/sub_rev_race/review', {
          method: 'POST',
          headers: { Authorization: `Bearer ${subAdminJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: 'APPROVE' }),
        }),
        env
      ),
      worker.fetch(
        new Request('https://dollarino.pages.dev/api/subscriptions/admin/orders/sub_rev_race/review', {
          method: 'POST',
          headers: { Authorization: `Bearer ${subAdminJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: 'APPROVE' }),
        }),
        env
      ),
    ]);
    expect([rev1.status, rev2.status].sort()).toEqual([200, 409]);

    // 4. /api/subscriptions/admin/server-fees/:userId/action concurrent APPROVE_SETTLEMENT credits prepay ONCE
    await rawDb
      .prepare(
        `INSERT INTO server_fee_ledger (id, user_id, source, symbol, realized_pnl_usd, fee_pct, fee_usd, status, tx_hash)
         VALUES ('fee_pre_race', 'usr_sec9_usr1', 'PREPAY_CREDIT', 'USDT', 0, 0, 15, 'PENDING_VERIFY', '0xsec9prepayrace')`
      )
      .run();
    await Promise.all([
      worker.fetch(
        new Request('https://dollarino.pages.dev/api/subscriptions/admin/server-fees/usr_sec9_usr1/action', {
          method: 'POST',
          headers: { Authorization: `Bearer ${subAdminJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'APPROVE_SETTLEMENT' }),
        }),
        env
      ),
      worker.fetch(
        new Request('https://dollarino.pages.dev/api/subscriptions/admin/server-fees/usr_sec9_usr1/action', {
          method: 'POST',
          headers: { Authorization: `Bearer ${subAdminJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'APPROVE_SETTLEMENT' }),
        }),
        env
      ),
    ]);
    const usr1AfterSettle = await rawDb
      .prepare(`SELECT fee_prepaid_credit_usd FROM users WHERE id = 'usr_sec9_usr1'`)
      .first<{ fee_prepaid_credit_usd: number }>();
    // $15 prepay pays off $6 accrued debt -> $9 net credit (NOT $24!)
    expect(Number(usr1AfterSettle?.fee_prepaid_credit_usd)).toBeCloseTo(9, 2);

    // 5. /api/admin/copy-traders/:id/trades honors camelCase askConfirm
    await rawDb
      .prepare(
        `INSERT INTO copy_traders (id, display_name, handle, specialty, win_rate, roi_30d_pct, user_id, telegram_id, is_active, is_verified)
         VALUES ('ct_sec9_3', 'Trader3', '@trader3', 'Perps', 72, 42, 'usr_sec9_usr1', '77001102', 1, 1)`
      )
      .run();
    const ctRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/copy-traders/ct_sec9_3/trades', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'SOLUSDT',
          direction: 'LONG',
          leverage: 3,
          entry_price: '150',
          askConfirm: true,
        }),
      }),
      env
    );
    expect(ctRes.status).toBe(201);
    const ctJson = (await ctRes.json()) as { publishStatus: string };
    expect(ctJson.publishStatus).toBe('PENDING_CONFIRM');

    // 6. DELETE /api/admin/users/:id cleans child tables + unlinks copy_traders
    await rawDb
      .prepare(`INSERT INTO user_ai_messages (id, user_id, role, content) VALUES ('uam_sec9_1', 'usr_sec9_usr1', 'user', 'hi')`)
      .run();
    await rawDb
      .prepare(`INSERT INTO account_notes (id, user_id, title, content) VALUES ('note_sec9_1', 'usr_sec9_usr1', 't', 'b')`)
      .run();
    const delRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/users/usr_sec9_usr1', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerJwt}` },
      }),
      env
    );
    expect(delRes.status).toBe(200);
    const leftoverMsg = await rawDb.prepare(`SELECT COUNT(*) AS cnt FROM user_ai_messages WHERE user_id = 'usr_sec9_usr1'`).first<{ cnt: number }>();
    const leftoverNotes = await rawDb.prepare(`SELECT COUNT(*) AS cnt FROM account_notes WHERE user_id = 'usr_sec9_usr1'`).first<{ cnt: number }>();
    const unlinkedCt = await rawDb.prepare(`SELECT user_id FROM copy_traders WHERE id = 'ct_sec9_3'`).first<{ user_id: string | null }>();
    expect(leftoverMsg?.cnt).toBe(0);
    expect(leftoverNotes?.cnt).toBe(0);
    expect(unlinkedCt?.user_id).toBeNull();

    // 7. POST /api/admin/database/restore collects columns across ALL rows, and /database/wipe preserves owner's exchange_connections
    const restoreRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/database/restore', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'MERGE',
          backup: {
            format: 'dollarino-d1-backup-v1',
            tables: {
              account_notes: [
                { id: 'note_rest_1', user_id: 'usr_sec9_adm_own', title: 'first', content: 'c1' },
                { id: 'note_rest_2', user_id: 'usr_sec9_adm_own', title: 'second', content: 'c2' },
                { id: 'note_rest_3', user_id: 'usr_sec9_adm_own', title: 'third', content: 'c3' },
                { id: 'note_rest_4', user_id: 'usr_sec9_adm_own', title: 'fourth', content: 'c4' },
                { id: 'note_rest_5', user_id: 'usr_sec9_adm_own', title: 'fifth', content: 'c5' },
                { id: 'note_rest_6', user_id: 'usr_sec9_adm_own', title: 'sixth', content: 'c6', category: 'NOTE_BEYOND_5' },
              ],
            },
          },
        }),
      }),
      env
    );
    expect(restoreRes.status).toBe(200);
    const note6 = await rawDb.prepare(`SELECT category FROM account_notes WHERE id = 'note_rest_6'`).first<{ category: string | null }>();
    expect(note6?.category).toBe('NOTE_BEYOND_5');

    const wipeRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/database/wipe', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'FULL_FACTORY_WIPE',
          preserveOwnerAndSettings: true,
          confirmPhrase: 'DELETE_ALL_DATA',
        }),
      }),
      env
    );
    expect(wipeRes.status).toBe(200);
    const ownerPaperEx = await rawDb
      .prepare(`SELECT COUNT(*) AS cnt FROM exchange_connections WHERE user_id = 'usr_sec9_adm_own'`)
      .first<{ cnt: number }>();
    expect(ownerPaperEx?.cnt).toBeGreaterThanOrEqual(1);

    // 8. POST /api/auth/telegram/merge-code refuses hijacking an already-linked web account (409)
    const callerJwt = await seedUser(rawDb, 'usr_sec9_merge_src', { role: 'user', telegramId: '88001101' });
    await seedUser(rawDb, 'usr_sec9_merge_dst', { role: 'user', telegramId: '88009999' });
    await rawDb
      .prepare(`UPDATE users SET telegram_link_code = 'LINK-SEC9LOCK', telegram_link_expires_at = datetime('now', '+15 minutes') WHERE id = 'usr_sec9_merge_dst'`)
      .run();
    const mergeRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/telegram/merge-code', {
        method: 'POST',
        headers: { Authorization: `Bearer ${callerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'LINK-SEC9LOCK' }),
      }),
      env
    );
    expect(mergeRes.status).toBe(409);
  });
});
