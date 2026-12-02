import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import { signJwt } from '../crypto.js';
import { executeSignalForUser } from '../engine/executor.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { recordProfitShareServerFee } from '../services/server-fee.js';
import { invalidateSettingsCache } from '../services/settings-cache.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let db: D1Database;
const realFetch = globalThis.fetch;

function makeEnv(overrides?: Partial<Env>): Env {
  return {
    DB: db,
    TRADING_BOT_DO: {
      idFromName: (n: string) => n as unknown as DurableObjectId,
      get: () =>
        ({
          fetch: async () => new Response('{"ok":true}'),
        }) as unknown as DurableObjectStub,
    } as unknown as DurableObjectNamespace,
    SESSION_JWT_SECRET: 'test-jwt-secret-key-dollarino-v1195',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ALLOW_LIVE_TRADING: 'true',
    PUBLIC_WEB_URL: 'https://dollarino.pages.dev',
    ...overrides,
  };
}


function signEip191(message: string, privBytes: Uint8Array): { address: string; signature: string } {
  const pubUncompressed = secp256k1.getPublicKey(privBytes, false);
  const address = '0x' + Buffer.from(keccak_256(pubUncompressed.slice(1)).slice(-20)).toString('hex');
  const msgBytes = Buffer.from(message, 'utf8');
  const prefix = Buffer.from(`\x19Ethereum Signed Message:\n${msgBytes.length}`, 'utf8');
  const digest = keccak_256(Buffer.concat([prefix, msgBytes]));
  const rec = secp256k1.sign(digest, privBytes, { prehash: false, lowS: true, format: 'recovered' });
  const ethSig = new Uint8Array(65);
  ethSig.set(rec.slice(1, 65), 0);
  ethSig[64] = 27 + rec[0]!;
  return { address, signature: '0x' + Buffer.from(ethSig).toString('hex') };
}

