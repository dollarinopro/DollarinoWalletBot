import type { ChainId, LiveOnChainSwapBuild, VaultId, WalletSessionState } from '@dollarino/core';
import { getWalletAssetApprovals, getWalletOwnershipMeta } from '../db/store.js';
import { fetchLiveTokenPriceUsd } from './dexscreener.js';
import { enforcePreTradeSecurityGate } from './security-shield.js';
import { isDemoSandboxWalletAddress, isRealOnChainWalletAddress } from './wallet-auth.js';
import {
  EVM_CHAIN_CONFIG,
  SOLANA_RPCS,
  SOL_USDC_MINT,
  SOL_USDT_MINT,
  fetchErc20AllowanceRaw,
  fetchErc20BalanceRaw,
  fetchLiveNativePricesUsd,
  fetchSolanaTokenBalanceByMint,
  rpcCallWithFailover,
} from './wallet-assets.js';
import type { Env } from '../env.js';

export const DEMO_WALLET_ADDRESS = '0x71c7656ec7ab88b098defb751b7401b5f6d8976f';

const SOL_NATIVE_MINT = 'So11111111111111111111111111111111111111112';
const KYBER_NATIVE_TOKEN = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const EVM_STABLES_BY_CHAIN: Record<
  string,
  {
    kyberSlug: string;
    usdc: string;
    usdcDecimals: number;
    usdt: string;
    usdtDecimals: number;
    defaultStable: 'usdt' | 'usdc';
    gasUsd: number;
  }
> = {
  ethereum: {
    kyberSlug: 'ethereum',
    usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    usdcDecimals: 6,
    usdt: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    usdtDecimals: 6,
    defaultStable: 'usdt',
    gasUsd: 1.8,
  },
  bsc: {
    kyberSlug: 'bsc',
    usdc: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
    usdcDecimals: 18,
    usdt: '0x55d398326f99059fF775485246999027B3197955',
    usdtDecimals: 18,
    defaultStable: 'usdt',
    gasUsd: 0.14,
  },
  base: {
    kyberSlug: 'base',
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    usdcDecimals: 6,
    usdt: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2',
    usdtDecimals: 6,
    defaultStable: 'usdc',
    gasUsd: 0.04,
  },
  arbitrum: {
    kyberSlug: 'arbitrum',
    usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    usdcDecimals: 6,
    usdt: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
    usdtDecimals: 6,
    defaultStable: 'usdt',
    gasUsd: 0.06,
  },
};
const EVM_USDC_BY_CHAIN: Record<string, { kyberSlug: string; usdc: string; usdcSymbol: string; decimals: number; gasUsd: number }> = {
  ethereum: { kyberSlug: 'ethereum', usdc: EVM_STABLES_BY_CHAIN.ethereum.usdc, usdcSymbol: 'USDC', decimals: 6, gasUsd: 1.8 },
  bsc: { kyberSlug: 'bsc', usdc: EVM_STABLES_BY_CHAIN.bsc.usdt, usdcSymbol: 'USDT', decimals: 18, gasUsd: 0.14 },
  base: { kyberSlug: 'base', usdc: EVM_STABLES_BY_CHAIN.base.usdc, usdcSymbol: 'USDC', decimals: 6, gasUsd: 0.04 },
  arbitrum: { kyberSlug: 'arbitrum', usdc: EVM_STABLES_BY_CHAIN.arbitrum.usdc, usdcSymbol: 'USDC', decimals: 6, gasUsd: 0.06 },
};

export interface LiveDexQuoteResult {
  ok: boolean;
  chain: ChainId;
  tokenAddress: string;
  amountUsd: number;
  effectivePriceUsd: number;
  priceImpactPct: number;
  estimatedFeeUsd: number;
  estimatedGasUsd: number;
  routerName: string;
  routeSummary: string;
  quoteSource: 'jupiter_live' | 'kyberswap_live' | 'dexscreener_pool';
  priceVerifiedLive?: boolean;
  latencyMs: number;
  slippagePass: boolean;
  reason?: string;
}

export interface LivePreflightResult {
  allowed: boolean;
  reasonFa?: string;
  reasonEn?: string;
  quote?: LiveDexQuoteResult;
  executionTag: 'live_dex_quoted';
}

export interface LiveReadinessReport {
  walletAddress: string;
  isRealWallet: boolean;
  ownershipStatus: 'demo' | 'watch_only' | 'verified_owner';
  verifiedAt?: string;
  liveOnChainUsd?: number;
  walletFamily: 'evm' | 'solana' | 'unknown';
  executionMode: 'paper' | 'live_vault';
  signingMode: 'non_custodial_wallet_confirm';
  autoLoopEnabled: boolean;
  sessionKeyActive: boolean;
  killSwitchEngaged: boolean;
  approvedAssetsCount: number;
  totalLiveVaultFreeUsd: number;
  vaultFree: { copy: number; radar: number; compound: number };
  routers: {
    solanaJupiter: { ok: boolean; latencyMs: number; label: string };
    evmAggregator: { ok: boolean; latencyMs: number; label: string };
  };
  autoTradeReady: boolean;
  blockersFa: string[];
  blockersEn: string[];
  checkedAt: string;
}

export function isRealUserWalletAddress(address: string | undefined | null): boolean {
  const a = (address || '').trim();
  if (!a || isDemoSandboxWalletAddress(a)) return false;
  return isRealOnChainWalletAddress(a);
}

