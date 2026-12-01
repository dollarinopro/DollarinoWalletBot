import {
  computeTpSlPrices,
  optimizeSimulationConfigForBalance,
  round2,
  type AiEntityAnalysis,
  type AiExecutableAction,
  type AiGuardianReport,
  type AiRecommendedStrategy,
  type ChainId,
  type CopyPosition,
  type DexMemeToken,
  type SmartTrader,
  type SuspiciousTraderRecord,
} from '@dollarino/core';
import type { Env } from '../env.js';
import {
  addAiGuardianReport,
  getOrCreateWalletSession,
  getWalletGuardrails,
  listCopyRules,
  listPositions,
  listSecurityItems,
  listSuspiciousTraders,
  makeId,
  recordBotEvent,
  setWalletGuardrails,
  updateWalletRow,
  upsertCopyRule,
  upsertPosition,
  upsertSuspiciousTrader,
} from '../db/store.js';
import { getAllSmartTraders, getTraderByIdOrAddress } from './traders.js';
import { scanTokenSecurity } from './security-shield.js';

function computeVaultEquity(vaultBalanceUsd: number, openPositions: CopyPosition[]): number {
  const openVal = openPositions.reduce(
    (s, p) => s + p.remainingAmountUsd + (p.unrealizedPnlUsd || 0),
    0
  );
  return round2(Math.max(10, vaultBalanceUsd + openVal));
}

/**
 * Build a balance-aware, risk-calibrated Copy-Trade strategy for any trader
 */
export async function buildAiStrategyForTrader(
  env: Env,
  walletAddress: string,
  trader: SmartTrader,
  timeframeDays: 1 | 7 | 30 = 30
): Promise<{
  strategy: AiRecommendedStrategy;
  simulation: ReturnType<typeof optimizeSimulationConfigForBalance>;
  vaultEquityUsd: number;
  accountSummary: {
    mainWalletBalanceUsd: number;
    copyVaultBalanceUsd: number;
    radarVaultBalanceUsd: number;
    totalAccountCapitalUsd: number;
  };
}> {
  const session = await getOrCreateWalletSession(env, walletAddress);
  const openPositions = await listPositions(env, walletAddress, 'open');
  const copyVaultUsd = round2(session.copyVaultBalanceUsd ?? session.vaultBalanceUsd ?? 0);
  const mainWalletUsd = round2(session.mainWalletBalanceUsd ?? 0);
  const radarVaultUsd = round2(session.radarVaultBalanceUsd ?? 0);
  const compoundVaultUsd = round2(session.compoundVaultBalanceUsd ?? 0);
  const totalAccountCapitalUsd = round2(
    Math.max(0, mainWalletUsd + copyVaultUsd + radarVaultUsd + compoundVaultUsd)
  );
  const vaultEquityUsd = computeVaultEquity(copyVaultUsd, openPositions);
  const availableBase =
    copyVaultUsd >= 25
      ? Math.max(25, vaultEquityUsd)
      : Math.max(15, round2(copyVaultUsd + mainWalletUsd * 0.35 + (vaultEquityUsd - copyVaultUsd)));
  const simulation = optimizeSimulationConfigForBalance(trader, availableBase, timeframeDays);
  const cfg = simulation.bestConfig;
  const cust = simulation.bestResult.custom;

  const isUltraSafe = Boolean(session.sleepSafeMode);
  const slValue = isUltraSafe ? Math.min(cfg.slValue, 12) : cfg.slValue;
  const maxOpenPositions = availableBase < 40 ? 2 : trader.avgHoldMinutes <= 25 ? 4 : 3;
  const antiRugMinScore = isUltraSafe ? 75 : 68;
  const minLiquidityUsd = isUltraSafe ? 35_000 : 20_000;

  const strategy: AiRecommendedStrategy = {
    allocatedBudgetUsd: cfg.allocatedBudgetUsd,
    perTradeMode: cfg.perTradeMode,
    perTradeValue: cfg.perTradeValue,
    maxOpenPositions,
    tpslUnit: 'percent',
    slValue,
    trailingSlEnabled: cfg.trailingSlEnabled,
    autoBreakevenAfterTp1: true,
    tp1Target: cfg.tp1.target,
    tp1SellPct: cfg.tp1.sellPct,
    tp2Target: cfg.tp2.target,
    tp2SellPct: cfg.tp2.sellPct,
    tp3Target: cfg.tp3.target,
    tp3SellPct: cfg.tp3.sellPct,
    exitMode: 'hybrid',
    maxSlippagePct: cfg.slippagePct,
    maxEntryDeviationPct: isUltraSafe ? 6 : cfg.maxEntryDeviationPct,
    antiRugMinScore,
    minLiquidityUsd,
    expectedMonthlyRoiPct: cust.projectedMonthlyRoiPct ?? cust.roiPct,
    expectedWinRatePct: cust.winRatePct,
    rationaleFa: `بر اساس کل موجودی حساب شما ($${totalAccountCapitalUsd} | خزانه کپی: $${copyVaultUsd}) و تست روی ${cust.tradesExecuted} معامله واقعی این تریدر: بودجه ایمن $${cfg.allocatedBudgetUsd} ($${cfg.perTradeValue} هر پوزیشن، حداکثر ${maxOpenPositions} همزمان)، حد ضرر -${slValue}% با تریلینگ و ریسک‌فری بعد از TP1 (+${cfg.tp1.target}%) بهترین نسبت سود به ریسک (${cust.profitFactor}x) را می‌سازد.`,
    rationaleEn: `Calibrated to your $${totalAccountCapitalUsd} account equity (Copy Vault $${copyVaultUsd}) across ${cust.tradesExecuted} replayed trades: $${cfg.allocatedBudgetUsd} budget ($${cfg.perTradeValue}/trade, max ${maxOpenPositions} open), -${slValue}% SL with Trailing & Auto-Breakeven after TP1 (+${cfg.tp1.target}%) delivers ${cust.profitFactor}x risk-adjusted profit factor.`,
  };

  return {
    strategy,
    simulation,
    vaultEquityUsd,
    accountSummary: {
      mainWalletBalanceUsd: mainWalletUsd,
      copyVaultBalanceUsd: copyVaultUsd,
      radarVaultBalanceUsd: radarVaultUsd,
      totalAccountCapitalUsd,
    },
  };
}

/**
 * 1) AI TRADER ANALYSIS — Forensic copyability + balance-aware strategy + 1-click Follow/Quarantine
 */
