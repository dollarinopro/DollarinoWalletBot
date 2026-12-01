import type { ChainId, TokenSecurityReport } from '@dollarino/core';
import { round2 } from '@dollarino/core';
import { getTokenSecurityListStatus, recordBlockedThreat } from '../db/store.js';

const GOPLUS_CHAIN_MAP: Partial<Record<ChainId, string>> = {
  ethereum: '1',
  bsc: '56',
  arbitrum: '42161',
  base: '8453',
};

const securityCache = new Map<string, { expiresAt: number; report: TokenSecurityReport }>();

export interface GlobalBlacklistedToken {
  chain: ChainId;
  tokenAddress: string;
  tokenSymbol: string;
  reason: string;
  addedBy: string;
  addedAt: string;
}

export interface GlobalShieldBlockedEvent {
  id: string;
  walletAddress: string;
  chain: ChainId;
  tokenAddress: string;
  tokenSymbol: string;
  source: 'bot_auto' | 'quick_scalp' | 'compound_hunter' | 'live_swap';
  safetyScore: number;
  reasons: string[];
  blockedAt: string;
}

const globalPlatformBlacklist = new Map<string, GlobalBlacklistedToken>();
const globalBlockedEvents: GlobalShieldBlockedEvent[] = [];
let globalMinSafetyFloor = 45;
let globalTotalScansCount = 0;
let globalTotalBlockedCount = 0;

const VERIFIED_BLUECHIP_TOKENS = new Set<string>([
  'solana:epjfwdd5aufqssqem2qn1xzybapc8g4weggkzwytdt1v', // USDC
  'solana:es9vmfrzacermjfrf4h2fyd4kconky11mcce8benwnyb', // USDT
  'solana:so11111111111111111111111111111111111111112', // WSOL
  'solana:ekpqgsjtjmfqkz9kqansqyxrcf8fbopzlhyxdm65zcjm', // WIF
  'solana:jupyiwryjfskupiha7hker8vutaefosybkedznsdvcn', // JUP
  'solana:dezxaz8z7pnrnrjjz3wxborgixca6xjnb7yab1ppb263', // BONK
  'bsc:0x55d398326f99059ff775485246999027b3197955', // BSC USDT
  'bsc:0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', // BSC USDC
  'bsc:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82', // CAKE
  'base:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', // Base USDC
  'base:0x532f27101965dd16442e59d40670faf5ebb142e4', // BRETT
  'ethereum:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', // ETH USDC
  'ethereum:0xdac17f958d2ee523a2206206994597c13d831ec7', // ETH USDT
  'ethereum:0x6982508145454ce325ddbe47a25d4ec3d2311933', // PEPE
  'arbitrum:0xaf88d065e77c8cc2239327c5edb3a432268e5831', // ARB USDC
]);

export function setGlobalMinSafetyFloor(score: number) {
  globalMinSafetyFloor = Math.max(0, Math.min(95, Math.round(score)));
}

export function addGlobalBlacklistedToken(input: {
  chain: ChainId;
  tokenAddress: string;
  tokenSymbol?: string;
  reason?: string;
  addedBy?: string;
}): GlobalBlacklistedToken {
  const key = `${input.chain}:${input.tokenAddress.toLowerCase()}`;
  const item: GlobalBlacklistedToken = {
    chain: input.chain,
    tokenAddress: input.tokenAddress.trim(),
    tokenSymbol: (input.tokenSymbol || 'TOKEN').toUpperCase(),
    reason: input.reason?.trim() || 'مسدودشده در لیست سیاه سراسری مدیر پلتفرم',
    addedBy: input.addedBy || 'admin',
    addedAt: new Date().toISOString(),
  };
  globalPlatformBlacklist.set(key, item);
  return item;
}

export function removeGlobalBlacklistedToken(chain: ChainId, tokenAddress: string): boolean {
  return globalPlatformBlacklist.delete(`${chain}:${tokenAddress.toLowerCase()}`);
}

export function getGlobalShieldTelemetry() {
  return {
    totalScans: globalTotalScansCount,
    totalBlocked: globalTotalBlockedCount,
    globalMinSafetyFloor,
    globalBlacklist: Array.from(globalPlatformBlacklist.values()),
    recentBlockedEvents: globalBlockedEvents.slice(0, 40),
  };
}

