import {
  round2,
  type AiChatMessage,
  type AiExecutableAction,
  type AiPortfolioBriefing,
  type ChainId,
  type CopyPosition,
  type CopyRule,
  type DexMemeToken,
  type TradingJournalEntry,
  type UserAiModelConfig,
  type WalletGuardrails,
  type WalletSessionState,
} from '@dollarino/core';
import type { Env } from '../env.js';
import { getPlatformSettings } from '../db/platform-store.js';
import {
  buildAdaptiveAiContextPrompt,
  getAiLearningTelemetryForUser,
  recordUserAiInteraction,
} from './ai-learning-engine.js';
import { DEMO_WALLET_ADDRESS_LOWER } from './wallet-auth.js';
import {
  addJournalEntry,
  getAiSession,
  getCompoundPlanState,
  getWalletGuardrails,
  getWalletSessionState,
  listBlockedThreats,
  listCopyRules,
  listJournalEntries,
  listPositions,
  listSecurityItems,
  listUserAiConfigs,
  makeId,
  recordBotEvent,
  setWalletGuardrails,
  upsertAiSession,
  upsertSecurityItem,
} from '../db/store.js';
import {
  createOrUpdateCopyRule,
  manualClosePosition,
  openQuickScalpPosition,
  updateOpenPositionTpSl,
} from './copy-engine.js';
import { fetchLiveMemeRadar } from './dexscreener.js';
import { scanTokenSecurity } from './security-shield.js';
import { activateSleepSafeMode, quarantineTraderManually } from './ai-guardian.js';
import { filterSmartTraders } from './traders.js';

function fmtSignedUsd(val: number): string {
  const n = Math.round(val * 100) / 100;
  return `${n >= 0 ? '+' : '-'}$${Math.abs(n).toFixed(2)}`;
}

export const DOLLARINO_CREATOR = {
  nameFa: 'آوید کیا',
  nameEn: 'Avid Kiya',
  telegram: '@avidkiya',
  instagram: '@avid_kiya',
  twitter: '@avid_kiya',
};

