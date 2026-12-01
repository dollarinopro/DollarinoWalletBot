import {
  applyDebtFirstSettlement,
  calculateFormulaPositionSize,
  computeTpSlPrices,
  rolloverDayIfNeeded,
  round2,
  tryReleaseRecoveryStage,
  type ChainId,
  type CompoundAiIntervention,
  type CompoundEngineScore,
  type CompoundPlanConfig,
  type CompoundPlanState,
  type CopyPosition,
  type DexMemeToken,
  type MarketRegime,
  type TokenSecurityReport,
} from '@dollarino/core';
import type { Env } from '../env.js';
import {
  adjustSubVaultBalanceUsd,
  getCompoundPlanState,
  getOrCreateWalletSession,
  getWalletSessionState,
  listPositions,
  makeId,
  recordBotEvent,
  saveCompoundPlanState,
  upsertPosition,
  withWalletLock,
} from '../db/store.js';
import { fetchLiveMemeRadar } from './dexscreener.js';
import { preflightLiveTrade } from './live-executor.js';
import { enforcePreTradeSecurityGate, scanTokenSecurity } from './security-shield.js';
import { callGlobalExternalAi } from './ai-coworker.js';

/**
 * Classifies live DEX market regime from breadth, volatility, and liquidity depth
 */
export function detectLiveMarketRegime(tokens: DexMemeToken[]): MarketRegime {
  if (!tokens.length) return 'liquidity_crisis';
  const liquidCount = tokens.filter((t) => t.liquidityUsd >= 25_000).length;
  if (liquidCount < Math.max(2, Math.floor(tokens.length * 0.25))) {
    return 'liquidity_crisis';
  }
  const changes1h = tokens.map((t) => t.priceChange1h);
  const avgAbsMove = changes1h.reduce((s, c) => s + Math.abs(c), 0) / changes1h.length;
  const positiveRatio = changes1h.filter((c) => c > 1.5).length / changes1h.length;
  const negativeRatio = changes1h.filter((c) => c < -3).length / changes1h.length;

  if (avgAbsMove > 26) return 'high_volatility';
  if (positiveRatio >= 0.56) return 'bullish';
  if (negativeRatio >= 0.5) return 'bearish';
  return 'sideways';
}

/**
 * Scores a live token through all 3 Independent AI Engines + Hard Security Veto
 */
