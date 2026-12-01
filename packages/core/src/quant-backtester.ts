import type { QuantCandle } from './quant-indicators.js';
import {
  evaluateQuantStrategy,
  getQuantStrategyMeta,
  type QuantDirection,
  type QuantStrategyKey,
  type QuantStrategyParams,
  type QuantTimeframe,
} from './quant-strategies.js';

export interface QuantBacktestConfig {
  strategyKey: QuantStrategyKey;
  symbol: string;
  timeframe: QuantTimeframe;
  initialCapitalUsd: number;
  riskPerTradePct: number; // e.g. 2.0 (% of equity risked per trade)
  leverage: number;
  feeBps?: number; // default 5 bps (0.05%) per side
  slippageBps?: number; // default 3 bps (0.03%) per side
  directionMode?: 'BOTH' | 'LONG_ONLY' | 'SHORT_ONLY';
  strategyParams?: QuantStrategyParams;
}

export interface QuantBacktestTrade {
  id: number;
  direction: QuantDirection;
  entryBarIndex: number;
  exitBarIndex: number;
  entryTimestamp: number;
  exitTimestamp: number;
  entryPrice: number;
  avgExitPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  tp1Hit: boolean;
  tp2Hit: boolean;
  tp3Hit: boolean;
  notionalUsd: number;
  marginUsd: number;
  grossPnlUsd: number;
  feesUsd: number;
  netPnlUsd: number;
  roiOnMarginPct: number;
  rMultiple: number;
  exitReason: 'TP3_FULL' | 'TP2_TRAIL_BE' | 'TP1_TRAIL_BE' | 'STOP_LOSS' | 'OPPOSITE_SIGNAL' | 'END_OF_DATA';
  signalReasonEn: string;
  signalReasonFa: string;
}

