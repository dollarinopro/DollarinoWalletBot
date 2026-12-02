import type { ChainId, CopyPosition, CopyRule, TpSlUnit } from './wallet-types.js';

export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function round6(v: number): number {
  return Math.round((v + Number.EPSILON) * 1_000_000) / 1_000_000;
}

export function estimateChainGasUsd(chain: ChainId): number {
  switch (chain) {
    case 'ethereum':
      return 1.8;
    case 'tron':
      return 0.45;
    case 'bsc':
      return 0.14;
    case 'arbitrum':
      return 0.06;
    case 'base':
      return 0.04;
    case 'solana':
    default:
      return 0.015;
  }
}

export function estimateDexFeeRate(chain: ChainId): number {
  return chain === 'solana' ? 0.0025 : 0.003;
}

/**
 * Realistic constant-product AMM slippage + DEX LP/router fee + network gas model,
 * used identically across Demo (Paper) and Live execution accounting.
 */
export function computeRealisticDexCost(params: {
  chain: ChainId;
  amountUsd: number;
  liquidityUsd?: number;
  overrideImpactPct?: number;
  overrideGasUsd?: number;
}): {
  poolLiquidityUsd: number;
  impactPct: number;
  dexFeeUsd: number;
  gasUsd: number;
  slippageUsd: number;
  swapFeeAndGasUsd: number;
  totalImpactAndFeeUsd: number;
} {
  const cleanAmt = Math.max(0, Number(params.amountUsd || 0));
  const poolLiquidityUsd = Math.max(4_000, Number(params.liquidityUsd || 65_000));
  const rawAmmImpact = cleanAmt > 0 ? ((2 * cleanAmt) / poolLiquidityUsd) * 100 : 0.08;
  const impactPct =
    typeof params.overrideImpactPct === 'number' && Number.isFinite(params.overrideImpactPct)
      ? Math.max(0.05, Math.min(20, Number(params.overrideImpactPct.toFixed(3))))
      : Math.max(0.08, Math.min(18, Number(rawAmmImpact.toFixed(3))));
  const dexFeeUsd = round2(cleanAmt * estimateDexFeeRate(params.chain));
  const gasUsd = cleanAmt > 0 ? round2(params.overrideGasUsd ?? estimateChainGasUsd(params.chain)) : 0;
  const slippageUsd = round2(cleanAmt * (impactPct / 100));
  const swapFeeAndGasUsd = round2(dexFeeUsd + gasUsd);
  const totalImpactAndFeeUsd = round2(slippageUsd + swapFeeAndGasUsd);
  return {
    poolLiquidityUsd,
    impactPct,
    dexFeeUsd,
    gasUsd,
    slippageUsd,
    swapFeeAndGasUsd,
    totalImpactAndFeeUsd,
  };
}

/**
 * Compute exact SL and TP1 / TP2 / TP3 target prices from either:
 *  - Percentage mode ('percent'): e.g. SL = 15% below entry, TP1 = 20% above entry
 *  - Fixed USD mode ('usd'): e.g. SL = -$2 loss on a $10 position -> -20% below entry
 */
export function computeTpSlPrices(params: {
  entryPriceUsd: number;
  positionSizeUsd: number;
  unit: TpSlUnit;
  slValue: number;
  tp1Target: number;
  tp2Target: number;
  tp3Target: number;
}): {
  slPriceUsd: number;
  tp1PriceUsd: number;
  tp2PriceUsd: number;
  tp3PriceUsd: number;
  slPctEffective: number;
  tp1PctEffective: number;
  tp2PctEffective: number;
  tp3PctEffective: number;
} {
  const entry = Math.max(params.entryPriceUsd, 1e-12);
  const size = Math.max(params.positionSizeUsd, 0.01);

  const toPct = (val: number): number => {
    const clean = Math.max(0.1, Math.abs(val));
    if (params.unit === 'percent') return clean;
    // Fixed USD PnL target converted to percentage move on the initial position size
    return (clean / size) * 100;
  };

  const slPctEffective = Math.min(95, toPct(params.slValue));
  const tp1PctEffective = toPct(params.tp1Target);
  const tp2PctEffective = Math.max(tp1PctEffective + 1, toPct(params.tp2Target));
  const tp3PctEffective = Math.max(tp2PctEffective + 1, toPct(params.tp3Target));

  return {
    slPriceUsd: entry * (1 - slPctEffective / 100),
    tp1PriceUsd: entry * (1 + tp1PctEffective / 100),
    tp2PriceUsd: entry * (1 + tp2PctEffective / 100),
    tp3PriceUsd: entry * (1 + tp3PctEffective / 100),
    slPctEffective: round2(slPctEffective),
    tp1PctEffective: round2(tp1PctEffective),
    tp2PctEffective: round2(tp2PctEffective),
    tp3PctEffective: round2(tp3PctEffective),
  };
}

