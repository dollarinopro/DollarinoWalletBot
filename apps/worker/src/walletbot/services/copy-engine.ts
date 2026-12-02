import {
  applyCompoundTradeSettlement,
  computeAiConsensusScaleIn,
  computeAllowedTradeSizeUsd,
  computeConsensusConfidencePct,
  computePerTokenRemainingCapUsd,
  computeRealisticDexCost,
  computeTpSlPrices,
  evaluateOpenPositionTick,
  getEngineCompoundConfig,
  mergeIntoOpenPosition,
  normalizeTpSellPcts,
  round2,
  type ChainId,
  type CopyPosition,
  type CopyRule,
  type ExecutionMode,
  type ExitMode,
  type PerTradeMode,
  type SpeedTier,
  type TpSlUnit,
  type VaultId,
} from '@dollarino/core';
import type { Env } from '../env.js';
import { maybeRunScheduled24hDigest, publishSingleTradeResultToChannel } from '../telegram/publisher.js';
import { recordAutonomousTickForAiLearning, recordTradeOutcomeForAiLearning } from './ai-learning-engine.js';
import {
  addJournalEntry,
  adjustSubVaultBalanceUsd,
  getCompoundPlanState,
  getCompoundStrategyState,
  getOrCreateWalletSession,
  getTokenSecurityListStatus,
  getWalletGuardrails,
  getWalletSessionState,
  listActiveTradingWalletAddresses,
  listCopyRules,
  listPositions,
  makeId,
  recordBlockedThreat,
  recordBotEvent,
  saveCompoundStrategyState,
  updateWalletRow,
  upsertCopyRule,
  upsertPosition,
  vaultForPositionSource,
  withWalletLock,
} from '../db/store.js';
import { fetchLiveMemeRadar, fetchLiveTokenPriceUsd } from './dexscreener.js';
import { fetchLiveDexSwapQuote, preflightLiveTrade } from './live-executor.js';
import { enforcePreTradeSecurityGate, scanTokenSecurity } from './security-shield.js';
import { getTraderByIdOrAddress } from './traders.js';
import { runAiSleepGuardian } from './ai-guardian.js';
import { runCompoundHunterScan, settleCompoundPositionClosed } from './compound-hunter.js';

const lastCompoundAutoScanAt = new Map<string, number>();
const lastHeartbeatDbSyncAt = new Map<string, number>();
const lastPositionDbWrite = new Map<string, { priceUsd: number; ts: number }>();
let lastDoEnsureAt = 0;

/**
 * Releases isolated rule budgets accurately when a single or multi-trader merged position closes.
 */
async function releasePositionBudgetsToRules(
  env: Env,
  walletAddress: string,
  pos: CopyPosition,
  totalPnlDelta: number,
  nowIso: string
): Promise<void> {
  const rules = await listCopyRules(env, walletAddress);
  const byId = new Map(rules.map((r) => [r.id, r]));
  const paidContributors = (pos.contributors || []).filter((c) => !c.signalOnly && c.addedUsd > 0);

  if (paidContributors.length > 0) {
    const totalAdded = Math.max(0.01, paidContributors.reduce((s, c) => s + c.addedUsd, 0));
    for (const c of paidContributors) {
      const rule = byId.get(c.ruleId);
      if (!rule) continue;
      rule.spentBudgetUsd = round2(Math.max(0, rule.spentBudgetUsd - c.addedUsd));
      rule.realizedPnlUsd = round2(rule.realizedPnlUsd + totalPnlDelta * (c.addedUsd / totalAdded));
      rule.updatedAt = nowIso;
      await upsertCopyRule(env, rule);
    }
    return;
  }

  if (pos.ruleId && byId.has(pos.ruleId)) {
    const rule = byId.get(pos.ruleId)!;
    rule.spentBudgetUsd = round2(Math.max(0, rule.spentBudgetUsd - pos.initialAmountUsd));
    rule.realizedPnlUsd = round2(rule.realizedPnlUsd + totalPnlDelta);
    rule.updatedAt = nowIso;
    await upsertCopyRule(env, rule);
  }
}

/**
 * Automatically creates a structured AI Trading Journal entry whenever a position closes
 * (if `autoJournalOnClose` is enabled in wallet guardrails).
 */
function recordAutoTradeJournal(walletAddress: string, pos: CopyPosition): void {
  const guardrails = getWalletGuardrails(walletAddress);
  if (!guardrails.autoJournalOnClose) return;

  const roiPct = pos.initialAmountUsd > 0 ? round2((pos.realizedPnlUsd / pos.initialAmountUsd) * 100) : 0;
  const isWin = pos.realizedPnlUsd >= 0;
  const confluence = pos.confluenceCount || pos.contributors?.length || 1;
  const reasonMap: Record<string, string> = {
    TP3_FULL_EXIT: 'خروج کامل در تارگت سوم (TP3)',
    PROFIT_LOCK_TRAIL: 'سیو سود قفل‌شده سود مرکب با تریلینگ',
    MIRROR_TRADER_EXIT: 'فروش هم‌زمان با خروج تریدر دنبال‌شده (Mirror Sell)',
    TRAILING_SL: 'حفظ سود با حد ضرر متحرک (Trailing SL)',
    BREAKEVEN_SL: 'خروج ریسک‌فری در نقطه ورود (Breakeven)',
    STOP_LOSS: 'فعال شدن حد ضرر حفاظتی (Stop Loss)',
    MANUAL_CLOSE: 'بستن دستی پوزیشن توسط کاربر',
  };
  const reasonLabel = reasonMap[pos.closeReason || ''] || pos.closeReason || 'بسته‌شده';
  const strengths: string[] = [];
  const mistakes: string[] = [];
  const actionPlan: string[] = [];

  if (isWin) {
    strengths.push(`سود محقق‌شده +$${pos.realizedPnlUsd} (${roiPct >= 0 ? '+' : ''}${roiPct}%) با ${reasonLabel}`);
    if (pos.tp1Hit) strengths.push('سیو سود مرحله‌ای TP1/TP2 به درستی عمل کرد.');
    if (confluence > 1) strengths.push(`تأیید هم‌نظر ${confluence} تریدر نهنگ روی ${pos.tokenSymbol} کیفیت ورود را بالا برد.`);
    actionPlan.push('این الگو و تریدر را در واچ‌لیست اولویت بالا نگه دار و از افزایش ناگهانی حجم (Over-sizing) پرهیز کن.');
  } else {
    mistakes.push(`معامله ${pos.tokenSymbol} با زیان $${pos.realizedPnlUsd} (${roiPct}%) بسته شد (${reasonLabel}).`);
    if (pos.safetyScore < 72) mistakes.push(`امتیاز امنیتی توکن (${pos.safetyScore}/100) لب مرز بود.`);
    if (pos.closeReason === 'STOP_LOSS') {
      strengths.push('حد ضرر به‌موقع فعال شد و جلوی ریزش عمیق‌تر و نابودی سرمایه را گرفت.');
      actionPlan.push(`به لطف دوره تنفس ${guardrails.postSlCooldownMinutes} دقیقه‌ای، بلافاصله وارد همین توکن نمی‌شویم.`);
    } else {
      actionPlan.push('قبل از خروج دستی، بررسی کن آیا بر اساس برنامه بوده یا از روی ترس/فومو.');
    }
  }

  const disciplineScore = isWin
    ? Math.min(98, 80 + (pos.tp1Hit ? 8 : 0) + (confluence > 1 ? 6 : 0))
    : pos.closeReason === 'STOP_LOSS' || pos.closeReason === 'BREAKEVEN_SL'
      ? 74
      : 58;

  addJournalEntry(walletAddress, {
    type: 'auto_trade',
    title: `${isWin ? '' : ''} گزارش خودکار معامله ${pos.tokenSymbol} (${roiPct >= 0 ? '+' : ''}${roiPct}%)`,
    summary: `${reasonLabel} | ورود $${pos.entryPriceUsd.toFixed(6)} ← خروج $${pos.currentPriceUsd.toFixed(6)} | حجم $${pos.initialAmountUsd} | سود/زیان: ${pos.realizedPnlUsd >= 0 ? '+' : '-'}$${Math.abs(pos.realizedPnlUsd)}${confluence > 1 ? ` | هم‌نظری ${confluence} تریدر` : ''}`,
    mood: isWin ? 'confident' : pos.closeReason === 'STOP_LOSS' ? 'calm' : 'fearful',
    disciplineScore,
    positionId: pos.id,
    tokenSymbol: pos.tokenSymbol,
    chain: pos.chain,
    traderName: pos.traderName || (pos.source === 'quick_scalp' ? 'Quick Scalp' : 'Copy Bot'),
    pnlUsd: pos.realizedPnlUsd,
    roiPct,
    mistakes,
    strengths,
    actionPlan,
    tags: [
      pos.chain,
      pos.tokenSymbol,
      isWin ? 'برنده' : 'استاپ‌لاس',
      ...(confluence > 1 ? ['هم‌نظری-نهنگ‌ها'] : []),
      pos.source === 'quick_scalp' ? 'اسکلپ' : 'کپی‌ترید',
    ],
    aiGenerated: true,
  });
}

export interface CreateRuleInput {
  traderId: string;
  traderName?: string;
  traderAddress?: string;
  chain?: ChainId;
  mode?: ExecutionMode;
  allocatedBudgetUsd: number;
  perTradeMode: PerTradeMode;
  perTradeValue: number;
  maxOpenPositions?: number;
  tpslUnit: TpSlUnit;
  slValue: number;
  trailingSlEnabled: boolean;
  autoBreakevenAfterTp1: boolean;
  tp1Target: number;
  tp1SellPct: number;
  tp2Target: number;
  tp2SellPct: number;
  tp3Target: number;
  tp3SellPct: number;
  exitMode: ExitMode;
  maxSlippagePct?: number;
  maxEntryDeviationPct?: number;
  speedTier?: SpeedTier;
  antiRugMinScore?: number;
  minLiquidityUsd?: number;
}