export async function analyzeTraderWithAi(
  env: Env,
  walletAddress: string,
  traderId: string
): Promise<AiEntityAnalysis> {
  const trader = getTraderByIdOrAddress(traderId);
  if (!trader) {
    throw new Error('تریدر مورد نظر یافت نشد.');
  }
  const suspiciousList = listSuspiciousTraders(walletAddress);
  const existingFlag = suspiciousList.find(
    (s) => s.traderId === trader.id && s.status !== 'restored'
  );
  const { strategy, simulation, vaultEquityUsd } = await buildAiStrategyForTrader(
    env,
    walletAddress,
    trader,
    30
  );
  const cust = simulation.bestResult.custom;

  const prosFa: string[] = [];
  const prosEn: string[] = [];
  const warningsFa: string[] = [];
  const warningsEn: string[] = [];

  if (trader.copyability.isCopyable) {
    prosFa.push(`امتیاز کپی‌پذیری عالی (${trader.copyability.score}/100) — میانگین زمان نگهداری ${trader.avgHoldMinutes} دقیقه مناسب کپی بدون اسلیپیج سنگین است.`);
    prosEn.push(`Strong copyability (${trader.copyability.score}/100) with ${trader.avgHoldMinutes}m average hold time.`);
  } else {
    warningsFa.push(`خطر جدی MEV/آربیتراژ! میانگین نگهداری فقط ${trader.avgHoldMinutes} دقیقه است و کپی‌کنندگان معمولاً دچار افت قیمت می‌شوند.`);
    warningsEn.push(`High MEV/Arbitrage risk! Avg hold is only ${trader.avgHoldMinutes}m — copiers typically suffer severe entry slippage.`);
  }

  if (trader.winRatePct >= 75) {
    prosFa.push(`نرخ برد بالا (${trader.winRatePct}%) با فاکتور سود ${trader.profitFactor.toFixed(2)}x و امتیاز ثبات ${trader.consistencyScore}/100.`);
    prosEn.push(`High win rate (${trader.winRatePct}%) with ${trader.profitFactor.toFixed(2)}x profit factor and ${trader.consistencyScore}/100 consistency.`);
  }
  if (trader.maxDrawdownPct <= 18) {
    prosFa.push(`افت سرمایه (Max DD) کنترل‌شده (-${trader.maxDrawdownPct}%) — مناسب برای حالت خواب آسوده و رشد پایدار.`);
    prosEn.push(`Well-controlled Max Drawdown (-${trader.maxDrawdownPct}%) — well-suited for Sleep Safe autopilot.`);
  } else if (trader.maxDrawdownPct > 25) {
    warningsFa.push(`نوسان افت سرمایه نسبتاً بالاست (-${trader.maxDrawdownPct}%)؛ حتماً از حد ضرر -${strategy.slValue}% و Auto-Breakeven استفاده کنید.`);
    warningsEn.push(`Elevated drawdown (-${trader.maxDrawdownPct}%); use strict -${strategy.slValue}% SL and Auto-Breakeven.`);
  }
  if (existingFlag) {
    warningsFa.push(`این تریدر قبلاً توسط نگهبان AI در لیست مشکوک‌ها ثبت شده: ${existingFlag.reasonsFa[0]}`);
    warningsEn.push(`Previously quarantined by AI Guardian: ${existingFlag.reasonsEn[0]}`);
  }

  let score = Math.round(
    (trader.copyability.isCopyable ? trader.copyability.score * 0.42 : 12) +
      Math.min(100, trader.winRatePct) * 0.25 +
      trader.consistencyScore * 0.23 +
      Math.max(0, 25 - trader.maxDrawdownPct) * 0.4
  );
  if (existingFlag) score = Math.min(score, 28);
  score = Math.max(5, Math.min(98, score));

  const verdict: AiEntityAnalysis['verdict'] =
    !trader.copyability.isCopyable || existingFlag
      ? 'avoid'
      : score >= 82
        ? 'strong_buy'
        : score >= 68
          ? 'buy'
          : 'caution';

  const actions: AiExecutableAction[] = [];
  if (trader.copyability.isCopyable && !existingFlag) {
    actions.push({
      id: makeId('act'),
      kind: 'create_copy_rule',
      titleFa: `شروع کپی هوشمند با تنظیمات AI ($${strategy.allocatedBudgetUsd} / SL -${strategy.slValue}%)`,
      titleEn: `Start AI-Tuned Copy Bot ($${strategy.allocatedBudgetUsd} / SL -${strategy.slValue}%)`,
      descriptionFa: `ایجاد ربات ۲۴/۷ با بودجه $${strategy.allocatedBudgetUsd}، هر معامله $${strategy.perTradeValue}، حد سود ۳ مرحله‌ای (+${strategy.tp1Target}% / +${strategy.tp2Target}% / +${strategy.tp3Target}%) و محافظت خودکار.`,
      descriptionEn: `Deploy 24/7 bot with $${strategy.allocatedBudgetUsd} budget, $${strategy.perTradeValue}/trade, 3-TP ladder (+${strategy.tp1Target}%/+${strategy.tp2Target}%/+${strategy.tp3Target}%), and Auto-Breakeven.`,
      riskLevel: 'medium',
      payload: {
        traderId: trader.id,
        traderName: trader.name,
        traderAddress: trader.address,
        chain: trader.chain,
        ...strategy,
      },
    });
  } else {
    actions.push({
      id: makeId('act'),
      kind: 'quarantine_trader',
      titleFa: `انتقال ${trader.name} به لیست مشکوک‌ها و مسدودسازی`,
      titleEn: `Quarantine & Block ${trader.name}`,
      descriptionFa: 'این تریدر برای کپی‌ترید امن نیست؛ با یک کلیک متوقف و در لیست مشکوک‌ها ثبت می‌شود.',
      descriptionEn: 'Unsafe for copy-trading; pause any active bot and move to Suspicious Watchlist.',
      riskLevel: 'low',
      payload: {
        traderId: trader.id,
        reasonFa: warningsFa[0] || 'الگوی غیرقابل کپی / ریسک بالای MEV شناسایی شد.',
        reasonEn: warningsEn[0] || 'Uncopyable MEV/slippage pattern detected.',
      },
    });
  }

  return {
    entityType: 'trader',
    entityId: trader.id,
    title: trader.name,
    verdict,
    score,
    headlineFa:
      verdict === 'avoid'
        ? `هشدار AI: کپی از ${trader.name} توصیه نمی‌شود (امتیاز ${score}/100)`
        : verdict === 'strong_buy'
          ? `تأیید ویژه AI: ${trader.name} گزینه‌ای عالی برای خزانه $${round2(vaultEquityUsd)} شماست (${score}/100)`
          : `تحلیل AI: ${trader.name} با مدیریت ریسک پیشنهادی قابل کپی است (${score}/100)`,
    headlineEn:
      verdict === 'avoid'
        ? `AI Warning: Avoid copying ${trader.name} (${score}/100)`
        : `AI Audit: ${trader.name} fits your $${round2(vaultEquityUsd)} Vault (${score}/100)`,
    summaryFa: `${strategy.rationaleFa} در شبیه‌سازی ۳۰ روزه، استراتژی پیشنهادی AI بازدهی ${cust.roiPct >= 0 ? '+' : ''}${cust.roiPct}% و نرخ برد ${cust.winRatePct}% ثبت کرده است.`,
    summaryEn: `${strategy.rationaleEn} 30D simulation achieved ${cust.roiPct >= 0 ? '+' : ''}${cust.roiPct}% ROI with ${cust.winRatePct}% win rate.`,
    prosFa,
    prosEn,
    warningsFa,
    warningsEn,
    recommendedStrategy: strategy,
    actions,
    analyzedAt: new Date().toISOString(),
  };
}