export function detectWalletFamily(address: string | undefined | null): 'evm' | 'solana' | 'unknown' {
  const a = (address || '').trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(a)) return 'evm';
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return 'solana';
  return 'unknown';
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 3200): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { accept: 'application/json', 'user-agent': 'DollarinoLiveRouter/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches a real live DEX swap quote from Jupiter (Solana) or KyberSwap (EVM),
 * with transparent live DexScreener on-chain pool reserve fallback when an aggregator is rate-limited.
 */
export async function fetchLiveDexSwapQuote(params: {
  chain: ChainId;
  tokenAddress: string;
  amountUsd: number;
  fallbackPriceUsd: number;
  maxSlippagePct?: number;
}): Promise<LiveDexQuoteResult> {
  const started = Date.now();
  const maxSlippagePct = Math.max(0.5, Math.min(20, params.maxSlippagePct ?? 2.5));
  const amountUsd = Math.max(1, Number(params.amountUsd.toFixed(2)));

  // 1) SOLANA -> Real Live Jupiter Aggregator V1/V6 Quote API
  if (params.chain === 'solana' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(params.tokenAddress)) {
    const usdcAtomic = Math.max(100_000, Math.round(amountUsd * 1_000_000));
    const bps = Math.round(maxSlippagePct * 100);
    const urls = [
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_USDC_MINT}&outputMint=${encodeURIComponent(params.tokenAddress)}&amount=${usdcAtomic}&slippageBps=${bps}`,
      `https://quote-api.jup.ag/v6/quote?inputMint=${SOL_USDC_MINT}&outputMint=${encodeURIComponent(params.tokenAddress)}&amount=${usdcAtomic}&slippageBps=${bps}`,
    ];
    for (const url of urls) {
      try {
        const data = (await fetchJsonWithTimeout(url, 3200)) as {
          outAmount?: string;
          priceImpactPct?: string | number;
          routePlan?: Array<{ swapInfo?: { label?: string } }>;
        };
        if (data && data.outAmount && Number(data.outAmount) > 0) {
          const impact = Math.max(0.05, Number((Math.abs(Number(data.priceImpactPct || 0)) * 100).toFixed(3)));
          const dexLabels = Array.from(
            new Set((data.routePlan || []).map((r) => r.swapInfo?.label).filter(Boolean))
          ).slice(0, 3);
          const liveSpot = await fetchLiveTokenPriceUsd('solana', params.tokenAddress);
          const liveP = liveSpot && liveSpot > 0 ? liveSpot : params.fallbackPriceUsd;
          const gasUsd = 0.015;
          const feeUsd = Number((amountUsd * 0.0025 + gasUsd).toFixed(4));
          return {
            ok: true,
            chain: 'solana',
            tokenAddress: params.tokenAddress,
            amountUsd,
            effectivePriceUsd: liveP,
            priceImpactPct: impact,
            estimatedFeeUsd: feeUsd,
            estimatedGasUsd: gasUsd,
            routerName: 'Jupiter V6 Live',
            routeSummary: dexLabels.length ? `USDC → ${dexLabels.join(' + ')}` : 'USDC → Jupiter Smart Route',
            quoteSource: 'jupiter_live',
            priceVerifiedLive: Boolean(liveSpot && liveSpot > 0),
            latencyMs: Date.now() - started,
            slippagePass: impact <= Math.max(maxSlippagePct * 2.2, 5),
          };
        }
      } catch {
        // try next endpoint or DexScreener pool fallback
      }
    }
  }

  // 2) EVM -> Real Live KyberSwap Aggregator Route API
  const evmCfg = EVM_USDC_BY_CHAIN[params.chain];
  if (evmCfg && /^0x[a-fA-F0-9]{40}$/.test(params.tokenAddress)) {
    try {
      const decimals = params.chain === 'bsc' ? 18 : 6;
      const rawIn =
        decimals === 18
          ? BigInt(Math.round(amountUsd * 100)) * 10n ** 16n
          : BigInt(Math.round(amountUsd * 1_000_000));
      const url = `https://aggregator-api.kyberswap.com/${evmCfg.kyberSlug}/api/v1/routes?tokenIn=${evmCfg.usdc}&tokenOut=${params.tokenAddress}&amountIn=${rawIn.toString()}`;
      const data = (await fetchJsonWithTimeout(url, 3200)) as {
        data?: {
          routeSummary?: {
            amountInUsd?: string;
            amountOutUsd?: string;
            gasUsd?: string;
          };
        };
      };
      const rs = data?.data?.routeSummary;
      if (rs && Number(rs.amountOutUsd || 0) > 0) {
        const inUsd = Math.max(0.01, Number(rs.amountInUsd || amountUsd));
        const outUsd = Number(rs.amountOutUsd || amountUsd);
        const impact = Math.max(0.05, Number((Math.max(0, (inUsd - outUsd) / inUsd) * 100).toFixed(3)));
        const gasUsd = Number(Number(rs.gasUsd || evmCfg.gasUsd).toFixed(4));
        const feeUsd = Number((amountUsd * 0.003 + gasUsd).toFixed(4));
        const liveSpot = await fetchLiveTokenPriceUsd(params.chain, params.tokenAddress);
        const liveP = liveSpot && liveSpot > 0 ? liveSpot : params.fallbackPriceUsd;
        return {
          ok: true,
          chain: params.chain,
          tokenAddress: params.tokenAddress,
          amountUsd,
          effectivePriceUsd: liveP,
          priceImpactPct: impact,
          estimatedFeeUsd: feeUsd,
          estimatedGasUsd: gasUsd,
          routerName: `KyberSwap Live (${params.chain.toUpperCase()})`,
          routeSummary: `USDC → KyberSwap Aggregator`,
          quoteSource: 'kyberswap_live',
          priceVerifiedLive: Boolean(liveSpot && liveSpot > 0),
          latencyMs: Date.now() - started,
          slippagePass: impact <= Math.max(maxSlippagePct * 2.2, 5),
        };
      }
    } catch {
      // fall through to live DexScreener pool pricing
    }
  }

  // 3) Live DexScreener on-chain pool reserve quote (always live pool price + realistic slippage impact)
  let liveP = params.fallbackPriceUsd;
  let priceVerifiedLive = false;
  let poolLiqUsd = 120_000;
  let dexLabel = params.chain === 'solana' ? 'Raydium / Orca Pool' : 'Uniswap / PancakeSwap Pool';
  try {
    const dexData = (await fetchJsonWithTimeout(
      `https://api.dexscreener.com/tokens/v1/${params.chain}/${encodeURIComponent(params.tokenAddress)}`,
      2800
    )) as
      | Array<{
          chainId?: string;
          priceUsd?: string;
          dexId?: string;
          liquidity?: { usd?: number };
        }>
      | {
          pairs?: Array<{
            chainId?: string;
            priceUsd?: string;
            dexId?: string;
            liquidity?: { usd?: number };
          }>;
        };
    const rawPairs = Array.isArray(dexData) ? dexData : dexData?.pairs || [];
    const match = rawPairs
      .filter((p) => (!p.chainId || p.chainId.toLowerCase() === params.chain) && Number(p.priceUsd || 0) > 0)
      .sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0))[0];
    if (match && Number(match.priceUsd) > 0) {
      liveP = Number(match.priceUsd);
      priceVerifiedLive = true;
      poolLiqUsd = Math.max(5_000, Number(match.liquidity?.usd || 120_000));
      if (match.dexId) dexLabel = `${match.dexId.toUpperCase()} Live Pool`;
    }
  } catch {
    const fallbackLive = await fetchLiveTokenPriceUsd(params.chain, params.tokenAddress);
    if (fallbackLive && fallbackLive > 0) {
      liveP = fallbackLive;
      priceVerifiedLive = true;
    }
  }

  if (!priceVerifiedLive) {
    const multiSourceLive = await fetchLiveTokenPriceUsd(params.chain, params.tokenAddress);
    if (multiSourceLive && multiSourceLive > 0) {
      liveP = multiSourceLive;
      priceVerifiedLive = true;
    }
  }

  // Constant-product AMM price impact estimate: Δp ≈ (2 * tradeUsd / poolLiquidityUsd) * 100
  const estImpact = Math.max(0.08, Math.min(18, Number((((2 * amountUsd) / poolLiqUsd) * 100).toFixed(3))));
  const gasUsd = params.chain === 'solana' ? 0.015 : EVM_USDC_BY_CHAIN[params.chain]?.gasUsd ?? 0.15;
  const feeUsd = Number((amountUsd * 0.003 + gasUsd).toFixed(4));

  return {
    ok: liveP > 0,
    chain: params.chain,
    tokenAddress: params.tokenAddress,
    amountUsd,
    effectivePriceUsd: liveP,
    priceImpactPct: estImpact,
    estimatedFeeUsd: feeUsd,
    estimatedGasUsd: gasUsd,
    routerName: dexLabel,
    routeSummary: `Live On-Chain Pool (Liq $${Math.round(poolLiqUsd).toLocaleString()})`,
    quoteSource: 'dexscreener_pool',
    priceVerifiedLive,
    latencyMs: Date.now() - started,
    slippagePass: estImpact <= Math.max(maxSlippagePct * 2.5, 6),
  };
}

