import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  TrendingDown,
  TrendingUp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { priceDecimalsFor, type QuantCandle, type QuantDirection } from '@dollarino/core';

export interface QuantSuperChartSignalMarker {
  index: number;
  timestamp: number;
  direction: QuantDirection;
  price: number;
  priceFormatted: string;
  confidence: number;
  stopLoss?: number;
  tp1?: number;
  tp2?: number;
  tp3?: number;
  reasonEn: string;
  reasonFa: string;
}

export interface QuantSuperChartProps {
  symbol: string;
  timeframe: string;
  candles: QuantCandle[];
  overlays: {
    alma21: Array<number | null>;
    hma34: Array<number | null>;
    vwap: Array<number | null>;
    supertrend: Array<number | null>;
    supertrendDir: Array<1 | -1>;
    bbUpper: Array<number | null>;
    bbLower: Array<number | null>;
  };
  signals: QuantSuperChartSignalMarker[];
  activeTradeLevels?: {
    direction: QuantDirection;
    entry: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
    tp3: number;
  } | null;
  dark: boolean;
  isFa: boolean;
}

export const QuantSuperChart: React.FC<QuantSuperChartProps> = ({
  symbol,
  timeframe,
  candles,
  overlays,
  signals,
  activeTradeLevels,
  dark,
  isFa,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 820, height: 430 });
  const [visibleBars, setVisibleBars] = useState(110);
  const [panOffset, setPanOffset] = useState(0); // bars from right edge
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showAlmaHma, setShowAlmaHma] = useState(true);
  const [showVwap, setShowVwap] = useState(true);
  const [showBands, setShowBands] = useState(true);
  const [showSignals, setShowSignals] = useState(true);

  const dragRef = useRef<{ dragging: boolean; startX: number; startOffset: number }>({
    dragging: false,
    startX: 0,
    startOffset: 0,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 120) {
        setSize({
          width: Math.floor(rect.width),
          height: rect.width < 640 ? 350 : 440,
        });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setPanOffset(0);
    setHoverIdx(null);
  }, [symbol, timeframe]);

  const windowSlice = useMemo(() => {
    const total = candles.length;
    if (!total) return { start: 0, end: 0 };
    const count = Math.max(32, Math.min(total, visibleBars));
    const end = Math.max(count, total - Math.max(0, Math.min(total - count, panOffset)));
    const start = Math.max(0, end - count);
    return { start, end };
  }, [candles.length, visibleBars, panOffset]);

  const signalMap = useMemo(() => {
    const m = new Map<number, QuantSuperChartSignalMarker>();
    for (const s of signals) m.set(s.index, s);
    return m;
  }, [signals]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !candles.length) return;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const W = size.width;
    const H = size.height;
    const rightAxisW = 74;
    const bottomAxisH = 24;
    const volHeight = 56;
    const chartLeft = 10;
    const chartRight = W - rightAxisW;
    const chartTop = 16;
    const chartBottom = H - bottomAxisH - volHeight - 8;
    const plotW = Math.max(50, chartRight - chartLeft);
    const plotH = Math.max(80, chartBottom - chartTop);

    // Clear surface
    ctx.fillStyle = dark ? '#080E1E' : '#F8FAFC';
    ctx.fillRect(0, 0, W, H);

    const { start, end } = windowSlice;
    const slice = candles.slice(start, end);
    if (!slice.length) return;

    let minPx = Infinity;
    let maxPx = -Infinity;
    let maxVol = 1;

    for (let i = start; i < end; i++) {
      const c = candles[i]!;
      minPx = Math.min(minPx, c.low);
      maxPx = Math.max(maxPx, c.high);
      maxVol = Math.max(maxVol, c.volume);
      if (showBands) {
        const bu = overlays.bbUpper[i];
        const bl = overlays.bbLower[i];
        if (bu) maxPx = Math.max(maxPx, bu);
        if (bl) minPx = Math.min(minPx, bl);
      }
    }

    if (activeTradeLevels) {
      minPx = Math.min(minPx, activeTradeLevels.stopLoss, activeTradeLevels.tp1, activeTradeLevels.tp2);
      maxPx = Math.max(maxPx, activeTradeLevels.stopLoss, activeTradeLevels.tp1, activeTradeLevels.tp2);
    }

    const pad = (maxPx - minPx) * 0.08 || maxPx * 0.01;
    minPx -= pad;
    maxPx += pad;
    const span = Math.max(1e-9, maxPx - minPx);
    const dec = priceDecimalsFor(slice[slice.length - 1]!.close);

    const yOf = (px: number) => chartTop + ((maxPx - px) / span) * plotH;
    const stepX = plotW / slice.length;
    const xOf = (localIdx: number) => chartLeft + (localIdx + 0.5) * stepX;

    // Subtle institutional grid
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)';
    ctx.lineWidth = 1;
    const gridRows = 6;
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.78)' : 'rgba(71, 85, 105, 0.85)';

    for (let g = 0; g <= gridRows; g++) {
      const y = chartTop + (plotH / gridRows) * g;
      const px = maxPx - (span / gridRows) * g;
      ctx.beginPath();
      ctx.moveTo(chartLeft, y);
      ctx.lineTo(chartRight, y);
      ctx.stroke();
      ctx.fillText(px.toFixed(dec), chartRight + 6, y + 3.5);
    }

    // Bollinger Squeeze Envelope Fill
    if (showBands) {
      ctx.beginPath();
      let started = false;
      for (let k = 0; k < slice.length; k++) {
        const u = overlays.bbUpper[start + k];
        if (u === null || u === undefined) continue;
        const x = xOf(k);
        const y = yOf(u);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      for (let k = slice.length - 1; k >= 0; k--) {
        const l = overlays.bbLower[start + k];
        if (l === null || l === undefined) continue;
        ctx.lineTo(xOf(k), yOf(l));
      }
      if (started) {
        ctx.closePath();
        ctx.fillStyle = dark ? 'rgba(99, 102, 241, 0.065)' : 'rgba(59, 130, 246, 0.06)';
        ctx.fill();
      }
    }

    // Helper for smooth line series
    const drawSeries = (arr: Array<number | null>, color: string, width = 1.6, dashed = false) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let pen = false;
      for (let k = 0; k < slice.length; k++) {
        const v = arr[start + k];
        if (v === null || v === undefined || !Number.isFinite(v)) {
          pen = false;
          continue;
        }
        const x = xOf(k);
        const y = yOf(v);
        if (!pen) {
          ctx.moveTo(x, y);
          pen = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    if (showBands) {
      drawSeries(overlays.bbUpper, dark ? 'rgba(139, 92, 246, 0.42)' : 'rgba(124, 58, 237, 0.38)', 1.1, true);
      drawSeries(overlays.bbLower, dark ? 'rgba(139, 92, 246, 0.42)' : 'rgba(124, 58, 237, 0.38)', 1.1, true);
    }
    if (showVwap) {
      drawSeries(overlays.vwap, '#F59E0B', 1.5, true);
    }
    if (showAlmaHma) {
      drawSeries(overlays.alma21, '#38BDF8', 1.9, false);
      drawSeries(overlays.hma34, '#A855F7', 1.8, false);
    }

    // Volume histogram + Candlesticks
    const volBottom = H - bottomAxisH;
    const candleW = Math.max(2.2, Math.min(12, stepX * 0.68));

    for (let k = 0; k < slice.length; k++) {
      const c = slice[k]!;
      const x = xOf(k);
      const bull = c.close >= c.open;
      const color = bull ? '#10B981' : '#F43F5E';

      // Volume bar
      const vh = (c.volume / maxVol) * (volHeight - 6);
      ctx.fillStyle = bull ? 'rgba(16, 185, 129, 0.24)' : 'rgba(244, 63, 94, 0.24)';
      ctx.fillRect(x - candleW / 2, volBottom - vh, candleW, vh);

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, yOf(c.high));
      ctx.lineTo(x, yOf(c.low));
      ctx.stroke();

      // Body
      const yOpen = yOf(c.open);
      const yClose = yOf(c.close);
      const top = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - candleW / 2, top, candleW, bodyH);

      // Causal Quant Signal Markers
      if (showSignals) {
        const sig = signalMap.get(start + k);
        if (sig) {
          const isLong = sig.direction === 'LONG';
          const markerY = isLong ? yOf(c.low) + 14 : yOf(c.high) - 14;
          ctx.save();
          ctx.fillStyle = isLong ? '#10B981' : '#F43F5E';
          ctx.beginPath();
          if (isLong) {
            ctx.moveTo(x, markerY - 8);
            ctx.lineTo(x - 6, markerY + 3);
            ctx.lineTo(x + 6, markerY + 3);
          } else {
            ctx.moveTo(x, markerY + 8);
            ctx.lineTo(x - 6, markerY - 3);
            ctx.lineTo(x + 6, markerY - 3);
          }
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // Active Strategy Level Lines (Entry, SL, TP1, TP2)
    if (activeTradeLevels) {
      const drawLevel = (px: number, label: string, hex: string) => {
        if (px < minPx || px > maxPx) return;
        const y = yOf(px);
        ctx.save();
        ctx.strokeStyle = hex;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(chartLeft, y);
        ctx.lineTo(chartRight, y);
        ctx.stroke();

        ctx.fillStyle = hex;
        ctx.fillRect(chartRight, y - 9, rightAxisW - 2, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 9.5px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(px.toFixed(dec), chartRight + 4, y + 3.5);

        ctx.fillStyle = hex;
        ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
        ctx.fillText(label, chartLeft + 8, y - 4);
        ctx.restore();
      };

      drawLevel(activeTradeLevels.entry, `ENTRY (${activeTradeLevels.direction})`, '#3B82F6');
      drawLevel(activeTradeLevels.stopLoss, 'STOP LOSS', '#F43F5E');
      drawLevel(activeTradeLevels.tp1, 'TP1 (BE Lock)', '#10B981');
      drawLevel(activeTradeLevels.tp2, 'TP2', '#059669');
    }

    // Live Price Line
    const lastCandle = candles[candles.length - 1]!;
    if (lastCandle.close >= minPx && lastCandle.close <= maxPx) {
      const yLast = yOf(lastCandle.close);
      ctx.save();
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(chartLeft, yLast);
      ctx.lineTo(chartRight, yLast);
      ctx.stroke();

      ctx.fillStyle = '#2563EB';
      ctx.fillRect(chartRight, yLast - 9.5, rightAxisW - 2, 19);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(lastCandle.close.toFixed(dec), chartRight + 4, yLast + 3.5);
      ctx.restore();
    }

    // Time Axis Labels
    ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.72)' : 'rgba(71, 85, 105, 0.8)';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
    const timeStep = Math.max(1, Math.floor(slice.length / 6));
    for (let k = 0; k < slice.length; k += timeStep) {
      const ts = slice[k]!.timestamp;
      const d = new Date(ts < 1e12 ? ts * 1000 : ts);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const label = `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
      ctx.fillText(label, Math.max(8, xOf(k) - 24), H - 7);
    }

    // Crosshair on Hover
    if (hoverIdx !== null && hoverIdx >= start && hoverIdx < end) {
      const local = hoverIdx - start;
      const hc = candles[hoverIdx]!;
      const hx = xOf(local);
      const hy = yOf(hc.close);
      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.3)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, chartTop);
      ctx.lineTo(hx, volBottom);
      ctx.moveTo(chartLeft, hy);
      ctx.lineTo(chartRight, hy);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    candles,
    overlays,
    size,
    windowSlice,
    dark,
    showAlmaHma,
    showVwap,
    showBands,
    showSignals,
    signalMap,
    activeTradeLevels,
    hoverIdx,
  ]);

  const inspectedIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < candles.length
      ? hoverIdx
      : candles.length - 1;
  const inspectedCandle = candles[inspectedIdx];
  const inspectedSig = signalMap.get(inspectedIdx);
  const pxDec = inspectedCandle ? priceDecimalsFor(inspectedCandle.close) : 2;

  return (
    <div ref={containerRef} className="w-full select-none">
      {/* Top Overlay Legend & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b hairline text-[11px]">
        <div className="flex flex-wrap items-center gap-2 num" dir="ltr">
          {inspectedCandle && (
            <>
              <span className="font-black text-main">{symbol}</span>
              <span className="text-dim">O: <b className="text-main">{inspectedCandle.open.toFixed(pxDec)}</b></span>
              <span className="text-dim">H: <b className="text-emerald-500">{inspectedCandle.high.toFixed(pxDec)}</b></span>
              <span className="text-dim">L: <b className="text-rose-500">{inspectedCandle.low.toFixed(pxDec)}</b></span>
              <span className="text-dim">C: <b className="text-blue-500">{inspectedCandle.close.toFixed(pxDec)}</b></span>
            </>
          )}
          {inspectedSig && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-extrabold ${
                inspectedSig.direction === 'LONG'
                  ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-500 border border-rose-500/30'
              }`}
            >
              {inspectedSig.direction === 'LONG' ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
              {inspectedSig.direction} · {inspectedSig.confidence}%
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAlmaHma((v) => !v)}
            className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border transition cursor-pointer ${
              showAlmaHma
                ? 'bg-sky-500/15 border-sky-500/35 text-sky-500'
                : 'surface-soft border-transparent text-dim'
            }`}
          >
            ALMA21 × HMA34
          </button>
          <button
            type="button"
            onClick={() => setShowVwap((v) => !v)}
            className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border transition cursor-pointer ${
              showVwap
                ? 'bg-amber-500/15 border-amber-500/35 text-amber-500'
                : 'surface-soft border-transparent text-dim'
            }`}
          >
            VWAP
          </button>
          <button
            type="button"
            onClick={() => setShowBands((v) => !v)}
            className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border transition cursor-pointer ${
              showBands
                ? 'bg-violet-500/15 border-violet-500/35 text-violet-500'
                : 'surface-soft border-transparent text-dim'
            }`}
          >
            {isFa ? 'باند اسکوئیز' : 'Squeeze Bands'}
          </button>
          <button
            type="button"
            onClick={() => setShowSignals((v) => !v)}
            className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border transition cursor-pointer ${
              showSignals
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-500'
                : 'surface-soft border-transparent text-dim'
            }`}
          >
            {isFa ? 'سیگنال‌ها' : 'Signals'}
          </button>

          <div className="flex items-center gap-0.5 ms-1">
            <button
              type="button"
              title={isFa ? 'بزرگ‌نمایی' : 'Zoom In'}
              onClick={() => setVisibleBars((b) => Math.max(36, Math.round(b * 0.78)))}
              className="w-6 h-6 rounded-lg surface-soft grid place-items-center text-sub hover:text-main cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={isFa ? 'کوچک‌نمایی' : 'Zoom Out'}
              onClick={() => setVisibleBars((b) => Math.min(240, Math.round(b * 1.28)))}
              className="w-6 h-6 rounded-lg surface-soft grid place-items-center text-sub hover:text-main cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={isFa ? 'بازنشانی نما' : 'Reset View'}
              onClick={() => {
                setVisibleBars(110);
                setPanOffset(0);
              }}
              className="w-6 h-6 rounded-lg surface-soft grid place-items-center text-sub hover:text-main cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Canvas */}
      <div className="relative overflow-hidden rounded-b-2xl">
        <canvas
          ref={canvasRef}
          style={{ width: `${size.width}px`, height: `${size.height}px` }}
          className="block cursor-crosshair touch-none"
          onMouseDown={(e) => {
            dragRef.current = {
              dragging: true,
              startX: e.clientX,
              startOffset: panOffset,
            };
          }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = e.clientX - rect.left - 10;
            const plotW = Math.max(50, size.width - 84);
            const count = Math.max(1, windowSlice.end - windowSlice.start);
            if (dragRef.current.dragging) {
              const dx = e.clientX - dragRef.current.startX;
              const barsShift = Math.round((dx / plotW) * count);
              setPanOffset(Math.max(0, Math.min(candles.length - count, dragRef.current.startOffset + barsShift)));
            }
            const localIdx = Math.floor((relX / plotW) * count);
            if (localIdx >= 0 && localIdx < count) {
              setHoverIdx(windowSlice.start + localIdx);
            } else {
              setHoverIdx(null);
            }
          }}
          onMouseUp={() => {
            dragRef.current.dragging = false;
          }}
          onMouseLeave={() => {
            dragRef.current.dragging = false;
            setHoverIdx(null);
          }}
          onWheel={(e) => {
            e.preventDefault();
            if (e.deltaY < 0) setVisibleBars((b) => Math.max(36, Math.round(b * 0.88)));
            else setVisibleBars((b) => Math.min(240, Math.round(b * 1.14)));
          }}
        />
      </div>
    </div>
  );
};
