import type { Env } from '../env.js';
import {
  isPaperCopyPositionRow,
  isPaperDexTradeRow,
  isSniperDexTradeRow,
  round2,
  type PortfolioEngineMode,
} from './portfolio-accounting.js';

export type ReportPeriod = '24H' | '7D' | '30D' | '90D' | 'ALL';
export type ReportModeFilter = 'PAPER' | 'LIVE' | 'ALL';
export type ReportEngineFilter = 'ALL' | PortfolioEngineMode;
export type ReportStatusFilter = 'CLOSED' | 'OPEN' | 'ALL';

export interface TradeReportFilters {
  mode: ReportModeFilter;
  engine: ReportEngineFilter;
  period: ReportPeriod;
  status: ReportStatusFilter;
  symbol?: string;
  direction?: 'ALL' | 'LONG' | 'SHORT';
  limit?: number;
}

export interface NormalizedReportTrade {
  id: string;
  engine: PortfolioEngineMode;
  engineLabelFa: string;
  engineLabelEn: string;
  mode: 'PAPER' | 'LIVE';
  symbol: string;
  direction: 'LONG' | 'SHORT';
  leverage: number;
  status: 'OPEN' | 'CLOSED' | 'PENDING';
  entryPrice: number;
  exitPrice: number | null;
  stopLoss: number | null;
  tp1: number | null;
  marginUsd: number;
  notionalUsd: number;
  grossPnlUsd: number;
  feesUsd: number;
  netPnlUsd: number;
  roePct: number;
  rMultiple: number | null;
  exitReason: string | null;
  strategyKey: string | null;
  openedAt: string;
  closedAt: string | null;
  durationMinutes: number | null;
}

export interface EngineBreakdownRow {
  engine: PortfolioEngineMode;
  labelFa: string;
  labelEn: string;
  trades: number;
  openCount: number;
  wins: number;
  losses: number;
  winRatePct: number;
  volumeUsd: number;
  grossPnlUsd: number;
  feesUsd: number;
  netPnlUsd: number;
}

export interface AssetBreakdownRow {
  symbol: string;
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  volumeUsd: number;
  feesUsd: number;
  netPnlUsd: number;
}

export interface ExitReasonBreakdownRow {
  reason: string;
  count: number;
  wins: number;
  netPnlUsd: number;
}

export interface DailyReportRow {
  date: string;
  trades: number;
  wins: number;
  grossPnlUsd: number;
  feesUsd: number;
  netPnlUsd: number;
  cumulativeNetPnlUsd: number;
}

export interface ComprehensiveTradeReport {
  generatedAt: string;
  filters: TradeReportFilters;
  summary: {
    totalClosedTrades: number;
    openTradesCount: number;
    wins: number;
    losses: number;
    breakeven: number;
    winRatePct: number;
    grossProfitUsd: number;
    grossLossUsd: number;
    totalFeesUsd: number;
    serverFeeAccruedOrPaidUsd: number;
    netPnlUsd: number;
    profitFactor: number;
    expectancyUsd: number;
    payoffRatio: number;
    avgWinUsd: number;
    avgLossUsd: number;
    bestTradeUsd: number;
    worstTradeUsd: number;
    maxConsecutiveWins: number;
    maxConsecutiveLosses: number;
    avgHoldMinutes: number;
    avgRMultiple: number | null;
    maxDrawdownUsd: number;
    maxDrawdownPct: number;
    sharpeEstimate: number;
    totalVolumeUsd: number;
    longCount: number;
    longWins: number;
    longNetPnlUsd: number;
    shortCount: number;
    shortWins: number;
    shortNetPnlUsd: number;
  };
  byEngine: EngineBreakdownRow[];
  byAsset: AssetBreakdownRow[];
  byExitReason: ExitReasonBreakdownRow[];
  dailySeries: DailyReportRow[];
  trades: NormalizedReportTrade[];
}

function parseIsoMs(raw: string | null | undefined): number {
  if (!raw) return NaN;
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  return Date.parse(normalized);
}

function periodCutoffIso(period: ReportPeriod): string | null {
  const days =
    period === '24H' ? 1 : period === '7D' ? 7 : period === '30D' ? 30 : period === '90D' ? 90 : 0;
  if (!days) return null;
  return new Date(Date.now() - days * 86_400_000).toISOString().replace('T', ' ').slice(0, 19);
}