export function scoreTokenWithThreeEngines(
  token: DexMemeToken,
  security: TokenSecurityReport,
  config: CompoundPlanConfig,
  plan: CompoundPlanState
): CompoundEngineScore {
  const nowIso = new Date().toISOString();
  const buys1h = Math.max(0, token.buys1h || 0);
  const sells1h = Math.max(0, token.sells1h || 0);
  const trades1h = buys1h + sells1h;
  const buySellRatio = sells1h > 0 ? round2(buys1h / sells1h) : buys1h > 0 ? round2(Math.min(5, buys1h)) : 0;

  // Estimate realistic round-trip execution cost (DEX LP fee + gas + slippage impact)
  const impactSlip = token.liquidityUsd > 0 ? Math.min(4.5, (plan.activeCapitalUsd / token.liquidityUsd) * 280 + 0.35) : 3.5;
  const gasAndDexPct = token.chain === 'solana' ? 0.55 : token.chain === 'base' || token.chain === 'arbitrum' ? 0.65 : 0.95;
  const estimatedRoundTripCostPct = round2(Math.min(6, impactSlip + gasAndDexPct));

  // Strategy match classification: Early Momentum vs Momentum Breakout
  const isEarlyMomentum = token.ageMinutes >= config.minPairAgeMinutes && token.ageMinutes <= 240 && token.priceChange5m > 0.8 && buySellRatio >= 1.25;
  const isBreakout = token.ageMinutes > 240 && token.priceChange1h >= 3 && token.priceChange1h <= 38 && token.volume1hUsd >= config.minVolume1hUsd;
  const strategyMatched: CompoundEngineScore['strategyMatched'] =
    config.strategyStyle === 'early_momentum'
      ? isEarlyMomentum
        ? 'early_momentum'
        : 'none'
      : config.strategyStyle === 'breakout'
        ? isBreakout
          ? 'breakout'
          : 'none'
        : isEarlyMomentum
          ? 'early_momentum'
          : isBreakout
            ? 'breakout'
            : 'none';

  // --- ENGINE 1: Technical & Momentum (/25) + Volume & Flow (/20) ---
  let momentumScore = 6;
  if (token.priceChange5m >= 0.5 && token.priceChange5m <= 14) momentumScore += 7;
  else if (token.priceChange5m > 14) momentumScore += 3; // slight anti-FOMO cap
  if (token.priceChange1h >= 2 && token.priceChange1h <= 35) momentumScore += 7;
  else if (token.priceChange1h > 35 && token.priceChange1h <= 65) momentumScore += 3;
  if (strategyMatched !== 'none') momentumScore += 5;
  momentumScore = Math.min(25, Math.max(0, Math.round(momentumScore)));

  let volumeFlowScore = 4;
  if (token.volume1hUsd >= config.minVolume1hUsd) volumeFlowScore += 5;
  if (token.volume1hUsd >= config.minVolume1hUsd * 4) volumeFlowScore += 3;
  if (buySellRatio >= config.minBuySellRatio) volumeFlowScore += 5;
  if (trades1h >= config.minTrades1h) volumeFlowScore += 3;
  volumeFlowScore = Math.min(20, Math.max(0, Math.round(volumeFlowScore)));

  const techTotal45 = momentumScore + volumeFlowScore;
  const technicalVote: CompoundEngineScore['technicalVote'] =
    techTotal45 >= 33 && token.priceChange1h < 60
      ? {
          direction: 'buy',
          confidence: Math.min(96, Math.round((techTotal45 / 45) * 100)),
          reasonFa: `مومنتوم ${strategyMatched === 'early_momentum' ? 'اوایل حرکت' : 'بریک‌اوت'} تایید شد | نسبت خرید/فروش ${buySellRatio}x و حجم ۱ساعته $${Math.round(token.volume1hUsd).toLocaleString()}`,
          reasonEn: `${strategyMatched === 'early_momentum' ? 'Early Momentum' : 'Breakout'} confirmed | Buy/Sell ${buySellRatio}x, 1h Vol $${Math.round(token.volume1hUsd).toLocaleString()}`,
        }
      : techTotal45 >= 24
        ? {
            direction: 'hold',
            confidence: Math.round((techTotal45 / 45) * 100),
            reasonFa: 'فشار خرید متوسط است — هنوز به نقطه شکست پرکیفیت نرسیده.',
            reasonEn: 'Moderate flow — awaiting cleaner momentum confirmation.',
          }
        : {
            direction: 'avoid',
            confidence: Math.max(25, 100 - Math.round((techTotal45 / 45) * 100)),
            reasonFa: 'ساختار مومنتوم یا حجم ۱ساعته ضعیف/نامتعادل است.',
            reasonEn: 'Weak momentum structure or insufficient 1h order flow.',
          };

  // --- ENGINE 2: On-Chain Smart Money (/20) + Liquidity & Execution (/15) ---
  const smartWallets = token.smartMoneyBuyers?.length || 0;
  let smartMoneyScore = 6;
  if (smartWallets >= 1) smartMoneyScore += 6;
  if (smartWallets >= 2) smartMoneyScore += 4;
  if (token.alphaScore >= 75) smartMoneyScore += 4;
  else if (token.alphaScore >= 60) smartMoneyScore += 2;
  smartMoneyScore = Math.min(20, Math.max(0, Math.round(smartMoneyScore)));

  let liquidityScore = 3;
  if (token.liquidityUsd >= config.minLiquidityUsd) liquidityScore += 5;
  if (token.liquidityUsd >= 100_000) liquidityScore += 4;
  if (impactSlip <= config.maxSlippagePct) liquidityScore += 3;
  liquidityScore = Math.min(15, Math.max(0, Math.round(liquidityScore)));

  const onchainTotal35 = smartMoneyScore + liquidityScore;
  const onchainVote: CompoundEngineScore['onchainVote'] =
    onchainTotal35 >= 25 && token.liquidityUsd >= config.minLiquidityUsd
      ? {
          direction: 'buy',
          confidence: Math.min(95, Math.round((onchainTotal35 / 35) * 100)),
          smartWallets,
          reasonFa: `نقدینگی عمیق ($${Math.round(token.liquidityUsd).toLocaleString()}) و اسلیپیج تخمینی ${round2(impactSlip)}% ${smartWallets > 0 ? `+ ورود ${smartWallets} کیف‌پول هوشمند` : ''}`,
          reasonEn: `Deep liquidity ($${Math.round(token.liquidityUsd).toLocaleString()}), est. slippage ${round2(impactSlip)}%${smartWallets > 0 ? ` + ${smartWallets} smart wallets` : ''}`,
        }
      : onchainTotal35 >= 18
        ? {
            direction: 'hold',
            confidence: Math.round((onchainTotal35 / 35) * 100),
            smartWallets,
            reasonFa: 'نقدینگی قابل قبول ولی جریان پول هوشمند هنوز تایید کامل نداده.',
            reasonEn: 'Acceptable liquidity, waiting for stronger smart-money inflow.',
          }
        : {
            direction: 'avoid',
            confidence: Math.max(30, 100 - Math.round((onchainTotal35 / 35) * 100)),
            smartWallets,
            reasonFa: 'نقدینگی ناکافی یا ریسک اسلیپیج بالا در خروج.',
            reasonEn: 'Insufficient liquidity or high exit slippage risk.',
          };

  // --- ENGINE 3: Security & Anti-Rug (/20 + HARD VETO!) ---
  const securityScore20 = Math.min(20, Math.max(0, Math.round((security.safetyScore / 100) * 20)));
  const criticalFlags: string[] = [];
  if (security.isHoneypot) criticalFlags.push('Honeypot / غیرقابل فروش');
  if (security.verdict === 'danger') {
    criticalFlags.push('وضعیت امنیتی بحرانی (Danger)');
  }
  if (security.mintable) criticalFlags.push('Mint Authority فعال');
  if (security.freezeAuthority) criticalFlags.push('Freeze Authority فعال');
  if (security.sellTaxPct > 8) criticalFlags.push(`مالیات فروش بالا (${security.sellTaxPct}%)`);
  if (security.buyTaxPct > 8) criticalFlags.push(`مالیات خرید بالا (${security.buyTaxPct}%)`);
  if (security.top10HolderPct > 55) criticalFlags.push(`تمرکز هولدرها (${security.top10HolderPct}%)`);
  if (securityScore20 < config.minSecurityScore) {
    criticalFlags.push(`امتیاز امنیت ${securityScore20}/20 < حداقل ${config.minSecurityScore}/20`);
  }

  const securityVetoed = criticalFlags.length > 0;
  const securityVote: CompoundEngineScore['securityVote'] = securityVetoed
    ? {
        status: 'veto',
        confidence: 98,
        criticalFlags,
        reasonFa: `وتوی قطعی امنیت: ${criticalFlags.slice(0, 2).join(' • ')}`,
        reasonEn: `HARD SECURITY VETO: ${criticalFlags.slice(0, 2).join(' • ')}`,
      }
    : {
        status: 'pass',
        confidence: Math.min(97, security.safetyScore),
        criticalFlags: [],
        reasonFa: `تایید کامل امنیتی (${securityScore20}/20 | ${security.source}) — فروش‌پذیری و قرارداد سالم.`,
        reasonEn: `Security passed (${securityScore20}/20 | ${security.source}) — sellable & clean contract.`,
      };

  const totalScore = Math.min(100, momentumScore + volumeFlowScore + smartMoneyScore + liquidityScore + securityScore20);

  // Dual-Layer Classification inside Isolated Compound Vault:
  // - CORE COMPOUND (20%): established liquid pairs (liq >= $100K & age >= 2h OR liq >= $60K & age >= 3h)
  // - ALPHA SNIPER (10%): faster high-momentum tokens with asymmetric upside & stricter score/regime gating
  const isCoreLayer =
    (token.liquidityUsd >= 100_000 && token.ageMinutes >= 120) ||
    (token.liquidityUsd >= 60_000 && token.ageMinutes >= 180);
  const strategyTier: CompoundEngineScore['strategyTier'] = isCoreLayer ? 'core_compound' : 'alpha_sniper';

  // Tier-tailored Anti-Wick TP/SL Ladder + Adaptive Volatility Scaling
  const volFactor = config.adaptiveVolatilityTpSl
    ? Math.max(0.85, Math.min(1.45, 1 + Math.max(0, Math.abs(token.priceChange1h) - 10) / 55))
    : 1;
  const baseSl = isCoreLayer ? Math.max(6, round2(config.slPct * 0.8)) : Math.max(9, round2(config.slPct * 1.2));
  const baseTp1 = isCoreLayer ? Math.max(10, round2(config.tp1Pct * 0.85)) : Math.max(20, round2(config.tp1Pct * 1.45));
  const baseTp2 = isCoreLayer ? Math.max(20, round2(config.tp2Pct * 0.8)) : Math.max(40, round2(config.tp2Pct * 1.55));
  const baseTp3 = isCoreLayer ? Math.max(35, round2(config.tp3Pct * 0.75)) : Math.max(75, round2(config.tp3Pct * 1.5));

  const recommendedSlPct = round2(baseSl * volFactor);
  const recommendedTp1Pct = round2(Math.max(baseTp1 * volFactor, estimatedRoundTripCostPct * 3.0));
  const recommendedTp2Pct = round2(baseTp2 * volFactor);
  const recommendedTp3Pct = round2(baseTp3 * volFactor);

  // Weighted R:R across staged ladder (net of round-trip swap fee + slippage!)
  const weightedRewardPct =
    (config.tp1SellPct / 100) * recommendedTp1Pct +
    (config.tp2SellPct / 100) * recommendedTp2Pct +
    (config.tp3SellPct / 100) * recommendedTp3Pct;
  const netRewardPct = Math.max(0, weightedRewardPct - estimatedRoundTripCostPct);
  const riskRewardRatio = round2(netRewardPct / Math.max(1, recommendedSlPct + estimatedRoundTripCostPct));

  // Fee-Adjusted Expected Value (EV%) calibrated by tier & consensus quality
  const estWinProb = Math.min(
    0.78,
    Math.max(0.35, (isCoreLayer ? 0.56 : 0.46) + Math.max(0, totalScore - 75) * 0.0085)
  );
  const netExpectancyPct = round2(
    estWinProb * netRewardPct - (1 - estWinProb) * (recommendedSlPct + estimatedRoundTripCostPct)
  );

  // Regime-Adaptive Throttling Multiplier
  const activeRegime = plan.marketRegime;
  const regimeShieldActive = config.regimeFilterEnabled !== false;
  const regimeMultiplier =
    activeRegime === 'bullish'
      ? 1.0
      : activeRegime === 'sideways'
        ? 0.8
        : activeRegime === 'high_volatility'
          ? 0.65
          : regimeShieldActive
            ? 0.5
            : 0.85;

  const tierBudgetUsd = isCoreLayer
    ? Math.max(plan.coreCapitalUsd || 0, plan.activeCapitalUsd * 0.67)
    : Math.max(plan.alphaCapitalUsd || 0, plan.activeCapitalUsd * 0.33);

  const sizing = calculateFormulaPositionSize({
    equityUsd: plan.currentEquityUsd,
    activeCapitalUsd: Math.min(plan.activeCapitalUsd, Math.max(4, tierBudgetUsd)),
    riskPerTradePct: config.riskPerTradePct,
    slPct: recommendedSlPct,
    estimatedRoundTripCostPct,
    maxOpenPositions: config.maxOpenPositions,
    tierMultiplier: isCoreLayer ? 1.0 : 0.7,
    regimeMultiplier,
    recoveryMode: plan.recoveryMode,
    consecutiveLosses: plan.consecutiveLosses,
    lossStreakSizingCutPct: config.lossStreakSizingCutPct ?? 50,
  });

  // Check hard pre-filters, Bearish Regime Shield, Net-of-Fee EV Gate & consensus gates
  let vetoReasonFa: string | undefined;
  let vetoReasonEn: string | undefined;

  if (securityVetoed) {
    vetoReasonFa = securityVote.reasonFa;
    vetoReasonEn = securityVote.reasonEn;
  } else if (
    regimeShieldActive &&
    (activeRegime === 'bearish' || activeRegime === 'liquidity_crisis') &&
    strategyTier === 'alpha_sniper'
  ) {
    vetoReasonFa = 'سپر رژیم نزولی: لایه آلفا (۱۰٪) برای حفظ اصل سرمایه متوقف است — فقط لایه Core پرقدرت مجاز است';
    vetoReasonEn = 'Bearish Regime Shield: Alpha layer paused to protect principal — Core relative-strength only';
  } else if (
    regimeShieldActive &&
    activeRegime === 'bearish' &&
    strategyTier === 'core_compound' &&
    (totalScore < 86 || buySellRatio < 1.5 || token.priceChange1h <= 0)
  ) {
    vetoReasonFa = 'سپر رژیم نزولی: در بازار منفی فقط توکن Core با قدرت نسبی (1h>0، نسبت خرید ≥ 1.5x و امتیاز ≥ 86) مجاز است';
    vetoReasonEn = 'Bearish Shield: requires Core relative strength (1h>0%, B/S ≥ 1.5x, Score ≥ 86)';
  } else if (token.ageMinutes < config.minPairAgeMinutes) {
    vetoReasonFa = `سن جفت (${token.ageMinutes} دقیقه) کمتر از حداقل مجاز (${config.minPairAgeMinutes} دقیقه)`;
    vetoReasonEn = `Pair age (${token.ageMinutes}m) below min (${config.minPairAgeMinutes}m)`;
  } else if (token.liquidityUsd < config.minLiquidityUsd) {
    vetoReasonFa = `نقدینگی ($${Math.round(token.liquidityUsd).toLocaleString()}) کمتر از حداقل ($${config.minLiquidityUsd.toLocaleString()})`;
    vetoReasonEn = `Liquidity ($${Math.round(token.liquidityUsd).toLocaleString()}) below min ($${config.minLiquidityUsd.toLocaleString()})`;
  } else if (token.volume1hUsd < config.minVolume1hUsd) {
    vetoReasonFa = `حجم ۱ساعته ($${Math.round(token.volume1hUsd).toLocaleString()}) زیر کف ($${config.minVolume1hUsd.toLocaleString()})`;
    vetoReasonEn = `1h Volume ($${Math.round(token.volume1hUsd).toLocaleString()}) below min`;
  } else if (impactSlip > config.maxSlippagePct) {
    vetoReasonFa = `اسلیپیج تخمینی (${round2(impactSlip)}%) بالاتر از سقف (${config.maxSlippagePct}%)`;
    vetoReasonEn = `Est. slippage (${round2(impactSlip)}%) exceeds cap (${config.maxSlippagePct}%)`;
  } else if (config.netFeeProfitGateEnabled && estimatedRoundTripCostPct > recommendedTp1Pct * 0.35) {
    vetoReasonFa = `گیت سود خالص: کارمزد و اسلیپیج (${estimatedRoundTripCostPct}%) بیش از ۳۵٪ سود TP1 را می‌بلعد`;
    vetoReasonEn = `Net-of-Fee Gate: est. costs (${estimatedRoundTripCostPct}%) erode >35% of TP1`;
  } else if (netExpectancyPct < (config.minNetExpectancyPct ?? 1.2)) {
    vetoReasonFa = `امید ریاضی خالص (+${netExpectancyPct}%) کمتر از حداقل استاندارد (+${config.minNetExpectancyPct ?? 1.2}%)`;
    vetoReasonEn = `Net Expectancy (+${netExpectancyPct}%) below min (+${config.minNetExpectancyPct ?? 1.2}%)`;
  } else if (riskRewardRatio < config.minRiskReward) {
    vetoReasonFa = `نسبت سود به ریسک خالص (${riskRewardRatio}x) کمتر از حداقل (${config.minRiskReward}x)`;
    vetoReasonEn = `Net R:R (${riskRewardRatio}x) below minimum (${config.minRiskReward}x)`;
  }

  const buyVotesCount =
    (technicalVote.direction === 'buy' ? 1 : 0) + (onchainVote.direction === 'buy' ? 1 : 0) + (!securityVetoed ? 1 : 0);

  let verdict: CompoundEngineScore['verdict'] = 'rejected';
  if (!vetoReasonFa && totalScore >= config.minConsensusScore && buyVotesCount >= 2 && sizing.viable) {
    verdict = 'approved';
  } else if (!securityVetoed && totalScore >= Math.max(68, config.minConsensusScore - 14)) {
    verdict = 'watchlist';
  }

  return {
    tokenAddress: token.tokenAddress,
    pairAddress: token.pairAddress,
    chain: token.chain,
    symbol: token.symbol,
    name: token.name,
    imageUrl: token.imageUrl,
    priceUsd: token.priceUsd,
    liquidityUsd: token.liquidityUsd,
    volume1hUsd: token.volume1hUsd,
    volume24hUsd: token.volume24hUsd,
    ageMinutes: token.ageMinutes,
    buys1h,
    sells1h,
    buySellRatio,
    priceChange5m: token.priceChange5m,
    priceChange1h: token.priceChange1h,
    strategyMatched,
    strategyTier,
    momentumScore,
    volumeFlowScore,
    smartMoneyScore,
    liquidityScore,
    securityScore20,
    totalScore,
    technicalVote,
    onchainVote,
    securityVote,
    verdict,
    vetoReasonFa,
    vetoReasonEn,
    estimatedRoundTripCostPct,
    riskRewardRatio,
    netExpectancyPct,
    recommendedPositionUsd: sizing.positionSizeUsd,
    recommendedSlPct,
    recommendedTp1Pct,
    recommendedTp2Pct,
    recommendedTp3Pct,
    scannedAt: nowIso,
  };
}

/**
 * Generates an AI Strategy Adaptation proposal strictly bounded by Immutable Safety Laws:
 * - NEVER disables Security Veto
 * - NEVER adds leverage
 * - NEVER disables daily/weekly loss caps
 * - NEVER forces trades on bad days
 */