/**
 * Mandatory Unified Pre-Trade Security Shield Gate across ALL Dollarino engines
 * (Copy-Trade Bot, Quick Scalp, Compound Hunter 70/20/10, and Direct Live DEX Swaps).
 */
export async function enforcePreTradeSecurityGate(params: {
  walletAddress: string;
  chain: ChainId;
  tokenAddress: string;
  tokenSymbol: string;
  minSafetyScore?: number;
  listStatus?: 'whitelist' | 'blacklist' | 'neutral' | null;
  source: 'bot_auto' | 'quick_scalp' | 'compound_hunter' | 'live_swap';
}): Promise<{
  allowed: boolean;
  report: TokenSecurityReport;
  blockReasons: string[];
}> {
  globalTotalScansCount++;
  const chainKey = `${params.chain}:${params.tokenAddress.toLowerCase()}`;
  const listStatus = params.listStatus ?? getTokenSecurityListStatus(params.walletAddress, params.chain, params.tokenAddress);
  const globalBan = globalPlatformBlacklist.get(chainKey);
  const report = await scanTokenSecurity(params.chain, params.tokenAddress);
  const blockReasons: string[] = [];

  if (globalBan) {
    blockReasons.push(`مسدود سراسری پلتفرم: ${globalBan.reason}`);
  }
  if (listStatus === 'blacklist') {
    blockReasons.push('توکن در لیست سیاه شخصی کاربر قرار دارد');
  }

  if (listStatus !== 'whitelist') {
    const requiredScore = Math.max(globalMinSafetyFloor, Math.min(95, params.minSafetyScore ?? 55));
    if (report.isHoneypot) {
      blockReasons.push('قرارداد به عنوان Honeypot (غیرقابل فروش) شناسایی شد');
    }
    if (report.verdict === 'danger') {
      blockReasons.push('وضعیت امنیتی بحرانی (Danger)');
    }
    if (report.freezeAuthority && report.safetyScore < 75) {
      blockReasons.push('دارای Freeze Authority فعال با ریسک قفل‌کردن دارایی');
    }
    if (report.buyTaxPct > 15 || report.sellTaxPct > 15) {
      blockReasons.push(`مالیات غیرعادی قرارداد (خرید ${report.buyTaxPct}% / فروش ${report.sellTaxPct}%)`);
    }
    if (report.safetyScore < requiredScore) {
      blockReasons.push(`امتیاز امنیتی (${report.safetyScore}/100) کمتر از حداقل سپر (${requiredScore}/100) است`);
    }
  }

  if (blockReasons.length > 0) {
    globalTotalBlockedCount++;
    const mergedReasons = Array.from(new Set([...blockReasons, ...report.warnings])).slice(0, 4);
    const threatSource: 'blacklist' | 'bot_auto' | 'manual_scan' =
      globalBan || listStatus === 'blacklist'
        ? 'blacklist'
        : params.source === 'live_swap'
          ? 'manual_scan'
          : 'bot_auto';

    recordBlockedThreat(params.walletAddress, {
      chain: params.chain,
      tokenAddress: params.tokenAddress,
      tokenSymbol: params.tokenSymbol,
      safetyScore: globalBan || report.isHoneypot ? Math.min(report.safetyScore, 10) : report.safetyScore,
      verdict: report.isHoneypot || globalBan || report.safetyScore < 45 ? 'danger' : 'caution',
      reasons: mergedReasons,
      source: threatSource,
    });

    globalBlockedEvents.unshift({
      id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      walletAddress: params.walletAddress,
      chain: params.chain,
      tokenAddress: params.tokenAddress,
      tokenSymbol: params.tokenSymbol,
      source: params.source,
      safetyScore: report.safetyScore,
      reasons: mergedReasons,
      blockedAt: new Date().toISOString(),
    });
    if (globalBlockedEvents.length > 80) globalBlockedEvents.length = 80;

    return { allowed: false, report, blockReasons: mergedReasons };
  }

  return { allowed: true, report, blockReasons: [] };
}

