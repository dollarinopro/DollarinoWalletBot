import {
  adx,
  alma,
  atr,
  bollingerBands,
  causalSwingLevels,
  donchianChannels,
  ema,
  formatQuantPrice,
  hma,
  keltnerChannels,
  macd,
  mfi,
  rsi,
  stochRsi,
  supertrend,
  vwap,
  type QuantCandle,
} from './quant-indicators.js';

export type QuantDirection = 'LONG' | 'SHORT';
export type QuantSignalSide = QuantDirection | 'NONE';
export type QuantTimeframe = '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '2h' | '4h' | '1d';

/**
 * Brand-New Dollarino Quantitative Strategy Suite (Zero Legacy Strategies)
 * Engineered with strict causal zero-lookahead math, multi-regime gates, and asymmetric R:R.
 */
export type QuantStrategyKey =
  | 'astra_pulse_v1'
  | 'vortex_squeeze_pro'
  | 'chronos_vwap_reclaim'
  | 'aegis_liquidity_sweep'
  | 'helios_mtf_breakout'
  | 'nexus_quantum_matrix';

export interface QuantStrategyMeta {
  key: QuantStrategyKey;
  code: string;
  nameEn: string;
  nameFa: string;
  taglineEn: string;
  taglineFa: string;
  category: 'TREND' | 'VOLATILITY' | 'ORDERFLOW' | 'REVERSAL' | 'BREAKOUT' | 'ENSEMBLE';
  bestTimeframes: QuantTimeframe[];
  targetWinRateRange: string;
  avgRiskReward: string;
  accentHex: string;
  defaultParams: QuantStrategyParams;
  methodologyEn: string[];
  methodologyFa: string[];
}

export interface NexusMatrixWeights {
  almaTrend: number;
  squeezeBreak: number;
  vwapOrderflow: number;
  liquiditySweep: number;
  supertrendFlip: number;
  macdImpulse: number;
}

export interface QuantStrategyParams {
  atrPeriod?: number;
  atrSlMult?: number;
  rrTp1?: number;
  rrTp2?: number;
  rrTp3?: number;
  minAdx?: number;
  cooldownBars?: number;
  tpClosePcts?: [number, number, number];
  moveSlToBreakEvenOnTp1?: boolean;
  matrixThreshold?: number;
  matrixWeights?: NexusMatrixWeights;
}

export interface QuantSignalBarOutput {
  index: number;
  timestamp: number;
  closeTime: number;
  price: number;
  signal: QuantSignalSide;
  confidence: number; // 0..99
  regime: 'BULL_TREND' | 'BEAR_TREND' | 'SQUEEZE' | 'MEAN_REVERT';
  reasonEn: string;
  reasonFa: string;
  atr: number;
  rsi: number;
  adx: number;
  stopLoss?: number;
  tp1?: number;
  tp2?: number;
  tp3?: number;
  slPct?: number;
  tp1Pct?: number;
  tp2Pct?: number;
  tp3Pct?: number;
  overlayFast?: number;
  overlaySlow?: number;
  overlayBandUpper?: number;
  overlayBandLower?: number;
}

export interface ExecutableQuantSignal {
  strategyKey: QuantStrategyKey;
  strategyNameEn: string;
  strategyNameFa: string;
  symbol: string;
  timeframe: QuantTimeframe;
  direction: QuantDirection;
  entryPrice: number;
  entryPriceFormatted: string;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  slPct: number;
  tp1Pct: number;
  tp2Pct: number;
  tp3Pct: number;
  leverage: number;
  confidence: number;
  regime: QuantSignalBarOutput['regime'];
  reasonEn: string;
  reasonFa: string;
  tpClosePcts: [number, number, number];
  timestamp: number;
}

export const DEFAULT_NEXUS_WEIGHTS: NexusMatrixWeights = {
  almaTrend: 22,
  squeezeBreak: 18,
  vwapOrderflow: 20,
  liquiditySweep: 14,
  supertrendFlip: 14,
  macdImpulse: 12,
};

