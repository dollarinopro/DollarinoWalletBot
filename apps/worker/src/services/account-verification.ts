import type { D1Database } from '@cloudflare/workers-types';
import { decryptVaultJson } from '../crypto.js';
import type { Env } from '../env.js';
import { getBatchSystemSettings, getCachedSystemSetting } from './settings-cache.js';

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'mailinator.net',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  '10minutemail.com',
  '10minutemail.net',
  '10minmail.com',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'sharklasers.com',
  'yopmail.com',
  'yopmail.fr',
  'trashmail.com',
  'trashmail.net',
  'getnada.com',
  'nada.email',
  'mohmal.com',
  'dispostable.com',
  'maildrop.cc',
  'throwawaymail.com',
  'mintemail.com',
  'fakeinbox.com',
  'mailnesia.com',
  'inboxbear.com',
  'burnermail.io',
  'emailondeck.com',
  'moakt.com',
]);

export function isPseudoLocalEmail(email: string | null | undefined): boolean {
  const e = String(email || '').trim().toLowerCase();
  if (!e || !e.includes('@')) return true;
  return (
    e.endsWith('.local') ||
    e.endsWith('@dollarino.app') ||
    e.endsWith('@telegram.dollarino.local') ||
    e.endsWith('@wallet.dollarino.local')
  );
}

export function isDisposableEmailDomain(email: string | null | undefined): boolean {
  const e = String(email || '').trim().toLowerCase();
  const atIdx = e.lastIndexOf('@');
  if (atIdx < 1) return false;
  const domain = e.slice(atIdx + 1).trim();
  if (!domain) return false;
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith('.' + blocked)) return true;
  }
  return false;
}

export function isValidPersonalEmailFormat(email: string): boolean {
  const e = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 160;
}

export function maskPhoneDisplay(phone: string | null | undefined): string | null {
  const clean = String(phone || '').trim();
  if (!clean) return null;
  if (clean.length <= 6) return clean;
  return `${clean.slice(0, 4)}***${clean.slice(-3)}`;
}

export interface EmailDeliveryConfig {
  configured: boolean;
  provider: 'resend' | 'webhook' | 'none';
  fromAddress: string;
  resendApiKey?: string;
  webhookUrl?: string;
  webhookSecret?: string;
}

export async function resolveEmailDeliveryConfig(env: Env): Promise<EmailDeliveryConfig> {
  const s = await getBatchSystemSettings(env.DB, [
    'email_provider',
    'email_from_address',
    'resend_api_key',
    'resend_api_key_enc',
    'email_webhook_url',
    'email_webhook_secret',
  ]);
  const fromAddress =
    (s.get('email_from_address') || env.EMAIL_FROM_ADDRESS || 'Dollarino <noreply@dollarino.app>').trim() ||
    'Dollarino <noreply@dollarino.app>';

  let resendKey = (env.RESEND_API_KEY || s.get('resend_api_key') || '').trim();
  if (!resendKey) {
    const enc = (s.get('resend_api_key_enc') || '').trim();
    if (enc && env.MASTER_ENCRYPTION_KEY) {
      try {
        const parsed = await decryptVaultJson<{ apiKey?: string }>(enc, env.MASTER_ENCRYPTION_KEY);
        resendKey = (parsed?.apiKey || '').trim();
      } catch {
        resendKey = '';
      }
    }
  }

  const webhookUrl = (env.EMAIL_WEBHOOK_URL || s.get('email_webhook_url') || '').trim();
  const webhookSecret = (env.EMAIL_WEBHOOK_SECRET || s.get('email_webhook_secret') || '').trim();
  const explicitProvider = (s.get('email_provider') || '').trim().toLowerCase();

  if (resendKey && (explicitProvider !== 'webhook' || !webhookUrl)) {
    return {
      configured: true,
      provider: 'resend',
      fromAddress,
      resendApiKey: resendKey,
    };
  }
  if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
    return {
      configured: true,
      provider: 'webhook',
      fromAddress,
      webhookUrl,
      webhookSecret: webhookSecret || undefined,
    };
  }
  return {
    configured: false,
    provider: 'none',
    fromAddress,
  };
}

export async function sendEmailMessage(
  env: Env,
  params: { to: string; subject: string; html: string; text: string }
): Promise<{ ok: boolean; provider: string; error?: string }> {
  const cfg = await resolveEmailDeliveryConfig(env);
  if (!cfg.configured) {
    return { ok: false, provider: 'none', error: 'EMAIL_DELIVERY_NOT_CONFIGURED' };
  }

  try {
    if (cfg.provider === 'resend' && cfg.resendApiKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.fromAddress,
          to: [params.to],
          subject: params.subject,
          html: params.html,
          text: params.text,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return { ok: false, provider: 'resend', error: `Resend HTTP ${res.status}: ${errBody.slice(0, 160)}` };
      }
      return { ok: true, provider: 'resend' };
    }

    if (cfg.provider === 'webhook' && cfg.webhookUrl) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.webhookSecret) headers.Authorization = `Bearer ${cfg.webhookSecret}`;
      const res = await fetch(cfg.webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          from: cfg.fromAddress,
          to: params.to,
          subject: params.subject,
          html: params.html,
          text: params.text,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return { ok: false, provider: 'webhook', error: `Webhook HTTP ${res.status}` };
      }
      return { ok: true, provider: 'webhook' };
    }
  } catch (err) {
    return { ok: false, provider: cfg.provider, error: err instanceof Error ? err.message : 'Email send error' };
  }

  return { ok: false, provider: 'none', error: 'EMAIL_DELIVERY_NOT_CONFIGURED' };
}