export interface QuantBacktestResult {
  strategyKey: QuantStrategyKey;
  strategyNameEn: string;
  strategyNameFa: string;
  symbol: string;
  timeframe: QuantTimeframe;
  barsTested: number;
  initialCapitalUsd: number;
  finalEquityUsd: number;
  netPnlUsd: number;
  totalReturnPct: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  profitFactor: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  avgWinUsd: number;
  avgLossUsd: number;
  expectancyUsd: number;
  avgRMultiple: number;
  tp1HitRatePct: number;
  totalFeesUsd: number;
  equityCurve: Array<{ timestamp: number; equityUsd: number; drawdownPct: number }>;
  monthlyReturns: Array<{ monthKey: string; netPnlUsd: number; returnPct: number; trades: number }>;
  trades: QuantBacktestTrade[];
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function runQuantBacktest(candles: QuantCandle[], config: QuantBacktestConfig): QuantBacktestResult {
  const meta = getQuantStrategyMeta(config.strategyKey);
  const initialCapital = Math.max(10, config.initialCapitalUsd || 1000);
  const riskPct = Math.max(0.25, Math.min(20, config.riskPerTradePct || 2));
  const leverage = Math.max(1, Math.min(100, config.leverage || 5));
  const feeRate = Math.max(0, (config.feeBps ?? 5) / 10_000);
  const slipRate = Math.max(0, (config.slippageBps ?? 3) / 10_000);
  const dirMode = config.directionMode ?? 'BOTH';
  const tpClosePcts = config.strategyParams?.tpClosePcts ?? meta.defaultParams.tpClosePcts ?? [40, 35, 25];
  const moveSlToBe =
    config.strategyParams?.moveSlToBreakEvenOnTp1 ?? meta.defaultParams.moveSlToBreakEvenOnTp1 ?? true;

  const signals = evaluateQuantStrategy(config.strategyKey, candles, config.timeframe, config.strategyParams);

  let equity = initialCapital;
  let peakEquity = initialCapital;
  let maxDdUsd = 0;
  let maxDdPct = 0;
  let totalFees = 0;
  const equityCurve: Array<{ timestamp: number; equityUsd: number; drawdownPct: number }> = [];
  const trades: QuantBacktestTrade[] = [];

  interface ActivePos {
    id: number;
    direction: QuantDirection;
    entryBar: number;
    entryTs: number;
    entryPx: number;
    initialStop: number;
    activeStop: number;
    tp1: number;
    tp2: number;
    tp3: number;
    tp1Hit: boolean;
    tp2Hit: boolean;
    tp3Hit: boolean;
    initialNotionalUsd: number;
    remainingFrac: number;
    marginUsd: number;
    riskUsd: number;
    realizedGrossUsd: number;
    paidFeesUsd: number;
    weightedExitSum: number;
    closedFracSum: number;
    reasonEn: string;
    reasonFa: string;
  }

  let pos: ActivePos | null = null;
  let nextId = 1;

  const closeFraction = (p: ActivePos, fracOfInitial: number, rawExitPx: number) => {
    const actualFrac = Math.min(p.remainingFrac, Math.max(0, fracOfInitial));
    if (actualFrac <= 1e-6) return;
    const slippedExit =
      p.direction === 'LONG' ? rawExitPx * (1 - slipRate) : rawExitPx * (1 + slipRate);
    const legNotional = p.initialNotionalUsd * actualFrac;
    const priceDiffRatio =
      p.direction === 'LONG'
        ? (slippedExit - p.entryPx) / p.entryPx
        : (p.entryPx - slippedExit) / p.entryPx;
    const legGross = legNotional * priceDiffRatio;
    const legFee = legNotional * feeRate;

    p.realizedGrossUsd += legGross;
    p.paidFeesUsd += legFee;
    p.remainingFrac = Math.max(0, p.remainingFrac - actualFrac);
    p.weightedExitSum += slippedExit * actualFrac;
    p.closedFracSum += actualFrac;
  };

  const finalizePosition = (
    p: ActivePos,
    exitBar: number,
    exitTs: number,
    reason: QuantBacktestTrade['exitReason']
  ) => {
    const netPnl = p.realizedGrossUsd - p.paidFeesUsd;
    equity = Math.max(0, equity + netPnl);
    totalFees += p.paidFeesUsd;
    const avgExit = p.closedFracSum > 0 ? p.weightedExitSum / p.closedFracSum : p.entryPx;
    const rMult = p.riskUsd > 0 ? netPnl / p.riskUsd : 0;
    const roiMargin = p.marginUsd > 0 ? (netPnl / p.marginUsd) * 100 : 0;

    trades.push({
      id: p.id,
      direction: p.direction,
      entryBarIndex: p.entryBar,
      exitBarIndex: exitBar,
      entryTimestamp: p.entryTs,
      exitTimestamp: exitTs,
      entryPrice: p.entryPx,
      avgExitPrice: avgExit,
      stopLoss: p.initialStop,
      tp1: p.tp1,
      tp2: p.tp2,
      tp3: p.tp3,
      tp1Hit: p.tp1Hit,
      tp2Hit: p.tp2Hit,
      tp3Hit: p.tp3Hit,
      notionalUsd: round2(p.initialNotionalUsd),
      marginUsd: round2(p.marginUsd),
      grossPnlUsd: round2(p.realizedGrossUsd),
      feesUsd: round2(p.paidFeesUsd),
      netPnlUsd: round2(netPnl),
      roiOnMarginPct: round2(roiMargin),
      rMultiple: round2(rMult),
      exitReason: reason,
      signalReasonEn: p.reasonEn,
      signalReasonFa: p.reasonFa,
    });
  };

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    const sig = signals[i]!;
    const tsMs = sig?.timestamp ?? (c.timestamp < 1e12 ? c.timestamp * 1000 : c.timestamp);

    // 1. Manage open position on bar `i` (strictly entered on bar <= i - 1)
    if (pos && i > pos.entryBar) {
      if (pos.direction === 'LONG') {
        // Conservative stop-first check on same bar if low touches activeStop before TP
        const stopHit = c.low <= pos.activeStop;
        const tp1Touched = !pos.tp1Hit && c.high >= pos.tp1;
        const bullCandle = c.close >= c.open;

        if (stopHit && (!tp1Touched || !bullCandle)) {
          closeFraction(pos, pos.remainingFrac, pos.activeStop);
          finalizePosition(
            pos,
            i,
            tsMs,
            pos.tp2Hit ? 'TP2_TRAIL_BE' : pos.tp1Hit ? 'TP1_TRAIL_BE' : 'STOP_LOSS'
          );
          pos = null;
        } else {
          if (!pos.tp1Hit && c.high >= pos.tp1) {
            pos.tp1Hit = true;
            closeFraction(pos, tpClosePcts[0] / 100, pos.tp1);
            if (moveSlToBe) pos.activeStop = Math.max(pos.activeStop, pos.entryPx * 1.001);
          }
          if (pos && !pos.tp2Hit && c.high >= pos.tp2) {
            pos.tp2Hit = true;
            closeFraction(pos, tpClosePcts[1] / 100, pos.tp2);
            if (moveSlToBe) pos.activeStop = Math.max(pos.activeStop, pos.tp1);
          }
          if (pos && !pos.tp3Hit && c.high >= pos.tp3) {
            pos.tp3Hit = true;
            closeFraction(pos, pos.remainingFrac, pos.tp3);
            finalizePosition(pos, i, tsMs, 'TP3_FULL');
            pos = null;
          } else if (pos && c.low <= pos.activeStop) {
            closeFraction(pos, pos.remainingFrac, pos.activeStop);
            finalizePosition(
              pos,
              i,
              tsMs,
              pos.tp2Hit ? 'TP2_TRAIL_BE' : pos.tp1Hit ? 'TP1_TRAIL_BE' : 'STOP_LOSS'
            );
            pos = null;
          }
        }
      } else {
        const stopHit = c.high >= pos.activeStop;
        const tp1Touched = !pos.tp1Hit && c.low <= pos.tp1;
        const bearCandle = c.close <= c.open;

        if (stopHit && (!tp1Touched || !bearCandle)) {
          closeFraction(pos, pos.remainingFrac, pos.activeStop);
          finalizePosition(
            pos,
            i,
            tsMs,
            pos.tp2Hit ? 'TP2_TRAIL_BE' : pos.tp1Hit ? 'TP1_TRAIL_BE' : 'STOP_LOSS'
          );
          pos = null;
        } else {
          if (!pos.tp1Hit && c.low <= pos.tp1) {
            pos.tp1Hit = true;
            closeFraction(pos, tpClosePcts[0] / 100, pos.tp1);
            if (moveSlToBe) pos.activeStop = Math.min(pos.activeStop, pos.entryPx * 0.999);
          }
          if (pos && !pos.tp2Hit && c.low <= pos.tp2) {
            pos.tp2Hit = true;
            closeFraction(pos, tpClosePcts[1] / 100, pos.tp2);
            if (moveSlToBe) pos.activeStop = Math.min(pos.activeStop, pos.tp1);
          }
          if (pos && !pos.tp3Hit && c.low <= pos.tp3) {
            pos.tp3Hit = true;
            closeFraction(pos, pos.remainingFrac, pos.tp3);
            finalizePosition(pos, i, tsMs, 'TP3_FULL');
            pos = null;
          } else if (pos && c.high >= pos.activeStop) {
            closeFraction(pos, pos.remainingFrac, pos.activeStop);
            finalizePosition(
              pos,
              i,
              tsMs,
              pos.tp2Hit ? 'TP2_TRAIL_BE' : pos.tp1Hit ? 'TP1_TRAIL_BE' : 'STOP_LOSS'
            );
            pos = null;
          }
        }
      }
    }

    // 2. Opposite signal reversal or fresh entry at bar `i` close
    if (sig && sig.signal !== 'NONE' && sig.stopLoss && sig.tp1 && sig.tp2 && sig.tp3 && equity > 5) {
      const allowed =
        dirMode === 'BOTH' ||
        (dirMode === 'LONG_ONLY' && sig.signal === 'LONG') ||
        (dirMode === 'SHORT_ONLY' && sig.signal === 'SHORT');

      if (pos && pos.direction !== sig.signal) {
        closeFraction(pos, pos.remainingFrac, c.close);
        finalizePosition(pos, i, tsMs, 'OPPOSITE_SIGNAL');
        pos = null;
      }

      if (!pos && allowed && i < candles.length - 1) {
        const entryPx: number =
          sig.signal === 'LONG' ? c.close * (1 + slipRate) : c.close * (1 - slipRate);
        const slDistPct = Math.max(0.003, Math.abs(entryPx - sig.stopLoss) / entryPx);
        const riskUsd = equity * (riskPct / 100);
        const maxNotionalByLev = equity * 0.92 * leverage;
        const desiredNotional = riskUsd / slDistPct;
        const notionalUsd = Math.max(10, Math.min(maxNotionalByLev, desiredNotional));
        const marginUsd = notionalUsd / leverage;
        const entryFee = notionalUsd * feeRate;

        pos = {
          id: nextId++,
          direction: sig.signal,
          entryBar: i,
          entryTs: tsMs,
          entryPx,
          initialStop: sig.stopLoss,
          activeStop: sig.stopLoss,
          tp1: sig.tp1,
          tp2: sig.tp2,
          tp3: sig.tp3,
          tp1Hit: false,
          tp2Hit: false,
          tp3Hit: false,
          initialNotionalUsd: notionalUsd,
          remainingFrac: 1,
          marginUsd,
          riskUsd,
          realizedGrossUsd: 0,
          paidFeesUsd: entryFee,
          weightedExitSum: 0,
          closedFracSum: 0,
          reasonEn: sig.reasonEn,
          reasonFa: sig.reasonFa,
        };
      }
    }

    // Track equity curve & drawdown
    let markToMarket = equity;
    if (pos) {
      const openNotional = pos.initialNotionalUsd * pos.remainingFrac;
      const diffRatio =
        pos.direction === 'LONG'
          ? (c.close - pos.entryPx) / pos.entryPx
          : (pos.entryPx - c.close) / pos.entryPx;
      markToMarket = Math.max(0, equity + pos.realizedGrossUsd - pos.paidFeesUsd + openNotional * diffRatio);
    }
    if (markToMarket > peakEquity) peakEquity = markToMarket;
    const ddUsd = Math.max(0, peakEquity - markToMarket);
    const ddPct = peakEquity > 0 ? (ddUsd / peakEquity) * 100 : 0;
    if (ddUsd > maxDdUsd) maxDdUsd = ddUsd;
    if (ddPct > maxDdPct) maxDdPct = ddPct;

    equityCurve.push({
      timestamp: tsMs,
      equityUsd: round2(markToMarket),
      drawdownPct: round2(ddPct),
    });
  }

