import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { english, generateMnemonic, mnemonicToAccount } from 'viem/accounts';
import { findUserByTelegramId } from '../db/platform-store.js';
import { createApp } from '../index.js';
import { getAuthSecret } from '../services/auth-middleware.js';
import { generateTotpCode, signJwt } from '../services/crypto-utils.js';
import {
  addGlobalBlacklistedToken,
  enforcePreTradeSecurityGate,
  removeGlobalBlacklistedToken,
} from '../services/security-shield.js';
import { ensureTelegramUserAndWallet } from '../telegram/handler.js';

function signTelegramWidgetPayload(botToken: string, fields: Record<string, string | number>) {
  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const secretKey = createHash('sha256').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  return { ...fields, hash };
}

describe('Dollarino Platform: Cloudflare Owner Secret, Auth, 2FA, Subscriptions, Direct Gateway, Docs & Admin', () => {
  const app = createApp();
  const userEmail = 'trader.test@gmail.com';
  const ownerTgId = '777888999';
  const nonOwnerTgId = '111222333';
  const realAccount = mnemonicToAccount(generateMnemonic(english));
  const realWallet = realAccount.address;

  it('enforces Cloudflare OWNER_TELEGRAM_ID for owner detection, blocks first-user owner hijacking, and runs full platform flows', async () => {
    // 1. Public docs & providers endpoint (needsOwnerBootstrap MUST be false)
    const docsRes = await app.request('/api/docs/features');
    expect(docsRes.status).toBe(200);
    const docsJson = (await docsRes.json()) as { docs: Array<{ id: string }>; plans: Array<{ id: string; priceUsd: number }> };
    expect(docsJson.docs.length).toBeGreaterThanOrEqual(5);
    expect(docsJson.plans.map((p) => p.priceUsd)).toEqual([10, 25, 45, 80]);

    const provRes = await app.request('/api/auth/providers');
    expect(provRes.status).toBe(200);
    const provJson = (await provRes.json()) as { needsOwnerBootstrap: boolean };
    expect(provJson.needsOwnerBootstrap).toBe(false);

    // Unauthenticated /bootstrap-owner MUST be forbidden (403)
    const bootRes = await app.request('/api/auth/bootstrap-owner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'hacker@gmail.com',
        username: 'hacker',
        password: 'SuperPassword123',
      }),
    });
    expect(bootRes.status).toBe(403);

    // 2. First regular user signing up via Gmail + Email OTP MUST get role 'user' (never 'owner'!)
    const otpReq = await app.request('/api/auth/email-otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: userEmail }),
    });
    expect(otpReq.status).toBe(200);
    const otpReqJson = (await otpReq.json()) as { ok: boolean; previewCode?: string };
    expect(otpReqJson.ok).toBe(true);
    expect(otpReqJson.previewCode).toMatch(/^\d{6}$/);

    const otpVer = await app.request('/api/auth/email-otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: userEmail, code: otpReqJson.previewCode }),
    });
    expect(otpVer.status).toBe(200);
    const userAuth = (await otpVer.json()) as { token: string; user: { id: string; role: string } };
    expect(userAuth.user.role).toBe('user');
    const userToken = userAuth.token;
    const userId = userAuth.user.id;

    // 3. Telegram registration/login with Cloudflare Secret OWNER_TELEGRAM_ID recognizes Owner & rejects others
    const cfEnv = { OWNER_TELEGRAM_ID: ownerTgId, TELEGRAM_BOT_TOKEN: '123456:TEST_BOT_TOKEN' };
    await ensureTelegramUserAndWallet(cfEnv, {
      id: Number(nonOwnerTgId),
      username: 'normal_tg_user',
      first_name: 'Normal',
    });
    const normalTgUser = findUserByTelegramId(nonOwnerTgId);
    expect(normalTgUser).toBeTruthy();
    expect(normalTgUser?.role).toBe('user');

    // Also test Telegram Login Widget HTTP endpoint with OWNER_TELEGRAM_ID in Cloudflare Env
    const authDate = Math.floor(Date.now() / 1000);
    const widgetPayload = signTelegramWidgetPayload(cfEnv.TELEGRAM_BOT_TOKEN, {
      id: Number(ownerTgId),
      first_name: 'Founder',
      username: 'platform_owner',
      auth_date: authDate,
    });
    const tgLoginRes = await app.request(
      '/api/auth/telegram-widget',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(widgetPayload),
      },
      cfEnv as never
    );
    expect(tgLoginRes.status).toBe(200);
    const tgLoginJson = (await tgLoginRes.json()) as { token: string; user: { id: string; role: string; telegramId: string } };
    expect(tgLoginJson.user.role).toBe('owner');
    expect(tgLoginJson.user.telegramId).toBe(ownerTgId);

    const ownerUser = findUserByTelegramId(ownerTgId);
    expect(ownerUser?.role).toBe('owner');
    const ownerToken = tgLoginJson.token || (await signJwt(
      { sub: ownerUser!.id, role: ownerUser!.role, tv: ownerUser!.tokenVersion, purpose: 'session' },
      getAuthSecret({}),
      3600
    ));

    // 4. TOTP 2FA setup -> verify -> disable
    const setup2fa = await app.request('/api/auth/2fa/setup', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(setup2fa.status).toBe(200);
    const setup2faJson = (await setup2fa.json()) as { secret: string; otpauthUri: string };
    expect(setup2faJson.otpauthUri).toContain('otpauth://totp/');

    const validCode = await generateTotpCode(setup2faJson.secret);
    const verify2fa = await app.request('/api/auth/2fa/enable', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ code: validCode }),
    });
    expect(verify2fa.status).toBe(200);

    // 5. Connect & cryptographically verify real wallet, verify Demo + Balance Inspection are FREE, and verify Live Bot gating
    const connRes = await app.request('/api/wallet/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        walletAddress: realWallet,
        provider: 'trust_wallet',
      }),
    });
    expect(connRes.status).toBe(200);

    const nonceRes = await app.request('/api/wallet/auth/nonce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': realWallet },
      body: JSON.stringify({ walletAddress: realWallet, provider: 'trust_wallet', chain: 'bsc' }),
    });
    expect(nonceRes.status).toBe(200);
    const { challenge } = (await nonceRes.json()) as { challenge: { nonce: string; message: string } };
    const sig = await realAccount.signMessage({ message: challenge.message });
    const verWalletRes = await app.request('/api/wallet/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': realWallet },
      body: JSON.stringify({
        walletAddress: realWallet,
        nonce: challenge.nonce,
        signature: sig,
        message: challenge.message,
        chainIdHex: '0x38',
        provider: 'trust_wallet',
        syncOnChainBalance: false,
      }),
    });
    expect(verWalletRes.status).toBe(200);

    // Demo paper mode bot toggle stays FREE even without subscription
    const demoToggle = await app.request('/api/wallet/mode', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Wallet-Address': realWallet,
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ executionMode: 'paper', autoLoopEnabled: true }),
    });
    expect(demoToggle.status).toBe(200);

    // Switching to live_vault (to inspect real wallet & balances) is FREE!
    const liveInspectRes = await app.request('/api/wallet/mode', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Wallet-Address': realWallet,
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ executionMode: 'live_vault', autoLoopEnabled: false }),
    });
    expect(liveInspectRes.status).toBe(200);

    // Turning ON live bot without subscription MUST return 402 SUBSCRIPTION_REQUIRED!
    const liveBotBlocked = await app.request('/api/wallet/mode', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Wallet-Address': realWallet,
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ executionMode: 'live_vault', autoLoopEnabled: true }),
    });
    expect(liveBotBlocked.status).toBe(402);
    const blockedJson = (await liveBotBlocked.json()) as { code: string };
    expect(blockedJson.code).toBe('SUBSCRIPTION_REQUIRED');

    // 6. Admin configures Receiver Wallet + Promo Codes + Telegram Settings + Feature Doc
    const adminSettingsUpdate = await app.request('/api/admin/settings', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        gatewaySettings: {
          receiverEvm: '0x9999999999999999999999999999999999999999',
        },
        telegramSettings: {
          botToken: '123456:TEST_SECRET_TOKEN',
          botUsername: 'DollarinoTestBot',
        },
      }),
    });
    expect(adminSettingsUpdate.status).toBe(200);
    const settingsRead = await app.request('/api/admin/settings', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const settingsJson = (await settingsRead.json()) as {
      settings: { telegramSettings: { hasBotToken: boolean; botToken?: string } };
    };
    expect(settingsJson.settings.telegramSettings.hasBotToken).toBe(true);
    expect(settingsJson.settings.telegramSettings.botToken).toBeUndefined(); // Secret never leaked!

    // Create 50% promo + 100% gift promo
    await app.request('/api/admin/promos', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ code: 'HALF50', discountPct: 50, maxUses: 10 }),
    });
    await app.request('/api/admin/promos', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ code: 'VIPFREE', discountPct: 100, grantPlanId: '1m', maxUses: 5 }),
    });

    // 7. Create Direct Wallet Gateway Order with 50% promo (1M $10 -> $5)
    const orderRes = await app.request('/api/subscriptions/gateway/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        planId: '1m',
        chain: 'bsc',
        assetId: 'bsc:usdt',
        assetSymbol: 'USDT',
        assetAddress: '0x55d398326f99059fF775485246999027B3197955',
        assetDecimals: 18,
        senderWallet: realWallet,
        promoCode: 'HALF50',
      }),
    });
    expect([200, 201]).toContain(orderRes.status);
    const orderJson = (await orderRes.json()) as {
      order: { id: string; receiverWallet: string; expectedUsd: number; discountUsd: number; finalUsd: number };
      paymentPayload: { kind: string; evmTx: { to: string; data: string } };
    };
    expect(orderJson.order.receiverWallet).toBe('0x9999999999999999999999999999999999999999');
    expect(orderJson.order.expectedUsd).toBe(10);
    expect(orderJson.order.discountUsd).toBe(5);
    expect(orderJson.order.finalUsd).toBe(5);
    expect(orderJson.paymentPayload.kind).toBe('evm');
    expect(orderJson.paymentPayload.evmTx.to).toBe('0x55d398326f99059fF775485246999027B3197955');

    // Redeem 100% gift promo to activate subscription immediately
    const redeemRes = await app.request('/api/subscriptions/promo/redeem', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ code: 'VIPFREE' }),
    });
    expect(redeemRes.status).toBe(200);

    // Now live bot activation MUST succeed!
    const liveBotAllowed = await app.request('/api/wallet/mode', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Wallet-Address': realWallet,
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ executionMode: 'live_vault', autoLoopEnabled: true }),
    });
    expect(liveBotAllowed.status).toBe(200);

    // 8. Admin Overview, Living Feature Docs, and Account Deletion
    const ovRes = await app.request('/api/admin/overview', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(ovRes.status).toBe(200);
    const ovJson = (await ovRes.json()) as {
      metrics: { totalUsers: number; activeSubscribers: number };
      readiness: { evmGatewayWalletSet: boolean; telegramBotConfigured: boolean };
    };
    expect(ovJson.metrics.totalUsers).toBeGreaterThanOrEqual(2);
    expect(ovJson.metrics.activeSubscribers).toBeGreaterThanOrEqual(1);
    expect(ovJson.readiness.evmGatewayWalletSet).toBe(true);
    expect(ovJson.readiness.telegramBotConfigured).toBe(true);

    const newDocRes = await app.request('/api/admin/docs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        category: 'wallet',
        version: 'v3.2.0',
        titleFa: 'ویژگی تستی آینده',
        titleEn: 'Future Test Feature',
        summaryFa: 'توضیح آزمایشی',
        summaryEn: 'Test summary',
      }),
    });
    expect(newDocRes.status).toBe(200);

    // Telegram-style Profile update & read
    const patchProf = await app.request('/api/auth/profile', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        displayName: 'Satoshi Trader',
        username: 'satoshi_tg',
        bio: 'Meme coin & compound strategy trader',
        dmTradeAlerts: false,
      }),
    });
    expect(patchProf.status).toBe(200);
    const profJson = (await patchProf.json()) as {
      user: { displayName: string; username: string | null; bio: string | null };
      profilePrefs: { dmTradeAlerts: boolean; referralCode: string };
    };
    expect(profJson.user.displayName).toBe('Satoshi Trader');
    expect(profJson.user.username).toBe('satoshi_tg');
    expect(profJson.user.bio).toBe('Meme coin & compound strategy trader');
    expect(profJson.profilePrefs.dmTradeAlerts).toBe(false);
    expect(profJson.profilePrefs.referralCode).toBeTruthy();

    // Cloudflare Secret TELEGRAM_BOT_TOKEN & TELEGRAM_BOT_USERNAME work in /api/auth/providers without DB settings
    const secretProvRes = await app.request(
      '/api/auth/providers',
      {},
      {
        OWNER_TELEGRAM_ID: '1662779625',
        TELEGRAM_BOT_TOKEN: '9060149815:TEST_CF_SECRET_TOKEN',
        TELEGRAM_BOT_USERNAME: 'DollarinoWalletBot',
      } as never
    );
    expect(secretProvRes.status).toBe(200);
    const secretProvJson = (await secretProvRes.json()) as {
      ownerSecretConfigured: boolean;
      providers: { telegramConfigured: boolean; botUsername: string };
    };
    expect(secretProvJson.ownerSecretConfigured).toBe(true);
    expect(secretProvJson.providers.telegramConfigured).toBe(true);
    expect(secretProvJson.providers.botUsername).toBe('DollarinoWalletBot');

    // User disables 2FA and deletes own account
    const codeForDisable = await generateTotpCode(setup2faJson.secret);
    const disable2fa = await app.request('/api/auth/2fa/disable', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ code: codeForDisable }),
    });
    expect(disable2fa.status).toBe(200);

    const delRes = await app.request('/api/auth/account', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ confirmText: 'DELETE' }),
    });
    expect(delRes.status).toBe(200);

    const meAfterDel = await app.request('/api/auth/me', {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const meAfterJson = (await meAfterDel.json()) as { authenticated: boolean };
    expect(meAfterJson.authenticated).toBe(false);
    expect(userId).toBeTruthy();
  });

  it('hardens HTTP security headers, enforces auth rate-limiting, and completes wallet-signup profiles with cross-device wallet persistence', async () => {
    // 1. Security headers present on API responses
    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(healthRes.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(healthRes.headers.get('Content-Security-Policy')).toContain('https://web.telegram.org');

    // 2. Wallet Sign-Up (EIP-191 nonce + cryptographic signature)
    const wAcc = mnemonicToAccount(generateMnemonic(english));
    const nonceRes = await app.request('/api/auth/wallet/nonce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ walletAddress: wAcc.address }),
    });
    expect(nonceRes.status).toBe(200);
    const { challenge } = (await nonceRes.json()) as { challenge: { nonce: string; message: string } };
    const sig = await wAcc.signMessage({ message: challenge.message });

    const verifyWalletRes = await app.request('/api/auth/wallet/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        walletAddress: wAcc.address,
        nonce: challenge.nonce,
        signature: sig,
        provider: 'Trust Wallet',
      }),
    });
    expect(verifyWalletRes.status).toBe(200);
    const wJson = (await verifyWalletRes.json()) as {
      token: string;
      user: { authProvider: string; primaryWallet: string | null; emailVerified: boolean; hasPassword: boolean };
    };
    expect(wJson.user.authProvider).toBe('wallet');
    expect(wJson.user.primaryWallet?.toLowerCase()).toBe(wAcc.address.toLowerCase());
    expect(wJson.user.emailVerified).toBe(false);
    expect(wJson.user.hasPassword).toBe(false);

    // 3. Complete Wallet-Signup Account: verify email via OTP + set recovery username & password
    const emailToBind = 'wallet.completed@gmail.com';
    const sendBindOtp = await app.request('/api/auth/profile/email-otp/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${wJson.token}`,
      },
      body: JSON.stringify({ email: emailToBind }),
    });
    expect(sendBindOtp.status).toBe(200);
    const bindOtpJson = (await sendBindOtp.json()) as { previewCode?: string };
    expect(bindOtpJson.previewCode).toMatch(/^\d{6}$/);

    const verifyBindOtp = await app.request('/api/auth/profile/email-otp/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${wJson.token}`,
      },
      body: JSON.stringify({ email: emailToBind, code: bindOtpJson.previewCode }),
    });
    expect(verifyBindOtp.status).toBe(200);
    const verifiedUserJson = (await verifyBindOtp.json()) as { user: { email: string; emailVerified: boolean } };
    expect(verifiedUserJson.user.email).toBe(emailToBind);
    expect(verifiedUserJson.user.emailVerified).toBe(true);

    const setPwdRes = await app.request('/api/auth/profile/set-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${wJson.token}`,
      },
      body: JSON.stringify({
        username: 'wallet_hero',
        newPassword: 'StrongPassword99!',
      }),
    });
    expect(setPwdRes.status).toBe(200);
    const pwdJson = (await setPwdRes.json()) as { user: { username: string; hasPassword: boolean } };
    expect(pwdJson.user.username).toBe('wallet_hero');
    expect(pwdJson.user.hasPassword).toBe(true);

    // 4. Cross-Device Login via username/password restores the exact persisted wallet!
    const deviceBLogin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.55' },
      body: JSON.stringify({ identifier: 'wallet_hero', password: 'StrongPassword99!' }),
    });
    expect(deviceBLogin.status).toBe(200);
    const deviceBJson = (await deviceBLogin.json()) as {
      user: { primaryWallet: string | null; linkedEvmWallet: string | null };
    };
    expect(deviceBJson.user.primaryWallet?.toLowerCase()).toBe(wAcc.address.toLowerCase());
    expect(deviceBJson.user.linkedEvmWallet?.toLowerCase()).toBe(wAcc.address.toLowerCase());

    // 5. Auth rate limiting returns 429 on brute-force login attempts from same IP
    let got429 = false;
    for (let i = 0; i < 18; i++) {
      const r = await app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.77' },
        body: JSON.stringify({ identifier: 'wallet_hero', password: 'WrongPassword!' }),
      });
      if (r.status === 429) {
        got429 = true;
        break;
      }
    }
    expect(got429).toBe(true);
  });

  it('enforces mandatory pre-trade security shield gate, conservative fallback, and global admin blacklist', async () => {
    const testWallet = '0xde00000000000000000000000000000000000999';
    const scamMint = 'ScamMintAddress11111111111111111111111111111';

    // Unknown token with heuristic fallback (58) MUST be blocked when shield minScore >= 60
    const strictCheck = await enforcePreTradeSecurityGate({
      walletAddress: testWallet,
      chain: 'solana',
      tokenAddress: scamMint,
      tokenSymbol: 'RUGX',
      minSafetyScore: 60,
      source: 'quick_scalp',
    });
    expect(strictCheck.allowed).toBe(false);
    expect(strictCheck.blockReasons.length).toBeGreaterThan(0);

    // Admin adds token to Global Platform Blacklist -> blocked even at minSafetyScore = 0
    addGlobalBlacklistedToken({
      chain: 'solana',
      tokenAddress: scamMint,
      tokenSymbol: 'RUGX',
      reason: 'Confirmed scam rugpull',
      addedBy: 'AdminTest',
    });
    const bannedCheck = await enforcePreTradeSecurityGate({
      walletAddress: testWallet,
      chain: 'solana',
      tokenAddress: scamMint,
      tokenSymbol: 'RUGX',
      minSafetyScore: 0,
      source: 'live_swap',
    });
    expect(bannedCheck.allowed).toBe(false);
    expect(bannedCheck.blockReasons.some((r) => r.includes('مسدود سراسری پلتفرم'))).toBe(true);

    removeGlobalBlacklistedToken('solana', scamMint);
  });
});