export const BUILTIN_COWORKER_MODEL: UserAiModelConfig = {
  id: 'dollarino-coworker-quant',
  provider: 'builtin',
  label: 'همکار هوشمند کوانت دلارینو (Built-in Pro)',
  model: 'dollarino-coworker-v2',
  enabled: true,
  supportsVision: true,
  isBuiltin: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

export interface LiveWalletSnapshot {
  session: WalletSessionState;
  guardrails: WalletGuardrails;
  rules: CopyRule[];
  openPositions: CopyPosition[];
  closedPositions: CopyPosition[];
  totalEquityUsd: number;
  vaultEquityUsd: number;
  winRatePct: number;
  profitFactor: number;
  totalRealizedUsd: number;
  totalUnrealizedUsd: number;
  concentratedTokens: Array<{ symbol: string; chain: ChainId; exposureUsd: number; exposurePct: number; count: number }>;
  riskyPositions: CopyPosition[];
  profitPositionsEligibleForBe: CopyPosition[];
  blockedThreatsCount: number;
  securityListsCount: number;
  journalEntries: TradingJournalEntry[];
  disciplineAvg: number;
  hotRadarTokens: DexMemeToken[];
}

export async function buildLiveWalletSnapshot(env: Env, walletAddress: string, includeRadar = true): Promise<LiveWalletSnapshot> {
  const session = await getWalletSessionState(env, walletAddress);
  const guardrails = getWalletGuardrails(walletAddress);
  const [rules, positions, radarRes] = await Promise.all([
    listCopyRules(env, walletAddress),
    listPositions(env, walletAddress),
    includeRadar ? fetchLiveMemeRadar({ tab: 'trending' }).catch(() => ({ tokens: [] as DexMemeToken[] })) : Promise.resolve({ tokens: [] as DexMemeToken[] }),
  ]);

  const openPositions = positions.filter((p) => p.status === 'open');
  const closedPositions = positions.filter((p) => p.status === 'closed');
  const totalUnrealizedUsd = round2(openPositions.reduce((s, p) => s + p.unrealizedPnlUsd, 0));
  const totalRealizedUsd = round2(positions.reduce((s, p) => s + p.realizedPnlUsd, 0));
  const vaultEquityUsd = round2(session.vaultBalanceUsd + session.inPositionsUsd + totalUnrealizedUsd);
  const totalEquityUsd = round2(session.mainWalletBalanceUsd + vaultEquityUsd);

  const wins = closedPositions.filter((p) => p.realizedPnlUsd > 0);
  const losses = closedPositions.filter((p) => p.realizedPnlUsd < 0);
  const winRatePct = closedPositions.length > 0 ? round2((wins.length / closedPositions.length) * 100) : 0;
  const grossWin = wins.reduce((s, p) => s + p.realizedPnlUsd, 0);
  const grossLoss = Math.abs(losses.reduce((s, p) => s + p.realizedPnlUsd, 0));
  const profitFactor = grossLoss > 0 ? round2(grossWin / grossLoss) : grossWin > 0 ? 9.9 : 0;

  // Token concentration across all open positions
  const byToken = new Map<string, { symbol: string; chain: ChainId; exposureUsd: number; count: number }>();
  for (const p of openPositions) {
    const key = `${p.chain}:${p.tokenSymbol.toUpperCase()}`;
    const cur = byToken.get(key) || { symbol: p.tokenSymbol, chain: p.chain, exposureUsd: 0, count: 0 };
    cur.exposureUsd = round2(cur.exposureUsd + p.remainingAmountUsd);
    cur.count += 1;
    byToken.set(key, cur);
  }
  const denom = Math.max(1, vaultEquityUsd);
  const concentratedTokens = Array.from(byToken.values())
    .map((x) => ({ ...x, exposurePct: round2((x.exposureUsd / denom) * 100) }))
    .sort((a, b) => b.exposureUsd - a.exposureUsd);

  const riskyPositions = openPositions.filter((p) => {
    const pnlPct = p.entryPriceUsd > 0 ? ((p.currentPriceUsd - p.entryPriceUsd) / p.entryPriceUsd) * 100 : 0;
    return pnlPct <= -10 || p.safetyScore < 65;
  });

  const profitPositionsEligibleForBe = openPositions.filter((p) => {
    const pnlPct = p.entryPriceUsd > 0 ? ((p.currentPriceUsd - p.entryPriceUsd) / p.entryPriceUsd) * 100 : 0;
    return pnlPct >= 8 && !p.breakevenActive && p.slPriceUsd < p.entryPriceUsd;
  });

  const journalEntries = listJournalEntries(walletAddress, 50);
  const disciplineAvg =
    journalEntries.length > 0
      ? Math.round(journalEntries.reduce((s, j) => s + j.disciplineScore, 0) / journalEntries.length)
      : 82;

  return {
    session,
    guardrails,
    rules,
    openPositions,
    closedPositions,
    totalEquityUsd,
    vaultEquityUsd,
    winRatePct,
    profitFactor,
    totalRealizedUsd,
    totalUnrealizedUsd,
    concentratedTokens,
    riskyPositions,
    profitPositionsEligibleForBe,
    blockedThreatsCount: listBlockedThreats(walletAddress, 100).length,
    securityListsCount: listSecurityItems(walletAddress).length,
    journalEntries,
    disciplineAvg,
    hotRadarTokens: (radarRes.tokens || []).slice(0, 8),
  };
}

export async function generatePortfolioBriefing(env: Env, walletAddress: string): Promise<AiPortfolioBriefing> {
  const snap = await buildLiveWalletSnapshot(env, walletAddress, false);
  let score = 92;
  const alerts: AiPortfolioBriefing['alerts'] = [];
  const checklistFa: string[] = [];
  const checklistEn: string[] = [];

  if (snap.session.killSwitchEngaged) {
    score -= 35;
    alerts.push({
      level: 'danger',
      titleFa: 'توقف اضطراری (Kill Switch) فعال است',
      titleEn: 'Kill Switch is Active',
      detailFa: 'ربات ۲۴/۷ و نشست ابری متوقف هستند. پس از بررسی بازار از بخش تنظیمات می‌توانید نشست را بازنشانی کنید.',
      detailEn: '24/7 bot and cloud session key are paused. Reset from Settings when ready.',
    });
  }

  const topTok = snap.concentratedTokens[0];
  if (topTok && topTok.exposurePct > snap.guardrails.maxPerTokenExposurePct) {
    score -= 18;
    alerts.push({
      level: 'warn',
      titleFa: `تمرکز بالا روی ${topTok.symbol} (${topTok.exposurePct}%)`,
      titleEn: `High Concentration in ${topTok.symbol} (${topTok.exposurePct}%)`,
      detailFa: `مبلغ $${topTok.exposureUsd} روی ${topTok.symbol} باز است که از سقف ${snap.guardrails.maxPerTokenExposurePct}% بیشتر شده است.`,
      detailEn: `$${topTok.exposureUsd} is exposed to ${topTok.symbol}, exceeding your ${snap.guardrails.maxPerTokenExposurePct}% cap.`,
    });
    checklistFa.push(`بخشی از پوزیشن ${topTok.symbol} را سبک کن یا حد ضرر آن را به نقطه ورود (ریسک‌فری) منتقل کن.`);
    checklistEn.push(`Trim ${topTok.symbol} exposure or move its stop-loss to breakeven.`);
  }

  if (snap.guardrails.duplicateTokenPolicy === 'separate' && snap.rules.filter((r) => r.status === 'active').length >= 3) {
    score -= 10;
    alerts.push({
      level: 'warn',
      titleFa: 'ریسک همپوشانی چند تریدر در حالت «جداگانه»',
      titleEn: 'Multi-Trader Overlap Risk in Separate Mode',
      detailFa: 'با چند ربات فعال، پیشنهاد می‌کنم سیاست همپوشانی را روی «ادغام هوشمند با سقف» بگذاری تا یک توکن چندبار خرید نشود.',
      detailEn: 'With multiple active bots, switch overlap policy to Smart Confluence Merge to avoid duplicate buys.',
    });
  }

  if (snap.riskyPositions.length > 0) {
    score -= Math.min(24, snap.riskyPositions.length * 8);
    alerts.push({
      level: 'danger',
      titleFa: `${snap.riskyPositions.length} پوزیشن باز در ناحیه پرریسک`,
      titleEn: `${snap.riskyPositions.length} Open Position(s) in High-Risk Zone`,
      detailFa: `توکن‌های ${snap.riskyPositions.map((p) => p.tokenSymbol).join('، ')} افت بالای ۱۰٪ یا امتیاز امنیتی زیر ۶۵ دارند.`,
      detailEn: `${snap.riskyPositions.map((p) => p.tokenSymbol).join(', ')} are down >10% or below 65 safety score.`,
    });
    checklistFa.push(`پوزیشن‌های پرریسک (${snap.riskyPositions.map((p) => p.tokenSymbol).join('، ')}) را بررسی یا ببند.`);
    checklistEn.push(`Review or close high-risk positions (${snap.riskyPositions.map((p) => p.tokenSymbol).join(', ')}).`);
  }

  if (snap.profitPositionsEligibleForBe.length > 0) {
    alerts.push({
      level: 'info',
      titleFa: `${snap.profitPositionsEligibleForBe.length} معامله در سود آماده ریسک‌فری (Breakeven)`,
      titleEn: `${snap.profitPositionsEligibleForBe.length} Profitable Trade(s) Ready for Breakeven`,
      detailFa: `${snap.profitPositionsEligibleForBe.map((p) => p.tokenSymbol).join('، ')} بالای +۸٪ سود دارند — می‌توانی با ۱ کلیک SL را به نقطه ورود بیاوری.`,
      detailEn: `${snap.profitPositionsEligibleForBe.map((p) => p.tokenSymbol).join(', ')} are up >8% — lock SL at breakeven in 1 click.`,
    });
    checklistFa.push(`حد ضرر ${snap.profitPositionsEligibleForBe[0]!.tokenSymbol} را ریسک‌فری (Breakeven) کن.`);
    checklistEn.push(`Move SL on ${snap.profitPositionsEligibleForBe[0]!.tokenSymbol} to breakeven.`);
  }

  const freeRatio = snap.vaultEquityUsd > 0 ? round2((snap.session.vaultBalanceUsd / snap.vaultEquityUsd) * 100) : 100;
  if (freeRatio < snap.guardrails.minFreeVaultReservePct && snap.openPositions.length > 0) {
    score -= 12;
    alerts.push({
      level: 'warn',
      titleFa: `نقدینگی آزاد خزانه پایین است (${freeRatio}%)`,
      titleEn: `Low Free Vault Liquidity (${freeRatio}%)`,
      detailFa: `فقط $${snap.session.vaultBalanceUsd} نقد آزاد در خزانه مانده است. برای شکار فرصت‌های جدید حداقل ${snap.guardrails.minFreeVaultReservePct}% نقد نگه دار.`,
      detailEn: `Only $${snap.session.vaultBalanceUsd} free liquidity left in Vault. Keep at least ${snap.guardrails.minFreeVaultReservePct}% cash.`,
    });
  }

  if (checklistFa.length === 0) {
    checklistFa.push(
      snap.rules.filter((r) => r.status === 'active').length === 0
        ? 'هنوز ربات کپی‌ترید فعالی نداری — از منوی «تریدرها» ۲ تا ۳ نهنگ با امتیاز Copyability بالای ۸۰ انتخاب کن.'
        : 'ساختار مدیریت ریسک و تنوع خزانه سالم است؛ فقط روزانه یک بار ژورنال هوشمندت را ثبت و مرور کن.'
    );
    checklistEn.push(
      snap.rules.filter((r) => r.status === 'active').length === 0
        ? 'No active copy bots yet — follow 2–3 high-copyability whales from the Traders tab.'
        : 'Risk structure looks healthy — keep logging your daily AI Trading Journal.'
    );
  }
  checklistFa.push('قبل از اسکلپ دستی، توکن را در «سپر ضداسکم» چک کن یا آدرسش را همینجا در چت بفرست تا فوری اسکن کنم.');
  checklistEn.push('Before manual scalping, run tokens through Anti-Rug Shield or paste the contract right here.');

  score = Math.max(15, Math.min(99, score));
  const riskGrade: AiPortfolioBriefing['riskGrade'] =
    score >= 82 ? 'low' : score >= 65 ? 'moderate' : score >= 45 ? 'elevated' : 'critical';

  let headlineFa =
    riskGrade === 'low'
      ? `سلامت پورتفولیو عالی است (${score}/100) — مدیریت ریسک تحت کنترل`
      : riskGrade === 'moderate'
        ? `سلامت پورتفولیو متعادل (${score}/100) — ${alerts.length} نکته قابل بهبود`
        : `هشدار مدیریت ریسک (${score}/100) — نیاز به اقدام فوری`;
  let headlineEn =
    riskGrade === 'low'
      ? `Portfolio Health Strong (${score}/100) — Risk Under Control`
      : riskGrade === 'moderate'
        ? `Portfolio Balanced (${score}/100) — ${alerts.length} Item(s) to Optimize`
        : `Risk Warning (${score}/100) — Immediate Action Recommended`;

  const extBrief = await callGlobalExternalAi(walletAddress, {
    systemPrompt:
      'You are Dollarino Portfolio Risk AI. Reply in one crisp Persian sentence summarizing portfolio health and immediate top priority based on these numbers.',
    userPrompt: `Health=${score}/100, VaultEquity=$${snap.vaultEquityUsd}, Open=${snap.openPositions.length}, Realized=$${snap.totalRealizedUsd}, Unrealized=$${snap.totalUnrealizedUsd}, Risky=${snap.riskyPositions.length}.`,
  });
  if (extBrief.used) {
    if (extBrief.error) {
      headlineFa = `خطا در AI اختصاصی (${extBrief.modelLabel}): ${extBrief.error}`;
      headlineEn = `Exclusive AI Error (${extBrief.modelLabel}): ${extBrief.error}`;
    } else if (extBrief.text) {
      headlineFa = `[${extBrief.modelLabel}] ${extBrief.text.slice(0, 220)}`;
      headlineEn = `[${extBrief.modelLabel}] ${extBrief.text.slice(0, 220)}`;
    }
  }

  return {
    healthScore: score,
    riskGrade,
    headlineFa,
    headlineEn,
    alerts,
    checklistFa: checklistFa.slice(0, 3),
    checklistEn: checklistEn.slice(0, 3),
    topConcentratedToken: topTok ? { symbol: topTok.symbol, exposurePct: topTok.exposurePct, exposureUsd: topTok.exposureUsd } : undefined,
    disciplineScoreAvg: snap.disciplineAvg,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Generates a deep, human-coworker Daily/Session Trading Journal review and persists it!
 */
export async function generateAiJournalReview(
  env: Env,
  walletAddress: string,
  opts?: { lang?: 'fa' | 'en'; customNote?: string }
): Promise<TradingJournalEntry> {
  const snap = await buildLiveWalletSnapshot(env, walletAddress, false);
  const isEn = opts?.lang === 'en';
  const totalTrades = snap.closedPositions.length;
  const openCount = snap.openPositions.length;
  const totalNet = round2(snap.totalRealizedUsd + snap.totalUnrealizedUsd);

  // Best & worst trader attribution
  const traderStats = new Map<string, { name: string; pnl: number; count: number }>();
  for (const p of [...snap.closedPositions, ...snap.openPositions]) {
    const name = p.traderName || (p.source === 'quick_scalp' ? 'Quick Scalp' : 'Copy Bot');
    const cur = traderStats.get(name) || { name, pnl: 0, count: 0 };
    cur.pnl = round2(cur.pnl + p.realizedPnlUsd + (p.status === 'open' ? p.unrealizedPnlUsd : 0));
    cur.count += 1;
    traderStats.set(name, cur);
  }
  const rankedTraders = Array.from(traderStats.values()).sort((a, b) => b.pnl - a.pnl);
  const bestTrader = rankedTraders[0];
  const worstTrader = rankedTraders.length > 1 ? rankedTraders[rankedTraders.length - 1] : undefined;

  const strengths: string[] = [];
  const mistakes: string[] = [];
  const actionPlan: string[] = [];

  if (snap.winRatePct >= 55 && totalTrades > 0) {
    strengths.push(
      isEn
        ? `Strong Win Rate of ${snap.winRatePct}% across ${totalTrades} closed trades (Profit Factor ${snap.profitFactor}).`
        : `نرخ برد عالی ${snap.winRatePct}% در ${totalTrades} معامله بسته‌شده (فاکتور سود ${snap.profitFactor}).`
    );
  }
  if (snap.guardrails.duplicateTokenPolicy !== 'separate') {
    strengths.push(
      isEn
        ? `Overlap guard (${snap.guardrails.duplicateTokenPolicy}) protected your vault from duplicate multi-trader pileups.`
        : `قانون هوشمند همپوشانی (${snap.guardrails.duplicateTokenPolicy === 'merge_capped' ? 'ادغام با سقف' : 'فقط اولین ورود'}) جلوی خریدهای تکراری را گرفت.`
    );
  }
  if (bestTrader && bestTrader.pnl > 0) {
    strengths.push(
      isEn
        ? `Top contributor: ${bestTrader.name} (+$${bestTrader.pnl} over ${bestTrader.count} trades).`
        : `بهترین عملکرد از آنِ ${bestTrader.name} با سود +$${bestTrader.pnl} در ${bestTrader.count} معامله بوده است.`
    );
  }
  if (snap.blockedThreatsCount > 0) {
    strengths.push(
      isEn
        ? `Anti-Rug Shield blocked ${snap.blockedThreatsCount} risky/honeypot signals automatically.`
        : `سپر ضداسکم تا الان ${snap.blockedThreatsCount} سیگنال مشکوک/هانی‌پات را قبل از خرید مسدود کرده است.`
    );
  }
  if (strengths.length === 0) {
    strengths.push(
      isEn
        ? 'Isolated Smart Vault keeps your main wallet completely safe while running 24/7 strategies.'
        : 'ساختار خزانه ایزوله و قوانین ریسک ۲۴/۷ از دارایی کیف‌پول اصلی محافظت کامل می‌کنند.'
    );
  }

  if (snap.riskyPositions.length > 0) {
    mistakes.push(
      isEn
        ? `${snap.riskyPositions.length} open positions (${snap.riskyPositions.map((p) => p.tokenSymbol).join(', ')}) are currently deep in drawdown or below safety threshold.`
        : `${snap.riskyPositions.length} پوزیشن باز (${snap.riskyPositions.map((p) => p.tokenSymbol).join('، ')}) در ضرر بالای ۱۰٪ یا امتیاز امنیتی پایین هستند.`
    );
  }
  if (worstTrader && worstTrader.pnl < -5) {
    mistakes.push(
      isEn
        ? `${worstTrader.name} dragged performance down ($${worstTrader.pnl}). Consider tightening budget or pausing.`
        : `${worstTrader.name} باعث افت عملکرد شده ($${worstTrader.pnl}) — بهتر است بودجه‌اش را کاهش دهی یا موقتاً متوقفش کنی.`
    );
  }
  if (snap.concentratedTokens[0] && snap.concentratedTokens[0].exposurePct > snap.guardrails.maxPerTokenExposurePct) {
    mistakes.push(
      isEn
        ? `Over-concentration in ${snap.concentratedTokens[0].symbol} (${snap.concentratedTokens[0].exposurePct}% of vault).`
        : `تمرکز بیش‌ازحد روی ${snap.concentratedTokens[0].symbol} (${snap.concentratedTokens[0].exposurePct}% از کل خزانه).`
    );
  }
  if (mistakes.length === 0) {
    mistakes.push(
      isEn
        ? 'No major risk violations detected in this session. Stay disciplined and avoid FOMO entries.'
        : 'خطای بحرانی در مدیریت سرمایه این جلسه دیده نشد — همین انضباط را حفظ کن و از ورودهای احساسی (FOMO) دوری کن.'
    );
  }

  actionPlan.push(
    isEn
      ? `Keep max per-token exposure <= ${snap.guardrails.maxPerTokenExposurePct}% and post-SL cooldown >= ${snap.guardrails.postSlCooldownMinutes}m.`
      : `سقف تمرکز هر توکن را روی حداکثر ${snap.guardrails.maxPerTokenExposurePct}% و دوره تنفس پس از استاپ‌لاس را روی ${snap.guardrails.postSlCooldownMinutes} دقیقه حفظ کن.`
  );
  if (snap.profitPositionsEligibleForBe.length > 0) {
    actionPlan.push(
      isEn
        ? `Lock Breakeven SL on ${snap.profitPositionsEligibleForBe.map((p) => p.tokenSymbol).join(', ')} to protect floating profit.`
        : `حد ضرر معاملات در سود (${snap.profitPositionsEligibleForBe.map((p) => p.tokenSymbol).join('، ')}) را به نقطه ورود (ریسک‌فری) منتقل کن.`
    );
  } else {
    actionPlan.push(
      isEn
        ? 'Review your top 3 whales weekly and rotate out any trader whose 7-day copyability drops below 70.'
        : 'هفته‌ای یک‌بار عملکرد تریدرهای دنبال‌شده را بازبینی کن و هر تریدری که کپی‌پذیری آن زیر ۷۰ آمد را جایگزین کن.'
    );
  }

  const disciplineScore = Math.max(
    45,
    Math.min(
      98,
      82 +
        (totalNet >= 0 ? 8 : -8) -
        snap.riskyPositions.length * 5 +
        (snap.guardrails.duplicateTokenPolicy !== 'separate' ? 5 : -4)
    )
  );

  let summary = isEn
    ? `Vault Equity $${snap.vaultEquityUsd} | Net PnL ${fmtSignedUsd(totalNet)} | Open: ${openCount}, Closed: ${totalTrades} (WR ${snap.winRatePct}%) | Discipline ${disciplineScore}/100.`
    : `ارزش خزانه $${snap.vaultEquityUsd} | سود/زیان خالص ${fmtSignedUsd(totalNet)} | ${openCount} پوزیشن باز و ${totalTrades} بسته (نرخ برد ${snap.winRatePct}%) | نمره انضباط معاملاتی: ${disciplineScore}/100.`;

  const extJournal = await callGlobalExternalAi(walletAddress, {
    systemPrompt: isEn
      ? 'You are Dollarino Trading Psychology & Performance Coach. Write a crisp 3-sentence English daily trading journal review based on this wallet telemetry.'
      : 'تو کوچ ژورنال معاملاتی و روانشناسی ترید دلارینو هستی. در ۳ جمله فارسی دقیق و کاربردی خلاصه ژورنال امروز معامله‌گر را بر اساس داده‌های زیر بنویس.',
    userPrompt: `VaultEquity=$${snap.vaultEquityUsd}, NetPnL=${fmtSignedUsd(totalNet)}, Open=${openCount}, Closed=${totalTrades}, WinRate=${snap.winRatePct}%, Discipline=${disciplineScore}/100, CustomNote=${opts?.customNote || 'none'}.`,
  });
  if (extJournal.used) {
    summary = extJournal.error
      ? `${extJournal.error}`
      : `[${extJournal.modelLabel}] ${extJournal.text || summary}`;
  }

  const dateLabel = new Date().toISOString().slice(0, 10);
  const entry = addJournalEntry(walletAddress, {
    type: 'daily_review',
    title: isEn
      ? `AI Coworker Daily Review — ${dateLabel}`
      : `ژورنال و جمع‌بندی هوشمند همکار AI — ${dateLabel}`,
    summary,
    mood: totalNet > 0 ? 'focused' : totalNet < -15 ? 'fearful' : 'calm',
    disciplineScore,
    pnlUsd: totalNet,
    roiPct: snap.vaultEquityUsd > 0 ? round2((totalNet / Math.max(1, snap.vaultEquityUsd)) * 100) : 0,
    mistakes,
    strengths,
    actionPlan,
    tags: [isEn ? 'daily-review' : 'جمع‌بندی-روزانه', isEn ? 'ai-coach' : 'کوچینگ-هوشمند'],
    userNote: opts?.customNote?.trim() || undefined,
    aiGenerated: true,
  });

  await recordBotEvent(env, {
    walletAddress,
    level: 'info',
    category: 'journal',
    title: 'ژورنال هوشمند روزانه توسط همکار AI ثبت شد',
    detail: `نمره انضباط ${disciplineScore}/100 | سود/زیان خالص: ${fmtSignedUsd(totalNet)}`,
    pnlUsd: totalNet,
    latencyMs: 18,
  });

  return entry;
}

function buildSystemPrompt(snap: LiveWalletSnapshot, activeTab: string | undefined, isEn: boolean, hasImage: boolean): string {
  const openLines =
    snap.openPositions.length === 0
      ? 'None'
      : snap.openPositions
          .slice(0, 12)
          .map((p) => {
            const pct = p.entryPriceUsd > 0 ? round2(((p.currentPriceUsd - p.entryPriceUsd) / p.entryPriceUsd) * 100) : 0;
            return `- [${p.id}] ${p.tokenSymbol} (${p.chain}) | size=$${p.remainingAmountUsd} | entry=$${p.entryPriceUsd} | now=$${p.currentPriceUsd} (${pct >= 0 ? '+' : ''}${pct}%) | SL=$${p.slPriceUsd} | safety=${p.safetyScore}/100 | confluence=${p.confluenceCount || 1} | trader=${p.traderName || p.source}`;
          })
          .join('\n');

  const ruleLines =
    snap.rules.length === 0
      ? 'None'
      : snap.rules
          .slice(0, 10)
          .map(
            (r) =>
              `- ${r.traderName} (${r.chain}, ${r.status}): budget $${r.spentBudgetUsd}/$${r.allocatedBudgetUsd}, SL=${r.slValue}${r.tpslUnit === 'percent' ? '%' : '$'}, realized=$${r.realizedPnlUsd}`
          )
          .join('\n');

  const radarLines = snap.hotRadarTokens
    .slice(0, 5)
    .map(
      (t) =>
        `- ${t.symbol} (${t.chain}): price=$${t.priceUsd}, 1h=${t.priceChange1h}%, 24h=${t.priceChange24h}%, liq=$${Math.round(t.liquidityUsd)}, safety=${t.safetyScore}/100, alpha=${t.alphaScore}`
    )
    .join('\n');

  const journalLines = snap.journalEntries
    .slice(0, 4)
    .map((j) => `- ${j.createdAt.slice(0, 10)} [${j.mood}, score=${j.disciplineScore}]: ${j.title} — ${j.summary}`)
    .join('\n');

  const contextBlock = `
LIVE WALLET CONTEXT (REAL-TIME):
- Active Tab: ${activeTab || 'wallet'}
- Mode: ${snap.session.executionMode.toUpperCase()} | 24/7 Bot: ${snap.session.autoLoopEnabled ? 'ON' : 'OFF'} | KillSwitch: ${snap.session.killSwitchEngaged ? 'ENGAGED' : 'OFF'}
- Total Equity: $${snap.totalEquityUsd} (Main Wallet: $${snap.session.mainWalletBalanceUsd}, Vault Free: $${snap.session.vaultBalanceUsd}, In Positions: $${snap.session.inPositionsUsd})
- Realized PnL: $${snap.totalRealizedUsd} | Unrealized PnL: $${snap.totalUnrealizedUsd} | Closed Trades: ${snap.closedPositions.length} | Win Rate: ${snap.winRatePct}% | Profit Factor: ${snap.profitFactor}
- Guardrails: overlapPolicy=${snap.guardrails.duplicateTokenPolicy}, maxPerToken=${snap.guardrails.maxPerTokenExposurePct}%/$${snap.guardrails.maxPerTokenExposureUsd}, maxOpenPos=${snap.guardrails.maxTotalOpenPositions}, minFreeReserve=${snap.guardrails.minFreeVaultReservePct}%, postSlCooldown=${snap.guardrails.postSlCooldownMinutes}m, dailyLossLimit=$${snap.guardrails.dailyLossLimitUsd}, autoJournal=${snap.guardrails.autoJournalOnClose}
- Compound Profit Plan: ${(() => {
    const cp = getCompoundPlanState(snap.session.walletAddress);
    return `enabled=${cp.config.enabled ? 'ON' : 'OFF'}, status=${cp.status}, regime=${cp.marketRegime}, equity=$${cp.currentEquityUsd}, active20=$${cp.activeCapitalUsd}, reserve80=$${cp.reserveCapitalUsd}, dailyTarget=+${cp.config.dailyTargetPct}%, todayPnl=${cp.todayNetPnlPct}%, recoveryDebt=$${cp.recoveryDebtUsd}, aiAutopilot=${cp.config.aiAutopilotAllowed ? 'USER_APPROVED_ON' : 'OFF'}`;
  })()}
- Open Positions (${snap.openPositions.length}):
${openLines}
- Copy Rules (${snap.rules.length}):
${ruleLines}
- Hot DexScreener Radar:
${radarLines || 'Loading'}
- Recent Trading Journal (avg discipline ${snap.disciplineAvg}/100):
${journalLines || 'No entries yet'}

${buildAdaptiveAiContextPrompt(snap.session.walletAddress, isEn ? 'en' : 'fa')}
`;

  if (isEn) {
    return (
      `You are **Dollarino AI Coworker**, a senior human-like crypto trading partner, risk manager, and performance coach built into Dollarino Wallet (created by **Avid Kiya / آوید کیا**, Telegram @avidkiya, Instagram/X @avid_kiya).\n` +
      `Act like an intelligent, proactive human trading coworker: concise, sharp, empathetic, structured, and grounded in the LIVE WALLET CONTEXT below.\n` +
      `- Help with portfolio audits, multi-trader overlap & concentration risk, TP/SL optimization, DexScreener token hunting, GoPlus/RugCheck security analysis, psychology coaching, and Trading Journal writing.\n` +
      (hasImage ? `- A chart/screenshot is attached! Inspect candles, trend, S/R levels, structure, and give a clear Entry, SL, TP1/TP2/TP3 setup.\n` : '') +
      `- Never guarantee profits; always protect capital.\n` +
      contextBlock
    );
  }

  return (
    `تو **همکار هوشمند دلارینو (Dollarino AI Coworker)** هستی؛ در حد یک همکار انسان حرفه‌ای، تحلیلگر ارشد کریپتو، مدیر ریسک و کوچ ژورنال‌نویسی در کنار کاربر در کیف‌پول دلارینو.\n` +
    `سازنده و بنیان‌گذار دلارینو: **آوید کیا (Avid Kiya)** — تلگرام @avidkiya | اینستاگرام و توییتر @avid_kiya.\n` +
    `رفتار تو:\n` +
    `۱. صمیمی، دقیق، حرفه‌ای و مثل یک همکار معامله‌گر واقعی به فارسی روان صحبت کن — فقط کلی‌گویی نکن، مستقیم با اعداد واقعی کیف‌پول، پوزیشن‌های باز، تریدرها، رادار دکس و ژورنال کاربر تحلیل بده.\n` +
    `۲. به کاربر کمک کن تصمیم‌های منطقی‌تر بگیرد: بررسی ریسک تمرکز و همپوشانی تریدرها، بهینه‌سازی SL/TP، ریسک‌فری کردن معاملات در سود، شکار فرصت‌های امن رادار دکس، اسکن امنیتی ضداسکم و نوشتن ژورنال معاملاتی و کوچینگ روانشناسی ترید.\n` +
    (hasImage
      ? `۳. کاربر تصویر چارت/اسکرین‌شات فرستاده است! کندل‌ها، روند، ساختار بازار، حمایت/مقاومت و ستاپ معاملاتی (Entry / SL / TP1-3 / R:R) را دقیق و ساختاریافته تحلیل کن.\n`
      : '') +
    `۴. همیشه حفظ اصل سرمایه اولویت اول است؛ هرگز وعده سود تضمینی نده.\n` +
    contextBlock
  );
}

function parseImageDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
  if (!m) return null;
  return { mimeType: m[1]!.toLowerCase(), base64: m[2]!.replace(/\s+/g, '') };
}

async function callExternalByoai(
  cfg: UserAiModelConfig,
  systemPrompt: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  userText: string,
  imageDataUrl?: string | null
): Promise<string> {
  const apiKey = (cfg.apiKey || '').trim();
  if (!apiKey) throw new Error('API key is missing for selected model.');
  const img = imageDataUrl ? parseImageDataUrl(imageDataUrl) : null;
  const trimmed = history.slice(-10);

  if (cfg.provider === 'anthropic') {
    const endpoint = cfg.baseUrl?.trim()
      ? `${cfg.baseUrl.replace(/\/+$/, '')}/messages`
      : 'https://api.anthropic.com/v1/messages';
    const msgs: Array<{ role: 'user' | 'assistant'; content: unknown }> = trimmed.map((m) => ({
      role: m.role,
      content: m.content,
    }));
    msgs.push({
      role: 'user',
      content: img
        ? [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: img.mimeType === 'image/jpg' ? 'image/jpeg' : img.mimeType,
                data: img.base64,
              },
            },
            { type: 'text', text: userText },
          ]
        : userText,
    });
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: cfg.model || 'claude-3-5-sonnet-20241022',
        max_tokens: 1800,
        temperature: cfg.temperature ?? 0.35,
        system: systemPrompt,
        messages: msgs,
      }),
      signal: AbortSignal.timeout(35_000),
    });
    const json = (await res.json().catch(() => ({}))) as { content?: Array<{ text?: string }>; error?: { message?: string } };
    if (!res.ok) throw new Error(json.error?.message || `Anthropic HTTP ${res.status}`);
    return (json.content || []).map((b) => b.text || '').join('\n').trim();
  }

  if (cfg.provider === 'gemini') {
    const model = cfg.model || 'gemini-2.0-flash';
    const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = trimmed.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
    const curParts: Array<Record<string, unknown>> = [{ text: userText }];
    if (img) curParts.unshift({ inlineData: { mimeType: img.mimeType, data: img.base64 } });
    contents.push({ role: 'user', parts: curParts });

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: cfg.temperature ?? 0.35, maxOutputTokens: 1800 },
        }),
        signal: AbortSignal.timeout(35_000),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(json.error?.message || `Gemini HTTP ${res.status}`);
    return (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
  }

  // Arena AI / OpenAI / DeepSeek / OpenRouter / OpenAI-Compatible
  // Official Arena AI Docs (https://platform.arena.ai/docs/api):
  //   OpenAI-compatible base URL: https://api.arena.ai/v1  (POST /v1/chat/completions, GET /v1/models)
  //   Anthropic-compatible base URL: https://api.arena.ai  (POST /v1/messages)
  const defaultBase =
    cfg.provider === 'arena_ai'
      ? 'https://api.arena.ai/v1'
      : cfg.provider === 'deepseek'
        ? 'https://api.deepseek.com/v1'
        : 'https://api.openai.com/v1';
  const base = (cfg.baseUrl?.trim() || defaultBase).replace(/\/+$/, '');
  const isAnthropicEndpoint = /\/messages$/i.test(base);

  if (isAnthropicEndpoint) {
    const msgs: Array<{ role: string; content: unknown }> = trimmed.map((m) => ({
      role: m.role,
      content: m.content,
    }));
    msgs.push({ role: 'user', content: userText });
    const res = await fetch(base, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: cfg.model || 'coding-router-preview',
        max_tokens: 1800,
        temperature: cfg.temperature ?? 0.35,
        system: systemPrompt,
        messages: msgs,
      }),
      signal: AbortSignal.timeout(35_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      content?: Array<{ text?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(json.error?.message || `Arena/Anthropic HTTP ${res.status}`);
    return (json.content || []).map((b) => b.text || '').join('\n').trim();
  }

  const endpoint = base.endsWith('/chat/completions')
    ? base
    : base.endsWith('/v1')
      ? `${base}/chat/completions`
      : cfg.provider === 'arena_ai'
        ? `${base}/v1/chat/completions`
        : `${base}/chat/completions`;
  const messages: Array<{ role: string; content: unknown }> = [
    { role: 'system', content: systemPrompt },
    ...trimmed.map((m) => ({ role: m.role, content: m.content })),
    {
      role: 'user',
      content:
        img && cfg.supportsVision
          ? [
              { type: 'text', text: userText },
              { type: 'image_url', image_url: { url: imageDataUrl } },
            ]
          : userText,
    },
  ];

  const defaultModel =
    cfg.provider === 'arena_ai'
      ? 'coding-router-preview'
      : cfg.provider === 'deepseek'
        ? 'deepseek-chat'
        : 'gpt-4o-mini';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: cfg.model || defaultModel,
      temperature: cfg.temperature ?? 0.35,
      max_tokens: 1800,
      messages,
    }),
    signal: AbortSignal.timeout(35_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(json.error?.message || `LLM HTTP ${res.status}`);
  return (json.choices?.[0]?.message?.content || '').trim();
}