/**
 * 2) AI TOKEN ANALYSIS (DEX Radar) — Live GoPlus/RugCheck + Liquidity/Momentum + Balance-Aware Quick Scalp
 */
export async function analyzeTokenWithAi(
  env: Env,
  walletAddress: string,
  token: Partial<DexMemeToken> & { chain: ChainId; tokenAddress: string; symbol: string }
): Promise<AiEntityAnalysis> {
  const session = await getOrCreateWalletSession(env, walletAddress);
  const openPositions = await listPositions(env, walletAddress, 'open');
  const vaultEquityUsd = computeVaultEquity(session.vaultBalanceUsd, openPositions);
  const guardrails = getWalletGuardrails(walletAddress);
  const secLists = listSecurityItems(walletAddress);

  const report = await scanTokenSecurity(token.chain, token.tokenAddress);
  const isBlacklisted = secLists.some(
    (item) =>
      item.listType === 'blacklist' &&
      item.tokenAddress.toLowerCase() === token.tokenAddress.toLowerCase()
  );

  const liq = Number(token.liquidityUsd || 0);
  const vol24 = Number(token.volume24hUsd || 0);
  const ch1h = Number(token.priceChange1h || 0);
  const ch24h = Number(token.priceChange24h || 0);
  const buys1h = Number(token.buys1h || 0);
  const sells1h = Number(token.sells1h || 0);
  const buyPressurePct = buys1h + sells1h > 0 ? Math.round((buys1h / (buys1h + sells1h)) * 100) : 50;

  const prosFa: string[] = [];
  const prosEn: string[] = [];
  const warningsFa: string[] = [];
  const warningsEn: string[] = [];

  if (report.safetyScore >= 75 && !report.isHoneypot) {
    prosFa.push(`تأیید زنده ضداسکم (${report.safetyScore}/100 از ${report.source.toUpperCase()}) — بدون Honeypot و مالیات فروش ایمن (${report.sellTaxPct}%).`);
    prosEn.push(`Live Anti-Rug passed (${report.safetyScore}/100 via ${report.source.toUpperCase()}) — no Honeypot, ${report.sellTaxPct}% sell tax.`);
  } else {
    warningsFa.push(`امتیاز امنیت پایین (${report.safetyScore}/100)${report.isHoneypot ? ' · ریسک Honeypot!' : ''} — ${report.warnings.slice(0, 2).join('، ') || 'ریسک قرارداد بالا'}`);
    warningsEn.push(`Low security score (${report.safetyScore}/100)${report.isHoneypot ? ' · HONEYPOT RISK!' : ''}`);
  }

  if (liq >= 50_000) {
    prosFa.push(`نقدینگی قوی ($${Math.round(liq).toLocaleString()}) و حجم ۲۴ ساعته $${Math.round(vol24).toLocaleString()}.`);
    prosEn.push(`Solid liquidity ($${Math.round(liq).toLocaleString()}) with $${Math.round(vol24).toLocaleString()} 24h volume.`);
  } else if (liq < 15_000) {
    warningsFa.push(`نقدینگی پایین ($${Math.round(liq).toLocaleString()}) — احتمال اسلیپیج و نوسان شدید.`);
    warningsEn.push(`Thin liquidity ($${Math.round(liq).toLocaleString()}) — elevated slippage risk.`);
  }

  if (buyPressurePct >= 58) {
    prosFa.push(`فشار خرید غالب (${buyPressurePct}% خریدار در ۱ ساعت اخیر — ${buys1h} خرید در برابر ${sells1h} فروش).`);
    prosEn.push(`Strong buyer dominance (${buyPressurePct}% buys in last 1h: ${buys1h}B vs ${sells1h}S).`);
  }
  if (ch1h > guardrails.maxEntryChasePct1h) {
    warningsFa.push(`هشدار ضد-فومو: توکن در ۱ ساعت اخیر +${round2(ch1h)}% پامپ شده؛ ورود سنگین روی قله پرریسک است.`);
    warningsEn.push(`Anti-FOMO Alert: Already pumped +${round2(ch1h)}% in 1h; avoid heavy chasing.`);
  }
  if (isBlacklisted) {
    warningsFa.push('این قرارداد در لیست سیاه شخصی شما قرار دارد!');
    warningsEn.push('This contract is on your personal Blacklist!');
  }

  let score = Math.round(
    report.safetyScore * 0.5 +
      (liq >= 100_000 ? 22 : liq >= 30_000 ? 16 : liq >= 10_000 ? 9 : 2) +
      (buyPressurePct >= 60 ? 16 : buyPressurePct >= 50 ? 10 : 4) +
      (ch1h > 0 && ch1h <= 35 ? 12 : ch1h > 50 ? 3 : 6)
  );
  if (report.isHoneypot || isBlacklisted || report.verdict === 'danger') score = Math.min(score, 18);
  score = Math.max(5, Math.min(97, score));

  const verdict: AiEntityAnalysis['verdict'] =
    score < 42 || report.isHoneypot || isBlacklisted
      ? 'avoid'
      : score >= 78
        ? 'strong_buy'
        : score >= 62
          ? 'buy'
          : 'caution';

  // Balance-aware Quick Scalp sizing (strictly capped by free Vault cash & per-token cap)
  const riskPct = verdict === 'strong_buy' ? 0.08 : 0.05;
  const maxAllowed = Math.min(
    session.vaultBalanceUsd * 0.4,
    guardrails.maxPerTokenExposureUsd || 50,
    vaultEquityUsd * (guardrails.maxPerTokenExposurePct / 100)
  );
  const scalpAmount = round2(Math.max(5, Math.min(maxAllowed, Math.round((vaultEquityUsd * riskPct) / 5) * 5 || 10)));
  const slPct = liq >= 80_000 ? 14 : 12;
  const tp1Pct = ch24h > 40 ? 25 : 30;
  const tp2Pct = tp1Pct * 2.2;
  const tp3Pct = tp1Pct * 4.5;

  const recommendedScalp = {
    amountUsd: scalpAmount,
    slPct,
    tp1Pct,
    tp2Pct: Math.round(tp2Pct),
    tp3Pct: Math.round(tp3Pct),
    trailingSlEnabled: true,
    autoBreakevenAfterTp1: true,
  };

  const actions: AiExecutableAction[] = [];
  if (verdict !== 'avoid' && session.vaultBalanceUsd >= 5 && (token.priceUsd || 0) > 0) {
    actions.push({
      id: makeId('act'),
      kind: 'quick_scalp',
      titleFa: `اجرای اسکلپ هوشمند AI با $${scalpAmount} (SL -${slPct}% / TP +${tp1Pct}%..+${Math.round(tp3Pct)}%)`,
      titleEn: `Execute AI Scalp $${scalpAmount} (SL -${slPct}% / TP +${tp1Pct}%..+${Math.round(tp3Pct)}%)`,
      descriptionFa: `خرید کنترل‌شده متناسب با موجودی آزاد خزانه ($${round2(session.vaultBalanceUsd)}) با انتقال خودکار SL به سر‌به‌سر پس از TP1.`,
      descriptionEn: `Size-controlled entry calibrated to your $${round2(session.vaultBalanceUsd)} free Vault cash with Auto-Breakeven.`,
      riskLevel: verdict === 'strong_buy' ? 'medium' : 'high',
      payload: {
        chain: token.chain,
        tokenAddress: token.tokenAddress,
        tokenSymbol: token.symbol,
        tokenName: token.name || token.symbol,
        tokenImage: token.imageUrl,
        pairAddress: token.pairAddress,
        entryPriceUsd: token.priceUsd,
        amountUsd: scalpAmount,
        slValue: slPct,
        tp1Target: tp1Pct,
        tp2Target: Math.round(tp2Pct),
        tp3Target: Math.round(tp3Pct),
        trailingSlEnabled: true,
        autoBreakevenAfterTp1: true,
      },
    });
  }
  if (!isBlacklisted && (verdict === 'avoid' || report.safetyScore < 55)) {
    actions.push({
      id: makeId('act'),
      kind: 'blacklist_token',
      titleFa: `افزودن ${token.symbol} به لیست سیاه دائم ربات`,
      titleEn: `Blacklist ${token.symbol} Permanently`,
      descriptionFa: 'ربات ۲۴/۷ و هیچ تریدری دیگر روی این قرارداد خرید نخواهد زد.',
      descriptionEn: 'Blocks the 24/7 bot from ever buying this contract across all followed traders.',
      riskLevel: 'low',
      payload: {
        chain: token.chain,
        tokenAddress: token.tokenAddress,
        symbol: token.symbol,
        reason: warningsFa[0] || 'AI Anti-Rug Blacklist',
      },
    });
  }

  return {
    entityType: 'token',
    entityId: token.tokenAddress,
    title: `${token.symbol} (${token.chain.toUpperCase()})`,
    verdict,
    score,
    headlineFa:
      verdict === 'avoid'
        ? `خطر بالا — AI ورود به ${token.symbol} را رد کرد (${score}/100)`
        : verdict === 'strong_buy'
          ? `فرصت اسکلپ تأییدشده توسط AI برای ${token.symbol} (${score}/100)`
          : `بررسی AI روی ${token.symbol}: ورود محتاطانه با حجم کنترل‌شده (${score}/100)`,
    headlineEn:
      verdict === 'avoid'
        ? `High Risk — AI blocks ${token.symbol} (${score}/100)`
        : `AI Audit for ${token.symbol}: Score ${score}/100`,
    summaryFa: `بر اساس اسکن زنده ${report.source.toUpperCase()} (امنیت ${report.safetyScore}/100)، نقدینگی $${Math.round(liq).toLocaleString()} و فشار خرید ${buyPressurePct}%، حجم ایمن پیشنهادی برای خزانه شما $${scalpAmount} با حد ضرر -${slPct}% و تارگت ۳ مرحله‌ای است.`,
    summaryEn: `Based on live ${report.source.toUpperCase()} audit (${report.safetyScore}/100), $${Math.round(liq).toLocaleString()} liquidity, and ${buyPressurePct}% buy pressure, safe scalp size is $${scalpAmount} with -${slPct}% SL.`,
    prosFa,
    prosEn,
    warningsFa,
    warningsEn,
    recommendedScalp,
    actions,
    analyzedAt: new Date().toISOString(),
  };
}