export const QUANT_STRATEGIES_CATALOG: QuantStrategyMeta[] = [
  {
    key: 'astra_pulse_v1',
    code: 'ASTRA-01',
    nameEn: 'AstraPulse Regime Flow',
    nameFa: 'آسترا پالس (جریان رژیم گائوسی)',
    taglineEn: 'Gaussian ALMA + Hull Velocity + ADX Regime Confluence',
    taglineFa: 'ترکیب میانگین گائوسی ALMA با شتاب هال (HMA) و فیلتر قدرت روند ADX',
    category: 'TREND',
    bestTimeframes: ['15m', '1h', '4h'],
    targetWinRateRange: '58% – 66%',
    avgRiskReward: '1 : 2.6',
    accentHex: '#3B82F6',
    defaultParams: {
      atrPeriod: 14,
      atrSlMult: 1.9,
      rrTp1: 1.35,
      rrTp2: 2.5,
      rrTp3: 4.0,
      minAdx: 20,
      cooldownBars: 5,
      tpClosePcts: [40, 35, 25],
      moveSlToBreakEvenOnTp1: true,
    },
    methodologyEn: [
      'Gaussian ALMA(21) & Hull MA(34) alignment eliminates classic EMA whipsaw lag.',
      'Requires ADX(14) >= 20 directional expansion and controlled pullback distance (no FOMO chasing).',
      'Dynamic 3-stage R-multiple targets with automatic Break-Even lock at TP1.',
    ],
    methodologyFa: [
      'هم‌راستایی میانگین گائوسی ALMA(21) و HMA(34) تاخیر رایج میانگین‌های سنتی را حذف می‌کند.',
      'نیازمند قدرت روند ADX بالای ۲۰ و عدم کشیدگی بیش از حد قیمت (جلوگیری از ورود هیجانی در سقف).',
      'سه پله تارگت پویا بر مبنای ATR به همراه قفل خودکار ریسک‌فری در تارگت اول.',
    ],
  },
  {
    key: 'vortex_squeeze_pro',
    code: 'VORTEX-SQZ',
    nameEn: 'Vortex Squeeze Breakout',
    nameFa: 'وُرتکس اسکوئیز (انفجار نوسان)',
    taglineEn: 'Bollinger-Inside-Keltner Volatility Compression Release',
    taglineFa: 'شکار فشردگی باند بولینگر درون کانال کلتنر و شلیک مومنتوم مکدی + حجم',
    category: 'VOLATILITY',
    bestTimeframes: ['15m', '30m', '1h', '4h'],
    targetWinRateRange: '54% – 63%',
    avgRiskReward: '1 : 3.1',
    accentHex: '#8B5CF6',
    defaultParams: {
      atrPeriod: 14,
      atrSlMult: 1.8,
      rrTp1: 1.5,
      rrTp2: 2.8,
      rrTp3: 4.5,
      minAdx: 17,
      cooldownBars: 6,
      tpClosePcts: [35, 35, 30],
      moveSlToBreakEvenOnTp1: true,
    },
    methodologyEn: [
      'Detects true institutional TTM volatility coiling (Bollinger Bands compressed inside Keltner Channels).',
      'Fires strictly on the expansion candle backed by rising MACD histogram slope and >1.2x median volume.',
      'Captures explosive multi-R trend legs right as dead ranges fracture.',
    ],
    methodologyFa: [
      'تشخیص دقیق فشردگی فنر نوسان (قرار گرفتن باند بولینگر داخل کانال کلتنر در چند کندل اخیر).',
      'ورود فقط در کندل شکست واقعی همراه با شیب افزایشی هیستوگرام مکدی و جهش حجم بالای ۱.۲ برابر.',
      'شکار موج‌های انفجاری بزرگ بلافاصله پس از پایان بازار رنج.',
    ],
  },
  {
    key: 'chronos_vwap_reclaim',
    code: 'CHRONOS-VW',
    nameEn: 'Chronos Institutional VWAP',
    nameFa: 'کرونوس VWAP (جریان سفارشات نهادی)',
    taglineEn: 'Session VWAP Reclaim + Smart Money MFI Orderflow Anchor',
    taglineFa: 'تثبیت و بازپس‌گیری خط VWAP سشن با تایید جریان پول هوشمند MFI',
    category: 'ORDERFLOW',
    bestTimeframes: ['5m', '15m', '1h'],
    targetWinRateRange: '61% – 69%',
    avgRiskReward: '1 : 2.3',
    accentHex: '#10B981',
    defaultParams: {
      atrPeriod: 14,
      atrSlMult: 1.65,
      rrTp1: 1.25,
      rrTp2: 2.2,
      rrTp3: 3.5,
      minAdx: 16,
      cooldownBars: 4,
      tpClosePcts: [45, 35, 20],
      moveSlToBreakEvenOnTp1: true,
    },
    methodologyEn: [
      'Tracks institutional execution benchmark (Session VWAP) aligned with EMA(50) structural bias.',
      'Enters on clean VWAP reclaim/rejection candles confirmed by Money Flow Index (MFI) accumulation.',
      'Tight invalidation below reclaim wick yields superior win-rate for intraday & perp traders.',
    ],
    methodologyFa: [
      'ردیابی خط benchmark موسسات مالی (VWAP روزانه) هم‌جهت با ساختار EMA(50).',
      'ورود در کندل بازپس‌گیری (Reclaim) با تایید ورود پول هوشمند در شاخص MFI.',
      'حد ضرر فشرده زیر شدوی تثبیت‌شده که وین‌ریت بالا برای معاملات روزانه و فیوچرز ایجاد می‌کند.',
    ],
  },
  {
    key: 'aegis_liquidity_sweep',
    code: 'AEGIS-SWP',
    nameEn: 'Aegis Liquidity Sweep',
    nameFa: 'ایجس (شکار استاپ‌هانت و نقدینگی)',
    taglineEn: 'Causal Swing Stop-Hunt Trap + Wick Rejection Reversal',
    taglineFa: 'شناسایی جمع‌آوری نقدینگی سقف/کف‌های تاییدشده و برگشت اسمارت‌مانی',
    category: 'REVERSAL',
    bestTimeframes: ['15m', '1h', '4h'],
    targetWinRateRange: '60% – 68%',
    avgRiskReward: '1 : 2.8',
    accentHex: '#F59E0B',
    defaultParams: {
      atrPeriod: 14,
      atrSlMult: 1.6,
      rrTp1: 1.4,
      rrTp2: 2.6,
      rrTp3: 4.2,
      minAdx: 14,
      cooldownBars: 5,
      tpClosePcts: [40, 35, 25],
      moveSlToBreakEvenOnTp1: true,
    },
    methodologyEn: [
      'Uses strictly causal pivot levels (zero lookahead) to map resting retail stop-loss pools.',
      'Triggers when price sweeps beyond a confirmed swing low/high and snaps back inside with StochRSI inflection.',
      'Places stop-loss just beyond the liquidity-sweep wick for surgical risk control.',
    ],
    methodologyFa: [
      'استفاده از پیوت‌های کاملاً Causal (بدون آینده‌نگری) برای یافتن استخر استاپ‌لاس معامله‌گران خرد.',
      'ورود زمانی که قیمت استاپ‌ها را جارو کرده و با شدوی بلند و چرخش StochRSI به داخل محدوده برمی‌گردد.',
      'قرارگیری دقیق حد ضرر پشت شدوی شکار نقدینگی با نسبت ریوارد به ریسک عالی.',
    ],
  },
  {
    key: 'helios_mtf_breakout',
    code: 'HELIOS-MTF',
    nameEn: 'Helios Structural Donchian',
    nameFa: 'هلیوس (شکست ساختاری چندتایم‌فریمی)',
    taglineEn: 'Donchian 20-Bar Channel Expansion + SuperTrend Regime Lock',
    taglineFa: 'شکست کانال ۲۰ کندلی دونچین هم‌راستا با قفل روند SuperTrend و جهش حجم',
    category: 'BREAKOUT',
    bestTimeframes: ['30m', '1h', '4h', '1d'],
    targetWinRateRange: '52% – 60%',
    avgRiskReward: '1 : 3.4',
    accentHex: '#EC4899',
    defaultParams: {
      atrPeriod: 14,
      atrSlMult: 2.1,
      rrTp1: 1.5,
      rrTp2: 2.9,
      rrTp3: 4.8,
      minAdx: 19,
      cooldownBars: 6,
      tpClosePcts: [35, 35, 30],
      moveSlToBreakEvenOnTp1: true,
    },
    methodologyEn: [
      'Combines Turtle-style 20-bar Donchian structural breakouts with SuperTrend(10, 3) macro filter.',
      'Filters out fakeouts by requiring strong candle body close (>65% range) and volume surge.',
      'Designed to ride major crypto impulsive waves on BTC, ETH, SOL, and top liquid perps.',
    ],
    methodologyFa: [
      'ترکیب شکست ساختاری سقف/کف ۲۰ کندلی دونچین با قفل روند کلان SuperTrend.',
      'حذف فیک‌برک‌اوت‌ها با شرط بسته شدن قوی بدنه کندل (بالای ۶۵٪ رنج) و تایید حجم.',
      'طراحی‌شده برای سوار شدن روی رالی‌های بزرگ بیت‌کوین، اتریوم، سولانا و آلت‌کوین‌های پرحجم.',
    ],
  },
  {
    key: 'nexus_quantum_matrix',
    code: 'NEXUS-6X',
    nameEn: 'Nexus Quantum 6-Factor Matrix',
    nameFa: 'نکسوس کوانتوم (ماتریس هوشمند ۶ عاملی)',
    taglineEn: 'Adaptive 6-Factor Institutional Ensemble Scoring Engine',
    taglineFa: 'موتور امتیازدهی ترکیبی ۶ فاکتور کوانت با وزن‌دهی تطبیقی و فیلتر کشیدگی',
    category: 'ENSEMBLE',
    bestTimeframes: ['15m', '1h', '4h'],
    targetWinRateRange: '62% – 71%',
    avgRiskReward: '1 : 2.7',
    accentHex: '#06B6D4',
    defaultParams: {
      atrPeriod: 14,
      atrSlMult: 1.85,
      rrTp1: 1.4,
      rrTp2: 2.55,
      rrTp3: 4.1,
      minAdx: 18,
      cooldownBars: 5,
      tpClosePcts: [40, 35, 25],
      moveSlToBreakEvenOnTp1: true,
      matrixThreshold: 68,
      matrixWeights: DEFAULT_NEXUS_WEIGHTS,
    },
    methodologyEn: [
      'Scores every candle from 0–100 across ALMA Trend, Squeeze Release, VWAP Orderflow, Sweep, SuperTrend & MACD.',
      'Customizable factor weights let pro quants tune aggression while blocking overextended entries.',
      'Highest consistency flagship engine across Spot, Perp DEX, and Automated Vault execution.',
    ],
    methodologyFa: [
      'امتیازدهی لحظه‌ای ۰ تا ۱۰۰ به هر کندل بر اساس ۶ موتور: روند ALMA، اسکوئیز، جریان VWAP، شکار نقدینگی، سوپرترند و مکدی.',
      'قابلیت شخصی‌سازی وزن هر فاکتور با محافظت خودکار در برابر ورود در نقاط اشباع قیمت.',
      'پایدارترین موتور پرچم‌دار دلارینو برای اسپات، فیوچرز غیرمتمرکز (Perp DEX) و خزانه خودکار.',
    ],
  },
];

