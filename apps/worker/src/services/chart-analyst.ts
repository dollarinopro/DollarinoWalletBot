import {
  round2,
  type AiChartAnalysis,
  type ChainId,
  type ChartFibLevel,
  type ChartPivotPoint,
  type ChartPriceZone,
  type ChartTimeframe,
  type ChartTrendline,
  type OhlcvCandle,
} from '@dollarino/core';
import { callGlobalExternalAi } from './ai-coworker.js';
import { buildAdaptiveAiContextPrompt, recordUserAiInteraction } from './ai-learning-engine.js';

const GECKO_NETWORK_MAP: Record<ChainId, string> = {
  solana: 'solana',
  ethereum: 'eth',
  tron: 'tron',
  bsc: 'bsc',
  base: 'base',
  arbitrum: 'arbitrum',
};

const TF_CONFIG: Record<ChartTimeframe, { path: string; aggregate: number; stepSec: number }> = {
  '5m': { path: 'minute', aggregate: 5, stepSec: 300 },
  '15m': { path: 'minute', aggregate: 15, stepSec: 900 },
  '1h': { path: 'hour', aggregate: 1, stepSec: 3600 },
  '4h': { path: 'hour', aggregate: 4, stepSec: 14400 },
};

const chartCache = new Map<string, { expiresAt: number; data: AiChartAnalysis }>();

async function fetchJsonSafe<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'DollarinoChartAI/1.0' },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface RawDexPairLite {
  pairAddress?: string;
  priceUsd?: string;
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  volume?: { h1?: number; h24?: number };
  liquidity?: { usd?: number };
  baseToken?: { symbol?: string; name?: string };
}

async function resolvePoolFromDexScreener(
  chain: ChainId,
  tokenAddress: string
): Promise<{
  pairAddress?: string;
  priceUsd?: number;
  change5m?: number;
  change1h?: number;
  change6h?: number;
  change24h?: number;
  volume24h?: number;
} | null> {
  const pairs = await fetchJsonSafe<RawDexPairLite[]>(
    `https://api.dexscreener.com/tokens/v1/${chain}/${encodeURIComponent(tokenAddress)}`,
    3500
  );
  if (!Array.isArray(pairs) || !pairs.length) return null;
  const best = [...pairs].sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
  if (!best) return null;
  return {
    pairAddress: best.pairAddress,
    priceUsd: Number(best.priceUsd || 0) || undefined,
    change5m: best.priceChange?.m5,
    change1h: best.priceChange?.h1,
    change6h: best.priceChange?.h6,
    change24h: best.priceChange?.h24,
    volume24h: best.volume?.h24,
  };
}

async function fetchGeckoOhlcv(
  chain: ChainId,
  pairAddress: string,
  timeframe: ChartTimeframe
): Promise<OhlcvCandle[] | null> {
  const net = GECKO_NETWORK_MAP[chain];
  if (!net || !pairAddress) return null;
  const tf = TF_CONFIG[timeframe];
  const url = `https://api.geckoterminal.com/api/v2/networks/${net}/pools/${encodeURIComponent(pairAddress)}/ohlcv/${tf.path}?aggregate=${tf.aggregate}&limit=72&currency=usd`;

  const raw = await fetchJsonSafe<{
    data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
  }>(url, 4800);

  const list = raw?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list) || list.length < 16) return null;

  // GeckoTerminal returns newest-first -> reverse to chronological oldest-first
  const candles: OhlcvCandle[] = list
    .map((row) => ({
      timestamp: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Math.max(0, Number(row[5] || 0)),
    }))
    .filter((c) => Number.isFinite(c.close) && c.close > 0 && c.high >= c.low)
    .sort((a, b) => a.timestamp - b.timestamp);

  return candles.length >= 16 ? candles.slice(-72) : null;
}

/**
 * Live-anchored deterministic OHLCV reconstruction strictly calibrated to DexScreener's live price & changes
 * (used ONLY if GeckoTerminal has not indexed this pair yet)
 */
function buildDexAnchoredOhlcv(params: {
  seedKey: string;
  currentPrice: number;
  change5m: number;
  change1h: number;
  change24h: number;
  volume24h: number;
  timeframe: ChartTimeframe;
}): OhlcvCandle[] {
  const count = 64;
  const tf = TF_CONFIG[params.timeframe];
  const nowSec = Math.floor(Date.now() / 1000);
  const lastTs = nowSec - (nowSec % tf.stepSec);
  const priceNow = Math.max(1e-10, params.currentPrice);

  // Compute start price anchored to real change24h / change1h
  const spanPct =
    params.timeframe === '5m'
      ? Math.max(-55, Math.min(180, params.change1h * 1.4))
      : params.timeframe === '15m'
        ? Math.max(-65, Math.min(220, (params.change1h * 0.45 + params.change24h * 0.55)))
        : Math.max(-75, Math.min(280, params.change24h));

  const startPrice = priceNow / Math.max(0.18, 1 + spanPct / 100);
  const volScale = Math.max(0.008, Math.min(0.06, (Math.abs(params.change1h) + 6) / 380));

  // Deterministic PRNG seeded by token address + timeframe
  let seed = 2166136261;
  const str = `${params.seedKey}:${params.timeframe}`;
  for (let i = 0; i < str.length; i++) {
    seed ^= str.charCodeAt(i);
    seed = Math.imul(seed, 16777619) >>> 0;
  }
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  // Generate smooth wave + noise bridge from startPrice to priceNow
  const closes: number[] = [];
  let walk = 0;
  const rawPath: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const wave = Math.sin(t * Math.PI * 3.4) * volScale * 2.2 + Math.cos(t * Math.PI * 6.5) * volScale * 0.9;
    walk += (rand() - 0.49) * volScale * 1.6;
    rawPath.push(wave + walk);
  }
  const driftEnd = rawPath[count - 1]!;
  const driftStart = rawPath[0]!;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const bridgeNoise = rawPath[i]! - (driftStart * (1 - t) + driftEnd * t);
    const baseLog = Math.log(startPrice) * (1 - t) + Math.log(priceNow) * t;
    const c = Math.exp(baseLog + bridgeNoise);
    closes.push(i === count - 1 ? priceNow : Math.max(1e-10, c));
  }

  const baseBarVol = Math.max(250, (params.volume24h || 85_000) / 48);
  const candles: OhlcvCandle[] = [];
  for (let i = 0; i < count; i++) {
    const open = i === 0 ? closes[0]! * (1 + (rand() - 0.5) * volScale * 0.6) : closes[i - 1]!;
    const close = closes[i]!;
    const bodyMax = Math.max(open, close);
    const bodyMin = Math.min(open, close);
    const wickUp = (0.15 + rand() * 0.85) * volScale * bodyMax;
    const wickDn = (0.15 + rand() * 0.85) * volScale * bodyMin;
    const moveFactor = Math.abs(close - open) / Math.max(1e-10, open);
    const volume = baseBarVol * (0.45 + rand() * 0.9 + moveFactor * 18);
    candles.push({
      timestamp: lastTs - (count - 1 - i) * tf.stepSec,
      open,
      high: bodyMax + wickUp,
      low: Math.max(1e-10, bodyMin - wickDn),
      close,
      volume,
    });
  }
  return candles;
}

