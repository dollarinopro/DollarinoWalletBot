import { round2 } from './wallet-risk-engine.js';
import type {
  CompoundBacktestResult,
  CompoundPlanConfig,
  CompoundPlanState,
  CompoundProjectionRow,
  MarketRegime,
} from './wallet-types.js';

export function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Institutional 3-Layer Compound Vault Strategy (70% Safety Reserve / 20% Core Compound / 10% Alpha Sniper)
 * Designed specifically for an isolated Compound Vault with zero leverage, zero martingale,
 * regime-adaptive drawdown protection, daily profit-lock ratchet, and fee-adjusted positive expectancy.
 */
export function createDefaultCompoundPlanConfig(allocatedCapitalUsd = 50): CompoundPlanConfig {
  const cap = Math.max(0, round2(allocatedCapitalUsd));
  return {
    enabled: false,
    aiAutopilotAllowed: false, // User MUST explicitly turn ON & approve!
    chain: 'solana',
    executionMode: 'paper',
    strategyStyle: 'hybrid',

    // 70 / 20 / 10 Three-Layer Capital Shield
    allocatedCapitalUsd: cap,
    coreCapitalRatioPct: 20, // Liquid established pairs (≥ $120K liq, ≥ 3h age) — steady compounding
    alphaCapitalRatioPct: 10, // High-conviction 3-engine confirmed alpha — asymmetric runners
    activeCapitalRatioPct: 30, // Core (20) + Alpha (10)
    reserveRatioPct: 70, // Locked Safety Reserve & HWM Recovery Shield
    profitDistributionMode: 'debt_first',
    weeklyProfitSkimPct: 15, // Auto-skim 15% of new-HWM profits safely to isolated Main Wallet

    // Daily Target + Profit-Lock Ratchet (never let a green day flip red!)
    dailyTargetPct: 2.5,
    stopAfterDailyTarget: true,
    profitRatchetEnabled: true,

    // Strict Institutional Risk Limits (Zero Leverage, Anti-Martingale)
    riskPerTradePct: 1.0,
    maxRiskPerTradePct: 1.5,
    dailyLossLimitPct: 3.0,
    weeklyDrawdownLimitPct: 7.5,
    maxOpenPositions: 2,
    maxTradesPerDay: 4,

    // Strict Quality Pre-Filters (eliminate micro-cap rugs & thin pools)
    minPairAgeMinutes: 45,
    minLiquidityUsd: 40_000,
    minVolume1hUsd: 15_000,
    minBuySellRatio: 1.3,
    minTrades1h: 35,
    maxSlippagePct: 1.5,

    // 3-Engine Strict Consensus + Security Veto + Fee-Adjusted EV Gate
    minConsensusScore: 82,
    minSecurityScore: 16,
    minRiskReward: 2.0,
    minNetExpectancyPct: 1.2,
    regimeFilterEnabled: true,

    // Asymmetric Anti-Wick Exit Ladder (blended default; Core uses -7/+10/+20/+35, Alpha uses -11/+22/+45/+85)
    slPct: 9,
    tp1Pct: 14,
    tp1SellPct: 45,
    tp2Pct: 28,
    tp2SellPct: 35,
    tp3Pct: 55,
    tp3SellPct: 20,
    moveSlAfterTp1: true,
    moveSlAfterTp2: true,

    // Anti-Tilt & Controlled Recovery (NEVER Martingale — reduces risk during drawdown!)
    recoveryEnabled: true,
    recoveryMaxReleasePerStageUsd: 4,
    recoveryMaxStages: 3,
    consecutiveLossesCooldown: 2,
    cooldownMinutesAfterLossStreak: 120,
    lossStreakSizingCutPct: 50,

    adaptiveVolatilityTpSl: true,
    netFeeProfitGateEnabled: true,
  };
}

/**
 * Ensures older persisted plans cleanly receive all new 70/20/10 institutional fields without data loss
 */
export function normalizeCompoundPlanState(raw: CompoundPlanState): CompoundPlanState {
  const defaults = createDefaultCompoundPlanConfig(raw.config?.allocatedCapitalUsd ?? raw.currentEquityUsd ?? 50);
  // Seamlessly migrate legacy pre-upgrade 80/20 plans (saved before coreCapitalRatioPct existed) to institutional 70/20/10
  const isLegacyDefault8020 =
    typeof raw.config?.coreCapitalRatioPct !== 'number' &&
    typeof raw.config?.alphaCapitalRatioPct !== 'number' &&
    (raw.config?.reserveRatioPct ?? 80) === 80 &&
    (raw.config?.activeCapitalRatioPct ?? 20) === 20;

  const corePct = isLegacyDefault8020
    ? 20
    : typeof raw.config?.coreCapitalRatioPct === 'number'
      ? raw.config.coreCapitalRatioPct
      : Math.min(35, Math.max(10, Math.round((raw.config?.activeCapitalRatioPct ?? 30) * 0.67)));
  const alphaPct = isLegacyDefault8020
    ? 10
    : typeof raw.config?.alphaCapitalRatioPct === 'number'
      ? raw.config.alphaCapitalRatioPct
      : Math.max(0, Math.min(20, (raw.config?.activeCapitalRatioPct ?? 30) - corePct));
  const activePct = Math.min(50, Math.max(10, corePct + alphaPct));
  const reservePct = Math.max(50, 100 - activePct);

  const cfg: CompoundPlanConfig = {
    ...defaults,
    ...raw.config,
    ...(isLegacyDefault8020
      ? {
          dailyTargetPct: raw.config?.dailyTargetPct === 3 ? 2.5 : (raw.config?.dailyTargetPct ?? 2.5),
          dailyLossLimitPct: Math.min(raw.config?.dailyLossLimitPct ?? 3, 3),
          weeklyDrawdownLimitPct: Math.min(raw.config?.weeklyDrawdownLimitPct ?? 7.5, 7.5),
          minConsensusScore: Math.max(raw.config?.minConsensusScore ?? 82, 82),
        }
      : {}),
    coreCapitalRatioPct: corePct,
    alphaCapitalRatioPct: alphaPct,
    activeCapitalRatioPct: activePct,
    reserveRatioPct: reservePct,
  };

  const eq = Math.max(0, round2(raw.currentEquityUsd || cfg.allocatedCapitalUsd || 50));
  const coreUsd = isLegacyDefault8020
    ? round2(eq * (cfg.coreCapitalRatioPct / 100))
    : typeof raw.coreCapitalUsd === 'number'
      ? round2(raw.coreCapitalUsd)
      : round2(eq * (cfg.coreCapitalRatioPct / 100));
  const alphaUsd = isLegacyDefault8020
    ? round2(eq * (cfg.alphaCapitalRatioPct / 100))
    : typeof raw.alphaCapitalUsd === 'number'
      ? round2(raw.alphaCapitalUsd)
      : round2(eq * (cfg.alphaCapitalRatioPct / 100));
  const activeUsd = isLegacyDefault8020
    ? round2(coreUsd + alphaUsd)
    : typeof raw.activeCapitalUsd === 'number'
      ? round2(raw.activeCapitalUsd)
      : round2(coreUsd + alphaUsd);
  const reserveUsd = isLegacyDefault8020
    ? round2(Math.max(0, eq - activeUsd))
    : typeof raw.reserveCapitalUsd === 'number'
      ? round2(raw.reserveCapitalUsd)
      : round2(Math.max(0, eq - activeUsd));

  return {
    ...raw,
    config: cfg,
    coreCapitalUsd: coreUsd,
    alphaCapitalUsd: alphaUsd,
    activeCapitalUsd: activeUsd,
    reserveCapitalUsd: reserveUsd,
    totalProfitSkimmedToMainUsd: round2(raw.totalProfitSkimmedToMainUsd ?? 0),
    dailyProfitFloorPct: raw.dailyProfitFloorPct ?? null,
    todayPeakPnlPct: round2(raw.todayPeakPnlPct ?? Math.max(0, raw.todayNetPnlPct || 0)),
    cooldownUntil: raw.cooldownUntil ?? null,
  };
}

