import type { Timeframe } from '@dollarino/core';

export interface MultiPaneConfig {
  id: string;
  symbol: string;
  timeframe: Timeframe;
}

export type TerminalLayoutMode = '1x1' | '2x1' | '2x2';

export interface RestoredTerminalSession {
  layoutMode: TerminalLayoutMode;
  panes: MultiPaneConfig[];
  activePaneId: string;
  symbol: string;
  timeframe: Timeframe;
}

const VALID_TIMEFRAMES: ReadonlySet<string> = new Set(['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d', '1w']);
const PANES_STORAGE_KEY = 'dollarino.multichart.panes.v1';
const ACTIVE_PANE_STORAGE_KEY = 'dollarino.multichart.active.v1';
const LAYOUT_STORAGE_KEY = 'dollarino.terminal.layout.v1';
const SELECTION_STORAGE_KEY = 'dollarino.terminal.selection.v1';

function sanitizeSymbol(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{3,24}$/.test(cleaned)) return fallback;
  return cleaned;
}

function sanitizeTimeframe(raw: unknown, fallback: Timeframe): Timeframe {
  return typeof raw === 'string' && VALID_TIMEFRAMES.has(raw) ? (raw as Timeframe) : fallback;
}

export function buildDefaultMultiPanes(primarySymbol: string, primaryTimeframe: Timeframe): MultiPaneConfig[] {
  const cleanPrimary = sanitizeSymbol(primarySymbol, 'BTCUSDT');
  const cleanTf = sanitizeTimeframe(primaryTimeframe, '15m');
  return [
    { id: 'p1', symbol: cleanPrimary, timeframe: cleanTf },
    { id: 'p2', symbol: cleanPrimary === 'ETHUSDT' ? 'BTCUSDT' : 'ETHUSDT', timeframe: '1h' },
    { id: 'p3', symbol: cleanPrimary === 'SOLUSDT' ? 'XRPUSDT' : 'SOLUSDT', timeframe: '15m' },
    { id: 'p4', symbol: cleanPrimary === 'BNBUSDT' ? 'ADAUSDT' : 'BNBUSDT', timeframe: '4h' },
  ];
}

export function loadSavedMultiPanes(primarySymbol: string, primaryTimeframe: Timeframe): MultiPaneConfig[] {
  const fallback = buildDefaultMultiPanes(primarySymbol, primaryTimeframe);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(PANES_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return fallback;
    return fallback.map((def, idx) => {
      const item = parsed[idx] as Partial<MultiPaneConfig> | undefined;
      if (!item || typeof item !== 'object') return def;
      return {
        id: def.id,
        symbol: sanitizeSymbol(item.symbol, def.symbol),
        timeframe: sanitizeTimeframe(item.timeframe, def.timeframe),
      };
    });
  } catch {
    return fallback;
  }
}

export function saveMultiPanes(panes: MultiPaneConfig[], activePaneId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PANES_STORAGE_KEY, JSON.stringify(panes));
    if (activePaneId) {
      window.localStorage.setItem(ACTIVE_PANE_STORAGE_KEY, activePaneId);
      const activePane = panes.find((p) => p.id === activePaneId) ?? panes[0];
      if (activePane) {
        saveTerminalSingleSelection(activePane.symbol, activePane.timeframe);
      }
    }
  } catch {
    /* ignore storage limits */
  }
}

export function loadSavedActivePaneId(): string {
  if (typeof window === 'undefined') return 'p1';
  try {
    const saved = window.localStorage.getItem(ACTIVE_PANE_STORAGE_KEY);
    return saved && /^p[1-4]$/.test(saved) ? saved : 'p1';
  } catch {
    return 'p1';
  }
}

export function loadSavedTerminalLayoutMode(): TerminalLayoutMode {
  if (typeof window === 'undefined') return '1x1';
  try {
    const saved = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    return saved === '2x1' || saved === '2x2' || saved === '1x1' ? saved : '1x1';
  } catch {
    return '1x1';
  }
}

export function saveTerminalLayoutMode(mode: TerminalLayoutMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
}

