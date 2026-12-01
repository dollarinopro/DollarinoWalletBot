import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  Brain,
  CandlestickChart,
  CheckCircle2,
  ExternalLink,
  Layers,
  LineChart,
  Loader2,
  Maximize2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AiChartAnalysis, ChainId, ChartTimeframe } from '@dollarino/core';
import { t, type Lang } from '../i18n';
import { api } from '../lib/api';
import { fmtSignedPct, fmtTokenPrice, fmtUsd } from '../lib/format';
import { ChainBadge, CoinIcon } from './CoinIcon';
import { IosSwitch } from './IosSwitch';

export interface LiveChartToken {
  chain: ChainId;
  pairAddress?: string;
  tokenAddress: string;
  symbol: string;
  name?: string;
  priceUsd: number;
  change5mPct?: number;
  change1hPct?: number;
  change24hPct?: number;
  liquidityUsd?: number;
  volume24hUsd?: number;
  fdvUsd?: number;
  url?: string;
}

interface LiveChartModalProps {
  token: LiveChartToken | null;
  theme: 'cosmic' | 'paper';
  lang: Lang;
  vaultFreeUsd?: number;
  onClose: () => void;
  onQuickScalp?: () => void;
  onExecuteChartBuy?: (payload: Record<string, unknown>) => Promise<void>;
}

const TIMEFRAMES: ChartTimeframe[] = ['5m', '15m', '1h', '4h'];