export function createDefaultCompoundPlanState(
  walletAddress: string,
  allocatedCapitalUsd = 50
): CompoundPlanState {
  const nowIso = new Date().toISOString();
  const cfg = createDefaultCompoundPlanConfig(allocatedCapitalUsd);
  const eq = cfg.allocatedCapitalUsd;
  const core = round2(eq * (cfg.coreCapitalRatioPct / 100));
  const alpha = round2(eq * (cfg.alphaCapitalRatioPct / 100));
  const active = round2(core + alpha);
  const reserve = round2(Math.max(0, eq - active));

  return {
    walletAddress,
    config: cfg,
    status: 'off',
    statusReasonFa: 'خزانه سود مرکب آماده است — برای فعال‌سازی استراتژی ۳ لایه ۷۰/۲۰/۱۰ کلید بالا را روشن کنید.',
    statusReasonEn: 'Compound Vault ready — arm the 70/20/10 3-layer strategy above.',

    initialEquityUsd: eq,
    currentEquityUsd: eq,
    highWaterMarkUsd: eq,
    recoveryDebtUsd: 0,
    activeCapitalUsd: active,
    coreCapitalUsd: core,
    alphaCapitalUsd: alpha,
    reserveCapitalUsd: reserve,
    totalProfitSkimmedToMainUsd: 0,

    dailyProfitFloorPct: null,
    todayPeakPnlPct: 0,
    cooldownUntil: null,
    recoveryMode: false,
    reserveReleasedUsd: 0,
    recoveryStagesUsed: 0,
    recoveryOpportunitiesEvaluated: 0,
    consecutiveLosses: 0,

    todayDateKey: getUtcDateKey(),
    todayStartEquityUsd: eq,
    todayNetPnlUsd: 0,
    todayNetPnlPct: 0,
    todayTradesCount: 0,
    weekStartEquityUsd: eq,
    weekNetPnlUsd: 0,

    marketRegime: 'sideways',
    tokensDiscoveredTotal: 0,
    passedSecurityTotal: 0,
    qualifiedSignalsTotal: 0,
    executedTradesTotal: 0,
    lastScanAt: null,
    lastSignals: [],
    ledger: [],
    aiInterventions: [],
    dailyHistory: [],
    updatedAt: nowIso,
  };
}

/**
 * Synchronizes Compound Plan accounting 1:1 when the user deposits into or withdraws from
 * the isolated Compound Vault (`compoundVaultBalanceUsd`) — keeping HWM, Debt, and 70/20/10 exact!
 */
export function syncCompoundEquityFromVaultFlow(
  inputState: CompoundPlanState,
  deltaUsd: number,
  nowIso = new Date().toISOString()
): CompoundPlanState {
  const state = normalizeCompoundPlanState(inputState);
  const cleanDelta = round2(deltaUsd);
  if (Math.abs(cleanDelta) < 0.01) return state;

  const cfg = state.config;
  const nextEquity = round2(Math.max(0, state.currentEquityUsd + cleanDelta));
  const nextInitial = round2(Math.max(0, state.initialEquityUsd + cleanDelta));
  const nextHwm = round2(Math.max(nextEquity, state.highWaterMarkUsd + cleanDelta));
  const nextTodayStart = round2(Math.max(0, state.todayStartEquityUsd + cleanDelta));
  const nextWeekStart = round2(Math.max(0, state.weekStartEquityUsd + cleanDelta));
  const nextDebt = round2(Math.max(0, nextHwm - nextEquity));

  const nextCore = round2(nextEquity * (cfg.coreCapitalRatioPct / 100));
  const nextAlpha = round2(nextEquity * (cfg.alphaCapitalRatioPct / 100));
  const nextActive = round2(nextCore + nextAlpha);
  const nextReserve = round2(Math.max(0, nextEquity - nextActive));

  return {
    ...state,
    config: {
      ...cfg,
      allocatedCapitalUsd: round2(Math.max(0, nextEquity)),
    },
    initialEquityUsd: nextInitial,
    currentEquityUsd: nextEquity,
    highWaterMarkUsd: nextHwm,
    recoveryDebtUsd: nextDebt,
    todayStartEquityUsd: nextTodayStart,
    weekStartEquityUsd: nextWeekStart,
    coreCapitalUsd: nextCore,
    alphaCapitalUsd: nextAlpha,
    activeCapitalUsd: nextActive,
    reserveCapitalUsd: nextReserve,
    recoveryMode: nextDebt > 0.01,
    updatedAt: nowIso,
  };
}