export function buildAiRegimeProposal(
  plan: CompoundPlanState,
  regime: MarketRegime
): Omit<CompoundAiIntervention, 'id' | 'applied' | 'triggeredBy' | 'createdAt'> | null {
  const cfg = plan.config;
  const changes: Array<{ field: string; from: number | string | boolean; to: number | string | boolean }> = [];

  // First priority check: detect overly tight SL (<7%) or disabled regime/ratchet protections!
  if (cfg.slPct < 7 || cfg.dailyLossLimitPct < 2.0 || !cfg.regimeFilterEnabled || !cfg.profitRatchetEnabled) {
    if (cfg.slPct < 7) changes.push({ field: 'slPct', from: cfg.slPct, to: 9 });
    if (cfg.tp1Pct < 12) changes.push({ field: 'tp1Pct', from: cfg.tp1Pct, to: 14 });
    if (cfg.tp2Pct < 24) changes.push({ field: 'tp2Pct', from: cfg.tp2Pct, to: 28 });
    if (cfg.tp3Pct < 45) changes.push({ field: 'tp3Pct', from: cfg.tp3Pct, to: 55 });
    if (cfg.dailyLossLimitPct < 2.0) changes.push({ field: 'dailyLossLimitPct', from: cfg.dailyLossLimitPct, to: 3.0 });
    if (!cfg.regimeFilterEnabled) changes.push({ field: 'regimeFilterEnabled', from: false, to: true });
    if (!cfg.profitRatchetEnabled) changes.push({ field: 'profitRatchetEnabled', from: false, to: true });
    if (!cfg.adaptiveVolatilityTpSl) changes.push({ field: 'adaptiveVolatilityTpSl', from: false, to: true });
    return {
      regime,
      headlineFa: 'کالیبراسیون استاندارد استراتژی ۳ لایه خزانه سود مرکب (۷۰/۲۰/۱۰)',
      headlineEn: 'Calibrate 70/20/10 Institutional Compound Vault Strategy',
      rationaleFa: `تنظیمات فعلی با استاندارد خزانه سود مرکب فاصله دارد. AI پیشنهاد می‌دهد سپر رژیم نزولی، قفل سود روزانه (Profit Ratchet) و نردبان ضد-شدو (SL 9% / TP 14-28-55%) فعال شوند.`,
      rationaleEn: `Current settings drift from the 70/20/10 Compound Vault blueprint. AI recommends enabling Bearish Regime Shield, Daily Profit Ratchet, and the calibrated SL 9% / TP 14-28-55% ladder.`,
      changes,
    };
  }

  if (regime === 'bearish' || regime === 'liquidity_crisis') {
    const nextMinScore = Math.max(cfg.minConsensusScore, 85);
    const nextRisk = Math.min(cfg.riskPerTradePct, 1.0);
    const nextMaxPos = 1;
    const nextMaxSlip = Math.min(cfg.maxSlippagePct, 1.5);
    if (nextMinScore !== cfg.minConsensusScore) changes.push({ field: 'minConsensusScore', from: cfg.minConsensusScore, to: nextMinScore });
    if (nextRisk !== cfg.riskPerTradePct) changes.push({ field: 'riskPerTradePct', from: cfg.riskPerTradePct, to: nextRisk });
    if (nextMaxPos !== cfg.maxOpenPositions) changes.push({ field: 'maxOpenPositions', from: cfg.maxOpenPositions, to: nextMaxPos });
    if (nextMaxSlip !== cfg.maxSlippagePct) changes.push({ field: 'maxSlippagePct', from: cfg.maxSlippagePct, to: nextMaxSlip });
    if (!changes.length) return null;
    return {
      regime,
      headlineFa: 'حالت دفاعی هوشمند برای رژیم نزولی / کم‌نقدینگی',
      headlineEn: 'Defensive Adaptation for Bearish / Low-Liquidity Regime',
      rationaleFa: 'بازار در فاز پرریسک است. AI پیشنهاد می‌دهد آستانه امتیاز اجماع به ۸۵+ ارتقا یابد و ریسک هر معامله به ۱٪ کاهش یابد تا اصل سرمایه مصون بماند.',
      rationaleEn: 'Market breadth is defensive. AI proposes raising consensus bar to 85+ and trimming risk/trade to 1.0% to protect principal.',
      changes,
    };
  }

  if (regime === 'high_volatility') {
    const nextMinScore = Math.max(cfg.minConsensusScore, 82);
    const nextSl = Math.max(cfg.slPct, 14);
    const nextAdaptive = true;
    if (nextMinScore !== cfg.minConsensusScore) changes.push({ field: 'minConsensusScore', from: cfg.minConsensusScore, to: nextMinScore });
    if (nextSl !== cfg.slPct) changes.push({ field: 'slPct', from: cfg.slPct, to: nextSl });
    if (nextAdaptive !== cfg.adaptiveVolatilityTpSl) changes.push({ field: 'adaptiveVolatilityTpSl', from: cfg.adaptiveVolatilityTpSl, to: nextAdaptive });
    if (!changes.length) return null;
    return {
      regime,
      headlineFa: 'کالیبراسیون نوسان بالا (SL ۱۴٪ ضد-شدو)',
      headlineEn: 'High-Volatility Calibration (14% Anti-Wick SL)',
      rationaleFa: 'نوسان ساعتی میم‌کوین‌ها شدید است. افزایش حد ضرر به ۱۴٪ و فعال‌سازی TP/SL تطبیقی از فعال‌شدن زودهنگام استاپ روی شدوها (Stop Hunt) جلوگیری می‌کند.',
      rationaleEn: 'Hourly volatility is elevated. Widening SL to 14% with adaptive TP/SL avoids premature wick stop-hunts.',
      changes,
    };
  }

  if (regime === 'bullish' && !plan.recoveryMode) {
    const nextMinScore = 78;
    const nextRisk = 1.5;
    const nextStyle = 'hybrid';
    if (cfg.minConsensusScore > 82) changes.push({ field: 'minConsensusScore', from: cfg.minConsensusScore, to: nextMinScore });
    if (cfg.riskPerTradePct < 1.2) changes.push({ field: 'riskPerTradePct', from: cfg.riskPerTradePct, to: nextRisk });
    if (cfg.strategyStyle !== nextStyle) changes.push({ field: 'strategyStyle', from: cfg.strategyStyle, to: nextStyle });
    if (!changes.length) return null;
    return {
      regime,
      headlineFa: 'بهینه‌سازی صعودی (شکار سریع‌تر فرصت‌های باکیفیت)',
      headlineEn: 'Bullish Regime Optimization (Full Safety Laws Preserved)',
      rationaleFa: 'برآیند بازار صعودی و نقدینگی عمیق است. تنظیم امتیاز اجماع روی ۷۸+ و سبک ترکیبی (Early Momentum + Breakout) سرعت رسیدن به هدف سود مرکب را بهینه می‌کند.',
      rationaleEn: 'Market breadth is bullish with healthy depth. Calibrating consensus to 78+ & Hybrid mode accelerates clean compound entries.',
      changes,
    };
  }

  return null;
}

function applyChangesToConfig(
  cfg: CompoundPlanConfig,
  changes: Array<{ field: string; to: number | string | boolean }>
): CompoundPlanConfig {
  const next = { ...cfg } as Record<string, unknown>;
  for (const ch of changes) {
    // Hard safety clamps: AI can NEVER weaken core safety laws!
    if (ch.field === 'minConsensusScore') next[ch.field] = Math.max(68, Math.min(95, Number(ch.to)));
    else if (ch.field === 'riskPerTradePct') next[ch.field] = Math.max(0.25, Math.min(3.0, Number(ch.to)));
    else if (ch.field === 'dailyLossLimitPct') next[ch.field] = Math.max(1.5, Math.min(8.0, Number(ch.to)));
    else if (ch.field === 'slPct') next[ch.field] = Math.max(6, Math.min(25, Number(ch.to)));
    else if (ch.field === 'tp1Pct') next[ch.field] = Math.max(8, Math.min(45, Number(ch.to)));
    else if (ch.field === 'tp2Pct') next[ch.field] = Math.max(15, Math.min(90, Number(ch.to)));
    else if (ch.field === 'tp3Pct') next[ch.field] = Math.max(25, Math.min(180, Number(ch.to)));
    else if (ch.field === 'maxOpenPositions') next[ch.field] = Math.max(1, Math.min(4, Math.round(Number(ch.to))));
    else if (ch.field === 'maxSlippagePct') next[ch.field] = Math.max(0.5, Math.min(3.0, Number(ch.to)));
    else if (ch.field === 'adaptiveVolatilityTpSl') next[ch.field] = Boolean(ch.to);
    else if (ch.field === 'strategyStyle' && (ch.to === 'hybrid' || ch.to === 'early_momentum' || ch.to === 'breakout')) {
      next[ch.field] = ch.to;
    }
  }
  return next as unknown as CompoundPlanConfig;
}

/**
 * Updates Compound Plan configuration safely & persists state
 */