export async function hashOtpCode(userId: string, code: string, secret?: string): Promise<string> {
  const cleanSecret = typeof secret === 'string' ? secret.trim() : '';
  if (cleanSecret.length < 16) {
    throw new Error('SESSION_JWT_SECRET must be configured for OTP hashing');
  }
  const payload = `${userId}:${code.trim()}:${cleanSecret.slice(0, 32)}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0]! % 900000));
}

export interface LiveAccountVerificationStatus {
  verified: boolean;
  required: boolean;
  isPrivileged: boolean;
  emailVerified: boolean;
  emailIsPseudo: boolean;
  emailAddress: string | null;
  emailOtpConfigured: boolean;
  googleConfigured: boolean;
  telegramLinked: boolean;
  phoneVerified: boolean;
  telegramPhoneVerified: boolean;
  phoneNumberMasked: string | null;
  trustWalletConnected: boolean;
  trustWalletVerified: boolean;
  satisfiedMethods: Array<'email' | 'google' | 'telegram_phone' | 'wallet_signature'>;
  pendingMethods: Array<'email_otp' | 'telegram_phone' | 'wallet_signature'>;
  botUsername: string;
}

export async function getLiveAccountVerificationStatus(
  env: Env,
  userId: string
): Promise<LiveAccountVerificationStatus> {
  const [userRow, settings, emailCfg] = await Promise.all([
    env.DB.prepare(
      `SELECT id, email, role, auth_provider, google_sub, telegram_id,
              COALESCE(phone_verified, 0) as phone_verified, phone_number,
              COALESCE(email_verified, 0) as email_verified,
              trust_wallet_address, trust_wallet_tron, trust_wallet_solana, trust_wallet_ton,
              COALESCE(trust_wallet_verified, 0) as trust_wallet_verified
       FROM users WHERE id = ? LIMIT 1`
    )
      .bind(userId)
      .first<{
        id: string;
        email: string;
        role: string | null;
        auth_provider: string | null;
        google_sub: string | null;
        telegram_id: string | null;
        phone_verified: number;
        phone_number: string | null;
        email_verified?: number;
        trust_wallet_address: string | null;
        trust_wallet_tron: string | null;
        trust_wallet_solana: string | null;
        trust_wallet_ton: string | null;
        trust_wallet_verified: number;
      }>()
      .catch(async () => {
        // Fallback query if a partial test DB did not apply 0057
        return env.DB.prepare(
          `SELECT id, email, role, auth_provider, google_sub, telegram_id,
                  COALESCE(phone_verified, 0) as phone_verified, phone_number,
                  trust_wallet_address, trust_wallet_tron, trust_wallet_solana, trust_wallet_ton,
                  COALESCE(trust_wallet_verified, 0) as trust_wallet_verified
           FROM users WHERE id = ? LIMIT 1`
        )
          .bind(userId)
          .first<{
            id: string;
            email: string;
            role: string | null;
            auth_provider: string | null;
            google_sub: string | null;
            telegram_id: string | null;
            phone_verified: number;
            phone_number: string | null;
            email_verified?: number;
            trust_wallet_address: string | null;
            trust_wallet_tron: string | null;
            trust_wallet_solana: string | null;
            trust_wallet_ton: string | null;
            trust_wallet_verified: number;
          }>()
          .catch(() => null);
      }),
    getBatchSystemSettings(env.DB, [
      'require_live_account_verification',
      'bot_username',
      'google_client_id',
      'google_client_secret',
    ]),
    resolveEmailDeliveryConfig(env),
  ]);

  const required = settings.get('require_live_account_verification') !== 'false';
  const botUsername = (settings.get('bot_username') || '').trim().replace(/^@/, '');
  const googleConfigured = Boolean(
    (env.GOOGLE_CLIENT_ID || settings.get('google_client_id') || '').trim() &&
      (env.GOOGLE_CLIENT_SECRET || settings.get('google_client_secret') || '').trim()
  );

  const role = String(userRow?.role || '').toLowerCase();
  const isPrivileged = role === 'owner' || role === 'admin';
  const googleVerified = Boolean(userRow?.google_sub || userRow?.auth_provider === 'google');
  const emailVerified = Boolean(Number(userRow?.email_verified || 0) === 1 || googleVerified);
  const emailIsPseudo = isPseudoLocalEmail(userRow?.email);
  const telegramLinked = Boolean(userRow?.telegram_id);
  const phoneVerified = Number(userRow?.phone_verified || 0) === 1;
  const telegramPhoneVerified = Boolean(telegramLinked && phoneVerified);
  const trustWalletConnected = Boolean(
    userRow?.trust_wallet_address ||
      userRow?.trust_wallet_tron ||
      userRow?.trust_wallet_solana ||
      userRow?.trust_wallet_ton
  );
  const trustWalletVerified = Number(userRow?.trust_wallet_verified || 0) === 1;

  const satisfiedMethods: LiveAccountVerificationStatus['satisfiedMethods'] = [];
  if (googleVerified) satisfiedMethods.push('google');
  if (emailVerified) satisfiedMethods.push('email');
  if (telegramPhoneVerified) satisfiedMethods.push('telegram_phone');
  if (trustWalletVerified) satisfiedMethods.push('wallet_signature');

  const pendingMethods: LiveAccountVerificationStatus['pendingMethods'] = [];
  if (!emailVerified) pendingMethods.push('email_otp');
  if (!telegramPhoneVerified) pendingMethods.push('telegram_phone');
  if (!trustWalletVerified) pendingMethods.push('wallet_signature');

  const verified = Boolean(isPrivileged || !required || emailVerified || telegramPhoneVerified || trustWalletVerified);

  return {
    verified,
    required,
    isPrivileged,
    emailVerified,
    emailIsPseudo,
    emailAddress: emailIsPseudo ? null : userRow?.email || null,
    emailOtpConfigured: emailCfg.configured,
    googleConfigured,
    telegramLinked,
    phoneVerified,
    telegramPhoneVerified,
    phoneNumberMasked: maskPhoneDisplay(userRow?.phone_number),
    trustWalletConnected,
    trustWalletVerified,
    satisfiedMethods,
    pendingMethods,
    botUsername,
  };
}

export async function enforceLiveVerificationOrFail(
  env: Env,
  userId: string
): Promise<
  | { ok: true; status: LiveAccountVerificationStatus }
  | {
      ok: false;
      code: 'LIVE_VERIFICATION_REQUIRED';
      status: LiveAccountVerificationStatus;
      errorFa: string;
      errorEn: string;
    }
> {
  const status = await getLiveAccountVerificationStatus(env, userId);
  if (status.verified) {
    return { ok: true, status };
  }
  return {
    ok: false,
    code: 'LIVE_VERIFICATION_REQUIRED',
    status,
    errorFa:
      'برای شروع معامله با پول واقعی (LIVE)، ابتدا هویت حساب خود را تایید کنید: ۱) تایید ایمیل/جیمیل با کد ۶ رقمی، ۲) اتصال تلگرام + تایید شماره تماس با ربات، یا ۳) امضای مالکیت کیف‌پول شخصی. (حساب دمو $10,000 همیشه آزاد و رایگان است!)',
    errorEn:
      'Verify your account before real-money LIVE trading: confirm your email OTP code, link Telegram + verify phone via bot, or sign wallet ownership. (Free $10,000 Demo remains unlocked!)',
  };
}

/**
 * Anti-Sybil guard on the "First 3 Profitable Live Trades 0% Fee" promotion:
 * Prevents multi-account farming by checking if the same verified identity
 * (signed wallet address, Telegram ID, or verified phone number) already
 * consumed free live trades on a different account.
 */
export async function hasIdentityUsedFreeLiveTrades(db: D1Database, userId: string): Promise<boolean> {
  const me = await db
    .prepare(
      `SELECT telegram_id, phone_number, phone_verified, trust_wallet_address, COALESCE(trust_wallet_verified, 0) as trust_wallet_verified
       FROM users WHERE id = ? LIMIT 1`
    )
    .bind(userId)
    .first<{
      telegram_id: string | null;
      phone_number: string | null;
      phone_verified: number;
      trust_wallet_address: string | null;
      trust_wallet_verified: number;
    }>()
    .catch(() => null);

  if (!me) return false;
  const clauses: string[] = [];
  const binds: unknown[] = [userId];

  if (me.telegram_id) {
    clauses.push('u.telegram_id = ?');
    binds.push(me.telegram_id);
  }
  if (me.phone_verified === 1 && me.phone_number) {
    clauses.push('(u.phone_verified = 1 AND u.phone_number = ?)');
    binds.push(me.phone_number);
  }
  if (me.trust_wallet_verified === 1 && me.trust_wallet_address) {
    clauses.push('(COALESCE(u.trust_wallet_verified, 0) = 1 AND LOWER(u.trust_wallet_address) = LOWER(?))');
    binds.push(me.trust_wallet_address);
  }

  if (clauses.length === 0) return false;

  const duplicateLedger = await db
    .prepare(
      `SELECT 1 FROM server_fee_ledger sfl
       JOIN users u ON u.id = sfl.user_id
       WHERE u.id != ?
         AND (${clauses.join(' OR ')})
         AND sfl.realized_pnl_usd > 0
       LIMIT 1`
    )
    .bind(...binds)
    .first()
    .catch(() => null);

  return Boolean(duplicateLedger);
}

export async function isRequireLiveVerificationEnabled(db: D1Database): Promise<boolean> {
  const v = await getCachedSystemSetting(db, 'require_live_account_verification', 'true').catch(() => 'true');
  return v !== 'false';
}