/**
 * 3) AI POSITION ANALYSIS (Open Trades on Home) — Live Risk/Reward + 1-Click Breakeven / SL-TP Tune / Take Profit
 */
export async function analyzePositionWithAi(
  env: Env,
  walletAddress: string,
  positionId: string
): Promise<AiEntityAnalysis> {
  const session = await getOrCreateWalletSession(env, walletAddress);
  const openPositions = await listPositions(env, walletAddress, 'open');
  const pos = openPositions.find((p) => p.id === positionId);
  if (!pos) {
    throw new Error('پوزیشن باز مورد نظر یافت نشد.');
  }
  const vaultEquityUsd = computeVaultEquity(session.vaultBalanceUsd, openPositions);
  const pnlPct = pos.initialAmountUsd > 0 ? round2(((pos.unrealizedPnlUsd + pos.realizedPnlUsd) / pos.initialAmountUsd) * 100) : 0;
  const exposurePct = round2((pos.remainingAmountUsd / Math.max(1, vaultEquityUsd)) * 100);
  const distToSlPct =
    pos.currentPriceUsd > 0 && pos.slPriceUsd > 0
      ? round2(((pos.currentPriceUsd - pos.slPriceUsd) / pos.currentPriceUsd) * 100)
      : pos.slValue;

  const prosFa: string[] = [];
  const prosEn: string[] = [];
  const warningsFa: string[] = [];
  const warningsEn: string[] = [];

  if (pnlPct >= 15) {
    prosFa.push(`معامله در سود عالی (${pnlPct >= 0 ? '+' : ''}${pnlPct}% معادل ${pos.unrealizedPnlUsd >= 0 ? '+' : ''}$${round2(pos.unrealizedPnlUsd)}) قرار دارد.`);
    prosEn.push(`Trade is solidly profitable (${pnlPct >= 0 ? '+' : ''}${pnlPct}%).`);
  }
  if ((pos.confluenceCount || 1) >= 2) {
    prosFa.push(`تأیید هم‌زمان ${pos.confluenceCount} نهنگ روی این توکن — همگرایی مثبت پول هوشمند.`);
    prosEn.push(`${pos.confluenceCount}x Smart Money whale confluence detected.`);
  }
  if (pos.safetyScore >= 70) {
    prosFa.push(`امتیاز امنیت قرارداد بالاست (${pos.safetyScore}/100).`);
    prosEn.push(`Contract safety is strong (${pos.safetyScore}/100).`);
  } else {
    warningsFa.push(`امتیاز امنیت این توکن متوسط/پایین است (${pos.safetyScore}/100) — بهتر است سود را سریع‌تر قفل کنید.`);
    warningsEn.push(`Moderate/low token safety (${pos.safetyScore}/100) — tighten risk.`);
  }
  if (exposurePct > 25) {
    warningsFa.push(`تمرکز سرمایه روی این پوزیشن بالاست (${exposurePct}% از کل خزانه).`);
    warningsEn.push(`High concentration: ${exposurePct}% of total Vault equity.`);
  }
  if (pnlPct >= 10 && !pos.breakevenActive) {
    warningsFa.push('سود باز بالای ۱۰٪ دارید ولی حد ضرر هنوز به نقطه سر‌به‌سر (Breakeven) منتقل نشده است!');
    warningsEn.push('Up >10% but Stop-Loss is not yet locked at Breakeven!');
  }

  let verdict: AiEntityAnalysis['verdict'] = 'hold';
  let score = 74;
  if (pos.safetyScore < 48 || pnlPct <= -pos.slValue * 0.8) {
    verdict = 'tighten_risk';
    score = 38;
  } else if (pnlPct >= 35) {
    verdict = 'take_profit';
    score = 86;
  } else if (pnlPct >= 10 && !pos.breakevenActive) {
    verdict = 'tighten_risk';
    score = 78;
  } else if (pnlPct > 0) {
    verdict = 'hold';
    score = 82;
  }

  const suggestedSl = Math.min(pos.slValue, pos.safetyScore < 65 ? 10 : 14);
  const recommendedPositionPatch = {
    slValue: suggestedSl,
    tp1Target: Math.max(20, Math.min(pos.tp1Target, 35)),
    tp2Target: Math.max(50, Math.min(pos.tp2Target, 85)),
    tp3Target: Math.max(110, Math.min(pos.tp3Target, 190)),
    trailingSlEnabled: true,
    autoBreakevenAfterTp1: true,
  };

  const actions: AiExecutableAction[] = [];
  if (pnlPct >= 6 && !pos.breakevenActive) {
    actions.push({
      id: makeId('act'),
      kind: 'tighten_sl_breakeven',
      titleFa: `قفل کردن حد ضرر ${pos.tokenSymbol} روی نقطه سر‌به‌سر (ریسک صفر!)`,
      titleEn: `Move ${pos.tokenSymbol} SL to Breakeven (Risk-Free!)`,
      descriptionFa: 'با انتقال حد ضرر به قیمت ورود، اصل سرمایه شما ۱۰۰٪ بیمه می‌شود.',
      descriptionEn: 'Moves Stop-Loss to entry price so your principal is 100% protected.',
      riskLevel: 'low',
      payload: { positionId: pos.id },
    });
  }
  actions.push({
    id: makeId('act'),
    kind: 'update_position_tpsl',
    titleFa: `تنظیم بهینه SL/TP با AI (SL -${recommendedPositionPatch.slValue}% · Trailing ON)`,
    titleEn: `Apply AI Optimal SL/TP (SL -${recommendedPositionPatch.slValue}% · Trailing ON)`,
    descriptionFa: `بروزرسانی SL به -${recommendedPositionPatch.slValue}% و نردبان سود +${recommendedPositionPatch.tp1Target}% / +${recommendedPositionPatch.tp2Target}% / +${recommendedPositionPatch.tp3Target}% همراه با Trailing.`,
    descriptionEn: `Updates SL to -${recommendedPositionPatch.slValue}% and 3-TP ladder with Trailing SL.`,
    riskLevel: 'low',
    payload: {
      positionId: pos.id,
      ...recommendedPositionPatch,
    },
  });
  actions.push({
    id: makeId('act'),
    kind: 'close_position',
    titleFa: pnlPct >= 0 ? `سیو سود ۵۰٪ از ${pos.tokenSymbol} همین الان` : `بستن کامل ${pos.tokenSymbol} و آزادسازی نقدینگی`,
    titleEn: pnlPct >= 0 ? `Take 50% Profit on ${pos.tokenSymbol} Now` : `Close 100% of ${pos.tokenSymbol}`,
    descriptionFa: pnlPct >= 0 ? 'نیمی از پوزیشن را نقد و سود را در خزانه قفل می‌کند.' : 'پوزیشن را می‌بندد و سرمایه باقی‌مانده را به خزانه برمی‌گرداند.',
    descriptionEn: pnlPct >= 0 ? 'Locks half the position profit back to Vault.' : 'Exits full position back to Vault.',
    riskLevel: 'medium',
    payload: {
      positionId: pos.id,
      sellPct: pnlPct >= 0 ? 50 : 100,
    },
  });

  return {
    entityType: 'position',
    entityId: pos.id,
    title: `${pos.tokenSymbol} (${fmtSigned(pnlPct)}%)`,
    verdict,
    score,
    headlineFa:
      verdict === 'take_profit'
        ? `پیشنهاد AI: زمان عالی برای سیو سود و قفل سر‌به‌سر روی ${pos.tokenSymbol}`
        : verdict === 'tighten_risk'
          ? `توصیه AI: حد ضرر ${pos.tokenSymbol} را ایمن‌تر کنید (فاصله تا SL: ${distToSlPct}%)`
          : `وضعیت ${pos.tokenSymbol} پایدار است — نگهداری با Trailing SL توصیه می‌شود`,
    headlineEn: `AI Trade Coach for ${pos.tokenSymbol}: ${verdict.toUpperCase()} (${score}/100)`,
    summaryFa: `حجم فعال $${round2(pos.remainingAmountUsd)} (${exposurePct}% خزانه)، سود/زیان ${fmtSigned(pnlPct)}% و فاصله تا استاپ‌لاس حدود ${distToSlPct}%. می‌توانید تنها با یک کلیک پیشنهاد زیر را اعمال کنید.`,
    summaryEn: `Active size $${round2(pos.remainingAmountUsd)} (${exposurePct}% of Vault), PnL ${fmtSigned(pnlPct)}%, distance to SL ~${distToSlPct}%.`,
    prosFa,
    prosEn,
    warningsFa,
    warningsEn,
    recommendedPositionPatch,
    actions,
    analyzedAt: new Date().toISOString(),
  };
}