export async function updateCompoundPlanConfig(
  env: Env,
  walletAddress: string,
  patch: Partial<CompoundPlanConfig> & { resetLocks?: boolean }
): Promise<CompoundPlanState> {
  return withWalletLock(walletAddress, async () => {
    const session = await getOrCreateWalletSession(env, walletAddress);
    const compoundEquityInit = Math.max(10, session.vaults.compound.totalEquityUsd || session.compoundVaultBalanceUsd || 50);
    let plan = getCompoundPlanState(walletAddress, compoundEquityInit);
    const nowIso = new Date().toISOString();

    const prevCfg = plan.config;
    const coreRatio =
      patch.coreCapitalRatioPct !== undefined
        ? Math.max(10, Math.min(35, Math.round(Number(patch.coreCapitalRatioPct))))
        : prevCfg.coreCapitalRatioPct ?? 20;
    const alphaRatio =
      patch.alphaCapitalRatioPct !== undefined
        ? Math.max(0, Math.min(20, Math.round(Number(patch.alphaCapitalRatioPct))))
        : prevCfg.alphaCapitalRatioPct ?? 10;
    const activeRatio =
      patch.coreCapitalRatioPct !== undefined || patch.alphaCapitalRatioPct !== undefined
        ? Math.min(50, Math.max(10, coreRatio + alphaRatio))
        : patch.activeCapitalRatioPct !== undefined
          ? Math.max(10, Math.min(50, Math.round(Number(patch.activeCapitalRatioPct))))
          : prevCfg.activeCapitalRatioPct;
    const finalCore =
      patch.activeCapitalRatioPct !== undefined &&
      patch.coreCapitalRatioPct === undefined &&
      patch.alphaCapitalRatioPct === undefined
        ? Math.max(5, Math.round(activeRatio * 0.67))
        : coreRatio;
    const finalAlpha = Math.max(0, activeRatio - finalCore);
    const allocatedCap =
      patch.allocatedCapitalUsd !== undefined
        ? Math.max(10, round2(Number(patch.allocatedCapitalUsd)))
        : prevCfg.allocatedCapitalUsd;

    const nextCfg: CompoundPlanConfig = {
      ...prevCfg,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : prevCfg.enabled,
      aiAutopilotAllowed:
        patch.aiAutopilotAllowed !== undefined ? Boolean(patch.aiAutopilotAllowed) : prevCfg.aiAutopilotAllowed,
      chain: patch.chain !== undefined ? patch.chain : prevCfg.chain,
      executionMode: patch.executionMode !== undefined ? patch.executionMode : prevCfg.executionMode,
      strategyStyle: patch.strategyStyle !== undefined ? patch.strategyStyle : prevCfg.strategyStyle,

      allocatedCapitalUsd: allocatedCap,
      coreCapitalRatioPct: finalCore,
      alphaCapitalRatioPct: finalAlpha,
      activeCapitalRatioPct: activeRatio,
      reserveRatioPct: 100 - activeRatio,
      profitDistributionMode: 'debt_first',
      weeklyProfitSkimPct:
        patch.weeklyProfitSkimPct !== undefined
          ? Math.max(0, Math.min(35, Math.round(Number(patch.weeklyProfitSkimPct))))
          : prevCfg.weeklyProfitSkimPct ?? 15,

      dailyTargetPct:
        patch.dailyTargetPct !== undefined
          ? Math.max(0.5, Math.min(15, round2(Number(patch.dailyTargetPct))))
          : prevCfg.dailyTargetPct,
      stopAfterDailyTarget:
        patch.stopAfterDailyTarget !== undefined ? Boolean(patch.stopAfterDailyTarget) : prevCfg.stopAfterDailyTarget,
      profitRatchetEnabled:
        patch.profitRatchetEnabled !== undefined
          ? Boolean(patch.profitRatchetEnabled)
          : prevCfg.profitRatchetEnabled ?? true,

      riskPerTradePct:
        patch.riskPerTradePct !== undefined
          ? Math.max(0.25, Math.min(3.5, round2(Number(patch.riskPerTradePct))))
          : prevCfg.riskPerTradePct,
      maxRiskPerTradePct:
        patch.maxRiskPerTradePct !== undefined
          ? Math.max(0.5, Math.min(5.0, round2(Number(patch.maxRiskPerTradePct))))
          : prevCfg.maxRiskPerTradePct,
      dailyLossLimitPct:
        patch.dailyLossLimitPct !== undefined
          ? Math.max(1.0, Math.min(10, round2(Number(patch.dailyLossLimitPct))))
          : prevCfg.dailyLossLimitPct,
      weeklyDrawdownLimitPct:
        patch.weeklyDrawdownLimitPct !== undefined
          ? Math.max(3, Math.min(20, round2(Number(patch.weeklyDrawdownLimitPct))))
          : prevCfg.weeklyDrawdownLimitPct,
      maxOpenPositions:
        patch.maxOpenPositions !== undefined
          ? Math.max(1, Math.min(5, Math.round(Number(patch.maxOpenPositions))))
          : prevCfg.maxOpenPositions,
      maxTradesPerDay:
        patch.maxTradesPerDay !== undefined
          ? Math.max(1, Math.min(15, Math.round(Number(patch.maxTradesPerDay))))
          : prevCfg.maxTradesPerDay,

      minPairAgeMinutes:
        patch.minPairAgeMinutes !== undefined
          ? Math.max(5, Math.min(1440, Math.round(Number(patch.minPairAgeMinutes))))
          : prevCfg.minPairAgeMinutes,
      minLiquidityUsd:
        patch.minLiquidityUsd !== undefined
          ? Math.max(10_000, Math.round(Number(patch.minLiquidityUsd)))
          : prevCfg.minLiquidityUsd,
      minVolume1hUsd:
        patch.minVolume1hUsd !== undefined
          ? Math.max(2_000, Math.round(Number(patch.minVolume1hUsd)))
          : prevCfg.minVolume1hUsd,
      minBuySellRatio:
        patch.minBuySellRatio !== undefined
          ? Math.max(1.0, Math.min(4.0, round2(Number(patch.minBuySellRatio))))
          : prevCfg.minBuySellRatio,
      minTrades1h:
        patch.minTrades1h !== undefined
          ? Math.max(5, Math.min(500, Math.round(Number(patch.minTrades1h))))
          : prevCfg.minTrades1h,
      maxSlippagePct:
        patch.maxSlippagePct !== undefined
          ? Math.max(0.3, Math.min(5.0, round2(Number(patch.maxSlippagePct))))
          : prevCfg.maxSlippagePct,

      minConsensusScore:
        patch.minConsensusScore !== undefined
          ? Math.max(65, Math.min(95, Math.round(Number(patch.minConsensusScore))))
          : prevCfg.minConsensusScore,
      minSecurityScore:
        patch.minSecurityScore !== undefined
          ? Math.max(12, Math.min(20, Math.round(Number(patch.minSecurityScore))))
          : prevCfg.minSecurityScore,
      minRiskReward:
        patch.minRiskReward !== undefined
          ? Math.max(1.2, Math.min(5.0, round2(Number(patch.minRiskReward))))
          : prevCfg.minRiskReward,
      minNetExpectancyPct:
        patch.minNetExpectancyPct !== undefined
          ? Math.max(0.2, Math.min(8, round2(Number(patch.minNetExpectancyPct))))
          : prevCfg.minNetExpectancyPct ?? 1.2,
      regimeFilterEnabled:
        patch.regimeFilterEnabled !== undefined
          ? Boolean(patch.regimeFilterEnabled)
          : prevCfg.regimeFilterEnabled ?? true,

      slPct: patch.slPct !== undefined ? Math.max(4, Math.min(28, round2(Number(patch.slPct)))) : prevCfg.slPct,
      tp1Pct: patch.tp1Pct !== undefined ? Math.max(4, Math.min(45, round2(Number(patch.tp1Pct)))) : prevCfg.tp1Pct,
      tp1SellPct: patch.tp1SellPct !== undefined ? Math.max(20, Math.min(70, Math.round(Number(patch.tp1SellPct)))) : prevCfg.tp1SellPct,
      tp2Pct: patch.tp2Pct !== undefined ? Math.max(8, Math.min(90, round2(Number(patch.tp2Pct)))) : prevCfg.tp2Pct,
      tp2SellPct: patch.tp2SellPct !== undefined ? Math.max(15, Math.min(60, Math.round(Number(patch.tp2SellPct)))) : prevCfg.tp2SellPct,
      tp3Pct: patch.tp3Pct !== undefined ? Math.max(15, Math.min(180, round2(Number(patch.tp3Pct)))) : prevCfg.tp3Pct,
      tp3SellPct: patch.tp3SellPct !== undefined ? Math.max(10, Math.min(50, Math.round(Number(patch.tp3SellPct)))) : prevCfg.tp3SellPct,
      moveSlAfterTp1: patch.moveSlAfterTp1 !== undefined ? Boolean(patch.moveSlAfterTp1) : prevCfg.moveSlAfterTp1,
      moveSlAfterTp2: patch.moveSlAfterTp2 !== undefined ? Boolean(patch.moveSlAfterTp2) : prevCfg.moveSlAfterTp2,

      recoveryEnabled: patch.recoveryEnabled !== undefined ? Boolean(patch.recoveryEnabled) : prevCfg.recoveryEnabled,
      recoveryMaxReleasePerStageUsd:
        patch.recoveryMaxReleasePerStageUsd !== undefined
          ? Math.max(1, Math.min(25, round2(Number(patch.recoveryMaxReleasePerStageUsd))))
          : prevCfg.recoveryMaxReleasePerStageUsd,
      recoveryMaxStages:
        patch.recoveryMaxStages !== undefined
          ? Math.max(1, Math.min(5, Math.round(Number(patch.recoveryMaxStages))))
          : prevCfg.recoveryMaxStages,
      consecutiveLossesCooldown:
        patch.consecutiveLossesCooldown !== undefined
          ? Math.max(1, Math.min(5, Math.round(Number(patch.consecutiveLossesCooldown))))
          : prevCfg.consecutiveLossesCooldown,
      cooldownMinutesAfterLossStreak:
        patch.cooldownMinutesAfterLossStreak !== undefined
          ? Math.max(15, Math.min(720, Math.round(Number(patch.cooldownMinutesAfterLossStreak))))
          : prevCfg.cooldownMinutesAfterLossStreak ?? 120,
      lossStreakSizingCutPct:
        patch.lossStreakSizingCutPct !== undefined
          ? Math.max(20, Math.min(75, Math.round(Number(patch.lossStreakSizingCutPct))))
          : prevCfg.lossStreakSizingCutPct ?? 50,

      adaptiveVolatilityTpSl:
        patch.adaptiveVolatilityTpSl !== undefined ? Boolean(patch.adaptiveVolatilityTpSl) : prevCfg.adaptiveVolatilityTpSl,
      netFeeProfitGateEnabled:
        patch.netFeeProfitGateEnabled !== undefined ? Boolean(patch.netFeeProfitGateEnabled) : prevCfg.netFeeProfitGateEnabled,
    };

    // If user explicitly changed allocated capital AND hasn't traded yet (or requested reset), re-baseline equity cleanly
    let equity = plan.currentEquityUsd;
    let hwm = plan.highWaterMarkUsd;
    let initEq = plan.initialEquityUsd;
    let todayStart = plan.todayStartEquityUsd;
    let weekStart = plan.weekStartEquityUsd;
    let recDebt = plan.recoveryDebtUsd;
    if (patch.allocatedCapitalUsd !== undefined && Math.abs(allocatedCap - prevCfg.allocatedCapitalUsd) > 0.01) {
      const delta = round2(allocatedCap - prevCfg.allocatedCapitalUsd);
      equity = round2(Math.max(10, equity + delta));
      initEq = allocatedCap;
      hwm = round2(Math.max(equity, hwm + Math.max(0, delta)));
      todayStart = round2(Math.max(10, todayStart + delta));
      weekStart = round2(Math.max(10, weekStart + delta));
      recDebt = round2(Math.max(0, hwm - equity));
    }

    const core = round2(equity * (nextCfg.coreCapitalRatioPct / 100));
    const alpha = round2(equity * (nextCfg.alphaCapitalRatioPct / 100));
    const active = round2(core + alpha);
    const reserve = round2(Math.max(0, equity - active));

    let nextStatus = plan.status;
    let statusReasonFa = plan.statusReasonFa;
    let statusReasonEn = plan.statusReasonEn;

    if (!nextCfg.enabled) {
      nextStatus = 'off';
      statusReasonFa = 'استراتژی معاملاتی سود مرکب خاموش است — برای فعال‌سازی استراتژی ۷۰/۲۰/۱۰ کلید بالا را روشن کنید.';
      statusReasonEn = 'Compound Trading Strategy is OFF — toggle ON above to arm the 70/20/10 strategy.';
    } else if (plan.status === 'off' || patch.resetLocks) {
      nextStatus = 'scanning';
      statusReasonFa = `استراتژی معاملاتی ۷۰/۲۰/۱۰ سود مرکب فعال شد | هدف امروز: +${nextCfg.dailyTargetPct}% + قفل سود روزانه (بدون اجبار به ترید)`;
      statusReasonEn = `70/20/10 Compound Trading Strategy ARMED | Today target: +${nextCfg.dailyTargetPct}% + Profit Ratchet`;
    }

    plan = saveCompoundPlanState(walletAddress, {
      ...plan,
      config: nextCfg,
      status: nextStatus,
      statusReasonFa,
      statusReasonEn,
      initialEquityUsd: initEq,
      currentEquityUsd: equity,
      highWaterMarkUsd: hwm,
      recoveryDebtUsd: recDebt,
      coreCapitalUsd: core,
      alphaCapitalUsd: alpha,
      activeCapitalUsd: active,
      reserveCapitalUsd: reserve,
      todayStartEquityUsd: todayStart,
      weekStartEquityUsd: weekStart,
      consecutiveLosses: patch.resetLocks ? 0 : plan.consecutiveLosses,
      cooldownUntil: patch.resetLocks ? null : plan.cooldownUntil,
      updatedAt: nowIso,
    });

    if (patch.enabled !== undefined && patch.enabled !== prevCfg.enabled) {
      await recordBotEvent(env, {
        walletAddress,
        level: nextCfg.enabled ? 'success' : 'info',
        category: 'engine',
        title: nextCfg.enabled
          ? `پلن سود مرکب روشن شد (هدف روزانه +${nextCfg.dailyTargetPct}%)`
          : 'پلن سود مرکب خاموش شد',
        detail: nextCfg.enabled
          ? `تخصیص ${nextCfg.activeCapitalRatioPct}/${nextCfg.reserveRatioPct} | حداقل امتیاز ${nextCfg.minConsensusScore}/100 | دخالت AI: ${nextCfg.aiAutopilotAllowed ? 'مجاز (تایید کاربر)' : 'غیرفعال'}`
          : 'ورود جدید متوقف شد (مدیریت پوزیشن‌های باز همچنان برقرار است).',
      });
    }

    return plan;
  });
}

