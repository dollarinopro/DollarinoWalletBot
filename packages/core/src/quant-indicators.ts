/**
 * Dollarino Quant Indicator Library — Institutional Causal Indicator Suite
 * Zero-lookahead technical indicators used by the 6 next-gen Dollarino Quant Engines,
 * Terminal SuperChart overlays, and TradingView-grade Alert Evaluator.
 */

export interface QuantCandle {
  timestamp: number; // ms or seconds epoch (auto-normalized where needed)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function priceDecimalsFor(px: number): number {
  if (!Number.isFinite(px) || px <= 0) return 2;
  if (px >= 1000) return 2;
  if (px >= 1) return 4;
  if (px >= 0.01) return 6;
  if (px >= 0.0001) return 8;
  return 10;
}

export function formatQuantPrice(px: number): string {
  if (!Number.isFinite(px) || px <= 0) return '0.00';
  return px.toFixed(priceDecimalsFor(px));
}

export function sma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i] ?? 0;
    if (i >= period) sum -= values[i - period] ?? 0;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i] ?? 0;
  let prev = seed / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    const val = values[i] ?? prev;
    prev = (val - prev) * k + prev;
    out[i] = prev;
  }
  return out;
}

export function wma(values: number[], period: number): number[] {
  const len = Math.max(1, Math.round(period));
  const out = new Array<number>(values.length).fill(NaN);
  const denom = (len * (len + 1)) / 2;
  for (let i = len - 1; i < values.length; i++) {
    let sum = 0;
    for (let j = 0; j < len; j++) {
      sum += (values[i - len + 1 + j] ?? 0) * (j + 1);
    }
    out[i] = sum / denom;
  }
  return out;
}

export function rma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period <= 0 || values.length < period) return out;
  const alpha = 1 / period;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i] ?? 0;
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    const v = values[i] ?? prev;
    prev = alpha * v + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

export function dema(values: number[], period: number): number[] {
  const e1 = ema(values, period);
  const cleanE1 = e1.map((v, i) => (Number.isFinite(v) ? v : values[i] ?? 0));
  const e2 = ema(cleanE1, period);
  return e1.map((v, i) => (Number.isFinite(v) && Number.isFinite(e2[i]) ? 2 * v - e2[i]! : NaN));
}

export function hma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period < 2 || values.length < period) return out;
  const half = Math.max(1, Math.floor(period / 2));
  const sqrtLen = Math.max(1, Math.round(Math.sqrt(period)));
  const wHalf = wma(values, half);
  const wFull = wma(values, period);
  const diff = values.map((_, i) =>
    Number.isFinite(wHalf[i]) && Number.isFinite(wFull[i]) ? 2 * wHalf[i]! - wFull[i]! : NaN
  );
  const validStart = diff.findIndex((x) => Number.isFinite(x));
  if (validStart < 0) return out;
  const tail = wma(diff.slice(validStart), sqrtLen);
  for (let i = 0; i < tail.length; i++) {
    out[validStart + i] = tail[i]!;
  }
  return out;
}

/** Arnaud Legoux Moving Average (Gaussian Window — ultra-low lag, institutional standard) */
export function alma(values: number[], period = 14, offset = 0.85, sigma = 6): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  const len = Math.max(2, Math.round(period));
  if (values.length < len) return out;
  const m = offset * (len - 1);
  const s = len / sigma;
  const weights: number[] = [];
  let norm = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.exp(-((i - m) * (i - m)) / (2 * s * s));
    weights.push(w);
    norm += w;
  }
  for (let i = len - 1; i < values.length; i++) {
    let sum = 0;
    for (let j = 0; j < len; j++) {
      sum += (values[i - len + 1 + j] ?? 0) * weights[j]!;
    }
    out[i] = norm > 0 ? sum / norm : values[i]!;
  }
  return out;
}

/** Session VWAP (handles both second-based and ms-based candle timestamps) */
export function vwap(candles: QuantCandle[]): number[] {
  const out = new Array<number>(candles.length).fill(NaN);
  let cumPV = 0;
  let cumVol = 0;
  let currentDay = -1;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    const tsMs = c.timestamp < 1e12 ? c.timestamp * 1000 : c.timestamp;
    const day = Math.floor(tsMs / 86_400_000);
    if (day !== currentDay) {
      currentDay = day;
      cumPV = 0;
      cumVol = 0;
    }
    const hlc3 = (c.high + c.low + c.close) / 3;
    const vol = Math.max(0.0001, c.volume);
    cumPV += hlc3 * vol;
    cumVol += vol;
    out[i] = cumVol > 0 ? cumPV / cumVol : hlc3;
  }
  return out;
}