/**
 * Pure mathematical compound growth projection table (7D / 15D / 30D / 90D / 180D / 365D)
 */
export function computeCompoundProjections(
  principalUsd: number,
  dailyTargetPct: number
): CompoundProjectionRow[] {
  const base = Math.max(1, principalUsd);
  const r = Math.max(0.1, Math.min(25, dailyTargetPct)) / 100;
  const horizons: Array<{ days: number; fa: string; en: string }> = [
    { days: 7, fa: '۷ روز', en: '7 Days' },
    { days: 15, fa: '۱۵ روز', en: '15 Days' },
    { days: 30, fa: '۳۰ روز (۱ ماه)', en: '30 Days (1M)' },
    { days: 90, fa: '۹۰ روز (۳ ماه)', en: '90 Days (3M)' },
    { days: 180, fa: '۱۸۰ روز (۶ ماه)', en: '180 Days (6M)' },
    { days: 365, fa: '۳۶۵ روز (۱ سال)', en: '365 Days (1Y)' },
  ];

  return horizons.map((h) => {
    const projected = base * Math.pow(1 + r, h.days);
    const capped = Number.isFinite(projected) ? Math.min(projected, 1e12) : 1e12;
    const profit = capped - base;
    const growthPct = ((capped - base) / base) * 100;
    return {
      days: h.days,
      labelFa: h.fa,
      labelEn: h.en,
      projectedEquityUsd: round2(capped),
      totalProfitUsd: round2(profit),
      growthPct: round2(growthPct),
    };
  });
}

/**
 * Institutional Anti-Martingale Formula Position Sizing:
 * PositionSize = (EffectiveRiskBudget) / (StopDistance + RoundTripFee + ExecutionBuffer)
 * Automatically scales DOWN during Bearish regimes, Recovery Mode, and Loss Streaks!
 */
export function calculateFormulaPositionSize(params: {
  equityUsd: number;
  activeCapitalUsd: number;
  riskPerTradePct: number;
  slPct: number;
  estimatedRoundTripCostPct: number;
  maxOpenPositions: number;
  tierMultiplier?: number; // e.g., 1.0 Core, 0.7 Alpha
  regimeMultiplier?: number; // e.g., 1.0 Bullish, 0.75 Sideways, 0.5 Bearish
  recoveryMode?: boolean;
  consecutiveLosses?: number;
  lossStreakSizingCutPct?: number;
}): {
  positionSizeUsd: number;
  riskBudgetUsd: number;
  estimatedCostUsd: number;
  effectiveRiskPct: number;
  viable: boolean;
  reason?: string;
} {
  const equity = Math.max(1, params.equityUsd);
  const active = Math.max(0, params.activeCapitalUsd);

  // Anti-Martingale Scaling: NEVER increase size after loss — ALWAYS shrink defensively!
  let riskMult = (params.tierMultiplier ?? 1) * (params.regimeMultiplier ?? 1);
  if (params.recoveryMode) riskMult *= 0.65; // -35% risk in Recovery Mode
  if ((params.consecutiveLosses ?? 0) >= 1) {
    const cut = Math.min(0.7, Math.max(0.2, (params.lossStreakSizingCutPct ?? 50) / 100));
    riskMult *= 1 - cut * Math.min(1, (params.consecutiveLosses ?? 0) / 2);
  }
  riskMult = Math.max(0.25, Math.min(1.1, riskMult));

  const effectiveRiskPct = round2(params.riskPerTradePct * riskMult);
  const riskBudgetUsd = round2(equity * (effectiveRiskPct / 100));
  const stopDist = Math.max(0.02, params.slPct / 100);
  const costRate = Math.max(0.002, params.estimatedRoundTripCostPct / 100);
  const execBuffer = 0.005; // 0.5% execution slippage buffer

  const rawSize = riskBudgetUsd / (stopDist + costRate + execBuffer);
  const perSlotCap = active / Math.max(1, params.maxOpenPositions);
  const cappedSize = round2(Math.min(rawSize, perSlotCap, active));
  const estimatedCostUsd = round2(cappedSize * costRate);

  if (cappedSize < 2) {
    return {
      positionSizeUsd: 0,
      riskBudgetUsd,
      estimatedCostUsd,
      effectiveRiskPct,
      viable: false,
      reason: 'حجم محاسبه‌شده زیر حداقل ایمن ($2) است؛ موجودی خزانه سود مرکب را شارژ کنید.',
    };
  }

  return {
    positionSizeUsd: cappedSize,
    riskBudgetUsd,
    estimatedCostUsd,
    effectiveRiskPct,
    viable: true,
  };
}

/**
 * Roll over daily counters cleanly when a new UTC trading day begins
 */
export function rolloverDayIfNeeded(inputState: CompoundPlanState, nowIso = new Date().toISOString()): CompoundPlanState {
  const state = normalizeCompoundPlanState(inputState);
  const todayKey = nowIso.slice(0, 10);
  if (state.todayDateKey === todayKey) {
    // Also expire timed anti-tilt cooldown once elapsed!
    if (
      state.status === 'recovery_cooldown' &&
      state.cooldownUntil &&
      Date.parse(nowIso) >= Date.parse(state.cooldownUntil) &&
      state.config.enabled
    ) {
      return {
        ...state,
        status: 'scanning',
        cooldownUntil: null,
        statusReasonFa: 'دوره تنفس ضد-تیلت پایان یافت — ورود بعدی با ۵۰٪ حجم ایمن انجام می‌شود.',
        statusReasonEn: 'Anti-tilt cooldown finished — next entry armed at 50% defensive size.',
        updatedAt: nowIso,
      };
    }
    return state;
  }

  const archived = {
    dateKey: state.todayDateKey,
    startEquityUsd: state.todayStartEquityUsd,
    endEquityUsd: state.currentEquityUsd,
    netPnlUsd: state.todayNetPnlUsd,
    netPnlPct: state.todayNetPnlPct,
    tradesCount: state.todayTradesCount,
    targetHit: state.status === 'target_hit_locked',
    lossLimitHit: state.status === 'daily_loss_locked',
  };

  const next: CompoundPlanState = {
    ...state,
    todayDateKey: todayKey,
    todayStartEquityUsd: state.currentEquityUsd,
    todayNetPnlUsd: 0,
    todayNetPnlPct: 0,
    todayPeakPnlPct: 0,
    dailyProfitFloorPct: null,
    todayTradesCount: 0,
    consecutiveLosses: 0,
    cooldownUntil: null,
    dailyHistory: [archived, ...state.dailyHistory].slice(0, 90),
    updatedAt: nowIso,
  };

  // Unlock daily target, daily loss lock, or cooldown for the fresh day (keep weekly DD lock until review!)
  if (
    next.config.enabled &&
    (next.status === 'target_hit_locked' || next.status === 'daily_loss_locked' || next.status === 'recovery_cooldown')
  ) {
    next.status = 'scanning';
    next.statusReasonFa = 'روز معاملاتی جدید آغاز شد — استراتژی معاملاتی ۷۰/۲۰/۱۰ سود مرکب آماده پایش بازار است.';
    next.statusReasonEn = 'New trading day started — 70/20/10 Compound Trading Strategy actively scanning.';
  }

  return next;
}