/**
 * Resolves whether the wallet has enabled Global Exclusive External AI mode
 * (routing ALL AI subsystems strictly to Arena AI / custom BYOAI without built-in fallback).
 */
export function resolvePlatformAdminAiModelConfig(): UserAiModelConfig | null {
  const aiRpc = getPlatformSettings().aiRpcSettings;
  if (aiRpc?.defaultAiApiKey?.trim()) {
    return {
      id: 'platform-admin-ai',
      label: `Dollarino Admin AI (${aiRpc.defaultAiModel || aiRpc.defaultAiProvider})`,
      provider: (aiRpc.defaultAiProvider === 'openai_compatible' ? 'custom_openai' : aiRpc.defaultAiProvider) as UserAiModelConfig['provider'],
      baseUrl: aiRpc.defaultAiBaseUrl || undefined,
      model: aiRpc.defaultAiModel || 'gpt-4o-mini',
      apiKey: aiRpc.defaultAiApiKey.trim(),
      apiKeyMasked: '••••••••',
      enabled: true,
      supportsVision: true,
      temperature: 0.35,
      createdAt: new Date().toISOString(),
    };
  }
  const adminGlobalModels = listUserAiConfigs(DEMO_WALLET_ADDRESS_LOWER, true).filter(
    (c) => c.enabled && Boolean(c.apiKey?.trim())
  );
  return adminGlobalModels[0] || null;
}