describe('Dollarino V11.9.5 LIVE Verification, Anti-Sybil, Email OTP & Password Reset', () => {
  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'test-db-v1195' },
    });
    db = await mf.getD1Database('DB');

    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const migDir = path.resolve(__dirname, '../../../../migrations');
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const raw = fs.readFileSync(path.join(migDir, file), 'utf8');
      for (const stmt of splitSqlStatements(raw)) {
        try {
          await db.prepare(stmt).run();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.includes('duplicate column name') && !msg.includes('already exists')) {
            throw new Error(`Migration ${file} failed: ${msg}\nSQL: ${stmt.slice(0, 180)}`);
          }
        }
      }
    }

    // Ensure public signup & password login are open for end-to-end user signup tests
    await db
      .prepare(
        `INSERT INTO system_settings (key, value) VALUES
           ('auth_public_signup_enabled', 'true'),
           ('auth_password_login_enabled', 'true'),
           ('auth_wallet_enabled', 'true'),
           ('require_live_account_verification', 'true')
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run();
    invalidateSettingsCache();
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await mf.dispose();
  });

  it('1. Blocks disposable emails, creates unverified user in free Demo mode, and locks ALL LIVE trading routes until verified', async () => {
    const env = makeEnv();

    // Seed an admin so auto-referral works seamlessly
    await db
      .prepare(
        `INSERT OR IGNORE INTO users (id, email, username, password_hash, role, referral_code, email_verified, totp_enabled)
         VALUES ('usr_v1195_admin', 'owner@dollarino.app', 'admin', 'x', 'owner', 'ADM95', 1, 1)`
      )
      .run();
    await ensureUserDefaults(db, 'usr_v1195_admin');

    // Disposable email must be rejected
    const badSignup = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'spammer01',
          email: 'throwaway@mailinator.com',
          password: 'Password123!',
        }),
      }),
      env
    );
    expect(badSignup.status).toBe(400);
    const badJson = (await badSignup.json()) as { code?: string };
    expect(badJson.code).toBe('DISPOSABLE_EMAIL_BLOCKED');

    // Real email signup succeeds -> unverified in PAPER Demo mode
    const goodSignup = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'realtrader95',
          email: 'realtrader95@gmail.com',
          password: 'Password123!',
        }),
      }),
      env
    );
    expect(goodSignup.status).toBe(201);
    const signupJson = (await goodSignup.json()) as {
      token: string;
      user: { id: string; email_verified: number; referred_by: string | null };
    };
    expect(signupJson.token).toBeTruthy();
    expect(signupJson.user.email_verified).toBe(0);
    expect(signupJson.user.referred_by).toBe('ADM95');

    const userId = signupJson.user.id;
    const token = signupJson.token;

    // Accept risk terms & connect unverified wallet + fund balance so ONLY LIVE verification blocks LIVE
    await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/onboarding/accept-terms', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradingMode: 'PAPER', riskAccepted: true }),
      }),
      env
    );
    await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trustwallet/connect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ evmAddress: '0x3333333333333333333333333333333333333333' }),
      }),
      env
    );
    await db
      .prepare('UPDATE users SET wallet_balance_usdt = 150 WHERE id = ?')
      .bind(userId)
      .run();

    // Free $10,000 Demo Simulator remains completely UNLOCKED (including inline onboarding acceptRiskTerms)
    const paperStart = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/bot/start', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ activeEngines: ['CENTRAL_AI'], tradingMode: 'PAPER', acceptRiskTerms: true }),
      }),
      env
    );
    expect(paperStart.status).toBe(200);
    await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/bot/stop', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env
    );

    // Attempting to enter LIVE via execution-mode switches UI preview with liveReady: false & warningCode: LIVE_VERIFICATION_REQUIRED (bot remains STOPPED)
    const switchLive = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trustwallet/execution-mode', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradingMode: 'LIVE', executionMode: 'AUTO' }),
      }),
      env
    );
    expect(switchLive.status).toBe(200);
    const switchJson = (await switchLive.json()) as {
      tradingMode: string;
      liveReady?: boolean;
      accountVerified?: boolean;
      warningCode?: string;
    };
    expect(switchJson.tradingMode).toBe('LIVE');
    expect(switchJson.liveReady).toBe(false);
    expect(switchJson.accountVerified).toBe(false);
    expect(switchJson.warningCode).toBe('LIVE_VERIFICATION_REQUIRED');

    // Force trading_mode = 'LIVE' directly in DB to verify ALL secondary LIVE endpoints enforce 403 LIVE_VERIFICATION_REQUIRED
    await db.prepare("UPDATE bot_configs SET trading_mode = 'LIVE', trading_mode_selected = 1 WHERE user_id = ?").bind(userId).run();

    const botStartLive = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/bot/start', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ activeEngines: ['CENTRAL_AI'] }),
      }),
      env
    );
    expect(botStartLive.status).toBe(403);
    expect(((await botStartLive.json()) as { code: string }).code).toBe('LIVE_VERIFICATION_REQUIRED');

    const manualLive = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/orders/manual', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'LIMIT',
          limitPrice: '60000',
          leverage: 2,
          stopLoss: '58000',
          tp1: '63000',
        }),
      }),
      env
    );
    expect(manualLive.status).toBe(403);
    expect(((await manualLive.json()) as { code: string }).code).toBe('LIVE_VERIFICATION_REQUIRED');

    const dexBuy = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/dex/direct-buy', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId: 'bsc',
          tokenAddress: '0x4444444444444444444444444444444444444444',
          tokenSymbol: 'PEPE',
          amountUsd: 20,
          entryPriceUsd: 0.001,
        }),
      }),
      env
    );
    expect(dexBuy.status).toBe(403);
    expect(((await dexBuy.json()) as { code: string }).code).toBe('LIVE_VERIFICATION_REQUIRED');

    const perpOrder = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/dex/perp-order', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          venue: 'hyperliquid',
          symbol: 'BTC',
          side: 'LONG',
          marginUsd: 25,
          leverage: 3,
        }),
      }),
      env
    );
    expect(perpOrder.status).toBe(403);
    expect(((await perpOrder.json()) as { code: string }).code).toBe('LIVE_VERIFICATION_REQUIRED');

    // Executor engine must also refuse LIVE execution for unverified account
    const execRes = await executeSignalForUser(env, userId, {
      symbol: 'BTCUSDT',
      direction: 'LONG',
      timeframe: '15m',
      price: '90000',
      stopLoss: '88000',
      tp1: '92000',
      tp2: '94000',
      tp3: '96000',
      leverage: 2,
      reason: 'test',
    });
    expect(execRes.ok).toBe(false);
    expect(execRes.error).toContain('LIVE_VERIFICATION_REQUIRED');

    // Closing an existing open LIVE trade must STILL work so funds are never stranded
    await db
      .prepare(
        `INSERT INTO trades (id, user_id, mode, exchange_provider, symbol, strategy_key, direction, status, entry_price, initial_quantity, remaining_quantity, leverage, margin_used, current_stop_loss, initial_stop_loss, tp1, client_id)
         VALUES ('trd_v1195_open_live', ?, 'LIVE', 'paper', 'ETHUSDT', 'dollarino_v01', 'LONG', 'OPEN', '3000', '0.1', '0.1', 1, '300', '2900', '2900', '3200', 'cli_v1195_open_live')`
      )
      .bind(userId)
      .run();
    const closeExisting = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/positions/trd_v1195_open_live/close', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ closePrice: 3100 }),
      }),
      env
    );
    expect(closeExisting.status).toBe(200);
  });

  it('2. Verifies 6-digit Email OTP via Resend mock, unlocks LIVE trading, and supports Email OTP Password Reset', async () => {
    let capturedOtpEmailHtml = '';
    let capturedResetEmailHtml = '';
    let emailStage: 'verify' | 'reset' = 'verify';

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://api.resend.com/emails') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { html?: string; text?: string };
        if (emailStage === 'verify') capturedOtpEmailHtml = String(parsed.text || '');
        else capturedResetEmailHtml = String(parsed.text || '');
        return new Response(JSON.stringify({ id: 're_mock_msg_1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const env = makeEnv({ RESEND_API_KEY: 're_test_mock_key', EMAIL_FROM_ADDRESS: 'Dollarino <noreply@dollarino.app>' });

    const loginRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'realtrader95@gmail.com', password: 'Password123!' }),
      }),
      env
    );
    expect(loginRes.status).toBe(200);
    const { token } = (await loginRes.json()) as { token: string };

    // Request 6-digit email verification OTP
    emailStage = 'verify';
    const otpReq = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/email/send-code', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env
    );
    expect(otpReq.status).toBe(200);
    const otpMatch = capturedOtpEmailHtml.match(/\b(\d{6})\b/);
    expect(otpMatch).toBeTruthy();
    const otpCode = otpMatch![1];

    // Wrong OTP fails with 401
    const badConfirm = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/email/verify-code', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: '000000' }),
      }),
      env
    );
    expect(badConfirm.status).toBe(401);

    // Valid OTP succeeds and unlocks LIVE
    const okConfirm = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/email/verify-code', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: otpCode }),
      }),
      env
    );
    expect(okConfirm.status).toBe(200);
    const okConfirmJson = (await okConfirm.json()) as {
      ok: boolean;
      verification: { verified: boolean; satisfiedMethods: string[] };
    };
    expect(okConfirmJson.ok).toBe(true);
    expect(okConfirmJson.verification.verified).toBe(true);
    expect(okConfirmJson.verification.satisfiedMethods).toContain('email');

    // Now switching to LIVE + starting LIVE bot succeeds!
    const switchOk = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trustwallet/execution-mode', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradingMode: 'LIVE', executionMode: 'AUTO' }),
      }),
      env
    );
    expect(switchOk.status).toBe(200);
    const switchOkJson = (await switchOk.json()) as { tradingMode: string; warningCode?: string };
    expect(switchOkJson.tradingMode).toBe('LIVE');
    expect(switchOkJson.warningCode).toBeUndefined();

    // Changing email resets email_verified to 0 and blocks disposable updates
    const disposableProfile = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/profile', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'bot@yopmail.com' }),
      }),
      env
    );
    expect(disposableProfile.status).toBe(400);

    const newEmailProfile = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/profile', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'realtrader95.alt@gmail.com' }),
      }),
      env
    );
    expect(newEmailProfile.status).toBe(200);
    const profileJson = (await newEmailProfile.json()) as { user: { email_verified: number } };
    expect(profileJson.user.email_verified).toBe(0);

    // Password reset via Email OTP
    emailStage = 'reset';
    const resetReq = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'realtrader95.alt@gmail.com' }),
      }),
      env
    );
    expect(resetReq.status).toBe(200);
    const resetCodeMatch = capturedResetEmailHtml.match(/\b(\d{6})\b/);
    expect(resetCodeMatch).toBeTruthy();

    const resetConfirm = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'realtrader95.alt@gmail.com',
          code: resetCodeMatch![1],
          newPassword: 'NewStrongPassword99!',
        }),
      }),
      env
    );
    expect(resetConfirm.status).toBe(200);

    // Old password rejected, new password succeeds
    const oldLogin = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'realtrader95.alt@gmail.com', password: 'Password123!' }),
      }),
      env
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'realtrader95.alt@gmail.com', password: 'NewStrongPassword99!' }),
      }),
      env
    );
    expect(newLogin.status).toBe(200);
  });

  it('3. Prevents unverified wallet hijacking, enforces Telegram phone-KYC + anti-Sybil free-trade check, and masks Admin email secrets', async () => {
    const env = makeEnv();
    const realPriv = new Uint8Array(32).fill(0x5a);
    const { address: realAddress } = signEip191('init', realPriv);

    // Attacker creates email account and inserts victim's address WITHOUT signature (trust_wallet_verified = 0)
    const attackerSignup = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'attacker95',
          email: 'attacker95@gmail.com',
          password: 'Password123!',
        }),
      }),
      env
    );
    const attacker = (await attackerSignup.json()) as { token: string; user: { id: string } };
    await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trustwallet/connect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${attacker.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ evmAddress: realAddress }),
      }),
      env
    );

    // Victim logs in via real EIP-191 signature -> MUST NOT log into attacker's account!
    const nonceRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/wallet/nonce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: realAddress }),
      }),
      env
    );
    expect(nonceRes.status).toBe(200);
    const { nonce, message } = (await nonceRes.json()) as { nonce: string; message: string };
    const { signature: sig } = signEip191(message, realPriv);

    const victimVerify = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/wallet/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: realAddress, signature: sig, nonce }),
      }),
      env
    );
    expect(victimVerify.status).toBe(200);
    const victim = (await victimVerify.json()) as { user: { id: string; trust_wallet_verified: number } };
    expect(victim.user.id).not.toBe(attacker.user.id);
    expect(victim.user.trust_wallet_verified).toBe(1);

    // Attacker's unverified shadow wallet address was cleared
    const attackerRow = await db
      .prepare('SELECT trust_wallet_address, trust_wallet_verified FROM users WHERE id = ?')
      .bind(attacker.user.id)
      .first<{ trust_wallet_address: string | null; trust_wallet_verified: number }>();
    expect(attackerRow?.trust_wallet_address).toBeNull();
    expect(attackerRow?.trust_wallet_verified).toBe(0);

    // Anti-Sybil: Victim records 1 free LIVE trade, then tries linking second account with same phone -> second account gets 0 free trades
    await db
      .prepare("UPDATE users SET phone_number = '+989128887766', phone_verified = 1 WHERE id = ?")
      .bind(victim.user.id)
      .run();
    await recordProfitShareServerFee(db, {
      userId: victim.user.id,
      tradeId: 'trd_sybil_first',
      mode: 'LIVE',
      source: 'PERP_LIVE',
      symbol: 'BTCUSDT',
      realizedPnlUsd: 25,
    });

    await db
      .prepare(
        `INSERT INTO users (id, email, username, password_hash, role, phone_number, phone_verified, email_verified)
         VALUES ('usr_sybil_clone', 'clone@gmail.com', 'sybil_clone', 'x', 'user', '+989128887766', 1, 1)`
      )
      .run();
    const cloneFee = await recordProfitShareServerFee(db, {
      userId: 'usr_sybil_clone',
      tradeId: 'trd_sybil_clone',
      mode: 'LIVE',
      source: 'PERP_LIVE',
      symbol: 'ETHUSDT',
      realizedPnlUsd: 100,
    });
    expect(cloneFee.freeTrialUsed).toBeFalsy();
    expect(cloneFee.feeUsd).toBeCloseTo(3.0, 2);

    // Admin settings save masks resend_api_key and allows emailVerified KYC override
    const adminToken = await signJwt(
      { sub: 'usr_v1195_admin', email: 'owner@dollarino.app', role: 'owner' },
      env.SESSION_JWT_SECRET
    );
    const saveSettings = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/settings', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email_provider: 'resend',
          resend_api_key: 're_live_secret_987654',
          require_live_account_verification: 'true',
        }),
      }),
      env
    );
    expect(saveSettings.status).toBe(200);

    const overviewRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/admin/overview', {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    const overview = (await overviewRes.json()) as { settings: Record<string, string> };
    expect(overview.settings.email_provider).toBe('resend');
    expect(overview.settings.resend_api_key).toBe('********');

    const kycApprove = await worker.fetch(
      new Request(`https://dollarino.pages.dev/api/admin/users/${attacker.user.id}/kyc`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailVerified: true }),
      }),
      env
    );
    expect(kycApprove.status).toBe(200);
    const updatedAttacker = await db
      .prepare('SELECT email_verified FROM users WHERE id = ?')
      .bind(attacker.user.id)
      .first<{ email_verified: number }>();
    expect(updatedAttacker?.email_verified).toBe(1);

    // Telegram /start VERIFY_PHONE asks user to share their own contact cleanly
    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.telegram.org/bot')) {
        const m = url.split('/').pop() || '';
        tgCalls.push({ method: m, body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown> });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const tgEnv = makeEnv({ TELEGRAM_BOT_TOKEN: '123456:TEST_BOT_TOKEN_V1195' });
    const pendingTasks: Promise<unknown>[] = [];
    const execCtx = {
      waitUntil: (p: Promise<unknown>) => {
        pendingTasks.push(p.catch(() => {}));
      },
      passThroughOnException: () => {},
    } as unknown as ExecutionContext;
    const whRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/telegram/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          update_id: 991001,
          message: {
            message_id: 10,
            chat: { id: 88112233, type: 'private' },
            from: { id: 88112233, is_bot: false, first_name: 'Trader', username: 'trader_tg95' },
            text: '/start VERIFY_PHONE',
          },
        }),
      }),
      tgEnv,
      execCtx
    );
    await Promise.all(pendingTasks);
    expect(whRes.status).toBe(200);
    const contactPrompt = tgCalls.find((c) => JSON.stringify(c.body).includes('request_contact'));
    expect(contactPrompt).toBeTruthy();
  });

  it('4. Non-admin real user end-to-end: signup -> login -> link code -> non-admin Telegram Bot menu, phone KYC & strict admin denial', async () => {
    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.telegram.org/bot')) {
        const m = url.split('/').pop() || '';
        tgCalls.push({ method: m, body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown> });
        return new Response(JSON.stringify({ ok: true, result: { message_id: tgCalls.length } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    await db
      .prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('bot_username', 'Dollarino_bot')`)
      .run();
    await db
      .prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('require_telegram_phone_kyc', 'true')`)
      .run();
    await db
      .prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('auth_telegram_enabled', 'true')`)
      .run();
    invalidateSettingsCache(db);

    const tgEnv = makeEnv({
      TELEGRAM_BOT_TOKEN: '123456:TEST_BOT_TOKEN_NONADMIN',
      OWNER_TELEGRAM_ID: '944021185',
    });

    // 1. Register real non-admin user via email + password
    const regRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'qa_nonadmin_95',
          email: 'qa.nonadmin.95@gmail.com',
          password: 'NonAdminPass#2026!',
        }),
      }),
      tgEnv
    );
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as { token: string; user: { id: string; role: string } };
    expect(regJson.user.role).toBe('user');

    // 2. Verify full Login flow with email + password
    const loginRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'qa.nonadmin.95@gmail.com',
          password: 'NonAdminPass#2026!',
        }),
      }),
      tgEnv
    );
    expect(loginRes.status).toBe(200);
    const { token } = (await loginRes.json()) as { token: string };

    // 3. Request Telegram link code (verify both deepLink & deepLinkUrl are returned)
    const linkReq = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/telegram-link-code', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      tgEnv
    );
    expect(linkReq.status).toBe(200);
    const linkJson = (await linkReq.json()) as {
      code: string;
      deepLinkUrl: string;
      deepLink: string | null;
      botUsername: string;
    };
    expect(linkJson.code.startsWith('LINK-')).toBe(true);
    expect(linkJson.botUsername).toBe('Dollarino_bot');
    expect(linkJson.deepLink).toBe(`https://t.me/Dollarino_bot?start=${linkJson.code}`);
    expect(linkJson.deepLinkUrl).toBe(linkJson.deepLink);

    const nonAdminTgId = 778899123;
    const sendTgUpdate = async (update: Record<string, unknown>) => {
      const pending: Promise<unknown>[] = [];
      const ctx = {
        waitUntil: (p: Promise<unknown>) => {
          pending.push(p.catch(() => {}));
        },
        passThroughOnException: () => {},
      } as unknown as ExecutionContext;
      const res = await worker.fetch(
        new Request('https://dollarino.pages.dev/api/telegram/webhook', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update),
        }),
        tgEnv,
        ctx
      );
      await Promise.all(pending);
      expect(res.status).toBe(200);
    };

    // 4. Before KYC, non-admin trying LIVE callback in Telegram is blocked!
    await sendTgUpdate({
      update_id: 992001,
      message: {
        message_id: 101,
        chat: { id: nonAdminTgId, type: 'private' },
        from: { id: nonAdminTgId, is_bot: false, first_name: 'QAUser', username: 'qa_tg_user' },
        text: `/start ${linkJson.code}`,
      },
    });
    expect(tgCalls.some((c) => JSON.stringify(c.body).includes('request_contact'))).toBe(true);

    // 5. Reject third-party spoofed contact
    tgCalls.length = 0;
    await sendTgUpdate({
      update_id: 992002,
      message: {
        message_id: 102,
        chat: { id: nonAdminTgId, type: 'private' },
        from: { id: nonAdminTgId, is_bot: false, first_name: 'QAUser', username: 'qa_tg_user' },
        contact: { phone_number: '+989120000000', first_name: 'Spoof', user_id: 999888777 },
      },
    });
    expect(tgCalls.some((c) => String(c.body.text || '').includes('فقط شماره تماس'))).toBe(true);

    // 6. Share own Telegram contact -> links & verifies account, returns non-admin main menu (NO admin button!)
    tgCalls.length = 0;
    await sendTgUpdate({
      update_id: 992003,
      message: {
        message_id: 103,
        chat: { id: nonAdminTgId, type: 'private' },
        from: { id: nonAdminTgId, is_bot: false, first_name: 'QAUser', username: 'qa_tg_user' },
        contact: { phone_number: '+989121234567', first_name: 'QAUser', user_id: nonAdminTgId },
      },
    });
    const allReplyKeyboards = tgCalls
      .map((c) => JSON.stringify(c.body.reply_markup || {}))
      .join('\n');
    expect(allReplyKeyboards).toContain('🏠 پنل ساده من');
    expect(allReplyKeyboards).toContain('📊 معاملات و تراز ۵ بخش');
    expect(allReplyKeyboards).not.toContain('پنل مدیریت');

    // Confirm LIVE verification status unlocked on Web API via Telegram phone KYC
    const verStatusRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/verification-status', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      tgEnv
    );
    expect(verStatusRes.status).toBe(200);
    const verStatusJson = (await verStatusRes.json()) as {
      verification: { verified: boolean; telegramLinked: boolean; telegramPhoneVerified: boolean };
    };
    expect(verStatusJson.verification.verified).toBe(true);
    expect(verStatusJson.verification.telegramLinked).toBe(true);
    expect(verStatusJson.verification.telegramPhoneVerified).toBe(true);

    // 7. Non-admin commands work (/balance, /positions, /settings, /weblogin)
    tgCalls.length = 0;
    for (const [idx, cmd] of ['/balance', '/positions', '/settings', '/weblogin'].entries()) {
      await sendTgUpdate({
        update_id: 992010 + idx,
        message: {
          message_id: 110 + idx,
          chat: { id: nonAdminTgId, type: 'private' },
          from: { id: nonAdminTgId, is_bot: false, first_name: 'QAUser', username: 'qa_tg_user' },
          text: cmd,
        },
      });
    }
    const joinedReplies = tgCalls.map((c) => JSON.stringify(c.body)).join('\n');
    expect(joinedReplies).toContain('موجودی');
    expect(joinedReplies).toContain('tg_login=');

    // 8. Non-admin CANNOT access /admin command or adm:* callbacks
    tgCalls.length = 0;
    await sendTgUpdate({
      update_id: 992020,
      message: {
        message_id: 120,
        chat: { id: nonAdminTgId, type: 'private' },
        from: { id: nonAdminTgId, is_bot: false, first_name: 'QAUser', username: 'qa_tg_user' },
        text: '/admin',
      },
    });
    expect(tgCalls.some((c) => JSON.stringify(c.body).includes('adm:users'))).toBe(false);

    tgCalls.length = 0;
    await sendTgUpdate({
      update_id: 992021,
      callback_query: {
        id: 'cq_nonadmin_adm_1',
        from: { id: nonAdminTgId, first_name: 'QAUser', username: 'qa_tg_user' },
        message: { chat: { id: nonAdminTgId, type: 'private' }, message_id: 121 },
        data: 'adm:home',
      },
    });
    const deniedCb = tgCalls.find((c) => c.method === 'answerCallbackQuery');
    expect(deniedCb).toBeTruthy();
    expect(String(deniedCb?.body.text || '')).toContain('دسترسی مدیریتی ندارید');
  });
});
