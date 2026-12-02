import {
  computeDynamicRecommendedSettings,
  resolveEffectiveBotCapital,
  type Direction,
  type MarketType,
  type TradingMode,
} from '@dollarino/core';
import {
  isPaperCopyPositionRow,
  isPaperDexTradeRow,
  round2,
} from './portfolio-accounting.js';

export interface CapitalConfigInput {
  trading_mode?: TradingMode | string | null;
  bot_budget_mode?: string | null;
  bot_budget_usd?: number | null;
  bot_budget_pct?: number | null;
  paper_balance?: string | number | null;
  risk_profile_json?: string | null;
}

export interface UserCapitalSummary {
  walletTotalUsd: number;
  walletFreeUsd: number;
  budgetMode: 'FULL_BALANCE' | 'FIXED_USD' | 'PERCENT_OF_BALANCE';
  budgetUsd: number;
  budgetPct: number;
  effectiveCapitalUsd: number;
  lockedMarginUsd: number;
  pendingReservedUsd: number;
  usedMarginUsd: number;
  remainingBudgetUsd: number;
  isCapped: boolean;
  recommended: ReturnType<typeof computeDynamicRecommendedSettings>;
}

/**
 * Single authoritative source of truth for cross-engine capital accounting across all 5 engines
 * (CENTRAL_AI, MY_AI, STRATEGY, COPY_TRADE, LISTING_SNIPER) plus manual MARKET & pending LIMIT orders.
 */
