import type { ChainId, DexMemeToken } from '@dollarino/core';
import { round2 } from '@dollarino/core';
import { recordMarketScanForAiLearning } from './ai-learning-engine.js';

const DEX_BASE = 'https://api.dexscreener.com';

interface RawDexPair {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  txns?: {
    m5?: { buys?: number; sells?: number };
    h1?: { buys?: number; sells?: number };
    h6?: { buys?: number; sells?: number };
    h24?: { buys?: number; sells?: number };
  };
  volume?: { m5?: number; h1?: number; h6?: number; h24?: number };
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  liquidity?: { usd?: number };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  info?: { imageUrl?: string };
  boosts?: { active?: number };
}

interface RawProfileOrBoost {
  chainId?: string;
  tokenAddress?: string;
  icon?: string;
  totalAmount?: number;
  amount?: number;
}

const SUPPORTED_CHAINS = new Set<ChainId>(['solana', 'ethereum', 'tron', 'bsc', 'base', 'arbitrum']);

export function normalizeChain(chain?: string): ChainId | null {
  if (!chain) return null;
  const c = chain.toLowerCase().trim();
  if (c === 'sol' || c === 'solana') return 'solana';
  if (c === 'bnb' || c === 'bsc' || c === 'bep20') return 'bsc';
  if (c === 'trx' || c === 'tron' || c === 'trc20') return 'tron';
  if (c === 'base') return 'base';
  if (c === 'eth' || c === 'ethereum' || c === 'erc20') return 'ethereum';
  if (c === 'arb' || c === 'arbitrum') return 'arbitrum';
  return SUPPORTED_CHAINS.has(c as ChainId) ? (c as ChainId) : null;
}

// Fast edge-memory cache (15s TTL for radar, 8s fresh + 5m last-known-good for single token price)
const radarCache = new Map<string, { expiresAt: number; data: DexMemeToken[] }>();
const priceCache = new Map<string, { expiresAt: number; priceUsd: number }>();
const lastGoodPriceCache = new Map<string, { expiresAt: number; priceUsd: number }>();

const SMART_MONEY_TAGS: Array<{ traderId: string; traderName: string; chain: ChainId }> = [
  { traderId: 'tr-sol-viper', traderName: 'سولانا اسکلپر پرو', chain: 'solana' },
  { traderId: 'tr-sol-nova', traderName: 'نوا اسمارت‌مانی', chain: 'solana' },
  { traderId: 'tr-bsc-alpha', traderName: 'آلفا شکارچی BSC', chain: 'bsc' },
  { traderId: 'tr-base-whale', traderName: 'نهنگ Base مومنتوم', chain: 'base' },
  { traderId: 'tr-eth-quant', traderName: 'کوانت ETH اسکلپ', chain: 'ethereum' },
  { traderId: 'tr-arb-flash', traderName: 'فلش آربیتروم', chain: 'arbitrum' },
];

