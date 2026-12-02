import { computeTpSlPrices, normalizeTpSellPcts, round2 } from './wallet-risk-engine.js';
import type {
  SimulatedTradeResult,
  SimulationComparisonResult,
  SimulationConfig,
  SimulationStrategySummary,
  SmartTrader,
  TraderHistoricalTrade,
} from './wallet-types.js';

/**
 * High-precision 7-Day & 30-Day Copy-Trade Strategy Simulator.
 *
 * Replays a trader's chronological trade history inside the chosen window (7D or 30D)
 * comparing:
 *   1. Mirror Trader Exact Exits (subject to copy delay & slippage)
 *   2. User's Custom SL + 3 TP (% or $), Trailing SL, Auto-Breakeven, Exit Mode & Isolated Budget
 */
export function runCopyTradeSimulation(trader: SmartTrader, config: SimulationConfig): SimulationComparisonResult {
  const sortedTrades = [...trader.recentTrades].sort((a, b) => a.timestamp - b.timestamp);
  let windowTrades = sortedTrades.filter((t) => t.daysAgo <= config.timeframeDays);
  // If 24H window has zero trades due to integer day rounding, include the latest 3 recent trades as intraday proxy
  if (config.timeframeDays === 1 && windowTrades.length === 0 && sortedTrades.length > 0) {
    windowTrades = sortedTrades.slice(-Math.min(3, sortedTrades.length));
  }

  const [tp1SellPct, tp2SellPct, tp3SellPct] = normalizeTpSellPcts(
    config.tp1.sellPct,
    config.tp2.sellPct,
    config.tp3.sellPct
  );

  // Enforce monotonic TP ladder so user edits never break execution order
  const t1 = Math.max(1, config.tp1.target);
  const t2 = Math.max(t1, config.tp2.target);
  const t3 = Math.max(t2, config.tp3.target);
  const orderedConfig: SimulationConfig = {
    ...config,
    tp1: { ...config.tp1, target: t1 },
    tp2: { ...config.tp2, target: t2 },
    tp3: { ...config.tp3, target: t3 },
  };

  let mirrorBalance = Math.max(1, config.allocatedBudgetUsd);
  let customBalance = Math.max(1, config.allocatedBudgetUsd);
  const initialBudget = mirrorBalance;

  let mirrorPeak = mirrorBalance;
  let customPeak = customBalance;
  let mirrorMaxDd = 0;
  let customMaxDd = 0;

  const mirrorCurve: SimulationStrategySummary['equityCurve'] = [
    { label: 'شروع', balanceUsd: round2(initialBudget), pnlPct: 0 },
  ];
  const customCurve: SimulationStrategySummary['equityCurve'] = [
    { label: 'شروع', balanceUsd: round2(initialBudget), pnlPct: 0 },
  ];

  const tradeResults: SimulatedTradeResult[] = [];

  let mWins = 0;
  let mLosses = 0;
  let mGrossProfit = 0;
  let mGrossLoss = 0;
  let mTotalFeesUsd = 0;

  let cWins = 0;
  let cLosses = 0;
  let cGrossProfit = 0;
  let cGrossLoss = 0;
  let cTotalFeesUsd = 0;
  let cSkipped = 0;
  let tp1Hits = 0;
  let tp2Hits = 0;
  let tp3Hits = 0;
  let slHits = 0;
  let breakevenHits = 0;
  let trailingSlHits = 0;

  const delayPenaltyPct = computeDelaySlippagePenalty(config.copyDelaySeconds, config.slippagePct);
  const roundTripDexFeeRate = 0.0022; // ~0.11% per side DEX router / pool fee
  const chainGasRoundTripUsd = trader.chain === 'solana' || trader.chain === 'base' ? 0.04 : 0.35;

  for (let i = 0; i < windowTrades.length; i++) {
    const t = windowTrades[i]!;
    const mSize = resolveTradeSize(mirrorBalance, initialBudget, config);
    const cSize = resolveTradeSize(customBalance, initialBudget, config);

    if (mSize < 0.5 && cSize < 0.5) break;

    // Estimated entry price shift caused by copying delay + slippage
    const entryPenaltyFrac = delayPenaltyPct / 100;
    const simulatedEntryPrice = t.entryPriceUsd * (1 + entryPenaltyFrac);
    const entryDeviationPct = ((simulatedEntryPrice - t.entryPriceUsd) / t.entryPriceUsd) * 100;

    // 1. MIRROR STRATEGY REPLAY (includes realistic DEX fee + gas)
    const exitSlippageFrac = (config.slippagePct * 0.45) / 100;
    const mirrorExitPrice = t.exitPriceUsd * (1 - exitSlippageFrac);
    const mirrorReturnFrac = (mirrorExitPrice - simulatedEntryPrice) / simulatedEntryPrice;
    const mFee = mSize >= 0.5 ? round2(mSize * roundTripDexFeeRate + Math.min(chainGasRoundTripUsd, mSize * 0.03)) : 0;
    mTotalFeesUsd += mFee;
    const mirrorPnlUsd = round2(mSize * Math.max(-0.98, mirrorReturnFrac) - mFee);
    const mirrorPnlPct = mSize > 0 ? round2((mirrorPnlUsd / mSize) * 100) : 0;

    mirrorBalance = round2(Math.max(0.1, mirrorBalance + mirrorPnlUsd));
    if (mirrorBalance > mirrorPeak) mirrorPeak = mirrorBalance;
    const mDd = mirrorPeak > 0 ? ((mirrorPeak - mirrorBalance) / mirrorPeak) * 100 : 0;
    if (mDd > mirrorMaxDd) mirrorMaxDd = mDd;

    if (mirrorPnlUsd >= 0) {
      mWins++;
      mGrossProfit += mirrorPnlUsd;
    } else {
      mLosses++;
      mGrossLoss += Math.abs(mirrorPnlUsd);
    }

    // 2. CUSTOM STRATEGY REPLAY (SL + 3TP in % or $, Trailing SL, Breakeven, Exit Mode + Fees)
    let customPnlUsd = 0;
    let customPnlPct = 0;
    let outcome: SimulatedTradeResult['outcome'] = 'MIRROR';
    let tradeTpHits = 0;

    if (cSize < 0.5 || entryDeviationPct > config.maxEntryDeviationPct) {
      outcome = 'SKIPPED';
      cSkipped++;
    } else if (config.exitMode === 'mirror_sell') {
      const cFee = round2(cSize * roundTripDexFeeRate + Math.min(chainGasRoundTripUsd, cSize * 0.03));
      cTotalFeesUsd += cFee;
      const ret = Math.max(-0.98, mirrorReturnFrac);
      customPnlUsd = round2(cSize * ret - cFee);
      customPnlPct = cSize > 0 ? round2((customPnlUsd / cSize) * 100) : 0;
      outcome = 'MIRROR';
    } else {
      const res = simulateCustomExitPath({
        trade: t,
        entryPrice: simulatedEntryPrice,
        mirrorExitPrice,
        positionSizeUsd: cSize,
        config: orderedConfig,
        tpSellPcts: [tp1SellPct, tp2SellPct, tp3SellPct],
      });
      const cFee = round2(cSize * roundTripDexFeeRate + Math.min(chainGasRoundTripUsd, cSize * 0.03));
      cTotalFeesUsd += cFee;
      customPnlUsd = round2(res.pnlUsd - cFee);
      customPnlPct = cSize > 0 ? round2((customPnlUsd / cSize) * 100) : res.pnlPct;
      outcome = res.outcome;
      tradeTpHits = res.tpHits;

      if (res.tpHits >= 1) tp1Hits++;
      if (res.tpHits >= 2) tp2Hits++;
      if (res.tpHits >= 3) tp3Hits++;
      if (outcome === 'SL') slHits++;
      if (outcome === 'BREAKEVEN') breakevenHits++;
      if (outcome === 'TRAILING_SL') trailingSlHits++;
    }

    if (outcome !== 'SKIPPED') {
      customBalance = round2(Math.max(0.1, customBalance + customPnlUsd));
      if (customBalance > customPeak) customPeak = customBalance;
      const cDd = customPeak > 0 ? ((customPeak - customBalance) / customPeak) * 100 : 0;
      if (cDd > customMaxDd) customMaxDd = cDd;

      if (customPnlUsd >= 0) {
        cWins++;
        cGrossProfit += customPnlUsd;
      } else {
        cLosses++;
        cGrossLoss += Math.abs(customPnlUsd);
      }
    }

    const label = `T${i + 1}`;
    mirrorCurve.push({
      label,
      balanceUsd: mirrorBalance,
      pnlPct: round2(((mirrorBalance - initialBudget) / initialBudget) * 100),
    });
    customCurve.push({
      label,
      balanceUsd: customBalance,
      pnlPct: round2(((customBalance - initialBudget) / initialBudget) * 100),
    });

    tradeResults.push({
      tradeId: t.id,
      timestamp: t.timestamp,
      tokenSymbol: t.tokenSymbol,
      sizeUsd: cSize,
      mirrorPnlUsd,
      mirrorPnlPct,
      customPnlUsd,
      customPnlPct,
      outcome,
      tpHits: tradeTpHits,
      holdMinutes: t.holdMinutes,
    });
  }

  const mTotal = mWins + mLosses;
  const cTotal = cWins + cLosses;

  const mirrorPnls = tradeResults.map((r) => r.mirrorPnlUsd);
  const customPnls = tradeResults.filter((r) => r.outcome !== 'SKIPPED').map((r) => r.customPnlUsd);
  const avgHoldMin =
    tradeResults.length > 0
      ? round2(tradeResults.reduce((s, r) => s + r.holdMinutes, 0) / tradeResults.length)
      : trader.avgHoldMinutes;
  const computeSharpe = (vals: number[]) => {
    if (vals.length < 2) return vals[0] && vals[0] > 0 ? 1.5 : 0;
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length;
    const std = Math.sqrt(variance);
    return std > 0 ? round2((mean / std) * Math.sqrt(vals.length)) : mean > 0 ? 3.5 : 0;
  };
  const scaleTo30d = config.timeframeDays === 1 ? 18 : config.timeframeDays === 7 ? 4.2 : 1;
  const mRoi = round2(((mirrorBalance - initialBudget) / initialBudget) * 100);
  const cRoi = round2(((customBalance - initialBudget) / initialBudget) * 100);

  const mirrorSummary: SimulationStrategySummary = {
    initialBudgetUsd: round2(initialBudget),
    finalBalanceUsd: round2(mirrorBalance),
    netPnlUsd: round2(mirrorBalance - initialBudget),
    roiPct: mRoi,
    tradesExecuted: mTotal,
    tradesSkipped: 0,
    wins: mWins,
    losses: mLosses,
    winRatePct: mTotal > 0 ? round2((mWins / mTotal) * 100) : 0,
    maxDrawdownPct: round2(mirrorMaxDd),
    profitFactor: mGrossLoss > 0 ? round2(mGrossProfit / mGrossLoss) : mGrossProfit > 0 ? 9.9 : 0,
    avgTradePnlUsd: mTotal > 0 ? round2((mirrorBalance - initialBudget) / mTotal) : 0,
    tp1Hits: 0,
    tp2Hits: 0,
    tp3Hits: 0,
    slHits: mLosses,
    breakevenHits: 0,
    trailingSlHits: 0,
    bestTradeUsd: mirrorPnls.length ? round2(Math.max(...mirrorPnls)) : 0,
    worstTradeUsd: mirrorPnls.length ? round2(Math.min(...mirrorPnls)) : 0,
    avgHoldMinutes: avgHoldMin,
    estimatedFeesUsd: round2(mTotalFeesUsd),
    sharpeLikeScore: computeSharpe(mirrorPnls),
    projectedMonthlyRoiPct: round2(Math.max(-95, Math.min(900, mRoi * scaleTo30d))),
    equityCurve: mirrorCurve,
  };

  const customSummary: SimulationStrategySummary = {
    initialBudgetUsd: round2(initialBudget),
    finalBalanceUsd: round2(customBalance),
    netPnlUsd: round2(customBalance - initialBudget),
    roiPct: cRoi,
    tradesExecuted: cTotal,
    tradesSkipped: cSkipped,
    wins: cWins,
    losses: cLosses,
    winRatePct: cTotal > 0 ? round2((cWins / cTotal) * 100) : 0,
    maxDrawdownPct: round2(customMaxDd),
    profitFactor: cGrossLoss > 0 ? round2(cGrossProfit / cGrossLoss) : cGrossProfit > 0 ? 9.9 : 0,
    avgTradePnlUsd: cTotal > 0 ? round2((customBalance - initialBudget) / cTotal) : 0,
    tp1Hits,
    tp2Hits,
    tp3Hits,
    slHits,
    breakevenHits,
    trailingSlHits,
    bestTradeUsd: customPnls.length ? round2(Math.max(...customPnls)) : 0,
    worstTradeUsd: customPnls.length ? round2(Math.min(...customPnls)) : 0,
    avgHoldMinutes: avgHoldMin,
    estimatedFeesUsd: round2(cTotalFeesUsd),
    sharpeLikeScore: computeSharpe(customPnls),
    projectedMonthlyRoiPct: round2(Math.max(-95, Math.min(900, cRoi * scaleTo30d))),
    equityCurve: customCurve,
  };

  return {
    traderId: trader.id,
    traderName: trader.name,
    timeframeDays: config.timeframeDays,
    config,
    mirror: mirrorSummary,
    custom: customSummary,
    advantageUsd: round2(customSummary.netPnlUsd - mirrorSummary.netPnlUsd),
    advantagePct: round2(customSummary.roiPct - mirrorSummary.roiPct),
    trades: tradeResults.reverse(), // newest first for UI display
  };
}