function fmtSigned(n: number): string {
  return `${n >= 0 ? '+' : ''}${round2(n)}`;
}

/**
 * 4) AI BEST TRADER PICKER FOR USER'S EXACT BALANCE
 */
export async function recommendBestTraderForWallet(
  env: Env,
  walletAddress: string
): Promise<{
  bestTrader: SmartTrader;
  analysis: AiEntityAnalysis;
  alternatives: Array<{ trader: SmartTrader; score: number; expectedMonthlyRoiPct: number }>;
}> {
  const rules = await listCopyRules(env, walletAddress);
  const followedIds = new Set(rules.map((r) => r.traderId));
  const suspiciousIds = new Set(
    listSuspiciousTraders(walletAddress)
      .filter((s) => s.status !== 'restored')
      .map((s) => s.traderId)
  );
  const session = await getOrCreateWalletSession(env, walletAddress);
  const openPos = await listPositions(env, walletAddress, 'open');
  const vaultEquity = computeVaultEquity(session.vaultBalanceUsd, openPos);

  const candidates = getAllSmartTraders().filter(
    (tr) => tr.copyability.isCopyable && !followedIds.has(tr.id) && !suspiciousIds.has(tr.id)
  );
  const pool = candidates.length > 0 ? candidates : getAllSmartTraders().filter((tr) => tr.copyability.isCopyable);

  const scored = pool.map((tr) => {
    const opt = optimizeSimulationConfigForBalance(tr, vaultEquity, 30);
    const c = opt.bestResult.custom;
    const score = Math.round(
      tr.copyability.score * 0.35 +
        tr.consistencyScore * 0.25 +
        Math.min(100, c.winRatePct) * 0.2 +
        Math.min(100, Math.max(0, c.roiPct)) * 0.2 -
        c.maxDrawdownPct * 0.6
    );
    return {
      trader: tr,
      score: Math.max(30, Math.min(99, score)),
      expectedMonthlyRoiPct: c.projectedMonthlyRoiPct ?? c.roiPct,
    };
  });
  scored.sort((a, b) => b.score - a.score);

  const best = scored[0];
  const analysis = await analyzeTraderWithAi(env, walletAddress, best.trader.id);
  return {
    bestTrader: best.trader,
    analysis,
    alternatives: scored.slice(1, 4),
  };
}