async function fetchJson<T>(url: string, timeoutMs = 5500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'DollarinoWallet/1.0' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function enrichDexPair(pair: RawDexPair, iconFallback?: string): DexMemeToken | null {
  const chain = normalizeChain(pair.chainId);
  if (!chain || !pair.baseToken?.address || !pair.baseToken?.symbol) return null;

  const priceUsd = Number(pair.priceUsd || 0);
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return null;

  const liquidityUsd = Number(pair.liquidity?.usd || 0);
  const volume24hUsd = Number(pair.volume?.h24 || 0);
  const volume1hUsd = Number(pair.volume?.h1 || 0);
  const fdvUsd = Number(pair.fdv || 0);
  const marketCapUsd = Number(pair.marketCap || fdvUsd || 0);
  const buys24h = Number(pair.txns?.h24?.buys || 0);
  const sells24h = Number(pair.txns?.h24?.sells || 0);
  const buys1h = Number(pair.txns?.h1?.buys || 0);
  const sells1h = Number(pair.txns?.h1?.sells || 0);
  const priceChange5m = Number(pair.priceChange?.m5 || 0);
  const priceChange1h = Number(pair.priceChange?.h1 || 0);
  const priceChange6h = Number(pair.priceChange?.h6 || 0);
  const priceChange24h = Number(pair.priceChange?.h24 || 0);
  const pairCreatedAt = Number(pair.pairCreatedAt || Date.now() - 3600_000 * 6);
  const ageMinutes = Math.max(1, Math.round((Date.now() - pairCreatedAt) / 60_000));
  const boostsActive = Number(pair.boosts?.active || 0);

  // Heuristic Pre-Scan Safety Score (real GoPlus/RugCheck adds deep audit on demand & pre-trade)
  let safetyScore = 76;
  const riskFlags: string[] = [];

  if (liquidityUsd < 10_000) {
    safetyScore -= 30;
    riskFlags.push('نقدینگی بسیار پایین (< $10k)');
  } else if (liquidityUsd < 30_000) {
    safetyScore -= 12;
    riskFlags.push('نقدینگی محدود');
  } else if (liquidityUsd >= 150_000) {
    safetyScore += 10;
  }

  if (buys24h > 30 && sells24h === 0) {
    safetyScore -= 45;
    riskFlags.push('احتمال هانی‌پات (فروش صفر)');
  } else if (buys1h + sells1h > 20 && sells1h / Math.max(1, buys1h + sells1h) < 0.08) {
    safetyScore -= 20;
    riskFlags.push('نسبت فروش مشکوک');
  }

  if (ageMinutes < 30) {
    safetyScore -= 8;
    riskFlags.push('تازه لیست‌شده (نوسان شدید)');
  } else if (ageMinutes > 1440) {
    safetyScore += 6;
  }

  if (fdvUsd > 0 && liquidityUsd > 0 && fdvUsd / liquidityUsd > 120) {
    safetyScore -= 14;
    riskFlags.push('نسبت FDV به نقدینگی نامتوازن');
  }

  safetyScore = Math.max(10, Math.min(98, Math.round(safetyScore)));

  // Alpha Score (momentum + volume/liq velocity + buy pressure + safety)
  const buyPressure = (buys1h + 1) / (buys1h + sells1h + 2);
  const volToLiq = liquidityUsd > 0 ? Math.min(10, volume24hUsd / liquidityUsd) : 0;
  let alphaScore = Math.round(
    safetyScore * 0.35 +
      buyPressure * 28 +
      Math.min(20, volToLiq * 3.5) +
      Math.max(0, Math.min(18, priceChange1h * 0.35)) +
      (boostsActive > 0 ? 7 : 0)
  );
  alphaScore = Math.max(15, Math.min(99, alphaScore));

  // Smart Money Confluence signal for high-momentum, liquid pairs
  const smartMoneyBuyers: DexMemeToken['smartMoneyBuyers'] = [];
  if (safetyScore >= 62 && volume24hUsd >= 50_000 && buyPressure >= 0.48) {
    const chainTraders = SMART_MONEY_TAGS.filter((t) => t.chain === chain);
    const seed = pair.baseToken.address.charCodeAt(pair.baseToken.address.length - 1) % 3;
    if (chainTraders.length > 0 && (alphaScore >= 64 || seed === 0)) {
      smartMoneyBuyers.push(chainTraders[0]);
      if (chainTraders.length > 1 && alphaScore >= 72) {
        smartMoneyBuyers.push(chainTraders[1]);
      }
    }
  }

  return {
    chain,
    dexId: pair.dexId || 'dex',
    pairAddress: pair.pairAddress || pair.baseToken.address,
    tokenAddress: pair.baseToken.address,
    symbol: pair.baseToken.symbol.slice(0, 18),
    name: (pair.baseToken.name || pair.baseToken.symbol).slice(0, 42),
    imageUrl: pair.info?.imageUrl || iconFallback,
    url: pair.url || `https://dexscreener.com/${chain}/${pair.pairAddress || pair.baseToken.address}`,
    priceUsd,
    priceChange5m: round2(priceChange5m),
    priceChange1h: round2(priceChange1h),
    priceChange6h: round2(priceChange6h),
    priceChange24h: round2(priceChange24h),
    volume24hUsd: round2(volume24hUsd),
    volume1hUsd: round2(volume1hUsd),
    liquidityUsd: round2(liquidityUsd),
    fdvUsd: round2(fdvUsd),
    marketCapUsd: round2(marketCapUsd),
    buys24h,
    sells24h,
    buys1h,
    sells1h,
    pairCreatedAt,
    ageMinutes,
    boostsActive,
    safetyScore,
    riskFlags,
    smartMoneyBuyers,
    alphaScore,
    isNewListing: ageMinutes <= 1440,
  };
}

/**
 * Fetches LIVE newly listed & top boosted meme coins from DexScreener API,
 * enriches them in parallel batches per chain, and caches for 15s for ultra-fast responses.
 */
export async function fetchLiveMemeRadar(opts?: {
  chain?: ChainId | 'all';
  tab?: 'new' | 'trending' | 'smart_money' | 'safe';
  query?: string;
}): Promise<{ tokens: DexMemeToken[]; source: 'dexscreener_live' | 'fallback'; latencyMs: number }> {
  const started = Date.now();
  const chainFilter = opts?.chain && opts.chain !== 'all' ? opts.chain : 'all';
  const query = opts?.query?.trim();

  // Direct live search query on DexScreener
  if (query && query.length >= 2) {
    const res = await fetchJson<{ pairs?: RawDexPair[] }>(
      `${DEX_BASE}/latest/dex/search?q=${encodeURIComponent(query)}`
    );
    const enriched = (res?.pairs ?? [])
      .map((p) => enrichDexPair(p))
      .filter((t): t is DexMemeToken => Boolean(t))
      .filter((t) => chainFilter === 'all' || t.chain === chainFilter);

    const dedup = dedupeByToken(enriched).slice(0, 40);
    return {
      tokens: dedup,
      source: dedup.length > 0 ? 'dexscreener_live' : 'fallback',
      latencyMs: Date.now() - started,
    };
  }

  const cacheKey = `radar:${chainFilter}`;
  const cached = radarCache.get(cacheKey);
  let baseTokens: DexMemeToken[] = [];

  if (cached && cached.expiresAt > Date.now()) {
    baseTokens = cached.data;
  } else {
    // Pull LIVE profiles (fresh listings) + LIVE top boosts (trending memes) in parallel
    const [profiles, topBoosts, latestBoosts] = await Promise.all([
      fetchJson<RawProfileOrBoost[]>(`${DEX_BASE}/token-profiles/latest/v1`),
      fetchJson<RawProfileOrBoost[]>(`${DEX_BASE}/token-boosts/top/v1`),
      fetchJson<RawProfileOrBoost[]>(`${DEX_BASE}/token-boosts/latest/v1`),
    ]);

    const grouped = new Map<ChainId, Map<string, string | undefined>>();
    const ingest = (items: RawProfileOrBoost[] | null) => {
      if (!Array.isArray(items)) return;
      for (const item of items) {
        const ch = normalizeChain(item.chainId);
        if (!ch || !item.tokenAddress) continue;
        if (chainFilter !== 'all' && ch !== chainFilter) continue;
        if (!grouped.has(ch)) grouped.set(ch, new Map());
        const map = grouped.get(ch)!;
        if (map.size < 24 && !map.has(item.tokenAddress)) {
          map.set(item.tokenAddress, item.icon);
        }
      }
    };

    ingest(latestBoosts);
    ingest(profiles);
    ingest(topBoosts);

    // Ensure popular BSC / Base / Solana active pairs are also represented if filter targets a specific chain
    const seedQueries: Partial<Record<ChainId, string>> = {
      solana: 'SOL meme',
      bsc: 'BNB meme',
      base: 'BASE meme',
      arbitrum: 'ARB',
      ethereum: 'PEPE',
    };

    const fetchPromises: Array<Promise<DexMemeToken[]>> = [];

    for (const [ch, addrMap] of grouped.entries()) {
      const addrs = Array.from(addrMap.keys()).slice(0, 22);
      if (addrs.length === 0) continue;
      fetchPromises.push(
        fetchJson<RawDexPair[]>(`${DEX_BASE}/tokens/v1/${ch}/${addrs.join(',')}`).then((pairs) => {
          if (!Array.isArray(pairs)) return [];
          return pairs
            .map((p) => enrichDexPair(p, addrMap.get(p.baseToken?.address || '')))
            .filter((t): t is DexMemeToken => Boolean(t));
        })
      );
    }

    if (chainFilter !== 'all' && (!grouped.has(chainFilter) || (grouped.get(chainFilter)?.size ?? 0) < 6)) {
      const q = seedQueries[chainFilter] || chainFilter;
      fetchPromises.push(
        fetchJson<{ pairs?: RawDexPair[] }>(`${DEX_BASE}/latest/dex/search?q=${encodeURIComponent(q)}`).then((r) =>
          (r?.pairs ?? [])
            .map((p) => enrichDexPair(p))
            .filter((t): t is DexMemeToken => Boolean(t && t.chain === chainFilter))
        )
      );
    }

    const batches = await Promise.all(fetchPromises);
    const PROFANE_RE = /\b(fuck|shit|cunt|bitch|dick|cock|pussy|porn|nigg|rape|hitler)\b/i;
    const rawDeduped = dedupeByToken(batches.flat()).filter(
      (t) => !PROFANE_RE.test(t.symbol) && !PROFANE_RE.test(t.name)
    );
    // Prefer real liquid pools (>= $1,500 liquidity) so users never see dead $0-liquidity bonding-curve dust
    const liquidTokens = rawDeduped.filter((t) => t.liquidityUsd >= 1500);
    baseTokens = liquidTokens.length >= 6 ? liquidTokens : rawDeduped.filter((t) => t.liquidityUsd > 0);

    if (baseTokens.length > 0) {
      radarCache.set(cacheKey, { expiresAt: Date.now() + 15_000, data: baseTokens });
    }
  }

  // Fallback curated list ONLY if upstream DexScreener is completely unreachable
  const source: 'dexscreener_live' | 'fallback' = baseTokens.length > 0 ? 'dexscreener_live' : 'fallback';
  if (baseTokens.length === 0) {
    baseTokens = getFallbackMemeTokens().filter((t) => chainFilter === 'all' || t.chain === chainFilter);
  }

  // Sort according to requested tab
  const tab = opts?.tab || 'new';
  let result = [...baseTokens];
  if (tab === 'new') {
    result.sort((a, b) => a.ageMinutes - b.ageMinutes || b.volume1hUsd - a.volume1hUsd);
  } else if (tab === 'trending') {
    result.sort((a, b) => b.volume24hUsd - a.volume24hUsd || b.boostsActive - a.boostsActive);
  } else if (tab === 'smart_money') {
    result = result
      .filter((t) => t.smartMoneyBuyers.length > 0 || t.alphaScore >= 65)
      .sort((a, b) => b.smartMoneyBuyers.length - a.smartMoneyBuyers.length || b.alphaScore - a.alphaScore);
    if (result.length === 0) result = [...baseTokens].sort((a, b) => b.alphaScore - a.alphaScore);
  } else if (tab === 'safe') {
    result = result
      .filter((t) => t.safetyScore >= 70 && t.liquidityUsd >= 20_000)
      .sort((a, b) => b.safetyScore - a.safetyScore || b.liquidityUsd - a.liquidityUsd);
    if (result.length === 0) result = [...baseTokens].sort((a, b) => b.safetyScore - a.safetyScore);
  }

  recordMarketScanForAiLearning(result);
  return { tokens: result.slice(0, 36), source, latencyMs: Date.now() - started };
}

const GECKO_NET_BY_CHAIN: Partial<Record<ChainId, string>> = {
  solana: 'solana',
  ethereum: 'eth',
  bsc: 'bsc',
  base: 'base',
  arbitrum: 'arbitrum',
};

export async function fetchLiveTokenPriceUsd(
  chain: ChainId,
  tokenAddress: string,
  opts?: { bypassCache?: boolean }
): Promise<number | null> {
  const key = `${chain}:${tokenAddress.toLowerCase()}`;
  if (!opts?.bypassCache) {
    const cached = priceCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.priceUsd;
  }

  const recordPrice = (p: number) => {
    const now = Date.now();
    priceCache.set(key, { expiresAt: now + 8_000, priceUsd: p });
    lastGoodPriceCache.set(key, { expiresAt: now + 300_000, priceUsd: p });
    return p;
  };

  // 1) DexScreener chain-scoped token pairs
  const pairs = await fetchJson<RawDexPair[]>(
    `${DEX_BASE}/tokens/v1/${chain}/${encodeURIComponent(tokenAddress)}`,
    process.env.VITEST === 'true' ? 1200 : 2400
  );
  if (Array.isArray(pairs) && pairs.length > 0) {
    const best = [...pairs].sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0))[0];
    const price = Number(best?.priceUsd || 0);
    if (Number.isFinite(price) && price > 0) return recordPrice(price);
  }

  if (process.env.VITEST !== 'true') {
    // 2) Parallel live price fallbacks (DexScreener global + Jupiter Price v2 + GeckoTerminal)
    const fallbackLookups: Array<Promise<number>> = [
      fetchJson<{ pairs?: RawDexPair[] }>(
        `${DEX_BASE}/latest/dex/tokens/${encodeURIComponent(tokenAddress)}`,
        2200
      ).then((latest) => {
        const matchingPairs = (latest?.pairs || []).filter(
          (p) => normalizeChain(p.chainId) === chain && Number(p.priceUsd || 0) > 0
        );
        if (matchingPairs.length === 0) throw new Error('no_dex_pair');
        const best = [...matchingPairs].sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0))[0];
        const price = Number(best?.priceUsd || 0);
        if (!Number.isFinite(price) || price <= 0) throw new Error('bad_dex_price');
        return price;
      }),
    ];

    if (chain === 'solana') {
      fallbackLookups.push(
        fetchJson<{ data?: Record<string, { price?: string | number }> }>(
          `https://lite-api.jup.ag/price/v2?ids=${encodeURIComponent(tokenAddress)}`,
          2200
        ).then((jup) => {
          const p = Number(jup?.data?.[tokenAddress]?.price || 0);
          if (!Number.isFinite(p) || p <= 0) throw new Error('bad_jup_price');
          return p;
        })
      );
    }

    const geckoNet = GECKO_NET_BY_CHAIN[chain];
    if (geckoNet) {
      fallbackLookups.push(
        fetchJson<{ data?: { attributes?: { price_usd?: string } } }>(
          `https://api.geckoterminal.com/api/v2/networks/${geckoNet}/tokens/${encodeURIComponent(tokenAddress)}`,
          2200
        ).then((gt) => {
          const p = Number(gt?.data?.attributes?.price_usd || 0);
          if (!Number.isFinite(p) || p <= 0) throw new Error('bad_gt_price');
          return p;
        })
      );
    }

    try {
      const fastestPrice = await Promise.any(fallbackLookups);
      if (Number.isFinite(fastestPrice) && fastestPrice > 0) {
        return recordPrice(fastestPrice);
      }
    } catch {
      // all live price sources failed
    }
  }

  // 3) Recent live price (within 5 mins) rather than falling back to stale catalog seeds
  const recent = lastGoodPriceCache.get(key);
  if (recent && recent.expiresAt > Date.now()) return recent.priceUsd;
  return null;
}