/**
 * Validates that TP1/TP2/TP3 sell allocations sum to <= 100% and normalizes them safely.
 */
export function normalizeTpSellPcts(tp1SellPct: number, tp2SellPct: number, tp3SellPct: number): [number, number, number] {
  const a = Math.max(0, Math.min(100, tp1SellPct));
  const b = Math.max(0, Math.min(100 - a, tp2SellPct));
  const c = Math.max(0, Math.min(100 - a - b, tp3SellPct));
  if (a + b + c <= 0) return [40, 35, 25];
  return [round2(a), round2(b), round2(c)];
}

/**
 * Enforces strict isolated per-trader budget cap (e.g., max $10 for Trader A even if Vault/Wallet holds $1,000).
 */
export function computeAllowedTradeSizeUsd(rule: Pick<CopyRule, 'allocatedBudgetUsd' | 'spentBudgetUsd' | 'perTradeMode' | 'perTradeValue'>, freeVaultUsd: number): {
  allowed: boolean;
  tradeSizeUsd: number;
  remainingRuleBudgetUsd: number;
  reason?: string;
} {
  const remainingRuleBudget = Math.max(0, round2(rule.allocatedBudgetUsd - rule.spentBudgetUsd));
  if (remainingRuleBudget < 1) {
    return {
      allowed: false,
      tradeSizeUsd: 0,
      remainingRuleBudgetUsd: remainingRuleBudget,
      reason: 'سقف بودجه اختصاص‌داده‌شده به این تریدر تکمیل شده است',
    };
  }
  const desired =
    rule.perTradeMode === 'percent_of_budget'
      ? (rule.allocatedBudgetUsd * Math.max(5, Math.min(100, rule.perTradeValue))) / 100
      : Math.max(1, rule.perTradeValue);

  const capped = round2(Math.min(desired, remainingRuleBudget, freeVaultUsd));
  if (capped < 1) {
    return {
      allowed: false,
      tradeSizeUsd: 0,
      remainingRuleBudgetUsd: remainingRuleBudget,
      reason: 'موجودی آزاد خزانه برای این معامله کافی نیست',
    };
  }
  return {
    allowed: true,
    tradeSizeUsd: capped,
    remainingRuleBudgetUsd: remainingRuleBudget,
  };
}

export interface PositionEvaluationResult {
  updated: CopyPosition;
  triggeredEvents: Array<{
    type: 'tp1' | 'tp2' | 'tp3' | 'sl' | 'trailing_sl' | 'breakeven_armed' | 'profit_lock_armed';
    soldUsd: number;
    realizedPnlDeltaUsd: number;
    priceUsd: number;
    label: string;
  }>;
  returnedToVaultUsd: number;
}

/**
 * Evaluates a live open position against a new market price:
 *  - Inline Compound Strategy Profit-Lock Ratchet (e.g. 3% profit lock + trend trailing without losing the 3%!)
 *  - Updates highestPriceUsd & trailing SL
 *  - Executes partial sells at TP1, TP2, TP3
 *  - Moves SL to Breakeven after TP1 if enabled
 *  - Closes remaining position if SL / Profit-Lock Trailing SL / TP3 hits
 */