const ENGINE_LABELS: Record<PortfolioEngineMode, { fa: string; en: string }> = {
  futures: { fa: 'فیوچرز / Perp', en: 'Futures / Perp' },
  spot: { fa: 'اسپات (Spot)', en: 'Spot' },
  dex: { fa: 'سواپ و توکن DEX', en: 'DEX Token Swaps' },
  sniper: { fa: 'اسنایپر میم‌کوین', en: 'Meme & Listing Sniper' },
  copy: { fa: 'کپی‌ترید هوشمند', en: 'Smart Copy Trade' },
};

export async function buildComprehensiveTradeReport(
  env: Env,
  userId: string,
  rawFilters?: Partial<TradeReportFilters>
): Promise<ComprehensiveTradeReport> {
  const mode: ReportModeFilter =
    rawFilters?.mode === 'LIVE' || rawFilters?.mode === 'ALL' ? rawFilters.mode : 'PAPER';
  const engine: ReportEngineFilter =
    rawFilters?.engine === 'futures' ||
    rawFilters?.engine === 'spot' ||
    rawFilters?.engine === 'dex' ||
    rawFilters?.engine === 'sniper' ||
    rawFilters?.engine === 'copy'
      ? rawFilters.engine
      : 'ALL';
  const period: ReportPeriod =
    rawFilters?.period === '24H' ||
    rawFilters?.period === '7D' ||
    rawFilters?.period === '30D' ||
    rawFilters?.period === '90D'
      ? rawFilters.period
      : 'ALL';
  const status: ReportStatusFilter =
    rawFilters?.status === 'OPEN' || rawFilters?.status === 'ALL' ? rawFilters.status : 'CLOSED';
  const symbolFilter = String(rawFilters?.symbol || '')
    .trim()
    .toUpperCase();
  const directionFilter: 'ALL' | 'LONG' | 'SHORT' =
    rawFilters?.direction === 'LONG' || rawFilters?.direction === 'SHORT'
      ? rawFilters.direction
      : 'ALL';
  const maxRows = Math.max(20, Math.min(500, Number(rawFilters?.limit || 300)));
  const cutoff = periodCutoffIso(period);

  interface CexRow {
    id: string;
    mode: string;
    market_type: string | null;
    symbol: string;
    strategy_key: string | null;
    engine_label: string | null;
    direction: string;
    status: string;
    entry_price: string;
    exit_price: string | null;
    initial_quantity: string;
    remaining_quantity: string;
    leverage: number;
    margin_used: string;
    initial_stop_loss: string | null;
    current_stop_loss: string | null;
    tp1: string | null;
    realized_pnl: string | null;
    fees_paid: string | null;
    exit_reason: string | null;
    opened_at: string;
    closed_at: string | null;
  }

  interface DexRow {
    id: string;
    chain_id: string;
    dex_id: string | null;
    token_symbol: string;
    direction: string;
    amount_usd: number;
    entry_price_usd: number;
    exit_price_usd: number | null;
    stop_loss_usd: number | null;
    tp1_usd: number | null;
    status: string;
    tx_hash: string | null;
    note: string | null;
    realized_pnl_usd: number;
    opened_at: string;
    closed_at: string | null;
  }

  interface CopyRow {
    id: string;
    trader_label: string | null;
    execution_mode: string;
    token_symbol: string;
    direction: string;
    margin_usd: number;
    entry_price_usd: number;
    current_price_usd: number;
    pnl_usd: number;
    status: string;
    tx_hash: string | null;
    ai_guard_note: string | null;
    opened_at: string;
    closed_at: string | null;
  }

  interface PerpRow {
    id: string;
    venue: string;
    symbol: string;
    side: string;
    leverage: number;
    margin_usd: number;
    entry_price: number;
    exit_price: number | null;
    tp_price: number | null;
    sl_price: number | null;
    pnl_usd: number | null;
    execution_kind: string;
    status: string;
    note: string | null;
    created_at: string;
    closed_at: string | null;
  }

  const [cexRes, dexRes, copyRes, perpRes, feeRow] = await Promise.all([
    env.DB.prepare(
      `SELECT id, mode, market_type, symbol, strategy_key, engine_label, direction, status,
              entry_price, exit_price, initial_quantity, remaining_quantity, leverage, margin_used,
              initial_stop_loss, current_stop_loss, tp1, realized_pnl, fees_paid, exit_reason, opened_at, closed_at
       FROM trades
       WHERE user_id = ?${mode !== 'ALL' ? ' AND mode = ?' : ''}
       ORDER BY COALESCE(closed_at, opened_at) DESC
       LIMIT 400`
    )
      .bind(...(mode !== 'ALL' ? [userId, mode] : [userId]))
      .all<CexRow>()
      .catch(() => ({ results: [] as CexRow[] })),
    env.DB.prepare(
      `SELECT id, chain_id, dex_id, token_symbol, direction, amount_usd, entry_price_usd, exit_price_usd,
              stop_loss_usd, tp1_usd, status, tx_hash, note, realized_pnl_usd, opened_at, closed_at
       FROM dex_trades
       WHERE user_id = ?
       ORDER BY COALESCE(closed_at, opened_at) DESC
       LIMIT 250`
    )
      .bind(userId)
      .all<DexRow>()
      .catch(() => ({ results: [] as DexRow[] })),
    env.DB.prepare(
      `SELECT id, trader_label, execution_mode, token_symbol, direction, margin_usd,
              entry_price_usd, current_price_usd, pnl_usd, status, tx_hash, ai_guard_note, opened_at, closed_at
       FROM copy_positions_v2
       WHERE user_id = ?
       ORDER BY COALESCE(closed_at, opened_at) DESC
       LIMIT 250`
    )
      .bind(userId)
      .all<CopyRow>()
      .catch(() => ({ results: [] as CopyRow[] })),
    env.DB.prepare(
      `SELECT id, venue, symbol, side, leverage, margin_usd, entry_price, exit_price, tp_price, sl_price,
              pnl_usd, execution_kind, status, note, created_at, closed_at
       FROM perp_dex_orders
       WHERE user_id = ?
       ORDER BY COALESCE(closed_at, created_at) DESC
       LIMIT 150`
    )
      .bind(userId)
      .all<PerpRow>()
      .catch(() => ({ results: [] as PerpRow[] })),
    env.DB.prepare(
      `SELECT COALESCE(SUM(fee_usd), 0) AS total_fee_usd
       FROM server_fee_ledger
       WHERE user_id = ? AND source IN ('PERP_LIVE', 'COPY_V2_LIVE', 'DEX_LIVE', 'SNIPER_LIVE')`
    )
      .bind(userId)
      .first<{ total_fee_usd: number }>()
      .catch(() => ({ total_fee_usd: 0 })),
  ]);

  const normalized: NormalizedReportTrade[] = [];

  for (const t of cexRes.results) {
    const isCopy = t.strategy_key === 'copy_trade' || /کپی|copy/i.test(String(t.engine_label || ''));
    const eng: PortfolioEngineMode = isCopy
      ? 'copy'
      : String(t.market_type || '').toUpperCase() === 'SPOT'
        ? 'spot'
        : 'futures';
    const entry = Number(t.entry_price || 0);
    const exit = t.exit_price ? Number(t.exit_price) : null;
    const margin = Math.max(0, Number(t.margin_used || 0));
    const lev = Math.max(1, Number(t.leverage || 1));
    const fees = Math.max(0, Number(t.fees_paid || 0));
    const netPnl = Number(t.realized_pnl || 0);
    const grossPnl = round2(netPnl + fees);
    const qty = Math.max(0, Number(t.initial_quantity || 0));
    const sl = Number(t.initial_stop_loss || t.current_stop_loss || 0);
    const riskUsd = entry > 0 && sl > 0 && qty > 0 ? Math.abs(entry - sl) * qty : 0;
    const rMultiple = t.status === 'CLOSED' && riskUsd > 0.01 ? round2(netPnl / riskUsd) : null;
    const openedMs = parseIsoMs(t.opened_at);
    const closedMs = parseIsoMs(t.closed_at);
    const durationMinutes =
      Number.isFinite(openedMs) && Number.isFinite(closedMs) && closedMs >= openedMs
        ? Math.round((closedMs - openedMs) / 60_000)
        : null;

    normalized.push({
      id: t.id,
      engine: eng,
      engineLabelFa: ENGINE_LABELS[eng].fa,
      engineLabelEn: ENGINE_LABELS[eng].en,
      mode: t.mode === 'LIVE' ? 'LIVE' : 'PAPER',
      symbol: t.symbol,
      direction: t.direction === 'SHORT' ? 'SHORT' : 'LONG',
      leverage: lev,
      status: t.status === 'OPEN' ? 'OPEN' : 'CLOSED',
      entryPrice: entry,
      exitPrice: exit,
      stopLoss: sl > 0 ? sl : null,
      tp1: t.tp1 ? Number(t.tp1) : null,
      marginUsd: round2(margin),
      notionalUsd: round2(margin * lev),
      grossPnlUsd: grossPnl,
      feesUsd: round2(fees),
      netPnlUsd: round2(netPnl),
      roePct: margin > 0 ? round2((netPnl / margin) * 100) : 0,
      rMultiple,
      exitReason: t.exit_reason || (t.status === 'CLOSED' ? 'CLOSED' : null),
      strategyKey: t.strategy_key || null,
      openedAt: t.opened_at,
      closedAt: t.closed_at,
      durationMinutes,
    });
  }

  for (const d of dexRes.results) {
    if (d.status === 'CANCELLED' || d.status === 'FAILED') continue;
    const rowMode: 'PAPER' | 'LIVE' = isPaperDexTradeRow(d) ? 'PAPER' : 'LIVE';
    if (mode !== 'ALL' && mode !== rowMode) continue;
    const eng: PortfolioEngineMode = isSniperDexTradeRow(d) ? 'sniper' : 'dex';
    const margin = Math.max(0, Number(d.amount_usd || 0));
    const netPnl = Number(d.realized_pnl_usd || 0);
    const openedMs = parseIsoMs(d.opened_at);
    const closedMs = parseIsoMs(d.closed_at);
    const durationMinutes =
      Number.isFinite(openedMs) && Number.isFinite(closedMs) && closedMs >= openedMs
        ? Math.round((closedMs - openedMs) / 60_000)
        : null;
    const riskUsd =
      d.entry_price_usd > 0 && d.stop_loss_usd && d.stop_loss_usd > 0
        ? margin * Math.abs((d.entry_price_usd - d.stop_loss_usd) / d.entry_price_usd)
        : 0;

    normalized.push({
      id: d.id,
      engine: eng,
      engineLabelFa: ENGINE_LABELS[eng].fa,
      engineLabelEn: ENGINE_LABELS[eng].en,
      mode: rowMode,
      symbol: d.token_symbol,
      direction: d.direction === 'SHORT' || d.direction === 'SELL' ? 'SHORT' : 'LONG',
      leverage: 1,
      status: d.status === 'CLOSED' ? 'CLOSED' : d.status === 'PENDING_SIGN' ? 'PENDING' : 'OPEN',
      entryPrice: Number(d.entry_price_usd || 0),
      exitPrice: d.exit_price_usd ? Number(d.exit_price_usd) : null,
      stopLoss: d.stop_loss_usd ? Number(d.stop_loss_usd) : null,
      tp1: d.tp1_usd ? Number(d.tp1_usd) : null,
      marginUsd: round2(margin),
      notionalUsd: round2(margin),
      grossPnlUsd: round2(netPnl),
      feesUsd: 0,
      netPnlUsd: round2(netPnl),
      roePct: margin > 0 ? round2((netPnl / margin) * 100) : 0,
      rMultiple: d.status === 'CLOSED' && riskUsd > 0.01 ? round2(netPnl / riskUsd) : null,
      exitReason: d.status === 'CLOSED' ? (d.note?.includes('|') ? d.note.split('|').pop()?.trim() || 'DEX_CLOSE' : 'DEX_CLOSE') : null,
      strategyKey: eng === 'sniper' ? 'listing_sniper' : 'dex_swap',
      openedAt: d.opened_at,
      closedAt: d.closed_at,
      durationMinutes,
    });
  }

  for (const cp of copyRes.results) {
    if (cp.status === 'CANCELLED' || cp.status === 'FAILED') continue;
    const rowMode: 'PAPER' | 'LIVE' = isPaperCopyPositionRow(cp) ? 'PAPER' : 'LIVE';
    if (mode !== 'ALL' && mode !== rowMode) continue;
    const margin = Math.max(0, Number(cp.margin_usd || 0));
    const netPnl = Number(cp.pnl_usd || 0);
    const openedMs = parseIsoMs(cp.opened_at);
    const closedMs = parseIsoMs(cp.closed_at);
    const durationMinutes =
      Number.isFinite(openedMs) && Number.isFinite(closedMs) && closedMs >= openedMs
        ? Math.round((closedMs - openedMs) / 60_000)
        : null;

    normalized.push({
      id: cp.id,
      engine: 'copy',
      engineLabelFa: ENGINE_LABELS.copy.fa,
      engineLabelEn: ENGINE_LABELS.copy.en,
      mode: rowMode,
      symbol: cp.token_symbol,
      direction: cp.direction === 'SHORT' ? 'SHORT' : 'LONG',
      leverage: 1,
      status: cp.status === 'CLOSED' ? 'CLOSED' : cp.status === 'PENDING_TRUST_SIGN' ? 'PENDING' : 'OPEN',
      entryPrice: Number(cp.entry_price_usd || 0),
      exitPrice: cp.status === 'CLOSED' ? Number(cp.current_price_usd || 0) : null,
      stopLoss: null,
      tp1: null,
      marginUsd: round2(margin),
      notionalUsd: round2(margin),
      grossPnlUsd: round2(netPnl),
      feesUsd: 0,
      netPnlUsd: round2(netPnl),
      roePct: margin > 0 ? round2((netPnl / margin) * 100) : 0,
      rMultiple: null,
      exitReason: cp.status === 'CLOSED' ? (cp.ai_guard_note || 'COPY_CLOSE') : null,
      strategyKey: 'smart_copy_v2',
      openedAt: cp.opened_at,
      closedAt: cp.closed_at,
      durationMinutes,
    });
  }

  for (const po of perpRes.results) {
    const rowMode: 'PAPER' | 'LIVE' =
      po.execution_kind === 'PAPER' || po.execution_kind === 'PAPER_SIMULATOR' ? 'PAPER' : 'LIVE';
    if (mode !== 'ALL' && mode !== rowMode) continue;
    if (po.status === 'CANCELLED') continue;
    const margin = Math.max(0, Number(po.margin_usd || 0));
    const lev = Math.max(1, Number(po.leverage || 1));
    const netPnl = Number(po.pnl_usd || 0);
    const openedMs = parseIsoMs(po.created_at);
    const closedMs = parseIsoMs(po.closed_at);
    const durationMinutes =
      Number.isFinite(openedMs) && Number.isFinite(closedMs) && closedMs >= openedMs
        ? Math.round((closedMs - openedMs) / 60_000)
        : null;

    normalized.push({
      id: po.id,
      engine: 'futures',
      engineLabelFa: `${ENGINE_LABELS.futures.fa} (${po.venue})`,
      engineLabelEn: `${ENGINE_LABELS.futures.en} (${po.venue})`,
      mode: rowMode,
      symbol: po.symbol,
      direction: po.side === 'SHORT' ? 'SHORT' : 'LONG',
      leverage: lev,
      status: po.status === 'CLOSED' ? 'CLOSED' : 'OPEN',
      entryPrice: Number(po.entry_price || 0),
      exitPrice: po.exit_price ? Number(po.exit_price) : null,
      stopLoss: po.sl_price ? Number(po.sl_price) : null,
      tp1: po.tp_price ? Number(po.tp_price) : null,
      marginUsd: round2(margin),
      notionalUsd: round2(margin * lev),
      grossPnlUsd: round2(netPnl),
      feesUsd: 0,
      netPnlUsd: round2(netPnl),
      roePct: margin > 0 ? round2((netPnl / margin) * 100) : 0,
      rMultiple: null,
      exitReason: po.status === 'CLOSED' ? (po.note || 'PERP_CLOSE') : null,
      strategyKey: `perp_${po.venue}`,
      openedAt: po.created_at,
      closedAt: po.closed_at,
      durationMinutes,
    });
  }

  const filteredAllStatus = normalized.filter((row) => {
    if (engine !== 'ALL' && row.engine !== engine) return false;
    if (symbolFilter && !row.symbol.toUpperCase().includes(symbolFilter)) return false;
    if (directionFilter !== 'ALL' && row.direction !== directionFilter) return false;
    if (cutoff) {
      const refTs = row.closedAt || row.openedAt;
      if (refTs && refTs < cutoff) return false;
    }
    return true;
  });

  filteredAllStatus.sort((a, b) => {
    const tb = parseIsoMs(b.closedAt || b.openedAt) || 0;
    const ta = parseIsoMs(a.closedAt || a.openedAt) || 0;
    return tb - ta;
  });

  const closedTrades = filteredAllStatus.filter((r) => r.status === 'CLOSED');
  const openTradesCount = filteredAllStatus.filter((r) => r.status === 'OPEN').length;

  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let grossProfitUsd = 0;
  let grossLossUsd = 0;
  let totalFeesUsd = 0;
  let netPnlUsd = 0;
  let bestTradeUsd = 0;
  let worstTradeUsd = 0;
  let maxConsecutiveWins = 0;
  let maxConsecutiveLosses = 0;
  let curWinStreak = 0;
  let curLossStreak = 0;
  let holdMinSum = 0;
  let holdCount = 0;
  let rSum = 0;
  let rCount = 0;
  let totalVolumeUsd = 0;
  let longCount = 0;
  let longWins = 0;
  let longNetPnlUsd = 0;
  let shortCount = 0;
  let shortWins = 0;
  let shortNetPnlUsd = 0;

  const engineMap = new Map<PortfolioEngineMode, EngineBreakdownRow>();
  for (const k of ['futures', 'spot', 'dex', 'sniper', 'copy'] as PortfolioEngineMode[]) {
    engineMap.set(k, {
      engine: k,
      labelFa: ENGINE_LABELS[k].fa,
      labelEn: ENGINE_LABELS[k].en,
      trades: 0,
      openCount: 0,
      wins: 0,
      losses: 0,
      winRatePct: 0,
      volumeUsd: 0,
      grossPnlUsd: 0,
      feesUsd: 0,
      netPnlUsd: 0,
    });
  }
  for (const r of filteredAllStatus) {
    if (r.status === 'OPEN') {
      const eb = engineMap.get(r.engine)!;
      eb.openCount += 1;
    }
  }

  const assetMap = new Map<string, AssetBreakdownRow>();
  const reasonMap = new Map<string, ExitReasonBreakdownRow>();
  const dailyMap = new Map<string, { trades: number; wins: number; grossPnlUsd: number; feesUsd: number; netPnlUsd: number }>();

  // Chronological pass for streak, equity curve & max drawdown
  const closedAsc = [...closedTrades].reverse();
  let cumEq = 0;
  let peakEq = 0;
  let maxDrawdownUsd = 0;
  const pnlsForSharpe: number[] = [];

  for (const t of closedAsc) {
    const net = t.netPnlUsd;
    const gross = t.grossPnlUsd;
    const fees = t.feesUsd;
    pnlsForSharpe.push(net);

    netPnlUsd += net;
    totalFeesUsd += fees;
    totalVolumeUsd += t.notionalUsd;

    if (net > 0) {
      wins++;
      grossProfitUsd += net;
      curWinStreak++;
      curLossStreak = 0;
      if (curWinStreak > maxConsecutiveWins) maxConsecutiveWins = curWinStreak;
    } else if (net < 0) {
      losses++;
      grossLossUsd += Math.abs(net);
      curLossStreak++;
      curWinStreak = 0;
      if (curLossStreak > maxConsecutiveLosses) maxConsecutiveLosses = curLossStreak;
    } else {
      breakeven++;
      curWinStreak = 0;
      curLossStreak = 0;
    }

    if (wins + losses + breakeven === 1) {
      bestTradeUsd = net;
      worstTradeUsd = net;
    } else {
      if (net > bestTradeUsd) bestTradeUsd = net;
      if (net < worstTradeUsd) worstTradeUsd = net;
    }

    if (t.durationMinutes !== null) {
      holdMinSum += t.durationMinutes;
      holdCount++;
    }
    if (t.rMultiple !== null) {
      rSum += t.rMultiple;
      rCount++;
    }

    if (t.direction === 'LONG') {
      longCount++;
      if (net > 0) longWins++;
      longNetPnlUsd += net;
    } else {
      shortCount++;
      if (net > 0) shortWins++;
      shortNetPnlUsd += net;
    }

    cumEq += net;
    if (cumEq > peakEq) peakEq = cumEq;
    const dd = peakEq - cumEq;
    if (dd > maxDrawdownUsd) maxDrawdownUsd = dd;

    const eb = engineMap.get(t.engine)!;
    eb.trades++;
    if (net > 0) eb.wins++;
    else if (net < 0) eb.losses++;
    eb.volumeUsd += t.notionalUsd;
    eb.grossPnlUsd += gross;
    eb.feesUsd += fees;
    eb.netPnlUsd += net;

    const ab = assetMap.get(t.symbol) ?? {
      symbol: t.symbol,
      trades: 0,
      wins: 0,
      losses: 0,
      winRatePct: 0,
      volumeUsd: 0,
      feesUsd: 0,
      netPnlUsd: 0,
    };
    ab.trades++;
    if (net > 0) ab.wins++;
    else if (net < 0) ab.losses++;
    ab.volumeUsd += t.notionalUsd;
    ab.feesUsd += fees;
    ab.netPnlUsd += net;
    assetMap.set(t.symbol, ab);

    const rsn = String(t.exitReason || 'CLOSED').slice(0, 48);
    const rb = reasonMap.get(rsn) ?? { reason: rsn, count: 0, wins: 0, netPnlUsd: 0 };
    rb.count++;
    if (net > 0) rb.wins++;
    rb.netPnlUsd += net;
    reasonMap.set(rsn, rb);

    const dayKey = (t.closedAt || t.openedAt).slice(0, 10);
    const dbkt = dailyMap.get(dayKey) ?? { trades: 0, wins: 0, grossPnlUsd: 0, feesUsd: 0, netPnlUsd: 0 };
    dbkt.trades++;
    if (net > 0) dbkt.wins++;
    dbkt.grossPnlUsd += gross;
    dbkt.feesUsd += fees;
    dbkt.netPnlUsd += net;
    dailyMap.set(dayKey, dbkt);
  }

  const decided = wins + losses;
  const winRatePct = decided > 0 ? round2((wins / decided) * 100) : 0;
  const avgWinUsd = wins > 0 ? round2(grossProfitUsd / wins) : 0;
  const avgLossUsd = losses > 0 ? round2(grossLossUsd / losses) : 0;
  const profitFactor = grossLossUsd > 0 ? round2(grossProfitUsd / grossLossUsd) : grossProfitUsd > 0 ? 99.99 : 0;
  const payoffRatio = avgLossUsd > 0 ? round2(avgWinUsd / avgLossUsd) : avgWinUsd > 0 ? 99.99 : 0;
  const lossRate = decided > 0 ? losses / decided : 0;
  const winRateFrac = decided > 0 ? wins / decided : 0;
  const expectancyUsd = round2(winRateFrac * avgWinUsd - lossRate * avgLossUsd);

  const baselineCap = Math.max(100, peakEq > 0 ? peakEq + 10000 : 10000);
  const maxDrawdownPct = round2((maxDrawdownUsd / baselineCap) * 100);

  let sharpeEstimate = 0;
  if (pnlsForSharpe.length >= 2) {
    const mean = pnlsForSharpe.reduce((a, b) => a + b, 0) / pnlsForSharpe.length;
    const variance =
      pnlsForSharpe.reduce((s, x) => s + (x - mean) ** 2, 0) / (pnlsForSharpe.length - 1);
    const std = Math.sqrt(variance);
    if (std > 0) sharpeEstimate = round2((mean / std) * Math.sqrt(Math.min(252, pnlsForSharpe.length)));
  }

  const byEngine = [...engineMap.values()].map((eb) => {
    const d = eb.wins + eb.losses;
    return {
      ...eb,
      winRatePct: d > 0 ? round2((eb.wins / d) * 100) : 0,
      volumeUsd: round2(eb.volumeUsd),
      grossPnlUsd: round2(eb.grossPnlUsd),
      feesUsd: round2(eb.feesUsd),
      netPnlUsd: round2(eb.netPnlUsd),
    };
  });

  const byAsset = [...assetMap.values()]
    .map((ab) => {
      const d = ab.wins + ab.losses;
      return {
        ...ab,
        winRatePct: d > 0 ? round2((ab.wins / d) * 100) : 0,
        volumeUsd: round2(ab.volumeUsd),
        feesUsd: round2(ab.feesUsd),
        netPnlUsd: round2(ab.netPnlUsd),
      };
    })
    .sort((a, b) => Math.abs(b.netPnlUsd) - Math.abs(a.netPnlUsd))
    .slice(0, 25);

  const byExitReason = [...reasonMap.values()]
    .map((rb) => ({ ...rb, netPnlUsd: round2(rb.netPnlUsd) }))
    .sort((a, b) => b.count - a.count);

  let runningCum = 0;
  const dailySeries: DailyReportRow[] = [...dailyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => {
      runningCum += d.netPnlUsd;
      return {
        date,
        trades: d.trades,
        wins: d.wins,
        grossPnlUsd: round2(d.grossPnlUsd),
        feesUsd: round2(d.feesUsd),
        netPnlUsd: round2(d.netPnlUsd),
        cumulativeNetPnlUsd: round2(runningCum),
      };
    });

  const visibleTrades =
    status === 'ALL'
      ? filteredAllStatus
      : filteredAllStatus.filter((r) => (status === 'OPEN' ? r.status === 'OPEN' : r.status === 'CLOSED'));

  return {
    generatedAt: new Date().toISOString(),
    filters: { mode, engine, period, status, symbol: symbolFilter || undefined, direction: directionFilter, limit: maxRows },
    summary: {
      totalClosedTrades: closedTrades.length,
      openTradesCount,
      wins,
      losses,
      breakeven,
      winRatePct,
      grossProfitUsd: round2(grossProfitUsd),
      grossLossUsd: round2(grossLossUsd),
      totalFeesUsd: round2(totalFeesUsd),
      serverFeeAccruedOrPaidUsd: mode === 'PAPER' ? 0 : round2(Number(feeRow?.total_fee_usd || 0)),
      netPnlUsd: round2(netPnlUsd),
      profitFactor,
      expectancyUsd,
      payoffRatio,
      avgWinUsd,
      avgLossUsd,
      bestTradeUsd: round2(bestTradeUsd),
      worstTradeUsd: round2(worstTradeUsd),
      maxConsecutiveWins,
      maxConsecutiveLosses,
      avgHoldMinutes: holdCount > 0 ? Math.round(holdMinSum / holdCount) : 0,
      avgRMultiple: rCount > 0 ? round2(rSum / rCount) : null,
      maxDrawdownUsd: round2(maxDrawdownUsd),
      maxDrawdownPct,
      sharpeEstimate,
      totalVolumeUsd: round2(totalVolumeUsd),
      longCount,
      longWins,
      longNetPnlUsd: round2(longNetPnlUsd),
      shortCount,
      shortWins,
      shortNetPnlUsd: round2(shortNetPnlUsd),
    },
    byEngine,
    byAsset,
    byExitReason,
    dailySeries,
    trades: visibleTrades.slice(0, maxRows),
  };
}