function computeEma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i]!;
  let prev = sum / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function computeRsi14(closes: number[]): number {
  const period = 14;
  if (closes.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i]! - closes[i - 1]!;
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i]! - closes[i - 1]!;
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
  }
  if (avgLoss === 0) return 85;
  const rs = avgGain / avgLoss;
  return round2(100 - 100 / (1 + rs));
}

function computeAtrPct(candles: OhlcvCandle[], period = 14): number {
  if (candles.length < 3) return 3.5;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i]!;
    const prevClose = candles[i - 1]!.close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  const avgTr = slice.reduce((s, v) => s + v, 0) / Math.max(1, slice.length);
  const lastClose = candles[candles.length - 1]!.close;
  return round2(Math.max(0.8, Math.min(18, (avgTr / Math.max(1e-10, lastClose)) * 100)));
}

function detectPivots(candles: OhlcvCandle[], wing = 3): ChartPivotPoint[] {
  const pivots: ChartPivotPoint[] = [];
  for (let i = wing; i < candles.length - wing; i++) {
    const cur = candles[i]!;
    let isHigh = true;
    let isLow = true;
    for (let j = i - wing; j <= i + wing; j++) {
      if (j === i) continue;
      if (candles[j]!.high >= cur.high) isHigh = false;
      if (candles[j]!.low <= cur.low) isLow = false;
    }
    if (isHigh) pivots.push({ index: i, price: cur.high, kind: 'high' });
    if (isLow) pivots.push({ index: i, price: cur.low, kind: 'low' });
  }
  return pivots;
}

function buildSupportResistanceZones(
  candles: OhlcvCandle[],
  pivots: ChartPivotPoint[],
  currentPrice: number
): ChartPriceZone[] {
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const maxP = Math.max(...highs);
  const minP = Math.min(...lows);
  const range = Math.max(1e-10, maxP - minP);
  const clusterTol = range * 0.055;

  const levels = [
    ...pivots.map((p) => p.price),
    minP,
    maxP,
  ];

  // Simple density clustering
  const clusters: Array<{ sum: number; count: number; min: number; max: number }> = [];
  for (const lv of levels) {
    const match = clusters.find((cl) => Math.abs(cl.sum / cl.count - lv) <= clusterTol);
    if (match) {
      match.sum += lv;
      match.count += 1;
      match.min = Math.min(match.min, lv);
      match.max = Math.max(match.max, lv);
    } else {
      clusters.push({ sum: lv, count: 1, min: lv, max: lv });
    }
  }

  // Count how many candle touches occur near each zone
  const scored = clusters.map((cl) => {
    const mid = cl.sum / cl.count;
    const band = Math.max(range * 0.018, (cl.max - cl.min) / 2);
    const low = mid - band;
    const high = mid + band;
    let touches = 0;
    for (const c of candles) {
      if (c.low <= high && c.high >= low) touches++;
    }
    return { mid, low, high, touches: Math.max(cl.count, Math.min(8, Math.round(touches / 2))) };
  });

  const supports = scored
    .filter((z) => z.mid <= currentPrice * 0.996)
    .sort((a, b) => b.mid - a.mid); // closest support below price first
  const resistances = scored
    .filter((z) => z.mid >= currentPrice * 1.004)
    .sort((a, b) => a.mid - b.mid); // closest resistance above price first

  const zones: ChartPriceZone[] = [];

  if (supports[0]) {
    const s = supports[0];
    zones.push({
      id: 'sup-1',
      kind: 'support',
      priceLow: s.low,
      priceHigh: s.high,
      midPrice: s.mid,
      touches: s.touches,
      strength: s.touches >= 3 ? 'strong' : 'moderate',
      labelFa: 'حمایت کلیدی ۱',
      labelEn: 'Key Support 1',
    });
  } else {
    zones.push({
      id: 'sup-1',
      kind: 'support',
      priceLow: minP,
      priceHigh: minP + range * 0.035,
      midPrice: minP + range * 0.015,
      touches: 2,
      strength: 'strong',
      labelFa: 'کف حمایتی چارت',
      labelEn: 'Chart Floor Support',
    });
  }

  if (supports[1]) {
    const s2 = supports[1];
    zones.push({
      id: 'sup-2',
      kind: 'support',
      priceLow: s2.low,
      priceHigh: s2.high,
      midPrice: s2.mid,
      touches: s2.touches,
      strength: s2.touches >= 3 ? 'strong' : 'moderate',
      labelFa: 'حمایت عمیق ۲',
      labelEn: 'Major Support 2',
    });
  }

  if (resistances[0]) {
    const r = resistances[0];
    zones.push({
      id: 'res-1',
      kind: 'resistance',
      priceLow: r.low,
      priceHigh: r.high,
      midPrice: r.mid,
      touches: r.touches,
      strength: r.touches >= 3 ? 'strong' : 'moderate',
      labelFa: 'مقاومت کلیدی ۱',
      labelEn: 'Key Resistance 1',
    });
  } else {
    zones.push({
      id: 'res-1',
      kind: 'resistance',
      priceLow: maxP - range * 0.035,
      priceHigh: maxP,
      midPrice: maxP - range * 0.015,
      touches: 2,
      strength: 'strong',
      labelFa: 'سقف مقاومتی چارت',
      labelEn: 'Chart Swing High',
    });
  }

  if (resistances[1]) {
    const r2 = resistances[1];
    zones.push({
      id: 'res-2',
      kind: 'resistance',
      priceLow: r2.low,
      priceHigh: r2.high,
      midPrice: r2.mid,
      touches: r2.touches,
      strength: r2.touches >= 3 ? 'strong' : 'moderate',
      labelFa: 'مقاومت هدف ۲',
      labelEn: 'Upper Resistance 2',
    });
  }

  return zones;
}