/**
 * LIVE Anti-Rug / Honeypot Pre-Trade Security Scanner:
 *  - Solana -> RugCheck API (`api.rugcheck.xyz`)
 *  - EVM (BSC, Base, Ethereum, Arbitrum) -> GoPlus Security API (`api.gopluslabs.io`)
 */
export async function scanTokenSecurity(chain: ChainId, tokenAddress: string): Promise<TokenSecurityReport> {
  const key = `${chain}:${tokenAddress.toLowerCase()}`;
  const cached = securityCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.report;
  }

  let report: TokenSecurityReport;
  if (chain === 'solana') {
    report = await scanSolanaRugCheck(tokenAddress);
  } else {
    report = await scanEvmGoPlus(chain, tokenAddress);
  }

  securityCache.set(key, { expiresAt: Date.now() + 60_000, report });
  return report;
}

async function scanSolanaRugCheck(tokenAddress: string): Promise<TokenSecurityReport> {
  const nowIso = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(
      `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(tokenAddress)}/report/summary`,
      { headers: { Accept: 'application/json', 'User-Agent': 'DollarinoWallet/1.0' }, signal: controller.signal }
    );
    if (!res.ok) throw new Error('rugcheck_http_' + res.status);
    const data = (await res.json()) as {
      score_normalised?: number;
      score?: number;
      lpLockedPct?: number;
      risks?: Array<{ name?: string; description?: string; level?: string }>;
    };

    const risks = Array.isArray(data.risks) ? data.risks : [];
    const warnings = risks.slice(0, 5).map((r) => r.name || r.description || 'ریسک شناسایی‌شده');
    const dangerRisks = risks.filter((r) => r.level === 'danger' || r.level === 'error');
    const mintable = risks.some((r) => (r.name || '').toLowerCase().includes('mint'));
    const freezeAuthority = risks.some((r) => (r.name || '').toLowerCase().includes('freeze'));
    const lpLockedPct = round2(Number(data.lpLockedPct || 0));

    // RugCheck score_normalised: lower = safer (0 = best, 100 = worst)
    const rawNorm = typeof data.score_normalised === 'number' ? data.score_normalised : 25;
    let safetyScore = Math.max(5, Math.min(99, Math.round(100 - rawNorm)));
    if (dangerRisks.length >= 2) safetyScore = Math.min(safetyScore, 35);
    if (freezeAuthority) safetyScore = Math.min(safetyScore, 45);

    const isHoneypot = freezeAuthority && dangerRisks.length > 0;
    const verdict: TokenSecurityReport['verdict'] =
      isHoneypot || safetyScore < 45 ? 'danger' : safetyScore < 72 ? 'caution' : 'safe';

    return {
      chain: 'solana',
      tokenAddress,
      source: 'rugcheck',
      safetyScore,
      verdict,
      isHoneypot,
      buyTaxPct: 0,
      sellTaxPct: 0,
      mintable,
      freezeAuthority,
      lpLockedPct,
      top10HolderPct: 24,
      warnings,
      checkedAt: nowIso,
    };
  } catch {
    return buildHeuristicFallback('solana', tokenAddress);
  } finally {
    clearTimeout(timer);
  }
}