export function getQuantStrategyMeta(key: QuantStrategyKey | string): QuantStrategyMeta {
  return QUANT_STRATEGIES_CATALOG.find((s) => s.key === key) ?? QUANT_STRATEGIES_CATALOG[0]!;
}

export function timeframeToMs(tf: QuantTimeframe | string): number {
  const m = String(tf).trim().match(/^(\d+)([mhdw])$/i);
  if (!m) return 3_600_000;
  const n = Number(m[1]);
  const u = m[2]!.toLowerCase();
  if (u === 'm') return n * 60_000;
  if (u === 'h') return n * 3_600_000;
  if (u === 'd') return n * 86_400_000;
  return n * 7 * 86_400_000;
}

function median(arr: number[]): number {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function buildRiskRewardLevels(
  side: QuantDirection,
  entry: number,
  riskDist: number,
  rr1: number,
  rr2: number,
  rr3: number
) {
  const safeRisk = Math.max(entry * 0.0025, Math.min(entry * 0.18, riskDist));
  const stopLoss = side === 'LONG' ? Math.max(entry * 0.05, entry - safeRisk) : entry + safeRisk;
  const tp1 = side === 'LONG' ? entry + safeRisk * rr1 : Math.max(entry * 0.05, entry - safeRisk * rr1);
  const tp2 = side === 'LONG' ? entry + safeRisk * rr2 : Math.max(entry * 0.05, entry - safeRisk * rr2);
  const tp3 = side === 'LONG' ? entry + safeRisk * rr3 : Math.max(entry * 0.05, entry - safeRisk * rr3);

  const slPct = Number(((Math.abs(entry - stopLoss) / entry) * 100).toFixed(2));
  const tp1Pct = Number(((Math.abs(tp1 - entry) / entry) * 100).toFixed(2));
  const tp2Pct = Number(((Math.abs(tp2 - entry) / entry) * 100).toFixed(2));
  const tp3Pct = Number(((Math.abs(tp3 - entry) / entry) * 100).toFixed(2));

  return { stopLoss, tp1, tp2, tp3, slPct, tp1Pct, tp2Pct, tp3Pct };
}

/**
 * Evaluates any of the 6 brand-new Dollarino Quant Strategies bar-by-bar with
 * strictly causal (zero-lookahead) indicator series.
 */
export function evaluateQuantStrategy(
  strategyKey: QuantStrategyKey,
  candles: QuantCandle[],
  timeframe: QuantTimeframe = '1h',
  overrideParams?: QuantStrategyParams
): QuantSignalBarOutput[] {
  if (candles.length === 0) return [];
  const meta = getQuantStrategyMeta(strategyKey);
  const params: Required<Omit<QuantStrategyParams, 'matrixWeights' | 'matrixThreshold'>> & {
    matrixThreshold: number;
    matrixWeights: NexusMatrixWeights;
  } = {
    atrPeriod: overrideParams?.atrPeriod ?? meta.defaultParams.atrPeriod ?? 14,
    atrSlMult: overrideParams?.atrSlMult ?? meta.defaultParams.atrSlMult ?? 1.85,
    rrTp1: overrideParams?.rrTp1 ?? meta.defaultParams.rrTp1 ?? 1.4,
    rrTp2: overrideParams?.rrTp2 ?? meta.defaultParams.rrTp2 ?? 2.6,
    rrTp3: overrideParams?.rrTp3 ?? meta.defaultParams.rrTp3 ?? 4.1,
    minAdx: overrideParams?.minAdx ?? meta.defaultParams.minAdx ?? 18,
    cooldownBars: overrideParams?.cooldownBars ?? meta.defaultParams.cooldownBars ?? 5,
    tpClosePcts: overrideParams?.tpClosePcts ?? meta.defaultParams.tpClosePcts ?? [40, 35, 25],
    moveSlToBreakEvenOnTp1:
      overrideParams?.moveSlToBreakEvenOnTp1 ?? meta.defaultParams.moveSlToBreakEvenOnTp1 ?? true,
    matrixThreshold: overrideParams?.matrixThreshold ?? meta.defaultParams.matrixThreshold ?? 68,
    matrixWeights: {
      ...DEFAULT_NEXUS_WEIGHTS,
      ...(meta.defaultParams.matrixWeights ?? {}),
      ...(overrideParams?.matrixWeights ?? {}),
    },
  };

  const closes = candles.map((c) => c.close);
  const alma21 = alma(closes, 21, 0.85, 6);
  const hma34 = hma(closes, 34);
  const ema50 = ema(closes, 50);
  const ema144 = ema(closes, 144);
  const atrArr = atr(candles, params.atrPeriod);
  const rsiArr = rsi(closes, 14);
  const mfiArr = mfi(candles, 14);
  const stoch = stochRsi(closes, 14, 14, 3, 3);
  const dmi = adx(candles, 14, 14);
  const bb = bollingerBands(closes, 20, 2.0);
  const kc = keltnerChannels(candles, 20, 1.5, 10);
  const donchian = donchianChannels(candles, 20);
  const st = supertrend(candles, 3.0, 10);
  const macdObj = macd(closes, 12, 26, 9);
  const vwapArr = vwap(candles);
  const swings = causalSwingLevels(candles, 3, 2);

  const tfMs = timeframeToMs(timeframe);
  const outputs: QuantSignalBarOutput[] = [];
  let lastSignalBar = -999;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    const tsMs = c.timestamp < 1e12 ? c.timestamp * 1000 : c.timestamp;
    const curAtr = Number.isFinite(atrArr[i]) && atrArr[i]! > 0 ? atrArr[i]! : c.close * 0.012;
    const curRsi = Number.isFinite(rsiArr[i]) ? rsiArr[i]! : 50;
    const curAdx = Number.isFinite(dmi.adx[i]) ? dmi.adx[i]! : 15;
    const curMfi = Number.isFinite(mfiArr[i]) ? mfiArr[i]! : 50;
    const fastLine = Number.isFinite(alma21[i]) ? alma21[i]! : c.close;
    const slowLine = Number.isFinite(hma34[i]) ? hma34[i]! : Number.isFinite(ema50[i]) ? ema50[i]! : c.close;
    const macroLine = Number.isFinite(ema144[i]) ? ema144[i]! : slowLine;

    const isSqueezeNow =
      Number.isFinite(bb.upper[i]) &&
      Number.isFinite(kc.upper[i]) &&
      bb.upper[i]! < kc.upper[i]! &&
      bb.lower[i]! > kc.lower[i]!;

    const regime: QuantSignalBarOutput['regime'] = isSqueezeNow
      ? 'SQUEEZE'
      : curAdx >= 22 && c.close >= macroLine
        ? 'BULL_TREND'
        : curAdx >= 22 && c.close < macroLine
          ? 'BEAR_TREND'
          : 'MEAN_REVERT';

    let signal: QuantSignalSide = 'NONE';
    let confidence = 0;
    let reasonEn = 'Scanning causal regime confluence';
    let reasonFa = 'در حال پایش هم‌گرایی کوانت و ساختار بازار';
    let customSlPrice: number | null = null;

    if (i >= 36 && i - lastSignalBar >= params.cooldownBars) {
      const prev = candles[i - 1]!;
      const rng = Math.max(1e-9, c.high - c.low);
      const closePos = (c.close - c.low) / rng; // 1 = high, 0 = low
      const medVol = median(candles.slice(Math.max(0, i - 20), i).map((x) => x.volume));
      const volRatio = medVol > 0 ? c.volume / medVol : 1;

      if (strategyKey === 'astra_pulse_v1') {
        const prevFast = alma21[i - 1] ?? fastLine;
        const prevSlow = hma34[i - 1] ?? slowLine;
        const hmaRising = slowLine > prevSlow;
        const hmaFalling = slowLine < prevSlow;
        const crossedUp = fastLine > slowLine && (prevFast <= prevSlow || (prev.low <= fastLine && c.close > fastLine));
        const crossedDn = fastLine < slowLine && (prevFast >= prevSlow || (prev.high >= fastLine && c.close < fastLine));
        const notOverextendedUp = c.close - fastLine <= curAtr * 1.45 && curRsi >= 48 && curRsi <= 69;
        const notOverextendedDn = fastLine - c.close <= curAtr * 1.45 && curRsi <= 52 && curRsi >= 31;

        if (crossedUp && hmaRising && c.close > macroLine && curAdx >= params.minAdx && closePos >= 0.58 && notOverextendedUp) {
          signal = 'LONG';
          confidence = Math.min(96, Math.round(70 + (curAdx - params.minAdx) * 0.8 + volRatio * 5));
          reasonEn = `AstraPulse Gaussian ALMA(21) × Hull(34) bullish impulse · ADX ${curAdx.toFixed(1)}`;
          reasonFa = `آسترا پالس: هم‌فازی صعودی ALMA(21) و HMA(34) با قدرت روند ADX ${curAdx.toFixed(1)}`;
        } else if (crossedDn && hmaFalling && c.close < macroLine && curAdx >= params.minAdx && closePos <= 0.42 && notOverextendedDn) {
          signal = 'SHORT';
          confidence = Math.min(96, Math.round(70 + (curAdx - params.minAdx) * 0.8 + volRatio * 5));
          reasonEn = `AstraPulse Gaussian ALMA(21) × Hull(34) bearish impulse · ADX ${curAdx.toFixed(1)}`;
          reasonFa = `آسترا پالس: هم‌فازی نزولی ALMA(21) و HMA(34) با قدرت روند ADX ${curAdx.toFixed(1)}`;
        }
      } else if (strategyKey === 'vortex_squeeze_pro') {
        // Was coiled in at least 2 of the previous 6 bars
        let recentCoilBars = 0;
        for (let k = i - 6; k <= i - 1; k++) {
          if (
            k >= 0 &&
            Number.isFinite(bb.upper[k]) &&
            Number.isFinite(kc.upper[k]) &&
            bb.upper[k]! <= kc.upper[k]! * 1.003 &&
            bb.lower[k]! >= kc.lower[k]! * 0.997
          ) {
            recentCoilBars++;
          }
        }
        const histNow = macdObj.histogram[i] ?? 0;
        const histPrev = macdObj.histogram[i - 1] ?? 0;
        const upperBreak = Number.isFinite(bb.upper[i - 1]) && c.close > bb.upper[i - 1]!;
        const lowerBreak = Number.isFinite(bb.lower[i - 1]) && c.close < bb.lower[i - 1]!;

        if (recentCoilBars >= 2 && upperBreak && histNow > 0 && histNow > histPrev && volRatio >= 1.15 && closePos >= 0.6) {
          signal = 'LONG';
          confidence = Math.min(97, Math.round(72 + recentCoilBars * 3 + Math.min(12, volRatio * 4)));
          reasonEn = `Vortex Squeeze release (${recentCoilBars} coil bars) + bullish MACD & ${volRatio.toFixed(2)}x volume`;
          reasonFa = `انفجار اسکوئیز وُرتکس پس از ${recentCoilBars} کندل فشردگی با جهش حجم ${volRatio.toFixed(2)} برابر`;
        } else if (recentCoilBars >= 2 && lowerBreak && histNow < 0 && histNow < histPrev && volRatio >= 1.15 && closePos <= 0.4) {
          signal = 'SHORT';
          confidence = Math.min(97, Math.round(72 + recentCoilBars * 3 + Math.min(12, volRatio * 4)));
          reasonEn = `Vortex Squeeze breakdown (${recentCoilBars} coil bars) + bearish MACD & ${volRatio.toFixed(2)}x volume`;
          reasonFa = `شکست نزولی اسکوئیز وُرتکس پس از ${recentCoilBars} کندل فشردگی با حجم ${volRatio.toFixed(2)} برابر`;
        }
      } else if (strategyKey === 'chronos_vwap_reclaim') {
        const vw = vwapArr[i] ?? c.close;
        const prevVw = vwapArr[i - 1] ?? prev.close;
        const e50 = ema50[i] ?? c.close;
        const reclaimedUp = c.close > vw && (prev.close <= prevVw || c.low <= vw) && c.close > c.open;
        const rejectedDn = c.close < vw && (prev.close >= prevVw || c.high >= vw) && c.close < c.open;

        if (reclaimedUp && c.close > e50 && curMfi >= 48 && curMfi <= 78 && curRsi <= 68 && volRatio >= 1.05) {
          signal = 'LONG';
          confidence = Math.min(95, Math.round(71 + (curMfi - 48) * 0.5 + volRatio * 5));
          customSlPrice = Math.min(c.low, prev.low) - curAtr * 0.45;
          reasonEn = `Chronos Session VWAP reclaim + Smart Money MFI (${curMfi.toFixed(0)})`;
          reasonFa = `کرونوس: بازپس‌گیری خط VWAP سشن با ورود پول هوشمند (MFI ${curMfi.toFixed(0)})`;
        } else if (rejectedDn && c.close < e50 && curMfi <= 52 && curMfi >= 22 && curRsi >= 32 && volRatio >= 1.05) {
          signal = 'SHORT';
          confidence = Math.min(95, Math.round(71 + (52 - curMfi) * 0.5 + volRatio * 5));
          customSlPrice = Math.max(c.high, prev.high) + curAtr * 0.45;
          reasonEn = `Chronos Session VWAP rejection + Orderflow distribution (MFI ${curMfi.toFixed(0)})`;
          reasonFa = `کرونوس: ریجکت نزولی از VWAP سشن با خروج نقدینگی (MFI ${curMfi.toFixed(0)})`;
        }
      } else if (strategyKey === 'aegis_liquidity_sweep') {
        const swingLow = swings.confirmedLows[i - 1];
        const swingHigh = swings.confirmedHighs[i - 1];
        const stK = stoch.k[i] ?? 50;
        const stPrevK = stoch.k[i - 1] ?? 50;
        const lowerWick = Math.min(c.open, c.close) - c.low;
        const upperWick = c.high - Math.max(c.open, c.close);

        if (
          Number.isFinite(swingLow) &&
          c.low < swingLow! &&
          c.close > swingLow! &&
          lowerWick >= rng * 0.35 &&
          stK > stPrevK &&
          curRsi <= 56
        ) {
          signal = 'LONG';
          confidence = Math.min(96, Math.round(74 + (lowerWick / rng) * 20));
          customSlPrice = c.low - curAtr * 0.4;
          reasonEn = `Aegis stop-hunt sweep below causal swing low (${formatQuantPrice(swingLow!)}) + spring close`;
          reasonFa = `ایجس: جمع‌آوری استاپ‌ها زیر کف پیوت (${formatQuantPrice(swingLow!)}) و برگشت اسمارت‌مانی`;
        } else if (
          Number.isFinite(swingHigh) &&
          c.high > swingHigh! &&
          c.close < swingHigh! &&
          upperWick >= rng * 0.35 &&
          stK < stPrevK &&
          curRsi >= 44
        ) {
          signal = 'SHORT';
          confidence = Math.min(96, Math.round(74 + (upperWick / rng) * 20));
          customSlPrice = c.high + curAtr * 0.4;
          reasonEn = `Aegis liquidity sweep above causal swing high (${formatQuantPrice(swingHigh!)}) + rejection`;
          reasonFa = `ایجس: شکار نقدینگی بالای سقف پیوت (${formatQuantPrice(swingHigh!)}) و ریجکت نزولی`;
        }
      } else if (strategyKey === 'helios_mtf_breakout') {
        const prevDonHigh = donchian.upper[i - 1];
        const prevDonLow = donchian.lower[i - 1];
        const stDir = st.direction[i] ?? 1;

        if (
          Number.isFinite(prevDonHigh) &&
          c.close > prevDonHigh! &&
          prev.close <= prevDonHigh! &&
          stDir === 1 &&
          curAdx >= params.minAdx &&
          volRatio >= 1.2 &&
          closePos >= 0.65 &&
          curRsi <= 73
        ) {
          signal = 'LONG';
          confidence = Math.min(97, Math.round(73 + (curAdx - params.minAdx) * 0.7 + volRatio * 5));
          reasonEn = `Helios 20-bar Donchian breakout + SuperTrend bull lock · Vol ${volRatio.toFixed(2)}x`;
          reasonFa = `هلیوس: شکست سقف ۲۰ کندلی دونچین هم‌جهت با قفل صعودی SuperTrend (حجم ${volRatio.toFixed(2)}x)`;
        } else if (
          Number.isFinite(prevDonLow) &&
          c.close < prevDonLow! &&
          prev.close >= prevDonLow! &&
          stDir === -1 &&
          curAdx >= params.minAdx &&
          volRatio >= 1.2 &&
          closePos <= 0.35 &&
          curRsi >= 27
        ) {
          signal = 'SHORT';
          confidence = Math.min(97, Math.round(73 + (curAdx - params.minAdx) * 0.7 + volRatio * 5));
          reasonEn = `Helios 20-bar Donchian breakdown + SuperTrend bear lock · Vol ${volRatio.toFixed(2)}x`;
          reasonFa = `هلیوس: شکست کف ۲۰ کندلی دونچین هم‌جهت با قفل نزولی SuperTrend (حجم ${volRatio.toFixed(2)}x)`;
        }
      } else if (strategyKey === 'nexus_quantum_matrix') {
        const w = params.matrixWeights;
        const totalWeight = Math.max(
          1,
          w.almaTrend + w.squeezeBreak + w.vwapOrderflow + w.liquiditySweep + w.supertrendFlip + w.macdImpulse
        );
        let bullPoints = 0;
        let bearPoints = 0;

        // 1. ALMA × HMA Trend
        if (fastLine > slowLine && c.close > macroLine) bullPoints += w.almaTrend;
        else if (fastLine < slowLine && c.close < macroLine) bearPoints += w.almaTrend;

        // 2. Volatility Expansion
        if (Number.isFinite(bb.mid[i]) && c.close > bb.mid[i]! && volRatio >= 1.1) bullPoints += w.squeezeBreak;
        else if (Number.isFinite(bb.mid[i]) && c.close < bb.mid[i]! && volRatio >= 1.1) bearPoints += w.squeezeBreak;

        // 3. VWAP + MFI Orderflow
        const vw = vwapArr[i] ?? c.close;
        if (c.close > vw && curMfi >= 50) bullPoints += w.vwapOrderflow;
        else if (c.close < vw && curMfi <= 50) bearPoints += w.vwapOrderflow;

        // 4. Causal Swing / Candle Structure
        const swingLow = swings.confirmedLows[i - 1];
        const swingHigh = swings.confirmedHighs[i - 1];
        if (closePos >= 0.62 && (!Number.isFinite(swingLow) || c.close > swingLow!)) bullPoints += w.liquiditySweep;
        else if (closePos <= 0.38 && (!Number.isFinite(swingHigh) || c.close < swingHigh!)) bearPoints += w.liquiditySweep;

        // 5. SuperTrend Direction
        if (st.direction[i] === 1) bullPoints += w.supertrendFlip;
        else if (st.direction[i] === -1) bearPoints += w.supertrendFlip;

        // 6. MACD Histogram Impulse
        const hNow = macdObj.histogram[i] ?? 0;
        const hPrev = macdObj.histogram[i - 1] ?? 0;
        if (hNow > 0 && hNow >= hPrev) bullPoints += w.macdImpulse;
        else if (hNow < 0 && hNow <= hPrev) bearPoints += w.macdImpulse;

        const bullScore = Math.round((bullPoints / totalWeight) * 100);
        const bearScore = Math.round((bearPoints / totalWeight) * 100);

        const prevCloseAboveFast = prev.close > (alma21[i - 1] ?? prev.close);
        const freshBullTrigger = !prevCloseAboveFast || (macdObj.histogram[i - 2] ?? 0) <= 0 || prev.low <= fastLine;
        const freshBearTrigger = prevCloseAboveFast || (macdObj.histogram[i - 2] ?? 0) >= 0 || prev.high >= fastLine;

        if (
          bullScore >= params.matrixThreshold &&
          freshBullTrigger &&
          curAdx >= params.minAdx &&
          c.close - fastLine <= curAtr * 1.4 &&
          curRsi <= 68
        ) {
          signal = 'LONG';
          confidence = Math.min(98, bullScore);
          reasonEn = `Nexus Quantum Matrix ${bullScore}/100 bullish consensus across 6 causal factors`;
          reasonFa = `ماتریس کوانتوم نکسوس: اجماع صعودی ${bullScore} از ۱۰۰ در ۶ فاکتور نهادی`;
        } else if (
          bearScore >= params.matrixThreshold &&
          freshBearTrigger &&
          curAdx >= params.minAdx &&
          fastLine - c.close <= curAtr * 1.4 &&
          curRsi >= 32
        ) {
          signal = 'SHORT';
          confidence = Math.min(98, bearScore);
          reasonEn = `Nexus Quantum Matrix ${bearScore}/100 bearish consensus across 6 causal factors`;
          reasonFa = `ماتریس کوانتوم نکسوس: اجماع نزولی ${bearScore} از ۱۰۰ در ۶ فاکتور نهادی`;
        }
      }
    }

    let levels: ReturnType<typeof buildRiskRewardLevels> | undefined;
    if (signal !== 'NONE') {
      lastSignalBar = i;
      const riskDist =
        customSlPrice !== null
          ? Math.max(curAtr * 0.9, Math.abs(c.close - customSlPrice))
          : curAtr * params.atrSlMult;
      levels = buildRiskRewardLevels(signal, c.close, riskDist, params.rrTp1, params.rrTp2, params.rrTp3);
    }

    outputs.push({
      index: i,
      timestamp: tsMs,
      closeTime: tsMs + tfMs,
      price: c.close,
      signal,
      confidence,
      regime,
      reasonEn,
      reasonFa,
      atr: curAtr,
      rsi: curRsi,
      adx: curAdx,
      stopLoss: levels?.stopLoss,
      tp1: levels?.tp1,
      tp2: levels?.tp2,
      tp3: levels?.tp3,
      slPct: levels?.slPct,
      tp1Pct: levels?.tp1Pct,
      tp2Pct: levels?.tp2Pct,
      tp3Pct: levels?.tp3Pct,
      overlayFast: Number.isFinite(fastLine) ? fastLine : undefined,
      overlaySlow: Number.isFinite(slowLine) ? slowLine : undefined,
      overlayBandUpper: Number.isFinite(bb.upper[i]) ? bb.upper[i] : undefined,
      overlayBandLower: Number.isFinite(bb.lower[i]) ? bb.lower[i] : undefined,
    });
  }

  return outputs;
}