export function resolveExclusiveExternalAi(walletAddress: string): {
  enabled: boolean;
  config: UserAiModelConfig | null;
} {
  const guards = getWalletGuardrails(walletAddress);
  const enabled = Boolean(guards.useExclusiveExternalAi);
  const configs = listUserAiConfigs(walletAddress, true).filter((c) => c.enabled && Boolean(c.apiKey?.trim()));
  let chosen: UserAiModelConfig | null = null;
  if (guards.exclusiveExternalAiModelId) {
    chosen = configs.find((c) => c.id === guards.exclusiveExternalAiModelId) || null;
  }
  if (!chosen) {
    chosen = configs.find((c) => c.provider === 'arena_ai') || configs[0] || resolvePlatformAdminAiModelConfig();
  }
  return { enabled, config: chosen };
}

/**
 * Unified helper called by ALL AI endpoints (Compound AI, Chart Analyst, Deep Audit, Guardian, Chat)
 * so that when Exclusive External AI mode is ON, 100% of AI generation goes strictly to user's Arena AI / custom model.
 */
export async function callGlobalExternalAi(
  walletAddress: string,
  params: {
    systemPrompt: string;
    userPrompt: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    imageDataUrl?: string | null;
  }
): Promise<{ used: boolean; text?: string; modelLabel?: string; error?: string }> {
  const { enabled, config } = resolveExclusiveExternalAi(walletAddress);
  if (!enabled) return { used: false };
  if (!config || !config.apiKey) {
    return {
      used: true,
      error:
        'حالت «هوش مصنوعی انحصاری» روشن است اما هنوز کلید API مدل خارجی (مانند Arena AI) ثبت نشده است. لطفاً در بخش تنظیمات > هوش مصنوعی کلید و Base URL خود را ذخیره کنید.',
    };
  }
  try {
    const text = await callExternalByoai(
      config,
      params.systemPrompt,
      params.history || [],
      params.userPrompt,
      params.imageDataUrl
    );
    return {
      used: true,
      text,
      modelLabel: `${config.label} (${config.model})`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'External AI request failed';
    return {
      used: true,
      modelLabel: `${config.label} (${config.model})`,
      error: `خطای اتصال به هوش مصنوعی اختصاصی شما (${config.label} · ${config.model}): ${msg}. (به دلیل روشن بودن حالت انحصاری، از هوش مصنوعی مرکزی داخلی استفاده نشد.)`,
    };
  }
}

/**
 * Fetches available models from Arena AI (`GET https://api.arena.ai/v1/models`) or any OpenAI-compatible provider.
 */
export async function discoverExternalModels(params: {
  provider: string;
  baseUrl?: string;
  apiKey: string;
}): Promise<Array<{ id: string; ownedBy?: string }>> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) throw new Error('API key is required');
  const defaultBase =
    params.provider === 'arena_ai'
      ? 'https://api.arena.ai/v1'
      : params.provider === 'deepseek'
        ? 'https://api.deepseek.com/v1'
        : 'https://api.openai.com/v1';
  const base = (params.baseUrl?.trim() || defaultBase).replace(/\/+$/, '');
  const modelsUrl = base.endsWith('/models')
    ? base
    : base.endsWith('/v1')
      ? `${base}/models`
      : `${base}/v1/models`;

  const res = await fetch(modelsUrl, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: Array<{ id?: string; owned_by?: string }>;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(json.error?.message || `Models HTTP ${res.status}`);
  return (json.data || [])
    .filter((m) => Boolean(m.id))
    .map((m) => ({ id: String(m.id), ownedBy: m.owned_by }));
}

/**
 * Extracts contextual executable actions based on live portfolio state & user intent.
 * Works BOTH with built-in Quant AI AND alongside external BYOAI LLM replies!
 */