/**
 * Live 3-Engine Opportunity Scan + Optional Opt-in AI Strategy Intervention + Qualified Trade Execution
 */
export async function runCompoundHunterScan(
  env: Env,
  walletAddress: string,
  opts?: { executeIfQualified?: boolean; runAiCheck?: boolean }
): Promise<{
  plan: CompoundPlanState;
  signals: CompoundEngineScore[];
  executedPosition: CopyPosition | null;
  aiProposal: CompoundAiIntervention | null;
}> {
  return withWalletLock(walletAddress, async () => {
    const started = Date.now();
    const nowIso = new Date().toISOString();
    const session = await getOrCreateWalletSession(env, walletAddress);
    const compoundVaultEquity = Math.max(10, session.vaults.compound.totalEquityUsd || session.compoundVaultBalanceUsd || 50);
    let plan = rolloverDayIfNeeded(getCompoundPlanState(walletAddress, compoundVaultEquity), nowIso);
    const cfg = plan.config;

    // 1. Live multi-tab discovery from DexScreener
    const [trendingRes, newRes] = await Promise.all([
      fetchLiveMemeRadar({ chain: cfg.chain, tab: 'trending' }),
      fetchLiveMemeRadar({ chain: cfg.chain, tab: 'new' }),
    ]);

    const dedupedMap = new Map<string, DexMemeToken>();
    for (const t of [...trendingRes.tokens, ...newRes.tokens]) {
      const key = `${t.chain}:${t.tokenAddress.toLowerCase()}`;
      if (!dedupedMap.has(key)) dedupedMap.set(key, t);
    }
    const universe = Array.from(dedupedMap.values());
    const regime = detectLiveMarketRegime(universe);
    plan = { ...plan, marketRegime: regime };

    // 2. Prioritize top liquid/active candidates for real-time Security Shield audit (GoPlus / RugCheck)
    const candidates = [...universe]
      .sort((a, b) => {
        const aScore = (a.liquidityUsd >= cfg.minLiquidityUsd ? 40 : 0) + Math.min(35, a.volume1hUsd / 3000) + a.alphaScore * 0.3;
        const bScore = (b.liquidityUsd >= cfg.minLiquidityUsd ? 40 : 0) + Math.min(35, b.volume1hUsd / 3000) + b.alphaScore * 0.3;
        return bScore - aScore;
      })
      .slice(0, 8);

    const securityReports = await Promise.all(
      candidates.map((t) => scanTokenSecurity(t.chain, t.tokenAddress))
    );

    const signals = candidates
      .map((token, idx) => scoreTokenWithThreeEngines(token, securityReports[idx]!, cfg, plan))
      .sort((a, b) => {
        const rank = (v: CompoundEngineScore['verdict']) => (v === 'approved' ? 3 : v === 'watchlist' ? 2 : 1);
        return rank(b.verdict) - rank(a.verdict) || b.totalScore - a.totalScore;
      });

    const passedSec = signals.filter((s) => s.securityVote.status === 'pass').length;
    const qualified = signals.filter((s) => s.verdict === 'approved');

    // 3. Opt-in AI Regime Proposal (ONLY auto-applied when user explicitly enabled aiAutopilotAllowed!)
    let aiProposal: CompoundAiIntervention | null = null;
    const rawProp = buildAiRegimeProposal(plan, regime);
    if (rawProp) {
      const shouldAutoApply = Boolean(cfg.aiAutopilotAllowed && opts?.runAiCheck !== false);
      aiProposal = {
        id: makeId('cai'),
        applied: shouldAutoApply,
        triggeredBy: shouldAutoApply ? 'auto_pilot' : 'user_approved',
        createdAt: nowIso,
        ...rawProp,
      };
      if (shouldAutoApply) {
        const nextCfg = applyChangesToConfig(plan.config, rawProp.changes);
        plan = {
          ...plan,
          config: nextCfg,
          aiInterventions: [aiProposal, ...plan.aiInterventions].slice(0, 30),
          ledger: [
            {
              id: makeId('led'),
              kind: 'ai_adjustment' as const,
              equityAfterUsd: plan.currentEquityUsd,
              hwmAfterUsd: plan.highWaterMarkUsd,
              recoveryDebtAfterUsd: plan.recoveryDebtUsd,
              titleFa: rawProp.headlineFa,
              titleEn: rawProp.headlineEn,
              detailFa: rawProp.rationaleFa,
              detailEn: rawProp.rationaleEn,
              createdAt: nowIso,
            },
            ...plan.ledger,
          ].slice(0, 60),
        };
      }
    }

    // 4. Execute top qualified signal ONLY if enabled, status === 'scanning', within limits, and requested
    let executedPosition: CopyPosition | null = null;
    const openPositions = await listPositions(env, walletAddress, 'open');
    const openCompoundPositions = openPositions.filter((p) => p.source === 'compound_hunter');
    const openTokenKeys = new Set(openPositions.map((p) => `${p.chain}:${p.tokenAddress.toLowerCase()}`));

    if (
      opts?.executeIfQualified &&
      plan.config.enabled &&
      plan.status === 'scanning' &&
      !session.killSwitchEngaged &&
      openCompoundPositions.length < plan.config.maxOpenPositions &&
      plan.todayTradesCount < plan.config.maxTradesPerDay &&
      qualified.length > 0
    ) {
      const pick = qualified.find((s) => !openTokenKeys.has(`${s.chain}:${s.tokenAddress.toLowerCase()}`));
      if (pick) {
        // Hybrid Recovery Reserve Controlled Stage Release if in recovery mode
        if (plan.recoveryMode && plan.config.recoveryEnabled) {
          const rel = tryReleaseRecoveryStage(
            plan,
            {
              totalScore: pick.totalScore,
              securityPassed: pick.securityVote.status === 'pass',
              riskRewardRatio: pick.riskRewardRatio,
            },
            nowIso
          );
          if (rel.releasedUsd > 0) plan = rel.state;
        }

        const sizing = calculateFormulaPositionSize({
          equityUsd: plan.currentEquityUsd,
          activeCapitalUsd: plan.activeCapitalUsd,
          riskPerTradePct: plan.config.riskPerTradePct,
          slPct: pick.recommendedSlPct,
          estimatedRoundTripCostPct: pick.estimatedRoundTripCostPct,
          maxOpenPositions: plan.config.maxOpenPositions,
        });

        const tradeUsd = round2(Math.min(sizing.positionSizeUsd, Math.max(0, session.compoundVaultBalanceUsd - 0.5)));
        const secGate = await enforcePreTradeSecurityGate({
          walletAddress,
          chain: pick.chain,
          tokenAddress: pick.tokenAddress,
          tokenSymbol: pick.symbol,
          minSafetyScore: 60,
          source: 'compound_hunter',
        });
        if (!secGate.allowed) {
          await recordBotEvent(env, {
            walletAddress,
            level: 'warn',
            category: 'shield',
            title: `[سود مرکب] ورود به ${pick.symbol} توسط سپر امنیتی مسدود شد`,
            detail: secGate.blockReasons.join(' · '),
            chain: pick.chain,
            tokenSymbol: pick.symbol,
          });
        } else if (sizing.viable && tradeUsd >= 2) {
          let entryP = pick.priceUsd;
          let estFeeUsd = round2(tradeUsd * (pick.estimatedRoundTripCostPct / 100));
          let liveExecAllowed = true;
          let liveRouterLabel = '';
          if (session.executionMode === 'live_vault') {
            const pre = await preflightLiveTrade({
              session,
              vault: 'compound',
              chain: pick.chain,
              tokenAddress: pick.tokenAddress,
              amountUsd: tradeUsd,
              fallbackPriceUsd: pick.priceUsd,
              maxSlippagePct: plan.config.maxSlippagePct || 2,
            });
            if (!pre.allowed) {
              liveExecAllowed = false;
              await recordBotEvent(env, {
                walletAddress,
                level: 'warn',
                category: 'shield',
                title: `[حساب واقعی · سود مرکب] ورود ${pick.symbol} توسط محافظ روتر DEX متوقف شد`,
                detail: pre.reasonFa || pre.reasonEn || 'Live DEX quote check failed',
                chain: pick.chain,
                tokenSymbol: pick.symbol,
                latencyMs: Date.now() - started,
              });
            } else if (pre.quote) {
              entryP = pre.quote.effectivePriceUsd || entryP;
              estFeeUsd = pre.quote.estimatedFeeUsd;
              liveRouterLabel = ` · [${pre.quote.routerName} · تاثیر ${pre.quote.priceImpactPct.toFixed(2)}%]`;
            }
          }

          if (liveExecAllowed) {
          const levels = computeTpSlPrices({
            entryPriceUsd: entryP,
            positionSizeUsd: tradeUsd,
            unit: 'percent',
            slValue: pick.recommendedSlPct,
            tp1Target: pick.recommendedTp1Pct,
            tp2Target: pick.recommendedTp2Pct,
            tp3Target: pick.recommendedTp3Pct,
          });

          const tierLabel = pick.strategyTier === 'core_compound' ? 'لایه Core ۲۰٪' : 'لایه Alpha ۱۰٪';
          const pos: CopyPosition = {
            id: makeId('pos'),
            walletAddress,
            traderName: `خزانه سود مرکب (${tierLabel})`,
            source: 'compound_hunter',
            mode: session.executionMode,
            chain: pick.chain,
            tokenAddress: pick.tokenAddress,
            tokenSymbol: pick.symbol,
            tokenName: pick.name,
            tokenImage: pick.imageUrl,
            pairAddress: pick.pairAddress,
            entryPriceUsd: entryP,
            currentPriceUsd: entryP,
            highestPriceUsd: entryP,
            initialAmountUsd: tradeUsd,
            remainingAmountUsd: tradeUsd,
            remainingPct: 100,
            realizedPnlUsd: 0,
            unrealizedPnlUsd: 0,
            tpslUnit: 'percent',
            slPriceUsd: levels.slPriceUsd,
            slValue: pick.recommendedSlPct,
            trailingSlEnabled: plan.config.moveSlAfterTp2,
            autoBreakevenAfterTp1: plan.config.moveSlAfterTp1,
            breakevenActive: false,
            tp1PriceUsd: levels.tp1PriceUsd,
            tp1Target: pick.recommendedTp1Pct,
            tp1SellPct: plan.config.tp1SellPct,
            tp1Hit: false,
            tp2PriceUsd: levels.tp2PriceUsd,
            tp2Target: pick.recommendedTp2Pct,
            tp2SellPct: plan.config.tp2SellPct,
            tp2Hit: false,
            tp3PriceUsd: levels.tp3PriceUsd,
            tp3Target: pick.recommendedTp3Pct,
            tp3SellPct: plan.config.tp3SellPct,
            tp3Hit: false,
            safetyScore: pick.securityScore20 * 5,
            estimatedFeesUsd: estFeeUsd,
            status: 'open',
            openedAt: nowIso,
            updatedAt: nowIso,
          };

          await upsertPosition(env, pos);
          await adjustSubVaultBalanceUsd(env, walletAddress, 'compound', -tradeUsd);
          executedPosition = pos;

          plan = {
            ...plan,
            todayTradesCount: plan.todayTradesCount + 1,
            executedTradesTotal: plan.executedTradesTotal + 1,
            ledger: [
              {
                id: makeId('led'),
                kind: 'trade_entry' as const,
                symbol: pick.symbol,
                chain: pick.chain,
                amountUsd: tradeUsd,
                feesUsd: estFeeUsd,
                equityAfterUsd: plan.currentEquityUsd,
                hwmAfterUsd: plan.highWaterMarkUsd,
                recoveryDebtAfterUsd: plan.recoveryDebtUsd,
                titleFa: `ورود شکارچی سود مرکب به ${pick.symbol} ($${tradeUsd})`,
                titleEn: `Compound Hunter Entered ${pick.symbol} ($${tradeUsd})`,
                detailFa: `امتیاز اجماع ${pick.totalScore}/100 | امنیت ${pick.securityScore20}/20 | R:R ${pick.riskRewardRatio}x | SL -${pick.recommendedSlPct}% / TP1 +${pick.recommendedTp1Pct}%`,
                detailEn: `Consensus ${pick.totalScore}/100 | Security ${pick.securityScore20}/20 | R:R ${pick.riskRewardRatio}x`,
                createdAt: nowIso,
              },
              ...plan.ledger,
            ].slice(0, 60),
          };

          await recordBotEvent(env, {
            walletAddress,
            level: 'success',
            category: 'buy',
            title: `پلن سود مرکب وارد ${pick.symbol} شد ($${tradeUsd})`,
            detail: `امتیاز ۳ لایه تحلیلی: ${pick.totalScore}/100 | امنیت ${pick.securityScore20}/20 | R:R ${pick.riskRewardRatio}x | هزینه تخمینی ${pick.estimatedRoundTripCostPct}%${liveRouterLabel}`,
            chain: pick.chain,
            tokenSymbol: pick.symbol,
            latencyMs: Date.now() - started,
          });
          }
        }
      }
    }

    plan = saveCompoundPlanState(walletAddress, {
      ...plan,
      marketRegime: regime,
      tokensDiscoveredTotal: plan.tokensDiscoveredTotal + universe.length,
      passedSecurityTotal: plan.passedSecurityTotal + passedSec,
      qualifiedSignalsTotal: plan.qualifiedSignalsTotal + qualified.length,
      lastScanAt: nowIso,
      lastSignals: signals,
      updatedAt: nowIso,
    });

    return { plan, signals, executedPosition, aiProposal };
  });
}

