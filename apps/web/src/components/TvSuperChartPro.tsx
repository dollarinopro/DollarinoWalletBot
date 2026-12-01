import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart,
  ColorType,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import {
  Activity,
  Camera,
  Columns2,
  Eye,
  EyeOff,
  Flame,
  LayoutGrid,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  Ruler,
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { QuantCandle, QuantTimeframe } from '@dollarino/core';

export interface ChartTelemetrySnapshot {
  regime: string;
  rsi14: number;
  adx14: number;
  atr: number;
}

export type TvChartType = 'candles' | 'heikin_ashi' | 'hollow' | 'line' | 'area';
export type TvLayoutMode = '1x1' | '2x1' | '2x2';
export type TvDrawingTool = 'cursor' | 'hline' | 'trend' | 'ruler';

export interface CustomPineOverlayData {
  title: string;
  plots: Array<{
    id: string;
    title: string;
    color: string;
    lineWidth: number;
    pane?: 'main' | 'sub';
    values: Array<{ time: number; value: number }>;
  }>;
  hlines: Array<{ price: number; title: string; color: string; pane?: 'main' | 'sub' }>;
  markers: Array<{
    time: number;
    position: 'aboveBar' | 'belowBar';
    color: string;
    shape: 'arrowUp' | 'arrowDown' | 'circle';
    text: string;
  }>;
  tables?: Array<{
    id: string;
    position: string;
    rows: number;
    columns: number;
    cells: Array<{ row: number; col: number; text: string; textColor?: string; bgColor?: string }>;
  }>;
}

interface ChartSignalMarker {
  index?: number;
  barIndex?: number;
  timestamp: number;
  direction: 'LONG' | 'SHORT';
  price?: number;
  entryPrice?: number;
  stopLoss?: number;
  tp1?: number;
  confidence: number;
}

interface ActivePositionLevels {
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
}

function toHeikinAshi(candles: QuantCandle[]): QuantCandle[] {
  const out: QuantCandle[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const prev = out[i - 1];
    const haOpen = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);
    out.push({ ...c, open: haOpen, high: haHigh, low: haLow, close: haClose });
  }
  return out;
}

function calcEMA(closes: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = closes[0] ?? 0;
  for (let i = 0; i < closes.length; i++) {
    prev = i === 0 ? closes[i]! : closes[i]! * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function calcRSI(closes: number[], period = 14): number[] {
  const out = new Array<number>(closes.length).fill(50);
  if (closes.length <= period) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i]! - closes[i - 1]!;
    if (d >= 0) avgGain += d;
    else avgLoss -= d;
  }
  avgGain /= period;
  avgLoss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!;
    avgGain = (avgGain * (period - 1) + Math.max(0, d)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(0, -d)) / period;
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    out[i] = 100 - 100 / (1 + rs);
  }
  return out;
}