export function rsi(values: number[], period = 14): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (values.length <= period) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const delta = (values[i] ?? 0) - (values[i - 1] ?? 0);
    if (delta >= 0) avgGain += delta;
    else avgLoss += Math.abs(delta);
  }
  avgGain /= period;
  avgLoss /= period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const delta = (values[i] ?? 0) - (values[i - 1] ?? 0);
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function macd(values: number[], fast = 12, slow = 26, signalLen = 9) {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const line = values.map((_, i) =>
    Number.isFinite(fastEma[i]) && Number.isFinite(slowEma[i]) ? fastEma[i]! - slowEma[i]! : NaN
  );
  const validStart = line.findIndex((x) => Number.isFinite(x));
  const signal = new Array<number>(values.length).fill(NaN);
  const histogram = new Array<number>(values.length).fill(NaN);
  if (validStart >= 0) {
    const sigTail = ema(line.slice(validStart), signalLen);
    for (let i = 0; i < sigTail.length; i++) {
      const idx = validStart + i;
      signal[idx] = sigTail[i]!;
      if (Number.isFinite(signal[idx]) && Number.isFinite(line[idx])) {
        histogram[idx] = line[idx]! - signal[idx]!;
      }
    }
  }
  return { line, signal, histogram };
}

export function stochRsi(values: number[], rsiLen = 14, stochLen = 14, smoothK = 3, smoothD = 3) {
  const r = rsi(values, rsiLen);
  const rawK = new Array<number>(values.length).fill(NaN);
  for (let i = stochLen - 1; i < values.length; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    let ok = true;
    for (let j = i - stochLen + 1; j <= i; j++) {
      if (!Number.isFinite(r[j])) {
        ok = false;
        break;
      }
      hh = Math.max(hh, r[j]!);
      ll = Math.min(ll, r[j]!);
    }
    if (ok) {
      const span = hh - ll;
      rawK[i] = span > 0 ? ((r[i]! - ll) / span) * 100 : 50;
    }
  }
  const start = rawK.findIndex((x) => Number.isFinite(x));
  const k = new Array<number>(values.length).fill(NaN);
  const d = new Array<number>(values.length).fill(NaN);
  if (start >= 0) {
    const kTail = sma(rawK.slice(start), smoothK);
    for (let i = 0; i < kTail.length; i++) k[start + i] = kTail[i]!;
    const dStart = k.findIndex((x) => Number.isFinite(x));
    if (dStart >= 0) {
      const dTail = sma(k.slice(dStart), smoothD);
      for (let i = 0; i < dTail.length; i++) d[dStart + i] = dTail[i]!;
    }
  }
  return { k, d };
}

export function atr(candles: QuantCandle[], period = 14): number[] {
  const out = new Array<number>(candles.length).fill(NaN);
  if (candles.length <= period) return out;
  const tr = new Array<number>(candles.length).fill(0);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    if (i === 0) {
      tr[i] = c.high - c.low;
    } else {
      const prevClose = candles[i - 1]!.close;
      tr[i] = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
    }
  }
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += tr[i] ?? 0;
  let prev = sum / period;
  out[period] = prev;
  for (let i = period + 1; i < candles.length; i++) {
    prev = (prev * (period - 1) + (tr[i] ?? 0)) / period;
    out[i] = prev;
  }
  return out;
}

export function adx(candles: QuantCandle[], diLen = 14, adxSmooth = 14) {
  const len = candles.length;
  const plusDI = new Array<number>(len).fill(NaN);
  const minusDI = new Array<number>(len).fill(NaN);
  const adxOut = new Array<number>(len).fill(NaN);
  if (len <= diLen * 2) return { adx: adxOut, plusDI, minusDI };

  const trArr = new Array<number>(len).fill(0);
  const dmPlus = new Array<number>(len).fill(0);
  const dmMinus = new Array<number>(len).fill(0);
  for (let i = 1; i < len; i++) {
    const cur = candles[i]!;
    const prev = candles[i - 1]!;
    trArr[i] = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    const up = cur.high - prev.high;
    const dn = prev.low - cur.low;
    dmPlus[i] = up > dn && up > 0 ? up : 0;
    dmMinus[i] = dn > up && dn > 0 ? dn : 0;
  }

  const trRma = rma(trArr.slice(1), diLen);
  const pRma = rma(dmPlus.slice(1), diLen);
  const mRma = rma(dmMinus.slice(1), diLen);
  const dx = new Array<number>(len).fill(NaN);

  for (let i = 1; i < len; i++) {
    const t = trRma[i - 1];
    const p = pRma[i - 1];
    const m = mRma[i - 1];
    if (Number.isFinite(t) && t! > 0 && Number.isFinite(p) && Number.isFinite(m)) {
      const pdi = (100 * p!) / t!;
      const mdi = (100 * m!) / t!;
      plusDI[i] = pdi;
      minusDI[i] = mdi;
      const sum = pdi + mdi;
      dx[i] = sum > 0 ? (100 * Math.abs(pdi - mdi)) / sum : 0;
    }
  }

  const start = dx.findIndex((x) => Number.isFinite(x));
  if (start >= 0) {
    const adxTail = rma(dx.slice(start), adxSmooth);
    for (let i = 0; i < adxTail.length; i++) adxOut[start + i] = adxTail[i]!;
  }
  return { adx: adxOut, plusDI, minusDI };
}