export async function createOrUpdateCopyRule(
  env: Env,
  walletAddress: string,
  input: CreateRuleInput
): Promise<CopyRule> {
  const session = await getOrCreateWalletSession(env, walletAddress);
  const trader = getTraderByIdOrAddress(input.traderId);
  const [tp1Sell, tp2Sell, tp3Sell] = normalizeTpSellPcts(input.tp1SellPct, input.tp2SellPct, input.tp3SellPct);

  const nowIso = new Date().toISOString();
  const existingRules = await listCopyRules(env, walletAddress);
  const existingForTrader = existingRules.find((r) => r.traderId === input.traderId);

  const rule: CopyRule = {
    id: existingForTrader?.id || makeId('rule'),
    walletAddress,
    traderId: input.traderId,
    traderName: input.traderName || trader?.name || `Trader ${input.traderId.slice(0, 8)}`,
    traderAddress: input.traderAddress || trader?.address || input.traderId,
    chain: input.chain || trader?.chain || 'solana',
    status: session.killSwitchEngaged ? 'paused' : 'active',
    mode: (input.mode === 'live_vault' ? 'live_vault' : input.mode === 'paper' ? 'paper' : session.executionMode),
    allocatedBudgetUsd: round2(Math.max(1, input.allocatedBudgetUsd)),
    spentBudgetUsd: existingForTrader?.spentBudgetUsd ?? 0,
    perTradeMode: input.perTradeMode,
    perTradeValue: round2(Math.max(1, input.perTradeValue)),
    maxOpenPositions: Math.max(1, Math.min(10, Math.round(input.maxOpenPositions ?? 2))),
    tpslUnit: input.tpslUnit,
    slValue: Math.max(0.5, input.slValue),
    trailingSlEnabled: Boolean(input.trailingSlEnabled),
    autoBreakevenAfterTp1: Boolean(input.autoBreakevenAfterTp1),
    tp1Target: Math.max(0.5, input.tp1Target),
    tp1SellPct: tp1Sell,
    tp2Target: Math.max(1, input.tp2Target),
    tp2SellPct: tp2Sell,
    tp3Target: Math.max(1.5, input.tp3Target),
    tp3SellPct: tp3Sell,
    exitMode: input.exitMode,
    maxSlippagePct: Math.max(0.2, Math.min(20, input.maxSlippagePct ?? 1.5)),
    maxEntryDeviationPct: Math.max(1, Math.min(35, input.maxEntryDeviationPct ?? 6)),
    speedTier: input.speedTier ?? 'turbo',
    antiRugMinScore: Math.max(0, Math.min(95, Math.round(input.antiRugMinScore ?? 60))),
    minLiquidityUsd: Math.max(1000, input.minLiquidityUsd ?? 20_000),
    totalTrades: existingForTrader?.totalTrades ?? 0,
    realizedPnlUsd: existingForTrader?.realizedPnlUsd ?? 0,
    followedAt: existingForTrader?.followedAt ?? nowIso,
    aiConsensusScaleInEnabled: true,
    maxConsensusMultiplier: 1.8,
    useCompoundStrategy: getCompoundStrategyState(walletAddress).enabledOnCopyTrade,
    createdAt: existingForTrader?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  await upsertCopyRule(env, rule);

  // If Kill Switch was previously engaged, lift kill-switch safely; only re-enable auto-loop if user already accepted terms
  if (session.killSwitchEngaged) {
    const gr = getWalletGuardrails(walletAddress);
    await updateWalletRow(env, walletAddress, {
      killSwitchEngaged: false,
      sessionKeyActive: true,
      autoLoopEnabled: Boolean(gr.botTermsAccepted),
    });
    rule.status = 'active';
    await upsertCopyRule(env, rule);
  }

  await recordBotEvent(env, {
    walletAddress,
    level: 'success',
    category: 'engine',
    title: `ربات کپی‌ترید ${rule.traderName} فعال شد`,
    detail: `بودجه اختصاصی ایزوله: $${rule.allocatedBudgetUsd} | SL: ${rule.slValue}${rule.tpslUnit === 'percent' ? '%' : '$'} | 3TP: ${rule.tp1Target}/${rule.tp2Target}/${rule.tp3Target}${rule.tpslUnit === 'percent' ? '%' : '$'} | اجرا ۲۴/۷ ابری`,
    chain: rule.chain,
    latencyMs: 18,
  });

  // Ensure Durable Object autonomous 24/7 alarm is scheduled on Cloudflare
  await ensureDurableObjectRunning(env);

  return rule;
}

export async function openQuickScalpPosition(
  env: Env,
  walletAddress: string,
  input: {
    chain: ChainId;
    tokenAddress: string;
    tokenSymbol: string;
    tokenName: string;
    tokenImage?: string;
    pairAddress?: string;
    priceUsd: number;
    liquidityUsd?: number;
    amountUsd: number;
    tpslUnit: TpSlUnit;
    slValue: number;
    tp1Target: number;
    tp1SellPct: number;
    tp2Target: number;
    tp2SellPct: number;
    tp3Target: number;
    tp3SellPct: number;
    trailingSlEnabled: boolean;
    autoBreakevenAfterTp1: boolean;
    antiRugMinScore?: number;
  }
): Promise<{ position: CopyPosition; securityScore: number; latencyMs: number }> {
  return withWalletLock(walletAddress, async () => {
    const started = Date.now();
    const session = await getOrCreateWalletSession(env, walletAddress);
    const amountUsd = round2(Math.max(1, input.amountUsd));

    if (session.radarVaultBalanceUsd < amountUsd) {
      throw new Error(
        `موجودی آزاد «خزانه رادار دکس‌اسکنر» ($${session.radarVaultBalanceUsd}) برای خرید $${amountUsd} کافی نیست. ابتدا از کیف‌پول اصلی یا خزانه دیگر به خزانه رادار واریز کنید.`
      );
    }

    // Mandatory Unified Pre-Trade Security Shield Gate (Blacklist + Honeypot + Tax + Min Score)
    const minScore = input.antiRugMinScore ?? 60;
    const secGate = await enforcePreTradeSecurityGate({
      walletAddress,
      chain: input.chain,
      tokenAddress: input.tokenAddress,
      tokenSymbol: input.tokenSymbol,
      minSafetyScore: minScore,
      source: 'quick_scalp',
    });
    const sec = secGate.report;
    if (!secGate.allowed) {
      const reasonText = secGate.blockReasons.join(' · ');
      await recordBotEvent(env, {
        walletAddress,
        level: 'danger',
        category: 'shield',
        title: `خرید ${input.tokenSymbol} توسط سپر امنیتی پیش از معامله مسدود شد`,
        detail: reasonText,
        chain: input.chain,
        tokenSymbol: input.tokenSymbol,
        latencyMs: Date.now() - started,
      });
      throw new Error(`سپر امنیتی: ${reasonText}`);
    }

    const spotPrice = (await fetchLiveTokenPriceUsd(input.chain, input.tokenAddress)) || input.priceUsd;
    const maxSlippagePct = session.defaultSlippagePct ?? 2.5;
    let poolLiquidityUsd = Math.max(4_000, Number(input.liquidityUsd || 65_000));
    let entryImpactPct = 0.15;
    let entryFeeAndGasUsd = 0.04;
    let entryRouterName = input.chain === 'solana' ? 'Jupiter V6 Sim' : 'DEX Aggregator Sim';
    let resolvedSpotPrice = spotPrice;

    if (session.executionMode === 'live_vault') {
      const pre = await preflightLiveTrade({
        session,
        vault: 'radar',
        chain: input.chain,
        tokenAddress: input.tokenAddress,
        amountUsd,
        fallbackPriceUsd: spotPrice,
        maxSlippagePct,
      });
      if (!pre.allowed) {
        await recordBotEvent(env, {
          walletAddress,
          level: 'warn',
          category: 'shield',
          title: `[حساب واقعی] اسکلپ ${input.tokenSymbol} توسط محافظ روتر DEX متوقف شد`,
          detail: pre.reasonFa || pre.reasonEn || 'Live DEX preflight check failed',
          chain: input.chain,
          tokenSymbol: input.tokenSymbol,
          latencyMs: Date.now() - started,
        });
        throw new Error(pre.reasonFa || 'Live DEX preflight check failed');
      }
      if (pre.quote) {
        resolvedSpotPrice = pre.quote.effectivePriceUsd || spotPrice;
        entryImpactPct = pre.quote.priceImpactPct;
        entryFeeAndGasUsd = pre.quote.estimatedFeeUsd;
        entryRouterName = pre.quote.routerName;
      }
    } else {
      // Demo (Paper) mirrors Real execution: live DEX quote + AMM slippage + DEX fee + network gas
      const quote =
        process.env.VITEST === 'true'
          ? null
          : await fetchLiveDexSwapQuote({
              chain: input.chain,
              tokenAddress: input.tokenAddress,
              amountUsd,
              fallbackPriceUsd: spotPrice,
              maxSlippagePct,
            }).catch(() => null);

      const fallbackCost = computeRealisticDexCost({
        chain: input.chain,
        amountUsd,
        liquidityUsd: input.liquidityUsd,
        overrideImpactPct: quote?.priceImpactPct,
        overrideGasUsd: quote?.estimatedGasUsd,
      });
      poolLiquidityUsd = fallbackCost.poolLiquidityUsd;
      if (quote && quote.ok) {
        resolvedSpotPrice = quote.effectivePriceUsd || spotPrice;
        entryImpactPct = quote.priceImpactPct;
        entryFeeAndGasUsd = quote.estimatedFeeUsd;
        entryRouterName = quote.routerName;
        if (!quote.slippagePass) {
          throw new Error(
            `اسلیپیج تخمینی ${input.tokenSymbol} (${quote.priceImpactPct.toFixed(2)}%) از سقف مجاز (${maxSlippagePct}%) بیشتر است — معامله دمو دقیقاً مشابه حساب واقعی مسدود شد.`
          );
        }
      } else {
        entryImpactPct = fallbackCost.impactPct;
        entryFeeAndGasUsd = fallbackCost.swapFeeAndGasUsd;
      }
    }

    const cappedEntryFeeUsd = Math.min(round2(amountUsd * 0.45), round2(entryFeeAndGasUsd));
    const netInvestedUsd = round2(Math.max(0.5, amountUsd - cappedEntryFeeUsd));
    const entrySlippageCostUsd = round2(netInvestedUsd * (entryImpactPct / 100));
    const effectiveEntryPriceUsd = resolvedSpotPrice * (1 + entryImpactPct / 100);
    const initialUnrealizedPnlUsd = round2(netInvestedUsd * (resolvedSpotPrice / effectiveEntryPriceUsd - 1));
    const totalEntryEstimatedFeesUsd = round2(cappedEntryFeeUsd + entrySlippageCostUsd);
    const modeTag = session.executionMode === 'live_vault' ? 'حساب واقعی' : 'دمو هم‌تراز واقعی';
    const liveRouteNote = ` · [${modeTag} · ${entryRouterName} · اسلیپیج ${entryImpactPct.toFixed(2)}% · کارمزد/گس $${cappedEntryFeeUsd}]`;

    const [tp1Sell, tp2Sell, tp3Sell] = normalizeTpSellPcts(input.tp1SellPct, input.tp2SellPct, input.tp3SellPct);
    const levels = computeTpSlPrices({
      entryPriceUsd: effectiveEntryPriceUsd,
      positionSizeUsd: netInvestedUsd,
      unit: input.tpslUnit,
      slValue: input.slValue,
      tp1Target: input.tp1Target,
      tp2Target: input.tp2Target,
      tp3Target: input.tp3Target,
    });

    const nowIso = new Date().toISOString();
    const cs = getCompoundStrategyState(walletAddress);
    const compoundActive = Boolean(cs.enabledOnDexRadar);
    const radarCompoundCfg = getEngineCompoundConfig(cs, 'radar');
    const pos: CopyPosition = {
      id: makeId('pos'),
      walletAddress,
      source: 'quick_scalp',
      mode: session.executionMode,
      chain: input.chain,
      tokenAddress: input.tokenAddress,
      tokenSymbol: input.tokenSymbol,
      tokenName: input.tokenName,
      tokenImage: input.tokenImage,
      pairAddress: input.pairAddress,
      entryPriceUsd: effectiveEntryPriceUsd,
      currentPriceUsd: resolvedSpotPrice,
      highestPriceUsd: Math.max(effectiveEntryPriceUsd, resolvedSpotPrice),
      initialAmountUsd: netInvestedUsd,
      remainingAmountUsd: netInvestedUsd,
      remainingPct: 100,
      realizedPnlUsd: round2(-cappedEntryFeeUsd),
      unrealizedPnlUsd: initialUnrealizedPnlUsd,
      tpslUnit: input.tpslUnit,
      slPriceUsd: levels.slPriceUsd,
      slValue: input.slValue,
      trailingSlEnabled: compoundActive ? true : input.trailingSlEnabled,
      autoBreakevenAfterTp1: input.autoBreakevenAfterTp1,
      breakevenActive: false,
      compoundManaged: compoundActive,
      profitLockTriggerPct: compoundActive ? radarCompoundCfg.profitLockTriggerPct : undefined,
      profitLockArmed: false,
      trailingRetracePct: compoundActive ? radarCompoundCfg.trailingRetracePct : undefined,
      tp1PriceUsd: levels.tp1PriceUsd,
      tp1Target: input.tp1Target,
      tp1SellPct: tp1Sell,
      tp1Hit: false,
      tp2PriceUsd: levels.tp2PriceUsd,
      tp2Target: input.tp2Target,
      tp2SellPct: tp2Sell,
      tp2Hit: false,
      tp3PriceUsd: levels.tp3PriceUsd,
      tp3Target: input.tp3Target,
      tp3SellPct: tp3Sell,
      tp3Hit: false,
      safetyScore: sec.safetyScore,
      estimatedFeesUsd: totalEntryEstimatedFeesUsd,
      poolLiquidityUsd,
      entrySlippagePct: entryImpactPct,
      entryFeeUsd: cappedEntryFeeUsd,
      status: 'open',
      openedAt: nowIso,
      updatedAt: nowIso,
    };

    await adjustSubVaultBalanceUsd(env, walletAddress, 'radar', -amountUsd);
    await upsertPosition(env, pos);

    const latencyMs = Date.now() - started;
    await recordBotEvent(env, {
      walletAddress,
      level: 'success',
      category: 'buy',
      title: `اسکلپ سریع رادار ${pos.tokenSymbol} ($${amountUsd}) باز شد`,
      detail: `از خزانه مجزای رادار دکس‌اسکنر | امنیت ${sec.safetyScore}/100 تایید شد | SL و ۳ حد سود ۲۴/۷ ابری فعال شدند${liveRouteNote}`,
      chain: pos.chain,
      tokenSymbol: pos.tokenSymbol,
      latencyMs,
    });

    await ensureDurableObjectRunning(env);
    return { position: pos, securityScore: sec.safetyScore, latencyMs };
  });
}

export async function manualClosePosition(
  env: Env,
  walletAddress: string,
  positionId: string,
  closePct = 100
): Promise<CopyPosition> {
  return withWalletLock(walletAddress, async () => {
    const positions = await listPositions(env, walletAddress, 'open');
    const pos = positions.find((p) => p.id === positionId);
    if (!pos) throw new Error('پوزیشن باز مورد نظر یافت نشد.');

    const pctToSell = Math.max(1, Math.min(100, closePct));
    const sliceOfRemaining = pctToSell / 100;
    const costSlice = round2(pos.remainingAmountUsd * sliceOfRemaining);
    const grossProceeds = round2(costSlice * (pos.currentPriceUsd / pos.entryPriceUsd));
    const exitCost = computeRealisticDexCost({
      chain: pos.chain,
      amountUsd: grossProceeds,
      liquidityUsd: pos.poolLiquidityUsd,
    });
    const exitDeductUsd = Math.min(grossProceeds, exitCost.totalImpactAndFeeUsd);
    const proceeds = round2(Math.max(0, grossProceeds - exitDeductUsd));
    const pnlDelta = round2(proceeds - costSlice);
    const nowIso = new Date().toISOString();

    pos.realizedPnlUsd = round2(pos.realizedPnlUsd + pnlDelta);
    pos.estimatedFeesUsd = round2((pos.estimatedFeesUsd || 0) + exitDeductUsd);
    pos.remainingAmountUsd = round2(Math.max(0, pos.remainingAmountUsd - costSlice));
    pos.remainingPct = round2(Math.max(0, pos.remainingPct * (1 - sliceOfRemaining)));
    pos.updatedAt = nowIso;

    const targetVault = vaultForPositionSource(pos.source);
    let compoundSkimUsd = 0;

    if (pctToSell >= 99 || pos.remainingPct <= 0.5) {
      pos.remainingAmountUsd = 0;
      pos.remainingPct = 0;
      pos.unrealizedPnlUsd = 0;
      pos.status = 'closed';
      pos.closeReason = 'MANUAL_CLOSE';
      pos.closedAt = nowIso;

      // Release isolated budget allocations back to all contributing copy-trade rules
      await releasePositionBudgetsToRules(env, walletAddress, pos, pnlDelta, nowIso);
      recordAutoTradeJournal(walletAddress, pos);
      recordTradeOutcomeForAiLearning(walletAddress, pos);
      void publishSingleTradeResultToChannel(env, pos).catch(() => undefined);
      compoundSkimUsd = settleCompoundPositionClosed(walletAddress, pos, nowIso);
      if (pos.compoundManaged) {
        const csBefore = getCompoundStrategyState(walletAddress);
        const targetEngine = pos.source === 'quick_scalp' ? 'radar' : 'copy';
        const usedCfg = getEngineCompoundConfig(csBefore, targetEngine);
        const settled = applyCompoundTradeSettlement(csBefore, pos.realizedPnlUsd, {
          target: targetEngine,
          profitLockWasArmed: pos.profitLockArmed,
          nowIso,
        });
        saveCompoundStrategyState(walletAddress, settled.next);
        if (settled.addedToTradeStakeUsd > 0 || settled.addedToReserveUsd > 0) {
          const updatedCfg = getEngineCompoundConfig(settled.next, targetEngine);
          await recordBotEvent(env, {
            walletAddress,
            level: 'success',
            category: 'vault',
            title: `تقسیم سود مرکب (${targetEngine === 'radar' ? 'رادار دکس' : 'کپی‌ترید'}) ${pos.tokenSymbol}: +$${settled.addedToTradeStakeUsd} ترید / +$${settled.addedToReserveUsd} پشتوانه`,
            detail: `مبلغ ترید فعال جدید: $${updatedCfg.activeTradeStakeUsd} | پشتوانه جدید: $${updatedCfg.reserveBackingUsd} (${usedCfg.reinvestToTradePct}% / ${usedCfg.reserveSharePct}%)`,
            chain: pos.chain,
            tokenSymbol: pos.tokenSymbol,
            pnlUsd: pos.realizedPnlUsd,
          });
        }
      }
    } else {
      pos.unrealizedPnlUsd = round2(pos.remainingAmountUsd * (pos.currentPriceUsd / pos.entryPriceUsd - 1));
    }

    await upsertPosition(env, pos);
    const netReturnToVault = round2(Math.max(0, proceeds - compoundSkimUsd));
    await adjustSubVaultBalanceUsd(env, walletAddress, targetVault, netReturnToVault);
    if (compoundSkimUsd > 0) {
      const s = await getWalletSessionState(env, walletAddress);
      await updateWalletRow(env, walletAddress, {
        mainWalletBalanceUsd: round2(s.mainWalletBalanceUsd + compoundSkimUsd),
      });
    }

    const vaultLabelFa =
      targetVault === 'compound'
        ? 'خزانه سود مرکب'
        : targetVault === 'radar'
          ? 'خزانه رادار دکس'
          : 'خزانه کپی‌ترید';

    await recordBotEvent(env, {
      walletAddress,
      level: pnlDelta >= 0 ? 'success' : 'warn',
      category: 'tp',
      title: `فروش دستی ${pctToSell}% از ${pos.tokenSymbol}`,
      detail: `مبلغ $${netReturnToVault} به ${vaultLabelFa} برگشت${compoundSkimUsd > 0 ? ` (+$${compoundSkimUsd} قفل سود به کیف‌پول اصلی)` : ''} | اسلیپیج خروج ${exitCost.impactPct.toFixed(2)}% و کارمزد/گس $${exitDeductUsd} کسر شد | سود/زیان: ${pnlDelta >= 0 ? '+' : ''}$${pnlDelta}`,
      chain: pos.chain,
      tokenSymbol: pos.tokenSymbol,
      pnlUsd: pnlDelta,
      latencyMs: 24,
    });

    return pos;
  });
}

export async function updateOpenPositionTpSl(
  env: Env,
  walletAddress: string,
  positionId: string,
  patch: {
    slValue?: number;
    tp1Target?: number;
    tp2Target?: number;
    tp3Target?: number;
    trailingSlEnabled?: boolean;
    autoBreakevenAfterTp1?: boolean;
    moveSlToBreakevenNow?: boolean;
  }
): Promise<CopyPosition> {
  return withWalletLock(walletAddress, async () => {
    const positions = await listPositions(env, walletAddress, 'open');
    const pos = positions.find((p) => p.id === positionId);
    if (!pos) throw new Error('پوزیشن باز مورد نظر یافت نشد.');

    const nowIso = new Date().toISOString();
    const nextSl = patch.slValue !== undefined ? Math.max(0.5, patch.slValue) : pos.slValue;
    const nextTp1 = patch.tp1Target !== undefined ? Math.max(0.5, patch.tp1Target) : pos.tp1Target;
    const nextTp2 = patch.tp2Target !== undefined ? Math.max(1, patch.tp2Target) : pos.tp2Target;
    const nextTp3 = patch.tp3Target !== undefined ? Math.max(1.5, patch.tp3Target) : pos.tp3Target;

    const levels = computeTpSlPrices({
      entryPriceUsd: pos.entryPriceUsd,
      positionSizeUsd: pos.initialAmountUsd,
      unit: pos.tpslUnit,
      slValue: nextSl,
      tp1Target: nextTp1,
      tp2Target: nextTp2,
      tp3Target: nextTp3,
    });

    pos.slValue = nextSl;
    pos.tp1Target = nextTp1;
    pos.tp2Target = nextTp2;
    pos.tp3Target = nextTp3;
    pos.tp1PriceUsd = levels.tp1PriceUsd;
    pos.tp2PriceUsd = levels.tp2PriceUsd;
    pos.tp3PriceUsd = levels.tp3PriceUsd;

    if (patch.trailingSlEnabled !== undefined) pos.trailingSlEnabled = Boolean(patch.trailingSlEnabled);
    if (patch.autoBreakevenAfterTp1 !== undefined) pos.autoBreakevenAfterTp1 = Boolean(patch.autoBreakevenAfterTp1);

    if (patch.moveSlToBreakevenNow) {
      pos.slPriceUsd = pos.entryPriceUsd;
      pos.breakevenActive = true;
    } else {
      pos.slPriceUsd = levels.slPriceUsd;
    }
    pos.updatedAt = nowIso;

    await upsertPosition(env, pos);

    await recordBotEvent(env, {
      walletAddress,
      level: 'info',
      category: 'engine',
      title: patch.moveSlToBreakevenNow
        ? `پوزیشن ${pos.tokenSymbol} ریسک‌فری شد (SL = ورود)`
        : `تنظیمات SL / 3-TP پوزیشن ${pos.tokenSymbol} بروزرسانی شد`,
      detail: `SL جدید: $${pos.slPriceUsd.toFixed(6)} | TP1/2/3: +${pos.tp1Target}/${pos.tp2Target}/${pos.tp3Target}${pos.tpslUnit === 'percent' ? '%' : '$'}`,
      chain: pos.chain,
      tokenSymbol: pos.tokenSymbol,
      latencyMs: 12,
    });

    return pos;
  });
}

export async function closeAllOpenPositions(
  env: Env,
  walletAddress: string,
  filter: 'all' | 'profitable' | 'losing' = 'all',
  vault?: VaultId
): Promise<{
  filter: 'all' | 'profitable' | 'losing';
  vault?: VaultId;
  closedCount: number;
  skippedCount: number;
  returnedUsd: number;
  netPnlUsd: number;
}> {
  const allOpen = await listPositions(env, walletAddress, 'open');
  const openPos = vault ? allOpen.filter((p) => vaultForPositionSource(p.source) === vault) : allOpen;
  let closedCount = 0;
  let skippedCount = 0;
  let returnedUsd = 0;
  let netPnlUsd = 0;

  for (const p of openPos) {
    const livePnl = round2(p.unrealizedPnlUsd + p.realizedPnlUsd);
    if (filter === 'profitable' && livePnl <= 0) {
      skippedCount++;
      continue;
    }
    if (filter === 'losing' && livePnl >= 0) {
      skippedCount++;
      continue;
    }
    const prevRealized = p.realizedPnlUsd;
    const closed = await manualClosePosition(env, walletAddress, p.id, 100);
    const netDelta = round2(closed.realizedPnlUsd - prevRealized);
    const actualProceeds = round2(Math.max(0, p.remainingAmountUsd + netDelta));
    closedCount++;
    returnedUsd = round2(returnedUsd + actualProceeds);
    netPnlUsd = round2(netPnlUsd + netDelta);
  }
  return { filter, vault, closedCount, skippedCount, returnedUsd, netPnlUsd };
}

export async function engageKillSwitch(
  env: Env,
  walletAddress: string,
  closeAllOpen = false
): Promise<{ pausedRules: number; closedPositions: number }> {
  const rules = await listCopyRules(env, walletAddress);
  let pausedRules = 0;
  for (const r of rules) {
    if (r.status === 'active') {
      r.status = 'paused';
      r.updatedAt = new Date().toISOString();
      await upsertCopyRule(env, r);
      pausedRules++;
    }
  }

  let closedPositions = 0;
  if (closeAllOpen) {
    const openPos = await listPositions(env, walletAddress, 'open');
    for (const p of openPos) {
      await manualClosePosition(env, walletAddress, p.id, 100);
      closedPositions++;
    }
  }

  await updateWalletRow(env, walletAddress, {
    killSwitchEngaged: true,
    sessionKeyActive: false,
    autoLoopEnabled: false,
  });

  await recordBotEvent(env, {
    walletAddress,
    level: 'danger',
    category: 'kill_switch',
    title: 'توقف اضطراری (Kill Switch) فعال شد',
    detail: `${pausedRules} ربات متوقف و کلید نشست ابری باطل شد${closedPositions > 0 ? ` (${closedPositions} پوزیشن بسته شد)` : ''}. دارایی اصلی کیف‌پول کاملاً امن است.`,
    latencyMs: 12,
  });

  return { pausedRules, closedPositions };
}

/**
 * Autonomous 24/7 Cloud Execution Tick — runs on Cloudflare Durable Object Alarm, Cron, or manual trigger!
 * Works even when the user's phone is off and internet is disconnected.
 */
// Cooldown cache for tokens rejected by GoPlus/RugCheck so the bot never retries or spams logs on the same risky token
const rejectedTokenCooldown = new Map<string, number>();
// Post-Stop-Loss re-entry cooldown per wallet+token to prevent revenge-buying a falling knife
const postSlTokenCooldown = new Map<string, number>();

export async function runAutonomousTickForWallet(
  env: Env,
  walletAddress: string,
  opts?: { forceSignalScan?: boolean }
): Promise<{
  checkedPositions: number;
  newEntries: number;
  triggeredEvents: number;
  latencyMs: number;
}> {
  return withWalletLock(walletAddress, async () => {
    const started = Date.now();
    const session = await getWalletSessionState(env, walletAddress);
    const guardrails = getWalletGuardrails(walletAddress);
    const nowIso = new Date().toISOString();

    await updateWalletRow(env, walletAddress, { lastHeartbeatAt: nowIso });

    if (session.killSwitchEngaged || !session.sessionKeyActive) {
      return { checkedPositions: 0, newEntries: 0, triggeredEvents: 0, latencyMs: Date.now() - started };
    }

    let vaultBalance = session.copyVaultBalanceUsd; // Copy-Trade bots ONLY draw from isolated Copy Vault!
    const vaultDeltas: Record<VaultId, number> = { copy: 0, radar: 0, compound: 0 };
    let skimToMainUsd = 0;
    let triggeredCount = 0;

    // 1. Monitor ALL open positions & execute TP1 / TP2 / TP3 / Auto-Breakeven / Trailing SL / SL
    const openPositions = await listPositions(env, walletAddress, 'open');
    const rules = await listCopyRules(env, walletAddress);
    const rulesById = new Map(rules.map((r) => [r.id, r]));

    for (const pos of openPositions) {
      let livePrice = await fetchLiveTokenPriceUsd(pos.chain, pos.tokenAddress);
      // Outlier-Tick Sanity Guard: if live price shows an abrupt >45% crash in a single tick, re-verify uncached before triggering SL
      if (livePrice !== null && livePrice > 0 && livePrice < pos.currentPriceUsd * 0.55) {
        const confirmed = await fetchLiveTokenPriceUsd(pos.chain, pos.tokenAddress, { bypassCache: true });
        if (confirmed !== null && confirmed > 0) {
          livePrice = confirmed;
        }
      }
      // In paper mode, if upstream price hasn't changed between rapid 12s polls, apply realistic UNBIASED low-noise micro tick
      let nextPrice = livePrice ?? pos.currentPriceUsd;
      if (pos.mode === 'paper' && Math.abs(nextPrice - pos.currentPriceUsd) / Math.max(1e-12, pos.currentPriceUsd) < 0.0005) {
        const drift = (Math.random() - 0.5) * 0.024; // realistic unbiased ±1.2% micro tick
        nextPrice = Math.max(pos.entryPriceUsd * 0.2, pos.currentPriceUsd * (1 + drift));
      }

      let evalRes = evaluateOpenPositionTick(pos, nextPrice, nowIso);

      // Real-Time Mirror Sell Mode: if rule is in `mirror_sell` mode and position is still open,
      // check whether the followed trader exited their position after the position opened (`followedAt` onward).
      if (evalRes.updated.status === 'open' && pos.ruleId && rulesById.has(pos.ruleId)) {
        const owningRule = rulesById.get(pos.ruleId)!;
        const effectiveExitMode = owningRule.exitMode || guardrails.defaultExitMode || 'hybrid';
        if (effectiveExitMode === 'mirror_sell') {
          const trader = getTraderByIdOrAddress(owningRule.traderId);
          const holdMinutes = (Date.now() - new Date(pos.openedAt).getTime()) / 60_000;
          const stillHeldByTrader = trader
            ? trader.holdings.some(
                (h) =>
                  h.tokenAddress.toLowerCase() === pos.tokenAddress.toLowerCase() ||
                  h.symbol.toUpperCase() === pos.tokenSymbol.toUpperCase()
              )
            : true;
          const traderTypicalHold = trader?.avgHoldMinutes ?? 45;
          const roiPctNow =
            evalRes.updated.entryPriceUsd > 0
              ? ((nextPrice - evalRes.updated.entryPriceUsd) / evalRes.updated.entryPriceUsd) * 100
              : 0;
          const mirrorExitTriggered =
            (!stillHeldByTrader && holdMinutes >= 2) ||
            (holdMinutes >= Math.max(8, traderTypicalHold) && (roiPctNow >= 4 || roiPctNow <= -6));

          if (mirrorExitTriggered) {
            const closePctPriceRatio =
              evalRes.updated.entryPriceUsd > 0 ? nextPrice / evalRes.updated.entryPriceUsd : 1;
            const grossOut = round2(evalRes.updated.remainingAmountUsd * closePctPriceRatio);
            const exitCost = computeRealisticDexCost({
              chain: evalRes.updated.chain,
              amountUsd: grossOut,
              liquidityUsd: evalRes.updated.poolLiquidityUsd,
            });
            const exitDeductUsd = Math.min(grossOut, exitCost.totalImpactAndFeeUsd);
            const netReturned = round2(Math.max(0, grossOut - exitDeductUsd));
            const pnlDelta = round2(netReturned - evalRes.updated.remainingAmountUsd);
            evalRes = {
              updated: {
                ...evalRes.updated,
                status: 'closed',
                remainingAmountUsd: 0,
                remainingPct: 0,
                realizedPnlUsd: round2(evalRes.updated.realizedPnlUsd + pnlDelta),
                unrealizedPnlUsd: 0,
                estimatedFeesUsd: round2((evalRes.updated.estimatedFeesUsd || 0) + exitDeductUsd),
                closeReason: 'MIRROR_TRADER_SELL',
                closedAt: nowIso,
                updatedAt: nowIso,
              },
              returnedToVaultUsd: round2(evalRes.returnedToVaultUsd + netReturned),
              triggeredEvents: [
                ...evalRes.triggeredEvents,
                {
                  type: 'tp3',
                  label: `فروش همگام با تریدر (${owningRule.traderName}) · اسلیپیج ${exitCost.impactPct.toFixed(2)}% و کارمزد/گس $${exitDeductUsd}`,
                  soldUsd: netReturned,
                  realizedPnlDeltaUsd: pnlDelta,
                  priceUsd: nextPrice,
                },
              ],
            };
          }
        }
      }

      const prevPersisted = lastPositionDbWrite.get(pos.id);
      const priceChangedPct =
        prevPersisted && prevPersisted.priceUsd > 0
          ? Math.abs(evalRes.updated.currentPriceUsd - prevPersisted.priceUsd) / prevPersisted.priceUsd
          : 1;
      const shouldPersistPos =
        evalRes.updated.status !== 'open' ||
        evalRes.triggeredEvents.length > 0 ||
        !prevPersisted ||
        priceChangedPct >= 0.005 ||
        Date.now() - prevPersisted.ts >= 180_000;

      if (shouldPersistPos) {
        await upsertPosition(env, evalRes.updated);
        lastPositionDbWrite.set(pos.id, { priceUsd: evalRes.updated.currentPriceUsd, ts: Date.now() });
      }
      // Keep local openPositions array synchronized in-memory
      Object.assign(pos, evalRes.updated);

      const posVault = vaultForPositionSource(pos.source);
      if (evalRes.returnedToVaultUsd > 0) {
        vaultDeltas[posVault] = round2(vaultDeltas[posVault] + evalRes.returnedToVaultUsd);
        if (posVault === 'copy') {
          vaultBalance = round2(vaultBalance + evalRes.returnedToVaultUsd);
        }
      }

      const totalEventPnl = round2(evalRes.triggeredEvents.reduce((s, e) => s + e.realizedPnlDeltaUsd, 0));

      if (evalRes.updated.status === 'closed') {
        await releasePositionBudgetsToRules(env, walletAddress, evalRes.updated, totalEventPnl, nowIso);
        recordAutoTradeJournal(walletAddress, evalRes.updated);
        recordTradeOutcomeForAiLearning(walletAddress, evalRes.updated);
        void publishSingleTradeResultToChannel(env, evalRes.updated).catch(() => undefined);
        const compoundSkim = settleCompoundPositionClosed(walletAddress, evalRes.updated, nowIso);
        if (compoundSkim > 0) {
          vaultDeltas.compound = round2(vaultDeltas.compound - compoundSkim);
          skimToMainUsd = round2(skimToMainUsd + compoundSkim);
        }

        // Apply Inline Compound Strategy Profit Split (per-engine: Copy-Trade or DEX Radar!)
        if (evalRes.updated.compoundManaged) {
          const csBefore = getCompoundStrategyState(walletAddress);
          const targetEngine = evalRes.updated.source === 'quick_scalp' ? 'radar' : 'copy';
          const usedCfg = getEngineCompoundConfig(csBefore, targetEngine);
          const settled = applyCompoundTradeSettlement(csBefore, evalRes.updated.realizedPnlUsd, {
            target: targetEngine,
            profitLockWasArmed: evalRes.updated.profitLockArmed,
            nowIso,
          });
          saveCompoundStrategyState(walletAddress, settled.next);
          if (settled.addedToTradeStakeUsd > 0 || settled.addedToReserveUsd > 0) {
            const updatedCfg = getEngineCompoundConfig(settled.next, targetEngine);
            await recordBotEvent(env, {
              walletAddress,
              level: 'success',
              category: 'vault',
              title: `سود مرکب (${targetEngine === 'radar' ? 'رادار دکس' : 'کپی‌ترید'}) ${evalRes.updated.tokenSymbol}: +$${settled.addedToTradeStakeUsd} ترید / +$${settled.addedToReserveUsd} پشتوانه`,
              detail: `سهم ${usedCfg.reinvestToTradePct}% به مبلغ ترید فعال ($${updatedCfg.activeTradeStakeUsd}) و سهم ${usedCfg.reserveSharePct}% به پشتوانه ($${updatedCfg.reserveBackingUsd}) اضافه شد.`,
              chain: evalRes.updated.chain,
              tokenSymbol: evalRes.updated.tokenSymbol,
              pnlUsd: evalRes.updated.realizedPnlUsd,
            });
          }
        }

        // Auto Profit Skim (for Copy/Radar positions): sweep % of realized profit into SAFE Main Personal Wallet!
        const skimPct = Math.max(0, Math.min(80, Number(guardrails.profitSkimPct || 0)));
        if (posVault !== 'compound' && skimPct > 0 && evalRes.updated.realizedPnlUsd > 0) {
          const curSubBal =
            (posVault === 'copy' ? session.copyVaultBalanceUsd : session.radarVaultBalanceUsd) +
            vaultDeltas[posVault];
          if (curSubBal > 1) {
            const skimAmt = round2(Math.min(curSubBal - 1, evalRes.updated.realizedPnlUsd * (skimPct / 100)));
            if (skimAmt >= 0.5) {
              vaultDeltas[posVault] = round2(vaultDeltas[posVault] - skimAmt);
              if (posVault === 'copy') vaultBalance = round2(vaultBalance - skimAmt);
              skimToMainUsd = round2(skimToMainUsd + skimAmt);
            }
          }
        }

        if (evalRes.updated.closeReason === 'STOP_LOSS' && guardrails.postSlCooldownMinutes > 0) {
          const slKey = `${walletAddress}:${pos.chain}:${pos.tokenAddress.toLowerCase()}`;
          postSlTokenCooldown.set(slKey, Date.now() + guardrails.postSlCooldownMinutes * 60_000);
        }
      } else if (totalEventPnl !== 0 && pos.ruleId && rulesById.has(pos.ruleId)) {
        const r = rulesById.get(pos.ruleId)!;
        r.realizedPnlUsd = round2(r.realizedPnlUsd + totalEventPnl);
        r.updatedAt = nowIso;
        await upsertCopyRule(env, r);
      }

      for (const ev of evalRes.triggeredEvents) {
        triggeredCount++;
        await recordBotEvent(env, {
          walletAddress,
          level: ev.type === 'sl' ? 'warn' : 'success',
          category: ev.type === 'sl' || ev.type === 'trailing_sl' ? 'sl' : 'tp',
          title: `${ev.label} برای ${pos.tokenSymbol} اجرا شد`,
          detail:
            ev.soldUsd > 0
              ? `فروش خودکار $${ev.soldUsd} و واریز به خزانه | سود/زیان: ${ev.realizedPnlDeltaUsd >= 0 ? '+' : ''}$${ev.realizedPnlDeltaUsd}`
              : `حد ضرر به قیمت ورود منتقل شد — معامله اکنون ریسک‌فری است.`,
          chain: pos.chain,
          tokenSymbol: pos.tokenSymbol,
          pnlUsd: ev.realizedPnlDeltaUsd,
          latencyMs: Date.now() - started,
        });
      }
    }

    // 2. Enforce Daily Max Loss Circuit Breaker before opening any new positions
    const allPosAfterEval = await listPositions(env, walletAddress);
    const liveTodayPnl = round2(
      allPosAfterEval.reduce((acc, p) => acc + p.realizedPnlUsd + (p.status === 'open' ? p.unrealizedPnlUsd : 0), 0)
    );
    const activeRules = rules.filter((r) => r.status === 'active');

    if (session.dailyLossLimitUsd > 0 && liveTodayPnl <= -session.dailyLossLimitUsd && activeRules.length > 0) {
      for (const r of activeRules) {
        r.status = 'paused';
        r.updatedAt = nowIso;
        await upsertCopyRule(env, r);
      }
      await updateWalletRow(env, walletAddress, { autoLoopEnabled: false, lastHeartbeatAt: nowIso });
      for (const vid of ['copy', 'radar', 'compound'] as VaultId[]) {
        if (vaultDeltas[vid] !== 0) {
          await adjustSubVaultBalanceUsd(env, walletAddress, vid, vaultDeltas[vid]);
        }
      }
      await recordBotEvent(env, {
        walletAddress,
        level: 'danger',
        category: 'shield',
        title: `مدارشکن ضرر روزانه (-$${session.dailyLossLimitUsd}) فعال شد`,
        detail: `سود/زیان امروز به $${liveTodayPnl} رسید. همه ${activeRules.length} ربات برای حفظ اصل سرمایه متوقف شدند.`,
        pnlUsd: liveTodayPnl,
        latencyMs: Date.now() - started,
      });
      return {
        checkedPositions: openPositions.length,
        newEntries: 0,
        triggeredEvents: triggeredCount,
        latencyMs: Date.now() - started,
      };
    }

    // 3. Scan active copy rules & automatically mirror qualifying trades ONLY when master 24/7 bot & copyTrade engine are ON
    let newEntries = 0;
    const stillOpen = openPositions.filter((p) => p.status === 'open');
    const copyEngineEnabled = guardrails.activeTradingEngines?.copyTrade ?? true;

    if (session.autoLoopEnabled && !session.killSwitchEngaged && copyEngineEnabled && activeRules.length > 0 && vaultBalance >= 1) {
      const chainTokensCache = new Map<ChainId, Awaited<ReturnType<typeof fetchLiveMemeRadar>>['tokens']>();

      for (const rule of activeRules) {
        // Count positions this rule already participates in (including merged contributors!)
        const ruleParticipations = stillOpen.filter(
          (p) => p.ruleId === rule.id || (p.contributors || []).some((c) => c.ruleId === rule.id && !c.signalOnly)
        );
        if (ruleParticipations.length >= rule.maxOpenPositions) continue;

        const csState = getCompoundStrategyState(walletAddress);
        const copyCompoundCfg = getEngineCompoundConfig(csState, 'copy');
        const useCompoundForCopy = Boolean(csState.enabledOnCopyTrade);
        const effectiveRuleForSizing: CopyRule = useCompoundForCopy
          ? {
              ...rule,
              perTradeMode: 'fixed_usd',
              perTradeValue: copyCompoundCfg.activeTradeStakeUsd,
              allocatedBudgetUsd:
                copyCompoundCfg.allocatedCapitalUsd > 0
                  ? Math.min(rule.allocatedBudgetUsd, copyCompoundCfg.allocatedCapitalUsd)
                  : rule.allocatedBudgetUsd,
            }
          : rule;

        const spendableCopyVault =
          useCompoundForCopy && csState.aiReserveShieldEnabled && copyCompoundCfg.reserveBackingUsd > 0
            ? round2(Math.max(0, vaultBalance - copyCompoundCfg.reserveBackingUsd))
            : vaultBalance;

        const budgetCheck = computeAllowedTradeSizeUsd(effectiveRuleForSizing, spendableCopyVault);
        if (!budgetCheck.allowed) continue;

        // Only open on explicit trigger OR ~38% probability per autonomous cycle so rules behave realistically
        if (!opts?.forceSignalScan && Math.random() > 0.38) continue;

        if (!chainTokensCache.has(rule.chain)) {
          const radar = await fetchLiveMemeRadar({ chain: rule.chain, tab: 'trending' });
          chainTokensCache.set(rule.chain, radar.tokens);
        }
        const chainTokens = chainTokensCache.get(rule.chain) || [];

        const ruleOwnAddresses = new Set(ruleParticipations.map((p) => p.tokenAddress.toLowerCase()));
        const ruleOwnSymbols = new Set(ruleParticipations.map((p) => p.tokenSymbol.toUpperCase()));

        // Build ordered candidate pool on the EXACT SAME CHAIN: live DexScreener pairs + trader's verified holdings
        const pool: Array<{
          chain: ChainId;
          tokenAddress: string;
          pairAddress: string;
          symbol: string;
          name: string;
          imageUrl?: string;
          priceUsd: number;
          priceChange1h?: number;
        }> = [];

        for (const t of chainTokens) {
          if (
            t.chain === rule.chain &&
            t.safetyScore >= rule.antiRugMinScore &&
            t.liquidityUsd >= rule.minLiquidityUsd &&
            !ruleOwnAddresses.has(t.tokenAddress.toLowerCase()) &&
            !ruleOwnSymbols.has(t.symbol.toUpperCase())
          ) {
            pool.push({
              chain: t.chain,
              tokenAddress: t.tokenAddress,
              pairAddress: t.pairAddress,
              symbol: t.symbol,
              name: t.name,
              imageUrl: t.imageUrl,
              priceUsd: t.priceUsd,
              priceChange1h: t.priceChange1h,
            });
          }
        }

        const trader = getTraderByIdOrAddress(rule.traderId);
        if (trader) {
          for (const h of trader.holdings) {
            if (
              h.chain === rule.chain &&
              !ruleOwnAddresses.has(h.tokenAddress.toLowerCase()) &&
              !ruleOwnSymbols.has(h.symbol.toUpperCase()) &&
              !pool.some((p) => p.tokenAddress.toLowerCase() === h.tokenAddress.toLowerCase())
            ) {
              pool.push({
                chain: h.chain,
                tokenAddress: h.tokenAddress,
                pairAddress: h.tokenAddress,
                symbol: h.symbol,
                name: h.name,
                priceUsd: h.currentPriceUsd,
              });
            }
          }
        }

        // Evaluate candidates against Blacklist, Post-SL Cooldown, Anti-FOMO Chase, Security Shield & Overlap Policy
        let handledThisRule = false;
        const copyOpenPositions = stillOpen.filter((p) => vaultForPositionSource(p.source) === 'copy');
        const vaultTotalEquityUsd = round2(
          vaultBalance + copyOpenPositions.reduce((s, p) => s + p.remainingAmountUsd + p.unrealizedPnlUsd, 0)
        );

        for (const cand of pool.slice(0, 6)) {
          if (handledThisRule) break;
          const normAddr = cand.tokenAddress.toLowerCase();
          const normSym = cand.symbol.toUpperCase();

          // A. Personal Blacklist Check (always enforced!)
          const listStatus = getTokenSecurityListStatus(walletAddress, cand.chain, cand.tokenAddress);
          if (listStatus === 'blacklist') {
            recordBlockedThreat(walletAddress, {
              chain: cand.chain,
              tokenAddress: cand.tokenAddress,
              tokenSymbol: cand.symbol,
              safetyScore: 0,
              verdict: 'danger',
              reasons: ['توکن در لیست سیاه شخصی شما قرار دارد'],
              source: 'blacklist',
            });
            continue;
          }

          // B. Post-SL Re-Entry Cooldown Check (Anti-Revenge Trading)
          const slKey = `${walletAddress}:${cand.chain}:${normAddr}`;
          if ((postSlTokenCooldown.get(slKey) || 0) > Date.now()) {
            continue;
          }

          // C. Anti-FOMO / Max Entry Deviation Check (skip parabolic 1h spikes!)
          const effectiveMaxChase1h = Math.min(
            guardrails.maxEntryChasePct1h,
            Math.max(15, rule.maxEntryDeviationPct * 5)
          );
          if (typeof cand.priceChange1h === 'number' && cand.priceChange1h > effectiveMaxChase1h) {
            continue;
          }

          // D. Wallet-wide existing open positions on THIS SAME TOKEN across ALL followed traders
          const existingSameTokenPositions = stillOpen.filter(
            (p) =>
              p.status === 'open' &&
              p.chain === cand.chain &&
              (p.tokenAddress.toLowerCase() === normAddr || p.tokenSymbol.toUpperCase() === normSym)
          );
          const existingTokenExposureUsd = round2(
            existingSameTokenPositions.reduce((s, p) => s + p.remainingAmountUsd, 0)
          );

          // E. Handle `no_duplicate` policy immediately if token is already open!
          if (existingSameTokenPositions.length > 0 && guardrails.duplicateTokenPolicy === 'no_duplicate') {
            const targetPos = existingSameTokenPositions[0]!;
            const alreadyRecorded = (targetPos.contributors || []).some((c) => c.ruleId === rule.id);
            if (!alreadyRecorded) {
              const updatedPos = mergeIntoOpenPosition(targetPos, {
                ruleId: rule.id,
                traderId: rule.traderId,
                traderName: rule.traderName,
                addUsd: 0, // signalOnly confluence badge, zero duplicate spend!
                addPriceUsd: cand.priceUsd,
                nowIso,
              });
              Object.assign(targetPos, updatedPos);
              await upsertPosition(env, updatedPos);
              await recordBotEvent(env, {
                walletAddress,
                level: 'info',
                category: 'shield',
                title: `هم‌نظری نهنگ روی ${cand.symbol} ثبت شد (بدون خرید تکراری)`,
                detail: `${rule.traderName} هم سیگنال ${cand.symbol} داد — طبق قانون «فقط اولین ورود»، خرید تکراری انجام نشد و نشان تأیید ${updatedPos.confluenceCount} تریدر ثبت گردید.`,
                chain: cand.chain,
                tokenSymbol: cand.symbol,
                latencyMs: Date.now() - started,
              });
            }
            // Move to next candidate so this rule can still deploy budget into a fresh token!
            continue;
          }

          // F. Check Per-Token Exposure Cap & Minimum Liquid Vault Reserve %
          const capCheck = computePerTokenRemainingCapUsd({
            vaultFreeUsd: vaultBalance,
            vaultTotalEquityUsd,
            existingTokenExposureUsd,
            maxPerTokenExposurePct: guardrails.maxPerTokenExposurePct,
            maxPerTokenExposureUsd: guardrails.maxPerTokenExposureUsd,
            minFreeVaultReservePct: guardrails.minFreeVaultReservePct,
          });

          const cappedTradeSize = round2(Math.min(budgetCheck.tradeSizeUsd, capCheck.effectiveMaxBuyUsd));
          if (cappedTradeSize < 1) {
            // If we already hold this token in merge_capped mode and hit the cap, record signal-only confluence
            if (existingSameTokenPositions.length > 0 && guardrails.duplicateTokenPolicy === 'merge_capped') {
              const targetPos = existingSameTokenPositions[0]!;
              if (!(targetPos.contributors || []).some((c) => c.ruleId === rule.id)) {
                const updatedPos = mergeIntoOpenPosition(targetPos, {
                  ruleId: rule.id,
                  traderId: rule.traderId,
                  traderName: rule.traderName,
                  addUsd: 0,
                  addPriceUsd: cand.priceUsd,
                  nowIso,
                });
                Object.assign(targetPos, updatedPos);
                await upsertPosition(env, updatedPos);
              }
            }
            continue;
          }

          // G. Check Global Max Open Positions Cap (unless merging into an existing position!)
          const willMergeIntoExisting =
            existingSameTokenPositions.length > 0 &&
            guardrails.duplicateTokenPolicy === 'merge_capped' &&
            !existingSameTokenPositions[0]!.tp1Hit;

          if (!willMergeIntoExisting && stillOpen.length >= guardrails.maxTotalOpenPositions) {
            break;
          }

          // H. Mandatory Unified Pre-Trade Security Shield Gate (GoPlus / RugCheck + Blacklist + Tax + Min Score)
          const rejKey = `${rule.walletAddress}:${cand.chain}:${normAddr}`;
          if ((rejectedTokenCooldown.get(rejKey) || 0) > Date.now()) continue;

          const requiredSafety = Math.max(55, rule.antiRugMinScore);
          const secGate = await enforcePreTradeSecurityGate({
            walletAddress,
            chain: cand.chain,
            tokenAddress: cand.tokenAddress,
            tokenSymbol: cand.symbol,
            minSafetyScore: requiredSafety,
            listStatus,
            source: 'bot_auto',
          });
          const sec = secGate.report;
          if (!secGate.allowed) {
            rejectedTokenCooldown.set(rejKey, Date.now() + 10 * 60_000);
            await recordBotEvent(env, {
              walletAddress,
              level: 'warn',
              category: 'shield',
              title: `سیگنال ${cand.symbol} از ${rule.traderName} توسط سپر مسدود شد`,
              detail: `${secGate.blockReasons.join(' · ')} (امتیاز: ${sec.safetyScore}/100، حداقل: ${requiredSafety}) — بررسی کاندیدای بعدی...`,
              chain: cand.chain,
              tokenSymbol: cand.symbol,
              latencyMs: Date.now() - started,
            });
            continue;
          }

          // I. Refresh live price & run identical DEX Slippage + Fee + Gas Quote in BOTH Real (`live_vault`) and Demo (`paper`) modes!
          const liveSpotInitial = await fetchLiveTokenPriceUsd(cand.chain, cand.tokenAddress);
          let hasVerifiedLivePrice = Boolean(liveSpotInitial && liveSpotInitial > 0);
          let spotP = liveSpotInitial || cand.priceUsd;
          const ruleMaxSlippage = rule.maxSlippagePct || session.defaultSlippagePct || 2.5;
          let candPoolLiq = 65_000;
          let entryImpactPct = 0.15;
          let entryFeeAndGasUsd = round2(cappedTradeSize * 0.003);
          let entryRouterName = cand.chain === 'solana' ? 'Jupiter V6 Sim' : 'DEX Aggregator Sim';

          if (session.executionMode === 'live_vault') {
            const pre = await preflightLiveTrade({
              session: { ...session, copyVaultBalanceUsd: vaultBalance },
              vault: 'copy',
              chain: cand.chain,
              tokenAddress: cand.tokenAddress,
              amountUsd: cappedTradeSize,
              fallbackPriceUsd: spotP,
              maxSlippagePct: ruleMaxSlippage,
            });
            if (!pre.allowed) {
              rejectedTokenCooldown.set(rejKey, Date.now() + 5 * 60_000);
              await recordBotEvent(env, {
                walletAddress,
                level: 'warn',
                category: 'shield',
                title: `[حساب واقعی] ورود ${cand.symbol} فیلتر شد`,
                detail: pre.reasonFa || pre.reasonEn || 'Live DEX quote guard triggered',
                chain: cand.chain,
                tokenSymbol: cand.symbol,
                latencyMs: Date.now() - started,
              });
              continue;
            }
            if (pre.quote) {
              if (pre.quote.priceVerifiedLive) hasVerifiedLivePrice = true;
              spotP = pre.quote.effectivePriceUsd || spotP;
              entryImpactPct = pre.quote.priceImpactPct;
              entryFeeAndGasUsd = pre.quote.estimatedFeeUsd;
              entryRouterName = pre.quote.routerName;
            }
          } else {
            const quote =
              process.env.VITEST === 'true'
                ? null
                : await fetchLiveDexSwapQuote({
                    chain: cand.chain,
                    tokenAddress: cand.tokenAddress,
                    amountUsd: cappedTradeSize,
                    fallbackPriceUsd: spotP,
                    maxSlippagePct: ruleMaxSlippage,
                  }).catch(() => null);

            const simCost = computeRealisticDexCost({
              chain: cand.chain,
              amountUsd: cappedTradeSize,
              liquidityUsd: candPoolLiq,
              overrideImpactPct: quote?.priceImpactPct,
              overrideGasUsd: quote?.estimatedGasUsd,
            });
            candPoolLiq = simCost.poolLiquidityUsd;
            if (quote && quote.ok) {
              if (quote.priceVerifiedLive) hasVerifiedLivePrice = true;
              spotP = quote.effectivePriceUsd || spotP;
              entryImpactPct = quote.priceImpactPct;
              entryFeeAndGasUsd = quote.estimatedFeeUsd;
              entryRouterName = quote.routerName;
              if (!quote.slippagePass) {
                rejectedTokenCooldown.set(rejKey, Date.now() + 5 * 60_000);
                await recordBotEvent(env, {
                  walletAddress,
                  level: 'warn',
                  category: 'shield',
                  title: `[دمو هم‌تراز واقعی] ورود ${cand.symbol} به‌دلیل اسلیپیج بالا فیلتر شد`,
                  detail: `تاثیر قیمت تخمینی (${quote.priceImpactPct.toFixed(2)}%) از سقف اسلیپیج (${ruleMaxSlippage}%) بیشتر بود.`,
                  chain: cand.chain,
                  tokenSymbol: cand.symbol,
                  latencyMs: Date.now() - started,
                });
                continue;
              }
            } else {
              entryImpactPct = simCost.impactPct;
              entryFeeAndGasUsd = simCost.swapFeeAndGasUsd;
            }
          }

          // Strict Anti-Stale-Price Guard: never enter an autonomous trade on unverified static seed prices in production
          if (process.env.VITEST !== 'true' && !hasVerifiedLivePrice) {
            continue;
          }

          const cappedEntryFeeUsd = Math.min(round2(cappedTradeSize * 0.45), round2(entryFeeAndGasUsd));
          const entrySlippageUsd = round2(cappedTradeSize * (entryImpactPct / 100));
          const estFeeUsd = round2(cappedEntryFeeUsd + entrySlippageUsd);
          const effectiveEntryP = spotP * (1 + entryImpactPct / 100);
          const modeLabel = session.executionMode === 'live_vault' ? 'حساب واقعی' : 'دمو هم‌تراز واقعی';
          const liveRouteTag = ` | [${modeLabel} · ${entryRouterName} · اسلیپیج ${entryImpactPct.toFixed(2)}% · کارمزد/گس $${cappedEntryFeeUsd}]`;

          // J1. Smart Multi-Wallet Consensus Deduplication + AI Confidence Scale-In!
          // If 10 followed wallets buy the same meme coin, we NEVER buy 10 times — we merge into ONE position,
          // raise AI consensus confidence, and add only a strictly capped small fractional scale-in!
          if (willMergeIntoExisting) {
            const targetPos = existingSameTokenPositions[0]!;
            const scaleInEval = computeAiConsensusScaleIn({
              existingPosition: targetPos,
              baseStakeUsd: budgetCheck.tradeSizeUsd,
              safetyScore: sec.safetyScore,
              aiScaleInEnabled:
                guardrails.aiConsensusScaleInEnabled !== false && rule.aiConsensusScaleInEnabled !== false,
              maxConsensusMultiplier: guardrails.maxConsensusMultiplier ?? rule.maxConsensusMultiplier ?? 1.8,
              remainingCapUsd: cappedTradeSize,
            });
            const actualAddUsd = scaleInEval.shouldAddFunds ? scaleInEval.addUsd : 0;
            const addFeeUsd = actualAddUsd > 0 ? Math.min(round2(actualAddUsd * 0.45), round2(cappedEntryFeeUsd)) : 0;
            const netAddUsd = actualAddUsd > 0 ? round2(Math.max(0.5, actualAddUsd - addFeeUsd)) : 0;
            const merged = mergeIntoOpenPosition(targetPos, {
              ruleId: rule.id,
              traderId: rule.traderId,
              traderName: rule.traderName,
              addUsd: netAddUsd,
              addPriceUsd: effectiveEntryP,
              feeUsd: actualAddUsd > 0 ? estFeeUsd : 0,
              nowIso,
            });
            if (addFeeUsd > 0) {
              merged.realizedPnlUsd = round2(merged.realizedPnlUsd - addFeeUsd);
            }

            Object.assign(targetPos, merged);
            if (actualAddUsd > 0) {
              vaultBalance = round2(vaultBalance - actualAddUsd);
              vaultDeltas.copy = round2(vaultDeltas.copy - actualAddUsd);
              rule.spentBudgetUsd = round2(rule.spentBudgetUsd + netAddUsd);
              if (addFeeUsd > 0) {
                rule.realizedPnlUsd = round2(rule.realizedPnlUsd - addFeeUsd);
              }
              rule.totalTrades += 1;
              rule.updatedAt = nowIso;
              await upsertCopyRule(env, rule);
            }

            await upsertPosition(env, merged);
            if (actualAddUsd > 0) newEntries++;
            handledThisRule = true;

            await recordBotEvent(env, {
              walletAddress,
              level: actualAddUsd > 0 ? 'success' : 'info',
              category: actualAddUsd > 0 ? 'buy' : 'ai',
              title:
                actualAddUsd > 0
                  ? `اجماع ${merged.confluenceCount} کیف‌پول روی ${cand.symbol} (+$${actualAddUsd} خرید پله‌ای AI)`
                  : `تأیید اجماع ${merged.confluenceCount} کیف‌پول روی ${cand.symbol} (بدون خرید تکراری)`,
              detail: `${scaleInEval.reasonFa} | اطمینان AI: ${merged.consensusConfidencePct ?? scaleInEval.nextConfidencePct}% | کل حجم پوزیشن: $${merged.remainingAmountUsd}${liveRouteTag}`,
              chain: cand.chain,
              tokenSymbol: cand.symbol,
              latencyMs: Date.now() - started,
            });
            continue;
          }

          // J2. Open a fresh position (first entry) — ALWAYS synced to live session.executionMode & Compound Strategy!
          const effectiveExitMode = rule.exitMode || guardrails.defaultExitMode || 'hybrid';
          const netInvestedUsd = round2(Math.max(0.5, cappedTradeSize - cappedEntryFeeUsd));
          const initialUnrealizedUsd = round2(netInvestedUsd * (spotP / effectiveEntryP - 1));
          const levels = computeTpSlPrices({
            entryPriceUsd: effectiveEntryP,
            positionSizeUsd: netInvestedUsd,
            unit: rule.tpslUnit,
            slValue: rule.slValue,
            tp1Target: rule.tp1Target,
            tp2Target: rule.tp2Target,
            tp3Target: rule.tp3Target,
          });

          const newPos: CopyPosition = {
            id: makeId('pos'),
            walletAddress,
            ruleId: rule.id,
            traderId: rule.traderId,
            traderName: rule.traderName,
            source: 'copy_bot',
            mode: session.executionMode,
            exitMode: effectiveExitMode,
            chain: cand.chain,
            tokenAddress: cand.tokenAddress,
            tokenSymbol: cand.symbol,
            tokenName: cand.name,
            tokenImage: cand.imageUrl,
            pairAddress: cand.pairAddress,
            entryPriceUsd: effectiveEntryP,
            currentPriceUsd: spotP,
            highestPriceUsd: Math.max(effectiveEntryP, spotP),
            initialAmountUsd: netInvestedUsd,
            remainingAmountUsd: netInvestedUsd,
            remainingPct: 100,
            realizedPnlUsd: round2(-cappedEntryFeeUsd),
            unrealizedPnlUsd: initialUnrealizedUsd,
            tpslUnit: rule.tpslUnit,
            slPriceUsd: levels.slPriceUsd,
            slValue: rule.slValue,
            trailingSlEnabled: useCompoundForCopy ? true : rule.trailingSlEnabled,
            autoBreakevenAfterTp1: rule.autoBreakevenAfterTp1,
            breakevenActive: false,
            compoundManaged: useCompoundForCopy,
            profitLockTriggerPct: useCompoundForCopy ? copyCompoundCfg.profitLockTriggerPct : undefined,
            profitLockArmed: false,
            trailingRetracePct: useCompoundForCopy ? copyCompoundCfg.trailingRetracePct : undefined,
            tp1PriceUsd: levels.tp1PriceUsd,
            tp1Target: rule.tp1Target,
            tp1SellPct: rule.tp1SellPct,
            tp1Hit: false,
            tp2PriceUsd: levels.tp2PriceUsd,
            tp2Target: rule.tp2Target,
            tp2SellPct: rule.tp2SellPct,
            tp2Hit: false,
            tp3PriceUsd: levels.tp3PriceUsd,
            tp3Target: rule.tp3Target,
            tp3SellPct: rule.tp3SellPct,
            tp3Hit: false,
            safetyScore: sec.safetyScore,
            contributors: [
              {
                ruleId: rule.id,
                traderId: rule.traderId,
                traderName: rule.traderName,
                addedUsd: netInvestedUsd,
                entryPriceUsd: effectiveEntryP,
                addedAt: nowIso,
              },
            ],
            confluenceCount: 1,
            consensusConfidencePct: computeConsensusConfidencePct(1, sec.safetyScore),
            aiScaleInCount: 0,
            estimatedFeesUsd: estFeeUsd,
            poolLiquidityUsd: candPoolLiq,
            entrySlippagePct: entryImpactPct,
            entryFeeUsd: cappedEntryFeeUsd,
            status: 'open',
            openedAt: nowIso,
            updatedAt: nowIso,
          };

          vaultBalance = round2(vaultBalance - cappedTradeSize);
          vaultDeltas.copy = round2(vaultDeltas.copy - cappedTradeSize);
          rule.spentBudgetUsd = round2(rule.spentBudgetUsd + netInvestedUsd);
          if (cappedEntryFeeUsd > 0) {
            rule.realizedPnlUsd = round2(rule.realizedPnlUsd - cappedEntryFeeUsd);
          }
          rule.totalTrades += 1;
          rule.updatedAt = nowIso;

          await upsertPosition(env, newPos);
          await upsertCopyRule(env, rule);
          openPositions.push(newPos);
          stillOpen.push(newPos);
          newEntries++;
          handledThisRule = true;

          await recordBotEvent(env, {
            walletAddress,
            level: 'success',
            category: 'buy',
            title: `کپی خودکار ${cand.symbol} از ${rule.traderName} ($${cappedTradeSize})`,
            detail: `بودجه مصرفی این تریدر: $${rule.spentBudgetUsd}/$${rule.allocatedBudgetUsd} | امنیت ${sec.safetyScore}/100 | سیاست ${guardrails.duplicateTokenPolicy}${liveRouteTag}`,
            chain: cand.chain,
            tokenSymbol: cand.symbol,
            latencyMs: Date.now() - started,
          });
        }
      }
    }

    for (const vid of ['copy', 'radar', 'compound'] as VaultId[]) {
      if (vaultDeltas[vid] !== 0) {
        await adjustSubVaultBalanceUsd(env, walletAddress, vid, vaultDeltas[vid]);
      }
    }
    if (skimToMainUsd > 0) {
      await updateWalletRow(env, walletAddress, {
        mainWalletBalanceUsd: round2(session.mainWalletBalanceUsd + skimToMainUsd),
        lastHeartbeatAt: nowIso,
      });
      await recordBotEvent(env, {
        walletAddress,
        level: 'success',
        category: 'vault',
        title: `قفل سود خودکار: +$${skimToMainUsd} به کیف‌پول اصلی منتقل شد`,
        detail: `${guardrails.profitSkimPct}% از سود محقق‌شده جهت حفاظت کامل به کیف‌پول شخصی اصلی انتقال یافت.`,
        pnlUsd: skimToMainUsd,
      });
    } else {
      const nowMs = Date.now();
      const hasVaultDelta = Object.values(vaultDeltas).some((v) => v !== 0);
      const lastHb = lastHeartbeatDbSyncAt.get(walletAddress) || 0;
      if (hasVaultDelta || newEntries > 0 || triggeredCount > 0 || nowMs - lastHb >= 600_000) {
        await updateWalletRow(env, walletAddress, { lastHeartbeatAt: nowIso });
        lastHeartbeatDbSyncAt.set(walletAddress, nowMs);
      }
    }

    // Run 24/7 Autonomous AI Sleep Guardian (Scam/MEV/Drawdown Quarantine + Breakeven Profit Protection)
    if (guardrails.aiAutoGuardianEnabled !== false) {
      try {
        await runAiSleepGuardian(env, walletAddress);
      } catch {
        // Non-blocking guardian check
      }
    }

    return {
      checkedPositions: openPositions.length,
      newEntries,
      triggeredEvents: triggeredCount,
      latencyMs: Date.now() - started,
    };
  });
}

export async function consolidateDuplicateOpenPositions(
  env: Env,
  walletAddress: string
): Promise<{
  mergedGroups: number;
  absorbedPositions: number;
  remainingOpenPositions: number;
}> {
  return withWalletLock(walletAddress, async () => {
    const nowIso = new Date().toISOString();
    const open = await listPositions(env, walletAddress, 'open');
    const byToken = new Map<string, CopyPosition[]>();
    for (const p of open) {
      // Only consolidate untouched 100% open positions so realized PnL & cost-basis invariants remain exact ($0.00 drift)
      if (p.tp1Hit || p.remainingPct < 99.9) continue;
      const key = `${p.chain}:${p.tokenAddress.toLowerCase()}`;
      const list = byToken.get(key) || [];
      list.push(p);
      byToken.set(key, list);
    }

    let mergedGroups = 0;
    let absorbedPositions = 0;

    for (const group of byToken.values()) {
      if (group.length < 2) continue;
      group.sort((a, b) => a.openedAt.localeCompare(b.openedAt));
      let primary = group[0]!;
      mergedGroups++;

      for (let i = 1; i < group.length; i++) {
        const dup = group[i]!;
        primary = mergeIntoOpenPosition(primary, {
          ruleId: dup.ruleId || 'origin',
          traderId: dup.traderId || 'origin',
          traderName: dup.traderName || 'Trader',
          addUsd: dup.remainingAmountUsd,
          addPriceUsd: dup.entryPriceUsd,
          feeUsd: dup.estimatedFeesUsd || 0,
          nowIso,
        });

        // Mark absorbed duplicate row as closed with zero vault cash movement (its capital is now inside primary)
        const closedDup: CopyPosition = {
          ...dup,
          initialAmountUsd: 0,
          remainingAmountUsd: 0,
          remainingPct: 0,
          unrealizedPnlUsd: 0,
          realizedPnlUsd: 0,
          status: 'closed',
          closeReason: 'CONSOLIDATED_MERGE',
          closedAt: nowIso,
          updatedAt: nowIso,
        };
        await upsertPosition(env, closedDup);
        absorbedPositions++;
      }

      // Refresh primary unrealized PnL at latest current price
      const curVal = primary.remainingAmountUsd * (primary.currentPriceUsd / Math.max(1e-12, primary.entryPriceUsd));
      primary.unrealizedPnlUsd = round2(curVal - primary.remainingAmountUsd);
      await upsertPosition(env, primary);
    }

    if (absorbedPositions > 0) {
      await recordBotEvent(env, {
        walletAddress,
        level: 'success',
        category: 'engine',
        title: `ادغام هوشمند ${absorbedPositions} پوزیشن تکراری در ${mergedGroups} توکن`,
        detail: `تمام پوزیشن‌های هم‌توکن با میانگین وزنی قیمت ورود و حفظ دقیق تراز مالی یکپارچه شدند.`,
      });
    }

    const finalOpen = await listPositions(env, walletAddress, 'open');
    return {
      mergedGroups,
      absorbedPositions,
      remainingOpenPositions: finalOpen.length,
    };
  });
}

export async function runAutonomousTickForAllWallets(env: Env): Promise<number> {
  const wallets = await listActiveTradingWalletAddresses(env);
  for (const addr of wallets) {
    try {
      await runAutonomousTickForWallet(env, addr);
      // Also run 24/7 Compound Profit Hunter when master bot + compound engine are active (throttled to every 45s)
      const walletSess = await getWalletSessionState(env, addr);
      const walletGuards = getWalletGuardrails(addr);
      const compoundEngineActive = walletGuards.activeTradingEngines?.compound ?? true;
      const cPlan = getCompoundPlanState(addr);
      const lastScan = lastCompoundAutoScanAt.get(addr) || 0;
      if (
        walletSess.autoLoopEnabled &&
        !walletSess.killSwitchEngaged &&
        compoundEngineActive &&
        cPlan.config.enabled &&
        cPlan.status === 'scanning' &&
        Date.now() - lastScan >= 45_000
      ) {
        lastCompoundAutoScanAt.set(addr, Date.now());
        await runCompoundHunterScan(env, addr, { executeIfQualified: true });
      }
    } catch {
      // Isolate per-wallet failures
    }
  }
  recordAutonomousTickForAiLearning(30);
  void maybeRunScheduled24hDigest(env).catch(() => undefined);
  return wallets.length;
}

export async function ensureDurableObjectRunning(env: Env): Promise<void> {
  if (!env.COPY_BOT_DO) return;
  const now = Date.now();
  if (now - lastDoEnsureAt < 45_000) return;
  lastDoEnsureAt = now;
  try {
    const id = env.COPY_BOT_DO.idFromName('global-copy-coordinator');
    const stub = env.COPY_BOT_DO.get(id);
    await stub.fetch('https://do.internal/ensure-alarm');
  } catch {
    // Non-fatal in local dev without DO
  }
}