function inferSuggestedActions(
  snap: LiveWalletSnapshot,
  userText: string,
  scannedToken?: { chain: ChainId; tokenAddress: string; symbol: string; priceUsd: number; safetyScore: number; isHoneypot: boolean }
): AiExecutableAction[] {
  const lower = userText.toLowerCase();
  const actions: AiExecutableAction[] = [];

  if (scannedToken) {
    if (scannedToken.isHoneypot || scannedToken.safetyScore < 55) {
      actions.push({
        id: makeId('act'),
        kind: 'blacklist_token',
        titleFa: `افزودن ${scannedToken.symbol} به لیست سیاه سپر ضداسکم`,
        titleEn: `Blacklist ${scannedToken.symbol} in Anti-Rug Shield`,
        descriptionFa: 'ربات ۲۴/۷ هرگز این توکن پرخطر را خریداری نخواهد کرد.',
        descriptionEn: 'The 24/7 bot will permanently block this risky token.',
        riskLevel: 'low',
        payload: {
          chain: scannedToken.chain,
          tokenAddress: scannedToken.tokenAddress,
          symbol: scannedToken.symbol,
          note: `AI Security Audit: score ${scannedToken.safetyScore}/100`,
        },
      });
    } else if (scannedToken.priceUsd > 0) {
      actions.push({
        id: makeId('act'),
        kind: 'quick_scalp',
        titleFa: `ورود اسکلپ محافظت‌شده روی ${scannedToken.symbol} ($10)`,
        titleEn: `Protected Quick Scalp ${scannedToken.symbol} ($10)`,
        descriptionFa: 'با SL -15% و سه تارگت فروش خودکار +25% / +55% / +110% و ریسک‌فری بعد از TP1.',
        descriptionEn: 'Auto SL -15%, staged TP1/2/3 (+25/+55/+110%) and Breakeven after TP1.',
        riskLevel: 'medium',
        payload: {
          chain: scannedToken.chain,
          tokenAddress: scannedToken.tokenAddress,
          tokenSymbol: scannedToken.symbol,
          tokenName: scannedToken.symbol,
          priceUsd: scannedToken.priceUsd,
          amountUsd: Math.min(10, Math.max(5, Math.floor(snap.session.vaultBalanceUsd * 0.1))),
        },
      });
    }
  }

  if (
    snap.riskyPositions.length > 0 &&
    /(?:ببند|پرریسک|ضرر|ریسک|پورتفولیو|وضعیت|پوزیشن|close|risk|audit|portfolio|health)/i.test(lower)
  ) {
    actions.push({
      id: makeId('act'),
      kind: 'close_risky_positions',
      titleFa: `بستن امن ${snap.riskyPositions.length} پوزیشن پرریسک (${snap.riskyPositions.map((p) => p.tokenSymbol).slice(0, 3).join('، ')})`,
      titleEn: `Safely Close ${snap.riskyPositions.length} High-Risk Position(s)`,
      descriptionFa: 'پوزیشن‌هایی که بالای ۱۰٪ در ضرر یا امتیاز امنیتی زیر ۶۵ دارند بسته شده و سرمایه به خزانه برمی‌گردد.',
      descriptionEn: 'Closes positions with >10% drawdown or <65 safety score and returns funds to Vault.',
      riskLevel: 'high',
      payload: { positionIds: snap.riskyPositions.map((p) => p.id) },
    });
  }

  if (
    snap.profitPositionsEligibleForBe.length > 0 &&
    /(?:ریسک.?فری|سود|پوزیشن|بررسی|وضعیت|پورتفولیو|sl|breakeven|protect|tp)/i.test(lower)
  ) {
    const first = snap.profitPositionsEligibleForBe[0]!;
    actions.push({
      id: makeId('act'),
      kind: 'tighten_sl_breakeven',
      titleFa: `ریسک‌فری کردن حد ضرر ${first.tokenSymbol} (Breakeven)`,
      titleEn: `Move ${first.tokenSymbol} SL to Breakeven`,
      descriptionFa: `حد ضرر ${first.tokenSymbol} روی قیمت ورود قفل می‌شود تا سود فعلی از دست نرود.`,
      descriptionEn: `Locks ${first.tokenSymbol} stop-loss at entry price so floating gain is protected.`,
      riskLevel: 'low',
      payload: { positionId: first.id, tokenSymbol: first.tokenSymbol },
    });
  }

  if (/(?:همپوشانی|تکراری|۱۰\s*تریدر|سقف|تمرکز|overlap|duplicate|merge|guardrail|ریسک|تنظیم)/i.test(lower)) {
    actions.push({
      id: makeId('act'),
      kind: 'update_guardrails',
      titleFa: 'فعال‌سازی «ادغام هوشمند با سقف ۲۵٪» + دوره تنفس ۲۰ دقیقه‌ای SL',
      titleEn: 'Enable Smart Confluence Merge (25% Cap) + 20m SL Cooldown',
      descriptionFa: 'از خرید ۱۰ برابر یک توکن توسط چند تریدر جلوگیری کرده و بعد از استاپ‌لاس ۲۰ دقیقه تنفس می‌دهد.',
      descriptionEn: 'Prevents multi-trader duplicate pileups and enables 20m post-SL cooldown.',
      riskLevel: 'low',
      payload: {
        duplicateTokenPolicy: 'merge_capped',
        maxPerTokenExposurePct: 25,
        postSlCooldownMinutes: 20,
        minFreeVaultReservePct: 10,
      },
    });
  }

  if (/(?:ژورنال|یادداشت|روانشناسی|تحلیل.*معاملات|جمع.?بندی|گزارش|journal|review|coach)/i.test(lower)) {
    actions.push({
      id: makeId('act'),
      kind: 'create_journal_entry',
      titleFa: 'ثبت رسمی ژورنال و کوچینگ هوشمند امروز در دفترچه ژورنال',
      titleEn: 'Save AI Daily Review & Coaching to Trading Journal',
      descriptionFa: 'گزارش کامل نقاط قوت، خطاها، نمره انضباط و برنامه اقدام جلسه امروز ذخیره می‌شود.',
      descriptionEn: 'Persists full strengths, mistakes, discipline score & action plan in Journal.',
      riskLevel: 'low',
      payload: {},
    });
  }

  if (/(?:تریدر|نهنگ|سبد|کپی|کیو دنبال|بهترین تریدر|trader|whale|bundle|follow)/i.test(lower)) {
    actions.push({
      id: makeId('act'),
      kind: 'deploy_top_traders_bundle',
      titleFa: 'راه‌اندازی سبد هوشمند ۳ تریدر برتر ضد-MEV ($15 برای هرکدام)',
      titleEn: 'Deploy Top-3 Anti-MEV Whale Bundle ($15 each)',
      descriptionFa: '۳ تریدر برتر با بالاترین امتیاز Copyability و نرخ برد با بودجه ایزوله و SL/3-TP فعال می‌شوند.',
      descriptionEn: 'Activates 3 top copyable whales with isolated budgets and 3-stage TP/SL.',
      riskLevel: 'medium',
      payload: { perTraderBudgetUsd: 15 },
    });
  }

  if (
    !scannedToken &&
    /(?:رادار|فرصت|شکار|اسکلپ|میم|چی بخرم|radar|scalp|gem|buy|opportunity)/i.test(lower) &&
    snap.hotRadarTokens.length > 0
  ) {
    const safeBest =
      snap.hotRadarTokens.find((t) => t.safetyScore >= 75 && t.liquidityUsd >= 40_000) || snap.hotRadarTokens[0]!;
    actions.push({
      id: makeId('act'),
      kind: 'quick_scalp',
      titleFa: `اسکلپ سریع محافظت‌شده روی ${safeBest.symbol} ($10 · امنیت ${safeBest.safetyScore}/100)`,
      titleEn: `Quick Scalp ${safeBest.symbol} ($10 · Safety ${safeBest.safetyScore}/100)`,
      descriptionFa: `نقدینگی $${Math.round(safeBest.liquidityUsd).toLocaleString()} | ورود با SL -15% و ۳ تارگت سود خودکار.`,
      descriptionEn: `Liquidity $${Math.round(safeBest.liquidityUsd).toLocaleString()} | Auto SL -15% & 3-stage TP.`,
      riskLevel: 'medium',
      payload: {
        chain: safeBest.chain,
        tokenAddress: safeBest.tokenAddress,
        tokenSymbol: safeBest.symbol,
        tokenName: safeBest.name,
        tokenImage: safeBest.imageUrl,
        pairAddress: safeBest.pairAddress,
        priceUsd: safeBest.priceUsd,
        amountUsd: Math.min(10, Math.max(5, Math.floor(snap.session.vaultBalanceUsd * 0.1))),
      },
    });
  }

  return actions.slice(0, 3);
}

/**
 * Rich, conversational Built-in Human-Coworker Quant AI (zero API key required!).
 */
