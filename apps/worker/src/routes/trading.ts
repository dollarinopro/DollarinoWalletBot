import { Hono } from 'hono';
import {
  atr,
  computeDynamicRecommendedSettings,
  computeKbosV11Detailed,
  computeStrategySignals,
  DEFAULT_KBOS_PARAMS,
  DEFAULT_MIXER_WEIGHTS,
  ema,
  evaluateCustomStrategy,
  evaluateRiskGates,
  evaluateSignalMixerAtBar,
  formatDollarinoSignal,
  mergeKbosParams,
  parseDollarinoSignal,
  quantizeDown,
  resolveEffectiveBotCapital,
  resolveEngineDisplayLabel,
  rsi,
  runBacktest,
  SAMPLE_CUSTOM_STRATEGIES,
  selectClosedCandles,
  strategyOutputToDollarinoSignal,
  type CapitalPresetId,
  type CustomStrategyLanguage,
  type Direction,
  type DirectionMode,
  type MarginMode,
  type MarketType,
  type SignalMixerWeights,
  type StrategyKey,
  type Timeframe,
} from '@dollarino/core';
import { ensureUserDefaults, requireAuth, type AppVariables } from '../auth.js';
import { getPlatformAISummary, resolveAIEnsemble, runAutonomousAITrader } from '../ai/providers.js';
import { buildProfitCardSvg, renderProfitCardPng, type ProfitCardRenderInput } from '../cards/renderer.js';
import {
  buildTokenDisplayIconUrl,
  listUnifiedClosedTrades,
  normalizeCardPeriod,
  normalizeCardSource,
  resolveTokenLogoPngDataUri,
  type ProfitCardPeriod,
  type ProfitCardTradeSource,
} from '../services/profit-cards.js';
import { decryptVaultJson, hmacSha256Hex, randomId, resolveCardHmacSecret, sha256Hex } from '../crypto.js';
import { enforceRateLimit } from '../security.js';
import {
  getActiveEngineState,
  normalizeEngineArray,
  setActiveTradingEngines,
  toggleTradingEngine,
  type TradingEngineChoice,
} from '../engine/exclusive-engine.js';
import {
  discoverListingAndBoomCandidates,
  executeSniperBuyForCandidate,
  registerSignedSniperCandidates,
  runNewListingAndMemeSniperForUser,
  verifyAndResolveSniperCandidateForExecution,
  type SniperAdvancedFilters,
  type SniperCandidate,
  type SniperTargetType,
} from '../engine/listing-sniper.js';
import { checkPreTradeOnboardingGate } from '../engine/onboarding-gate.js';
import { resolveUserEntitlement } from './subscriptions.js';
import {
  executeSignalForUser,
  logAudit,
  reconcileOpenPositionsForUser,
  resolveUserCapitalSummary,
  rowToBotConfig,
  type UserBotConfigRow,
} from '../engine/executor.js';
import type { Env } from '../env.js';
import { resolveUserExchangeAdapter } from '../exchanges/factory.js';
import { findMarketSpec, getExchangeMarkets, MAJOR_LIQUID_COINS, normalizeCanonicalSymbol, sanitizeCandlesOHLC } from '../exchanges/markets.js';
import { TRUST_WALLET_ASSET_MAP } from '../services/trustwallet-universe.js';
import { publishProfitCardToTelegram, publishSignalClosedCard, publishSystemLogEvent } from '../telegram/publisher.js';
import { fetchIranUsdtRate } from '../exchanges/iran-rate.js';
import { enforceLiveVerificationOrFail, getLiveAccountVerificationStatus } from '../services/account-verification.js';
import { checkLiveFeeEnforcement, getUserServerFeeSummary, recordProfitShareServerFee } from '../services/server-fee.js';
import { getTrustWalletLiveTotalUsd } from './trustwallet.js';
import { buildTrustWalletSwapLinks, getDexTokenPools, normalizeDexChainId } from '../dex/screener.js';
import { closeCopyPositionV2, type CopyPositionV2Row } from '../dex/smart-copy.js';
import {
  computeUnifiedPortfolioAccounting,
  isPaperCopyPositionRow,
  isPaperDexTradeRow,
  isSniperDexTradeRow,
  round2,
} from '../services/portfolio-accounting.js';
import {
  atomicCreditPaperBalance,
  recordPaperWalletLedger,
  runWithUserExecutionLock,
} from '../services/paper-wallet.js';
import { buildComprehensiveTradeReport, tradeReportToCsv, type ReportEngineFilter, type ReportModeFilter, type ReportPeriod, type ReportStatusFilter } from '../services/trade-reports.js';
import { fetchPublicMarket24h } from '../exchanges/paper.js';
import { DOLLARINO_VERSION } from '../version.js';
import type { ExchangeProviderId } from '@dollarino/core';

const PAPER_EXCHANGE_EXEC_FEE_RATE = 0.0005; // 0.05% per side (0.10% roundtrip) simulated exchange fee; Dollarino platform fee = 0%

function round4(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0;
}

function buildClosedTradeFeeBreakdown(row: {
  entry_price?: string | number | null;
  initial_quantity?: string | number | null;
  fees_paid?: string | number | null;
  realized_pnl?: string | number | null;
  mode?: string | null;
}) {
  const feesPaid = round4(Math.max(0, Number(row.fees_paid || 0)));
  const entryNotional = Math.max(0, Number(row.entry_price || 0) * Number(row.initial_quantity || 0));
  const estEntry = entryNotional > 0 ? round4(entryNotional * PAPER_EXCHANGE_EXEC_FEE_RATE) : round4(feesPaid / 2);
  const entryFee = round4(Math.min(feesPaid, estEntry));
  const exitFee = round4(Math.max(0, feesPaid - entryFee));
  const net = round4(Number(row.realized_pnl || 0));
  const serviceFee = 0; // Platform service fee is 0% in PAPER and tracked in server_fee_ledger for LIVE
  const gross = round4(net + feesPaid + serviceFee);
  return {
    gross,
    entryFee,
    exitFee,
    serviceFee,
    totalExecutionFee: feesPaid,
    net,
    exchangeFeeRatePctPerSide: 0.05,
    serviceFeeRatePct: 0,
  };
}

async function computeLockedSetupHash(
  sig: {
    symbol: string;
    direction: string;
    timeframe: string;
    price: string;
    stopLoss: string;
    tp1: string;
    tp2?: string | null;
    tp3?: string | null;
    leverage: number;
    tradingMode?: 'PAPER' | 'LIVE' | string | null;
    marketType?: 'SPOT' | 'FUTURES' | string | null;
    marginPct?: number | null;
    marginUsd?: number | null;
    estimatedFeesUsd?: number | null;
    scannerVersion?: string | null;
  },
  setupTimestamp?: number | null
): Promise<string> {
  const normOptNumStr = (v?: string | null) => {
    const s = String(v ?? '').trim();
    if (!s) return '';
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? String(n) : s;
  };
  const normNum = (v?: number | null) =>
    v !== undefined && v !== null && Number.isFinite(Number(v)) ? String(round4(Number(v))) : '';
  const raw = [
    String(sig.symbol || '').toUpperCase(),
    String(sig.direction || '').toUpperCase(),
    String(sig.timeframe || '15m'),
    normOptNumStr(sig.price),
    normOptNumStr(sig.stopLoss),
    normOptNumStr(sig.tp1),
    normOptNumStr(sig.tp2),
    normOptNumStr(sig.tp3),
    String(Math.max(1, Math.round(Number(sig.leverage || 1)))),
    setupTimestamp !== undefined && setupTimestamp !== null ? String(setupTimestamp) : '',
    String(sig.tradingMode || '').toUpperCase(),
    String(sig.marketType || '').toUpperCase(),
    normNum(sig.marginPct),
    normNum(sig.marginUsd),
    normNum(sig.estimatedFeesUsd),
    String(sig.scannerVersion ?? ''),
  ].join('|');
  return (await sha256Hex(raw)).slice(0, 24);
}

export const tradingRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();
tradingRoutes.use('*', requireAuth);

function resolveTradeSourceInfo(strategyKey?: string | null): {
  sourceKey: 'COPY' | 'AI' | 'MANUAL' | 'BOT';
  sourceLabelFa: string;
  sourceLabelEn: string;
} {
  const k = String(strategyKey || '').toLowerCase();
  if (k.includes('copy')) {
    return { sourceKey: 'COPY', sourceLabelFa: 'کپی‌ترید', sourceLabelEn: 'Copy Trade' };
  }
  if (k.startsWith('user_ai') || k.startsWith('ai_') || k === 'ai_exclusive') {
    return { sourceKey: 'AI', sourceLabelFa: 'هوش مصنوعی', sourceLabelEn: 'AI Bot' };
  }
  if (k.startsWith('manual')) {
    return { sourceKey: 'MANUAL', sourceLabelFa: 'ترمینال دستی', sourceLabelEn: 'Manual Terminal' };
  }
  return { sourceKey: 'BOT', sourceLabelFa: 'ربات استراتژی', sourceLabelEn: 'Strategy Bot' };
}

const LIVE_TICKS_POLL_CACHE = new WeakMap<
  object,
  Map<string, { ts: number; hasPositions: boolean; payload: Record<string, unknown> }>
>();
const DASHBOARD_LITE_META_CACHE = new WeakMap<
  object,
  Map<
    string,
    {
      ts: number;
      mode: string;
      pendingOrders: unknown[];
      closedTrades: unknown[];
      recentSignals: unknown[];
      stats: {
        total_trades: number;
        wins: number;
        total_pnl: number;
        gross_wins: number;
        gross_losses: number;
        today_pnl: number;
        last_24h_pnl: number;
        last_7d_pnl: number;
      } | null;
      walletDeposited: number;
      ledgerRows: unknown[];
      aiRow: { provider: string; model: string } | null;
      recentAiDecisions: unknown[];
      entitlement: unknown;
      platformAI: unknown;
      activeEngine: unknown;
      serverFeeSummary: unknown;
      riskTermsAcceptedAt: string | null;
      sniperEvents: unknown[];
      pendingPopups: unknown[];
      portfolioBreakdown: Awaited<ReturnType<typeof computeUnifiedPortfolioAccounting>> | null;
      myAiTrained: boolean;
    }
  >
>();
const TICKER_QUOTE_CACHE = new Map<string, { ts: number; price: number }>();
const DEX_QUOTE_CACHE = new Map<string, { ts: number; price: number }>();
const DASHBOARD_TICK_COOLDOWN = new Map<string, number>();

export function invalidateLiveTicksCache(db: D1Database, userId?: string): void {
  const map = LIVE_TICKS_POLL_CACHE.get(db as unknown as object);
  if (map) {
    if (userId) map.delete(userId);
    else map.clear();
  }
  const dashMap = DASHBOARD_LITE_META_CACHE.get(db as unknown as object);
  if (dashMap) {
    if (userId) dashMap.delete(userId);
    else dashMap.clear();
  }
}

async function getCachedTickerPrice(
  adapter: Awaited<ReturnType<typeof resolveUserExchangeAdapter>>['adapter'],
  sym: string,
  timeoutMs = 2000
): Promise<number> {
  const key = `${adapter.provider}:${sym}`;
  const now = Date.now();
  const hit = TICKER_QUOTE_CACHE.get(key);
  if (hit && now - hit.ts < 3_000) return hit.price;
  const px = Number(await withFastTimeout(adapter.getTickerPrice(sym), timeoutMs, '0'));
  if (Number.isFinite(px) && px > 0) {
    if (TICKER_QUOTE_CACHE.size > 400) TICKER_QUOTE_CACHE.clear();
    TICKER_QUOTE_CACHE.set(key, { ts: now, price: px });
    return px;
  }
  return 0;
}

async function withFastTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    promise
      .then((res) => {
        clearTimeout(t);
        resolve(res);
      })
      .catch(() => {
        clearTimeout(t);
        resolve(fallback);
      });
  });
}

async function buildLivePositionsSnapshot(
  env: Env,
  userId: string,
  effectiveMode: 'PAPER' | 'LIVE',
  cfg: Pick<UserBotConfigRow, 'paper_balance'> | null,
  adapter: Awaited<ReturnType<typeof resolveUserExchangeAdapter>>['adapter'],
  balanceTotal: number,
  opts?: { lite?: boolean; includeClosed?: boolean }
) {
  const isLitePoll = Boolean(opts?.lite);
  const includeClosed = opts?.includeClosed !== false;
  const rawTotalEq = Math.max(0, Number(balanceTotal ?? 0));
  const totalEq = effectiveMode === 'LIVE' ? rawTotalEq : rawTotalEq || Number(cfg?.paper_balance ?? 10000);
  const totalEqDenom = Math.max(1, totalEq);

  const [openTradesRaw, dexTradesQueryRes, smartCopyQueryRes, perpOrdersQueryRes] = await Promise.all([
    env.DB.prepare(
      `SELECT t.*,
              s.timeframe AS signal_timeframe,
              s.raw_text AS signal_raw_text,
              s.source AS signal_source,
              s.engine_label AS signal_engine_label
       FROM trades t
       LEFT JOIN signals s ON s.id = t.signal_id
       WHERE t.user_id = ? AND t.status = 'OPEN' AND t.mode = ?
       ORDER BY t.opened_at DESC`
    )
      .bind(userId, effectiveMode)
      .all<{
        id: string;
        signal_id?: string | null;
        signal_timeframe?: string | null;
        signal_raw_text?: string | null;
        signal_source?: string | null;
        signal_engine_label?: string | null;
        symbol: string;
        direction: Direction;
        market_type?: MarketType;
        strategy_key?: string | null;
        entry_price: string;
        initial_quantity?: string;
        remaining_quantity: string;
        leverage: number;
        margin_used: string;
        current_stop_loss: string;
        tp1: string;
        tp2: string | null;
        tp3: string | null;
        tp1_hit: number;
        tp2_hit: number;
        risk_free_active: number;
        trailing_active?: number;
        realized_pnl: string;
        fees_paid?: string;
        mode: string;
        exchange_provider: string;
        opened_at: string;
      }>(),
    env.DB.prepare(
      includeClosed
        ? `SELECT * FROM dex_trades WHERE user_id = ? ORDER BY opened_at DESC LIMIT 60`
        : `SELECT * FROM dex_trades WHERE user_id = ? AND status IN ('OPEN', 'PENDING_SIGN') ORDER BY opened_at DESC LIMIT 40`
    )
      .bind(userId)
      .all<{
        id: string;
        chain_id: string;
        dex_id: string | null;
        pair_address: string | null;
        token_address: string;
        token_symbol: string;
        quote_symbol: string | null;
        direction: string;
        amount_usd: number;
        token_qty: number;
        entry_price_usd: number;
        exit_price_usd: number | null;
        stop_loss_usd: number | null;
        tp1_usd: number | null;
        status: string;
        tx_hash: string | null;
        note: string | null;
        realized_pnl_usd: number;
        realized_pnl_pct: number;
        opened_at: string;
        closed_at: string | null;
      }>()
      .catch(() => ({ results: [] })),
    env.DB.prepare(
      includeClosed
        ? `SELECT * FROM copy_positions_v2 WHERE user_id = ? ORDER BY opened_at DESC LIMIT 60`
        : `SELECT * FROM copy_positions_v2 WHERE user_id = ? AND status IN ('OPEN', 'PENDING_TRUST_SIGN') ORDER BY opened_at DESC LIMIT 40`
    )
      .bind(userId)
      .all<CopyPositionV2Row>()
      .catch(() => ({ results: [] })),
    env.DB.prepare(
      includeClosed
        ? `SELECT * FROM perp_dex_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 40`
        : `SELECT * FROM perp_dex_orders WHERE user_id = ? AND status NOT IN ('CLOSED', 'CANCELLED') ORDER BY created_at DESC LIMIT 30`
    )
      .bind(userId)
      .all<{
        id: string;
        user_id: string;
        venue: string;
        symbol: string;
        side: string;
        leverage: number;
        margin_usd: number;
        entry_price: number;
        exit_price?: number | null;
        tp_price: number | null;
        sl_price: number | null;
        pnl_usd?: number | null;
        execution_kind: string;
        external_order_id: string | null;
        status: string;
        note: string | null;
        created_at: string;
        closed_at?: string | null;
      }>()
      .catch(() => ({ results: [] })),
  ]);

  const dexTradesRaw = {
    results: dexTradesQueryRes.results
      .filter((d) => (effectiveMode === 'PAPER' ? isPaperDexTradeRow(d) : !isPaperDexTradeRow(d)))
      .slice(0, includeClosed ? 40 : 30),
  };
  const smartCopyRaw = {
    results: smartCopyQueryRes.results
      .filter((p) => (effectiveMode === 'PAPER' ? isPaperCopyPositionRow(p) : !isPaperCopyPositionRow(p)))
      .slice(0, includeClosed ? 40 : 30),
  };
  const perpOrdersRaw = {
    results: perpOrdersQueryRes.results
      .filter((o) =>
        effectiveMode === 'PAPER'
          ? o.execution_kind === 'PAPER' || o.execution_kind === 'PAPER_SIMULATOR'
          : o.execution_kind !== 'PAPER' && o.execution_kind !== 'PAPER_SIMULATOR'
      )
      .slice(0, includeClosed ? 30 : 20),
  };

  let totalUnrealizedPnl = 0;

  // 1) CEX Open Trades
  const priceCache = new Map<string, number>();
  const sparkCache = new Map<string, number[]>();
  const uniqueCexSymbols = [...new Set(openTradesRaw.results.map((p) => p.symbol))];
  await Promise.all(
    uniqueCexSymbols.slice(0, 12).map(async (sym) => {
      const [tickerPx, klines] = await Promise.all([
        getCachedTickerPrice(adapter, sym, 2000),
        isLitePoll ? Promise.resolve([]) : withFastTimeout(adapter.getKlines(sym, '5m', 24), 2500, []),
      ]);
      const last = tickerPx > 0 ? tickerPx : klines.length ? klines[klines.length - 1]!.close : 0;
      if (last > 0) {
        priceCache.set(sym, last);
        if (klines.length) {
          const pts = klines.map((c) => c.close);
          pts[pts.length - 1] = last;
          sparkCache.set(sym, pts);
        } else {
          sparkCache.set(sym, [last]);
        }
      }
    })
  );

  const openTrades = openTradesRaw.results.map((pos) => {
    const entry = Number(pos.entry_price);
    const mark = priceCache.get(pos.symbol) ?? entry;
    const spark = sparkCache.get(pos.symbol) ?? [entry, mark];
    const qty = Number(pos.remaining_quantity);
    const margin = Math.max(0.01, Number(pos.margin_used));
    const uPnl = pos.direction === 'LONG' ? (mark - entry) * qty : (entry - mark) * qty;
    totalUnrealizedPnl += uPnl;
    const roePct = (uPnl / margin) * 100;
    const capitalPct = (margin / totalEqDenom) * 100;
    const liqEst =
      pos.direction === 'LONG'
        ? entry * (1 - 0.9 / Math.max(1, pos.leverage))
        : entry * (1 + 0.9 / Math.max(1, pos.leverage));
    const srcInfo = resolveTradeSourceInfo(pos.strategy_key);
    return {
      ...pos,
      mark_price: mark.toFixed(mark >= 100 ? 2 : 4),
      unrealized_pnl: uPnl.toFixed(2),
      roe_pct: Number(roePct.toFixed(2)),
      capital_pct: Number(capitalPct.toFixed(1)),
      funding_usd: 0,
      liq_price_est: liqEst.toFixed(liqEst >= 100 ? 2 : 4),
      sparkline: spark,
      source_key: srcInfo.sourceKey,
      source_label_fa: srcInfo.sourceLabelFa,
      source_label_en: srcInfo.sourceLabelEn,
    };
  });

  // 2) Live DEX / Sniper token pool quotes (shared by dexTrades and smartCopyPositions)
  const dexPriceMap = new Map<string, number>();
  const uniqueDexTokens = new Map<string, { chainId: string; tokenAddress: string }>();
  for (const d of dexTradesRaw.results) {
    if (d.status === 'OPEN' || d.status === 'PENDING_SIGN') {
      uniqueDexTokens.set(`${d.chain_id}:${d.token_address}`, { chainId: d.chain_id, tokenAddress: d.token_address });
    }
  }
  for (const cp of smartCopyRaw.results) {
    if (cp.status === 'OPEN' || cp.status === 'PENDING_TRUST_SIGN') {
      uniqueDexTokens.set(`${cp.chain_id}:${cp.token_address}`, { chainId: cp.chain_id, tokenAddress: cp.token_address });
    }
  }
  await Promise.all(
    [...uniqueDexTokens.values()].slice(0, 8).map(async (item) => {
      const k = `${item.chainId}:${item.tokenAddress}`;
      const hit = DEX_QUOTE_CACHE.get(k);
      if (hit && Date.now() - hit.ts < 5_000) {
        dexPriceMap.set(k, hit.price);
        return;
      }
      const pools = await withFastTimeout(getDexTokenPools(item.chainId, item.tokenAddress), 2200, []);
      const px = Number(pools[0]?.priceUsd || 0);
      if (px > 0) {
        if (DEX_QUOTE_CACHE.size > 300) DEX_QUOTE_CACHE.clear();
        DEX_QUOTE_CACHE.set(k, { ts: Date.now(), price: px });
        dexPriceMap.set(k, px);
      }
    })
  );

  const dexTrades = dexTradesRaw.results.map((d) => {
    const livePx = dexPriceMap.get(`${d.chain_id}:${d.token_address}`) ?? d.entry_price_usd;
    const unrealizedPct = d.entry_price_usd > 0 ? ((livePx - d.entry_price_usd) / d.entry_price_usd) * 100 : 0;
    const unrealizedUsd = (d.amount_usd * unrealizedPct) / 100;
    const rowMode = isPaperDexTradeRow(d) ? 'PAPER' : 'LIVE';
    if (d.status === 'OPEN' && rowMode === effectiveMode) {
      totalUnrealizedPnl += unrealizedUsd;
    }
    const isSniper = isSniperDexTradeRow(d);
    return {
      ...d,
      mode: rowMode,
      live_price_usd: livePx,
      unrealized_pnl_pct: Number(unrealizedPct.toFixed(2)),
      unrealized_pnl_usd: Number(unrealizedUsd.toFixed(2)),
      source_key: isSniper ? ('SNIPER' as const) : ('DEX' as const),
      source_label_fa: isSniper ? 'اسنایپر آن‌چین' : 'سوآپ DEX',
      source_label_en: isSniper ? 'On-Chain Sniper' : 'DEX Swap',
      trustWallet: buildTrustWalletSwapLinks(d.chain_id, d.token_address),
    };
  });

  // 3) Smart Copy V2 Positions
  const smartCopyPositions = smartCopyRaw.results.map((cp) => {
    const fallbackPx = Number(cp.current_price_usd || cp.entry_price_usd || 0);
    const livePx = dexPriceMap.get(`${cp.chain_id}:${cp.token_address}`) ?? fallbackPx;
    const entry = Math.max(1e-12, Number(cp.entry_price_usd || livePx));
    const rawPct = ((livePx - entry) / entry) * 100;
    const dirPct = cp.direction === 'SHORT' ? -rawPct : rawPct;
    const remFrac = Number(cp.remaining_pct ?? 100) / 100;
    const openUsd =
      cp.status === 'OPEN'
        ? (Number(cp.margin_usd || 0) * remFrac * dirPct) / 100
        : Number(cp.pnl_usd || 0);
    const rowMode = isPaperCopyPositionRow(cp) ? 'PAPER' : 'LIVE';
    if (cp.status === 'OPEN' && rowMode === effectiveMode) {
      totalUnrealizedPnl += openUsd;
    }
    return {
      ...cp,
      mode: rowMode,
      live_price_usd: livePx,
      unrealized_pnl_pct: Number(dirPct.toFixed(2)),
      unrealized_pnl_usd: Number(openUsd.toFixed(2)),
      source_key: 'SMART_COPY' as const,
      source_label_fa: `کپی‌ترید هوشمند (${cp.trader_label})`,
      source_label_en: `Smart Copy (${cp.trader_label})`,
    };
  });

  // 4) Perp DEX Orders
  const perpOpenSymbols = [
    ...new Set(
      perpOrdersRaw.results
        .filter((o) => o.status !== 'CLOSED' && o.status !== 'CANCELLED')
        .map((o) => o.symbol)
    ),
  ];
  const perpPriceMap = new Map<string, number>();
  await Promise.all(
    perpOpenSymbols.slice(0, 8).map(async (sym) => {
      const cleanBase = sym.toUpperCase().replace(/-PERP$/i, '').replace(/\/USDT$|USDT$/i, '');
      const pairSym = `${cleanBase}USDT`;
      const px = priceCache.get(pairSym) ?? (await getCachedTickerPrice(adapter, pairSym, 1800));
      if (px > 0) perpPriceMap.set(sym, px);
    })
  );

  const perpOrders = perpOrdersRaw.results.map((po) => {
    const entry = Number(po.entry_price || 0);
    const livePx = perpPriceMap.get(po.symbol) ?? entry;
    const isShort = /SELL|SHORT/i.test(po.side);
    const rawPct = entry > 0 ? ((livePx - entry) / entry) * 100 : 0;
    const levPct = (isShort ? -rawPct : rawPct) * Math.max(1, Number(po.leverage || 1));
    const uPnl = (Number(po.margin_usd || 0) * levPct) / 100;
    const isOpen = po.status !== 'CLOSED' && po.status !== 'CANCELLED';
    const rowMode = po.execution_kind === 'PAPER' || po.execution_kind === 'PAPER_SIMULATOR' ? 'PAPER' : 'LIVE';
    if (isOpen && entry > 0 && rowMode === effectiveMode) {
      totalUnrealizedPnl += uPnl;
    }
    return {
      ...po,
      mode: rowMode,
      live_price_usd: livePx,
      unrealized_pnl_pct: Number(levPct.toFixed(2)),
      unrealized_pnl_usd: Number(uPnl.toFixed(2)),
      source_key: 'PERP_DEX' as const,
      source_label_fa: `فیوچرز DEX (${po.venue})`,
      source_label_en: `Perp DEX (${po.venue})`,
    };
  });

  const livePricesRecord: Record<string, number> = {};
  for (const [k, v] of priceCache.entries()) {
    livePricesRecord[k] = v;
  }
  for (const [k, v] of perpPriceMap.entries()) {
    livePricesRecord[k] = v;
  }
  const dexPricesRecord: Record<string, number> = {};
  for (const [k, v] of dexPriceMap.entries()) {
    dexPricesRecord[k.toLowerCase()] = v;
  }

  return {
    openTrades,
    dexTrades,
    smartCopyPositions,
    perpOrders,
    totalUnrealizedPnl: round2(totalUnrealizedPnl),
    livePricesRecord,
    dexPricesRecord,
    prefetchedTruncated:
      dexTradesQueryRes.results.length >= (includeClosed ? 60 : 40) ||
      smartCopyQueryRes.results.length >= (includeClosed ? 60 : 40) ||
      perpOrdersQueryRes.results.length >= (includeClosed ? 40 : 30),
  };
}

async function resolveModeAwareWalletAndBalance(
  env: Env,
  userId: string,
  cfg: Pick<UserBotConfigRow, 'trading_mode' | 'market_type' | 'paper_balance'> | null,
  activeProvider: ExchangeProviderId | undefined,
  opts?: { skipWalletSummary?: boolean; usePollCache?: boolean }
) {
  const effectiveMode: 'PAPER' | 'LIVE' = cfg?.trading_mode === 'LIVE' ? 'LIVE' : 'PAPER';
  const effectiveProvider: ExchangeProviderId | undefined =
    activeProvider === 'kcex'
      ? 'kcex'
      : effectiveMode === 'PAPER'
        ? 'paper'
        : activeProvider && activeProvider !== 'paper'
          ? activeProvider
          : undefined;

  const { adapter, provider, label } = await resolveUserExchangeAdapter(env, userId, effectiveProvider);
  const demoCfgBal = round2(Math.max(0, Number(cfg?.paper_balance ?? 10000) || 0));
  const needTrustWalletCheck = !opts?.skipWalletSummary || (effectiveMode === 'LIVE' && provider === 'paper');

  const [tradesMarginRow, openDexRows, openCopyRows, liveReadiness] = await Promise.all([
    env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN mode = 'LIVE' THEN CAST(margin_used AS REAL) * (CAST(remaining_quantity AS REAL) / MAX(1e-9, CAST(initial_quantity AS REAL))) ELSE 0 END), 0) AS live_used,
         COALESCE(SUM(CASE WHEN mode = 'PAPER' THEN CAST(margin_used AS REAL) * (CAST(remaining_quantity AS REAL) / MAX(1e-9, CAST(initial_quantity AS REAL))) ELSE 0 END), 0) AS paper_used
       FROM trades WHERE user_id = ? AND status = 'OPEN'`
    ).bind(userId).first<{ live_used: number; paper_used: number }>().catch(() => ({
      live_used: 0,
      paper_used: 0,
    })),
    env.DB.prepare(
      `SELECT amount_usd, tx_hash, note, dex_id, status FROM dex_trades WHERE user_id = ? AND status IN ('OPEN', 'PENDING_SIGN')`
    )
      .bind(userId)
      .all<{ amount_usd: number; tx_hash: string | null; note: string | null; dex_id: string | null; status: string }>()
      .catch(() => ({ results: [] as Array<{ amount_usd: number; tx_hash: string | null; note: string | null; dex_id: string | null; status: string }> })),
    env.DB.prepare(
      `SELECT margin_usd, remaining_pct, execution_mode, tx_hash, status FROM copy_positions_v2 WHERE user_id = ? AND status = 'OPEN'`
    )
      .bind(userId)
      .all<{ margin_usd: number; remaining_pct: number; execution_mode: string; tx_hash: string | null; status: string }>()
      .catch(() => ({ results: [] as Array<{ margin_usd: number; remaining_pct: number; execution_mode: string; tx_hash: string | null; status: string }> })),
    needTrustWalletCheck
      ? getTrustWalletLiveTotalUsd(env.DB, userId, { useFullCache: opts?.usePollCache }).catch(() => ({
          hasWallet: false,
          totalUsd: 0,
          rpcReachable: false,
          meetsMinimum: false,
          minRequiredUsd: 10,
          breakdown: {} as Record<string, number>,
        }))
      : Promise.resolve({
          hasWallet: false,
          totalUsd: 0,
          rpcReachable: false,
          meetsMinimum: false,
          minRequiredUsd: 10,
          breakdown: {} as Record<string, number>,
        }),
  ]);

  let openDexPaperUsd = 0;
  let openDexLiveUsd = 0;
  for (const d of openDexRows.results || []) {
    const amt = Math.max(0, Number(d.amount_usd || 0));
    const isPaper = isPaperDexTradeRow(d);
    if (isPaper && d.status === 'OPEN') {
      openDexPaperUsd += amt;
    } else if (!isPaper) {
      openDexLiveUsd += amt;
    }
  }

  let openCopyPaperUsd = 0;
  let openCopyLiveUsd = 0;
  for (const cp of openCopyRows.results || []) {
    const remMargin = Math.max(0, Number(cp.margin_usd || 0) * (Math.max(0, Math.min(100, Number(cp.remaining_pct ?? 100))) / 100));
    if (isPaperCopyPositionRow(cp)) {
      openCopyPaperUsd += remMargin;
    } else {
      openCopyLiveUsd += remMargin;
    }
  }

  const openLiveMargin = round2(Math.max(0, Number(tradesMarginRow?.live_used || 0)));
  const openPaperMargin = round2(Math.max(0, Number(tradesMarginRow?.paper_used || 0)));
  const usedPaperDexAndCopy = round2(openDexPaperUsd + openCopyPaperUsd);
  const usedLiveDexAndCopy = round2(openDexLiveUsd + openCopyLiveUsd);

  let balance: { free: string; used: string; total: string; currency: string };
  let displayProvider = provider;
  let displayLabel = label;

  if (effectiveMode === 'LIVE' && provider === 'paper') {
    // On-chain Trust Wallet swaps/copy already exited the wallet's free USDT balance; avoid double-deducting usedLiveDexAndCopy from freeLive.
    const usedLive = round2(openLiveMargin + usedLiveDexAndCopy);
    const liveTotal = round2(Math.max(0, Number(liveReadiness.totalUsd || 0)));
    const freeLive = round2(Math.max(0, liveTotal - openLiveMargin));
    const reconciledTotal = round2(freeLive + usedLive);
    balance = {
      free: freeLive.toFixed(2),
      used: usedLive.toFixed(2),
      total: reconciledTotal.toFixed(2),
      currency: 'USDT',
    };
    displayProvider = 'trustwallet';
    displayLabel = liveReadiness.hasWallet
      ? 'Trust Wallet (حساب واقعی)'
      : 'Trust Wallet (متصل نشده)';
  } else if (effectiveMode === 'PAPER' && provider === 'paper') {
    const usedNum = round2(openPaperMargin + usedPaperDexAndCopy);
    const freeNum = round2(demoCfgBal);
    const totalNum = round2(freeNum + usedNum);
    balance = {
      free: freeNum.toFixed(2),
      used: usedNum.toFixed(2),
      total: totalNum.toFixed(2),
      currency: 'USDT',
    };
  } else {
    balance = await adapter.getBalance(cfg?.market_type ?? 'FUTURES').catch(() => ({
      free: effectiveMode === 'LIVE' ? '0.00' : demoCfgBal.toFixed(2),
      used: '0.00',
      total: effectiveMode === 'LIVE' ? '0.00' : demoCfgBal.toFixed(2),
      currency: 'USDT',
    }));
    if (effectiveMode === 'PAPER' && usedPaperDexAndCopy > 0) {
      const freeNum = round2(Math.max(0, Number(balance.free || 0)));
      const usedNum = round2(Math.max(0, Number(balance.used || 0)) + usedPaperDexAndCopy);
      balance = {
        ...balance,
        free: freeNum.toFixed(2),
        used: usedNum.toFixed(2),
        total: round2(freeNum + usedNum).toFixed(2),
      };
    }
  }

  const usedPaperTotal = round2(openPaperMargin + usedPaperDexAndCopy);
  const demoTotalUsd = round2(demoCfgBal + usedPaperTotal);
  const liveBalanceUsd =
    effectiveMode === 'LIVE' && provider !== 'paper'
      ? round2(Math.max(0, Number(balance.total || 0)))
      : round2(Math.max(0, Number(liveReadiness.totalUsd || 0)));

  return {
    effectiveMode,
    adapter,
    provider: displayProvider,
    label: displayLabel,
    balance,
    prefetchedCapital: {
      usedTradesMarginUsd: effectiveMode === 'LIVE' ? openLiveMargin : openPaperMargin,
      usedSniperUsd: effectiveMode === 'PAPER' ? usedPaperDexAndCopy : usedLiveDexAndCopy,
    },
    walletSummary: {
      activeMode: effectiveMode,
      demoBalanceUsd: demoTotalUsd,
      liveBalanceUsd,
      liveHasWallet: liveReadiness.hasWallet || (effectiveMode === 'LIVE' && provider !== 'paper'),
      liveMeetsMinimum: liveReadiness.meetsMinimum || (effectiveMode === 'LIVE' && provider !== 'paper' && liveBalanceUsd >= 10),
      minLiveUsd: liveReadiness.minRequiredUsd,
    },
  };
}

tradingRoutes.get('/overview', async (c) => {
  const user = c.get('user');
  const cfg = await c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?')
    .bind(user.id)
    .first<UserBotConfigRow>();

  const activeRow = await c.env.DB.prepare(
    `SELECT provider, label FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
  ).bind(user.id).first<{ provider: ExchangeProviderId; label: string }>();

  const { effectiveMode, adapter, provider, label, balance, walletSummary } =
    await resolveModeAwareWalletAndBalance(c.env, user.id, cfg ?? null, activeRow?.provider);

  const [openTradesRaw, unreadNotifications, stats] = await Promise.all([
    c.env.DB.prepare(`SELECT * FROM trades WHERE user_id = ? AND status = 'OPEN' AND mode = ? ORDER BY opened_at DESC LIMIT 25`).bind(user.id, effectiveMode).all<{
      id: string;
      symbol: string;
      direction: Direction;
      entry_price: string;
      remaining_quantity: string;
      leverage: number;
      margin_used: string;
      current_stop_loss: string;
      tp1: string;
      realized_pnl: string;
      mode: string;
      opened_at: string;
    }>(),
    c.env.DB.prepare(`SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0`).bind(user.id).first<{ cnt: number }>().catch(() => ({ cnt: 0 })),
    c.env.DB.prepare(
      `SELECT COUNT(*) as total_trades,
              SUM(CASE WHEN CAST(realized_pnl AS REAL) > 0 THEN 1 ELSE 0 END) as winning_trades,
              SUM(CAST(realized_pnl AS REAL)) as total_realized_pnl
       FROM trades WHERE user_id = ? AND status = 'CLOSED' AND mode = ?`
    ).bind(user.id, effectiveMode).first<{ total_trades: number; winning_trades: number | null; total_realized_pnl: number | null }>(),
  ]);

  const openTrades = [];
  for (const pos of openTradesRaw.results) {
    const rawMark = await adapter.getTickerPrice(pos.symbol).catch(() => null);
    const mark = rawMark ? Number(rawMark) : Number(pos.entry_price);
    const entry = Number(pos.entry_price);
    const qty = Number(pos.remaining_quantity);
    const uPnl = pos.direction === 'LONG' ? (mark - entry) * qty : (entry - mark) * qty;
    openTrades.push({
      ...pos,
      mark_price: mark.toFixed(mark >= 100 ? 2 : 4),
      unrealized_pnl: uPnl.toFixed(2),
    });
  }

  const totalClosed = Number(stats?.total_trades || 0);
  const wins = Number(stats?.winning_trades || 0);
  const [iranRate, serverFeeSummary, capitalSummary] = await Promise.all([
    fetchIranUsdtRate().catch(() => null),
    getUserServerFeeSummary(c.env.DB, user.id).catch(() => null),
    resolveUserCapitalSummary(c.env.DB, user.id, cfg ?? null, balance).catch(() => null),
  ]);
  return c.json({
    config: cfg,
    activeExchange: { provider, label },
    balance,
    walletSummary,
    capitalSummary,
    openTrades,
    unreadNotifications: Number(unreadNotifications?.cnt || 0),
    iranRate,
    serverFeeSummary,
    stats: {
      totalTrades: totalClosed,
      winRatePct: totalClosed > 0 ? Number(((wins / totalClosed) * 100).toFixed(1)) : 0,
      totalRealizedPnlUsd: Number((stats?.total_realized_pnl || 0).toFixed(2)),
    },
  });
});

tradingRoutes.get('/dashboard', async (c) => {
  const user = c.get('user');
  const isLitePoll = c.req.query('lite') === '1';
  const [cfg, activeRow] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?')
      .bind(user.id).first<UserBotConfigRow & {
        margin_mode?: string;
        mixer_threshold?: number;
        mixer_weights_json?: string;
        strategy_flow_json?: string;
        kbos_params_json?: string;
        risk_profile_json?: string;
        trailing_stop_enabled?: number;
        trailing_stop_pct?: number;
        trail_after_tp1?: number;
        started_at?: string | null;
      }>(),
    c.env.DB.prepare(
      `SELECT provider, label FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
    ).bind(user.id).first<{ provider: ExchangeProviderId; label: string }>(),
  ]);

  if (!isLitePoll && (cfg?.bot_state === 'RUNNING_PAPER' || cfg?.bot_state === 'RUNNING_LIVE')) {
    const lastDashTick = DASHBOARD_TICK_COOLDOWN.get(user.id) ?? 0;
    if (Date.now() - lastDashTick >= 25_000) {
      DASHBOARD_TICK_COOLDOWN.set(user.id, Date.now());
      if (DASHBOARD_TICK_COOLDOWN.size > 500) DASHBOARD_TICK_COOLDOWN.clear();
      const doId = c.env.TRADING_BOT_DO.idFromName('global-coordinator');
      const doStub = c.env.TRADING_BOT_DO.get(doId);
      const keepTick = doStub.fetch(`https://do/tick?userId=${encodeURIComponent(user.id)}`).catch(() => {});
      try {
        c.executionCtx.waitUntil(keepTick);
      } catch {
        void keepTick;
      }
    }
  }

  const { effectiveMode, adapter, provider, label, balance, walletSummary, prefetchedCapital } =
    await resolveModeAwareWalletAndBalance(c.env, user.id, cfg ?? null, activeRow?.provider, {
      usePollCache: isLitePoll,
    });

  const nowDash = Date.now();
  let dashMetaMap = DASHBOARD_LITE_META_CACHE.get(c.env.DB as unknown as object);
  const cachedDashMeta = isLitePoll ? dashMetaMap?.get(user.id) : undefined;
  const useCachedDashMeta = Boolean(
    cachedDashMeta && cachedDashMeta.mode === effectiveMode && nowDash - cachedDashMeta.ts < 60_000
  );

  const [
    positionsSnap,
    pendingOrders,
    closedTrades,
    recentSignals,
    stats,
    closedSeriesRaw,
    walletRow,
    ledgerRows,
    aiRow,
    recentAiDecisions,
    entitlement,
    platformAI,
    activeEngine,
  ] = await Promise.all([
    buildLivePositionsSnapshot(c.env, user.id, effectiveMode, cfg ?? null, adapter, Number(balance.total ?? 0), {
      lite: isLitePoll,
      includeClosed: !isLitePoll,
    }),
    useCachedDashMeta
      ? Promise.resolve({ results: cachedDashMeta!.pendingOrders })
      : c.env.DB.prepare(`SELECT *, price AS limit_price FROM pending_orders WHERE user_id = ? AND status = 'PENDING' AND mode = ? ORDER BY created_at DESC`).bind(user.id, effectiveMode).all(),
    useCachedDashMeta
      ? Promise.resolve({ results: cachedDashMeta!.closedTrades })
      : c.env.DB.prepare(`SELECT * FROM trades WHERE user_id = ? AND status = 'CLOSED' AND mode = ? ORDER BY closed_at DESC LIMIT 60`).bind(user.id, effectiveMode).all(),
    useCachedDashMeta
      ? Promise.resolve({ results: cachedDashMeta!.recentSignals })
      : c.env.DB.prepare(
          `SELECT * FROM (
             SELECT * FROM signals WHERE user_id = ? ORDER BY created_at DESC LIMIT 24
           )
           UNION ALL
           SELECT * FROM (
             SELECT * FROM signals WHERE user_id IS NULL ORDER BY created_at DESC LIMIT 24
           )
           ORDER BY created_at DESC LIMIT 24`
        ).bind(user.id).all(),
    useCachedDashMeta
      ? Promise.resolve(cachedDashMeta!.stats)
      : c.env.DB.prepare(
          `SELECT
            COUNT(*) as total_trades,
            COALESCE(SUM(CASE WHEN CAST(realized_pnl AS REAL) > 0 THEN 1 ELSE 0 END), 0) as wins,
            COALESCE(SUM(CAST(realized_pnl AS REAL)), 0) as total_pnl,
            COALESCE(SUM(CASE WHEN CAST(realized_pnl AS REAL) > 0 THEN CAST(realized_pnl AS REAL) ELSE 0 END), 0) as gross_wins,
            COALESCE(SUM(CASE WHEN CAST(realized_pnl AS REAL) < 0 THEN ABS(CAST(realized_pnl AS REAL)) ELSE 0 END), 0) as gross_losses,
            COALESCE(SUM(CASE WHEN date(closed_at) = date('now') THEN CAST(realized_pnl AS REAL) ELSE 0 END), 0) as today_pnl,
            COALESCE(SUM(CASE WHEN closed_at >= datetime('now', '-24 hours') THEN CAST(realized_pnl AS REAL) ELSE 0 END), 0) as last_24h_pnl,
            COALESCE(SUM(CASE WHEN closed_at >= datetime('now', '-7 days') THEN CAST(realized_pnl AS REAL) ELSE 0 END), 0) as last_7d_pnl
           FROM trades WHERE user_id = ? AND status = 'CLOSED' AND mode = ?`
        ).bind(user.id, effectiveMode).first<{
          total_trades: number;
          wins: number;
          total_pnl: number;
          gross_wins: number;
          gross_losses: number;
          today_pnl: number;
          last_24h_pnl: number;
          last_7d_pnl: number;
        }>(),
    isLitePoll
      ? Promise.resolve({ results: [] as Array<{ symbol: string; realized_pnl: string; closed_at: string }> })
      : c.env.DB.prepare(
          `SELECT symbol, realized_pnl, closed_at
           FROM trades
           WHERE user_id = ? AND status = 'CLOSED' AND mode = ? AND closed_at IS NOT NULL
           ORDER BY closed_at DESC LIMIT 240`
        ).bind(user.id, effectiveMode).all<{ symbol: string; realized_pnl: string; closed_at: string }>().catch(() => ({ results: [] })),
    useCachedDashMeta
      ? Promise.resolve({ deposited: cachedDashMeta!.walletDeposited })
      : c.env.DB.prepare(
          `SELECT COALESCE(SUM(CASE WHEN event_type IN ('DEPOSIT','TOPUP') THEN amount_usd ELSE 0 END), 0) as deposited
           FROM wallet_ledger WHERE user_id = ? AND mode = ?`
        ).bind(user.id, effectiveMode).first<{ deposited: number }>().catch(() => ({ deposited: 0 })),
    useCachedDashMeta
      ? Promise.resolve({ results: cachedDashMeta!.ledgerRows })
      : c.env.DB.prepare(
          `SELECT * FROM wallet_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`
        ).bind(user.id).all().catch(() => ({ results: [] })),
    useCachedDashMeta
      ? Promise.resolve(cachedDashMeta!.aiRow)
      : c.env.DB.prepare(`SELECT provider, model FROM ai_connections WHERE user_id = ? AND is_active = 1 LIMIT 1`)
          .bind(user.id).first<{ provider: string; model: string }>(),
    useCachedDashMeta
      ? Promise.resolve({ results: cachedDashMeta!.recentAiDecisions })
      : c.env.DB.prepare(
          `SELECT id, level, symbol, message, details_json, created_at FROM audit_logs WHERE user_id = ? AND category IN ('AI_AGENT', 'SIGNAL', 'ORDER', 'SYSTEM') ORDER BY created_at DESC LIMIT 12`
        ).bind(user.id).all().catch(() => ({ results: [] })),
    useCachedDashMeta ? Promise.resolve(cachedDashMeta!.entitlement as Awaited<ReturnType<typeof resolveUserEntitlement>>) : resolveUserEntitlement(c.env.DB, user),
    useCachedDashMeta ? Promise.resolve(cachedDashMeta!.platformAI as Awaited<ReturnType<typeof getPlatformAISummary>>) : getPlatformAISummary(c.env),
    useCachedDashMeta ? Promise.resolve(cachedDashMeta!.activeEngine as Awaited<ReturnType<typeof getActiveEngineState>>) : getActiveEngineState(c.env.DB, user.id),
  ]);

  const rawTotalEq = Math.max(0, Number(balance.total ?? 0));
  const totalEq = effectiveMode === 'LIVE' ? rawTotalEq : (rawTotalEq || Number(cfg?.paper_balance ?? 10000));
  const { openTrades, dexTrades, smartCopyPositions, perpOrders, totalUnrealizedPnl, livePricesRecord, dexPricesRecord } = positionsSnap;

  // Derive hourly, 30d daily, 7d weekly, & chronological Equity Curve across ALL 5 engines
  const cexSeries = isLitePoll
    ? []
    : closedSeriesRaw.results.length > 0
      ? closedSeriesRaw.results
      : (closedTrades.results as Array<{ symbol: string; realized_pnl: string; closed_at: string | null }>).filter((r) => Boolean(r.closed_at));

  const extraEngineSeries: Array<{ symbol: string; realized_pnl: number; closed_at: string }> = isLitePoll
    ? []
    : [
        ...dexTrades
          .filter((d) => d.status === 'CLOSED' && Boolean(d.closed_at))
          .map((d) => ({ symbol: d.token_symbol, realized_pnl: Number(d.realized_pnl_usd || 0), closed_at: String(d.closed_at) })),
        ...smartCopyPositions
          .filter((cp) => cp.status === 'CLOSED' && Boolean(cp.closed_at))
          .map((cp) => ({ symbol: cp.token_symbol, realized_pnl: Number(cp.pnl_usd || 0), closed_at: String(cp.closed_at) })),
        ...perpOrders
          .filter((po) => po.status === 'CLOSED' && Boolean(po.closed_at))
          .map((po) => ({ symbol: po.symbol, realized_pnl: Number(po.pnl_usd || 0), closed_at: String(po.closed_at) })),
      ];

  const closedAsc = [
    ...cexSeries.map((r) => ({ symbol: r.symbol, realized_pnl: Number(r.realized_pnl || 0), closed_at: String(r.closed_at || '') })),
    ...extraEngineSeries,
  ]
    .filter((r) => Boolean(r.closed_at))
    .sort((a, b) => a.closed_at.localeCompare(b.closed_at));

  const hourlyMap = new Map<string, { pnl: number; trades: number }>();
  const dailyMap = new Map<string, number>();
  const weeklyMap = new Map<string, { count: number; wins: number; pnl: number }>();
  const cutoff30dIso = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
  const cutoff7dIso = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);

  const parseClosedTsSec = (raw: string | undefined | null): number => {
    if (!raw) return NaN;
    const norm = raw.includes('T') ? (raw.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(raw) ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
    const ms = Date.parse(norm);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : NaN;
  };
  const nowSecCutoff = Math.floor(Date.now() / 1000);
  const cutoff24hSec = nowSecCutoff - 86400;
  const cutoff7dSec = nowSecCutoff - 7 * 86400;
  let unified24hPnl = 0;
  let unified7dPnl = 0;
  let unifiedGrossWins = 0;
  let unifiedGrossLosses = 0;
  for (const r of closedAsc) {
    if (!r.closed_at) continue;
    const pnl = Number(r.realized_pnl || 0);
    if (pnl > 0) unifiedGrossWins += pnl;
    else if (pnl < 0) unifiedGrossLosses += Math.abs(pnl);
    const tsSec = parseClosedTsSec(r.closed_at);
    if (Number.isFinite(tsSec)) {
      if (tsSec >= cutoff24hSec) unified24hPnl += pnl;
      if (tsSec >= cutoff7dSec) unified7dPnl += pnl;
    }
    const hourKey = `${r.closed_at.slice(0, 13)}:00`;
    const hPrev = hourlyMap.get(hourKey) ?? { pnl: 0, trades: 0 };
    hourlyMap.set(hourKey, { pnl: hPrev.pnl + pnl, trades: hPrev.trades + 1 });

    const dayKey = r.closed_at.slice(0, 10);
    if (dayKey >= cutoff30dIso) {
      dailyMap.set(dayKey, (dailyMap.get(dayKey) ?? 0) + pnl);
    }
    if (dayKey >= cutoff7dIso) {
      const wPrev = weeklyMap.get(dayKey) ?? { count: 0, wins: 0, pnl: 0 };
      weeklyMap.set(dayKey, { count: wPrev.count + 1, wins: wPrev.wins + (pnl > 0 ? 1 : 0), pnl: wPrev.pnl + pnl });
    }
  }

  const hourlyPnl = Array.from(hourlyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-24)
    .map(([bucket, v]) => ({ bucket, pnl: Number(v.pnl.toFixed(2)), trades: v.trades }));

  const dailyPnl = Array.from(dailyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([bucket, pnl]) => ({ bucket, pnl: Number(pnl.toFixed(2)) }));

  const weeklyResults = Array.from(weeklyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([day, v]) => ({ day, count: v.count, wins: v.wins, pnl: Number(v.pnl.toFixed(2)) }));

  let runningCum = 0;
  const cumulative30d = dailyPnl.map((d) => {
    runningCum += Number(d.pnl || 0);
    return { date: d.bucket, dailyPnl: Number(d.pnl || 0), cumulativePnl: Number(runningCum.toFixed(2)) };
  });

  const closedSum = closedAsc.reduce((s, r) => s + Number(r.realized_pnl || 0), 0);
  const currentEqTotal = Math.max(0, Number(balance.total || 0) + totalUnrealizedPnl);
  const totalDepositedEst =
    (walletRow?.deposited ?? 0) > 0
      ? Number(walletRow!.deposited)
      : Math.max(effectiveMode === 'LIVE' ? 0 : 10, currentEqTotal - closedSum - totalUnrealizedPnl);
  const curveStartEq = Math.max(effectiveMode === 'LIVE' ? 0 : 10, Number((totalEq - closedSum).toFixed(2)));
  const startUnix = closedAsc[0]?.closed_at
    ? parseClosedTsSec(closedAsc[0].closed_at) - 3600
    : Math.floor(Date.now() / 1000) - 7200;

  const equityCurve: Array<{ time: number; label: string; equity: number; pnl: number }> = [
    {
      time: Number.isFinite(startUnix) && startUnix > 0 ? startUnix : Math.floor(Date.now() / 1000) - 7200,
      label: 'Start',
      equity: Number(curveStartEq.toFixed(2)),
      pnl: 0,
    },
  ];
  let runEq = curveStartEq;
  let runRealized = 0;
  let lastTs = equityCurve[0]!.time;
  for (const row of closedAsc) {
    if (!row.closed_at) continue;
    const p = Number(row.realized_pnl || 0);
    runEq += p;
    runRealized += p;
    const rawTs = parseClosedTsSec(row.closed_at);
    const ts = Number.isFinite(rawTs) && rawTs > lastTs ? rawTs : lastTs + 60;
    lastTs = ts;
    equityCurve.push({
      time: ts,
      label: `${row.symbol} (${row.closed_at.slice(5, 16)})`,
      equity: Number(Math.max(0, runEq).toFixed(2)),
      pnl: Number(runRealized.toFixed(2)),
    });
  }
  const nowTs = Math.max(lastTs + 60, Math.floor(Date.now() / 1000));
  const livePointEq = Math.max(0, Number((totalEq + totalUnrealizedPnl).toFixed(2)));
  if (equityCurve.length === 1) {
    const midTs = Math.floor((equityCurve[0]!.time + nowTs) / 2);
    equityCurve.push({
      time: midTs > equityCurve[0]!.time ? midTs : equityCurve[0]!.time + 30,
      label: 'Active',
      equity: Number(((equityCurve[0]!.equity + livePointEq) / 2).toFixed(2)),
      pnl: Number((totalUnrealizedPnl / 2).toFixed(2)),
    });
  }
  equityCurve.push({
    time: nowTs,
    label: 'Live Now',
    equity: livePointEq,
    pnl: Number((runRealized + totalUnrealizedPnl).toFixed(2)),
  });
  void totalDepositedEst;

  // Live 8-channel Signal Mixer snapshot on active symbol using real HTF trend
  let mixerSnapshot = null;
  if (cfg && !isLitePoll) {
    const [klines, htfKlines] = await Promise.all([
      adapter.getKlines(cfg.symbol, cfg.entry_timeframe, 240).catch(() => []),
      adapter.getKlines(cfg.symbol, cfg.higher_timeframe || '1h', 120).catch(() => []),
    ]);
    if (klines.length >= 35) {
      let realHtfTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
      if (htfKlines.length >= 25) {
        const hc = htfKlines.map((k) => k.close);
        const h20 = ema(hc, 20);
        const h50 = ema(hc, 50);
        const f = h20[htfKlines.length - 1];
        const s = h50[htfKlines.length - 1];
        if (Number.isFinite(f) && Number.isFinite(s)) {
          realHtfTrend = f! > s! ? 'BULLISH' : f! < s! ? 'BEARISH' : 'NEUTRAL';
        }
      }
      const weights: SignalMixerWeights = cfg.mixer_weights_json
        ? (JSON.parse(cfg.mixer_weights_json) as SignalMixerWeights)
        : DEFAULT_MIXER_WEIGHTS;
      mixerSnapshot = evaluateSignalMixerAtBar(klines, klines.length - 1, realHtfTrend, weights, cfg.mixer_threshold ?? 65);
    }
  }

  const pfWins = !isLitePoll && closedAsc.length > 0 ? unifiedGrossWins : (stats?.gross_wins ?? 0);
  const pfLosses = !isLitePoll && closedAsc.length > 0 ? unifiedGrossLosses : (stats?.gross_losses ?? 0);
  const profitFactor =
    pfLosses > 0
      ? Number((pfWins / pfLosses).toFixed(2))
      : pfWins > 0
        ? 99
        : 0;

  let kbosParams = DEFAULT_KBOS_PARAMS;
  try {
    if (cfg?.kbos_params_json) kbosParams = mergeKbosParams(JSON.parse(cfg.kbos_params_json));
  } catch { /* default */ }

  let riskProfile: Record<string, unknown> = {
    preset: 'balanced',
    marketBias: 'neutral',
    preferredSession: 'automatic',
    entryStyle: 'balanced',
    maxSpread: 0.5,
    cooldownMinutes: 10,
    trailingStop: true,
    trailingDistance: 2.0,
    allocatedAmount: Math.round(totalEq * ((cfg?.margin_pct ?? 50) / 100)),
  };
  try {
    if (cfg?.risk_profile_json) riskProfile = { ...riskProfile, ...JSON.parse(cfg.risk_profile_json) };
  } catch { /* default */ }

  const totalDeposited = (walletRow?.deposited ?? 0) > 0 ? walletRow!.deposited : (effectiveMode === 'LIVE' ? totalEq : Number(cfg?.custom_paper_balance ?? 10000));
  const tfSecs: Record<string, number> = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '2h': 7200, '4h': 14400, '1d': 86400, '1w': 604800 };
  const cyclePeriod = tfSecs[cfg?.entry_timeframe ?? '15m'] ?? 900;
  const nextCycleInSec = cyclePeriod - (Math.floor(Date.now() / 1000) % cyclePeriod);

  const hasAnyLiveOpenPosition =
    openTrades.length > 0 ||
    pendingOrders.results.length > 0 ||
    dexTrades.some((d) => {
      const st = String((d as { status?: string }).status || '');
      return st === 'OPEN' || st === 'PENDING_SIGN';
    }) ||
    smartCopyPositions.some((p) => {
      const st = String((p as { status?: string }).status || '');
      return st === 'OPEN' || st === 'PENDING_TRUST_SIGN';
    }) ||
    perpOrders.some((o) => {
      const st = String((o as { status?: string }).status || '');
      return st !== 'CLOSED' && st !== 'CANCELLED';
    });

  let prefetchedPerpUsd: number | undefined;
  let prefetchedPendingUsd: number | undefined;
  if (!positionsSnap.prefetchedTruncated) {
    let pPerp = 0;
    for (const po of perpOrders as Array<{ margin_usd?: number; execution_kind?: string; status?: string }>) {
      const isPaperPerp = po.execution_kind === 'PAPER' || po.execution_kind === 'PAPER_SIMULATOR';
      if (((effectiveMode === 'PAPER' && isPaperPerp) || (effectiveMode === 'LIVE' && !isPaperPerp)) &&
          (po.status === 'OPEN' || po.status === 'FILLED')) {
        pPerp += Math.max(0, Number(po.margin_usd || 0));
      }
    }
    let pPend = 0;
    for (const po of pendingOrders.results as Array<{ price?: string | number; quantity?: string | number; leverage?: number; market_type?: string | null }>) {
      const px = Number(po.price || 0);
      const qty = Number(po.quantity || 0);
      const lev = String(po.market_type || '').toUpperCase() === 'SPOT' ? 1 : Math.max(1, Number(po.leverage || 1));
      if (Number.isFinite(px) && px > 0 && Number.isFinite(qty) && qty > 0) pPend += (px * qty) / lev;
    }
    for (const d of dexTrades as Array<{ amount_usd?: number; tx_hash?: string | null; note?: string | null; status?: string }>) {
      if (d.status === 'PENDING_SIGN' && isPaperDexTradeRow(d) === (effectiveMode === 'PAPER')) {
        pPend += Math.max(0, Number(d.amount_usd || 0));
      }
    }
    for (const cp of smartCopyPositions as Array<{ margin_usd?: number; remaining_pct?: number; execution_mode?: string | null; tx_hash?: string | null; status?: string }>) {
      if (cp.status === 'PENDING_TRUST_SIGN' && isPaperCopyPositionRow(cp) === (effectiveMode === 'PAPER')) {
        pPend += Math.max(0, Number(cp.margin_usd || 0)) * (Math.max(0, Math.min(100, Number(cp.remaining_pct ?? 100))) / 100);
      }
    }
    prefetchedPerpUsd = round2(pPerp);
    prefetchedPendingUsd = round2(pPend);
  } else if (useCachedDashMeta && !hasAnyLiveOpenPosition && cachedDashMeta?.portfolioBreakdown) {
    prefetchedPerpUsd = 0;
    prefetchedPendingUsd = cachedDashMeta.portfolioBreakdown.pendingReservedUsd ?? 0;
  }

  const resolvedPrefetchedCapital = {
    ...prefetchedCapital,
    ...(prefetchedPerpUsd !== undefined ? { usedPerpUsd: prefetchedPerpUsd } : {}),
    ...(prefetchedPendingUsd !== undefined ? { pendingReservedUsd: prefetchedPendingUsd } : {}),
  };

  const [iranRate, serverFeeSummary, uRiskRow, sniperEventsRows, capitalSummary, portfolioBreakdown, pendingPopupsRows, myAiRow] = await Promise.all([
    fetchIranUsdtRate().catch(() => null),
    useCachedDashMeta
      ? Promise.resolve(cachedDashMeta!.serverFeeSummary as Awaited<ReturnType<typeof getUserServerFeeSummary>> | null)
      : getUserServerFeeSummary(c.env.DB, user.id).catch(() => null),
    useCachedDashMeta
      ? Promise.resolve({ risk_terms_accepted_at: cachedDashMeta!.riskTermsAcceptedAt })
      : c.env.DB.prepare(`SELECT risk_terms_accepted_at FROM users WHERE id = ?`).bind(user.id).first<{ risk_terms_accepted_at: string | null }>().catch(() => null),
    useCachedDashMeta
      ? Promise.resolve({ results: cachedDashMeta!.sniperEvents })
      : c.env.DB.prepare(`SELECT * FROM new_listing_events ORDER BY created_at DESC LIMIT 12`).all().catch(() => ({ results: [] })),
    resolveUserCapitalSummary(c.env.DB, user.id, cfg ?? null, balance, resolvedPrefetchedCapital).catch(() => null),
    useCachedDashMeta && !hasAnyLiveOpenPosition && cachedDashMeta!.portfolioBreakdown
      ? Promise.resolve(cachedDashMeta!.portfolioBreakdown)
      : computeUnifiedPortfolioAccounting(c.env, user.id, {
          tradingMode: effectiveMode,
          freeBalanceUsd: Number(balance.free || 0),
          livePrices: livePricesRecord,
          dexPrices: dexPricesRecord,
          botBudgetMode: cfg?.bot_budget_mode,
          botBudgetUsd: cfg?.bot_budget_usd,
          botBudgetPct: cfg?.bot_budget_pct,
          walletStartingUsd: totalDeposited,
          useCashflowAdjustedPaperBaseline: effectiveMode === 'PAPER',
          reportedUsedBalanceUsd: round2(Number(balance.used || 0)),
          prefetched:
            !isLitePoll &&
            !positionsSnap.prefetchedTruncated &&
            closedTrades.results.length < 60 &&
            dexTrades.length < 40 &&
            smartCopyPositions.length < 40 &&
            perpOrders.length < 30
              ? {
                  trades: [...(openTrades as any[]), ...(closedTrades.results as any[])],
                  dexTrades: dexTrades as any[],
                  copyPositions: smartCopyPositions as any[],
                  perpOrders: perpOrders as any[],
                  pendingOrders: pendingOrders.results as any[],
                }
              : undefined,
        }).catch(() => null),
    useCachedDashMeta
      ? Promise.resolve({ results: cachedDashMeta!.pendingPopups })
      : c.env.DB.prepare(
          `SELECT m.id, m.title_fa, m.title_en, m.body_fa, m.body_en, m.severity,
                  m.target_scope, m.target_user_id, m.cta_label_fa, m.cta_route,
                  m.dismissible, m.is_active, m.expires_at, m.created_at
           FROM user_popup_messages m
           LEFT JOIN user_popup_acks a ON a.popup_id = m.id AND a.user_id = ?
           WHERE m.is_active = 1
             AND (m.target_user_id IS NULL OR m.target_user_id = ?)
             AND (m.expires_at IS NULL OR m.expires_at > datetime('now'))
             AND a.popup_id IS NULL
           ORDER BY m.created_at DESC LIMIT 8`
        )
          .bind(user.id, user.id)
          .all<{
            id: string;
            title_fa: string;
            title_en: string | null;
            body_fa: string;
            body_en: string | null;
            severity: string;
            target_scope: string;
            target_user_id: string | null;
            cta_label_fa: string | null;
            cta_route: string | null;
            dismissible: number;
            is_active: number;
            expires_at: string | null;
            created_at: string;
          }>()
          .catch(() => ({ results: [] })),
    useCachedDashMeta
      ? Promise.resolve(null)
      : c.env.DB.prepare(`SELECT last_trained_at, training_notes FROM user_ai_agents WHERE user_id = ? LIMIT 1`)
          .bind(user.id)
          .first<{ last_trained_at: string | null; training_notes: string | null }>()
          .catch(() => null),
  ]);

  if (!useCachedDashMeta) {
    if (!dashMetaMap) {
      dashMetaMap = new Map();
      DASHBOARD_LITE_META_CACHE.set(c.env.DB as unknown as object, dashMetaMap);
    }
    if (dashMetaMap.size > 300) dashMetaMap.clear();
    dashMetaMap.set(user.id, {
      ts: nowDash,
      mode: effectiveMode,
      pendingOrders: pendingOrders.results,
      closedTrades: closedTrades.results,
      recentSignals: recentSignals.results,
      stats: stats ?? null,
      walletDeposited: Number(walletRow?.deposited ?? 0),
      ledgerRows: ledgerRows.results,
      aiRow: aiRow ?? null,
      recentAiDecisions: recentAiDecisions.results,
      entitlement,
      platformAI,
      activeEngine,
      serverFeeSummary,
      riskTermsAcceptedAt: uRiskRow?.risk_terms_accepted_at ?? null,
      sniperEvents: sniperEventsRows.results,
      pendingPopups: pendingPopupsRows.results,
      portfolioBreakdown,
      myAiTrained: Boolean(myAiRow && (myAiRow.last_trained_at || String(myAiRow.training_notes || '').trim().length > 0)),
    });
  }

  // Reconcile balance & capitalSummary from single unified accounting source so cards never drift by $0.01
  const reconciledBalance = portfolioBreakdown
    ? {
        ...balance,
        free: portfolioBreakdown.freeBalanceUsd.toFixed(2),
        used: portfolioBreakdown.lockedMarginUsd.toFixed(2),
        total: round2(portfolioBreakdown.freeBalanceUsd + portfolioBreakdown.lockedMarginUsd).toFixed(2),
      }
    : balance;

  const reconciledCapitalSummary = capitalSummary && portfolioBreakdown
    ? {
        ...capitalSummary,
        walletFreeUsd: portfolioBreakdown.freeBalanceUsd,
        lockedMarginUsd: portfolioBreakdown.lockedMarginUsd,
        pendingReservedUsd: portfolioBreakdown.pendingReservedUsd,
        usedMarginUsd: round2(portfolioBreakdown.lockedMarginUsd + portfolioBreakdown.pendingReservedUsd),
        walletTotalUsd: round2(portfolioBreakdown.freeBalanceUsd + portfolioBreakdown.lockedMarginUsd),
        effectiveCapitalUsd: portfolioBreakdown.botBudgetAllocatedUsd,
        remainingBudgetUsd: portfolioBreakdown.botBudgetAvailableUsd,
      }
    : capitalSummary;

  if (reconciledCapitalSummary) {
    riskProfile.allocatedAmount = Math.round(
      reconciledCapitalSummary.effectiveCapitalUsd * ((cfg?.margin_pct ?? reconciledCapitalSummary.recommended.marginPct) / 100)
    );
  }

  const unifiedTotalPnl = portfolioBreakdown ? portfolioBreakdown.realizedPnlUsd : (stats?.total_pnl ?? 0);
  const unifiedTodayPnl = portfolioBreakdown ? portfolioBreakdown.todayRealizedPnlUsd : (stats?.today_pnl ?? 0);
  const unifiedUnrealizedPnl = portfolioBreakdown ? portfolioBreakdown.unrealizedPnlUsd : round2(totalUnrealizedPnl);
  const unifiedWinRate = portfolioBreakdown
    ? portfolioBreakdown.winRatePct
    : stats?.total_trades
      ? (stats.wins / stats.total_trades) * 100
      : 0;
  const unifiedTradesCount = portfolioBreakdown ? portfolioBreakdown.closedTradesCount : (stats?.total_trades ?? 0);

  const accountVerification = isLitePoll ? undefined : await getLiveAccountVerificationStatus(c.env, user.id);
  const myAiTrained = useCachedDashMeta
    ? cachedDashMeta!.myAiTrained
    : Boolean(myAiRow && (myAiRow.last_trained_at || String(myAiRow.training_notes || '').trim().length > 0));

  const effectiveTotalDeposited =
    effectiveMode === 'PAPER' && portfolioBreakdown
      ? portfolioBreakdown.walletStartingUsd
      : totalDeposited;
  const effectiveAllTimePct =
    effectiveMode === 'PAPER' && portfolioBreakdown
      ? portfolioBreakdown.allTimeReturnPct
      : effectiveTotalDeposited > 0
        ? Number(((unifiedTotalPnl / effectiveTotalDeposited) * 100).toFixed(2))
        : 0;
  const closedTradesWithBreakdown = (closedTrades.results as Array<Record<string, unknown>>).map((row) => ({
    ...row,
    feeBreakdown: buildClosedTradeFeeBreakdown(
      row as {
        entry_price?: string | number | null;
        initial_quantity?: string | number | null;
        fees_paid?: string | number | null;
        realized_pnl?: string | number | null;
        mode?: string | null;
      }
    ),
  }));

  return c.json({
    lite: isLitePoll,
    accountVerification,
    myAiTrained,
    config: cfg,
    activeEngine,
    riskTermsAcceptedAt: uRiskRow?.risk_terms_accepted_at ?? null,
    tradingModeSelected: Number(cfg?.trading_mode_selected ?? 0) === 1,
    sniperEvents: sniperEventsRows.results,
    kbosParams,
    riskProfile,
    capitalSummary: reconciledCapitalSummary,
    portfolioBreakdown,
    pendingPopups: pendingPopupsRows.results,
    activeExchange: { provider, label },
    activeAI: aiRow || null,
    platformAI,
    entitlement,
    balance: reconciledBalance,
    walletSummary: portfolioBreakdown
      ? {
          ...walletSummary,
          demoBalanceUsd:
            effectiveMode === 'PAPER'
              ? round2(portfolioBreakdown.freeBalanceUsd + portfolioBreakdown.lockedMarginUsd)
              : walletSummary.demoBalanceUsd,
          liveBalanceUsd:
            effectiveMode === 'LIVE'
              ? round2(portfolioBreakdown.freeBalanceUsd + portfolioBreakdown.lockedMarginUsd)
              : walletSummary.liveBalanceUsd,
        }
      : walletSummary,
    iranRate,
    serverFeeSummary,
    openTrades,
    dexTrades,
    smartCopyPositions,
    perpOrders,
    pendingOrders: pendingOrders.results,
    closedTrades: closedTradesWithBreakdown,
    recentSignals: recentSignals.results,
    recentAiDecisions: recentAiDecisions.results,
    walletLedger: ledgerRows.results,
    nextCycleInSec,
    stats: {
      totalTrades: unifiedTradesCount,
      winRate: unifiedWinRate,
      totalPnl: unifiedTotalPnl,
      todayPnl: unifiedTodayPnl,
      last24hPnl: !isLitePoll && closedAsc.length > 0 ? round2(unified24hPnl) : (stats?.last_24h_pnl ?? 0),
      last7dPnl: !isLitePoll && closedAsc.length > 0 ? round2(unified7dPnl) : (stats?.last_7d_pnl ?? 0),
      unrealizedPnl: unifiedUnrealizedPnl,
      allTimePct: effectiveAllTimePct,
      totalDeposited: effectiveTotalDeposited,
      profitFactor,
    },
    charts: isLitePoll
      ? {
          hourlyPnl: [],
          dailyPnl: [],
          cumulative30d: [],
          weeklyResults: [],
          equityCurve: [],
        }
      : {
          hourlyPnl,
          dailyPnl,
          cumulative30d,
          weeklyResults,
          equityCurve,
        },
    mixerSnapshot,
  });
});

tradingRoutes.get('/wallet/ledger', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT * FROM wallet_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`
  ).bind(user.id).all();
  return c.json({ ledger: rows.results });
});

tradingRoutes.post('/wallet/topup', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ amountUsd?: number; note?: string }>();
  const amount = Number(body.amountUsd ?? 0);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
    return c.json({ error: 'Amount must be between $1 and $1,000,000' }, 400);
  }
  const nextBal = await runWithUserExecutionLock(user.id, async () => {
    const cfg = await c.env.DB.prepare('SELECT trading_mode FROM bot_configs WHERE user_id = ?')
      .bind(user.id).first<{ trading_mode: string }>();
    const updated = await atomicCreditPaperBalance(c.env.DB, user.id, amount);
    await recordPaperWalletLedger(c.env.DB, {
      userId: user.id,
      mode: cfg?.trading_mode === 'LIVE' ? 'LIVE' : 'PAPER',
      eventType: 'TOPUP',
      amountUsd: amount,
      balanceAfter: updated,
      note: body.note ?? 'Instant Simulation Credit Top-Up',
    });
    return updated;
  });

  await logAudit(c.env.DB, user.id, 'SYSTEM', 'INFO', `Wallet topped up +$${amount.toFixed(2)} (Balance: $${nextBal.toFixed(2)})`);
  invalidateLiveTicksCache(c.env.DB, user.id);
  return c.json({ ok: true, balanceAfter: nextBal });
});

tradingRoutes.post('/accept-risk-terms', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ tradingMode?: 'PAPER' | 'LIVE' }>().catch(() => ({} as { tradingMode?: 'PAPER' | 'LIVE' }));
  const nowIso = new Date().toISOString();
  await c.env.DB.prepare(`UPDATE users SET risk_terms_accepted_at = COALESCE(risk_terms_accepted_at, ?) WHERE id = ?`)
    .bind(nowIso, user.id)
    .run();

  if (body.tradingMode === 'PAPER' || body.tradingMode === 'LIVE') {
    await c.env.DB.prepare(
      `UPDATE bot_configs SET trading_mode = ?, trading_mode_selected = 1, updated_at = datetime('now') WHERE user_id = ?`
    )
      .bind(body.tradingMode, user.id)
      .run()
      .catch(() => {});
  }

  const cfgRow = await c.env.DB.prepare(`SELECT COALESCE(trading_mode_selected, 0) AS sel, trading_mode FROM bot_configs WHERE user_id = ?`)
    .bind(user.id)
    .first<{ sel: number; trading_mode: string }>()
    .catch(() => null);

  await logAudit(c.env.DB, user.id, 'SYSTEM', 'INFO', 'کاربر متن پذیرش ریسک و قوانین معاملات را تایید کرد.');
  invalidateLiveTicksCache(c.env.DB, user.id);
  return c.json({
    ok: true,
    riskTermsAcceptedAt: nowIso,
    tradingModeSelected: Number(cfgRow?.sel ?? 0) === 1,
    onboardingReady: Number(cfgRow?.sel ?? 0) === 1,
    tradingMode: cfgRow?.trading_mode === 'LIVE' ? 'LIVE' : 'PAPER',
  });
});

tradingRoutes.post('/engines', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ engines?: unknown; strategyKey?: string; customStrategyId?: string | null }>().catch(() => ({} as Record<string, unknown>));
  const list = normalizeEngineArray(body.engines);
  const state = await setActiveTradingEngines(c.env.DB, user.id, list, {
    strategyKey: typeof body.strategyKey === 'string' ? body.strategyKey : undefined,
    customStrategyId: typeof body.customStrategyId === 'string' ? body.customStrategyId : null,
    auditSource: 'multi_engine_selector',
  });
  invalidateLiveTicksCache(c.env.DB, user.id);
  return c.json({ ok: true, activeEngine: state });
});

tradingRoutes.post('/engines/toggle', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ engine?: string; enabled?: boolean; strategyKey?: string }>().catch(() => ({} as Record<string, unknown>));
  const eng = normalizeEngineArray([body.engine])[0];
  if (!eng) return c.json({ error: 'موتور معاملاتی نامعتبر است.' }, 400);
  const state = await toggleTradingEngine(c.env.DB, user.id, eng, Boolean(body.enabled), {
    strategyKey: typeof body.strategyKey === 'string' ? body.strategyKey : undefined,
    auditSource: 'engine_toggle',
  });
  invalidateLiveTicksCache(c.env.DB, user.id);
  return c.json({ ok: true, activeEngine: state });
});

tradingRoutes.post('/engines/guide-seen', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ engine?: string }>().catch(() => ({} as { engine?: string }));
  const eng = String(body.engine || '').trim();
  if (!eng) return c.json({ error: 'Missing engine' }, 400);

  const row = await c.env.DB.prepare(`SELECT risk_profile_json FROM bot_configs WHERE user_id = ?`)
    .bind(user.id)
    .first<{ risk_profile_json?: string | null }>()
    .catch(() => null);
  let rp: Record<string, unknown> = {};
  try {
    if (row?.risk_profile_json) rp = JSON.parse(row.risk_profile_json) as Record<string, unknown>;
  } catch { /* default */ }
  const existing = Array.isArray(rp.seenEngineGuides) ? rp.seenEngineGuides.map(String) : [];
  if (!existing.includes(eng)) {
    existing.push(eng);
    rp.seenEngineGuides = existing;
    await c.env.DB.prepare(
      `UPDATE bot_configs SET risk_profile_json = ?, updated_at = datetime('now') WHERE user_id = ?`
    )
      .bind(JSON.stringify(rp), user.id)
      .run()
      .catch(() => {});
  }
  invalidateLiveTicksCache(c.env.DB, user.id);
  return c.json({ ok: true, seenEngineGuides: existing });
});

const ALLOWED_SNIPER_CHAINS = new Set(['solana', 'bsc', 'base', 'ethereum', 'ton', 'arbitrum', 'polygon', 'sui', 'avalanche', 'optimism']);

function parseSniperRow(cfg: Partial<UserBotConfigRow> | null) {
  let networks: string[] = ['solana', 'bsc', 'base'];
  try {
    const parsed = JSON.parse(cfg?.sniper_networks_json || '["solana","bsc","base"]');
    if (Array.isArray(parsed) && parsed.length > 0) {
      networks = [...new Set(parsed.map((x) => normalizeDexChainId(String(x))).filter((x) => ALLOWED_SNIPER_CHAINS.has(x)))];
    }
  } catch { /* ignore */ }
  if (networks.length === 0) networks = ['solana', 'bsc', 'base'];
  let advancedFilters: SniperAdvancedFilters = {};
  try {
    if (cfg?.sniper_advanced_filters_json) {
      advancedFilters = JSON.parse(cfg.sniper_advanced_filters_json) as SniperAdvancedFilters;
    }
  } catch { /* ignore */ }
  const maxPairAgeHours = Number(cfg?.sniper_max_pair_age_hours ?? 24);
  const maxPairAgeMinutes = Math.max(
    1,
    Math.min(43200, Number(cfg?.sniper_max_pair_age_minutes ?? Math.round(maxPairAgeHours * 60)))
  );
  return {
    enabled: Boolean(cfg?.sniper_enabled),
    targetType: (cfg?.sniper_target_type === 'CEX_NEW_LISTING' || cfg?.sniper_target_type === 'DEX_BOOM_MEME'
      ? cfg.sniper_target_type
      : 'BOTH') as SniperTargetType,
    budgetUsd: Number(cfg?.sniper_budget_usd ?? 25),
    minSafetyScore: Number(cfg?.sniper_min_safety_score ?? 70),
    minLiquidityUsd: Number(cfg?.sniper_min_liquidity_usd ?? 15000),
    maxPairAgeHours,
    maxPairAgeMinutes,
    advancedFilters,
    maxTaxPct: Number(cfg?.sniper_max_tax_pct ?? 5),
    tpPct: Number(cfg?.sniper_tp_pct ?? 35),
    slPct: Number(cfg?.sniper_sl_pct ?? 15),
    trailingEnabled: cfg?.sniper_trailing_enabled === undefined ? true : Boolean(cfg.sniper_trailing_enabled),
    trailingPct: Number(cfg?.sniper_trailing_pct ?? 8),
    maxOpenPositions: Number(cfg?.sniper_max_open_positions ?? 5),
    autoExecute: cfg?.sniper_auto_execute === undefined ? false : Boolean(cfg.sniper_auto_execute),
    slippagePct: Number(cfg?.sniper_slippage_pct ?? 3),
    networks,
  };
}

tradingRoutes.get('/sniper', async (c) => {
  const user = c.get('user');
  const [cfg, events, dexTrades] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COALESCE(sniper_enabled, 0) AS sniper_enabled,
              COALESCE(sniper_budget_usd, 25) AS sniper_budget_usd,
              COALESCE(sniper_min_safety_score, 70) AS sniper_min_safety_score,
              COALESCE(sniper_networks_json, '["solana","bsc","base"]') AS sniper_networks_json,
              COALESCE(sniper_target_type, 'BOTH') AS sniper_target_type,
              COALESCE(sniper_min_liquidity_usd, 15000) AS sniper_min_liquidity_usd,
              COALESCE(sniper_max_pair_age_hours, 24) AS sniper_max_pair_age_hours,
              COALESCE(sniper_max_pair_age_minutes, 1440) AS sniper_max_pair_age_minutes,
              COALESCE(sniper_advanced_filters_json, '{}') AS sniper_advanced_filters_json,
              COALESCE(sniper_max_tax_pct, 5) AS sniper_max_tax_pct,
              COALESCE(sniper_tp_pct, 35) AS sniper_tp_pct,
              COALESCE(sniper_sl_pct, 15) AS sniper_sl_pct,
              COALESCE(sniper_trailing_enabled, 1) AS sniper_trailing_enabled,
              COALESCE(sniper_trailing_pct, 8) AS sniper_trailing_pct,
              COALESCE(sniper_max_open_positions, 5) AS sniper_max_open_positions,
              COALESCE(sniper_auto_execute, 0) AS sniper_auto_execute,
              COALESCE(sniper_slippage_pct, 3) AS sniper_slippage_pct
       FROM bot_configs WHERE user_id = ?`
    )
      .bind(user.id)
      .first<Partial<UserBotConfigRow>>()
      .catch(() => null),
    c.env.DB.prepare(`SELECT * FROM new_listing_events ORDER BY created_at DESC LIMIT 20`).all().catch(() => ({ results: [] })),
    c.env.DB.prepare(`SELECT * FROM dex_trades WHERE user_id = ? ORDER BY opened_at DESC LIMIT 15`).bind(user.id).all().catch(() => ({ results: [] })),
  ]);
  const settings = parseSniperRow(cfg);
  const discovered = await discoverListingAndBoomCandidates({
    allowedChains: settings.networks,
    minSafetyScore: Math.min(85, settings.minSafetyScore),
    minLiquidityUsd: Math.min(50_000, settings.minLiquidityUsd),
    maxPairAgeHours: settings.maxPairAgeHours,
    maxPairAgeMinutes: settings.maxPairAgeMinutes,
    targetType: settings.targetType,
    advancedFilters: settings.advancedFilters,
  }).catch(() => []);
  const candidates = await registerSignedSniperCandidates(c.env, discovered, user.id, 'SNIPER_GET_STATE');
  return c.json({
    ok: true,
    settings,
    events: events.results,
    recentSnipes: dexTrades.results,
    candidates,
  });
});

tradingRoutes.post('/sniper', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    enabled?: boolean;
    targetType?: SniperTargetType;
    budgetUsd?: number;
    minSafety?: number;
    minSafetyScore?: number;
    minLiquidityUsd?: number;
    maxPairAgeHours?: number;
    maxPairAgeMinutes?: number;
    advancedFilters?: SniperAdvancedFilters;
    maxTaxPct?: number;
    tpPct?: number;
    slPct?: number;
    trailingEnabled?: boolean;
    trailingPct?: number;
    maxOpenPositions?: number;
    autoExecute?: boolean;
    slippagePct?: number;
    networks?: string[];
    chains?: string[];
  }>().catch(() => ({} as Record<string, unknown>));

  const cur = await c.env.DB.prepare(`SELECT * FROM bot_configs WHERE user_id = ?`).bind(user.id).first<Partial<UserBotConfigRow>>().catch(() => null);
  const prev = parseSniperRow(cur);

  const nextEnabled = body.enabled !== undefined ? Boolean(body.enabled) : prev.enabled;
  const nextTarget: SniperTargetType =
    body.targetType === 'CEX_NEW_LISTING' || body.targetType === 'DEX_BOOM_MEME' || body.targetType === 'BOTH'
      ? body.targetType
      : prev.targetType;
  const nextBudget = Math.max(5, Math.min(5000, Number(body.budgetUsd ?? prev.budgetUsd) || 25));
  const rawSafety = body.minSafetyScore ?? body.minSafety ?? prev.minSafetyScore;
  const nextSafety = Math.max(30, Math.min(98, Math.round(Number(rawSafety) || 70)));
  const nextLiq = Math.max(1000, Math.min(10_000_000, Math.round(Number(body.minLiquidityUsd ?? prev.minLiquidityUsd) || 15000)));
  let nextAgeMinutes = prev.maxPairAgeMinutes;
  let nextAge = prev.maxPairAgeHours;
  if (body.maxPairAgeMinutes !== undefined) {
    nextAgeMinutes = Math.max(1, Math.min(43200, Math.round(Number(body.maxPairAgeMinutes) || 1440)));
    nextAge = Number((nextAgeMinutes / 60).toFixed(3));
  } else if (body.maxPairAgeHours !== undefined) {
    nextAge = Math.max(0.05, Math.min(720, Number(body.maxPairAgeHours) || 24));
    nextAgeMinutes = Math.max(1, Math.min(43200, Math.round(nextAge * 60)));
  }
  const nextAdvFilters: SniperAdvancedFilters = body.advancedFilters
    ? { ...prev.advancedFilters, ...body.advancedFilters, maxPairAgeMinutes: nextAgeMinutes }
    : { ...prev.advancedFilters, maxPairAgeMinutes: nextAgeMinutes };
  const nextTax = Math.max(0, Math.min(25, Number(body.maxTaxPct ?? prev.maxTaxPct) ?? 5));
  const nextTp = Math.max(5, Math.min(500, Number(body.tpPct ?? prev.tpPct) || 35));
  const nextSl = Math.max(3, Math.min(80, Number(body.slPct ?? prev.slPct) || 15));
  const nextTrailEn = body.trailingEnabled !== undefined ? Boolean(body.trailingEnabled) : prev.trailingEnabled;
  const nextTrailPct = Math.max(2, Math.min(50, Number(body.trailingPct ?? prev.trailingPct) || 8));
  const isPrivilegedSniper = user.role === 'owner' || user.role === 'admin';
  const nextMaxPos = Math.max(1, Math.min(isPrivilegedSniper ? 999 : 25, Math.round(Number(body.maxOpenPositions ?? prev.maxOpenPositions) || 5)));
  const nextAutoExec = body.autoExecute !== undefined ? Boolean(body.autoExecute) : prev.autoExecute;
  const nextSlip = Math.max(0.5, Math.min(25, Number(body.slippagePct ?? prev.slippagePct) || 3));
  const rawNets = Array.isArray(body.networks) ? body.networks : Array.isArray(body.chains) ? body.chains : null;
  const nextNets = rawNets
    ? [...new Set(rawNets.map((x) => normalizeDexChainId(String(x))).filter((x) => ALLOWED_SNIPER_CHAINS.has(x)))]
    : prev.networks;
  const safeNets = nextNets.length > 0 ? nextNets : ['solana', 'bsc', 'base'];

  await c.env.DB.prepare(
    `UPDATE bot_configs
     SET sniper_enabled = ?,
         sniper_target_type = ?,
         sniper_budget_usd = ?,
         sniper_min_safety_score = ?,
         sniper_min_liquidity_usd = ?,
         sniper_max_pair_age_hours = ?,
         sniper_max_pair_age_minutes = ?,
         sniper_advanced_filters_json = ?,
         sniper_max_tax_pct = ?,
         sniper_tp_pct = ?,
         sniper_sl_pct = ?,
         sniper_trailing_enabled = ?,
         sniper_trailing_pct = ?,
         sniper_max_open_positions = ?,
         sniper_auto_execute = ?,
         sniper_slippage_pct = ?,
         sniper_networks_json = ?,
         updated_at = datetime('now')
     WHERE user_id = ?`
  )
    .bind(
      nextEnabled ? 1 : 0,
      nextTarget,
      nextBudget,
      nextSafety,
      nextLiq,
      nextAge,
      nextAgeMinutes,
      JSON.stringify(nextAdvFilters),
      nextTax,
      nextTp,
      nextSl,
      nextTrailEn ? 1 : 0,
      nextTrailPct,
      nextMaxPos,
      nextAutoExec ? 1 : 0,
      nextSlip,
      JSON.stringify(safeNets),
      user.id
    )
    .run();

  if (body.enabled !== undefined) {
    await toggleTradingEngine(c.env.DB, user.id, 'LISTING_SNIPER', nextEnabled, { auditSource: 'sniper_settings' }).catch(() => {});
  }

  return c.json({
    ok: true,
    settings: {
      enabled: nextEnabled,
      targetType: nextTarget,
      budgetUsd: nextBudget,
      minSafetyScore: nextSafety,
      minLiquidityUsd: nextLiq,
      maxPairAgeHours: nextAge,
      maxPairAgeMinutes: nextAgeMinutes,
      advancedFilters: nextAdvFilters,
      maxTaxPct: nextTax,
      tpPct: nextTp,
      slPct: nextSl,
      trailingEnabled: nextTrailEn,
      trailingPct: nextTrailPct,
      maxOpenPositions: nextMaxPos,
      autoExecute: nextAutoExec,
      slippagePct: nextSlip,
      networks: safeNets,
    },
  });
});

tradingRoutes.post('/sniper/scan-now', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    execute?: boolean;
    maxPairAgeMinutes?: number;
    minLiquidityUsd?: number;
    minSafetyScore?: number;
    targetType?: SniperTargetType;
    networks?: string[];
    advancedFilters?: SniperAdvancedFilters;
  }>().catch(() => ({ execute: true } as {
    execute?: boolean;
    maxPairAgeMinutes?: number;
    minLiquidityUsd?: number;
    minSafetyScore?: number;
    targetType?: SniperTargetType;
    networks?: string[];
    advancedFilters?: SniperAdvancedFilters;
  }));
  const shouldExecute = body.execute !== false;

  const cfg = await c.env.DB.prepare(`SELECT * FROM bot_configs WHERE user_id = ?`).bind(user.id).first<UserBotConfigRow>();
  if (!cfg) return c.json({ error: 'Bot config not found' }, 404);

  const settings = parseSniperRow(cfg);

  if (shouldExecute && (cfg.bot_state === 'RUNNING_PAPER' || cfg.bot_state === 'RUNNING_LIVE')) {
    const gate = await checkPreTradeOnboardingGate(c.env.DB, user.id);
    if (!gate.ok) {
      return c.json({ error: gate.error, code: gate.code, boughtCount: 0, scannedCount: 0, candidates: [] }, 403);
    }
    const res = await runNewListingAndMemeSniperForUser(c.env, user.id, cfg, { forceExecute: shouldExecute });
    if (res.boughtCount > 0) {
      invalidateLiveTicksCache(c.env.DB, user.id);
    }
    if (!res.ok && res.reason === 'LIVE_VERIFICATION_REQUIRED') {
      return c.json(
        {
          error: 'برای معاملات واقعی (LIVE)، ابتدا تایید ایمیل/احراز هویت پایه را تکمیل کنید.',
          code: 'LIVE_VERIFICATION_REQUIRED',
          boughtCount: 0,
          scannedCount: 0,
          candidates: [],
        },
        403
      );
    }
    if (!res.ok && res.reason === 'FEE_SETTLEMENT_REQUIRED') {
      return c.json(
        {
          error: 'برای ادامه معاملات واقعی (LIVE)، ابتدا کارمزد ۳٪ معوق را تسویه کنید.',
          code: 'FEE_SETTLEMENT_REQUIRED',
          boughtCount: 0,
          scannedCount: 0,
          candidates: [],
        },
        402
      );
    }
    return c.json(res);
  }

  const scanChains = Array.isArray(body.networks) && body.networks.length
    ? [...new Set(body.networks.map((x) => normalizeDexChainId(String(x))).filter((x) => ALLOWED_SNIPER_CHAINS.has(x)))]
    : settings.networks;
  const scanAgeMin = body.maxPairAgeMinutes ?? settings.maxPairAgeMinutes;
  const scanLiq = body.minLiquidityUsd ?? settings.minLiquidityUsd;
  const scanSafety = body.minSafetyScore ?? settings.minSafetyScore;
  const scanTarget = body.targetType ?? settings.targetType;
  const scanAdv = body.advancedFilters ? { ...settings.advancedFilters, ...body.advancedFilters } : settings.advancedFilters;

  const discovered = await discoverListingAndBoomCandidates({
    allowedChains: scanChains.length ? scanChains : settings.networks,
    minSafetyScore: Math.max(30, scanSafety),
    minLiquidityUsd: scanLiq,
    maxPairAgeHours: Number((scanAgeMin / 60).toFixed(3)),
    maxPairAgeMinutes: scanAgeMin,
    targetType: scanTarget,
    advancedFilters: scanAdv,
  }).catch(() => []);
  const candidates = await registerSignedSniperCandidates(c.env, discovered, user.id, 'SNIPER_MANUAL_SCAN');

  for (const cand of candidates.slice(0, 5)) {
    await c.env.DB.prepare(
      `INSERT INTO new_listing_events (id, symbol, token_address, chain_id, source, safety_score, liquidity_usd, price_usd, change_1h_pct, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        randomId('nle'),
        cand.symbol,
        cand.tokenAddress,
        cand.chainId,
        cand.source,
        cand.safetyScore,
        cand.liquidityUsd,
        cand.priceUsd,
        cand.change1hPct,
        `${cand.name} (${cand.dexId})`
      )
      .run()
      .catch(() => {});
  }

  return c.json({
    ok: true,
    boughtCount: 0,
    scannedCount: candidates.length,
    candidates,
    note:
      shouldExecute
        ? 'ربات خاموش است؛ فقط لیست ارزهای تازه لیست‌شده و میم‌کوین‌های امن نمایش داده شد. برای خرید خودکار، ربات را روشن کنید یا روی خرید مستقیم بزنید.'
        : 'اسکن زنده لیستینگ‌های جدید و میم‌کوین‌های امن با موفقیت انجام شد.',
  });
});

tradingRoutes.post('/sniper/buy-candidate', async (c) => {
  const user = c.get('user');
  const gate = await checkPreTradeOnboardingGate(c.env.DB, user.id);
  if (!gate.ok) {
    return c.json({ error: gate.error, code: gate.code }, 403);
  }

  const body = await c.req
    .json<{ candidateId?: string; candidate?: Partial<SniperCandidate> | null }>()
    .catch(() => ({} as { candidateId?: string; candidate?: Partial<SniperCandidate> | null }));

  const candidateId = typeof body.candidateId === 'string' ? body.candidateId.trim() : '';
  const clientCandidate = body.candidate && typeof body.candidate === 'object' ? body.candidate : null;
  if (!candidateId && (!clientCandidate || !clientCandidate.tokenAddress || !clientCandidate.chainId)) {
    return c.json({ ok: false, error: 'شناسه کاندیدا یا آدرس توکن و شبکه معتبر الزامی است.', code: 'INVALID_CANDIDATE_PAYLOAD' }, 400);
  }

  const cfg = await c.env.DB.prepare(`SELECT * FROM bot_configs WHERE user_id = ?`).bind(user.id).first<UserBotConfigRow>();
  if (!cfg) return c.json({ error: 'Bot config not found' }, 404);

  if (cfg.trading_mode === 'LIVE') {
    const liveVer = await enforceLiveVerificationOrFail(c.env, user.id);
    if (!liveVer.ok) {
      return c.json(
        {
          error: 'برای خرید واقعی (LIVE)، ابتدا تایید ایمیل/احراز هویت پایه را تکمیل کنید.',
          code: liveVer.code || 'LIVE_VERIFICATION_REQUIRED',
        },
        403
      );
    }
    const feeCheck = await checkLiveFeeEnforcement(c.env.DB, user.id);
    if (!feeCheck.allowed) {
      return c.json(
        {
          error: 'برای ادامه معاملات واقعی (LIVE)، ابتدا کارمزد ۳٪ معوق را تسویه کنید.',
          code: 'FEE_SETTLEMENT_REQUIRED',
        },
        402
      );
    }
  }

  const verified = await verifyAndResolveSniperCandidateForExecution({
    env: c.env,
    userId: user.id,
    cfg,
    candidateId: candidateId || undefined,
    clientCandidate,
    strictSafetySourceRequired: true,
    strictPairAddress: true,
  });

  if (!verified.ok || !verified.candidate) {
    return c.json(
      {
        ok: false,
        error: verified.error || 'کاندیدای ارسالی از اعتبارسنجی سرور عبور نکرد.',
        code: verified.code || 'SNIPER_CANDIDATE_REJECTED',
      },
      400
    );
  }

  const res = await executeSniperBuyForCandidate({
    env: c.env,
    userId: user.id,
    cfg,
    pick: verified.candidate,
    bypassDedupe: true,
  });
  if (!res.ok) {
    if (res.reason === 'LIVE_VERIFICATION_REQUIRED') {
      return c.json(
        {
          error: 'برای خرید واقعی (LIVE)، ابتدا تایید ایمیل/احراز هویت پایه را تکمیل کنید.',
          code: 'LIVE_VERIFICATION_REQUIRED',
        },
        403
      );
    }
    if (res.reason === 'FEE_SETTLEMENT_REQUIRED') {
      return c.json(
        {
          error: 'برای خرید واقعی (LIVE)، ابتدا کارمزد ۳٪ معوق را تسویه کنید.',
          code: 'FEE_SETTLEMENT_REQUIRED',
        },
        402
      );
    }
    return c.json({ ok: false, error: res.reason || 'Snipe failed', code: res.reason || 'SNIPE_FAILED' }, 400);
  }
  invalidateLiveTicksCache(c.env.DB, user.id);
  return c.json(res);
});

tradingRoutes.post('/wallet/reset', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ balance?: number; closeOpenPaper?: boolean }>()
    .catch(() => ({} as { balance?: number; closeOpenPaper?: boolean }));
  let targetBal = Number(body.balance);
  if (!Number.isFinite(targetBal) || targetBal <= 0) {
    const curRow = await c.env.DB.prepare(`SELECT COALESCE(custom_paper_balance, 10000) AS bal FROM bot_configs WHERE user_id = ?`)
      .bind(user.id).first<{ bal: number }>().catch(() => null);
    targetBal = Number(curRow?.bal ?? 10000);
  }
  targetBal = Math.max(50, Math.min(10_000_000, Math.round(targetBal * 100) / 100));

  let closedPaperCount = 0;
  let deltaUsd = 0;
  const resetEventType = body.closeOpenPaper ? 'DEMO_RESET' : 'DEMO_BALANCE_SET';
  await runWithUserExecutionLock(user.id, async () => {
    const prevBalRow = await c.env.DB.prepare(
      `SELECT COALESCE(paper_balance, 10000) AS bal FROM bot_configs WHERE user_id = ?`
    ).bind(user.id).first<{ bal: string | number }>().catch(() => null);
    const prevFreeBal = Number(prevBalRow?.bal ?? 10000);

    if (body.closeOpenPaper) {
      const r1 = await c.env.DB.prepare(
        `UPDATE trades
         SET status = 'CLOSED', remaining_quantity = '0', exit_price = entry_price, realized_pnl = '0',
             exit_reason = 'WALLET_RESET', closed_at = datetime('now')
         WHERE user_id = ? AND mode = 'PAPER' AND status = 'OPEN'`
      ).bind(user.id).run();
      const r2 = await c.env.DB.prepare(
        `UPDATE dex_trades
         SET status = 'CLOSED', exit_price_usd = entry_price_usd, realized_pnl_usd = 0, realized_pnl_pct = 0,
             note = COALESCE(note, '') || ' | ریست کیف‌پول دمو', closed_at = datetime('now')
         WHERE user_id = ? AND status = 'OPEN'
           AND (LOWER(COALESCE(tx_hash, '')) LIKE 'paper_%' OR LOWER(COALESCE(tx_hash, '')) LIKE 'sim_%' OR (COALESCE(tx_hash, '') = '' AND (COALESCE(note, '') LIKE '%دمو%' OR LOWER(COALESCE(note, '')) LIKE '%paper%' OR LOWER(COALESCE(note, '')) LIKE '%demo%')))`
      ).bind(user.id).run().catch(() => ({ meta: { changes: 0 } }));
      const r3 = await c.env.DB.prepare(
        `UPDATE copy_positions_v2
         SET status = 'CLOSED', remaining_pct = 0, pnl_usd = 0, pnl_pct = 0,
             ai_guard_note = COALESCE(ai_guard_note, '') || ' | ریست کیف‌پول دمو', closed_at = datetime('now')
         WHERE user_id = ? AND status = 'OPEN'
           AND (UPPER(COALESCE(execution_mode, '')) = 'PAPER_SIMULATOR' OR LOWER(COALESCE(tx_hash, '')) LIKE 'paper_%' OR LOWER(COALESCE(tx_hash, '')) LIKE 'sim_%')`
      ).bind(user.id).run().catch(() => ({ meta: { changes: 0 } }));
      await c.env.DB.prepare(
        `UPDATE copy_follow_rules
         SET used_margin_usd = COALESCE((
           SELECT SUM(margin_usd * (remaining_pct / 100.0))
           FROM copy_positions_v2
           WHERE copy_positions_v2.rule_id = copy_follow_rules.id
             AND copy_positions_v2.status IN ('OPEN', 'PENDING_TRUST_SIGN')
         ), 0),
         updated_at = datetime('now')
         WHERE user_id = ?`
      ).bind(user.id).run().catch(() => {});
      await c.env.DB.prepare(
        `UPDATE pending_orders SET status = 'CANCELLED' WHERE user_id = ? AND mode = 'PAPER' AND status = 'PENDING'`
      ).bind(user.id).run().catch(() => {});
      closedPaperCount =
        Number(r1.meta?.changes || 0) + Number(r2.meta?.changes || 0) + Number(r3.meta?.changes || 0);
    }

    deltaUsd = round2(targetBal - prevFreeBal);
    await c.env.DB.prepare(
      `UPDATE bot_configs SET paper_balance = ?, custom_paper_balance = ?, updated_at = datetime('now') WHERE user_id = ?`
    )
      .bind(targetBal.toFixed(2), targetBal, user.id).run();
    await recordPaperWalletLedger(c.env.DB, {
      userId: user.id,
      eventType: resetEventType,
      amountUsd: deltaUsd,
      balanceAfter: targetBal,
      note: closedPaperCount > 0
        ? `Reset Demo Wallet to $${targetBal.toLocaleString('en-US')} (closed ${closedPaperCount} open demo positions)`
        : `Set Custom Demo Balance to $${targetBal.toLocaleString('en-US')}`,
    });
  });

  invalidateLiveTicksCache(c.env.DB, user.id);
  await logAudit(c.env.DB, user.id, 'SYSTEM', 'INFO', `Simulation balance configured to $${targetBal.toFixed(2)}${closedPaperCount > 0 ? ` (${closedPaperCount} open demo positions settled)` : ''}`);
  return c.json({
    ok: true,
    balance: targetBal,
    balanceAfter: targetBal,
    customPaperBalance: targetBal,
    closedPaperCount,
    deltaUsd,
    eventType: resetEventType,
  });
});

tradingRoutes.on(['PATCH', 'PUT'], '/config', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<Record<string, unknown>>();

  const allowedFields: Record<string, string> = {
    trading_mode: 'trading_mode',
    market_type: 'market_type',
    direction_mode: 'direction_mode',
    hedge_mode: 'hedge_mode',
    trade_execution_mode: 'trade_execution_mode',
    margin_mode: 'margin_mode',
    notifications_enabled: 'notifications_enabled',
    notification_prefs_json: 'notification_prefs_json',
    display_currency: 'display_currency',
    symbol: 'symbol',
    auto_scan_top: 'auto_scan_top',
    scan_scope: 'scan_scope',
    allow_auto_flip: 'allow_auto_flip',
    allow_pyramiding: 'allow_pyramiding',
    watchlist_json: 'watchlist_json',
    strategy_key: 'strategy_key',
    active_custom_strategy_id: 'active_custom_strategy_id',
    entry_timeframe: 'entry_timeframe',
    higher_timeframe: 'higher_timeframe',
    margin_pct: 'margin_pct',
    use_signal_leverage: 'use_signal_leverage',
    max_leverage: 'max_leverage',
    tp1_close_pct: 'tp1_close_pct',
    tp2_close_pct: 'tp2_close_pct',
    tp3_close_pct: 'tp3_close_pct',
    auto_breakeven_on_tp1: 'auto_breakeven_on_tp1',
    move_sl_to_tp1_on_tp2: 'move_sl_to_tp1_on_tp2',
    daily_max_loss_pct: 'daily_max_loss_pct',
    max_open_positions: 'max_open_positions',
    block_weekends: 'block_weekends',
    macro_blackout: 'macro_blackout',
    ai_gate_enabled: 'ai_gate_enabled',
    ai_min_confidence: 'ai_min_confidence',
    signal_channel_handle: 'signal_channel_handle',
    mixer_threshold: 'mixer_threshold',
    mixer_weights_json: 'mixer_weights_json',
    strategy_flow_json: 'strategy_flow_json',
    kbos_params_json: 'kbos_params_json',
    risk_profile_json: 'risk_profile_json',
    trailing_stop_enabled: 'trailing_stop_enabled',
    trailing_stop_pct: 'trailing_stop_pct',
    trail_after_tp1: 'trail_after_tp1',
    active_engines_json: 'active_engines_json',
    custom_paper_balance: 'custom_paper_balance',
    sniper_enabled: 'sniper_enabled',
    sniper_budget_usd: 'sniper_budget_usd',
    sniper_min_safety_score: 'sniper_min_safety_score',
    sniper_networks_json: 'sniper_networks_json',
    sniper_target_type: 'sniper_target_type',
    sniper_min_liquidity_usd: 'sniper_min_liquidity_usd',
    sniper_max_pair_age_hours: 'sniper_max_pair_age_hours',
    sniper_max_pair_age_minutes: 'sniper_max_pair_age_minutes',
    sniper_advanced_filters_json: 'sniper_advanced_filters_json',
    sniper_max_tax_pct: 'sniper_max_tax_pct',
    sniper_tp_pct: 'sniper_tp_pct',
    sniper_sl_pct: 'sniper_sl_pct',
    sniper_trailing_enabled: 'sniper_trailing_enabled',
    sniper_trailing_pct: 'sniper_trailing_pct',
    sniper_max_open_positions: 'sniper_max_open_positions',
    sniper_auto_execute: 'sniper_auto_execute',
    sniper_slippage_pct: 'sniper_slippage_pct',
    bot_budget_mode: 'bot_budget_mode',
    bot_budget_usd: 'bot_budget_usd',
    bot_budget_pct: 'bot_budget_pct',
  };

  const sets: string[] = [];
  const vals: unknown[] = [];
  if (body.trading_mode === 'PAPER' || body.trading_mode === 'LIVE') {
    sets.push(`trading_mode_selected = 1`);
  }
  if (body.trading_mode === 'LIVE') {
    const feeCheck = await checkLiveFeeEnforcement(c.env.DB, user.id);
    if (!feeCheck.allowed) {
      return c.json({
        error: feeCheck.reasonFa || 'برای فعال‌سازی حساب واقعی، ابتدا کارمزد معوق ۳٪ سودهای قبلی را تسویه کنید.',
        code: 'FEE_SETTLEMENT_REQUIRED',
        enforcement: feeCheck,
      }, 402);
    }
    const [uWallet, perpConn, copyVault, liveEx] = await Promise.all([
      c.env.DB.prepare(
        `SELECT trust_wallet_address, trust_wallet_tron, trust_wallet_solana, trust_wallet_ton FROM users WHERE id = ?`
      ).bind(user.id).first<{
        trust_wallet_address: string | null;
        trust_wallet_tron: string | null;
        trust_wallet_solana: string | null;
        trust_wallet_ton: string | null;
      }>(),
      c.env.DB.prepare(`SELECT id FROM perp_dex_connections WHERE user_id = ? AND is_active = 1 LIMIT 1`).bind(user.id).first().catch(() => null),
      c.env.DB.prepare(`SELECT id FROM user_copy_vaults WHERE user_id = ? LIMIT 1`).bind(user.id).first().catch(() => null),
      c.env.DB.prepare(
        `SELECT id FROM exchange_connections WHERE user_id = ? AND provider != 'paper' AND is_active = 1 LIMIT 1`
      ).bind(user.id).first(),
    ]);
    const hasTrustWallet = Boolean(
      uWallet?.trust_wallet_address || uWallet?.trust_wallet_tron || uWallet?.trust_wallet_solana || uWallet?.trust_wallet_ton || perpConn || copyVault || liveEx
    );
    if (!hasTrustWallet) {
      return c.json({
        error: 'ابتدا در بخش «اتصال Trust Wallet» آدرس کیف‌پول تراست‌ولت خود را متصل کنید تا معاملات واقعی فعال شود.',
        code: 'NO_TRUST_WALLET',
      }, 400);
    }
    const liveVer = await enforceLiveVerificationOrFail(c.env, user.id);
    if (!liveVer.ok) {
      return c.json({ error: liveVer.errorFa, code: liveVer.code, verification: liveVer.status }, 403);
    }
  }
  for (const [k, col] of Object.entries(allowedFields)) {
    if (body[k] !== undefined) {
      // Point #9: Only Admin/Owner may customize platform signal broadcast channel handles
      if (k === 'signal_channel_handle' && user.role !== 'owner' && user.role !== 'admin') {
        continue;
      }
      let val = typeof body[k] === 'object' && body[k] !== null ? JSON.stringify(body[k]) : body[k];
      if (k === 'hedge_mode' || k === 'sniper_enabled' || k === 'sniper_trailing_enabled' || k === 'sniper_auto_execute') val = body[k] ? 1 : 0;
      if (k === 'display_currency') {
        val = String(body[k]).toUpperCase() === 'IRT' ? 'IRT' : 'USD';
      }
      if (k === 'market_type') val = String(body[k]).toUpperCase() === 'SPOT' ? 'SPOT' : 'FUTURES';
      if (k === 'direction_mode') {
        const d = String(body[k]).toUpperCase();
        val = d === 'LONG_ONLY' || d === 'SHORT_ONLY' ? d : 'BOTH';
      }
      if (k === 'sniper_budget_usd') {
        val = Math.max(5, Math.min(5000, Number(body[k]) || 25));
      }
      if (k === 'sniper_min_safety_score') {
        val = Math.max(30, Math.min(98, Math.round(Number(body[k]) || 75)));
      }
      if (k === 'sniper_target_type') {
        const t = String(body[k]).toUpperCase();
        val = t === 'CEX_NEW_LISTING' || t === 'DEX_BOOM_MEME' ? t : 'BOTH';
      }
      if (k === 'sniper_min_liquidity_usd') {
        val = Math.max(1000, Math.min(10_000_000, Math.round(Number(body[k]) || 25000)));
      }
      if (k === 'sniper_max_pair_age_hours') {
        val = Math.max(0.05, Math.min(720, Number(body[k]) || 24));
      }
      if (k === 'sniper_max_pair_age_minutes') {
        val = Math.max(1, Math.min(43200, Math.round(Number(body[k]) || 1440)));
      }
      if (k === 'sniper_max_tax_pct') {
        val = Math.max(0, Math.min(25, Number(body[k]) ?? 5));
      }
      if (k === 'sniper_tp_pct') {
        val = Math.max(5, Math.min(500, Number(body[k]) || 35));
      }
      if (k === 'sniper_sl_pct') {
        val = Math.max(3, Math.min(80, Number(body[k]) || 15));
      }
      if (k === 'sniper_trailing_pct') {
        val = Math.max(2, Math.min(50, Number(body[k]) || 8));
      }
      if (k === 'sniper_max_open_positions') {
        const isPriv = user.role === 'owner' || user.role === 'admin';
        val = Math.max(1, Math.min(isPriv ? 999 : 25, Math.round(Number(body[k]) || 5)));
      }
      if (k === 'sniper_networks_json' && Array.isArray(body[k])) {
        const cleaned = [...new Set((body[k] as unknown[]).map((x) => normalizeDexChainId(String(x))).filter((x) => ALLOWED_SNIPER_CHAINS.has(x)))];
        val = JSON.stringify(cleaned.length ? cleaned : ['solana', 'bsc', 'base']);
      }
      if (k === 'sniper_slippage_pct') {
        val = Math.max(0.5, Math.min(25, Number(body[k]) || 3));
      }
      if (k === 'custom_paper_balance') {
        val = Math.max(50, Math.min(10_000_000, Number(body[k]) || 10000));
      }
      if (k === 'bot_budget_mode') {
        const m = String(body[k]).toUpperCase();
        val = m === 'FIXED_USD' || m === 'PERCENT_OF_BALANCE' ? m : 'FULL_BALANCE';
      }
      if (k === 'bot_budget_usd') {
        const num = Number(body[k] ?? 0);
        val = num > 0 ? Math.max(10, Math.min(10_000_000, Math.round(num * 100) / 100)) : 0;
      }
      if (k === 'risk_profile_json') {
        const curRow = await c.env.DB.prepare(`SELECT risk_profile_json FROM bot_configs WHERE user_id = ?`)
          .bind(user.id)
          .first<{ risk_profile_json?: string | null }>()
          .catch(() => null);
        let existingRp: Record<string, unknown> = {};
        try {
          if (curRow?.risk_profile_json) existingRp = JSON.parse(curRow.risk_profile_json) as Record<string, unknown>;
        } catch { /* default */ }
        let incomingRp: Record<string, unknown> = {};
        if (typeof body[k] === 'object' && body[k] !== null && !Array.isArray(body[k])) {
          incomingRp = body[k] as Record<string, unknown>;
        } else if (typeof body[k] === 'string') {
          try {
            const parsed = JSON.parse(body[k] as string);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              incomingRp = parsed as Record<string, unknown>;
            }
          } catch { /* default */ }
        }
        val = JSON.stringify({ ...existingRp, ...incomingRp });
      }
      if (k === 'bot_budget_pct') {
        val = Math.max(5, Math.min(100, Math.round((Number(body[k]) || 100) * 10) / 10));
      }
      sets.push(`${col} = ?`);
      vals.push(val);
    }
  }
  if (body.market_type === 'SPOT') {
    sets.push(`max_leverage = 1`, `hedge_mode = 0`);
    if (body.direction_mode === 'SHORT_ONLY') {
      return c.json({ error: 'اسپات از معاملات Short مارجین پشتیبانی نمی‌کند. جهت اسپات باید LONG_ONLY یا BOTH باشد.' }, 400);
    }
  }

  if (!sets.length) return c.json({ error: 'No fields to update' }, 400);
  sets.push(`updated_at = datetime('now')`);
  vals.push(user.id);

  let engineSwitchResult: Awaited<ReturnType<typeof toggleTradingEngine>> | null = null;
  if (Array.isArray(body.activeEngines)) {
    engineSwitchResult = await setActiveTradingEngines(c.env.DB, user.id, normalizeEngineArray(body.activeEngines), {
      strategyKey: typeof body.strategy_key === 'string' ? body.strategy_key : undefined,
      auditSource: 'config_update_multi',
    });
  } else if (typeof body.strategy_key === 'string' && body.strategy_key.trim()) {
    const sk = body.strategy_key.trim();
    const targetChoice: Exclude<TradingEngineChoice, 'LISTING_SNIPER'> =
      sk === 'ai_autonomous_agent'
        ? 'CENTRAL_AI'
        : sk === 'my_custom_ai'
          ? 'MY_AI'
          : sk === 'copy_trade'
            ? 'COPY_TRADE'
            : 'STRATEGY';
    engineSwitchResult = await toggleTradingEngine(c.env.DB, user.id, targetChoice, true, {
      strategyKey: sk,
      auditSource: 'config_update',
    });
  }

  await c.env.DB.prepare(`UPDATE bot_configs SET ${sets.join(', ')} WHERE user_id = ?`).bind(...vals).run();
  invalidateLiveTicksCache(c.env.DB, user.id);
  const [updated, activeEngine] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?').bind(user.id).first<UserBotConfigRow>(),
    getActiveEngineState(c.env.DB, user.id),
  ]);
  const capitalSummary = await resolveUserCapitalSummary(c.env.DB, user.id, updated ?? null).catch(() => null);
  return c.json({ ok: true, config: updated, activeEngine, capitalSummary, switchedFrom: engineSwitchResult });
});

tradingRoutes.post('/bot/start', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    marginPct?: number;
    strategyKey?: StrategyKey;
    symbol?: string;
    marketType?: MarketType;
    directionMode?: DirectionMode;
    hedgeMode?: boolean;
    autoScanTop?: boolean;
    scanScope?: 'SINGLE' | 'TOP_COINS' | 'ALL_MARKET';
    maxOpenPositions?: number;
    allowAutoFlip?: boolean;
    riskPreset?: string;
    maxLeverage?: number;
    dailyMaxLossPct?: number;
    trailingStopEnabled?: boolean;
    trailingStopPct?: number;
    allocatedAmount?: number;
    customStrategyId?: string;
    tradeExecutionMode?: 'AUTO' | 'MANUAL_CONFIRM';
    tradingMode?: 'PAPER' | 'LIVE';
    acceptRiskTerms?: boolean;
    activeEngines?: string[];
  }>().catch(() => ({} as Record<string, unknown>));

  if (body.tradingMode === 'PAPER' || body.tradingMode === 'LIVE') {
    await c.env.DB.prepare(
      `UPDATE bot_configs SET trading_mode = ?, trading_mode_selected = 1, updated_at = datetime('now') WHERE user_id = ?`
    )
      .bind(body.tradingMode, user.id)
      .run()
      .catch(() => {});
  }
  if (body.acceptRiskTerms === true) {
    await c.env.DB.prepare(`UPDATE users SET risk_terms_accepted_at = COALESCE(risk_terms_accepted_at, ?) WHERE id = ?`)
      .bind(new Date().toISOString(), user.id)
      .run()
      .catch(() => {});
  }

  const onboardingGate = await checkPreTradeOnboardingGate(c.env.DB, user.id);
  if (!onboardingGate.ok) {
    return c.json(
      {
        error: onboardingGate.error,
        code: onboardingGate.code,
        hasSelectedMode: onboardingGate.hasSelectedMode,
        hasAcceptedRisk: onboardingGate.hasAcceptedRisk,
      },
      403
    );
  }

  const [cfg, ensemble, entitlement, twUser] = await Promise.all([
    c.env.DB.prepare('SELECT trading_mode, trade_execution_mode, market_type, strategy_key, active_engines_json, risk_profile_json FROM bot_configs WHERE user_id = ?')
      .bind(user.id).first<{ trading_mode: string; trade_execution_mode?: string; market_type?: MarketType; strategy_key: string; active_engines_json?: string | null; risk_profile_json?: string }>(),
    resolveAIEnsemble(c.env, user.id),
    resolveUserEntitlement(c.env.DB, user),
    c.env.DB.prepare(
      `SELECT trust_wallet_address, trust_wallet_tron, trust_wallet_solana, trust_wallet_ton FROM users WHERE id = ?`
    ).bind(user.id).first<{
      trust_wallet_address: string | null;
      trust_wallet_tron: string | null;
      trust_wallet_solana: string | null;
      trust_wallet_ton: string | null;
    }>(),
  ]);

  let nonCentralEngines: string[] = [];
  try {
    const parsed = cfg?.active_engines_json ? JSON.parse(cfg.active_engines_json) : [];
    if (Array.isArray(parsed)) {
      nonCentralEngines = parsed.filter((e) => typeof e === 'string' && e !== 'CENTRAL_AI');
    }
  } catch { /* ignore */ }

  const targetStrategy = typeof body.strategyKey === 'string' ? body.strategyKey : (cfg?.strategy_key || 'dollarino_v01');
  void entitlement;
  const allowPaperFallback = (cfg?.trading_mode ?? 'PAPER') === 'PAPER' && !ensemble.capExceeded;

  const { provider: activeExProvider } = await resolveUserExchangeAdapter(
    c.env,
    user.id,
    cfg?.trading_mode === 'PAPER' ? 'paper' : undefined
  );
  const hasTrustConnected = Boolean(
    twUser?.trust_wallet_address || twUser?.trust_wallet_tron || twUser?.trust_wallet_solana || twUser?.trust_wallet_ton
  );

  if (cfg?.trading_mode === 'LIVE') {
    const feeCheck = await checkLiveFeeEnforcement(c.env.DB, user.id);
    if (!feeCheck.allowed) {
      return c.json({
        error: feeCheck.reasonFa || 'حساب ترید واقعی تا زمان تسویه کارمزد معوق ۳٪ قفل است.',
        code: 'FEE_SETTLEMENT_REQUIRED',
        enforcement: feeCheck,
      }, 402);
    }
    if (!hasTrustConnected && activeExProvider === 'paper') {
      return c.json({
        error: 'برای شروع ربات روی حساب واقعی، ابتدا کیف‌پول Trust Wallet خود را متصل کنید (یا به حالت کیف‌پول دمو سوییچ کنید).',
        code: 'NO_TRUST_WALLET',
      }, 400);
    }
    if (hasTrustConnected) {
      const readiness = await getTrustWalletLiveTotalUsd(c.env.DB, user.id);
      if (!readiness.meetsMinimum) {
        return c.json({
          error: `برای اجرای ربات روی کیف‌پول واقعی، حداقل ${readiness.minRequiredUsd} دلار موجودی در Trust Wallet نیاز است (موجودی فعلی: $${readiness.totalUsd.toFixed(2)}). می‌توانید همین الان با کیف‌پول دمو قابل تنظیم رایگان ($50 تا $10M) شروع کنید.`,
          code: 'MIN_BALANCE_10_USD',
          currentUsd: readiness.totalUsd,
          minRequiredUsd: readiness.minRequiredUsd,
        }, 400);
      }
    }
    const liveVer = await enforceLiveVerificationOrFail(c.env, user.id);
    if (!liveVer.ok) {
      return c.json(
        {
          error: liveVer.errorFa,
          code: liveVer.code,
          verification: liveVer.status,
        },
        403
      );
    }
  }

  if (targetStrategy === 'ai_autonomous_agent' && ensemble.engines.length === 0 && nonCentralEngines.length === 0 && !allowPaperFallback) {
    return c.json({
      error: ensemble.capExceeded
        ? 'سقف درخواست روزانه موتور «هوش مصنوعی دلارینو» پر شده است. لطفاً در پنل مدیریت سقف روزانه موتور را افزایش دهید.'
        : 'موتور «هوش مصنوعی دلارینو» هنوز توسط مدیریت فعال نشده است. تا فعال‌سازی می‌توانید از «هوش مصنوعی من» یا استراتژی‌های کوانت استفاده کنید.',
      code: ensemble.capExceeded ? 'AI_DAILY_CAP_REACHED' : 'NO_ACTIVE_AI_KEY',
    }, 400);
  }

  const nextState = cfg?.trading_mode === 'LIVE' && (hasTrustConnected || activeExProvider !== 'paper') ? 'RUNNING_LIVE' : 'RUNNING_PAPER';
  const resolvedExecMode =
    body.tradeExecutionMode === 'MANUAL_CONFIRM'
      ? 'MANUAL_CONFIRM'
      : body.tradeExecutionMode === 'AUTO'
        ? 'AUTO'
        : cfg?.trade_execution_mode === 'MANUAL_CONFIRM'
          ? 'MANUAL_CONFIRM'
          : 'AUTO';

  const sets = [
    `bot_state = ?`,
    `trade_execution_mode = ?`,
    `started_at = datetime('now')`,
    `updated_at = datetime('now')`,
  ];
  const vals: unknown[] = [nextState, resolvedExecMode];

  if (typeof body.marginPct === 'number') {
    sets.push(`margin_pct = ?`);
    vals.push(body.marginPct);
  }
  if (Array.isArray(body.activeEngines)) {
    const validSet = new Set(['CENTRAL_AI', 'MY_AI', 'STRATEGY', 'COPY_TRADE', 'LISTING_SNIPER']);
    const cleaned = Array.from(new Set(body.activeEngines.filter((e) => typeof e === 'string' && validSet.has(e))));
    if (cleaned.length === 0) {
      return c.json(
        {
          error: 'لطفاً حداقل یکی از موتورهای معاملاتی (هوش مصنوعی، استراتژی، کپی‌ترید یا اسنایپر) را فعال کنید.',
          code: 'NO_ACTIVE_ENGINE',
        },
        400
      );
    }
    sets.push(`active_engines_json = ?`, `ai_gate_enabled = ?`, `sniper_enabled = ?`);
    vals.push(
      JSON.stringify(cleaned),
      cleaned.includes('CENTRAL_AI') || cleaned.includes('MY_AI') ? 1 : 0,
      cleaned.includes('LISTING_SNIPER') ? 1 : 0
    );
  }
  if (typeof body.strategyKey === 'string') {
    sets.push(`strategy_key = ?`);
    vals.push(body.strategyKey);
  }
  if (typeof body.customStrategyId === 'string') {
    sets.push(`active_custom_strategy_id = ?`);
    vals.push(body.customStrategyId || null);
  }
  if (typeof body.symbol === 'string' && body.symbol.trim()) {
    sets.push(`symbol = ?`);
    vals.push(normalizeCanonicalSymbol(body.symbol));
  }
  const resolvedMarketType: MarketType = body.marketType === 'SPOT' ? 'SPOT' : body.marketType === 'FUTURES' ? 'FUTURES' : (cfg?.market_type ?? 'FUTURES');
  if (body.marketType === 'SPOT' || body.marketType === 'FUTURES') {
    sets.push(`market_type = ?`);
    vals.push(resolvedMarketType);
  }
  if (body.directionMode === 'BOTH' || body.directionMode === 'LONG_ONLY' || body.directionMode === 'SHORT_ONLY') {
    if (resolvedMarketType === 'SPOT' && body.directionMode === 'SHORT_ONLY') {
      return c.json({ error: 'اسپات تنها از خرید (Long) پشتیبانی می‌کند.' }, 400);
    }
    sets.push(`direction_mode = ?`);
    vals.push(body.directionMode);
  }
  if (typeof body.hedgeMode === 'boolean') {
    sets.push(`hedge_mode = ?`);
    vals.push(resolvedMarketType === 'SPOT' ? 0 : body.hedgeMode ? 1 : 0);
  }
  if (resolvedMarketType === 'SPOT') {
    sets.push(`max_leverage = 1`, `hedge_mode = 0`);
  }
  if (typeof body.autoScanTop === 'boolean') {
    sets.push(`auto_scan_top = ?`);
    vals.push(body.autoScanTop ? 1 : 0);
  }
  if (body.scanScope === 'SINGLE' || body.scanScope === 'TOP_COINS' || body.scanScope === 'ALL_MARKET') {
    sets.push(`scan_scope = ?`, `auto_scan_top = ?`);
    vals.push(body.scanScope, body.scanScope === 'SINGLE' ? 0 : 1);
  }
  const isPrivilegedCfg = user.role === 'owner' || user.role === 'admin';
  if (typeof body.maxOpenPositions === 'number') {
    sets.push(`max_open_positions = ?`);
    vals.push(Math.max(1, Math.min(isPrivilegedCfg ? 999 : 20, Math.round(body.maxOpenPositions))));
  }
  if (typeof body.allowAutoFlip === 'boolean') {
    sets.push(`allow_auto_flip = ?`);
    vals.push(body.allowAutoFlip ? 1 : 0);
  }
  if (typeof body.maxLeverage === 'number' && resolvedMarketType !== 'SPOT') {
    sets.push(`max_leverage = ?`);
    vals.push(Math.max(1, Math.min(isPrivilegedCfg ? 125 : 50, Math.round(body.maxLeverage))));
  }
  if (typeof body.dailyMaxLossPct === 'number') {
    sets.push(`daily_max_loss_pct = ?`);
    vals.push(body.dailyMaxLossPct);
  }
  if (typeof body.trailingStopEnabled === 'boolean') {
    sets.push(`trailing_stop_enabled = ?`);
    vals.push(body.trailingStopEnabled ? 1 : 0);
  }
  if (typeof body.trailingStopPct === 'number') {
    sets.push(`trailing_stop_pct = ?`);
    vals.push(body.trailingStopPct);
  }
  if (body.riskPreset || body.allocatedAmount) {
    let rp: Record<string, unknown> = {};
    try { rp = cfg?.risk_profile_json ? JSON.parse(cfg.risk_profile_json) : {}; } catch { rp = {}; }
    if (body.riskPreset) rp.preset = body.riskPreset;
    if (body.allocatedAmount) rp.allocatedAmount = body.allocatedAmount;
    sets.push(`risk_profile_json = ?`);
    vals.push(JSON.stringify(rp));
  }

  vals.push(user.id);
  if ((body as { acceptRiskTerms?: boolean }).acceptRiskTerms === true) {
    await c.env.DB.prepare(`UPDATE users SET risk_terms_accepted_at = COALESCE(risk_terms_accepted_at, ?) WHERE id = ?`)
      .bind(new Date().toISOString(), user.id)
      .run()
      .catch(() => {});
  }

  const explicitEngines = normalizeEngineArray((body as { activeEngines?: unknown }).activeEngines);
  let resolvedEngines: TradingEngineChoice[];
  if (explicitEngines.length > 0) {
    const st = await setActiveTradingEngines(c.env.DB, user.id, explicitEngines, {
      strategyKey: targetStrategy,
      customStrategyId: typeof body.customStrategyId === 'string' ? (body.customStrategyId || null) : undefined,
      auditSource: 'bot_start_multi',
    });
    resolvedEngines = st.activeEngines;
  } else if (typeof body.strategyKey === 'string' && body.strategyKey.trim()) {
    const startChoice: Exclude<TradingEngineChoice, 'LISTING_SNIPER'> =
      targetStrategy === 'ai_autonomous_agent'
        ? 'CENTRAL_AI'
        : targetStrategy === 'my_custom_ai'
          ? 'MY_AI'
          : targetStrategy === 'copy_trade'
            ? 'COPY_TRADE'
            : 'STRATEGY';
    const st = await toggleTradingEngine(c.env.DB, user.id, startChoice, true, {
      strategyKey: targetStrategy,
      customStrategyId: typeof body.customStrategyId === 'string' ? (body.customStrategyId || null) : undefined,
      auditSource: 'bot_start',
    });
    resolvedEngines = st.activeEngines;
  } else {
    const st = await getActiveEngineState(c.env.DB, user.id);
    if (st.activeEngines.length > 0) {
      resolvedEngines = st.activeEngines;
    } else if (!body.strategyKey && !body.scanScope) {
      return c.json(
        {
          error: 'لطفاً حداقل یکی از موتورهای معاملاتی (هوش مصنوعی، استراتژی، کپی‌ترید یا اسنایپر) را فعال کنید.',
          code: 'NO_ACTIVE_ENGINE',
        },
        400
      );
    } else {
      const defaultEngine: Exclude<TradingEngineChoice, 'LISTING_SNIPER'> =
        targetStrategy === 'ai_autonomous_agent'
          ? 'CENTRAL_AI'
          : targetStrategy === 'my_custom_ai'
            ? 'MY_AI'
            : targetStrategy === 'copy_trade'
              ? 'COPY_TRADE'
              : 'STRATEGY';
      const activated = await setActiveTradingEngines(c.env.DB, user.id, [defaultEngine], {
        strategyKey: targetStrategy,
        customStrategyId: typeof body.customStrategyId === 'string' ? (body.customStrategyId || null) : undefined,
        auditSource: 'bot_start_auto_default',
      });
      resolvedEngines = activated.activeEngines;
    }
  }

  await c.env.DB.prepare(`UPDATE bot_configs SET ${sets.join(', ')} WHERE user_id = ?`).bind(...vals).run();
  invalidateLiveTicksCache(c.env.DB, user.id);

  if (resolvedEngines.includes('COPY_TRADE')) {
    await c.env.DB.prepare(`UPDATE copy_subscriptions SET auto_mirror = 1, updated_at = datetime('now') WHERE user_id = ? AND is_active = 1`)
      .bind(user.id)
      .run()
      .catch(() => {});
  }

  await logAudit(
    c.env.DB,
    user.id,
    'SYSTEM',
    'INFO',
    `ربات اتوترید روشن شد · موتورهای فعال: [${resolvedEngines.join(', ')}]`
  );
  await publishSystemLogEvent(c.env, {
    category: 'BOT_ACTIVITY',
    level: 'INFO',
    source: 'TradingBot',
    title: `روشن شدن ربات تریدر (${nextState})`,
    userId: user.id,
    details: `کاربر ${user.username} | حالت اجرا: ${resolvedExecMode} | صرافی: ${activeExProvider} | موتورها: [${resolvedEngines.join(', ')}]`,
  }).catch(() => {});

  DASHBOARD_TICK_COOLDOWN.set(user.id, Date.now());
  const id = c.env.TRADING_BOT_DO.idFromName('global-coordinator');
  const stub = c.env.TRADING_BOT_DO.get(id);
  const runTick = Promise.all([
    stub.fetch('https://do/start').catch(() => {}),
    stub.fetch(`https://do/tick?userId=${encodeURIComponent(user.id)}`).catch(() => {}),
  ]);
  try {
    c.executionCtx.waitUntil(runTick);
  } catch {
    void runTick;
  }
  await Promise.race([runTick, new Promise((resolve) => setTimeout(resolve, 4500))]);

  const requiresAgentApproval =
    cfg?.trading_mode === 'LIVE' && resolvedExecMode === 'AUTO' && activeExProvider === 'paper';

  return c.json({
    ok: true,
    bot_state: nextState,
    strategy_key: targetStrategy,
    activeEngines: resolvedEngines,
    activeExchangeProvider: activeExProvider,
    requiresAgentApproval,
    executionNote: requiresAgentApproval
      ? 'ربات در حالت LIVE فعال شد. برای اجرای خودکار ۲۴/۷ فیوچرز بدون مجوز برداشت، در تب Trust Wallet / DEX دکمه «فعال‌سازی خودکار Hyperliquid با ۱ کلیک» را تایید کنید.'
      : undefined,
  });
});

tradingRoutes.get('/config/recommended-preview', async (c) => {
  const user = c.get('user');
  const presetRaw = String(c.req.query('preset') || 'balanced').toLowerCase();
  const preset: CapitalPresetId =
    presetRaw === 'conservative' || presetRaw === 'aggressive' ? presetRaw : 'balanced';

  const cfg = await c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?')
    .bind(user.id)
    .first<UserBotConfigRow>();

  const queryWalletUsd = Number(c.req.query('walletUsd') || 0);
  let walletBalanceUsd = Number.isFinite(queryWalletUsd) && queryWalletUsd > 0 ? queryWalletUsd : 0;
  if (walletBalanceUsd <= 0) {
    if (cfg?.trading_mode === 'LIVE') {
      const activeRow = await c.env.DB.prepare(
        `SELECT provider FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
      ).bind(user.id).first<{ provider: ExchangeProviderId }>().catch(() => null);
      const { balance } = await resolveModeAwareWalletAndBalance(c.env, user.id, cfg, activeRow?.provider);
      walletBalanceUsd = Math.max(0, Number(balance.total || 0));
    } else {
      const capPre = await resolveUserCapitalSummary(c.env.DB, user.id, cfg ?? null).catch(() => null);
      walletBalanceUsd = capPre?.walletTotalUsd ?? (Number(cfg?.paper_balance ?? 10000) || 10000);
    }
  }

  const capRes = resolveEffectiveBotCapital({
    walletBalanceUsd,
    budgetMode: c.req.query('budgetMode') || cfg?.bot_budget_mode || 'FULL_BALANCE',
    budgetUsd: c.req.query('budgetUsd') !== undefined ? Number(c.req.query('budgetUsd')) : cfg?.bot_budget_usd,
    budgetPct: c.req.query('budgetPct') !== undefined ? Number(c.req.query('budgetPct')) : cfg?.bot_budget_pct,
  });

  const recommended = computeDynamicRecommendedSettings(capRes.effectiveCapitalUsd, preset);
  return c.json({ ok: true, capital: capRes, recommended });
});

tradingRoutes.post('/config/reset-defaults', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ preset?: CapitalPresetId; budgetMode?: string; budgetUsd?: number; budgetPct?: number }>()
    .catch(() => ({} as { preset?: CapitalPresetId; budgetMode?: string; budgetUsd?: number; budgetPct?: number }));
  const preset: CapitalPresetId =
    body.preset === 'conservative' || body.preset === 'aggressive' ? body.preset : 'balanced';

  await ensureUserDefaults(c.env.DB, user.id).catch(() => {});

  const cfg = await c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?')
    .bind(user.id)
    .first<UserBotConfigRow>();

  let liveBalance: { free?: string; total?: string } | null = null;
  if (cfg?.trading_mode === 'LIVE') {
    const activeRow = await c.env.DB.prepare(
      `SELECT provider FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
    ).bind(user.id).first<{ provider: ExchangeProviderId }>().catch(() => null);
    const { balance } = await resolveModeAwareWalletAndBalance(c.env, user.id, cfg, activeRow?.provider);
    liveBalance = balance;
  }

  const effectiveCfg = cfg
    ? {
        ...cfg,
        bot_budget_mode: (body.budgetMode as UserBotConfigRow['bot_budget_mode']) || cfg.bot_budget_mode,
        bot_budget_usd: body.budgetUsd !== undefined ? Number(body.budgetUsd) : cfg.bot_budget_usd,
        bot_budget_pct: body.budgetPct !== undefined ? Number(body.budgetPct) : cfg.bot_budget_pct,
      }
    : null;

  const capitalSummary = await resolveUserCapitalSummary(c.env.DB, user.id, effectiveCfg, liveBalance);
  const rec = computeDynamicRecommendedSettings(capitalSummary.effectiveCapitalUsd, preset);

  const dynamicRiskProfile = JSON.stringify({
    preset: rec.preset,
    marketBias: 'neutral',
    preferredSession: 'automatic',
    entryStyle: rec.preset,
    maxSpread: 0.5,
    cooldownMinutes: rec.effectiveCapitalUsd <= 150 ? 15 : 10,
    trailingStop: true,
    trailingDistance: rec.trailingStopPct,
    allocatedAmount: rec.perTradeUsd,
  });

  await c.env.DB.prepare(
    `UPDATE bot_configs SET
       strategy_key = 'dollarino_v01',
       symbol = 'BTCUSDT',
       entry_timeframe = '15m',
       higher_timeframe = '1h',
       margin_pct = ?,
       max_leverage = ?,
       daily_max_loss_pct = ?,
       market_type = 'FUTURES',
       direction_mode = 'BOTH',
       hedge_mode = 0,
       scan_scope = 'TOP_COINS',
       auto_scan_top = 1,
       max_open_positions = ?,
       tp1_close_pct = ?,
       tp2_close_pct = ?,
       tp3_close_pct = ?,
       auto_breakeven_on_tp1 = 1,
       move_sl_to_tp1_on_tp2 = 1,
       trailing_stop_enabled = 1,
       trailing_stop_pct = ?,
       trail_after_tp1 = 1,
       kbos_params_json = ?,
       risk_profile_json = ?,
       updated_at = datetime('now')
     WHERE user_id = ?`
  )
    .bind(
      rec.marginPct,
      rec.maxLeverage,
      rec.dailyMaxLossPct,
      rec.maxOpenPositions,
      rec.tp1ClosePct,
      rec.tp2ClosePct,
      rec.tp3ClosePct,
      rec.trailingStopPct,
      JSON.stringify(DEFAULT_KBOS_PARAMS),
      dynamicRiskProfile,
      user.id
    )
    .run();

  invalidateLiveTicksCache(c.env.DB, user.id);
  await logAudit(c.env.DB, user.id, 'BOT', 'INFO', `تنظیمات پیش‌فرض مدیریت سرمایه اعمال شد: ${rec.summaryFa}`);
  const updated = await c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?').bind(user.id).first<UserBotConfigRow>();
  const nextCapitalSummary = await resolveUserCapitalSummary(c.env.DB, user.id, updated ?? null, liveBalance).catch(() => capitalSummary);
  return c.json({
    ok: true,
    config: updated,
    recommended: rec,
    capitalSummary: nextCapitalSummary,
    message: `تنظیمات خودکار مدیریت سرمایه برای $${Math.round(rec.effectiveCapitalUsd).toLocaleString('en-US')} اعمال شد: ${rec.summaryFa} ✅`,
  });
});

tradingRoutes.post('/bot/stop', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ settleOpen?: boolean }>().catch(() => ({ settleOpen: false }));
  const cfg = await c.env.DB.prepare('SELECT started_at, paper_balance, trading_mode, market_type FROM bot_configs WHERE user_id = ?')
    .bind(user.id).first<{ started_at: string | null; paper_balance: string; trading_mode: string; market_type?: MarketType }>();

  let closedOnStop = 0;
  let stopPnl = 0;
  if (body.settleOpen) {
    const activeRow = await c.env.DB.prepare(
      `SELECT provider FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(user.id)
      .first<{ provider: ExchangeProviderId }>()
      .catch(() => null);
    const { effectiveMode, adapter, balance } = await resolveModeAwareWalletAndBalance(
      c.env,
      user.id,
      (cfg as UserBotConfigRow | null) ?? null,
      activeRow?.provider
    );
    const snap = await buildLivePositionsSnapshot(
      c.env,
      user.id,
      effectiveMode,
      (cfg as UserBotConfigRow | null) ?? null,
      adapter,
      Number(balance.total ?? 0),
      { lite: true, includeClosed: false }
    );

    await runWithUserExecutionLock(user.id, async () => {
      const openTrades = await c.env.DB.prepare(
        `SELECT id, mode, market_type, symbol, direction, entry_price, initial_quantity, remaining_quantity, margin_used, realized_pnl, fees_paid, leverage, signal_id, strategy_key, current_stop_loss, tp1, tp1_hit, tp2_hit, tp3_hit, risk_free_active, opened_at FROM trades WHERE user_id = ? AND status = 'OPEN'`
      ).bind(user.id).all<{
        id: string;
        mode: string;
        market_type?: MarketType;
        symbol: string;
        direction: Direction;
        entry_price: string;
        initial_quantity: string;
        remaining_quantity: string;
        margin_used: string;
        realized_pnl: string;
        fees_paid?: string;
        leverage?: number;
        signal_id?: string | null;
        strategy_key?: string | null;
        current_stop_loss?: string;
        tp1?: string;
        tp1_hit?: number;
        tp2_hit?: number;
        tp3_hit?: number;
        risk_free_active?: number;
        opened_at?: string;
      }>();

      for (const t of openTrades.results) {
        const { adapter: closeAdapter } = await resolveUserExchangeAdapter(c.env, user.id, t.mode === 'PAPER' ? 'paper' : undefined);
        const cls = await closeAdapter.closePositionPartialOrFull(t.symbol, t.direction, t.remaining_quantity, `stop_settle_${Date.now()}`, t.market_type ?? 'FUTURES');
        const exitPx = Number(cls.filledPrice);
        const entryPx = Number(t.entry_price);
        const qty = Number(t.remaining_quantity);
        const fee = Number(cls.fee || 0);
        const pnl = t.direction === 'LONG' ? (exitPx - entryPx) * qty : (entryPx - exitPx) * qty;
        const totalRealized = Number(t.realized_pnl) + pnl - fee;
        const newFees = Number(t.fees_paid || 0) + fee;

        const closeUpd = await c.env.DB.prepare(
          `UPDATE trades SET status = 'CLOSED', remaining_quantity = '0', exit_price = ?, realized_pnl = ?, fees_paid = ?, exit_reason = 'BOT_STOP_SETTLE', closed_at = datetime('now') WHERE id = ? AND status = 'OPEN'`
        ).bind(cls.filledPrice, totalRealized.toFixed(4), newFees.toFixed(4), t.id).run();
        if (!closeUpd.meta?.changes || closeUpd.meta.changes < 1) continue;

        stopPnl += pnl - fee;
        if (t.mode === 'PAPER') {
          const remMargin = Number(t.margin_used) * (qty / Math.max(1e-9, Number(t.initial_quantity)));
          await atomicCreditPaperBalance(c.env.DB, user.id, remMargin + pnl - fee);
        }
        await recordProfitShareServerFee(c.env.DB, {
          userId: user.id,
          tradeId: t.id,
          source: 'PERP_LIVE',
          symbol: t.symbol,
          mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
          realizedPnlUsd: totalRealized,
          tradeAmountUsd: Number(t.initial_quantity || qty) * entryPx,
        }).catch(() => {});
        if (t.signal_id) {
          const roePct = (totalRealized / Math.max(0.01, Number(t.margin_used || 1))) * 100;
          await publishSignalClosedCard(c.env, {
            tradeId: t.id,
            userId: user.id,
            signalId: t.signal_id,
            symbol: t.symbol,
            direction: t.direction,
            leverage: Number(t.leverage || 10),
            mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
            strategyKey: t.strategy_key,
            entryPrice: t.entry_price,
            exitPrice: cls.filledPrice,
            stopLoss: t.current_stop_loss || '0',
            tp1: t.tp1 || '0',
            tp1Hit: Boolean(t.tp1_hit),
            tp2Hit: Boolean(t.tp2_hit),
            tp3Hit: Boolean(t.tp3_hit),
            trailingActive: Boolean(t.risk_free_active),
            pnlUsd: totalRealized,
            pnlPct: roePct,
            reason: 'BOT_STOP_SETTLE',
            openedAt: t.opened_at,
          }).catch(() => {});
        }
        closedOnStop++;
      }

      // Settle open DEX / Sniper positions
      for (const d of snap.dexTrades) {
        if (d.status !== 'OPEN') continue;
        const exitPx = Number(d.live_price_usd || d.entry_price_usd);
        const pnlPct = d.entry_price_usd > 0 ? ((exitPx - d.entry_price_usd) / d.entry_price_usd) * 100 : 0;
        const pnlUsd = (Number(d.amount_usd || 0) * pnlPct) / 100;
        const dexUpd = await c.env.DB.prepare(
          `UPDATE dex_trades SET status = 'CLOSED', exit_price_usd = ?, realized_pnl_usd = ?, realized_pnl_pct = ?, closed_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'OPEN'`
        ).bind(exitPx, Number(pnlUsd.toFixed(2)), Number(pnlPct.toFixed(2)), d.id, user.id).run();
        if (!dexUpd.meta?.changes || dexUpd.meta.changes < 1) continue;
        stopPnl += pnlUsd;
        if (isPaperDexTradeRow(d)) {
          const creditUsd = Math.max(0, Number(d.amount_usd || 0) + pnlUsd);
          const nextBal = await atomicCreditPaperBalance(c.env.DB, user.id, creditUsd);
          await recordPaperWalletLedger(c.env.DB, {
            userId: user.id,
            eventType: 'DEX_CLOSE',
            amountUsd: Number(pnlUsd.toFixed(2)),
            balanceAfter: nextBal,
            note: `توقف ربات و تسویه ${d.token_symbol}`,
          });
        } else {
          await recordProfitShareServerFee(c.env.DB, {
            userId: user.id,
            tradeId: d.id,
            source: isSniperDexTradeRow(d) ? 'SNIPER_LIVE' : 'DEX_LIVE',
            symbol: d.token_symbol,
            mode: 'LIVE',
            realizedPnlUsd: Number(pnlUsd.toFixed(2)),
            tradeAmountUsd: Number(d.amount_usd || 0),
          }).catch(() => {});
        }
        closedOnStop++;
      }

      // Settle open Smart Copy V2 positions
      for (const cp of snap.smartCopyPositions) {
        if (cp.status !== 'OPEN') continue;
        const exitPx = Number(cp.live_price_usd || cp.current_price_usd || cp.entry_price_usd);
        stopPnl += Number(cp.unrealized_pnl_usd || 0);
        await closeCopyPositionV2(c.env, cp, exitPx, 'BOT_STOP_SETTLE');
        closedOnStop++;
      }

      // Settle open Perp DEX orders
      for (const po of snap.perpOrders) {
        if (po.status === 'CLOSED' || po.status === 'CANCELLED') continue;
        const exitPx = Number(po.live_price_usd || po.entry_price || 0);
        const uPnl = Number(po.unrealized_pnl_usd || 0);
        const perpUpd = await c.env.DB.prepare(
          `UPDATE perp_dex_orders SET status = 'CLOSED', exit_price = ?, pnl_usd = ?, closed_at = datetime('now'), note = COALESCE(note, '') || ' [BOT_STOP_SETTLE]' WHERE id = ? AND user_id = ? AND status NOT IN ('CLOSED', 'CANCELLED')`
        ).bind(exitPx, Number(uPnl.toFixed(2)), po.id, user.id).run();
        if (!perpUpd.meta?.changes || perpUpd.meta.changes < 1) continue;
        stopPnl += uPnl;
        if (po.mode === 'LIVE' && uPnl > 0) {
          await recordProfitShareServerFee(c.env.DB, {
            userId: user.id,
            tradeId: po.id,
            source: 'PERP_LIVE',
            symbol: po.symbol,
            mode: 'LIVE',
            realizedPnlUsd: Number(uPnl.toFixed(2)),
            tradeAmountUsd: Number(po.margin_usd || 0) * Math.max(1, Number(po.leverage || 1)),
          }).catch(() => {});
        }
        closedOnStop++;
      }
    });
  }

  const sessionStats = cfg?.started_at
    ? await c.env.DB.prepare(
        `SELECT COUNT(*) as cnt, COALESCE(SUM(CAST(realized_pnl AS REAL)), 0) as pnl FROM trades WHERE user_id = ? AND status = 'CLOSED' AND closed_at >= ?`
      ).bind(user.id, cfg.started_at).first<{ cnt: number; pnl: number }>()
    : { cnt: closedOnStop, pnl: stopPnl };

  const afterCfg = await c.env.DB.prepare('SELECT paper_balance FROM bot_configs WHERE user_id = ?')
    .bind(user.id).first<{ paper_balance: string }>();

  await c.env.DB.prepare(`UPDATE bot_configs SET bot_state = 'STOPPED', updated_at = datetime('now') WHERE user_id = ?`)
    .bind(user.id).run();
  invalidateLiveTicksCache(c.env.DB, user.id);

  const startedIso = cfg?.started_at ? (cfg.started_at.includes('T') ? cfg.started_at : cfg.started_at.replace(' ', 'T')) + 'Z' : '';
  const durationSec = startedIso ? Math.max(0, Math.floor((Date.now() - Date.parse(startedIso)) / 1000)) : 0;

  if (closedOnStop > 0 || (sessionStats?.pnl ?? 0) !== 0) {
    await c.env.DB.prepare(
      `INSERT INTO wallet_ledger (id, user_id, mode, event_type, amount_usd, balance_after, note)
       VALUES (?, ?, ?, 'STOP_SETTLE', ?, ?, ?)`
    ).bind(
      randomId('wl'),
      user.id,
      cfg?.trading_mode ?? 'PAPER',
      sessionStats?.pnl ?? stopPnl,
      Number(afterCfg?.paper_balance ?? 0),
      `Session stop settlement (${closedOnStop} settled)`
    ).run().catch(() => {});
  }

  await logAudit(c.env.DB, user.id, 'SYSTEM', 'INFO', 'Bot stopped by user');
  await publishSystemLogEvent(c.env, {
    category: 'BOT_ACTIVITY',
    level: 'INFO',
    source: 'TradingBot',
    title: 'توقف ربات تریدر توسط کاربر',
    userId: user.id,
    details: `کاربر ${user.username} | پوزیشن‌های بسته‌شده: ${closedOnStop} | سود/زیان: $${(sessionStats?.pnl ?? stopPnl).toFixed(2)}`,
  }).catch(() => {});
  return c.json({
    ok: true,
    bot_state: 'STOPPED',
    settlement: {
      durationSec,
      tradesClosed: sessionStats?.cnt ?? closedOnStop,
      positionsSettledOnStop: closedOnStop,
      netSessionPnl: Number((sessionStats?.pnl ?? stopPnl).toFixed(2)),
      finalBalance: Number(afterCfg?.paper_balance ?? 0),
    },
  });
});

tradingRoutes.post('/bot/kill-switch', async (c) => {
  const user = c.get('user');
  await c.env.DB.prepare(`UPDATE bot_configs SET bot_state = 'STOPPED', updated_at = datetime('now') WHERE user_id = ?`).bind(user.id).run();
  await c.env.DB.prepare(`UPDATE pending_orders SET status = 'CANCELLED' WHERE user_id = ? AND status = 'PENDING'`)
    .bind(user.id).run();
  await c.env.DB.prepare(`UPDATE dex_trades SET status = 'CANCELLED', closed_at = datetime('now') WHERE user_id = ? AND status = 'PENDING_SIGN'`)
    .bind(user.id).run().catch(() => {});
  await c.env.DB.prepare(`UPDATE copy_positions_v2 SET status = 'CANCELLED', closed_at = datetime('now') WHERE user_id = ? AND status = 'PENDING_TRUST_SIGN'`)
    .bind(user.id).run().catch(() => {});

  const [cfg, activeRow] = await Promise.all([
    c.env.DB.prepare('SELECT trading_mode, market_type, paper_balance FROM bot_configs WHERE user_id = ?')
      .bind(user.id)
      .first<Pick<UserBotConfigRow, 'trading_mode' | 'market_type' | 'paper_balance'>>(),
    c.env.DB.prepare(
      `SELECT provider FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(user.id)
      .first<{ provider: ExchangeProviderId }>()
      .catch(() => null),
  ]);
  const { effectiveMode, adapter, balance } = await resolveModeAwareWalletAndBalance(
    c.env,
    user.id,
    (cfg as UserBotConfigRow | null) ?? null,
    activeRow?.provider
  );
  const snap = await buildLivePositionsSnapshot(
    c.env,
    user.id,
    effectiveMode,
    (cfg as UserBotConfigRow | null) ?? null,
    adapter,
    Number(balance.total ?? 0),
    { lite: true, includeClosed: false }
  );

  const openTrades = await c.env.DB.prepare(
    `SELECT * FROM trades WHERE user_id = ? AND status = 'OPEN'`
  ).bind(user.id).all<{
    id: string;
    mode: string;
    market_type?: MarketType;
    symbol: string;
    direction: Direction;
    entry_price: string;
    initial_quantity?: string;
    remaining_quantity: string;
    margin_used: string;
    realized_pnl: string;
    fees_paid?: string;
    leverage?: number;
    signal_id?: string | null;
    strategy_key?: string | null;
    current_stop_loss?: string;
    tp1?: string;
    tp1_hit?: number;
    tp2_hit?: number;
    tp3_hit?: number;
    risk_free_active?: number;
    opened_at?: string;
  }>();

  const closedCount = await runWithUserExecutionLock(user.id, async () => {
    let cnt = 0;
    for (const t of openTrades.results) {
      const { adapter: closeAdapter } = await resolveUserExchangeAdapter(c.env, user.id, t.mode === 'PAPER' ? 'paper' : undefined);
      const cls = await closeAdapter.closePositionPartialOrFull(t.symbol, t.direction, t.remaining_quantity, `kill_${Date.now()}`, t.market_type ?? 'FUTURES');
      const exitPx = Number(cls.filledPrice);
      const entryPx = Number(t.entry_price);
      const qty = Number(t.remaining_quantity);
      const fee = Number(cls.fee || 0);
      const pnl = t.direction === 'LONG' ? (exitPx - entryPx) * qty : (entryPx - exitPx) * qty;
      const totalRealized = Number(t.realized_pnl) + pnl - fee;
      const newFees = Number(t.fees_paid || 0) + fee;

      const closeUpd = await c.env.DB.prepare(
        `UPDATE trades SET status = 'CLOSED', remaining_quantity = '0', exit_price = ?, realized_pnl = ?, fees_paid = ?, exit_reason = 'KILL_SWITCH', closed_at = datetime('now') WHERE id = ? AND status = 'OPEN'`
      ).bind(cls.filledPrice, totalRealized.toFixed(4), newFees.toFixed(4), t.id).run();
      if (!closeUpd.meta?.changes || closeUpd.meta.changes < 1) continue;

      if (t.mode === 'PAPER') {
        const remMargin = Number(t.margin_used) * (qty / Math.max(1e-9, Number(t.initial_quantity || qty)));
        const restored = await atomicCreditPaperBalance(c.env.DB, user.id, remMargin + pnl - fee);
        await recordPaperWalletLedger(c.env.DB, {
          userId: user.id,
          eventType: 'KILL_SWITCH_CLOSE',
          amountUsd: pnl - fee,
          balanceAfter: restored,
          note: `Kill Switch ${t.symbol} (${totalRealized >= 0 ? '+' : ''}$${totalRealized.toFixed(2)})`,
        });
      }
      await recordProfitShareServerFee(c.env.DB, {
        userId: user.id,
        tradeId: t.id,
        source: 'PERP_LIVE',
        symbol: t.symbol,
        mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
        realizedPnlUsd: totalRealized,
        tradeAmountUsd: Number(t.initial_quantity || qty) * entryPx,
      }).catch(() => {});
      if (t.signal_id) {
        const roePct = (totalRealized / Math.max(0.01, Number(t.margin_used || 1))) * 100;
        await publishSignalClosedCard(c.env, {
          tradeId: t.id,
          userId: user.id,
          signalId: t.signal_id,
          symbol: t.symbol,
          direction: t.direction,
          leverage: Number(t.leverage || 10),
          mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
          strategyKey: t.strategy_key,
          entryPrice: t.entry_price,
          exitPrice: cls.filledPrice,
          stopLoss: t.current_stop_loss || '0',
          tp1: t.tp1 || '0',
          tp1Hit: Boolean(t.tp1_hit),
          tp2Hit: Boolean(t.tp2_hit),
          tp3Hit: Boolean(t.tp3_hit),
          trailingActive: Boolean(t.risk_free_active),
          pnlUsd: totalRealized,
          pnlPct: roePct,
          reason: 'KILL_SWITCH',
          openedAt: t.opened_at,
        }).catch(() => {});
      }
      cnt++;
    }

    for (const d of snap.dexTrades) {
      if (d.status !== 'OPEN') continue;
      const exitPx = Number(d.live_price_usd || d.entry_price_usd);
      const pnlPct = d.entry_price_usd > 0 ? ((exitPx - d.entry_price_usd) / d.entry_price_usd) * 100 : 0;
      const pnlUsd = (Number(d.amount_usd || 0) * pnlPct) / 100;
      const dexUpd = await c.env.DB.prepare(
        `UPDATE dex_trades SET status = 'CLOSED', exit_price_usd = ?, realized_pnl_usd = ?, realized_pnl_pct = ?, closed_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'OPEN'`
      ).bind(exitPx, Number(pnlUsd.toFixed(2)), Number(pnlPct.toFixed(2)), d.id, user.id).run();
      if (!dexUpd.meta?.changes || dexUpd.meta.changes < 1) continue;
      if (isPaperDexTradeRow(d)) {
        const creditUsd = Math.max(0, Number(d.amount_usd || 0) + pnlUsd);
        const nextBal = await atomicCreditPaperBalance(c.env.DB, user.id, creditUsd);
        await recordPaperWalletLedger(c.env.DB, {
          userId: user.id,
          eventType: 'KILL_SWITCH_CLOSE',
          amountUsd: Number(pnlUsd.toFixed(2)),
          balanceAfter: nextBal,
          note: `Kill Switch DEX ${d.token_symbol}`,
        });
      } else {
        await recordProfitShareServerFee(c.env.DB, {
          userId: user.id,
          tradeId: d.id,
          source: isSniperDexTradeRow(d) ? 'SNIPER_LIVE' : 'DEX_LIVE',
          symbol: d.token_symbol,
          mode: 'LIVE',
          realizedPnlUsd: Number(pnlUsd.toFixed(2)),
          tradeAmountUsd: Number(d.amount_usd || 0),
        }).catch(() => {});
      }
      cnt++;
    }

    for (const cp of snap.smartCopyPositions) {
      if (cp.status !== 'OPEN') continue;
      const exitPx = Number(cp.live_price_usd || cp.current_price_usd || cp.entry_price_usd);
      await closeCopyPositionV2(c.env, cp, exitPx, 'KILL_SWITCH');
      cnt++;
    }

    await c.env.DB.prepare(
      `UPDATE copy_follow_rules
       SET used_margin_usd = COALESCE((
         SELECT SUM(margin_usd * (remaining_pct / 100.0))
         FROM copy_positions_v2
         WHERE copy_positions_v2.rule_id = copy_follow_rules.id
           AND copy_positions_v2.status IN ('OPEN', 'PENDING_TRUST_SIGN')
       ), 0),
       updated_at = datetime('now')
       WHERE user_id = ?`
    ).bind(user.id).run().catch(() => {});

    for (const po of snap.perpOrders) {
      if (po.status === 'CLOSED' || po.status === 'CANCELLED') continue;
      const exitPx = Number(po.live_price_usd || po.entry_price || 0);
      const uPnl = Number(po.unrealized_pnl_usd || 0);
      const perpUpd = await c.env.DB.prepare(
        `UPDATE perp_dex_orders SET status = 'CLOSED', exit_price = ?, pnl_usd = ?, closed_at = datetime('now'), note = COALESCE(note, '') || ' [KILL_SWITCH]' WHERE id = ? AND user_id = ? AND status NOT IN ('CLOSED', 'CANCELLED')`
      ).bind(exitPx, Number(uPnl.toFixed(2)), po.id, user.id).run();
      if (!perpUpd.meta?.changes || perpUpd.meta.changes < 1) continue;
      if (po.mode === 'LIVE' && uPnl > 0) {
        await recordProfitShareServerFee(c.env.DB, {
          userId: user.id,
          tradeId: po.id,
          source: 'PERP_LIVE',
          symbol: po.symbol,
          mode: 'LIVE',
          realizedPnlUsd: Number(uPnl.toFixed(2)),
          tradeAmountUsd: Number(po.margin_usd || 0) * Math.max(1, Number(po.leverage || 1)),
        }).catch(() => {});
      }
      cnt++;
    }

    return cnt;
  });

  invalidateLiveTicksCache(c.env.DB, user.id);

  await logAudit(c.env.DB, user.id, 'SYSTEM', 'WARN', `EMERGENCY KILL SWITCH activated — closed ${closedCount} positions`);
  await publishSystemLogEvent(c.env, {
    category: 'BOT_ACTIVITY',
    level: 'WARN',
    source: 'KillSwitch',
    title: 'فعال‌سازی توقف اضطراری (Kill Switch)',
    userId: user.id,
    details: `کاربر ${user.username} دستور بستن فوری ${closedCount} معامله باز را صادر کرد.`,
  }).catch(() => {});
  return c.json({ ok: true, closedCount });
});

tradingRoutes.post('/positions/reconcile', async (c) => {
  const user = c.get('user');
  const updates = await reconcileOpenPositionsForUser(c.env, user.id);
  invalidateLiveTicksCache(c.env.DB, user.id);
  return c.json({ ok: true, updates });
});

tradingRoutes.patch('/positions/:id/tpsl', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json<{ stopLoss?: string | number; tp1?: string | number; tp2?: string | number | null; tp3?: string | number | null }>();
  const row = await c.env.DB.prepare(`SELECT * FROM trades WHERE id = ? AND user_id = ? AND status = 'OPEN'`)
    .bind(id, user.id).first<{ id: string; mode: string; market_type?: MarketType; symbol: string; direction: Direction; current_stop_loss: string; tp1: string; tp2: string | null; tp3: string | null }>();
  if (!row) return c.json({ error: 'Open trade not found' }, 404);

  const nextSl = body.stopLoss !== undefined && String(body.stopLoss).trim() !== '' ? String(body.stopLoss).trim() : row.current_stop_loss;
  const nextTp1 = body.tp1 !== undefined && String(body.tp1).trim() !== '' ? String(body.tp1).trim() : row.tp1;
  const hasTp2Key = Object.prototype.hasOwnProperty.call(body, 'tp2');
  const hasTp3Key = Object.prototype.hasOwnProperty.call(body, 'tp3');
  const nextTp2 = hasTp2Key ? (body.tp2 !== null && String(body.tp2).trim() !== '' ? String(body.tp2).trim() : null) : row.tp2;
  const nextTp3 = hasTp3Key ? (body.tp3 !== null && String(body.tp3).trim() !== '' ? String(body.tp3).trim() : null) : row.tp3;

  const slNum = Number(nextSl);
  const tp1Num = Number(nextTp1);
  if (!Number.isFinite(slNum) || slNum <= 0 || !Number.isFinite(tp1Num) || tp1Num <= 0) {
    return c.json({ error: 'مقادیر حد ضرر (SL) و تارگت ۱ (TP1) باید اعداد مثبت معتبر باشند.' }, 400);
  }
  if (row.direction === 'LONG' && slNum >= tp1Num) {
    return c.json({ error: 'در پوزیشن LONG، حد ضرر (SL) باید کمتر از تارگت ۱ (TP1) باشد.' }, 400);
  }
  if (row.direction === 'SHORT' && slNum <= tp1Num) {
    return c.json({ error: 'در پوزیشن SHORT، حد ضرر (SL) باید بیشتر از تارگت ۱ (TP1) باشد.' }, 400);
  }
  if (nextTp2 !== null) {
    const tp2Num = Number(nextTp2);
    if (!Number.isFinite(tp2Num) || tp2Num <= 0 || (row.direction === 'LONG' ? tp2Num <= tp1Num : tp2Num >= tp1Num)) {
      return c.json({ error: row.direction === 'LONG' ? 'TP2 باید بالاتر از TP1 باشد.' : 'TP2 باید پایین‌تر از TP1 باشد.' }, 400);
    }
    if (nextTp3 !== null) {
      const tp3Num = Number(nextTp3);
      if (!Number.isFinite(tp3Num) || tp3Num <= 0 || (row.direction === 'LONG' ? tp3Num <= tp2Num : tp3Num >= tp2Num)) {
        return c.json({ error: row.direction === 'LONG' ? 'TP3 باید بالاتر از TP2 باشد.' : 'TP3 باید پایین‌تر از TP2 باشد.' }, 400);
      }
    }
  } else if (nextTp3 !== null) {
    const tp3Num = Number(nextTp3);
    if (!Number.isFinite(tp3Num) || tp3Num <= 0 || (row.direction === 'LONG' ? tp3Num <= tp1Num : tp3Num >= tp1Num)) {
      return c.json({ error: row.direction === 'LONG' ? 'TP3 باید بالاتر از TP1 باشد.' : 'TP3 باید پایین‌تر از TP1 باشد.' }, 400);
    }
  }

  if (row.mode === 'LIVE' && (row.market_type ?? 'FUTURES') === 'FUTURES') {
    const { adapter } = await resolveUserExchangeAdapter(c.env, user.id);
    await adapter.updatePositionStopLoss(row.symbol, row.direction, nextSl, nextTp1).catch(() => {});
  }

  await c.env.DB.prepare(
    `UPDATE trades SET current_stop_loss = ?, tp1 = ?, tp2 = ?, tp3 = ? WHERE id = ? AND user_id = ?`
  ).bind(nextSl, nextTp1, nextTp2, nextTp3, id, user.id).run();

  invalidateLiveTicksCache(c.env.DB, user.id);
  await logAudit(c.env.DB, user.id, 'ORDER', 'INFO', `Updated SL/TP for ${row.symbol} (SL=${nextSl}, TP1=${nextTp1})`, row.symbol);
  return c.json({ ok: true });
});

tradingRoutes.post('/positions/:id/close', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const outcome = await runWithUserExecutionLock(user.id, async () => {
    const t = await c.env.DB.prepare(`SELECT * FROM trades WHERE id = ? AND user_id = ? AND status = 'OPEN'`)
      .bind(id, user.id).first<{
        id: string;
        signal_id?: string | null;
        strategy_key?: string | null;
        mode: string;
        market_type?: MarketType;
        symbol: string;
        direction: Direction;
        leverage: number;
        entry_price: string;
        initial_quantity: string;
        remaining_quantity: string;
        margin_used: string;
        current_stop_loss: string;
        initial_stop_loss?: string;
        tp1: string;
        tp1_hit?: number;
        tp2_hit?: number;
        tp3_hit?: number;
        trailing_active?: number;
        risk_free_active?: number;
        opened_at?: string;
        realized_pnl: string;
        fees_paid?: string;
      }>();
    if (!t) return { status: 404 as const, payload: { error: 'Open position not found' } };

    const { adapter } = await resolveUserExchangeAdapter(c.env, user.id, t.mode === 'PAPER' ? 'paper' : undefined);
    const cls = await adapter.closePositionPartialOrFull(t.symbol, t.direction, t.remaining_quantity, `man_cls_${Date.now()}`, t.market_type ?? 'FUTURES');
    const exitPx = Number(cls.filledPrice);
    const entryPx = Number(t.entry_price);
    const qty = Number(t.remaining_quantity);
    const fee = Number(cls.fee || 0);
    const pnl = t.direction === 'LONG' ? (exitPx - entryPx) * qty : (entryPx - exitPx) * qty;
    const totalRealized = Number(t.realized_pnl) + pnl - fee;
    const newFees = Number(t.fees_paid || 0) + fee;

    // Atomic state transition prevents concurrent double-close balance/credit duplication
    const closeUpdate = await c.env.DB.prepare(
      `UPDATE trades SET status = 'CLOSED', remaining_quantity = '0', exit_price = ?, realized_pnl = ?, fees_paid = ?, exit_reason = 'MANUAL', closed_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'OPEN'`
    ).bind(cls.filledPrice, totalRealized.toFixed(4), newFees.toFixed(4), t.id, user.id).run();

    if (!closeUpdate.meta?.changes || closeUpdate.meta.changes < 1) {
      return { status: 200 as const, payload: { ok: true, alreadyClosed: true, exitPrice: cls.filledPrice, realizedPnl: totalRealized } };
    }

    if (t.mode === 'PAPER') {
      const remMarginShare = Number(t.margin_used) * (qty / Math.max(1e-9, Number(t.initial_quantity || qty)));
      const nextBal = await atomicCreditPaperBalance(c.env.DB, user.id, remMarginShare + pnl - fee);
      await recordPaperWalletLedger(c.env.DB, {
        userId: user.id,
        eventType: 'MANUAL_CLOSE',
        amountUsd: pnl - fee,
        balanceAfter: nextBal,
        note: `بستن دستی ${t.symbol} (${totalRealized >= 0 ? '+' : ''}$${totalRealized.toFixed(2)})`,
      });
    }

    await recordProfitShareServerFee(c.env.DB, {
      userId: user.id,
      tradeId: t.id,
      source: 'PERP_LIVE',
      symbol: t.symbol,
      mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
      realizedPnlUsd: totalRealized,
      tradeAmountUsd: Number(t.initial_quantity || qty) * entryPx,
    }).catch(() => {});

    const pnlPct = Number(t.margin_used) > 0 ? (totalRealized / Number(t.margin_used)) * 100 : 0;
    await publishSignalClosedCard(c.env, {
      tradeId: t.id,
      userId: user.id,
      signalId: t.signal_id,
      symbol: t.symbol,
      direction: t.direction,
      leverage: t.leverage ?? 1,
      mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
      strategyKey: t.strategy_key,
      entryPrice: t.entry_price,
      exitPrice: cls.filledPrice,
      stopLoss: t.initial_stop_loss ?? t.current_stop_loss,
      tp1: t.tp1,
      tp1Hit: Boolean(t.tp1_hit || totalRealized > 0),
      tp2Hit: Boolean(t.tp2_hit),
      tp3Hit: Boolean(t.tp3_hit),
      trailingActive: Boolean(t.trailing_active || t.risk_free_active),
      trailingSl: t.current_stop_loss,
      pnlUsd: totalRealized,
      pnlPct,
      reason: 'MANUAL',
      openedAt: t.opened_at,
      closedAt: new Date().toISOString(),
    }).catch(() => {});

    await logAudit(c.env.DB, user.id, 'ORDER', 'INFO', `Manual close ${t.symbol} @ ${cls.filledPrice} (PnL ${totalRealized.toFixed(2)})`, t.symbol);
    invalidateLiveTicksCache(c.env.DB, user.id);
    return { status: 200 as const, payload: { ok: true, exitPrice: cls.filledPrice, realizedPnl: totalRealized } };
  });
  return c.json(outcome.payload, outcome.status);
});

tradingRoutes.post('/positions/:id/partial-close', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json<{ closePct?: number }>().catch(() => ({} as { closePct?: number }));
  const reqPct = Number(body.closePct ?? 50);
  if (!Number.isFinite(reqPct) || reqPct < 10 || reqPct > 100) {
    return c.json({ error: 'درصد بستن پله‌ای باید بین ۱۰٪ تا ۱۰۰٪ باشد.' }, 400);
  }

  const outcome = await runWithUserExecutionLock(user.id, async () => {
    const t = await c.env.DB.prepare(`SELECT * FROM trades WHERE id = ? AND user_id = ? AND status = 'OPEN'`)
      .bind(id, user.id)
      .first<{
        id: string;
        signal_id?: string | null;
        strategy_key?: string | null;
        mode: string;
        market_type?: MarketType;
        symbol: string;
        direction: Direction;
        leverage: number;
        entry_price: string;
        initial_quantity: string;
        remaining_quantity: string;
        margin_used: string;
        current_stop_loss: string;
        initial_stop_loss?: string;
        tp1: string;
        tp1_hit?: number;
        tp2_hit?: number;
        tp3_hit?: number;
        trailing_active?: number;
        risk_free_active?: number;
        opened_at?: string;
        realized_pnl: string;
        fees_paid?: string;
      }>();
    if (!t) return { status: 404 as const, payload: { error: 'Open position not found' } };

    const remQty = Number(t.remaining_quantity);
    if (!Number.isFinite(remQty) || remQty <= 0) {
      return { status: 400 as const, payload: { error: 'Remaining position quantity is zero' } };
    }

    const marketType: MarketType = t.market_type ?? 'FUTURES';
    const { adapter } = await resolveUserExchangeAdapter(c.env, user.id, t.mode === 'PAPER' ? 'paper' : undefined);
    const spec = await adapter.getInstrumentSpec(t.symbol, marketType);
    const rawTargetQ = reqPct >= 99 ? remQty : remQty * (reqPct / 100);
    const qStr = reqPct >= 99
      ? t.remaining_quantity
      : quantizeDown(rawTargetQ.toFixed(spec.basePrecision + 2), spec.basePrecision);
    const q = Number(qStr);
    const minTradeVol = Math.max(0, Number(spec.minTradeVolume || '0') || 0);
    if (!Number.isFinite(q) || q <= 0) {
      return { status: 400 as const, payload: { error: 'حجم انتخاب‌شده کمتر از حداقل مقدار مجاز نماد است؛ درصد بالاتری انتخاب کنید.' } };
    }

    const isFullClose = reqPct >= 99 || remQty - q <= Math.max(minTradeVol * 0.5, 1e-8);
    const actualQ = isFullClose ? remQty : q;
    const actualQStr = isFullClose ? t.remaining_quantity : qStr;

    const cls = await adapter.closePositionPartialOrFull(
      t.symbol,
      t.direction,
      actualQStr,
      `man_part_${Date.now()}`,
      marketType
    );
    const exitPx = Number(cls.filledPrice);
    const entryPx = Number(t.entry_price);
    const fee = Number(cls.fee || 0);
    const chunkGrossPnl = t.direction === 'LONG' ? (exitPx - entryPx) * actualQ : (entryPx - exitPx) * actualQ;
    const chunkNetPnl = chunkGrossPnl - fee;
    const totalRealized = Number(t.realized_pnl) + chunkNetPnl;
    const newFees = Number(t.fees_paid || 0) + fee;
    const initQ = Math.max(1e-9, Number(t.initial_quantity || remQty));
    const marginShare = Number(t.margin_used) * (actualQ / initQ);

    if (isFullClose) {
      const upd = await c.env.DB.prepare(
        `UPDATE trades SET status = 'CLOSED', remaining_quantity = '0', exit_price = ?, realized_pnl = ?, fees_paid = ?, exit_reason = 'MANUAL', closed_at = datetime('now')
         WHERE id = ? AND user_id = ? AND status = 'OPEN'`
      ).bind(cls.filledPrice, totalRealized.toFixed(4), newFees.toFixed(4), t.id, user.id).run();
      if (!upd.meta?.changes || upd.meta.changes < 1) {
        return { status: 200 as const, payload: { ok: true, alreadyClosed: true, fullyClosed: true } };
      }

      if (t.mode === 'PAPER') {
        const nextBal = await atomicCreditPaperBalance(c.env.DB, user.id, marginShare + chunkNetPnl);
        await recordPaperWalletLedger(c.env.DB, {
          userId: user.id,
          eventType: 'MANUAL_CLOSE',
          amountUsd: chunkNetPnl,
          balanceAfter: nextBal,
          note: `بستن کامل ${t.symbol} (${totalRealized >= 0 ? '+' : ''}$${totalRealized.toFixed(2)})`,
        });
      }

      await recordProfitShareServerFee(c.env.DB, {
        userId: user.id,
        tradeId: t.id,
        source: 'PERP_LIVE',
        symbol: t.symbol,
        mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
        realizedPnlUsd: totalRealized,
        tradeAmountUsd: initQ * entryPx,
      }).catch(() => {});

      const pnlPct = Number(t.margin_used) > 0 ? (totalRealized / Number(t.margin_used)) * 100 : 0;
      await publishSignalClosedCard(c.env, {
        tradeId: t.id,
        userId: user.id,
        signalId: t.signal_id,
        symbol: t.symbol,
        direction: t.direction,
        leverage: t.leverage ?? 1,
        mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
        strategyKey: t.strategy_key,
        entryPrice: t.entry_price,
        exitPrice: cls.filledPrice,
        stopLoss: t.initial_stop_loss ?? t.current_stop_loss,
        tp1: t.tp1,
        tp1Hit: Boolean(t.tp1_hit || totalRealized > 0),
        tp2Hit: Boolean(t.tp2_hit),
        tp3Hit: Boolean(t.tp3_hit),
        trailingActive: Boolean(t.trailing_active || t.risk_free_active),
        trailingSl: t.current_stop_loss,
        pnlUsd: totalRealized,
        pnlPct,
        reason: 'MANUAL',
        openedAt: t.opened_at,
        closedAt: new Date().toISOString(),
      }).catch(() => {});

      await logAudit(c.env.DB, user.id, 'ORDER', 'INFO', `Manual close (100%) ${t.symbol} @ ${cls.filledPrice}`, t.symbol);
      invalidateLiveTicksCache(c.env.DB, user.id);
      return {
        status: 200 as const,
        payload: {
          ok: true,
          fullyClosed: true,
          closedPct: 100,
          closedQty: actualQStr,
          remainingQty: '0',
          exitPrice: cls.filledPrice,
          chunkPnl: chunkNetPnl,
          realizedPnl: totalRealized,
        },
      };
    }

    const nextRemStr = quantizeDown(
      (Math.max(0, remQty - actualQ) + 1e-12).toFixed(spec.basePrecision + 2),
      spec.basePrecision
    );
    const upd = await c.env.DB.prepare(
      `UPDATE trades SET remaining_quantity = ?, realized_pnl = ?, fees_paid = ?
       WHERE id = ? AND user_id = ? AND status = 'OPEN' AND remaining_quantity = ?`
    ).bind(nextRemStr, totalRealized.toFixed(4), newFees.toFixed(4), t.id, user.id, t.remaining_quantity).run();

    if (!upd.meta?.changes || upd.meta.changes < 1) {
      return { status: 409 as const, payload: { error: 'وضعیت پوزیشن همزمان تغییر کرد؛ لطفاً صفحه را رفرش کنید.' } };
    }

    if (t.mode === 'PAPER') {
      const nextBal = await atomicCreditPaperBalance(c.env.DB, user.id, marginShare + chunkNetPnl);
      await recordPaperWalletLedger(c.env.DB, {
        userId: user.id,
        eventType: 'PARTIAL_CLOSE',
        amountUsd: chunkNetPnl,
        balanceAfter: nextBal,
        note: `بستن پله‌ای ${Math.round(reqPct)}% ${t.symbol} (${chunkNetPnl >= 0 ? '+' : ''}$${chunkNetPnl.toFixed(2)})`,
      });
    }

    await logAudit(
      c.env.DB,
      user.id,
      'ORDER',
      'INFO',
      `Partial close (${Math.round(reqPct)}%) ${t.symbol} qty=${actualQStr} @ ${cls.filledPrice} (chunkPnL=${chunkNetPnl.toFixed(2)})`,
      t.symbol
    );
    invalidateLiveTicksCache(c.env.DB, user.id);
    return {
      status: 200 as const,
      payload: {
        ok: true,
        fullyClosed: false,
        closedPct: Math.round(reqPct),
        closedQty: actualQStr,
        remainingQty: nextRemStr,
        exitPrice: cls.filledPrice,
        chunkPnl: chunkNetPnl,
        realizedPnl: totalRealized,
      },
    };
  });
  return c.json(outcome.payload, outcome.status);
});

tradingRoutes.get('/live-ticks', async (c) => {
  const user = c.get('user');
  const isPoll = c.req.query('poll') === '1';
  const now = Date.now();
  let pollMap = LIVE_TICKS_POLL_CACHE.get(c.env.DB as unknown as object);
  if (isPoll) {
    const cached = pollMap?.get(user.id);
    const ttlMs = cached?.hasPositions ? 8_000 : 30_000;
    if (cached && now - cached.ts < ttlMs) {
      return c.json({ ...cached.payload, serverTime: new Date().toISOString() });
    }
  }

  const [cfg, activeRow] = await Promise.all([
    c.env.DB.prepare('SELECT trading_mode, market_type, paper_balance FROM bot_configs WHERE user_id = ?')
      .bind(user.id)
      .first<Pick<UserBotConfigRow, 'trading_mode' | 'market_type' | 'paper_balance'>>(),
    c.env.DB.prepare(
      `SELECT provider, label FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(user.id)
      .first<{ provider: ExchangeProviderId; label: string }>(),
  ]);
  const { effectiveMode, adapter, balance } = await resolveModeAwareWalletAndBalance(
    c.env,
    user.id,
    cfg ?? null,
    activeRow?.provider,
    { skipWalletSummary: true, usePollCache: isPoll }
  );
  const snap = await buildLivePositionsSnapshot(c.env, user.id, effectiveMode, cfg ?? null, adapter, Number(balance.total ?? 0), {
    lite: true,
    includeClosed: false,
  });

  // Zero-extra-D1-query lightweight portfolio summary for live polling
  const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
  const makeBucket = () => ({ openCount: 0, lockedUsd: 0, unrealizedPnlUsd: 0 });
  const liveByMode = {
    futures: makeBucket(),
    spot: makeBucket(),
    dex: makeBucket(),
    sniper: makeBucket(),
    copy: makeBucket(),
  };
  let totalLocked = 0;
  for (const t of snap.openTrades) {
    const b = t.market_type === 'SPOT' ? liveByMode.spot : liveByMode.futures;
    const initQ = Math.max(1e-9, Number(t.initial_quantity || t.remaining_quantity || 1));
    const remQ = Math.max(0, Number(t.remaining_quantity || 0));
    const locked = Math.max(0, Number(t.margin_used || 0) * Math.min(1, remQ / initQ));
    const uPnl = Number(t.unrealized_pnl || 0);
    b.openCount += 1;
    b.lockedUsd = r2(b.lockedUsd + locked);
    b.unrealizedPnlUsd = r2(b.unrealizedPnlUsd + uPnl);
    totalLocked += locked;
  }
  for (const po of snap.perpOrders) {
    if (po.status === 'CLOSED' || po.status === 'CANCELLED') continue;
    const locked = Math.max(0, Number(po.margin_usd || 0));
    const uPnl = Number(po.unrealized_pnl_usd || 0);
    liveByMode.futures.openCount += 1;
    liveByMode.futures.lockedUsd = r2(liveByMode.futures.lockedUsd + locked);
    liveByMode.futures.unrealizedPnlUsd = r2(liveByMode.futures.unrealizedPnlUsd + uPnl);
    totalLocked += locked;
  }
  for (const d of snap.dexTrades) {
    if (d.status !== 'OPEN') continue;
    if (isPaperDexTradeRow(d) !== (effectiveMode === 'PAPER')) continue;
    const b = isSniperDexTradeRow(d) ? liveByMode.sniper : liveByMode.dex;
    const locked = Math.max(0, Number(d.amount_usd || 0));
    const uPnl = Number(d.unrealized_pnl_usd || 0);
    b.openCount += 1;
    b.lockedUsd = r2(b.lockedUsd + locked);
    b.unrealizedPnlUsd = r2(b.unrealizedPnlUsd + uPnl);
    totalLocked += locked;
  }
  for (const cp of snap.smartCopyPositions) {
    if (cp.status !== 'OPEN') continue;
    if (isPaperCopyPositionRow(cp) !== (effectiveMode === 'PAPER')) continue;
    const remPct = Math.max(0, Math.min(100, Number(cp.remaining_pct ?? 100))) / 100;
    const locked = Math.max(0, Number(cp.margin_usd || 0) * remPct);
    const uPnl = Number(cp.unrealized_pnl_usd || 0);
    liveByMode.copy.openCount += 1;
    liveByMode.copy.lockedUsd = r2(liveByMode.copy.lockedUsd + locked);
    liveByMode.copy.unrealizedPnlUsd = r2(liveByMode.copy.unrealizedPnlUsd + uPnl);
    totalLocked += locked;
  }
  const freeBal = r2(Number(balance.free ?? 0));
  const lockedRound = r2(totalLocked);
  const unrealRound = r2(snap.totalUnrealizedPnl);
  const liveAccounting = {
    freeBalanceUsd: freeBal,
    lockedMarginUsd: lockedRound,
    unrealizedPnlUsd: unrealRound,
    totalEquityUsd: r2(freeBal + lockedRound + unrealRound),
    openPositionsCount:
      liveByMode.futures.openCount +
      liveByMode.spot.openCount +
      liveByMode.dex.openCount +
      liveByMode.sniper.openCount +
      liveByMode.copy.openCount,
    byMode: liveByMode,
  };

  const payload = {
    ok: true,
    serverTime: new Date().toISOString(),
    tradingMode: effectiveMode,
    balance,
    openTrades: snap.openTrades,
    dexTrades: snap.dexTrades,
    smartCopyPositions: snap.smartCopyPositions,
    perpOrders: snap.perpOrders,
    totalUnrealizedPnl: Number(snap.totalUnrealizedPnl.toFixed(2)),
    liveAccounting,
  };

  if (isPoll) {
    const hasPositions =
      snap.openTrades.length > 0 ||
      snap.dexTrades.some((d) => d.status === 'OPEN' || d.status === 'PENDING_SIGN') ||
      snap.smartCopyPositions.some((p) => p.status === 'OPEN' || p.status === 'PENDING_TRUST_SIGN') ||
      snap.perpOrders.some((o) => o.status !== 'CLOSED' && o.status !== 'CANCELLED');
    if (!pollMap) {
      pollMap = new Map();
      LIVE_TICKS_POLL_CACHE.set(c.env.DB as unknown as object, pollMap);
    }
    if (pollMap.size > 500) pollMap.clear();
    pollMap.set(user.id, { ts: now, hasPositions, payload });
  }

  return c.json(payload);
});

tradingRoutes.post('/positions/close-batch', async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as { scope?: string };
  const scope = body.scope === 'ALL_LOSING' ? 'ALL_LOSING' : body.scope === 'ALL_PROFITABLE' ? 'ALL_PROFITABLE' : null;
  if (!scope) {
    return c.json({ ok: false, error: 'نوع عملیات دسته‌ای نامعتبر است (ALL_PROFITABLE یا ALL_LOSING).' }, 400);
  }

  const [cfg, activeRow] = await Promise.all([
    c.env.DB.prepare('SELECT trading_mode, market_type, paper_balance FROM bot_configs WHERE user_id = ?')
      .bind(user.id)
      .first<Pick<UserBotConfigRow, 'trading_mode' | 'market_type' | 'paper_balance'>>(),
    c.env.DB.prepare(
      `SELECT provider, label FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(user.id)
      .first<{ provider: ExchangeProviderId; label: string }>(),
  ]);

  const { effectiveMode, adapter, balance } = await resolveModeAwareWalletAndBalance(
    c.env,
    user.id,
    cfg ?? null,
    activeRow?.provider
  );
  const snap = await buildLivePositionsSnapshot(c.env, user.id, effectiveMode, cfg ?? null, adapter, Number(balance.total ?? 0), {
    lite: true,
    includeClosed: false,
  });

  const matchScope = (pnlUsd: number) => (scope === 'ALL_PROFITABLE' ? pnlUsd > 0 : pnlUsd < 0);
  const reasonTag = scope === 'ALL_PROFITABLE' ? 'BATCH_TAKE_PROFIT' : 'BATCH_STOP_LOSING';
  const reasonFa = scope === 'ALL_PROFITABLE' ? 'بستن یکجای سودها (Take All Profit)' : 'بستن یکجای ضررها (Close All Losing)';

  const { closedItems, realizedTotalUsd } = await runWithUserExecutionLock(user.id, async () => {
    const items: Array<{ kind: 'CEX' | 'DEX' | 'COPY_V2' | 'PERP'; id: string; symbol: string; realizedPnlUsd: number }> = [];
    let total = 0;

    // 1) Close matching CEX positions
    for (const t of snap.openTrades) {
      const uPnl = Number(t.unrealized_pnl || 0);
      if (!matchScope(uPnl)) continue;
      const { adapter: closeAdapter } = await resolveUserExchangeAdapter(c.env, user.id, t.mode === 'PAPER' ? 'paper' : undefined);
      const cls = await closeAdapter
        .closePositionPartialOrFull(t.symbol, t.direction, t.remaining_quantity, `batch_${Date.now()}`, t.market_type ?? 'FUTURES')
        .catch(() => null);
      const exitPx = Number(cls?.filledPrice || t.mark_price || t.entry_price);
      const fee = Number(cls?.fee || 0);
      const entryPx = Number(t.entry_price);
      const qty = Number(t.remaining_quantity);
      const pnl = t.direction === 'LONG' ? (exitPx - entryPx) * qty : (entryPx - exitPx) * qty;
      const totalRealized = Number(t.realized_pnl || 0) + pnl - fee;
      const newFees = Number(t.fees_paid || 0) + fee;

      const closeUpd = await c.env.DB.prepare(
        `UPDATE trades SET status = 'CLOSED', remaining_quantity = '0', exit_price = ?, realized_pnl = ?, fees_paid = ?, exit_reason = ?, closed_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'OPEN'`
      )
        .bind(String(exitPx), totalRealized.toFixed(4), newFees.toFixed(4), reasonTag, t.id, user.id)
        .run();
      if (!closeUpd.meta?.changes || closeUpd.meta.changes < 1) continue;

      if (t.mode === 'PAPER') {
        const remMarginShare = Number(t.margin_used) * (qty / Math.max(1e-9, Number(t.initial_quantity || qty)));
        const nextBal = await atomicCreditPaperBalance(c.env.DB, user.id, remMarginShare + pnl - fee);
        await recordPaperWalletLedger(c.env.DB, {
          userId: user.id,
          eventType: reasonTag,
          amountUsd: pnl - fee,
          balanceAfter: nextBal,
          note: `${reasonFa} - ${t.symbol}`,
        });
      }

      await recordProfitShareServerFee(c.env.DB, {
        userId: user.id,
        tradeId: t.id,
        source: 'PERP_LIVE',
        symbol: t.symbol,
        mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
        realizedPnlUsd: totalRealized,
        tradeAmountUsd: Number(t.initial_quantity || qty) * entryPx,
      }).catch(() => {});

      total += totalRealized;
      items.push({ kind: 'CEX', id: t.id, symbol: t.symbol, realizedPnlUsd: Number(totalRealized.toFixed(2)) });
    }

    // 2) Close matching DEX / Sniper OPEN positions
    for (const d of snap.dexTrades) {
      if (d.status !== 'OPEN') continue;
      const uPnl = Number(d.unrealized_pnl_usd || 0);
      if (!matchScope(uPnl)) continue;
      const exitPx = Number(d.live_price_usd || d.entry_price_usd);
      const pnlPct = d.entry_price_usd > 0 ? ((exitPx - d.entry_price_usd) / d.entry_price_usd) * 100 : 0;
      const pnlUsd = (Number(d.amount_usd || 0) * pnlPct) / 100;

      const dexUpd = await c.env.DB.prepare(
        `UPDATE dex_trades SET status = 'CLOSED', exit_price_usd = ?, realized_pnl_usd = ?, realized_pnl_pct = ?, closed_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'OPEN'`
      )
        .bind(exitPx, Number(pnlUsd.toFixed(2)), Number(pnlPct.toFixed(2)), d.id, user.id)
        .run();
      if (!dexUpd.meta?.changes || dexUpd.meta.changes < 1) continue;

      const isPaper = isPaperDexTradeRow(d);
      if (isPaper) {
        const creditUsd = Math.max(0, Number(d.amount_usd || 0) + pnlUsd);
        const nextBal = await atomicCreditPaperBalance(c.env.DB, user.id, creditUsd);
        await recordPaperWalletLedger(c.env.DB, {
          userId: user.id,
          eventType: 'DEX_CLOSE',
          amountUsd: Number(pnlUsd.toFixed(2)),
          balanceAfter: nextBal,
          note: `${reasonFa} - ${d.token_symbol}`,
        });
      } else {
        await recordProfitShareServerFee(c.env.DB, {
          userId: user.id,
          tradeId: d.id,
          source: isSniperDexTradeRow(d) ? 'SNIPER_LIVE' : 'DEX_LIVE',
          symbol: d.token_symbol,
          mode: 'LIVE',
          realizedPnlUsd: Number(pnlUsd.toFixed(2)),
          tradeAmountUsd: Number(d.amount_usd || 0),
          note: `${reasonFa} (${d.token_symbol})`,
        }).catch(() => {});
      }

      total += pnlUsd;
      items.push({ kind: 'DEX', id: d.id, symbol: d.token_symbol, realizedPnlUsd: Number(pnlUsd.toFixed(2)) });
    }

    // 3) Close matching Smart Copy V2 positions
    for (const cp of snap.smartCopyPositions) {
      if (cp.status !== 'OPEN') continue;
      const uPnl = Number(cp.unrealized_pnl_usd || 0);
      if (!matchScope(uPnl)) continue;
      const exitPx = Number(cp.live_price_usd || cp.current_price_usd || cp.entry_price_usd);
      await closeCopyPositionV2(c.env, cp, exitPx, reasonFa);
      total += uPnl;
      items.push({ kind: 'COPY_V2', id: cp.id, symbol: cp.token_symbol, realizedPnlUsd: Number(uPnl.toFixed(2)) });
    }

    // 4) Close matching Perp DEX orders
    for (const po of snap.perpOrders) {
      if (po.status === 'CLOSED' || po.status === 'CANCELLED') continue;
      const uPnl = Number(po.unrealized_pnl_usd || 0);
      if (!matchScope(uPnl)) continue;
      const exitPx = Number(po.live_price_usd || po.entry_price || 0);
      const perpUpd = await c.env.DB.prepare(
        `UPDATE perp_dex_orders
         SET status = 'CLOSED',
             exit_price = ?,
             pnl_usd = ?,
             closed_at = datetime('now'),
             note = COALESCE(note, '') || ?
         WHERE id = ? AND user_id = ? AND status NOT IN ('CLOSED', 'CANCELLED')`
      )
        .bind(exitPx, Number(uPnl.toFixed(2)), ` [${reasonFa}: ${uPnl >= 0 ? '+' : ''}$${uPnl.toFixed(2)}]`, po.id, user.id)
        .run();
      if (!perpUpd.meta?.changes || perpUpd.meta.changes < 1) continue;
      if (po.mode === 'LIVE' && uPnl > 0) {
        await recordProfitShareServerFee(c.env.DB, {
          userId: user.id,
          tradeId: po.id,
          source: 'PERP_LIVE',
          symbol: po.symbol,
          mode: 'LIVE',
          realizedPnlUsd: Number(uPnl.toFixed(2)),
          tradeAmountUsd: Number(po.margin_usd || 0) * Math.max(1, Number(po.leverage || 1)),
        }).catch(() => {});
      }
      total += uPnl;
      items.push({ kind: 'PERP', id: po.id, symbol: po.symbol, realizedPnlUsd: Number(uPnl.toFixed(2)) });
    }

    return { closedItems: items, realizedTotalUsd: total };
  });

  if (closedItems.length > 0) {
    invalidateLiveTicksCache(c.env.DB, user.id);
    await logAudit(
      c.env.DB,
      user.id,
      'ORDER',
      'INFO',
      `${reasonFa}: ${closedItems.length} معامله بسته شد (مجموع PnL: $${realizedTotalUsd.toFixed(2)})`
    ).catch(() => {});
  }

  return c.json({
    ok: true,
    scope,
    closedCount: closedItems.length,
    realizedTotalUsd: Number(realizedTotalUsd.toFixed(2)),
    closedItems,
  });
});

interface ManualOrderRequestBody {
  symbol: string;
  direction: Direction;
  orderType?: 'MARKET' | 'LIMIT';
  marketType?: MarketType;
  marginMode?: MarginMode;
  marginPct?: number;
  limitPrice?: string;
  leverage?: number;
  stopLoss?: string;
  tp1?: string;
  tp2?: string;
  tp3?: string;
  timeframe?: string;
  setupTimestamp?: number | null;
  scannerVersion?: string | null;
  lockedEntryPrice?: string | null;
}

function countSignificantDecimals(raw: string): number {
  const s = raw.trim().toLowerCase();
  if (!s) return 0;
  const sci = s.match(/^(-?\d+(?:\.\d+)?)e(-?\d+)$/);
  if (sci) {
    const mant = sci[1]!.includes('.') ? sci[1]!.split('.')[1]!.replace(/0+$/, '').length : 0;
    const exp = parseInt(sci[2]!, 10);
    return Math.max(0, mant - exp);
  }
  if (!s.includes('.')) return 0;
  return s.split('.')[1]!.replace(/0+$/, '').length;
}

async function validateAndPrepareManualOrder(
  env: Env,
  userId: string,
  body: ManualOrderRequestBody
) {
  const cfgRow = await env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?')
    .bind(userId)
    .first<UserBotConfigRow>();

  const rawMarket = body.marketType ?? cfgRow?.market_type ?? 'FUTURES';
  if (rawMarket !== 'FUTURES' && rawMarket !== 'SPOT') {
    return { ok: false as const, status: 400 as const, error: 'نوع بازار باید FUTURES یا SPOT باشد.' };
  }
  const marketType: MarketType = rawMarket;
  const rawOrderType = body.orderType ?? 'MARKET';
  if (rawOrderType !== 'MARKET' && rawOrderType !== 'LIMIT') {
    return { ok: false as const, status: 400 as const, error: 'نوع سفارش باید MARKET یا LIMIT باشد.' };
  }
  const orderType: 'MARKET' | 'LIMIT' = rawOrderType;

  let effectiveMarginMode: MarginMode = 'ISOLATED';
  if (body.marginMode !== undefined && body.marginMode !== null && String(body.marginMode).trim() !== '') {
    const mm = String(body.marginMode).trim().toUpperCase();
    if (mm !== 'ISOLATED' && mm !== 'CROSS') {
      return { ok: false as const, status: 400 as const, error: 'حالت مارجین باید ISOLATED یا CROSS باشد.' };
    }
    effectiveMarginMode = mm;
  }

  const cleanSymbol = String(body.symbol || '').trim().toUpperCase();
  if (!cleanSymbol || !/^[A-Z0-9_-]{3,24}$/.test(cleanSymbol) || (body.direction !== 'LONG' && body.direction !== 'SHORT')) {
    return { ok: false as const, status: 400 as const, error: 'نماد معتبر و جهت معامله (LONG/SHORT) الزامی است.' };
  }
  if (body.marginPct !== undefined && body.marginPct !== null) {
    const mp = Number(body.marginPct);
    if (!Number.isFinite(mp) || mp < 0.1 || mp > 100) {
      return { ok: false as const, status: 400 as const, error: 'درصد سرمایه درگیر باید بین ۰.۱٪ تا ۱۰۰٪ باشد.' };
    }
  }
  if (marketType === 'SPOT' && body.direction === 'SHORT') {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'در بازار اسپات امکان باز کردن پوزیشن Short مارجین وجود ندارد؛ فقط خرید (Buy / Long) یا بستن موجودی مجاز است.',
    };
  }

  const { adapter } = await resolveUserExchangeAdapter(env, userId, cfgRow?.trading_mode === 'PAPER' ? 'paper' : undefined);
  const [liveMarketRow, liveMarketPrice, spec] = await Promise.all([
    findMarketSpec('paper', cleanSymbol, undefined, marketType).catch(() => undefined),
    getCachedTickerPrice(adapter, cleanSymbol, 2500),
    adapter.getInstrumentSpec(cleanSymbol, marketType),
  ]);

  if (!liveMarketRow && !(liveMarketPrice > 0)) {
    return {
      ok: false as const,
      status: 400 as const,
      error: `نماد معاملاتی ${cleanSymbol} یافت نشد یا در حال حاضر غیرفعال است.`,
    };
  }

  const maxAllowedLev = marketType === 'SPOT' ? 1 : Math.max(1, Number(spec.maxLeverage || 100));

  let effectiveLeverage = 1;
  if (marketType === 'SPOT') {
    if (body.leverage !== undefined && body.leverage !== null) {
      const levNum = Number(body.leverage);
      if (!Number.isFinite(levNum) || levNum < 1 || levNum > 1) {
        return { ok: false as const, status: 400 as const, error: 'در بازار اسپات فقط اهرم ۱× مجاز است.' };
      }
    }
    effectiveLeverage = 1;
  } else {
    const rawLev = body.leverage === undefined || body.leverage === null ? 1 : Number(body.leverage);
    if (!Number.isFinite(rawLev) || rawLev < 1 || rawLev > maxAllowedLev) {
      return {
        ok: false as const,
        status: 400 as const,
        error: `اهرم انتخابی باید بین ۱× تا حداکثر مجاز نماد (${maxAllowedLev}×) باشد.`,
      };
    }
    effectiveLeverage = rawLev;
  }

  let refPx = 0;
  if (orderType === 'LIMIT') {
    const limPxNum = Number(body.limitPrice);
    if (!body.limitPrice || !Number.isFinite(limPxNum) || limPxNum <= 0) {
      return { ok: false as const, status: 400 as const, error: 'برای سفارش لیمیت، وارد کردن قیمت ورود معتبر الزامی است.' };
    }
    if (liveMarketPrice > 0) {
      const ratio = limPxNum / liveMarketPrice;
      if (ratio < 0.1 || ratio > 10) {
        return {
          ok: false as const,
          status: 400 as const,
          error: `قیمت سفارش لیمیت (${limPxNum}) فاصله غیرمنطقی با قیمت فعلی بازار (${liveMarketPrice}) دارد.`,
        };
      }
    }
    refPx = limPxNum;
  } else {
    refPx = liveMarketPrice;
    if (!(refPx > 0)) {
      const hintPx = Number(body.limitPrice || 0);
      if (Number.isFinite(hintPx) && hintPx > 0) refPx = hintPx;
    }
  }

  let resolvedStopLoss = String(body.stopLoss ?? '').trim();
  let resolvedTp1 = String(body.tp1 ?? '').trim();
  if (marketType === 'SPOT' && (!resolvedStopLoss || Number(resolvedStopLoss) <= 0 || !resolvedTp1 || Number(resolvedTp1) <= 0)) {
    if (refPx > 0) {
      const decs = refPx >= 1000 ? 2 : refPx >= 1 ? 4 : refPx >= 0.01 ? 5 : refPx >= 0.0001 ? 7 : 10;
      if (!resolvedStopLoss || Number(resolvedStopLoss) <= 0) resolvedStopLoss = (refPx * 0.9).toFixed(decs);
      if (!resolvedTp1 || Number(resolvedTp1) <= 0) resolvedTp1 = (refPx * 1.15).toFixed(decs);
    }
  }

  const slNum = Number(resolvedStopLoss);
  const tp1Num = Number(resolvedTp1);
  if (!Number.isFinite(slNum) || slNum <= 0 || !Number.isFinite(tp1Num) || tp1Num <= 0) {
    return {
      ok: false as const,
      status: 400 as const,
      error: `در سفارش ${orderType === 'LIMIT' ? 'لیمیت' : 'مارکت'} وارد کردن حد ضرر (SL) و تارگت ۱ (TP1) معتبر و مثبت الزامی است.`,
    };
  }

  // Validate price decimal precision / minimum tick size against instrument precision & anchor price
  const anchorPrice = liveMarketPrice > 0 ? liveMarketPrice : refPx;
  const maxAllowedDecimals =
    anchorPrice >= 1000
      ? Math.max(spec.quotePrecision || 2, 4)
      : anchorPrice >= 1
        ? Math.max(spec.quotePrecision || 4, 6)
        : Math.max(spec.quotePrecision || 6, 10);
  const minPriceStep = Math.pow(10, -maxAllowedDecimals);
  for (const [label, rawPrice, numPrice] of [
    ...(orderType === 'LIMIT' ? [['قیمت لیمیت', String(body.limitPrice ?? ''), refPx] as const] : []),
    ['حد ضرر (SL)', resolvedStopLoss, slNum] as const,
    ['تارگت ۱ (TP1)', resolvedTp1, tp1Num] as const,
    ...(body.tp2 && String(body.tp2).trim() ? [['TP2', String(body.tp2), Number(body.tp2)] as const] : []),
    ...(body.tp3 && String(body.tp3).trim() ? [['TP3', String(body.tp3), Number(body.tp3)] as const] : []),
  ]) {
    if (!Number.isFinite(numPrice) || numPrice < minPriceStep || countSignificantDecimals(rawPrice) > maxAllowedDecimals) {
      return {
        ok: false as const,
        status: 400 as const,
        error: `دقت اعشار ${label} (${rawPrice}) از حداقل تیک مجاز نماد ${cleanSymbol} (حداکثر ${maxAllowedDecimals} رقم اعشار) بیشتر یا غیرمنطقی است.`,
      };
    }
  }

  if (refPx > 0) {
    if (body.direction === 'LONG' && (slNum >= refPx || tp1Num <= refPx)) {
      return {
        ok: false as const,
        status: 400 as const,
        error: `در سفارش ${orderType === 'LIMIT' ? 'لیمیت' : 'مارکت'} LONG باید حد ضرر کمتر از قیمت ${orderType === 'LIMIT' ? 'لیمیت' : 'ورود'} (${refPx}) و TP1 بیشتر از آن باشد.`,
      };
    }
    if (body.direction === 'SHORT' && (slNum <= refPx || tp1Num >= refPx)) {
      return {
        ok: false as const,
        status: 400 as const,
        error: `در سفارش ${orderType === 'LIMIT' ? 'لیمیت' : 'مارکت'} SHORT باید حد ضرر بیشتر از قیمت ${orderType === 'LIMIT' ? 'لیمیت' : 'ورود'} (${refPx}) و TP1 کمتر از آن باشد.`,
      };
    }
    let prevTp = tp1Num;
    for (const [label, val] of [['TP2', body.tp2], ['TP3', body.tp3]] as const) {
      if (val !== undefined && String(val).trim() !== '') {
        const n = Number(val);
        if (!Number.isFinite(n) || n <= 0) {
          return { ok: false as const, status: 400 as const, error: `مقدار ${label} نامعتبر است.` };
        }
        if (body.direction === 'LONG' && (n <= refPx || n <= prevTp)) {
          return {
            ok: false as const,
            status: 400 as const,
            error: `در LONG مقدار ${label} باید بالاتر از قیمت ورود و تارگت قبلی (${prevTp}) باشد.`,
          };
        }
        if (body.direction === 'SHORT' && (n >= refPx || n >= prevTp)) {
          return {
            ok: false as const,
            status: 400 as const,
            error: `در SHORT مقدار ${label} باید پایین‌تر از قیمت ورود و تارگت قبلی (${prevTp}) باشد.`,
          };
        }
        prevTp = n;
      }
    }
  }

  const marginPct =
    body.marginPct !== undefined && body.marginPct !== null && Number.isFinite(Number(body.marginPct))
      ? Number(body.marginPct)
      : Number(cfgRow?.margin_pct ?? 10);

  return {
    ok: true as const,
    cfgRow,
    adapter,
    spec,
    maxAllowedLev,
    marketType,
    orderType,
    cleanSymbol,
    effectiveMarginMode,
    effectiveLeverage,
    marginPct,
    refPx,
    resolvedStopLoss,
    resolvedTp1,
  };
}

tradingRoutes.post('/orders/preview', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<ManualOrderRequestBody>();
  const prep = await validateAndPrepareManualOrder(c.env, user.id, body);
  if (!prep.ok) {
    return c.json({ ok: false, error: prep.error }, prep.status);
  }

  const activeRow = await c.env.DB.prepare(
    `SELECT provider FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
  ).bind(user.id).first<{ provider: ExchangeProviderId }>();

  const resolvedWallet = await resolveModeAwareWalletAndBalance(
    c.env,
    user.id,
    {
      trading_mode: (prep.cfgRow?.trading_mode as 'PAPER' | 'LIVE') ?? 'PAPER',
      market_type: prep.marketType,
      paper_balance: prep.cfgRow?.paper_balance ?? '10000',
    },
    activeRow?.provider
  );

  const freeBal = Number(resolvedWallet.balance.free || resolvedWallet.balance.total || 0);
  const effectiveModePreview = (prep.cfgRow?.trading_mode === 'LIVE' ? 'LIVE' : 'PAPER') as 'PAPER' | 'LIVE';
  const [capSummary, openStats] = await Promise.all([
    resolveUserCapitalSummary(
      c.env.DB,
      user.id,
      prep.cfgRow
        ? {
            trading_mode: effectiveModePreview,
            bot_budget_mode: prep.cfgRow.bot_budget_mode,
            bot_budget_usd: prep.cfgRow.bot_budget_usd,
            bot_budget_pct: prep.cfgRow.bot_budget_pct,
            paper_balance: prep.cfgRow.paper_balance,
            risk_profile_json: prep.cfgRow.risk_profile_json,
          }
        : { trading_mode: effectiveModePreview },
      resolvedWallet.balance
    ),
    c.env.DB.prepare(
      `SELECT COUNT(*) as cnt FROM trades WHERE user_id = ? AND status = 'OPEN' AND mode = ?`
    ).bind(user.id, effectiveModePreview).first<{ cnt: number }>(),
  ]);
  const unreservedFree = Math.max(0, freeBal - capSummary.pendingReservedUsd);

  const botConfig = prep.cfgRow
    ? rowToBotConfig(prep.cfgRow)
    : rowToBotConfig({
        user_id: user.id,
        bot_state: 'RUNNING_PAPER',
        trading_mode: 'PAPER',
        market_type: prep.marketType,
        margin_pct: prep.marginPct,
        max_leverage: prep.maxAllowedLev,
      } as UserBotConfigRow);
  botConfig.marketType = prep.marketType;
  botConfig.marginPct = prep.marginPct;

  const decision = evaluateRiskGates({
    botState: 'RUNNING_PAPER',
    config: botConfig,
    signal: {
      symbol: prep.cleanSymbol,
      direction: body.direction,
      timeframe: (body.timeframe || '15m') as Timeframe,
      price: String(prep.refPx > 0 ? prep.refPx : (body.limitPrice || '0')),
      stopLoss: prep.resolvedStopLoss,
      tp1: prep.resolvedTp1,
      tp2: body.tp2,
      tp3: body.tp3,
      leverage: prep.effectiveLeverage,
    },
    availableBalance: String(unreservedFree),
    equity: String(capSummary.walletTotalUsd),
    todayRealizedPnl: '0',
    openPositionsCount: openStats?.cnt ?? 0,
    instrument: prep.spec,
    effectiveCapitalUsd: capSummary.effectiveCapitalUsd,
    usedBotMarginUsd: capSummary.usedMarginUsd,
    manualConfirmed: true,
  });

  const entryPx = prep.refPx > 0 ? prep.refPx : Number(body.limitPrice || 0);
  const slPx = Number(prep.resolvedStopLoss);
  const tp1Px = Number(prep.resolvedTp1);
  const riskDist = Math.abs(entryPx - slPx);
  const rewardDist = Math.abs(tp1Px - entryPx);
  const rrRatio = riskDist > 0 ? Number((rewardDist / riskDist).toFixed(2)) : 0;
  const pxDecs = entryPx >= 1000 ? 2 : entryPx >= 1 ? 4 : Math.max(4, prep.spec.quotePrecision || 4);
  const estLiqPx =
    prep.marketType === 'SPOT' || prep.effectiveLeverage <= 1 || entryPx <= 0
      ? null
      : body.direction === 'LONG'
        ? Number((entryPx * (1 - 0.9 / prep.effectiveLeverage)).toFixed(pxDecs))
        : Number((entryPx * (1 + 0.9 / prep.effectiveLeverage)).toFixed(pxDecs));

  const notionalUsd = round4(entryPx * Number(decision.quantity || 0));
  const estimatedEntryFeeUsd = round4(notionalUsd * PAPER_EXCHANGE_EXEC_FEE_RATE);
  const estimatedExitFeeUsd = round4(notionalUsd * PAPER_EXCHANGE_EXEC_FEE_RATE);
  const estimatedFeesUsd = round4(estimatedEntryFeeUsd + estimatedExitFeeUsd);
  const feeNoticeFa =
    effectiveModePreview === 'PAPER'
      ? 'کارمزد سرویس دلارینو: ۰٪ (رایگان) · کارمزد شبیه‌سازی‌شده اجرای صرافی: ۰.۰۵٪ ورود + ۰.۰۵٪ خروج'
      : 'کارمزد سرویس دلارینو: ۳ سود اول ۰٪ (سپس ۳٪ از سود خالص) + کارمزد استاندارد صرافی';
  const feeNoticeEn =
    effectiveModePreview === 'PAPER'
      ? 'Dollarino Service Fee: 0% · Simulated Exchange Execution Fee: 0.05% entry + 0.05% exit'
      : 'Dollarino Service Fee: First 3 wins 0% (then 3% net profit) + standard exchange fee';

  const previewVersion = `pv_${Date.now()}`;
  const previewMarginUsd = Number(decision.marginUsed || 0);
  const setupHash = await computeLockedSetupHash(
    {
      symbol: prep.cleanSymbol,
      direction: body.direction,
      timeframe: String(body.timeframe || '15m'),
      price: body.lockedEntryPrice ? String(body.lockedEntryPrice) : String(entryPx),
      stopLoss: prep.resolvedStopLoss,
      tp1: prep.resolvedTp1,
      tp2: body.tp2 ? String(body.tp2) : null,
      tp3: body.tp3 ? String(body.tp3) : null,
      leverage: decision.effectiveLeverage,
      tradingMode: effectiveModePreview,
      marketType: prep.marketType,
      marginPct: prep.marginPct,
      marginUsd: previewMarginUsd,
      estimatedFeesUsd,
      scannerVersion: body.scannerVersion ?? DOLLARINO_VERSION,
    },
    body.setupTimestamp ?? null
  );

  return c.json({
    ok: true,
    preview: {
      symbol: prep.cleanSymbol,
      tradingMode: effectiveModePreview,
      marketType: prep.marketType,
      orderType: prep.orderType,
      direction: body.direction,
      marginMode: prep.effectiveMarginMode,
      referencePrice: entryPx,
      marginPct: prep.marginPct,
      marginUsd: previewMarginUsd,
      notionalUsd,
      quantity: decision.quantity,
      leverage: decision.effectiveLeverage,
      maxLeverage: prep.maxAllowedLev,
      stopLoss: prep.resolvedStopLoss,
      tp1: prep.resolvedTp1,
      tp2: body.tp2 ? String(body.tp2) : null,
      tp3: body.tp3 ? String(body.tp3) : null,
      riskRewardRatio: rrRatio,
      estimatedLiquidationPrice: estLiqPx,
      serviceFeeRatePct: 0,
      serviceFeeUsd: 0,
      exchangeFeeRatePctPerSide: 0.05,
      exchangeFeeRoundtripPct: 0.1,
      estimatedEntryFeeUsd,
      estimatedExitFeeUsd,
      estimatedFeesUsd,
      feeNoticeFa,
      feeNoticeEn,
      availableBalanceUsd: Number(unreservedFree.toFixed(2)),
      effectiveCapitalUsd: Number(capSummary.effectiveCapitalUsd.toFixed(2)),
      approved: decision.approved,
      reasonMessage: decision.reasonMessage,
      previewVersion,
      setupHash,
    },
  });
});

tradingRoutes.post('/orders/manual', async (c) => {
  const user = c.get('user');
  const isPrivileged = user.role === 'owner' || user.role === 'admin';
  const rl = await enforceRateLimit(c.env, `order:${user.id}`, 30, 60, { bypass: isPrivileged });
  if (!rl.allowed) {
    return c.json({ ok: false, error: `تعداد سفارش‌ها زیاد است. لطفاً ${rl.retryAfterSec} ثانیه صبر کنید.` }, 429);
  }
  const onboardingGate = await checkPreTradeOnboardingGate(c.env.DB, user.id);
  if (!onboardingGate.ok) {
    return c.json({ ok: false, error: onboardingGate.error, code: onboardingGate.code }, 403);
  }
  const body = await c.req.json<ManualOrderRequestBody>();
  const prep = await validateAndPrepareManualOrder(c.env, user.id, body);
  if (!prep.ok) {
    return c.json({ ok: false, error: prep.error }, prep.status);
  }

  const {
    cfgRow,
    marketType,
    orderType,
    cleanSymbol,
    effectiveMarginMode,
    effectiveLeverage,
    marginPct,
    resolvedStopLoss,
    resolvedTp1,
  } = prep;

  if (body.marginMode && marketType === 'FUTURES') {
    await c.env.DB.prepare(`UPDATE bot_configs SET margin_mode = ? WHERE user_id = ?`).bind(effectiveMarginMode, user.id).run().catch(() => {});
  }

  if (orderType === 'LIMIT') {
    const limPxNum = Number(body.limitPrice);
    const activeRow = await c.env.DB.prepare(
      `SELECT provider FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
    ).bind(user.id).first<{ provider: ExchangeProviderId }>();

    if (cfgRow?.trading_mode === 'LIVE') {
      const feeCheck = await checkLiveFeeEnforcement(c.env.DB, user.id);
      if (!feeCheck.allowed) {
        return c.json(
          {
            ok: false,
            code: 'FEE_SETTLEMENT_REQUIRED',
            error: 'باز کردن سفارش جدید واقعی تا تسویه کارمزد ۳٪ سود متوقف است (پوزیشن‌های باز همچنان مدیریت می‌شوند).',
          },
          403
        );
      }
      const liveVer = await enforceLiveVerificationOrFail(c.env, user.id);
      if (!liveVer.ok) {
        return c.json({ ok: false, error: liveVer.errorFa, code: liveVer.code, verification: liveVer.status }, 403);
      }
    }

    const limitOutcome = await runWithUserExecutionLock(user.id, async () => {
      const freshCfg =
        (await c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?').bind(user.id).first<UserBotConfigRow>().catch(() => null)) ??
        cfgRow;
      const effectiveModeLimit = (freshCfg?.trading_mode === 'LIVE' ? 'LIVE' : 'PAPER') as 'PAPER' | 'LIVE';

      const resolvedWallet = await resolveModeAwareWalletAndBalance(
        c.env,
        user.id,
        {
          trading_mode: effectiveModeLimit,
          market_type: marketType,
          paper_balance: freshCfg?.paper_balance ?? '10000',
        },
        activeRow?.provider
      );

      if (effectiveModeLimit === 'LIVE' && resolvedWallet.provider === 'trustwallet') {
        return {
          status: 400 as const,
          body: {
            ok: false,
            code: 'AGENT_KEY_REQUIRED',
            error:
              'برای ثبت سفارش لیمیت خودکار روی حساب واقعی (LIVE)، ابتدا در تب DEX / Trust Wallet دکمه «⚡ تایید ۱-کلیکی Hyperliquid (ApproveAgent)» را تایید کنید یا حساب صرافی متصل نمایید.',
          },
        };
      }

      const [capSummary, openStats] = await Promise.all([
        resolveUserCapitalSummary(
          c.env.DB,
          user.id,
          freshCfg
            ? {
                trading_mode: effectiveModeLimit,
                bot_budget_mode: freshCfg.bot_budget_mode,
                bot_budget_usd: freshCfg.bot_budget_usd,
                bot_budget_pct: freshCfg.bot_budget_pct,
                paper_balance: freshCfg.paper_balance,
                risk_profile_json: freshCfg.risk_profile_json,
              }
            : { trading_mode: effectiveModeLimit },
          resolvedWallet.balance
        ),
        c.env.DB.prepare(
          `SELECT COUNT(*) as cnt FROM trades WHERE user_id = ? AND status = 'OPEN' AND mode = ?`
        ).bind(user.id, effectiveModeLimit).first<{ cnt: number }>(),
      ]);

      const rawFree = Number(resolvedWallet.balance.free || resolvedWallet.balance.total || 0);
      const unreservedFree = Math.max(0, rawFree - capSummary.pendingReservedUsd);
      if (!Number.isFinite(capSummary.remainingBudgetUsd) || capSummary.remainingBudgetUsd <= 0) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            code: 'BOT_BUDGET_CAP_REACHED',
            error: `سقف سرمایه سراسری ربات ($${capSummary.effectiveCapitalUsd.toFixed(2)}) با مارجین قفل/رزروشده ($${capSummary.usedMarginUsd.toFixed(2)}) پر شده است و بودجه آزادی برای سفارش لیمیت باقی نمانده.`,
          },
        };
      }

      const botConfig = freshCfg
        ? rowToBotConfig(freshCfg)
        : rowToBotConfig({
            user_id: user.id,
            bot_state: 'RUNNING_PAPER',
            trading_mode: 'PAPER',
            market_type: marketType,
            margin_pct: marginPct,
            max_leverage: prep.maxAllowedLev,
          } as UserBotConfigRow);
      botConfig.marketType = marketType;
      botConfig.marginPct = marginPct;

      const decision = evaluateRiskGates({
        botState: 'RUNNING_PAPER',
        config: botConfig,
        signal: {
          symbol: cleanSymbol,
          direction: body.direction,
          timeframe: (body.timeframe || '15m') as Timeframe,
          price: String(limPxNum),
          stopLoss: resolvedStopLoss,
          tp1: resolvedTp1,
          tp2: body.tp2,
          tp3: body.tp3,
          leverage: effectiveLeverage,
        },
        availableBalance: String(unreservedFree),
        equity: String(capSummary.walletTotalUsd),
        todayRealizedPnl: '0',
        openPositionsCount: openStats?.cnt ?? 0,
        instrument: prep.spec,
        effectiveCapitalUsd: capSummary.effectiveCapitalUsd,
        usedBotMarginUsd: capSummary.usedMarginUsd,
        manualConfirmed: true,
      });

      if (!decision.approved || Number(decision.quantity || 0) <= 0) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: decision.reasonMessage || 'سفارش لیمیت با قوانین مدیریت ریسک یا حداقل حجم صرافی هم‌خوانی ندارد.',
          },
        };
      }

      const requiredReserve = Number(decision.marginUsed || 0);
      if (requiredReserve > capSummary.remainingBudgetUsd + 0.01) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            code: 'BOT_BUDGET_CAP_REACHED',
            error: `مارجین موردنیاز سفارش لیمیت ($${requiredReserve.toFixed(2)}) از بودجه آزاد باقی‌مانده ($${capSummary.remainingBudgetUsd.toFixed(2)}) بیشتر است.`,
          },
        };
      }

      const qty = decision.quantity;
      const exProvider = effectiveModeLimit === 'PAPER' ? 'paper' : resolvedWallet.provider;
      const id = randomId('ord');
      await c.env.DB.prepare(
        `INSERT INTO pending_orders (id, user_id, mode, exchange_provider, symbol, strategy_key, direction, order_type, market_type, margin_pct, margin_mode, price, quantity, leverage, stop_loss, tp1, tp2, tp3)
         VALUES (?, ?, ?, ?, ?, 'manual_limit', ?, 'LIMIT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        user.id,
        effectiveModeLimit,
        exProvider,
        cleanSymbol,
        body.direction,
        marketType,
        marginPct,
        effectiveMarginMode,
        String(body.limitPrice).trim(),
        qty,
        decision.effectiveLeverage,
        resolvedStopLoss,
        resolvedTp1,
        body.tp2 ?? null,
        body.tp3 ?? null
      ).run();

      const doId = c.env.TRADING_BOT_DO.idFromName('global-coordinator');
      await c.env.TRADING_BOT_DO.get(doId).fetch('https://do/start').catch(() => {});

      invalidateLiveTicksCache(c.env.DB, user.id);
      await logAudit(c.env.DB, user.id, 'ORDER', 'INFO', `Queued ${marketType} LIMIT ${body.direction} ${cleanSymbol} @ ${body.limitPrice} (${marginPct}%)`, cleanSymbol);
      return { status: 200 as const, body: { ok: true, pendingOrderId: id } };
    });

    return c.json(limitOutcome.body, limitOutcome.status);
  }

  const execRes = await executeSignalForUser(
    c.env,
    user.id,
    {
      symbol: cleanSymbol,
      direction: body.direction,
      timeframe: body.timeframe || '15m',
      price: body.limitPrice || '0',
      stopLoss: resolvedStopLoss,
      leverage: effectiveLeverage,
      tp1: resolvedTp1,
      tp2: body.tp2,
      tp3: body.tp3,
    },
    {
      forceBypassState: true,
      manualConfirmed: true,
      strategyKey: 'manual_terminal',
      marketType,
      orderType: 'MARKET',
      marginPctOverride: marginPct,
    }
  );
  if (!execRes.ok) {
    return c.json(execRes, 400);
  }
  invalidateLiveTicksCache(c.env.DB, user.id);
  return c.json(execRes);
});

tradingRoutes.delete('/pending/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const changes = await runWithUserExecutionLock(user.id, async () => {
    const res = await c.env.DB.prepare(
      `UPDATE pending_orders SET status = 'CANCELLED' WHERE id = ? AND user_id = ? AND status = 'PENDING'`
    ).bind(id, user.id).run();
    return Number(res.meta?.changes ?? 0);
  });
  if (changes < 1) {
    return c.json({ error: 'Pending order not found or already processed' }, 404);
  }
  invalidateLiveTicksCache(c.env.DB, user.id);
  await logAudit(c.env.DB, user.id, 'ORDER', 'INFO', `Cancelled pending LIMIT order ${id}`).catch(() => {});
  return c.json({ ok: true });
});

tradingRoutes.post('/signals/execute', async (c) => {
  const user = c.get('user');
  const onboardingGate = await checkPreTradeOnboardingGate(c.env.DB, user.id);
  if (!onboardingGate.ok) {
    return c.json({ error: onboardingGate.error, code: onboardingGate.code }, 403);
  }
  const body = await c.req.json<{
    rawText?: string;
    signal?: Record<string, unknown>;
    executeNow?: boolean;
    source?: 'copytrade' | 'scanner';
    lockedSetup?: {
      setupTimestamp?: number | null;
      barsAgo?: number | null;
      setupHash?: string | null;
      allowStale?: boolean;
      staleConsentAccepted?: boolean;
      maxAgeSec?: number;
      expectedEntryPrice?: string | null;
      expectedStopLoss?: string | null;
      expectedTp1?: string | null;
      expectedTp2?: string | null;
      expectedTp3?: string | null;
      expectedLeverage?: number | null;
      tradingMode?: 'PAPER' | 'LIVE' | null;
      marketType?: 'SPOT' | 'FUTURES' | null;
      marginPct?: number | null;
      marginUsd?: number | null;
      estimatedFeesUsd?: number | null;
      previewVersion?: string | null;
      scannerVersion?: string | null;
    } | null;
  }>();
  const parsed = parseDollarinoSignal(body.signal ?? body.rawText ?? '');
  if (!parsed) return c.json({ error: 'Could not parse valid Dollarino signal' }, 400);

  const cfgRow = await c.env.DB.prepare(
    `SELECT * FROM bot_configs WHERE user_id = ?`
  )
    .bind(user.id)
    .first<UserBotConfigRow>();

  const liveMode: 'PAPER' | 'LIVE' = cfgRow?.trading_mode === 'LIVE' ? 'LIVE' : 'PAPER';
  const liveMarketType: 'SPOT' | 'FUTURES' = cfgRow?.market_type === 'SPOT' ? 'SPOT' : 'FUTURES';
  const liveMarginPct = Math.max(0.1, Math.min(100, Number(cfgRow?.margin_pct ?? 50)));

  if (body.lockedSetup) {
    const ls = body.lockedSetup;
    const sameOptNum = (a?: string | number | null, b?: string | number | null) => {
      const sa = String(a ?? '').trim();
      const sb = String(b ?? '').trim();
      if (!sa && !sb) return true;
      if (!sa || !sb) return false;
      const na = Number(sa);
      const nb = Number(sb);
      if (Number.isFinite(na) && Number.isFinite(nb)) return Math.abs(na - nb) <= 1e-8;
      return sa === sb;
    };

    const modeMismatch = Boolean(ls.tradingMode && String(ls.tradingMode).toUpperCase() !== liveMode);
    const marketMismatch = Boolean(ls.marketType && String(ls.marketType).toUpperCase() !== liveMarketType);
    const marginPctMismatch =
      ls.marginPct !== undefined &&
      ls.marginPct !== null &&
      Math.abs(Number(ls.marginPct) - liveMarginPct) > 0.05;

    // Live account capital snapshot to ensure balance/budget changes invalidate stale previews
    const activeConn = await c.env.DB.prepare(
      `SELECT provider FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(user.id)
      .first<{ provider: ExchangeProviderId }>();
    const resolvedWallet = await resolveModeAwareWalletAndBalance(
      c.env,
      user.id,
      {
        trading_mode: liveMode,
        market_type: liveMarketType,
        paper_balance: cfgRow?.paper_balance ?? '10000',
      },
      activeConn?.provider
    );
    const [capSummary, openStats] = await Promise.all([
      resolveUserCapitalSummary(
        c.env.DB,
        user.id,
        cfgRow
          ? {
              trading_mode: liveMode,
              bot_budget_mode: cfgRow.bot_budget_mode,
              bot_budget_usd: cfgRow.bot_budget_usd,
              bot_budget_pct: cfgRow.bot_budget_pct,
              paper_balance: cfgRow.paper_balance,
              risk_profile_json: cfgRow.risk_profile_json,
            }
          : { trading_mode: liveMode },
        resolvedWallet.balance
      ),
      c.env.DB.prepare(
        `SELECT COUNT(*) as cnt FROM trades WHERE user_id = ? AND status = 'OPEN' AND mode = ?`
      )
        .bind(user.id, liveMode)
        .first<{ cnt: number }>(),
    ]);
    const freeBal = Number(resolvedWallet.balance.free || resolvedWallet.balance.total || 0);
    const unreservedFree = Math.max(0, freeBal - capSummary.pendingReservedUsd);
    const botCfgForCheck = cfgRow
      ? rowToBotConfig(cfgRow)
      : rowToBotConfig({
          user_id: user.id,
          bot_state: 'RUNNING_PAPER',
          trading_mode: liveMode,
          market_type: liveMarketType,
          margin_pct: liveMarginPct,
          max_leverage: 5,
        } as UserBotConfigRow);
    const entryNum = Number(parsed.price || 0);
    const pxDec = entryNum >= 1000 ? 2 : entryNum >= 1 ? 4 : 6;
    const liveEval = evaluateRiskGates({
      botState: 'RUNNING_PAPER',
      config: botCfgForCheck,
      signal: parsed,
      availableBalance: String(unreservedFree),
      equity: String(capSummary.walletTotalUsd),
      todayRealizedPnl: '0',
      openPositionsCount: openStats?.cnt ?? 0,
      instrument: {
        symbol: parsed.symbol,
        basePrecision: 4,
        quotePrecision: pxDec,
        minTradeVolume: '0.0001',
        maxMarketVolume: '1000000',
        minLeverage: 1,
        maxLeverage: Math.max(1, Number(cfgRow?.max_leverage ?? 50)),
        status: 'OPEN',
      },
      effectiveCapitalUsd: capSummary.effectiveCapitalUsd,
      usedBotMarginUsd: capSummary.usedMarginUsd,
      manualConfirmed: true,
    });
    const liveMarginUsd = Number(liveEval.marginUsed || 0);
    const liveEstNotional = round4(entryNum * Number(liveEval.quantity || 0));
    const liveEstFees = round4(liveEstNotional * PAPER_EXCHANGE_EXEC_FEE_RATE * 2);

    const marginUsdMismatch =
      ls.marginUsd !== undefined &&
      ls.marginUsd !== null &&
      Math.abs(liveMarginUsd - Number(ls.marginUsd)) > Math.max(0.5, Number(ls.marginUsd) * 0.02);
    const feesMismatch =
      ls.estimatedFeesUsd !== undefined &&
      ls.estimatedFeesUsd !== null &&
      Math.abs(liveEstFees - Number(ls.estimatedFeesUsd)) > Math.max(0.25, Number(ls.estimatedFeesUsd) * 0.05);

    const currentHash = await computeLockedSetupHash(
      {
        ...parsed,
        tradingMode: ls.tradingMode ?? liveMode,
        marketType: ls.marketType ?? liveMarketType,
        marginPct: ls.marginPct ?? liveMarginPct,
        marginUsd: ls.marginUsd ?? liveMarginUsd,
        estimatedFeesUsd: ls.estimatedFeesUsd ?? liveEstFees,
        scannerVersion: ls.scannerVersion ?? DOLLARINO_VERSION,
      },
      ls.setupTimestamp ?? null
    );
    const fieldMismatch =
      (ls.setupHash && ls.setupHash !== currentHash) ||
      (ls.expectedStopLoss && !sameOptNum(ls.expectedStopLoss, parsed.stopLoss)) ||
      (ls.expectedEntryPrice && !sameOptNum(ls.expectedEntryPrice, parsed.price)) ||
      (ls.expectedTp1 !== undefined && ls.expectedTp1 !== null && !sameOptNum(ls.expectedTp1, parsed.tp1)) ||
      (ls.expectedTp2 !== undefined && !sameOptNum(ls.expectedTp2, parsed.tp2)) ||
      (ls.expectedTp3 !== undefined && !sameOptNum(ls.expectedTp3, parsed.tp3)) ||
      (ls.expectedLeverage !== undefined &&
        ls.expectedLeverage !== null &&
        Math.round(Number(ls.expectedLeverage)) !== Math.round(Number(parsed.leverage)));

    if (modeMismatch || marketMismatch || marginPctMismatch || marginUsdMismatch || feesMismatch || fieldMismatch) {
      return c.json(
        {
          ok: false,
          code: 'SETUP_CHANGED_CONFIRM_REQUIRED',
          error: 'جزئیات ستاپ یا تنظیمات حساب پس از بازبینی تغییر کرده است؛ لطفاً قبل از اجرا مجدداً بازبینی و تایید کنید.',
          currentHash,
          changed: {
            modeMismatch,
            marketMismatch,
            marginPctMismatch,
            marginUsdMismatch,
            feesMismatch,
            fieldMismatch,
          },
        },
        409
      );
    }
  }

  if (body.source === 'scanner' && body.executeNow !== false) {
    const tfSecMap: Record<string, number> = {
      '1m': 60,
      '3m': 180,
      '5m': 300,
      '15m': 900,
      '30m': 1800,
      '1h': 3600,
      '2h': 7200,
      '4h': 14400,
      '1d': 86400,
      '1w': 604800,
    };
    const tfSec = tfSecMap[parsed.timeframe] ?? 900;
    const maxAgeSec = Math.max(60, Number(body.lockedSetup?.maxAgeSec || Math.max(900, tfSec * 3)));
    const setupTs = Number(body.lockedSetup?.setupTimestamp || 0);
    const ageSec = setupTs > 0 ? Math.max(0, Math.floor((Date.now() - setupTs) / 1000)) : 0;
    const barsAgo = Number(body.lockedSetup?.barsAgo ?? 0);

    const m24 = await fetchPublicMarket24h(parsed.symbol).catch(() => null);
    const livePx = Number(m24?.lastPrice || 0);
    const entryPx = Number(parsed.price || 0);
    const slPx = Number(parsed.stopLoss || 0);

    if (livePx > 0 && slPx > 0) {
      const slBroken = parsed.direction === 'LONG' ? livePx <= slPx : livePx >= slPx;
      if (slBroken) {
        return c.json(
          {
            ok: false,
            code: 'STALE_SIGNAL_INVALIDATED',
            error: `حد ضرر ستاپ (${slPx}) در قیمت زنده بازار (${livePx}) نقض شده و قابل اجرا نیست.`,
            details: { livePrice: livePx, stopLoss: slPx, ageSec, barsAgo },
          },
          409
        );
      }
    }

    const driftPct = livePx > 0 && entryPx > 0 ? Math.abs(livePx - entryPx) / entryPx : 0;
    const isStale = (setupTs > 0 && ageSec > maxAgeSec) || barsAgo > 2 || driftPct > 0.015;
    const hasExplicitStaleConsent = Boolean(body.lockedSetup?.allowStale && body.lockedSetup?.staleConsentAccepted === true);
    if (isStale && !hasExplicitStaleConsent) {
      return c.json(
        {
          ok: false,
          code: 'STALE_SIGNAL_REVALIDATION_REQUIRED',
          error: 'این ستاپ اسکنر قدیمی شده یا قیمت بازار فاصله گرفته است؛ پیش از اجرا بازبینی مجدد و تایید صریح لازم است.',
          details: {
            ageSec,
            maxAgeSec,
            barsAgo,
            livePrice: livePx > 0 ? livePx : null,
            entryPrice: entryPx,
            driftPct: round4(driftPct * 100),
          },
        },
        409
      );
    }
  }

  const formatted = formatDollarinoSignal(parsed);
  const sigId = randomId('sig');
  const sigSource = body.source === 'scanner' ? 'strategy_scanner' : 'manual_test';
  await c.env.DB.prepare(
    `INSERT INTO signals (id, user_id, source, symbol, direction, timeframe, price, stop_loss, leverage, tp1, tp2, tp3, sl_pct, tp1_pct, tp2_pct, tp3_pct, raw_text, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW')`
  ).bind(
    sigId,
    user.id,
    sigSource,
    parsed.symbol,
    parsed.direction,
    parsed.timeframe,
    parsed.price,
    parsed.stopLoss,
    parsed.leverage,
    parsed.tp1,
    parsed.tp2 ?? null,
    parsed.tp3 ?? null,
    parsed.slPct ?? null,
    parsed.tp1Pct ?? null,
    parsed.tp2Pct ?? null,
    parsed.tp3Pct ?? null,
    formatted
  ).run();

  if (body.executeNow === false) {
    return c.json({ ok: true, signalId: sigId, parsed, formatted });
  }

  const execRes = await executeSignalForUser(c.env, user.id, parsed, {
    signalId: sigId,
    forceBypassState: true,
    manualConfirmed: true,
    strategyKey: body.source === 'scanner' ? 'scanner_signal' : 'manual_signal',
    marginPctOverride: body.lockedSetup?.marginPct ?? undefined,
  });

  if (execRes.ok) {
    await c.env.DB.prepare(`UPDATE signals SET status = 'EXECUTED' WHERE id = ?`).bind(sigId).run();
  }
  return c.json({ ok: execRes.ok, signalId: sigId, tradeId: execRes.tradeId, error: execRes.error, formatted });
});

tradingRoutes.post('/signals/:id/confirm', async (c) => {
  const user = c.get('user');
  const sigId = c.req.param('id');
  const sig = await c.env.DB.prepare(
    `SELECT id, user_id, source, symbol, direction, timeframe, price, stop_loss, leverage, tp1, tp2, tp3, sl_pct, tp1_pct, tp2_pct, tp3_pct, raw_text, status
     FROM signals WHERE id = ? AND user_id = ?`
  )
    .bind(sigId, user.id)
    .first<{
      id: string;
      user_id: string;
      source: string;
      symbol: string;
      direction: Direction;
      timeframe: string;
      price: string;
      stop_loss: string;
      leverage: number;
      tp1: string;
      tp2: string | null;
      tp3: string | null;
      sl_pct: string | null;
      tp1_pct: string | null;
      tp2_pct: string | null;
      tp3_pct: string | null;
      raw_text: string;
      status: string;
    }>();

  if (!sig) return c.json({ ok: false, error: 'سیگنال در انتظار تایید پیدا نشد.' }, 404);
  if (sig.status === 'EXECUTED') {
    return c.json({ ok: true, alreadyExecuted: true, signalId: sig.id });
  }
  if (sig.status !== 'PENDING_CONFIRM' && sig.status !== 'NEW') {
    return c.json({ ok: false, error: `این سیگنال قبلاً در وضعیت ${sig.status} قرار گرفته است.` }, 409);
  }

  const onboardingGate = await checkPreTradeOnboardingGate(c.env.DB, user.id);
  if (!onboardingGate.ok) {
    return c.json({ ok: false, error: onboardingGate.error, code: onboardingGate.code }, 403);
  }

  if (sig.source === 'sniper_pending' || sig.source.startsWith('sniper:')) {
    const [, chainRaw, tokenAddrRaw] = sig.source.split(':');
    const cfg = await c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?')
      .bind(user.id)
      .first<UserBotConfigRow>();
    if (!cfg) {
      return c.json({ ok: false, error: 'تنظیمات ربات یافت نشد.' }, 404);
    }
    const chainId = normalizeDexChainId(chainRaw || 'solana');
    const tokenAddress = (tokenAddrRaw || '').trim();
    const verified = await verifyAndResolveSniperCandidateForExecution({
      env: c.env,
      userId: user.id,
      cfg,
      clientCandidate: {
        chainId,
        tokenAddress,
        symbol: sig.symbol,
        priceUsd: Number(sig.price),
      },
      strictSafetySourceRequired: true,
      strictPairAddress: false,
    });
    if (!verified.ok || !verified.candidate) {
      await c.env.DB.prepare(`UPDATE signals SET status = 'FAILED' WHERE id = ? AND user_id = ?`).bind(sig.id, user.id).run().catch(() => {});
      return c.json({ ok: false, error: verified.error || 'توکن از اعتبارسنجی سرور عبور نکرد.', code: verified.code, signalId: sig.id }, 400);
    }
    const claim = await c.env.DB.prepare(
      `UPDATE signals SET status = 'CONFIRMING' WHERE id = ? AND user_id = ? AND status IN ('PENDING_CONFIRM', 'NEW')`
    ).bind(sig.id, user.id).run();
    if (!claim.meta?.changes || claim.meta.changes < 1) {
      return c.json({ ok: false, error: 'سیگنال قبلاً پردازش شده است.' }, 409);
    }
    const sniperRes = await executeSniperBuyForCandidate({
      env: c.env,
      userId: user.id,
      cfg,
      bypassDedupe: true,
      pick: verified.candidate,
    });
    await c.env.DB.prepare(`UPDATE signals SET status = ? WHERE id = ?`)
      .bind(sniperRes.ok ? 'EXECUTED' : 'FAILED', sig.id)
      .run();
    invalidateLiveTicksCache(c.env.DB, user.id);
    if (!sniperRes.ok) {
      return c.json({ ok: false, error: sniperRes.reason || 'اجرای اسنایپر ناموفق بود.', signalId: sig.id }, 400);
    }
    return c.json({ ok: true, signalId: sig.id, tradeId: sniperRes.tradeId, kind: 'SNIPER' });
  }

  const parsed = parseDollarinoSignal(sig.raw_text) ?? {
    symbol: sig.symbol,
    direction: sig.direction,
    timeframe: sig.timeframe as Timeframe,
    price: sig.price,
    stopLoss: sig.stop_loss,
    leverage: Number(sig.leverage || 5),
    tp1: sig.tp1,
    tp2: sig.tp2 ?? undefined,
    tp3: sig.tp3 ?? undefined,
    slPct: sig.sl_pct ?? undefined,
    tp1Pct: sig.tp1_pct ?? undefined,
    tp2Pct: sig.tp2_pct ?? undefined,
    tp3Pct: sig.tp3_pct ?? undefined,
  };

  const claim = await c.env.DB.prepare(
    `UPDATE signals SET status = 'CONFIRMING' WHERE id = ? AND user_id = ? AND status IN ('PENDING_CONFIRM', 'NEW')`
  ).bind(sig.id, user.id).run();
  if (!claim.meta?.changes || claim.meta.changes < 1) {
    return c.json({ ok: false, error: 'این سیگنال قبلاً پردازش شده است.' }, 409);
  }

  const execRes = await executeSignalForUser(c.env, user.id, parsed, {
    signalId: sig.id,
    strategyKey: sig.source || 'manual_confirm',
    forceBypassState: true,
    manualConfirmed: true,
  });

  await c.env.DB.prepare(`UPDATE signals SET status = ? WHERE id = ?`)
    .bind(execRes.ok ? 'EXECUTED' : 'FAILED', sig.id)
    .run();
  invalidateLiveTicksCache(c.env.DB, user.id);

  if (!execRes.ok) {
    return c.json({ ok: false, error: execRes.error || 'اجرای معامله ناموفق بود.', signalId: sig.id }, 400);
  }
  return c.json({ ok: true, signalId: sig.id, tradeId: execRes.tradeId, kind: 'TRADE' });
});

tradingRoutes.post('/signals/:id/dismiss', async (c) => {
  const user = c.get('user');
  const sigId = c.req.param('id');
  const upd = await c.env.DB.prepare(
    `UPDATE signals SET status = 'DISMISSED' WHERE id = ? AND user_id = ? AND status IN ('PENDING_CONFIRM', 'NEW')`
  )
    .bind(sigId, user.id)
    .run();
  if (!upd.meta?.changes || upd.meta.changes < 1) {
    return c.json({ ok: false, error: 'سیگنال قابل رد کردن پیدا نشد.' }, 404);
  }
  invalidateLiveTicksCache(c.env.DB, user.id);
  return c.json({ ok: true, signalId: sigId, status: 'DISMISSED' });
});

const ALLOWED_KLINE_TIMEFRAMES = new Set(['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d', '1w']);

tradingRoutes.get('/market/klines', async (c) => {
  const user = c.get('user');
  const symbol = normalizeCanonicalSymbol(c.req.query('symbol') || 'BTCUSDT');
  const rawTf = (c.req.query('timeframe') || '15m').trim();
  if (!ALLOWED_KLINE_TIMEFRAMES.has(rawTf)) {
    return c.json({ ok: false, error: 'تایم‌فریم نامعتبر است. مقادیر مجاز: 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 1d, 1w' }, 400);
  }
  if (!/^[A-Z0-9_-]{3,24}$/.test(symbol)) {
    return c.json({ ok: false, error: 'فرمت نماد معاملاتی نامعتبر است.' }, 400);
  }
  const timeframe = rawTf as Timeframe;
  const limit = Math.min(1200, Math.max(30, Number(c.req.query('limit') || 200)));
  const { adapter } = await resolveUserExchangeAdapter(c.env, user.id, 'paper');
  const [rawCandles, ticker, orderBook] = await Promise.all([
    adapter.getKlines(symbol, timeframe, limit),
    adapter.getTickerPrice(symbol),
    adapter.getOrderBook(symbol, 15),
  ]);
  const candles = sanitizeCandlesOHLC(rawCandles);
  if (candles.length === 0 && !(Number(ticker) > 0)) {
    return c.json({ ok: false, error: `نماد معاملاتی ${symbol} یافت نشد.` }, 404);
  }
  return c.json({ symbol, timeframe, ticker, candles, orderBook });
});

tradingRoutes.get('/market/overview', async (c) => {
  const user = c.get('user');
  const symbol = normalizeCanonicalSymbol(c.req.query('symbol') || 'BTCUSDT');
  const rawTf = (c.req.query('timeframe') || '15m').trim();
  if (!ALLOWED_KLINE_TIMEFRAMES.has(rawTf)) {
    return c.json({ ok: false, error: 'تایم‌فریم نامعتبر است.' }, 400);
  }
  const timeframe = rawTf as Timeframe;
  const htfMap: Record<string, Timeframe> = { '1m': '15m', '3m': '15m', '5m': '15m', '15m': '1h', '30m': '4h', '1h': '4h', '2h': '4h', '4h': '1d', '1d': '1w', '1w': '1w' };
  const htfTf = htfMap[timeframe] ?? '4h';
  const { adapter } = await resolveUserExchangeAdapter(c.env, user.id, 'paper');

  const [rawCandles, rawCandles4h, market24h, orderBook, cfg] = await Promise.all([
    adapter.getKlines(symbol, timeframe, 500),
    adapter.getKlines(symbol, htfTf, 200),
    adapter.getMarket24h(symbol),
    adapter.getOrderBook(symbol, 15),
    c.env.DB.prepare('SELECT mixer_weights_json, mixer_threshold, kbos_params_json, strategy_key, active_custom_strategy_id FROM bot_configs WHERE user_id = ?')
      .bind(user.id).first<{ mixer_weights_json?: string; mixer_threshold?: number; kbos_params_json?: string; strategy_key?: string; active_custom_strategy_id?: string | null }>(),
  ]);
  const candles = sanitizeCandlesOHLC(rawCandles);
  const candles4h = sanitizeCandlesOHLC(rawCandles4h);
  if (candles.length === 0 && !(Number(market24h?.lastPrice || 0) > 0)) {
    return c.json({ ok: false, error: `نماد معاملاتی ${symbol} یافت نشد.` }, 404);
  }

  let customOverlays: {
    id: string;
    title: string;
    language: CustomStrategyLanguage;
    pineVersion?: 4 | 5 | 6;
    scriptKind?: 'indicator' | 'strategy' | 'library';
    overlay?: boolean;
    plots: unknown[];
    markers: unknown[];
    hlines?: unknown[];
    fills?: unknown[];
    bgcolors?: unknown[];
    barcolors?: unknown[];
    labels?: unknown[];
    lines?: unknown[];
    boxes?: unknown[];
    tables?: unknown[];
    polylines?: unknown[];
    logs?: unknown[];
    inputs?: unknown[];
    alertsTriggered?: unknown[];
    latestSignal: unknown;
  } | null = null;

  const requestedCustomId = c.req.query('customStrategyId') || cfg?.active_custom_strategy_id;
  if (requestedCustomId) {
    const customRow = await c.env.DB.prepare(
      `SELECT id, name, language, code FROM user_strategies WHERE id = ? AND user_id = ? LIMIT 1`
    ).bind(requestedCustomId, user.id).first<{ id: string; name: string; language: CustomStrategyLanguage; code: string }>();
    if (customRow?.code) {
      const ev = evaluateCustomStrategy(customRow.language, customRow.code, candles, timeframe);
      if (ev.valid) {
        customOverlays = {
          id: customRow.id,
          title: customRow.name || ev.title,
          language: customRow.language,
          pineVersion: ev.pineVersion,
          scriptKind: ev.scriptKind,
          overlay: ev.overlay,
          plots: ev.plots,
          markers: ev.markers,
          hlines: ev.hlines,
          fills: ev.fills,
          bgcolors: ev.bgcolors,
          barcolors: ev.barcolors,
          labels: ev.labels,
          lines: ev.lines,
          boxes: ev.boxes,
          tables: ev.tables,
          polylines: ev.polylines,
          logs: ev.logs,
          inputs: ev.inputs,
          alertsTriggered: ev.alertsTriggered,
          latestSignal: ev.latestSignal,
        };
      }
    }
  }

  let parsedKbos = DEFAULT_KBOS_PARAMS;
  try {
    if (cfg?.kbos_params_json) parsedKbos = mergeKbosParams(JSON.parse(cfg.kbos_params_json));
  } catch { /* default */ }
  const kbosDetailed = computeKbosV11Detailed(candles, timeframe, parsedKbos);

  const closes = candles.map((x) => x.close);
  const e20 = ema(closes, 20);
  const e50 = ema(closes, 50);
  const e200 = ema(closes, 200);
  const r14 = rsi(closes, 14);
  const a14 = atr(candles, 14);
  const lastIdx = candles.length - 1;

  const htfCloses = candles4h.map((x) => x.close);
  const htfE20 = ema(htfCloses, 20);
  const htfE50 = ema(htfCloses, 50);
  const htfTrend =
    (htfE20[candles4h.length - 1] ?? 0) > (htfE50[candles4h.length - 1] ?? 0)
      ? 'BULLISH'
      : (htfE20[candles4h.length - 1] ?? 0) < (htfE50[candles4h.length - 1] ?? 0)
        ? 'BEARISH'
        : 'NEUTRAL';

  const weights: SignalMixerWeights = cfg?.mixer_weights_json
    ? (JSON.parse(cfg.mixer_weights_json) as SignalMixerWeights)
    : DEFAULT_MIXER_WEIGHTS;
  const mixer = evaluateSignalMixerAtBar(candles, lastIdx, htfTrend, weights, cfg?.mixer_threshold ?? 65);

  const bidVol = orderBook.bids.reduce((s, [, q]) => s + Number(q), 0);
  const askVol = orderBook.asks.reduce((s, [, q]) => s + Number(q), 0);
  const imbalancePct = bidVol + askVol > 0 ? (((bidVol - askVol) / (bidVol + askVol)) * 100).toFixed(1) : '0.0';
  const bestBid = Number(orderBook.bids[0]?.[0] ?? market24h.bestBid);
  const bestAsk = Number(orderBook.asks[0]?.[0] ?? market24h.bestAsk);
  const spreadPct = bestBid > 0 ? (((bestAsk - bestBid) / bestBid) * 100).toFixed(4) : '0.0000';

  return c.json({
    symbol,
    timeframe,
    candles,
    market24h,
    orderBook,
    spreadPct,
    imbalancePct,
    htfTrend,
    indicators: {
      ema20: e20.map((v, i) => ({ time: Math.floor(candles[i]!.timestamp / 1000), value: Number.isFinite(v) ? v : null })).filter((x) => x.value !== null),
      ema50: e50.map((v, i) => ({ time: Math.floor(candles[i]!.timestamp / 1000), value: Number.isFinite(v) ? v : null })).filter((x) => x.value !== null),
      ema200: e200.map((v, i) => ({ time: Math.floor(candles[i]!.timestamp / 1000), value: Number.isFinite(v) ? v : null })).filter((x) => x.value !== null),
      rsi14: Number((r14[lastIdx] ?? 50).toFixed(2)),
      atr14: Number((a14[lastIdx] ?? 0).toFixed(4)),
    },
    kbosOverlays: {
      closeSeriesAlt: kbosDetailed.closeSeriesAlt,
      openSeriesAlt: kbosDetailed.openSeriesAlt,
      demaAtr: kbosDetailed.demaAtr,
      almaRibbon: kbosDetailed.almaRibbon,
      markers: kbosDetailed.markers,
      latestSignal: kbosDetailed.outputs[kbosDetailed.outputs.length - 1] ?? null,
    },
    customOverlays,
    mixer,
  });
});

tradingRoutes.get('/markets', async (c) => {
  const user = c.get('user');
  const requestedProvider = c.req.query('provider') as ExchangeProviderId | undefined;
  const requestedMarketType = (c.req.query('marketType') || 'FUTURES').toUpperCase() === 'SPOT' ? 'SPOT' : 'FUTURES';
  const q = (c.req.query('q') || '').trim().toUpperCase();
  const sort = c.req.query('sort') || 'volume';
  const offset = Math.max(0, Number(c.req.query('offset') || 0) || 0);
  const limitParam = c.req.query('limit');
  const limit = limitParam && Number(limitParam) > 0 ? Math.min(2000, Number(limitParam)) : 0;

  const activeRow = await c.env.DB.prepare(
    `SELECT provider, label, encrypted_credentials FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
  ).bind(user.id).first<{ provider: ExchangeProviderId; label: string; encrypted_credentials?: string }>();

  const provider: ExchangeProviderId = requestedProvider || activeRow?.provider || 'paper';
  let proxyConfig = c.env.TOOBIT_PROXY_URL
    ? { proxyUrl: c.env.TOOBIT_PROXY_URL, proxySecret: c.env.EXCHANGE_PROXY_SECRET }
    : undefined;
  if (!proxyConfig && provider === 'toobit') {
    const tbRow = activeRow?.provider === 'toobit'
      ? activeRow
      : await c.env.DB.prepare(
          `SELECT encrypted_credentials FROM exchange_connections WHERE user_id = ? AND provider = 'toobit' ORDER BY updated_at DESC LIMIT 1`
        ).bind(user.id).first<{ encrypted_credentials?: string }>();
    if (tbRow?.encrypted_credentials) {
      const creds = await decryptVaultJson<{ proxyUrl?: string; proxySecret?: string }>(
        tbRow.encrypted_credentials,
        c.env.MASTER_ENCRYPTION_KEY
      ).catch(() => ({ proxyUrl: undefined, proxySecret: undefined }));
      if (creds.proxyUrl) {
        proxyConfig = { proxyUrl: creds.proxyUrl, proxySecret: creds.proxySecret || c.env.EXCHANGE_PROXY_SECRET };
      }
    }
  }
  let markets = await getExchangeMarkets(provider, proxyConfig, requestedMarketType);

  if (q) {
    markets = markets.filter(
      (m) =>
        m.symbol.includes(q) ||
        m.base.includes(q) ||
        m.exchangeSymbol.toUpperCase().includes(q)
    );
  }

  if (sort === 'gainers') {
    markets = [...markets].sort((a, b) => Number(b.changePct24h) - Number(a.changePct24h));
  } else if (sort === 'losers') {
    markets = [...markets].sort((a, b) => Number(a.changePct24h) - Number(b.changePct24h));
  }

  const totalCount = markets.length;
  const sliced = limit > 0 ? markets.slice(offset, offset + limit) : markets;

  return c.json({
    provider,
    marketType: requestedMarketType,
    label: activeRow?.label || provider.toUpperCase(),
    totalCount,
    markets: sliced,
  });
});

tradingRoutes.post('/scanner', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    strategyKey?: StrategyKey;
    timeframe?: Timeframe;
    symbols?: string[];
    limit?: number;
    offset?: number;
    category?: string;
    search?: string;
    query?: string;
    marketType?: MarketType;
  }>().catch(() => ({} as {
    strategyKey?: StrategyKey;
    timeframe?: Timeframe;
    symbols?: string[];
    limit?: number;
    offset?: number;
    category?: string;
    search?: string;
    query?: string;
    marketType?: MarketType;
  }));
  const strategyKey = body.strategyKey === 'ai_autonomous_agent' ? 'signal_mixer' : (body.strategyKey || 'signal_mixer');
  const tf = body.timeframe || '15m';
  const htfMap: Record<string, Timeframe> = { '1m': '15m', '3m': '15m', '5m': '15m', '15m': '1h', '30m': '4h', '1h': '4h', '2h': '4h', '4h': '1d', '1d': '1w', '1w': '1w' };
  const htfTf = htfMap[tf] ?? '1h';

  const [activeRow, cfgRow] = await Promise.all([
    c.env.DB.prepare(
      `SELECT provider FROM exchange_connections WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1`
    ).bind(user.id).first<{ provider: ExchangeProviderId }>(),
    c.env.DB.prepare(
      'SELECT * FROM bot_configs WHERE user_id = ?'
    )
      .bind(user.id)
      .first<UserBotConfigRow>(),
  ]);
  const provider = activeRow?.provider || 'paper';

  let kbosParams = DEFAULT_KBOS_PARAMS;
  try {
    if (cfgRow?.kbos_params_json) kbosParams = mergeKbosParams(JSON.parse(cfgRow.kbos_params_json));
  } catch { /* default */ }

  let mixerWeights: SignalMixerWeights = DEFAULT_MIXER_WEIGHTS;
  try {
    if (cfgRow?.mixer_weights_json) mixerWeights = JSON.parse(cfgRow.mixer_weights_json) as SignalMixerWeights;
  } catch { /* default */ }
  const mixerThreshold = cfgRow?.mixer_threshold ?? 65;

  const proxyConfig = c.env.TOOBIT_PROXY_URL
    ? { proxyUrl: c.env.TOOBIT_PROXY_URL, proxySecret: c.env.EXCHANGE_PROXY_SECRET }
    : undefined;
  const requestedMarketType: MarketType = body.marketType === 'SPOT' ? 'SPOT' : 'FUTURES';
  const allMarkets = await getExchangeMarkets(provider, proxyConfig, requestedMarketType);
  const marketBySymbol = new Map(allMarkets.map((m) => [m.symbol, m]));

  const reqOffset = Math.max(0, Number(body.offset || 0) || 0);
  const reqLimit = Math.min(40, Math.max(6, Number(body.limit || 24) || 24));
  const categoryFilter = String(body.category || 'ALL').toUpperCase();
  const searchFilter = String(body.search || body.query || '').trim().toUpperCase();

  let totalMarkets = allMarkets.length;
  let symbols = body.symbols?.length ? body.symbols.map(normalizeCanonicalSymbol) : [];
  if (!symbols.length) {
    const orderedPool = Array.from(new Set([...MAJOR_LIQUID_COINS, ...allMarkets.map((m) => m.symbol)]));
    const filteredPool = orderedPool.filter((sym) => {
      const m = marketBySymbol.get(sym);
      const base = sym.replace(/USDT$/, '');
      const tw = TRUST_WALLET_ASSET_MAP.get(base);
      if (categoryFilter !== 'ALL') {
        const cat = (m?.category || tw?.category || 'OTHER').toUpperCase();
        if (cat !== categoryFilter) return false;
      }
      if (searchFilter) {
        const hay = `${sym} ${base} ${m?.nameEn || tw?.nameEn || ''} ${m?.nameFa || tw?.nameFa || ''}`.toUpperCase();
        if (!hay.includes(searchFilter)) return false;
      }
      return true;
    });
    totalMarkets = filteredPool.length;
    symbols = filteredPool.slice(reqOffset, reqOffset + reqLimit);
  } else {
    totalMarkets = symbols.length;
  }

  const { adapter } = await resolveUserExchangeAdapter(c.env, user.id, 'paper');
  const now = Date.now();
  const scannerMarginPct = Math.max(0.1, Math.min(100, Number(cfgRow?.margin_pct ?? 50)));
  const scannerTradingMode: 'PAPER' | 'LIVE' = cfgRow?.trading_mode === 'LIVE' ? 'LIVE' : 'PAPER';
  const scannerMarketType: 'SPOT' | 'FUTURES' = cfgRow?.market_type === 'SPOT' ? 'SPOT' : 'FUTURES';
  const [scannerWallet, scannerOpenStats] = await Promise.all([
    resolveModeAwareWalletAndBalance(
      c.env,
      user.id,
      {
        trading_mode: scannerTradingMode,
        market_type: scannerMarketType,
        paper_balance: cfgRow?.paper_balance ?? '10000',
      },
      activeRow?.provider
    ),
    c.env.DB.prepare(
      `SELECT COUNT(*) as cnt FROM trades WHERE user_id = ? AND status = 'OPEN' AND mode = ?`
    )
      .bind(user.id, scannerTradingMode)
      .first<{ cnt: number }>(),
  ]);
  const scannerCapSummary = await resolveUserCapitalSummary(
    c.env.DB,
    user.id,
    cfgRow
      ? {
          trading_mode: scannerTradingMode,
          bot_budget_mode: cfgRow.bot_budget_mode,
          bot_budget_usd: cfgRow.bot_budget_usd,
          bot_budget_pct: cfgRow.bot_budget_pct,
          paper_balance: cfgRow.paper_balance,
          risk_profile_json: cfgRow.risk_profile_json,
        }
      : { trading_mode: scannerTradingMode },
    scannerWallet.balance
  );
  const scannerFreeBal = Number(scannerWallet.balance.free || scannerWallet.balance.total || 0);
  const scannerUnreservedFree = Math.max(0, scannerFreeBal - scannerCapSummary.pendingReservedUsd);
  const scannerBotCfg = cfgRow
    ? rowToBotConfig(cfgRow)
    : rowToBotConfig({
        user_id: user.id,
        bot_state: 'RUNNING_PAPER',
        trading_mode: scannerTradingMode,
        market_type: scannerMarketType,
        margin_pct: scannerMarginPct,
        max_leverage: 5,
      } as UserBotConfigRow);

  const results = await Promise.all(
    symbols.map(async (sym) => {
      const [candlesRaw, htfRaw] = await Promise.all([
        adapter.getKlines(sym, tf, 360),
        adapter.getKlines(sym, htfTf, 140),
      ]);
      const candles = selectClosedCandles(candlesRaw, tf, now);
      const htfCandles = selectClosedCandles(htfRaw, htfTf, now);
      const evalLtf = candles.length >= 40 ? candles : candlesRaw;
      const evalHtf = htfCandles.length >= 25 ? htfCandles : htfRaw;

      const outputs = computeStrategySignals(
        strategyKey,
        evalLtf,
        evalHtf,
        tf,
        htfTf,
        { kbosParams, mixerWeights, mixerThreshold }
      );
      const currentClose = evalLtf[evalLtf.length - 1]?.close ?? Number(marketBySymbol.get(sym)?.lastPrice || 0);
      let chosen = outputs[outputs.length - 1];
      let chosenIndex = Math.max(0, evalLtf.length - 1);
      let barsAgo = 0;

      if ((!chosen || chosen.signal === 'NONE') && outputs.length >= 6) {
        for (let lb = 2; lb <= 6; lb++) {
          const cand = outputs[outputs.length - lb];
          if (cand && cand.signal !== 'NONE' && cand.price > 0 && currentClose > 0 && cand.stopLoss && cand.tp1) {
            const driftPct = Math.abs(currentClose - cand.price) / cand.price;
            const slValid = cand.signal === 'LONG' ? currentClose > cand.stopLoss : currentClose < cand.stopLoss;
            const tp1NotHit = cand.signal === 'LONG' ? currentClose < cand.tp1 : currentClose > cand.tp1;
            if (driftPct <= 0.015 && slValid && tp1NotHit) {
              chosen = cand;
              chosenIndex = Math.max(0, evalLtf.length - lb);
              barsAgo = lb - 1;
              break;
            }
          }
        }
      }

      let realHtfTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = chosen?.trend ?? 'NEUTRAL';
      if (evalHtf.length >= 25) {
        const hc = evalHtf.map((k) => k.close);
        const h20 = ema(hc, 20);
        const h50 = ema(hc, 50);
        const f = h20[evalHtf.length - 1];
        const s = h50[evalHtf.length - 1];
        if (Number.isFinite(f) && Number.isFinite(s)) {
          realHtfTrend = f! > s! ? 'BULLISH' : f! < s! ? 'BEARISH' : 'NEUTRAL';
        }
      }
      const mix = evaluateSignalMixerAtBar(evalLtf, evalLtf.length - 1, realHtfTrend, mixerWeights, mixerThreshold);
      const signalCard = chosen && chosen.signal !== 'NONE'
        ? strategyOutputToDollarinoSignal(sym, tf, Math.max(1, cfgRow?.max_leverage ?? 5), chosen)
        : null;
      const setupTimestamp = signalCard ? (evalLtf[chosenIndex]?.timestamp ?? now) : null;
      const signalAgeSec = setupTimestamp ? Math.max(0, Math.floor((now - setupTimestamp) / 1000)) : null;
      const sigEval = signalCard
        ? evaluateRiskGates({
            botState: 'RUNNING_PAPER',
            config: scannerBotCfg,
            signal: signalCard,
            availableBalance: String(scannerUnreservedFree),
            equity: String(scannerCapSummary.walletTotalUsd),
            todayRealizedPnl: '0',
            openPositionsCount: scannerOpenStats?.cnt ?? 0,
            instrument: {
              symbol: sym,
              basePrecision: marketBySymbol.get(sym)?.basePrecision ?? 4,
              quotePrecision: marketBySymbol.get(sym)?.quotePrecision ?? 2,
              minTradeVolume: marketBySymbol.get(sym)?.minTradeVolume ?? '0.0001',
              maxMarketVolume: '1000000',
              minLeverage: 1,
              maxLeverage: marketBySymbol.get(sym)?.maxLeverage ?? 50,
              status: 'OPEN',
            },
            effectiveCapitalUsd: scannerCapSummary.effectiveCapitalUsd,
            usedBotMarginUsd: scannerCapSummary.usedMarginUsd,
            manualConfirmed: true,
          })
        : null;
      const estMarginUsd = sigEval ? Number(sigEval.marginUsed || 0) : 0;
      const estNotional = signalCard && sigEval
        ? round4(Number(signalCard.price || 0) * Number(sigEval.quantity || 0))
        : 0;
      const estFees = signalCard ? round4(estNotional * PAPER_EXCHANGE_EXEC_FEE_RATE * 2) : 0;
      const setupHash = signalCard
        ? await computeLockedSetupHash(
            {
              ...signalCard,
              tradingMode: scannerTradingMode,
              marketType: scannerMarketType,
              marginPct: scannerMarginPct,
              marginUsd: estMarginUsd,
              estimatedFeesUsd: estFees,
              scannerVersion: DOLLARINO_VERSION,
            },
            setupTimestamp
          )
        : null;
      const mInfo = marketBySymbol.get(sym);
      const base = sym.replace(/USDT$/, '');
      const tw = TRUST_WALLET_ASSET_MAP.get(base);
      return {
        symbol: sym,
        base,
        nameEn: mInfo?.nameEn || tw?.nameEn || base,
        nameFa: mInfo?.nameFa || tw?.nameFa || base,
        category: mInfo?.category || tw?.category || 'OTHER',
        primaryChain: mInfo?.primaryChain || tw?.primaryChain || 'MULTICHAIN',
        logoUrl: mInfo?.logoUrl || tw?.trustLogoUrl,
        changePct24h: Number(mInfo?.changePct24h ?? 0),
        volume24h: mInfo?.volume24h ?? 0,
        price: currentClose,
        trend: realHtfTrend,
        rsi: Number((chosen?.rsi ?? 50).toFixed(1)),
        mixerConfidence: mix.confidence,
        mixerDirection: mix.direction,
        signalDirection: signalCard ? signalCard.direction : null,
        signalLeverage: signalCard ? signalCard.leverage : null,
        signalConfidence: signalCard ? (barsAgo === 0 ? Math.max(mix.confidence, 65) : mix.confidence) : null,
        isStaleSetup: Boolean(signalCard && barsAgo > 0),
        barsAgo: signalCard ? barsAgo : null,
        setupTimestamp,
        signalAgeSec,
        setupHash,
        scannerVersion: DOLLARINO_VERSION,
        setupPreview: signalCard
          ? {
              tradingMode: scannerTradingMode,
              marketType: scannerMarketType,
              marginPct: scannerMarginPct,
              marginUsd: estMarginUsd,
              notionalUsd: estNotional,
              estimatedFeesUsd: estFees,
              serviceFeeRatePct: 0,
              exchangeFeeRoundtripPct: 0.1,
            }
          : null,
        signal: signalCard,
        formatted: signalCard ? formatDollarinoSignal(signalCard) : null,
      };
    })
  );

  const nextOffset = reqOffset + symbols.length;
  return c.json({
    provider,
    strategyKey,
    timeframe: tf,
    scannerVersion: DOLLARINO_VERSION,
    totalMarkets,
    offset: reqOffset,
    limit: reqLimit,
    hasMore: nextOffset < totalMarkets,
    nextOffset: nextOffset < totalMarkets ? nextOffset : null,
    results,
  });
});

tradingRoutes.post('/ai-agent/run', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    symbol?: string;
    timeframe?: Timeframe;
    executeIfSignal?: boolean;
  }>().catch(() => ({} as { symbol?: string; timeframe?: Timeframe; executeIfSignal?: boolean }));

  const cfg = await c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?')
    .bind(user.id).first<UserBotConfigRow>();
  if (!cfg) return c.json({ error: 'Bot config not found' }, 404);

  const symbol = normalizeCanonicalSymbol(body.symbol || cfg.symbol);
  const timeframe = (body.timeframe || cfg.entry_timeframe || '15m') as Timeframe;
  const htfMap: Record<string, Timeframe> = { '1m': '15m', '3m': '15m', '5m': '15m', '15m': '1h', '30m': '4h', '1h': '4h', '2h': '4h', '4h': '1d', '1d': '1w', '1w': '1w' };
  const higherTimeframe = htfMap[timeframe] ?? '1h';

  const { adapter } = await resolveUserExchangeAdapter(
    c.env,
    user.id,
    cfg.trading_mode === 'PAPER' ? 'paper' : undefined
  );

  const [candles, htfCandles, orderBook, market24h, openOnSymbol] = await Promise.all([
    adapter.getKlines(symbol, timeframe, 300),
    adapter.getKlines(symbol, higherTimeframe, 140),
    adapter.getOrderBook(symbol, 15).catch(() => ({ bids: [], asks: [] })),
    adapter.getMarket24h(symbol).catch(() => null),
    c.env.DB.prepare(
      `SELECT id, direction, entry_price, current_stop_loss, tp1, initial_quantity, remaining_quantity, margin_used, realized_pnl, mode FROM trades WHERE user_id = ? AND symbol = ? AND status = 'OPEN' LIMIT 1`
    ).bind(user.id, symbol).first<{
      id: string;
      direction: Direction;
      entry_price: string;
      current_stop_loss: string;
      tp1: string;
      initial_quantity?: string;
      remaining_quantity: string;
      margin_used: string;
      realized_pnl: string;
      mode: string;
    }>(),
  ]);

  const bidVol = orderBook.bids.reduce((s, [, q]) => s + Number(q), 0);
  const askVol = orderBook.asks.reduce((s, [, q]) => s + Number(q), 0);
  const imbalancePct = bidVol + askVol > 0 ? (((bidVol - askVol) / (bidVol + askVol)) * 100).toFixed(1) : '0.0';
  const bestBid = Number(orderBook.bids[0]?.[0] ?? 0);
  const bestAsk = Number(orderBook.asks[0]?.[0] ?? 0);
  const spreadPct = bestBid > 0 ? (((bestAsk - bestBid) / bestBid) * 100).toFixed(4) : '0.01';

  let kbosParams = mergeKbosParams();
  try { if (cfg.kbos_params_json) kbosParams = mergeKbosParams(JSON.parse(cfg.kbos_params_json)); } catch { /* fallback */ }
  let mixerWeights: SignalMixerWeights = DEFAULT_MIXER_WEIGHTS;
  try { if (cfg.mixer_weights_json) mixerWeights = JSON.parse(cfg.mixer_weights_json) as SignalMixerWeights; } catch { /* fallback */ }
  let riskPreset = 'balanced';
  try { if (cfg.risk_profile_json) riskPreset = (JSON.parse(cfg.risk_profile_json) as { preset?: string }).preset || 'balanced'; } catch { /* fallback */ }

  let decision;
  try {
    decision = await runAutonomousAITrader(c.env, user.id, {
      symbol,
      timeframe,
      higherTimeframe,
      candles,
      htfCandles,
      maxLeverage: Math.max(1, cfg.max_leverage),
      minConfidence: cfg.ai_min_confidence ?? 65,
      orderBookImbalancePct: imbalancePct,
      spreadPct,
      fundingRate: market24h?.fundingRate,
      openPosition: openOnSymbol
        ? {
            direction: openOnSymbol.direction,
            entryPrice: openOnSymbol.entry_price,
            currentStopLoss: openOnSymbol.current_stop_loss,
            tp1: openOnSymbol.tp1,
          }
        : null,
      riskPreset,
      kbosParams,
      mixerWeights,
      mixerThreshold: cfg.mixer_threshold ?? 65,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'AI Trader failed';
    await logAudit(c.env.DB, user.id, 'AI_AGENT', 'ERROR', `AI Trader error on ${symbol}: ${errMsg}`, symbol);
    await publishSystemLogEvent(c.env, {
      category: 'ERROR',
      level: 'ERROR',
      source: 'AITrader',
      title: `خطای موتور AI روی ${symbol}`,
      userId: user.id,
      details: errMsg,
    }).catch(() => {});
    return c.json({ ok: false, error: errMsg }, 400);
  }

  if (!decision.ok) {
    return c.json({ ok: false, error: decision.error || decision.thesis, decision }, 400);
  }

  await logAudit(
    c.env.DB,
    user.id,
    'AI_AGENT',
    'INFO',
    `[${(decision.provider || 'AI').toUpperCase()} · ${decision.model || ''}] ${decision.action} ${symbol} (${decision.confidence}% conf) — ${decision.thesis}`,
    symbol,
    decision
  );

  let executed: { ok: boolean; tradeId?: string; error?: string; closed?: boolean; pendingConfirm?: boolean } | null = null;
  if (body.executeIfSignal) {
    const onboardingGate = await checkPreTradeOnboardingGate(c.env.DB, user.id);
    if (!onboardingGate.ok) {
      return c.json({ ok: false, error: onboardingGate.error, code: onboardingGate.code, decision }, 403);
    }
    if (decision.action === 'CLOSE' && openOnSymbol) {
      await runWithUserExecutionLock(user.id, async () => {
        const cls = await adapter.closePositionPartialOrFull(symbol, openOnSymbol.direction, openOnSymbol.remaining_quantity, `ai_manual_exit_${Date.now()}`);
        const exitPx = Number(cls.filledPrice);
        const entryPx = Number(openOnSymbol.entry_price);
        const qty = Number(openOnSymbol.remaining_quantity);
        const pnl = openOnSymbol.direction === 'LONG' ? (exitPx - entryPx) * qty : (entryPx - exitPx) * qty;
        const totalRealized = Number(openOnSymbol.realized_pnl) + pnl - Number(cls.fee);
        const closeUpd = await c.env.DB.prepare(
          `UPDATE trades SET status = 'CLOSED', remaining_quantity = '0', exit_price = ?, realized_pnl = ?, exit_reason = 'AI_EXIT', closed_at = datetime('now') WHERE id = ? AND status = 'OPEN'`
        ).bind(cls.filledPrice, totalRealized.toFixed(4), openOnSymbol.id).run();
        if (closeUpd.meta?.changes && closeUpd.meta.changes >= 1) {
          if (openOnSymbol.mode === 'PAPER') {
            const remMargin = Number(openOnSymbol.margin_used) * (qty / Math.max(1e-9, Number(openOnSymbol.initial_quantity || qty)));
            const restored = await atomicCreditPaperBalance(c.env.DB, user.id, remMargin + pnl - Number(cls.fee));
            await recordPaperWalletLedger(c.env.DB, {
              userId: user.id,
              eventType: 'AI_EXIT',
              amountUsd: pnl - Number(cls.fee),
              balanceAfter: restored,
              note: `بستن توسط AI برای ${symbol}`,
            });
          }
          invalidateLiveTicksCache(c.env.DB, user.id);
          executed = { ok: true, tradeId: openOnSymbol.id, closed: true };
        }
      });
    } else if ((decision.action === 'LONG' || decision.action === 'SHORT') && decision.confidence >= (cfg.ai_min_confidence ?? 65)) {
      const sig = {
        symbol,
        direction: decision.action,
        timeframe,
        price: String(decision.entry),
        stopLoss: String(decision.stopLoss),
        leverage: cfg.market_type === 'SPOT' ? 1 : decision.leverage,
        tp1: String(decision.tp1),
        tp2: String(decision.tp2),
        tp3: String(decision.tp3),
        channelHandle: cfg.signal_channel_handle,
        reason: decision.thesis,
      };
      const sigId = randomId('sig');
      await c.env.DB.prepare(
        `INSERT INTO signals (id, user_id, source, symbol, direction, timeframe, price, stop_loss, leverage, tp1, tp2, tp3, raw_text, status)
         VALUES (?, ?, 'ai_agent', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW')`
      ).bind(sigId, user.id, sig.symbol, sig.direction, sig.timeframe, sig.price, sig.stopLoss, sig.leverage, sig.tp1, sig.tp2, sig.tp3, formatDollarinoSignal(sig)).run();

      const execRes = await executeSignalForUser(c.env, user.id, sig, {
        signalId: sigId,
        forceBypassState: true,
        strategyKey: 'ai_autonomous_agent',
        aiConfidence: decision.confidence,
        aiReasoning: decision.thesis,
        marketType: cfg.market_type ?? 'FUTURES',
      });
      const errStr = 'error' in execRes ? String(execRes.error || '') : '';
      const pendingConfirm = !execRes.ok && errStr.startsWith('MANUAL_CONFIRM_REQUIRED');
      executed = {
        ok: Boolean(execRes.ok),
        tradeId: 'tradeId' in execRes ? execRes.tradeId : undefined,
        error: errStr || undefined,
        pendingConfirm,
      };
      if (execRes.ok) {
        await c.env.DB.prepare(`UPDATE signals SET status = 'EXECUTED' WHERE id = ?`).bind(sigId).run();
      } else if (pendingConfirm) {
        await c.env.DB.prepare(`UPDATE signals SET status = 'PENDING_CONFIRM' WHERE id = ?`).bind(sigId).run();
      }
    }
  }

  return c.json({ ok: true, decision, executed });
});

tradingRoutes.get('/logs', async (c) => {
  const user = c.get('user');
  const category = c.req.query('category');
  const rows = category
    ? await c.env.DB.prepare(
        `SELECT * FROM audit_logs WHERE user_id = ? AND category = ? ORDER BY created_at DESC LIMIT 150`
      ).bind(user.id, category).all()
    : await c.env.DB.prepare(
        `SELECT * FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 150`
      ).bind(user.id).all();
  return c.json({ logs: rows.results });
});

tradingRoutes.get('/notifications', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`
  ).bind(user.id).all().catch(() => ({ results: [] }));
  const unread = rows.results.filter((n) => (n as { is_read: number }).is_read === 0).length;
  return c.json({ notifications: rows.results, unread });
});

tradingRoutes.post('/notifications/read', async (c) => {
  const user = c.get('user');
  await c.env.DB.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).bind(user.id).run().catch(() => {});
  return c.json({ ok: true });
});

tradingRoutes.get('/popups/pending', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT m.id, m.title_fa, m.title_en, m.body_fa, m.body_en, m.severity,
            m.target_scope, m.target_user_id, m.cta_label_fa, m.cta_route,
            m.dismissible, m.is_active, m.expires_at, m.created_at
     FROM user_popup_messages m
     LEFT JOIN user_popup_acks a ON a.popup_id = m.id AND a.user_id = ?
     WHERE m.is_active = 1
       AND (m.target_user_id IS NULL OR m.target_user_id = ?)
       AND (m.expires_at IS NULL OR m.expires_at > datetime('now'))
       AND a.popup_id IS NULL
     ORDER BY m.created_at DESC LIMIT 8`
  )
    .bind(user.id, user.id)
    .all()
    .catch(() => ({ results: [] }));
  return c.json({ ok: true, popups: rows.results });
});

tradingRoutes.post('/popups/:id/ack', async (c) => {
  const user = c.get('user');
  const popupId = c.req.param('id');
  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO user_popup_acks (popup_id, user_id, acknowledged_at)
     VALUES (?, ?, datetime('now'))`
  )
    .bind(popupId, user.id)
    .run()
    .catch(() => {});
  DASHBOARD_LITE_META_CACHE.get(c.env.DB as unknown as object)?.delete(user.id);
  return c.json({ ok: true, popupId });
});

tradingRoutes.get('/events/snapshot', async (c) => {
  const user = c.get('user');
  const [cfg, openCount, unreadNtf, latestSig] = await Promise.all([
    c.env.DB.prepare(`SELECT bot_state, trading_mode, paper_balance FROM bot_configs WHERE user_id = ?`).bind(user.id).first(),
    c.env.DB.prepare(`SELECT COUNT(*) as cnt FROM trades WHERE user_id = ? AND status = 'OPEN'`).bind(user.id).first<{ cnt: number }>(),
    c.env.DB.prepare(`SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0`).bind(user.id).first<{ cnt: number }>().catch(() => ({ cnt: 0 })),
    c.env.DB.prepare(`SELECT id, symbol, direction, created_at FROM signals ORDER BY created_at DESC LIMIT 1`).first(),
  ]);
  return c.json({
    events: [
      { type: 'balance.updated', data: { paperBalance: (cfg as { paper_balance?: string } | null)?.paper_balance ?? '0' } },
      { type: 'position.updated', data: { openCount: openCount?.cnt ?? 0 } },
      { type: 'notification.created', data: { unread: unreadNtf?.cnt ?? 0 } },
      ...(latestSig ? [{ type: 'signal.received', data: latestSig }] : []),
    ],
    timestamp: new Date().toISOString(),
  });
});

// =========================================================================
// Tamper-Proof Server-Signed Profit Cards (backed strictly by settled D1 trades)
// =========================================================================

export function buildVerifiedCardCanonicalPayload(card: {
  id: string;
  userId: string;
  mode: string;
  period: string;
  startDate: string;
  endDate: string;
  tradesCount: number;
  winRate: number;
  netPnlUsd: number;
  roiPct: number;
  profitFactor: number;
  exchangeProvider: string;
  strategyName: string;
  tradesHash: string;
  issuedAt: string;
}): string {
  return [
    card.id,
    card.userId,
    card.mode,
    card.period,
    card.startDate,
    card.endDate,
    String(card.tradesCount),
    card.winRate.toFixed(2),
    card.netPnlUsd.toFixed(2),
    card.roiPct.toFixed(2),
    card.profitFactor.toFixed(2),
    card.exchangeProvider,
    card.strategyName,
    card.tradesHash,
    card.issuedAt,
  ].join('|');
}

tradingRoutes.get('/cards', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT * FROM verified_profit_cards WHERE user_id = ? ORDER BY issued_at DESC LIMIT 20`
  ).bind(user.id).all();
  return c.json({ cards: rows.results });
});

tradingRoutes.get('/cards/eligible-trades', async (c) => {
  const user = c.get('user');
  const modeQ = c.req.query('mode');
  const mode: 'LIVE' | 'PAPER' | 'ALL' = modeQ === 'LIVE' ? 'LIVE' : modeQ === 'PAPER' ? 'PAPER' : 'ALL';
  const tradeSource = normalizeCardSource(c.req.query('tradeSource'));
  const trades = await listUnifiedClosedTrades(c.env.DB, user.id, {
    mode,
    tradeSource,
    period: 'ALL',
    limit: 120,
  });
  return c.json({ ok: true, trades: [...trades].reverse() });
});

tradingRoutes.post('/cards/issue', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    mode?: 'LIVE' | 'PAPER';
    period?: ProfitCardPeriod;
    tradeSource?: ProfitCardTradeSource;
    tradeId?: string;
    cardStyle?: 'dark' | 'gold' | 'emerald' | 'violet';
  }>().catch(() => ({} as {
    mode?: 'LIVE' | 'PAPER';
    period?: ProfitCardPeriod;
    tradeSource?: ProfitCardTradeSource;
    tradeId?: string;
    cardStyle?: 'dark' | 'gold' | 'emerald' | 'violet';
  }));

  const requestedMode = body.mode === 'PAPER' ? 'PAPER' : 'LIVE';
  const period = normalizeCardPeriod(body.period);
  const tradeSource = normalizeCardSource(body.tradeSource);
  const cardStyle =
    body.cardStyle === 'gold' || body.cardStyle === 'emerald' || body.cardStyle === 'violet'
      ? body.cardStyle
      : 'dark';

  if (period === 'TRADE' && !body.tradeId) {
    return c.json({ error: 'شناسه معامله برای صدور کارت تک‌معامله الزامی است.' }, 400);
  }

  const trades = await listUnifiedClosedTrades(c.env.DB, user.id, {
    mode: requestedMode,
    tradeSource: period === 'TRADE' ? 'ALL' : tradeSource,
    period,
    tradeId: body.tradeId,
    limit: 200,
  });

  if (!trades.length) {
    return c.json({
      error:
        requestedMode === 'LIVE'
          ? 'هنوز هیچ معامله واقعی (Live) بسته شده‌ای در این بازه و نوع معامله ثبت نشده است.'
          : 'هیچ معامله شبیه‌ساز بسته شده‌ای در این بازه و نوع معامله ثبت نشده است.',
      code: 'NO_SETTLED_TRADES',
    }, 400);
  }

  let netPnlUsd = 0;
  let wins = 0;
  let grossWins = 0;
  let grossLosses = 0;
  let totalMarginUsed = 0;
  const providerCounts = new Map<string, number>();
  const strategyCounts = new Map<string, number>();
  const signalCounts = new Map<string, number>();
  let bestTrade = trades[0]!;

  for (const t of trades) {
    const pnl = Number(t.realizedPnlUsd || 0);
    const margin = Math.max(0, Number(t.marginUsd || 0));
    netPnlUsd += pnl;
    totalMarginUsed += margin;
    if (pnl > 0) {
      wins++;
      grossWins += pnl;
    } else if (pnl < 0) {
      grossLosses += Math.abs(pnl);
    }
    if (t.roiPct > bestTrade.roiPct || (t.roiPct === bestTrade.roiPct && pnl > bestTrade.realizedPnlUsd)) {
      bestTrade = t;
    }
    const prov = (t.exchangeProvider || 'TOOBIT').toUpperCase();
    providerCounts.set(prov, (providerCounts.get(prov) ?? 0) + 1);
    const strat = t.engineLabel || 'هوش مصنوعی دلارینو';
    strategyCounts.set(strat, (strategyCounts.get(strat) ?? 0) + 1);
    const sig = t.signalName || strat;
    signalCounts.set(sig, (signalCounts.get(sig) ?? 0) + 1);
  }

  const tradesCount = trades.length;
  const winRate = Number(((wins / tradesCount) * 100).toFixed(2));
  const profitFactor = grossLosses > 0 ? Number((grossWins / grossLosses).toFixed(2)) : grossWins > 0 ? 99 : 0;

  let baseCapital = totalMarginUsed;
  if (period !== 'TRADE' && requestedMode === 'PAPER') {
    const cfgRow = await c.env.DB.prepare('SELECT paper_balance FROM bot_configs WHERE user_id = ?')
      .bind(user.id).first<{ paper_balance: string }>();
    const currentPaper = Number(cfgRow?.paper_balance ?? 10000);
    baseCapital = Math.max(totalMarginUsed, Math.max(100, currentPaper - netPnlUsd));
  } else {
    const avgMargin = totalMarginUsed / Math.max(1, tradesCount);
    baseCapital = Math.max(avgMargin, totalMarginUsed);
  }
  const roiPct =
    period === 'TRADE' && trades[0]!.roiPct !== 0
      ? Number(trades[0]!.roiPct.toFixed(2))
      : baseCapital > 0
        ? Number(((netPnlUsd / baseCapital) * 100).toFixed(2))
        : 0;

  const single = period === 'TRADE' ? trades[0]! : null;
  const topProvider = single
    ? single.exchangeProvider
    : Array.from(providerCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'TOOBIT';
  const topStrategy = single
    ? single.engineLabel
    : Array.from(strategyCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'هوش مصنوعی دلارینو';
  const topSignal = single
    ? single.signalName
    : Array.from(signalCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || topStrategy;

  const startDate = trades[0]!.closedAt;
  const endDate = trades[trades.length - 1]!.closedAt;
  const tradesDigestInput = trades.map((t) => `${t.tradeSource}:${t.id}:${t.realizedPnlUsd}:${t.closedAt}`).join(';');
  const tradesHash = await sha256Hex(tradesDigestInput);

  const cardId = `DLR-${randomId('').slice(0, 10).toUpperCase()}`;
  const issuedAt = new Date().toISOString();
  const cardSecret = resolveCardHmacSecret(c.env);

  const canonical = buildVerifiedCardCanonicalPayload({
    id: cardId,
    userId: user.id,
    mode: requestedMode,
    period,
    startDate,
    endDate,
    tradesCount,
    winRate,
    netPnlUsd: Number(netPnlUsd.toFixed(2)),
    roiPct,
    profitFactor,
    exchangeProvider: topProvider,
    strategyName: topStrategy,
    tradesHash,
    issuedAt,
  });
  const hmacSignature = await hmacSha256Hex(canonical, cardSecret);

  const resolvedTradeSource: ProfitCardTradeSource = single ? single.tradeSource : tradeSource;
  const resolvedBase = single ? single.baseSymbol : bestTrade.baseSymbol;
  const resolvedTokenImageUrl = single
    ? single.tokenImageUrl || buildTokenDisplayIconUrl(single.baseSymbol, single.chainId, single.tokenAddress)
    : bestTrade.tokenImageUrl || buildTokenDisplayIconUrl(bestTrade.baseSymbol, bestTrade.chainId, bestTrade.tokenAddress);

  const payloadSnapshot = JSON.stringify({
    cardStyle,
    tradeSource: resolvedTradeSource,
    symbol: single ? single.symbol : undefined,
    baseSymbol: resolvedBase,
    direction: single ? single.direction : undefined,
    leverage: single ? single.leverage : undefined,
    entryPrice: single ? single.entryPrice : undefined,
    exitPrice: single ? single.exitPrice : undefined,
    signalName: topSignal,
    engineKey: single ? single.engineKey : bestTrade.engineKey,
    tokenAddress: single ? single.tokenAddress : bestTrade.tokenAddress,
    chainId: single ? single.chainId : bestTrade.chainId,
    tokenImageUrl: resolvedTokenImageUrl,
    bestSymbol: bestTrade.baseSymbol,
    bestRoiPct: bestTrade.roiPct,
    isVerifiedReal: requestedMode === 'LIVE',
    grossWins: Number(grossWins.toFixed(2)),
    grossLosses: Number(grossLosses.toFixed(2)),
    tradesHash,
  });

  await c.env.DB.prepare(
    `INSERT INTO verified_profit_cards (
      id, user_id, mode, period, start_date, end_date,
      trades_count, win_rate, net_pnl_usd, roi_pct, profit_factor,
      exchange_provider, strategy_name, payload_json, hmac_signature, issued_at,
      trade_source, entry_price, exit_price, signal_name, token_address, chain_id, token_image_url, revoked
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).bind(
    cardId,
    user.id,
    requestedMode,
    period,
    startDate,
    endDate,
    tradesCount,
    winRate,
    Number(netPnlUsd.toFixed(2)),
    roiPct,
    profitFactor,
    topProvider,
    topStrategy,
    payloadSnapshot,
    hmacSignature,
    issuedAt,
    resolvedTradeSource,
    single ? single.entryPrice : null,
    single ? single.exitPrice : null,
    topSignal,
    single?.tokenAddress || bestTrade.tokenAddress || null,
    single?.chainId || bestTrade.chainId || null,
    resolvedTokenImageUrl
  ).run();

  return c.json({
    ok: true,
    card: {
      id: cardId,
      userId: user.id,
      displayName: user.username,
      mode: requestedMode,
      isVerifiedReal: requestedMode === 'LIVE',
      tradeSource: resolvedTradeSource,
      period,
      startDate,
      endDate,
      tradesCount,
      winRate,
      netPnlUsd: Number(netPnlUsd.toFixed(2)),
      roiPct,
      profitFactor,
      exchangeProvider: topProvider,
      strategyName: topStrategy,
      engineKey: single ? single.engineKey : bestTrade.engineKey,
      cardStyle,
      symbol: single ? single.symbol : undefined,
      baseSymbol: resolvedBase,
      direction: single ? single.direction : undefined,
      leverage: single ? single.leverage : undefined,
      entryPrice: single ? single.entryPrice : null,
      exitPrice: single ? single.exitPrice : null,
      signalName: topSignal,
      tokenAddress: single?.tokenAddress || bestTrade.tokenAddress,
      chainId: single?.chainId || bestTrade.chainId,
      tokenImageUrl: resolvedTokenImageUrl,
      bestSymbol: bestTrade.baseSymbol,
      bestRoiPct: bestTrade.roiPct,
      hmacSignature,
      verifyPath: `/verify-card/${cardId}`,
      issuedAt,
    },
  });
});

function buildCardRenderInputFromRow(
  row: {
    id: string;
    username?: string | null;
    mode: 'LIVE' | 'PAPER';
    period: string;
    trades_count: number;
    win_rate: number;
    net_pnl_usd: number;
    roi_pct: number;
    profit_factor: number;
    exchange_provider: string;
    strategy_name: string;
    payload_json?: string | null;
    trade_source?: string | null;
    entry_price?: number | null;
    exit_price?: number | null;
    signal_name?: string | null;
    token_address?: string | null;
    chain_id?: string | null;
    token_image_url?: string | null;
    issued_at: string;
  },
  layout: 'horizontal' | 'vertical',
  tokenLogoDataUri?: string | null
): ProfitCardRenderInput {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = row.payload_json ? (JSON.parse(row.payload_json) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }
  const srcRaw = String(row.trade_source || parsed.tradeSource || 'ALL').toUpperCase();
  const tradeSource =
    srcRaw === 'PERP' || srcRaw === 'DEX' || srcRaw === 'COPY' ? srcRaw : 'ALL';
  return {
    cardId: row.id,
    displayName: row.username || 'Dollarino Trader',
    mode: row.mode,
    period: row.period,
    tradeSource,
    tradesCount: row.trades_count,
    winRate: row.win_rate,
    netPnlUsd: row.net_pnl_usd,
    roiPct: row.roi_pct,
    profitFactor: row.profit_factor,
    exchangeProvider: row.exchange_provider,
    strategyName: row.strategy_name,
    engineKey: typeof parsed.engineKey === 'string' ? parsed.engineKey : undefined,
    cardStyle: typeof parsed.cardStyle === 'string' ? parsed.cardStyle : 'dark',
    symbol: typeof parsed.symbol === 'string' ? parsed.symbol : undefined,
    baseSymbol: typeof parsed.baseSymbol === 'string' ? parsed.baseSymbol : undefined,
    direction: typeof parsed.direction === 'string' ? parsed.direction : undefined,
    leverage: typeof parsed.leverage === 'number' ? parsed.leverage : undefined,
    entryPrice: row.entry_price ?? (typeof parsed.entryPrice === 'number' ? parsed.entryPrice : null),
    exitPrice: row.exit_price ?? (typeof parsed.exitPrice === 'number' ? parsed.exitPrice : null),
    signalName: row.signal_name ?? (typeof parsed.signalName === 'string' ? parsed.signalName : undefined),
    bestSymbol: typeof parsed.bestSymbol === 'string' ? parsed.bestSymbol : undefined,
    bestRoiPct: typeof parsed.bestRoiPct === 'number' ? parsed.bestRoiPct : undefined,
    tokenLogoDataUri: tokenLogoDataUri ?? null,
    issuedAt: row.issued_at,
    layout,
  };
}

tradingRoutes.get('/cards/:id/image', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const layout = c.req.query('layout') === 'vertical' ? 'vertical' : 'horizontal';
  const format = c.req.query('format') === 'svg' ? 'svg' : 'png';

  const row = await c.env.DB.prepare(
    `SELECT vpc.*, u.username FROM verified_profit_cards vpc JOIN users u ON u.id = vpc.user_id WHERE vpc.id = ? AND vpc.user_id = ? LIMIT 1`
  ).bind(id, user.id).first<{
    id: string;
    username: string;
    mode: 'LIVE' | 'PAPER';
    period: string;
    trades_count: number;
    win_rate: number;
    net_pnl_usd: number;
    roi_pct: number;
    profit_factor: number;
    exchange_provider: string;
    strategy_name: string;
    payload_json: string;
    trade_source?: string | null;
    entry_price?: number | null;
    exit_price?: number | null;
    signal_name?: string | null;
    token_address?: string | null;
    chain_id?: string | null;
    token_image_url?: string | null;
    issued_at: string;
  }>();

  if (!row) return c.json({ error: 'Profit card not found' }, 404);

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(row.payload_json || '{}') as Record<string, unknown>;
  } catch { /* ignore */ }

  const tokenLogoDataUri = await resolveTokenLogoPngDataUri({
    baseSymbol: (typeof parsed.baseSymbol === 'string' ? parsed.baseSymbol : undefined) ||
      (typeof parsed.symbol === 'string' ? parsed.symbol : undefined) ||
      (typeof parsed.bestSymbol === 'string' ? parsed.bestSymbol : undefined),
    chainId: row.chain_id || (typeof parsed.chainId === 'string' ? parsed.chainId : undefined),
    tokenAddress: row.token_address || (typeof parsed.tokenAddress === 'string' ? parsed.tokenAddress : undefined),
    tokenImageUrl: row.token_image_url || (typeof parsed.tokenImageUrl === 'string' ? parsed.tokenImageUrl : undefined),
  }).catch(() => null);

  const renderInput = buildCardRenderInputFromRow(row, layout, tokenLogoDataUri);

  if (format === 'png') {
    const png = await renderProfitCardPng(renderInput);
    if (png) {
      return new Response(png as unknown as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Content-Disposition': `inline; filename="dollarino-profit-${row.id}-${layout}.png"`,
          'Cache-Control': 'private, max-age=300',
        },
      });
    }
  }

  const svg = buildProfitCardSvg(renderInput);
  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'private, max-age=300',
    },
  });
});

tradingRoutes.post('/cards/:id/send-telegram', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json<{ layout?: 'horizontal' | 'vertical' }>().catch(() => ({ layout: 'horizontal' as const }));
  if (!user.telegramId) {
    return c.json({ error: 'حساب شما هنوز به تلگرام متصل نیست.' }, 400);
  }

  const row = await c.env.DB.prepare(
    `SELECT vpc.*, u.username FROM verified_profit_cards vpc JOIN users u ON u.id = vpc.user_id WHERE vpc.id = ? AND vpc.user_id = ? LIMIT 1`
  ).bind(id, user.id).first<{
    id: string;
    username: string;
    mode: 'LIVE' | 'PAPER';
    period: string;
    trades_count: number;
    win_rate: number;
    net_pnl_usd: number;
    roi_pct: number;
    profit_factor: number;
    exchange_provider: string;
    strategy_name: string;
    payload_json: string;
    trade_source?: string | null;
    entry_price?: number | null;
    exit_price?: number | null;
    signal_name?: string | null;
    token_address?: string | null;
    chain_id?: string | null;
    token_image_url?: string | null;
    issued_at: string;
  }>();

  if (!row) return c.json({ error: 'Card not found' }, 404);

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(row.payload_json || '{}') as Record<string, unknown>;
  } catch { /* ignore */ }

  const tokenLogoDataUri = await resolveTokenLogoPngDataUri({
    baseSymbol: (typeof parsed.baseSymbol === 'string' ? parsed.baseSymbol : undefined) ||
      (typeof parsed.symbol === 'string' ? parsed.symbol : undefined) ||
      (typeof parsed.bestSymbol === 'string' ? parsed.bestSymbol : undefined),
    chainId: row.chain_id || (typeof parsed.chainId === 'string' ? parsed.chainId : undefined),
    tokenAddress: row.token_address || (typeof parsed.tokenAddress === 'string' ? parsed.tokenAddress : undefined),
    tokenImageUrl: row.token_image_url || (typeof parsed.tokenImageUrl === 'string' ? parsed.tokenImageUrl : undefined),
  }).catch(() => null);

  const layout = body.layout === 'vertical' ? 'vertical' : 'horizontal';
  const ri = buildCardRenderInputFromRow(row, layout, tokenLogoDataUri);
  const ok = await publishProfitCardToTelegram(
    c.env,
    user.telegramId,
    {
      ...ri,
      id: row.id,
    },
    layout
  );
  return c.json({ ok });
});

// =========================================================================
// Pro Quant Strategy IDE: Pine Script, Python & Visual Strategy Endpoints
// =========================================================================

tradingRoutes.get('/strategies', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT * FROM user_strategies WHERE user_id = ? ORDER BY updated_at DESC`
  ).bind(user.id).all<{
    id: string;
    user_id: string;
    name: string;
    description: string;
    language: CustomStrategyLanguage;
    code: string;
    timeframe: string;
    is_active: number;
    created_at: string;
    updated_at: string;
  }>().catch(() => ({ results: [] }));

  return c.json({
    samples: SAMPLE_CUSTOM_STRATEGIES,
    userStrategies: rows.results,
  });
});

tradingRoutes.post('/strategies/evaluate', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    language?: CustomStrategyLanguage;
    code?: string;
    symbol?: string;
    timeframe?: Timeframe;
    limit?: number;
  }>().catch(() => ({} as { language?: CustomStrategyLanguage; code?: string; symbol?: string; timeframe?: Timeframe; limit?: number }));

  const langMode: CustomStrategyLanguage =
    body.language === 'python' || body.language === 'visual' ? body.language : 'pine';
  const code = String(body.code || '');
  const symbol = normalizeCanonicalSymbol(body.symbol || 'BTCUSDT');
  const tf = (body.timeframe || '15m') as Timeframe;
  const limit = Math.min(500, Math.max(120, Number(body.limit || 500)));

  const { adapter } = await resolveUserExchangeAdapter(c.env, user.id, 'paper');
  const candles = await adapter.getKlines(symbol, tf, limit);
  const res = evaluateCustomStrategy(langMode, code, candles, tf);

  let backtestSummary = null;
  if (res.valid && candles.length >= 40) {
    const bt = runBacktest(candles, [], {
      symbol,
      strategyKey: langMode === 'pine' ? 'custom_pine' : langMode === 'python' ? 'custom_python' : 'custom_visual',
      timeframe: tf,
      initialBalance: 10000,
      marginPct: 10,
      leverage: 5,
      tp1ClosePct: 40,
      tp2ClosePct: 30,
      tp3ClosePct: 30,
      autoBreakevenOnTp1: true,
      moveSlToTp1OnTp2: true,
      customSignals: res.signals,
    });
    backtestSummary = {
      metrics: bt.metrics,
      equityCurve: bt.equityCurve,
      trades: bt.trades.slice(0, 40),
    };
  }

  return c.json({
    valid: res.valid,
    title: res.title,
    language: res.language,
    pineVersion: res.pineVersion,
    scriptKind: res.scriptKind,
    overlay: res.overlay,
    errors: res.errors,
    warnings: res.warnings,
    plots: res.plots,
    markers: res.markers,
    hlines: res.hlines ?? [],
    fills: res.fills ?? [],
    bgcolors: res.bgcolors ?? [],
    barcolors: res.barcolors ?? [],
    labels: res.labels ?? [],
    lines: res.lines ?? [],
    boxes: res.boxes ?? [],
    tables: res.tables ?? [],
    polylines: res.polylines ?? [],
    logs: res.logs ?? [],
    inputs: res.inputs ?? [],
    alertsTriggered: res.alertsTriggered ?? [],
    latestSignal: res.latestSignal,
    candles,
    backtestSummary,
  });
});

tradingRoutes.post('/strategies', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    id?: string;
    name?: string;
    description?: string;
    language?: CustomStrategyLanguage;
    code?: string;
    timeframe?: Timeframe;
  }>().catch(() => ({} as { id?: string; name?: string; description?: string; language?: CustomStrategyLanguage; code?: string; timeframe?: Timeframe }));

  const langMode: CustomStrategyLanguage =
    body.language === 'python' || body.language === 'visual' ? body.language : 'pine';
  const name = String(body.name || 'Custom Strategy').trim().slice(0, 80);
  const description = String(body.description || '').trim().slice(0, 240);
  const code = String(body.code || '');
  const tf = String(body.timeframe || '15m');

  if (!code.trim()) {
    return c.json({ error: 'کد استراتژی نمی‌تواند خالی باشد.' }, 400);
  }

  if (body.id) {
    const existing = await c.env.DB.prepare(
      `SELECT id FROM user_strategies WHERE id = ? AND user_id = ? LIMIT 1`
    ).bind(body.id, user.id).first<{ id: string }>();

    if (existing) {
      await c.env.DB.prepare(
        `UPDATE user_strategies SET name = ?, description = ?, language = ?, code = ?, timeframe = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`
      ).bind(name, description, langMode, code, tf, existing.id, user.id).run();
      const row = await c.env.DB.prepare(`SELECT * FROM user_strategies WHERE id = ?`).bind(existing.id).first();
      return c.json({ ok: true, strategy: row });
    }
  }

  const id = randomId('strat');
  await c.env.DB.prepare(
    `INSERT INTO user_strategies (id, user_id, name, description, language, code, timeframe, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
  ).bind(id, user.id, name, description, langMode, code, tf).run();

  const row = await c.env.DB.prepare(`SELECT * FROM user_strategies WHERE id = ?`).bind(id).first();
  await logAudit(c.env.DB, user.id, 'SYSTEM', 'INFO', `Saved custom ${langMode.toUpperCase()} strategy: ${name}`);
  return c.json({ ok: true, strategy: row });
});

tradingRoutes.delete('/strategies/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  await c.env.DB.prepare(`DELETE FROM user_strategies WHERE id = ? AND user_id = ?`).bind(id, user.id).run();
  await c.env.DB.prepare(
    `UPDATE bot_configs SET active_custom_strategy_id = NULL, strategy_key = CASE WHEN active_custom_strategy_id = ? THEN 'dollarino_v01' ELSE strategy_key END WHERE user_id = ?`
  ).bind(id, user.id).run();
  return c.json({ ok: true });
});

tradingRoutes.post('/strategies/:id/activate', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    `SELECT id, name, language, timeframe FROM user_strategies WHERE id = ? AND user_id = ? LIMIT 1`
  ).bind(id, user.id).first<{ id: string; name: string; language: CustomStrategyLanguage; timeframe: string }>();
  if (!row) return c.json({ error: 'Custom strategy not found' }, 404);

  const strategyKey = row.language === 'pine' ? 'custom_pine' : row.language === 'python' ? 'custom_python' : 'custom_visual';
  await toggleTradingEngine(c.env.DB, user.id, 'STRATEGY', true, {
    strategyKey,
    customStrategyId: row.id,
    auditSource: 'custom_strategy_activate',
  });
  await c.env.DB.prepare(
    `UPDATE bot_configs SET strategy_key = ?, active_custom_strategy_id = ?, entry_timeframe = ?, updated_at = datetime('now') WHERE user_id = ?`
  ).bind(strategyKey, row.id, row.timeframe || '15m', user.id).run();

  await logAudit(c.env.DB, user.id, 'SYSTEM', 'INFO', `Activated custom ${row.language.toUpperCase()} strategy "${row.name}" for autonomous execution`);
  return c.json({ ok: true, strategyKey, activeCustomStrategyId: row.id, name: row.name });
});

// =========================================================================
// Live AI Signal Scanner & Instant Autonomous Trigger
// =========================================================================
tradingRoutes.post('/ai-scan-now', async (c) => {
  const user = c.get('user');
  const isPrivileged = user.role === 'owner' || user.role === 'admin';
  const rl = await enforceRateLimit(c.env, `aiscan:${user.id}`, 10, 180, { bypass: isPrivileged });
  if (!rl.allowed) {
    return c.json({ ok: false, error: `لطفاً برای اسکن مجدد هوشمند ${rl.retryAfterSec} ثانیه صبر کنید.` }, 429);
  }
  const body = await c.req.json<{
    symbol?: string;
    symbols?: string[];
    timeframe?: Timeframe;
    autoExecute?: boolean;
  }>().catch(() => ({} as { symbol?: string; symbols?: string[]; timeframe?: Timeframe; autoExecute?: boolean }));

  const cfg = await c.env.DB.prepare('SELECT * FROM bot_configs WHERE user_id = ?')
    .bind(user.id).first<UserBotConfigRow>();

  const tf: Timeframe = (body.timeframe || cfg?.entry_timeframe || '15m') as Timeframe;
  const htf: Timeframe = cfg?.higher_timeframe || (tf === '5m' ? '15m' : tf === '15m' ? '1h' : '4h');
  const requestedList = Array.isArray(body.symbols) && body.symbols.length
    ? body.symbols.map((s) => normalizeCanonicalSymbol(s)).slice(0, 6)
    : body.symbol
      ? [normalizeCanonicalSymbol(body.symbol)]
      : [cfg?.symbol || 'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'BNBUSDT'];

  const uniqueSymbols = Array.from(new Set(requestedList));
  const { adapter } = await resolveUserExchangeAdapter(
    c.env,
    user.id,
    cfg?.trading_mode === 'PAPER' ? 'paper' : undefined
  );

  let canExecute = false;
  if (body.autoExecute) {
    const onboardingGate = await checkPreTradeOnboardingGate(c.env.DB, user.id);
    if (!onboardingGate.ok) {
      return c.json({ ok: false, error: onboardingGate.error, code: onboardingGate.code }, 403);
    }
    canExecute = true;
  }

  const results = await Promise.all(
    uniqueSymbols.map(async (sym) => {
      try {
        const [ltfRaw, htfRaw] = await Promise.all([
          adapter.getKlines(sym, tf, 180),
          adapter.getKlines(sym, htf, 90).catch(() => []),
        ]);
        const ltfClosed = selectClosedCandles(ltfRaw, tf);
        const htfClosed = selectClosedCandles(htfRaw, htf);
        const decision = await runAutonomousAITrader(c.env, user.id, {
          symbol: sym,
          timeframe: tf,
          higherTimeframe: htf,
          candles: ltfClosed.length >= 35 ? ltfClosed : ltfRaw,
          htfCandles: htfClosed.length >= 25 ? htfClosed : htfRaw,
          maxLeverage: cfg?.market_type === 'SPOT' ? 1 : Math.max(1, cfg?.max_leverage ?? 10),
          minConfidence: cfg?.ai_min_confidence ?? 60,
          bypassCache: true,
        });

        let signalId: string | null = null;
        let executed = false;
        let pendingConfirm = false;
        let executeNote = '';

        if (decision.ok && (decision.action === 'LONG' || decision.action === 'SHORT')) {
          signalId = randomId('sig');
          const sigObj = {
            symbol: sym,
            direction: decision.action as Direction,
            timeframe: tf,
            price: String(decision.entry),
            stopLoss: String(decision.stopLoss),
            leverage: cfg?.market_type === 'SPOT' ? 1 : decision.leverage,
            tp1: String(decision.tp1),
            tp2: String(decision.tp2),
            tp3: String(decision.tp3),
            engineKey: 'ai_autonomous_agent',
            engineLabel: resolveEngineDisplayLabel('ai_autonomous_agent'),
            reason: decision.thesis,
          };
          await c.env.DB.prepare(
            `INSERT INTO signals (id, user_id, symbol, direction, timeframe, price, stop_loss, tp1, tp2, tp3, leverage, raw_text, source, engine_source, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ai_agent', 'ai_autonomous_agent', 'NEW')`
          ).bind(
            signalId,
            user.id,
            sym,
            sigObj.direction,
            tf,
            sigObj.price,
            sigObj.stopLoss,
            sigObj.tp1,
            sigObj.tp2,
            sigObj.tp3,
            sigObj.leverage,
            formatDollarinoSignal(sigObj)
          ).run().catch(() => {});

          if (canExecute && decision.confidence >= (cfg?.ai_min_confidence ?? 60)) {
            const execRes = await executeSignalForUser(c.env, user.id, sigObj, {
              signalId,
              strategyKey: 'ai_autonomous_agent',
              aiConfidence: decision.confidence,
              aiReasoning: decision.thesis,
              marketType: cfg?.market_type ?? 'FUTURES',
            }).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : 'Execution skipped' }));
            executed = Boolean(execRes.ok);
            const errStr = 'error' in execRes ? String(execRes.error || '') : '';
            pendingConfirm = !executed && errStr.startsWith('MANUAL_CONFIRM_REQUIRED');
            executeNote = pendingConfirm
              ? 'در صف تایید دستی شما قرار گرفت'
              : errStr || ('tradeId' in execRes && execRes.tradeId ? `Trade #${execRes.tradeId}` : '');
            if (executed) {
              await c.env.DB.prepare(`UPDATE signals SET status = 'EXECUTED' WHERE id = ?`).bind(signalId).run().catch(() => {});
              invalidateLiveTicksCache(c.env.DB, user.id);
            } else if (pendingConfirm) {
              await c.env.DB.prepare(`UPDATE signals SET status = 'PENDING_CONFIRM' WHERE id = ?`).bind(signalId).run().catch(() => {});
              invalidateLiveTicksCache(c.env.DB, user.id);
            }
          }
        }

        await logAudit(
          c.env.DB,
          user.id,
          'AI_AGENT',
          decision.ok ? 'INFO' : 'WARN',
          `[اسکن فوری AI] ${sym} (${tf}): ${decision.action} (${decision.confidence}%) — ${decision.thesis}`,
          sym,
          decision
        ).catch(() => {});

        return {
          symbol: sym,
          timeframe: tf,
          signalId,
          executed,
          pendingConfirm,
          executeNote,
          ...decision,
        };
      } catch (err) {
        return {
          symbol: sym,
          timeframe: tf,
          ok: false,
          action: 'HOLD' as const,
          confidence: 0,
          entry: 0,
          stopLoss: 0,
          tp1: 0,
          tp2: 0,
          tp3: 0,
          leverage: 1,
          rrRatio: 0,
          thesis: err instanceof Error ? err.message : 'Scan failed',
          invalidation: 'Retry',
          executed: false,
        };
      }
    })
  );

  return c.json({ ok: true, results });
});

// =========================================================================
// Live Price Alerts (Web + Telegram Trigger via TradingBotCoordinator)
// =========================================================================
tradingRoutes.get('/alerts', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT * FROM price_alerts WHERE user_id = ? ORDER BY is_active DESC, created_at DESC LIMIT 40`
  ).bind(user.id).all().catch(() => ({ results: [] }));
  return c.json({ alerts: rows.results });
});

tradingRoutes.post('/alerts', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    symbol?: string;
    condition?: 'ABOVE' | 'BELOW';
    targetPrice?: number;
    note?: string;
  }>().catch(() => ({} as { symbol?: string; condition?: 'ABOVE' | 'BELOW'; targetPrice?: number; note?: string }));

  const symbol = normalizeCanonicalSymbol(body.symbol || 'BTCUSDT');
  const targetPrice = Number(body.targetPrice);
  const condition = body.condition === 'BELOW' ? 'BELOW' : 'ABOVE';
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
    return c.json({ error: 'قیمت هدف معتبر نیست' }, 400);
  }

  const id = randomId('alrt');
  await c.env.DB.prepare(
    `INSERT INTO price_alerts (id, user_id, symbol, condition, target_price, note, is_active)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  ).bind(id, user.id, symbol, condition, targetPrice, (body.note || '').trim().slice(0, 140) || null).run();

  const doId = c.env.TRADING_BOT_DO.idFromName('global-coordinator');
  await c.env.TRADING_BOT_DO.get(doId).fetch('https://do/start').catch(() => {});

  const row = await c.env.DB.prepare(`SELECT * FROM price_alerts WHERE id = ?`).bind(id).first();
  return c.json({ ok: true, alert: row }, 201);
});

tradingRoutes.delete('/alerts/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  await c.env.DB.prepare(`DELETE FROM price_alerts WHERE id = ? AND user_id = ?`).bind(id, user.id).run();
  return c.json({ ok: true });
});

// =========================================================================
// V11.2 Personal Account Notes & AI Actionable Suggestions (Portfolio Journal)
// =========================================================================
async function ensureAccountNotesTable(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS account_notes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'NOTE',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`
    )
    .run()
    .catch(() => {});
}

tradingRoutes.get('/notes', async (c) => {
  const user = c.get('user');
  await ensureAccountNotesTable(c.env.DB);
  const rows = await c.env.DB.prepare(
    `SELECT id, title, content, category, created_at FROM account_notes WHERE user_id = ? ORDER BY created_at DESC LIMIT 60`
  )
    .bind(user.id)
    .all<{ id: string; title: string; content: string; category: string; created_at: string }>()
    .catch(() => ({ results: [] }));
  return c.json({ ok: true, notes: rows.results });
});

tradingRoutes.post('/notes', async (c) => {
  const user = c.get('user');
  await ensureAccountNotesTable(c.env.DB);
  const body = await c.req
    .json<{ title?: string; content?: string; category?: string }>()
    .catch(() => ({} as { title?: string; content?: string; category?: string }));
  const content = String(body.content || '').trim().slice(0, 1500);
  if (!content) return c.json({ error: 'متن یادداشت نمی‌تواند خالی باشد.' }, 400);
  const title = String(body.title || '').trim().slice(0, 120);
  const category = ['NOTE', 'STRATEGY', 'AI_ADVICE'].includes(String(body.category || '').toUpperCase())
    ? String(body.category).toUpperCase()
    : 'NOTE';
  const id = randomId('note');
  await c.env.DB.prepare(
    `INSERT INTO account_notes (id, user_id, title, content, category) VALUES (?, ?, ?, ?, ?)`
  )
    .bind(id, user.id, title, content, category)
    .run();
  const note = await c.env.DB.prepare(`SELECT id, title, content, category, created_at FROM account_notes WHERE id = ?`)
    .bind(id)
    .first();
  return c.json({ ok: true, note }, 201);
});

tradingRoutes.delete('/notes/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  await ensureAccountNotesTable(c.env.DB);
  await c.env.DB.prepare(`DELETE FROM account_notes WHERE id = ? AND user_id = ?`).bind(id, user.id).run();
  return c.json({ ok: true });
});

// =========================================================================
// Institutional-Grade Multi-Engine Trade Reports & Export (CSV / JSON)
// =========================================================================

tradingRoutes.get('/reports', async (c) => {
  const user = c.get('user');
  const modeQ = String(c.req.query('mode') || '').toUpperCase();
  const cfgModeRow =
    modeQ === 'PAPER' || modeQ === 'LIVE' || modeQ === 'ALL'
      ? null
      : await c.env.DB.prepare(`SELECT trading_mode FROM bot_configs WHERE user_id = ? LIMIT 1`)
          .bind(user.id)
          .first<{ trading_mode: string }>()
          .catch(() => null);

  const resolvedMode: ReportModeFilter =
    modeQ === 'LIVE' || modeQ === 'PAPER' || modeQ === 'ALL'
      ? (modeQ as ReportModeFilter)
      : cfgModeRow?.trading_mode === 'LIVE'
        ? 'LIVE'
        : 'PAPER';

  const engineQ = String(c.req.query('engine') || 'ALL').toLowerCase();
  const periodQ = String(c.req.query('period') || 'ALL').toUpperCase();
  const statusQ = String(c.req.query('status') || 'CLOSED').toUpperCase();
  const directionQ = String(c.req.query('direction') || 'ALL').toUpperCase();
  const symbolQ = String(c.req.query('symbol') || '').trim();
  const limitQ = Number(c.req.query('limit') || 300);

  const report = await buildComprehensiveTradeReport(c.env, user.id, {
    mode: resolvedMode,
    engine: (['futures', 'spot', 'dex', 'sniper', 'copy'].includes(engineQ) ? engineQ : 'ALL') as ReportEngineFilter,
    period: (['24H', '7D', '30D', '90D', 'ALL'].includes(periodQ) ? periodQ : 'ALL') as ReportPeriod,
    status: (['CLOSED', 'OPEN', 'ALL'].includes(statusQ) ? statusQ : 'CLOSED') as ReportStatusFilter,
    direction: directionQ === 'LONG' || directionQ === 'SHORT' ? directionQ : 'ALL',
    symbol: symbolQ || undefined,
    limit: Number.isFinite(limitQ) ? limitQ : 300,
  });
  return c.json({ ok: true, report });
});

tradingRoutes.get('/reports/export', async (c) => {
  const user = c.get('user');
  const format = String(c.req.query('format') || 'csv').toLowerCase();
  const modeQ = String(c.req.query('mode') || 'PAPER').toUpperCase();
  const engineQ = String(c.req.query('engine') || 'ALL').toLowerCase();
  const periodQ = String(c.req.query('period') || 'ALL').toUpperCase();
  const statusQ = String(c.req.query('status') || 'CLOSED').toUpperCase();

  const report = await buildComprehensiveTradeReport(c.env, user.id, {
    mode: (['PAPER', 'LIVE', 'ALL'].includes(modeQ) ? modeQ : 'PAPER') as ReportModeFilter,
    engine: (['futures', 'spot', 'dex', 'sniper', 'copy'].includes(engineQ) ? engineQ : 'ALL') as ReportEngineFilter,
    period: (['24H', '7D', '30D', '90D', 'ALL'].includes(periodQ) ? periodQ : 'ALL') as ReportPeriod,
    status: (['CLOSED', 'OPEN', 'ALL'].includes(statusQ) ? statusQ : 'CLOSED') as ReportStatusFilter,
    symbol: String(c.req.query('symbol') || '').trim() || undefined,
    limit: 500,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'json') {
    return new Response(JSON.stringify({ ok: true, report }, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="dollarino-trade-report-${stamp}.json"`,
      },
    });
  }

  const csv = tradeReportToCsv(report);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="dollarino-trade-report-${stamp}.csv"`,
    },
  });
});