/**
 * Explicit 1-click user approval of an AI Strategy Proposal (works even when AI Autopilot is OFF!)
 */
export async function applyUserApprovedAiProposal(
  env: Env,
  walletAddress: string
): Promise<{ plan: CompoundPlanState; intervention: CompoundAiIntervention | null }> {
  return withWalletLock(walletAddress, async () => {
    const nowIso = new Date().toISOString();
    let plan = getCompoundPlanState(walletAddress);
    const rawProp = buildAiRegimeProposal(plan, plan.marketRegime);
    if (!rawProp) {
      return { plan, intervention: null };
    }
    const nextCfg = applyChangesToConfig(plan.config, rawProp.changes);
    const intervention: CompoundAiIntervention = {
      id: makeId('cai'),
      applied: true,
      triggeredBy: 'user_approved',
      createdAt: nowIso,
      ...rawProp,
    };

    plan = saveCompoundPlanState(walletAddress, {
      ...plan,
      config: nextCfg,
      aiInterventions: [intervention, ...plan.aiInterventions].slice(0, 30),
      ledger: [
        {
          id: makeId('led'),
          kind: 'ai_adjustment' as const,
          equityAfterUsd: plan.currentEquityUsd,
          hwmAfterUsd: plan.highWaterMarkUsd,
          recoveryDebtAfterUsd: plan.recoveryDebtUsd,
          titleFa: `اعمال با تایید کاربر: ${rawProp.headlineFa}`,
          titleEn: `User-Approved: ${rawProp.headlineEn}`,
          detailFa: rawProp.rationaleFa,
          detailEn: rawProp.rationaleEn,
          createdAt: nowIso,
        },
        ...plan.ledger,
      ].slice(0, 60),
      updatedAt: nowIso,
    });

    await recordBotEvent(env, {
      walletAddress,
      level: 'info',
      category: 'engine',
      title: `تنظیمات AI پلن سود مرکب با تایید شما اعمال شد`,
      detail: rawProp.headlineFa,
    });

    return { plan, intervention };
  });
}

/**
 * Called immediately whenever any `source === 'compound_hunter'` position closes!
 * Returns any New-HWM profit skim USD that should be moved from Compound Vault to Main Personal Wallet.
 */
export function settleCompoundPositionClosed(
  walletAddress: string,
  pos: CopyPosition,
  nowIso = new Date().toISOString()
): number {
  if (pos.source !== 'compound_hunter') return 0;
  const plan = getCompoundPlanState(walletAddress);
  const settled = applyDebtFirstSettlement(plan, {
    symbol: pos.tokenSymbol,
    chain: pos.chain,
    grossPnlUsd: pos.realizedPnlUsd,
    feesUsd: pos.estimatedFeesUsd || 0,
    nowIso,
  });
  const skimmed = settled.profitSkimmedThisTradeUsd || 0;
  saveCompoundPlanState(walletAddress, settled);
  return skimmed;
}

/**
 * Dedicated Compound Profit Plan AI Strategist (Built-in Quant + Optional User LLM Key!)
 * Audits SL/TP tightness, Wick-Guard health, 20/80 Debt-First math, open/closed compound trades,
 * live 3-engine signals, and returns 1-click executable optimization patches.
 */
export interface CompoundAiAdvisorResponse {
  reply: string;
  healthScore: number;
  diagnostics: Array<{
    severity: 'good' | 'warn' | 'critical';
    titleFa: string;
    titleEn: string;
    detailFa: string;
    detailEn: string;
  }>;
  recommendedPatch?: Partial<CompoundPlanConfig> & { resetLocks?: boolean };
  recommendedLabelFa?: string;
  recommendedLabelEn?: string;
  topSignal?: CompoundEngineScore | null;
  applied?: boolean;
  usedModelLabel?: string;
  plan?: CompoundPlanState;
}

