import { Hono } from 'hono';
import type { Env } from '../env.js';
import {
  createEmailOtp,
  deleteUserById,
  ensurePlatformHydrated,
  findUserByEmail,
  findUserByTelegramId,
  findUserByUsername,
  findUserByWallet,
  getCloudflareOwnerTelegramIds,
  getOrCreateTelegramChatPrefs,
  getPlatformSettings,
  getUserById,
  isOwnerTelegramId,
  recordAuditLog,
  resolveTelegramBotToken,
  resolveTelegramBotUsername,
  sanitizeUserForClient,
  saveTelegramChatPrefs,
  upsertUser,
  verifyEmailOtp,
  type UserRecord,
} from '../db/platform-store.js';
import {
  buildTotpOtpAuthUri,
  generateTotpSecret,
  hashPassword,
  randomId,
  signJwt,
  verifyJwt,
  verifyPassword,
  verifyTelegramLoginWidgetPayload,
  verifyTelegramWebAppInitData,
  verifyTotpCode,
} from '../services/crypto-utils.js';
import {
  clearAuthSessionCookie,
  getAuthSecret,
  issueAuthSessionToken,
  requireAuth,
  resolveSessionUser,
} from '../services/auth-middleware.js';
import {
  issueWalletAuthChallenge,
  isValidEvmAddress,
  isValidSolanaAddress,
  isValidTronAddress,
  verifyWalletAuthSignature,
} from '../services/wallet-auth.js';

// Sliding-window rate limiter for auth endpoints (brute-force & OTP-flood protection)
const authRateBuckets = new Map<string, number[]>();

function getClientIp(c: any): string {
  return (
    c.req.header('cf-connecting-ip') ||
    (c.req.header('x-forwarded-for') || '').split(',')[0].trim() ||
    'local'
  );
}

function checkAuthRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const prev = authRateBuckets.get(bucketKey) || [];
  const fresh = prev.filter((ts) => now - ts < windowMs);
  if (fresh.length >= maxRequests) {
    authRateBuckets.set(bucketKey, fresh);
    return false;
  }
  fresh.push(now);
  authRateBuckets.set(bucketKey, fresh);
  if (authRateBuckets.size > 2000) {
    for (const [k, v] of authRateBuckets.entries()) {
      if (v.length === 0 || now - v[v.length - 1] > 15 * 60_000) authRateBuckets.delete(k);
    }
  }
  return true;
}

// Ephemeral in-memory Telegram deep-link login & bind sessions
const tgBotLoginCodes = new Map<
  string,
  { createdAt: number; userId?: string; bindUserId?: string; telegramId?: string; telegramUsername?: string; firstName?: string; photoUrl?: string }
>();

export function registerTelegramBotLoginApproval(
  code: string,
  tgUser: { id: string; username?: string; firstName?: string; photoUrl?: string }
): boolean {
  const rec = tgBotLoginCodes.get(code);
  if (!rec || Date.now() - rec.createdAt > 10 * 60_000) return false;
  rec.telegramId = tgUser.id;
  rec.telegramUsername = tgUser.username;
  rec.firstName = tgUser.firstName;
  rec.photoUrl = tgUser.photoUrl;
  return true;
}

async function sendOtpEmail(params: {
  email: string;
  code: string;
  settings: ReturnType<typeof getPlatformSettings>;
}): Promise<{ delivered: boolean; mode: 'resend' | 'webhook' | 'demo_preview'; previewCode?: string; detail?: string }> {
  const cfg = params.settings.emailSettings;
  const subject = `Dollarino Wallet Verification Code: ${params.code}`;
  const html = `
    <div style="font-family:sans-serif;max-width:460px;margin:0 auto;padding:24px;border-radius:16px;background:#0f172a;color:#f8fafc;">
      <h2 style="margin:0 0 12px;color:#38bdf8;">Dollarino Wallet</h2>
      <p style="margin:0 0 16px;font-size:14px;color:#cbd5e1;">کد تایید یک‌بارمصرف شما برای ورود امن:</p>
      <div style="font-size:28px;font-weight:800;letter-spacing:6px;padding:14px 20px;border-radius:12px;background:#1e293b;color:#ffffff;text-align:center;">
        ${params.code}
      </div>
      <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">این کد تا ۱۰ دقیقه معتبر است. اگر این درخواست از سمت شما نبوده نادیده بگیرید.</p>
    </div>
  `;

  if (cfg.provider === 'resend' && cfg.resendApiKey.trim()) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.fromAddress || 'Dollarino Wallet <noreply@dollarino.app>',
          to: [params.email],
          subject,
          html,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) return { delivered: true, mode: 'resend' };
      const errTxt = await res.text().catch(() => '');
      return { delivered: false, mode: 'demo_preview', previewCode: params.code, detail: `Resend error: ${errTxt.slice(0, 120)}` };
    } catch {
      return { delivered: false, mode: 'demo_preview', previewCode: params.code, detail: 'Resend request failed' };
    }
  }

  if (cfg.provider === 'webhook' && cfg.webhookUrl.trim()) {
    try {
      const res = await fetch(cfg.webhookUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: params.email, subject, code: params.code, html }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) return { delivered: true, mode: 'webhook' };
    } catch {
      // fallback preview
    }
  }

  return {
    delivered: true,
    mode: 'demo_preview',
    previewCode: params.code,
  };
}

async function finishUserLoginResponse(
  c: any,
  env: Env,
  user: UserRecord
) {
  if (user.isBlocked) {
    return c.json({ ok: false, error: 'حساب کاربری شما توسط مدیریت مسدود شده است.' }, 403);
  }
  if (user.totpEnabled && user.totpSecret) {
    const challengeToken = await signJwt(
      { sub: user.id, role: user.role, tv: user.tokenVersion, purpose: '2fa_challenge' },
      getAuthSecret(env),
      300
    );
    return c.json({
      ok: true,
      requires2fa: true,
      twoFactorMode: 'TOTP',
      challengeToken,
    });
  }

  user.lastLoginAt = new Date().toISOString();
  await upsertUser(env, user);
  const token = await issueAuthSessionToken(c, user);
  return c.json({
    ok: true,
    requires2fa: false,
    token,
    user: sanitizeUserForClient(user),
  });
}