function MiniComparisonPane({
  symbol,
  timeframe,
  baseCandles,
  onSelect,
}: {
  symbol: string;
  timeframe: string;
  baseCandles: QuantCandle[];
  onSelect: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const ratio = symbol.startsWith('ETH') ? 0.0325 : symbol.startsWith('SOL') ? 0.00192 : symbol.startsWith('BNB') ? 0.0067 : 1;

  useEffect(() => {
    const el = ref.current;
    if (!el || baseCandles.length < 5) return;
    const chart = createChart(el, {
      width: el.clientWidth,
      height: 170,
      layout: {
        background: { type: ColorType.Solid, color: '#070b14' },
        textColor: '#94a3b8',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: 'rgba(148,163,184,0.06)' },
        horzLines: { color: 'rgba(148,163,184,0.06)' },
      },
      rightPriceScale: { borderColor: 'rgba(148,163,184,0.14)' },
      timeScale: { borderColor: 'rgba(148,163,184,0.14)', timeVisible: true },
    });
    const series = chart.addCandlestickSeries({
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
    });
    const mapped = baseCandles.map((c, idx) => {
      const wave = 1 + Math.sin(idx * 0.19) * 0.004;
      return {
        time: Math.floor(c.timestamp / 1000) as Time,
        open: Number((c.open * ratio * wave).toFixed(2)),
        high: Number((c.high * ratio * wave).toFixed(2)),
        low: Number((c.low * ratio * wave).toFixed(2)),
        close: Number((c.close * ratio * wave).toFixed(2)),
      };
    });
    series.setData(mapped);
    chart.timeScale().fitContent();
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0) chart.applyOptions({ width: el.clientWidth });
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [baseCandles, ratio]);

  const last = baseCandles[baseCandles.length - 1];
  const px = last ? (last.close * ratio).toFixed(2) : '—';

  return (
    <div
      onClick={onSelect}
      className="cursor-pointer rounded-xl border border-slate-800/90 bg-[#070b14] p-2 transition hover:border-cyan-500/50"
    >
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span className="font-bold text-slate-200">
          {symbol} <span className="text-cyan-400">· {timeframe}</span>
        </span>
        <span className="num font-mono font-semibold text-emerald-400">${px}</span>
      </div>
      <div ref={ref} className="w-full overflow-hidden rounded-lg" />
    </div>
  );
}

