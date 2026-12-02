import { useEffect, useRef, useState } from 'react';
import { Columns2, LayoutGrid, Maximize2, RefreshCw, Square } from 'lucide-react';
import type { Candle, Timeframe } from '@dollarino/core';
import { apiFetch } from '../../lib/api';
import type { Lang } from '../../lib/i18n';
import {
  reconcileExternalMultiChartSync,
  restoreTerminalSessionState,
  saveMultiPanes,
  type MultiPaneConfig,
} from '../../lib/multichart-state';
import { CandlestickChart } from '../CandlestickChart';
import { CoinIcon } from '../CoinIcon';
import { SymbolPicker, type ExchangeMarket } from '../SymbolPickerModal';

interface PaneOverview {
  candles: Candle[];
  market24h?: {
    lastPrice?: string;
    changePct24h?: string;
  };
  indicators?: {
    ema20?: Array<{ time: number; value: number }>;
    ema50?: Array<{ time: number; value: number }>;
  };
}

const MULTI_TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'];

function MultiPaneCell({
  lang,
  pane,
  markets,
  isActiveSymbol,
  height,
  onSelectSymbol,
  onUpdatePane,
}: {
  lang: Lang;
  pane: MultiPaneConfig;
  markets: ExchangeMarket[];
  isActiveSymbol: boolean;
  height: number;
  onSelectSymbol: (sym: string) => void;
  onUpdatePane: (next: MultiPaneConfig) => void;
}) {
  const isFa = lang === 'fa';
  const [data, setData] = useState<PaneOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const load = async () => {
      const ov = await apiFetch<PaneOverview>(
        `/api/trading/market/overview?symbol=${pane.symbol}&timeframe=${pane.timeframe}`
      ).catch(() => null);
      if (alive) {
        if (ov) setData(ov);
        setLoading(false);
      }
    };
    void load();
    const iv = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void load();
    }, 35_000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [pane.symbol, pane.timeframe]);

  const px = Number(data?.market24h?.lastPrice || 0);
  const chg = Number(data?.market24h?.changePct24h || 0);

  return (
    <div
      data-testid={`multichart-pane-${pane.id}`}
      data-pane-id={pane.id}
      data-pane-symbol={pane.symbol}
      data-pane-tf={pane.timeframe}
      data-pane-active={isActiveSymbol ? 'true' : 'false'}
      onClick={() => onSelectSymbol(pane.symbol)}
      className={`rounded-2xl border p-2.5 space-y-2 transition cursor-pointer ${
        isActiveSymbol
          ? 'border-[var(--gold)] bg-[var(--soft)]/80 shadow-md'
          : 'hairline bg-[var(--soft)]/45 hover:border-[var(--gold)]/50'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <SymbolPicker
            lang={lang}
            compact
            provider="paper"
            markets={markets}
            value={pane.symbol}
            onChange={(sym) => onUpdatePane({ ...pane, symbol: sym })}
          />
          <select
            value={pane.timeframe}
            onChange={(e) => onUpdatePane({ ...pane, timeframe: e.target.value as Timeframe })}
            className="field py-1 px-2 text-[11px] font-num font-bold"
          >
            {MULTI_TIMEFRAMES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {px > 0 && (
            <span dir="ltr" className={`font-num font-black ${chg >= 0 ? 'text-jade' : 'text-loss'}`}>
              ${px >= 1000 ? px.toLocaleString('en-US', { maximumFractionDigits: 2 }) : px.toFixed(4)} ({chg >= 0 ? '+' : ''}
              {chg.toFixed(2)}%)
            </span>
          )}
          <button
            type="button"
            onClick={() => onSelectSymbol(pane.symbol)}
            className={`px-2 py-0.5 rounded-lg text-[10px] font-black inline-flex items-center gap-1 ${
              isActiveSymbol ? 'btn-gold' : 'surface-soft text-dim hover:text-main'
            }`}
          >
            <CoinIcon symbol={pane.symbol} size={12} />
            <span>{isActiveSymbol ? (isFa ? 'فعال' : 'Active') : isFa ? 'انتخاب' : 'Trade'}</span>
          </button>
        </div>
      </div>

      {data?.candles?.length ? (
        <CandlestickChart
          candles={data.candles}
          overlays={data.indicators}
          showVolume
          height={height}
        />
      ) : (
        <div style={{ height }} className="grid place-items-center text-xs text-dim">
          {loading ? <RefreshCw className="w-4 h-4 animate-spin text-[var(--gold)]" /> : 'No candles'}
        </div>
      )}
    </div>
  );
}

export function MultiChartGrid({
  lang,
  primarySymbol,
  primaryTimeframe,
  layoutMode,
  markets,
  onSelectSymbol,
  onSelectPane,
  onChangeLayoutMode,
}: {
  lang: Lang;
  primarySymbol: string;
  primaryTimeframe: Timeframe;
  layoutMode: '2x1' | '2x2';
  markets: ExchangeMarket[];
  onSelectSymbol: (sym: string) => void;
  onSelectPane?: (sym: string, tf: Timeframe) => void;
  onChangeLayoutMode: (m: '1x1' | '2x1' | '2x2') => void;
}) {
  const isFa = lang === 'fa';
  const [activePaneId, setActivePaneId] = useState<string>(() =>
    restoreTerminalSessionState(primarySymbol, primaryTimeframe).activePaneId
  );
  const [panes, setPanes] = useState<MultiPaneConfig[]>(() =>
    restoreTerminalSessionState(primarySymbol, primaryTimeframe).panes
  );
  const lastExternalRef = useRef<{ symbol: string; timeframe: Timeframe }>({
    symbol: primarySymbol,
    timeframe: primaryTimeframe,
  });
  const pendingInternalSyncRef = useRef<{ symbol: string; timeframe: Timeframe } | null>(null);
  const visibleCount = layoutMode === '2x1' ? 2 : 4;
  const visiblePanes = panes.slice(0, visibleCount);
  const resolvedActivePaneId = visiblePanes.some((p) => p.id === activePaneId)
    ? activePaneId
    : visiblePanes[0]?.id ?? 'p1';

  useEffect(() => {
    if (resolvedActivePaneId !== activePaneId) {
      setActivePaneId(resolvedActivePaneId);
      const nextActive = visiblePanes.find((p) => p.id === resolvedActivePaneId);
      if (nextActive) {
        pendingInternalSyncRef.current = { symbol: nextActive.symbol, timeframe: nextActive.timeframe };
        if (onSelectPane) onSelectPane(nextActive.symbol, nextActive.timeframe);
        else onSelectSymbol(nextActive.symbol);
      }
      return;
    }
    saveMultiPanes(panes, resolvedActivePaneId);
  }, [panes, activePaneId, resolvedActivePaneId, visiblePanes, onSelectPane, onSelectSymbol]);

  useEffect(() => {
    const prevExt = lastExternalRef.current;
    const symbolChanged = prevExt.symbol !== primarySymbol;
    const tfChanged = prevExt.timeframe !== primaryTimeframe;
    lastExternalRef.current = { symbol: primarySymbol, timeframe: primaryTimeframe };
    if (!symbolChanged && !tfChanged) return;

    const pending = pendingInternalSyncRef.current;
    if (pending && pending.symbol === primarySymbol && pending.timeframe === primaryTimeframe) {
      pendingInternalSyncRef.current = null;
      return;
    }
    pendingInternalSyncRef.current = null;

    const reconciled = reconcileExternalMultiChartSync(panes, resolvedActivePaneId, {
      symbolChanged,
      tfChanged,
      nextSymbol: primarySymbol,
      nextTimeframe: primaryTimeframe,
      visibleCount,
    });
    if (reconciled.activePaneId !== resolvedActivePaneId) {
      setActivePaneId(reconciled.activePaneId);
    }
    setPanes(reconciled.panes);
    if (reconciled.syncedTimeframe && reconciled.syncedTimeframe !== primaryTimeframe && onSelectPane) {
      pendingInternalSyncRef.current = { symbol: primarySymbol, timeframe: reconciled.syncedTimeframe };
      onSelectPane(primarySymbol, reconciled.syncedTimeframe);
    }
  }, [primarySymbol, primaryTimeframe, resolvedActivePaneId, visibleCount]);

  const handleSelectCell = (pane: MultiPaneConfig) => {
    pendingInternalSyncRef.current = { symbol: pane.symbol, timeframe: pane.timeframe };
    setActivePaneId(pane.id);
    if (onSelectPane) {
      onSelectPane(pane.symbol, pane.timeframe);
    } else {
      onSelectSymbol(pane.symbol);
    }
  };

  return (
    <div className="space-y-3">
      <div className="surface-soft border hairline rounded-2xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-bold text-main">
          <LayoutGrid className="w-4 h-4 text-[var(--gold)]" />
          <span>
            {isFa
              ? `حالت چندچارت همزمان (${layoutMode === '2x1' ? '۲ چارت' : '۴ چارت'}) — کلیک روی هر چارت، نماد فرم سفارش را تغییر می‌دهد`
              : `Multi-Chart Sync View (${layoutMode}) — click any pane to sync Order Ticket`}
          </span>
        </div>

        <div className="flex items-center gap-1 bg-[var(--panel)] p-0.5 rounded-xl border hairline">
          {[
            { id: '1x1' as const, label: '1×1', icon: Square },
            { id: '2x1' as const, label: '2×1', icon: Columns2 },
            { id: '2x2' as const, label: '2×2', icon: LayoutGrid },
          ].map((ly) => {
            const Icon = ly.icon;
            return (
              <button
                key={ly.id}
                type="button"
                onClick={() => onChangeLayoutMode(ly.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-num font-bold inline-flex items-center gap-1 transition ${
                  layoutMode === ly.id ? 'btn-gold' : 'text-dim hover:text-main'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{ly.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onChangeLayoutMode('1x1')}
            className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-brand hover:underline inline-flex items-center gap-1"
          >
            <Maximize2 className="w-3 h-3" />
            <span>{isFa ? 'بازگشت به تک‌چارت کامل' : 'Single Superchart'}</span>
          </button>
        </div>
      </div>

      <div className={`grid gap-3 ${layoutMode === '2x1' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 lg:grid-cols-2'}`}>
        {visiblePanes.map((pane, idx) => (
          <MultiPaneCell
            key={pane.id}
            lang={lang}
            pane={pane}
            markets={markets}
            isActiveSymbol={pane.id === resolvedActivePaneId}
            height={layoutMode === '2x1' ? 400 : 270}
            onSelectSymbol={() => handleSelectCell(pane)}
            onUpdatePane={(next) => {
              const isCurrentActive = pane.id === resolvedActivePaneId;
              setActivePaneId(pane.id);
              setPanes((prev) => prev.map((item, i) => (i === idx ? next : item)));
              if (isCurrentActive || next.symbol !== pane.symbol || next.timeframe !== pane.timeframe) {
                pendingInternalSyncRef.current = { symbol: next.symbol, timeframe: next.timeframe };
                if (onSelectPane) onSelectPane(next.symbol, next.timeframe);
                else if (next.symbol !== pane.symbol) onSelectSymbol(next.symbol);
              }
            }}
          />
        ))}
      </div>
    </div>
  );
}
