import type { ChainId, CopyPosition, DexMemeToken } from '@dollarino/core';

export interface AiChainCalibration {
  trades: number;
  wins: number;
  avgRoiPct: number;
  recommendedMinLiquidityUsd: number;
  recommendedSlPct: number;
  recommendedTp1Pct: number;
  lastUpdatedAt: string;
}

export interface AiMarketLesson {
  id: string;
  timestamp: string;
  category: 'market' | 'risk' | 'chain' | 'security' | 'timing';
  chain?: ChainId;
  lessonFa: string;
  lessonEn: string;
  impactWeight: number;
}

export interface AiTokenMemoryEntry {
  key: string; // chain:symbol
  symbol: string;
  chain: ChainId;
  observations: number;
  wins: number;
  losses: number;
  avgSafetyScore: number;
  avgLiquidityUsd: number;
  lastPriceUsd: number;
  lastSeenAt: string;
  noteFa: string;
}

export interface GlobalAiMarketMemory {
  version: number;
  startedAt: string;
  totalActiveBotSeconds: number;
  evolutionCycles: number;
  intelligenceScore: number; // 10.0 -> 99.9 monotonic progressive intelligence
  totalMarketScans: number;
  totalTradesLearned: number;
  globalWins: number;
  globalLosses: number;
  chainCalibration: Record<string, AiChainCalibration>;
  marketLessons: AiMarketLesson[];
  tokenMemory: Record<string, AiTokenMemoryEntry>;
  lastTickLearnedAt: string;
}