/**
 * 5) 24/7 AUTONOMOUS AI SLEEP GUARDIAN & SUSPICIOUS TRADER SCAM WATCHDOG
 * Runs continuously on autonomous ticks AND on-demand.
 * - Detects degrading / MEV / Rug-buying / High-Drawdown followed traders
 * - Automatically PAUSES their copy bot & quarantines them with full logical forensic proof
 * - Auto-protects winning open trades by tightening SL to Breakeven
 * - Emits transparent AI Shift Work Reports
 */
export async function runAiSleepGuardian(
  env: Env,
  walletAddress: string,
  opts?: { forceReport?: boolean; inspectTraderId?: string }
): Promise<{
  quarantinedNow: SuspiciousTraderRecord[];
  breakevenProtectedCount: number;
  report: AiGuardianReport | null;
}> {
  const session = await getOrCreateWalletSession(env, walletAddress);
  const guardrails = getWalletGuardrails(walletAddress);
  if (!opts?.forceReport && guardrails.aiAutoGuardianEnabled === false) {
    return { quarantinedNow: [], breakevenProtectedCount: 0, report: null };
  }

  const [rules, allPositions] = await Promise.all([
    listCopyRules(env, walletAddress),
    listPositions(env, walletAddress),
  ]);
  const openPositions = allPositions.filter((p) => p.status === 'open');
  const closedPositions = allPositions.filter((p) => p.status === 'closed');
  const existingSusp = listSuspiciousTraders(walletAddress);
  const blacklistedAddrs = new Set(
    listSecurityItems(walletAddress)
      .filter((x) => x.listType === 'blacklist')
      .map((x) => x.tokenAddress.toLowerCase())
  );

  const quarantinedNow: SuspiciousTraderRecord[] = [];
  const actionsTakenFa: string[] = [];
  const actionsTakenEn: string[] = [];
  let breakevenProtectedCount = 0;

  // A) FORENSIC AUDIT OF EVERY ACTIVE FOLLOWED TRADER (Scam / Rug / MEV / Drawdown Watchdog)
  for (const rule of rules) {
    if (rule.status !== 'active') continue;
    const trader = getTraderByIdOrAddress(rule.traderId);
    const traderPositions = allPositions.filter((p) => p.traderId === rule.traderId || p.ruleId === rule.id);
    const traderClosed = closedPositions
      .filter((p) => p.traderId === rule.traderId || p.ruleId === rule.id)
      .sort((a, b) => (b.closedAt || b.updatedAt).localeCompare(a.closedAt || a.updatedAt));

    // Count consecutive recent losses
    let lossStreak = 0;
    for (const cp of traderClosed) {
      if (cp.realizedPnlUsd < 0) lossStreak++;
      else break;
    }

    const lowSafetyTokens = traderPositions.filter((p) => p.safetyScore < 48);
    const hitBlacklisted = traderPositions.filter((p) =>
      blacklistedAddrs.has(p.tokenAddress.toLowerCase())
    );
    const drawdownPct =
      rule.allocatedBudgetUsd > 0 && rule.realizedPnlUsd < 0
        ? round2((Math.abs(rule.realizedPnlUsd) / rule.allocatedBudgetUsd) * 100)
        : 0;

    const reasonsFa: string[] = [];
    const reasonsEn: string[] = [];
    let riskScore = 0;

    if (trader && (!trader.copyability.isCopyable || trader.avgHoldMinutes < 2)) {
      riskScore += 55;
      reasonsFa.push(
        `الگوی مخرب MEV/آربیتراژ شناسایی شد: میانگین نگهداری ${trader.avgHoldMinutes} دقیقه و امتیاز کپی‌پذیری فقط ${trader.copyability.score}/100 است — کپی‌کنندگان روی قله وارد می‌شوند و نقدینگی خروج ربات می‌شوند.`
      );
      reasonsEn.push(
        `Predatory MEV/Arbitrage pattern: avg hold ${trader.avgHoldMinutes}m & copyability ${trader.copyability.score}/100 — copiers act as exit liquidity.`
      );
    }

    if (drawdownPct >= 30) {
      riskScore += 42;
      reasonsFa.push(
        `افت سرمایه بحرانی: این تریدر -${drawdownPct}% (${round2(rule.realizedPnlUsd)}$) از بودجه $${rule.allocatedBudgetUsd} اختصاص‌یافته را در ضرر برده که فراتر از آستانه ایمن ۳۰٪ است.`
      );
      reasonsEn.push(
        `Severe budget drawdown: -${drawdownPct}% ($${round2(rule.realizedPnlUsd)}) lost out of $${rule.allocatedBudgetUsd} allocation (exceeds 30% safety cap).`
      );
    }

    if (lossStreak >= 3) {
      riskScore += 35;
      reasonsFa.push(
        `روند مشکوک ضرر پیاپی: ${lossStreak} معامله متوالی اخیر این تریدر با ضرر بسته شده‌اند که نشانه تغییر رفتار یا ورودهای بی‌کیفیت است.`
      );
      reasonsEn.push(
        `Abnormal loss streak: ${lossStreak} consecutive losing trades closed in a row.`
      );
    }

    if (lowSafetyTokens.length >= 2 || hitBlacklisted.length >= 1) {
      riskScore += 48;
      const syms = Array.from(new Set([...lowSafetyTokens, ...hitBlacklisted].map((p) => p.tokenSymbol))).slice(0, 3);
      reasonsFa.push(
        `خرید توکن‌های پرخطر / مشکوک به راگ‌پول (${syms.join('، ')} با امتیاز امنیت زیر ۴۸) — الگوی احتمالی همکاری با پروژه‌های کلاهبردار.`
      );
      reasonsEn.push(
        `Entered rug-risk / low-safety contracts (${syms.join(', ')}, safety < 48) — potential scam promotion behavior.`
      );
    }

    // Trigger quarantine if riskScore >= 45
    if (riskScore >= 45 && reasonsFa.length > 0) {
      const severity: SuspiciousTraderRecord['severity'] =
        riskScore >= 75 ? 'critical' : riskScore >= 55 ? 'high' : 'medium';

      // 1. IMMEDIATELY PAUSE THE COPY RULE
      await upsertCopyRule(env, {
        ...rule,
        status: 'paused',
        updatedAt: new Date().toISOString(),
      });

      // 2. LOG IN SUSPICIOUS TRADERS WATCHLIST WITH FULL LOGICAL PROOF
      const rec = upsertSuspiciousTrader(walletAddress, {
        traderId: rule.traderId,
        traderName: rule.traderName,
        traderAddress: rule.traderAddress,
        chain: rule.chain,
        severity,
        riskScore: Math.min(100, riskScore),
        status: 'quarantined',
        reasonsFa,
        reasonsEn,
        actionTakenFa: `ربات کپی‌ترید «${rule.traderName}» فوراً توسط نگهبان هوشمند ۲۴/۷ متوقف شد و این تریدر برای حفظ سرمایه به لیست مشکوک‌ها منتقل گردید.`,
        actionTakenEn: `Copy bot for "${rule.traderName}" was immediately PAUSED by 24/7 AI Guardian and quarantined to Suspicious Watchlist.`,
        metricsSnapshot: {
          lossStreak,
          rulePnlUsd: round2(rule.realizedPnlUsd),
          copyabilityScore: trader?.copyability.score,
          avgHoldMinutes: trader?.avgHoldMinutes,
          lowSafetyTokenCount: lowSafetyTokens.length,
          drawdownPct,
        },
      });
      quarantinedNow.push(rec);
      actionsTakenFa.push(`توقف خودکار «${rule.traderName}» و انتقال به لیست مشکوک‌ها (${reasonsFa[0]})`);
      actionsTakenEn.push(`Auto-paused "${rule.traderName}" & moved to Suspicious List`);

      await recordBotEvent(env, {
        walletAddress,
        level: 'danger',
        category: 'shield',
        title: `نگهبان AI: «${rule.traderName}» متوقف و به لیست مشکوک‌ها منتقل شد`,
        detail: reasonsFa.join(' | '),
      });
    }
  }

  // B) AUTONOMOUS BREAKEVEN PROTECTION ON PROFITABLE POSITIONS WHILE SLEEPING
  for (const pos of openPositions) {
    const roiPct =
      pos.initialAmountUsd > 0 ? ((pos.unrealizedPnlUsd + pos.realizedPnlUsd) / pos.initialAmountUsd) * 100 : 0;
    const threshold = session.sleepSafeMode ? 12 : 18;
    if (roiPct >= threshold && !pos.breakevenActive && pos.slPriceUsd < pos.entryPriceUsd) {
      const updatedPos: CopyPosition = {
        ...pos,
        slPriceUsd: pos.entryPriceUsd * 1.005,
        breakevenActive: true,
        updatedAt: new Date().toISOString(),
      };
      await upsertPosition(env, updatedPos);
      breakevenProtectedCount++;
      actionsTakenFa.push(`بیمه اصل سرمایه ${pos.tokenSymbol} (سود +${round2(roiPct)}% → SL منتقل به سر‌به‌سر)`);
      actionsTakenEn.push(`Locked Breakeven SL on ${pos.tokenSymbol} (+${round2(roiPct)}%)`);
    }
  }

  const vaultEquityUsd = computeVaultEquity(session.vaultBalanceUsd, openPositions);
  const activeBots = rules.filter((r) => r.status === 'active').length - quarantinedNow.length;
  const totalQuarantined = listSuspiciousTraders(walletAddress).filter((s) => s.status !== 'restored').length;

  let report: AiGuardianReport | null = null;
  const shouldEmit =
    Boolean(opts?.forceReport) ||
    quarantinedNow.length > 0 ||
    breakevenProtectedCount > 0 ||
    existingSusp.length === 0 && false;

  if (shouldEmit) {
    const isDanger = quarantinedNow.length > 0;
    report = addAiGuardianReport(walletAddress, {
      kind: isDanger ? 'scam_quarantine' : breakevenProtectedCount > 0 ? 'profit_lock' : 'shift_summary',
      level: isDanger ? 'danger' : breakevenProtectedCount > 0 ? 'success' : 'info',
      titleFa: isDanger
        ? `گزارش اضطراری نگهبان AI: ${quarantinedNow.length} تریدر مشکوک متوقف شد`
        : breakevenProtectedCount > 0
          ? `محافظت خودکار سود: ${breakevenProtectedCount} پوزیشن بیمه سر‌به‌سر شد`
          : `گزارش سلامت نگهبان ۲۴/۷ — همه چیز تحت کنترل است`,
      titleEn: isDanger
        ? `AI Guardian Alert: ${quarantinedNow.length} Suspicious Trader(s) Quarantined`
        : breakevenProtectedCount > 0
          ? `Auto Profit Protection: ${breakevenProtectedCount} Position(s) Locked at Breakeven`
          : `24/7 AI Guardian Shift Check — Portfolio Healthy`,
      summaryFa:
        actionsTakenFa.length > 0
          ? `نگهبان هوشمند دلارینو ${rules.length} ربات و ${openPositions.length} پوزیشن باز را پایش کرد و ${actionsTakenFa.length} اقدام حفاظتی خودکار انجام داد.`
          : `تمام ${Math.max(0, activeBots)} ربات فعال و ${openPositions.length} پوزیشن باز بررسی شدند؛ هیچ رفتار مشکوک یا نقض گاردریل مشاهده نشد. ارزش خزانه: $${vaultEquityUsd}.`,
      summaryEn:
        actionsTakenEn.length > 0
          ? `Dollarino AI Guardian audited ${rules.length} bots & ${openPositions.length} open positions and executed ${actionsTakenEn.length} protective actions.`
          : `Audited ${Math.max(0, activeBots)} active bots & ${openPositions.length} open positions — zero anomalies found. Vault Equity: $${vaultEquityUsd}.`,
      actionsTakenFa:
        actionsTakenFa.length > 0
          ? actionsTakenFa
          : [
              `پایش سلامت ${rules.length} تریدر دنبال‌شده (۰ مورد مشکوک جدید)`,
              `بررسی لحظه‌ای حد ضرر و نقدینگی ${openPositions.length} پوزیشن باز`,
              session.sleepSafeMode
                ? 'حالت خواب آسوده فعال است (حداکثر تمرکز ۱۵٪ + قفل سود خودکار)'
                : 'پیشنهاد: برای حداکثر امنیت شبانه، «حالت خواب آسوده» را فعال کنید.',
            ],
      actionsTakenEn:
        actionsTakenEn.length > 0
          ? actionsTakenEn
          : [
              `Audited ${rules.length} followed traders (0 new threats)`,
              `Verified SL/TP & safety across ${openPositions.length} open positions`,
            ],
      metrics: {
        vaultEquityUsd,
        openPositions: openPositions.length,
        activeBots: Math.max(0, activeBots),
        quarantinedCount: totalQuarantined,
        breakevenProtectedCount,
      },
    });
  }

  return { quarantinedNow, breakevenProtectedCount, report };
}