export function evaluateOpenPositionTick(pos: CopyPosition, newPriceUsd: number, nowIso: string): PositionEvaluationResult {
  const p: CopyPosition = { ...pos };
  const events: PositionEvaluationResult['triggeredEvents'] = [];
  let returnedToVaultUsd = 0;

  if (p.status !== 'open' || newPriceUsd <= 0) {
    return { updated: p, triggeredEvents: events, returnedToVaultUsd: 0 };
  }

  p.currentPriceUsd = newPriceUsd;
  p.updatedAt = nowIso;

  // 1) Inline Compound Strategy Profit-Lock Ratchet (User exact formula: e.g. at +3% lock +3% floor & trail upward!)
  const lockTriggerPct = p.compoundManaged ? Math.max(0.5, p.profitLockTriggerPct ?? 3) : (p.profitLockTriggerPct ?? 0);
  if (lockTriggerPct > 0) {
    const currentGainPct = ((newPriceUsd - p.entryPriceUsd) / Math.max(1e-12, p.entryPriceUsd)) * 100;
    const floorPrice = p.entryPriceUsd * (1 + lockTriggerPct / 100);
    if (!p.profitLockArmed && currentGainPct >= lockTriggerPct) {
      p.profitLockArmed = true;
      p.profitLockFloorPriceUsd = floorPrice;
      if (p.slPriceUsd < floorPrice) {
        p.slPriceUsd = floorPrice;
      }
      events.push({
        type: 'profit_lock_armed',
        soldUsd: 0,
        realizedPnlDeltaUsd: 0,
        priceUsd: newPriceUsd,
        label: `قفل سود +${lockTriggerPct}% فعال شد — ادامه روند با تریلینگ بدون از دست دادن سود قفل‌شده`,
      });
    }
    if (p.profitLockArmed) {
      if (newPriceUsd > p.highestPriceUsd) {
        p.highestPriceUsd = newPriceUsd;
      }
      const retracePct = Math.max(0.3, Math.min(15, p.trailingRetracePct ?? 1.2));
      const trailCandidate = p.highestPriceUsd * (1 - retracePct / 100);
      const lockedFloor = Math.max(floorPrice, p.profitLockFloorPriceUsd || floorPrice);
      const nextProtectedSl = Math.max(lockedFloor, trailCandidate);
      if (nextProtectedSl > p.slPriceUsd) {
        p.slPriceUsd = nextProtectedSl;
      }
      if (p.slPriceUsd > (p.profitLockFloorPriceUsd || 0)) {
        p.profitLockFloorPriceUsd = p.slPriceUsd;
      }
    }
  }

  // 2) Standard peak price & trailing SL tracking
  if (newPriceUsd > p.highestPriceUsd) {
    p.highestPriceUsd = newPriceUsd;
    const canTrailNow = p.trailingSlEnabled && !p.profitLockArmed && (p.source !== 'compound_hunter' || p.tp1Hit);
    if (canTrailNow) {
      const effectiveSlPct = Math.max(5, Math.min(80, ((p.entryPriceUsd - computeBaseSlPrice(p)) / p.entryPriceUsd) * 100));
      const candidateTrailSl = p.highestPriceUsd * (1 - effectiveSlPct / 100);
      if (candidateTrailSl > p.slPriceUsd) {
        p.slPriceUsd = candidateTrailSl;
      }
    }
  }

  const executePartialSell = (sellPctOfInitial: number, type: 'tp1' | 'tp2' | 'tp3', label: string) => {
    const actualSellPct = Math.min(p.remainingPct, sellPctOfInitial);
    if (actualSellPct <= 0) return;
    const costBasisSlice = p.initialAmountUsd * (actualSellPct / 100);
    const priceMultiple = newPriceUsd / p.entryPriceUsd;
    const grossProceedsUsd = costBasisSlice * priceMultiple;
    const exitCost = computeRealisticDexCost({
      chain: p.chain,
      amountUsd: grossProceedsUsd,
      liquidityUsd: p.poolLiquidityUsd,
    });
    const exitDeductUsd = Math.min(round2(grossProceedsUsd), exitCost.totalImpactAndFeeUsd);
    const netProceedsUsd = round2(Math.max(0, grossProceedsUsd - exitDeductUsd));
    const pnlDelta = round2(netProceedsUsd - costBasisSlice);

    p.realizedPnlUsd = round2(p.realizedPnlUsd + pnlDelta);
    p.estimatedFeesUsd = round2((p.estimatedFeesUsd || 0) + exitDeductUsd);
    p.remainingPct = round2(Math.max(0, p.remainingPct - actualSellPct));
    p.remainingAmountUsd = round2(p.initialAmountUsd * (p.remainingPct / 100));
    returnedToVaultUsd = round2(returnedToVaultUsd + netProceedsUsd);

    events.push({
      type,
      soldUsd: netProceedsUsd,
      realizedPnlDeltaUsd: pnlDelta,
      priceUsd: newPriceUsd,
      label: `${label} (اسلیپیج ${exitCost.impactPct.toFixed(2)}% · کارمزد/گس $${exitDeductUsd})`,
    });
  };

  // Check TP1 -> TP2 -> TP3 in order
  if (!p.tp1Hit && newPriceUsd >= p.tp1PriceUsd) {
    p.tp1Hit = true;
    executePartialSell(p.tp1SellPct, 'tp1', 'حد سود اول (TP1)');
    if (p.autoBreakevenAfterTp1 && p.remainingPct > 0) {
      if (p.slPriceUsd < p.entryPriceUsd) {
        p.slPriceUsd = p.entryPriceUsd;
      }
      p.breakevenActive = true;
      events.push({
        type: 'breakeven_armed',
        soldUsd: 0,
        realizedPnlDeltaUsd: 0,
        priceUsd: newPriceUsd,
        label: 'حد ضرر خودکار به نقطه ورود یا بالاتر (ریسک‌فری) قفل شد',
      });
    }
  }

  if (!p.tp2Hit && p.remainingPct > 0 && newPriceUsd >= p.tp2PriceUsd) {
    p.tp2Hit = true;
    executePartialSell(p.tp2SellPct, 'tp2', 'حد سود دوم (TP2)');
  }

  if (!p.tp3Hit && p.remainingPct > 0 && newPriceUsd >= p.tp3PriceUsd) {
    p.tp3Hit = true;
    // Close all remaining at TP3
    executePartialSell(p.remainingPct, 'tp3', 'حد سود سوم (TP3 — بستن کامل)');
  }

  // If fully sold via TPs
  if (p.remainingPct <= 0.01) {
    p.remainingPct = 0;
    p.remainingAmountUsd = 0;
    p.unrealizedPnlUsd = 0;
    p.status = 'closed';
    p.closeReason = 'TP3_FULL_EXIT';
    p.closedAt = nowIso;
    return { updated: p, triggeredEvents: events, returnedToVaultUsd };
  }

  // Check Stop-Loss / Trailing SL / Breakeven SL
  // Anti-Wick Protection for compound_hunter: during the first 90s after entry (before TP1),
  // absorb tiny entry spread / noise wicks unless price decisively breaks 1.35x SL distance.
  const openedAtMs = p.openedAt ? Date.parse(p.openedAt) : 0;
  const nowMs = Date.parse(nowIso) || Date.now();
  const inEntryWickGuard =
    p.source === 'compound_hunter' && !p.tp1Hit && openedAtMs > 0 && nowMs - openedAtMs < 90_000;
  const effectiveStopTriggerUsd = inEntryWickGuard
    ? p.entryPriceUsd - (p.entryPriceUsd - p.slPriceUsd) * 1.35
    : p.slPriceUsd;

  if (newPriceUsd <= effectiveStopTriggerUsd) {
    const costBasis = p.initialAmountUsd * (p.remainingPct / 100);
    const grossProceedsUsd = costBasis * (newPriceUsd / p.entryPriceUsd);
    const exitCost = computeRealisticDexCost({
      chain: p.chain,
      amountUsd: grossProceedsUsd,
      liquidityUsd: p.poolLiquidityUsd,
    });
    const exitDeductUsd = Math.min(round2(grossProceedsUsd), exitCost.totalImpactAndFeeUsd);
    const netProceedsUsd = round2(Math.max(0, grossProceedsUsd - exitDeductUsd));
    const pnlDelta = round2(netProceedsUsd - costBasis);
    const isTrailing = (p.trailingSlEnabled || p.profitLockArmed) && p.slPriceUsd > p.entryPriceUsd;
    const isProfitLockExit = Boolean(p.profitLockArmed && p.slPriceUsd >= (p.profitLockFloorPriceUsd || p.entryPriceUsd));
    const isBreakeven = p.breakevenActive && Math.abs(p.slPriceUsd - p.entryPriceUsd) / p.entryPriceUsd < 0.005;

    p.realizedPnlUsd = round2(p.realizedPnlUsd + pnlDelta);
    p.estimatedFeesUsd = round2((p.estimatedFeesUsd || 0) + exitDeductUsd);
    p.remainingPct = 0;
    p.remainingAmountUsd = 0;
    p.unrealizedPnlUsd = 0;
    p.status = 'closed';
    p.closeReason = isProfitLockExit ? 'PROFIT_LOCK_TRAIL' : isTrailing ? 'TRAILING_SL' : isBreakeven ? 'BREAKEVEN_SL' : 'STOP_LOSS';
    p.closedAt = nowIso;
    returnedToVaultUsd = round2(returnedToVaultUsd + netProceedsUsd);

    events.push({
      type: isTrailing ? 'trailing_sl' : 'sl',
      soldUsd: netProceedsUsd,
      realizedPnlDeltaUsd: pnlDelta,
      priceUsd: newPriceUsd,
      label: isProfitLockExit
        ? `سیو سود قفل‌شده (+${p.profitLockTriggerPct ?? 3}% به بالا) با تریلینگ`
        : isTrailing
          ? 'حد ضرر متحرک (Trailing SL)'
          : isBreakeven
            ? 'خروج ریسک‌فری (Breakeven)'
            : 'حد ضرر (SL)',
    });

    return { updated: p, triggeredEvents: events, returnedToVaultUsd };
  }

  // Still open -> refresh unrealized PnL
  const currentValueUsd = p.remainingAmountUsd * (newPriceUsd / p.entryPriceUsd);
  p.unrealizedPnlUsd = round2(currentValueUsd - p.remainingAmountUsd);
  return { updated: p, triggeredEvents: events, returnedToVaultUsd };
}