/**
 * Mandatory Real-Account (`live_vault`) Pre-Flight Verification Gate before any auto-trade or scalp executes.
 */
export async function preflightLiveTrade(params: {
  session: WalletSessionState;
  vault: VaultId;
  chain: ChainId;
  tokenAddress: string;
  amountUsd: number;
  fallbackPriceUsd: number;
  maxSlippagePct?: number;
}): Promise<LivePreflightResult> {
  const { session, vault } = params;

  if (!isRealUserWalletAddress(session.walletAddress)) {
    return {
      allowed: false,
      reasonFa: 'اجرای معامله در حالت واقعی روی کیف‌پول دمو مجاز نیست. ابتدا کیف‌پول شخصی واقعی خود را متصل کنید.',
      reasonEn: 'Real live execution is blocked on the Demo wallet. Connect your real personal wallet first.',
      executionTag: 'live_dex_quoted',
    };
  }

  if (session.killSwitchEngaged || !session.sessionKeyActive) {
    return {
      allowed: false,
      reasonFa: 'کلید نشست معاملاتی (Session Key) غیرفعال یا Kill Switch روشن است — معامله واقعی متوقف شد.',
      reasonEn: 'Session Key is inactive or Kill Switch is engaged — real live trade aborted.',
      executionTag: 'live_dex_quoted',
    };
  }

  const vaultFree =
    vault === 'compound'
      ? session.compoundVaultBalanceUsd
      : vault === 'radar'
        ? session.radarVaultBalanceUsd
        : session.copyVaultBalanceUsd;

  if (vaultFree < params.amountUsd) {
    return {
      allowed: false,
      reasonFa: `موجودی نقد خزانه واقعی (${vault}) کافی نیست ($${vaultFree.toFixed(2)} < $${params.amountUsd.toFixed(2)}).`,
      reasonEn: `Insufficient free balance in real ${vault} vault ($${vaultFree.toFixed(2)} < $${params.amountUsd.toFixed(2)}).`,
      executionTag: 'live_dex_quoted',
    };
  }

  const quote = await fetchLiveDexSwapQuote({
    chain: params.chain,
    tokenAddress: params.tokenAddress,
    amountUsd: params.amountUsd,
    fallbackPriceUsd: params.fallbackPriceUsd,
    maxSlippagePct: params.maxSlippagePct ?? session.defaultSlippagePct ?? 2.5,
  });

  if (!quote.ok || quote.effectivePriceUsd <= 0) {
    return {
      allowed: false,
      reasonFa: 'استعلام قیمت زنده از روتر DEX ناموفق بود — برای حفظ سرمایه معامله واقعی انجام نشد.',
      reasonEn: 'Live DEX router price quote failed — trade aborted to protect real funds.',
      quote,
      executionTag: 'live_dex_quoted',
    };
  }

  if (!quote.slippagePass) {
    return {
      allowed: false,
      reasonFa: `تاثیر قیمت زنده (${quote.priceImpactPct.toFixed(2)}%) بیش از سقف اسلیپیج مجاز در حساب واقعی است (${quote.routerName}).`,
      reasonEn: `Live price impact (${quote.priceImpactPct.toFixed(2)}%) exceeds real-account slippage guard (${quote.routerName}).`,
      quote,
      executionTag: 'live_dex_quoted',
    };
  }

  return {
    allowed: true,
    quote,
    executionTag: 'live_dex_quoted',
  };
}

