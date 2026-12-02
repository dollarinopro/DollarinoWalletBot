import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { createTestMiniflare, type MiniflareInstance } from './helpers/miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureUserDefaults } from '../auth.js';
import {
  decryptVaultJson,
  encryptVaultJson,
  resolveCardHmacSecret,
  signJwt,
  verifyJwt,
} from '../crypto.js';
import type { Env } from '../env.js';
import worker from '../index.js';
import { hashOtpCode } from '../services/account-verification.js';
import { splitSqlStatements } from './helpers/split-sql.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const TEST_JWT_SECRET = 'test-jwt-secret-key-min-32-chars-for-sec10-audit';
const TEST_MASTER_KEY = 'test-master-key-32-chars-min-sec10-audit-key!!';

let mf: MiniflareInstance;
let rawDb: D1Database;


function makeEnv(): Env {
  return {
    DB: rawDb,
    TRADING_BOT_DO: {
      idFromName: () => ({ toString: () => 'global-coordinator' } as DurableObjectId),
      get: () =>
        ({
          fetch: async () => new Response('{"ok":true}', { status: 200 }),
        }) as unknown as DurableObjectStub,
    } as unknown as DurableObjectNamespace,
    SESSION_JWT_SECRET: TEST_JWT_SECRET,
    MASTER_ENCRYPTION_KEY: TEST_MASTER_KEY,
    PUBLIC_WEB_URL: 'https://dollarino.pages.dev',
    ALLOW_LIVE_TRADING: 'true',
  };
}