/**
 * AI Balance-Aware Strategy Optimizer:
 * Grid-searches safe SL / 3-TP / Trailing / Breakeven setups against the trader's real history
 * and sizes budget & per-trade risk strictly based on the user's actual Vault equity.
 */
export function optimizeSimulationConfigForBalance(
  trader: SmartTrader,
  vaultEquityUsd: number,
  timeframeDays: 1 | 7 | 30 = 30
): { bestConfig: SimulationConfig; bestResult: SimulationComparisonResult } {
  const equity = Math.max(10, vaultEquityUsd);
  // Safe allocation cap: 15-30% of vault based on trader consistency & copyability
  const trustFactor =
    trader.copyability.isCopyable && trader.winRatePct >= 70 && trader.maxDrawdownPct <= 22
      ? 0.25
      : trader.copyability.isCopyable
        ? 0.18
        : 0.1;
  const allocatedBudgetUsd = round2(Math.max(10, Math.min(equity * 0.6, Math.round((equity * trustFactor) / 5) * 5 || 15)));
  const perTradeValue = round2(Math.max(5, Math.min(allocatedBudgetUsd * 0.35, Math.round((allocatedBudgetUsd * 0.25) / 5) * 5 || 5)));

  const candidates: Array<{
    sl: number;
    tp1: number;
    tp2: number;
    tp3: number;
    trailing: boolean;
    breakeven: boolean;
  }> = [
    { sl: 12, tp1: 25, tp2: 60, tp3: 130, trailing: true, breakeven: true },
    { sl: 15, tp1: 30, tp2: 75, tp3: 160, trailing: true, breakeven: true },
    { sl: 18, tp1: 40, tp2: 95, tp3: 210, trailing: true, breakeven: true },
    { sl: 10, tp1: 20, tp2: 45, tp3: 95, trailing: true, breakeven: true },
    { sl: 22, tp1: 50, tp2: 120, tp3: 280, trailing: false, breakeven: true },
  ];

  let bestScore = -Infinity;
  let bestConfig!: SimulationConfig;
  let bestResult!: SimulationComparisonResult;

  for (const c of candidates) {
    const cfg: SimulationConfig = {
      timeframeDays,
      allocatedBudgetUsd,
      perTradeMode: 'fixed_usd',
      perTradeValue,
      tpslUnit: 'percent',
      slValue: c.sl,
      trailingSlEnabled: c.trailing,
      autoBreakevenAfterTp1: c.breakeven,
      tp1: { target: c.tp1, sellPct: 35 },
      tp2: { target: c.tp2, sellPct: 35 },
      tp3: { target: c.tp3, sellPct: 30 },
      exitMode: 'hybrid',
      copyDelaySeconds: trader.chain === 'solana' ? 0.8 : 1.5,
      slippagePct: trader.chain === 'solana' ? 1.2 : 1.0,
      maxEntryDeviationPct: 8,
    };
    const res = runCopyTradeSimulation(trader, cfg);
    // Risk-adjusted objective: prioritize ROI + profit factor while heavily penalizing drawdown
    const score =
      res.custom.roiPct * 1.15 +
      res.custom.profitFactor * 12 +
      res.custom.winRatePct * 0.35 -
      res.custom.maxDrawdownPct * 1.65;
    if (score > bestScore) {
      bestScore = score;
      bestConfig = cfg;
      bestResult = res;
    }
  }

  return { bestConfig, bestResult };
}