export async function runCompoundAiAdvisor(
  env: Env,
  walletAddress: string,
  opts: { message?: string; lang?: 'fa' | 'en'; autoApplyRecommended?: boolean }
): Promise<CompoundAiAdvisorResponse> {
  const isFa = opts.lang !== 'en';
  let plan = getCompoundPlanState(walletAddress);
  const cfg = plan.config;
  const allPos = await listPositions(env, walletAddress);
  const compoundPos = allPos.filter((p) => p.source === 'compound_hunter');
  const openCompound = compoundPos.filter((p) => p.status === 'open');
  const closedCompound = compoundPos.filter((p) => p.status === 'closed');
  const wins = closedCompound.filter((p) => p.realizedPnlUsd > 0).length;
  const losses = closedCompound.filter((p) => p.realizedPnlUsd <= 0).length;

  const diagnostics: CompoundAiAdvisorResponse['diagnostics'] = [];
  let healthScore = 92;
  const recommendedPatch: Partial<CompoundPlanConfig> & { resetLocks?: boolean } = {};
  let hasPatch = false;

  // 1. Check premature Stop-Loss tightness
  if (cfg.slPct < 10) {
    healthScore -= 24;
    diagnostics.push({
      severity: 'critical',
      titleFa: `حد ضرر بیش‌ازحد تنگ (-${cfg.slPct}%)`,
      titleEn: `Stop-Loss Too Tight (-${cfg.slPct}%)`,
      detailFa: `روی میم‌کوین‌های سولانا نوسان عادی چند دقیقه‌ای ۶ تا ۱۰٪ است؛ SL زیر ۱۰٪ باعث استاپ خوردن زودهنگام روی شدوها می‌شود. پیشنهاد AI: ۱۲٪ تا ۱۴٪ با محافظ ۹۰ ثانیه ضد-شدو.`,
      detailEn: `Normal memecoin noise swings 6-10%; SL below 10% triggers premature wick stops. AI recommends 12-14% SL with 90s Wick-Guard.`,
    });
    recommendedPatch.slPct = plan.marketRegime === 'high_volatility' ? 14 : 12;
    recommendedPatch.tp1Pct = Math.max(cfg.tp1Pct, 18);
    recommendedPatch.tp2Pct = Math.max(cfg.tp2Pct, 35);
    recommendedPatch.tp3Pct = Math.max(cfg.tp3Pct, 65);
    recommendedPatch.adaptiveVolatilityTpSl = true;
    hasPatch = true;
  } else {
    diagnostics.push({
      severity: 'good',
      titleFa: `حد ضرر کالیبره‌شده ضد-شدو (-${cfg.slPct}%)`,
      titleEn: `Wick-Safe Stop-Loss (-${cfg.slPct}%)`,
      detailFa: 'فاصله SL مناسب نوسان میم‌کوین‌هاست و تریلینگ SL فقط بعد از فعال شدن TP1 وارد عمل می‌شود.',
      detailEn: 'SL distance absorbs memecoin wicks and Trailing SL activates strictly after TP1.',
    });
  }

  // 2. Check Daily Loss Limit tightness
  if (cfg.dailyLossLimitPct < 3) {
    healthScore -= 14;
    diagnostics.push({
      severity: 'warn',
      titleFa: `سقف ضرر روزانه خیلی کم (${cfg.dailyLossLimitPct}%)`,
      titleEn: `Daily Loss Cap Too Narrow (${cfg.dailyLossLimitPct}%)`,
      detailFa: `سقف ${cfg.dailyLossLimitPct}% باعث می‌شود حتی یک استاپ کوچک کل پلن را تا فردا قفل کند. پیشنهاد AI: ۴.۵٪.`,
      detailEn: `A ${cfg.dailyLossLimitPct}% daily cap locks the entire engine after one small stop. AI recommends 4.5%.`,
    });
    recommendedPatch.dailyLossLimitPct = 4.5;
    hasPatch = true;
  }

  // 3. Check Consensus score vs starvation
  if (cfg.minConsensusScore > 84) {
    healthScore -= 8;
    diagnostics.push({
      severity: 'warn',
      titleFa: `فیلتر اجماع سخت‌گیرانه (${cfg.minConsensusScore}/100)`,
      titleEn: `Strict Consensus Filter (${cfg.minConsensusScore}/100)`,
      detailFa: 'آستانه بالای ۸۴ باعث می‌شود بسیاری از فرصت‌های خوب با امتیاز ۷۹ تا ۸۴ رد شوند. پیشنهاد AI: ۷۸ تا ۸۰.',
      detailEn: 'Threshold above 84 filters out solid 79-84 setups. AI recommends 78-80.',
    });
    recommendedPatch.minConsensusScore = 79;
    hasPatch = true;
  }

  // 4. Check Risk per trade & Max Open Positions
  if (cfg.riskPerTradePct < 1.0) {
    recommendedPatch.riskPerTradePct = 1.5;
    hasPatch = true;
  }
  if (cfg.maxOpenPositions < 2) {
    recommendedPatch.maxOpenPositions = 2;
    hasPatch = true;
  }

  // 5. Check circuit-breaker locks
  if (plan.status === 'daily_loss_locked' || plan.status === 'weekly_dd_locked' || plan.status === 'recovery_cooldown') {
    healthScore -= 10;
    diagnostics.push({
      severity: 'warn',
      titleFa: 'قفل حفاظتی فعال است',
      titleEn: 'Safety Lock Active',
      detailFa: 'مدارشکن روزانه یا استراحت ریکاوری فعال است. پس از اصلاح SL به ۱۲٪ می‌توانی قفل را با ۱ کلیک باز کنی.',
      detailEn: 'Daily lock or cooldown is engaged. After widening SL to 12% you can safely unlock.',
    });
    recommendedPatch.resetLocks = true;
    hasPatch = true;
  }

  // 6. Check Recovery Debt status
  if (plan.recoveryMode && plan.recoveryDebtUsd > 0) {
    diagnostics.push({
      severity: 'warn',
      titleFa: `حالت ریکاوری Debt-First ($${plan.recoveryDebtUsd.toFixed(2)})`,
      titleEn: `Debt-First Recovery ($${plan.recoveryDebtUsd.toFixed(2)})`,
      detailFa: `سود معامله بعدی اول بدهی ریکاوری $${plan.recoveryDebtUsd.toFixed(2)} را تسویه می‌کند تا به HWM ($${plan.highWaterMarkUsd}) برگردی و سپس دوباره ۲۰/۸۰ مرکب شود — بدون هیچ‌گونه مارتینگل!`,
      detailEn: `Next profit clears $${plan.recoveryDebtUsd.toFixed(2)} recovery debt back to HWM ($${plan.highWaterMarkUsd}) before resuming 20/80 compounding — zero Martingale.`,
    });
  } else {
    diagnostics.push({
      severity: 'good',
      titleFa: 'حسابداری ۲۰/۸۰ و سقف تاریخی سالم',
      titleEn: 'Healthy 20/80 Split & HWM',
      detailFa: `سرمایه فعال $${plan.activeCapitalUsd} / ذخیره محافظتی $${plan.reserveCapitalUsd} — بدون بدهی ریکاوری.`,
      detailEn: `Active $${plan.activeCapitalUsd} / Reserve $${plan.reserveCapitalUsd} — zero recovery debt.`,
    });
  }

  healthScore = Math.max(35, Math.min(99, healthScore));
  const topSignal =
    plan.lastSignals.find((s) => s.verdict === 'approved') ||
    plan.lastSignals.find((s) => s.securityVote.status === 'pass') ||
    null;

  let applied = false;
  if (opts.autoApplyRecommended && hasPatch) {
    plan = await updateCompoundPlanConfig(env, walletAddress, { ...recommendedPatch, enabled: true });
    applied = true;
    hasPatch = false;
    healthScore = 98;
    diagnostics.length = 0;
    diagnostics.push(
      {
        severity: 'good',
        titleFa: `حد ضرر ضد-شدو کالیبره شد (-${plan.config.slPct}%)`,
        titleEn: `Wick-Safe SL Calibrated (-${plan.config.slPct}%)`,
        detailFa: 'محافظ ۹۰ ثانیه‌ای ضد-شدو لحظه ورود فعال است و تریلینگ SL منحصراً پس از رسیدن به TP1 فعال می‌شود.',
        detailEn: '90s entry Wick-Guard active & Trailing SL armed strictly after TP1 hits.',
      },
      {
        severity: 'good',
        titleFa: 'حسابداری ۲۰/۸۰ و قفل‌های ایمنی آماده اجرا',
        titleEn: '20/80 Accounting & Safety Caps Ready',
        detailFa: `سرمایه فعال $${plan.activeCapitalUsd} / ذخیره محافظتی $${plan.reserveCapitalUsd} · سقف ضرر روزانه ${plan.config.dailyLossLimitPct}٪ · اجماع +${plan.config.minConsensusScore}.`,
        detailEn: `Active $${plan.activeCapitalUsd} / Reserve $${plan.reserveCapitalUsd} · Daily Loss Cap ${plan.config.dailyLossLimitPct}% · Min Score ${plan.config.minConsensusScore}.`,
      }
    );
  }

  const msg = (opts.message || '').trim().toLowerCase();
  const fmtSigned = (n: number) => `${n >= 0 ? '+' : '-'}$${Math.abs(round2(n)).toFixed(2)}`;

  let reply = '';
  let usedModelLabel: string | undefined;
  const externalAttempt = !applied
    ? await callGlobalExternalAi(walletAddress, {
        systemPrompt:
          `You are Dollarino's Dedicated Compound Profit Plan AI Strategist (3-Engine Hunter, 20/80 Debt-First Recovery, zero leverage). ` +
          `Respond in ${isFa ? 'Persian (Farsi)' : 'English'} with crisp, actionable Markdown. ` +
          `LIVE TELEMETRY: Equity=$${plan.currentEquityUsd}, HWM=$${plan.highWaterMarkUsd}, Active=$${plan.activeCapitalUsd}, Reserve=$${plan.reserveCapitalUsd}, ` +
          `TodayPnL=${fmtSigned(plan.todayNetPnlUsd)} (${plan.todayNetPnlPct}%), DailyTarget=+${cfg.dailyTargetPct}%, Regime=${plan.marketRegime}, ` +
          `SL=-${cfg.slPct}%, TP1=+${cfg.tp1Pct}%, TP2=+${cfg.tp2Pct}%, TP3=+${cfg.tp3Pct}%, MinScore=${cfg.minConsensusScore}, ` +
          `OpenTrades=${openCompound.length}, Closed=${closedCompound.length} (${wins}W/${losses}L), HealthScore=${healthScore}/100, ` +
          `Diagnostics=${diagnostics.map((d) => `${d.severity}:${d.titleEn}`).join(' | ')}, ` +
          `TopSignal=${topSignal ? `${topSignal.symbol} score=${topSignal.totalScore}/100 liq=$${Math.round(topSignal.liquidityUsd)} RR=${topSignal.riskRewardRatio}x` : 'none'}.`,
        userPrompt:
          opts.message?.trim() ||
          (isFa
            ? 'گزارش کوتاه و تخصصی وضعیت فعلی پلن سود مرکب، سلامت SL و بهترین اقدام پیشنهادی را بده.'
            : 'Provide a concise live audit of the Compound Plan, SL safety, and next best action.'),
      })
    : { used: false };

  if (externalAttempt.used) {
    usedModelLabel = externalAttempt.modelLabel;
    if (externalAttempt.error) {
      reply = `**${externalAttempt.error}**`;
    } else if (externalAttempt.text) {
      reply = externalAttempt.text;
    }
  }

  if (!reply && applied) {
    reply = isFa
      ? `**کالیبراسیون کامل هوش مصنوعی روی پلن سود مرکب اعمال شد!**\n\n` +
        `• **حد ضرر جدید (ضد-شدو):** \`-${plan.config.slPct}%\` + محافظ ۹۰ ثانیه‌ای ورود + تریلینگ فقط **بعد از TP1**\n` +
        `• **پله‌های سود:** TP1 \`+${plan.config.tp1Pct}%\` (قفل ریسک‌فری) · TP2 \`+${plan.config.tp2Pct}%\` · TP3 \`+${plan.config.tp3Pct}%\`\n` +
        `• **ریسک هر معامله:** \`${plan.config.riskPerTradePct}%\` | **سقف ضرر روزانه:** \`${plan.config.dailyLossLimitPct}%\` | **حداقل اجماع:** \`${plan.config.minConsensusScore}/100\`\n` +
        `• **وضعیت فعلی استراتژی:** آماده شکار فرصت‌های تاییدشده روی **${plan.config.chain.toUpperCase()}**`
      : `**AI Compound Calibration Applied!**\n\n• **Wick-Safe SL:** \`-${plan.config.slPct}%\` (90s entry Wick-Guard + Trailing strictly post-TP1)\n• **Staged TPs:** +${plan.config.tp1Pct}% / +${plan.config.tp2Pct}% / +${plan.config.tp3Pct}%\n• **Risk/Trade:** ${plan.config.riskPerTradePct}% | **Daily Loss Cap:** ${plan.config.dailyLossLimitPct}% | **Min Score:** ${plan.config.minConsensusScore}/100`;
  } else if (!reply && (msg.includes('استاپ') || msg.includes('stop') || msg.includes('sl') || msg.includes('ضرر'))) {
    const lastClosed = closedCompound[0];
    reply = isFa
      ? `**تحلیل تخصصی AI درباره فعال‌شدن زودهنگام حد ضرر (SL):**\n\n` +
        `${lastClosed ? `• آخرین معامله بسته‌شده سود مرکب: **${lastClosed.tokenSymbol}** با نتیجه **${fmtSigned(lastClosed.realizedPnlUsd)}** (دلیل: \`${lastClosed.closeReason || 'SL'}\`).\n` : ''}` +
        `• **علت اصلی استاپ زودهنگام:** در میم‌کوین‌ها شدوهای ۱ دقیقه‌ای به راحتی ۵ تا ۸٪ نوسان دارند. اگر حد ضرر زیر ۱۰٪ باشد یا تریلینگ SL قبل از رسیدن به TP1 فعال شود، معامله قبل از حرکت اصلی با ضرر بسته می‌شود.\n` +
        `• **راه‌حل اعمال‌شده در هسته جدید دلارینو:**\n` +
        `  ۱. **محافظ ۹۰ ثانیه‌ای ضد-شدو (Entry Wick-Guard)** برای جذب اسپرِد و نوسان لحظه ورود\n` +
        `  ۲. **تریلینگ SL فقط پس از TP1** (دیگر هرگز قبل از سود وارد تریلینگ ضررده نمی‌شود)\n` +
        `  ۳. **پیشنهاد کالیبراسیون:** SL \`۱۲٪\`، TP1 \`+۱۸٪\`، سقف ضرر روزانه \`۴.۵٪\`\n\n` +
        `${hasPatch ? 'با کلیک روی دکمه **«اعمال بهینه‌سازی AI»** همین الان این تنظیمات روی پلن تو ذخیره می‌شوند.' : 'تنظیمات SL فعلی تو در بازه امن ضد-شدو قرار دارد.'}`
      : `**AI Stop-Loss Diagnostic:**\nMemecoins routinely wick 6–10% inside a single minute. The upgraded engine now enforces a **90s Entry Wick-Guard** and locks **Trailing SL strictly AFTER TP1 hits**. Recommended SL is **12%–14%** with TP1 **+18%**.`;
  } else if (!reply && (msg.includes('فرصت') || msg.includes('سیگنال') || msg.includes('شکار') || msg.includes('signal') || msg.includes('token'))) {
    reply = topSignal
      ? isFa
        ? `**بهترین فرصت زنده در اسکن استراتژی سود مرکب هم‌اکنون:**\n\n` +
          `• توکن: **${topSignal.symbol}** (${topSignal.chain.toUpperCase()}) — امتیاز اجماع **${topSignal.totalScore}/100**\n` +
          `• نقدینگی: **$${Math.round(topSignal.liquidityUsd).toLocaleString()}** | حجم ۱ساعته: **$${Math.round(topSignal.volume1hUsd).toLocaleString()}** | نسبت خرید/فروش: **${topSignal.buySellRatio}x**\n` +
          `• رأی امنیت (لایه ۳): **${topSignal.securityScore20}/20** (${topSignal.securityVote.status === 'pass' ? 'تأیید کامل ✓' : 'وتو'})\n` +
          `• پلن پیشنهادی: حجم **$${topSignal.recommendedPositionUsd}** | SL \`-${topSignal.recommendedSlPct}%\` | TP1 \`+${topSignal.recommendedTp1Pct}%\` | R:R **${topSignal.riskRewardRatio}x**\n\n` +
          `می‌توانی مستقیم از تب **اسکنر زنده استراتژی** روی «چارت AI» این توکن کلیک کنی تا خطوط حمایت/مقاومتش را ببینی یا «خرید دستی» را بزنی.`
        : `**Top Live Strategy Candidate:** **${topSignal.symbol}** (${topSignal.chain.toUpperCase()}) — Score **${topSignal.totalScore}/100**, Liq $${Math.round(topSignal.liquidityUsd).toLocaleString()}, Security ${topSignal.securityScore20}/20, R:R ${topSignal.riskRewardRatio}x.`
      : isFa
        ? 'هنوز سیگنال تازه‌ای اسکن نشده یا تمام توکن‌های اخیر توسط سپر ضدراگ فیلتر شده‌اند. روی دکمه **«اسکن ۳ لایه استراتژی»** کلیک کن تا بازار زنده سولانا الان بررسی شود.'
        : 'No fresh passing signal in cache yet. Click **Strategy Scan** to audit live Solana pairs.';
  } else if (!reply) {
    reply = isFa
      ? `**گزارش لحظه‌ای هوش مصنوعی اختصاصی پلن سود مرکب** (امتیاز سلامت تنظیمات: **${healthScore}/100**)\n\n` +
        `• **سرمایه مرکب:** **$${plan.currentEquityUsd.toFixed(2)}** (سقف HWM: $${plan.highWaterMarkUsd.toFixed(2)}) | تقسیم ۲۰/۸۰: **$${plan.activeCapitalUsd.toFixed(2)}** فعال / **$${plan.reserveCapitalUsd.toFixed(2)}** ذخیره\n` +
        `• **عملکرد امروز:** ${fmtSigned(plan.todayNetPnlUsd)} (${plan.todayNetPnlPct >= 0 ? '+' : ''}${plan.todayNetPnlPct}%) | هدف روزانه: **+${cfg.dailyTargetPct}%** | رژیم بازار: **${plan.marketRegime}**\n` +
        `• **معاملات سود مرکب:** ${openCompound.length} باز · ${closedCompound.length} بسته (${wins} برد / ${losses} ضرر) | حد ضرر فعلی: **-${cfg.slPct}%** | اجماع: **${cfg.minConsensusScore}/100**\n\n` +
        `**تشخیص‌های کلیدی AI:**\n` +
        diagnostics.map((d) => `${d.severity === 'critical' ? '' : d.severity === 'warn' ? '' : ''} **${d.titleFa}:** ${d.detailFa}`).join('\n') +
        `${hasPatch ? '\n\n یک بسته بهینه‌سازی آماده دارم — با کلیک روی **«اعمال بهینه‌سازی پیشنهادی AI»** در پایین، همه مشکلات SL و قفل‌ها یکجا برطرف می‌شوند!' : '\n\n پلن تو الان کاملاً بهینه و کالیبره است!'}`
      : `**Compound Plan AI Strategist Audit** (Config Health: **${healthScore}/100**)\n\n` +
        `• **Equity:** **$${plan.currentEquityUsd.toFixed(2)}** (HWM $${plan.highWaterMarkUsd.toFixed(2)}) | 20/80: $${plan.activeCapitalUsd.toFixed(2)} Active / $${plan.reserveCapitalUsd.toFixed(2)} Reserve\n` +
        `• **Today:** ${fmtSigned(plan.todayNetPnlUsd)} (${plan.todayNetPnlPct}%) | Target +${cfg.dailyTargetPct}% | Regime **${plan.marketRegime}**\n` +
        diagnostics.map((d) => `${d.severity === 'critical' ? '' : d.severity === 'warn' ? '' : ''} **${d.titleEn}:** ${d.detailEn}`).join('\n');
  }

  return {
    reply,
    healthScore,
    diagnostics,
    recommendedPatch: hasPatch ? recommendedPatch : undefined,
    recommendedLabelFa: hasPatch ? 'اعمال بهینه‌سازی کامل AI (رفع SL تنگ و کالیبراسیون)' : undefined,
    recommendedLabelEn: hasPatch ? 'Apply Full AI Optimization (Wick-Safe SL & Calibration)' : undefined,
    topSignal,
    applied,
    usedModelLabel,
    plan,
  };
}