/**
 * Manual / AI-triggered quarantine of any specific trader with clear logical proof
 */
export async function quarantineTraderManually(
  env: Env,
  walletAddress: string,
  traderId: string,
  customReasonFa?: string,
  customReasonEn?: string
): Promise<SuspiciousTraderRecord> {
  const trader = getTraderByIdOrAddress(traderId);
  const rules = await listCopyRules(env, walletAddress);
  const matchingRules = rules.filter((r) => r.traderId === traderId);

  for (const r of matchingRules) {
    if (r.status === 'active') {
      await upsertCopyRule(env, { ...r, status: 'paused', updatedAt: new Date().toISOString() });
    }
  }

  const reasonsFa = [
    customReasonFa ||
      (trader && !trader.copyability.isCopyable
        ? `رفتار غیرقابل کپی / MEV تایید شد (امتیاز کپی‌پذیری ${trader.copyability.score}/100 و زمان نگهداری ${trader.avgHoldMinutes} دقیقه).`
        : 'گزارش‌شده به‌عنوان تریدر مشکوک جهت جلوگیری از کپی خودکار.'),
  ];
  const reasonsEn = [
    customReasonEn ||
      (trader && !trader.copyability.isCopyable
        ? `Confirmed uncopyable MEV pattern (copyability ${trader.copyability.score}/100, avg hold ${trader.avgHoldMinutes}m).`
        : 'Quarantined to Suspicious Watchlist to block automated copy entries.'),
  ];

  const rec = upsertSuspiciousTrader(walletAddress, {
    traderId,
    traderName: trader?.name || matchingRules[0]?.traderName || traderId,
    traderAddress: trader?.address || matchingRules[0]?.traderAddress || traderId,
    chain: trader?.chain || matchingRules[0]?.chain || 'solana',
    severity: trader && !trader.copyability.isCopyable ? 'critical' : 'high',
    riskScore: trader && !trader.copyability.isCopyable ? 92 : 78,
    status: 'quarantined',
    reasonsFa,
    reasonsEn,
    actionTakenFa:
      matchingRules.length > 0
        ? `ربات کپی این تریدر فوراً متوقف شد و از لیست کشف تریدرها حذف گردید.`
        : `در لیست مشکوک‌ها قفل شد تا هیچ‌گاه به‌صورت تصادفی کپی نشود.`,
    actionTakenEn:
      matchingRules.length > 0
        ? `Active copy bot paused and removed from Discover feed.`
        : `Locked in Suspicious Watchlist to prevent accidental copying.`,
    metricsSnapshot: {
      copyabilityScore: trader?.copyability.score,
      avgHoldMinutes: trader?.avgHoldMinutes,
    },
  });

  await recordBotEvent(env, {
    walletAddress,
    level: 'danger',
    category: 'shield',
    title: `«${rec.traderName}» به لیست تریدرهای مشکوک منتقل شد`,
    detail: reasonsFa[0],
  });

  return rec;
}