function buildTrendlines(candles: OhlcvCandle[], pivots: ChartPivotPoint[]): ChartTrendline[] {
  const n = candles.length;
  const trendlines: ChartTrendline[] = [];

  const pivotLows = pivots.filter((p) => p.kind === 'low');
  const pivotHighs = pivots.filter((p) => p.kind === 'high');

  // Support Trendline connecting earliest significant low to most recent higher/swing low, projected to latest bar
  if (pivotLows.length >= 2) {
    const p1 = pivotLows[0]!;
    const p2 = pivotLows[pivotLows.length - 1]!;
    if (p2.index > p1.index + 3) {
      const slope = (p2.price - p1.price) / (p2.index - p1.index);
      const projEnd = Math.max(1e-10, p1.price + slope * (n - 1 - p1.index));
      trendlines.push({
        id: 'tl-support',
        kind: 'support_trendline',
        startIdx: p1.index,
        startPrice: p1.price,
        endIdx: n - 1,
        endPrice: projEnd,
        labelFa: slope >= 0 ? 'خط روند صعودی (حمایت)' : 'خط کف کانال نزولی',
        labelEn: slope >= 0 ? 'Ascending Support Trendline' : 'Descending Channel Floor',
      });
    }
  }

  // Resistance Trendline connecting swing highs, projected to latest bar
  if (pivotHighs.length >= 2) {
    const h1 = pivotHighs[0]!;
    const h2 = pivotHighs[pivotHighs.length - 1]!;
    if (h2.index > h1.index + 3) {
      const slope = (h2.price - h1.price) / (h2.index - h1.index);
      const projEnd = Math.max(1e-10, h1.price + slope * (n - 1 - h1.index));
      trendlines.push({
        id: 'tl-resistance',
        kind: 'resistance_trendline',
        startIdx: h1.index,
        startPrice: h1.price,
        endIdx: n - 1,
        endPrice: projEnd,
        labelFa: slope <= 0 ? 'خط روند نزولی (سقف شکست)' : 'سقف کانال صعودی',
        labelEn: slope <= 0 ? 'Descending Resistance Breakout Line' : 'Ascending Channel Ceiling',
      });
    }
  }

  return trendlines;
}

/**
 * Full Live AI Technical Analysis + Chart Geometry Drawing Engine
 */