function computeBaseSlPrice(p: CopyPosition): number {
  const slPct =
    p.tpslUnit === 'percent' ? p.slValue : (Math.abs(p.slValue) / Math.max(0.01, p.initialAmountUsd)) * 100;
  return p.entryPriceUsd * (1 - Math.min(95, slPct) / 100);
}

/**
 * Computes remaining allowed USD exposure for a single token considering:
 *  - Per-token max percentage of total vault equity (e.g. 25%)
 *  - Per-token hard max USD cap (e.g. $60)
 *  - Minimum liquid reserve percentage that must remain free in the vault (e.g. 10%)
 */
export function computePerTokenRemainingCapUsd(params: {
  vaultFreeUsd: number;
  vaultTotalEquityUsd: number;
  existingTokenExposureUsd: number;
  maxPerTokenExposurePct: number;
  maxPerTokenExposureUsd: number;
  minFreeVaultReservePct: number;
}): {
  remainingTokenCapUsd: number;
  spendableAboveReserveUsd: number;
  effectiveMaxBuyUsd: number;
} {
  const equity = Math.max(1, params.vaultTotalEquityUsd);
  const pctCapUsd = (equity * Math.max(5, Math.min(100, params.maxPerTokenExposurePct))) / 100;
  const hardCapUsd = Math.max(5, params.maxPerTokenExposureUsd);
  const tokenCapUsd = Math.min(pctCapUsd, hardCapUsd);
  const remainingTokenCapUsd = Math.max(0, round2(tokenCapUsd - Math.max(0, params.existingTokenExposureUsd)));

  const reserveFloorUsd = (equity * Math.max(0, Math.min(60, params.minFreeVaultReservePct))) / 100;
  const spendableAboveReserveUsd = Math.max(0, round2(params.vaultFreeUsd - reserveFloorUsd));

  return {
    remainingTokenCapUsd,
    spendableAboveReserveUsd,
    effectiveMaxBuyUsd: round2(Math.min(remainingTokenCapUsd, spendableAboveReserveUsd)),
  };
}

