import type { Candle } from '@dollarino/core';
import { describe, expect, it } from 'vitest';
import {
  buildDefaultMultiPanes,
  reconcileExternalMultiChartSync,
} from '../lib/multichart-state';
import {
  buildPortfolioCurveForRange,
  computeRangeCutoffTs,
  resolveCandleRangeWindow,
} from '../lib/time-ranges';

function makeDailyCandles(days: number, endTs = Date.UTC(2026, 2, 15, 0, 0, 0)): Candle[] {
  const dayMs = 86_400_000;
  return Array.from({ length: days }, (_, i) => {
    const ts = endTs - (days - 1 - i) * dayMs;
    const p = 90_000 + i * 50;
    return {
      timestamp: ts,
      open: p,
      high: p + 100,
      low: p - 100,
      close: p + 25,
      volume: 1000,
    };
  });
}

describe('QA-003 Web Logic: D16 MultiChart Pane Isolation & D21 Chart/Portfolio Time Ranges', () => {
  it('D16: preserves independent per-pane timeframes across pane clicks, symbol changes & active switches', () => {
    // 1. Default 4-pane grid: p1=BTCUSDT 15m, p2=ETHUSDT 1h, p3=SOLUSDT 15m, p4=BNBUSDT 4h
    const panes0 = buildDefaultMultiPanes('BTCUSDT', '15m');
    expect(panes0.map((p) => `${p.symbol}:${p.timeframe}`)).toEqual([
      'BTCUSDT:15m',
      'ETHUSDT:1h',
      'SOLUSDT:15m',
      'BNBUSDT:4h',
    ]);

    // 2. Clicking on p2 (ETHUSDT @ 1h) selects p2 without overwriting ETHUSDT timeframe to 15m
    const afterClickNoExtChange = reconcileExternalMultiChartSync(panes0, 'p2', {
      symbolChanged: false,
      tfChanged: false,
      nextSymbol: 'ETHUSDT',
      nextTimeframe: '1h',
    });
    expect(afterClickNoExtChange.panes[1]?.timeframe).toBe('1h');
    expect(afterClickNoExtChange.panes[0]?.timeframe).toBe('15m');

    // 3. Changing timeframe of active p2 to 4h must NEVER alter p1 (15m), p3 (15m), or p4 (4h)
    const afterTfChange = reconcileExternalMultiChartSync(panes0, 'p2', {
      symbolChanged: false,
      tfChanged: true,
      nextSymbol: 'ETHUSDT',
      nextTimeframe: '4h',
    });
    expect(afterTfChange.panes.map((p) => `${p.symbol}:${p.timeframe}`)).toEqual([
      'BTCUSDT:15m',
      'ETHUSDT:4h',
      'SOLUSDT:15m',
      'BNBUSDT:4h',
    ]);

    // 4. Switching primarySymbol from outside (e.g. watchlist click on ETHUSDT with symbolChanged=true, tfChanged=false)
    // activates ETH pane while preserving its custom '4h' timeframe!
    const afterWatchlistClick = reconcileExternalMultiChartSync(afterTfChange.panes, 'p1', {
      symbolChanged: true,
      tfChanged: false,
      nextSymbol: 'ETHUSDT',
      nextTimeframe: '15m',
    });
    expect(afterWatchlistClick.activePaneId).toBe('p2');
    expect(afterWatchlistClick.panes[1]?.timeframe).toBe('4h');
    expect(afterWatchlistClick.panes[0]?.timeframe).toBe('15m');
  });

  it('D21: handles YTD on Jan 1 UTC without rolling back to prior year and flags insufficientHistory cleanly', () => {
    // Jan 1, 2026 04:00:00 UTC
    const jan1Ts = Date.UTC(2026, 0, 1, 4, 0, 0);
    const ytdCutoff = computeRangeCutoffTs(jan1Ts, 'YTD');
    expect(ytdCutoff).toBe(Date.UTC(2026, 0, 1, 0, 0, 0));

    // Only 30 days of candles, request 5Y -> must set insufficientHistory=true and fitAll=true
    const shortCandles = makeDailyCandles(30);
    const res5y = resolveCandleRangeWindow(shortCandles, '5Y');
    expect(res5y.insufficientHistory).toBe(true);
    expect(res5y.fitAll).toBe(true);
    expect(res5y.availableDays).toBe(29);

    // Same 30 days, request 5D -> sufficient history, exact logical slice
    const res5d = resolveCandleRangeWindow(shortCandles, '5D');
    expect(res5d.insufficientHistory).toBe(false);
    expect(res5d.fitAll).toBe(false);
    expect(res5d.fromIndex).toBeGreaterThan(20);
    expect(res5d.toIndex).toBe(29);
  });

  it('D21: produces strictly increasing timestamps and accurate sparse-history notice on portfolio curves', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    // Input with duplicate timestamps and unsorted order
    const messyEquity = [
      { time: nowSec - 100, label: 'T2', equity: 10500 },
      { time: nowSec - 100, label: 'T2b', equity: 10520 },
      { time: nowSec - 200, label: 'T1', equity: 10000 },
    ];
    const out1D = buildPortfolioCurveForRange(messyEquity, '1D', 10520);
    expect(out1D.hasSparseHistory).toBe(false);
    for (let i = 1; i < out1D.points.length; i++) {
      expect(out1D.points[i]!.time).toBeGreaterThan(out1D.points[i - 1]!.time);
    }

    // Old points from 60 days ago when user switches to 1D -> sparse history continuity
    const oldEquity = [
      { time: nowSec - 60 * 86_400, label: 'Old1', equity: 9500 },
      { time: nowSec - 50 * 86_400, label: 'Old2', equity: 10200 },
    ];
    const sparse1D = buildPortfolioCurveForRange(oldEquity, '1D', 10200);
    expect(sparse1D.hasSparseHistory).toBe(true);
    expect(sparse1D.points.length).toBe(2);
    expect(sparse1D.points[1]!.time).toBeGreaterThan(sparse1D.points[0]!.time);
  });
});