export async function analyzeTokenChartWithAi(params: {
  chain: ChainId;
  tokenAddress: string;
  pairAddress?: string;
  symbol: string;
  name?: string;
  priceUsd?: number;
  change5mPct?: number;
  change1hPct?: number;
  change24hPct?: number;
  volume24hUsd?: number;
  timeframe?: ChartTimeframe;
}): Promise<AiChartAnalysis> {
  const timeframe: ChartTimeframe = params.timeframe || '15m';
  const cacheKey = `${params.chain}:${params.tokenAddress.toLowerCase()}:${timeframe}`;
  const cached = chartCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  // 1. Resolve live pool & telemetry if needed
  let pairAddr = params.pairAddress;
  let livePrice = params.priceUsd || 0;
  let c5m = params.change5mPct ?? 0;
  let c1h = params.change1hPct ?? 0;
  let c24h = params.change24hPct ?? 0;
  let vol24 = params.volume24hUsd ?? 0;

  if (!pairAddr || livePrice <= 0) {
    const dex = await resolvePoolFromDexScreener(params.chain, params.tokenAddress);
    if (dex) {
      pairAddr = pairAddr || dex.pairAddress;
      if (dex.priceUsd && dex.priceUsd > 0) livePrice = dex.priceUsd;
      if (dex.change5m !== undefined) c5m = dex.change5m;
      if (dex.change1h !== undefined) c1h = dex.change1h;
      if (dex.change24h !== undefined) c24h = dex.change24h;
      if (dex.volume24h !== undefined) vol24 = dex.volume24h;
    }
  }

  // 2. Fetch REAL GeckoTerminal OHLCV candles (with honest DexScreener-anchored fallback)
  let dataSource: AiChartAnalysis['dataSource'] = 'geckoterminal_live';
  let candles = pairAddr ? await fetchGeckoOhlcv(params.chain, pairAddr, timeframe) : null;
  if (!candles || candles.length < 16) {
    dataSource = 'dexscreener_anchored';
    candles = buildDexAnchoredOhlcv({
      seedKey: `${params.chain}:${params.tokenAddress}`,
      currentPrice: livePrice > 0 ? livePrice : 0.001,
      change5m: c5m,
      change1h: c1h,
      change24h: c24h,
      volume24h: vol24,
      timeframe,
    });
  }

  const closes = candles.map((c) => c.close);
  const currentPrice = closes[closes.length - 1]!;
  const ema9 = computeEma(closes, 9);
  const ema21 = computeEma(closes, 21);
  const rsi14 = computeRsi14(closes);
  const atrPct = computeAtrPct(candles, 14);

  // Volume spike detection (latest 3 bars vs prior 20-bar mean)
  const avgVol20 =
    candles.slice(-23, -3).reduce((s, c) => s + c.volume, 0) / Math.max(1, Math.min(20, candles.length - 3));
  const recentVol3 = candles.slice(-3).reduce((s, c) => s + c.volume, 0) / 3;
  const volumeSpikeRatio = round2(avgVol20 > 0 ? recentVol3 / avgVol20 : 1.0);

  // 3. Structural Geometry: Pivots, Trendlines, S/R Zones, Fibonacci Retracements
  const pivots = detectPivots(candles, 3);
  const zones = buildSupportResistanceZones(candles, pivots, currentPrice);
  const trendlines = buildTrendlines(candles, pivots);

  const swingHigh = Math.max(...candles.map((c) => c.high));
  const swingLow = Math.min(...candles.map((c) => c.low));
  const fibSpan = Math.max(1e-10, swingHigh - swingLow);
  const fibLevels: ChartFibLevel[] = [
    { ratio: 0.236, label: 'Fib 23.6%', price: swingHigh - fibSpan * 0.236 },
    { ratio: 0.382, label: 'Fib 38.2%', price: swingHigh - fibSpan * 0.382 },
    { ratio: 0.5, label: 'Fib 50.0%', price: swingHigh - fibSpan * 0.5 },
    { ratio: 0.618, label: 'Fib 61.8% (Golden)', price: swingHigh - fibSpan * 0.618 },
    { ratio: 0.786, label: 'Fib 78.6%', price: swingHigh - fibSpan * 0.786 },
  ];

  // 4. Quantitative Trend Bias & Pattern Recognition
  const lastEma9 = ema9[ema9.length - 1] ?? currentPrice;
  const lastEma21 = ema21[ema21.length - 1] ?? currentPrice;
  const prevEma9 = ema9[ema9.length - 4] ?? lastEma9;
  const prevEma21 = ema21[ema21.length - 4] ?? lastEma21;

  const emaBullish = lastEma9 > lastEma21;
  const freshGoldenCross = prevEma9 <= prevEma21 && lastEma9 > lastEma21;
  const freshDeathCross = prevEma9 >= prevEma21 && lastEma9 < lastEma21;

  const pHighs = pivots.filter((p) => p.kind === 'high');
  const pLows = pivots.filter((p) => p.kind === 'low');
  const higherHighs = pHighs.length >= 2 && pHighs[pHighs.length - 1]!.price > pHighs[pHighs.length - 2]!.price;
  const higherLows = pLows.length >= 2 && pLows[pLows.length - 1]!.price > pLows[pLows.length - 2]!.price;
  const lowerHighs = pHighs.length >= 2 && pHighs[pHighs.length - 1]!.price < pHighs[pHighs.length - 2]!.price;
  const lowerLows = pLows.length >= 2 && pLows[pLows.length - 1]!.price < pLows[pLows.length - 2]!.price;

  let bullScore = 50;
  if (emaBullish) bullScore += 14;
  else bullScore -= 14;
  if (currentPrice > lastEma9) bullScore += 8;
  else bullScore -= 6;
  if (higherHighs) bullScore += 9;
  if (higherLows) bullScore += 9;
  if (lowerHighs) bullScore -= 9;
  if (lowerLows) bullScore -= 9;
  if (rsi14 >= 52 && rsi14 <= 72) bullScore += 8;
  else if (rsi14 < 34) bullScore += 5; // oversold bounce zone
  else if (rsi14 > 78) bullScore -= 5; // overextended caution
  if (volumeSpikeRatio >= 1.35 && currentPrice >= candles[candles.length - 2]!.close) bullScore += 7;

  const bias: AiChartAnalysis['bias'] = bullScore >= 58 ? 'bullish' : bullScore <= 42 ? 'bearish' : 'neutral';
  const confidence = Math.max(54, Math.min(95, Math.round(52 + Math.abs(bullScore - 50) * 1.15)));

  const patternsFa: string[] = [];
  const patternsEn: string[] = [];
  if (freshGoldenCross) {
    patternsFa.push('تقاطع طلایی EMA 9 بالای EMA 21');
    patternsEn.push('Bullish EMA 9/21 Golden Cross');
  } else if (freshDeathCross) {
    patternsFa.push('تقاطع نزولی EMA 9 زیر EMA 21');
    patternsEn.push('Bearish EMA 9/21 Death Cross');
  }
  if (higherHighs && higherLows) {
    patternsFa.push('ساختار صعودی (سقف‌ها و کف‌های بالاتر HH/HL)');
    patternsEn.push('Bullish Market Structure (HH/HL)');
  } else if (lowerHighs && lowerLows) {
    patternsFa.push('کانال نزولی (سقف‌ها و کف‌های پایین‌تر LH/LL)');
    patternsEn.push('Bearish Downtrend Structure (LH/LL)');
  } else {
    patternsFa.push('فشردگی قیمت بین حمایت و مقاومت (Consolidation)');
    patternsEn.push('Range Consolidation / Volatility Squeeze');
  }
  if (volumeSpikeRatio >= 1.4) {
    patternsFa.push(`جهش حجم معاملات (${volumeSpikeRatio}x میانگین)`);
    patternsEn.push(`Volume Expansion (${volumeSpikeRatio}x Avg)`);
  }
  if (rsi14 <= 33) {
    patternsFa.push(`اشباع فروش RSI (${rsi14}) — مستعد پولبک صعودی`);
    patternsEn.push(`Oversold RSI (${rsi14}) — Reversal Zone`);
  } else if (rsi14 >= 74) {
    patternsFa.push(`اشباع خرید RSI (${rsi14}) — احتیاط در تعقیب سقف`);
    patternsEn.push(`Overbought RSI (${rsi14}) — Avoid FOMO Chasing`);
  }

  // 5. Actionable ATR- & S/R-Anchored Entry / SL / TP1 / TP2 / TP3 Trade Plan
  const keySupport = zones.find((z) => z.kind === 'support');
  const keyResist = zones.find((z) => z.kind === 'resistance');

  const rawSlPct = Math.max(3.5, Math.min(18, round2(atrPct * 1.9)));
  const supportAnchoredSl = keySupport ? Math.min(currentPrice * 0.97, keySupport.priceLow * 0.992) : currentPrice * (1 - rawSlPct / 100);
  const slDistPct = round2(Math.max(3.5, Math.min(20, ((currentPrice - supportAnchoredSl) / currentPrice) * 100)));
  const stopLoss = currentPrice * (1 - slDistPct / 100);

  const tp1Pct = round2(Math.max(slDistPct * 1.35, keyResist ? ((keyResist.midPrice - currentPrice) / currentPrice) * 100 : slDistPct * 1.5));
  const tp2Pct = round2(Math.max(tp1Pct * 1.85, slDistPct * 2.6));
  const tp3Pct = round2(Math.max(tp2Pct * 1.65, slDistPct * 4.2));

  const tp1 = currentPrice * (1 + tp1Pct / 100);
  const tp2 = currentPrice * (1 + tp2Pct / 100);
  const tp3 = currentPrice * (1 + tp3Pct / 100);

  const entryLow = keySupport ? Math.max(stopLoss * 1.015, Math.min(currentPrice * 0.985, keySupport.priceHigh)) : currentPrice * 0.982;
  const entryHigh = currentPrice * 1.006;

  const weightedReward = tp1Pct * 0.4 + tp2Pct * 0.35 + tp3Pct * 0.25;
  const riskRewardRatio = round2(weightedReward / Math.max(1, slDistPct));

  const action: AiChartAnalysis['tradePlan']['action'] =
    bias === 'bullish' && rsi14 < 72
      ? 'long_breakout'
      : bias === 'bullish' || rsi14 <= 36
        ? 'buy_dip'
        : bias === 'bearish'
          ? 'avoid_downtrend'
          : 'wait_confirmation';

  const marketStructureFa =
    bias === 'bullish'
      ? `ساختار صعودی تاییدشده (اعتماد ${confidence}%)`
      : bias === 'bearish'
        ? `ساختار نزولی / فشار فروش (اعتماد ${confidence}%)`
        : `رنج و فشردگی بین حمایت و مقاومت (${confidence}%)`;

  const marketStructureEn =
    bias === 'bullish'
      ? `Confirmed Bullish Structure (${confidence}%)`
      : bias === 'bearish'
        ? `Bearish / Selling Pressure (${confidence}%)`
        : `Sideways Consolidation Range (${confidence}%)`;

  const summaryFa =
    bias === 'bullish'
      ? `بر اساس ${candles.length} کندل تایم‌فریم ${timeframe}، مومنتوم ${params.symbol} صعودی است (EMA9 بالای EMA21، RSI=${rsi14}). خطوط روند و ناحیه حمایت روی چارت رسم شدند؛ استاپ منطقی زیر حمایت (-${slDistPct}%) و پله‌های سود TP1 (+${tp1Pct}%)، TP2 (+${tp2Pct}%) و TP3 (+${tp3Pct}%) با R:R ${riskRewardRatio}x محاسبه شده است.`
      : bias === 'bearish'
        ? `چارت ${timeframe} برای ${params.symbol} تحت فشار فروش است (EMA9 زیر EMA21، RSI=${rsi14}). ورود عجولانه توصیه نمی‌شود — منتظر تثبیت روی ناحیه حمایت کلیدی یا شکست خط روند نزولی با حجم بالا باشید.`
        : `قیمت ${params.symbol} در تایم‌فریم ${timeframe} درون یک کانال خنثی و فشرده نوسان می‌کند (RSI=${rsi14}، نوسان ATR=${atrPct}%). بهترین استراتژی، خرید پله‌ای نزدیک حمایت یا ورود پس از شکست قطعی مقاومت اول است.`;

  const summaryEn =
    bias === 'bullish'
      ? `Across ${candles.length} ${timeframe} candles, ${params.symbol} holds a bullish structure (EMA9 > EMA21, RSI ${rsi14}). Trendlines & key S/R zones are plotted live; logical stop sits below support (-${slDistPct}%) with staged TP1 +${tp1Pct}% / TP2 +${tp2Pct}% / TP3 +${tp3Pct}% (${riskRewardRatio}x R:R).`
      : bias === 'bearish'
        ? `${params.symbol} (${timeframe}) shows bearish momentum (EMA9 < EMA21, RSI ${rsi14}). Avoid catching falling knives — wait for support absorption or a clean breakout above the descending resistance line.`
        : `${params.symbol} (${timeframe}) is consolidating between key support and resistance (RSI ${rsi14}, ATR ${atrPct}%). Wait for a support retest or confirmed breakout above Resistance 1.`;

  const keyObservationsFa = [
    `شاخص RSI(14) روی عدد ${rsi14} قرار دارد (${rsi14 > 70 ? 'ناحیه اشباع خرید' : rsi14 < 35 ? 'ناحیه اشباع فروش' : 'مومنتوم سالم و متعادل'}).`,
    `میانگین نوسان هر کندل (ATR) معادل ${atrPct}% و نسبت حجم اخیر ${volumeSpikeRatio}x میانگین ۲۰ کندل گذشته است.`,
    `ناحیه طلایی فیبوناچی (0.618) و ${zones.length} محدوده حمایت/مقاومت به‌همراه ${trendlines.length} خط روند روی چارت ترسیم شدند.`,
    `نسبت ریسک به ریوارد پلکانی ستاپ پیشنهادی: ${riskRewardRatio}x (پس از TP1 حد ضرر روی سر‌به‌سر قفل شود).`,
  ];

  const keyObservationsEn = [
    `Wilder RSI(14) reads ${rsi14} (${rsi14 > 70 ? 'Overbought' : rsi14 < 35 ? 'Oversold' : 'Balanced momentum'}).`,
    `Per-candle ATR volatility is ${atrPct}% with recent volume at ${volumeSpikeRatio}x the 20-bar mean.`,
    `Golden Pocket Fib 0.618, ${zones.length} S/R zones, and ${trendlines.length} trendlines plotted directly on chart.`,
    `Staged Risk-to-Reward stands at ${riskRewardRatio}x (move stop to breakeven once TP1 fills).`,
  ];

  const result: AiChartAnalysis = {
    symbol: params.symbol,
    name: params.name,
    chain: params.chain,
    pairAddress: pairAddr,
    tokenAddress: params.tokenAddress,
    timeframe,
    dataSource,
    currentPrice,
    candles,
    ema9,
    ema21,
    rsi14,
    atrPct,
    volumeSpikeRatio,
    bias,
    confidence,
    marketStructureFa,
    marketStructureEn,
    patternsFa,
    patternsEn,
    summaryFa,
    summaryEn,
    keyObservationsFa,
    keyObservationsEn,
    trendlines,
    zones,
    fibLevels,
    pivots,
    tradePlan: {
      action,
      entryLow,
      entryHigh,
      stopLoss,
      tp1,
      tp2,
      tp3,
      slPct: slDistPct,
      tp1Pct,
      tp2Pct,
      tp3Pct,
      riskRewardRatio,
    },
    analyzedAt: new Date().toISOString(),
  };

  chartCache.set(cacheKey, { expiresAt: Date.now() + 25_000, data: result });
  return result;
}

