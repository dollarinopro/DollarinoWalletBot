import { describe, expect, it } from 'vitest';
import {
  QUANT_STRATEGIES_CATALOG,
  alma,
  causalSwingLevels,
  evaluateQuantStrategy,
  hma,
  latestExecutableQuantSignal,
  runQuantBacktest,
  supertrend,
  vwap,
  type QuantCandle,
} from '../index.js';

function makeSyntheticRegimeCandles(count = 240): QuantCandle[] {
  const out: QuantCandle[] = [];
  let px = 62000;
  const startTs = 1_730_000_000_000;
  for (let i = 0; i < count; i++) {
    // Alternating consolidation, bull breakout, pullback, and bear leg
    const phase = i % 80;
    const drift =
      phase < 18
        ? Math.sin(i * 0.6) * 45 // tight coil / squeeze
        : phase < 45
          ? 240 + Math.sin(i * 0.4) * 90 // strong bull impulse
          : phase < 58
            ? -80 + Math.cos(i * 0.5) * 60 // controlled pullback
            : -210 + Math.sin(i * 0.35) * 85; // bear impulse

    const open = px;
    const close = Math.max(1000, open + drift);
    const wickBoost = phase === 18 || phase === 58 ? 420 : 140;
    const high = Math.max(open, close) + wickBoost + (i % 5) * 22;
    const low = Math.min(open, close) - wickBoost - (i % 4) * 18;
    const volume =
      phase >= 18 && phase <= 26
        ? 2600 + i * 5
        : phase >= 58 && phase <= 66
          ? 2500 + i * 4
          : 950 + (i % 7) * 80;

    out.push({
      timestamp: startTs + i * 3_600_000,
      open,
      high,
      low,
      close,
      volume,
    });
    px = close;
  }
  return out;
}

describe('Dollarino Next-Gen Quant Strategies & Causal Backtester', () => {
  it('registers all 6 brand-new named quant strategies with bilingual metadata and zero legacy keys', () => {
    expect(QUANT_STRATEGIES_CATALOG).toHaveLength(6);
    const keys = QUANT_STRATEGIES_CATALOG.map((s) => s.key);
    expect(keys).toEqual([
      'astra_pulse_v1',
      'vortex_squeeze_pro',
      'chronos_vwap_reclaim',
      'aegis_liquidity_sweep',
      'helios_mtf_breakout',
      'nexus_quantum_matrix',
    ]);
    for (const s of QUANT_STRATEGIES_CATALOG) {
      expect(s.nameEn.length).toBeGreaterThan(5);
      expect(s.nameFa.length).toBeGreaterThan(5);
      expect(s.key).not.toContain('kbos');
      expect(s.key).not.toContain('kiya');
    }
  });

  it('computes strictly causal indicators (zero lookahead mutation when future bars change)', () => {
    const base = makeSyntheticRegimeCandles(120);
    const mutatedFuture = base.map((c, idx) =>
      idx >= 80 ? { ...c, open: c.open * 3, high: c.high * 3.5, low: c.low * 2.5, close: c.close * 3.2 } : { ...c }
    );

    const almaA = alma(base.map((c) => c.close), 21);
    const almaB = alma(mutatedFuture.map((c) => c.close), 21);
    const hmaA = hma(base.map((c) => c.close), 34);
    const hmaB = hma(mutatedFuture.map((c) => c.close), 34);
    const stA = supertrend(base, 3, 10);
    const stB = supertrend(mutatedFuture, 3, 10);
    const vwA = vwap(base);
    const vwB = vwap(mutatedFuture);
    const swA = causalSwingLevels(base, 3, 2);
    const swB = causalSwingLevels(mutatedFuture, 3, 2);

    for (let i = 42; i < 80; i++) {
      expect(almaA[i]).toBeCloseTo(almaB[i]!, 8);
      expect(hmaA[i]).toBeCloseTo(hmaB[i]!, 8);
      expect(stA.line[i]).toBeCloseTo(stB.line[i]!, 8);
      expect(vwA[i]).toBeCloseTo(vwB[i]!, 8);
      if (Number.isFinite(swA.confirmedHighs[i])) {
        expect(swA.confirmedHighs[i]).toBeCloseTo(swB.confirmedHighs[i]!, 8);
      }
    }
  });

  it('guarantees zero-lookahead signal generation and realistic 3-TP backtest accounting across all 6 engines', () => {
    const candles = makeSyntheticRegimeCandles(260);
    const mutatedTail = candles.map((c, idx) =>
      idx >= 180 ? { ...c, close: c.close * 0.4, low: c.low * 0.35, high: c.high * 0.45 } : { ...c }
    );

    for (const meta of QUANT_STRATEGIES_CATALOG) {
      const barsA = evaluateQuantStrategy(meta.key, candles, '1h');
      const barsB = evaluateQuantStrategy(meta.key, mutatedTail, '1h');
      expect(barsA).toHaveLength(candles.length);

      // Signals before index 180 must be 100% identical regardless of future crash
      for (let i = 0; i < 180; i++) {
        expect(barsA[i]!.signal).toBe(barsB[i]!.signal);
        expect(barsA[i]!.confidence).toBe(barsB[i]!.confidence);
      }

      const bt = runQuantBacktest(candles, {
        strategyKey: meta.key,
        symbol: 'BTCUSDT',
        timeframe: '1h',
        initialCapitalUsd: 1000,
        riskPerTradePct: 2,
        leverage: 5,
      });

      expect(bt.barsTested).toBe(candles.length);
      expect(Number.isFinite(bt.finalEquityUsd)).toBe(true);
      expect(bt.finalEquityUsd).toBeGreaterThan(0);
      expect(bt.equityCurve).toHaveLength(candles.length);
      expect(bt.maxDrawdownPct).toBeGreaterThanOrEqual(0);
      expect(bt.maxDrawdownPct).toBeLessThanOrEqual(100);

      // Verify latestExecutableQuantSignal helper
      const latest = latestExecutableQuantSignal({
        strategyKey: meta.key,
        symbol: 'BTCUSDT',
        timeframe: '1h',
        candles,
        lookbackBars: 260,
      });
      if (bt.totalTrades > 0) {
        expect(latest).not.toBeNull();
        expect(latest!.tp3Pct).toBeGreaterThan(latest!.tp1Pct);
      }
    }
  });
});
