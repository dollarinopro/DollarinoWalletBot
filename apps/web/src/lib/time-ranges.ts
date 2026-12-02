export type ChartTimeRangePreset = '1D' | '5D' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | '5Y' | 'All';
export type PortfolioTimeRange = '1D' | '1W' | '1M' | 'ALL';

export interface CandleRangeWindowResult {
  fitAll: boolean;
  fromIndex: number;
  toIndex: number;
  cutoffTs: number | null;
  insufficientHistory: boolean;
  availableDays: number;
  requestedDays: number;
}

export interface EquityPoint {
  time: number | string;
  label?: string;
  equity: number;
}

export interface PortfolioCurveResult {
  points: Array<{ time: number; label: string; equity: number }>;
  hasSparseHistory: boolean;
  inWindowPointsCount: number;
}

export function computeRangeCutoffTs(lastTsMs: number, preset: string): number | null {
  if (!Number.isFinite(lastTsMs) || lastTsMs <= 0 || preset === 'All') return null;
  if (preset === 'YTD') {
    // Exact UTC Jan 1 00:00:00 of the candle's current year — never spills into Dec of previous year on Jan 1.
    return Date.UTC(new Date(lastTsMs).getUTCFullYear(), 0, 1);
  }
  const spanMsMap: Record<string, number> = {
    '1D': 86_400_000,
    '5D': 5 * 86_400_000,
    '1M': 30 * 86_400_000,
    '3M': 90 * 86_400_000,
    '6M': 180 * 86_400_000,
    '1Y': 365 * 86_400_000,
    '5Y': 5 * 365 * 86_400_000,
  };
  const spanMs = spanMsMap[preset] ?? 90 * 86_400_000;
  return lastTsMs - spanMs;
}

export function resolveCandleRangeWindow(
  candles: ReadonlyArray<{ timestamp: number }>,
  preset: string
): CandleRangeWindowResult {
  if (!candles.length) {
    return {
      fitAll: true,
      fromIndex: 0,
      toIndex: 0,
      cutoffTs: null,
      insufficientHistory: false,
      availableDays: 0,
      requestedDays: 0,
    };
  }
  const firstTs = candles[0]!.timestamp;
  const lastTs = candles[candles.length - 1]!.timestamp;
  const availableDays = Math.max(0, Number(((lastTs - firstTs) / 86_400_000).toFixed(1)));
  if (preset === 'All') {
    return {
      fitAll: true,
      fromIndex: 0,
      toIndex: candles.length - 1,
      cutoffTs: null,
      insufficientHistory: false,
      availableDays,
      requestedDays: availableDays,
    };
  }

  const cutoffTs = computeRangeCutoffTs(lastTs, preset);
  if (cutoffTs === null) {
    return {
      fitAll: true,
      fromIndex: 0,
      toIndex: candles.length - 1,
      cutoffTs: null,
      insufficientHistory: false,
      availableDays,
      requestedDays: availableDays,
    };
  }

  const requestedMs = Math.max(86_400_000, lastTs - cutoffTs);
  const requestedDays = Math.max(1, Number((requestedMs / 86_400_000).toFixed(1)));
  const toleranceMs = preset === 'YTD' ? 43_200_000 : Math.min(86_400_000, requestedMs * 0.05);
  const insufficientHistory = firstTs > cutoffTs + toleranceMs;

  const idx = candles.findIndex((c) => c.timestamp >= cutoffTs);
  if (idx <= 0) {
    return {
      fitAll: true,
      fromIndex: 0,
      toIndex: candles.length - 1,
      cutoffTs,
      insufficientHistory,
      availableDays,
      requestedDays,
    };
  }

  return {
    fitAll: false,
    fromIndex: idx,
    toIndex: candles.length - 1,
    cutoffTs,
    insufficientHistory,
    availableDays,
    requestedDays,
  };
}

export function buildPortfolioCurveForRange(
  rawPoints: ReadonlyArray<EquityPoint> | undefined,
  range: PortfolioTimeRange,
  currentEquityUsd: number,
  nowSecInput?: number
): PortfolioCurveResult {
  const nowSec = Math.floor(nowSecInput ?? Date.now() / 1000);
  const safeEq = Number.isFinite(currentEquityUsd) ? currentEquityUsd : 0;

  // Normalize, filter valid points, sort strictly ascending, and deduplicate timestamps
  const dedup = new Map<number, { time: number; label: string; equity: number }>();
  for (const p of rawPoints || []) {
    const t = Math.floor(Number(p.time));
    const eq = Number(p.equity);
    if (!Number.isFinite(t) || t <= 0 || !Number.isFinite(eq)) continue;
    dedup.set(t, { time: t, label: p.label || '', equity: eq });
  }
  const sorted = Array.from(dedup.values()).sort((a, b) => a.time - b.time);

  if (range === 'ALL') {
    const out = [...sorted];
    if (out.length === 0) {
      out.push({ time: nowSec - 3600, label: 'Start', equity: safeEq });
      out.push({ time: nowSec, label: 'Live Now', equity: safeEq });
    } else if (out.length === 1) {
      const only = out[0]!;
      if (only.time < nowSec) {
        out.push({ time: nowSec, label: 'Live Now', equity: safeEq });
      } else {
        out.unshift({ time: only.time - 3600, label: 'Start', equity: only.equity });
      }
    } else if (out[out.length - 1]!.time < nowSec) {
      out.push({ time: nowSec, label: 'Live Now', equity: safeEq });
    }
    return {
      points: out,
      hasSparseHistory: sorted.length < 2,
      inWindowPointsCount: sorted.length,
    };
  }

  const windowSec = range === '1D' ? 86_400 : range === '1W' ? 7 * 86_400 : 30 * 86_400;
  const startSec = nowSec - windowSec;

  const priorPoints = sorted.filter((p) => p.time <= startSec);
  const inWindowPoints = sorted.filter((p) => p.time > startSec && p.time <= nowSec);
  const lastPrior = priorPoints.length > 0 ? priorPoints[priorPoints.length - 1]! : null;

  if (inWindowPoints.length === 0 && !lastPrior) {
    return {
      points: [
        { time: startSec, label: range, equity: safeEq },
        { time: nowSec, label: 'Live Now', equity: safeEq },
      ],
      hasSparseHistory: true,
      inWindowPointsCount: 0,
    };
  }

  const out: Array<{ time: number; label: string; equity: number }> = [];
  if (lastPrior) {
    out.push({ time: startSec, label: range, equity: lastPrior.equity });
  }
  for (const pt of inWindowPoints) {
    out.push(pt);
  }
  if (out.length === 0) {
    out.push({ time: startSec, label: range, equity: safeEq });
  }
  const lastOut = out[out.length - 1]!;
  if (lastOut.time < nowSec) {
    out.push({ time: nowSec, label: 'Live Now', equity: safeEq });
  } else if (lastOut.time === nowSec) {
    out[out.length - 1] = { time: nowSec, label: lastOut.label || 'Live Now', equity: safeEq };
  }
  if (out.length === 1) {
    out.unshift({ time: startSec, label: range, equity: out[0]!.equity });
  }

  return {
    points: out,
    hasSparseHistory: inWindowPoints.length === 0,
    inWindowPointsCount: inWindowPoints.length,
  };
}