export function bollingerBands(values: number[], period = 20, mult = 2) {
  const mid = sma(values, period);
  const upper = new Array<number>(values.length).fill(NaN);
  const lower = new Array<number>(values.length).fill(NaN);
  const widthPct = new Array<number>(values.length).fill(NaN);
  for (let i = period - 1; i < values.length; i++) {
    const m = mid[i]!;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = (values[j] ?? m) - m;
      variance += diff * diff;
    }
    const std = Math.sqrt(variance / period);
    upper[i] = m + mult * std;
    lower[i] = m - mult * std;
    widthPct[i] = m > 0 ? ((upper[i]! - lower[i]!) / m) * 100 : 0;
  }
  return { upper, mid, lower, widthPct };
}

export function keltnerChannels(candles: QuantCandle[], period = 20, mult = 1.5, atrPeriod = 10) {
  const closes = candles.map((c) => c.close);
  const mid = ema(closes, period);
  const a = atr(candles, atrPeriod);
  const upper = candles.map((_, i) =>
    Number.isFinite(mid[i]) && Number.isFinite(a[i]) ? mid[i]! + mult * a[i]! : NaN
  );
  const lower = candles.map((_, i) =>
    Number.isFinite(mid[i]) && Number.isFinite(a[i]) ? mid[i]! - mult * a[i]! : NaN
  );
  return { upper, mid, lower };
}

export function donchianChannels(candles: QuantCandle[], period = 20) {
  const upper = new Array<number>(candles.length).fill(NaN);
  const lower = new Array<number>(candles.length).fill(NaN);
  const mid = new Array<number>(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      hh = Math.max(hh, candles[j]!.high);
      ll = Math.min(ll, candles[j]!.low);
    }
    upper[i] = hh;
    lower[i] = ll;
    mid[i] = (hh + ll) / 2;
  }
  return { upper, mid, lower };
}

export function supertrend(candles: QuantCandle[], factor = 3, atrPeriod = 10) {
  const len = candles.length;
  const line = new Array<number>(len).fill(NaN);
  const direction = new Array<1 | -1>(len).fill(1);
  const a = atr(candles, atrPeriod);
  let upperBand = NaN;
  let lowerBand = NaN;
  let dir: 1 | -1 = 1;

  for (let i = 0; i < len; i++) {
    if (!Number.isFinite(a[i])) continue;
    const c = candles[i]!;
    const hl2 = (c.high + c.low) / 2;
    const basicUpper = hl2 + factor * a[i]!;
    const basicLower = hl2 - factor * a[i]!;

    if (!Number.isFinite(upperBand) || !Number.isFinite(lowerBand)) {
      upperBand = basicUpper;
      lowerBand = basicLower;
      dir = c.close >= hl2 ? 1 : -1;
    } else {
      const prevClose = candles[i - 1]!.close;
      lowerBand = basicLower > lowerBand || prevClose < lowerBand ? basicLower : lowerBand;
      upperBand = basicUpper < upperBand || prevClose > upperBand ? basicUpper : upperBand;
      if (dir === 1 && c.close < lowerBand) dir = -1;
      else if (dir === -1 && c.close > upperBand) dir = 1;
    }
    direction[i] = dir;
    line[i] = dir === 1 ? lowerBand : upperBand;
  }
  return { line, direction };
}

export function mfi(candles: QuantCandle[], period = 14): number[] {
  const out = new Array<number>(candles.length).fill(NaN);
  if (candles.length <= period) return out;
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  for (let i = period; i < candles.length; i++) {
    let pos = 0;
    let neg = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const flow = tp[j]! * Math.max(0.0001, candles[j]!.volume);
      if (tp[j]! > tp[j - 1]!) pos += flow;
      else if (tp[j]! < tp[j - 1]!) neg += flow;
    }
    if (neg === 0) out[i] = 100;
    else out[i] = 100 - 100 / (1 + pos / neg);
  }
  return out;
}

/** Strictly causal pivot swing levels: pivot at `i - rightBars` confirmed only at bar `i` close */
export function causalSwingLevels(candles: QuantCandle[], leftBars = 3, rightBars = 2) {
  const confirmedHighs = new Array<number>(candles.length).fill(NaN);
  const confirmedLows = new Array<number>(candles.length).fill(NaN);
  let lastHigh = NaN;
  let lastLow = NaN;

  for (let i = leftBars + rightBars; i < candles.length; i++) {
    const pivotIdx = i - rightBars;
    const pivot = candles[pivotIdx]!;
    let isHigh = true;
    let isLow = true;
    for (let j = pivotIdx - leftBars; j <= i; j++) {
      if (j === pivotIdx) continue;
      if ((candles[j]?.high ?? -Infinity) >= pivot.high) isHigh = false;
      if ((candles[j]?.low ?? Infinity) <= pivot.low) isLow = false;
    }
    if (isHigh) lastHigh = pivot.high;
    if (isLow) lastLow = pivot.low;
    confirmedHighs[i] = lastHigh;
    confirmedLows[i] = lastLow;
  }

  return { confirmedHighs, confirmedLows };
}
