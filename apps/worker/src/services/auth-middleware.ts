import type { Context, Next } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Env } from '../env.js';
import {
  ensurePlatformHydrated,
  getUserById,
  type UserRecord,
} from '../db/platform-store.js';
import { signJwt, verifyJwt } from './crypto-utils.js';

export const SESSION_COOKIE_NAME = 'dollarino_auth_session';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const FALLBACK_DEV_SECRET = 'dollarino_v3_session_signing_secret_change_in_prod';

export function getAuthSecret(env: Env): string {
  return (env.VAULT_ENCRYPTION_SECRET || '').trim() || FALLBACK_DEV_SECRET;
}

export function extractBearerOrCookieToken(c: Context): string | null {
  const auth = c.req.header('Authorization') || '';
  if (auth.startsWith('Bearer ')) {
    const tok = auth.slice(7).trim();
    if (tok) return tok;
  }
  const cookieTok = getCookie(c, SESSION_COOKIE_NAME);
  return cookieTok?.trim() || null;
}

export async function resolveSessionUser(c: Context<{ Bindings: Env }>): Promise<UserRecord | null> {
  await ensurePlatformHydrated(c.env ?? {});
  const token = extractBearerOrCookieToken(c);
  if (!token) return null;
  const payload = await verifyJwt(token, getAuthSecret(c.env ?? {}));
  if (!payload || payload.purpose !== 'session') return null;
  const user = getUserById(payload.sub);
  if (!user || user.isBlocked) return null;
  if (user.tokenVersion !== payload.tv) return null;
  return user;
}

export async function requireAuth(
  c: Context<{ Bindings: Env }>,
  next: Next
): Promise<Response | void> {
  const user = await resolveSessionUser(c);
  if (!user) {
    return c.json({ ok: false, error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' }, 401);
  }
  await next();
}

export async function requireAdmin(
  c: Context<{ Bindings: Env }>,
  next: Next
): Promise<Response | void> {
  const user = await resolveSessionUser(c);
  if (!user) {
    return c.json({ ok: false, error: 'احراز هویت مدیر الزامی است.' }, 401);
  }
  if (user.role !== 'admin' && user.role !== 'owner') {
    return c.json({ ok: false, error: 'دسترسی فقط برای مدیر کل یا ادمین سایت مجاز است.' }, 403);
  }
  await next();
}

export async function issueAuthSessionToken(
  c: Context<{ Bindings: Env }>,
  user: UserRecord
): Promise<string> {
  const token = await signJwt(
    {
      sub: user.id,
      role: user.role,
      tv: user.tokenVersion,
      purpose: 'session',
    },
    getAuthSecret(c.env ?? {}),
    SESSION_TTL_SECONDS
  );

  const forwardedProto = (c.req.header('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const isSecure = forwardedProto === 'https' || c.req.url.startsWith('https://');
  setCookie(c, SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: isSecure ? 'None' : 'Lax',
    secure: isSecure,
    maxAge: SESSION_TTL_SECONDS,
  });

  return token;
}

export function clearAuthSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
}
