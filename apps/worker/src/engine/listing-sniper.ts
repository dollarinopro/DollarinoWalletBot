import { hmacSha256Hex, randomId, timingSafeEqualStr } from '../crypto.js';
import type { Env } from '../env.js';
import {
  fetchUltraFreshSniperPoolFeed,
  getDexTokenPools,
  normalizeDexChainId,
  type DexTokenEnriched,
} from '../dex/screener.js';
import {
  executeLiveEvmVaultSwap,
  executeLiveSolanaVaultJupiterSwap,
  runTokenRugAndSafetyScan,
} from '../dex/smart-copy.js';
import {
  getTrustWalletLiveTotalUsd,
  isValidEvm,
  isValidSolana,
  isValidTon,
  isValidTron,
} from '../routes/trustwallet.js';
import { enforceLiveVerificationOrFail } from '../services/account-verification.js';
import { resolveUserCapitalSummary } from '../services/capital-budget.js';
import {
  atomicCreditPaperBalance,
  atomicDebitPaperBalance,
  recordPaperWalletLedger,
  runWithUserExecutionLock,
} from '../services/paper-wallet.js';
import { checkLiveFeeEnforcement } from '../services/server-fee.js';
import { isPaperDexTradeRow, isSniperDexTradeRow } from '../services/portfolio-accounting.js';
import { publishSniperSignal } from '../telegram/publisher.js';
import { logAudit, notifyUserTelegram, pushNotification, type UserBotConfigRow } from './executor.js';
import { checkPreTradeOnboardingGate } from './onboarding-gate.js';

export type SniperTargetType = 'BOTH' | 'CEX_NEW_LISTING' | 'DEX_BOOM_MEME';

export interface SniperAdvancedFilters {
  maxPairAgeMinutes?: number;
  minPairAgeMinutes?: number;
  minMcapUsd?: number;
  maxMcapUsd?: number;
  minVolume5mUsd?: number;
  minVolume1hUsd?: number;
  minChange5mPct?: number;
  minChange1hPct?: number;
  minBuys5m?: number;
  minBuySellRatio?: number;
  requireSocials?: boolean;
  excludeHighRiskFlags?: boolean;
  dexFilter?: string;
  sortBy?: 'SCORE' | 'NEWEST' | 'MOMENTUM_5M' | 'VOLUME_1H' | 'LIQUIDITY' | 'SAFETY';
}

export interface SniperCandidate {
  candidateId?: string;
  discoveredAtMs?: number;
  expiresAtMs?: number;
  provenance?: string;
  symbol: string;
  name: string;
  chainId: string;
  tokenAddress: string;
  pairAddress: string;
  dexId: string;
  source: 'CEX_NEW_LISTING' | 'DEX_BOOM_MEME';
  safetyScore: number;
  liquidityUsd: number;
  priceUsd: number;
  change5mPct: number;
  change1hPct: number;
  change24hPct: number;
  volume5mUsd?: number;
  volume1hUsd?: number;
  volume24hUsd: number;
  buys5m?: number;
  sells5m?: number;
  buys1h: number;
  sells1h: number;
  buySellRatio1h?: number;
  ageHours: number | null;
  ageMinutes?: number | null;
  mcapUsd: number | null;
  hasSocials?: boolean;
  imageUrl?: string | null;
  isOnCentralizedHint: boolean;
  riskFlags: string[];
  trustWalletSwapUrl: string;
  dexScreenerUrl: string;
}

export const SNIPER_CANDIDATE_TTL_MS = 5 * 60 * 1000;
export const ALLOWED_SNIPER_CHAIN_SET = new Set([
  'solana',
  'bsc',
  'base',
  'ethereum',
  'arbitrum',
  'polygon',
  'ton',
  'avalanche',
  'optimism',
  'sui',
  'linea',
  'blast',
  'tron',
]);

const EVM_SNIPER_CHAINS = new Set([
  'ethereum',
  'bsc',
  'base',
  'arbitrum',
  'polygon',
  'avalanche',
  'optimism',
  'linea',
  'blast',
]);

const INDEPENDENT_SAFETY_SUPPORTED_CHAINS = new Set([
  'solana',
  'ethereum',
  'bsc',
  'base',
  'arbitrum',
  'polygon',
  'avalanche',
  'optimism',
  'linea',
  'blast',
]);

const DEFAULT_SNIPER_CHAINS = ['solana', 'bsc', 'base', 'ethereum', 'ton', 'arbitrum'];

interface RegisteredSniperCandidateRecord {
  candidateId: string;
  userId: string | null;
  candidate: SniperCandidate;
  discoveredAtMs: number;
  expiresAtMs: number;
  provenance: string;
}

const REGISTERED_SNIPER_CANDIDATES = new Map<string, RegisteredSniperCandidateRecord>();

function resolveSniperSigningSecret(env?: Env | null): string {
  return String(env?.SESSION_JWT_SECRET || env?.MASTER_ENCRYPTION_KEY || '').trim();
}

