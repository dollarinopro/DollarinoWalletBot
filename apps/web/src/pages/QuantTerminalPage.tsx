import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CandlestickChart,
  CheckCircle2,
  Cpu,
  Flame,
  Gauge,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_NEXUS_WEIGHTS,
  QUANT_STRATEGIES_CATALOG,
  priceDecimalsFor,
  type ExecutableQuantSignal,
  type NexusMatrixWeights,
  type QuantBacktestResult,
  type QuantDirection,
  type QuantStrategyKey,
  type QuantStrategyMeta,
  type QuantTimeframe,
} from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import {
  api,
  type QuantDeskOverviewPayload,
  type QuantMarketTicker,
  type QuantPerpPosition,
} from '../lib/api';
import { fmtSignedPct, fmtSignedUsd, fmtUsd } from '../lib/format';
import { CoinIcon } from '../components/CoinIcon';
import { SmoothSlider } from '../components/SmoothSlider';
import { TomanEq } from '../components/TomanContext';
import { TvSuperChartPro, type CustomPineOverlayData } from '../components/TvSuperChartPro';
import { PineScriptIdeDock } from '../components/PineScriptIdeDock';
import { TradingViewAndExchangesHub } from '../components/TradingViewAndExchangesHub';

type DeskModeTab = 'terminal' | 'pine_ide' | 'strategies' | 'backtest' | 'scanner' | 'tv_exchanges';

const TIMEFRAMES: QuantTimeframe[] = ['5m', '15m', '1h', '4h', '1d'];

const REGIME_BADGES: Record<
  QuantDeskOverviewPayload['telemetry']['regime'],
  { fa: string; en: string; cls: string }
> = {
  BULL_TREND: {
    fa: 'روند صعودی قدرتمند',
    en: 'Bullish Trend',
    cls: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35',
  },
  BEAR_TREND: {
    fa: 'روند نزولی فعال',
    en: 'Bearish Trend',
    cls: 'bg-rose-500/15 text-rose-500 border-rose-500/35',
  },
  SQUEEZE: {
    fa: 'فشردگی فنر نوسان (Squeeze)',
    en: 'Volatility Squeeze',
    cls: 'bg-violet-500/15 text-violet-500 border-violet-500/35',
  },
  MEAN_REVERT: {
    fa: 'تعادلی / بازگشت به میانگین',
    en: 'Mean Reversion',
    cls: 'bg-sky-500/15 text-sky-500 border-sky-500/35',
  },
};