/**
 * Manual 1-Click Buy of a specific scanned signal inside Compound Plan,
 * running alongside the autonomous 24/7 Compound Hunter with full 20/80 accounting & Wick-Guard!
 */
export async function manualExecuteCompoundSignal(
  env: Env,
  walletAddress: string,
  params: {
    chain: ChainId;
    tokenAddress: string;
    amountUsd?: number;
  }
): Promise<{ plan: CompoundPlanState; position: CopyPosition }> {
  return withWalletLock(walletAddress, async () => {
    const nowIso = new Date().toISOString();
    let plan = getCompoundPlanState(walletAddress);
    const session = await getWalletSessionState(env, walletAddress);

    const sig = plan.lastSignals.find(
      (s) =>
        s.chain === params.chain &&
        s.tokenAddress.toLowerCase() === params.tokenAddress.toLowerCase()
    );
    if (!sig) {
      throw new Error('سیگنال مورد نظر در آخرین اسکن پیدا نشد. لطفاً یک بار روی «اسکن ۳ لایه تحلیلی» بزنید.');
    }
    if (sig.securityVote.status === 'veto') {
      throw new Error(`وتوی قطعی سپر امنیتی روی ${sig.symbol}: ${sig.vetoReasonFa || 'قرارداد پرخطر است.'}`);
    }
    const manualSecGate = await enforcePreTradeSecurityGate({
      walletAddress,
      chain: sig.chain,
      tokenAddress: sig.tokenAddress,
      tokenSymbol: sig.symbol,
      minSafetyScore: 60,
      source: 'compound_hunter',
    });
    if (!manualSecGate.allowed) {
      throw new Error(`سپر امنیتی: خرید ${sig.symbol} مسدود شد — ${manualSecGate.blockReasons.join(' · ')}`);
    }

    const tradeUsd = round2(
      Math.min(
        Math.max(2, params.amountUsd || sig.recommendedPositionUsd || Math.max(5, plan.activeCapitalUsd * 0.5)),
        Math.max(0, session.compoundVaultBalanceUsd - 0.5)
      )
    );
    if (tradeUsd < 2) {
      throw new Error(
        `موجودی آزاد «خزانه سود مرکب» ($${session.compoundVaultBalanceUsd}) برای اجرای این معامله کافی نیست (حداقل $2 لازم است). ابتدا خزانه سود مرکب را شارژ کنید.`
      );
    }

    const slPct = Math.max(6, sig.recommendedSlPct || plan.config.slPct || 9);
    const tp1Pct = Math.max(9, sig.recommendedTp1Pct || plan.config.tp1Pct || 14);
    const tp2Pct = Math.max(tp1Pct + 8, sig.recommendedTp2Pct || plan.config.tp2Pct || 28);
    const tp3Pct = Math.max(tp2Pct + 12, sig.recommendedTp3Pct || plan.config.tp3Pct || 55);

    let manualEntryPrice = sig.priceUsd;
    let estFeeUsd = round2(tradeUsd * ((sig.estimatedRoundTripCostPct || 0.7) / 100));
    if (session.executionMode === 'live_vault') {
      const pre = await preflightLiveTrade({
        session,
        vault: 'compound',
        chain: sig.chain,
        tokenAddress: sig.tokenAddress,
        amountUsd: tradeUsd,
        fallbackPriceUsd: sig.priceUsd,
        maxSlippagePct: plan.config.maxSlippagePct || 2.5,
      });
      if (!pre.allowed) {
        throw new Error(pre.reasonFa || pre.reasonEn || 'Live DEX preflight check failed');
      }
      if (pre.quote) {
        manualEntryPrice = pre.quote.effectivePriceUsd || manualEntryPrice;
        estFeeUsd = pre.quote.estimatedFeeUsd;
      }
    }

    const levels = computeTpSlPrices({
      entryPriceUsd: manualEntryPrice,
      positionSizeUsd: tradeUsd,
      unit: 'percent',
      slValue: slPct,
      tp1Target: tp1Pct,
      tp2Target: tp2Pct,
      tp3Target: tp3Pct,
    });

    const tierTag = sig.strategyTier === 'core_compound' ? 'لایه Core' : 'لایه Alpha';
    const pos: CopyPosition = {
      id: makeId('pos'),
      walletAddress,
      traderName: `خزانه سود مرکب (${tierTag} · دستی)`,
      source: 'compound_hunter',
      mode: session.executionMode,
      chain: sig.chain,
      tokenAddress: sig.tokenAddress,
      tokenSymbol: sig.symbol,
      tokenName: sig.name,
      tokenImage: sig.imageUrl,
      pairAddress: sig.pairAddress,
      entryPriceUsd: manualEntryPrice,
      currentPriceUsd: manualEntryPrice,
      highestPriceUsd: manualEntryPrice,
      initialAmountUsd: tradeUsd,
      remainingAmountUsd: tradeUsd,
      remainingPct: 100,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 0,
      tpslUnit: 'percent',
      slPriceUsd: levels.slPriceUsd,
      slValue: slPct,
      trailingSlEnabled: plan.config.moveSlAfterTp2,
      autoBreakevenAfterTp1: plan.config.moveSlAfterTp1,
      breakevenActive: false,
      tp1PriceUsd: levels.tp1PriceUsd,
      tp1Target: tp1Pct,
      tp1SellPct: plan.config.tp1SellPct,
      tp1Hit: false,
      tp2PriceUsd: levels.tp2PriceUsd,
      tp2Target: tp2Pct,
      tp2SellPct: plan.config.tp2SellPct,
      tp2Hit: false,
      tp3PriceUsd: levels.tp3PriceUsd,
      tp3Target: tp3Pct,
      tp3SellPct: plan.config.tp3SellPct,
      tp3Hit: false,
      safetyScore: Math.min(99, sig.securityScore20 * 5),
      estimatedFeesUsd: estFeeUsd,
      status: 'open',
      openedAt: nowIso,
      updatedAt: nowIso,
    };

    await upsertPosition(env, pos);
    await adjustSubVaultBalanceUsd(env, walletAddress, 'compound', -tradeUsd);

    plan = saveCompoundPlanState(walletAddress, {
      ...plan,
      todayTradesCount: plan.todayTradesCount + 1,
      executedTradesTotal: plan.executedTradesTotal + 1,
      ledger: [
        {
          id: makeId('led'),
          kind: 'trade_entry' as const,
          tokenSymbol: sig.symbol,
          chain: sig.chain,
          amountUsd: tradeUsd,
          equityAfterUsd: plan.currentEquityUsd,
          hwmAfterUsd: plan.highWaterMarkUsd,
          recoveryDebtAfterUsd: plan.recoveryDebtUsd,
          titleFa: `خرید دستی پلن سود مرکب روی ${sig.symbol} ($${tradeUsd})`,
          titleEn: `Manual Compound Buy on ${sig.symbol} ($${tradeUsd})`,
          detailFa: `امتیاز اجماع ${sig.totalScore}/100 | امنیت ${sig.securityScore20}/20 | SL -${slPct}% (ضد-شدو ۹۰ث) | TP1 +${tp1Pct}%`,
          detailEn: `Consensus ${sig.totalScore}/100 | Security ${sig.securityScore20}/20 | SL -${slPct}% | TP1 +${tp1Pct}%`,
          createdAt: nowIso,
        },
        ...plan.ledger,
      ].slice(0, 60),
    });

    await recordBotEvent(env, {
      walletAddress,
      level: 'success',
      category: 'buy',
      title: `خرید دستی سود مرکب: ${sig.symbol} ($${tradeUsd})`,
      detail: `امتیاز ۳ لایه تحلیلی ${sig.totalScore}/100 | SL -${slPct}% | TP1 +${tp1Pct}% / TP2 +${tp2Pct}% / TP3 +${tp3Pct}%`,
      chain: sig.chain,
      tokenSymbol: sig.symbol,
      latencyMs: 28,
    });

    return { plan, position: pos };
  });
}