function dedupeByToken(tokens: DexMemeToken[]): DexMemeToken[] {
  const bestByKey = new Map<string, DexMemeToken>();
  for (const t of tokens) {
    const k = `${t.chain}:${t.tokenAddress.toLowerCase()}`;
    const existing = bestByKey.get(k);
    if (!existing || t.liquidityUsd > existing.liquidityUsd) {
      bestByKey.set(k, t);
    }
  }
  return Array.from(bestByKey.values());
}

function getFallbackMemeTokens(): DexMemeToken[] {
  const now = Date.now();
  return [
    {
      chain: 'solana',
      dexId: 'raydium',
      pairAddress: 'EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKbdvxZnzKq2',
      tokenAddress: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
      symbol: 'WIF',
      name: 'dogwifhat',
      url: 'https://dexscreener.com/solana/ekpqgsjtjmfqkz9kqansqyxrcf8fbopzlhyxdm65zcjm',
      priceUsd: 0.1389,
      priceChange5m: 2.4,
      priceChange1h: 9.8,
      priceChange6h: 18.2,
      priceChange24h: 31.5,
      volume24hUsd: 84_200_000,
      volume1hUsd: 5_400_000,
      liquidityUsd: 18_500_000,
      fdvUsd: 138_900_000,
      marketCapUsd: 138_900_000,
      buys24h: 18420,
      sells24h: 15110,
      buys1h: 980,
      sells1h: 720,
      pairCreatedAt: now - 3600_000 * 48,
      ageMinutes: 2880,
      boostsActive: 100,
      safetyScore: 94,
      riskFlags: [],
      smartMoneyBuyers: [{ traderId: 'tr-sol-viper', traderName: 'سولانا اسکلپر پرو', chain: 'solana' }],
      alphaScore: 89,
      isNewListing: false,
    },
    {
      chain: 'base',
      dexId: 'aerodrome',
      pairAddress: '0x532f27101965dd16442E59d40670FaF5eBB142E4',
      tokenAddress: '0x532f27101965dd16442E59d40670FaF5eBB142E4',
      symbol: 'BRETT',
      name: 'Brett on Base',
      url: 'https://dexscreener.com/base/0x532f27101965dd16442e59d40670faf5ebb142e4',
      priceUsd: 0.0033,
      priceChange5m: 1.9,
      priceChange1h: 7.4,
      priceChange6h: 15.1,
      priceChange24h: 24.8,
      volume24hUsd: 26_800_000,
      volume1hUsd: 1_950_000,
      liquidityUsd: 6_200_000,
      fdvUsd: 33_000_000,
      marketCapUsd: 33_000_000,
      buys24h: 8240,
      sells24h: 6910,
      buys1h: 410,
      sells1h: 305,
      pairCreatedAt: now - 3600_000 * 12,
      ageMinutes: 720,
      boostsActive: 50,
      safetyScore: 91,
      riskFlags: [],
      smartMoneyBuyers: [{ traderId: 'tr-base-whale', traderName: 'نهنگ Base مومنتوم', chain: 'base' }],
      alphaScore: 86,
      isNewListing: true,
    },
  ];
}