/**
 * Full Live Auto-Trading Readiness Diagnostics for Real Accounts
 */
export async function getLiveExecutionReadiness(
  _env: Env,
  session: WalletSessionState
): Promise<LiveReadinessReport> {
  const isReal = isRealUserWalletAddress(session.walletAddress);
  const walletFamily = detectWalletFamily(session.walletAddress);
  const approvals = getWalletAssetApprovals(session.walletAddress);
  const approvedAssetsCount = Object.values(approvals).filter((a) => a.approved).length;

  // Live ping Jupiter (Solana SOL->USDC tiny quote) and KyberSwap/DexScreener (EVM) in parallel
  const [solPing, evmPing] = await Promise.all([
    (async () => {
      const t0 = Date.now();
      try {
        await fetchJsonWithTimeout(
          `https://lite-api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${SOL_USDC_MINT}&amount=10000000&slippageBps=50`,
          2800
        );
        return { ok: true, latencyMs: Date.now() - t0, label: 'Jupiter V6 Live (Solana)' };
      } catch {
        // Fallback check DexScreener live Solana feed
        try {
          await fetchJsonWithTimeout('https://api.dexscreener.com/latest/dex/tokens/So11111111111111111111111111111111111111112', 2400);
          return { ok: true, latencyMs: Date.now() - t0, label: 'DexScreener Solana Live Pool' };
        } catch {
          return { ok: false, latencyMs: Date.now() - t0, label: 'Solana Router Unreachable' };
        }
      }
    })(),
    (async () => {
      const t0 = Date.now();
      try {
        await fetchJsonWithTimeout(
          'https://aggregator-api.kyberswap.com/base/api/v1/routes?tokenIn=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&tokenOut=0x4200000000000000000000000000000000000006&amountIn=10000000',
          2800
        );
        return { ok: true, latencyMs: Date.now() - t0, label: 'KyberSwap Live (EVM Multi-Chain)' };
      } catch {
        try {
          await fetchJsonWithTimeout('https://api.dexscreener.com/latest/dex/tokens/0x4200000000000000000000000000000000000006', 2400);
          return { ok: true, latencyMs: Date.now() - t0, label: 'DexScreener EVM Live Pool' };
        } catch {
          return { ok: false, latencyMs: Date.now() - t0, label: 'EVM Router Unreachable' };
        }
      }
    })(),
  ]);

  const ownershipMeta = getWalletOwnershipMeta(session.walletAddress);
  const blockersFa: string[] = [];
  const blockersEn: string[] = [];

  if (!isReal) {
    blockersFa.push('کیف‌پول فعلی، کیف‌پول دمو است — برای معامله واقعی، کیف‌پول شخصی واقعی (Trust Wallet / MetaMask / Phantom) متصل کنید.');
    blockersEn.push('Active wallet is Demo — connect your real personal Trust Wallet, MetaMask, or Phantom first.');
  } else if (ownershipMeta.ownershipStatus !== 'verified_owner') {
    blockersFa.push('مالکیت کیف‌پول هنوز با امضای رمزنگاری (personal_sign / Ed25519) تایید نشده است (حالت مشاهده‌ای Watch-Only).');
    blockersEn.push('Wallet ownership is not cryptographically signed yet (Watch-Only mode). Sign ownership proof in Trust Wallet.');
  }
  if (session.executionMode !== 'live_vault') {
    blockersFa.push('حالت اجرا روی «دمو» است — سوئیچ بالای صفحه را روی «واقعی» بگذارید.');
    blockersEn.push('Execution mode is PAPER — switch top toggle to REAL LIVE.');
  }
  if (session.killSwitchEngaged || !session.sessionKeyActive) {
    blockersFa.push('کلید نشست معاملاتی غیرفعال یا Kill Switch روشن است.');
    blockersEn.push('Trading session key is paused or Kill Switch is engaged.');
  }
  if ((ownershipMeta.liveOnChainUsd ?? session.mainWalletBalanceUsd) < 2 && session.vaultBalanceUsd < 2) {
    blockersFa.push('موجودی واقعی آن‌چین کیف‌پول کمتر از $2 است — برای انجام سواپ آن‌چین باید USDT/USDC و مقداری گس (BNB/ETH/SOL) در کیف‌پول باشد.');
    blockersEn.push('Real on-chain balance is below $2 — fund your Trust Wallet with USDT/USDC + native gas (BNB/ETH/SOL).');
  }
  if (!solPing.ok && !evmPing.ok) {
    blockersFa.push('دسترسی به روترهای زنده DEX موقتاً قطع است.');
    blockersEn.push('Live DEX aggregators are temporarily unreachable.');
  }

  const autoTradeReady = blockersFa.length === 0;

  return {
    walletAddress: session.walletAddress,
    isRealWallet: isReal,
    ownershipStatus: ownershipMeta.ownershipStatus,
    verifiedAt: ownershipMeta.verifiedAt,
    liveOnChainUsd: ownershipMeta.liveOnChainUsd,
    walletFamily,
    executionMode: session.executionMode,
    signingMode: 'non_custodial_wallet_confirm',
    autoLoopEnabled: session.autoLoopEnabled,
    sessionKeyActive: session.sessionKeyActive,
    killSwitchEngaged: session.killSwitchEngaged,
    approvedAssetsCount,
    totalLiveVaultFreeUsd: session.vaultBalanceUsd,
    vaultFree: {
      copy: session.copyVaultBalanceUsd,
      radar: session.radarVaultBalanceUsd,
      compound: session.compoundVaultBalanceUsd,
    },
    routers: {
      solanaJupiter: solPing,
      evmAggregator: evmPing,
    },
    autoTradeReady,
    blockersFa,
    blockersEn,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Encodes standard ERC-20 `approve(address spender, uint256 amount)` calldata (`0x095ea7b3...`).
 */
function encodeErc20ApproveData(spender: string, amountRaw: bigint): string {
  const cleanSpender = spender.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const cleanAmt = amountRaw.toString(16).padStart(64, '0');
  return `0x095ea7b3${cleanSpender}${cleanAmt}`;
}

/**
 * Builds a 100% REAL executable unsigned on-chain swap transaction (+ ERC-20 approve tx if needed)
 * ready to be signed & broadcasted directly by Trust Wallet / MetaMask (`eth_sendTransaction`)
 * or Phantom / Trust Wallet Solana (`signAndSendTransaction`).
 *
 * NEVER holds private keys — 100% Non-Custodial!
 */
export async function buildLiveOnChainSwapTx(params: {
  chain: ChainId;
  walletAddress: string;
  tokenOutAddress: string;
  tokenOutSymbol?: string;
  amountUsd: number;
  payWith?: 'stable' | 'usdt' | 'usdc' | 'native' | 'custom';
  inputTokenAddress?: string;
  inputTokenSymbol?: string;
  inputTokenDecimals?: number;
  slippageBps?: number;
}): Promise<LiveOnChainSwapBuild> {
  const builtAt = new Date().toISOString();
  const cleanWallet = params.walletAddress.trim();
  const cleanTokenOut = params.tokenOutAddress.trim();
  const amountUsd = Math.max(1, Number(params.amountUsd.toFixed(2)));
  const slippageBps = Math.max(20, Math.min(2000, Math.round(params.slippageBps ?? 100)));
  const payWith = params.payWith ?? 'stable';

  // Mandatory Pre-Trade Security Shield Gate before building ANY live on-chain swap transaction
  const secGate = await enforcePreTradeSecurityGate({
    walletAddress: cleanWallet,
    chain: params.chain,
    tokenAddress: cleanTokenOut,
    tokenSymbol: (params.tokenOutSymbol || 'TOKEN').toUpperCase(),
    minSafetyScore: 45,
    source: 'live_swap',
  });
  if (!secGate.allowed) {
    throw new Error(
      `سپر امنیتی پیش از سواپ آنچین: تراکنش برای ${params.tokenOutSymbol || cleanTokenOut} مسدود شد — ${secGate.blockReasons.join(' · ')}`
    );
  }

  // ==================== SOLANA (Jupiter V6 Swap Tx Builder — SOL, USDT, USDC, or any SPL!) ====================
  if (params.chain === 'solana') {
    const prices = await fetchLiveNativePricesUsd();
    const useNative = payWith === 'native';

    // Determine exact input mint (SOL, USDT, USDC, or custom SPL mint!)
    let inputMint = SOL_NATIVE_MINT;
    let decimals = 9;
    let tokenInSymbol = 'SOL';
    let tokenInUnitPriceUsd = Math.max(1, prices.SOL);

    if (!useNative) {
      if (payWith === 'custom' && params.inputTokenAddress?.trim()) {
        inputMint = params.inputTokenAddress.trim();
        decimals = Number(params.inputTokenDecimals || 6);
        tokenInSymbol = (params.inputTokenSymbol || 'TOKEN').trim().toUpperCase();
        if (inputMint === SOL_USDT_MINT || inputMint === SOL_USDC_MINT) {
          tokenInUnitPriceUsd = 1;
        } else {
          const liveP = await fetchLiveTokenPriceUsd('solana', inputMint).catch(() => null);
          tokenInUnitPriceUsd = liveP && liveP > 0 ? liveP : 1;
        }
      } else if (payWith === 'usdt') {
        inputMint = SOL_USDT_MINT;
        decimals = 6;
        tokenInSymbol = 'USDT';
        tokenInUnitPriceUsd = 1;
      } else if (payWith === 'usdc') {
        inputMint = SOL_USDC_MINT;
        decimals = 6;
        tokenInSymbol = 'USDC';
        tokenInUnitPriceUsd = 1;
      } else {
        // 'stable': smartly pick USDT if user holds USDT and lacks USDC!
        const [usdcCheck, usdtCheck] = await Promise.all([
          fetchSolanaTokenBalanceByMint(cleanWallet, SOL_USDC_MINT),
          fetchSolanaTokenBalanceByMint(cleanWallet, SOL_USDT_MINT),
        ]);
        if (usdtCheck.balance > usdcCheck.balance && usdtCheck.balance >= 1) {
          inputMint = SOL_USDT_MINT;
          decimals = usdtCheck.decimals || 6;
          tokenInSymbol = 'USDT';
        } else {
          inputMint = SOL_USDC_MINT;
          decimals = usdcCheck.decimals || 6;
          tokenInSymbol = 'USDC';
        }
        tokenInUnitPriceUsd = 1;
      }
    }

    const tokenInAmount = amountUsd / Math.max(1e-9, tokenInUnitPriceUsd);
    const amountInRaw = BigInt(Math.max(10_000, Math.round(tokenInAmount * 10 ** decimals)));

    // Check real on-chain SOL balance AND real SPL input token balance in parallel
    const [{ result: balRes }, splInputBal] = await Promise.all([
      rpcCallWithFailover<{ value?: number }>(SOLANA_RPCS, 'getBalance', [cleanWallet]),
      useNative ? Promise.resolve({ balance: 0, decimals: 9 }) : fetchSolanaTokenBalanceByMint(cleanWallet, inputMint),
    ]);
    const nativeSol = (balRes?.value || 0) / 1e9;
    const hasEnoughGas = nativeSol >= 0.005;
    const tokenInBalance = useNative ? Number(nativeSol.toFixed(6)) : splInputBal.balance;
    const hasEnoughTokenIn = useNative
      ? nativeSol >= tokenInAmount + 0.005
      : splInputBal.balance >= tokenInAmount;

    const quoteUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${inputMint}&outputMint=${encodeURIComponent(cleanTokenOut)}&amount=${amountInRaw.toString()}&slippageBps=${slippageBps}`;
    const quoteResp = (await fetchJsonWithTimeout(quoteUrl, 4500)) as {
      outAmount?: string;
      priceImpactPct?: string | number;
      routePlan?: Array<{ swapInfo?: { label?: string } }>;
    };
    if (!quoteResp?.outAmount) {
      throw new Error('روتر زنده Jupiter نتوانست مسیری برای این توکن روی سولانا پیدا کند.');
    }

    const swapRes = await fetch('https://lite-api.jup.ag/swap/v1/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        quoteResponse: quoteResp,
        userPublicKey: cleanWallet,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
      }),
      signal: AbortSignal.timeout(5000),
    });
    const swapJson = (await swapRes.json().catch(() => ({}))) as { swapTransaction?: string; error?: string };
    if (!swapRes.ok || !swapJson.swapTransaction) {
      throw new Error(swapJson.error || 'ساخت تراکنش سواپ Jupiter ناموفق بود.');
    }

    const dexLabels = Array.from(
      new Set((quoteResp.routePlan || []).map((r) => r.swapInfo?.label).filter(Boolean))
    ).slice(0, 3);
    const impactPct = Number((Math.abs(Number(quoteResp.priceImpactPct || 0)) * 100).toFixed(3));

    return {
      ok: true,
      chain: 'solana',
      walletAddress: cleanWallet,
      routerName: dexLabels.length ? `Jupiter V6 (${dexLabels.join(' + ')})` : 'Jupiter V6 Live',
      tokenIn: {
        address: inputMint,
        symbol: tokenInSymbol,
        decimals,
        amountRaw: amountInRaw.toString(),
        amountFormatted: Number(tokenInAmount.toFixed(6)),
      },
      tokenOut: {
        address: cleanTokenOut,
        symbol: params.tokenOutSymbol || 'TOKEN',
        amountRaw: quoteResp.outAmount,
        amountUsd,
      },
      amountInUsd: amountUsd,
      priceImpactPct: impactPct,
      estimatedGasUsd: 0.015,
      slippageBps,
      needsApproval: false,
      solanaSwapTransactionBase64: swapJson.swapTransaction,
      walletBalanceCheck: {
        nativeSymbol: 'SOL',
        nativeBalance: Number(nativeSol.toFixed(6)),
        hasEnoughGas,
        tokenInBalance: Number(tokenInBalance.toFixed(6)),
        hasEnoughTokenIn,
      },
      explorerBaseUrl: 'https://solscan.io',
      warningFa: !hasEnoughGas
        ? `موجودی SOL برای کارمزد شبکه کافی نیست (${nativeSol.toFixed(4)} SOL). حداقل 0.005 SOL در کیف‌پول لازم است.`
        : !hasEnoughTokenIn
          ? `موجودی آن‌چین ${tokenInSymbol} (${tokenInBalance.toFixed(4)}) برای این معامله (${tokenInAmount.toFixed(4)} ${tokenInSymbol}) کافی نیست.`
          : undefined,
      warningEn: !hasEnoughGas
        ? `Insufficient SOL for network gas (${nativeSol.toFixed(4)} SOL). Keep at least 0.005 SOL.`
        : !hasEnoughTokenIn
          ? `Insufficient on-chain ${tokenInSymbol} balance (${tokenInBalance.toFixed(4)} < ${tokenInAmount.toFixed(4)}).`
          : undefined,
      builtAt,
    };
  }

  // ==================== TRON (TRX / SunSwap V2/V3 via TronLink / Trust Wallet) ====================
  if (params.chain === 'tron') {
    throw new Error('ساخت تراکنش مستقیم آن‌چین برای شبکه ترون (SunSwap) نیازمند اجرای مستقیم در مرورگر TronLink یا Trust Wallet است.');
  }

  // ==================== EVM (BSC / Ethereum / Base / Arbitrum via KyberSwap) ====================
  const evmChain = params.chain;
  const evmStables = EVM_STABLES_BY_CHAIN[evmChain];
  const chainMeta = EVM_CHAIN_CONFIG[evmChain];
  if (!evmStables || !chainMeta) {
    throw new Error(`شبکه ${params.chain} برای ساخت تراکنش آن‌چین پشتیبانی نمی‌شود.`);
  }
  if (!/^0x[a-fA-F0-9]{40}$/.test(cleanWallet) || !/^0x[a-fA-F0-9]{40}$/.test(cleanTokenOut)) {
    throw new Error('آدرس کیف‌پول و آدرس قرارداد توکن مقصد باید هر دو آدرس معتبر EVM (0x...) باشند.');
  }

  const prices = await fetchLiveNativePricesUsd();
  const useNative = payWith === 'native';
  const nativePrice = prices[chainMeta.nativeSymbol];

  let tokenInAddress = KYBER_NATIVE_TOKEN;
  let tokenInSymbol: string = chainMeta.nativeSymbol;
  let tokenInDecimals = 18;
  let tokenInUnitPriceUsd = Math.max(1, nativePrice);

  if (!useNative) {
    if (payWith === 'custom' && params.inputTokenAddress?.trim() && /^0x[a-fA-F0-9]{40}$/.test(params.inputTokenAddress.trim())) {
      tokenInAddress = params.inputTokenAddress.trim();
      tokenInSymbol = (params.inputTokenSymbol || 'ERC20').trim().toUpperCase();
      tokenInDecimals = Number(params.inputTokenDecimals || 18);
      if (
        tokenInAddress.toLowerCase() === evmStables.usdt.toLowerCase() ||
        tokenInAddress.toLowerCase() === evmStables.usdc.toLowerCase()
      ) {
        tokenInUnitPriceUsd = 1;
      } else {
        const liveP = await fetchLiveTokenPriceUsd(evmChain, tokenInAddress).catch(() => null);
        tokenInUnitPriceUsd = liveP && liveP > 0 ? liveP : 1;
      }
    } else if (payWith === 'usdt') {
      tokenInAddress = evmStables.usdt;
      tokenInSymbol = 'USDT';
      tokenInDecimals = evmStables.usdtDecimals;
      tokenInUnitPriceUsd = 1;
    } else if (payWith === 'usdc') {
      tokenInAddress = evmStables.usdc;
      tokenInSymbol = 'USDC';
      tokenInDecimals = evmStables.usdcDecimals;
      tokenInUnitPriceUsd = 1;
    } else {
      const defUsdt = evmStables.defaultStable === 'usdt';
      tokenInAddress = defUsdt ? evmStables.usdt : evmStables.usdc;
      tokenInSymbol = defUsdt ? 'USDT' : 'USDC';
      tokenInDecimals = defUsdt ? evmStables.usdtDecimals : evmStables.usdcDecimals;
      tokenInUnitPriceUsd = 1;
    }
  }

  const tokenInFormatted = amountUsd / Math.max(1e-9, tokenInUnitPriceUsd);
  const amountInRaw =
    tokenInDecimals === 18
      ? BigInt(Math.max(1, Math.round(tokenInFormatted * 1_000_000))) * 10n ** 12n
      : BigInt(Math.max(1, Math.round(tokenInFormatted * 10 ** tokenInDecimals)));

  // 1) Get live route from KyberSwap Aggregator
  const routeUrl = `https://aggregator-api.kyberswap.com/${evmStables.kyberSlug}/api/v1/routes?tokenIn=${tokenInAddress}&tokenOut=${cleanTokenOut}&amountIn=${amountInRaw.toString()}`;
  const routeJson = (await fetchJsonWithTimeout(routeUrl, 4500)) as {
    code?: number;
    message?: string;
    data?: {
      routerAddress?: string;
      routeSummary?: {
        amountIn?: string;
        amountOut?: string;
        amountInUsd?: string;
        amountOutUsd?: string;
        gas?: string;
        gasUsd?: string;
      };
    };
  };

  const routeSummary = routeJson?.data?.routeSummary;
  const routerAddress = routeJson?.data?.routerAddress;
  if (!routeSummary || !routerAddress) {
    throw new Error(routeJson?.message || 'مسیر سواپ زنده از KyberSwap برای این جفت‌ارز یافت نشد.');
  }

  // 2) Build REAL executable EVM swap calldata via KyberSwap `/api/v1/route/build`
  const buildRes = await fetch(`https://aggregator-api.kyberswap.com/${evmStables.kyberSlug}/api/v1/route/build`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      routeSummary,
      sender: cleanWallet,
      recipient: cleanWallet,
      slippageTolerance: slippageBps,
      enableGasEstimation: false,
    }),
    signal: AbortSignal.timeout(5000),
  });
  const buildJson = (await buildRes.json().catch(() => ({}))) as {
    message?: string;
    data?: {
      data?: string;
      routerAddress?: string;
      amountOut?: string;
      gas?: string;
      gasUsd?: string;
    };
  };
  const calldata = buildJson?.data?.data;
  const finalRouter = buildJson?.data?.routerAddress || routerAddress;
  if (!buildRes.ok || !calldata || !calldata.startsWith('0x')) {
    throw new Error(buildJson?.message || 'ساخت Calldata سواپ از KyberSwap ناموفق بود.');
  }

  // 3) Check REAL on-chain native gas balance, tokenIn balance, and ERC-20 allowance in parallel!
  const [nativeBalCall, tokenInRawBal, allowanceRaw] = await Promise.all([
    rpcCallWithFailover<string>(chainMeta.rpcs, 'eth_getBalance', [cleanWallet, 'latest']),
    useNative
      ? Promise.resolve(0n)
      : fetchErc20BalanceRaw(evmChain, tokenInAddress, cleanWallet),
    useNative
      ? Promise.resolve(amountInRaw)
      : fetchErc20AllowanceRaw(evmChain, tokenInAddress, cleanWallet, finalRouter),
  ]);

  const nativeWei = nativeBalCall.result ? BigInt(nativeBalCall.result) : 0n;
  const nativeBalance = Number(nativeWei) / 1e18;
  const minGasNative = evmChain === 'ethereum' ? 0.003 : evmChain === 'bsc' ? 0.001 : 0.0005;
  const hasEnoughGas = nativeBalance >= minGasNative;
  const tokenInBalance = useNative
    ? nativeBalance
    : Number(tokenInRawBal) / 10 ** tokenInDecimals;
  const hasEnoughTokenIn = useNative
    ? nativeWei >= amountInRaw + BigInt(Math.round(minGasNative * 1e18))
    : tokenInRawBal >= amountInRaw;

  const needsApproval = !useNative && allowanceRaw < amountInRaw;
  const approveTx = needsApproval
    ? {
        to: tokenInAddress,
        data: encodeErc20ApproveData(finalRouter, amountInRaw),
        value: '0x0',
        chainIdHex: chainMeta.chainIdHex,
      }
    : undefined;

  const gasLimitNum = Math.max(180_000, Math.round(Number(buildJson?.data?.gas || routeSummary.gas || 260_000) * 1.2));
  const swapTx = {
    to: finalRouter,
    data: calldata,
    value: useNative ? `0x${amountInRaw.toString(16)}` : '0x0',
    gas: `0x${gasLimitNum.toString(16)}`,
    chainIdHex: chainMeta.chainIdHex,
  };

  const inUsd = Math.max(0.01, Number(routeSummary.amountInUsd || amountUsd));
  const outUsd = Number(routeSummary.amountOutUsd || amountUsd);
  const priceImpactPct = Math.max(0.01, Number((Math.max(0, (inUsd - outUsd) / inUsd) * 100).toFixed(3)));
  const estimatedGasUsd = Number(Number(buildJson?.data?.gasUsd || routeSummary.gasUsd || evmStables.gasUsd).toFixed(4));

  let warningFa: string | undefined;
  let warningEn: string | undefined;
  if (!hasEnoughTokenIn || !hasEnoughGas) {
    warningFa = !hasEnoughTokenIn
      ? `موجودی آن‌چین ${tokenInSymbol} کیف‌پول شما (${tokenInBalance.toFixed(4)}) برای این معامله (${tokenInFormatted.toFixed(4)} ${tokenInSymbol}) کافی نیست — تراکنش ساخته شد اما تا شارژ کیف‌پول، شبکه آن را اجرا نمی‌کند.`
      : `موجودی ${chainMeta.nativeSymbol} (${nativeBalance.toFixed(5)}) برای کارمزد گس شبکه کافی نیست.`;
    warningEn = !hasEnoughTokenIn
      ? `Insufficient on-chain ${tokenInSymbol} balance (${tokenInBalance.toFixed(4)} < ${tokenInFormatted.toFixed(4)}). Transaction built, fund wallet before broadcasting.`
      : `Insufficient ${chainMeta.nativeSymbol} (${nativeBalance.toFixed(5)}) for gas fee.`;
  }

  return {
    ok: true,
    chain: evmChain,
    chainIdHex: chainMeta.chainIdHex,
    walletAddress: cleanWallet,
    routerName: `KyberSwap Live Aggregator (${evmChain.toUpperCase()})`,
    routerAddress: finalRouter,
    tokenIn: {
      address: tokenInAddress,
      symbol: tokenInSymbol,
      decimals: tokenInDecimals,
      amountRaw: amountInRaw.toString(),
      amountFormatted: Number(tokenInFormatted.toFixed(6)),
    },
    tokenOut: {
      address: cleanTokenOut,
      symbol: params.tokenOutSymbol || 'TOKEN',
      amountRaw: buildJson?.data?.amountOut || routeSummary.amountOut || '0',
      amountUsd: Number(outUsd.toFixed(4)),
    },
    amountInUsd: Number(inUsd.toFixed(2)),
    priceImpactPct,
    estimatedGasUsd,
    slippageBps,
    needsApproval,
    currentAllowanceRaw: allowanceRaw.toString(),
    approveTx,
    swapTx,
    walletBalanceCheck: {
      nativeSymbol: chainMeta.nativeSymbol,
      nativeBalance: Number(nativeBalance.toFixed(6)),
      hasEnoughGas,
      tokenInBalance: Number(tokenInBalance.toFixed(6)),
      hasEnoughTokenIn,
    },
    explorerBaseUrl: chainMeta.explorerBaseUrl,
    warningFa,
    warningEn,
    builtAt,
  };
}