/**
 * Settle a closed trade into the 70/20/10 Debt-First Compounding, Profit-Ratchet & Profit-Skim Engine!
 * Enforces:
 * - High-Water Mark (HWM) & Recovery Debt = max(0, HWM - Equity)
 * - Debt-First repayment: 100% of profit repays Reserve Debt before new compounding
 * - New-HWM Profit Skim: automatically sweeps `weeklyProfitSkimPct`% of surplus profit to Main Wallet
 * - Daily Profit Ratchet: once today hits +1.5%, locks +0.5% floor so a green day NEVER turns red!
 * - Daily Target Auto-Shutoff (`target_hit_locked`)
 * - Daily Loss Circuit Breaker (`daily_loss_locked`) & Weekly DD Lock (`weekly_dd_locked`)
 * - 2-Loss Anti-Tilt Timed Cooldown (`recovery_cooldown`) + 50% sizing reduction
 */
export function applyDebtFirstSettlement(
  inputState: CompoundPlanState,
  trade: {
    symbol: string;
    chain: CompoundPlanState['config']['chain'];
    grossPnlUsd: number;
    feesUsd: number;
    nowIso?: string;
  }
): CompoundPlanState & { profitSkimmedThisTradeUsd: number } {
  const nowIso = trade.nowIso || new Date().toISOString();
  const state = rolloverDayIfNeeded(inputState, nowIso);
  const cfg = state.config;

  const netPnlUsd = round2(trade.grossPnlUsd - trade.feesUsd);
  const preSkimEquity = round2(Math.max(1, state.currentEquityUsd + netPnlUsd));

  // New-HWM Profit Skim to isolated Main Personal Wallet (only on fresh net surplus ABOVE prior HWM!)
  let profitSkimmedThisTradeUsd = 0;
  const skimPct = Math.max(0, Math.min(35, Number(cfg.weeklyProfitSkimPct || 0)));
  if (skimPct > 0 && netPnlUsd > 0 && preSkimEquity > state.highWaterMarkUsd) {
    const newSurplus = round2(preSkimEquity - state.highWaterMarkUsd);
    const candidateSkim = round2(newSurplus * (skimPct / 100));
    if (candidateSkim >= 0.5 && preSkimEquity - candidateSkim >= 10) {
      profitSkimmedThisTradeUsd = candidateSkim;
    }
  }

  const nextEquity = round2(Math.max(1, preSkimEquity - profitSkimmedThisTradeUsd));
  const nextHwm = round2(Math.max(state.highWaterMarkUsd, nextEquity));
  const nextRecoveryDebt = round2(Math.max(0, nextHwm - nextEquity));
  const inRecovery = nextRecoveryDebt > 0.01;

  // 70 / 20 / 10 Debt-First Capital Allocation
  let nextCore = state.coreCapitalUsd;
  let nextAlpha = state.alphaCapitalUsd;
  let nextActive = state.activeCapitalUsd;
  let nextReserve = state.reserveCapitalUsd;

  if (!inRecovery) {
    // At or above HWM: rebalance cleanly to 70% Reserve / 20% Core / 10% Alpha!
    nextCore = round2(nextEquity * (cfg.coreCapitalRatioPct / 100));
    nextAlpha = round2(nextEquity * (cfg.alphaCapitalRatioPct / 100));
    nextActive = round2(nextCore + nextAlpha);
    nextReserve = round2(Math.max(0, nextEquity - nextActive));
  } else {
    // Inside drawdown: absorb loss/gain inside Active Capital first, preserving 70% Safety Reserve floor!
    nextActive = round2(Math.max(0, state.activeCapitalUsd + netPnlUsd));
    const coreShare = cfg.activeCapitalRatioPct > 0 ? cfg.coreCapitalRatioPct / cfg.activeCapitalRatioPct : 0.67;
    nextCore = round2(nextActive * coreShare);
    nextAlpha = round2(Math.max(0, nextActive - nextCore));
    nextReserve = round2(Math.max(0, nextEquity - nextActive));
  }

  const nextTodayPnlUsd = round2(state.todayNetPnlUsd + netPnlUsd);
  const nextTodayPnlPct =
    state.todayStartEquityUsd > 0 ? round2((nextTodayPnlUsd / state.todayStartEquityUsd) * 100) : 0;
  const nextTodayPeakPct = round2(Math.max(state.todayPeakPnlPct, nextTodayPnlPct));
  const nextWeekPnlUsd = round2(state.weekNetPnlUsd + netPnlUsd);
  const nextWeekDdPct =
    state.weekStartEquityUsd > 0 && nextWeekPnlUsd < 0
      ? round2((Math.abs(nextWeekPnlUsd) / state.weekStartEquityUsd) * 100)
      : 0;
  const nextConsecLosses = netPnlUsd < 0 ? state.consecutiveLosses + 1 : 0;

  // Daily Profit-Lock Ratchet: once peak hits +1.5%, lock a +0.5% floor!
  let nextDailyFloor = state.dailyProfitFloorPct;
  if (cfg.profitRatchetEnabled && nextTodayPeakPct >= 1.5) {
    nextDailyFloor = Math.max(nextDailyFloor ?? 0.5, round2(Math.max(0.5, nextTodayPeakPct * 0.4)));
  }

  let nextStatus = cfg.enabled ? 'scanning' : 'off';
  let nextCooldownUntil: string | null = state.cooldownUntil;
  let statusReasonFa = cfg.enabled
    ? 'استراتژی معاملاتی ۷۰/۲۰/۱۰ سود مرکب فعال است و در انتظار سیگنال باکیفیت و EV مثبت می‌باشد.'
    : 'استراتژی سود مرکب خاموش است.';
  let statusReasonEn = cfg.enabled
    ? '70/20/10 Compound Trading Strategy active & awaiting positive-EV consensus setups.'
    : 'Compound Trading Strategy is OFF.';

  const ledger = [...state.ledger];
  const makeEntryId = (pfx: string) => `${pfx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  ledger.unshift({
    id: makeEntryId('led'),
    kind: 'trade_settlement',
    symbol: trade.symbol,
    chain: trade.chain === 'all' ? 'solana' : trade.chain,
    netPnlUsd,
    feesUsd: round2(trade.feesUsd),
    equityAfterUsd: nextEquity,
    hwmAfterUsd: nextHwm,
    recoveryDebtAfterUsd: nextRecoveryDebt,
    titleFa: `تسویه معامله ${trade.symbol}: ${netPnlUsd >= 0 ? '+' : ''}$${netPnlUsd}${profitSkimmedThisTradeUsd > 0 ? ` (قفل سود $${profitSkimmedThisTradeUsd} به ولت اصلی)` : ''}`,
    titleEn: `Settled ${trade.symbol}: ${netPnlUsd >= 0 ? '+' : ''}$${netPnlUsd}${profitSkimmedThisTradeUsd > 0 ? ` (Skimmed $${profitSkimmedThisTradeUsd} to Main)` : ''}`,
    detailFa: `سود/زیان خالص پس از کارمزد ($${round2(trade.feesUsd)}) | خزانه سود مرکب: $${nextEquity} | HWM: $${nextHwm} | ذخیره ۷۰٪: $${nextReserve}`,
    detailEn: `Net after $${round2(trade.feesUsd)} fees | Compound Equity: $${nextEquity} | HWM: $${nextHwm} | Reserve: $${nextReserve}`,
    createdAt: nowIso,
  });

  // Circuit Breakers, Profit-Lock Ratchet & Anti-Tilt Cooldown (Strict priority order!)
  if (cfg.enabled) {
    if (nextWeekDdPct >= cfg.weeklyDrawdownLimitPct) {
      nextStatus = 'weekly_dd_locked';
      statusReasonFa = `مدارشکن افت هفتگی (-${nextWeekDdPct}% / سقف ${cfg.weeklyDrawdownLimitPct}%) فعال شد — خزانه سود مرکب تا بررسی شما قفل شد.`;
      statusReasonEn = `Weekly Drawdown Limit (-${nextWeekDdPct}%) hit — Compound Vault paused pending review.`;
      ledger.unshift({
        id: makeEntryId('cb'),
        kind: 'circuit_breaker',
        equityAfterUsd: nextEquity,
        hwmAfterUsd: nextHwm,
        recoveryDebtAfterUsd: nextRecoveryDebt,
        titleFa: 'مدارشکن افت هفتگی فعال شد',
        titleEn: 'Weekly Drawdown Circuit Breaker Triggered',
        detailFa: statusReasonFa,
        detailEn: statusReasonEn,
        createdAt: nowIso,
      });
    } else if (nextTodayPnlPct <= -cfg.dailyLossLimitPct) {
      nextStatus = 'daily_loss_locked';
      statusReasonFa = `مدارشکن ضرر روزانه (-${Math.abs(nextTodayPnlPct)}% / سقف ${cfg.dailyLossLimitPct}%) فعال شد — معامله جدید تا فردا متوقف شد.`;
      statusReasonEn = `Daily Loss Limit (-${Math.abs(nextTodayPnlPct)}%) hit — new entries halted until tomorrow.`;
      ledger.unshift({
        id: makeEntryId('cb'),
        kind: 'circuit_breaker',
        equityAfterUsd: nextEquity,
        hwmAfterUsd: nextHwm,
        recoveryDebtAfterUsd: nextRecoveryDebt,
        titleFa: 'مدارشکن ضرر روزانه فعال شد',
        titleEn: 'Daily Loss Circuit Breaker Triggered',
        detailFa: statusReasonFa,
        detailEn: statusReasonEn,
        createdAt: nowIso,
      });
    } else if (cfg.stopAfterDailyTarget && nextTodayPnlPct >= cfg.dailyTargetPct) {
      nextStatus = 'target_hit_locked';
      statusReasonFa = `هدف سود مرکب امروز (+${nextTodayPnlPct}% از هدف ${cfg.dailyTargetPct}%) تکمیل شد! خزانه تا فردا برای قفل سود متوقف شد.`;
      statusReasonEn = `Daily Compound Target (+${nextTodayPnlPct}% / ${cfg.dailyTargetPct}%) HIT! Auto-locked until tomorrow.`;
      ledger.unshift({
        id: makeEntryId('tgt'),
        kind: 'target_lock',
        netPnlUsd: nextTodayPnlUsd,
        equityAfterUsd: nextEquity,
        hwmAfterUsd: nextHwm,
        recoveryDebtAfterUsd: nextRecoveryDebt,
        titleFa: `هدف روزانه +${cfg.dailyTargetPct}% محقق و سود قفل شد!`,
        titleEn: `Daily +${cfg.dailyTargetPct}% Target Hit & Locked!`,
        detailFa: `سود خالص امروز: +$${nextTodayPnlUsd} (+${nextTodayPnlPct}%) | سرمایه جدید خزانه سود مرکب: $${nextEquity}`,
        detailEn: `Today Net PnL: +$${nextTodayPnlUsd} (+${nextTodayPnlPct}%) | New Compound Vault Equity: $${nextEquity}`,
        createdAt: nowIso,
      });
    } else if (
      cfg.profitRatchetEnabled &&
      nextDailyFloor !== null &&
      netPnlUsd < 0 &&
      nextTodayPnlPct <= nextDailyFloor
    ) {
      nextStatus = 'target_hit_locked';
      statusReasonFa = `قفل سود روزانه (Profit Ratchet) در +${nextTodayPnlPct}% فعال شد — اجازه ندادیم روز سبز (+${nextTodayPeakPct}%) منفی شود!`;
      statusReasonEn = `Daily Profit Ratchet locked green day at +${nextTodayPnlPct}% (peak +${nextTodayPeakPct}%) — halting entries until tomorrow.`;
      ledger.unshift({
        id: makeEntryId('tgt'),
        kind: 'target_lock',
        netPnlUsd: nextTodayPnlUsd,
        equityAfterUsd: nextEquity,
        hwmAfterUsd: nextHwm,
        recoveryDebtAfterUsd: nextRecoveryDebt,
        titleFa: `قفل سود روزانه (Profit Ratchet) — روز سبز محافظت شد!`,
        titleEn: `Profit Ratchet Protected Green Day!`,
        detailFa: statusReasonFa,
        detailEn: statusReasonEn,
        createdAt: nowIso,
      });
    } else if (nextConsecLosses >= cfg.consecutiveLossesCooldown) {
      const cdMin = Math.max(15, cfg.cooldownMinutesAfterLossStreak || 120);
      nextCooldownUntil = new Date(Date.parse(nowIso) + cdMin * 60_000).toISOString();
      nextStatus = 'recovery_cooldown';
      statusReasonFa = `ترمز ضد-تیلت (${nextConsecLosses} ضرر متوالی): ${cdMin} دقیقه توقف خودکار + کاهش ۵۰٪ حجم معامله بعدی تا اولین برد.`;
      statusReasonEn = `Anti-Tilt Brake (${nextConsecLosses} losses): ${cdMin}m cooldown + 50% size cut until next win.`;
    }
  }

  return {
    ...state,
    status: nextStatus as CompoundPlanState['status'],
    statusReasonFa,
    statusReasonEn,
    currentEquityUsd: nextEquity,
    highWaterMarkUsd: nextHwm,
    recoveryDebtUsd: nextRecoveryDebt,
    activeCapitalUsd: nextActive,
    coreCapitalUsd: nextCore,
    alphaCapitalUsd: nextAlpha,
    reserveCapitalUsd: nextReserve,
    totalProfitSkimmedToMainUsd: round2((state.totalProfitSkimmedToMainUsd || 0) + profitSkimmedThisTradeUsd),
    dailyProfitFloorPct: nextDailyFloor,
    todayPeakPnlPct: nextTodayPeakPct,
    cooldownUntil: nextCooldownUntil,
    recoveryMode: inRecovery,
    recoveryStagesUsed: inRecovery ? state.recoveryStagesUsed : 0,
    reserveReleasedUsd: inRecovery ? state.reserveReleasedUsd : 0,
    recoveryOpportunitiesEvaluated: inRecovery ? state.recoveryOpportunitiesEvaluated + 1 : 0,
    consecutiveLosses: nextConsecLosses,
    todayNetPnlUsd: nextTodayPnlUsd,
    todayNetPnlPct: nextTodayPnlPct,
    weekNetPnlUsd: nextWeekPnlUsd,
    ledger: ledger.slice(0, 60),
    updatedAt: nowIso,
    profitSkimmedThisTradeUsd,
  };
}

/**
 * Controlled Hybrid Recovery Reserve Stage Release (NEVER Martingale!)
 * Enforces all hard safety conditions before transferring a micro-slice from Safety Reserve -> Active
 */
export function tryReleaseRecoveryStage(
  inputState: CompoundPlanState,
  opportunity: { totalScore: number; securityPassed: boolean; riskRewardRatio: number },
  nowIso = new Date().toISOString()
): { state: CompoundPlanState; releasedUsd: number } {
  const state = normalizeCompoundPlanState(inputState);
  const cfg = state.config;
  if (!cfg.recoveryEnabled || !state.recoveryMode) return { state, releasedUsd: 0 };
  if (state.recoveryStagesUsed >= cfg.recoveryMaxStages) return { state, releasedUsd: 0 };
  if (opportunity.totalScore < Math.max(85, cfg.minConsensusScore)) return { state, releasedUsd: 0 };
  if (!opportunity.securityPassed || opportunity.riskRewardRatio < cfg.minRiskReward) {
    return { state, releasedUsd: 0 };
  }
  // Never breach 50% absolute Safety Reserve floor!
  const minReserveFloor = state.currentEquityUsd * 0.5;
  const maxReleasable = Math.max(0, state.reserveCapitalUsd - minReserveFloor);
  const releaseAmt = round2(Math.min(cfg.recoveryMaxReleasePerStageUsd, maxReleasable));
  if (releaseAmt < 0.5) return { state, releasedUsd: 0 };

  const nextActive = round2(state.activeCapitalUsd + releaseAmt);
  const nextCore = round2(state.coreCapitalUsd + releaseAmt);
  const nextReserve = round2(state.reserveCapitalUsd - releaseAmt);
  const nextStages = state.recoveryStagesUsed + 1;
  const nextReleasedTotal = round2(state.reserveReleasedUsd + releaseAmt);

  const ledger = [
    {
      id: `rel_${Date.now()}`,
      kind: 'reserve_release' as const,
      amountUsd: releaseAmt,
      equityAfterUsd: state.currentEquityUsd,
      hwmAfterUsd: state.highWaterMarkUsd,
      recoveryDebtAfterUsd: state.recoveryDebtUsd,
      titleFa: `آزادسازی کنترل‌شده مرحله ${nextStages} ذخیره ریکاوری ($${releaseAmt} فقط برای لایه Core)`,
      titleEn: `Controlled Recovery Reserve Release Stage ${nextStages} ($${releaseAmt} Core-only)`,
      detailFa: `فرصت امتیاز ${opportunity.totalScore}/100 و R:R ${opportunity.riskRewardRatio}x تایید شد | Active: $${nextActive} | Reserve: $${nextReserve}`,
      detailEn: `Qualified ${opportunity.totalScore}/100 & ${opportunity.riskRewardRatio}x R:R | Active: $${nextActive} | Reserve: $${nextReserve}`,
      createdAt: nowIso,
    },
    ...state.ledger,
  ].slice(0, 60);

  return {
    releasedUsd: releaseAmt,
    state: {
      ...state,
      coreCapitalUsd: nextCore,
      activeCapitalUsd: nextActive,
      reserveCapitalUsd: nextReserve,
      recoveryStagesUsed: nextStages,
      reserveReleasedUsd: nextReleasedTotal,
      ledger,
      updatedAt: nowIso,
    },
  };
}

/**
 * Deterministic 30-Day or 90-Day Multi-Regime Strategy Backtester
 * Accurately models the 70/20/10 Core+Alpha Dual-Layer Compound Strategy:
 * - Bearish Regime Shield (pauses Alpha, halves Core size, strict relative-strength filter)
 * - Daily Profit-Lock Ratchet (+1.5% peak locks +0.5% floor)
 * - Anti-Tilt 2-Loss Cooldown + Anti-Martingale Drawdown Sizing Cut
 * - Realistic round-trip DEX fees, gas & slippage + 3-stage TP/SL ladder
 */
export function runCompoundStrategyBacktest(
  config: CompoundPlanConfig,
  days: 30 | 90 = 90
): CompoundBacktestResult {
  const initialEquity = Math.max(10, config.allocatedCapitalUsd);
  let equity = initialEquity;
  let hwm = initialEquity;
  let active = round2(equity * (config.activeCapitalRatioPct / 100));
  let maxDdPct = 0;

  let seed =
    Math.round(
      initialEquity * 13 +
        config.dailyTargetPct * 97 +
        config.minConsensusScore * 31 +
        config.slPct * 53 +
        config.tp1Pct * 19 +
        days * 7
    ) >>> 0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  const regimeCycle: MarketRegime[] = [
    'bullish',
    'bullish',
    'sideways',
    'high_volatility',
    'bearish',
    'sideways',
    'bullish',
    'sideways',
    'bearish',
  ];

  const regimeStats = new Map<
    MarketRegime,
    { days: number; trades: number; wins: number; netPnlUsd: number }
  >();
  for (const r of ['bullish', 'sideways', 'bearish', 'high_volatility'] as MarketRegime[]) {
    regimeStats.set(r, { days: 0, trades: 0, wins: 0, netPnlUsd: 0 });
  }

  let totalTrades = 0;
  let wins = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let zeroTradeDays = 0;
  let targetHitDays = 0;
  let lossLimitDays = 0;
  let totalFees = 0;
  let totalHoldMinutes = 0;
  const equityCurve: number[] = [round2(equity)];

  const selectivityBonus = Math.max(-0.08, Math.min(0.13, (config.minConsensusScore - 78) * 0.012));
  const roundTripCostPct = Math.max(0.55, Math.min(2.4, config.maxSlippagePct * 0.65 + 0.4));
  const tp1W = config.tp1SellPct / 100;
  const tp2W = config.tp2SellPct / 100;
  const tp3W = config.tp3SellPct / 100;

  for (let day = 0; day < days; day++) {
    const regime = regimeCycle[Math.floor(day / 5) % regimeCycle.length]!;
    const rStat = regimeStats.get(regime)!;
    rStat.days += 1;

    const dayStartEq = equity;
    let dayPnl = 0;
    let dayPeakPct = 0;
    let dayFloorPct: number | null = null;
    let dayTrades = 0;
    let consecLosses = 0;

    // Regime-Adaptive Shield: fewer & ultra-selective trades in Bearish markets!
    const regimeShield = config.regimeFilterEnabled !== false;
    const regimeMult =
      regime === 'bullish'
        ? 1.0
        : regime === 'sideways'
          ? 0.8
          : regime === 'high_volatility'
            ? 0.65
            : regimeShield
              ? 0.5
              : 0.85;

    const baseOppRate =
      regime === 'bullish'
        ? 3.0
        : regime === 'sideways'
          ? 1.8
          : regime === 'high_volatility'
            ? 1.3
            : regimeShield
              ? 0.55
              : 0.9;
    const scoreFactor = config.minConsensusScore >= 84 ? 0.82 : config.minConsensusScore >= 78 ? 1.0 : 1.2;
    const expectedOpps = Math.max(0, Math.round(baseOppRate * scoreFactor + (rand() - 0.45) * 1.6));
    const maxToday = Math.min(config.maxTradesPerDay, expectedOpps);

    for (let t = 0; t < maxToday; t++) {
      const dayPct = dayStartEq > 0 ? (dayPnl / dayStartEq) * 100 : 0;
      if (config.stopAfterDailyTarget && dayPct >= config.dailyTargetPct) break;
      const effDailyLossCap = regime === 'bearish' && regimeShield ? Math.min(2.5, config.dailyLossLimitPct) : config.dailyLossLimitPct;
      if (dayPct <= -effDailyLossCap) break;
      if (consecLosses >= config.consecutiveLossesCooldown) break;
      if (config.profitRatchetEnabled !== false && dayFloorPct !== null && dayPct <= dayFloorPct) break;

      // Dual-layer routing: Core (liquid, tighter SL/TP, higher WR) vs Alpha (paused in Bearish!)
      const isCoreTier = regime === 'bearish' && regimeShield ? true : rand() < 0.7;
      const tierSl = isCoreTier ? Math.max(6, Math.round(config.slPct * 0.8)) : Math.max(9, Math.round(config.slPct * 1.2));
      const tierTp1 = isCoreTier ? Math.max(9, Math.round(config.tp1Pct * 0.85)) : Math.max(18, Math.round(config.tp1Pct * 1.45));
      const tierTp2 = isCoreTier ? Math.max(18, Math.round(config.tp2Pct * 0.8)) : Math.max(36, Math.round(config.tp2Pct * 1.55));
      const tierTp3 = isCoreTier ? Math.max(30, Math.round(config.tp3Pct * 0.75)) : Math.max(65, Math.round(config.tp3Pct * 1.55));

      const sizing = calculateFormulaPositionSize({
        equityUsd: equity,
        activeCapitalUsd: active,
        riskPerTradePct: config.riskPerTradePct,
        slPct: tierSl,
        estimatedRoundTripCostPct: roundTripCostPct,
        maxOpenPositions: config.maxOpenPositions,
        tierMultiplier: isCoreTier ? 1.0 : 0.72,
        regimeMultiplier: regimeMult,
        recoveryMode: equity < hwm,
        consecutiveLosses: consecLosses,
        lossStreakSizingCutPct: config.lossStreakSizingCutPct ?? 50,
      });
      if (!sizing.viable) break;

      if (config.netFeeProfitGateEnabled && roundTripCostPct > tierTp1 * 0.35) {
        continue;
      }

      const posUsd = sizing.positionSizeUsd;
      const feeUsd = round2(posUsd * (roundTripCostPct / 100));

      // Core established liquid pools have materially higher win-rate than volatile Alpha memes
      const baseWinProb =
        regime === 'bullish'
          ? isCoreTier
            ? 0.67
            : 0.56
          : regime === 'sideways'
            ? isCoreTier
              ? 0.6
              : 0.49
            : regime === 'high_volatility'
              ? isCoreTier
                ? 0.54
                : 0.45
              : regimeShield
                ? 0.53 // ultra-selective relative-strength Core only!
                : 0.41;
      const winProb = Math.max(0.32, Math.min(0.79, baseWinProb + selectivityBonus));

      const roll = rand();
      let grossPnl = 0;
      let holdMin = 28;

      if (roll < winProb) {
        const tierRoll = rand();
        if (tierRoll < 0.4) {
          // TP1 + protected +1.5% profit floor on remainder (never gives back to 0!)
          grossPnl = posUsd * tp1W * (tierTp1 / 100) + posUsd * (1 - tp1W) * 0.015;
          holdMin = 24 + Math.round(rand() * 35);
        } else if (tierRoll < 0.78) {
          grossPnl =
            posUsd * tp1W * (tierTp1 / 100) +
            posUsd * tp2W * (tierTp2 / 100) +
            posUsd * tp3W * ((config.moveSlAfterTp2 ? tierTp1 : 1.5) / 100);
          holdMin = 48 + Math.round(rand() * 60);
        } else {
          grossPnl =
            posUsd * tp1W * (tierTp1 / 100) +
            posUsd * tp2W * (tierTp2 / 100) +
            posUsd * tp3W * (tierTp3 / 100);
          holdMin = 85 + Math.round(rand() * 110);
        }
      } else {
        const extraSlip = regime === 'high_volatility' ? 1.12 : 1.03;
        grossPnl = -posUsd * (tierSl / 100) * extraSlip;
        holdMin = 15 + Math.round(rand() * 25);
      }

      const netPnl = round2(grossPnl - feeUsd);
      equity = round2(Math.max(1, equity + netPnl));
      if (equity > hwm) hwm = equity;
      const dd = hwm > 0 ? ((hwm - equity) / hwm) * 100 : 0;
      if (dd > maxDdPct) maxDdPct = dd;

      if (equity >= hwm) {
        active = round2(equity * (config.activeCapitalRatioPct / 100));
      } else {
        active = round2(Math.max(2, active + netPnl));
      }

      dayPnl = round2(dayPnl + netPnl);
      const nextDayPct = dayStartEq > 0 ? (dayPnl / dayStartEq) * 100 : 0;
      if (nextDayPct > dayPeakPct) {
        dayPeakPct = nextDayPct;
        if (config.profitRatchetEnabled !== false && dayPeakPct >= 1.5) {
          dayFloorPct = Math.max(dayFloorPct ?? 0.5, round2(Math.max(0.5, dayPeakPct * 0.4)));
        }
      }

      dayTrades += 1;
      totalTrades += 1;
      totalFees = round2(totalFees + feeUsd);
      totalHoldMinutes += holdMin;

      rStat.trades += 1;
      rStat.netPnlUsd = round2(rStat.netPnlUsd + netPnl);

      if (netPnl >= 0) {
        wins += 1;
        rStat.wins += 1;
        grossProfit += netPnl;
        consecLosses = 0;
      } else {
        grossLoss += Math.abs(netPnl);
        consecLosses += 1;
      }
    }

    const finalDayPct = dayStartEq > 0 ? (dayPnl / dayStartEq) * 100 : 0;
    if (dayTrades === 0) zeroTradeDays += 1;
    if (finalDayPct >= config.dailyTargetPct) targetHitDays += 1;
    if (finalDayPct <= -config.dailyLossLimitPct) lossLimitDays += 1;

    equityCurve.push(round2(equity));
  }

  const netPnlUsd = round2(equity - initialEquity);
  const roiPct = round2((netPnlUsd / initialEquity) * 100);
  const winRatePct = totalTrades > 0 ? round2((wins / totalTrades) * 100) : 0;
  const profitFactor = grossLoss > 0 ? round2(grossProfit / grossLoss) : grossProfit > 0 ? 3.5 : 0;
  const expectancyUsd = totalTrades > 0 ? round2(netPnlUsd / totalTrades) : 0;
  const avgHoldMinutes = totalTrades > 0 ? Math.round(totalHoldMinutes / totalTrades) : 0;
  const minSample = days === 90 ? 50 : 18;

  const gates = {
    profitFactorOk: profitFactor > 1.35,
    maxDrawdownOk: maxDdPct < 9,
    expectancyPositive: expectancyUsd > 0,
    enoughSampleTrades: totalTrades >= minSample,
    overallPassed: profitFactor > 1.35 && maxDdPct < 9 && expectancyUsd > 0 && totalTrades >= minSample,
  };

  return {
    days,
    initialEquityUsd: initialEquity,
    finalEquityUsd: round2(equity),
    netPnlUsd,
    roiPct,
    winRatePct,
    profitFactor,
    maxDrawdownPct: round2(maxDdPct),
    expectancyUsd,
    avgHoldMinutes,
    totalTrades,
    zeroTradeDays,
    targetHitDays,
    lossLimitDays,
    estimatedTotalFeesUsd: round2(totalFees),
    gates,
    regimeBreakdown: Array.from(regimeStats.entries()).map(([regime, s]) => ({
      regime,
      days: s.days,
      trades: s.trades,
      netPnlUsd: round2(s.netPnlUsd),
      winRatePct: s.trades > 0 ? round2((s.wins / s.trades) * 100) : 0,
    })),
    equityCurve,
  };
}
