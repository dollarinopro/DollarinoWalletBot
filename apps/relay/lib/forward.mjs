import crypto from 'node:crypto';

export function verifyRelaySecret(secret, providedHeader) {
  if (!secret) return true;
  const provided = Array.isArray(providedHeader) ? String(providedHeader[0] || '') : String(providedHeader || '');
  const a = Buffer.from(secret, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function forwardToobitRequest({ method, targetPath, queryString, headers, bodyBytes }) {
  const cleanPath = String(targetPath || '').trim();
  const decodedPath = (() => {
    try {
      return decodeURIComponent(cleanPath);
    } catch {
      return '';
    }
  })();
  if (
    !cleanPath ||
    cleanPath.includes('..') ||
    cleanPath.includes('\\') ||
    decodedPath.includes('..') ||
    decodedPath.includes('\\') ||
    (!cleanPath.startsWith('/api/v1/') && !cleanPath.startsWith('/quote/v1/'))
  ) {
    return {
      status: 403,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ error: 'Path not allowed by Toobit relay whitelist' }),
    };
  }

  const upstreamUrl = `https://api.toobit.com${targetPath}${queryString ? `?${queryString}` : ''}`;
  const fwdHeaders = new Headers();
  fwdHeaders.set('Accept', 'application/json');
  fwdHeaders.set('User-Agent', 'DollarinoRelay/1.0');

  for (const key of ['x-bb-apikey', 'x-bb-api-platform', 'content-type']) {
    const val = headers[key] ?? headers[key.toUpperCase()];
    if (val) fwdHeaders.set(key, Array.isArray(val) ? val[0] : String(val));
  }

  const res = await fetch(upstreamUrl, {
    method,
    headers: fwdHeaders,
    body: method === 'GET' || method === 'HEAD' ? undefined : bodyBytes,
    signal: AbortSignal.timeout(12_000),
  });

  const respText = await res.text();
  return {
    status: res.status,
    headers: {
      'content-type': res.headers.get('content-type') || 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
    body: respText,
  };
}