async function scanEvmGoPlus(chain: ChainId, tokenAddress: string): Promise<TokenSecurityReport> {
  const chainNum = GOPLUS_CHAIN_MAP[chain] || '56';
  const nowIso = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(
      `https://api.gopluslabs.io/api/v1/token_security/${chainNum}?contract_addresses=${encodeURIComponent(tokenAddress)}`,
      { headers: { Accept: 'application/json' }, signal: controller.signal }
    );
    if (!res.ok) throw new Error('goplus_http_' + res.status);
    const json = (await res.json()) as {
      result?: Record<
        string,
        {
          is_honeypot?: string;
          buy_tax?: string;
          sell_tax?: string;
          is_mintable?: string;
          can_take_back_ownership?: string;
          hidden_owner?: string;
          is_open_source?: string;
          lp_holders?: Array<{ is_locked?: number; percent?: string }>;
          holders?: Array<{ percent?: string }>;
        }
      >;
    };

    const item = json.result?.[tokenAddress.toLowerCase()] || Object.values(json.result || {})[0];
    if (!item) return buildHeuristicFallback(chain, tokenAddress);

    const isHoneypot = item.is_honeypot === '1';
    const buyTaxPct = round2(Number(item.buy_tax || 0) * 100);
    const sellTaxPct = round2(Number(item.sell_tax || 0) * 100);
    const mintable = item.is_mintable === '1';
    const hiddenOwner = item.hidden_owner === '1' || item.can_take_back_ownership === '1';
    const openSource = item.is_open_source !== '0';

    const lpLockedPct = round2(
      (item.lp_holders || [])
        .filter((h) => h.is_locked === 1)
        .reduce((s, h) => s + Number(h.percent || 0) * 100, 0)
    );
    const top10HolderPct = round2(
      (item.holders || []).slice(0, 10).reduce((s, h) => s + Number(h.percent || 0) * 100, 0)
    );

    const warnings: string[] = [];
    let score = 92;
    if (isHoneypot) {
      score = 5;
      warnings.push('خطر بحرانی: توکن Honeypot (غیرقابل فروش) است!');
    }
    if (!openSource) {
      score -= 22;
      warnings.push('کد قرارداد هوشمند وریفای (Open-Source) نیست');
    }
    if (mintable) {
      score -= 18;
      warnings.push('قابلیت چاپ توکن جدید (Mintable) فعال است');
    }
    if (hiddenOwner) {
      score -= 20;
      warnings.push('مالکیت مخفی یا قابلیت بازپس‌گیری Ownership وجود دارد');
    }
    if (buyTaxPct > 5 || sellTaxPct > 5) {
      score -= Math.min(30, Math.round((buyTaxPct + sellTaxPct) * 1.2));
      warnings.push(`مالیات بالا (خرید ${buyTaxPct}% / فروش ${sellTaxPct}%)`);
    }
    if (top10HolderPct > 50) {
      score -= 15;
      warnings.push(`تمرکز بالای ۱۰ هولدر برتر (${top10HolderPct}%)`);
    }

    score = Math.max(5, Math.min(99, score));
    const verdict: TokenSecurityReport['verdict'] =
      isHoneypot || score < 45 ? 'danger' : score < 72 ? 'caution' : 'safe';

    return {
      chain,
      tokenAddress,
      source: 'goplus',
      safetyScore: score,
      verdict,
      isHoneypot,
      buyTaxPct,
      sellTaxPct,
      mintable,
      freezeAuthority: false,
      lpLockedPct: Math.min(100, lpLockedPct),
      top10HolderPct: Math.min(100, top10HolderPct),
      warnings,
      checkedAt: nowIso,
    };
  } catch {
    return buildHeuristicFallback(chain, tokenAddress);
  } finally {
    clearTimeout(timer);
  }
}

function buildHeuristicFallback(chain: ChainId, tokenAddress: string): TokenSecurityReport {
  const isVerifiedBluechip = VERIFIED_BLUECHIP_TOKENS.has(`${chain}:${tokenAddress.toLowerCase()}`);
  if (isVerifiedBluechip) {
    return {
      chain,
      tokenAddress,
      source: 'heuristic',
      safetyScore: 88,
      verdict: 'safe',
      isHoneypot: false,
      buyTaxPct: 0,
      sellTaxPct: 0,
      mintable: false,
      freezeAuthority: false,
      lpLockedPct: 95,
      top10HolderPct: 18,
      warnings: [],
      checkedAt: new Date().toISOString(),
    };
  }
  return {
    chain,
    tokenAddress,
    source: 'heuristic',
    safetyScore: 58,
    verdict: 'caution',
    isHoneypot: false,
    buyTaxPct: 0,
    sellTaxPct: 0,
    mintable: false,
    freezeAuthority: false,
    lpLockedPct: 60,
    top10HolderPct: 35,
    warnings: ['اسکن زنده کامل قرارداد در دسترس نبود (امتیاز احتیاطی ۵۸ — در صورت سخت‌گیری سپر مسدود می‌شود)'],
    checkedAt: new Date().toISOString(),
  };
}