async function buildBuiltInCoworkerReply(
  env: Env,
  walletAddress: string,
  snap: LiveWalletSnapshot,
  userText: string,
  opts: { isEn: boolean; hasImage: boolean; activeTab?: string }
): Promise<{ reply: string; actions: AiExecutableAction[]; journalCreatedId?: string }> {
  const lower = userText.toLowerCase();
  const isEn = opts.isEn;

  // 1) Detect contract address in message -> RUN REAL LIVE GoPlus/RugCheck SCAN!
  const evmMatch = userText.match(/0x[a-fA-F0-9]{40}/);
  const solMatch = !evmMatch ? userText.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/) : null;
  if (evmMatch || solMatch) {
    const addr = (evmMatch?.[0] || solMatch?.[0])!;
    const chain: ChainId = evmMatch
      ? lower.includes('base')
        ? 'base'
        : lower.includes('eth')
          ? 'ethereum'
          : lower.includes('arb')
            ? 'arbitrum'
            : 'bsc'
      : 'solana';
    const sec = await scanTokenSecurity(chain, addr);
    const radarHit = snap.hotRadarTokens.find((t) => t.tokenAddress.toLowerCase() === addr.toLowerCase());
    const sym = radarHit?.symbol || addr.slice(0, 6).toUpperCase();
    const verdictFa =
      sec.verdict === 'safe' ? 'امن (Safe)' : sec.verdict === 'caution' ? 'احتیاط (Caution)' : 'پرخطر / اسکم (Danger)';
    const reply = isEn
      ? `**Live Anti-Rug Audit (${sec.source.toUpperCase()} · ${chain.toUpperCase()})**\n` +
        `• Contract: \`${addr}\`\n` +
        `• Safety Score: **${sec.safetyScore}/100** — **${sec.verdict.toUpperCase()}**\n` +
        `• Honeypot: ${sec.isHoneypot ? 'YES' : 'No'} | Tax: ${sec.buyTaxPct}% / ${sec.sellTaxPct}% | LP Locked: ${sec.lpLockedPct}% | Top-10 Holders: ${sec.top10HolderPct}%\n` +
        (sec.warnings.length ? `\n**Warnings:**\n${sec.warnings.map((w) => `• ${w}`).join('\n')}\n` : '') +
        `\n${sec.verdict === 'danger' ? 'Recommendation: Do NOT buy. Click below to blacklist it for your 24/7 bot.' : 'Looks tradable within strict position sizing.'}`
      : `**نتیجه اسکن زنده ضداسکم (${sec.source.toUpperCase()} · شبکه ${chain.toUpperCase()})**\n` +
        `• قرارداد: \`${addr}\`\n` +
        `• امتیاز امنیتی: **${sec.safetyScore}/100** — وضعیت: **${verdictFa}**\n` +
        `• هانی‌پات (قفل فروش): ${sec.isHoneypot ? 'بله (خطرناک!)' : 'خیر'} | مالیات خرید/فروش: ${sec.buyTaxPct}% / ${sec.sellTaxPct}%\n` +
        `• قفل نقدینگی (LP Lock): **${sec.lpLockedPct}%** | تمرکز ۱۰ هولدر برتر: **${sec.top10HolderPct}%** | Mintable: ${sec.mintable ? 'بله' : 'خیر'}\n` +
        (sec.warnings.length ? `\n**هشدارهای شناسایی‌شده:**\n${sec.warnings.map((w) => `• ${w}`).join('\n')}\n` : '') +
        `\n **نظر همکار هوشمند:** ${
          sec.verdict === 'danger'
            ? 'به هیچ عنوان وارد نشو! با دکمه پایین همین الان بفرستش لیست سیاه تا ربات ۲۴/۷ هم هرگز نخره.'
            : sec.verdict === 'caution'
              ? 'ریسک متوسط دارد؛ فقط با حجم کوچک و حد ضرر قطعی معامله کن.'
              : 'ساختار قرارداد تمیز است؛ اگر نقدینگی و مومنتوم رادار مناسب بود می‌توانی با مدیریت ریسک وارد شوی.'
        }`;

    return {
      reply,
      actions: inferSuggestedActions(snap, userText, {
        chain,
        tokenAddress: addr,
        symbol: sym,
        priceUsd: radarHit?.priceUsd || 0,
        safetyScore: sec.safetyScore,
        isHoneypot: sec.isHoneypot,
      }),
    };
  }

  // 2) Creator info
  if (/(?:سازنده|طراح|توسعه.?دهنده|مالک|آوید|avid|creator|founder|who made)/i.test(lower)) {
    const reply = isEn
      ? `**Dollarino** was created and designed by **${DOLLARINO_CREATOR.nameEn} (${DOLLARINO_CREATOR.nameFa})**.\n• Telegram: ${DOLLARINO_CREATOR.telegram}\n• Instagram & X: ${DOLLARINO_CREATOR.instagram}`
      : `پلتفرم **دلارینو (Dollarino)** توسط **${DOLLARINO_CREATOR.nameFa} (${DOLLARINO_CREATOR.nameEn})** طراحی و ساخته شده است.\n• تلگرام: **${DOLLARINO_CREATOR.telegram}**\n• اینستاگرام و توییتر (X): **${DOLLARINO_CREATOR.instagram}**`;
    return { reply, actions: [] };
  }

  // 3) Chart Image uploaded in built-in mode
  if (opts.hasImage) {
    const reply = isEn
      ? `**Chart Screenshot Received!**\nI'm currently running in **Dollarino Built-in Quant & Adaptive Learning Mode**. Whenever the site Admin enables Vision AI models, pixel-level chart reading unlocks automatically across all accounts.\n\nMeanwhile, here is my structured checklist for evaluating this chart before entry:\n1. **Market Structure**: Confirm Higher High / Higher Low (for Long) on 15m/1h.\n2. **Invalidation (SL)**: Place SL strictly below the last swing low (-12% to -18% max on memecoins).\n3. **Staged Exits**: Take 40% at TP1 (+25%) and move SL to **Breakeven**, 35% at TP2 (+60%), let 25% ride with Trailing SL.\n4. **Position Cap**: Never risk more than **${snap.guardrails.maxPerTokenExposurePct}%** of your Vault ($${round2((snap.vaultEquityUsd * snap.guardrails.maxPerTokenExposurePct) / 100)}).`
      : `**اسکرین‌شات چارت دریافت شد!**\nالان روی **هوش مصنوعی داخلی خودبهبودگر دلارینو** هستیم؛ هر زمان مدیریت سایت مدل‌های Vision را متصل کند، خوانش پیکسل‌به‌پیکسل چارت برای حساب شما نیز فعال می‌شود.\n\nاما همین الان هم به‌عنوان همکارت، چک‌لیست طلایی ورود روی این چارت:\n۱. **ساختار روند (BOS/CHoCH):** روی تایم‌فریم ۱۵ دقیقه و ۱ ساعته مطمئن شو سقف و کف بالاتر شکل گرفته و روی کندل سبزِ پامپ‌شده (FOMO) وارد نمی‌شوی.\n۲. **حد ضرر قطعی (SL):** زیر آخرین کف ساختار (حداکثر ۱۲ تا ۱۸٪ در میم‌کوین‌ها).\n۳. **سیو سود پله‌ای:** ۴۰٪ در TP1 (+۲۵٪) + قفل خودکار حد ضرر روی **نقطه ورود (ریسک‌فری)**، ۳۵٪ در TP2 و ۲۵٪ با **Trailing SL**.\n۴. **سقف حجم مجاز خزانه تو:** حداکثر **${snap.guardrails.maxPerTokenExposurePct}%** از خزانه یعنی حدود **$${round2((snap.vaultEquityUsd * snap.guardrails.maxPerTokenExposurePct) / 100)}** روی یک توکن.`;
    return { reply, actions: inferSuggestedActions(snap, userText) };
  }

  // 4) Auto-Write Trading Journal & Coaching!
  if (/(?:ژورنال|دفترچه|بنویس|تحلیل.*عملکرد|روانشناسی|چرا ضرر|journal|write.*journal|coach|review my trade)/i.test(lower)) {
    const entry = await generateAiJournalReview(env, walletAddress, { lang: isEn ? 'en' : 'fa' });
    const reply = isEn
      ? `**I just wrote and saved your Trading Journal Review!**\n\n**${entry.title}**\n${entry.summary}\n\n **Strengths:**\n${entry.strengths.map((s) => `• ${s}`).join('\n')}\n\n **Watch-Outs / Mistakes:**\n${entry.mistakes.map((m) => `• ${m}`).join('\n')}\n\n **Action Plan for Next Session:**\n${entry.actionPlan.map((a) => `• ${a}`).join('\n')}\n\nYou can view, edit notes, or export your full journal inside **AI Coworker → Smart Journal**.`
      : `**ژورنال معاملاتی امروزت رو نوشتم و در دفترچه ژورنال ذخیره کردم!**\n\n**${entry.title}**\n${entry.summary}\n\n **نقاط قوت تو در این جلسه:**\n${entry.strengths.map((s) => `• ${s}`).join('\n')}\n\n **نکات هشدار و خطاهای قابل اصلاح:**\n${entry.mistakes.map((m) => `• ${m}`).join('\n')}\n\n **برنامه اقدام ما برای جلسه بعدی:**\n${entry.actionPlan.map((a) => `• ${a}`).join('\n')}\n\nهر زمان خواستی یادداشت شخصی یا حس‌وحالت رو اضافه کنی، در بخش **«همکار AI ← ژورنال هوشمند»** همیشه در دسترسه.`;
    return { reply, actions: inferSuggestedActions(snap, userText), journalCreatedId: entry.id };
  }

  // 4B) Compound Profit Plan (Dollarino Meme Hunter) Live Intelligence!
  if (/(?:سود مرکب|پلن مرکب|هدف روزانه|موتور شکارچی|ریکاوری|\/compound|compound|meme hunter)/i.test(lower)) {
    const cp = getCompoundPlanState(walletAddress);
    const topSig = cp.lastSignals[0];
    const reply = isEn
      ? `**Live Compound Trading Strategy Status (70/20/10)**\n\n` +
        `• **State:** ${cp.config.enabled ? 'ARMED' : 'OFF'} (${cp.status}) | **Market Regime:** \`${cp.marketRegime}\`\n` +
        `• **Compounded Equity:** **$${cp.currentEquityUsd}** (HWM: $${cp.highWaterMarkUsd}) | **Split:** $${cp.activeCapitalUsd} Active (${cp.config.activeCapitalRatioPct}%) / $${cp.reserveCapitalUsd} Reserve (${cp.config.reserveRatioPct}%)\n` +
        `• **Daily Net Target:** **+${cp.config.dailyTargetPct}%** (Auto-Shutoff: ${cp.config.stopAfterDailyTarget ? 'ON' : 'OFF'}) | **Today PnL:** ${fmtSignedUsd(cp.todayNetPnlUsd)} (${cp.todayNetPnlPct}%)\n` +
        `• **Recovery Debt:** ${cp.recoveryMode ? `$${cp.recoveryDebtUsd} (Stage ${cp.recoveryStagesUsed}/${cp.config.recoveryMaxStages})` : '$0.00 Healthy (Zero Martingale)'}\n` +
        `• **AI Strategy Autopilot:** ${cp.config.aiAutopilotAllowed ? 'Authorized by You' : 'OFF (Advisory only until you approve)'}\n` +
        (topSig ? `\n **Top Scanned Strategy Signal:** **${topSig.symbol}** (${topSig.chain}) — Score **${topSig.totalScore}/100**, Security **${topSig.securityScore20}/20**, R:R **${topSig.riskRewardRatio}x** (${topSig.verdict.toUpperCase()}).` : `\n Open the **Compound Strategy** tab and run a **Live Strategy Scan** to audit pairs with Hard Security Veto.`)
      : `**گزارش زنده استراتژی معاملاتی سود مرکب دلارینو (۷۰/۲۰/۱۰)**\n\n` +
        `• **وضعیت استراتژی:** ${cp.config.enabled ? 'روشن و فعال' : 'خاموش (آماده فعال‌سازی)'} | **رژیم زنده بازار:** \`${cp.marketRegime}\`\n` +
        `• **سرمایه مرکب فعلی (Equity):** **$${cp.currentEquityUsd}** (سقف تاریخی HWM: $${cp.highWaterMarkUsd})\n` +
        `• **تخصیص ۲۰/۸۰:** **$${cp.activeCapitalUsd}** سرمایه فعال (${cp.config.activeCapitalRatioPct}%) / **$${cp.reserveCapitalUsd}** ذخیره محافظتی (${cp.config.reserveRatioPct}%)\n` +
        `• **هدف سود خالص روزانه:** **+${cp.config.dailyTargetPct}%** (${cp.config.stopAfterDailyTarget ? 'قفل خودکار پس از تکمیل فعال ✓' : 'قفل خودکار خاموش'}) | **سود امروز:** ${fmtSignedUsd(cp.todayNetPnlUsd)} (${cp.todayNetPnlPct}%)\n` +
        `• **وضعیت ریکاوری (Debt-First):** ${cp.recoveryMode ? `بدهی ریکاوری $${cp.recoveryDebtUsd} (مرحله ذخیره ${cp.recoveryStagesUsed}/${cp.config.recoveryMaxStages})` : 'کاملاً سالم ($0 بدهی — بدون مارتینگل)'}\n` +
        `• **دخالت خودکار AI در استراتژی:** ${cp.config.aiAutopilotAllowed ? 'روشن با تایید شما' : 'خاموش — AI بدون اجازه شما تغییری ایجاد نمی‌کند'}\n` +
        (topSig
          ? `\n **برترین سیگنال آخرین اسکن استراتژی:** **${topSig.symbol}** (${topSig.chain}) با امتیاز **${topSig.totalScore}/100**، امنیت **${topSig.securityScore20}/20** و R:R **${topSig.riskRewardRatio}x** (وضعیت: ${topSig.verdict === 'approved' ? 'تایید ۳ لایه تحلیلی' : topSig.verdict}).`
          : `\n برای دریافت امتیاز زنده توکن‌ها با وتوی قطعی ضدراگ، از تب **«استراتژی سود مرکب»** دکمه **«اسکن استراتژی»** را بزنید.`);
    return { reply, actions: inferSuggestedActions(snap, userText) };
  }

  // 5) Multi-Trader Overlap & Risk Guardrails Consultation
  if (/(?:همپوشانی|تکراری|۱۰\s*تریدر|چند تریدر|سقف|تمرکز|overlap|duplicate|merge|concentration)/i.test(lower)) {
    const policyLabelFa =
      snap.guardrails.duplicateTokenPolicy === 'merge_capped'
        ? 'ادغام هوشمند با سقف هر توکن (Smart Confluence Merge)'
        : snap.guardrails.duplicateTokenPolicy === 'no_duplicate'
          ? 'فقط اولین ورود (بدون خرید تکراری)'
          : 'جداگانه (Separate)';
    const topC = snap.concentratedTokens[0];
    const reply = isEn
      ? `**Multi-Trader Overlap & Concentration Audit:**\n• Active Policy: **${snap.guardrails.duplicateTokenPolicy}**\n• Per-Token Cap: **${snap.guardrails.maxPerTokenExposurePct}%** (or max **$${snap.guardrails.maxPerTokenExposureUsd}**)\n• Global Max Open Positions: **${snap.openPositions.length}/${snap.guardrails.maxTotalOpenPositions}** | Free Reserve Floor: **${snap.guardrails.minFreeVaultReservePct}%**\n• Post-SL Cooldown: **${snap.guardrails.postSlCooldownMinutes} min** (anti-revenge trading)\n${topC ? `• Largest Single-Token Exposure right now: **${topC.symbol}** — $${topC.exposureUsd} (${topC.exposurePct}% of vault).\n` : ''}\nWith **Smart Confluence Merge**, if 10 followed whales buy the same coin, Dollarino merges them cleanly into 1 unified position with a Weighted Average Entry, a "N Whales Agree" badge, and stops buying once your token cap is reached.`
      : `**گزارش هوشمند مدیریت همپوشانی تریدرها و ریسک تمرکز:**\n• سیاست فعلی تو: **${policyLabelFa}**\n• سقف مجاز هر توکن: **${snap.guardrails.maxPerTokenExposurePct}%** از خزانه (یا حداکثر **$${snap.guardrails.maxPerTokenExposureUsd}**)\n• سقف کل پوزیشن‌های هم‌زمان: **${snap.openPositions.length} از ${snap.guardrails.maxTotalOpenPositions}** | حداقل نقدینگی آزاد خزانه: **${snap.guardrails.minFreeVaultReservePct}%**\n• دوره تنفس بعد از استاپ‌لاس (ضد ترید انتقامی): **${snap.guardrails.postSlCooldownMinutes} دقیقه**\n${topC ? `• بیشترین تمرکز فعلی روی یک توکن: **${topC.symbol}** به مبلغ **$${topC.exposureUsd}** (${topC.exposurePct}% از خزانه).\n` : ''}\n اگر ۱۰ تریدر هم‌زمان یک توکن بخرند، با حالت **«ادغام هوشمند با سقف»** همه در **یک کارت واحد** با میانگین قیمت ورود دقیق و نشان «تأیید N تریدر هم‌نظر» تجمیع می‌شوند و بیشتر از سقف مجاز نمی‌خرد! با دکمه پایین همین الان می‌تونی بهینه‌ترین تنظیمات رو اعمال کنی.`;
    return { reply, actions: inferSuggestedActions(snap, userText) };
  }

  // 6) DexScreener Live Radar Opportunity Hunter
  if (/(?:رادار|فرصت|شکار|اسکلپ|میم|چی بخرم|بهترین ارز|radar|scalp|gem|opportunity|token)/i.test(lower)) {
    const safeOnes = snap.hotRadarTokens.filter((t) => t.safetyScore >= 68).slice(0, 4);
    const list = (safeOnes.length ? safeOnes : snap.hotRadarTokens.slice(0, 4))
      .map(
        (t, idx) =>
          `${idx + 1}. **${t.symbol}** (${t.chain.toUpperCase()}) — قیمت \`$${t.priceUsd.toFixed(6)}\` | ۱ساعته: **${t.priceChange1h >= 0 ? '+' : ''}${t.priceChange1h}%** | نقدینگی: **$${Math.round(t.liquidityUsd).toLocaleString()}** | امنیت: **${t.safetyScore}/100** | آلفا: **${t.alphaScore}**`
      )
      .join('\n');
    const reply = isEn
      ? `**Live DexScreener Radar Shortlist (Filtered for Safety & Liquidity):**\n${list || 'No live pairs matched right now.'}\n\nClick the action card below to open a protected $10 Quick Scalp with automatic SL & 3-stage TP.`
      : `**گلچین زنده رادار دکس‌اسکنر (فیلترشده با سپر ضداسکم و نقدینگی):**\n${list || 'در حال دریافت دیتای زنده از DexScreener...'}\n\n **توصیه همکارت:** روی توکن‌هایی که در ۱ ساعت اخیر بیش از +${snap.guardrails.maxEntryChasePct1h}% پامپ شده‌اند نپر (ضد فومو). گزینه اول امن‌ترین تعادل بین نقدینگی و مومنتوم را دارد — اگر مایل بودی با دکمه زیر یک اسکلپ محافظت‌شده باز کن.`;
    return { reply, actions: inferSuggestedActions(snap, userText) };
  }

  // 7) Whale Traders Discovery & Recommendation
  if (/(?:تریدر|نهنگ|سبد|کپی|کیو دنبال|بهترین تریدر|trader|whale|bundle|follow)/i.test(lower)) {
    const topWhales = filterSmartTraders({ sort: 'consistent', copyableOnly: true }).slice(0, 3);
    const lines = topWhales
      .map(
        (w, i) =>
          `${i + 1}. **${w.name}** (${w.chain.toUpperCase()}) — امتیاز کپی‌پذیری: **${w.copyability.score}/100** | نرخ برد: **${w.winRatePct}%** | سود ۳۰ روزه: **+${w.pnl30dPct}%** | ثبات: **${w.consistencyScore}/100**`
      )
      .join('\n');
    const reply = isEn
      ? `**Top 3 Copyable Anti-MEV Whales Right Now:**\n${lines}\n\nInstead of putting everything on 1 trader, split $15 each across these 3 with **Smart Confluence Merge** enabled so shared entries strengthen conviction without multiplying risk.`
      : `**۳ تریدر برتر و واقعی برای کپی‌ترید (فیلترشده برای کمترین اسلیپیج و بالاترین کپی‌پذیری):**\n${lines}\n\n **استراتژی پیشنهادی همکارت:** به جای اینکه کل بودجه را روی ۱ نفر بگذاری، نفری **$15** روی این ۳ نهنگ بگذار و سیاست همپوشانی را روی **«ادغام هوشمند با سقف»** نگه دار. با ۱ کلیک روی کارت پایین می‌توانم همین سبد را برات فعال کنم.`;
    return { reply, actions: inferSuggestedActions(snap, userText) };
  }

  // 8) Default: Comprehensive Live Portfolio Health, Open Positions & Actionable Coworker Briefing!
  const briefing = await generatePortfolioBriefing(env, walletAddress);
  const posSummary =
    snap.openPositions.length === 0
      ? isEn
        ? 'No open positions right now.'
        : 'الان هیچ پوزیشن بازی نداری.'
      : snap.openPositions
          .slice(0, 5)
          .map((p) => {
            const pct = p.entryPriceUsd > 0 ? round2(((p.currentPriceUsd - p.entryPriceUsd) / p.entryPriceUsd) * 100) : 0;
            const conf = p.confluenceCount && p.confluenceCount > 1 ? ` ·هم‌نظری ${p.confluenceCount} تریدر` : '';
            return `• **${p.tokenSymbol}** (${p.chain}): $${p.remainingAmountUsd} | سود/زیان: **${pct >= 0 ? '+' : ''}${pct}%** (${fmtSignedUsd(p.unrealizedPnlUsd)})${conf}`;
          })
          .join('\n');

  const reply = isEn
    ? `**Dollarino AI Coworker Live Briefing** — Health Score: **${briefing.healthScore}/100**\n\n` +
      `**Equity Snapshot:** Total **$${snap.totalEquityUsd}** (Vault Free: $${snap.session.vaultBalanceUsd} | In Positions: $${snap.session.inPositionsUsd} | Realized: ${fmtSignedUsd(snap.totalRealizedUsd)} | Unrealized: ${fmtSignedUsd(snap.totalUnrealizedUsd)})\n` +
      `**Performance:** ${snap.closedPositions.length} closed trades | Win Rate **${snap.winRatePct}%** | Avg Discipline **${snap.disciplineAvg}/100**\n\n` +
      `**Open Positions (${snap.openPositions.length}):**\n${posSummary}\n\n` +
      `**My 3-Step Coworker Checklist:**\n${briefing.checklistEn.map((c, i) => `${i + 1}. ${c}`).join('\n')}\n\n` +
      `Ask me anything — paste a token contract for instant anti-rug scan, ask me to **write today's Trading Journal**, hunt live **DexScreener gems**, or optimize your **overlap/risk settings**!`
    : `**گزارش لحظه‌ای همکار هوشمند دلارینو** — امتیاز سلامت پورتفولیو: **${briefing.healthScore}/100**\n\n` +
      `**وضعیت دارایی تو:** کل دارایی **$${snap.totalEquityUsd}** (آزاد در خزانه: **$${snap.session.vaultBalanceUsd}** | درگیر در پوزیشن: **$${snap.session.inPositionsUsd}** | سود محقق‌شده: **${fmtSignedUsd(snap.totalRealizedUsd)}** | شناور: **${fmtSignedUsd(snap.totalUnrealizedUsd)}**)\n` +
      `**عملکرد و انضباط:** ${snap.closedPositions.length} معامله بسته | نرخ برد **${snap.winRatePct}%** | نمره انضباط ژورنال: **${snap.disciplineAvg}/100**\n\n` +
      `**پوزیشن‌های باز (${snap.openPositions.length}):**\n${posSummary}\n\n` +
      `**پیشنهادهای اولویت‌دار من برای همین الان:**\n${briefing.checklistFa.map((c, i) => `${i + 1}. ${c}`).join('\n')}\n\n` +
      `هر کاری داشتی مثل یه همکار بهم بگو: بگو **«امروز ژورنالمو بنویس»**، آدرس هر توکنی رو بفرست فوری **اسکن ضداسکم** کنم، بگو **«فرصت‌های زنده رادار دکس چیه؟»** یا **«ریسک همپوشانی تریدرهامو تنظیم کن»**!`;

  return { reply, actions: inferSuggestedActions(snap, userText) };
}