function assignWalletSlot(user: UserRecord, address: string) {
  const clean = address.trim();
  if (!user.primaryWallet) user.primaryWallet = clean;
  if (isValidEvmAddress(clean)) user.linkedEvmWallet = clean;
  else if (isValidSolanaAddress(clean)) user.linkedSolanaWallet = clean;
  else if (isValidTronAddress(clean)) user.linkedTronWallet = clean;
}

export function createAuthRoutes() {
  const app = new Hono<{ Bindings: Env }>();

  app.get('/providers', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const botToken = resolveTelegramBotToken(env);
    const ownerSecretConfigured = getCloudflareOwnerTelegramIds(env).length > 0;
    return c.json({
      ok: true,
      needsOwnerBootstrap: false,
      ownerSecretConfigured,
      siteLockEnabled: settings.siteLockEnabled,
      maintenanceMessageFa: settings.maintenanceMessageFa,
      maintenanceMessageEn: settings.maintenanceMessageEn,
      requireSubscriptionForLiveBots: settings.requireSubscriptionForLiveBots,
      providers: {
        telegramEnabled: settings.authSettings.telegramEnabled,
        telegramConfigured: Boolean(botToken),
        botUsername: resolveTelegramBotUsername(env),
        googleEnabled: settings.authSettings.googleEnabled,
        googleConfigured: Boolean(settings.googleSettings.clientId.trim()),
        googleClientId: settings.googleSettings.clientId.trim() || null,
        emailOtpEnabled: settings.authSettings.emailOtpEnabled,
        emailProvider: settings.emailSettings.provider,
        walletAuthEnabled: settings.authSettings.walletAuthEnabled,
        passwordEnabled: settings.authSettings.passwordEnabled,
        publicSignupEnabled: settings.authSettings.publicSignupEnabled,
      },
    });
  });

  // Legacy bootstrap endpoint disabled — Owner is strictly verified via Cloudflare Secret OWNER_TELEGRAM_ID + Telegram auth
  app.post('/bootstrap-owner', async (c) => {
    return c.json(
      {
        ok: false,
        error:
          'تنظیم مالک از طریق اولین ورود غیرفعال شده است. آیدی عددی مالک باید در Cloudflare Secret (OWNER_TELEGRAM_ID) ثبت شود و مالک از طریق ربات یا مینی‌اپ تلگرام وارد شود.',
      },
      403
    );
  });

  app.get('/me', async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false, authenticated: false, user: null }, 200);
    // Keep Telegram-linked Owner role synchronized with Cloudflare Secret OWNER_TELEGRAM_ID
    if (user.telegramId) {
      const isOwnerTg = isOwnerTelegramId(user.telegramId, env);
      const cfIds = getCloudflareOwnerTelegramIds(env);
      if (isOwnerTg && user.role !== 'owner') {
        user.role = 'owner';
        user.updatedAt = new Date().toISOString();
        await upsertUser(env, user);
      } else if (cfIds.length > 0 && !isOwnerTg && user.role === 'owner') {
        user.role = 'user';
        user.updatedAt = new Date().toISOString();
        await upsertUser(env, user);
      }
    }
    return c.json({ ok: true, authenticated: true, user: sanitizeUserForClient(user) });
  });

  app.post('/logout', (c) => {
    clearAuthSessionCookie(c);
    return c.json({ ok: true });
  });

  app.post('/logout-all', requireAuth, async (c) => {
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    user.tokenVersion += 1;
    await upsertUser(c.env ?? {}, user);
    clearAuthSessionCookie(c);
    return c.json({ ok: true });
  });

  // Password Register & Login
  app.post('/register', async (c) => {
    if (!checkAuthRateLimit(`reg:${getClientIp(c)}`, 10, 15 * 60_000)) {
      return c.json({ ok: false, error: 'تعداد درخواست‌های ثبت‌نام زیاد است. لطفاً کمی بعد تلاش کنید.' }, 429);
    }
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    if (!settings.authSettings.publicSignupEnabled || !settings.authSettings.passwordEnabled) {
      return c.json({ ok: false, error: 'ثبت‌نام با رمز عبور در حال حاضر غیرفعال است.' }, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      email?: string;
      username?: string;
      password?: string;
      displayName?: string;
    };
    const email = (body.email || '').trim().toLowerCase();
    const username = (body.username || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const password = (body.password || '').trim();
    if (!email || !email.includes('@')) {
      return c.json({ ok: false, error: 'لطفاً یک جیمیل / ایمیل معتبر وارد کنید.' }, 400);
    }
    if (password.length < 6) {
      return c.json({ ok: false, error: 'رمز عبور باید حداقل ۶ کاراکتر باشد.' }, 400);
    }
    if (findUserByEmail(email)) {
      return c.json({ ok: false, error: 'این ایمیل قبلاً ثبت شده است. لطفاً وارد شوید.' }, 409);
    }
    if (username && findUserByUsername(username)) {
      return c.json({ ok: false, error: 'این نام کاربری قبلاً انتخاب شده است.' }, 409);
    }
    const now = new Date().toISOString();
    const role: UserRecord['role'] = 'user';
    const user: UserRecord = {
      id: randomId('usr_'),
      email,
      username: username || null,
      displayName: (body.displayName || username || email.split('@')[0]).trim(),
      passwordHash: await hashPassword(password),
      role,
      isBlocked: false,
      authProvider: 'password',
      emailVerified: false,
      telegramId: null,
      telegramUsername: null,
      telegramPhotoUrl: null,
      primaryWallet: null,
      linkedEvmWallet: null,
      linkedSolanaWallet: null,
      linkedTronWallet: null,
      totpEnabled: false,
      totpSecret: null,
      tokenVersion: 1,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    };
    await upsertUser(env, user);
    const token = await issueAuthSessionToken(c, user);
    return c.json({ ok: true, requires2fa: false, token, user: sanitizeUserForClient(user) });
  });

  app.post('/login', async (c) => {
    if (!checkAuthRateLimit(`login:${getClientIp(c)}`, 15, 10 * 60_000)) {
      return c.json({ ok: false, error: 'تعداد تلاش‌های ناموفق زیاد است. چند دقیقه دیگر تلاش کنید.' }, 429);
    }
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const body = (await c.req.json().catch(() => ({}))) as { identifier?: string; password?: string };
    const id = (body.identifier || '').trim().toLowerCase();
    const password = (body.password || '').trim();
    if (!id || !password) {
      return c.json({ ok: false, error: 'نام کاربری/ایمیل و رمز عبور را وارد کنید.' }, 400);
    }
    const user = id.includes('@') ? findUserByEmail(id) : findUserByUsername(id);
    if (!user || !user.passwordHash) {
      return c.json({ ok: false, error: 'اطلاعات ورود صحیح نیست.' }, 401);
    }
    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) {
      return c.json({ ok: false, error: 'اطلاعات ورود صحیح نیست.' }, 401);
    }
    return finishUserLoginResponse(c, env, user);
  });

  // Gmail / Email + OTP (Passwordless Login & Signup)
  app.post('/email-otp/send', async (c) => {
    if (!checkAuthRateLimit(`otp-send:${getClientIp(c)}`, 8, 10 * 60_000)) {
      return c.json({ ok: false, error: 'درخواست کد تایید بیش از حد مجاز است. دقایقی دیگر تلاش کنید.' }, 429);
    }
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    if (!settings.authSettings.emailOtpEnabled) {
      return c.json({ ok: false, error: 'ورود با کد تایید ایمیل (OTP) توسط مدیر غیرفعال شده است.' }, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as { email?: string };
    const email = (body.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return c.json({ ok: false, error: 'لطفاً آدرس جیمیل / ایمیل معتبر وارد کنید.' }, 400);
    }
    const existing = findUserByEmail(email);
    if (!existing && !settings.authSettings.publicSignupEnabled) {
      return c.json({ ok: false, error: 'ثبت‌نام کاربران جدید در حال حاضر بسته است.' }, 403);
    }
    const { code } = await createEmailOtp(env, email, existing ? 'login' : 'signup');
    const delivery = await sendOtpEmail({ email, code, settings });
    return c.json({
      ok: true,
      mode: delivery.mode,
      previewCode: delivery.previewCode,
      detail: delivery.detail,
    });
  });

  app.post('/email-otp/verify', async (c) => {
    if (!checkAuthRateLimit(`otp-verify:${getClientIp(c)}`, 15, 10 * 60_000)) {
      return c.json({ ok: false, error: 'تعداد تلاش‌های تایید کد زیاد است. چند دقیقه بعد تلاش کنید.' }, 429);
    }
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    if (!settings.authSettings.emailOtpEnabled) {
      return c.json({ ok: false, error: 'ورود با OTP غیرفعال است.' }, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as { email?: string; code?: string; displayName?: string };
    const email = (body.email || '').trim().toLowerCase();
    const code = (body.code || '').trim();
    if (!email || !code) {
      return c.json({ ok: false, error: 'ایمیل و کد ۶ رقمی الزامی است.' }, 400);
    }
    const check = await verifyEmailOtp(env, email, code);
    if (!check.ok) {
      return c.json({ ok: false, error: check.error || 'کد تایید نادرست است.' }, 400);
    }
    let user = findUserByEmail(email);
    const now = new Date().toISOString();
    if (!user) {
      if (!settings.authSettings.publicSignupEnabled) {
        return c.json({ ok: false, error: 'ثبت‌نام جدید غیرفعال است.' }, 403);
      }
      user = {
        id: randomId('usr_'),
        email,
        username: null,
        displayName: (body.displayName || email.split('@')[0]).trim(),
        passwordHash: null,
        role: 'user',
        isBlocked: false,
        authProvider: 'email_otp',
        emailVerified: true,
        telegramId: null,
        telegramUsername: null,
        telegramPhotoUrl: null,
        primaryWallet: null,
        linkedEvmWallet: null,
        linkedSolanaWallet: null,
        linkedTronWallet: null,
        totpEnabled: false,
        totpSecret: null,
        tokenVersion: 1,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      };
      await upsertUser(env, user);
    } else {
      user.emailVerified = true;
      await upsertUser(env, user);
    }
    return finishUserLoginResponse(c, env, user);
  });

  // Google OAuth (ID token or OAuth Code)
  app.post('/google', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    if (!settings.authSettings.googleEnabled) {
      return c.json({ ok: false, error: 'ورود با گوگل توسط مدیر غیرفعال است.' }, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as { credential?: string; idToken?: string };
    const idToken = (body.credential || body.idToken || '').trim();
    if (!idToken) {
      return c.json({ ok: false, error: 'توکن گوگل ارسال نشده است.' }, 400);
    }
    try {
      const infoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!infoRes.ok) {
        return c.json({ ok: false, error: 'توکن گوگل معتبر نیست یا منقضی شده است.' }, 401);
      }
      const info = (await infoRes.json()) as {
        aud?: string;
        email?: string;
        email_verified?: string | boolean;
        name?: string;
      };
      const configuredClientId = settings.googleSettings.clientId.trim();
      if (configuredClientId && info.aud && info.aud !== configuredClientId) {
        return c.json({ ok: false, error: 'Google Client ID با تنظیمات سایت مطابقت ندارد.' }, 401);
      }
      const email = (info.email || '').trim().toLowerCase();
      if (!email) return c.json({ ok: false, error: 'ایمیل از گوگل دریافت نشد.' }, 400);
      let user = findUserByEmail(email);
      const now = new Date().toISOString();
      if (!user) {
        if (!settings.authSettings.publicSignupEnabled) {
          return c.json({ ok: false, error: 'ثبت‌نام کاربران جدید بسته است.' }, 403);
        }
        user = {
          id: randomId('usr_'),
          email,
          username: null,
          displayName: (info.name || email.split('@')[0]).trim(),
          passwordHash: null,
          role: 'user',
          isBlocked: false,
          authProvider: 'google',
          emailVerified: info.email_verified === true || info.email_verified === 'true',
          telegramId: null,
          telegramUsername: null,
          telegramPhotoUrl: null,
          primaryWallet: null,
          linkedEvmWallet: null,
          linkedSolanaWallet: null,
          linkedTronWallet: null,
          totpEnabled: false,
          totpSecret: null,
          tokenVersion: 1,
          lastLoginAt: now,
          createdAt: now,
          updatedAt: now,
        };
        await upsertUser(env, user);
      } else {
        user.emailVerified = true;
        await upsertUser(env, user);
      }
      return finishUserLoginResponse(c, env, user);
    } catch {
      return c.json({ ok: false, error: 'خطا در تایید حساب گوگل.' }, 502);
    }
  });

  app.get('/google/start', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const clientId = settings.googleSettings.clientId.trim();
    if (!settings.authSettings.googleEnabled || !clientId) {
      return c.json({ ok: false, error: 'Google OAuth هنوز در پنل مدیریت پیکربندی نشده است.' }, 400);
    }
    const origin = new URL(c.req.url).origin;
    const redirectUri = settings.googleSettings.redirectUri.trim() || `${origin}/api/auth/google/callback`;
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('prompt', 'select_account');
    return c.redirect(authUrl.toString());
  });

  app.get('/google/callback', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const code = c.req.query('code') || '';
    const origin = new URL(c.req.url).origin;
    const redirectUri = settings.googleSettings.redirectUri.trim() || `${origin}/api/auth/google/callback`;
    if (!code || !settings.googleSettings.clientId.trim() || !settings.googleSettings.clientSecret.trim()) {
      return c.redirect('/?authError=google_not_configured');
    }
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: settings.googleSettings.clientId.trim(),
          client_secret: settings.googleSettings.clientSecret.trim(),
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      const tokenJson = (await tokenRes.json()) as { id_token?: string; access_token?: string };
      if (!tokenJson.access_token && !tokenJson.id_token) {
        return c.redirect('/?authError=google_token_failed');
      }
      const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const profile = (await userRes.json()) as { email?: string; name?: string; email_verified?: boolean };
      const email = (profile.email || '').trim().toLowerCase();
      if (!email) return c.redirect('/?authError=google_no_email');
      let user = findUserByEmail(email);
      const now = new Date().toISOString();
      if (!user) {
        user = {
          id: randomId('usr_'),
          email,
          username: null,
          displayName: (profile.name || email.split('@')[0]).trim(),
          passwordHash: null,
          role: 'user',
          isBlocked: false,
          authProvider: 'google',
          emailVerified: Boolean(profile.email_verified),
          telegramId: null,
          telegramUsername: null,
          telegramPhotoUrl: null,
          primaryWallet: null,
          linkedEvmWallet: null,
          linkedSolanaWallet: null,
          linkedTronWallet: null,
          totpEnabled: false,
          totpSecret: null,
          tokenVersion: 1,
          lastLoginAt: now,
          createdAt: now,
          updatedAt: now,
        };
        await upsertUser(env, user);
      }
      if (user.totpEnabled && user.totpSecret) {
        const ch = await signJwt(
          { sub: user.id, role: user.role, tv: user.tokenVersion, purpose: '2fa_challenge' },
          getAuthSecret(env),
          300
        );
        return c.redirect(`/?twofa=${encodeURIComponent(ch)}`);
      }
      const token = await issueAuthSessionToken(c, user);
      return c.redirect(`/?authToken=${encodeURIComponent(token)}`);
    } catch {
      return c.redirect('/?authError=google_exchange_error');
    }
  });

  // Telegram MiniApp + Login Widget + Bot Deep-Link Login
  app.post('/telegram-webapp', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    if (!settings.authSettings.telegramEnabled) {
      return c.json({ ok: false, error: 'ورود با تلگرام توسط مدیر غیرفعال است.' }, 403);
    }
    const botToken = resolveTelegramBotToken(env);
    if (!botToken) {
      return c.json({ ok: false, error: 'توکن ربات تلگرام هنوز در پنل مدیریت تنظیم نشده است.' }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { initData?: string };
    const verified = await verifyTelegramWebAppInitData(body.initData || '', botToken);
    if (!verified.ok || !verified.user) {
      return c.json({ ok: false, error: verified.error || 'تایید تلگرام ناموفق بود.' }, 401);
    }
    const tg = verified.user;
    let user = findUserByTelegramId(tg.id);
    const now = new Date().toISOString();
    const isOwnerTg = isOwnerTelegramId(tg.id, env);
    const cfIds = getCloudflareOwnerTelegramIds(env);
    if (!user) {
      user = {
        id: randomId('usr_'),
        email: null,
        username: tg.username || null,
        displayName: [tg.firstName, tg.lastName].filter(Boolean).join(' ') || tg.username || `TG_${tg.id}`,
        passwordHash: null,
        role: isOwnerTg ? 'owner' : 'user',
        isBlocked: false,
        authProvider: 'telegram',
        emailVerified: false,
        telegramId: tg.id,
        telegramUsername: tg.username || null,
        telegramPhotoUrl: tg.photoUrl || null,
        primaryWallet: null,
        linkedEvmWallet: null,
        linkedSolanaWallet: null,
        linkedTronWallet: null,
        totpEnabled: false,
        totpSecret: null,
        tokenVersion: 1,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      };
      await upsertUser(env, user);
    } else {
      if (isOwnerTg && user.role !== 'owner') user.role = 'owner';
      else if (cfIds.length > 0 && !isOwnerTg && user.role === 'owner') user.role = 'user';
      user.telegramUsername = tg.username || user.telegramUsername;
      user.telegramPhotoUrl = tg.photoUrl || user.telegramPhotoUrl;
      await upsertUser(env, user);
    }
    return finishUserLoginResponse(c, env, user);
  });

  app.post('/telegram-widget', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const botToken = resolveTelegramBotToken(env);
    if (!settings.authSettings.telegramEnabled || !botToken) {
      return c.json({ ok: false, error: 'ورود با ربات تلگرام پیکربندی نشده است.' }, 400);
    }
    const payload = (await c.req.json().catch(() => ({}))) as Record<string, string | number | undefined>;
    const valid = await verifyTelegramLoginWidgetPayload(payload, botToken);
    if (!valid || !payload.id) {
      return c.json({ ok: false, error: 'امضای ورود تلگرام معتبر نیست.' }, 401);
    }
    const tgId = String(payload.id);
    let user = findUserByTelegramId(tgId);
    const now = new Date().toISOString();
    const isOwnerTg = isOwnerTelegramId(tgId, env);
    const cfIds = getCloudflareOwnerTelegramIds(env);
    if (!user) {
      user = {
        id: randomId('usr_'),
        email: null,
        username: payload.username ? String(payload.username) : null,
        displayName:
          [payload.first_name, payload.last_name].filter(Boolean).join(' ') ||
          String(payload.username || `TG_${tgId}`),
        passwordHash: null,
        role: isOwnerTg ? 'owner' : 'user',
        isBlocked: false,
        authProvider: 'telegram',
        emailVerified: false,
        telegramId: tgId,
        telegramUsername: payload.username ? String(payload.username) : null,
        telegramPhotoUrl: payload.photo_url ? String(payload.photo_url) : null,
        primaryWallet: null,
        linkedEvmWallet: null,
        linkedSolanaWallet: null,
        linkedTronWallet: null,
        totpEnabled: false,
        totpSecret: null,
        tokenVersion: 1,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      };
      await upsertUser(env, user);
    } else {
      if (isOwnerTg && user.role !== 'owner') user.role = 'owner';
      else if (cfIds.length > 0 && !isOwnerTg && user.role === 'owner') user.role = 'user';
      if (payload.username) user.telegramUsername = String(payload.username);
      if (payload.photo_url) user.telegramPhotoUrl = String(payload.photo_url);
      await upsertUser(env, user);
    }
    return finishUserLoginResponse(c, env, user);
  });

  app.post('/telegram-bot-link', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const botUsername = resolveTelegramBotUsername(env);
    const botToken = resolveTelegramBotToken(env);
    if (!settings.authSettings.telegramEnabled || !botToken || !botUsername) {
      return c.json({ ok: false, error: 'ربات تلگرام هنوز در پنل مدیریت تنظیم نشده است.' }, 400);
    }
    const code = randomId('tg_');
    tgBotLoginCodes.set(code, { createdAt: Date.now() });
    return c.json({
      ok: true,
      code,
      deepLink: `https://t.me/${botUsername}?start=login_${code}`,
      botUsername,
    });
  });

  app.get('/telegram-bot-link/:code', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const code = c.req.param('code');
    const rec = tgBotLoginCodes.get(code);
    if (!rec || rec.bindUserId || Date.now() - rec.createdAt > 10 * 60_000) {
      return c.json({ ok: false, status: 'expired' }, 404);
    }
    if (!rec.telegramId) {
      return c.json({ ok: true, status: 'pending' });
    }
    const isOwnerTg = isOwnerTelegramId(rec.telegramId, env);
    const cfIds = getCloudflareOwnerTelegramIds(env);
    let user = findUserByTelegramId(rec.telegramId);
    const now = new Date().toISOString();
    if (!user) {
      user = {
        id: randomId('usr_'),
        email: null,
        username: rec.telegramUsername || null,
        displayName: rec.firstName || rec.telegramUsername || `TG_${rec.telegramId}`,
        passwordHash: null,
        role: isOwnerTg ? 'owner' : 'user',
        isBlocked: false,
        authProvider: 'telegram',
        emailVerified: false,
        telegramId: rec.telegramId,
        telegramUsername: rec.telegramUsername || null,
        telegramPhotoUrl: rec.photoUrl || null,
        primaryWallet: null,
        linkedEvmWallet: null,
        linkedSolanaWallet: null,
        linkedTronWallet: null,
        totpEnabled: false,
        totpSecret: null,
        tokenVersion: 1,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      };
      await upsertUser(env, user);
    } else {
      if (isOwnerTg && user.role !== 'owner') user.role = 'owner';
      else if (cfIds.length > 0 && !isOwnerTg && user.role === 'owner') user.role = 'user';
      if (rec.telegramUsername) user.telegramUsername = rec.telegramUsername;
      await upsertUser(env, user);
    }
    tgBotLoginCodes.delete(code);
    return finishUserLoginResponse(c, env, user);
  });

  // Web3 Wallet Sign-In (Nonce + Cryptographic Signature)
  app.post('/wallet/nonce', async (c) => {
    if (!checkAuthRateLimit(`wnonce:${getClientIp(c)}`, 30, 5 * 60_000)) {
      return c.json({ ok: false, error: 'تعداد درخواست چالش کیف‌پول زیاد است.' }, 429);
    }
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    if (!settings.authSettings.walletAuthEnabled) {
      return c.json({ ok: false, error: 'ورود با کیف‌پول غیرفعال شده است.' }, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as { walletAddress?: string };
    const addr = (body.walletAddress || '').trim();
    if (!addr) return c.json({ ok: false, error: 'آدرس کیف‌پول الزامی است.' }, 400);
    try {
      const challenge = issueWalletAuthChallenge({
        walletAddress: addr,
        domain: new URL(c.req.url).host,
        purpose: 'ownership',
      });
      return c.json({ ok: true, challenge });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Invalid wallet address' }, 400);
    }
  });

  app.post('/wallet/verify', async (c) => {
    if (!checkAuthRateLimit(`wverify:${getClientIp(c)}`, 20, 10 * 60_000)) {
      return c.json({ ok: false, error: 'تعداد تلاش‌های احراز امضا زیاد است.' }, 429);
    }
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    if (!settings.authSettings.walletAuthEnabled) {
      return c.json({ ok: false, error: 'ورود با کیف‌پول غیرفعال شده است.' }, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      walletAddress?: string;
      signature?: string;
      nonce?: string;
      provider?: string;
    };
    if (!body.walletAddress || !body.signature || !body.nonce) {
      return c.json({ ok: false, error: 'اطلاعات امضای کیف‌پول ناقص است.' }, 400);
    }
    try {
      const verified = await verifyWalletAuthSignature({
        walletAddress: body.walletAddress,
        signature: body.signature,
        nonce: body.nonce,
        provider: body.provider,
      });
      if (!verified.ok) {
        return c.json({ ok: false, error: verified.error || 'امضای کیف‌پول تایید نشد.' }, 401);
      }
      const verifiedAddress = verified.record.walletAddress;
      let user = findUserByWallet(verifiedAddress);
      const now = new Date().toISOString();
      if (!user) {
        user = {
          id: randomId('usr_'),
          email: null,
          username: null,
          displayName: `${verifiedAddress.slice(0, 6)}...${verifiedAddress.slice(-4)}`,
          passwordHash: null,
          role: 'user',
          isBlocked: false,
          authProvider: 'wallet',
          emailVerified: false,
          telegramId: null,
          telegramUsername: null,
          telegramPhotoUrl: null,
          primaryWallet: verifiedAddress,
          linkedEvmWallet: null,
          linkedSolanaWallet: null,
          linkedTronWallet: null,
          totpEnabled: false,
          totpSecret: null,
          tokenVersion: 1,
          lastLoginAt: now,
          createdAt: now,
          updatedAt: now,
        };
        assignWalletSlot(user, verifiedAddress);
        await upsertUser(env, user);
      } else {
        assignWalletSlot(user, verifiedAddress);
        await upsertUser(env, user);
      }
      return finishUserLoginResponse(c, env, user);
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'امضای کیف‌پول تایید نشد.' }, 401);
    }
  });

  // Google Authenticator (TOTP 2FA)
  app.post('/2fa/verify-login', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const body = (await c.req.json().catch(() => ({}))) as { challengeToken?: string; code?: string };
    const payload = await verifyJwt(body.challengeToken || '', getAuthSecret(env));
    if (!payload || payload.purpose !== '2fa_challenge') {
      return c.json({ ok: false, error: 'نشست تایید دوعاملی منقضی شده است. دوباره وارد شوید.' }, 401);
    }
    const user = getUserById(payload.sub);
    if (!user || !user.totpEnabled || !user.totpSecret) {
      return c.json({ ok: false, error: 'تایید دوعاملی برای این کاربر یافت نشد.' }, 400);
    }
    const valid = await verifyTotpCode(user.totpSecret, body.code || '');
    if (!valid) {
      return c.json({ ok: false, error: 'کد ۶ رقمی Google Authenticator اشتباه است.' }, 401);
    }
    user.lastLoginAt = new Date().toISOString();
    await upsertUser(env, user);
    const token = await issueAuthSessionToken(c, user);
    return c.json({ ok: true, token, user: sanitizeUserForClient(user) });
  });

  app.get('/2fa/status', requireAuth, async (c) => {
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    return c.json({ ok: true, enabled: user.totpEnabled });
  });

  app.post('/2fa/setup', requireAuth, async (c) => {
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const secret = generateTotpSecret();
    user.totpSecret = secret;
    user.totpEnabled = false;
    await upsertUser(c.env ?? {}, user);
    const accountName = user.email || user.username || user.telegramUsername || user.primaryWallet || user.id;
    const otpauthUri = buildTotpOtpAuthUri({
      issuer: 'Dollarino Wallet',
      accountName,
      secret,
    });
    return c.json({ ok: true, secret, otpauthUri });
  });

  app.post('/2fa/enable', requireAuth, async (c) => {
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    if (!user.totpSecret) {
      return c.json({ ok: false, error: 'ابتدا کلید راه‌اندازی 2FA را ایجاد کنید.' }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { code?: string };
    const valid = await verifyTotpCode(user.totpSecret, body.code || '');
    if (!valid) {
      return c.json({ ok: false, error: 'کد ۶ رقمی معتبر نیست.' }, 400);
    }
    user.totpEnabled = true;
    await upsertUser(c.env ?? {}, user);
    return c.json({ ok: true, enabled: true, user: sanitizeUserForClient(user) });
  });

  app.post('/2fa/disable', requireAuth, async (c) => {
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    if (!user.totpEnabled || !user.totpSecret) {
      return c.json({ ok: false, error: 'تایید دوعاملی فعال نیست.' }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { code?: string };
    const valid = await verifyTotpCode(user.totpSecret, body.code || '');
    if (!valid) {
      return c.json({ ok: false, error: 'کد ۶ رقمی نادرست است.' }, 400);
    }
    user.totpEnabled = false;
    user.totpSecret = null;
    await upsertUser(c.env ?? {}, user);
    return c.json({ ok: true, enabled: false, user: sanitizeUserForClient(user) });
  });

  // Telegram-Style Profile Read & Update (displayName, @username, bio, DM trade alerts, referral link)
  app.get('/profile', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const tgKey = user.telegramId ? user.telegramId : `web_${user.id}`;
    const prefs = getOrCreateTelegramChatPrefs(tgKey);
    const botUsername = resolveTelegramBotUsername(env);
    return c.json({
      ok: true,
      user: sanitizeUserForClient(user),
      profilePrefs: {
        referralCode: prefs.referralCode,
        referralCount: prefs.referralCount || 0,
        referralLink: botUsername ? `https://t.me/${botUsername}?start=ref_${prefs.referralCode}` : null,
        dmTradeAlerts: prefs.dmTradeAlerts,
        uiMode: prefs.uiMode,
        botUsername: botUsername || null,
        ownerSecretMatched: user.telegramId ? isOwnerTelegramId(user.telegramId, env) : false,
      },
    });
  });

  app.patch('/profile', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const body = (await c.req.json().catch(() => ({}))) as {
      displayName?: string;
      username?: string;
      bio?: string;
      dmTradeAlerts?: boolean;
      uiMode?: 'simple' | 'pro';
    };
    if (typeof body.displayName === 'string' && body.displayName.trim()) {
      user.displayName = body.displayName.trim().slice(0, 48);
    }
    if (typeof body.username === 'string') {
      const cleanUn = body.username.trim().replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 32);
      if (cleanUn) {
        const conflict = findUserByUsername(cleanUn);
        if (conflict && conflict.id !== user.id) {
          return c.json({ ok: false, error: 'این نام کاربری قبلاً انتخاب شده است.' }, 409);
        }
        user.username = cleanUn;
      } else {
        user.username = null;
      }
    }
    if (typeof body.bio === 'string') {
      user.bio = body.bio.trim().slice(0, 140) || null;
    }
    await upsertUser(env, user);

    const tgKey = user.telegramId ? user.telegramId : `web_${user.id}`;
    const prefs = getOrCreateTelegramChatPrefs(tgKey);
    if (typeof body.dmTradeAlerts === 'boolean') prefs.dmTradeAlerts = body.dmTradeAlerts;
    if (body.uiMode === 'simple' || body.uiMode === 'pro') prefs.uiMode = body.uiMode;
    saveTelegramChatPrefs(prefs);
    const botUsername = resolveTelegramBotUsername(env);

    return c.json({
      ok: true,
      user: sanitizeUserForClient(user),
      profilePrefs: {
        referralCode: prefs.referralCode,
        referralCount: prefs.referralCount || 0,
        referralLink: botUsername ? `https://t.me/${botUsername}?start=ref_${prefs.referralCode}` : null,
        dmTradeAlerts: prefs.dmTradeAlerts,
        uiMode: prefs.uiMode,
        botUsername: botUsername || null,
        ownerSecretMatched: user.telegramId ? isOwnerTelegramId(user.telegramId, env) : false,
      },
    });
  });

  // Wallet-Signup & Account Completion: Bind/Verify Email via OTP on currently logged-in user
  app.post('/profile/email-otp/send', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    if (!checkAuthRateLimit(`prof-otp:${user.id}`, 6, 10 * 60_000)) {
      return c.json({ ok: false, error: 'درخواست کد تایید بیش از حد مجاز است.' }, 429);
    }
    await ensurePlatformHydrated(env);
    const settings = getPlatformSettings();
    const body = (await c.req.json().catch(() => ({}))) as { email?: string };
    const email = (body.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return c.json({ ok: false, error: 'لطفاً یک آدرس جیمیل / ایمیل معتبر وارد کنید.' }, 400);
    }
    const conflict = findUserByEmail(email);
    if (conflict && conflict.id !== user.id) {
      return c.json({ ok: false, error: 'این ایمیل قبلاً روی حساب دیگری ثبت شده است.' }, 409);
    }
    const { code } = await createEmailOtp(env, email, 'verify_email');
    const delivery = await sendOtpEmail({ email, code, settings });
    return c.json({ ok: true, mode: delivery.mode, previewCode: delivery.previewCode, detail: delivery.detail });
  });

  app.post('/profile/email-otp/verify', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const body = (await c.req.json().catch(() => ({}))) as { email?: string; code?: string };
    const email = (body.email || '').trim().toLowerCase();
    const code = (body.code || '').trim();
    if (!email || !code) return c.json({ ok: false, error: 'ایمیل و کد ۶ رقمی الزامی است.' }, 400);
    const conflict = findUserByEmail(email);
    if (conflict && conflict.id !== user.id) {
      return c.json({ ok: false, error: 'این ایمیل قبلاً روی حساب دیگری ثبت شده است.' }, 409);
    }
    const check = await verifyEmailOtp(env, email, code);
    if (!check.ok) return c.json({ ok: false, error: check.error || 'کد تایید معتبر نیست.' }, 400);
    user.email = email;
    user.emailVerified = true;
    await upsertUser(env, user);
    return c.json({ ok: true, user: sanitizeUserForClient(user) });
  });

  // Set or update recovery password (+ optional username) on wallet/telegram/OTP accounts
  app.post('/profile/set-password', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const body = (await c.req.json().catch(() => ({}))) as {
      currentPassword?: string;
      newPassword?: string;
      username?: string;
    };
    const nextPass = (body.newPassword || '').trim();
    if (nextPass.length < 8) {
      return c.json({ ok: false, error: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' }, 400);
    }
    if (user.passwordHash) {
      const ok = await verifyPassword((body.currentPassword || '').trim(), user.passwordHash);
      if (!ok) {
        return c.json({ ok: false, error: 'رمز عبور فعلی اشتباه است.' }, 401);
      }
    }
    if (typeof body.username === 'string' && body.username.trim()) {
      const cleanUn = body.username.trim().replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 32);
      if (cleanUn) {
        const conflict = findUserByUsername(cleanUn);
        if (conflict && conflict.id !== user.id) {
          return c.json({ ok: false, error: 'این نام کاربری قبلاً انتخاب شده است.' }, 409);
        }
        user.username = cleanUn;
      }
    }
    user.passwordHash = await hashPassword(nextPass);
    await upsertUser(env, user);
    return c.json({ ok: true, user: sanitizeUserForClient(user) });
  });

  // Bind Telegram account to an existing logged-in Web/Wallet user via 1-click Bot deep link
  app.post('/profile/telegram-link/start', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    await ensurePlatformHydrated(env);
    const botUsername = resolveTelegramBotUsername(env);
    const botToken = resolveTelegramBotToken(env);
    if (!botToken || !botUsername) {
      return c.json({ ok: false, error: 'ربات تلگرام هنوز در تنظیمات پیکربندی نشده است.' }, 400);
    }
    const code = randomId('tgb_');
    tgBotLoginCodes.set(code, { createdAt: Date.now(), bindUserId: user.id });
    return c.json({
      ok: true,
      code,
      deepLink: `https://t.me/${botUsername}?start=connect_${code}`,
      botUsername,
    });
  });

  app.get('/profile/telegram-link/poll/:code', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const code = (c.req.param('code') || '').trim();
    if (!code) return c.json({ ok: false, status: 'expired' }, 404);
    const rec = tgBotLoginCodes.get(code);
    if (!rec || Date.now() - rec.createdAt > 10 * 60_000 || rec.bindUserId !== user.id) {
      return c.json({ ok: false, status: 'expired' }, 404);
    }
    if (!rec.telegramId) return c.json({ ok: true, status: 'pending' });
    const tgId = rec.telegramId;
    const conflict = findUserByTelegramId(tgId);
    if (conflict && conflict.id !== user.id) {
      tgBotLoginCodes.delete(code);
      return c.json({ ok: false, error: 'این اکانت تلگرام قبلاً به حساب دیگری متصل شده است.' }, 409);
    }
    user.telegramId = tgId;
    if (rec.telegramUsername) user.telegramUsername = rec.telegramUsername;
    if (rec.photoUrl) user.telegramPhotoUrl = rec.photoUrl;
    if (isOwnerTelegramId(tgId, env)) user.role = 'owner';
    await upsertUser(env, user);
    tgBotLoginCodes.delete(code);
    return c.json({ ok: true, status: 'linked', user: sanitizeUserForClient(user) });
  });

  // Link wallet to currently logged-in user (persists across devices & Telegram)
  app.post('/link-wallet', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const body = (await c.req.json().catch(() => ({}))) as {
      walletAddress?: string;
      signature?: string;
      nonce?: string;
      provider?: string;
      setAsPrimary?: boolean;
    };
    const addr = (body.walletAddress || '').trim();
    if (!isValidEvmAddress(addr) && !isValidSolanaAddress(addr) && !isValidTronAddress(addr)) {
      return c.json({ ok: false, error: 'آدرس کیف‌پول معتبر نیست.' }, 400);
    }
    const existingOwner = findUserByWallet(addr);
    if (existingOwner && existingOwner.id !== user.id) {
      if (!body.signature || !body.nonce) {
        return c.json(
          { ok: false, error: 'این کیف‌پول به حساب دیگری متصل است؛ برای انتقال، تایید امضای کیف‌پول لازم است.' },
          409
        );
      }
      const sigCheck = await verifyWalletAuthSignature({
        walletAddress: addr,
        signature: body.signature,
        nonce: body.nonce,
        provider: body.provider,
      });
      if (!sigCheck.ok) {
        return c.json({ ok: false, error: sigCheck.error || 'امضای کیف‌پول تایید نشد.' }, 401);
      }
    } else if (body.signature && body.nonce) {
      const sigCheck = await verifyWalletAuthSignature({
        walletAddress: addr,
        signature: body.signature,
        nonce: body.nonce,
        provider: body.provider,
      });
      if (!sigCheck.ok) {
        return c.json({ ok: false, error: sigCheck.error || 'امضای کیف‌پول تایید نشد.' }, 401);
      }
    }
    if (body.setAsPrimary !== false) {
      user.primaryWallet = addr;
    }
    assignWalletSlot(user, addr);
    await upsertUser(env, user);
    return c.json({ ok: true, user: sanitizeUserForClient(user) });
  });

  // Delete Account permanently
  app.delete('/account', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const body = (await c.req.json().catch(() => ({}))) as { confirmText?: string };
    if ((body.confirmText || '').trim().toUpperCase() !== 'DELETE') {
      return c.json({ ok: false, error: 'برای حذف دائمی حساب، عبارت DELETE را وارد کنید.' }, 400);
    }
    if (user.role === 'owner') {
      return c.json(
        {
          ok: false,
          error: 'حساب مالک اصلی سایت قابل حذف نیست. برای حفظ دسترسی مدیریت، ابتدا نقش را منتقل کنید.',
        },
        400
      );
    }
    await recordAuditLog(env, {
      actorUserId: user.id,
      actorLabel: user.email || user.username || user.id,
      action: 'USER_SELF_DELETED',
      targetId: user.id,
      detailJson: null,
    });
    await deleteUserById(env, user.id);
    clearAuthSessionCookie(c);
    return c.json({ ok: true, deleted: true });
  });

  return app;
}
