import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Bot,
  Clock,
  Flame,
  Layers,
  PieChart,
  Radar,
  Scale,
  ShieldAlert,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { CopyPosition, SmartTrader } from '@dollarino/core';
import { t, type Lang } from '../i18n';
import { fmtHoldDuration, fmtSignedPct, fmtSignedUsd, fmtUsd } from '../lib/format';
import { ChainBadge } from './CoinIcon';
import { TomanEq } from './TomanContext';

interface AnalyticsPanelProps {
  lang: Lang;
  openPositions: CopyPosition[];
  closedPositions: CopyPosition[];
  traders: SmartTrader[];
}

type TimeRange = 'all' | '30d' | '7d' | '24h';
type SourceFilter = 'all' | 'copy_bot' | 'quick_scalp';

function getSourceBucket(p: CopyPosition): 'copy_bot' | 'quick_scalp' {
  if (p.source === 'quick_scalp' || p.source === 'compound_hunter') return 'quick_scalp';
  return 'copy_bot';
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  lang,
  openPositions,
  closedPositions,
  traders,
}) => {
  const isFa = lang === 'fa';
  const [range, setRange] = useState<TimeRange>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');

  const { filteredOpen, filteredClosed } = useMemo(() => {
    const now = Date.now();
    const cutoff =
      range === '24h'
        ? now - 24 * 3600_000
        : range === '7d'
          ? now - 7 * 86400_000
          : range === '30d'
            ? now - 30 * 86400_000
            : 0;

    const matchSource = (p: CopyPosition) =>
      sourceFilter === 'all' || getSourceBucket(p) === sourceFilter;

    const matchTime = (p: CopyPosition) => {
      if (!cutoff) return true;
      const ts = new Date(p.closedAt || p.openedAt).getTime();
      return Number.isFinite(ts) ? ts >= cutoff : true;
    };

    return {
      filteredOpen: openPositions.filter((p) => matchSource(p) && matchTime(p)),
      filteredClosed: closedPositions.filter((p) => matchSource(p) && matchTime(p)),
    };
  }, [openPositions, closedPositions, range, sourceFilter]);

  const stats = useMemo(() => {
    const all = [...filteredOpen, ...filteredClosed];
    const realized =
      filteredClosed.reduce((s, p) => s + p.realizedPnlUsd, 0) +
      filteredOpen.reduce((s, p) => s + p.realizedPnlUsd, 0);
    const unrealized = filteredOpen.reduce((s, p) => s + p.unrealizedPnlUsd, 0);
    const totalNet = realized + unrealized;
    const totalVolumeUsd = all.reduce((s, p) => s + Math.max(0, p.initialAmountUsd), 0);
    const avgTradeSizeUsd = all.length > 0 ? totalVolumeUsd / all.length : 0;
    const roiOnVolumePct = totalVolumeUsd > 0 ? (totalNet / totalVolumeUsd) * 100 : 0;

    const wins = filteredClosed.filter((p) => p.realizedPnlUsd > 0);
    const losses = filteredClosed.filter((p) => p.realizedPnlUsd < 0);
    const closedCount = filteredClosed.length;
    const winRate = closedCount > 0 ? (wins.length / closedCount) * 100 : 0;

    const grossWin = wins.reduce((s, p) => s + p.realizedPnlUsd, 0);
    const grossLoss = Math.abs(losses.reduce((s, p) => s + p.realizedPnlUsd, 0));
    const avgWin = wins.length > 0 ? grossWin / wins.length : 0;
    const avgLoss = losses.length > 0 ? grossLoss / losses.length : 0;
    const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? 9.9 : 0;
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 9.9 : 0;
    const expectancyUsd = closedCount > 0 ? filteredClosed.reduce((s, p) => s + p.realizedPnlUsd, 0) / closedCount : 0;

    // Chronological cumulative equity curve, Max Drawdown, Sharpe estimate, Streaks
    const chronoClosed = [...filteredClosed].sort(
      (a, b) => new Date(a.closedAt || a.openedAt).getTime() - new Date(b.closedAt || b.openedAt).getTime()
    );

    const curvePoints: number[] = [0];
    let cum = 0;
    let peak = 0;
    let maxDdUsd = 0;
    let maxWinStreak = 0;
    let maxLossStreak = 0;
    let curWin = 0;
    let curLoss = 0;
    const returnsPct: number[] = [];

    for (const p of chronoClosed) {
      cum += p.realizedPnlUsd;
      curvePoints.push(Number(cum.toFixed(2)));
      if (cum > peak) peak = cum;
      const dd = peak - cum;
      if (dd > maxDdUsd) maxDdUsd = dd;

      if (p.realizedPnlUsd > 0) {
        curWin += 1;
        curLoss = 0;
        if (curWin > maxWinStreak) maxWinStreak = curWin;
      } else if (p.realizedPnlUsd < 0) {
        curLoss += 1;
        curWin = 0;
        if (curLoss > maxLossStreak) maxLossStreak = curLoss;
      }

      if (p.initialAmountUsd > 0) {
        returnsPct.push((p.realizedPnlUsd / p.initialAmountUsd) * 100);
      }
    }

    const meanRet = returnsPct.length > 0 ? returnsPct.reduce((a, b) => a + b, 0) / returnsPct.length : 0;
    const variance =
      returnsPct.length > 1
        ? returnsPct.reduce((a, r) => a + (r - meanRet) ** 2, 0) / (returnsPct.length - 1)
        : 0;
    const stdRet = Math.sqrt(variance);
    const sharpeEst = stdRet > 0.01 ? Number(((meanRet / stdRet) * Math.sqrt(Math.min(30, returnsPct.length))).toFixed(2)) : 0;

    const maxDdPct =
      totalVolumeUsd > 0
        ? Math.min(99, (maxDdUsd / Math.max(avgTradeSizeUsd * 5, peak || totalVolumeUsd * 0.25)) * 100)
        : 0;

    // Average hold duration (ms)
    const holdDurationsMs: number[] = [];
    for (const p of chronoClosed) {
      if (p.openedAt && p.closedAt) {
        const d = new Date(p.closedAt).getTime() - new Date(p.openedAt).getTime();
        if (d > 0) holdDurationsMs.push(d);
      }
    }
    const avgHoldMs =
      holdDurationsMs.length > 0
        ? holdDurationsMs.reduce((a, b) => a + b, 0) / holdDurationsMs.length
        : 0;

    // Daily PnL Buckets (last 10 active days)
    const dayMap = new Map<string, { day: string; pnl: number; count: number }>();
    for (const p of chronoClosed) {
      const dStr = (p.closedAt || p.openedAt).slice(5, 10);
      const prev = dayMap.get(dStr) || { day: dStr, pnl: 0, count: 0 };
      prev.pnl += p.realizedPnlUsd;
      prev.count += 1;
      dayMap.set(dStr, prev);
    }
    const dailyBars = Array.from(dayMap.values()).slice(-10);

    // Best & Worst trades
    let bestTrade: CopyPosition | null = null;
    let worstTrade: CopyPosition | null = null;
    for (const p of all) {
      const pnl = p.realizedPnlUsd + p.unrealizedPnlUsd;
      if (!bestTrade || pnl > bestTrade.realizedPnlUsd + bestTrade.unrealizedPnlUsd) bestTrade = p;
      if (!worstTrade || pnl < worstTrade.realizedPnlUsd + worstTrade.unrealizedPnlUsd) worstTrade = p;
    }

    // Strategy / Engine Breakdown (Copy-Trade vs DEX Radar — Compound applies inline on both)
    const vaultBuckets: Array<{
      id: 'copy_bot' | 'quick_scalp';
      fa: string;
      en: string;
      trades: number;
      wins: number;
      pnl: number;
      accent: string;
      Icon: typeof Bot;
    }> = [
      { id: 'copy_bot', fa: 'کپی‌ترید نهنگ‌ها', en: 'Whale Copy-Trade', trades: 0, wins: 0, pnl: 0, accent: 'text-blue-500', Icon: Bot },
      { id: 'quick_scalp', fa: 'رادار زنده دکس', en: 'Live DEX Radar', trades: 0, wins: 0, pnl: 0, accent: 'text-violet-500', Icon: Radar },
    ];
    for (const p of all) {
      const b = vaultBuckets.find((x) => x.id === getSourceBucket(p));
      if (!b) continue;
      const net = p.realizedPnlUsd + p.unrealizedPnlUsd;
      b.trades += 1;
      if (net > 0) b.wins += 1;
      b.pnl += net;
    }

    // Chain Exposure (Open + Total PnL per chain)
    const chainMap = new Map<string, { amount: number; pnl: number; trades: number }>();
    for (const p of all) {
      const prev = chainMap.get(p.chain) || { amount: 0, pnl: 0, trades: 0 };
      prev.amount += p.status === 'open' ? p.remainingAmountUsd : 0;
      prev.pnl += p.realizedPnlUsd + p.unrealizedPnlUsd;
      prev.trades += 1;
      chainMap.set(p.chain, prev);
    }
    const totalOpenVal = Array.from(chainMap.values()).reduce((a, b) => a + b.amount, 0);
    const chainBreakdown = Array.from(chainMap.entries())
      .map(([chain, v]) => ({
        chain: chain as CopyPosition['chain'],
        amount: v.amount,
        pnl: v.pnl,
        trades: v.trades,
        pct: totalOpenVal > 0 ? Math.round((v.amount / totalOpenVal) * 100) : 0,
      }))
      .sort((a, b) => b.trades - a.trades);

    // Trader Attribution Leaderboard
    const traderMap = new Map<string, { name: string; trades: number; wins: number; pnl: number }>();
    for (const p of all) {
      const key = p.traderId || (p.source === 'compound_hunter' ? 'compound' : 'quick-scalp');
      const trName =
        traders.find((tr) => tr.id === key)?.name ||
        p.traderName ||
        (key === 'compound'
          ? t(lang, 'استراتژی سود مرکب', 'Compound Strategy')
          : t(lang, 'اسکلپ دستی رادار', 'Radar Scalp'));
      const prev = traderMap.get(key) || { name: trName, trades: 0, wins: 0, pnl: 0 };
      const net = p.realizedPnlUsd + p.unrealizedPnlUsd;
      prev.trades += 1;
      if (net > 0) prev.wins += 1;
      prev.pnl += net;
      traderMap.set(key, prev);
    }
    const attribution = Array.from(traderMap.values())
      .sort((a, b) => b.pnl - a.pnl)
      .slice(0, 6);

    return {
      realized,
      unrealized,
      totalNet,
      totalVolumeUsd,
      avgTradeSizeUsd,
      roiOnVolumePct,
      winsCount: wins.length,
      lossesCount: losses.length,
      closedCount,
      winRate,
      avgWin,
      avgLoss,
      payoffRatio,
      profitFactor,
      expectancyUsd,
      curvePoints,
      peak,
      maxDdUsd,
      maxDdPct,
      sharpeEst,
      maxWinStreak,
      maxLossStreak,
      avgHoldMs,
      dailyBars,
      bestTrade,
      worstTrade,
      vaultBuckets,
      chainBreakdown,
      attribution,
      totalCount: all.length,
    };
  }, [filteredOpen, filteredClosed, traders, lang]);

  // SVG Equity Curve Geometry
  const equitySvg = useMemo(() => {
    const pts = stats.curvePoints;
    const W = 560;
    const H = 156;
    const padX = 12;
    const padY = 16;
    const min = Math.min(0, ...pts);
    const max = Math.max(0.5, ...pts);
    const span = Math.max(0.5, max - min);
    const xOf = (i: number) =>
      pts.length <= 1 ? padX : padX + (i / (pts.length - 1)) * (W - padX * 2);
    const yOf = (v: number) => H - padY - ((v - min) / span) * (H - padY * 2);

    const coords = pts.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`);
    const linePath = coords.length > 1 ? `M ${coords.join(' L ')}` : `M ${padX},${yOf(0)} L ${W - padX},${yOf(0)}`;
    const areaPath =
      coords.length > 1
        ? `${linePath} L ${xOf(pts.length - 1).toFixed(1)},${(H - padY).toFixed(1)} L ${xOf(0).toFixed(1)},${(H - padY).toFixed(1)} Z`
        : '';
    const zeroY = yOf(0);
    const lastVal = pts[pts.length - 1] ?? 0;
    const lastX = xOf(pts.length - 1);
    const lastY = yOf(lastVal);
    return { W, H, linePath, areaPath, zeroY, lastX, lastY, positive: lastVal >= 0 };
  }, [stats.curvePoints]);

  const maxDailyAbs = Math.max(1, ...stats.dailyBars.map((d) => Math.abs(d.pnl)));

  return (
    <section className="panel rounded-[26px] p-4 sm:p-6 space-y-5 border hairline">
      {/* Header + Pro Timeframe & Vault Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-300 shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-black text-main">
                {t(lang, 'استودیو آمار و آنالیتیکس حرفه‌ای کوانت', 'Institutional Quant Performance & Risk Analytics')}
              </h3>
              <span className="text-[10.5px] font-black text-blue-600 dark:text-sky-300 bg-blue-500/12 px-2.5 py-0.5 rounded-full num">
                {t(lang, `${stats.totalCount} معامله`, `${stats.totalCount} Trades`)}
              </span>
            </div>
            <p className="text-[11px] text-sub mt-0.5">
              {t(
                lang,
                'منحنی رشد سرمایه، حداکثر افت (Drawdown)، امید ریاضی، نسبت شارپ، فاکتور سود و مقایسه تریدرها و استراتژی‌ها',
                'Equity curve, Max Drawdown, Expectancy, Sharpe estimate, Profit Factor & Strategy attribution'
              )}
            </p>
          </div>
        </div>

        {/* Interactive Filter Pills */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
          <div className="grid grid-cols-4 sm:inline-flex items-center gap-1 p-1 rounded-xl surface-soft border hairline">
            {(
              [
                { id: 'all', fa: 'همه', en: 'ALL' },
                { id: '30d', fa: '۳۰ روز', en: '30D' },
                { id: '7d', fa: '۷ روز', en: '7D' },
                { id: '24h', fa: '۲۴ساعت', en: '24H' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg text-[10.5px] font-black transition cursor-pointer text-center ${
                  range === r.id ? 'bg-blue-600 text-white shadow-xs' : 'text-sub hover:text-main'
                }`}
              >
                {isFa ? r.fa : r.en}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-xl surface-soft border hairline">
            {(
              [
                { id: 'all', fa: 'کل موتورها', en: 'All' },
                { id: 'copy_bot', fa: 'کپی‌ترید', en: 'Copy' },
                { id: 'quick_scalp', fa: 'رادار دکس', en: 'Radar' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSourceFilter(s.id)}
                className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg text-[10.5px] font-extrabold transition cursor-pointer text-center ${
                  sourceFilter === s.id ? 'bg-indigo-600 text-white shadow-xs' : 'text-sub hover:text-main'
                }`}
              >
                {isFa ? s.fa : s.en}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 8 INSTITUTIONAL QUANT KPI TILES */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="surface-soft rounded-2xl p-3.5 border hairline">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-dim">
            <span>{t(lang, 'سود/زیان خالص کل', 'Total Net PnL')}</span>
            {stats.totalNet >= 0 ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
            )}
          </div>
          <div dir="ltr" className={`w-fit text-lg sm:text-xl font-black num mt-1 ${stats.totalNet >= 0 ? 'text-jade' : 'text-loss'}`}>
            {fmtSignedUsd(stats.totalNet)}
          </div>
          <TomanEq usd={stats.totalNet} signed compact lang={lang} className={`text-[10px] font-bold ${stats.totalNet >= 0 ? 'text-jade/90' : 'text-loss/90'}`} />
          <div className="text-[10px] text-sub num mt-0.5 flex items-center justify-between gap-1">
            <span>{t(lang, 'بازده حجم:', 'Vol ROI:')}</span>
            <strong dir="ltr" className={stats.roiOnVolumePct >= 0 ? 'text-jade' : 'text-loss'}>
              {fmtSignedPct(stats.roiOnVolumePct)}
            </strong>
          </div>
        </div>

        <div className="surface-soft rounded-2xl p-3.5 border hairline">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-dim">
            <span>{t(lang, 'نرخ برد (Win Rate)', 'Win Rate')}</span>
            <Target className="w-3.5 h-3.5 text-blue-500" />
          </div>
          <div className="text-lg sm:text-xl font-black text-main num mt-1">
            {stats.winRate.toFixed(1)}%
          </div>
          <div className="mt-1.5 h-1.5 rounded-full bg-slate-500/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400"
              style={{ width: `${Math.min(100, Math.max(4, stats.winRate))}%` }}
            />
          </div>
          <div className="text-[10px] text-dim num mt-1">
            {stats.winsCount}W / {stats.lossesCount}L ({stats.closedCount} {t(lang, 'بسته', 'closed')})
          </div>
        </div>

        <div className="surface-soft rounded-2xl p-3.5 border hairline">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-dim">
            <span>{t(lang, 'فاکتور سود / Payoff', 'Profit Factor & Payoff')}</span>
            <Scale className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div className="text-lg sm:text-xl font-black text-main num mt-1">
            {stats.profitFactor.toFixed(2)}x
          </div>
          <div className="text-[10px] text-sub num mt-0.5 flex items-center justify-between gap-1">
            <span>{t(lang, 'نسبت برد/باخت:', 'Payoff:')}</span>
            <strong className="text-blue-600 dark:text-sky-300">{stats.payoffRatio.toFixed(2)}x</strong>
          </div>
        </div>

        <div className="surface-soft rounded-2xl p-3.5 border hairline">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-dim">
            <span>{t(lang, 'امید ریاضی (EV/Trade)', 'Expectancy / Trade')}</span>
            <Activity className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <div dir="ltr" className={`w-fit text-lg sm:text-xl font-black num mt-1 ${stats.expectancyUsd >= 0 ? 'text-jade' : 'text-loss'}`}>
            {fmtSignedUsd(stats.expectancyUsd)}
          </div>
          <TomanEq usd={stats.expectancyUsd} signed compact lang={lang} className="text-[10px] font-bold text-sub" />
          <div className="text-[10px] text-dim num mt-0.5 flex items-center justify-between gap-1">
            <span>Avg W/L:</span>
            <span>+${stats.avgWin.toFixed(1)} / -${stats.avgLoss.toFixed(1)}</span>
          </div>
        </div>

        <div className="surface-soft rounded-2xl p-3.5 border hairline">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-dim">
            <span>{t(lang, 'حداکثر افت (Max DD)', 'Max Drawdown')}</span>
            <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
          </div>
          <div dir="ltr" className="w-fit text-lg sm:text-xl font-black text-rose-500 num mt-1">
            -{fmtUsd(stats.maxDdUsd, 2)}
          </div>
          <TomanEq usd={stats.maxDdUsd} compact lang={lang} className="text-[10px] font-bold text-rose-500/80" />
          <div className="text-[10px] text-dim num mt-0.5">
            {t(lang, `افت نسبی ~${stats.maxDdPct.toFixed(1)}% · قله ${fmtSignedUsd(stats.peak)}`, `~${stats.maxDdPct.toFixed(1)}% DD · Peak ${fmtSignedUsd(stats.peak)}`)}
          </div>
        </div>

        <div className="surface-soft rounded-2xl p-3.5 border hairline">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-dim">
            <span>{t(lang, 'نسبت شارپ (Sharpe)', 'Sharpe Estimate')}</span>
            <Flame className="w-3.5 h-3.5 text-violet-500" />
          </div>
          <div className={`text-lg sm:text-xl font-black num mt-1 ${stats.sharpeEst >= 1 ? 'text-jade' : stats.sharpeEst >= 0 ? 'text-main' : 'text-loss'}`}>
            {stats.sharpeEst.toFixed(2)}
          </div>
          <div className="text-[10px] text-dim mt-0.5">
            {stats.sharpeEst >= 1.5
              ? t(lang, 'کیفیت ریسک عالی', 'Institutional Grade')
              : stats.sharpeEst >= 0.5
                ? t(lang, 'کیفیت ریسک متعادل', 'Healthy Risk Ratio')
                : t(lang, 'نیاز به بهینه‌سازی SL/TP', 'Optimize SL/TP')}
          </div>
        </div>

        <div className="surface-soft rounded-2xl p-3.5 border hairline">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-dim">
            <span>{t(lang, 'رشته‌برد / رشته‌ضرر', 'Best / Worst Streak')}</span>
            <Award className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div className="text-lg sm:text-xl font-black num mt-1 flex items-center gap-2">
            <span className="text-jade">{stats.maxWinStreak}W</span>
            <span className="text-dim text-xs">/</span>
            <span className="text-loss">{stats.maxLossStreak}L</span>
          </div>
          <div className="text-[10px] text-dim num mt-0.5">
            {t(lang, `میانگین سایز: ${fmtUsd(stats.avgTradeSizeUsd, 1)}`, `Avg Size: ${fmtUsd(stats.avgTradeSizeUsd, 1)}`)}
          </div>
        </div>

        <div className="surface-soft rounded-2xl p-3.5 border hairline">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-dim">
            <span>{t(lang, 'میانگین زمان نگهداری', 'Avg Hold Time')}</span>
            <Clock className="w-3.5 h-3.5 text-sky-500" />
          </div>
          <div className="text-lg sm:text-xl font-black text-main num mt-1">
            {stats.avgHoldMs > 0
              ? fmtHoldDuration(new Date(Date.now() - stats.avgHoldMs).toISOString(), new Date().toISOString(), !isFa)
              : '—'}
          </div>
          <div className="text-[10px] text-dim num mt-0.5">
            {t(lang, `حجم کل معاملات: ${fmtUsd(stats.totalVolumeUsd, 0)}`, `Volume: ${fmtUsd(stats.totalVolumeUsd, 0)}`)}
          </div>
        </div>
      </div>

      {/* INTERACTIVE CUMULATIVE EQUITY CURVE + DAILY PNL BAR CHART */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <div className="lg:col-span-7 surface-soft rounded-2xl p-4 border hairline space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs font-black text-main">
              <TrendingUp className="w-4 h-4 text-emerald-500" />
              {t(lang, 'منحنی تجمعی سود محقق‌شده (Cumulative Equity Curve)', 'Cumulative Realized Equity Curve')}
            </div>
            <div className="flex items-center gap-2 text-[10.5px] font-bold num">
              <span className="text-dim">{t(lang, 'محقق‌شده:', 'Realized:')}</span>
              <span dir="ltr" className={stats.realized >= 0 ? 'text-jade font-black' : 'text-loss font-black'}>
                {fmtSignedUsd(stats.realized)}
              </span>
              <span className="text-dim">·</span>
              <span className="text-dim">{t(lang, 'شناور:', 'Open:')}</span>
              <span dir="ltr" className={stats.unrealized >= 0 ? 'text-jade font-black' : 'text-loss font-black'}>
                {fmtSignedUsd(stats.unrealized)}
              </span>
            </div>
          </div>

          <div className="w-full overflow-hidden rounded-xl bg-slate-950/35 dark:bg-slate-950/55 border hairline p-2">
            <svg viewBox={`0 0 ${equitySvg.W} ${equitySvg.H}`} className="w-full h-[156px] block">
              <defs>
                <linearGradient id="eqGradFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={equitySvg.positive ? '#10B981' : '#F43F5E'} stopOpacity="0.38" />
                  <stop offset="100%" stopColor={equitySvg.positive ? '#10B981' : '#F43F5E'} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {/* Zero Reference Line */}
              <line
                x1="12"
                y1={equitySvg.zeroY}
                x2={equitySvg.W - 12}
                y2={equitySvg.zeroY}
                stroke="rgba(148,163,184,0.3)"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
              {equitySvg.areaPath && <path d={equitySvg.areaPath} fill="url(#eqGradFill)" />}
              <path
                d={equitySvg.linePath}
                fill="none"
                stroke={equitySvg.positive ? '#34D399' : '#FB7185'}
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle
                cx={equitySvg.lastX}
                cy={equitySvg.lastY}
                r="4.5"
                fill={equitySvg.positive ? '#34D399' : '#FB7185'}
                stroke="#ffffff"
                strokeWidth="1.6"
              />
            </svg>
          </div>
        </div>

        {/* Daily PnL Bars */}
        <div className="lg:col-span-5 surface-soft rounded-2xl p-4 border hairline flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black text-main">
              <BarChart3 className="w-4 h-4 text-blue-500" />
              {t(lang, 'سود و زیان روزانه معاملات', 'Daily Realized PnL Bars')}
            </div>
            <span className="text-[10px] text-dim font-bold num">
              {stats.dailyBars.length} {t(lang, 'روز فعال', 'days')}
            </span>
          </div>

          {stats.dailyBars.length === 0 ? (
            <div className="text-xs text-sub py-10 text-center">
              {t(lang, 'پس از بسته شدن معاملات، نمودار سود/زیان روزانه نمایش داده می‌شود.', 'Close trades to populate daily PnL bars.')}
            </div>
          ) : (
            <div className="h-[156px] flex items-end justify-between gap-1.5 px-1 pt-4 pb-1">
              {stats.dailyBars.map((d) => {
                const hPct = Math.max(10, Math.round((Math.abs(d.pnl) / maxDailyAbs) * 100));
                const pos = d.pnl >= 0;
                return (
                  <div key={d.day} className="flex-1 flex flex-col items-center justify-end h-full gap-1 min-w-0">
                    <span dir="ltr" className={`num text-[9px] font-black truncate ${pos ? 'text-jade' : 'text-loss'}`}>
                      {pos ? '+' : '-'}${Math.abs(d.pnl).toFixed(0)}
                    </span>
                    <div className="w-full flex-1 flex items-end justify-center">
                      <div
                        title={`${d.day}: ${fmtSignedUsd(d.pnl)} (${d.count})`}
                        className={`w-full max-w-[26px] rounded-t-lg transition-all ${
                          pos
                            ? 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                            : 'bg-gradient-to-t from-rose-600 to-rose-400'
                        }`}
                        style={{ height: `${hPct}%` }}
                      />
                    </div>
                    <span className="text-[9px] font-mono text-dim truncate">{d.day}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 2-ENGINE PERFORMANCE COMPARISON (Copy-Trade vs DEX Radar) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {stats.vaultBuckets.map((vb) => {
          const VIcon = vb.Icon;
          const wr = vb.trades > 0 ? Math.round((vb.wins / vb.trades) * 100) : 0;
          return (
            <div key={vb.id} className="surface-soft rounded-2xl p-3.5 border hairline space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <VIcon className={`w-4 h-4 shrink-0 ${vb.accent}`} />
                  <span className="text-xs font-black text-main truncate">{isFa ? vb.fa : vb.en}</span>
                </div>
                <span className="text-[10px] font-bold text-dim num">{vb.trades} {t(lang, 'معامله', 'trades')}</span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span dir="ltr" className={`num text-base font-black ${vb.pnl >= 0 ? 'text-jade' : 'text-loss'}`}>
                    {fmtSignedUsd(vb.pnl)}
                  </span>
                  <TomanEq usd={vb.pnl} signed compact lang={lang} className="block text-[9.5px] font-bold text-dim" />
                </div>
                <span className="num text-[11px] font-extrabold text-sub">
                  {t(lang, `نرخ برد ${wr}%`, `WR ${wr}%`)}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-500/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400"
                  style={{ width: `${Math.min(100, Math.max(vb.trades > 0 ? 6 : 0, wr))}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* BOTTOM ROW: CHAIN EXPOSURE + TRADER ATTRIBUTION + BEST & WORST TRADES */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
        <div className="surface-soft rounded-2xl p-4 border hairline">
          <div className="flex items-center gap-2 text-xs font-black text-main mb-3">
            <PieChart className="w-4 h-4 text-blue-500" />
            {t(lang, 'تفکیک شبکه‌ها و تمرکز سرمایه', 'Chain Exposure & PnL')}
          </div>
          {stats.chainBreakdown.length === 0 ? (
            <div className="text-xs text-sub py-2">
              {t(lang, 'داده‌ای در این بازه ثبت نشده است.', 'No chain data in this range.')}
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats.chainBreakdown.map((item) => (
                <div key={item.chain} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-1.5">
                      <ChainBadge chain={item.chain} />
                      <span className="text-[10px] text-dim num">({item.trades})</span>
                    </div>
                    <div className="flex items-center gap-2 num">
                      <span className="text-[11px] text-sub">{fmtUsd(item.amount, 0)}</span>
                      <span dir="ltr" className={`font-black ${item.pnl >= 0 ? 'text-jade' : 'text-loss'}`}>
                        {fmtSignedUsd(item.pnl)}
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-500/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-400"
                      style={{ width: `${Math.max(8, item.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="surface-soft rounded-2xl p-4 border hairline">
          <div className="flex items-center gap-2 text-xs font-black text-main mb-3">
            <Award className="w-4 h-4 text-amber-500" />
            {t(lang, 'سهم سودآوری به تفکیک تریدر / استراتژی', 'PnL Attribution by Trader / Strategy')}
          </div>
          {stats.attribution.length === 0 ? (
            <div className="text-xs text-sub py-2">
              {t(lang, 'هنوز معامله‌ای در این بازه ثبت نشده است.', 'No attributed trades yet.')}
            </div>
          ) : (
            <div className="space-y-2">
              {stats.attribution.map((row) => {
                const wr = row.trades > 0 ? Math.round((row.wins / row.trades) * 100) : 0;
                return (
                  <div key={row.name} className="flex items-center justify-between text-xs py-1 border-b hairline last:border-0 gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-main truncate">{row.name}</div>
                      <div className="text-[10px] text-dim num">
                        {row.trades} {t(lang, 'معامله', 'trades')} · WR {wr}%
                      </div>
                    </div>
                    <span dir="ltr" className={`font-black num shrink-0 ${row.pnl >= 0 ? 'text-jade' : 'text-loss'}`}>
                      {fmtSignedUsd(row.pnl)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="surface-soft rounded-2xl p-4 border hairline space-y-3">
          <div className="flex items-center gap-2 text-xs font-black text-main">
            <Layers className="w-4 h-4 text-emerald-500" />
            {t(lang, 'بهترین و بدترین معامله', 'Best & Worst Trades')}
          </div>

          <div className="rounded-xl panel p-3 border border-emerald-500/25 space-y-1">
            <div className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-300">
              {t(lang, 'بیشترین سود (Top Winner)', 'Top Winner')}
            </div>
            {stats.bestTrade ? (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-black text-main truncate">{stats.bestTrade.tokenSymbol}</div>
                  <div className="text-[10px] text-dim truncate">{stats.bestTrade.traderName || stats.bestTrade.chain}</div>
                </div>
                <span dir="ltr" className="num text-sm font-black text-jade shrink-0">
                  {fmtSignedUsd(stats.bestTrade.realizedPnlUsd + stats.bestTrade.unrealizedPnlUsd)}
                </span>
              </div>
            ) : (
              <div className="text-xs text-dim">—</div>
            )}
          </div>

          <div className="rounded-xl panel p-3 border border-rose-500/25 space-y-1">
            <div className="text-[10px] font-extrabold text-rose-600 dark:text-rose-300">
              {t(lang, 'بیشترین ضرر (Largest Loss)', 'Largest Loss')}
            </div>
            {stats.worstTrade && stats.worstTrade.realizedPnlUsd + stats.worstTrade.unrealizedPnlUsd < 0 ? (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-black text-main truncate">{stats.worstTrade.tokenSymbol}</div>
                  <div className="text-[10px] text-dim truncate">{stats.worstTrade.traderName || stats.worstTrade.chain}</div>
                </div>
                <span dir="ltr" className="num text-sm font-black text-loss shrink-0">
                  {fmtSignedUsd(stats.worstTrade.realizedPnlUsd + stats.worstTrade.unrealizedPnlUsd)}
                </span>
              </div>
            ) : (
              <div className="text-xs text-dim">{t(lang, 'بدون معامله ضررده', 'No losing trades')}</div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