export async function runCoworkerChat(
  env: Env,
  walletAddress: string,
  params: {
    sessionId?: string;
    modelId?: string;
    message: string;
    imageDataUrl?: string | null;
    activeTab?: string;
    lang?: 'fa' | 'en';
  }
): Promise<{
  sessionId: string;
  userMessage: AiChatMessage;
  assistantMessage: AiChatMessage;
  usedModelLabel: string;
  usedExternalLlm: boolean;
}> {
  const cleanMsg = (params.message || '').trim() || (params.lang === 'en' ? 'Analyze this chart screenshot.' : 'لطفاً این تصویر چارت را تحلیل کن.');
  const isEn = params.lang === 'en' || (/^[a-zA-Z0-9\s.,?!$%:/@#()_-]+$/.test(cleanMsg) && cleanMsg.length > 6);
  const nowIso = new Date().toISOString();

  // Load or create session
  let session = params.sessionId ? getAiSession(walletAddress, params.sessionId) : null;
  if (!session) {
    session = {
      id: makeId('chat'),
      walletAddress,
      title: cleanMsg.slice(0, 44) + (cleanMsg.length > 44 ? '…' : ''),
      createdAt: nowIso,
      updatedAt: nowIso,
      messages: [],
    };
  }

  const userMessage: AiChatMessage = {
    id: makeId('msg'),
    role: 'user',
    content: cleanMsg,
    createdAt: nowIso,
    hasImage: Boolean(params.imageDataUrl),
    // Keep lightweight metadata only (avoid bloating state.json with huge base64 images)
  };

  const snap = await buildLiveWalletSnapshot(env, walletAddress, true);
  const userConfigs = listUserAiConfigs(walletAddress, true).filter((c) => c.enabled);
  const adminGlobalConfig = resolvePlatformAdminAiModelConfig();
  const exclusiveState = resolveExclusiveExternalAi(walletAddress);
  const chosenExternal = exclusiveState.enabled
    ? exclusiveState.config ||
      (params.modelId && params.modelId !== BUILTIN_COWORKER_MODEL.id
        ? userConfigs.find((c) => c.id === params.modelId)
        : userConfigs[0]) ||
      adminGlobalConfig ||
      undefined
    : params.modelId && params.modelId !== BUILTIN_COWORKER_MODEL.id
      ? userConfigs.find((c) => c.id === params.modelId) || adminGlobalConfig || undefined
      : adminGlobalConfig || undefined;

  let replyText = '';
  let actions: AiExecutableAction[] = [];
  let journalCreatedId: string | undefined;
  let usedModelLabel = BUILTIN_COWORKER_MODEL.label;
  let usedExternalLlm = false;

  if (exclusiveState.enabled && (!chosenExternal || !chosenExternal.apiKey)) {
    replyText = isEn
      ? '**Exclusive External AI Mode is ON**, so the built-in central AI is disabled. Please add your **Arena AI** (or custom LLM) API Key & Base URL in **Settings → AI Models**.'
      : '**حالت استفاده انحصاری از هوش مصنوعی شخصی روشن است** و هوش مصنوعی مرکزی داخلی غیرفعال می‌باشد. لطفاً در بخش **تنظیمات ← هوش مصنوعی (Arena AI)** کلید API و Base URL خود را ثبت کنید.';
    usedModelLabel = isEn ? 'Exclusive AI (Not Configured)' : 'هوش مصنوعی انحصاری (بدون کلید)';
    usedExternalLlm = true;
  } else if (chosenExternal && chosenExternal.apiKey) {
    try {
      const sysPrompt = buildSystemPrompt(snap, params.activeTab, isEn, Boolean(params.imageDataUrl));
      const history = session.messages.map((m) => ({ role: m.role, content: m.content }));
      replyText = await callExternalByoai(chosenExternal, sysPrompt, history, cleanMsg, params.imageDataUrl);
      if (replyText) {
        usedModelLabel = `${chosenExternal.label} (${chosenExternal.model})`;
        usedExternalLlm = true;
        actions = inferSuggestedActions(snap, cleanMsg);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'External LLM error';
      if (exclusiveState.enabled) {
        // STRICT NO-FALLBACK: user explicitly disabled central built-in AI!
        usedModelLabel = `${chosenExternal.label} (${chosenExternal.model}) — Error`;
        usedExternalLlm = true;
        replyText = isEn
          ? `**Exclusive External AI Error (${chosenExternal.label} · ${chosenExternal.model}):**\n\`${errMsg}\`\n\nBecause **Exclusive Custom AI Mode** is enabled, the system did NOT fall back to the built-in AI. Please check your API key, base URL (\`${chosenExternal.baseUrl || 'https://api.arena.ai/v1'}\`), model ID, or balance in Settings.`
          : `**خطا در ارتباط با هوش مصنوعی اختصاصی شما (${chosenExternal.label} · ${chosenExternal.model}):**\n\`${errMsg}\`\n\nبه دلیل روشن بودن حالت **«استفاده انحصاری از هوش مصنوعی من»**، سیستم به‌هیچ‌وجه از هوش مصنوعی مرکزی آماده استفاده نکرد. لطفاً در بخش **تنظیمات ← هوش مصنوعی** کلید API، آدرس Base URL (\`${chosenExternal.baseUrl || 'https://api.arena.ai/v1'}\`) یا نام مدل را بررسی کنید.`;
      } else {
        const fallback = await buildBuiltInCoworkerReply(env, walletAddress, snap, cleanMsg, {
          isEn,
          hasImage: Boolean(params.imageDataUrl),
          activeTab: params.activeTab,
        });
        replyText =
          (isEn
            ? `>External model (${chosenExternal.label}) unavailable (${errMsg}) — switched seamlessly to **Built-in Quant Coworker**.\n\n`
            : `>مدل خارجی (${chosenExternal.label}) در دسترس نبود (${errMsg}) — پاسخ به صورت خودکار توسط **همکار کوانت داخلی** آماده شد.\n\n`) +
          fallback.reply;
        actions = fallback.actions;
        journalCreatedId = fallback.journalCreatedId;
      }
    }
  }

  if (!replyText) {
    const builtIn = await buildBuiltInCoworkerReply(env, walletAddress, snap, cleanMsg, {
      isEn,
      hasImage: Boolean(params.imageDataUrl),
      activeTab: params.activeTab,
    });
    replyText = builtIn.reply;
    actions = builtIn.actions;
    journalCreatedId = builtIn.journalCreatedId;
  }

  const assistantMessage: AiChatMessage = {
    id: makeId('msg'),
    role: 'assistant',
    content: replyText,
    createdAt: new Date().toISOString(),
    modelLabel: usedModelLabel,
    actions: actions.length > 0 ? actions : undefined,
    journalCreatedId,
  };

  session.messages = [...session.messages, userMessage, assistantMessage].slice(-50);
  session.updatedAt = assistantMessage.createdAt;
  upsertAiSession(walletAddress, session);
  recordUserAiInteraction(walletAddress, cleanMsg, replyText, isEn ? 'en' : 'fa');

  return {
    sessionId: session.id,
    userMessage,
    assistantMessage,
    usedModelLabel,
    usedExternalLlm,
  };
}

/**
 * Safely executes a user-confirmed AI Coworker action against real backend services!
 */
export async function executeCoworkerAction(
  env: Env,
  walletAddress: string,
  action: { kind: AiExecutableAction['kind']; payload: Record<string, unknown> }
): Promise<{ ok: boolean; messageFa: string; messageEn: string; data?: Record<string, unknown> }> {
  const p = action.payload || {};

  switch (action.kind) {
    case 'close_risky_positions': {
      const ids = Array.isArray(p.positionIds) ? p.positionIds.map(String) : [];
      let closed = 0;
      for (const id of ids) {
        try {
          await manualClosePosition(env, walletAddress, id, 100);
          closed++;
        } catch {
          // already closed
        }
      }
      return {
        ok: true,
        messageFa: `${closed} پوزیشن پرریسک با موفقیت بسته شد و وجه به خزانه برگشت`,
        messageEn: `Closed ${closed} high-risk position(s) and returned funds to Vault`,
        data: { closed },
      };
    }

    case 'close_position': {
      const posId = String(p.positionId || '');
      if (!posId) throw new Error('positionId required');
      const pct = Number(p.sellPct ?? p.pct ?? 100);
      const closedPos = await manualClosePosition(env, walletAddress, posId, pct);
      return {
        ok: true,
        messageFa: pct < 100
          ? `${pct}% از پوزیشن ${closedPos.tokenSymbol} با موفقیت نقد شد`
          : `پوزیشن ${closedPos.tokenSymbol} با موفقیت بسته شد`,
        messageEn: pct < 100
          ? `Took ${pct}% profit on ${closedPos.tokenSymbol}`
          : `Closed ${closedPos.tokenSymbol} position`,
      };
    }

    case 'update_position_tpsl': {
      const posId = String(p.positionId || '');
      if (!posId) throw new Error('positionId required');
      const updated = await updateOpenPositionTpSl(env, walletAddress, posId, {
        slValue: p.slValue !== undefined ? Number(p.slValue) : undefined,
        tp1Target: p.tp1Target !== undefined ? Number(p.tp1Target) : undefined,
        tp2Target: p.tp2Target !== undefined ? Number(p.tp2Target) : undefined,
        tp3Target: p.tp3Target !== undefined ? Number(p.tp3Target) : undefined,
        trailingSlEnabled: p.trailingSlEnabled !== undefined ? Boolean(p.trailingSlEnabled) : undefined,
        autoBreakevenAfterTp1: p.autoBreakevenAfterTp1 !== undefined ? Boolean(p.autoBreakevenAfterTp1) : undefined,
      });
      return {
        ok: true,
        messageFa: `تنظیمات SL/TP بهینه AI روی ${updated.tokenSymbol} اعمال شد`,
        messageEn: `AI-optimized SL/TP applied to ${updated.tokenSymbol}`,
        data: { position: updated },
      };
    }

    case 'create_copy_rule': {
      const traderId = String(p.traderId || '');
      const traderName = String(p.traderName || 'Smart Trader');
      const traderAddress = String(p.traderAddress || traderId);
      const chain = (String(p.chain || 'solana') as ChainId);
      if (!traderId) throw new Error('traderId required');
      const created = await createOrUpdateCopyRule(env, walletAddress, {
        traderId,
        traderName,
        traderAddress,
        chain,
        allocatedBudgetUsd: Math.max(5, Number(p.allocatedBudgetUsd || 25)),
        perTradeMode: p.perTradeMode === 'percent_of_budget' ? 'percent_of_budget' : 'fixed_usd',
        perTradeValue: Math.max(5, Number(p.perTradeValue || 10)),
        maxOpenPositions: Math.max(1, Number(p.maxOpenPositions || 3)),
        tpslUnit: p.tpslUnit === 'usd' ? 'usd' : 'percent',
        slValue: Math.max(5, Number(p.slValue || 15)),
        trailingSlEnabled: p.trailingSlEnabled !== false,
        autoBreakevenAfterTp1: p.autoBreakevenAfterTp1 !== false,
        tp1Target: Number(p.tp1Target || 25),
        tp1SellPct: Number(p.tp1SellPct || 40),
        tp2Target: Number(p.tp2Target || 60),
        tp2SellPct: Number(p.tp2SellPct || 35),
        tp3Target: Number(p.tp3Target || 130),
        tp3SellPct: Number(p.tp3SellPct || 25),
        exitMode: 'hybrid',
        antiRugMinScore: Number(p.antiRugMinScore || 68),
        minLiquidityUsd: Number(p.minLiquidityUsd || 20_000),
      });
      return {
        ok: true,
        messageFa: `ربات کپی هوشمند برای «${traderName}» با تنظیمات بهینه AI فعال شد`,
        messageEn: `AI-tuned copy bot for "${traderName}" deployed`,
        data: { rule: created },
      };
    }

    case 'quarantine_trader': {
      const traderId = String(p.traderId || '');
      if (!traderId) throw new Error('traderId required');
      const rec = await quarantineTraderManually(
        env,
        walletAddress,
        traderId,
        p.reasonFa ? String(p.reasonFa) : undefined,
        p.reasonEn ? String(p.reasonEn) : undefined
      );
      return {
        ok: true,
        messageFa: `تریدر «${rec.traderName}» متوقف و به لیست مشکوک‌ها منتقل شد`,
        messageEn: `Trader "${rec.traderName}" paused & quarantined`,
        data: { suspicious: rec },
      };
    }

    case 'enable_sleep_safe': {
      const enabled = p.enabled !== false;
      const res = await activateSleepSafeMode(env, walletAddress, enabled);
      return {
        ok: true,
        messageFa: enabled ? 'حالت خواب آسوده ۲۴/۷ با موفقیت فعال شد!' : 'حالت خواب آسوده غیرفعال شد.',
        messageEn: enabled ? '24/7 Sleep Safe Mode activated!' : 'Sleep Safe Mode disabled.',
        data: { session: res.session, report: res.report },
      };
    }

    case 'tighten_sl_breakeven': {
      const posId = String(p.positionId || '');
      if (!posId) throw new Error('positionId required');
      const updated = await updateOpenPositionTpSl(env, walletAddress, posId, { moveSlToBreakevenNow: true });
      return {
        ok: true,
        messageFa: `حد ضرر ${updated.tokenSymbol} روی نقطه ورود (ریسک‌فری) قفل شد`,
        messageEn: `${updated.tokenSymbol} Stop-Loss locked at Breakeven`,
      };
    }

    case 'update_guardrails': {
      const next = setWalletGuardrails(walletAddress, p as Partial<WalletGuardrails>);
      await recordBotEvent(env, {
        walletAddress,
        level: 'success',
        category: 'ai',
        title: 'تنظیمات ریسک و همپوشانی توسط همکار AI بهینه‌سازی شد',
        detail: `سیاست همپوشانی: ${next.duplicateTokenPolicy} | سقف هر توکن: ${next.maxPerTokenExposurePct}% | تنفس SL: ${next.postSlCooldownMinutes} دقیقه`,
        latencyMs: 14,
      });
      return {
        ok: true,
        messageFa: 'سیاست «ادغام هوشمند با سقف» و قوانین محافظتی با موفقیت اعمال شدند',
        messageEn: 'Smart Confluence Merge & risk guardrails updated',
        data: { guardrails: next },
      };
    }

    case 'blacklist_token': {
      const chain = (String(p.chain || 'solana') as ChainId);
      const tokenAddress = String(p.tokenAddress || '').trim();
      if (!tokenAddress) throw new Error('tokenAddress required');
      upsertSecurityItem(walletAddress, {
        chain,
        tokenAddress,
        symbol: p.symbol ? String(p.symbol) : undefined,
        listType: 'blacklist',
        note: p.note ? String(p.note) : 'Added by AI Coworker',
      });
      return {
        ok: true,
        messageFa: `توکن ${p.symbol || tokenAddress.slice(0, 8)} به لیست سیاه سپر ضداسکم اضافه شد`,
        messageEn: `${p.symbol || tokenAddress.slice(0, 8)} added to Anti-Rug Blacklist`,
      };
    }

    case 'create_journal_entry': {
      const entry = await generateAiJournalReview(env, walletAddress, { lang: 'fa' });
      return {
        ok: true,
        messageFa: `ژورنال هوشمند «${entry.title}» ثبت و ذخیره شد`,
        messageEn: `Saved AI Journal Review "${entry.title}"`,
        data: { entry },
      };
    }

    case 'deploy_top_traders_bundle': {
      const perBudget = Math.max(5, Math.min(200, Number(p.perTraderBudgetUsd || 15)));
      const top3 = filterSmartTraders({ sort: 'consistent', copyableOnly: true }).slice(0, 3);
      for (const tr of top3) {
        await createOrUpdateCopyRule(env, walletAddress, {
          traderId: tr.id,
          traderName: tr.name,
          traderAddress: tr.address,
          chain: tr.chain,
          allocatedBudgetUsd: perBudget,
          perTradeMode: 'fixed_usd',
          perTradeValue: Math.max(5, Math.round(perBudget / 2)),
          maxOpenPositions: 2,
          tpslUnit: 'percent',
          slValue: 15,
          trailingSlEnabled: true,
          autoBreakevenAfterTp1: true,
          tp1Target: 25,
          tp1SellPct: 40,
          tp2Target: 60,
          tp2SellPct: 35,
          tp3Target: 120,
          tp3SellPct: 25,
          exitMode: 'hybrid',
          antiRugMinScore: 70,
          minLiquidityUsd: 25_000,
        });
      }
      return {
        ok: true,
        messageFa: `سبد ۳ نهنگ برتر (${top3.map((t) => t.name).join('، ')}) با بودجه ایزوله $${perBudget} فعال شد`,
        messageEn: `Top-3 Whale Bundle activated with $${perBudget} isolated budgets`,
      };
    }

    case 'quick_scalp': {
      const chain = String(p.chain || 'solana') as ChainId;
      const tokenAddress = String(p.tokenAddress || '');
      const tokenSymbol = String(p.tokenSymbol || 'TOKEN');
      const tokenName = String(p.tokenName || tokenSymbol);
      const priceUsd = Number(p.priceUsd ?? p.entryPriceUsd ?? 0);
      const amountUsd = Math.max(5, Math.min(250, Number(p.amountUsd || 10)));
      if (!tokenAddress || priceUsd <= 0) throw new Error('اطلاعات توکن برای اسکلپ ناقص است.');
      const res = await openQuickScalpPosition(env, walletAddress, {
        chain,
        tokenAddress,
        tokenSymbol,
        tokenName,
        tokenImage: p.tokenImage ? String(p.tokenImage) : undefined,
        pairAddress: p.pairAddress ? String(p.pairAddress) : undefined,
        priceUsd,
        amountUsd,
        tpslUnit: 'percent',
        slValue: Number(p.slValue || 14),
        trailingSlEnabled: p.trailingSlEnabled !== false,
        autoBreakevenAfterTp1: p.autoBreakevenAfterTp1 !== false,
        tp1Target: Number(p.tp1Target || 25),
        tp1SellPct: 40,
        tp2Target: Number(p.tp2Target || 55),
        tp2SellPct: 35,
        tp3Target: Number(p.tp3Target || 110),
        tp3SellPct: 25,
      });
      return {
        ok: true,
        messageFa: `اسکلپ محافظت‌شده ${res.position.tokenSymbol} به مبلغ $${amountUsd} با موفقیت باز شد`,
        messageEn: `Protected Quick Scalp on ${res.position.tokenSymbol} ($${amountUsd}) opened`,
        data: { position: res.position },
      };
    }

    default:
      return {
        ok: false,
        messageFa: 'نوع دستور پشتیبانی نمی‌شود.',
        messageEn: 'Unsupported action kind.',
      };
  }
}