  // Close residual position at end of data
  if (pos && candles.length > 0) {
    const last = candles[candles.length - 1]!;
    const tsMs = last.timestamp < 1e12 ? last.timestamp * 1000 : last.timestamp;
    closeFraction(pos, pos.remainingFrac, last.close);
    finalizePosition(pos, candles.length - 1, tsMs, 'END_OF_DATA');
    pos = null;
  }

  const wins = trades.filter((t) => t.netPnlUsd > 0);
  const losses = trades.filter((t) => t.netPnlUsd <= 0);
  const grossProfit = wins.reduce((s, t) => s + t.netPnlUsd, 0);
  const grossLossAbs = Math.abs(losses.reduce((s, t) => s + t.netPnlUsd, 0));
  const profitFactor =
    grossLossAbs > 0 ? round2(grossProfit / grossLossAbs) : grossProfit > 0 ? 9.99 : 0;

  const avgWin = wins.length > 0 ? round2(grossProfit / wins.length) : 0;
  const avgLoss = losses.length > 0 ? round2(-grossLossAbs / losses.length) : 0;
  const netPnlUsd = round2(equity - initialCapital);
  const totalReturnPct = round2(((equity - initialCapital) / initialCapital) * 100);
  const winRatePct = trades.length > 0 ? round2((wins.length / trades.length) * 100) : 0;
  const expectancyUsd = trades.length > 0 ? round2(netPnlUsd / trades.length) : 0;
  const avgRMultiple =
    trades.length > 0
      ? round2(trades.reduce((s, t) => s + t.rMultiple, 0) / trades.length)
      : 0;
  const tp1Hits = trades.filter((t) => t.tp1Hit).length;
  const tp1HitRatePct = trades.length > 0 ? round2((tp1Hits / trades.length) * 100) : 0;

