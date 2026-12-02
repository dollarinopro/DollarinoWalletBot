import { round2 } from './wallet-risk-engine.js';
import type {
  AiCompoundRiskProfile,
  CompoundEngineConfig,
  CompoundStrategyState,
  CopyPosition,
  RadarBotSettings,
} from './wallet-types.js';

/**
 * Meme-Coin Volatility-Calibrated Defaults for Copy-Trade:
 *  - Meme coins routinely swing 4-10% intraday; a tight 1.2% trail causes premature wick-outs.
 *  - Allocated $50 -> $10 Active Stake + $40 Reserve
 *  - Profit Lock Trigger: +12% | Meme Volatility Trailing Buffer: 5% | Split: 30% Trade / 70% Reserve
 */
export function createDefaultCopyTradeCompoundConfig(allocatedCapitalUsd = 50): CompoundEngineConfig {
  const allocated = round2(Math.max(5, allocatedCapitalUsd));
  const activeStake = round2(Math.min(allocated, allocated >= 50 ? 10 : Math.max(2, allocated * 0.2)));
  const reserve = round2(Math.max(0, allocated - activeStake));
  return {
    allocatedCapitalUsd: allocated,
    activeTradeStakeUsd: activeStake,
    reserveBackingUsd: reserve,
    profitLockTriggerPct: 12,
    trailingRetracePct: 5,
    reinvestToTradePct: 30,
    reserveSharePct: 70,
  };
}

/**
 * Meme-Coin Volatility-Calibrated Defaults for DEX Radar:
 *  - Early/trending meme coins on DEX Radar exhibit violent 6-15% candles & wicks.
 *  - Allocated $50 -> $8 Active Stake + $42 Reserve (stronger backing shield)
 *  - Profit Lock Trigger: +18% | Meme Wick Trailing Buffer: 7% | Split: 25% Trade / 75% Reserve
 */
export function createDefaultDexRadarCompoundConfig(allocatedCapitalUsd = 50): CompoundEngineConfig {
  const allocated = round2(Math.max(5, allocatedCapitalUsd));
  const activeStake = round2(Math.min(allocated, allocated >= 50 ? 8 : Math.max(2, allocated * 0.16)));
  const reserve = round2(Math.max(0, allocated - activeStake));
  return {
    allocatedCapitalUsd: allocated,
    activeTradeStakeUsd: activeStake,
    reserveBackingUsd: reserve,
    profitLockTriggerPct: 18,
    trailingRetracePct: 7,
    reinvestToTradePct: 25,
    reserveSharePct: 75,
  };
}

export function normalizeEngineCompoundConfig(
  raw: Partial<CompoundEngineConfig> | undefined | null,
  fallback: CompoundEngineConfig
): CompoundEngineConfig {
  const allocated = round2(Math.max(1, raw?.allocatedCapitalUsd ?? fallback.allocatedCapitalUsd));
  const activeStake = round2(
    Math.max(1, Math.min(allocated, raw?.activeTradeStakeUsd ?? fallback.activeTradeStakeUsd))
  );
  const reserve = round2(
    raw?.reserveBackingUsd !== undefined && Number.isFinite(raw.reserveBackingUsd)
      ? Math.max(0, raw.reserveBackingUsd)
      : Math.max(0, allocated - activeStake)
  );
  const reinvestPct = round2(
    Math.max(0, Math.min(100, raw?.reinvestToTradePct ?? fallback.reinvestToTradePct))
  );
  const reservePct = round2(Math.max(0, 100 - reinvestPct));

  return {
    allocatedCapitalUsd: round2(activeStake + reserve),
    activeTradeStakeUsd: activeStake,
    reserveBackingUsd: reserve,
    profitLockTriggerPct: round2(
      Math.max(1, Math.min(100, raw?.profitLockTriggerPct ?? fallback.profitLockTriggerPct))
    ),
    trailingRetracePct: round2(
      Math.max(1, Math.min(25, raw?.trailingRetracePct ?? fallback.trailingRetracePct))
    ),
    reinvestToTradePct: reinvestPct,
    reserveSharePct: reservePct,
  };
}

export function getEngineCompoundConfig(
  strategy: CompoundStrategyState,
  target: 'copy' | 'radar'
): CompoundEngineConfig {
  if (target === 'radar') {
    const def = createDefaultDexRadarCompoundConfig(strategy.allocatedCapitalUsd || 50);
    return normalizeEngineCompoundConfig(strategy.dexRadarConfig, def);
  }
  const def = createDefaultCopyTradeCompoundConfig(strategy.allocatedCapitalUsd || 50);
  return normalizeEngineCompoundConfig(strategy.copyTradeConfig, def);
}