export async function resolveUserCapitalSummary(
  db: D1Database,
  userId: string,
  cfg: CapitalConfigInput | null,
  balance?: { free?: string | number; total?: string | number } | null,
  prefetched?: {
    usedTradesMarginUsd?: number;
    usedSniperUsd?: number;
    usedPerpUsd?: number;
    pendingReservedUsd?: number;
  }
): Promise<UserCapitalSummary> {
  const mode = cfg?.trading_mode === 'LIVE' ? 'LIVE' : 'PAPER';
  let usedTrades = prefetched?.usedTradesMarginUsd;
  let usedDexOpen = 0;
  let usedDexPending = 0;
  let usedCopyOpen = 0;
  let usedCopyPending = 0;
  let usedPerpOpen = 0;
  let pendingOrdersUsd = 0;

  const needDexCopyQueries = prefetched?.usedSniperUsd === undefined;
  const hasPrefetchedPerp = prefetched?.usedPerpUsd !== undefined;
  const hasPrefetchedPending = prefetched?.pendingReservedUsd !== undefined;

  const [openMarginRow, openDexRows, openCopyRows, openPerpRows, pendingLimitRows] = await Promise.all([
    usedTrades === undefined
      ? db
          .prepare(
            `SELECT COALESCE(SUM(CAST(margin_used AS REAL) * (CAST(remaining_quantity AS REAL) / MAX(1e-9, CAST(initial_quantity AS REAL)))), 0) AS used_margin
             FROM trades WHERE user_id = ? AND status = 'OPEN' AND mode = ?`
          )
          .bind(userId, mode)
          .first<{ used_margin: number }>()
          .catch(() => ({ used_margin: 0 }))
      : Promise.resolve({ used_margin: usedTrades }),
    needDexCopyQueries
      ? db
          .prepare(`SELECT amount_usd, tx_hash, note, status FROM dex_trades WHERE user_id = ? AND status IN ('OPEN', 'PENDING_SIGN')`)
          .bind(userId)
          .all<{ amount_usd: number; tx_hash: string | null; note: string | null; status: string }>()
          .catch(() => ({ results: [] as Array<{ amount_usd: number; tx_hash: string | null; note: string | null; status: string }> }))
      : Promise.resolve({ results: [] as Array<{ amount_usd: number; tx_hash: string | null; note: string | null; status: string }> }),
    needDexCopyQueries
      ? db
          .prepare(`SELECT margin_usd, remaining_pct, execution_mode, tx_hash, status FROM copy_positions_v2 WHERE user_id = ? AND status IN ('OPEN', 'PENDING_TRUST_SIGN')`)
          .bind(userId)
          .all<{ margin_usd: number; remaining_pct: number; execution_mode: string; tx_hash: string | null; status: string }>()
          .catch(() => ({ results: [] as Array<{ margin_usd: number; remaining_pct: number; execution_mode: string; tx_hash: string | null; status: string }> }))
      : Promise.resolve({ results: [] as Array<{ margin_usd: number; remaining_pct: number; execution_mode: string; tx_hash: string | null; status: string }> }),
    hasPrefetchedPerp
      ? Promise.resolve({ results: [] as Array<{ margin_usd: number; execution_kind: string; status: string }> })
      : db
          .prepare(`SELECT margin_usd, execution_kind, status FROM perp_dex_orders WHERE user_id = ? AND status IN ('OPEN', 'FILLED')`)
          .bind(userId)
          .all<{ margin_usd: number; execution_kind: string; status: string }>()
          .catch(() => ({ results: [] as Array<{ margin_usd: number; execution_kind: string; status: string }> })),
    hasPrefetchedPending
      ? Promise.resolve({ results: [] as Array<{ price: string; quantity: string; leverage: number; market_type?: MarketType | string | null }> })
      : db
          .prepare(`SELECT price, quantity, leverage, market_type FROM pending_orders WHERE user_id = ? AND status = 'PENDING' AND mode = ?`)
          .bind(userId, mode)
          .all<{ price: string; quantity: string; leverage: number; market_type?: MarketType | string | null }>()
          .catch(() => ({ results: [] as Array<{ price: string; quantity: string; leverage: number; market_type?: MarketType | string | null }> })),
  ]);

  usedTrades = Math.max(0, Number(openMarginRow?.used_margin ?? 0));

  if (needDexCopyQueries) {
    for (const d of openDexRows.results || []) {
      const isPaper = isPaperDexTradeRow(d);
      if ((mode === 'PAPER' && isPaper) || (mode === 'LIVE' && !isPaper)) {
        const amt = Math.max(0, Number(d.amount_usd || 0));
        if (d.status === 'OPEN') {
          usedDexOpen += amt;
        } else if (d.status === 'PENDING_SIGN') {
          usedDexPending += amt;
        }
      }
    }
    for (const cp of openCopyRows.results || []) {
      const isPaper = isPaperCopyPositionRow(cp);
      if ((mode === 'PAPER' && isPaper) || (mode === 'LIVE' && !isPaper)) {
        const remRatio = Math.max(0, Math.min(100, Number(cp.remaining_pct ?? 100))) / 100;
        const amt = Math.max(0, Number(cp.margin_usd || 0) * remRatio);
        if (cp.status === 'OPEN') {
          usedCopyOpen += amt;
        } else if (cp.status === 'PENDING_TRUST_SIGN') {
          usedCopyPending += amt;
        }
      }
    }
  } else {
    usedDexOpen = Math.max(0, Number(prefetched?.usedSniperUsd ?? 0));
    if (!hasPrefetchedPending) {
      // Still include PENDING_SIGN / PENDING_TRUST_SIGN reservations if caller did not prefetch pendingReservedUsd
      const [pendingDex, pendingCopy] = await Promise.all([
        db
          .prepare(`SELECT amount_usd, tx_hash, note FROM dex_trades WHERE user_id = ? AND status = 'PENDING_SIGN'`)
          .bind(userId)
          .all<{ amount_usd: number; tx_hash: string | null; note: string | null }>()
          .catch(() => ({ results: [] as Array<{ amount_usd: number; tx_hash: string | null; note: string | null }> })),
        db
          .prepare(`SELECT margin_usd, remaining_pct, execution_mode, tx_hash FROM copy_positions_v2 WHERE user_id = ? AND status = 'PENDING_TRUST_SIGN'`)
          .bind(userId)
          .all<{ margin_usd: number; remaining_pct: number; execution_mode: string; tx_hash: string | null }>()
          .catch(() => ({ results: [] as Array<{ margin_usd: number; remaining_pct: number; execution_mode: string; tx_hash: string | null }> })),
      ]);
      for (const d of pendingDex.results || []) {
        const isPaper = isPaperDexTradeRow(d);
        if ((mode === 'PAPER' && isPaper) || (mode === 'LIVE' && !isPaper)) {
          usedDexPending += Math.max(0, Number(d.amount_usd || 0));
        }
      }
      for (const cp of pendingCopy.results || []) {
        const isPaper = isPaperCopyPositionRow(cp);
        if ((mode === 'PAPER' && isPaper) || (mode === 'LIVE' && !isPaper)) {
          const remRatio = Math.max(0, Math.min(100, Number(cp.remaining_pct ?? 100))) / 100;
          usedCopyPending += Math.max(0, Number(cp.margin_usd || 0) * remRatio);
        }
      }
    }
  }

  if (hasPrefetchedPerp) {
    usedPerpOpen = Math.max(0, Number(prefetched?.usedPerpUsd ?? 0));
  } else {
    for (const po of openPerpRows.results || []) {
      const isPaperPerp = po.execution_kind === 'PAPER' || po.execution_kind === 'PAPER_SIMULATOR';
      if ((mode === 'PAPER' && isPaperPerp) || (mode === 'LIVE' && !isPaperPerp)) {
        usedPerpOpen += Math.max(0, Number(po.margin_usd || 0));
      }
    }
  }

  if (hasPrefetchedPending) {
    pendingOrdersUsd = Math.max(0, Number(prefetched?.pendingReservedUsd ?? 0));
    usedDexPending = 0;
    usedCopyPending = 0;
  } else {
    for (const lim of pendingLimitRows.results || []) {
      const px = Number(lim.price || 0);
      const qty = Number(lim.quantity || 0);
      const isSpot = String(lim.market_type || '').toUpperCase() === 'SPOT';
      const lev = isSpot ? 1 : Math.max(1, Number(lim.leverage || 1));
      if (Number.isFinite(px) && px > 0 && Number.isFinite(qty) && qty > 0) {
        pendingOrdersUsd += (px * qty) / lev;
      }
    }
  }

  const lockedMarginUsd = round2(Math.max(0, usedTrades) + usedDexOpen + usedCopyOpen + usedPerpOpen);
  const pendingReservedUsd = round2(pendingOrdersUsd + usedDexPending + usedCopyPending);
  const usedMarginUsd = round2(lockedMarginUsd + pendingReservedUsd);

  const rawPaperBal =
    cfg?.paper_balance !== undefined && cfg?.paper_balance !== null && cfg?.paper_balance !== ''
      ? Number(cfg.paper_balance)
      : 10000;
  const fallbackFree = mode === 'LIVE' ? 0 : (Number.isFinite(rawPaperBal) ? rawPaperBal : 10000);
  const hasExplicitFree = balance?.free !== undefined && balance?.free !== null;
  const walletFreeUsd = round2(Math.max(0, Number(hasExplicitFree ? balance!.free : fallbackFree) || 0));
  const computedTotal = round2(walletFreeUsd + lockedMarginUsd);
  const explicitTotal = Number(balance?.total ?? 0);
  const walletTotalUsd = round2(explicitTotal > 0 ? Math.max(computedTotal, explicitTotal) : computedTotal);

  const budgetModeRaw = String(cfg?.bot_budget_mode || 'FULL_BALANCE').toUpperCase();
  const fixedUsd = Math.max(0, Number(cfg?.bot_budget_usd || 0));
  // If LIVE caller didn't pass live wallet balance yet and user has explicit FIXED_USD cap,
  // still enforce the configured FIXED_USD cap against usedMarginUsd instead of collapsing to $0.
  const effectiveBalanceBasis =
    mode === 'LIVE' && !hasExplicitFree && walletTotalUsd <= 0 && budgetModeRaw === 'FIXED_USD' && fixedUsd > 0
      ? fixedUsd
      : walletTotalUsd;

  const cap = resolveEffectiveBotCapital({
    walletBalanceUsd: effectiveBalanceBasis,
    budgetMode: cfg?.bot_budget_mode,
    budgetUsd: cfg?.bot_budget_usd,
    budgetPct: cfg?.bot_budget_pct,
  });

  let preset: 'conservative' | 'balanced' | 'aggressive' = 'balanced';
  try {
    if (cfg?.risk_profile_json) {
      const rp = JSON.parse(cfg.risk_profile_json) as { preset?: string };
      if (rp.preset === 'conservative' || rp.preset === 'aggressive') preset = rp.preset;
    }
  } catch { /* balanced */ }

  const availableUnreservedFreeUsd =
    mode === 'LIVE' && !hasExplicitFree && walletTotalUsd <= 0
      ? Math.max(0, cap.effectiveCapitalUsd - usedMarginUsd)
      : Math.max(0, walletFreeUsd - pendingReservedUsd);

  const remainingBudgetUsd = round2(
    Math.max(0, Math.min(availableUnreservedFreeUsd, cap.effectiveCapitalUsd - usedMarginUsd))
  );

  return {
    walletTotalUsd,
    walletFreeUsd,
    budgetMode: cap.budgetMode,
    budgetUsd: fixedUsd,
    budgetPct: Math.max(5, Math.min(100, Number(cfg?.bot_budget_pct ?? 100))),
    effectiveCapitalUsd: round2(cap.effectiveCapitalUsd),
    lockedMarginUsd,
    pendingReservedUsd,
    usedMarginUsd,
    remainingBudgetUsd,
    isCapped: cap.isCapped || cap.budgetMode === 'FIXED_USD' || cap.budgetMode === 'PERCENT_OF_BALANCE',
    recommended: computeDynamicRecommendedSettings(cap.effectiveCapitalUsd, preset),
  };
}