  // Sharpe & Sortino over trade returns
  let sharpe = 0;
  let sortino = 0;
  if (trades.length >= 2) {
    const rets = trades.map((t) => t.netPnlUsd / initialCapital);
    const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
    const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
    const std = Math.sqrt(variance);
    const downsideVar =
      rets.reduce((s, r) => s + (r < 0 ? r * r : 0), 0) / Math.max(1, rets.length - 1);
    const downsideStd = Math.sqrt(downsideVar);
    const annFactor = Math.sqrt(Math.min(252, Math.max(12, trades.length)));
    sharpe = std > 1e-9 ? round2((mean / std) * annFactor) : 0;
    sortino = downsideStd > 1e-9 ? round2((mean / downsideStd) * annFactor) : sharpe;
  }

  // Monthly returns aggregation
  const monthMap = new Map<string, { pnl: number; trades: number }>();
  for (const t of trades) {
    const d = new Date(t.exitTimestamp);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const cur = monthMap.get(key) ?? { pnl: 0, trades: 0 };
    cur.pnl += t.netPnlUsd;
    cur.trades += 1;
    monthMap.set(key, cur);
  }
  const monthlyReturns = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, v]) => ({
      monthKey,
      netPnlUsd: round2(v.pnl),
      returnPct: round2((v.pnl / initialCapital) * 100),
      trades: v.trades,
    }));

  return {
    strategyKey: config.strategyKey,
    strategyNameEn: meta.nameEn,
    strategyNameFa: meta.nameFa,
    symbol: config.symbol.toUpperCase(),
    timeframe: config.timeframe,
    barsTested: candles.length,
    initialCapitalUsd: round2(initialCapital),
    finalEquityUsd: round2(equity),
    netPnlUsd,
    totalReturnPct,
    totalTrades: trades.length,
    winningTrades: wins.length,
    losingTrades: losses.length,
    winRatePct,
    profitFactor,
    sharpeRatio: sharpe,
    sortinoRatio: sortino,
    maxDrawdownUsd: round2(maxDdUsd),
    maxDrawdownPct: round2(maxDdPct),
    avgWinUsd: avgWin,
    avgLossUsd: avgLoss,
    expectancyUsd,
    avgRMultiple,
    tp1HitRatePct,
    totalFeesUsd: round2(totalFees),
    equityCurve,
    monthlyReturns,
    trades,
  };
}