/**
 * Smart Confluence Merge:
 * Merges a new buy from another followed trader on the same token into an existing open position.
 *  - Calculates exact Weighted Average Entry Price on active token units
 *  - Preserves exact $0.00 cost-basis invariant (`initialAmountUsd * remainingPct/100 === remainingAmountUsd`)
 *  - Recomputes TP1/TP2/TP3/SL relative to weighted entry without ever weakening locked Breakeven/Trailing SL
 *  - Records the new contributor and increments confluenceCount
 */
export function mergeIntoOpenPosition(
  pos: CopyPosition,
  addition: {
    ruleId: string;
    traderId: string;
    traderName: string;
    addUsd: number;
    addPriceUsd: number;
    feeUsd?: number;
    nowIso: string;
  }
): CopyPosition {
  const existingContributors =
    pos.contributors && pos.contributors.length > 0
      ? [...pos.contributors]
      : [
          {
            ruleId: pos.ruleId || 'origin',
            traderId: pos.traderId || 'origin',
            traderName: pos.traderName || (pos.source === 'quick_scalp' ? 'Quick Scalp' : 'Trader'),
            addedUsd: pos.initialAmountUsd,
            entryPriceUsd: pos.entryPriceUsd,
            addedAt: pos.openedAt,
          },
        ];

  const addUsd = round2(Math.max(0, addition.addUsd));
  const addPrice = Math.max(1e-12, addition.addPriceUsd);
  const nextContributors = [
    ...existingContributors,
    {
      ruleId: addition.ruleId,
      traderId: addition.traderId,
      traderName: addition.traderName,
      addedUsd: addUsd,
      entryPriceUsd: addPrice,
      addedAt: addition.nowIso,
      signalOnly: addUsd <= 0,
    },
  ];

  const uniqueTraders = new Set(nextContributors.map((c) => c.traderId || c.traderName));
  const confluenceCount = Math.max(1, uniqueTraders.size);
  const consensusConfidencePct = computeConsensusConfidencePct(confluenceCount, pos.safetyScore);
  const prevScaleIns = pos.aiScaleInCount || 0;

  // Signal-only confluence (no_duplicate mode or per-token cap reached or TP1 already hit)
  if (addUsd <= 0 || pos.tp1Hit || pos.remainingPct < 99.9) {
    return {
      ...pos,
      contributors: nextContributors,
      confluenceCount,
      consensusConfidencePct,
      updatedAt: addition.nowIso,
    };
  }

  const oldRem = Math.max(0.01, pos.remainingAmountUsd);
  const oldEntry = Math.max(1e-12, pos.entryPriceUsd);
  const existingUnits = oldRem / oldEntry;
  const addedUnits = addUsd / addPrice;
  const newRemaining = round2(oldRem + addUsd);
  const weightedEntry = newRemaining / (existingUnits + addedUnits);

  const recomputed = computeTpSlPrices({
    entryPriceUsd: weightedEntry,
    positionSizeUsd: newRemaining,
    unit: pos.tpslUnit,
    slValue: pos.slValue,
    tp1Target: pos.tp1Target,
    tp2Target: pos.tp2Target,
    tp3Target: pos.tp3Target,
  });

  // Never lower an already-protected Breakeven or Trailing SL
  const nextSl =
    pos.breakevenActive || pos.profitLockArmed || (pos.trailingSlEnabled && pos.slPriceUsd > recomputed.slPriceUsd)
      ? Math.max(pos.slPriceUsd, recomputed.slPriceUsd)
      : recomputed.slPriceUsd;

  const currentPrice = Math.max(addPrice, pos.currentPriceUsd > 0 ? addPrice : pos.currentPriceUsd);
  const currentVal = newRemaining * (currentPrice / weightedEntry);

  return {
    ...pos,
    entryPriceUsd: weightedEntry,
    currentPriceUsd: currentPrice,
    highestPriceUsd: Math.max(pos.highestPriceUsd, currentPrice),
    initialAmountUsd: newRemaining,
    remainingAmountUsd: newRemaining,
    remainingPct: 100,
    unrealizedPnlUsd: round2(currentVal - newRemaining),
    slPriceUsd: nextSl,
    tp1PriceUsd: recomputed.tp1PriceUsd,
    tp2PriceUsd: recomputed.tp2PriceUsd,
    tp3PriceUsd: recomputed.tp3PriceUsd,
    estimatedFeesUsd: round2((pos.estimatedFeesUsd || 0) + (addition.feeUsd || 0)),
    contributors: nextContributors,
    confluenceCount,
    consensusConfidencePct,
    aiScaleInCount: prevScaleIns + 1,
    lastMergedAt: addition.nowIso,
    updatedAt: addition.nowIso,
  };
}