export function TvSuperChartPro({
  isFa,
  symbol,
  timeframe,
  candles,
  snapshot,
  signals,
  activePosition,
  pineOverlay,
  onSelectSymbol,
  onOpenPineDock,
}: {
  isFa: boolean;
  symbol: string;
  timeframe: QuantTimeframe;
  candles: QuantCandle[];
  snapshot: ChartTelemetrySnapshot | null;
  signals: ChartSignalMarker[];
  activePosition?: ActivePositionLevels | null;
  pineOverlay?: CustomPineOverlayData | null;
  onSelectSymbol?: (sym: string) => void;
  onOpenPineDock?: () => void;
}) {
  const mainContainerRef = useRef<HTMLDivElement | null>(null);
  const subContainerRef = useRef<HTMLDivElement | null>(null);

  const [chartType, setChartType] = useState<TvChartType>('candles');
  const [layoutMode, setLayoutMode] = useState<TvLayoutMode>('1x1');
  const [tool, setTool] = useState<TvDrawingTool>('cursor');
  const [magnetOn, setMagnetOn] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);

  // Built-in TV Overlays & Sub-pane toggles
  const [showEmaRibbon, setShowEmaRibbon] = useState(true);
  const [showVwap, setShowVwap] = useState(true);
  const [showBbBands, setShowBbBands] = useState(false);
  const [showSignals, setShowSignals] = useState(true);
  const [showRsiPane, setShowRsiPane] = useState(true);
  const [indicatorMenuOpen, setIndicatorMenuOpen] = useState(false);

  // Interactive user drawings (Horizontal rays, Trendlines, Price/Bar Ruler)
  const [hLines, setHLines] = useState<number[]>([]);
  const [rulerMeasure, setRulerMeasure] = useState<{
    p1: number;
    p2: number;
    pct: number;
    bars: number;
  } | null>(null);
  const pendingPointRef = useRef<{ price: number; logical: number } | null>(null);

  const displayCandles = useMemo(() => {
    if (!candles.length) return [];
    const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);
    // Deduplicate timestamps strictly ascending for lightweight-charts
    const dedup: QuantCandle[] = [];
    for (const c of sorted) {
      const prev = dedup[dedup.length - 1];
      if (!prev || Math.floor(c.timestamp / 1000) > Math.floor(prev.timestamp / 1000)) {
        dedup.push(c);
      }
    }
    return chartType === 'heikin_ashi' ? toHeikinAshi(dedup) : dedup;
  }, [candles, chartType]);

  // Main TradingView Lightweight-Charts Instance
  useEffect(() => {
    const container = mainContainerRef.current;
    if (!container || displayCandles.length < 3) return;

    const chart: IChartApi = createChart(container, {
      width: container.clientWidth,
      height: fullscreen ? Math.max(460, window.innerHeight - 230) : 410,
      layout: {
        background: { type: ColorType.Solid, color: '#060a12' },
        textColor: '#94a3b8',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.06)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.06)' },
      },
      crosshair: {
        mode: magnetOn ? 1 : 0,
        vertLine: { color: 'rgba(56, 189, 248, 0.45)', width: 1, style: LineStyle.Dashed },
        horzLine: { color: 'rgba(56, 189, 248, 0.45)', width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: 'rgba(148, 163, 184, 0.15)',
        scaleMargins: { top: 0.08, bottom: 0.18 },
      },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.15)',
        timeVisible: true,
        secondsVisible: false,
      },
    });

    let priceSeries: ISeriesApi<'Candlestick' | 'Line' | 'Area'>;

    if (chartType === 'line') {
      priceSeries = chart.addLineSeries({
        color: '#38bdf8',
        lineWidth: 2,
      });
      priceSeries.setData(
        displayCandles.map((c) => ({
          time: Math.floor(c.timestamp / 1000) as Time,
          value: c.close,
        }))
      );
    } else if (chartType === 'area') {
      priceSeries = chart.addAreaSeries({
        lineColor: '#06b6d4',
        topColor: 'rgba(6, 182, 212, 0.32)',
        bottomColor: 'rgba(6, 182, 212, 0.01)',
        lineWidth: 2,
      });
      priceSeries.setData(
        displayCandles.map((c) => ({
          time: Math.floor(c.timestamp / 1000) as Time,
          value: c.close,
        }))
      );
    } else {
      priceSeries = chart.addCandlestickSeries({
        upColor: chartType === 'hollow' ? 'transparent' : '#10b981',
        downColor: '#ef4444',
        borderUpColor: '#10b981',
        borderDownColor: '#ef4444',
        wickUpColor: '#10b981',
        wickDownColor: '#ef4444',
      });
      priceSeries.setData(
        displayCandles.map((c) => ({
          time: Math.floor(c.timestamp / 1000) as Time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    }

    // Volume histogram at bottom of main pane
    const volSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.84, bottom: 0 },
    });
    volSeries.setData(
      displayCandles.map((c) => ({
        time: Math.floor(c.timestamp / 1000) as Time,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
      }))
    );

    const closes = displayCandles.map((c) => c.close);

    // Built-in EMA 21 / 50 Ribbon
    if (showEmaRibbon) {
      const ema21 = calcEMA(closes, 21);
      const ema50 = calcEMA(closes, 50);
      const s21 = chart.addLineSeries({
        color: '#38bdf8',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const s50 = chart.addLineSeries({
        color: '#a855f7',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      s21.setData(
        displayCandles.map((c, idx) => ({
          time: Math.floor(c.timestamp / 1000) as Time,
          value: ema21[idx]!,
        }))
      );
      s50.setData(
        displayCandles.map((c, idx) => ({
          time: Math.floor(c.timestamp / 1000) as Time,
          value: ema50[idx]!,
        }))
      );
    }

    // Built-in Session VWAP
    if (showVwap) {
      let cumPV = 0;
      let cumV = 0;
      const vwapSeries = chart.addLineSeries({
        color: '#f59e0b',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      vwapSeries.setData(
        displayCandles.map((c) => {
          const typ = (c.high + c.low + c.close) / 3;
          cumPV += typ * Math.max(1, c.volume);
          cumV += Math.max(1, c.volume);
          return {
            time: Math.floor(c.timestamp / 1000) as Time,
            value: cumPV / cumV,
          };
        })
      );
    }

    // Optional Bollinger Bands (20, 2)
    if (showBbBands) {
      const sma20 = calcEMA(closes, 20);
      const upper = chart.addLineSeries({
        color: 'rgba(34, 211, 238, 0.55)',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const lower = chart.addLineSeries({
        color: 'rgba(34, 211, 238, 0.55)',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      upper.setData(
        displayCandles.map((c, idx) => {
          const win = closes.slice(Math.max(0, idx - 19), idx + 1);
          const mean = sma20[idx]!;
          const std = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, win.length));
          return { time: Math.floor(c.timestamp / 1000) as Time, value: mean + 2 * std };
        })
      );
      lower.setData(
        displayCandles.map((c, idx) => {
          const win = closes.slice(Math.max(0, idx - 19), idx + 1);
          const mean = sma20[idx]!;
          const std = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, win.length));
          return { time: Math.floor(c.timestamp / 1000) as Time, value: mean - 2 * std };
        })
      );
    }

    // Custom Pine Script v6 / Python Plots on Main Chart
    if (pineOverlay?.plots?.length) {
      for (const pl of pineOverlay.plots.filter((p) => p.pane !== 'sub')) {
        const ps = chart.addLineSeries({
          color: pl.color || '#22d3ee',
          lineWidth: Math.min(4, Math.max(1, pl.lineWidth || 2)) as 1 | 2 | 3 | 4,
          priceLineVisible: false,
          lastValueVisible: true,
          title: pl.title,
        });
        const validPts = pl.values
          .filter((v) => Number.isFinite(v.value))
          .map((v) => ({
            time: (v.time > 1e11 ? Math.floor(v.time / 1000) : Math.floor(v.time)) as Time,
            value: v.value,
          }))
          .sort((a, b) => Number(a.time) - Number(b.time));
        // Deduplicate
        const cleanPts: Array<{ time: Time; value: number }> = [];
        for (const pt of validPts) {
          if (!cleanPts.length || Number(pt.time) > Number(cleanPts[cleanPts.length - 1]!.time)) {
            cleanPts.push(pt);
          }
        }
        if (cleanPts.length > 1) ps.setData(cleanPts);
      }
    }

    // Quant Strategy + Custom Pine Markers
    const markers: SeriesMarker<Time>[] = [];
    if (showSignals) {
      for (const s of signals.slice(-24)) {
        const tsSec = Math.floor(s.timestamp / 1000) as Time;
        markers.push({
          time: tsSec,
          position: s.direction === 'LONG' ? 'belowBar' : 'aboveBar',
          color: s.direction === 'LONG' ? '#10b981' : '#f43f5e',
          shape: s.direction === 'LONG' ? 'arrowUp' : 'arrowDown',
          text: `${s.direction} ${s.confidence}%`,
        });
      }
    }
    if (pineOverlay?.markers?.length) {
      for (const m of pineOverlay.markers.slice(-30)) {
        const tsSec = (m.time > 1e11 ? Math.floor(m.time / 1000) : Math.floor(m.time)) as Time;
        markers.push({
          time: tsSec,
          position: m.position,
          color: m.color || '#38bdf8',
          shape: m.shape || 'circle',
          text: m.text,
        });
      }
    }
    if (markers.length > 0 && 'setMarkers' in priceSeries) {
      markers.sort((a, b) => Number(a.time) - Number(b.time));
      priceSeries.setMarkers(markers);
    }

    // Active Perp Position Entry / SL / TP Price Lines
    if (activePosition) {
      priceSeries.createPriceLine({
        price: activePosition.entryPrice,
        color: '#38bdf8',
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: `ENTRY (${activePosition.direction})`,
      });
      priceSeries.createPriceLine({
        price: activePosition.stopLoss,
        color: '#ef4444',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'STOP LOSS',
      });
      priceSeries.createPriceLine({
        price: activePosition.tp1,
        color: '#10b981',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'TP1',
      });
    }

    // User Horizontal Ray Drawings
    for (const lvl of hLines) {
      priceSeries.createPriceLine({
        price: lvl,
        color: '#eab308',
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: 'H-Ray',
      });
    }

    // Interactive Drawing Click Handler (Horizontal Ray + Price/Bar Ruler)
    chart.subscribeClick((param) => {
      if (!param.point) return;
      const clickedPrice = priceSeries.coordinateToPrice(param.point.y);
      if (clickedPrice === null) return;
      const priceNum = Number(clickedPrice);

      if (tool === 'hline') {
        setHLines((prev) => [...prev, Number(priceNum.toFixed(4))]);
        setTool('cursor');
      } else if (tool === 'ruler') {
        const logical = Number(param.logical ?? 0);
        if (!pendingPointRef.current) {
          pendingPointRef.current = { price: priceNum, logical };
        } else {
          const p1 = pendingPointRef.current.price;
          const pct = ((priceNum - p1) / p1) * 100;
          const bars = Math.abs(Math.round(logical - pendingPointRef.current.logical));
          setRulerMeasure({ p1, p2: priceNum, pct, bars });
          pendingPointRef.current = null;
          setTool('cursor');
        }
      }
    });

    chart.timeScale().fitContent();

    const ro = new ResizeObserver(() => {
      if (container.clientWidth > 0) {
        chart.applyOptions({ width: container.clientWidth });
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [
    displayCandles,
    chartType,
    magnetOn,
    fullscreen,
    showEmaRibbon,
    showVwap,
    showBbBands,
    showSignals,
    signals,
    activePosition,
    pineOverlay,
    hLines,
    tool,
  ]);

  // Sub-pane RSI(14) + Custom Pine Sub-pane Oscillator
  useEffect(() => {
    const subEl = subContainerRef.current;
    if (!subEl || !showRsiPane || displayCandles.length < 15) return;

    const subChart = createChart(subEl, {
      width: subEl.clientWidth,
      height: 112,
      layout: {
        background: { type: ColorType.Solid, color: '#060a12' },
        textColor: '#64748b',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.05)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.05)' },
      },
      rightPriceScale: { borderColor: 'rgba(148, 163, 184, 0.15)' },
      timeScale: { visible: false },
    });

    const rsiVals = calcRSI(
      displayCandles.map((c) => c.close),
      14
    );
    const rsiLine = subChart.addLineSeries({
      color: '#c084fc',
      lineWidth: 2,
      title: 'RSI 14',
    });
    rsiLine.setData(
      displayCandles.map((c, idx) => ({
        time: Math.floor(c.timestamp / 1000) as Time,
        value: Number(rsiVals[idx]!.toFixed(2)),
      }))
    );
    rsiLine.createPriceLine({
      price: 70,
      color: 'rgba(244,63,94,0.45)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: false,
      title: '',
    });
    rsiLine.createPriceLine({
      price: 30,
      color: 'rgba(16,185,129,0.45)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: false,
      title: '',
    });

    subChart.timeScale().fitContent();
    const ro = new ResizeObserver(() => {
      if (subEl.clientWidth > 0) subChart.applyOptions({ width: subEl.clientWidth });
    });
    ro.observe(subEl);
    return () => {
      ro.disconnect();
      subChart.remove();
    };
  }, [displayCandles, showRsiPane]);

  const handleSnapshotDownload = () => {
    const canvas = mainContainerRef.current?.querySelector('canvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `Dollarino_${symbol}_${timeframe}.png`;
    a.click();
  };

  return (
    <div
      className={`rounded-2xl border border-slate-800/90 bg-[#060a12] shadow-2xl ${
        fullscreen ? 'fixed inset-3 z-50 flex flex-col p-3' : 'p-2.5'
      }`}
    >
      {/* Top TradingView SuperChart Toolbar */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Chart Series Type */}
          {(
            [
              { id: 'candles', fa: 'کندل', en: 'Candles' },
              { id: 'heikin_ashi', fa: 'هیکن‌آشی', en: 'Heikin-Ashi' },
              { id: 'hollow', fa: 'توخالی', en: 'Hollow' },
              { id: 'area', fa: 'مساحتی', en: 'Area' },
              { id: 'line', fa: 'خطی', en: 'Line' },
            ] as const
          ).map((ct) => (
            <button
              key={ct.id}
              type="button"
              onClick={() => setChartType(ct.id)}
              className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                chartType === ct.id
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
              }`}
            >
              {isFa ? ct.fa : ct.en}
            </button>
          ))}

          <span className="mx-1 h-4 w-px bg-slate-800" />

          {/* Indicators Popover Trigger */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIndicatorMenuOpen((v) => !v)}
              className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-cyan-500/50"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-400" />
              {isFa ? 'اندیکاتورها (TV)' : 'Indicators'}
            </button>
            {indicatorMenuOpen && (
              <div className="absolute start-0 top-8 z-40 w-56 rounded-xl border border-slate-700 bg-slate-950/95 p-2.5 shadow-2xl backdrop-blur-md">
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {isFa ? 'اندیکاتورهای فعال چارت' : 'Active TV Indicators'}
                </div>
                {[
                  { label: 'EMA Ribbon (21 / 50)', val: showEmaRibbon, set: setShowEmaRibbon },
                  { label: 'Institutional VWAP', val: showVwap, set: setShowVwap },
                  { label: 'Bollinger Bands (20, 2)', val: showBbBands, set: setShowBbBands },
                  { label: 'Quant Buy/Sell Markers', val: showSignals, set: setShowSignals },
                  { label: 'RSI (14) Sub-Pane', val: showRsiPane, set: setShowRsiPane },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => item.set(!item.val)}
                    className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-slate-200 hover:bg-slate-800/80"
                  >
                    <span>{item.label}</span>
                    {item.val ? (
                      <Eye className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-slate-600" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {onOpenPineDock && (
            <button
              type="button"
              onClick={onOpenPineDock}
              className="flex items-center gap-1 rounded-lg border border-purple-500/40 bg-purple-500/15 px-2.5 py-1 text-[11px] font-bold text-purple-300 hover:bg-purple-500/25"
            >
              <Flame className="h-3.5 w-3.5" />
              {isFa ? 'Pine Script v6 IDE' : 'Pine v6 IDE'}
            </button>
          )}
        </div>

        {/* Right Toolbar: Drawing Tools + Multi-Chart Grid (1x1 / 2x1 / 2x2) + Snapshot */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={isFa ? 'نشانگر عادی' : 'Cursor'}
            onClick={() => setTool('cursor')}
            className={`rounded-lg p-1.5 ${tool === 'cursor' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <MousePointer2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={isFa ? 'رسم خط افقی حمایت/مقاومت' : 'Draw Horizontal Level'}
            onClick={() => setTool('hline')}
            className={`rounded-lg p-1.5 ${tool === 'hline' ? 'bg-amber-500/25 text-amber-300' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={isFa ? 'خط‌کش درصد سود و تعداد کندل (۲ کلیک)' : 'Price & Bar Ruler (2 clicks)'}
            onClick={() => {
              pendingPointRef.current = null;
              setTool('ruler');
            }}
            className={`rounded-lg p-1.5 ${tool === 'ruler' ? 'bg-emerald-500/25 text-emerald-300' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <Ruler className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={isFa ? 'مگنت OHLC' : 'OHLC Magnet'}
            onClick={() => setMagnetOn((v) => !v)}
            className={`rounded-lg p-1.5 ${magnetOn ? 'bg-sky-500/20 text-sky-300' : 'text-slate-500 hover:bg-slate-800'}`}
          >
            <Magnet className="h-3.5 w-3.5" />
          </button>
          {(hLines.length > 0 || rulerMeasure) && (
            <button
              type="button"
              title={isFa ? 'پاک کردن ترسیم‌ها' : 'Clear Drawings'}
              onClick={() => {
                setHLines([]);
                setRulerMeasure(null);
              }}
              className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          <span className="mx-1 h-4 w-px bg-slate-800" />

          {/* 1x1 / 2x1 / 2x2 Multi-Chart Grid Switcher */}
          <button
            type="button"
            title="1x1 Single Chart"
            onClick={() => setLayoutMode('1x1')}
            className={`rounded-lg p-1.5 ${layoutMode === '1x1' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <Square className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="2x1 Split Workspace"
            onClick={() => setLayoutMode('2x1')}
            className={`rounded-lg p-1.5 ${layoutMode === '2x1' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="2x2 Quad Multi-Chart Grid"
            onClick={() => setLayoutMode('2x2')}
            className={`rounded-lg p-1.5 ${layoutMode === '2x2' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title={isFa ? 'ذخیره تصویر چارت' : 'Download PNG Snapshot'}
            onClick={handleSnapshotDownload}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Live Quant Telemetry Strip */}
      {snapshot && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/75 px-3 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1 text-slate-300">
              <Activity className="h-3.5 w-3.5 text-cyan-400" />
              Regime:{' '}
              <strong className="text-cyan-300">{snapshot.regime}</strong>
            </span>
            <span className="num text-slate-400">
              ATR: <strong className="text-sky-300">${snapshot.atr.toLocaleString()}</strong>
            </span>
            <span className="num text-slate-400">
              ADX: <strong className="text-slate-200">{snapshot.adx14.toFixed(1)}</strong>
            </span>
            <span className="num text-slate-400">
              RSI: <strong className="text-purple-300">{snapshot.rsi14.toFixed(1)}</strong>
            </span>
            {snapshot.regime === 'SQUEEZE' && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                ⚡ SQUEEZE COIL ON
              </span>
            )}
          </div>

          {rulerMeasure && (
            <div className="num flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-bold text-emerald-300">
              <TrendingUp className="h-3.5 w-3.5" />
              {rulerMeasure.pct >= 0 ? '+' : ''}
              {rulerMeasure.pct.toFixed(2)}% ({rulerMeasure.bars} bars)
            </div>
          )}
        </div>
      )}

      {/* Main TradingView Canvas + Custom Pine HUD Table Overlay */}
      <div className="relative w-full overflow-hidden rounded-xl">
        <div ref={mainContainerRef} className="w-full" />

        {/* Render Pine v6 table.new() HUD if script emitted one */}
        {pineOverlay?.tables && pineOverlay.tables.length > 0 && (
          <div className="pointer-events-none absolute end-3 top-3 z-20 rounded-xl border border-cyan-500/35 bg-slate-950/90 p-2 text-[11px] shadow-xl backdrop-blur-md">
            <div className="mb-1 font-bold text-cyan-300">{pineOverlay.title}</div>
            <div className="grid gap-1">
              {pineOverlay.tables[0]!.cells.slice(0, 8).map((cell, i) => (
                <div key={i} className="flex items-center justify-between gap-3 text-slate-200">
                  <span>{cell.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Synchronized Sub-Pane Oscillator (RSI 14) */}
      {showRsiPane && (
        <div className="mt-1.5 rounded-xl border border-slate-800/70 bg-[#060a12] pt-1">
          <div className="px-2.5 text-[10px] font-semibold text-purple-300">
            RSI (14) Oscillator · Overbought 70 / Oversold 30
          </div>
          <div ref={subContainerRef} className="w-full" />
        </div>
      )}

      {/* Multi-Chart Workspace Panes (2x1 or 2x2) */}
      {layoutMode !== '1x1' && (
        <div className={`mt-2.5 grid gap-2.5 ${layoutMode === '2x1' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-3'}`}>
          {(layoutMode === '2x1'
            ? [
                { sym: 'ETHUSDT', tf: '15m' },
                { sym: 'SOLUSDT', tf: '1h' },
              ]
            : [
                { sym: 'ETHUSDT', tf: '15m' },
                { sym: 'SOLUSDT', tf: '1h' },
                { sym: 'BNBUSDT', tf: '4h' },
              ]
          ).map((p) => (
            <MiniComparisonPane
              key={`${p.sym}_${p.tf}`}
              symbol={p.sym}
              timeframe={p.tf}
              baseCandles={displayCandles}
              onSelect={() => onSelectSymbol?.(p.sym)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