export function saveTerminalSingleSelection(symbol: string, timeframe: Timeframe): void {
  if (typeof window === 'undefined') return;
  try {
    const cleanSym = sanitizeSymbol(symbol, 'BTCUSDT');
    const cleanTf = sanitizeTimeframe(timeframe, '15m');
    window.localStorage.setItem(
      SELECTION_STORAGE_KEY,
      JSON.stringify({ symbol: cleanSym, timeframe: cleanTf })
    );
  } catch {
    /* ignore */
  }
}

export function restoreTerminalSessionState(
  fallbackSymbol = 'BTCUSDT',
  fallbackTimeframe: Timeframe = '15m'
): RestoredTerminalSession {
  const cleanSym = sanitizeSymbol(fallbackSymbol, 'BTCUSDT');
  const cleanTf = sanitizeTimeframe(fallbackTimeframe, '15m');
  const layoutMode = loadSavedTerminalLayoutMode();
  const panes = loadSavedMultiPanes(cleanSym, cleanTf);
  const rawActivePaneId = loadSavedActivePaneId();
  const visibleLimit = layoutMode === '2x1' ? 2 : 4;
  const visiblePanes = panes.slice(0, visibleLimit);
  const activePane = visiblePanes.find((p) => p.id === rawActivePaneId) ?? visiblePanes[0] ?? panes[0];

  if (layoutMode !== '1x1' && activePane) {
    return {
      layoutMode,
      panes,
      activePaneId: activePane.id,
      symbol: activePane.symbol,
      timeframe: activePane.timeframe,
    };
  }

  let singleSymbol = cleanSym;
  let singleTf = cleanTf;
  if (typeof window !== 'undefined') {
    try {
      const rawSel = window.localStorage.getItem(SELECTION_STORAGE_KEY);
      if (rawSel) {
        const parsed = JSON.parse(rawSel) as { symbol?: unknown; timeframe?: unknown } | null;
        if (parsed && typeof parsed === 'object') {
          singleSymbol = sanitizeSymbol(parsed.symbol, cleanSym);
          singleTf = sanitizeTimeframe(parsed.timeframe, cleanTf);
        }
      }
    } catch {
      /* fallback cleanly */
    }
  }

  return {
    layoutMode,
    panes,
    activePaneId: activePane?.id ?? 'p1',
    symbol: singleSymbol,
    timeframe: singleTf,
  };
}

export function reconcileExternalMultiChartSync(
  panes: MultiPaneConfig[],
  activePaneId: string,
  change: {
    symbolChanged: boolean;
    tfChanged: boolean;
    nextSymbol: string;
    nextTimeframe: Timeframe;
    visibleCount?: number;
  }
): { panes: MultiPaneConfig[]; activePaneId: string; syncedTimeframe?: Timeframe } {
  if (!change.symbolChanged && !change.tfChanged) {
    return { panes, activePaneId };
  }

  const limit = change.visibleCount && change.visibleCount > 0 ? change.visibleCount : panes.length;
  const visiblePanes = panes.slice(0, limit);
  let targetId = visiblePanes.some((p) => p.id === activePaneId)
    ? activePaneId
    : visiblePanes[0]?.id ?? activePaneId;

  let syncedTimeframe: Timeframe | undefined;
  if (change.symbolChanged) {
    const matched = visiblePanes.find((p) => p.symbol === change.nextSymbol);
    if (matched) {
      targetId = matched.id;
      if (!change.tfChanged) {
        syncedTimeframe = matched.timeframe;
      }
    }
  }

  const nextPanes = panes.map((p) => {
    if (p.id !== targetId) return p;
    // If we switched active pane to an existing pane via symbol-only change (e.g., watchlist click),
    // preserve that pane's own saved timeframe instead of overwriting it!
    const nextTf = change.tfChanged ? change.nextTimeframe : p.timeframe;
    return {
      ...p,
      symbol: change.symbolChanged ? change.nextSymbol : p.symbol,
      timeframe: nextTf,
    };
  });

  return { panes: nextPanes, activePaneId: targetId, syncedTimeframe };
}
