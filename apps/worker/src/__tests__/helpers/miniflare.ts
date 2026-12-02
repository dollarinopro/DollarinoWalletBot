import * as miniflarePkg from 'miniflare';

export const Miniflare = miniflarePkg.Miniflare;
export type MiniflareInstance = InstanceType<typeof miniflarePkg.Miniflare>;

export interface LegacyTestMiniflareOptions {
  modules?: boolean;
  script: string;
  d1Databases?: Record<string, string> | string[];
  [key: string]: unknown;
}

/**
 * Miniflare v5 (bundled with wrangler >= 4.114 / 4.169+) replaced top-level
 * `{ modules, script, d1Databases }` with `{ workers: [...] }`.
 * Use Miniflare's own `convertV4MiniflareOptions` when present so test files run
 * cleanly under native Wrangler 4 / Miniflare 5 without altering test assertions.
 */
export function createTestMiniflare(options: LegacyTestMiniflareOptions): MiniflareInstance {
  const convert = (miniflarePkg as unknown as {
    convertV4MiniflareOptions?: (opts: unknown) => unknown;
  }).convertV4MiniflareOptions;

  if (typeof convert === 'function') {
    return new Miniflare(convert(options) as ConstructorParameters<typeof Miniflare>[0]);
  }
  return new Miniflare(options as unknown as ConstructorParameters<typeof Miniflare>[0]);
}