function encodeSniperPayloadB64Url(obj: Record<string, unknown>): string {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  for (let i = 0; i < jsonBytes.length; i++) bin += String.fromCharCode(jsonBytes[i]!);
  return btoa(bin).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function decodeSniperPayloadB64Url(b64u: string): Record<string, unknown> | null {
  try {
    const pad = b64u.length % 4 === 0 ? '' : '='.repeat(4 - (b64u.length % 4));
    const bin = atob(b64u.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function verifySignedSniperCandidateToken(
  env: Env,
  candidateId: string
): Promise<RegisteredSniperCandidateRecord | null> {
  if (!candidateId.startsWith('cand_') || !candidateId.includes('.')) return null;
  const secret = resolveSniperSigningSecret(env);
  if (!secret) return null;
  const rest = candidateId.slice('cand_'.length);
  const dotIdx = rest.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = rest.slice(0, dotIdx);
  const sigHex = rest.slice(dotIdx + 1);
  if (!payloadB64 || !sigHex) return null;

  const expectedHex = (await hmacSha256Hex(`sniper-cand:${payloadB64}`, secret)).slice(0, 24);
  if (!timingSafeEqualStr(sigHex, expectedHex)) return null;

  const p = decodeSniperPayloadB64Url(payloadB64);
  if (!p) return null;
  const chainId = normalizeDexChainId(String(p.ch || ''));
  const tokenAddress = String(p.tok || '').trim();
  const pairAddress = String(p.pair || '').trim();
  const discoveredAtMs = Number(p.iat || 0);
  const expiresAtMs = Number(p.exp || 0);
  const priceUsd = Number(p.px || 0);
  const safetyScore = Number(p.saf || 0);
  const liquidityUsd = Number(p.liq || 0);
  if (!chainId || !tokenAddress || !Number.isFinite(expiresAtMs) || expiresAtMs <= 0) return null;

  const cand: SniperCandidate = {
    candidateId,
    discoveredAtMs,
    expiresAtMs,
    provenance: String(p.prov || 'SERVER_SIGNED'),
    symbol: String(p.sym || 'TOKEN'),
    name: String(p.sym || 'TOKEN'),
    chainId,
    tokenAddress,
    pairAddress: pairAddress || tokenAddress,
    dexId: String(p.dex || 'dex'),
    source: p.src === 'CEX_NEW_LISTING' ? 'CEX_NEW_LISTING' : 'DEX_BOOM_MEME',
    safetyScore,
    liquidityUsd,
    priceUsd,
    change5mPct: 0,
    change1hPct: 0,
    change24hPct: 0,
    volume24hUsd: 0,
    buys1h: 0,
    sells1h: 0,
    ageHours: null,
    mcapUsd: null,
    isOnCentralizedHint: p.src === 'CEX_NEW_LISTING',
    riskFlags: [],
    trustWalletSwapUrl: '',
    dexScreenerUrl: '',
  };

  return {
    candidateId,
    userId: p.uid ? String(p.uid) : null,
    candidate: cand,
    discoveredAtMs,
    expiresAtMs,
    provenance: cand.provenance!,
  };
}

function pruneRegisteredSniperCandidates(now = Date.now()): void {
  if (REGISTERED_SNIPER_CANDIDATES.size === 0) return;
  for (const [id, rec] of REGISTERED_SNIPER_CANDIDATES.entries()) {
    if (now > rec.expiresAtMs + 60_000) {
      REGISTERED_SNIPER_CANDIDATES.delete(id);
    }
  }
  while (REGISTERED_SNIPER_CANDIDATES.size > 2000) {
    const firstKey = REGISTERED_SNIPER_CANDIDATES.keys().next().value;
    if (!firstKey) break;
    REGISTERED_SNIPER_CANDIDATES.delete(firstKey);
  }
}

export function registerDiscoveredSniperCandidates(
  candidates: SniperCandidate[],
  userId: string | null = null,
  provenance = 'DEXSCREENER_LIVE'
): SniperCandidate[] {
  const now = Date.now();
  pruneRegisteredSniperCandidates(now);

  return candidates.map((cand) => {
    const candidateId = randomId('cand');
    const discoveredAtMs = now;
    const expiresAtMs = now + SNIPER_CANDIDATE_TTL_MS;
    const enriched: SniperCandidate = {
      ...cand,
      candidateId,
      discoveredAtMs,
      expiresAtMs,
      provenance: cand.provenance || provenance,
    };
    REGISTERED_SNIPER_CANDIDATES.set(candidateId, {
      candidateId,
      userId,
      candidate: enriched,
      discoveredAtMs,
      expiresAtMs,
      provenance: enriched.provenance!,
    });
    return enriched;
  });
}

export async function registerSignedSniperCandidates(
  env: Env,
  candidates: SniperCandidate[],
  userId: string | null = null,
  provenance = 'DEXSCREENER_LIVE'
): Promise<SniperCandidate[]> {
  const secret = resolveSniperSigningSecret(env);
  if (!secret) {
    return registerDiscoveredSniperCandidates(candidates, userId, provenance);
  }

  const now = Date.now();
  pruneRegisteredSniperCandidates(now);

  return Promise.all(
    candidates.map(async (cand) => {
      const discoveredAtMs = now;
      const expiresAtMs = now + SNIPER_CANDIDATE_TTL_MS;
      const prov = cand.provenance || provenance;
      const payloadB64 = encodeSniperPayloadB64Url({
        uid: userId || '',
        ch: cand.chainId,
        tok: cand.tokenAddress,
        pair: cand.pairAddress,
        dex: cand.dexId,
        sym: cand.symbol,
        src: cand.source,
        px: cand.priceUsd,
        saf: cand.safetyScore,
        liq: Math.round(cand.liquidityUsd),
        iat: discoveredAtMs,
        exp: expiresAtMs,
        prov,
      });
      const sig = (await hmacSha256Hex(`sniper-cand:${payloadB64}`, secret)).slice(0, 24);
      const candidateId = `cand_${payloadB64}.${sig}`;
      const enriched: SniperCandidate = {
        ...cand,
        candidateId,
        discoveredAtMs,
        expiresAtMs,
        provenance: prov,
      };
      REGISTERED_SNIPER_CANDIDATES.set(candidateId, {
        candidateId,
        userId,
        candidate: enriched,
        discoveredAtMs,
        expiresAtMs,
        provenance: prov,
      });
      return enriched;
    })
  );
}

export function isValidSniperTokenAddress(chainId: string, tokenAddress: string): boolean {
  const chain = normalizeDexChainId(chainId || '');
  const clean = String(tokenAddress || '').trim();
  if (!clean || clean.length < 16 || /\s/.test(clean)) return false;

  if (EVM_SNIPER_CHAINS.has(chain)) {
    return isValidEvm(clean);
  }
  if (chain === 'solana') {
    return isValidSolana(clean);
  }
  if (chain === 'ton') {
    return isValidTon(clean);
  }
  if (chain === 'tron') {
    return isValidTron(clean);
  }
  if (chain === 'sui') {
    return /^0x[a-fA-F0-9]{64}(::[A-Za-z0-9_]+::[A-Za-z0-9_]+)?$/.test(clean);
  }
  return false;
}

export function isValidSniperPairAddress(chainId: string, pairAddress: string): boolean {
  const chain = normalizeDexChainId(chainId || '');
  const clean = String(pairAddress || '').trim();
  if (!clean || clean.length < 16 || /\s/.test(clean)) return false;

  if (EVM_SNIPER_CHAINS.has(chain)) {
    return /^0x[a-fA-F0-9]{40}$/.test(clean) || /^0x[a-fA-F0-9]{64}$/.test(clean);
  }
  if (chain === 'solana') {
    return isValidSolana(clean);
  }
  if (chain === 'ton') {
    return isValidTon(clean);
  }
  if (chain === 'tron') {
    return isValidTron(clean);
  }
  if (chain === 'sui') {
    return /^0x[a-fA-F0-9]{64}$/.test(clean);
  }
  return false;
}

function parseUserSniperAllowedChains(cfg: UserBotConfigRow): Set<string> {
  try {
    if (cfg.sniper_networks_json) {
      const parsed = JSON.parse(cfg.sniper_networks_json) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleaned = parsed
          .map((c) => normalizeDexChainId(String(c)))
          .filter((c) => ALLOWED_SNIPER_CHAIN_SET.has(c));
        if (cleaned.length > 0) return new Set(cleaned);
      }
    }
  } catch {
    // ignore malformed json
  }
  return new Set(DEFAULT_SNIPER_CHAINS);
}

function parseUserSniperAdvancedFilters(cfg: UserBotConfigRow): SniperAdvancedFilters {
  try {
    if (cfg.sniper_advanced_filters_json) {
      const parsed = JSON.parse(cfg.sniper_advanced_filters_json);
      if (parsed && typeof parsed === 'object') return parsed as SniperAdvancedFilters;
    }
  } catch {
    // ignore
  }
  return {};
}

function isDangerousSniperFlag(flag: string): boolean {
  return /(honeypot|هانی‌پات|تله فروش|محدودیت فروش|rug|freeze|qa invalid|unable to sell)/i.test(String(flag || ''));
}

async function fetchBinanceRecentListingSymbols(): Promise<string[]> {
  try {
    const res = await fetch(
      'https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&catalogId=48&pageNo=1&pageSize=12',
      {
        headers: { Accept: 'application/json', 'User-Agent': 'Dollarino/11.7' },
        signal: AbortSignal.timeout(1800),
      }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: { catalogs?: Array<{ articles?: Array<{ title?: string }> }> };
    };
    const articles = json.data?.catalogs?.[0]?.articles ?? [];
    const tickers = new Set<string>();
    for (const a of articles) {
      const title = String(a.title || '');
      const matches = title.match(/\(([A-Z0-9]{2,12})\)/g) ?? [];
      for (const m of matches) {
        const clean = m.slice(1, -1).trim();
        if (clean && !['USDT', 'USDC', 'FDUSD', 'TRY', 'BTC', 'ETH', 'USD'].includes(clean)) {
          tickers.add(clean);
        }
      }
    }
    return Array.from(tickers);
  } catch {
    return [];
  }
}

export async function discoverListingAndBoomCandidates(options?: {
  allowedChains?: string[];
  minSafetyScore?: number;
  minLiquidityUsd?: number;
  maxPairAgeHours?: number;
  maxPairAgeMinutes?: number;
  targetType?: SniperTargetType;
  advancedFilters?: SniperAdvancedFilters;
}): Promise<SniperCandidate[]> {
  const allowedChains = new Set(
    (options?.allowedChains?.length ? options.allowedChains : DEFAULT_SNIPER_CHAINS).map((c) => normalizeDexChainId(c))
  );
  const adv = options?.advancedFilters || {};
  const minSafety = Math.max(30, Math.min(98, options?.minSafetyScore ?? 68));
  const minLiquidity = Math.max(1000, options?.minLiquidityUsd ?? 15_000);
  const rawMaxMin =
    options?.maxPairAgeMinutes ??
    adv.maxPairAgeMinutes ??
    (options?.maxPairAgeHours !== undefined ? Math.round(options.maxPairAgeHours * 60) : 10080);
  const maxAgeMinutes = Math.max(1, Math.min(43200, rawMaxMin));
  const minAgeMinutes = Math.max(0, Number(adv.minPairAgeMinutes ?? 0));
  const targetType: SniperTargetType = options?.targetType || 'BOTH';

  const [cexNewSymbols, poolFeed] = await Promise.all([
    fetchBinanceRecentListingSymbols(),
    fetchUltraFreshSniperPoolFeed([...allowedChains]).catch(() => [] as DexTokenEnriched[]),
  ]);

  const cexSet = new Set(cexNewSymbols.map((s) => s.toUpperCase()));
  const candidates: SniperCandidate[] = [];
  const seen = new Set<string>();
  const nowMs = Date.now();

  for (const p of poolFeed) {
    const chain = normalizeDexChainId(p.chainId || '');
    if (!allowedChains.has(chain)) continue;

    const sym = (p.baseToken?.symbol || '').toUpperCase().trim();
    if (!sym || ['USDT', 'USDC', 'WETH', 'WBNB', 'SOL', 'WBTC', 'DAI', 'WSOL'].includes(sym)) continue;

    const liq = Number(p.liquidity?.usd || 0);
    const px = Number(p.priceUsd || 0);
    const ch5m = Number(p.priceChange?.m5 || 0);
    const ch1h = Number(p.priceChange?.h1 || 0);
    const ch24h = Number(p.priceChange?.h24 || 0);
    const vol5m = Number(p.volume?.m5 || 0);
    const vol1h = Number(p.volume?.h1 || 0);
    const vol24h = Number(p.volume?.h24 || 0);
    const buys5m = Number(p.txns?.m5?.buys || 0);
    const sells5m = Number(p.txns?.m5?.sells || 0);
    const buys1h = Number(p.txns?.h1?.buys || buys5m);
    const sells1h = Number(p.txns?.h1?.sells || sells5m);
    const mcapUsd = typeof p.marketCap === 'number' ? p.marketCap : typeof p.fdv === 'number' ? p.fdv : null;
    const hasSocials = Boolean((p.info?.websites?.length || 0) > 0 || (p.info?.socials?.length || 0) > 0);
    const buySellRatio1h = sells1h > 0 ? Number((buys1h / sells1h).toFixed(2)) : buys1h > 0 ? 5 : 1;

    if (!Number.isFinite(px) || px <= 0 || liq < minLiquidity) continue;
    if (p.safetyScore < minSafety) continue;

    const minRatio = Number(adv.minBuySellRatio ?? 0.65);
    if (buys1h + buys5m < 1 || buySellRatio1h < minRatio) continue;

    const ageMinutes =
      typeof p.pairCreatedAt === 'number' && Number.isFinite(p.pairCreatedAt) && p.pairCreatedAt > 0
        ? Math.max(0.5, Number(((nowMs - p.pairCreatedAt) / 60_000).toFixed(1)))
        : null;
    const ageHours = ageMinutes !== null ? Number((ageMinutes / 60).toFixed(2)) : null;

    if (maxAgeMinutes <= 60 && ageMinutes === null) {
      // Only enforce strict exclusion of unknown-timestamp pairs when user asks for <=1h ultra-fresh launches
      continue;
    }
    if (ageMinutes !== null) {
      if (ageMinutes > maxAgeMinutes) continue;
      if (minAgeMinutes > 0 && ageMinutes < minAgeMinutes) continue;
    }

    if (adv.minMcapUsd && (mcapUsd === null || mcapUsd < adv.minMcapUsd)) continue;
    if (adv.maxMcapUsd && mcapUsd !== null && mcapUsd > adv.maxMcapUsd) continue;
    if (adv.minVolume5mUsd && vol5m < adv.minVolume5mUsd) continue;
    if (adv.minVolume1hUsd && vol1h < adv.minVolume1hUsd) continue;
    if (adv.minChange5mPct !== undefined && ch5m < adv.minChange5mPct) continue;
    if (adv.minChange1hPct !== undefined && ch1h < adv.minChange1hPct) continue;
    if (adv.minBuys5m && buys5m < adv.minBuys5m) continue;
    if (adv.requireSocials && !hasSocials) continue;
    if (adv.excludeHighRiskFlags && (p.riskFlags || []).some((rf) => /honeypot|rug|freeze|mint/i.test(rf))) continue;

    if (adv.dexFilter && adv.dexFilter !== 'ALL') {
      const dl = (p.dexId || '').toLowerCase();
      if (adv.dexFilter === 'PUMP_RAYDIUM' && !/(pump|raydium|orca|meteora)/.test(dl)) continue;
      if (adv.dexFilter === 'PANCAKE' && !dl.includes('pancake')) continue;
      if (adv.dexFilter === 'UNISWAP' && !dl.includes('uniswap')) continue;
      if (adv.dexFilter === 'AERODROME' && !dl.includes('aerodrome')) continue;
      if (adv.dexFilter === 'STONFI_SUN' && !/(ston|dedust|sunswap)/.test(dl)) continue;
    }

    const isCexListed = p.isOnCentralizedHint || cexSet.has(sym);
    const source: 'CEX_NEW_LISTING' | 'DEX_BOOM_MEME' = isCexListed ? 'CEX_NEW_LISTING' : 'DEX_BOOM_MEME';

    if (targetType === 'CEX_NEW_LISTING' && source !== 'CEX_NEW_LISTING') continue;
    if (targetType === 'DEX_BOOM_MEME' && source !== 'DEX_BOOM_MEME') continue;

    const isUltraFresh = maxAgeMinutes <= 60;
    const hasMomentum = isUltraFresh ? buys5m >= 2 || ch5m >= -2 || isCexListed : ch1h >= 2 || ch5m >= 1 || buys5m >= 3 || isCexListed;
    if (!hasMomentum) continue;

    const dedupKey = `${chain}:${p.baseToken.address.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    candidates.push({
      symbol: sym,
      name: p.baseToken.name || sym,
      chainId: chain,
      tokenAddress: p.baseToken.address,
      pairAddress: p.pairAddress,
      dexId: p.dexId || 'dex',
      source,
      safetyScore: p.safetyScore,
      liquidityUsd: liq,
      priceUsd: px,
      change5mPct: ch5m,
      change1hPct: ch1h,
      change24hPct: ch24h,
      volume5mUsd: vol5m,
      volume1hUsd: vol1h,
      volume24hUsd: vol24h,
      buys5m,
      sells5m,
      buys1h,
      sells1h,
      buySellRatio1h,
      ageHours,
      ageMinutes,
      mcapUsd,
      hasSocials,
      imageUrl: p.info?.imageUrl || null,
      isOnCentralizedHint: isCexListed,
      riskFlags: p.riskFlags || [],
      trustWalletSwapUrl: p.trustWallet.trustWalletDappUrl,
      dexScreenerUrl: p.trustWallet.dexScreenerUrl,
    });
  }

  const sortBy = adv.sortBy || (maxAgeMinutes <= 30 ? 'NEWEST' : 'SCORE');
  candidates.sort((a, b) => {
    if (sortBy === 'NEWEST') {
      const aAge = a.ageMinutes ?? 999999;
      const bAge = b.ageMinutes ?? 999999;
      return aAge - bAge;
    }
    if (sortBy === 'MOMENTUM_5M') return b.change5mPct - a.change5mPct;
    if (sortBy === 'VOLUME_1H') return (b.volume1hUsd ?? 0) - (a.volume1hUsd ?? 0);
    if (sortBy === 'LIQUIDITY') return b.liquidityUsd - a.liquidityUsd;
    if (sortBy === 'SAFETY') return b.safetyScore - a.safetyScore;
    const freshnessBoostA = (a.ageMinutes !== null && a.ageMinutes !== undefined && a.ageMinutes <= 15) ? 20 : (a.ageMinutes !== null && a.ageMinutes !== undefined && a.ageMinutes <= 60) ? 12 : 0;
    const freshnessBoostB = (b.ageMinutes !== null && b.ageMinutes !== undefined && b.ageMinutes <= 15) ? 20 : (b.ageMinutes !== null && b.ageMinutes !== undefined && b.ageMinutes <= 60) ? 12 : 0;
    const ratioBoostA = Math.min(14, Math.max(-8, ((a.buySellRatio1h ?? 1) - 1) * 10));
    const ratioBoostB = Math.min(14, Math.max(-8, ((b.buySellRatio1h ?? 1) - 1) * 10));
    const turnoverA = a.liquidityUsd > 0 ? Math.min(15, ((a.volume1hUsd ?? 0) / a.liquidityUsd) * 6) : 0;
    const turnoverB = b.liquidityUsd > 0 ? Math.min(15, ((b.volume1hUsd ?? 0) / b.liquidityUsd) * 6) : 0;
    const aScore = (a.source === 'CEX_NEW_LISTING' ? 22 : 0) + a.safetyScore + freshnessBoostA + ratioBoostA + turnoverA + Math.min(28, Math.max(-10, a.change1hPct * 0.4 + a.change5mPct));
    const bScore = (b.source === 'CEX_NEW_LISTING' ? 22 : 0) + b.safetyScore + freshnessBoostB + ratioBoostB + turnoverB + Math.min(28, Math.max(-10, b.change1hPct * 0.4 + b.change5mPct));
    return bScore - aScore;
  });

  return registerDiscoveredSniperCandidates(candidates.slice(0, 32), null, 'DEXSCREENER_LIVE');
}

export interface VerifySniperCandidateResult {
  ok: boolean;
  candidate?: SniperCandidate;
  code?: string;
  error?: string;
}

export async function verifyAndResolveSniperCandidateForExecution(params: {
  env: Env;
  userId: string;
  cfg: UserBotConfigRow;
  candidateId?: string | null;
  clientCandidate?: Partial<SniperCandidate> | null;
  strictSafetySourceRequired?: boolean;
  strictPairAddress?: boolean;
}): Promise<VerifySniperCandidateResult> {
  const {
    env,
    userId,
    cfg,
    candidateId: rawCandidateId,
    clientCandidate,
    strictSafetySourceRequired = true,
    strictPairAddress = true,
  } = params;

  const candidateId = String(rawCandidateId || clientCandidate?.candidateId || '').trim();
  let registeredRecord: RegisteredSniperCandidateRecord | null = null;

  if (candidateId) {
    pruneRegisteredSniperCandidates();
    const found =
      REGISTERED_SNIPER_CANDIDATES.get(candidateId) ||
      (await verifySignedSniperCandidateToken(env, candidateId));
    if (!found) {
      return {
        ok: false,
        code: 'UNKNOWN_OR_EXPIRED_CANDIDATE',
        error: 'شناسه کاندیدای شکارچی نامعتبر است یا منقضی شده است؛ لطفاً اسکن جدید انجام دهید.',
      };
    }
    if (found.userId && found.userId !== userId) {
      return {
        ok: false,
        code: 'UNKNOWN_OR_EXPIRED_CANDIDATE',
        error: 'شناسه کاندیدای شکارچی متعلق به این نشست نیست؛ لطفاً اسکن جدید انجام دهید.',
      };
    }
    if (Date.now() > found.expiresAtMs) {
      REGISTERED_SNIPER_CANDIDATES.delete(candidateId);
      return {
        ok: false,
        code: 'STALE_CANDIDATE',
        error: 'اعتبار زمانی کاندیدا (۵ دقیقه) منقضی شده است؛ لطفاً دوباره اسکن کنید.',
      };
    }
    if (clientCandidate) {
      if (
        clientCandidate.chainId &&
        normalizeDexChainId(String(clientCandidate.chainId)) !== found.candidate.chainId
      ) {
        return {
          ok: false,
          code: 'CLIENT_CANDIDATE_MISMATCH',
          error: 'شبکه ارسالی با کاندیدای ثبت‌شده سرور مطابقت ندارد.',
        };
      }
      if (
        clientCandidate.tokenAddress &&
        String(clientCandidate.tokenAddress).trim().toLowerCase() !== found.candidate.tokenAddress.toLowerCase()
      ) {
        return {
          ok: false,
          code: 'CLIENT_CANDIDATE_MISMATCH',
          error: 'آدرس توکن ارسالی با کاندیدای ثبت‌شده سرور مطابقت ندارد.',
        };
      }
      if (
        clientCandidate.pairAddress &&
        found.candidate.pairAddress &&
        String(clientCandidate.pairAddress).trim().toLowerCase() !== found.candidate.pairAddress.toLowerCase()
      ) {
        return {
          ok: false,
          code: 'CLIENT_CANDIDATE_MISMATCH',
          error: 'آدرس استخر ارسالی با کاندیدای ثبت‌شده سرور مطابقت ندارد.',
        };
      }
      if (
        clientCandidate.priceUsd !== undefined &&
        Number.isFinite(Number(clientCandidate.priceUsd)) &&
        Number(clientCandidate.priceUsd) > 0 &&
        found.candidate.priceUsd > 0
      ) {
        const diffRatio = Math.abs(Number(clientCandidate.priceUsd) - found.candidate.priceUsd) / found.candidate.priceUsd;
        if (diffRatio > 0.15) {
          return {
            ok: false,
            code: 'CLIENT_CANDIDATE_TAMPERED',
            error: 'قیمت ارسالی کلاینت با نرخ ثبت‌شده سرور همخوانی ندارد.',
          };
        }
      }
      if (
        clientCandidate.safetyScore !== undefined &&
        Number.isFinite(Number(clientCandidate.safetyScore)) &&
        Number(clientCandidate.safetyScore) - found.candidate.safetyScore > 15
      ) {
        return {
          ok: false,
          code: 'CLIENT_CANDIDATE_TAMPERED',
          error: 'امتیاز امنیت ارسالی با داده ثبت‌شده سرور مغایرت دارد.',
        };
      }
      if (
        clientCandidate.liquidityUsd !== undefined &&
        Number.isFinite(Number(clientCandidate.liquidityUsd)) &&
        Number(clientCandidate.liquidityUsd) > Math.max(5000, found.candidate.liquidityUsd * 1.5)
      ) {
        return {
          ok: false,
          code: 'CLIENT_CANDIDATE_TAMPERED',
          error: 'نقدینگی ارسالی با داده ثبت‌شده سرور مغایرت دارد.',
        };
      }
    }
    registeredRecord = found;
  }

  const rawChain = registeredRecord?.candidate.chainId || clientCandidate?.chainId || '';
  const rawTokenAddr = (registeredRecord?.candidate.tokenAddress || clientCandidate?.tokenAddress || '').trim();
  const rawPairAddr = (registeredRecord?.candidate.pairAddress || clientCandidate?.pairAddress || '').trim();

  if (!rawChain || !rawTokenAddr) {
    return {
      ok: false,
      code: 'INVALID_CANDIDATE_PAYLOAD',
      error: 'شناسه کاندیدا یا شبکه و آدرس توکن معتبر الزامی است.',
    };
  }

  const chainId = normalizeDexChainId(String(rawChain));
  if (!ALLOWED_SNIPER_CHAIN_SET.has(chainId)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_SNIPER_CHAIN',
      error: `شبکه ${chainId} برای اسنایپر پشتیبانی نمی‌شود.`,
    };
  }

  const userAllowedChains = parseUserSniperAllowedChains(cfg);
  if (!userAllowedChains.has(chainId)) {
    return {
      ok: false,
      code: 'NETWORK_NOT_ALLOWED',
      error: `شبکه ${chainId.toUpperCase()} در تنظیمات شبکه‌های مجاز اسنایپر شما فعال نیست.`,
    };
  }

  if (!isValidSniperTokenAddress(chainId, rawTokenAddr)) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_ADDRESS',
      error: `آدرس توکن برای شبکه ${chainId.toUpperCase()} نامعتبر است.`,
    };
  }

  if (strictPairAddress && rawPairAddr && !isValidSniperPairAddress(chainId, rawPairAddr)) {
    return {
      ok: false,
      code: 'INVALID_PAIR_ADDRESS',
      error: `آدرس استخر (pairAddress) برای شبکه ${chainId.toUpperCase()} نامعتبر است.`,
    };
  }

  // Re-fetch fresh live pool & quote from authoritative server DEX sources
  const rawPools = await getDexTokenPools(chainId, rawTokenAddr).catch(() => [] as DexTokenEnriched[]);
  const matchingPools = rawPools.filter(
    (p) =>
      normalizeDexChainId(p.chainId || '') === chainId &&
      String(p.baseToken?.address || '').trim().toLowerCase() === rawTokenAddr.toLowerCase() &&
      Number.isFinite(Number(p.priceUsd)) &&
      Number(p.priceUsd) > 0
  );

  if (matchingPools.length === 0) {
    return {
      ok: false,
      code: 'QUOTE_UNAVAILABLE',
      error: 'استخر یا قیمت زنده معتبر برای این توکن یافت نشد (Fail-Closed).',
    };
  }

  let livePool: DexTokenEnriched | undefined;
  if (rawPairAddr) {
    livePool = matchingPools.find((p) => String(p.pairAddress || '').trim().toLowerCase() === rawPairAddr.toLowerCase());
    if (!livePool && strictPairAddress) {
      return {
        ok: false,
        code: 'PAIR_NOT_FOUND',
        error: 'استخر مشخص‌شده در شبکه زنده برای این توکن تایید نشد.',
      };
    }
  }
  if (!livePool) {
    livePool = [...matchingPools].sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0))[0];
  }
  if (!livePool) {
    return {
      ok: false,
      code: 'QUOTE_UNAVAILABLE',
      error: 'استخر زنده معتبر برای این توکن یافت نشد.',
    };
  }

  const livePriceUsd = Number(livePool.priceUsd);
  if (!Number.isFinite(livePriceUsd) || livePriceUsd <= 0) {
    return {
      ok: false,
      code: 'QUOTE_UNAVAILABLE',
      error: 'قیمت لحظه‌ای توکن نامعتبر است.',
    };
  }

  // Stale quote / client-price tamper verification
  if (registeredRecord && registeredRecord.candidate.priceUsd > 0) {
    const quoteDrift = Math.abs(livePriceUsd - registeredRecord.candidate.priceUsd) / registeredRecord.candidate.priceUsd;
    if (quoteDrift > 0.25) {
      return {
        ok: false,
        code: 'STALE_QUOTE',
        error: `قیمت لحظه‌ای توکن بیش از ۲۵٪ نسبت به زمان کشف تغییر کرده است (${(quoteDrift * 100).toFixed(1)}%)؛ لطفاً دوباره اسکن کنید.`,
      };
    }
  }
  if (
    clientCandidate?.priceUsd !== undefined &&
    Number.isFinite(Number(clientCandidate.priceUsd)) &&
    Number(clientCandidate.priceUsd) > 0
  ) {
    const clientDiff = Math.abs(livePriceUsd - Number(clientCandidate.priceUsd)) / livePriceUsd;
    if (clientDiff > 0.25) {
      return {
        ok: false,
        code: 'STALE_QUOTE',
        error: 'قیمت ارسالی با نرخ لحظه‌ای بازار اختلاف فاحش دارد (Stale Quote).',
      };
    }
  }

  // Re-verify on-chain security & tax via GoPlus / Honeypot.is / RugCheck (Fail-Closed on unknown when strict)
  const safety = await runTokenRugAndSafetyScan(env, chainId, rawTokenAddr, livePool);
  if (strictSafetySourceRequired && INDEPENDENT_SAFETY_SUPPORTED_CHAINS.has(chainId) && safety.sourcesUsed.length < 2) {
    return {
      ok: false,
      code: 'SAFETY_DATA_UNAVAILABLE',
      error: 'داده امنیتی آن‌چین معتبر برای این توکن در دسترس نیست (Fail-Closed).',
    };
  }

  if (safety.isHoneypot || safety.verdict === 'DANGER') {
    return {
      ok: false,
      code: 'HONEYPOT_OR_DANGER_TOKEN',
      error: 'توکن در بازرسی امنیتی آن‌چین پرخطر یا هانی‌پات تشخیص داده شد.',
    };
  }

  const maxTaxPct = Math.max(0, Math.min(50, Number(cfg.sniper_max_tax_pct ?? 5)));
  if (safety.buyTaxPct > maxTaxPct || safety.sellTaxPct > maxTaxPct) {
    return {
      ok: false,
      code: 'EXCESSIVE_TOKEN_TAX',
      error: `مالیات خرید/فروش توکن (${Math.max(safety.buyTaxPct, safety.sellTaxPct)}%) از سقف مجاز شما (${maxTaxPct}%) بیشتر است.`,
    };
  }

  const adv = parseUserSniperAdvancedFilters(cfg);
  const combinedFlags = Array.from(new Set([...(safety.flags || []), ...(livePool.riskFlags || [])]));
  if (adv.excludeHighRiskFlags !== false && combinedFlags.some(isDangerousSniperFlag)) {
    return {
      ok: false,
      code: 'HIGH_RISK_FLAGS',
      error: `پرچم ریسک خطرناک در بازبینی سرور شناسایی شد: ${combinedFlags.find(isDangerousSniperFlag)}`,
    };
  }

  const verifiedSafetyScore = Math.min(livePool.safetyScore, safety.safetyScore);
  const minSafetyScore = Math.max(30, Math.min(99, Number(cfg.sniper_min_safety_score ?? 70)));
  if (verifiedSafetyScore < minSafetyScore) {
    return {
      ok: false,
      code: 'SAFETY_SCORE_TOO_LOW',
      error: `امتیاز امنیت تاییدشده سرور (${verifiedSafetyScore}/100) کمتر از حداقل تنظیم‌شده شما (${minSafetyScore}/100) است.`,
    };
  }

  const verifiedLiquidityUsd = Number(livePool.liquidity?.usd || 0);
  const minLiquidityUsd = Math.max(1000, Number(cfg.sniper_min_liquidity_usd ?? 15_000));
  if (!Number.isFinite(verifiedLiquidityUsd) || verifiedLiquidityUsd < minLiquidityUsd) {
    return {
      ok: false,
      code: 'INSUFFICIENT_LIQUIDITY',
      error: `نقدینگی واقعی استخر ($${Math.round(verifiedLiquidityUsd).toLocaleString()}) کمتر از حداقل مجاز شما ($${Math.round(minLiquidityUsd).toLocaleString()}) است.`,
    };
  }

  const maxPairAgeHours = Math.max(0.05, Math.min(720, Number(cfg.sniper_max_pair_age_hours ?? 168)));
  const maxPairAgeMinutes = Math.max(
    1,
    Math.min(
      43200,
      Math.min(
        Number(cfg.sniper_max_pair_age_minutes ?? Math.round(maxPairAgeHours * 60)),
        Math.round(maxPairAgeHours * 60)
      )
    )
  );
  const nowMs = Date.now();
  const verifiedAgeMinutes =
    typeof livePool.pairCreatedAt === 'number' && Number.isFinite(livePool.pairCreatedAt) && livePool.pairCreatedAt > 0
      ? Math.max(0.5, Number(((nowMs - livePool.pairCreatedAt) / 60_000).toFixed(1)))
      : null;
  const verifiedAgeHours = verifiedAgeMinutes !== null ? Number((verifiedAgeMinutes / 60).toFixed(2)) : null;

  if (verifiedAgeMinutes === null && maxPairAgeMinutes <= 60) {
    return {
      ok: false,
      code: 'PAIR_AGE_UNKNOWN',
      error: 'زمان ساخت استخر برای فیلتر فوق‌تازه نامعلوم است (Fail-Closed).',
    };
  }
  if (verifiedAgeMinutes !== null && verifiedAgeMinutes > maxPairAgeMinutes) {
    return {
      ok: false,
      code: 'PAIR_TOO_OLD',
      error: `سن واقعی استخر (${Math.round(verifiedAgeMinutes)} دقیقه) از سقف مجاز شما (${maxPairAgeMinutes} دقیقه) بیشتر است.`,
    };
  }
  if (
    verifiedAgeMinutes === null &&
    clientCandidate?.ageHours !== undefined &&
    clientCandidate.ageHours !== null &&
    Number(clientCandidate.ageHours) * 60 > maxPairAgeMinutes
  ) {
    return {
      ok: false,
      code: 'PAIR_TOO_OLD',
      error: 'سن جفت‌ارز از سقف مجاز شما بیشتر است.',
    };
  }

  const vol5m = Number(livePool.volume?.m5 || 0);
  const vol1h = Number(livePool.volume?.h1 || 0);
  const vol24h = Number(livePool.volume?.h24 || 0);
  const buys5m = Number(livePool.txns?.m5?.buys || 0);
  const sells5m = Number(livePool.txns?.m5?.sells || 0);
  const buys1h = Number(livePool.txns?.h1?.buys || buys5m);
  const sells1h = Number(livePool.txns?.h1?.sells || sells5m);
  const mcapUsd = typeof livePool.marketCap === 'number' ? livePool.marketCap : typeof livePool.fdv === 'number' ? livePool.fdv : null;
  const hasSocials = Boolean((livePool.info?.websites?.length || 0) > 0 || (livePool.info?.socials?.length || 0) > 0);
  const buySellRatio1h = sells1h > 0 ? Number((buys1h / sells1h).toFixed(2)) : buys1h > 0 ? 5 : 1;

  if (adv.minMcapUsd && (mcapUsd === null || mcapUsd < adv.minMcapUsd)) {
    return { ok: false, code: 'MCAP_OUT_OF_RANGE', error: 'ارزش بازار کمتر از حداقل فیلتر شماست.' };
  }
  if (adv.maxMcapUsd && mcapUsd !== null && mcapUsd > adv.maxMcapUsd) {
    return { ok: false, code: 'MCAP_OUT_OF_RANGE', error: 'ارزش بازار بیشتر از حداکثر فیلتر شماست.' };
  }
  if (adv.minVolume5mUsd && vol5m < adv.minVolume5mUsd) {
    return { ok: false, code: 'VOLUME_TOO_LOW', error: 'حجم ۵ دقیقه توکن کمتر از حد مجاز شماست.' };
  }
  if (adv.minVolume1hUsd && vol1h < adv.minVolume1hUsd) {
    return { ok: false, code: 'VOLUME_TOO_LOW', error: 'حجم ۱ ساعت توکن کمتر از حد مجاز شماست.' };
  }
  if (adv.minBuys5m && buys5m < adv.minBuys5m) {
    return { ok: false, code: 'INSUFFICIENT_MOMENTUM', error: 'تعداد خرید ۵ دقیقه‌ای کمتر از فیلتر شماست.' };
  }
  if (adv.minBuySellRatio && buySellRatio1h < adv.minBuySellRatio) {
    return { ok: false, code: 'INSUFFICIENT_MOMENTUM', error: 'نسبت خرید به فروش کمتر از فیلتر شماست.' };
  }
  if (adv.requireSocials && !hasSocials) {
    return { ok: false, code: 'MISSING_SOCIALS', error: 'توکن فاقد لینک وب‌سایت/شبکه اجتماعی تاییدشده است.' };
  }

  const symbol = String(livePool.baseToken?.symbol || registeredRecord?.candidate.symbol || 'TOKEN')
    .toUpperCase()
    .trim();
  const resolvedSource: 'CEX_NEW_LISTING' | 'DEX_BOOM_MEME' =
    livePool.isOnCentralizedHint || registeredRecord?.candidate.source === 'CEX_NEW_LISTING'
      ? 'CEX_NEW_LISTING'
      : 'DEX_BOOM_MEME';

  const verifiedCandidate: SniperCandidate = {
    candidateId: registeredRecord?.candidateId || randomId('cand'),
    discoveredAtMs: registeredRecord?.discoveredAtMs || nowMs,
    expiresAtMs: registeredRecord?.expiresAtMs || nowMs + SNIPER_CANDIDATE_TTL_MS,
    provenance: 'SERVER_VERIFIED',
    symbol,
    name: String(livePool.baseToken?.name || symbol),
    chainId,
    tokenAddress: String(livePool.baseToken?.address || rawTokenAddr).trim(),
    pairAddress: String(livePool.pairAddress || rawPairAddr || rawTokenAddr).trim(),
    dexId: String(livePool.dexId || 'dex').trim(),
    source: resolvedSource,
    safetyScore: verifiedSafetyScore,
    liquidityUsd: verifiedLiquidityUsd,
    priceUsd: livePriceUsd,
    change5mPct: Number(livePool.priceChange?.m5 || 0),
    change1hPct: Number(livePool.priceChange?.h1 || 0),
    change24hPct: Number(livePool.priceChange?.h24 || 0),
    volume5mUsd: vol5m,
    volume1hUsd: vol1h,
    volume24hUsd: vol24h,
    buys5m,
    sells5m,
    buys1h,
    sells1h,
    buySellRatio1h,
    ageHours: verifiedAgeHours,
    ageMinutes: verifiedAgeMinutes,
    mcapUsd,
    hasSocials,
    imageUrl: livePool.info?.imageUrl || null,
    isOnCentralizedHint: Boolean(livePool.isOnCentralizedHint),
    riskFlags: combinedFlags,
    trustWalletSwapUrl: livePool.trustWallet.trustWalletDappUrl,
    dexScreenerUrl: livePool.trustWallet.dexScreenerUrl,
  };

  return { ok: true, candidate: verifiedCandidate };
}

export async function executeSniperBuyForCandidate(params: {
  env: Env;
  userId: string;
  cfg: UserBotConfigRow;
  pick: SniperCandidate;
  bypassDedupe?: boolean;
}): Promise<{ ok: boolean; tradeId?: string; reason?: string; trustWalletSwapUrl?: string }> {
  return runWithUserExecutionLock(params.userId, async () => executeSniperBuyForCandidateLocked(params));
}

async function executeSniperBuyForCandidateLocked(params: {
  env: Env;
  userId: string;
  cfg: UserBotConfigRow;
  pick: SniperCandidate;
  bypassDedupe?: boolean;
}): Promise<{ ok: boolean; tradeId?: string; reason?: string; trustWalletSwapUrl?: string }> {
  const { env, userId, cfg, bypassDedupe } = params;
  const rawPick = params.pick;

  const onboardingGate = await checkPreTradeOnboardingGate(env.DB, userId);
  if (!onboardingGate.ok) {
    return { ok: false, reason: `${onboardingGate.code}: ${onboardingGate.error}` };
  }

  if (cfg.trading_mode === 'LIVE') {
    const liveVer = await enforceLiveVerificationOrFail(env, userId);
    if (!liveVer.ok) {
      return { ok: false, reason: liveVer.code };
    }
    const feeCheck = await checkLiveFeeEnforcement(env.DB, userId);
    if (!feeCheck.allowed) {
      return { ok: false, reason: 'FEE_SETTLEMENT_REQUIRED' };
    }
  }

  if (
    !rawPick ||
    !rawPick.chainId ||
    !rawPick.tokenAddress ||
    !rawPick.symbol ||
    !Number.isFinite(Number(rawPick.priceUsd)) ||
    Number(rawPick.priceUsd) <= 0
  ) {
    return { ok: false, reason: 'INVALID_CANDIDATE_PAYLOAD' };
  }

  if (rawPick.expiresAtMs && Date.now() > rawPick.expiresAtMs) {
    return { ok: false, reason: 'STALE_CANDIDATE' };
  }

  const pick: SniperCandidate = {
    ...rawPick,
    chainId: normalizeDexChainId(String(rawPick.chainId)),
    tokenAddress: String(rawPick.tokenAddress).trim(),
    pairAddress: String(rawPick.pairAddress || rawPick.tokenAddress).trim(),
    dexId: String(rawPick.dexId || 'dex').trim(),
    symbol: String(rawPick.symbol).toUpperCase().trim(),
    name: String(rawPick.name || rawPick.symbol).trim(),
    source: rawPick.source === 'CEX_NEW_LISTING' ? 'CEX_NEW_LISTING' : 'DEX_BOOM_MEME',
    safetyScore: Number.isFinite(Number(rawPick.safetyScore)) ? Number(rawPick.safetyScore) : 0,
    liquidityUsd: Number.isFinite(Number(rawPick.liquidityUsd)) ? Number(rawPick.liquidityUsd) : 0,
    priceUsd: Number(rawPick.priceUsd),
    change5mPct: Number.isFinite(Number(rawPick.change5mPct)) ? Number(rawPick.change5mPct) : 0,
    change1hPct: Number.isFinite(Number(rawPick.change1hPct)) ? Number(rawPick.change1hPct) : 0,
    change24hPct: Number.isFinite(Number(rawPick.change24hPct)) ? Number(rawPick.change24hPct) : 0,
    riskFlags: Array.isArray(rawPick.riskFlags) ? rawPick.riskFlags : [],
  };

  const minSafetyScore = Math.max(30, Math.min(99, Number(cfg.sniper_min_safety_score ?? 70)));
  if (pick.safetyScore < minSafetyScore) {
    return { ok: false, reason: 'SAFETY_SCORE_TOO_LOW' };
  }
  const minLiquidityUsd = Math.max(1000, Number(cfg.sniper_min_liquidity_usd ?? 15_000));
  if (pick.liquidityUsd < minLiquidityUsd) {
    return { ok: false, reason: 'INSUFFICIENT_LIQUIDITY' };
  }
  if (pick.riskFlags.some(isDangerousSniperFlag)) {
    return { ok: false, reason: 'HIGH_RISK_FLAGS' };
  }

  const maxOpenSniper = Math.max(1, Math.min(50, Number(cfg.sniper_max_open_positions ?? 5)));
  const openDexRows = await env.DB.prepare(
    `SELECT tx_hash, note, dex_id FROM dex_trades WHERE user_id = ? AND status IN ('OPEN', 'PENDING_SIGN')`
  )
    .bind(userId)
    .all<{ tx_hash: string | null; note: string | null; dex_id: string | null }>()
    .catch(() => ({ results: [] as Array<{ tx_hash: string | null; note: string | null; dex_id: string | null }> }));
  const isPaperMode = cfg.trading_mode !== 'LIVE';
  const openSniperCount = (openDexRows.results || []).filter(
    (r) => isSniperDexTradeRow(r) && isPaperDexTradeRow(r) === isPaperMode
  ).length;
  if (openSniperCount >= maxOpenSniper) {
    return { ok: false, reason: 'SNIPER_MAX_OPEN_POSITIONS_REACHED' };
  }

  if (!bypassDedupe) {
    const recentBuy = await env.DB.prepare(
      `SELECT id FROM dex_trades
       WHERE user_id = ? AND LOWER(token_address) = LOWER(?) AND opened_at >= datetime('now', '-24 hours')
       LIMIT 1`
    )
      .bind(userId, pick.tokenAddress)
      .first<{ id: string }>()
      .catch(() => null);
    if (recentBuy) return { ok: false, reason: 'ALREADY_SNIPED_24H' };
  }

  const requestedBudgetUsd = Math.max(5, Math.min(5000, Number(cfg.sniper_budget_usd ?? 25)));
  let liveBalanceArg: { free?: number; total?: number } | null = null;
  if (!isPaperMode) {
    const liveWallet = await getTrustWalletLiveTotalUsd(env.DB, userId, { useFullCache: true }).catch(() => null);
    if (liveWallet && liveWallet.hasWallet && Number(liveWallet.totalUsd) > 0) {
      liveBalanceArg = { free: Number(liveWallet.totalUsd), total: Number(liveWallet.totalUsd) };
    }
  }
  const capSummary = await resolveUserCapitalSummary(env.DB, userId, cfg, liveBalanceArg).catch(() => null);
  const enforceSniperBudget = isPaperMode || Boolean(capSummary?.isCapped) || liveBalanceArg !== null;
  const budgetUsd =
    capSummary && enforceSniperBudget
      ? Number(Math.min(requestedBudgetUsd, capSummary.remainingBudgetUsd).toFixed(2))
      : requestedBudgetUsd;
  if (enforceSniperBudget && (!capSummary || capSummary.remainingBudgetUsd < 5 || budgetUsd < 5)) {
    return { ok: false, reason: 'BOT_BUDGET_CAP_REACHED' };
  }

  const tpPct = Math.max(5, Math.min(500, Number(cfg.sniper_tp_pct ?? 35)));
  const slPct = Math.max(3, Math.min(80, Number(cfg.sniper_sl_pct ?? 15)));
  const qty = Number((budgetUsd / pick.priceUsd).toFixed(6));
  const slUsd = Number((pick.priceUsd * (1 - slPct / 100)).toFixed(8));
  const tp1Usd = Number((pick.priceUsd * (1 + tpPct / 100)).toFixed(8));

  if (cfg.trading_mode === 'PAPER') {
    const debit = await atomicDebitPaperBalance(env.DB, userId, budgetUsd);
    if (!debit.ok) {
      return { ok: false, reason: 'INSUFFICIENT_PAPER_BALANCE' };
    }

    const tradeId = randomId('dtr');
    try {
      await env.DB.prepare(
        `INSERT INTO dex_trades (id, user_id, chain_id, dex_id, pair_address, token_address, token_symbol, quote_symbol, direction, amount_usd, token_qty, entry_price_usd, peak_price_usd, stop_loss_usd, tp1_usd, tx_hash, status, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'USDT', 'BUY', ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`
      )
        .bind(
          tradeId,
          userId,
          pick.chainId,
          pick.dexId,
          pick.pairAddress,
          pick.tokenAddress,
          pick.symbol,
          budgetUsd,
          qty,
          pick.priceUsd,
          pick.priceUsd,
          slUsd,
          tp1Usd,
          `PAPER_SNIPER_${Date.now()}`,
          `[شکارچی دمو ${pick.source === 'CEX_NEW_LISTING' ? 'لیستینگ جدید' : 'میم‌کوین داغ'}] امنیت ${pick.safetyScore}/100 · TP +${tpPct}% / SL -${slPct}%`
        )
        .run();
    } catch (err) {
      await atomicCreditPaperBalance(env.DB, userId, budgetUsd).catch(() => {});
      throw err;
    }

    await recordPaperWalletLedger(env.DB, {
      userId,
      eventType: 'SNIPER_OPEN',
      amountUsd: -budgetUsd,
      balanceAfter: debit.balanceAfter,
      note: `Sniper Demo ${pick.symbol} (${pick.chainId})`,
    });

    await logAudit(
      env.DB,
      userId,
      'ORDER',
      'INFO',
      `🎯 شکارچی دمو: خرید $${budgetUsd} از ${pick.symbol} (${pick.chainId.toUpperCase()} · امنیت ${pick.safetyScore}/100 · رشد ۱ساعته ${pick.change1hPct.toFixed(1)}%)`,
      pick.symbol
    );
    await pushNotification(
      env.DB,
      userId,
      'TRADE',
      `🎯 شکار خودکار ${pick.symbol} ($${budgetUsd})`,
      `${pick.source === 'CEX_NEW_LISTING' ? 'لیستینگ صرافی معتبر' : 'میم‌کوین داغ و تاییدشده'} روی ${pick.chainId} · امتیاز امنیت ${pick.safetyScore}/100`
    );
    await publishSniperSignal(env, {
      userId,
      symbol: pick.symbol,
      name: pick.name,
      chainId: pick.chainId,
      dexId: pick.dexId,
      source: pick.source,
      tokenAddress: pick.tokenAddress,
      priceUsd: pick.priceUsd,
      tpUsd: tp1Usd,
      slUsd,
      tpPct,
      slPct,
      safetyScore: pick.safetyScore,
      liquidityUsd: pick.liquidityUsd,
      mcapUsd: pick.mcapUsd,
      ageMinutes: pick.ageMinutes,
      change5mPct: pick.change5mPct,
      change1hPct: pick.change1hPct,
      buySellRatio1h: pick.buySellRatio1h,
      modeLabel: 'حساب دمو',
      trustWalletSwapUrl: pick.trustWalletSwapUrl,
    }).catch(() => {});

    return { ok: true, tradeId };
  }

  // LIVE mode: when trade_execution_mode === 'AUTO', attempt genuine on-chain execution via user's funded 24/7 Copy-Vault first!
  const slippagePct = Math.max(1, Math.min(35, Number(cfg.sniper_slippage_pct ?? 12)));
  if (cfg.trade_execution_mode === 'AUTO') {
    let vaultExec: { executedOnchain: boolean; txHash: string | null; note: string } = {
      executedOnchain: false,
      txHash: null,
      note: '',
    };
    if (pick.chainId === 'solana') {
      vaultExec = await executeLiveSolanaVaultJupiterSwap(
        env,
        userId,
        pick.tokenAddress,
        budgetUsd,
        Math.round(slippagePct * 100)
      ).catch(() => ({ executedOnchain: false, txHash: null, note: '' }));
    } else if (['bsc', 'base', 'ethereum', 'arbitrum'].includes(pick.chainId)) {
      vaultExec = await executeLiveEvmVaultSwap(
        env,
        userId,
        pick.chainId,
        pick.tokenAddress,
        budgetUsd,
        slippagePct
      ).catch(() => ({ executedOnchain: false, txHash: null, note: '' }));
    }

    if (vaultExec.executedOnchain && vaultExec.txHash) {
      const tradeId = randomId('dtr');
      await env.DB.prepare(
        `INSERT INTO dex_trades (id, user_id, chain_id, dex_id, pair_address, token_address, token_symbol, quote_symbol, direction, amount_usd, token_qty, entry_price_usd, peak_price_usd, stop_loss_usd, tp1_usd, tx_hash, status, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'USDT', 'BUY', ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`
      )
        .bind(
          tradeId,
          userId,
          pick.chainId,
          pick.dexId,
          pick.pairAddress,
          pick.tokenAddress,
          pick.symbol,
          budgetUsd,
          qty,
          pick.priceUsd,
          pick.priceUsd,
          slUsd,
          tp1Usd,
          vaultExec.txHash,
          `[شکارچی واقعی ۲۴/۷ آن‌چین] ${vaultExec.note}`
        )
        .run();

      await logAudit(
        env.DB,
        userId,
        'ORDER',
        'INFO',
        `🎯 شکارچی واقعی آن‌چین: خرید $${budgetUsd} از ${pick.symbol} (${pick.chainId.toUpperCase()} · TX: ${vaultExec.txHash})`,
        pick.symbol
      );
      await pushNotification(
        env.DB,
        userId,
        'TRADE',
        `⚡ خرید خودکار واقعی ${pick.symbol} ($${budgetUsd})`,
        `${vaultExec.note} · TX: ${vaultExec.txHash.slice(0, 14)}...`
      );
      await publishSniperSignal(env, {
        userId,
        symbol: pick.symbol,
        name: pick.name,
        chainId: pick.chainId,
        dexId: pick.dexId,
        source: pick.source,
        tokenAddress: pick.tokenAddress,
        priceUsd: pick.priceUsd,
        tpUsd: tp1Usd,
        slUsd,
        tpPct,
        slPct,
        safetyScore: pick.safetyScore,
        liquidityUsd: pick.liquidityUsd,
        mcapUsd: pick.mcapUsd,
        ageMinutes: pick.ageMinutes,
        change5mPct: pick.change5mPct,
        change1hPct: pick.change1hPct,
        buySellRatio1h: pick.buySellRatio1h,
        slippagePct,
        modeLabel: `خرید آن‌چین واقعی (TX: ${vaultExec.txHash.slice(0, 10)}...)`,
        trustWalletSwapUrl: pick.trustWalletSwapUrl,
      }).catch(() => {});

      return { ok: true, tradeId };
    }
  }

  // Fallback for MANUAL_CONFIRM or unfunded Copy-Vault: create PENDING_SIGN entry & deliver 1-tap Trust Wallet swap link
  const tradeId = randomId('dtr');
  await env.DB.prepare(
    `INSERT INTO dex_trades (id, user_id, chain_id, dex_id, pair_address, token_address, token_symbol, quote_symbol, direction, amount_usd, token_qty, entry_price_usd, peak_price_usd, stop_loss_usd, tp1_usd, status, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'USDT', 'BUY', ?, ?, ?, ?, ?, ?, 'PENDING_SIGN', ?)`
  )
    .bind(
      tradeId,
      userId,
      pick.chainId,
      pick.dexId,
      pick.pairAddress,
      pick.tokenAddress,
      pick.symbol,
      budgetUsd,
      qty,
      pick.priceUsd,
      pick.priceUsd,
      slUsd,
      tp1Usd,
      `[شکارچی واقعی ${pick.source === 'CEX_NEW_LISTING' ? 'لیستینگ جدید' : 'میم‌کوین داغ'}] آماده تایید Trust Wallet`
    )
    .run();

  await pushNotification(
    env.DB,
    userId,
    'TRADE',
    `🎯 فرصت شکار واقعی ${pick.symbol} ($${budgetUsd})`,
    `امتیاز امنیت ${pick.safetyScore}/100 · نقدینگی $${Math.round(pick.liquidityUsd).toLocaleString()} · برای تایید ۱-کلیک در Trust Wallet کلیک کنید.`
  );
  await publishSniperSignal(env, {
    userId,
    symbol: pick.symbol,
    name: pick.name,
    chainId: pick.chainId,
    dexId: pick.dexId,
    source: pick.source,
    tokenAddress: pick.tokenAddress,
    priceUsd: pick.priceUsd,
    tpUsd: tp1Usd,
    slUsd,
    tpPct,
    slPct,
    safetyScore: pick.safetyScore,
    liquidityUsd: pick.liquidityUsd,
    mcapUsd: pick.mcapUsd,
    ageMinutes: pick.ageMinutes,
    change5mPct: pick.change5mPct,
    change1hPct: pick.change1hPct,
    buySellRatio1h: pick.buySellRatio1h,
    slippagePct,
    modeLabel: 'آماده امضا در Trust Wallet',
    trustWalletSwapUrl: pick.trustWalletSwapUrl,
  }).catch(() => {});

  return { ok: true, tradeId, trustWalletSwapUrl: pick.trustWalletSwapUrl };
}

export async function runNewListingAndMemeSniperForUser(
  env: Env,
  userId: string,
  cfg: UserBotConfigRow,
  options?: { forceExecute?: boolean }
): Promise<{ ok: boolean; scannedCount: number; boughtCount: number; candidates: SniperCandidate[]; reason?: string }> {
  const onboardingGate = await checkPreTradeOnboardingGate(env.DB, userId);
  if (!onboardingGate.ok) {
    return {
      ok: false,
      scannedCount: 0,
      boughtCount: 0,
      candidates: [],
      reason: `${onboardingGate.code}: ${onboardingGate.error}`,
    };
  }

  if (cfg.bot_state !== 'RUNNING_PAPER' && cfg.bot_state !== 'RUNNING_LIVE') {
    return { ok: false, scannedCount: 0, boughtCount: 0, candidates: [], reason: 'BOT_STOPPED' };
  }

  if (cfg.trading_mode === 'LIVE') {
    const liveVer = await enforceLiveVerificationOrFail(env, userId);
    if (!liveVer.ok) {
      return { ok: false, scannedCount: 0, boughtCount: 0, candidates: [], reason: liveVer.code };
    }
    const feeCheck = await checkLiveFeeEnforcement(env.DB, userId);
    if (!feeCheck.allowed) {
      return { ok: false, scannedCount: 0, boughtCount: 0, candidates: [], reason: 'FEE_SETTLEMENT_REQUIRED' };
    }
  }

  let allowedChains = DEFAULT_SNIPER_CHAINS;
  try {
    if (cfg.sniper_networks_json) {
      const parsed = JSON.parse(cfg.sniper_networks_json) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleaned = Array.from(new Set(parsed.map((c) => normalizeDexChainId(String(c))))).filter(Boolean);
        if (cleaned.length > 0) allowedChains = cleaned;
      }
    }
  } catch {
    allowedChains = DEFAULT_SNIPER_CHAINS;
  }

  const minSafetyScore = Math.max(30, Math.min(98, Number(cfg.sniper_min_safety_score ?? 70)));
  const minLiquidityUsd = Math.max(1000, Math.min(10_000_000, Number(cfg.sniper_min_liquidity_usd ?? 15_000)));
  let advancedFilters: Record<string, unknown> = {};
  try {
    if (cfg.sniper_advanced_filters_json) advancedFilters = JSON.parse(cfg.sniper_advanced_filters_json);
  } catch { /* ignore */ }
  const maxPairAgeHours = Math.max(0.05, Math.min(720, Number(cfg.sniper_max_pair_age_hours ?? 168)));
  const maxPairAgeMinutes = Math.max(
    1,
    Math.min(43200, Number(cfg.sniper_max_pair_age_minutes ?? Math.round(maxPairAgeHours * 60)))
  );
  const targetType: SniperTargetType =
    cfg.sniper_target_type === 'CEX_NEW_LISTING' || cfg.sniper_target_type === 'DEX_BOOM_MEME'
      ? cfg.sniper_target_type
      : 'BOTH';

  const discovered = await discoverListingAndBoomCandidates({
    allowedChains,
    minSafetyScore,
    minLiquidityUsd,
    maxPairAgeHours,
    maxPairAgeMinutes,
    targetType,
    advancedFilters,
  });

  if (!discovered.length) {
    return { ok: true, scannedCount: 0, boughtCount: 0, candidates: [] };
  }

  const candidates = await registerSignedSniperCandidates(env, discovered, userId, 'SNIPER_AUTO_SCAN');

  for (const c of candidates.slice(0, 5)) {
    await env.DB.prepare(
      `INSERT INTO new_listing_events (id, symbol, token_address, chain_id, source, safety_score, liquidity_usd, price_usd, change_1h_pct, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        randomId('nle'),
        c.symbol,
        c.tokenAddress,
        c.chainId,
        c.source,
        c.safetyScore,
        c.liquidityUsd,
        c.priceUsd,
        c.change1hPct,
        `${c.name} (${c.dexId})`
      )
      .run()
      .catch(() => {});
  }

  // If user switched Sniper to alert-only (autoExecute === 0) OR global execution mode is MANUAL_CONFIRM,
  // log/return candidates without auto-buying unless explicitly triggered via scan-now execute
  if ((cfg.sniper_auto_execute === 0 || cfg.trade_execution_mode === 'MANUAL_CONFIRM') && !options?.forceExecute) {
    return { ok: true, scannedCount: candidates.length, boughtCount: 0, candidates };
  }

  // Max 1 snipe buy per tick so balance isn't drained simultaneously
  for (const pick of candidates) {
    const verified = await verifyAndResolveSniperCandidateForExecution({
      env,
      userId,
      cfg,
      candidateId: pick.candidateId,
      clientCandidate: pick,
      strictSafetySourceRequired: false,
      strictPairAddress: false,
    });
    if (!verified.ok || !verified.candidate) {
      continue;
    }
    const res = await executeSniperBuyForCandidate({ env, userId, cfg, pick: verified.candidate });
    if (res.ok) {
      return { ok: true, scannedCount: candidates.length, boughtCount: 1, candidates };
    }
    if (res.reason === 'INSUFFICIENT_PAPER_BALANCE' || res.reason === 'BOT_BUDGET_CAP_REACHED' || res.reason === 'SNIPER_MAX_OPEN_POSITIONS_REACHED') {
      return { ok: false, scannedCount: candidates.length, boughtCount: 0, candidates, reason: res.reason };
    }
  }

  return { ok: true, scannedCount: candidates.length, boughtCount: 0, candidates };
}
