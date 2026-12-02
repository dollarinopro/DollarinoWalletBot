import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateTotpCodeAt } from '../crypto.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { invalidateSettingsCache } from '../services/settings-cache.js';
import { splitSqlStatements } from './helpers/split-sql.js';

let mf: MiniflareInstance;
let db: D1Database;

function makeCleanEnv(): Env {
  return {
    DB: db,
    TRADING_BOT_DO: {
      idFromName: (n: string) => n as unknown as DurableObjectId,
      get: () =>
        ({
          fetch: async () => new Response('{"ok":true}'),
        }) as unknown as DurableObjectStub,
    } as unknown as DurableObjectNamespace,
    SESSION_JWT_SECRET: 'clean-bootstrap-test-jwt-secret-key-99',
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_BOOTSTRAP_SECRET: 'clean-bootstrap-dedicated-secret-2026',
    ALLOW_LIVE_TRADING: 'true',
    PUBLIC_WEB_URL: 'https://dollarino.test',
  };
}


describe('Clean-Slate Bootstrap (Zero Default Creds, One-Time Setup Token), Auth Toggles & JWT/Password Hardening', () => {
  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'dollarino-clean-bootstrap-db' },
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
  });

  afterAll(async () => {
    await mf?.dispose();
  });

  it('1. Ships clean-slate secrets/handles while keeping standard public auth toggles enabled & Wallet EIP-191 working', async () => {
    const env = makeCleanEnv();

    const provRes = await worker.fetch(new Request('https://dollarino.test/api/auth/providers'), env);
    expect(provRes.status).toBe(200);
    const prov = (await provRes.json()) as Record<string, unknown>;
    expect(prov.passwordLoginEnabled).toBe(true);
    expect(prov.publicSignupEnabled).toBe(true);
    expect(prov.walletAuthEnabled).toBe(true);
    expect(prov.telegramAuthEnabled).toBe(true);
    expect(prov.telegramBotConfigured).toBe(false);
    expect(prov.telegramBotUsername).toBe('');
    expect(prov.botUsername).toBe('');
    expect(prov.telegramBotUrl).toBe('');
    expect(prov.officialChannel).toBe('');
    expect(prov.telegramSupport).toBe('');
    expect(prov.requireTelegramPhoneKyc).toBe(false);
    expect(prov.googleAuthEnabled).toBe(true);
    expect(prov.googleEnabled).toBe(false);
    expect(prov.googleConfigured).toBe(false);
    expect(prov.googleClientId).toBeNull();
    expect(prov.defaultAdminReferralCode).toBeNull();

    // Real EIP-191 Wallet Nonce + Personal Sign verification with @noble/curves
    const priv = new Uint8Array(32).fill(9);
    const pubUncompressed = secp256k1.getPublicKey(priv, false).slice(1);
    const walletAddr =
      '0x' +
      Array.from(keccak_256(pubUncompressed).slice(-20))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

    const wNonceRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/wallet/nonce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: walletAddr }),
      }),
      env
    );
    expect(wNonceRes.status).toBe(200);
    const wNonce = (await wNonceRes.json()) as { nonce: string; message: string };
    const msgBytes = new TextEncoder().encode(wNonce.message);
    const prefix = new TextEncoder().encode(`\x19Ethereum Signed Message:\n${msgBytes.length}`);
    const prefixed = new Uint8Array(prefix.length + msgBytes.length);
    prefixed.set(prefix, 0);
    prefixed.set(msgBytes, prefix.length);
    const digest = keccak_256(prefixed);
    const recSig = secp256k1.sign(digest, priv, { prehash: false, format: 'recovered' });
    const sigOut = new Uint8Array(65);
    sigOut.set(recSig.slice(1, 65), 0);
    sigOut[64] = recSig[0]! + 27;
    const sigHex = '0x' + Array.from(sigOut).map((b) => b.toString(16).padStart(2, '0')).join('');

    const wVerifyRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/wallet/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: walletAddr, nonce: wNonce.nonce, signature: sigHex }),
      }),
      env
    );
    expect(wVerifyRes.status).toBe(200);
    const wVerify = (await wVerifyRes.json()) as { token: string; user: { role: string } };
    expect(wVerify.token).toBeTruthy();
    expect(wVerify.user.role).toBe('user');

    // Warm /api/auth/me cache then complete-profile -> cache invalidated immediately!
    const meBefore = (await (
      await worker.fetch(
        new Request('https://dollarino.test/api/auth/me', {
          headers: { Authorization: `Bearer ${wVerify.token}` },
        }),
        env
      )
    ).json()) as { user: { profile_completed?: number } };
    expect(meBefore.user.profile_completed).toBe(0);

    const cpRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/complete-profile', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${wVerify.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          displayName: 'Wallet Trader',
          username: 'wallet_trader_01',
          email: 'wallet01@dollarino.test',
          password: 'Password123!',
        }),
      }),
      env
    );
    expect(cpRes.status).toBe(200);

    const meAfter = (await (
      await worker.fetch(
        new Request('https://dollarino.test/api/auth/me', {
          headers: { Authorization: `Bearer ${wVerify.token}` },
        }),
        env
      )
    ).json()) as { user: { profile_completed?: number; username?: string } };
    expect(meAfter.user.profile_completed).toBe(1);
    expect(meAfter.user.username).toBe('wallet_trader_01');

    const creatorRes = await worker.fetch(new Request('https://dollarino.test/api/public/creator'), env);
    expect(creatorRes.status).toBe(200);
    const creator = (await creatorRes.json()) as {
      founderProfile: { channel: string; channelUrl: string; verificationId: string };
      communityGroupInvite: string;
    };
    expect(creator.founderProfile.channel).toBe('');
    expect(creator.founderProfile.channelUrl).toBe('');
    expect(creator.founderProfile.verificationId).toBe('');
    expect(creator.communityGroupInvite).toBe('');

    const aiRes = await worker.fetch(new Request('https://dollarino.test/api/public/ai-models'), env);
    expect(aiRes.status).toBe(200);
    const ai = (await aiRes.json()) as { models: Array<{ id: string }> };
    expect(Array.isArray(ai.models)).toBe(true);
    expect(ai.models.map((m) => m.id)).toEqual(['dollarino-live-ai']);
  });

  it('2. Blocks public auth routes when explicitly disabled via settings', async () => {
    const env = makeCleanEnv();
    for (const k of [
      'auth_public_signup_enabled',
      'auth_wallet_enabled',
      'auth_telegram_enabled',
      'auth_google_enabled',
      'allow_direct_email_signup',
    ]) {
      await db.prepare(`UPDATE system_settings SET value = 'false' WHERE key = ?`).bind(k).run();
    }
    invalidateSettingsCache(db);

    const regRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'attacker@test.io', username: 'attacker', password: 'Password123!' }),
      }),
      env
    );
    expect(regRes.status).toBe(403);
    expect(((await regRes.json()) as { code: string }).code).toBe('PUBLIC_SIGNUP_DISABLED');

    const wNonceRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/wallet/nonce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: '0x1111111111111111111111111111111111111111' }),
      }),
      env
    );
    expect(wNonceRes.status).toBe(403);
    expect(((await wNonceRes.json()) as { code: string }).code).toBe('WALLET_AUTH_DISABLED');

    const tgMagicRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/telegram-magic-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'tglm_fake' }),
      }),
      env
    );
    expect(tgMagicRes.status).toBe(403);
    expect(((await tgMagicRes.json()) as { code: string }).code).toBe('TELEGRAM_AUTH_DISABLED');

    const googleRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: 'fake' }),
      }),
      env
    );
    expect(googleRes.status).toBe(403);
    expect(((await googleRes.json()) as { code: string }).code).toBe('GOOGLE_AUTH_DISABLED');

    // Re-enable defaults for step 3
    for (const k of [
      'auth_public_signup_enabled',
      'auth_wallet_enabled',
      'auth_telegram_enabled',
      'auth_google_enabled',
      'allow_direct_email_signup',
    ]) {
      await db.prepare(`UPDATE system_settings SET value = 'true' WHERE key = ?`).bind(k).run();
    }
    invalidateSettingsCache(db);
  });

  it('3. Ships zero default admin credentials (D01), supports atomic one-time bootstrap token + TOTP + password/JWT security (D03, D11)', async () => {
    const env = makeCleanEnv();

    // D01: Default admin/admin or admin123 MUST NOT exist on clean install
    const legacyAdminLogin = await worker.fetch(
      new Request('https://dollarino.test/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'admin', password: 'admin' }),
      }),
      env
    );
    expect(legacyAdminLogin.status).toBe(401);

    const statusBefore = (await (await worker.fetch(new Request('https://dollarino.test/api/auth/bootstrap-status'), env)).json()) as {
      ownerConfigured: boolean;
      needsBootstrap: boolean;
    };
    expect(statusBefore.ownerConfigured).toBe(false);
    expect(statusBefore.needsBootstrap).toBe(true);

    // Unauthenticated / invalid secret bootstrap MUST fail 403
    const unauthBootstrap = await worker.fetch(
      new Request('https://dollarino.test/api/auth/bootstrap-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@dollarino.test',
          username: 'founder_master',
          password: 'StrongOwnerPassword#2026',
          setupToken: 'dlr_boot_invalid_token',
        }),
      }),
      env
    );
    expect(unauthBootstrap.status).toBe(403);

    // JWT / Encryption secrets MUST NOT authorize bootstrap-token/issue (D01 / D14)
    const jwtSecretIssue = await worker.fetch(
      new Request('https://dollarino.test/api/auth/bootstrap-token/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bootstrapSecret: env.SESSION_JWT_SECRET }),
      }),
      env
    );
    expect(jwtSecretIssue.status).toBe(403);

    // Issue single-use cryptographic bootstrap setup token via dedicated ADMIN_BOOTSTRAP_SECRET
    const issueRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/bootstrap-token/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bootstrapSecret: env.ADMIN_BOOTSTRAP_SECRET }),
      }),
      env
    );
    expect(issueRes.status).toBe(201);
    const issued = (await issueRes.json()) as { setupToken: string };
    expect(issued.setupToken.startsWith('dlr_boot_')).toBe(true);

    // Complete first owner bootstrap using one-time setupToken
    const bootRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/bootstrap-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@dollarino.test',
          username: 'founder_master',
          password: 'StrongOwnerPassword#2026',
          setupToken: issued.setupToken,
        }),
      }),
      env
    );
    expect(bootRes.status).toBe(201);
    const bootJson = (await bootRes.json()) as {
      token: string;
      user: { id: string; username: string; email: string; role: string };
    };
    expect(bootJson.user.role).toBe('owner');
    expect(bootJson.user.username).toBe('founder_master');
    let ownerToken = bootJson.token;

    // Replay of same setupToken or second bootstrap call MUST be rejected 403
    const replayBoot = await worker.fetch(
      new Request('https://dollarino.test/api/auth/bootstrap-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'attacker@dollarino.test',
          username: 'attacker_owner',
          password: 'StrongPassword#2026',
          setupToken: issued.setupToken,
        }),
      }),
      env
    );
    expect(replayBoot.status).toBe(403);

    // Optional TOTP 2FA setup & verification on owner account
    const setup2faRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/2fa/setup', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}` },
      }),
      env
    );
    expect(setup2faRes.status).toBe(200);
    const setup2fa = (await setup2faRes.json()) as { secret: string; otpauthUri: string };
    expect(setup2fa.otpauthUri).toContain('otpauth://totp/');

    // StrictMode / double call without force=true preserves same unverified secret
    const setup2faRepeatRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/2fa/setup', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: false }),
      }),
      env
    );
    expect(((await setup2faRepeatRes.json()) as { secret: string }).secret).toBe(setup2fa.secret);

    // Confirm production edge ignores clientTimestampMs for TOTP
    const shiftedTs = Date.now() - 7 * 86_400_000;
    const shiftedCode = await generateTotpCodeAt(setup2fa.secret, shiftedTs);
    const prodRejectedRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/auth/2fa/enable', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
          'cf-ray': 'prod-edge-ray-123',
        },
        body: JSON.stringify({ code: shiftedCode, clientTimestampMs: shiftedTs }),
      }),
      env
    );
    expect(prodRejectedRes.status).toBe(401);

    const liveTotp = await generateTotpCodeAt(setup2fa.secret);
    const enable2faRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/2fa/enable', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: liveTotp }),
      }),
      env
    );
    expect(enable2faRes.status).toBe(200);

    // D03: Changing password via PATCH /profile or PATCH /password MUST verify currentPassword & increment token_version
    const noCurrentPwdRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/profile', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: 'BypassedPassword123!' }),
      }),
      env
    );
    expect(noCurrentPwdRes.status).toBe(401);

    const oldStolenToken = ownerToken;
    const validPwdChangeRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/profile', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: 'StrongOwnerPassword#2026',
          newPassword: 'RotatedOwnerPassword#2026',
        }),
      }),
      env
    );
    expect(validPwdChangeRes.status).toBe(200);
    const pwdChangeJson = (await validPwdChangeRes.json()) as { ok: boolean; token?: string };
    expect(pwdChangeJson.token).toBeTruthy();
    ownerToken = pwdChangeJson.token!;

    // Old token invalidated immediately after password change (token_version bumped)
    const staleAfterPwdChange = await worker.fetch(
      new Request('https://dollarino.test/api/auth/me', {
        headers: { Authorization: `Bearer ${oldStolenToken}` },
      }),
      env
    );
    expect(staleAfterPwdChange.status).toBe(401);

    // D11: POST /api/auth/logout revokes active JWT server-side (401 on subsequent /me & /session)
    const login2Res = await worker.fetch(
      new Request('https://dollarino.test/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'founder_master', password: 'RotatedOwnerPassword#2026' }),
      }),
      env
    );
    const login2Json = (await login2Res.json()) as { challengeToken: string };
    const loginTotp2 = await generateTotpCodeAt(setup2fa.secret);
    const verify2Res = await worker.fetch(
      new Request('https://dollarino.test/api/auth/2fa/verify-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken: login2Json.challengeToken, code: loginTotp2 }),
      }),
      env
    );
    const disposableToken = ((await verify2Res.json()) as { token: string }).token;

    const logoutRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${disposableToken}` },
      }),
      env
    );
    expect(logoutRes.status).toBe(200);

    const postLogoutMe = await worker.fetch(
      new Request('https://dollarino.test/api/auth/me', {
        headers: { Authorization: `Bearer ${disposableToken}` },
      }),
      env
    );
    expect(postLogoutMe.status).toBe(401);

    const postLogoutSession = (await (
      await worker.fetch(
        new Request('https://dollarino.test/api/auth/session', {
          headers: { Authorization: `Bearer ${disposableToken}` },
        }),
        env
      )
    ).json()) as { authenticated: boolean };
    expect(postLogoutSession.authenticated).toBe(false);

    // Now /api/admin/system-health works with current ownerToken
    const healthPre = await worker.fetch(
      new Request('https://dollarino.test/api/admin/system-health', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      }),
      env
    );
    expect(healthPre.status).toBe(200);
    expect(
      ((await healthPre.json()) as { health: { productionChecks: { ownerTelegramIdConfigured: boolean } } }).health.productionChecks
        .ownerTelegramIdConfigured
    ).toBe(false);

    // Owner enables Wallet + Public Signup + Owner Telegram ID + Bot Handle via Admin Settings
    const saveSettingsRes = await worker.fetch(
      new Request('https://dollarino.test/api/admin/settings', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: {
            auth_wallet_enabled: 'true',
            auth_public_signup_enabled: 'true',
            owner_telegram_id: '777888999',
            bot_username: 'MyCustomTraderBot',
            official_channel: '@MyCustomSignals',
          },
        }),
      }),
      env
    );
    expect(saveSettingsRes.status).toBe(200);

    const provAfter = (await (await worker.fetch(new Request('https://dollarino.test/api/auth/providers'), env)).json()) as Record<
      string,
      unknown
    >;
    expect(provAfter.walletAuthEnabled).toBe(true);
    expect(provAfter.publicSignupEnabled).toBe(true);
    expect(provAfter.telegramBotUsername).toBe('MyCustomTraderBot');
    expect(provAfter.botUsername).toBe('MyCustomTraderBot');
    expect(provAfter.telegramBotUrl).toBe('https://t.me/MyCustomTraderBot?start=web_auth');
    expect(provAfter.officialChannel).toBe('@MyCustomSignals');

    // Public signup creates strictly 'user' role, NEVER 'owner'
    const userSignupRes = await worker.fetch(
      new Request('https://dollarino.test/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'newuser@dollarino.test', username: 'new_trader_01', password: 'Password123!' }),
      }),
      env
    );
    expect(userSignupRes.status).toBe(201);
    expect(((await userSignupRes.json()) as { user: { role: string } }).user.role).toBe('user');

    // Unpreserved DB wipe leaves ZERO default admin/admin123 and returns a one-time bootstrapSetupToken
    const wipeRes = await worker.fetch(
      new Request('https://dollarino.test/api/admin/database/wipe', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'FULL_FACTORY_WIPE',
          preserveOwnerAndSettings: false,
          confirmPhrase: 'DELETE_ALL_DATA',
        }),
      }),
      env
    );
    expect(wipeRes.status).toBe(200);
    const wipeJson = (await wipeRes.json()) as { bootstrapSetupToken?: string };
    expect(wipeJson.bootstrapSetupToken?.startsWith('dlr_boot_')).toBe(true);

    const provAfterWipe = (await (await worker.fetch(new Request('https://dollarino.test/api/auth/providers'), env)).json()) as Record<
      string,
      unknown
    >;
    expect(provAfterWipe.telegramBotUsername).toBe('');
    expect(provAfterWipe.googleConfigured).toBe(false);
    expect(provAfterWipe.walletAuthEnabled).toBe(true);
    expect(provAfterWipe.publicSignupEnabled).toBe(true);

    const postWipeAdminAttempt = await worker.fetch(
      new Request('https://dollarino.test/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'admin', password: 'admin' }),
      }),
      env
    );
    expect(postWipeAdminAttempt.status).toBe(401);

    // Bootstrap fresh owner using wipe's one-time token
    const postWipeBoot = await worker.fetch(
      new Request('https://dollarino.test/api/auth/bootstrap-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'new_owner@dollarino.test',
          username: 'new_owner',
          password: 'NewStrongPassword#2026',
          setupToken: wipeJson.bootstrapSetupToken,
        }),
      }),
      env
    );
    expect(postWipeBoot.status).toBe(201);
  });
});