function computeDelaySlippagePenalty(delaySeconds: number, slippagePct: number): number {
  const delayImpact = Math.min(8, Math.max(0.1, delaySeconds) * 0.55);
  const slipImpact = Math.min(10, Math.max(0.1, slippagePct) * 0.45);
  return round2(delayImpact + slipImpact);
}

function resolveTradeSize(currentBalance: number, initialBudget: number, config: SimulationConfig): number {
  const raw =
    config.perTradeMode === 'percent_of_budget'
      ? (currentBalance * Math.max(5, Math.min(100, config.perTradeValue))) / 100
      : Math.min(config.perTradeValue, initialBudget);
  return round2(Math.min(raw, currentBalance));
}

function simulateCustomExitPath(params: {
  trade: TraderHistoricalTrade;
  entryPrice: number;
  mirrorExitPrice: number;
  positionSizeUsd: number;
  config: SimulationConfig;
  tpSellPcts: [number, number, number];
}): {
  pnlUsd: number;
  pnlPct: number;
  outcome: SimulatedTradeResult['outcome'];
  tpHits: number;
} {
  const { trade, entryPrice, mirrorExitPrice, positionSizeUsd, config, tpSellPcts } = params;
  const levels = computeTpSlPrices({
    entryPriceUsd: entryPrice,
    positionSizeUsd,
    unit: config.tpslUnit,
    slValue: config.slValue,
    tp1Target: config.tp1.target,
    tp2Target: config.tp2.target,
    tp3Target: config.tp3.target,
  });

  // If price dropped straight to SL before ever rallying
  if (!trade.peakBeforeTrough && trade.troughPriceUsd <= levels.slPriceUsd) {
    const slRet = (levels.slPriceUsd - entryPrice) / entryPrice;
    return {
      pnlUsd: round2(positionSizeUsd * slRet),
      pnlPct: round2(slRet * 100),
      outcome: 'SL',
      tpHits: 0,
    };
  }

  let remainingPct = 100;
  let realizedPnl = 0;
  let tpHits = 0;
  let activeSlPrice = levels.slPriceUsd;
  let breakevenArmed = false;

  // Evaluate TP1, TP2, TP3 against intratrade peak price
  const tps: Array<{ price: number; sellPct: number }> = [
    { price: levels.tp1PriceUsd, sellPct: tpSellPcts[0] },
    { price: levels.tp2PriceUsd, sellPct: tpSellPcts[1] },
    { price: levels.tp3PriceUsd, sellPct: tpSellPcts[2] },
  ];

  for (let idx = 0; idx < tps.length; idx++) {
    const tp = tps[idx]!;
    if (remainingPct <= 0.01) break;
    if (trade.peakPriceUsd >= tp.price) {
      const sellSlice = idx === 2 ? remainingPct : Math.min(remainingPct, tp.sellPct);
      const sliceUsd = positionSizeUsd * (sellSlice / 100);
      realizedPnl += sliceUsd * ((tp.price - entryPrice) / entryPrice);
      remainingPct = round2(Math.max(0, remainingPct - sellSlice));
      tpHits = idx + 1;
      if (idx === 0 && config.autoBreakevenAfterTp1 && activeSlPrice < entryPrice) {
        activeSlPrice = entryPrice;
        breakevenArmed = true;
      }
    }
  }

  // Trailing SL upward adjustment based on peak reached
  let trailingTriggeredPrice = activeSlPrice;
  if (config.trailingSlEnabled && trade.peakPriceUsd > entryPrice) {
    const trailCandidate = trade.peakPriceUsd * (1 - levels.slPctEffective / 100);
    if (trailCandidate > trailingTriggeredPrice) {
      trailingTriggeredPrice = trailCandidate;
    }
  }

  // Close whatever remains
  let finalOutcome: SimulatedTradeResult['outcome'] =
    tpHits === 3 ? 'TP3' : tpHits === 2 ? 'TP2' : tpHits === 1 ? 'TP1' : 'MIRROR';

  if (remainingPct > 0.01) {
    const remUsd = positionSizeUsd * (remainingPct / 100);
    const postPeakDropPrice = Math.min(mirrorExitPrice, trade.peakBeforeTrough ? trade.troughPriceUsd : mirrorExitPrice);

    if (postPeakDropPrice <= trailingTriggeredPrice) {
      const exitPrice = trailingTriggeredPrice;
      realizedPnl += remUsd * ((exitPrice - entryPrice) / entryPrice);
      if (trailingTriggeredPrice > entryPrice * 1.005) {
        finalOutcome = 'TRAILING_SL';
      } else if (breakevenArmed && Math.abs(exitPrice - entryPrice) / entryPrice < 0.005) {
        finalOutcome = 'BREAKEVEN';
      } else {
        finalOutcome = 'SL';
      }
    } else if (config.exitMode === 'hybrid') {
      // Hybrid closes remainder when trader exits (mirror sell)
      realizedPnl += remUsd * ((mirrorExitPrice - entryPrice) / entryPrice);
      if (tpHits === 0) finalOutcome = 'MIRROR';
    } else {
      // Pure custom_tpsl settles at trader's close price if neither SL nor higher TP triggered
      realizedPnl += remUsd * ((mirrorExitPrice - entryPrice) / entryPrice);
    }
  }

  const pnlUsd = round2(realizedPnl);
  const pnlPct = round2((pnlUsd / positionSizeUsd) * 100);
  return { pnlUsd, pnlPct, outcome: finalOutcome, tpHits };
}
