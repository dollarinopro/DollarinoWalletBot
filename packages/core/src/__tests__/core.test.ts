import { describe, expect, it } from 'vitest';
import {
  applyCompoundTradeSettlement,
  applyDebtFirstSettlement,
  calculateFormulaPositionSize,
  computeAiCompoundOptimization,
  computeAiConsensusScaleIn,
  computeAllowedTradeSizeUsd,
  computeCompoundProjections,
  computePerTokenRemainingCapUsd,
  computeTpSlPrices,
  createDefaultCompoundPlanConfig,
  createDefaultCompoundPlanState,
  createDefaultCompoundStrategy,
  evaluateOpenPositionTick,
  evaluateTraderCopyability,
  mergeIntoOpenPosition,
  runCompoundStrategyBacktest,
  runCopyTradeSimulation,
  tryReleaseRecoveryStage,
  type CopyPosition,
  type SimulationConfig,
  type SmartTrader,
} from '../index.js';

describe('@dollarino/core risk & TP/SL engine', () => {
  it('computes SL & 3-TP accurately in both percentage (%) and fixed USD ($) modes', () => {
    const pct = computeTpSlPrices({
      entryPriceUsd: 1.0,
      positionSizeUsd: 10,
      unit: 'percent',
      slValue: 15,
      tp1Target: 20,
      tp2Target: 50,
      tp3Target: 100,
    });
    expect(pct.slPriceUsd).toBeCloseTo(0.85, 4);
    expect(pct.tp1PriceUsd).toBeCloseTo(1.2, 4);
    expect(pct.tp2PriceUsd).toBeCloseTo(1.5, 4);
    expect(pct.tp3PriceUsd).toBeCloseTo(2.0, 4);

    // Fixed USD mode: $10 position with -$2 SL (= -20%), +$2 TP1 (= +20%), +$5 TP2 (= +50%), +$12 TP3 (= +120%)
    const usd = computeTpSlPrices({
      entryPriceUsd: 2.0,
      positionSizeUsd: 10,
      unit: 'usd',
      slValue: 2,
      tp1Target: 2,
      tp2Target: 5,
      tp3Target: 12,
    });
    expect(usd.slPriceUsd).toBeCloseTo(1.6, 4);
    expect(usd.tp1PriceUsd).toBeCloseTo(2.4, 4);
    expect(usd.tp2PriceUsd).toBeCloseTo(3.0, 4);
    expect(usd.tp3PriceUsd).toBeCloseTo(4.4, 4);
  });

  it('strictly caps per-trader budget ($10 out of $1000 wallet)', () => {
    const first = computeAllowedTradeSizeUsd(
      { allocatedBudgetUsd: 10, spentBudgetUsd: 0, perTradeMode: 'fixed_usd', perTradeValue: 6 },
      1000
    );
    expect(first.allowed).toBe(true);
    expect(first.tradeSizeUsd).toBe(6);

    const second = computeAllowedTradeSizeUsd(
      { allocatedBudgetUsd: 10, spentBudgetUsd: 6, perTradeMode: 'fixed_usd', perTradeValue: 6 },
      1000
    );
    expect(second.allowed).toBe(true);
    expect(second.tradeSizeUsd).toBe(4); // Strictly capped at remaining $4!

    const exhausted = computeAllowedTradeSizeUsd(
      { allocatedBudgetUsd: 10, spentBudgetUsd: 10, perTradeMode: 'fixed_usd', perTradeValue: 6 },
      1000
    );
    expect(exhausted.allowed).toBe(false);
    expect(exhausted.tradeSizeUsd).toBe(0);
  });

  it('executes TP1 partial sell, arms Auto-Breakeven, trails SL, and exits cleanly', () => {
    const pos: CopyPosition = {
      id: 'pos-1',
      walletAddress: '0xabc',
      source: 'copy_bot',
      mode: 'paper',
      chain: 'solana',
      tokenAddress: 'So111',
      tokenSymbol: 'WIF',
      tokenName: 'dogwifhat',
      entryPriceUsd: 1.0,
      currentPriceUsd: 1.0,
      highestPriceUsd: 1.0,
      initialAmountUsd: 10,
      remainingAmountUsd: 10,
      remainingPct: 100,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 0,
      tpslUnit: 'percent',
      slPriceUsd: 0.85,
      slValue: 15,
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      breakevenActive: false,
      tp1PriceUsd: 1.25,
      tp1Target: 25,
      tp1SellPct: 40,
      tp1Hit: false,
      tp2PriceUsd: 1.6,
      tp2Target: 60,
      tp2SellPct: 35,
      tp2Hit: false,
      tp3PriceUsd: 2.2,
      tp3Target: 120,
      tp3SellPct: 25,
      tp3Hit: false,
      safetyScore: 88,
      status: 'open',
      openedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Hit TP1 at $1.30
    const tick1 = evaluateOpenPositionTick(pos, 1.3, new Date().toISOString());
    expect(tick1.updated.tp1Hit).toBe(true);
    expect(tick1.updated.remainingPct).toBe(60);
    expect(tick1.updated.breakevenActive).toBe(true);
    expect(tick1.updated.slPriceUsd).toBeGreaterThanOrEqual(1.0);
    expect(tick1.triggeredEvents.some((e) => e.type === 'tp1')).toBe(true);
    expect(tick1.triggeredEvents.some((e) => e.type === 'breakeven_armed')).toBe(true);

    // Pump to $1.75 -> hits TP2 and trails SL up
    const tick2 = evaluateOpenPositionTick(tick1.updated, 1.75, new Date().toISOString());
    expect(tick2.updated.tp2Hit).toBe(true);
    expect(tick2.updated.remainingPct).toBe(25);
    expect(tick2.updated.slPriceUsd).toBeGreaterThan(1.4);

    // Pull back to $1.40 -> triggers Trailing SL cleanly in profit!
    const tick3 = evaluateOpenPositionTick(tick2.updated, 1.4, new Date().toISOString());
    expect(tick3.updated.status).toBe('closed');
    expect(tick3.updated.closeReason).toBe('TRAILING_SL');
    expect(tick3.updated.realizedPnlUsd).toBeGreaterThan(3);
  });

  it('detects MEV bots and simulates 7D/30D strategies accurately', () => {
    const mevAudit = evaluateTraderCopyability({
      trades: [],
      avgHoldMinutes: 0.6,
      winRatePct: 99,
      bestTradePct: 1200,
    });
    expect(mevAudit.isCopyable).toBe(false);
    expect(mevAudit.mevBotRisk).toBe('high');

    const mockTrader: SmartTrader = {
      id: 't1',
      name: 'Alpha Scalper',
      handle: '@alpha',
      address: '7xAlphaSolanaWallet111111111111111111111111',
      chain: 'solana',
      avatarGradient: ['#1652f0', '#0ea5e9'],
      verified: true,
      tags: ['اسکلپر سریع'],
      pnl24hUsd: 4200,
      pnl24hPct: 34,
      pnl7dUsd: 18500,
      pnl7dPct: 124,
      pnl30dUsd: 62000,
      pnl30dPct: 340,
      realizedPnl30dUsd: 58000,
      unrealizedPnlUsd: 4000,
      totalPortfolioUsd: 95000,
      winRatePct: 78,
      trades24h: 12,
      trades30d: 85,
      wins30d: 66,
      losses30d: 19,
      avgHoldMinutes: 24,
      profitFactor: 3.1,
      maxDrawdownPct: 9.4,
      consistencyScore: 91,
      bestTradePct: 185,
      worstTradePct: -22,
      followersCount: 412,
      activeTokens: ['WIF', 'BONK'],
      copyability: { score: 92, isCopyable: true, mevBotRisk: 'low', insiderRisk: 'low', delayResiliencePct: 90, flags: [] },
      equityCurve7d: [0, 12, 28, 45],
      equityCurve30d: [0, 40, 120, 210, 340],
      holdings: [],
      recentTrades: [
        {
          id: 'tr1',
          timestamp: Date.now() - 86400000 * 2,
          daysAgo: 2,
          chain: 'solana',
          tokenSymbol: 'WIF',
          tokenName: 'dogwifhat',
          tokenAddress: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
          entryPriceUsd: 1.0,
          exitPriceUsd: 1.45,
          peakPriceUsd: 1.9,
          troughPriceUsd: 0.94,
          sizeUsd: 1200,
          pnlUsd: 540,
          pnlPct: 45,
          holdMinutes: 28,
          txHash: '5x1',
          peakBeforeTrough: true,
        },
        {
          id: 'tr2',
          timestamp: Date.now() - 86400000 * 1,
          daysAgo: 1,
          chain: 'solana',
          tokenSymbol: 'POPCAT',
          tokenName: 'Popcat',
          tokenAddress: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
          entryPriceUsd: 1.0,
          exitPriceUsd: 0.65,
          peakPriceUsd: 1.05,
          troughPriceUsd: 0.62,
          sizeUsd: 1000,
          pnlUsd: -350,
          pnlPct: -35,
          holdMinutes: 18,
          txHash: '5x2',
          peakBeforeTrough: false,
        },
      ],
    };

    const simCfg: SimulationConfig = {
      timeframeDays: 7,
      allocatedBudgetUsd: 10,
      perTradeMode: 'fixed_usd',
      perTradeValue: 5,
      tpslUnit: 'usd',
      slValue: 0.75, // -$0.75 SL (= -15%) protects against trader's -35% loss!
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      tp1: { target: 1.0, sellPct: 40 },
      tp2: { target: 2.5, sellPct: 35 },
      tp3: { target: 4.5, sellPct: 25 },
      exitMode: 'hybrid',
      copyDelaySeconds: 1.0,
      slippagePct: 1.0,
      maxEntryDeviationPct: 8,
    };

    const result = runCopyTradeSimulation(mockTrader, simCfg);
    expect(result.custom.tradesExecuted).toBe(2);
    // Custom SL (-15%) + 3-TP should outperform mirror (-35% loss on tr2)
    expect(result.custom.netPnlUsd).toBeGreaterThan(result.mirror.netPnlUsd);
  });

  it('enforces per-token exposure cap (% of vault AND hard USD cap AND free reserve) and weighted-average multi-trader confluence merge', () => {
    // Vault equity $200, max 25% (= $50) AND hard cap $60 -> effective token cap = $50, remaining = $30; reserve 10% = $20 -> free $100 -> spendable $80
    const cap1 = computePerTokenRemainingCapUsd({
      vaultFreeUsd: 100,
      vaultTotalEquityUsd: 200,
      existingTokenExposureUsd: 20,
      maxPerTokenExposurePct: 25,
      maxPerTokenExposureUsd: 60,
      minFreeVaultReservePct: 10,
    });
    expect(cap1.remainingTokenCapUsd).toBe(30);
    expect(cap1.spendableAboveReserveUsd).toBe(80);
    expect(cap1.effectiveMaxBuyUsd).toBe(30);

    // Vault equity $1000, max 25% (= $250) AND hard cap $60 -> token cap = $60, existing $45 -> remaining $15; free $110, reserve 10% ($100) -> spendable $10 -> effective = $10!
    const cap2 = computePerTokenRemainingCapUsd({
      vaultFreeUsd: 110,
      vaultTotalEquityUsd: 1000,
      existingTokenExposureUsd: 45,
      maxPerTokenExposurePct: 25,
      maxPerTokenExposureUsd: 60,
      minFreeVaultReservePct: 10,
    });
    expect(cap2.remainingTokenCapUsd).toBe(15);
    expect(cap2.spendableAboveReserveUsd).toBe(10);
    expect(cap2.effectiveMaxBuyUsd).toBe(10);

    const basePos: CopyPosition = {
      id: 'pos-merge-1',
      walletAddress: '0xabc',
      ruleId: 'rule-1',
      traderId: 'tr-1',
      traderName: 'Whale A',
      source: 'copy_bot',
      mode: 'paper',
      chain: 'solana',
      tokenAddress: 'SoWifToken',
      tokenSymbol: 'WIF',
      tokenName: 'dogwifhat',
      entryPriceUsd: 1.0,
      currentPriceUsd: 1.2,
      highestPriceUsd: 1.2,
      initialAmountUsd: 10,
      remainingAmountUsd: 10,
      remainingPct: 100,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 2,
      tpslUnit: 'percent',
      slPriceUsd: 0.85,
      slValue: 15,
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      breakevenActive: false,
      tp1PriceUsd: 1.25,
      tp1Target: 25,
      tp1SellPct: 40,
      tp1Hit: false,
      tp2PriceUsd: 1.6,
      tp2Target: 60,
      tp2SellPct: 35,
      tp2Hit: false,
      tp3PriceUsd: 2.2,
      tp3Target: 120,
      tp3SellPct: 25,
      tp3Hit: false,
      safetyScore: 88,
      status: 'open',
      openedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Trader B buys $10 more at $1.50 -> Weighted Average Entry = (10 + 10) / (10/1.0 + 10/1.5) = 20 / 16.6667 = $1.20!
    const merged = mergeIntoOpenPosition(basePos, {
      ruleId: 'rule-2',
      traderId: 'tr-2',
      traderName: 'Whale B',
      addUsd: 10,
      addPriceUsd: 1.5,
      nowIso: new Date().toISOString(),
    });

    expect(merged.initialAmountUsd).toBe(20);
    expect(merged.remainingAmountUsd).toBe(20);
    expect(merged.entryPriceUsd).toBeCloseTo(1.2, 4);
    expect(merged.confluenceCount).toBe(2);
    expect(merged.contributors?.length).toBe(2);
    expect(merged.slPriceUsd).toBeCloseTo(1.2 * 0.85, 4);

    // Signal-only confluence (no_duplicate mode): does NOT change capital or entry price, only increments confluenceCount!
    const signalOnly = mergeIntoOpenPosition(merged, {
      ruleId: 'rule-3',
      traderId: 'tr-3',
      traderName: 'Whale C',
      addUsd: 0,
      addPriceUsd: 1.55,
      nowIso: new Date().toISOString(),
    });
    expect(signalOnly.initialAmountUsd).toBe(20);
    expect(signalOnly.entryPriceUsd).toBeCloseTo(1.2, 4);
    expect(signalOnly.confluenceCount).toBe(3);
  });

  it('enforces Compound Profit Engine math, Debt-First HWM recovery, daily target auto-shutoff, and 90D backtest gates', () => {
    // 1. Compound growth projections ($50 @ 3%/day -> 30D ~$121.36, 90D ~$715.02)
    const rows = computeCompoundProjections(50, 3);
    expect(rows).toHaveLength(6);
    const d30 = rows.find((r) => r.days === 30)!;
    expect(d30.projectedEquityUsd).toBeCloseTo(121.36, 1);

    // 2. Formula position sizing respects Active Capital & costs
    const size = calculateFormulaPositionSize({
      equityUsd: 50,
      activeCapitalUsd: 10,
      riskPerTradePct: 0.5,
      slPct: 5,
      estimatedRoundTripCostPct: 1.0,
      maxOpenPositions: 1,
    });
    expect(size.viable).toBe(true);
    expect(size.positionSizeUsd).toBeGreaterThan(2);
    expect(size.positionSizeUsd).toBeLessThanOrEqual(10);

    // 3. Debt-First Recovery & Daily Target Auto-Shutoff (with 70/20/10 allocation)
    let st = createDefaultCompoundPlanState('0xcompound_test', 50);
    expect(st.reserveCapitalUsd).toBe(35); // 70% Safety Reserve
    expect(st.coreCapitalUsd).toBe(10); // 20% Core Compound
    expect(st.alphaCapitalUsd).toBe(5); // 10% Alpha Sniper
    st = {
      ...st,
      config: { ...st.config, enabled: true, dailyTargetPct: 3, stopAfterDailyTarget: true, weeklyProfitSkimPct: 0 },
      status: 'scanning',
    };

    // Loss of -$0.50 -> enters Recovery Mode with HWM $50, RecoveryDebt $0.50
    st = applyDebtFirstSettlement(st, { symbol: 'BONK', chain: 'solana', grossPnlUsd: -0.45, feesUsd: 0.05 });
    expect(st.currentEquityUsd).toBe(49.5);
    expect(st.highWaterMarkUsd).toBe(50);
    expect(st.recoveryDebtUsd).toBe(0.5);
    expect(st.recoveryMode).toBe(true);

    // Controlled Recovery Stage Release: rejected if score < 80, approved at >= 85
    const denied = tryReleaseRecoveryStage(st, { totalScore: 78, securityPassed: true, riskRewardRatio: 2.5 });
    expect(denied.releasedUsd).toBe(0);
    const approved = tryReleaseRecoveryStage(st, { totalScore: 89, securityPassed: true, riskRewardRatio: 2.4 });
    expect(approved.releasedUsd).toBe(4);
    expect(approved.state.activeCapitalUsd).toBeGreaterThan(st.activeCapitalUsd);
    expect(approved.state.recoveryStagesUsed).toBe(1);

    // Big winning trade +$2.10 net -> repays Debt, hits +3.2% today -> AUTO-LOCKS daily target!
    const locked = applyDebtFirstSettlement(approved.state, {
      symbol: 'WIF',
      chain: 'solana',
      grossPnlUsd: 2.2,
      feesUsd: 0.1,
    });
    expect(locked.recoveryMode).toBe(false);
    expect(locked.recoveryDebtUsd).toBe(0);
    expect(locked.highWaterMarkUsd).toBe(51.6);
    expect(locked.status).toBe('target_hit_locked');

    // 4. Daily Profit-Lock Ratchet (green day at +2% MUST lock green on pullback, NEVER flip red!) & Profit Skim
    let ratchetState = createDefaultCompoundPlanState('0xratchet_test', 100);
    ratchetState = {
      ...ratchetState,
      config: { ...ratchetState.config, enabled: true, dailyTargetPct: 3.5, weeklyProfitSkimPct: 20, profitRatchetEnabled: true },
      status: 'scanning',
    };
    const afterWin = applyDebtFirstSettlement(ratchetState, { symbol: 'JUP', chain: 'solana', grossPnlUsd: 2.6, feesUsd: 0.1 });
    expect(afterWin.profitSkimmedThisTradeUsd).toBe(0.5); // 20% of +$2.50 surplus skimmed safely to Main Wallet!
    expect(afterWin.dailyProfitFloorPct).toBeGreaterThanOrEqual(0.5);
    // Pullback -$1.80 drops day PnL below floor -> Profit Ratchet locks the green day!
    const afterPullback = applyDebtFirstSettlement(afterWin, { symbol: 'SOL', chain: 'solana', grossPnlUsd: -1.7, feesUsd: 0.1 });
    expect(afterPullback.status).toBe('target_hit_locked');
    expect(afterPullback.todayNetPnlUsd).toBeGreaterThan(0);

    // 5. 90-Day Multi-Regime Strategy Backtester (70/20/10 Core+Alpha+Regime Shield passes ALL quantitative gates!)
    const cfg = createDefaultCompoundPlanConfig(100);
    expect(cfg.reserveRatioPct).toBe(70);
    expect(cfg.coreCapitalRatioPct).toBe(20);
    expect(cfg.alphaCapitalRatioPct).toBe(10);
    const bt = runCompoundStrategyBacktest(cfg, 90);
    expect(bt.days).toBe(90);
    expect(bt.equityCurve.length).toBe(91);
    expect(bt.regimeBreakdown.length).toBe(4);
    expect(bt.zeroTradeDays).toBeGreaterThan(0);
    expect(bt.gates.overallPassed).toBe(true);
    expect(bt.profitFactor).toBeGreaterThan(1.35);
    expect(bt.maxDrawdownPct).toBeLessThan(9);
  });

  it('protects compound_hunter positions from premature SL wicks & pre-TP1 trailing', () => {
    const openedMs = Date.now();
    const freshPos: CopyPosition = {
      id: 'pos-compound-wick',
      walletAddress: '0xabc',
      ruleId: 'compound-plan-rule',
      traderId: 'compound_hunter',
      traderName: 'Dollarino Compound Hunter',
      source: 'compound_hunter',
      mode: 'paper',
      chain: 'solana',
      tokenSymbol: 'WIF',
      tokenName: 'dogwifhat',
      tokenAddress: '0xwif',
      pairAddress: '0xpairwif',
      entryPriceUsd: 1.0,
      currentPriceUsd: 1.0,
      highestPriceUsd: 1.08, // +8% move BEFORE TP1 (+18%)
      initialAmountUsd: 10,
      remainingAmountUsd: 10,
      remainingPct: 100,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 0,
      tpslUnit: 'percent',
      slPriceUsd: 0.88,
      slValue: 12,
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      breakevenActive: false,
      tp1PriceUsd: 1.18,
      tp1Target: 18,
      tp1SellPct: 40,
      tp1Hit: false,
      tp2PriceUsd: 1.35,
      tp2Target: 35,
      tp2SellPct: 35,
      tp2Hit: false,
      tp3PriceUsd: 1.65,
      tp3Target: 65,
      tp3SellPct: 25,
      tp3Hit: false,
      safetyScore: 88,
      status: 'open',
      openedAt: new Date(openedMs).toISOString(),
      updatedAt: new Date(openedMs).toISOString(),
    };

    // Pullback to -13% ($0.87) within first 90s: absorbed by 1.35x Entry Wick-Guard (effective SL = $0.838)
    const wickTick = evaluateOpenPositionTick(freshPos, 0.87, new Date(openedMs + 10_000).toISOString());
    expect(wickTick.updated.status).toBe('open');
    expect(wickTick.triggeredEvents.filter((e) => e.type === 'sl')).toHaveLength(0);

    // Pullback to -5% ($0.95) after +8% peak (pre-TP1): must NOT trigger premature trailing SL!
    const preTp1Pullback = evaluateOpenPositionTick(freshPos, 0.95, new Date(openedMs + 120_000).toISOString());
    expect(preTp1Pullback.updated.status).toBe('open');
    expect(preTp1Pullback.updated.slPriceUsd).toBeCloseTo(0.88, 3);

    // Deep drop to -17% ($0.83) after 90s: hard SL MUST protect capital
    const realStop = evaluateOpenPositionTick(freshPos, 0.83, new Date(openedMs + 120_000).toISOString());
    expect(realStop.updated.status).toBe('closed');
    expect(realStop.triggeredEvents.some((e) => e.type === 'sl')).toBe(true);
  });

  it('enforces independent meme-volatility-calibrated Compound configs for Copy-Trade & DEX Radar + Profit Lock + AI Optimizer', () => {
    // 1. Separate defaults calibrated for high meme-coin volatility:
    // Copy-Trade: $50 -> $10 active + $40 reserve, +12% profit lock, 5% meme pullback trail, 30%/70% split
    // DEX Radar:  $50 -> $8 active + $42 reserve, +18% profit lock, 7% meme wick trail, 25%/75% split
    const cs = createDefaultCompoundStrategy();
    expect(cs.allocatedCapitalUsd).toBe(50);
    expect(cs.activeTradeStakeUsd).toBe(10);
    expect(cs.reserveBackingUsd).toBe(40);
    expect(cs.profitLockTriggerPct).toBe(12);
    expect(cs.trailingRetracePct).toBe(5);
    expect(cs.reinvestToTradePct).toBe(30);
    expect(cs.reserveSharePct).toBe(70);

    expect(cs.dexRadarConfig?.activeTradeStakeUsd).toBe(8);
    expect(cs.dexRadarConfig?.reserveBackingUsd).toBe(42);
    expect(cs.dexRadarConfig?.profitLockTriggerPct).toBe(18);
    expect(cs.dexRadarConfig?.trailingRetracePct).toBe(7);
    expect(cs.dexRadarConfig?.reinvestToTradePct).toBe(25);
    expect(cs.dexRadarConfig?.reserveSharePct).toBe(75);

    // 2. Profit-Lock Ratchet on a $10 Compound-managed position:
    // Entry $1.00 -> rallies to +3.5% ($1.035) -> Profit Lock arms at floor >= +3% ($1.030)
    // Rallies further to +8% ($1.08) -> Trailing floor climbs to $1.08 * (1 - 0.012) = $1.067
    // Pulls back to $1.06 -> Exits cleanly with PROFIT_LOCK_TRAIL locking > +3% profit!
    const now = new Date().toISOString();
    let pos: CopyPosition = {
      id: 'pos-cs-ratchet',
      walletAddress: '0xcs',
      ruleId: 'r-cs',
      traderId: 'tr-1',
      traderName: 'Whale',
      source: 'copy_bot',
      mode: 'paper',
      chain: 'solana',
      tokenSymbol: 'BONK',
      tokenName: 'Bonk',
      tokenAddress: '0xbonk',
      pairAddress: '0xpairbonk',
      entryPriceUsd: 1.0,
      currentPriceUsd: 1.0,
      highestPriceUsd: 1.0,
      initialAmountUsd: 10,
      remainingAmountUsd: 10,
      remainingPct: 100,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 0,
      tpslUnit: 'percent',
      slPriceUsd: 0.85,
      slValue: 15,
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      breakevenActive: false,
      tp1PriceUsd: 1.25,
      tp1Target: 25,
      tp1SellPct: 40,
      tp1Hit: false,
      tp2PriceUsd: 1.5,
      tp2Target: 50,
      tp2SellPct: 35,
      tp2Hit: false,
      tp3PriceUsd: 2.0,
      tp3Target: 100,
      tp3SellPct: 25,
      tp3Hit: false,
      compoundManaged: true,
      profitLockTriggerPct: 3,
      trailingRetracePct: 1.2,
      profitLockArmed: false,
      safetyScore: 90,
      status: 'open',
      openedAt: now,
      updatedAt: now,
    };

    const tickArm = evaluateOpenPositionTick(pos, 1.035, now);
    expect(tickArm.updated.status).toBe('open');
    expect(tickArm.updated.profitLockArmed).toBe(true);
    expect(tickArm.updated.profitLockFloorPriceUsd).toBeGreaterThanOrEqual(1.03);
    pos = tickArm.updated;

    const tickPeak = evaluateOpenPositionTick(pos, 1.08, now);
    expect(tickPeak.updated.status).toBe('open');
    expect(tickPeak.updated.profitLockFloorPriceUsd).toBeGreaterThan(1.06);
    pos = tickPeak.updated;

    const tickPullback = evaluateOpenPositionTick(pos, 1.06, now);
    expect(tickPullback.updated.status).toBe('closed');
    expect(tickPullback.updated.closeReason).toBe('PROFIT_LOCK_TRAIL');
    expect(tickPullback.updated.realizedPnlUsd).toBeGreaterThan(0.5); // > +5% profit locked cleanly!

    // 3. Realized Profit Split on Copy-Trade (+$10 -> +$3 to active trade ($13) & +$7 to reserve ($47))
    // while leaving DEX Radar config untouched!
    const settledCopy = applyCompoundTradeSettlement(cs, 10, { target: 'copy', profitLockWasArmed: true });
    expect(settledCopy.addedToTradeStakeUsd).toBe(3);
    expect(settledCopy.addedToReserveUsd).toBe(7);
    expect(settledCopy.next.copyTradeConfig?.activeTradeStakeUsd).toBe(13);
    expect(settledCopy.next.copyTradeConfig?.reserveBackingUsd).toBe(47);
    expect(settledCopy.next.dexRadarConfig?.activeTradeStakeUsd).toBe(8);
    expect(settledCopy.next.profitLockHitsCount).toBe(1);

    // Realized Profit Split on DEX Radar (+$20 -> +$5 (25%) to Radar trade ($13) & +$15 (75%) to Radar reserve ($57))
    const settledRadar = applyCompoundTradeSettlement(settledCopy.next, 20, { target: 'radar', profitLockWasArmed: true });
    expect(settledRadar.addedToTradeStakeUsd).toBe(5);
    expect(settledRadar.addedToReserveUsd).toBe(15);
    expect(settledRadar.next.dexRadarConfig?.activeTradeStakeUsd).toBe(13);
    expect(settledRadar.next.dexRadarConfig?.reserveBackingUsd).toBe(57);

    // 4. AI Compound Optimizer keeps trailing buffer >= 4% for meme-coin volatility
    const aiOpt = computeAiCompoundOptimization({
      current: cs,
      positions: [tickPullback.updated],
      riskProfile: 'conservative',
    });
    expect(aiOpt.recommended.copyTradeConfig?.trailingRetracePct).toBeGreaterThanOrEqual(4);
    expect(aiOpt.recommended.dexRadarConfig?.trailingRetracePct).toBeGreaterThanOrEqual(5.5);
    expect((aiOpt.recommended.reinvestToTradePct ?? 0) + (aiOpt.recommended.reserveSharePct ?? 0)).toBe(100);
    expect(aiOpt.rationaleFa.length).toBeGreaterThan(10);
  });

  it('deduplicates 10 wallets buying the same meme coin into 1 position with AI confidence & capped scale-in', () => {
    const now = new Date().toISOString();
    let pos: CopyPosition = {
      id: 'pos-consensus',
      walletAddress: '0xuser',
      ruleId: 'rule-1',
      traderId: 'tr-1',
      traderName: 'Whale #1',
      source: 'copy_bot',
      mode: 'paper',
      chain: 'solana',
      tokenSymbol: 'PEPE',
      tokenName: 'Pepe',
      tokenAddress: '0xpepe',
      pairAddress: '0xpairpepe',
      entryPriceUsd: 0.00001,
      currentPriceUsd: 0.00001,
      highestPriceUsd: 0.00001,
      initialAmountUsd: 10,
      remainingAmountUsd: 10,
      remainingPct: 100,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 0,
      tpslUnit: 'percent',
      slPriceUsd: 0.0000085,
      slValue: 15,
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      breakevenActive: false,
      tp1PriceUsd: 0.000012,
      tp1Target: 20,
      tp1SellPct: 40,
      tp1Hit: false,
      tp2PriceUsd: 0.000015,
      tp2Target: 50,
      tp2SellPct: 35,
      tp2Hit: false,
      tp3PriceUsd: 0.00002,
      tp3Target: 100,
      tp3SellPct: 25,
      tp3Hit: false,
      safetyScore: 86,
      confluenceCount: 1,
      consensusBaseStakeUsd: 10,
      consensusScaleInsCount: 0,
      status: 'open',
      openedAt: now,
      updatedAt: now,
    };

    // Simulate 9 MORE followed wallets (10 total!) buying PEPE
    for (let i = 2; i <= 10; i++) {
      const evalScale = computeAiConsensusScaleIn({
        existingPosition: pos,
        baseStakeUsd: 10,
        safetyScore: 86,
        aiScaleInEnabled: true,
        maxConsensusMultiplier: 1.8, // Never exceed $18 (instead of $100!)
        remainingCapUsd: 100,
      });
      pos = mergeIntoOpenPosition(pos, {
        ruleId: `rule-${i}`,
        traderId: `tr-${i}`,
        traderName: `Whale #${i}`,
        addUsd: evalScale.shouldAddFunds ? evalScale.addUsd : 0,
        addPriceUsd: 0.0000102,
        nowIso: now,
      });
    }

    // Must remain ONE deduplicated position with 10 contributors, high AI confidence, and capped <= $18 (NOT $100!)
    expect(pos.confluenceCount).toBe(10);
    expect(pos.consensusConfidencePct).toBeGreaterThanOrEqual(85);
    expect(pos.initialAmountUsd).toBeGreaterThan(10);
    expect(pos.initialAmountUsd).toBeLessThanOrEqual(18);
  });
});