/**
 * Computes AI multi-wallet consensus confidence score (0..98%) as additional followed wallets
 * confirm the same meme token (e.g. 1 wallet -> 66%, 2 -> 77%, 3 -> 84%, 5 -> 91%, 10 -> 97%).
 */
export function computeConsensusConfidencePct(walletCount: number, safetyScore = 75): number {
  const n = Math.max(1, Math.round(walletCount));
  const safetyAdj = Math.max(-12, Math.min(8, Math.round((safetyScore - 75) * 0.3)));
  const curve = 60 + Math.round(34 * (1 - Math.exp(-0.42 * n)));
  return Math.max(35, Math.min(98, curve + safetyAdj));
}

/**
 * Smart Multi-Wallet Consensus Deduplication + AI Confidence Scale-In:
 * If 10 followed wallets buy the SAME meme token, we NEVER buy 10 times!
 * Instead:
 *  - Wallet #1 opens the single consolidated position (`baseStakeUsd`).
 *  - Wallets #2..#10 boost `consensusConfidencePct` and only trigger a small, diminishing
 *    AI risk-managed scale-in add-on (strictly capped at `maxConsensusMultiplier * baseStakeUsd`,
 *    default 1.8x total even if 10+ wallets buy!) when safety & capital rules pass.
 */