function EquityCurveSvg({
  points,
  positive,
}: {
  points: Array<{ timestamp: number; equityUsd: number; drawdownPct: number }>;
  positive: boolean;
}) {
  if (points.length < 2) return null;
  const W = 720;
  const H = 190;
  const vals = points.map((p) => p.equityUsd);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(1e-6, maxV - minV);

  const coords = points.map((p, idx) => {
    const x = (idx / (points.length - 1)) * (W - 24) + 12;
    const y = H - 18 - ((p.equityUsd - minV) / span) * (H - 36);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const stroke = positive ? '#10B981' : '#F43F5E';
  const area = `M 12,${H - 14} L ${coords.join(' L ')} L ${W - 12},${H - 14} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44 overflow-visible">
      <defs>
        <linearGradient id="quantEqGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.34" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#quantEqGrad)" />
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords.join(' ')}
      />
    </svg>
  );
}

export function QuantTerminalPage({
  lang,
  dark,
  vaultFreeUsd,
  onRefreshWallet,
  onNotify,
  onOpenVaultTransfer,
}: {
  lang: Lang;
  dark: boolean;
  vaultFreeUsd: number;
  onRefreshWallet: () => Promise<void> | void;
  onNotify: (toast: { type: 'success' | 'error' | 'info'; title: string; detail?: string }) => void;
  onOpenVaultTransfer?: () => void;
}) {
  const isFa = lang === 'fa';
  const [subTab, setSubTab] = useState<DeskModeTab>('terminal');
  const [pineDockOpen, setPineDockOpen] = useState(false);
  const [pineOverlay, setPineOverlay] = useState<CustomPineOverlayData | null>(null);
  const [markets, setMarkets] = useState<QuantMarketTicker[]>([]);
  const [symbol, setSymbol] = useState<string>('BTCUSDT');
  const [timeframe, setTimeframe] = useState<QuantTimeframe>('1h');
  const [strategyKey, setStrategyKey] = useState<QuantStrategyKey>('nexus_quantum_matrix');
  const [overview, setOverview] = useState<QuantDeskOverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

  // Order Ticket & Perp DEX state
  const [provider, setProvider] = useState<'HYPERLIQUID' | 'BITUNIX' | 'PAPER_QUANT'>('HYPERLIQUID');
  const [side, setSide] = useState<QuantDirection>('LONG');
  const [marginUsd, setMarginUsd] = useState<number>(25);
  const [leverage, setLeverage] = useState<number>(5);
  const [slPct, setSlPct] = useState<number>(1.8);
  const [tp1Pct, setTp1Pct] = useState<number>(2.8);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [openPositions, setOpenPositions] = useState<QuantPerpPosition[]>([]);
  const [closedPositions, setClosedPositions] = useState<QuantPerpPosition[]>([]);
  const [closingId, setClosingId] = useState<string | null>(null);

  // Backtester & Leaderboard state
  const [btCapital, setBtCapital] = useState<number>(1000);
  const [btRiskPct, setBtRiskPct] = useState<number>(2.0);
  const [btBars, setBtBars] = useState<number>(280);
  const [btRunning, setBtRunning] = useState(false);
  const [btResult, setBtResult] = useState<QuantBacktestResult | null>(null);
  const [leaderboard, setLeaderboard] = useState<
    Array<{
      strategyKey: QuantStrategyKey;
      code: string;
      nameEn: string;
      nameFa: string;
      accentHex: string;
      netPnlUsd: number;
      totalReturnPct: number;
      winRatePct: number;
      profitFactor: number;
      sharpeRatio: number;
      maxDrawdownPct: number;
      totalTrades: number;
      tp1HitRatePct: number;
    }>
  >([]);

  // Nexus 6-Factor custom weights
  const [matrixWeights, setMatrixWeights] = useState<NexusMatrixWeights>(DEFAULT_NEXUS_WEIGHTS);
  const [matrixThreshold, setMatrixThreshold] = useState<number>(68);

  // Live Multi-Asset Quant Signal Scanner
  const [liveSignals, setLiveSignals] = useState<ExecutableQuantSignal[]>([]);
  const [loadingSignals, setLoadingSignals] = useState(false);
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'MAJOR' | 'AI' | 'SOL_ECO' | 'MEME'>('ALL');

  const selectedStrategyMeta: QuantStrategyMeta = useMemo(
    () => QUANT_STRATEGIES_CATALOG.find((s) => s.key === strategyKey) ?? QUANT_STRATEGIES_CATALOG[0]!,
    [strategyKey]
  );

  const loadMarketsAndPositions = useCallback(async () => {
    try {
      const [mkRes, posRes] = await Promise.all([
        api.getQuantMarkets(),
        api.getQuantPerpPositions(),
      ]);
      setMarkets(mkRes.markets || []);
      setOpenPositions(posRes.openPositions || []);
      setClosedPositions(posRes.closedPositions || []);
    } catch {
      /* ignore transient */
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const res = await api.getQuantOverview({
        symbol,
        timeframe,
        strategy: strategyKey,
        leverage,
      });
      setOverview(res);
      if (res.activeSignal) {
        setSide(res.activeSignal.direction);
        setSlPct(res.activeSignal.slPct);
        setTp1Pct(res.activeSignal.tp1Pct);
      }
    } catch {
      /* ignore */
    } finally {
      setLoadingOverview(false);
    }
  }, [symbol, timeframe, strategyKey, leverage]);

  const runBacktestAndCompare = useCallback(async () => {
    setBtRunning(true);
    try {
      const [single, compare] = await Promise.all([
        api.runQuantBacktest({
          strategyKey,
          symbol,
          timeframe,
          bars: btBars,
          initialCapitalUsd: btCapital,
          riskPerTradePct: btRiskPct,
          leverage,
          strategyParams:
            strategyKey === 'nexus_quantum_matrix'
              ? { matrixWeights, matrixThreshold }
              : undefined,
        }),
        api.runQuantBacktest({
          compareAll: true,
          symbol,
          timeframe,
          bars: btBars,
          initialCapitalUsd: btCapital,
          riskPerTradePct: btRiskPct,
          leverage,
        }),
      ]);
      if (single.result) setBtResult(single.result);
      if (compare.leaderboard) setLeaderboard(compare.leaderboard);
    } catch (err) {
      onNotify({
        type: 'error',
        title: isFa ? 'خطا در اجرای بک‌تست' : 'Backtest failed',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBtRunning(false);
    }
  }, [strategyKey, symbol, timeframe, btBars, btCapital, btRiskPct, leverage, matrixWeights, matrixThreshold, isFa, onNotify]);

  const loadScanner = useCallback(async () => {
    setLoadingSignals(true);
    try {
      const res = await api.getLiveQuantSignals({ timeframe, strategy: 'ALL' });
      setLiveSignals(res.signals || []);
    } catch {
      /* ignore */
    } finally {
      setLoadingSignals(false);
    }
  }, [timeframe]);

  useEffect(() => {
    void loadMarketsAndPositions();
    const id = window.setInterval(() => void loadMarketsAndPositions(), 14_000);
    return () => window.clearInterval(id);
  }, [loadMarketsAndPositions]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (subTab === 'backtest' || subTab === 'strategies') {
      void runBacktestAndCompare();
    } else if (subTab === 'scanner') {
      void loadScanner();
    }
  }, [subTab, runBacktestAndCompare, loadScanner]);

  const filteredMarkets = useMemo(() => {
    if (marketFilter === 'ALL') return markets;
    return markets.filter((m) => m.category === marketFilter);
  }, [markets, marketFilter]);

  const currentTicker = overview?.ticker ?? markets.find((m) => m.symbol === symbol) ?? null;
  const markPx = currentTicker?.lastPrice ?? 0;
  const pxDec = priceDecimalsFor(markPx || 100);

  const computedTicketLevels = useMemo(() => {
    if (!markPx) return null;
    const slRatio = slPct / 100;
    const tpRatio = tp1Pct / 100;
    const stopLoss = side === 'LONG' ? markPx * (1 - slRatio) : markPx * (1 + slRatio);
    const tp1 = side === 'LONG' ? markPx * (1 + tpRatio) : markPx * (1 - tpRatio);
    const tp2 = side === 'LONG' ? markPx * (1 + tpRatio * 1.85) : markPx * (1 - tpRatio * 1.85);
    const tp3 = side === 'LONG' ? markPx * (1 + tpRatio * 3.0) : markPx * (1 - tpRatio * 3.0);
    return {
      direction: side,
      entry: markPx,
      stopLoss: Number(stopLoss.toFixed(pxDec)),
      tp1: Number(tp1.toFixed(pxDec)),
      tp2: Number(tp2.toFixed(pxDec)),
      tp3: Number(tp3.toFixed(pxDec)),
    };
  }, [markPx, side, slPct, tp1Pct, pxDec]);

  const handlePlaceOrder = async (overrideSignal?: ExecutableQuantSignal) => {
    setPlacingOrder(true);
    try {
      const targetSym = overrideSignal ? overrideSignal.symbol : symbol;
      const targetSide = overrideSignal ? overrideSignal.direction : side;
      const res = await api.placeQuantPerpOrder({
        symbol: targetSym,
        direction: targetSide,
        provider,
        strategyKey: overrideSignal ? overrideSignal.strategyKey : strategyKey,
        marginUsd,
        leverage: overrideSignal ? overrideSignal.leverage : leverage,
        stopLoss: overrideSignal?.stopLoss ?? computedTicketLevels?.stopLoss,
        tp1: overrideSignal?.tp1 ?? computedTicketLevels?.tp1,
        tp2: overrideSignal?.tp2 ?? computedTicketLevels?.tp2,
        tp3: overrideSignal?.tp3 ?? computedTicketLevels?.tp3,
        slPct: overrideSignal?.slPct ?? slPct,
        tp1Pct: overrideSignal?.tp1Pct ?? tp1Pct,
      });
      await Promise.all([loadMarketsAndPositions(), Promise.resolve(onRefreshWallet())]);
      onNotify({
        type: 'success',
        title: isFa
          ? `پوزیشن ${res.position.direction} روی ${res.position.symbol} باز شد`
          : `Opened ${res.position.direction} ${res.position.symbol}`,
        detail: isFa
          ? `مارجین $${res.position.marginUsd} · اهرم ${res.position.leverage}x · ۳ تارگت فعال`
          : `Margin $${res.position.marginUsd} · ${res.position.leverage}x · 3-TP Active`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        title: isFa ? 'خطا در ثبت سفارش کوانت' : 'Order rejected',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleClosePosition = async (posId: string) => {
    setClosingId(posId);
    try {
      const res = await api.closeQuantPerpPosition(posId);
      await Promise.all([loadMarketsAndPositions(), Promise.resolve(onRefreshWallet())]);
      onNotify({
        type: res.settledPnlUsd >= 0 ? 'success' : 'info',
        title: isFa ? 'پوزیشن با موفقیت تسویه شد' : 'Position closed & settled',
        detail: isFa
          ? `سود/زیان خالص: ${fmtSignedUsd(res.settledPnlUsd)} · واریز به خزانه: ${fmtUsd(res.returnedToVaultUsd)}`
          : `Net PnL: ${fmtSignedUsd(res.settledPnlUsd)} · Returned: ${fmtUsd(res.returnedToVaultUsd)}`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        title: isFa ? 'خطا در بستن پوزیشن' : 'Close failed',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setClosingId(null);
    }
  };

  const regimeBadge = overview ? REGIME_BADGES[overview.telemetry.regime] : REGIME_BADGES.MEAN_REVERT;

  return (
    <div className="space-y-4">
      {/* Top Unified Pro Quant Desk Header */}
      <div className="glass-card rounded-3xl p-4 sm:p-5 border border-[var(--glass-border)] relative overflow-hidden">
        <div
          className="pointer-events-none absolute -top-24 -end-20 w-72 h-72 rounded-full opacity-20 blur-3xl"
          style={{ background: selectedStrategyMeta.accentHex }}
        />

        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 relative z-10">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-500/15 text-blue-500 border border-blue-500/30">
                DOLLARINO QUANT OS v4.0
              </span>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${regimeBadge.cls}`}>
                {isFa ? regimeBadge.fa : regimeBadge.en}
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-black text-main tracking-tight flex items-center gap-2">
              <CandlestickChart className="w-5 h-5 text-blue-500 shrink-0" />
              {t(
                lang,
                'ترمینال کوانت، فیوچرز دکس (Perp DEX) و آزمایشگاه ۶ استراتژی نسل جدید',
                'Pro Quant Terminal, Perp DEX & 6 Next-Gen Strategy Lab'
              )}
            </h1>
            <p className="text-xs text-sub">
              {t(
                lang,
                'ترکیب نمودار زنده بدون آینده‌نگری (Zero-Lookahead)، موتورهای گائوسی و اسکوئیز نسل جدید، بک‌تست ۳ پله‌ای و اجرای مستقیم از خزانه غیرحضانتی',
                'Zero-lookahead SuperChart, 6 institutional quant engines, 3-TP causal backtesting & non-custodial Perp DEX execution'
              )}
            </p>
          </div>

          {/* Sub-navigation Segmented Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl surface-soft border border-[var(--glass-border)]">
            {[
              { id: 'terminal' as const, icon: CandlestickChart, fa: 'SuperChart + فیوچرز', en: 'TV SuperChart & Perp' },
              { id: 'pine_ide' as const, icon: Flame, fa: 'Pine Script v6 IDE', en: 'Pine v6 & Python IDE' },
              { id: 'strategies' as const, icon: Cpu, fa: '۶ موتور کوانت', en: '6 Quant Engines' },
              { id: 'backtest' as const, icon: BarChart3, fa: 'بک‌تست و رقابت', en: 'Backtest Studio' },
              { id: 'scanner' as const, icon: Zap, fa: 'اسکنر سیگنال', en: 'Live Scanner' },
              { id: 'tv_exchanges' as const, icon: ShieldCheck, fa: 'وب‌هوک TV و صرافی‌ها', en: 'TV Webhooks & CEX' },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-600/25'
                      : 'text-sub hover:text-main'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{isFa ? tab.fa : tab.en}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Fast Symbol Strip */}
        <div className="mt-4 pt-3 border-t hairline flex items-center gap-2 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1 shrink-0 pe-2 border-e hairline">
            {(['ALL', 'MAJOR', 'AI', 'SOL_ECO', 'MEME'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setMarketFilter(cat)}
                className={`px-2 py-1 rounded-lg text-[10px] font-black transition cursor-pointer ${
                  marketFilter === cat ? 'bg-blue-500/18 text-blue-500' : 'text-dim hover:text-main'
                }`}
              >
                {cat === 'ALL' ? (isFa ? 'همه' : 'All') : cat}
              </button>
            ))}
          </div>

          {filteredMarkets.slice(0, 12).map((m) => {
            const active = m.symbol === symbol;
            const up = m.changePct24h >= 0;
            return (
              <button
                key={m.symbol}
                type="button"
                onClick={() => setSymbol(m.symbol)}
                className={`shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition cursor-pointer ${
                  active
                    ? 'bg-blue-500/14 border-blue-500/50 text-main shadow-sm'
                    : 'surface-soft border-transparent hover:border-[var(--line-strong)] text-sub'
                }`}
              >
                <CoinIcon symbol={m.base} size={18} />
                <span className="font-black num" dir="ltr">{m.base}</span>
                <span className="num font-bold text-[11px]" dir="ltr">
                  ${m.lastPrice.toLocaleString('en-US', { maximumFractionDigits: priceDecimalsFor(m.lastPrice) })}
                </span>
                <span className={`num text-[10px] font-extrabold ${up ? 'text-emerald-500' : 'text-rose-500'}`} dir="ltr">
                  {fmtSignedPct(m.changePct24h)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================== TAB 1: PRO QUANT SUPERCHART & PERP DEX ==================== */}
      {subTab === 'terminal' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Left/Main 8 Cols: SuperChart + Active Strategy Banner + Positions */}
          <div className="xl:col-span-8 space-y-4">
            {/* Market Stats + Timeframe + Active Quant Engine Bar */}
            <div className="glass-card rounded-3xl border border-[var(--glass-border)] overflow-hidden">
              <div className="p-3.5 sm:p-4 border-b hairline flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <CoinIcon symbol={(currentTicker?.base || symbol.replace(/USDT$/, ''))} size={34} />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-base text-main num" dir="ltr">{symbol}</span>
                      <span className="text-[11px] font-bold text-dim">
                        {isFa ? currentTicker?.nameFa : currentTicker?.nameEn}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 num text-xs" dir="ltr">
                      <span className="font-black text-main text-sm">
                        ${markPx ? markPx.toLocaleString('en-US', { maximumFractionDigits: pxDec }) : '—'}
                      </span>
                      {currentTicker && (
                        <span
                          className={`font-extrabold ${
                            currentTicker.changePct24h >= 0 ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          {fmtSignedPct(currentTicker.changePct24h)}
                        </span>
                      )}
                      {currentTicker && (
                        <span className="text-[11px] text-dim">
                          Funding: <b className="text-emerald-500">+{currentTicker.fundingRatePct}%</b>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Timeframe + Active Quant Strategy Selector */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 rounded-xl surface-soft border hairline" dir="ltr">
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setTimeframe(tf)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition cursor-pointer ${
                          timeframe === tf ? 'bg-blue-600 text-white shadow-sm' : 'text-sub hover:text-main'
                        }`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>

                  <select
                    value={strategyKey}
                    onChange={(e) => setStrategyKey(e.target.value as QuantStrategyKey)}
                    aria-label={isFa ? 'انتخاب استراتژی کوانت' : 'Select Quant Strategy'}
                    className="h-8 px-2.5 rounded-xl surface-soft border border-[var(--line-strong)] text-xs font-extrabold text-main cursor-pointer"
                  >
                    {QUANT_STRATEGIES_CATALOG.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.code} · {isFa ? s.nameFa : s.nameEn}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => void loadOverview()}
                    title={isFa ? 'بروزرسانی کندل‌ها' : 'Refresh Chart'}
                    className="h-8 w-8 rounded-xl surface-soft border hairline grid place-items-center text-sub hover:text-main cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin text-blue-500' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Live Causal Quant Signal Callout Strip */}
              {overview?.activeSignal && (
                <div className="px-4 py-2.5 bg-gradient-to-r from-blue-600/12 via-emerald-500/10 to-transparent border-b hairline flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`px-2 py-0.5 rounded-md font-black text-[10px] ${
                        overview.activeSignal.direction === 'LONG'
                          ? 'bg-emerald-500 text-white'
                          : 'bg-rose-500 text-white'
                      }`}
                    >
                      {overview.activeSignal.direction} · {overview.activeSignal.confidence}%
                    </span>
                    <span className="font-bold text-main">
                      {isFa ? overview.activeSignal.reasonFa : overview.activeSignal.reasonEn}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handlePlaceOrder(overview.activeSignal!)}
                    disabled={placingOrder}
                    className="px-3 py-1 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-[11px] font-black transition cursor-pointer inline-flex items-center gap-1 shadow-sm"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {isFa ? 'اجرای تک‌کلیکی سیگنال' : '1-Click Execute Signal'}
                  </button>
                </div>
              )}

              {/* Real TradingView Lightweight-Charts SuperChart (Multi-Chart 1/2/4 + Heikin-Ashi + Pine v6 Overlays) */}
              {overview ? (
                <div className="p-2 space-y-3">
                  <TvSuperChartPro
                    isFa={isFa}
                    symbol={symbol}
                    timeframe={timeframe}
                    candles={overview.candles}
                    snapshot={overview.telemetry}
                    signals={overview.signalsOnChart}
                    activePosition={
                      computedTicketLevels
                        ? {
                            direction: computedTicketLevels.direction,
                            entryPrice: computedTicketLevels.entry,
                            stopLoss: computedTicketLevels.stopLoss,
                            tp1: computedTicketLevels.tp1,
                            tp2: computedTicketLevels.tp2,
                          }
                        : null
                    }
                    pineOverlay={pineOverlay}
                    onSelectSymbol={(sym) => setSymbol(sym)}
                    onOpenPineDock={() => setPineDockOpen((v) => !v)}
                  />

                  {pineDockOpen && (
                    <PineScriptIdeDock
                      isFa={isFa}
                      symbol={symbol}
                      timeframe={timeframe}
                      onApplyOverlay={(ov) => setPineOverlay(ov)}
                      onClearOverlay={() => setPineOverlay(null)}
                      onClose={() => setPineDockOpen(false)}
                    />
                  )}
                </div>
              ) : (
                <div className="h-[420px] grid place-items-center text-sub text-xs">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                    {isFa ? 'در حال بارگذاری موتور چارت کوانت...' : 'Loading Quant SuperChart...'}
                  </span>
                </div>
              )}
            </div>

            {/* Open & Closed Perp DEX Positions Table */}
            <div className="glass-card rounded-3xl p-4 border border-[var(--glass-border)] space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-main flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-500" />
                  {isFa
                    ? `پوزیشن‌های فعال فیوچرز و کوانت (${openPositions.length})`
                    : `Open Perp & Quant Positions (${openPositions.length})`}
                </h2>
                <span className="text-[11px] text-dim font-bold">
                  {isFa ? 'تسویه آنی با خزانه معامله' : 'Instant Vault Settlement'}
                </span>
              </div>

              {openPositions.length === 0 ? (
                <div className="py-7 text-center text-xs text-dim surface-soft rounded-2xl border hairline">
                  {isFa
                    ? 'هنوز پوزیشن بازی در ترمینال کوانت ندارید. از پنل سفارش سمت چپ یا دکمه «اجرای تک‌کلیکی سیگنال» اولین معامله را باز کنید.'
                    : 'No open Quant Perp positions yet. Use the Order Ticket or 1-Click Signal button to open a trade.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {openPositions.map((pos) => {
                    const isLong = pos.direction === 'LONG';
                    const netPnl = pos.realizedPnlUsd + pos.unrealizedPnlUsd;
                    return (
                      <div
                        key={pos.id}
                        className="p-3 rounded-2xl surface-soft border border-[var(--glass-border)] flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`px-2 py-1 rounded-lg text-[10px] font-black ${
                              isLong
                                ? 'bg-emerald-500/18 text-emerald-500 border border-emerald-500/35'
                                : 'bg-rose-500/18 text-rose-500 border border-rose-500/35'
                            }`}
                          >
                            {pos.direction} {pos.leverage}x
                          </span>
                          <div>
                            <div className="font-black text-xs text-main flex items-center gap-1.5">
                              <span dir="ltr">{pos.symbol}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/12 text-blue-500">
                                {pos.provider}
                              </span>
                            </div>
                            <div className="text-[10px] text-dim">{pos.strategyLabel}</div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs num" dir="ltr">
                          <div>
                            <div className="text-[10px] text-dim">Entry / Mark</div>
                            <div className="font-bold text-main">
                              ${pos.entryPrice} → <span className="text-blue-500">${pos.markPrice}</span>
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-dim">Margin / Size</div>
                            <div className="font-bold text-main">
                              ${pos.marginUsd} / ${pos.notionalUsd}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-dim">SL / TP1</div>
                            <div className="font-bold">
                              <span className="text-rose-500">${pos.stopLoss}</span> /{' '}
                              <span className="text-emerald-500">${pos.tp1}</span>
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-dim">uPnL (ROE)</div>
                            <div className={`font-black ${netPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                              {fmtSignedUsd(netPnl)} ({fmtSignedPct(pos.roePct)})
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={closingId === pos.id}
                          onClick={() => void handleClosePosition(pos.id)}
                          className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-500 text-xs font-black transition cursor-pointer inline-flex items-center gap-1"
                        >
                          {closingId === pos.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5" />
                          )}
                          {isFa ? 'بستن و تسویه' : 'Close'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {closedPositions.length > 0 && (
                <div className="pt-2 border-t hairline">
                  <div className="text-[11px] font-extrabold text-sub mb-1.5">
                    {isFa ? 'معاملات تسویه‌شده اخیر' : 'Recent Settled Perp Trades'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {closedPositions.slice(0, 4).map((c) => (
                      <div
                        key={c.id}
                        className="px-3 py-2 rounded-xl surface-soft border hairline flex items-center justify-between text-xs num"
                        dir="ltr"
                      >
                        <span className="font-bold text-main">
                          {c.symbol} · {c.direction} {c.leverage}x
                        </span>
                        <span className={`font-black ${c.realizedPnlUsd >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                          {fmtSignedUsd(c.realizedPnlUsd)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right 4 Cols: Non-Custodial Perp DEX Order Ticket + L2 Orderbook */}
          <div className="xl:col-span-4 space-y-4">
            <div className="glass-card rounded-3xl p-4 border border-[var(--glass-border)] space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-main flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-amber-500" />
                  {isFa ? 'پنل ثبت سفارش Perp DEX' : 'Perp DEX Order Ticket'}
                </h2>
                <button
                  type="button"
                  onClick={onOpenVaultTransfer}
                  className="text-[11px] font-extrabold text-blue-500 hover:underline cursor-pointer num"
                >
                  {isFa ? 'موجودی آزاد:' : 'Vault Free:'} {fmtUsd(vaultFreeUsd)}
                </button>
              </div>

              {/* Execution Route Selector */}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl surface-soft border hairline">
                {(
                  [
                    { id: 'HYPERLIQUID', label: 'Hyperliquid' },
                    { id: 'BITUNIX', label: 'Bitunix Perp' },
                    { id: 'PAPER_QUANT', label: isFa ? 'دمو کوانت' : 'Paper Sim' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProvider(p.id)}
                    className={`py-1.5 rounded-xl text-[11px] font-black transition cursor-pointer ${
                      provider === p.id
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-sub hover:text-main'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* LONG / SHORT Toggle */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSide('LONG')}
                  className={`py-2.5 rounded-2xl font-black text-xs inline-flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                    side === 'LONG'
                      ? 'bg-emerald-500 text-white border-emerald-400 shadow-lg shadow-emerald-500/25'
                      : 'surface-soft border-transparent text-sub hover:text-main'
                  }`}
                >
                  <TrendingUp className="w-4 h-4" />
                  {isFa ? 'خرید تعهدی (LONG)' : 'LONG / BUY'}
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SHORT')}
                  className={`py-2.5 rounded-2xl font-black text-xs inline-flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                    side === 'SHORT'
                      ? 'bg-rose-500 text-white border-rose-400 shadow-lg shadow-rose-500/25'
                      : 'surface-soft border-transparent text-sub hover:text-main'
                  }`}
                >
                  <TrendingDown className="w-4 h-4" />
                  {isFa ? 'فروش تعهدی (SHORT)' : 'SHORT / SELL'}
                </button>
              </div>

              {/* Margin & Leverage Controls */}
              <div className="space-y-3 pt-1">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-bold text-sub">{isFa ? 'مارجین ایزوله (USD)' : 'Isolated Margin'}</span>
                    <span className="font-black text-main num">
                      ${marginUsd} <TomanEq usd={marginUsd} className="text-[10px] text-dim ms-1" />
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 mb-2" dir="ltr">
                    {[10, 25, 50, 100].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setMarginUsd(v)}
                        className={`py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer ${
                          marginUsd === v
                            ? 'bg-blue-500/18 border-blue-500/45 text-blue-500'
                            : 'surface-soft border-transparent text-dim hover:text-main'
                        }`}
                      >
                        ${v}
                      </button>
                    ))}
                  </div>
                  <SmoothSlider
                    min={5}
                    max={Math.max(50, Math.min(1000, Math.floor(vaultFreeUsd || 250)))}
                    step={5}
                    value={marginUsd}
                    onChange={setMarginUsd}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-bold text-sub">{isFa ? 'اهرم معاملاتی (Leverage)' : 'Leverage'}</span>
                    <span className="font-black text-amber-500 num" dir="ltr">
                      {leverage}x · Size ${(marginUsd * leverage).toLocaleString('en-US')}
                    </span>
                  </div>
                  <SmoothSlider min={1} max={50} step={1} value={leverage} onChange={setLeverage} />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-2.5 rounded-2xl surface-soft border hairline">
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-rose-500 font-extrabold">{isFa ? 'حد ضرر (SL %)' : 'Stop Loss %'}</span>
                      <span className="num font-black text-main">{slPct.toFixed(1)}%</span>
                    </div>
                    <SmoothSlider min={0.4} max={10} step={0.2} value={slPct} onChange={setSlPct} />
                  </div>
                  <div className="p-2.5 rounded-2xl surface-soft border hairline">
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-emerald-500 font-extrabold">{isFa ? 'تارگت اول (TP1 %)' : 'TP1 %'}</span>
                      <span className="num font-black text-main">{tp1Pct.toFixed(1)}%</span>
                    </div>
                    <SmoothSlider min={0.6} max={20} step={0.2} value={tp1Pct} onChange={setTp1Pct} />
                  </div>
                </div>
              </div>

              {/* Computed 3-Stage R-Multiple Preview */}
              {computedTicketLevels && (
                <div className="p-3 rounded-2xl surface-soft border hairline space-y-1.5 text-[11px] num" dir="ltr">
                  <div className="flex justify-between">
                    <span className="text-dim">Stop Loss ({slPct.toFixed(1)}%):</span>
                    <span className="font-black text-rose-500">${computedTicketLevels.stopLoss}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-dim">TP1 (40% + BE Lock):</span>
                    <span className="font-black text-emerald-500">${computedTicketLevels.tp1}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-dim">TP2 (35%) / TP3 (25%):</span>
                    <span className="font-black text-emerald-400">
                      ${computedTicketLevels.tp2} / ${computedTicketLevels.tp3}
                    </span>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={placingOrder}
                onClick={() => void handlePlaceOrder()}
                className={`w-full py-3 rounded-2xl font-black text-sm text-white shadow-lg transition cursor-pointer flex items-center justify-center gap-2 ${
                  side === 'LONG'
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-600 hover:brightness-110 shadow-emerald-500/25'
                    : 'bg-gradient-to-r from-rose-500 to-pink-600 hover:brightness-110 shadow-rose-500/25'
                }`}
              >
                {placingOrder ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : side === 'LONG' ? (
                  <ArrowUpRight className="w-4 h-4" />
                ) : (
                  <ArrowDownRight className="w-4 h-4" />
                )}
                {isFa
                  ? `ثبت سفارش ${side === 'LONG' ? 'LONG' : 'SHORT'} روی ${symbol}`
                  : `Submit ${side} Order · ${symbol}`}
              </button>
            </div>

            {/* Live Orderbook Imbalance Card */}
            {overview?.orderBook && (
              <div className="glass-card rounded-3xl p-4 border border-[var(--glass-border)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-main flex items-center gap-1.5">
                    <Gauge className="w-4 h-4 text-sky-500" />
                    {isFa ? 'عمق بازار و توازن سفارشات' : 'Orderbook Depth & Imbalance'}
                  </span>
                  <span className="text-[10px] font-mono text-dim" dir="ltr">
                    Spread {overview.orderBook.spreadPct}%
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] num" dir="ltr">
                  <div className="space-y-1">
                    <div className="text-[10px] font-extrabold text-emerald-500">BIDS (Buy Wall)</div>
                    {overview.orderBook.bids.slice(0, 5).map((b, i) => (
                      <div key={i} className="flex justify-between px-2 py-0.5 rounded bg-emerald-500/8">
                        <span className="text-emerald-500 font-bold">{b.price}</span>
                        <span className="text-sub">{b.size}</span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1">
                    <div className="text-[10px] font-extrabold text-rose-500">ASKS (Sell Wall)</div>
                    {overview.orderBook.asks.slice(0, 5).map((a, i) => (
                      <div key={i} className="flex justify-between px-2 py-0.5 rounded bg-rose-500/8">
                        <span className="text-rose-500 font-bold">{a.price}</span>
                        <span className="text-sub">{a.size}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 2: THE 6 BRAND-NEW QUANT STRATEGIES ==================== */}
      {subTab === 'strategies' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {QUANT_STRATEGIES_CATALOG.map((strat) => {
              const isSelected = strat.key === strategyKey;
              const lbStat = leaderboard.find((l) => l.strategyKey === strat.key);
              return (
                <div
                  key={strat.key}
                  className={`glass-card rounded-3xl p-4 sm:p-5 border transition flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'border-blue-500/70 ring-2 ring-blue-500/20'
                      : 'border-[var(--glass-border)] hover:border-[var(--line-strong)]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="px-2.5 py-1 rounded-xl text-[10px] font-black text-white shadow-sm"
                        style={{ backgroundColor: strat.accentHex }}
                      >
                        {strat.code} · {strat.category}
                      </span>
                      <span className="text-[11px] font-extrabold text-emerald-500 num" dir="ltr">
                        Win {strat.targetWinRateRange} · R:R {strat.avgRiskReward}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-base font-black text-main">
                        {isFa ? strat.nameFa : strat.nameEn}
                      </h3>
                      <p className="text-xs text-sub mt-0.5">
                        {isFa ? strat.taglineFa : strat.taglineEn}
                      </p>
                    </div>

                    <ul className="space-y-1.5 text-[11.5px] text-sub">
                      {(isFa ? strat.methodologyFa : strat.methodologyEn).map((line, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>

                    {lbStat && (
                      <div className="p-2.5 rounded-2xl surface-soft border hairline grid grid-cols-3 gap-2 text-center num" dir="ltr">
                        <div>
                          <div className="text-[9.5px] text-dim">Return ({symbol})</div>
                          <div className={`text-xs font-black ${lbStat.totalReturnPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                            {fmtSignedPct(lbStat.totalReturnPct)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-dim">Profit Factor</div>
                          <div className="text-xs font-black text-main">{lbStat.profitFactor}</div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-dim">Max DD</div>
                          <div className="text-xs font-black text-amber-500">{lbStat.maxDrawdownPct}%</div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t hairline">
                    <button
                      type="button"
                      onClick={() => {
                        setStrategyKey(strat.key);
                        setSubTab('terminal');
                      }}
                      className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition cursor-pointer inline-flex items-center justify-center gap-1.5"
                    >
                      <CandlestickChart className="w-3.5 h-3.5" />
                      {isFa ? 'بارگذاری روی چارت' : 'Load on SuperChart'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStrategyKey(strat.key);
                        setSubTab('backtest');
                      }}
                      className="px-3 py-2 rounded-xl surface-soft border hairline hover:border-[var(--line-strong)] text-xs font-extrabold text-main transition cursor-pointer"
                    >
                      {isFa ? 'بک‌تست دقیق' : 'Backtest'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Interactive Nexus Quantum 6-Factor Weight Tuner */}
          <div className="glass-card rounded-3xl p-5 border border-[var(--glass-border)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-main flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-500" />
                  {isFa
                    ? 'تنظیم‌گر زنده وزن‌های موتور پرچم‌دار «نکسوس کوانتوم ۶ عاملی» (Nexus-6X)'
                    : 'Nexus Quantum 6-Factor Matrix — Live Institutional Weight Tuner'}
                </h3>
                <p className="text-xs text-sub">
                  {isFa
                    ? 'وزن هر فاکتور علّی (Causal) و حد نصاب شلیک سیگنال را تنظیم کنید و بلافاصله در استودیو بک‌تست بسنجید.'
                    : 'Customize each causal factor weight & firing threshold, then test immediately in Backtest Studio.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStrategyKey('nexus_quantum_matrix');
                  setSubTab('backtest');
                }}
                className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                {isFa ? 'اجرای بک‌تست با این وزن‌ها' : 'Run Backtest with Weights'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  { k: 'almaTrend', fa: 'روند گائوسی ALMA × HMA', en: 'ALMA × HMA Trend' },
                  { k: 'squeezeBreak', fa: 'انفجار نوسان و حجم', en: 'Squeeze & Vol Expansion' },
                  { k: 'vwapOrderflow', fa: 'جریان سفارشات VWAP + MFI', en: 'VWAP + MFI Orderflow' },
                  { k: 'liquiditySweep', fa: 'ساختار پیوت و کندل', en: 'Causal Swing Structure' },
                  { k: 'supertrendFlip', fa: 'قفل روند SuperTrend', en: 'SuperTrend Lock' },
                  { k: 'macdImpulse', fa: 'شتاب هیستوگرام MACD', en: 'MACD Impulse' },
                ] as const
              ).map((item) => (
                <div key={item.k} className="p-3 rounded-2xl surface-soft border hairline">
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-bold text-main">{isFa ? item.fa : item.en}</span>
                    <span className="num font-black text-cyan-500">{matrixWeights[item.k]}</span>
                  </div>
                  <SmoothSlider
                    min={0}
                    max={40}
                    step={2}
                    value={matrixWeights[item.k]}
                    onChange={(v) => setMatrixWeights((prev) => ({ ...prev, [item.k]: v }))}
                  />
                </div>
              ))}

              <div className="p-3 rounded-2xl surface-soft border border-cyan-500/30 sm:col-span-2">
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-extrabold text-main">
                    {isFa ? 'حد نصاب امتیاز تایید سیگنال (Confidence Threshold)' : 'Signal Firing Score Threshold'}
                  </span>
                  <span className="num font-black text-emerald-500">{matrixThreshold} / 100</span>
                </div>
                <SmoothSlider min={50} max={88} step={2} value={matrixThreshold} onChange={setMatrixThreshold} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: CAUSAL 3-TP BACKTEST STUDIO & HEAD-TO-HEAD ==================== */}
      {subTab === 'backtest' && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="glass-card rounded-3xl p-4 border border-[var(--glass-border)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold text-sub mb-1">
                {isFa ? 'موتور استراتژی جدید' : 'Quant Strategy Engine'}
              </label>
              <select
                value={strategyKey}
                onChange={(e) => setStrategyKey(e.target.value as QuantStrategyKey)}
                className="w-full h-10 px-3 rounded-xl surface-soft border border-[var(--line-strong)] text-xs font-extrabold text-main"
              >
                {QUANT_STRATEGIES_CATALOG.map((s) => (
                  <option key={s.key} value={s.key}>
                    {isFa ? s.nameFa : s.nameEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-sub mb-1">
                {isFa ? 'نماد و تایم‌فریم' : 'Symbol & Timeframe'}
              </label>
              <div className="flex gap-1.5">
                <select
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  className="flex-1 h-10 px-2.5 rounded-xl surface-soft border hairline text-xs font-black text-main num"
                  dir="ltr"
                >
                  {markets.map((m) => (
                    <option key={m.symbol} value={m.symbol}>{m.symbol}</option>
                  ))}
                </select>
                <select
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value as QuantTimeframe)}
                  className="w-20 h-10 px-2 rounded-xl surface-soft border hairline text-xs font-black text-main num"
                  dir="ltr"
                >
                  {TIMEFRAMES.map((tf) => (
                    <option key={tf} value={tf}>{tf}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-sub mb-1">
                {isFa ? `سرمایه اولیه ($${btCapital})` : `Initial Capital ($${btCapital})`}
              </label>
              <SmoothSlider min={100} max={10000} step={100} value={btCapital} onChange={setBtCapital} />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-sub mb-1">
                {isFa ? `ریسک هر معامله (${btRiskPct}%) · کندل (${btBars})` : `Risk/Trade (${btRiskPct}%) · Bars (${btBars})`}
              </label>
              <SmoothSlider min={0.5} max={5} step={0.5} value={btRiskPct} onChange={setBtRiskPct} />
            </div>

            <button
              type="button"
              disabled={btRunning}
              onClick={() => void runBacktestAndCompare()}
              className="h-10 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:brightness-110 text-white text-xs font-black shadow-md cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              {btRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {isFa ? 'اجرای شبیه‌ساز کوانت' : 'Run Causal Backtest'}
            </button>
          </div>

          {btResult && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              {/* Equity Curve + KPIs */}
              <div className="xl:col-span-8 glass-card rounded-3xl p-4 sm:p-5 border border-[var(--glass-border)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-main">
                      {isFa ? btResult.strategyNameFa : btResult.strategyNameEn} — {btResult.symbol} ({btResult.timeframe})
                    </h3>
                    <p className="text-[11px] text-dim">
                      {isFa
                        ? `تست‌شده روی ${btResult.barsTested} کندل با کارمزد، اسلیپیج و قفل ریسک‌فری ۳ مرحله‌ای`
                        : `Tested across ${btResult.barsTested} bars with realistic fees, slippage & 3-TP Break-Even lock`}
                    </p>
                  </div>
                  <div className="text-end num" dir="ltr">
                    <div className={`text-lg font-black ${btResult.netPnlUsd >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {fmtSignedUsd(btResult.netPnlUsd)} ({fmtSignedPct(btResult.totalReturnPct)})
                    </div>
                    <div className="text-[11px] text-dim">
                      Final Equity: <b className="text-main">${btResult.finalEquityUsd.toLocaleString('en-US')}</b>
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-2xl surface-soft border hairline">
                  <EquityCurveSvg points={btResult.equityCurve} positive={btResult.netPnlUsd >= 0} />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 num" dir="ltr">
                  <div className="p-3 rounded-2xl surface-soft border hairline">
                    <div className="text-[10px] text-dim">Win Rate / TP1 Hit</div>
                    <div className="text-sm font-black text-emerald-500">
                      {btResult.winRatePct}% <span className="text-xs text-sub">({btResult.tp1HitRatePct}% TP1)</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl surface-soft border hairline">
                    <div className="text-[10px] text-dim">Profit Factor</div>
                    <div className="text-sm font-black text-main">{btResult.profitFactor}</div>
                  </div>
                  <div className="p-3 rounded-2xl surface-soft border hairline">
                    <div className="text-[10px] text-dim">Sharpe / Sortino</div>
                    <div className="text-sm font-black text-blue-500">
                      {btResult.sharpeRatio} / {btResult.sortinoRatio}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl surface-soft border hairline">
                    <div className="text-[10px] text-dim">Max Drawdown</div>
                    <div className="text-sm font-black text-amber-500">
                      -{btResult.maxDrawdownPct}% (${btResult.maxDrawdownUsd})
                    </div>
                  </div>
                </div>
              </div>

              {/* Head-to-Head 6-Strategy Ranking */}
              <div className="xl:col-span-4 glass-card rounded-3xl p-4 sm:p-5 border border-[var(--glass-border)] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-main flex items-center gap-1.5">
                    <Trophy className="w-4 h-4 text-amber-500" />
                    {isFa ? 'رقابت هم‌زمان ۶ استراتژی جدید' : '6-Engine Head-to-Head Rank'}
                  </h3>
                  <span className="text-[10px] font-bold text-dim num" dir="ltr">{symbol} · {timeframe}</span>
                </div>

                <div className="space-y-2">
                  {leaderboard.map((row, idx) => (
                    <button
                      key={row.strategyKey}
                      type="button"
                      onClick={() => setStrategyKey(row.strategyKey)}
                      className={`w-full p-2.5 rounded-2xl border text-start transition cursor-pointer flex items-center justify-between gap-2 ${
                        row.strategyKey === strategyKey
                          ? 'bg-blue-500/12 border-blue-500/45'
                          : 'surface-soft border-transparent hover:border-[var(--line-strong)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-white/10 grid place-items-center text-[10px] font-black text-main">
                            #{idx + 1}
                          </span>
                          <span className="text-xs font-black text-main truncate">
                            {isFa ? row.nameFa : row.nameEn}
                          </span>
                        </div>
                        <div className="text-[10px] text-dim mt-0.5 num" dir="ltr">
                          Trades: {row.totalTrades} · Win: {row.winRatePct}% · PF: {row.profitFactor}
                        </div>
                      </div>
                      <div className="text-end shrink-0 num" dir="ltr">
                        <div className={`text-xs font-black ${row.totalReturnPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                          {fmtSignedPct(row.totalReturnPct)}
                        </div>
                        <div className="text-[10px] text-dim">DD -{row.maxDrawdownPct}%</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 4: MULTI-ASSET LIVE QUANT SIGNAL SCANNER ==================== */}
      {subTab === 'scanner' && (
        <div className="glass-card rounded-3xl p-4 sm:p-5 border border-[var(--glass-border)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-black text-main flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-500" />
                {isFa
                  ? 'اسکنر لحظه‌ای سیگنال‌های تاییدشده از هر ۶ موتور کوانت جدید'
                  : 'Real-Time Multi-Asset Quant Signal Matrix (All 6 Engines)'}
              </h2>
              <p className="text-xs text-sub">
                {isFa
                  ? 'هر سیگنال شامل نقطه ورود دقیق، ۳ پله تارگت R-Multiple، حد ضرر ATR و دکمه اجرای آنی در ترمینال است.'
                  : 'Every signal includes exact causal entry, 3 R-multiple TP stages, ATR invalidation & 1-click Perp execution.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadScanner()}
              className="px-3.5 py-2 rounded-xl surface-soft border hairline hover:border-[var(--line-strong)] text-xs font-extrabold text-main inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSignals ? 'animate-spin text-blue-500' : ''}`} />
              {isFa ? 'اسکن مجدد بازار' : 'Rescan Universe'}
            </button>
          </div>

          {loadingSignals && liveSignals.length === 0 ? (
            <div className="py-12 text-center text-xs text-sub">
              <Loader2 className="w-5 h-5 animate-spin text-blue-500 mx-auto mb-2" />
              {isFa ? 'در حال اسکن هم‌زمان رمزارزهای برتر با ۶ موتور کوانت...' : 'Scanning top markets across 6 quant engines...'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {liveSignals.map((sig, i) => {
                const isLong = sig.direction === 'LONG';
                return (
                  <div
                    key={`${sig.symbol}-${sig.strategyKey}-${i}`}
                    className="p-4 rounded-2xl surface-soft border border-[var(--glass-border)] flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <CoinIcon symbol={sig.symbol.replace(/USDT$/, '')} size={24} />
                          <span className="font-black text-sm text-main num" dir="ltr">{sig.symbol}</span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-500/12 text-blue-500 num" dir="ltr">
                            {sig.timeframe}
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                            isLong ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'
                          }`}
                        >
                          {sig.direction} · {sig.confidence}%
                        </span>
                      </div>

                      <div className="text-xs font-extrabold text-blue-500">
                        {isFa ? sig.strategyNameFa : sig.strategyNameEn}
                      </div>
                      <p className="text-[11px] text-sub leading-relaxed">
                        {isFa ? sig.reasonFa : sig.reasonEn}
                      </p>

                      <div className="p-2.5 rounded-xl bg-black/10 dark:bg-white/5 grid grid-cols-3 gap-2 text-[11px] num" dir="ltr">
                        <div>
                          <div className="text-[9.5px] text-dim">Entry</div>
                          <div className="font-black text-main">${sig.entryPriceFormatted}</div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-rose-400">Stop (-{sig.slPct}%)</div>
                          <div className="font-black text-rose-500">${sig.stopLoss}</div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-emerald-400">TP1 (+{sig.tp1Pct}%)</div>
                          <div className="font-black text-emerald-500">${sig.tp1}</div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePlaceOrder(sig)}
                        disabled={placingOrder}
                        className="flex-1 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black transition cursor-pointer inline-flex items-center justify-center gap-1"
                      >
                        <Target className="w-3.5 h-3.5" />
                        {isFa ? 'ورود آنی به معامله' : 'Execute Trade'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSymbol(sig.symbol);
                          setStrategyKey(sig.strategyKey);
                          setSubTab('terminal');
                        }}
                        className="px-3 py-2 rounded-xl border hairline hover:border-[var(--line-strong)] text-xs font-bold text-main cursor-pointer"
                      >
                        {isFa ? 'نمایش چارت' : 'Chart'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="pt-2 flex items-center gap-2 text-[11px] text-dim">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>
              {isFa
                ? 'تمامی سیگنال‌ها توسط موتورهای Causal بدون آینده‌نگری (Zero-Lookahead) تولید شده و مستقیماً با قوانین مدیریت سرمایه خزانه غیرحضانتی دلارینو هماهنگ هستند.'
                : 'All signals are strictly causal (zero-lookahead) and enforce non-custodial vault risk guardrails.'}
            </span>
          </div>
        </div>
      )}

      {/* Full-Screen Pine Script v6 / Python Strategy IDE Tab */}
      {subTab === 'pine_ide' && (
        <div className="space-y-4">
          {overview && (
            <TvSuperChartPro
              isFa={isFa}
              symbol={symbol}
              timeframe={timeframe}
              candles={overview.candles}
              snapshot={overview.telemetry}
              signals={overview.signalsOnChart}
              pineOverlay={pineOverlay}
              onSelectSymbol={(sym) => setSymbol(sym)}
            />
          )}
          <PineScriptIdeDock
            isFa={isFa}
            symbol={symbol}
            timeframe={timeframe}
            onApplyOverlay={(ov) => setPineOverlay(ov)}
            onClearOverlay={() => setPineOverlay(null)}
          />
        </div>
      )}

      {/* TradingView Webhook Bridge + 19 Free Alerts + CEX/Perp Exchange Connectors */}
      {subTab === 'tv_exchanges' && (
        <TradingViewAndExchangesHub
          isFa={isFa}
          symbol={symbol}
          timeframe={timeframe}
          onExecutedSignal={() => {
            void loadMarketsAndPositions();
            void onRefreshWallet();
          }}
        />
      )}
    </div>
  );
}