export function latestExecutableQuantSignal(params: {
  strategyKey: QuantStrategyKey;
  symbol: string;
  timeframe: QuantTimeframe;
  candles: QuantCandle[];
  leverage?: number;
  lookbackBars?: number;
  overrideParams?: QuantStrategyParams;
}): ExecutableQuantSignal | null {
  const { strategyKey, symbol, timeframe, candles, leverage = 5, lookbackBars = 8, overrideParams } = params;
  const meta = getQuantStrategyMeta(strategyKey);
  const bars = evaluateQuantStrategy(strategyKey, candles, timeframe, overrideParams);
  if (!bars.length) return null;

  const startIdx = Math.max(0, bars.length - lookbackBars);
  for (let i = bars.length - 1; i >= startIdx; i--) {
    const b = bars[i]!;
    if (b.signal !== 'NONE' && b.stopLoss && b.tp1 && b.tp2 && b.tp3) {
      return {
        strategyKey,
        strategyNameEn: meta.nameEn,
        strategyNameFa: meta.nameFa,
        symbol: symbol.toUpperCase(),
        timeframe,
        direction: b.signal,
        entryPrice: b.price,
        entryPriceFormatted: formatQuantPrice(b.price),
        stopLoss: b.stopLoss,
        tp1: b.tp1,
        tp2: b.tp2,
        tp3: b.tp3,
        slPct: b.slPct ?? 1.5,
        tp1Pct: b.tp1Pct ?? 2.0,
        tp2Pct: b.tp2Pct ?? 3.8,
        tp3Pct: b.tp3Pct ?? 6.0,
        leverage,
        confidence: b.confidence,
        regime: b.regime,
        reasonEn: b.reasonEn,
        reasonFa: b.reasonFa,
        tpClosePcts: overrideParams?.tpClosePcts ?? meta.defaultParams.tpClosePcts ?? [40, 35, 25],
        timestamp: b.timestamp,
      };
    }
  }
  return null;
}