export function computeAiConsensusScaleIn(params: {
  existingPosition: CopyPosition;
  baseStakeUsd: number;
  safetyScore: number;
  aiScaleInEnabled: boolean;
  maxConsensusMultiplier?: number;
  remainingCapUsd: number;
}): {
  shouldAddFunds: boolean;
  addUsd: number;
  nextConfluenceCount: number;
  nextConfidencePct: number;
  reasonFa: string;
} {
  const currentConfluence = Math.max(
    1,
    params.existingPosition.confluenceCount || params.existingPosition.contributors?.length || 1
  );
  const nextConfluenceCount = currentConfluence + 1;
  const nextConfidencePct = computeConsensusConfidencePct(nextConfluenceCount, params.safetyScore);

  if (!params.aiScaleInEnabled || params.existingPosition.tp1Hit || params.existingPosition.remainingPct < 99.9) {
    return {
      shouldAddFunds: false,
      addUsd: 0,
      nextConfluenceCount,
      nextConfidencePct,
      reasonFa: `اجماع ${nextConfluenceCount} کیف‌پول (اطمینان ${nextConfidencePct}%) ثبت شد — بدون خرید تکراری.`,
    };
  }

  // First contributor sets base stake reference
  const originStake = Math.max(
    1,
    params.existingPosition.contributors?.[0]?.addedUsd || params.baseStakeUsd
  );
  const maxMult = Math.max(1.1, Math.min(2.5, params.maxConsensusMultiplier ?? 1.8));
  const hardPositionCapUsd = round2(originStake * maxMult);
  const roomUnderMultCap = round2(Math.max(0, hardPositionCapUsd - params.existingPosition.remainingAmountUsd));

  // Diminishing fractional add-on by consensus wave (#2 -> +25%, #3 -> +20%, #4 -> +15%, #5+ -> +10% if under cap)
  if (params.safetyScore < 65 || roomUnderMultCap < 1 || params.remainingCapUsd < 1) {
    return {
      shouldAddFunds: false,
      addUsd: 0,
      nextConfluenceCount,
      nextConfidencePct,
      reasonFa: `سقف مدیریت سرمایه اجماع (${maxMult}x = $${hardPositionCapUsd}) تکمیل است — فقط اطمینان AI به ${nextConfidencePct}% افزایش یافت.`,
    };
  }

  const waveFraction =
    nextConfluenceCount === 2 ? 0.25 : nextConfluenceCount === 3 ? 0.2 : nextConfluenceCount === 4 ? 0.15 : 0.1;
  const aiQualityFactor = params.safetyScore >= 80 ? 1.0 : 0.75;
  const desiredAddon = round2(originStake * waveFraction * aiQualityFactor);
  const addUsd = round2(Math.min(desiredAddon, roomUnderMultCap, params.remainingCapUsd));

  if (addUsd < 1) {
    return {
      shouldAddFunds: false,
      addUsd: 0,
      nextConfluenceCount,
      nextConfidencePct,
      reasonFa: `اجماع ${nextConfluenceCount} کیف‌پول با اطمینان ${nextConfidencePct}% ثبت شد (بدون نیاز به افزایش حجم).`,
    };
  }

  return {
    shouldAddFunds: true,
    addUsd,
    nextConfluenceCount,
    nextConfidencePct,
    reasonFa: `اجماع ${nextConfluenceCount} کیف‌پول (اطمینان AI ${nextConfidencePct}%) — خرید پله‌ای هوشمند +$${addUsd} (حداکثر سقف ${maxMult}x برای جلوگیری از خرید تکراری).`,
  };
}