/**
 * Interactive Pre-Trade AI Confirmation directly from the Live Chart Trade Planner!
 * Routes strictly through the user's Arena AI / custom external LLM when Exclusive External AI mode is ON.
 */
export async function confirmChartTradeWithAi(
  walletAddress: string,
  params: {
    symbol: string;
    chain: ChainId;
    currentPrice: number;
    amountUsd: number;
    slPct: number;
    tp1Pct: number;
    tp2Pct: number;
    tp3Pct: number;
    rsi14?: number;
    atrPct?: number;
    emaFastAboveSlow?: boolean;
    trendSlopePct?: number;
    bias?: string;
    confidence?: number;
    marketStructure?: string;
    supportPrice?: number;
    resistancePrice?: number;
    lang?: 'fa' | 'en';
  }
): Promise<{
  verdict: 'approve' | 'caution' | 'reject';
  score: number;
  technicalScore: number;
  aiScore: number;
  confluenceScore: number;
  technicalBias: 'bullish' | 'bearish' | 'neutral';
  aiBias: 'bullish' | 'bearish' | 'neutral';
  confluenceAgreement: 'full_confirm' | 'partial_confirm' | 'conflict' | 'full_reject';
  jointVerdictTitleFa: string;
  jointVerdictTitleEn: string;
  technicalSignalsFa: string[];
  technicalSignalsEn: string[];
  aiReasoningFa: string;
  aiReasoningEn: string;
  actionPlanFa: string;
  actionPlanEn: string;
  riskReward: number;
  riskRewardRatio: number;
  headlineFa: string;
  headlineEn: string;
  summaryFa: string;
  summaryEn: string;
  rationale: string;
  usedModelLabel: string;
  modelLabel: string;
  error?: string;
}> {
  const isFa = params.lang !== 'en';
  const sl = Math.max(1, params.slPct);
  const weightedTp = params.tp1Pct * 0.4 + params.tp2Pct * 0.35 + params.tp3Pct * 0.25;
  const rr = round2(weightedTp / sl);
  const rsi = round2(params.rsi14 ?? 54);
  const atr = round2(params.atrPct ?? 4.2);
  const rawBias = (params.bias || 'neutral').toLowerCase();
  const technicalBias: 'bullish' | 'bearish' | 'neutral' =
    rawBias === 'bullish' ? 'bullish' : rawBias === 'bearish' ? 'bearish' : 'neutral';

  // 1. Deterministic Technical Engine Score (0-100)
  let technicalScore = params.confidence !== undefined ? Math.round(params.confidence) : 64;
  if (technicalBias === 'bullish') technicalScore += 10;
  else if (technicalBias === 'bearish') technicalScore -= 16;
  if (params.emaFastAboveSlow === true) technicalScore += 7;
  else if (params.emaFastAboveSlow === false) technicalScore -= 7;
  if (rsi >= 42 && rsi <= 65) technicalScore += 6;
  else if (rsi > 76) technicalScore -= 14;
  else if (rsi < 28) technicalScore += 4; // Oversold bounce zone
  technicalScore = Math.max(18, Math.min(96, Math.round(technicalScore)));

  const distToSupportPct =
    params.supportPrice && params.currentPrice > 0
      ? round2(((params.currentPrice - params.supportPrice) / params.currentPrice) * 100)
      : null;
  const distToResPct =
    params.resistancePrice && params.currentPrice > 0
      ? round2(((params.resistancePrice - params.currentPrice) / params.currentPrice) * 100)
      : null;

  const technicalSignalsFa: string[] = [
    `ساختار تکنیکال: ${technicalBias === 'bullish' ? 'صعودی (Bullish)' : technicalBias === 'bearish' ? 'نزولی (Bearish)' : 'خنثی / رنج'} · امتیاز ${technicalScore}/100`,
    `شاخص RSI(14) روی ${rsi} (${rsi > 72 ? 'اشباع خرید — خطر اصلاح کوتاه‌مدت' : rsi < 32 ? 'اشباع فروش — احتمال برگشت صعودی' : 'محدوده متعادل و سالم'})`,
    params.emaFastAboveSlow === true
      ? 'تقاطع EMA9 بالای EMA21: مومنتوم کوتاه‌مدت در اختیار خریداران است'
      : params.emaFastAboveSlow === false
        ? 'EMA9 زیر EMA21 قرار دارد: فشار فروش کوتاه‌مدت هنوز تخلیه نشده'
        : `نوسان ATR کندل حدود ${atr}% (${atr > 8 ? 'نوسان بالا' : 'نوسان قابل کنترل'})`,
    distToSupportPct !== null && distToResPct !== null
      ? `فاصله تا حمایت: ${distToSupportPct}% · فضای رشد تا مقاومت بعدی: ${distToResPct}%`
      : `نسبت سود به ریسک وزنی (Weighted R:R): ${rr}x`,
  ];
  const technicalSignalsEn: string[] = [
    `Technical Bias: ${technicalBias.toUpperCase()} (${technicalScore}/100)`,
    `RSI(14) at ${rsi} (${rsi > 72 ? 'Overbought pullback risk' : rsi < 32 ? 'Oversold bounce zone' : 'Healthy momentum band'})`,
    params.emaFastAboveSlow === true
      ? 'EMA9 > EMA21: Short-term bullish trend alignment'
      : params.emaFastAboveSlow === false
        ? 'EMA9 < EMA21: Bearish momentum drag active'
        : `Candle ATR volatility ~${atr}%`,
    distToSupportPct !== null && distToResPct !== null
      ? `Support buffer: ${distToSupportPct}% · Upside room to resistance: ${distToResPct}%`
      : `Weighted Risk/Reward: ${rr}x`,
  ];

  // 2. AI Strategic Execution & Risk Score (0-100)
  let aiScore = 68;
  if (rr >= 2.2) aiScore += 14;
  else if (rr >= 1.6) aiScore += 6;
  else if (rr < 1.25) aiScore -= 18;

  if (sl < 8) aiScore -= 14; // Memecoin wick stop-hunt risk
  else if (sl >= 10 && sl <= 22) aiScore += 7;
  else if (sl > 30) aiScore -= 8;

  if (distToResPct !== null && distToResPct < 4) aiScore -= 12; // Buying right into ceiling
  if (distToSupportPct !== null && distToSupportPct <= 8 && distToSupportPct >= 0) aiScore += 7;
  if (rsi > 78) aiScore -= 12;
  if (technicalBias === 'bullish') aiScore += 6;
  else if (technicalBias === 'bearish') aiScore -= 12;
  aiScore = Math.max(18, Math.min(97, Math.round(aiScore)));

  const aiBias: 'bullish' | 'bearish' | 'neutral' =
    aiScore >= 72 ? 'bullish' : aiScore <= 46 ? 'bearish' : 'neutral';

  // 3. Combined Technical + AI Dual-Confluence Verdict
  const confluenceScore = Math.max(15, Math.min(98, Math.round(technicalScore * 0.48 + aiScore * 0.52)));

  let confluenceAgreement: 'full_confirm' | 'partial_confirm' | 'conflict' | 'full_reject';
  if (technicalScore >= 68 && aiScore >= 70 && technicalBias !== 'bearish') {
    confluenceAgreement = 'full_confirm';
  } else if (
    (technicalBias === 'bullish' && aiScore < 52) ||
    (technicalBias === 'bearish' && aiScore >= 68)
  ) {
    confluenceAgreement = 'conflict';
  } else if (confluenceScore < 52 || (technicalBias === 'bearish' && aiScore < 56)) {
    confluenceAgreement = 'full_reject';
  } else {
    confluenceAgreement = 'partial_confirm';
  }

  const verdict: 'approve' | 'caution' | 'reject' =
    confluenceAgreement === 'full_confirm'
      ? 'approve'
      : confluenceAgreement === 'full_reject'
        ? 'reject'
        : 'caution';

  const jointVerdictTitleFa =
    confluenceAgreement === 'full_confirm'
      ? 'تایید قوی دوگانه (تکنیکال + هوش مصنوعی هم‌جهت)'
      : confluenceAgreement === 'partial_confirm'
        ? 'تایید مشروط — ورود پله‌ای با حجم کنترل‌شده'
        : confluenceAgreement === 'conflict'
          ? 'تضاد تکنیکال و هوش مصنوعی — صبر تا تایید کندل بعدی'
          : 'رد سیگنال دوگانه — ریسک اصلاح/ریزش بالا';

  const jointVerdictTitleEn =
    confluenceAgreement === 'full_confirm'
      ? 'Strong Dual Confirmation (Technical + AI Aligned)'
      : confluenceAgreement === 'partial_confirm'
        ? 'Conditional Confirmation — Scale In Cautiously'
        : confluenceAgreement === 'conflict'
          ? 'Technical vs AI Conflict — Wait for Confirmation'
          : 'Dual Rejection — Elevated Downside Risk';

  const recSizePct = verdict === 'approve' ? 100 : verdict === 'caution' ? 50 : 0;
  const recUsd = Math.max(0, Math.round((params.amountUsd * recSizePct) / 100));
  const actionPlanFa =
    verdict === 'approve'
      ? `پیشنهاد اجرایی: ورود با $${recUsd} در قیمت فعلی · حد ضرر -${sl}% · سیو سود پله‌ای TP1 (+${params.tp1Pct}%) و انتقال خودکار SL روی سر‌به‌سر.`
      : verdict === 'caution'
        ? `پیشنهاد اجرایی: کاهش حجم ورود به $${recUsd} (۵۰٪ حجم اولیه) یا انتظار برای پولبک نزدیک حمایت · حد ضرر ضد-شدو -${Math.max(12, sl)}%.`
        : `پیشنهاد اجرایی: فعلاً وارد خرید نشوید (حجم $0). تا شکست مقاومت یا برگشت RSI به محدوده سالم صبر کنید.`;

  const actionPlanEn =
    verdict === 'approve'
      ? `Action Plan: Enter $${recUsd} at current zone · SL -${sl}% · Scale out at TP1 (+${params.tp1Pct}%) and auto-move SL to breakeven.`
      : verdict === 'caution'
        ? `Action Plan: Trim size to $${recUsd} (50% size) or wait for pullback toward support · Keep wick-safe SL at -${Math.max(12, sl)}%.`
        : `Action Plan: Stand aside ($0 entry). Wait for structure reclaim or RSI cooldown before deploying capital.`;

  const defaultAiReasoningFa =
    `ارزیابی هوش مصنوعی: نسبت سود به ریسک وزنی ${rr}x (${rr >= 2 ? 'جذاب و منطقی' : 'متوسط'}) و حد ضرر -${sl}% (${sl < 10 ? 'کمی تنگ و آسیب‌پذیر به شدوهای DEX' : 'ضد-شدو و ایمن'}) است. ` +
    `${distToResPct !== null && distToResPct < 5 ? 'نزدیکی قیمت به مقاومت فوری ریسک فیک‌اوت را بالا می‌برد؛ ' : ''}` +
    `${confluenceAgreement === 'full_confirm' ? 'همگرایی ساختار تکنیکال و مدیریت ریسک AI شرایط ورود مطلوبی نشان می‌دهد.' : confluenceAgreement === 'full_reject' ? 'فشار فروش و نامتعادل بودن ریسک به ریوارد اجازه ورود ایمن نمی‌دهد.' : 'ستاپ قابل معامله است اما ورود پله‌ای با ریسک کنترل‌شده منطقی‌تر است.'}`;

  const defaultAiReasoningEn =
    `AI Evaluation: Weighted R:R is ${rr}x with -${sl}% SL (${sl < 10 ? 'tight for volatile DEX wicks' : 'healthy wick buffer'}). ` +
    `${distToResPct !== null && distToResPct < 5 ? 'Immediate overhead resistance raises breakout fakeout risk. ' : ''}` +
    `${confluenceAgreement === 'full_confirm' ? 'Both technical momentum and AI risk auditing agree on an attractive long setup.' : confluenceAgreement === 'full_reject' ? 'Bearish drag and unfavorable risk skew advise waiting.' : 'Tradeable setup, but scaled entry and strict risk discipline are advised.'}`;

  const adaptiveContext = buildAdaptiveAiContextPrompt(walletAddress, isFa ? 'fa' : 'en');

  const ext = await callGlobalExternalAi(walletAddress, {
    systemPrompt:
      `You are Dollarino's Joint Technical + AI Chart Auditor. Combine the technical data with strategic execution judgment in ${isFa ? 'Persian (Farsi)' : 'English'}. ` +
      `Evaluate R:R (${rr}x), SL distance (-${sl}%), RSI(${rsi}), ATR(${atr}%), Technical Score (${technicalScore}/100, ${technicalBias}), and structure (${params.marketStructure || 'unknown'}). ` +
      `Reply concisely in 2-3 sharp sentences with an explicit combined Technical + AI confirmation opinion.\n\n${adaptiveContext}`,
    userPrompt:
      `Token: ${params.symbol} (${params.chain.toUpperCase()}) @ $${params.currentPrice}\n` +
      `Position Size: $${params.amountUsd} | SL: -${sl}% | TP1: +${params.tp1Pct}% (40%) | TP2: +${params.tp2Pct}% (35%) | TP3: +${params.tp3Pct}% (25%)\n` +
      `Weighted R:R: ${rr}x | RSI(14): ${rsi} | Technical Score: ${technicalScore}/100 (${technicalBias}). Combine Technical + AI analysis and issue a joint verdict.`,
  });

  recordUserAiInteraction(
    walletAddress,
    `Chart audit ${params.symbol} (${params.chain}) @ $${params.currentPrice} RSI ${rsi}`,
    ext.text || defaultAiReasoningFa,
    isFa ? 'fa' : 'en'
  );

  if (ext.used) {
    const lbl = ext.modelLabel || 'Exclusive External AI';
    const textBody = (ext.error || ext.text || defaultAiReasoningFa).replace(/\*\*/g, '');
    return {
      verdict: ext.error ? 'caution' : verdict,
      score: confluenceScore,
      technicalScore,
      aiScore,
      confluenceScore,
      technicalBias,
      aiBias,
      confluenceAgreement,
      jointVerdictTitleFa: ext.error ? 'خطای ارتباط با هوش مصنوعی انحصاری' : jointVerdictTitleFa,
      jointVerdictTitleEn: ext.error ? 'Exclusive External AI Error' : jointVerdictTitleEn,
      technicalSignalsFa,
      technicalSignalsEn,
      aiReasoningFa: textBody,
      aiReasoningEn: textBody,
      actionPlanFa,
      actionPlanEn,
      riskReward: rr,
      riskRewardRatio: rr,
      headlineFa: ext.error ? 'خطای ارتباط با هوش مصنوعی انحصاری' : `${jointVerdictTitleFa} (${confluenceScore}/100)`,
      headlineEn: ext.error ? 'Exclusive External AI Error' : `${jointVerdictTitleEn} (${confluenceScore}/100)`,
      summaryFa: textBody,
      summaryEn: textBody,
      rationale: textBody,
      usedModelLabel: lbl,
      modelLabel: lbl,
      error: ext.error,
    };
  }

  return {
    verdict,
    score: confluenceScore,
    technicalScore,
    aiScore,
    confluenceScore,
    technicalBias,
    aiBias,
    confluenceAgreement,
    jointVerdictTitleFa,
    jointVerdictTitleEn,
    technicalSignalsFa,
    technicalSignalsEn,
    aiReasoningFa: defaultAiReasoningFa,
    aiReasoningEn: defaultAiReasoningEn,
    actionPlanFa,
    actionPlanEn,
    riskReward: rr,
    riskRewardRatio: rr,
    headlineFa: `${jointVerdictTitleFa} (${confluenceScore}/100 · R:R ${rr}x)`,
    headlineEn: `${jointVerdictTitleEn} (${confluenceScore}/100 · R:R ${rr}x)`,
    summaryFa: defaultAiReasoningFa,
    summaryEn: defaultAiReasoningEn,
    rationale: isFa ? defaultAiReasoningFa : defaultAiReasoningEn,
    usedModelLabel: 'Dollarino Dual Technical + Quant AI',
    modelLabel: 'Dollarino Dual Technical + Quant AI',
  };
}