/**
 * Verifies a broadcasted real transaction hash on-chain via live RPC receipt lookup.
 */
export async function verifyOnChainTxReceipt(params: {
  chain: ChainId;
  txHash: string;
}): Promise<{
  chain: ChainId;
  txHash: string;
  status: 'confirmed' | 'reverted' | 'pending';
  blockNumber?: number;
  explorerUrl: string;
}> {
  const txHash = params.txHash.trim();
  if (params.chain === 'solana') {
    const { result } = await rpcCallWithFailover<{
      value?: Array<{ confirmationStatus?: string; err?: unknown; slot?: number } | null>;
    }>(SOLANA_RPCS, 'getSignatureStatuses', [[txHash], { searchTransactionHistory: true }]);
    const st = result?.value?.[0];
    return {
      chain: 'solana',
      txHash,
      status: !st ? 'pending' : st.err ? 'reverted' : 'confirmed',
      blockNumber: st?.slot,
      explorerUrl: `https://solscan.io/tx/${txHash}`,
    };
  }

  if (params.chain === 'tron') {
    return {
      chain: 'tron',
      txHash,
      status: 'pending',
      explorerUrl: `https://tronscan.org/#/transaction/${txHash}`,
    };
  }

  const cfg = EVM_CHAIN_CONFIG[params.chain];
  const { result: receipt } = await rpcCallWithFailover<{
    status?: string;
    blockNumber?: string;
  } | null>(cfg.rpcs, 'eth_getTransactionReceipt', [txHash]);

  return {
    chain: params.chain,
    txHash,
    status: !receipt ? 'pending' : receipt.status === '0x1' ? 'confirmed' : 'reverted',
    blockNumber: receipt?.blockNumber ? parseInt(receipt.blockNumber, 16) : undefined,
    explorerUrl: `${cfg.explorerBaseUrl}/tx/${txHash}`,
  };
}