export const LiveChartModal: React.FC<LiveChartModalProps> = ({
  token,
  theme,
  lang,
  vaultFreeUsd = 100,
  onClose,
  onQuickScalp,
  onExecuteChartBuy,
}) => {
  const isFa = lang === 'fa';
  const [chartTab, setChartTab] = useState<'ai_canvas' | 'dexscreener'>('ai_canvas');
  const [timeframe, setTimeframe] = useState<ChartTimeframe>('15m');
  const [analysis, setAnalysis] = useState<AiChartAnalysis | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [drawKey, setDrawKey] = useState(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Interactive Zoom & Pan window over analysis.candles [viewStart, viewEnd)
  const [viewRange, setViewRange] = useState<{ start: number; end: number } | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; initStart: number; initEnd: number }>({
    active: false,
    startX: 0,
    initStart: 0,
    initEnd: 0,
  });
  const [isDragging, setIsDragging] = useState(false);

  // In-Chart Direct Position Setup + AI Pre-Trade Confirmation state
  const [buyAmountUsd, setBuyAmountUsd] = useState(10);
  const [setupSlPct, setSetupSlPct] = useState(12);
  const [setupTp1Pct, setSetupTp1Pct] = useState(20);
  const [setupTp2Pct, setSetupTp2Pct] = useState(45);
  const [setupTp3Pct, setSetupTp3Pct] = useState(90);
  const [aiConfirmBusy, setAiConfirmBusy] = useState(false);
  const [aiConfirmRes, setAiConfirmRes] = useState<{
    verdict: 'approve' | 'caution' | 'reject';
    score: number;
    technicalScore?: number;
    aiScore?: number;
    confluenceScore?: number;
    technicalBias?: 'bullish' | 'bearish' | 'neutral';
    aiBias?: 'bullish' | 'bearish' | 'neutral';
    confluenceAgreement?: 'full_confirm' | 'partial_confirm' | 'conflict' | 'full_reject';
    jointVerdictTitleFa?: string;
    jointVerdictTitleEn?: string;
    technicalSignalsFa?: string[];
    technicalSignalsEn?: string[];
    aiReasoningFa?: string;
    aiReasoningEn?: string;
    actionPlanFa?: string;
    actionPlanEn?: string;
    summaryFa: string;
    summaryEn: string;
    riskRewardRatio: number;
    modelLabel: string;
    error?: string;
  } | null>(null);
  const [chartBuyBusy, setChartBuyBusy] = useState(false);

  // Interactive AI Drawing Layer Switches (Apple iOS Switches!)
  const [showTrendlines, setShowTrendlines] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [showEma, setShowEma] = useState(true);
  const [showFib, setShowFib] = useState(false);
  const [showTradePlan, setShowTradePlan] = useState(true);

  useEffect(() => {
    if (!token) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [token, onClose]);

  const runAiChartAnalysis = useCallback(
    async (tf: ChartTimeframe) => {
      if (!token) return;
      setLoadingAi(true);
      setAiError(null);
      try {
        const res = await api.analyzeChartWithAi({
          chain: token.chain,
          tokenAddress: token.tokenAddress,
          pairAddress: token.pairAddress,
          symbol: token.symbol,
          name: token.name,
          priceUsd: token.priceUsd,
          change5mPct: token.change5mPct,
          change1hPct: token.change1hPct,
          change24hPct: token.change24hPct,
          volume24hUsd: token.volume24hUsd,
          timeframe: tf,
        });
        setAnalysis(res.analysis);
        setViewRange({ start: 0, end: res.analysis.candles.length });
        const slInit = Math.max(5, Math.round(res.analysis.tradePlan.slPct));
        const tp1Init = Math.max(8, Math.round(res.analysis.tradePlan.tp1Pct));
        const tp2Init = Math.max(15, Math.round(res.analysis.tradePlan.tp2Pct));
        const tp3Init = Math.max(25, Math.round(res.analysis.tradePlan.tp3Pct));
        setSetupSlPct(slInit);
        setSetupTp1Pct(tp1Init);
        setSetupTp2Pct(tp2Init);
        setSetupTp3Pct(tp3Init);
        setAiConfirmRes(null);
        setDrawKey((k) => k + 1);
        setLoadingAi(false);

        // Immediately run Combined Technical + AI Dual-Confluence Verdict directly on the chart!
        setAiConfirmBusy(true);
        try {
          const lastIdx = res.analysis.candles.length - 1;
          const ema9Last = res.analysis.ema9[lastIdx];
          const ema21Last = res.analysis.ema21[lastIdx];
          const supportZone = res.analysis.zones.find((z) => z.kind === 'support');
          const resistanceZone = res.analysis.zones.find((z) => z.kind === 'resistance');
          const conf = await api.confirmChartTradeWithAi({
            symbol: token.symbol,
            chain: token.chain,
            currentPrice: res.analysis.currentPrice || token.priceUsd,
            amountUsd: buyAmountUsd,
            slPct: slInit,
            tp1Pct: tp1Init,
            tp2Pct: tp2Init,
            tp3Pct: tp3Init,
            rsi14: res.analysis.rsi14,
            atrPct: res.analysis.atrPct,
            emaFastAboveSlow:
              ema9Last != null && ema21Last != null ? ema9Last >= ema21Last : undefined,
            bias: res.analysis.bias,
            confidence: res.analysis.confidence,
            marketStructure: res.analysis.marketStructureEn,
            supportPrice: supportZone ? (supportZone.priceLow + supportZone.priceHigh) / 2 : undefined,
            resistancePrice: resistanceZone ? (resistanceZone.priceLow + resistanceZone.priceHigh) / 2 : undefined,
            lang,
          });
          setAiConfirmRes(conf.confirmation);
        } catch {
          // Non-fatal: user can also click manual re-confirm
        } finally {
          setAiConfirmBusy(false);
        }
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'خطا در تحلیل هوشمند چارت');
      } finally {
        setLoadingAi(false);
      }
    },
    [token, buyAmountUsd, lang]
  );

  useEffect(() => {
    if (!token) {
      setAnalysis(null);
      setHoverIdx(null);
      setViewRange(null);
      setAiConfirmRes(null);
      return;
    }
    void runAiChartAnalysis(timeframe);
  }, [token, timeframe, runAiChartAnalysis]);

  const totalCandles = analysis?.candles.length || 0;
  const visStart = Math.max(0, Math.min(totalCandles - 1, viewRange?.start ?? 0));
  const visEnd = Math.max(visStart + 1, Math.min(totalCandles, viewRange?.end ?? totalCandles));
  const visCount = Math.max(1, visEnd - visStart);
  const isZoomed = totalCandles > 0 && (visStart > 0 || visEnd < totalCandles);

  const handleZoom = useCallback(
    (direction: 'in' | 'out' | 'reset', anchorRatio = 0.78) => {
      if (!totalCandles) return;
      if (direction === 'reset') {
        setViewRange({ start: 0, end: totalCandles });
        return;
      }
      const curStart = viewRange?.start ?? 0;
      const curEnd = viewRange?.end ?? totalCandles;
      const curSpan = Math.max(10, curEnd - curStart);
      const minSpan = Math.min(totalCandles, 12);
      const nextSpan =
        direction === 'in'
          ? Math.max(minSpan, Math.round(curSpan * 0.72))
          : Math.min(totalCandles, Math.round(curSpan * 1.38));
      const anchorIdx = curStart + curSpan * anchorRatio;
      let nextStart = Math.round(anchorIdx - nextSpan * anchorRatio);
      let nextEnd = nextStart + nextSpan;
      if (nextStart < 0) {
        nextStart = 0;
        nextEnd = Math.min(totalCandles, nextSpan);
      }
      if (nextEnd > totalCandles) {
        nextEnd = totalCandles;
        nextStart = Math.max(0, totalCandles - nextSpan);
      }
      setViewRange({ start: nextStart, end: nextEnd });
    },
    [totalCandles, viewRange]
  );

  const handleConfirmChartTrade = async () => {
    if (!token || !analysis) return;
    setAiConfirmBusy(true);
    try {
      const lastIdx = analysis.candles.length - 1;
      const ema9Last = analysis.ema9[lastIdx];
      const ema21Last = analysis.ema21[lastIdx];
      const supportZone = analysis.zones.find((z) => z.kind === 'support');
      const resistanceZone = analysis.zones.find((z) => z.kind === 'resistance');
      const res = await api.confirmChartTradeWithAi({
        symbol: token.symbol,
        chain: token.chain,
        currentPrice: analysis.currentPrice || token.priceUsd,
        amountUsd: buyAmountUsd,
        slPct: setupSlPct,
        tp1Pct: setupTp1Pct,
        tp2Pct: setupTp2Pct,
        tp3Pct: setupTp3Pct,
        rsi14: analysis.rsi14,
        atrPct: analysis.atrPct,
        emaFastAboveSlow:
          ema9Last != null && ema21Last != null ? ema9Last >= ema21Last : undefined,
        bias: analysis.bias,
        confidence: analysis.confidence,
        marketStructure: analysis.marketStructureEn,
        supportPrice: supportZone ? (supportZone.priceLow + supportZone.priceHigh) / 2 : undefined,
        resistancePrice: resistanceZone ? (resistanceZone.priceLow + resistanceZone.priceHigh) / 2 : undefined,
        lang,
      });
      setAiConfirmRes(res.confirmation);
    } catch (err) {
      setAiConfirmRes({
        verdict: 'caution',
        score: 50,
        summaryFa: err instanceof Error ? err.message : 'خطا در تایید AI',
        summaryEn: err instanceof Error ? err.message : 'AI confirm error',
        riskRewardRatio: 1.5,
        modelLabel: 'Error',
        error: err instanceof Error ? err.message : 'error',
      });
    } finally {
      setAiConfirmBusy(false);
    }
  };

  const handleBuyFromChart = async () => {
    if (!token || !onExecuteChartBuy) return;
    setChartBuyBusy(true);
    try {
      await onExecuteChartBuy({
        chain: token.chain,
        tokenAddress: token.tokenAddress,
        tokenSymbol: token.symbol,
        tokenName: token.name || token.symbol,
        pairAddress: token.pairAddress,
        priceUsd: analysis?.currentPrice || token.priceUsd,
        amountUsd: buyAmountUsd,
        tpslUnit: 'percent',
        slValue: setupSlPct,
        tp1Target: setupTp1Pct,
        tp1SellPct: 40,
        tp2Target: setupTp2Pct,
        tp2SellPct: 35,
        tp3Target: setupTp3Pct,
        tp3SellPct: 25,
        trailingSlEnabled: true,
        autoBreakevenAfterTp1: true,
      });
      onClose();
    } finally {
      setChartBuyBusy(false);
    }
  };

  // SVG Geometry Bounds (Dynamic Zoom/Pan Window + Rescaled Y-Axis!)
  const chartGeom = useMemo(() => {
    if (!analysis || !analysis.candles.length) return null;
    const allCandles = analysis.candles;
    const sliceStart = Math.max(0, Math.min(allCandles.length - 1, visStart));
    const sliceEnd = Math.max(sliceStart + 1, Math.min(allCandles.length, visEnd));
    const visibleCandles = allCandles.slice(sliceStart, sliceEnd);

    const prices: number[] = [];
    for (const c of visibleCandles) {
      prices.push(c.high, c.low);
    }
    const baseMin = Math.min(...prices);
    const baseMax = Math.max(...prices);
    const baseRange = Math.max(1e-10, baseMax - baseMin);

    if (showTradePlan) {
      const candidates = [
        analysis.currentPrice * (1 - setupSlPct / 100),
        analysis.currentPrice * (1 + setupTp1Pct / 100),
      ];
      for (const lv of candidates) {
        if (lv >= baseMin - baseRange * 1.5 && lv <= baseMax + baseRange * 1.5) {
          prices.push(lv);
        }
      }
    }
    if (showZones && !isZoomed) {
      for (const z of analysis.zones) prices.push(z.priceLow, z.priceHigh);
    }
    const rawMin = Math.min(...prices);
    const rawMax = Math.max(...prices);
    const pad = Math.max(1e-10, (rawMax - rawMin) * 0.09);
    const minP = Math.max(1e-11, rawMin - pad);
    const maxP = rawMax + pad;
    const maxVol = Math.max(1, ...visibleCandles.map((c) => c.volume));

    const W = 820;
    const H = 370;
    const padLeft = 14;
    const padRight = 86;
    const padTop = 18;
    const padBottom = 26;
    const plotW = W - padLeft - padRight;
    const plotH = H - padTop - padBottom;
    const stepX = plotW / Math.max(1, visibleCandles.length);

    // Maps global candle index -> X inside zoomed viewport
    const xOf = (globalIdx: number) => padLeft + (globalIdx - sliceStart) * stepX + stepX * 0.5;
    const yOf = (price: number) => {
      const clamped = Math.max(minP, Math.min(maxP, price));
      return padTop + ((maxP - clamped) / Math.max(1e-12, maxP - minP)) * plotH;
    };

    const gridTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => {
      const price = maxP - r * (maxP - minP);
      return { price, y: padTop + r * plotH };
    });

    const buildLinePath = (arr: Array<number | null>) => {
      let d = '';
      for (let i = sliceStart; i < sliceEnd; i++) {
        const val = arr[i];
        if (val === null || val === undefined) continue;
        const cmd = d === '' ? 'M' : 'L';
        d += `${cmd}${xOf(i).toFixed(1)},${yOf(val).toFixed(1)} `;
      }
      return d.trim();
    };

    return {
      W,
      H,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      stepX,
      sliceStart,
      sliceEnd,
      visibleCandles,
      minP,
      maxP,
      maxVol,
      xOf,
      yOf,
      gridTicks,
      ema9Path: buildLinePath(analysis.ema9),
      ema21Path: buildLinePath(analysis.ema21),
    };
  }, [analysis, visStart, visEnd, isZoomed, showTradePlan, showZones, setupSlPct, setupTp1Pct]);

  if (!token) return null;

  const dexChain = token.chain;
  const targetSlug = token.pairAddress || token.tokenAddress;
  const embedTheme = theme === 'cosmic' ? 'dark' : 'light';
  const embedUrl = `https://dexscreener.com/${dexChain}/${targetSlug}?embed=1&loadChartSettings=0&trades=0&tabs=0&info=0&chartLeftToolbar=0&chartTheme=${embedTheme}&theme=${embedTheme}&chartStyle=1&chartType=usd&interval=${timeframe === '5m' ? '5' : timeframe === '15m' ? '15' : timeframe === '1h' ? '60' : '240'}`;
  const externalUrl = token.url || `https://dexscreener.com/${dexChain}/${targetSlug}`;

  const isDark = theme === 'cosmic';
  const activeCandle =
    analysis && hoverIdx !== null && analysis.candles[hoverIdx]
      ? analysis.candles[hoverIdx]
      : analysis?.candles[analysis.candles.length - 1] || null;
  const activeEma9 =
    analysis && hoverIdx !== null
      ? analysis.ema9[hoverIdx]
      : analysis?.ema9[analysis.ema9.length - 1] ?? null;
  const activeEma21 =
    analysis && hoverIdx !== null
      ? analysis.ema21[hoverIdx]
      : analysis?.ema21[analysis.ema21.length - 1] ?? null;

  return createPortal(
    <div
      dir={isFa ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-2 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-elevated w-full max-w-6xl rounded-[28px] p-4 sm:p-5 my-auto animate-fade-up border hairline max-h-[94vh] overflow-y-auto">
        {/* HEADER */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b hairline">
          <div className="flex items-center gap-3 min-w-0">
            <CoinIcon symbol={token.symbol} size={42} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-black text-main">{token.symbol}</h3>
                {token.name && <span className="text-xs text-sub truncate max-w-[160px]">{token.name}</span>}
                <ChainBadge chain={token.chain} />
                {analysis && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${
                      analysis.bias === 'bullish'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                        : analysis.bias === 'bearish'
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                    }`}
                  >
                    {analysis.bias === 'bullish' ? (
                      <TrendingUp className="w-3 h-3" />
                    ) : analysis.bias === 'bearish' ? (
                      <TrendingDown className="w-3 h-3" />
                    ) : (
                      <Activity className="w-3 h-3" />
                    )}
                    {isFa ? analysis.marketStructureFa : analysis.marketStructureEn}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 mt-0.5 text-xs num">
                <span className="font-black text-main">
                  {fmtTokenPrice(analysis?.currentPrice || token.priceUsd)}
                </span>
                {token.change1hPct !== undefined && (
                  <span className={token.change1hPct >= 0 ? 'text-jade font-bold' : 'text-loss font-bold'}>
                    1H: {fmtSignedPct(token.change1hPct)}
                  </span>
                )}
                {token.change24hPct !== undefined && (
                  <span className={token.change24hPct >= 0 ? 'text-jade font-bold' : 'text-loss font-bold'}>
                    24H: {fmtSignedPct(token.change24hPct)}
                  </span>
                )}
                {analysis && (
                  <span className="text-[10px] text-dim hidden sm:inline">
                    {analysis.dataSource === 'geckoterminal_live'
                      ? isFa
                        ? 'داده زنده OHLCV (GeckoTerminal)'
                        : 'Live OHLCV (GeckoTerminal)'
                      : isFa
                        ? 'کالیبره با قیمت زنده DexScreener'
                        : 'Live DexScreener Calibrated'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Dual Chart Mode Switcher */}
            <div className="inline-flex p-1 rounded-xl surface-soft border hairline">
              <button
                type="button"
                onClick={() => setChartTab('ai_canvas')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black inline-flex items-center gap-1.5 transition ${
                  chartTab === 'ai_canvas'
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-sub hover:text-main'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {t(lang, 'چارت تحلیلی و خطوط AI', 'AI Technical Chart')}
              </button>
              <button
                type="button"
                onClick={() => setChartTab('dexscreener')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black inline-flex items-center gap-1.5 transition ${
                  chartTab === 'dexscreener'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-sub hover:text-main'
                }`}
              >
                <CandlestickChart className="w-3.5 h-3.5" />
                DexScreener
              </button>
            </div>

            {onQuickScalp && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onQuickScalp();
                }}
                className="btn-gold px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Zap className="w-3.5 h-3.5" />
                {t(lang, 'اسکلپ با این تحلیل', 'Quick Scalp')}
              </button>
            )}

            <a
              href={externalUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-ghost px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1"
              title="Open in DexScreener"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 rounded-full surface-soft flex items-center justify-center text-sub hover:text-main"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ==================== MODE 1: REAL INTERACTIVE AI CANDLESTICK & DRAWING CANVAS ==================== */}
        {chartTab === 'ai_canvas' ? (
          <div className="mt-3.5 grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* LEFT 8 COLS: INTERACTIVE CANDLESTICK + AI LINES CANVAS */}
            <div className="lg:col-span-8 space-y-2.5">
              {/* Timeframe + Layer Switch Toolbar */}
              <div className="surface-soft rounded-2xl p-2.5 border hairline flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      disabled={loadingAi}
                      onClick={() => setTimeframe(tf)}
                      className={`num px-2.5 py-1 rounded-lg text-[11px] font-black transition ${
                        timeframe === tf
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'panel text-sub hover:text-main'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={loadingAi}
                    onClick={() => void runAiChartAnalysis(timeframe)}
                    className="ms-1 px-2.5 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/35 text-violet-600 dark:text-violet-300 text-[11px] font-black inline-flex items-center gap-1 transition"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingAi ? 'animate-spin' : ''}`} />
                    {t(lang, 'رسم مجدد AI', 'Redraw AI')}
                  </button>
                </div>

                {/* Drawing Layer iOS Switches */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px] font-extrabold text-main">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    {t(lang, 'خط روند', 'Trend')}
                    <IosSwitch checked={showTrendlines} onChange={setShowTrendlines} accent="emerald" size="sm" ariaLabel="Trendlines" />
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    {t(lang, 'حمایت/مقاومت', 'S/R')}
                    <IosSwitch checked={showZones} onChange={setShowZones} accent="amber" size="sm" ariaLabel="Support Resistance Zones" />
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-sky-400" />
                    EMA
                    <IosSwitch checked={showEma} onChange={setShowEma} accent="blue" size="sm" ariaLabel="EMA 9 and 21" />
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-violet-400" />
                    Fib
                    <IosSwitch checked={showFib} onChange={setShowFib} accent="violet" size="sm" ariaLabel="Fibonacci Retracements" />
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    SL/TP
                    <IosSwitch checked={showTradePlan} onChange={setShowTradePlan} accent="indigo" size="sm" ariaLabel="Entry SL TP Levels" />
                  </span>
                </div>
              </div>

              {/* Zoom & Pan + Hover OHLCV Info Strip */}
              <div className="px-3 py-1.5 rounded-xl panel border hairline flex flex-wrap items-center justify-between gap-2 text-[11px] num">
                <div className="flex flex-wrap items-center gap-2 text-sub">
                  {activeCandle && (
                    <>
                      <span className="font-bold text-dim">
                        {new Date(activeCandle.timestamp * 1000).toLocaleTimeString(isFa ? 'fa-IR' : 'en-US', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span>O: <strong className="text-main">{fmtTokenPrice(activeCandle.open)}</strong></span>
                      <span>H: <strong className="text-emerald-500">{fmtTokenPrice(activeCandle.high)}</strong></span>
                      <span>L: <strong className="text-rose-500">{fmtTokenPrice(activeCandle.low)}</strong></span>
                      <span>C: <strong className="text-main">{fmtTokenPrice(activeCandle.close)}</strong></span>
                    </>
                  )}
                  {activeEma9 && <span className="text-sky-500 text-[10px] font-black">EMA9: {fmtTokenPrice(activeEma9)}</span>}
                  {activeEma21 && <span className="text-amber-500 text-[10px] font-black">EMA21: {fmtTokenPrice(activeEma21)}</span>}
                </div>

                {/* Zoom In / Zoom Out / Fit All Chart Controls */}
                <div className="flex items-center gap-1" dir="ltr">
                  <span className="text-[10px] font-bold text-dim me-1">
                    {visCount}/{totalCandles}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleZoom('in')}
                    title={t(lang, 'بزرگنمایی چارت (Zoom In)', 'Zoom In')}
                    className="h-7 px-2 rounded-lg surface-soft hover:bg-blue-500/15 border hairline text-main inline-flex items-center gap-1 text-[10px] font-black cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5 text-blue-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleZoom('out')}
                    disabled={!isZoomed}
                    title={t(lang, 'کوچک‌نمایی چارت (Zoom Out)', 'Zoom Out')}
                    className="h-7 px-2 rounded-lg surface-soft hover:bg-blue-500/15 border hairline text-main inline-flex items-center gap-1 text-[10px] font-black cursor-pointer disabled:opacity-40"
                  >
                    <ZoomOut className="w-3.5 h-3.5 text-sky-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleZoom('reset')}
                    disabled={!isZoomed}
                    title={t(lang, 'نمایش کامل کل چارت (Reset Zoom)', 'Fit Full Chart')}
                    className="h-7 px-2.5 rounded-lg surface-soft hover:bg-emerald-500/15 border hairline text-main inline-flex items-center gap-1 text-[10px] font-black cursor-pointer disabled:opacity-40"
                  >
                    <Maximize2 className="w-3 h-3 text-emerald-500" />
                    <span>{t(lang, 'کل چارت', 'Fit All')}</span>
                  </button>
                </div>
              </div>

              {/* INTERACTIVE SVG CANDLESTICK & AI TECHNICAL DRAWING BOARD (WITH WHEEL ZOOM & DRAG PAN!) */}
              <div
                dir="ltr"
                className={`rounded-2xl border hairline relative overflow-hidden ${
                  isDark ? 'bg-[#070E21]' : 'bg-[#0B1226]'
                }`}
              >
                {loadingAi && !analysis ? (
                  <div className="h-[370px] flex flex-col items-center justify-center gap-3 text-sub">
                    <Loader2 className="w-7 h-7 text-violet-500 animate-spin" />
                    <div className="text-xs font-black text-main">
                      {t(lang, 'هوش مصنوعی در حال دریافت کندل‌های زنده و ترسیم خطوط روند، حمایت و مقاومت...', 'AI fetching live candles & drawing trendlines, S/R & Fibonacci...')}
                    </div>
                  </div>
                ) : aiError ? (
                  <div className="h-[370px] flex flex-col items-center justify-center gap-2 text-rose-500 text-xs font-bold p-6 text-center">
                    <ShieldAlert className="w-6 h-6" />
                    <div>{aiError}</div>
                  </div>
                ) : analysis && chartGeom ? (
                  <svg
                    key={drawKey}
                    viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                    className={`w-full h-[350px] sm:h-[390px] select-none block ${
                      isDragging ? 'cursor-grabbing' : isZoomed ? 'cursor-grab' : 'cursor-crosshair'
                    }`}
                    onWheel={(e) => {
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
                      handleZoom(e.deltaY < 0 ? 'in' : 'out', ratio);
                    }}
                    onMouseDown={(e) => {
                      if (!isZoomed) return;
                      dragRef.current = {
                        active: true,
                        startX: e.clientX,
                        initStart: visStart,
                        initEnd: visEnd,
                      };
                      setIsDragging(true);
                    }}
                    onMouseUp={() => {
                      dragRef.current.active = false;
                      setIsDragging(false);
                    }}
                    onMouseLeave={() => {
                      dragRef.current.active = false;
                      setIsDragging(false);
                      setHoverIdx(null);
                    }}
                    onMouseMove={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (dragRef.current.active && isZoomed) {
                        const dxPx = e.clientX - dragRef.current.startX;
                        const span = dragRef.current.initEnd - dragRef.current.initStart;
                        const shiftCandles = Math.round((-dxPx / Math.max(100, rect.width)) * span);
                        let ns = dragRef.current.initStart + shiftCandles;
                        let ne = dragRef.current.initEnd + shiftCandles;
                        if (ns < 0) {
                          ns = 0;
                          ne = span;
                        }
                        if (ne > totalCandles) {
                          ne = totalCandles;
                          ns = Math.max(0, totalCandles - span);
                        }
                        setViewRange({ start: ns, end: ne });
                        return;
                      }
                      const svgX = ((e.clientX - rect.left) / rect.width) * chartGeom.W;
                      const relIdx = Math.floor((svgX - chartGeom.padLeft) / chartGeom.stepX);
                      const globalIdx = chartGeom.sliceStart + relIdx;
                      if (globalIdx >= chartGeom.sliceStart && globalIdx < chartGeom.sliceEnd) {
                        setHoverIdx(globalIdx);
                      }
                    }}
                  >
                    <defs>
                      <clipPath id="chartPlotClip">
                        <rect
                          x={chartGeom.padLeft}
                          y={chartGeom.padTop}
                          width={chartGeom.plotW}
                          height={chartGeom.plotH}
                        />
                      </clipPath>
                    </defs>
                    {/* Grid Lines & Right Price Axis */}
                    {chartGeom.gridTicks.map((tick, idx) => (
                      <g key={idx}>
                        <line
                          x1={chartGeom.padLeft}
                          y1={tick.y}
                          x2={chartGeom.W - chartGeom.padRight}
                          y2={tick.y}
                          stroke="rgba(148,163,184,0.14)"
                          strokeDasharray="3 4"
                        />
                        <text
                          x={chartGeom.W - chartGeom.padRight + 6}
                          y={tick.y + 3.5}
                          fill="#94A3B8"
                          fontSize="10"
                          fontFamily="ui-monospace, monospace"
                          fontWeight="700"
                        >
                          {fmtTokenPrice(tick.price)}
                        </text>
                      </g>
                    ))}

                    {/* LAYER 1: Shaded Support & Resistance Zones */}
                    {showZones &&
                      analysis.zones.map((z) => {
                        const yTop = chartGeom.yOf(z.priceHigh);
                        const yBot = chartGeom.yOf(z.priceLow);
                        const h = Math.max(5, yBot - yTop);
                        const isSup = z.kind === 'support';
                        return (
                          <g key={z.id}>
                            <rect
                              x={chartGeom.padLeft}
                              y={yTop}
                              width={chartGeom.plotW}
                              height={h}
                              fill={isSup ? 'rgba(16,185,129,0.13)' : 'rgba(244,63,94,0.13)'}
                            />
                            <line
                              x1={chartGeom.padLeft}
                              y1={chartGeom.yOf(z.midPrice)}
                              x2={chartGeom.W - chartGeom.padRight}
                              y2={chartGeom.yOf(z.midPrice)}
                              stroke={isSup ? '#10B981' : '#F43F5E'}
                              strokeWidth="1.2"
                              strokeDasharray="5 4"
                              className="ai-chart-draw"
                            />
                            <text
                              x={chartGeom.padLeft + 6}
                              y={Math.max(12, yTop - 3)}
                              fill={isSup ? '#10B981' : '#F43F5E'}
                              fontSize="9.5"
                              fontWeight="800"
                            >
                              {isSup ? 'SUP' : 'RES'} ({z.touches}x)
                            </text>
                          </g>
                        );
                      })}

                    {/* LAYER 2: Fibonacci Retracement Levels */}
                    {showFib &&
                      analysis.fibLevels.map((f) => {
                        const y = chartGeom.yOf(f.price);
                        const isGolden = f.ratio === 0.618;
                        return (
                          <g key={f.ratio}>
                            <line
                              x1={chartGeom.padLeft}
                              y1={y}
                              x2={chartGeom.W - chartGeom.padRight}
                              y2={y}
                              stroke={isGolden ? '#F59E0B' : '#A855F7'}
                              strokeWidth={isGolden ? '1.3' : '0.9'}
                              strokeDasharray="2 4"
                              opacity={isGolden ? 0.9 : 0.65}
                            />
                            <text
                              x={chartGeom.W - chartGeom.padRight - 66}
                              y={y - 2.5}
                              fill={isGolden ? '#F59E0B' : '#A855F7'}
                              fontSize="9"
                              fontWeight="800"
                            >
                              {f.label}
                            </text>
                          </g>
                        );
                      })}

                    {/* LAYER 3: Volume Histogram Bars (Bottom 20%) */}
                    <g clipPath="url(#chartPlotClip)">
                    {chartGeom.visibleCandles.map((c, relIdx) => {
                      const idx = chartGeom.sliceStart + relIdx;
                      const cx = chartGeom.xOf(idx);
                      const bw = Math.max(2, chartGeom.stepX * 0.56);
                      const vh = (c.volume / chartGeom.maxVol) * (chartGeom.plotH * 0.2);
                      const isUp = c.close >= c.open;
                      return (
                        <rect
                          key={`v-${idx}`}
                          x={cx - bw / 2}
                          y={chartGeom.padTop + chartGeom.plotH - vh}
                          width={bw}
                          height={vh}
                          fill={isUp ? 'rgba(16,185,129,0.22)' : 'rgba(244,63,94,0.22)'}
                          rx="1"
                        />
                      );
                    })}

                    {/* LAYER 4: OHLC Candlesticks */}
                    {chartGeom.visibleCandles.map((c, relIdx) => {
                      const idx = chartGeom.sliceStart + relIdx;
                      const cx = chartGeom.xOf(idx);
                      const yO = chartGeom.yOf(c.open);
                      const yC = chartGeom.yOf(c.close);
                      const yH = chartGeom.yOf(c.high);
                      const yL = chartGeom.yOf(c.low);
                      const isUp = c.close >= c.open;
                      const col = isUp ? '#10B981' : '#F43F5E';
                      const bw = Math.max(2.6, Math.min(18, chartGeom.stepX * 0.64));
                      const bodyTop = Math.min(yO, yC);
                      const bodyH = Math.max(1.5, Math.abs(yC - yO));
                      const hovered = hoverIdx === idx;
                      return (
                        <g key={`c-${idx}`}>
                          <line x1={cx} y1={yH} x2={cx} y2={yL} stroke={col} strokeWidth={hovered ? '1.8' : '1.2'} />
                          <rect
                            x={cx - bw / 2}
                            y={bodyTop}
                            width={bw}
                            height={bodyH}
                            fill={col}
                            rx="1"
                            opacity={hovered ? 1 : 0.92}
                          />
                        </g>
                      );
                    })}

                    {/* LAYER 5: EMA 9 (Sky) & EMA 21 (Amber) */}
                    {showEma && chartGeom.ema9Path && (
                      <path
                        d={chartGeom.ema9Path}
                        fill="none"
                        stroke="#38BDF8"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {showEma && chartGeom.ema21Path && (
                      <path
                        d={chartGeom.ema21Path}
                        fill="none"
                        stroke="#F59E0B"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* LAYER 6: AI-Drawn Diagonal Trendlines + Pivot Dots */}
                    {showTrendlines &&
                      analysis.trendlines.map((tl) => {
                        const x1 = chartGeom.xOf(tl.startIdx);
                        const y1 = chartGeom.yOf(tl.startPrice);
                        const x2 = chartGeom.xOf(tl.endIdx);
                        const y2 = chartGeom.yOf(tl.endPrice);
                        const isSup = tl.kind === 'support_trendline';
                        const stroke = isSup ? '#22C55E' : '#FB7185';
                        return (
                          <g key={tl.id}>
                            <line
                              x1={x1}
                              y1={y1}
                              x2={x2}
                              y2={y2}
                              stroke={stroke}
                              strokeWidth="2.4"
                              strokeLinecap="round"
                              className="ai-chart-draw"
                            />
                            <circle cx={x1} cy={y1} r="3.5" fill={stroke} />
                            <circle cx={x2} cy={y2} r="3.5" fill={stroke} />
                          </g>
                        );
                      })}
                    </g>

                    {/* LAYER 7: Actionable Entry Zone + Live Editable SL / TP1 / TP2 Target Lines */}
                    {showTradePlan && (
                      <g>
                        {/* Entry Zone band */}
                        <rect
                          x={chartGeom.W - chartGeom.padRight - 140}
                          y={chartGeom.yOf(analysis.tradePlan.entryHigh)}
                          width={140}
                          height={Math.max(
                            4,
                            chartGeom.yOf(analysis.tradePlan.entryLow) - chartGeom.yOf(analysis.tradePlan.entryHigh)
                          )}
                          fill="rgba(59,130,246,0.22)"
                          stroke="#3B82F6"
                          strokeWidth="0.8"
                        />
                        {[
                          { label: `SL -${setupSlPct}%`, price: analysis.currentPrice * (1 - setupSlPct / 100), color: '#F43F5E' },
                          { label: `TP1 +${setupTp1Pct}%`, price: analysis.currentPrice * (1 + setupTp1Pct / 100), color: '#10B981' },
                          { label: `TP2 +${setupTp2Pct}%`, price: analysis.currentPrice * (1 + setupTp2Pct / 100), color: '#22C55E' },
                        ].map((lv) => {
                          const y = chartGeom.yOf(lv.price);
                          return (
                            <g key={lv.label}>
                              <line
                                x1={chartGeom.W - chartGeom.padRight - 175}
                                y1={y}
                                x2={chartGeom.W - chartGeom.padRight}
                                y2={y}
                                stroke={lv.color}
                                strokeWidth="1.6"
                                strokeDasharray="4 3"
                                className="ai-chart-draw"
                              />
                              <rect
                                x={chartGeom.W - chartGeom.padRight + 2}
                                y={y - 8}
                                width={78}
                                height={16}
                                rx="4"
                                fill={lv.color}
                              />
                              <text
                                x={chartGeom.W - chartGeom.padRight + 41}
                                y={y + 3}
                                textAnchor="middle"
                                fill="#FFFFFF"
                                fontSize="9"
                                fontWeight="900"
                              >
                                {lv.label}
                              </text>
                            </g>
                          );
                        })}
                      </g>
                    )}

                    {/* Live Current Price Line */}
                    <line
                      x1={chartGeom.padLeft}
                      y1={chartGeom.yOf(analysis.currentPrice)}
                      x2={chartGeom.W - chartGeom.padRight}
                      y2={chartGeom.yOf(analysis.currentPrice)}
                      stroke="#38BDF8"
                      strokeWidth="1"
                      strokeDasharray="2 3"
                    />

                    {/* Interactive Crosshair */}
                    {hoverIdx !== null && analysis.candles[hoverIdx] && (
                      <g pointerEvents="none">
                        <line
                          x1={chartGeom.xOf(hoverIdx)}
                          y1={chartGeom.padTop}
                          x2={chartGeom.xOf(hoverIdx)}
                          y2={chartGeom.padTop + chartGeom.plotH}
                          stroke={isDark ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.25)'}
                          strokeDasharray="3 3"
                        />
                        <line
                          x1={chartGeom.padLeft}
                          y1={chartGeom.yOf(analysis.candles[hoverIdx]!.close)}
                          x2={chartGeom.W - chartGeom.padRight}
                          y2={chartGeom.yOf(analysis.candles[hoverIdx]!.close)}
                          stroke={isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.2)'}
                          strokeDasharray="3 3"
                        />
                      </g>
                    )}
                  </svg>
                ) : null}

                {/* ON-CHART LIVE DUAL CONFLUENCE HUD (Technical + AI Overlay directly on chart!) */}
                {aiConfirmRes && !loadingAi && (
                  <div
                    className={`hidden sm:flex absolute top-3 start-3 items-center gap-2 px-3 py-1.5 rounded-xl backdrop-blur-md border shadow-md text-[10.5px] font-black pointer-events-none ${
                      aiConfirmRes.verdict === 'approve'
                        ? 'bg-emerald-950/80 border-emerald-400/50 text-emerald-200'
                        : aiConfirmRes.verdict === 'reject'
                          ? 'bg-rose-950/80 border-rose-400/50 text-rose-200'
                          : 'bg-amber-950/80 border-amber-400/50 text-amber-200'
                    }`}
                  >
                    <Brain className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {t(lang, 'تکنیکال', 'Tech')}: <span className="num">{aiConfirmRes.technicalScore ?? analysis?.confidence ?? 0}</span>
                    </span>
                    <span className="opacity-50">+</span>
                    <span>
                      AI: <span className="num">{aiConfirmRes.aiScore ?? aiConfirmRes.score}</span>
                    </span>
                    <span className="opacity-50">→</span>
                    <span>
                      {aiConfirmRes.verdict === 'approve'
                        ? t(lang, 'تایید قوی دوگانه', 'DUAL CONFIRM')
                        : aiConfirmRes.verdict === 'reject'
                          ? t(lang, 'رد دوگانه', 'DUAL REJECT')
                          : t(lang, 'تایید مشروط', 'CAUTION')}
                    </span>
                    <span className="num px-1.5 py-0.5 rounded bg-white/15">
                      {aiConfirmRes.confluenceScore ?? aiConfirmRes.score}/100
                    </span>
                  </div>
                )}

                {loadingAi && analysis && (
                  <div className="absolute top-3 start-3 px-2.5 py-1 rounded-full bg-violet-600/90 text-white text-[10px] font-black inline-flex items-center gap-1.5 shadow">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {t(lang, 'بروزرسانی خطوط AI...', 'Updating AI drawings...')}
                  </div>
                )}
              </div>

              {/* Legend Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-dim px-1">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-emerald-500 inline-block" /> {t(lang, 'خط روند حمایتی', 'Support Trendline')}</span>
                  <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-rose-400 inline-block" /> {t(lang, 'خط مقاومت', 'Resistance Line')}</span>
                  <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-sky-400 inline-block" /> EMA 9</span>
                  <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-amber-400 inline-block" /> EMA 21</span>
                </div>
                <span className="inline-flex items-center gap-1 text-sub">
                  <Layers className="w-3 h-3" />
                  {t(lang, 'برای دیدن جزئیات هر کندل موس را روی چارت حرکت دهید', 'Hover chart for exact OHLCV & EMA values')}
                </span>
              </div>

              {/* COMBINED TECHNICAL + AI DUAL-CONFLUENCE VERDICT BOARD (Directly below Live Chart) */}
              {analysis && (
                <div
                  className={`rounded-2xl p-3.5 sm:p-4 border space-y-3 ${
                    aiConfirmRes?.verdict === 'approve'
                      ? 'border-emerald-500/40 bg-emerald-500/8'
                      : aiConfirmRes?.verdict === 'reject'
                        ? 'border-rose-500/40 bg-rose-500/8'
                        : 'border-violet-500/35 bg-violet-500/6'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-violet-500/18 border border-violet-500/35 flex items-center justify-center text-violet-500 shrink-0">
                        <Brain className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-black text-main flex items-center gap-1.5 flex-wrap">
                          <span>{t(lang, 'ترکیب و تایید همزمان تحلیل تکنیکال + هوش مصنوعی', 'Combined Technical + AI Dual-Confluence Verdict')}</span>
                          {aiConfirmRes && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                aiConfirmRes.verdict === 'approve'
                                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                                  : aiConfirmRes.verdict === 'reject'
                                    ? 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                                    : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {isFa
                                ? aiConfirmRes.jointVerdictTitleFa || aiConfirmRes.summaryFa.slice(0, 40)
                                : aiConfirmRes.jointVerdictTitleEn || 'Dual Confluence'}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-dim mt-0.5">
                          {aiConfirmRes?.modelLabel || 'Dollarino Dual Technical + Quant AI'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={aiConfirmBusy}
                      onClick={() => void handleConfirmChartTrade()}
                      className="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-black inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {aiConfirmBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {t(lang, 'بروزرسانی تایید دوگانه', 'Re-Run Dual Check')}
                    </button>
                  </div>

                  {aiConfirmBusy && !aiConfirmRes ? (
                    <div className="py-4 text-center text-xs text-sub flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-violet-500" />
                      {t(lang, 'در حال تطبیق تحلیل تکنیکال کندل‌ها با هوش مصنوعی...', 'Cross-checking live technical indicators with AI...')}
                    </div>
                  ) : aiConfirmRes ? (
                    <>
                      {/* 3 Score Gauges: Technical · AI · Combined Confluence */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="surface-soft rounded-xl p-2.5 border hairline">
                          <div className="flex items-center justify-between text-[10px] text-dim font-bold">
                            <span>{t(lang, 'تحلیل تکنیکال', 'Technical')}</span>
                            <span className="num font-black text-main">{aiConfirmRes.technicalScore ?? analysis.confidence}/100</span>
                          </div>
                          <div className="mt-1.5 h-1.5 rounded-full bg-slate-500/15 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-blue-500"
                              style={{ width: `${aiConfirmRes.technicalScore ?? analysis.confidence}%` }}
                            />
                          </div>
                        </div>
                        <div className="surface-soft rounded-xl p-2.5 border hairline">
                          <div className="flex items-center justify-between text-[10px] text-dim font-bold">
                            <span>{t(lang, 'هوش مصنوعی AI', 'AI Auditor')}</span>
                            <span className="num font-black text-main">{aiConfirmRes.aiScore ?? aiConfirmRes.score}/100</span>
                          </div>
                          <div className="mt-1.5 h-1.5 rounded-full bg-slate-500/15 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500"
                              style={{ width: `${aiConfirmRes.aiScore ?? aiConfirmRes.score}%` }}
                            />
                          </div>
                        </div>
                        <div className="surface-soft rounded-xl p-2.5 border hairline">
                          <div className="flex items-center justify-between text-[10px] text-dim font-bold">
                            <span>{t(lang, 'همگرایی نهایی', 'Confluence')}</span>
                            <span className={`num font-black ${aiConfirmRes.verdict === 'approve' ? 'text-jade' : aiConfirmRes.verdict === 'reject' ? 'text-loss' : 'text-amber-500'}`}>
                              {aiConfirmRes.confluenceScore ?? aiConfirmRes.score}/100
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 rounded-full bg-slate-500/15 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                aiConfirmRes.verdict === 'approve'
                                  ? 'bg-emerald-500'
                                  : aiConfirmRes.verdict === 'reject'
                                    ? 'bg-rose-500'
                                    : 'bg-amber-500'
                              }`}
                              style={{ width: `${aiConfirmRes.confluenceScore ?? aiConfirmRes.score}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Two-Column Breakdown: Technical Signals + AI Strategic Reasoning */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        <div className="surface-soft rounded-xl p-3 border hairline space-y-1.5">
                          <div className="text-[11px] font-black text-sky-600 dark:text-sky-300 flex items-center gap-1.5">
                            <Activity className="w-3.5 h-3.5" />
                            {t(lang, 'چک‌لیست تکنیکال زنده', 'Live Technical Signals')}
                          </div>
                          <ul className="space-y-1 text-[10.5px] text-sub list-disc ps-4 leading-relaxed">
                            {(isFa ? aiConfirmRes.technicalSignalsFa : aiConfirmRes.technicalSignalsEn)?.map((sig, i) => (
                              <li key={i}>{sig}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="surface-soft rounded-xl p-3 border hairline space-y-2">
                          <div className="text-[11px] font-black text-violet-600 dark:text-violet-300 flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5" />
                              {t(lang, 'جمع‌بندی هوش مصنوعی و برنامه اجرا', 'AI Reasoning & Action Plan')}
                            </span>
                            <span className="num text-[10px] font-black text-main">R:R {aiConfirmRes.riskRewardRatio}x</span>
                          </div>
                          <p className="text-[10.5px] text-main leading-relaxed">
                            {isFa ? aiConfirmRes.aiReasoningFa || aiConfirmRes.summaryFa : aiConfirmRes.aiReasoningEn || aiConfirmRes.summaryEn}
                          </p>
                          {(aiConfirmRes.actionPlanFa || aiConfirmRes.actionPlanEn) && (
                            <div className="rounded-lg bg-blue-500/10 border border-blue-500/25 px-2.5 py-1.5 text-[10.5px] font-bold text-main leading-relaxed">
                              {isFa ? aiConfirmRes.actionPlanFa : aiConfirmRes.actionPlanEn}
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  ) : null}
                </div>
              )}
            </div>

            {/* RIGHT 4 COLS: REAL QUANTITATIVE AI TECHNICAL ANALYSIS REPORT */}
            <div className="lg:col-span-4 space-y-3">
              {analysis ? (
                <>
                  {/* Indicators & Confidence Strip */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="surface-soft rounded-2xl p-2.5 border hairline text-center">
                      <div className="text-[10px] text-dim font-bold">RSI (14)</div>
                      <div
                        className={`num text-sm font-black mt-0.5 ${
                          analysis.rsi14 >= 70
                            ? 'text-rose-500'
                            : analysis.rsi14 <= 35
                              ? 'text-emerald-500'
                              : 'text-main'
                        }`}
                      >
                        {analysis.rsi14}
                      </div>
                    </div>
                    <div className="surface-soft rounded-2xl p-2.5 border hairline text-center">
                      <div className="text-[10px] text-dim font-bold">ATR Vol</div>
                      <div className="num text-sm font-black text-main mt-0.5">{analysis.atrPct}%</div>
                    </div>
                    <div className="surface-soft rounded-2xl p-2.5 border hairline text-center">
                      <div className="text-[10px] text-dim font-bold">{t(lang, 'جهش حجم', 'Vol Spike')}</div>
                      <div className="num text-sm font-black text-amber-600 dark:text-amber-300 mt-0.5">
                        {analysis.volumeSpikeRatio}x
                      </div>
                    </div>
                  </div>

                  {/* AI Technical Narrative */}
                  <div className="panel rounded-2xl p-3.5 border border-violet-500/30 bg-violet-500/5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-main inline-flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-violet-500" />
                        {t(lang, 'تحلیل تکنیکال واقعی AI', 'Real AI Chart Diagnosis')}
                      </span>
                      <span className="num text-[10px] font-black px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-300">
                        {analysis.confidence}%
                      </span>
                    </div>
                    <p className="text-[11px] text-sub leading-relaxed">
                      {isFa ? analysis.summaryFa : analysis.summaryEn}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(isFa ? analysis.patternsFa : analysis.patternsEn).map((pat) => (
                        <span
                          key={pat}
                          className="text-[10px] font-bold px-2 py-0.5 rounded-lg surface-soft border hairline text-main"
                        >
                          {pat}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Actionable Entry / SL / TP1-3 Trade Plan */}
                  <div className="panel rounded-2xl p-3.5 border hairline space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-main inline-flex items-center gap-1.5">
                        <Target className="w-3.5 h-3.5 text-emerald-500" />
                        {t(lang, 'نقشه معاملاتی پیشنهادی AI', 'AI Plotted Trade Plan')}
                      </span>
                      <span className="num text-[11px] font-black text-emerald-600 dark:text-emerald-400">
                        R:R {analysis.tradePlan.riskRewardRatio}x
                      </span>
                    </div>

                    <div className="space-y-1.5 text-[11px] num">
                      <div className="flex items-center justify-between surface-soft px-2.5 py-1.5 rounded-xl">
                        <span className="text-sub font-bold">{t(lang, 'محدوده ورود', 'Entry Zone')}</span>
                        <span className="font-black text-blue-600 dark:text-sky-300">
                          {fmtTokenPrice(analysis.tradePlan.entryLow)} – {fmtTokenPrice(analysis.tradePlan.entryHigh)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between surface-soft px-2.5 py-1.5 rounded-xl">
                        <span className="text-sub font-bold">{t(lang, 'حد ضرر (SL)', 'Stop-Loss')}</span>
                        <span className="font-black text-rose-500">
                          {fmtTokenPrice(analysis.tradePlan.stopLoss)} (-{analysis.tradePlan.slPct}%)
                        </span>
                      </div>
                      <div className="flex items-center justify-between surface-soft px-2.5 py-1.5 rounded-xl">
                        <span className="text-sub font-bold">TP1 (40%)</span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400">
                          {fmtTokenPrice(analysis.tradePlan.tp1)} (+{analysis.tradePlan.tp1Pct}%)
                        </span>
                      </div>
                      <div className="flex items-center justify-between surface-soft px-2.5 py-1.5 rounded-xl">
                        <span className="text-sub font-bold">TP2 (35%)</span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400">
                          {fmtTokenPrice(analysis.tradePlan.tp2)} (+{analysis.tradePlan.tp2Pct}%)
                        </span>
                      </div>
                      <div className="flex items-center justify-between surface-soft px-2.5 py-1.5 rounded-xl">
                        <span className="text-sub font-bold">TP3 (25%)</span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400">
                          {fmtTokenPrice(analysis.tradePlan.tp3)} (+{analysis.tradePlan.tp3Pct}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* DIRECT IN-CHART BUY & POSITION SETUP + AI CONFIRMATION */}
                  <div className="panel rounded-2xl p-3.5 border-2 border-emerald-500/35 bg-gradient-to-b from-emerald-500/8 to-transparent space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-main inline-flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-emerald-500" />
                        {t(lang, 'ستاپ و خرید مستقیم از روی چارت', 'Direct Chart Buy & Setup')}
                      </span>
                      <span className="text-[10px] font-bold text-dim num">
                        {t(lang, 'آزاد:', 'Free:')} {fmtUsd(vaultFreeUsd, 2)}
                      </span>
                    </div>

                    {/* Amount Presets */}
                    <div className="flex items-center gap-1.5">
                      {[5, 10, 25, 50].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setBuyAmountUsd(amt)}
                          className={`flex-1 py-1 rounded-lg text-[11px] font-black num border cursor-pointer transition ${
                            buyAmountUsd === amt
                              ? 'bg-emerald-600 text-white border-emerald-500'
                              : 'surface-soft border-[var(--line)] text-sub hover:text-main'
                          }`}
                        >
                          ${amt}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={2}
                        max={Math.max(50, Math.round(vaultFreeUsd))}
                        value={buyAmountUsd}
                        onChange={(e) => setBuyAmountUsd(Math.max(2, Number(e.target.value) || 5))}
                        aria-label="Buy amount USD"
                        className="w-16 px-2 py-1 rounded-lg surface-soft border border-[var(--line)] text-[11px] font-mono font-black text-main num text-center"
                      />
                    </div>

                    {/* Editable SL / TP1 / TP2 derived directly from Chart */}
                    <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                      <label className="surface-soft rounded-xl p-1.5 border hairline block">
                        <span className="text-rose-500 font-black block">SL -%</span>
                        <input
                          type="number"
                          min={4}
                          max={45}
                          value={setupSlPct}
                          onChange={(e) => setSetupSlPct(Math.max(4, Math.min(45, Number(e.target.value) || 12)))}
                          className="w-full bg-transparent text-xs font-mono font-black text-main outline-none mt-0.5 num"
                        />
                      </label>
                      <label className="surface-soft rounded-xl p-1.5 border hairline block">
                        <span className="text-emerald-500 font-black block">TP1 +%</span>
                        <input
                          type="number"
                          min={5}
                          max={200}
                          value={setupTp1Pct}
                          onChange={(e) => setSetupTp1Pct(Math.max(5, Number(e.target.value) || 20))}
                          className="w-full bg-transparent text-xs font-mono font-black text-main outline-none mt-0.5 num"
                        />
                      </label>
                      <label className="surface-soft rounded-xl p-1.5 border hairline block">
                        <span className="text-emerald-500 font-black block">TP2 +%</span>
                        <input
                          type="number"
                          min={10}
                          max={500}
                          value={setupTp2Pct}
                          onChange={(e) => setSetupTp2Pct(Math.max(10, Number(e.target.value) || 45))}
                          className="w-full bg-transparent text-xs font-mono font-black text-main outline-none mt-0.5 num"
                        />
                      </label>
                    </div>

                    {/* AI Confirmation Output */}
                    {aiConfirmRes && (
                      <div
                        className={`rounded-xl p-2.5 border text-[11px] space-y-1 ${
                          aiConfirmRes.verdict === 'approve'
                            ? 'border-emerald-500/45 bg-emerald-500/10'
                            : aiConfirmRes.verdict === 'reject'
                              ? 'border-rose-500/45 bg-rose-500/10'
                              : 'border-amber-500/45 bg-amber-500/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 font-black">
                          <span className="inline-flex items-center gap-1.5">
                            {aiConfirmRes.verdict === 'approve' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            ) : aiConfirmRes.verdict === 'reject' ? (
                              <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            )}
                            {aiConfirmRes.verdict === 'approve'
                              ? t(lang, 'تایید هوشمند AI برای ورود', 'AI Approved Setup')
                              : aiConfirmRes.verdict === 'reject'
                                ? t(lang, 'رد سیگنال توسط AI', 'AI Rejected Setup')
                                : t(lang, 'تایید مشروط (احتیاط)', 'AI Caution')}
                          </span>
                          <span className="num text-[10px]">
                            {aiConfirmRes.score}/100 · R:R {aiConfirmRes.riskRewardRatio}x
                          </span>
                        </div>
                        <p className="text-[10.5px] text-sub leading-relaxed">
                          {isFa ? aiConfirmRes.summaryFa : aiConfirmRes.summaryEn}
                        </p>
                      </div>
                    )}

                    {/* Action Buttons: AI Confirm + Direct Buy */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={aiConfirmBusy}
                        onClick={() => void handleConfirmChartTrade()}
                        className="py-2 px-2.5 rounded-xl bg-violet-600/18 hover:bg-violet-600 hover:text-white border border-violet-500/40 text-violet-700 dark:text-violet-200 text-[11px] font-black inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                      >
                        {aiConfirmBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Brain className="w-3.5 h-3.5" />
                        )}
                        {t(lang, 'تاییدیه AI', 'AI Confirm')}
                      </button>
                      <button
                        type="button"
                        disabled={chartBuyBusy || !onExecuteChartBuy}
                        onClick={() => void handleBuyFromChart()}
                        className="py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
                      >
                        {chartBuyBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        {t(lang, `خرید $${buyAmountUsd}`, `Buy $${buyAmountUsd}`)}
                      </button>
                    </div>
                  </div>

                  {/* Key Technical Observations */}
                  <div className="surface-soft rounded-2xl p-3 border hairline space-y-1.5">
                    <div className="text-[11px] font-black text-main">
                      {t(lang, 'نکات کلیدی خطوط رسم‌شده', 'Key Chart Observations')}
                    </div>
                    <ul className="space-y-1 text-[10.5px] text-sub list-disc ps-4 leading-relaxed">
                      {(isFa ? analysis.keyObservationsFa : analysis.keyObservationsEn).map((obs, i) => (
                        <li key={i}>{obs}</li>
                      ))}
                    </ul>
                  </div>
                </>
              ) : (
                <div className="surface-soft rounded-2xl p-6 text-center text-xs text-dim animate-pulse">
                  {t(lang, 'در حال محاسبه اندیکاتورها و خطوط چارت...', 'Computing indicators & geometry...')}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ==================== MODE 2: LIVE DEXSCREENER EMBED ==================== */
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="surface-soft rounded-xl px-3 py-2">
                <div className="text-[10px] text-sub">{t(lang, 'مومنتوم ۵ دقیقه', '5m Momentum')}</div>
                <div
                  className={`text-sm font-extrabold num mt-0.5 ${
                    (token.change5mPct ?? 0) >= 0 ? 'text-jade' : 'text-loss'
                  }`}
                >
                  {token.change5mPct !== undefined ? fmtSignedPct(token.change5mPct) : '—'}
                </div>
              </div>
              <div className="surface-soft rounded-xl px-3 py-2">
                <div className="text-[10px] text-sub">{t(lang, 'نقدینگی استخر', 'Liquidity')}</div>
                <div className="text-sm font-extrabold text-main num mt-0.5">
                  {token.liquidityUsd ? fmtUsd(token.liquidityUsd, 0) : '—'}
                </div>
              </div>
              <div className="surface-soft rounded-xl px-3 py-2">
                <div className="text-[10px] text-sub">{t(lang, 'حجم ۲۴ ساعته', '24H Volume')}</div>
                <div className="text-sm font-extrabold text-main num mt-0.5">
                  {token.volume24hUsd ? fmtUsd(token.volume24hUsd, 0) : '—'}
                </div>
              </div>
              <div className="surface-soft rounded-xl px-3 py-2">
                <div className="text-[10px] text-sub">{t(lang, 'ارزش بازار (FDV)', 'Market Cap')}</div>
                <div className="text-sm font-extrabold text-main num mt-0.5">
                  {token.fdvUsd ? fmtUsd(token.fdvUsd, 0) : '—'}
                </div>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border hairline bg-slate-950/90 relative h-[400px] sm:h-[460px]">
              <iframe
                title={`DexScreener ${token.symbol}`}
                src={embedUrl}
                className="w-full h-full border-0"
                allow="clipboard-write"
              />
            </div>
          </div>
        )}

        <div className="mt-3 pt-2.5 border-t hairline flex items-center justify-between text-[11px] text-dim">
          <span className="inline-flex items-center gap-1.5">
            <LineChart className="w-3.5 h-3.5 text-violet-500" />
            {t(
              lang,
              'رسم خطوط روند، حمایت/مقاومت، EMA 9/21، فیبوناچی و محاسبه RSI/ATR به‌صورت زنده توسط موتور تکنیکال دلارینو انجام می‌شود.',
              'Trendlines, S/R zones, EMA 9/21, Fibonacci & RSI/ATR are computed live by Dollarino Technical Engine.'
            )}
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
};