export interface IdempotencyRecord {
  status: 'IN_FLIGHT' | 'COMPLETED';
  createdAt: number;
  result?: unknown;
}

const EXECUTION_IDEMPOTENCY_CACHE = new Map<string, IdempotencyRecord>();
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;

export function claimExecutionIdempotency(
  userId: string,
  scope: string,
  key?: string | null
): { claimed: true; cacheKey: string } | { claimed: false; inFlight: boolean; cachedResult?: unknown } | null {
  const clean = typeof key === 'string' ? key.trim() : '';
  if (!clean) return null;

  const now = Date.now();
  if (EXECUTION_IDEMPOTENCY_CACHE.size > 500) {
    for (const [k, v] of EXECUTION_IDEMPOTENCY_CACHE.entries()) {
      if (now - v.createdAt > IDEMPOTENCY_TTL_MS) {
        EXECUTION_IDEMPOTENCY_CACHE.delete(k);
      }
    }
  }

  const cacheKey = `${userId}:${scope}:${clean}`;
  const existing = EXECUTION_IDEMPOTENCY_CACHE.get(cacheKey);
  if (existing && now - existing.createdAt <= IDEMPOTENCY_TTL_MS) {
    if (existing.status === 'IN_FLIGHT') {
      return { claimed: false, inFlight: true };
    }
    return { claimed: false, inFlight: false, cachedResult: existing.result };
  }

  EXECUTION_IDEMPOTENCY_CACHE.set(cacheKey, { status: 'IN_FLIGHT', createdAt: now });
  return { claimed: true, cacheKey };
}

export function completeExecutionIdempotency(cacheKey: string | null | undefined, result: unknown): void {
  if (!cacheKey) return;
  EXECUTION_IDEMPOTENCY_CACHE.set(cacheKey, {
    status: 'COMPLETED',
    createdAt: Date.now(),
    result,
  });
}

export function releaseExecutionIdempotency(cacheKey: string | null | undefined): void {
  if (!cacheKey) return;
  EXECUTION_IDEMPOTENCY_CACHE.delete(cacheKey);
}

export function computeOrderMarginUsd(params: {
  price: number | string;
  quantity: number | string;
  leverage?: number | string | null;
  marketType?: MarketType | Direction | string | null;
}): number {
  const px = Number(params.price || 0);
  const qty = Number(params.quantity || 0);
  const isSpot = String(params.marketType || '').toUpperCase() === 'SPOT';
  const lev = isSpot ? 1 : Math.max(1, Number(params.leverage || 1));
  if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(qty) || qty <= 0) return 0;
  return round2((px * qty) / lev);
}