describe('Section 10: Fail-Closed Crypto, Security Headers, Relay Guards, Android & Extension Surface Parity', () => {
  beforeAll(async () => {
    mf = createTestMiniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: { DB: 'test-sec10-db' },
    });
    rawDb = await mf.getD1Database('DB');

    const migrationsDir = path.join(root, 'migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      for (const stmt of splitSqlStatements(sql)) {
        await rawDb.prepare(stmt).run();
      }
    }

    await rawDb
      .prepare(
        `INSERT INTO users (id, email, username, password_hash, role, auth_provider, profile_completed, has_custom_password, email_verified, phone_verified, referral_code, wallet_balance_usdt)
         VALUES ('usr_sec10_user', 'sec10@dollarino.test', 'sec10_user', 'hash', 'user', 'email', 1, 1, 1, 1, 'DLRSEC10', 100)`
      )
      .run();
    await ensureUserDefaults(rawDb, 'usr_sec10_user');
  });

  afterAll(async () => {
    await mf?.dispose();
  });

  it('fails closed when JWT, AES vault, card HMAC, or OTP secrets are missing or too weak', async () => {
    await expect(signJwt({ sub: 'u1' }, undefined)).rejects.toThrow();
    await expect(signJwt({ sub: 'u1' }, 'short')).rejects.toThrow();
    await expect(encryptVaultJson({ k: 'v' }, '')).rejects.toThrow();
    await expect(encryptVaultJson({ k: 'v' }, 'short')).rejects.toThrow();
    await expect(hashOtpCode('u1', '123456', '')).rejects.toThrow();
    expect(() => resolveCardHmacSecret({})).toThrow();
    expect(() => resolveCardHmacSecret({ SESSION_JWT_SECRET: 'tiny' })).toThrow();

    const validToken = await signJwt({ sub: 'u1', role: 'user' }, TEST_JWT_SECRET);
    expect(await verifyJwt(validToken, undefined)).toBeNull();
    expect(await verifyJwt(validToken, '')).toBeNull();
    expect(await verifyJwt(validToken, 'short')).toBeNull();
    expect((await verifyJwt(validToken, TEST_JWT_SECRET))?.sub).toBe('u1');

    const enc = await encryptVaultJson({ apiKey: 'secret-123' }, TEST_MASTER_KEY);
    await expect(decryptVaultJson(enc, '')).rejects.toThrow();
    const dec = await decryptVaultJson<{ apiKey: string }>(enc, TEST_MASTER_KEY);
    expect(dec.apiKey).toBe('secret-123');
  });

  it('adds strict security headers and no-store cache protection on private API responses', async () => {
    const env = makeEnv();
    const healthRes = await worker.fetch(new Request('https://dollarino.pages.dev/api/health'), env);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(healthRes.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(healthRes.headers.get('Permissions-Policy')).toContain('camera=()');

    const token = await signJwt({ sub: 'usr_sec10_user', email: 'sec10@dollarino.test', role: 'user' }, TEST_JWT_SECRET);
    const dashRes = await worker.fetch(
      new Request('https://dollarino.pages.dev/api/trading/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env
    );
    expect(dashRes.status).toBe(200);
    expect(dashRes.headers.get('Cache-Control')).toBe('no-store');
    expect(dashRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('enforces constant-time relay secret verification and path-traversal blocking in apps/relay', async () => {
    const relayUrl = pathToFileURL(path.join(root, 'apps/relay/lib/forward.mjs')).href;
    const mod = (await import(relayUrl)) as {
      verifyRelaySecret: (secret: string | undefined, provided: string | string[] | undefined) => boolean;
      forwardToobitRequest: (args: {
        method: string;
        targetPath: string;
        queryString?: string;
        headers: Record<string, string>;
        bodyBytes?: Uint8Array;
      }) => Promise<{ status: number; body: string }>;
    };

    expect(mod.verifyRelaySecret('super-secret-relay-key', 'super-secret-relay-key')).toBe(true);
    expect(mod.verifyRelaySecret('super-secret-relay-key', 'wrong')).toBe(false);
    expect(mod.verifyRelaySecret('super-secret-relay-key', '')).toBe(false);

    const traversal1 = await mod.forwardToobitRequest({
      method: 'GET',
      targetPath: '/api/v1/../admin/secret',
      headers: {},
    });
    expect(traversal1.status).toBe(403);

    const traversal2 = await mod.forwardToobitRequest({
      method: 'GET',
      targetPath: '/api/v1/%2e%2e/secret',
      headers: {},
    });
    expect(traversal2.status).toBe(403);

    const blockedPrefix = await mod.forwardToobitRequest({
      method: 'GET',
      targetPath: '/etc/passwd',
      headers: {},
    });
    expect(blockedPrefix.status).toBe(403);
  });

  it('keeps version parity, fresh Android bundled assets, and hardened extension ZIP downloads in sync', () => {
    const out = execFileSync('node', ['scripts/version-guard.mjs'], { cwd: root, encoding: 'utf8' });
    expect(out).toContain('All surfaces on 11.7.2');

    const androidPublicDir = path.join(root, 'apps/android/app/src/main/assets/public');
    const androidMetaPath = path.join(androidPublicDir, 'android-bundle-meta.json');
    expect(fs.existsSync(androidMetaPath)).toBe(true);
    const meta = JSON.parse(fs.readFileSync(androidMetaPath, 'utf8')) as { version: string; syncedAt: string };
    expect(meta.version).toBe('11.7.2');
    expect(fs.existsSync(path.join(androidPublicDir, 'index.html'))).toBe(true);
    expect(fs.readdirSync(path.join(androidPublicDir, 'assets')).length).toBeGreaterThan(20);

    const storeJava = fs.readFileSync(
      path.join(root, 'apps/android/app/src/main/java/com/dollarino/app/SecureSessionStore.java'),
      'utf8'
    );
    expect(storeJava).toContain('BuildConfig.DEBUG');
    expect(storeJava).toContain('uri.getUserInfo()');

    const downloads = [
      'dollarino-extension.zip',
      'dollarino-extension-chrome.zip',
      'dollarino-extension-edge.zip',
      'dollarino-extension-firefox.zip',
    ];
    for (const z of downloads) {
      const zipPath = path.join(root, 'apps/web/public/downloads', z);
      expect(fs.existsSync(zipPath)).toBe(true);
      expect(fs.statSync(zipPath).size).toBeGreaterThan(100_000);
    }

    const extApp = fs.readFileSync(path.join(root, 'apps/extension/app.js'), 'utf8');
    expect(extApp).toContain('isSafeApiUrl');
    expect(extApp).toContain('isSafeExternalUrl');

    const sidepanelJs = fs.readFileSync(path.join(root, 'apps/extension/sidepanel.js'), 'utf8');
    expect(sidepanelJs).toContain('Unsafe sidepanel URL');
  });
});