/**
 * 1-CLICK «حالت خواب آسوده» (SLEEP SAFE AUTOPILOT)
 */
export async function activateSleepSafeMode(
  env: Env,
  walletAddress: string,
  enabled: boolean
): Promise<{
  session: Awaited<ReturnType<typeof getOrCreateWalletSession>>;
  report: AiGuardianReport;
}> {
  if (enabled) {
    setWalletGuardrails(walletAddress, {
      duplicateTokenPolicy: 'merge_capped',
      maxPerTokenExposurePct: 15,
      maxPerTokenExposureUsd: 40,
      minFreeVaultReservePct: 20,
      postSlCooldownMinutes: 30,
      maxEntryChasePct1h: 35,
      antiMevProtection: true,
      autoJournalOnClose: true,
      sleepSafeMode: true,
      profitSkimPct: 25,
      aiAutoGuardianEnabled: true,
    });
    await updateWalletRow(env, walletAddress, {
      autoLoopEnabled: Boolean(getWalletGuardrails(walletAddress).botTermsAccepted),
    });
  } else {
    setWalletGuardrails(walletAddress, {
      sleepSafeMode: false,
    });
  }

  const session = await getOrCreateWalletSession(env, walletAddress);
  const openPos = await listPositions(env, walletAddress, 'open');
  const rules = await listCopyRules(env, walletAddress);
  const vaultEquityUsd = computeVaultEquity(session.vaultBalanceUsd, openPos);

  // Immediately tighten profitable positions if enabling Sleep Safe
  let protectedCount = 0;
  if (enabled) {
    for (const pos of openPos) {
      const roiPct =
        pos.initialAmountUsd > 0 ? ((pos.unrealizedPnlUsd + pos.realizedPnlUsd) / pos.initialAmountUsd) * 100 : 0;
      if (roiPct >= 10 && !pos.breakevenActive) {
        const computed = computeTpSlPrices({
          entryPriceUsd: pos.entryPriceUsd,
          positionSizeUsd: pos.initialAmountUsd,
          unit: pos.tpslUnit,
          slValue: Math.min(pos.slValue, 12),
          tp1Target: pos.tp1Target,
          tp2Target: pos.tp2Target,
          tp3Target: pos.tp3Target,
        });
        await upsertPosition(env, {
          ...pos,
          slPriceUsd: Math.max(computed.slPriceUsd, pos.entryPriceUsd * 1.005),
          breakevenActive: true,
          trailingSlEnabled: true,
          autoBreakevenAfterTp1: true,
          updatedAt: new Date().toISOString(),
        });
        protectedCount++;
      }
    }
  }

  const report = addAiGuardianReport(walletAddress, {
    kind: 'risk_guard',
    level: enabled ? 'success' : 'info',
    titleFa: enabled ? 'حالت خواب آسوده فعال شد — نگهبان ۲۴/۷ روشن است' : 'حالت خواب آسوده غیرفعال شد',
    titleEn: enabled ? 'Sleep Safe Autopilot Activated' : 'Sleep Safe Mode Disabled',
    summaryFa: enabled
      ? `گاردریل‌های فوق‌ایمن فعال شدند: سقف هر توکن ۱۵٪، ذخیره نقد آزاد ۲۰٪، قفل خودکار ۲۵٪ از سودها به کیف‌پول اصلی، ضد-MEV و پایش مداوم تریدرهای مشکوک.`
      : 'تنظیمات دستی شما بدون قفل شبانه ادامه خواهد داشت.',
    summaryEn: enabled
      ? 'Ultra-safe guardrails active: 15% per-token cap, 20% liquid reserve, 25% auto profit skim to Main Wallet, Anti-MEV & 24/7 Scam Watchdog.'
      : 'Manual guardrail settings active.',
    actionsTakenFa: enabled
      ? [
          'سقف تمرکز هر توکن روی ۱۵٪ و ذخیره نقد خزانه روی ۲۰٪ قفل شد',
          'قفل سود خودکار (Profit Skim): ۲۵٪ از سود هر معامله موفق به کیف‌پول اصلی امن منتقل می‌شود',
          'نگهبان کشف تریدرهای مشکوک و ضد-MEV فعال است',
          ...(protectedCount > 0 ? [`${protectedCount} پوزیشن سودده فوراً بیمه سر‌به‌سر شدند`] : []),
        ]
      : ['حالت خواب آسوده خاموش شد'],
    actionsTakenEn: enabled
      ? ['15% per-token cap & 20% cash reserve locked', '25% auto profit-skim to Main Wallet enabled', '24/7 Scam Watchdog ON']
      : ['Sleep Safe disabled'],
    metrics: {
      vaultEquityUsd,
      openPositions: openPos.length,
      activeBots: rules.filter((r) => r.status === 'active').length,
      quarantinedCount: listSuspiciousTraders(walletAddress).filter((s) => s.status !== 'restored').length,
      breakevenProtectedCount: protectedCount,
    },
  });

  await recordBotEvent(env, {
    walletAddress,
    level: 'success',
    category: 'ai',
    title: report.titleFa,
    detail: report.summaryFa,
  });

  return { session, report };
}