export function tradeReportToCsv(report: ComprehensiveTradeReport): string {
  const safeCell = (v: unknown, numeric = false) => {
    const s = String(v ?? '');
    const neutralized = !numeric && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(neutralized) ? `"${neutralized.replace(/"/g, '""')}"` : neutralized;
  };
  const header = [
    'ID',
    'Engine',
    'Mode',
    'Symbol',
    'Direction',
    'Leverage',
    'Status',
    'EntryPrice',
    'ExitPrice',
    'StopLoss',
    'TP1',
    'MarginUSD',
    'NotionalUSD',
    'GrossPnL_USD',
    'Fees_USD',
    'NetPnL_USD',
    'ROE_Pct',
    'R_Multiple',
    'ExitReason',
    'Strategy',
    'OpenedAt',
    'ClosedAt',
    'DurationMinutes',
  ].join(',');
  const rows = report.trades.map((t) =>
    [
      safeCell(t.id),
      safeCell(t.engine),
      safeCell(t.mode),
      safeCell(t.symbol),
      safeCell(t.direction),
      safeCell(t.leverage, true),
      safeCell(t.status),
      safeCell(t.entryPrice, true),
      safeCell(t.exitPrice ?? '', true),
      safeCell(t.stopLoss ?? '', true),
      safeCell(t.tp1 ?? '', true),
      safeCell(t.marginUsd, true),
      safeCell(t.notionalUsd, true),
      safeCell(t.grossPnlUsd, true),
      safeCell(t.feesUsd, true),
      safeCell(t.netPnlUsd, true),
      safeCell(t.roePct, true),
      safeCell(t.rMultiple ?? '', true),
      safeCell(t.exitReason ?? ''),
      safeCell(t.strategyKey ?? ''),
      safeCell(t.openedAt),
      safeCell(t.closedAt ?? ''),
      safeCell(t.durationMinutes ?? '', true),
    ].join(',')
  );
  // UTF-8 BOM so Persian/UTF-8 spreadsheets open cleanly in Excel
  return '\uFEFF' + [header, ...rows].join('\r\n');
}