/**
 * Default Inline Compound Strategy attached independently to Copy-Trade & DEX Radar.
 */
export function createDefaultCompoundStrategy(allocatedCapitalUsd = 50): CompoundStrategyState {
  const copyCfg = createDefaultCopyTradeCompoundConfig(allocatedCapitalUsd);
  const radarCfg = createDefaultDexRadarCompoundConfig(allocatedCapitalUsd);

  return {
    enabledOnCopyTrade: false,
    enabledOnDexRadar: false,
    copyTradeConfig: copyCfg,
    dexRadarConfig: radarCfg,
    allocatedCapitalUsd: copyCfg.allocatedCapitalUsd,
    activeTradeStakeUsd: copyCfg.activeTradeStakeUsd,
    reserveBackingUsd: copyCfg.reserveBackingUsd,
    profitLockTriggerPct: copyCfg.profitLockTriggerPct,
    trailingRetracePct: copyCfg.trailingRetracePct,
    reinvestToTradePct: copyCfg.reinvestToTradePct,
    reserveSharePct: copyCfg.reserveSharePct,
    aiEnabled: true,
    aiRiskProfile: 'balanced',
    aiDynamicProfitLock: true,
    aiDynamicSplit: true,
    aiReserveShieldEnabled: true,
    aiBalanceAwareSizing: true,
    totalCompoundedProfitUsd: 0,
    totalAddedToTradeStakeUsd: 0,
    totalAddedToReserveUsd: 0,
    profitLockHitsCount: 0,
    lastAiRecommendationFa:
      'تنظیمات سود مرکب برای نوسانات شدید میم‌کوین کالیبره شد: کپی‌ترید (قفل سود +۱۲٪ / تریلینگ ۵٪ / ۳۰-۷۰) و رادار دکس (قفل سود +۱۸٪ / تریلینگ ۷٪ / ۲۵-۷۵).',
    lastAiRecommendationEn:
      'Meme-volatility calibrated Compound ready: Copy-Trade (+12% lock / 5% trail / 30-70 split) & DEX Radar (+18% lock / 7% wick buffer / 25-75 split).',
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultRadarSettings(): RadarBotSettings {
  return {
    enabled: true,
    chains: ['solana', 'ethereum', 'tron', 'bsc'],
    minLiquidityUsd: 15_000,
    minSafetyScore: 60,
    autoRefreshEnabled: false,
    quickScalpDefaultUsd: 10,
    hideHighRisk: true,
  };
}

export function normalizeCompoundStrategy(
  raw?: Partial<CompoundStrategyState> | null
): CompoundStrategyState {
  const base = createDefaultCompoundStrategy(raw?.allocatedCapitalUsd ?? 50);
  const copyTradeConfig = normalizeEngineCompoundConfig(
    raw?.copyTradeConfig ?? {
      allocatedCapitalUsd: raw?.allocatedCapitalUsd,
      activeTradeStakeUsd: raw?.activeTradeStakeUsd,
      reserveBackingUsd: raw?.reserveBackingUsd,
      profitLockTriggerPct: raw?.profitLockTriggerPct,
      trailingRetracePct: raw?.trailingRetracePct,
      reinvestToTradePct: raw?.reinvestToTradePct,
      reserveSharePct: raw?.reserveSharePct,
    },
    base.copyTradeConfig!
  );
  const dexRadarConfig = normalizeEngineCompoundConfig(raw?.dexRadarConfig, base.dexRadarConfig!);

  return {
    ...base,
    ...raw,
    copyTradeConfig,
    dexRadarConfig,
    // Keep top-level mirrors synced to Copy-Trade config for backwards compatibility
    allocatedCapitalUsd: copyTradeConfig.allocatedCapitalUsd,
    activeTradeStakeUsd: copyTradeConfig.activeTradeStakeUsd,
    reserveBackingUsd: copyTradeConfig.reserveBackingUsd,
    profitLockTriggerPct: copyTradeConfig.profitLockTriggerPct,
    trailingRetracePct: copyTradeConfig.trailingRetracePct,
    reinvestToTradePct: copyTradeConfig.reinvestToTradePct,
    reserveSharePct: copyTradeConfig.reserveSharePct,
    aiEnabled: raw?.aiEnabled ?? base.aiEnabled,
    aiRiskProfile: raw?.aiRiskProfile ?? base.aiRiskProfile,
    aiDynamicProfitLock: raw?.aiDynamicProfitLock ?? base.aiDynamicProfitLock,
    aiDynamicSplit: raw?.aiDynamicSplit ?? base.aiDynamicSplit,
    aiReserveShieldEnabled: raw?.aiReserveShieldEnabled ?? base.aiReserveShieldEnabled,
    aiBalanceAwareSizing: raw?.aiBalanceAwareSizing ?? base.aiBalanceAwareSizing ?? true,
    totalCompoundedProfitUsd: round2(raw?.totalCompoundedProfitUsd ?? 0),
    totalAddedToTradeStakeUsd: round2(raw?.totalAddedToTradeStakeUsd ?? 0),
    totalAddedToReserveUsd: round2(raw?.totalAddedToReserveUsd ?? 0),
    profitLockHitsCount: Math.max(0, Math.round(raw?.profitLockHitsCount ?? 0)),
    updatedAt: raw?.updatedAt || new Date().toISOString(),
  };
}

function settleEngineConfig(
  cfg: CompoundEngineConfig,
  pnl: number
): { nextCfg: CompoundEngineConfig; toTrade: number; toReserve: number } {
  if (pnl > 0) {
    const toTrade = round2(pnl * (cfg.reinvestToTradePct / 100));
    const toReserve = round2(pnl - toTrade);
    const nextTrade = round2(cfg.activeTradeStakeUsd + toTrade);
    const nextReserve = round2(cfg.reserveBackingUsd + toReserve);
    return {
      nextCfg: {
        ...cfg,
        activeTradeStakeUsd: nextTrade,
        reserveBackingUsd: nextReserve,
        allocatedCapitalUsd: round2(nextTrade + nextReserve),
      },
      toTrade,
      toReserve,
    };
  }
  const lossMag = Math.abs(pnl);
  const nextTradeRaw = round2(Math.max(1, cfg.activeTradeStakeUsd - lossMag));
  const overflowLoss = round2(Math.max(0, lossMag - (cfg.activeTradeStakeUsd - nextTradeRaw)));
  const nextReserve = round2(Math.max(0, cfg.reserveBackingUsd - overflowLoss));
  return {
    nextCfg: {
      ...cfg,
      activeTradeStakeUsd: nextTradeRaw,
      reserveBackingUsd: nextReserve,
      allocatedCapitalUsd: round2(nextTradeRaw + nextReserve),
    },
    toTrade: 0,
    toReserve: 0,
  };
}

/**
 * Applies profit-split onto the exact engine (Copy-Trade or DEX Radar) that closed the trade.
 */
export function applyCompoundTradeSettlement(
  current: CompoundStrategyState,
  netPnlUsd: number,
  opts?: { target?: 'copy' | 'radar'; profitLockWasArmed?: boolean; nowIso?: string }
): {
  next: CompoundStrategyState;
  addedToTradeStakeUsd: number;
  addedToReserveUsd: number;
} {
  const s = normalizeCompoundStrategy(current);
  const pnl = round2(netPnlUsd);
  const nowIso = opts?.nowIso || new Date().toISOString();
  const target = opts?.target === 'radar' ? 'radar' : 'copy';

  const copyCfg = s.copyTradeConfig!;
  const radarCfg = s.dexRadarConfig!;
  const res = settleEngineConfig(target === 'radar' ? radarCfg : copyCfg, pnl);

  const nextCopy = target === 'copy' ? res.nextCfg : copyCfg;
  const nextRadar = target === 'radar' ? res.nextCfg : radarCfg;

  return {
    next: {
      ...s,
      copyTradeConfig: nextCopy,
      dexRadarConfig: nextRadar,
      allocatedCapitalUsd: nextCopy.allocatedCapitalUsd,
      activeTradeStakeUsd: nextCopy.activeTradeStakeUsd,
      reserveBackingUsd: nextCopy.reserveBackingUsd,
      totalCompoundedProfitUsd: round2(s.totalCompoundedProfitUsd + pnl),
      totalAddedToTradeStakeUsd: round2(s.totalAddedToTradeStakeUsd + res.toTrade),
      totalAddedToReserveUsd: round2(s.totalAddedToReserveUsd + res.toReserve),
      profitLockHitsCount: s.profitLockHitsCount + (pnl > 0 && opts?.profitLockWasArmed ? 1 : 0),
      updatedAt: nowIso,
    },
    addedToTradeStakeUsd: res.toTrade,
    addedToReserveUsd: res.toReserve,
  };
}

/**
 * Meme-Coin Volatility-Aware AI Compound Strategy Optimizer:
 * Computes separate optimal configs for Copy-Trade (smart money meme swings) & DEX Radar (explosive meme scalps)
 * ensuring trailing buffers are wide enough for meme-coin wicks (never micro-stopped on 1% noise).
 */
export function computeAiCompoundOptimization(params: {
  current: CompoundStrategyState;
  positions: CopyPosition[];
  riskProfile?: AiCompoundRiskProfile;
  useBalanceManagement?: boolean;
  totalAvailableCapitalUsd?: number;
  target?: 'copy' | 'radar' | 'both';
}): {
  recommended: Partial<CompoundStrategyState>;
  metrics: {
    sampleTrades: number;
    winRatePct: number;
    avgWinPct: number;
    avgLossPct: number;
    estimatedMonthlyGrowthPct: number;
    basisBalanceUsd?: number;
    memeVolatilityFactor: number;
  };
  rationaleFa: string;
  rationaleEn: string;
} {
  const s = normalizeCompoundStrategy(params.current);
  const profile: AiCompoundRiskProfile = params.riskProfile || s.aiRiskProfile || 'balanced';
  const useBalance = Boolean(params.useBalanceManagement ?? s.aiBalanceAwareSizing);
  const availableCap = Math.max(0, Number(params.totalAvailableCapitalUsd ?? 0));
  const target = params.target || 'both';
  const closed = params.positions.filter((p) => p.status === 'closed' && p.closeReason !== 'CONSOLIDATED_MERGE');
  const wins = closed.filter((p) => p.realizedPnlUsd > 0);
  const losses = closed.filter((p) => p.realizedPnlUsd < 0);
  const winRatePct = closed.length > 0 ? round2((wins.length / closed.length) * 100) : 60;

  const avgWinPct =
    wins.length > 0
      ? round2(
          wins.reduce((acc, p) => acc + (p.realizedPnlUsd / Math.max(1, p.initialAmountUsd)) * 100, 0) /
            wins.length
        )
      : 22.0;
  const avgLossPct =
    losses.length > 0
      ? round2(
          losses.reduce((acc, p) => acc + Math.abs(p.realizedPnlUsd / Math.max(1, p.initialAmountUsd)) * 100, 0) /
            losses.length
        )
      : 12.0;

  // Estimate observed meme-coin volatility amplitude (>= 1.0x baseline for meme coins)
  const observedSwing = Math.max(14, (avgWinPct + avgLossPct) * 0.55);
  const memeVolatilityFactor = round2(Math.max(1.0, Math.min(1.6, observedSwing / 18)));
  const defensiveMode = closed.length >= 4 && winRatePct < 45;

  const buildEngineRec = (engine: 'copy' | 'radar'): CompoundEngineConfig => {
    const isRadar = engine === 'radar';
    let lockPct = isRadar ? 18 : 12;
    let trailPct = isRadar ? 7 : 5;
    let reinvestPct = isRadar ? 25 : 30;
    let activeRatio = isRadar ? 0.16 : 0.2;
    let allocShare = isRadar ? 0.18 : 0.24;

    if (profile === 'conservative' || defensiveMode) {
      lockPct = round2((isRadar ? 14 : 10) * memeVolatilityFactor);
      trailPct = round2(Math.max(isRadar ? 5.5 : 4.0, (isRadar ? 5.5 : 4.2) * memeVolatilityFactor));
      reinvestPct = isRadar ? 15 : 20;
      activeRatio = isRadar ? 0.14 : 0.16;
      allocShare = isRadar ? 0.14 : 0.18;
    } else if (profile === 'aggressive') {
      lockPct = round2((isRadar ? 26 : 16) * memeVolatilityFactor);
      trailPct = round2(Math.max(isRadar ? 8.0 : 5.5, (isRadar ? 8.5 : 6.0) * memeVolatilityFactor));
      reinvestPct = isRadar ? 35 : 40;
      activeRatio = isRadar ? 0.24 : 0.28;
      allocShare = isRadar ? 0.28 : 0.34;
    } else {
      lockPct = round2((isRadar ? 18 : 12) * memeVolatilityFactor);
      trailPct = round2(Math.max(isRadar ? 6.5 : 4.5, (isRadar ? 7.0 : 5.0) * memeVolatilityFactor));
      reinvestPct = isRadar ? 25 : 30;
      activeRatio = isRadar ? 0.18 : 0.22;
      allocShare = isRadar ? 0.20 : 0.25;
    }

    const existing = engine === 'radar' ? s.dexRadarConfig! : s.copyTradeConfig!;
    const alloc =
      useBalance && availableCap >= 10
        ? round2(Math.max(10, Math.min(availableCap * 0.65, availableCap * allocShare)))
        : Math.max(10, existing.allocatedCapitalUsd);
    const active = round2(Math.max(2, Math.min(alloc * 0.45, alloc * activeRatio)));
    const reserve = round2(Math.max(0, alloc - active));

    return {
      allocatedCapitalUsd: round2(active + reserve),
      activeTradeStakeUsd: active,
      reserveBackingUsd: reserve,
      profitLockTriggerPct: Math.min(60, lockPct),
      trailingRetracePct: Math.min(20, trailPct),
      reinvestToTradePct: reinvestPct,
      reserveSharePct: round2(100 - reinvestPct),
    };
  };

  const nextCopy = target === 'radar' ? s.copyTradeConfig! : buildEngineRec('copy');
  const nextRadar = target === 'copy' ? s.dexRadarConfig! : buildEngineRec('radar');

  const estDailyEdge = Math.max(0.3, ((winRatePct / 100) * nextCopy.profitLockTriggerPct * 0.25 - ((100 - winRatePct) / 100) * 1.6) * 0.4);
  const estimatedMonthlyGrowthPct = round2((Math.pow(1 + estDailyEdge / 100, 30) - 1) * 100);
  const nowIso = new Date().toISOString();

  const balanceNoteFa =
    useBalance && availableCap >= 10 ? `بر اساس کل موجودی ($${round2(availableCap)}) و نوسان شدید میم‌کوین‌ها: ` : 'با در نظر گرفتن نوسان شدید میم‌کوین‌ها: ';
  const balanceNoteEn =
    useBalance && availableCap >= 10 ? `Scaled to $${round2(availableCap)} & meme-coin volatility: ` : 'Calibrated for high meme-coin volatility: ';

  const rationaleFa = `${balanceNoteFa}کپی‌ترید [ترید $${nextCopy.activeTradeStakeUsd} + پشتوانه $${nextCopy.reserveBackingUsd} | قفل سود +${nextCopy.profitLockTriggerPct}% | تریلینگ ضدشکار شدو ${nextCopy.trailingRetracePct}% | تقسیم ${nextCopy.reinvestToTradePct}/${nextCopy.reserveSharePct}] و رادار دکس [ترید $${nextRadar.activeTradeStakeUsd} + پشتوانه $${nextRadar.reserveBackingUsd} | قفل سود +${nextRadar.profitLockTriggerPct}% | تریلینگ میم‌کوین ${nextRadar.trailingRetracePct}% | تقسیم ${nextRadar.reinvestToTradePct}/${nextRadar.reserveSharePct}].`;

  const rationaleEn = `${balanceNoteEn}Copy-Trade [$${nextCopy.activeTradeStakeUsd} stake / $${nextCopy.reserveBackingUsd} reserve | +${nextCopy.profitLockTriggerPct}% lock / ${nextCopy.trailingRetracePct}% meme buffer | ${nextCopy.reinvestToTradePct}/${nextCopy.reserveSharePct}] & DEX Radar [$${nextRadar.activeTradeStakeUsd} stake / $${nextRadar.reserveBackingUsd} reserve | +${nextRadar.profitLockTriggerPct}% lock / ${nextRadar.trailingRetracePct}% wick buffer | ${nextRadar.reinvestToTradePct}/${nextRadar.reserveSharePct}].`;

  return {
    recommended: {
      aiEnabled: true,
      aiRiskProfile: profile,
      aiBalanceAwareSizing: useBalance,
      copyTradeConfig: nextCopy,
      dexRadarConfig: nextRadar,
      allocatedCapitalUsd: nextCopy.allocatedCapitalUsd,
      activeTradeStakeUsd: nextCopy.activeTradeStakeUsd,
      reserveBackingUsd: nextCopy.reserveBackingUsd,
      profitLockTriggerPct: nextCopy.profitLockTriggerPct,
      trailingRetracePct: nextCopy.trailingRetracePct,
      reinvestToTradePct: nextCopy.reinvestToTradePct,
      reserveSharePct: nextCopy.reserveSharePct,
      lastAiOptimizationAt: nowIso,
      lastAiRecommendationFa: rationaleFa,
      lastAiRecommendationEn: rationaleEn,
      lastAiExecutionSource: 'algorithmic_fallback',
      updatedAt: nowIso,
    },
    metrics: {
      sampleTrades: closed.length,
      winRatePct,
      avgWinPct,
      avgLossPct,
      estimatedMonthlyGrowthPct,
      basisBalanceUsd: availableCap > 0 ? round2(availableCap) : undefined,
      memeVolatilityFactor,
    },
    rationaleFa,
    rationaleEn,
  };
}
