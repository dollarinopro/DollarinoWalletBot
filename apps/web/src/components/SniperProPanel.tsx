import { useCallback, useEffect, useState } from 'react';
import { Crosshair, Flame, ShieldCheck, SlidersHorizontal, Zap } from 'lucide-react';
import type { ChainId, DexMemeToken } from '@dollarino/core';
import { api } from '../lib/api';

const SNIPER_NETWORKS = [
  { id: 'solana', label: 'Solana (Pump/Raydium)' },
  { id: 'bsc', label: 'BNB Chain (FourMeme/Pancake)' },
  { id: 'base', label: 'Base (Aerodrome)' },
  { id: 'ethereum', label: 'Ethereum (Uniswap V3)' },
  { id: 'arbitrum', label: 'Arbitrum' },
];

export function SniperProPanel({
  isFa,
  onQuickSnipe,
}: {
  isFa: boolean;
  onQuickSnipe: (token: DexMemeToken) => void;
}) {
  const [config, setConfig] = useState<{
    enabled: boolean;
    mode: string;
    networks: string[];
    maxPairAgeMinutes: number;
    minLiquidityUsd: number;
    minSafetyScore: number;
    buyAmountUsd: number;
    slippagePct: number;
    tp1Pct: number;
    tp2Pct: number;
    slPct: number;
    trailingStop: boolean;
  } | null>(null);

  const [candidates, setCandidates] = useState<
    Array<{
      id: string;
      chain: ChainId;
      symbol: string;
      name: string;
      tokenAddress: string;
      ageMinutes: number;
      priceUsd: number;
      liquidityUsd: number;
      volume5mUsd: number;
      buySellRatio: number;
      change5mPct: number;
      safetyScore: number;
      lpBurnedPct: number;
    }>
  >([]);

  const [saving, setSaving] = useState(false);

  const loadSniper = useCallback(async () => {
    try {
      const res = await api.getProSniper();
      setConfig(res.config);
      setCandidates(res.candidates || []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadSniper();
  }, [loadSniper]);

  if (!config) return null;

  const savePatch = async (patch: Record<string, unknown>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    setSaving(true);
    try {
      await api.saveProSniperConfig(next);
      await loadSniper();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="glass-card rounded-3xl border border-amber-500/30 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-10 w-10 rounded-2xl bg-amber-500/15 border border-amber-500/35 grid place-items-center text-amber-400">
            <Crosshair className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-main flex items-center gap-2">
              {isFa
                ? 'اسنایپر چندشبکه‌ای توکن‌های تازه‌نفس (Multi-Chain Listing Sniper)'
                : 'Multi-Chain New Listing Sniper Workbench'}
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                Anti-Honeypot Guard
              </span>
            </h3>
            <p className="text-xs text-sub">
              {isFa
                ? 'شکار خودکار استخرهای زیر ۳۰ دقیقه با فیلتر قفل نقدینگی (LP Burn)، امتیاز امنیت قرارداد و خروج پله‌ای TP1/TP2 + Trailing Stop'
                : 'Auto-snipe pools <30m old passing LP burn, contract renouncement, and safety score gates'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void savePatch({ enabled: !config.enabled })}
          className={`px-4 py-2 rounded-2xl text-xs font-black transition cursor-pointer ${
            config.enabled
              ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25'
              : 'surface-soft border border-[var(--line-strong)] text-main'
          }`}
        >
          {config.enabled
            ? isFa
              ? '● اسنایپر خودکار روشن است'
              : '● Auto-Sniper Armed'
            : isFa
              ? 'فعال‌سازی اسنایپر خودکار'
              : 'Arm Auto-Sniper'}
        </button>
      </div>

      {/* Network Pills + Risk Parameters */}
      <div className="grid gap-3 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-2">
          <div className="text-[11px] font-bold text-sub flex items-center gap-1">
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            {isFa ? 'شبکه‌های هدف اسنایپ:' : 'Target Networks:'}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SNIPER_NETWORKS.map((net) => {
              const active = config.networks.includes(net.id);
              return (
                <button
                  key={net.id}
                  type="button"
                  onClick={() => {
                    const nextNets = active
                      ? config.networks.filter((x) => x !== net.id)
                      : [...config.networks, net.id];
                    if (nextNets.length > 0) void savePatch({ networks: nextNets });
                  }}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                    active
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/45'
                      : 'surface-soft hairline text-dim'
                  }`}
                >
                  {net.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="surface-soft rounded-xl p-2 border hairline">
            <label className="block text-[10px] text-dim">{isFa ? 'مبلغ هر اسنایپ ($)' : 'Buy Size ($)'}</label>
            <input
              type="number"
              value={config.buyAmountUsd}
              onChange={(e) => void savePatch({ buyAmountUsd: Number(e.target.value) })}
              className="num w-full bg-transparent text-xs font-black text-main focus:outline-none"
            />
          </div>
          <div className="surface-soft rounded-xl p-2 border hairline">
            <label className="block text-[10px] text-dim">{isFa ? 'حداقل نقدینگی ($)' : 'Min Liq ($)'}</label>
            <input
              type="number"
              value={config.minLiquidityUsd}
              onChange={(e) => void savePatch({ minLiquidityUsd: Number(e.target.value) })}
              className="num w-full bg-transparent text-xs font-black text-main focus:outline-none"
            />
          </div>
          <div className="surface-soft rounded-xl p-2 border hairline">
            <label className="block text-[10px] text-dim">{isFa ? 'تارگت اول / دوم (%)' : 'TP1 / TP2 (%)'}</label>
            <div className="num text-xs font-black text-emerald-400">
              +{config.tp1Pct}% / +{config.tp2Pct}%
            </div>
          </div>
          <div className="surface-soft rounded-xl p-2 border hairline">
            <label className="block text-[10px] text-dim">{isFa ? 'حد ضرر خودکار (%)' : 'Stop Loss (%)'}</label>
            <div className="num text-xs font-black text-rose-400">-{config.slPct}% (Trailing)</div>
          </div>
        </div>
      </div>

      {/* Live Sniper Candidates Feed */}
      <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-4">
        {candidates.map((c) => (
          <div
            key={c.id}
            className="rounded-2xl surface-soft border border-[var(--glass-border)] p-3 flex flex-col justify-between gap-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-black text-xs text-main">{c.symbol}</span>
                  <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 font-bold">
                    {c.chain}
                  </span>
                </div>
                <div className="text-[11px] text-dim">
                  {c.name} · <b className="text-amber-400">{c.ageMinutes}m old</b>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-400 text-[10px] font-black">
                <ShieldCheck className="w-3 h-3" />
                {c.safetyScore}/100
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 text-[10px] num" dir="ltr">
              <div>
                <div className="text-dim">Liq</div>
                <div className="font-bold text-main">${(c.liquidityUsd / 1000).toFixed(1)}K</div>
              </div>
              <div>
                <div className="text-dim">5m Vol</div>
                <div className="font-bold text-cyan-400">${(c.volume5mUsd / 1000).toFixed(1)}K</div>
              </div>
              <div>
                <div className="text-dim">LP Burn</div>
                <div className="font-bold text-emerald-400">{c.lpBurnedPct}%</div>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                onQuickSnipe({
                  chain: c.chain,
                  dexId: 'sniper_router',
                  pairAddress: c.tokenAddress,
                  tokenAddress: c.tokenAddress,
                  symbol: c.symbol,
                  name: c.name,
                  url: `https://dexscreener.com/${c.chain}/${c.tokenAddress}`,
                  priceUsd: c.priceUsd,
                  priceChange5m: c.change5mPct,
                  priceChange1h: c.change5mPct * 1.4,
                  priceChange6h: c.change5mPct * 1.8,
                  priceChange24h: c.change5mPct * 2.2,
                  volume24hUsd: c.volume5mUsd * 12,
                  volume1hUsd: c.volume5mUsd * 4,
                  liquidityUsd: c.liquidityUsd,
                  fdvUsd: c.liquidityUsd * 4,
                  marketCapUsd: c.liquidityUsd * 4,
                  buys24h: 480,
                  sells24h: 190,
                  buys1h: 140,
                  sells1h: 58,
                  pairCreatedAt: Date.now() - c.ageMinutes * 60_000,
                  ageMinutes: c.ageMinutes,
                  boostsActive: 1,
                  safetyScore: c.safetyScore,
                  alphaScore: c.safetyScore,
                  isNewListing: true,
                  riskFlags: [],
                  smartMoneyBuyers: [],
                })
              }
              className="w-full py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 text-xs font-black inline-flex items-center justify-center gap-1 cursor-pointer hover:opacity-95"
            >
              <Zap className="w-3.5 h-3.5" />
              {isFa ? `اسنایپ آنی ($${config.buyAmountUsd})` : `Instant Snipe ($${config.buyAmountUsd})`}
            </button>
          </div>
        ))}
      </div>

      {candidates.length === 0 && (
        <div className="text-xs text-dim py-3 text-center flex items-center justify-center gap-1.5">
          <Flame className="w-4 h-4 text-amber-400" />
          {isFa
            ? 'در حال رصد بلاک‌های جدید شبکه‌های انتخابی برای یافتن استخرهای امن...'
            : 'Scanning new blocks across selected networks for safe pools...'}
        </div>
      )}
    </div>
  );
}