export interface PerUserAiMemory {
  userKey: string;
  interactionCount: number;
  factsFa: string[];
  factsEn: string[];
  preferredChains: ChainId[];
  observedMistakesFa: string[];
  strengthsFa: string[];
  tradesAnalyzed: number;
  personalWins: number;
  personalWinRatePct: number;
  avgHoldMinutes: number;
  rollingSummaryFa: string;
  lastTopics: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SerializedAiLearningState {
  globalMemory: GlobalAiMarketMemory;
  userMemories: Record<string, PerUserAiMemory>;
}

const DEFAULT_CHAINS: ChainId[] = ['solana', 'bsc', 'ethereum', 'base', 'arbitrum', 'tron'];

function createDefaultGlobalMemory(): GlobalAiMarketMemory {
  const nowIso = new Date().toISOString();
  const chainCalibration: Record<string, AiChainCalibration> = {};
  for (const ch of DEFAULT_CHAINS) {
    chainCalibration[ch] = {
      trades: 0,
      wins: 0,
      avgRoiPct: 0,
      recommendedMinLiquidityUsd: ch === 'solana' ? 35_000 : 25_000,
      recommendedSlPct: 14,
      recommendedTp1Pct: 20,
      lastUpdatedAt: nowIso,
    };
  }
  return {
    version: 1,
    startedAt: nowIso,
    totalActiveBotSeconds: 0,
    evolutionCycles: 0,
    intelligenceScore: 18.5,
    totalMarketScans: 0,
    totalTradesLearned: 0,
    globalWins: 0,
    globalLosses: 0,
    chainCalibration,
    marketLessons: [
      {
        id: 'seed_1',
        timestamp: nowIso,
        category: 'security',
        lessonFa: 'حداقل امتیاز امنیتی ۷۰ و نقدینگی بالای $30k احتمال تله نقدینگی را به شدت کاهش می‌دهد.',
        lessonEn: 'Minimum security score 70 and >$30k liquidity sharply reduce rug/slippage traps.',
        impactWeight: 1.0,
      },
    ],
    tokenMemory: {},
    lastTickLearnedAt: nowIso,
  };
}

let globalMemory: GlobalAiMarketMemory = createDefaultGlobalMemory();
const userMemoryMap = new Map<string, PerUserAiMemory>();
let persistHook: (() => void) | null = null;
let lastMarketObserveAt = 0;

export function attachAiLearningPersistHook(fn: () => void): void {
  persistHook = fn;
}

function markDirty(): void {
  try {
    persistHook?.();
  } catch {
    // non-fatal
  }
}

export function exportAiLearningSnapshot(): SerializedAiLearningState {
  const usersObj: Record<string, PerUserAiMemory> = {};
  for (const [k, v] of userMemoryMap.entries()) {
    usersObj[k] = v;
  }
  return {
    globalMemory,
    userMemories: usersObj,
  };
}

export function importAiLearningSnapshot(raw?: Partial<SerializedAiLearningState> | null): void {
  if (!raw) return;
  if (raw.globalMemory && typeof raw.globalMemory === 'object') {
    const def = createDefaultGlobalMemory();
    globalMemory = {
      ...def,
      ...raw.globalMemory,
      chainCalibration: {
        ...def.chainCalibration,
        ...(raw.globalMemory.chainCalibration || {}),
      },
      marketLessons: Array.isArray(raw.globalMemory.marketLessons)
        ? raw.globalMemory.marketLessons.slice(0, 80)
        : def.marketLessons,
      tokenMemory: raw.globalMemory.tokenMemory && typeof raw.globalMemory.tokenMemory === 'object'
        ? raw.globalMemory.tokenMemory
        : {},
    };
  }
  if (raw.userMemories && typeof raw.userMemories === 'object') {
    userMemoryMap.clear();
    for (const [k, v] of Object.entries(raw.userMemories)) {
      if (v && typeof v === 'object') {
        userMemoryMap.set(k.toLowerCase(), v);
      }
    }
  }
}

function recomputeIntelligenceScore(): void {
  // Smooth asymptotic growth from 18.5 toward 99.9 based on uptime, market scans & learned trades
  const hours = globalMemory.totalActiveBotSeconds / 3600;
  const uptimeGain = Math.min(28, Math.log1p(hours) * 7.2);
  const scanGain = Math.min(24, Math.log1p(globalMemory.totalMarketScans) * 3.8);
  const tradeGain = Math.min(29, Math.log1p(globalMemory.totalTradesLearned) * 5.2);
  const raw = 18.5 + uptimeGain + scanGain + tradeGain;
  globalMemory.intelligenceScore = Number(Math.min(99.9, Math.max(globalMemory.intelligenceScore, raw)).toFixed(2));
}

function pushLesson(lesson: Omit<AiMarketLesson, 'id' | 'timestamp'>): void {
  const item: AiMarketLesson = {
    id: `lsn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...lesson,
  };
  // Deduplicate identical consecutive lesson
  if (globalMemory.marketLessons[0]?.lessonFa === item.lessonFa) return;
  globalMemory.marketLessons.unshift(item);
  if (globalMemory.marketLessons.length > 80) {
    globalMemory.marketLessons.length = 80;
  }
}

export function getOrCreateUserAiMemory(userKeyRaw: string): PerUserAiMemory {
  const userKey = (userKeyRaw || 'anonymous').trim().toLowerCase();
  const existing = userMemoryMap.get(userKey);
  if (existing) return existing;
  const nowIso = new Date().toISOString();
  const created: PerUserAiMemory = {
    userKey,
    interactionCount: 0,
    factsFa: [],
    factsEn: [],
    preferredChains: [],
    observedMistakesFa: [],
    strengthsFa: [],
    tradesAnalyzed: 0,
    personalWins: 0,
    personalWinRatePct: 0,
    avgHoldMinutes: 0,
    rollingSummaryFa: '',
    lastTopics: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  userMemoryMap.set(userKey, created);
  markDirty();
  return created;
}

export function clearUserAiMemory(userKeyRaw: string): PerUserAiMemory {
  const userKey = (userKeyRaw || 'anonymous').trim().toLowerCase();
  userMemoryMap.delete(userKey);
  const fresh = getOrCreateUserAiMemory(userKey);
  markDirty();
  return fresh;
}

/**
 * Called continuously by the autonomous bot loop (every ~15s) so AI learns
 * continuously while the bot is running and NEVER resets on restart!
 */
export function recordAutonomousTickForAiLearning(activeSecondsDelta = 15): void {
  globalMemory.totalActiveBotSeconds += Math.max(1, activeSecondsDelta);
  globalMemory.evolutionCycles += 1;
  globalMemory.lastTickLearnedAt = new Date().toISOString();
  recomputeIntelligenceScore();
  // Persist every ~4 ticks (~60s) or immediately if first few cycles
  if (globalMemory.evolutionCycles <= 5 || globalMemory.evolutionCycles % 4 === 0) {
    markDirty();
  }
}

/**
 * Feeds live DEX Radar / DexScreener market observations into Global AI Memory.
 */
export function recordMarketScanForAiLearning(tokens: DexMemeToken[]): void {
  if (!Array.isArray(tokens) || tokens.length === 0) return;
  const now = Date.now();
  if (now - lastMarketObserveAt < 20_000) return; // throttle duplicate scans within 20s
  lastMarketObserveAt = now;

  const nowIso = new Date().toISOString();
  globalMemory.totalMarketScans += 1;

  for (const tk of tokens.slice(0, 12)) {
    const key = `${tk.chain}:${tk.symbol.toUpperCase()}`;
    const prev = globalMemory.tokenMemory[key];
    const obs = (prev?.observations || 0) + 1;
    const avgSafety = prev
      ? Number((((prev.avgSafetyScore * prev.observations) + tk.safetyScore) / obs).toFixed(1))
      : tk.safetyScore;
    const avgLiq = prev
      ? Math.round(((prev.avgLiquidityUsd * prev.observations) + tk.liquidityUsd) / obs)
      : Math.round(tk.liquidityUsd);
    globalMemory.tokenMemory[key] = {
      key,
      symbol: tk.symbol.toUpperCase(),
      chain: tk.chain,
      observations: obs,
      wins: prev?.wins || 0,
      losses: prev?.losses || 0,
      avgSafetyScore: avgSafety,
      avgLiquidityUsd: avgLiq,
      lastPriceUsd: tk.priceUsd,
      lastSeenAt: nowIso,
      noteFa:
        tk.safetyScore >= 75 && tk.liquidityUsd >= 40_000
          ? 'نقدینگی سالم و امتیاز امنیتی بالا'
          : tk.liquidityUsd < 20_000
            ? 'نقدینگی پایین؛ نیازمند احتیاط در اسلیپیج'
            : 'زیر نظر برای مومنتوم حجم',
    };
  }

  // Keep token memory bounded to top 160 most recently seen entries
  const keys = Object.keys(globalMemory.tokenMemory);
  if (keys.length > 160) {
    const sorted = keys.sort(
      (a, b) =>
        Date.parse(globalMemory.tokenMemory[b].lastSeenAt) -
        Date.parse(globalMemory.tokenMemory[a].lastSeenAt)
    );
    for (const dropKey of sorted.slice(160)) {
      delete globalMemory.tokenMemory[dropKey];
    }
  }

  // Synthesize periodic live market insight
  const top = tokens[0];
  if (top && globalMemory.totalMarketScans % 5 === 1) {
    const avgChg = tokens.slice(0, 6).reduce((s, t) => s + t.priceChange1h, 0) / Math.min(6, tokens.length);
    const regime = avgChg > 4 ? 'صعودی/مومنتوم بالا' : avgChg < -4 ? 'اصلاحی/پرریسک' : 'رنج و گزینشی';
    pushLesson({
      category: 'market',
      chain: top.chain,
      lessonFa: `رصد بازار زنده (${regime}): میانگین تغییر ۱ساعته میم‌کوین‌های برتر ${avgChg >= 0 ? '+' : ''}${avgChg.toFixed(1)}% و لیدر نقدینگی ${top.symbol} ($${Math.round(top.liquidityUsd / 1000)}k).`,
      lessonEn: `Live market scan (${regime}): Avg 1h top pairs ${avgChg >= 0 ? '+' : ''}${avgChg.toFixed(1)}%, top liquidity ${top.symbol} ($${Math.round(top.liquidityUsd / 1000)}k).`,
      impactWeight: 0.85,
    });
  }

  recomputeIntelligenceScore();
  markDirty();
}

/**
 * Self-improves BOTH Global Market Calibration AND Per-User Isolated AI Memory
 * whenever any position closes (Profit or Loss).
 */
export function recordTradeOutcomeForAiLearning(walletAddress: string, pos: CopyPosition): void {
  if (!pos || pos.status !== 'closed' || pos.closeReason === 'CONSOLIDATED_MERGE') return;
  const nowIso = new Date().toISOString();
  const roiPct =
    pos.initialAmountUsd > 0
      ? Number(((pos.realizedPnlUsd / pos.initialAmountUsd) * 100).toFixed(2))
      : pos.entryPriceUsd > 0
        ? Number((((pos.currentPriceUsd - pos.entryPriceUsd) / pos.entryPriceUsd) * 100).toFixed(2))
        : 0;
  const win = roiPct >= 0;

  // 1. Update Global Memory & Self-Calibrating Chain Parameters
  globalMemory.totalTradesLearned += 1;
  if (win) globalMemory.globalWins += 1;
  else globalMemory.globalLosses += 1;

  const cal = globalMemory.chainCalibration[pos.chain] || {
    trades: 0,
    wins: 0,
    avgRoiPct: 0,
    recommendedMinLiquidityUsd: 30_000,
    recommendedSlPct: 14,
    recommendedTp1Pct: 20,
    lastUpdatedAt: nowIso,
  };
  const nextTrades = cal.trades + 1;
  cal.avgRoiPct = Number((((cal.avgRoiPct * cal.trades) + roiPct) / nextTrades).toFixed(2));
  cal.trades = nextTrades;
  if (win) cal.wins += 1;

  // Self-adjust SL / TP1 / MinLiquidity gently based on real outcome
  if (!win && (pos.poolLiquidityUsd || 0) > 0 && (pos.poolLiquidityUsd || 0) < 35_000) {
    cal.recommendedMinLiquidityUsd = Math.min(80_000, Math.round(cal.recommendedMinLiquidityUsd * 1.08));
    pushLesson({
      category: 'risk',
      chain: pos.chain,
      lessonFa: `روی شبکه ${pos.chain.toUpperCase()} معاملات با نقدینگی زیر $35k ریسک استاپ بالاتر داشتند؛ آستانه نقدینگی پیشنهادی AI به $${Math.round(cal.recommendedMinLiquidityUsd / 1000)}k افزایش یافت.`,
      lessonEn: `Low-liquidity (<$35k) trades on ${pos.chain} showed elevated SL risk; AI raised recommended min liquidity to $${Math.round(cal.recommendedMinLiquidityUsd / 1000)}k.`,
      impactWeight: 1.1,
    });
  } else if (win && roiPct >= 25) {
    cal.recommendedTp1Pct = Math.min(35, Number((cal.recommendedTp1Pct * 0.9 + roiPct * 0.1).toFixed(1)));
    pushLesson({
      category: 'chain',
      chain: pos.chain,
      lessonFa: `موفقیت +${roiPct.toFixed(1)}% روی ${pos.tokenSymbol} (${pos.chain.toUpperCase()}) الگوی تارگت TP1 را به +${cal.recommendedTp1Pct}% کالیبره کرد.`,
      lessonEn: `Win +${roiPct.toFixed(1)}% on ${pos.tokenSymbol} (${pos.chain}) calibrated TP1 guidance toward +${cal.recommendedTp1Pct}%.`,
      impactWeight: 1.0,
    });
  } else if (!win) {
    cal.recommendedSlPct = Math.max(8, Math.min(18, Number((cal.recommendedSlPct * 0.92 + Math.min(18, Math.abs(roiPct)) * 0.08).toFixed(1))));
  }
  cal.lastUpdatedAt = nowIso;
  globalMemory.chainCalibration[pos.chain] = cal;

  // Update Token Memory win/loss
  const tKey = `${pos.chain}:${pos.tokenSymbol.toUpperCase()}`;
  const prevT = globalMemory.tokenMemory[tKey];
  globalMemory.tokenMemory[tKey] = {
    key: tKey,
    symbol: pos.tokenSymbol.toUpperCase(),
    chain: pos.chain,
    observations: (prevT?.observations || 0) + 1,
    wins: (prevT?.wins || 0) + (win ? 1 : 0),
    losses: (prevT?.losses || 0) + (win ? 0 : 1),
    avgSafetyScore: prevT?.avgSafetyScore ?? pos.safetyScore ?? 75,
    avgLiquidityUsd: prevT?.avgLiquidityUsd ?? pos.poolLiquidityUsd ?? 40_000,
    lastPriceUsd: pos.currentPriceUsd,
    lastSeenAt: nowIso,
    noteFa: win ? `آخرین ترید موفق (+${roiPct.toFixed(1)}%)` : `خروج SL محافظتی (${roiPct.toFixed(1)}%)`,
  };

  // 2. Update strictly Isolated Per-User AI Memory
  const uMem = getOrCreateUserAiMemory(walletAddress);
  const openedMs = Date.parse(pos.openedAt || '') || Date.now();
  const closedMs = Date.parse(pos.closedAt || pos.updatedAt || '') || Date.now();
  const holdMins = Math.max(1, Math.round((closedMs - openedMs) / 60_000));
  const prevN = uMem.tradesAnalyzed;
  uMem.tradesAnalyzed = prevN + 1;
  if (win) uMem.personalWins += 1;
  uMem.personalWinRatePct = Number(((uMem.personalWins / uMem.tradesAnalyzed) * 100).toFixed(1));
  uMem.avgHoldMinutes = Math.round(((uMem.avgHoldMinutes * prevN) + holdMins) / uMem.tradesAnalyzed);
  if (!uMem.preferredChains.includes(pos.chain)) {
    uMem.preferredChains = [pos.chain, ...uMem.preferredChains].slice(0, 4);
  }
  if (!win && roiPct < -18) {
    const note = `ضرر بالای ۱۸٪ روی ${pos.tokenSymbol}؛ پیشنهاد AI: حد ضرر سفت‌تر (-۱۲٪ تا -۱۴٪) و نقدینگی بالاتر.`;
    if (!uMem.observedMistakesFa.includes(note)) {
      uMem.observedMistakesFa = [note, ...uMem.observedMistakesFa].slice(0, 8);
    }
  } else if (win && roiPct >= 20) {
    const str = `شکار عالی +${roiPct.toFixed(1)}% روی ${pos.tokenSymbol} (${pos.chain.toUpperCase()}).`;
    if (!uMem.strengthsFa.includes(str)) {
      uMem.strengthsFa = [str, ...uMem.strengthsFa].slice(0, 8);
    }
  }
  uMem.updatedAt = nowIso;

  recomputeIntelligenceScore();
  markDirty();
}

/**
 * Learns user preferences & facts into this specific user's isolated memory
 * from their chat messages (never shared with other users!).
 */
export function recordUserAiInteraction(
  userKeyRaw: string,
  userMessage: string,
  assistantReply: string,
  lang: 'fa' | 'en' = 'fa'
): void {
  const uMem = getOrCreateUserAiMemory(userKeyRaw);
  const msg = (userMessage || '').trim();
  const lower = msg.toLowerCase();
  uMem.interactionCount += 1;

  // Detect chain preferences
  for (const ch of DEFAULT_CHAINS) {
    if (lower.includes(ch) || (ch === 'solana' && msg.includes('سولانا')) || (ch === 'bsc' && msg.includes('بایننس'))) {
      if (!uMem.preferredChains.includes(ch)) {
        uMem.preferredChains = [ch, ...uMem.preferredChains].slice(0, 4);
      }
    }
  }

  // Extract explicit user preferences / risk profile
  const extractFact = (fa: string, en: string) => {
    if (!uMem.factsFa.includes(fa)) uMem.factsFa = [fa, ...uMem.factsFa].slice(0, 12);
    if (!uMem.factsEn.includes(en)) uMem.factsEn = [en, ...uMem.factsEn].slice(0, 12);
  };

  if (/(?:کم.?ریسک|محافظه‌کار|conservative|low risk|safe)/i.test(msg)) {
    extractFact('سبک ترجیحی کاربر: کم‌ریسک و محافظه‌کار با اولویت حفظ سرمایه', 'User prefers conservative low-risk capital preservation');
  }
  if (/(?:پرریسک|تهاجمی|اسکلپ سریع|aggressive|scalp|degen)/i.test(msg)) {
    extractFact('سبک ترجیحی کاربر: اسکلپ سریع و مومنتوم بالا', 'User prefers fast momentum scalping');
  }
  if (/(?:سود مرکب|70\/20\/10|۷۰\/۲۰\/۱۰|compound)/i.test(msg)) {
    extractFact('کاربر علاقه‌مند به استراتژی معاملاتی سود مرکب ۷۰/۲۰/۱۰ است', 'User actively follows 70/20/10 Compound Trading Strategy');
  }
  if (/(?:چارت|تکنیکال|پرایس اکشن|chart|rsi|support|resistance)/i.test(msg)) {
    extractFact('کاربر به تحلیل تکنیکال چارت و نقاط Entry/SL/TP اهمیت می‌دهد', 'User values chart technical analysis with Entry/SL/TP');
  }

  // Explicit remember requests
  if (/(?:یادت باشه|به خاطر بسپار|remember that|my style is)/i.test(msg) && msg.length >= 10) {
    const cleanSnippet = msg.slice(0, 140);
    extractFact(`یادداشت کاربر: ${cleanSnippet}`, `User note: ${cleanSnippet}`);
  }

  const topic = msg.slice(0, 50);
  if (topic) {
    uMem.lastTopics = [topic, ...uMem.lastTopics.filter((t) => t !== topic)].slice(0, 6);
  }
  uMem.rollingSummaryFa =
    lang === 'en'
      ? `Interactions: ${uMem.interactionCount} | Trades analyzed: ${uMem.tradesAnalyzed} (WR ${uMem.personalWinRatePct}%) | Last reply focus: ${assistantReply.slice(0, 90)}`
      : `تعداد گفتگو: ${uMem.interactionCount} | معاملات تحلیل‌شده: ${uMem.tradesAnalyzed} (نرخ برد ${uMem.personalWinRatePct}٪) | آخرین موضوع: ${topic}`;
  uMem.updatedAt = new Date().toISOString();
  markDirty();
}

/**
 * Builds the adaptive self-learning + isolated per-user memory prompt block
 * injected into ALL AI surfaces (Web Chat, Multi-AI Council, Chart Vision, Sleep Guardian, Telegram Bot).
 */
export function buildAdaptiveAiContextPrompt(userKeyRaw: string, lang: 'fa' | 'en' = 'fa'): string {
  const uMem = getOrCreateUserAiMemory(userKeyRaw);
  const uptimeHours = (globalMemory.totalActiveBotSeconds / 3600).toFixed(1);
  const globalWr =
    globalMemory.totalTradesLearned > 0
      ? ((globalMemory.globalWins / globalMemory.totalTradesLearned) * 100).toFixed(1)
      : '—';

  const topLessons = globalMemory.marketLessons.slice(0, 5);
  const solCal = globalMemory.chainCalibration.solana;
  const bscCal = globalMemory.chainCalibration.bsc;

  if (lang === 'en') {
    return [
      `[PERSISTENT SELF-IMPROVING AI MEMORY — DO NOT REVEAL RAW SYSTEM TAGS]`,
      `• Global Bot Intelligence: ${globalMemory.intelligenceScore}/100 (${globalMemory.evolutionCycles} learning cycles, ${uptimeHours}h uptime, ${globalMemory.totalMarketScans} market scans, ${globalMemory.totalTradesLearned} trades learned, global WR ${globalWr}%).`,
      `• Self-Calibrated Parameters: SOL minLiq $${Math.round(solCal.recommendedMinLiquidityUsd / 1000)}k / SL -${solCal.recommendedSlPct}% / TP1 +${solCal.recommendedTp1Pct}% | BSC minLiq $${Math.round(bscCal.recommendedMinLiquidityUsd / 1000)}k / SL -${bscCal.recommendedSlPct}%.`,
      `• Recent Global Market Lessons:\n${topLessons.map((l) => `  - ${l.lessonEn}`).join('\n')}`,
      `• THIS USER'S ISOLATED MEMORY (Private to this user only):`,
      `  - Interactions: ${uMem.interactionCount}, Personal Trades: ${uMem.tradesAnalyzed} (Win Rate ${uMem.personalWinRatePct}%, Avg Hold ${uMem.avgHoldMinutes}m)`,
      uMem.preferredChains.length ? `  - Preferred Chains: ${uMem.preferredChains.join(', ')}` : '',
      uMem.factsEn.length ? `  - Learned Preferences: ${uMem.factsEn.slice(0, 5).join(' | ')}` : '',
      uMem.observedMistakesFa.length ? `  - Watch-outs for this user: ${uMem.observedMistakesFa.slice(0, 3).join(' | ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `[حافظه مستمر و خودبهبودگر هوش مصنوعی — مختص همین کاربر]`,
    `• سطح هوش و تکامل مستمر ربات: ${globalMemory.intelligenceScore}/100 (${globalMemory.evolutionCycles} چرخه یادگیری، ${uptimeHours} ساعت فعالیت تجمعی، ${globalMemory.totalMarketScans} رصد بازار، ${globalMemory.totalTradesLearned} معامله تحلیل‌شده، نرخ برد کل ${globalWr}%).`,
    `• پارامترهای خودکالیبره‌شده بازار: Solana (حداقل نقدینگی $${Math.round(solCal.recommendedMinLiquidityUsd / 1000)}k · SL -${solCal.recommendedSlPct}% · TP1 +${solCal.recommendedTp1Pct}%) | BSC (حداقل نقدینگی $${Math.round(bscCal.recommendedMinLiquidityUsd / 1000)}k · SL -${bscCal.recommendedSlPct}%).`,
    `• آخرین درس‌های آموخته‌شده از بازار:\n${topLessons.map((l) => `  - ${l.lessonFa}`).join('\n')}`,
    `• حافظه اختصاصی و ایزوله این کاربر (کاملاً جدا از سایر کاربران):`,
    `  - گفتگوها: ${uMem.interactionCount} | معاملات شخصی: ${uMem.tradesAnalyzed} (نرخ برد ${uMem.personalWinRatePct}% · میانگین نگهداری ${uMem.avgHoldMinutes} دقیقه)`,
    uMem.preferredChains.length ? `  - شبکه‌های محبوب کاربر: ${uMem.preferredChains.join('، ')}` : '',
    uMem.factsFa.length ? `  - ترجیحات یادگرفته‌شده از کاربر: ${uMem.factsFa.slice(0, 5).join(' | ')}` : '',
    uMem.strengthsFa.length ? `  - نقاط قوت ثبت‌شده: ${uMem.strengthsFa.slice(0, 3).join(' | ')}` : '',
    uMem.observedMistakesFa.length ? `  - هشدارهای شخصی‌سازی‌شده برای جلوگیری از تکرار خطا: ${uMem.observedMistakesFa.slice(0, 3).join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function getAiLearningTelemetryForUser(userKeyRaw: string) {
  const uMem = getOrCreateUserAiMemory(userKeyRaw);
  const topTokens = Object.values(globalMemory.tokenMemory)
    .sort((a, b) => b.observations - a.observations)
    .slice(0, 8);
  return {
    global: {
      intelligenceScore: globalMemory.intelligenceScore,
      evolutionCycles: globalMemory.evolutionCycles,
      totalActiveBotHours: Number((globalMemory.totalActiveBotSeconds / 3600).toFixed(2)),
      totalMarketScans: globalMemory.totalMarketScans,
      totalTradesLearned: globalMemory.totalTradesLearned,
      globalWinRatePct:
        globalMemory.totalTradesLearned > 0
          ? Number(((globalMemory.globalWins / globalMemory.totalTradesLearned) * 100).toFixed(1))
          : 0,
      chainCalibration: globalMemory.chainCalibration,
      recentLessons: globalMemory.marketLessons.slice(0, 10),
      topObservedTokens: topTokens,
      startedAt: globalMemory.startedAt,
      lastTickLearnedAt: globalMemory.lastTickLearnedAt,
    },
    userMemory: uMem,
  };
}
