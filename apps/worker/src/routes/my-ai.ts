import {
  evaluateCustomStrategy,
  runBacktest,
  type Timeframe,
  type VisualRuleCondition,
  type VisualStrategyDefinition,
} from '@dollarino/core';
import { Hono } from 'hono';
import { callMultimodalChatAI, detectVisionSupport } from '../ai/assistant.js';
import { callBYOAI, resolveAIEnsemble, stripReasoningArtifacts } from '../ai/providers.js';
import { requireAuth, type AppVariables } from '../auth.js';
import { randomId } from '../crypto.js';
import { toggleTradingEngine } from '../engine/exclusive-engine.js';
import { logAudit } from '../engine/executor.js';
import { checkPreTradeOnboardingGate } from '../engine/onboarding-gate.js';
import type { Env } from '../env.js';
import { resolveUserExchangeAdapter } from '../exchanges/factory.js';
import { normalizeCanonicalSymbol } from '../exchanges/markets.js';
import { resolveUserEntitlement } from './subscriptions.js';

export type MyAiRiskMode = 'PERCENT' | 'ATR';

export interface TrainedAIRules {
  style: 'SCALP' | 'SWING' | 'TREND' | 'HYBRID';
  timeframe: Timeframe;
  directionMode: 'BOTH' | 'LONG_ONLY' | 'SHORT_ONLY';
  symbols: string[];
  indicators: string[];
  rsiOversold: number;
  rsiOverbought: number;
  emaFast: number;
  emaSlow: number;
  riskMode: MyAiRiskMode;
  stopLossPct: number;
  takeProfitPct: number;
  slAtrMult: number;
  tp1ClosePct: number;
  tp2ClosePct: number;
  tp3ClosePct: number;
  maxLeverage: number;
  riskNotes: string[];
  needsClarification?: boolean;
  clarificationQuestion?: string | null;
  ambiguityCode?: 'CONFLICTING_DIRECTION' | 'AMBIGUOUS_DIRECTION' | 'NEGATED_DIRECTION_ONLY' | 'UNRECOGNIZED_INSTRUCTION' | null;
}

export const DEFAULT_TRAINED_RULES: TrainedAIRules = {
  style: 'TREND',
  timeframe: '15m',
  directionMode: 'BOTH',
  symbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'],
  indicators: ['EMA_CROSS', 'RSI'],
  rsiOversold: 35,
  rsiOverbought: 65,
  emaFast: 9,
  emaSlow: 21,
  riskMode: 'PERCENT',
  stopLossPct: 1.8,
  takeProfitPct: 4.5,
  slAtrMult: 1.8,
  tp1ClosePct: 50,
  tp2ClosePct: 30,
  tp3ClosePct: 20,
  maxLeverage: 5,
  riskNotes: [],
  needsClarification: false,
  clarificationQuestion: null,
  ambiguityCode: null,
};

function normalizeTpCloseSplits(tp1?: unknown, tp2?: unknown, tp3?: unknown): [number, number, number] {
  const a = Number(tp1);
  const b = Number(tp2);
  const c = Number(tp3);
  if (
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Number.isFinite(c) &&
    a >= 10 &&
    b >= 0 &&
    c >= 0 &&
    Math.abs(a + b + c - 100) <= 0.1
  ) {
    return [Math.round(a), Math.round(b), Math.round(100 - Math.round(a) - Math.round(b))];
  }
  return [50, 30, 20];
}

function parseRulesJson(raw: string | null | undefined): TrainedAIRules {
  if (!raw) return { ...DEFAULT_TRAINED_RULES };
  try {
    const parsed = JSON.parse(raw) as Partial<TrainedAIRules>;
    const [tp1ClosePct, tp2ClosePct, tp3ClosePct] = normalizeTpCloseSplits(
      parsed.tp1ClosePct,
      parsed.tp2ClosePct,
      parsed.tp3ClosePct
    );
    const riskMode: MyAiRiskMode = parsed.riskMode === 'ATR' ? 'ATR' : 'PERCENT';
    const slAtrMult =
      typeof parsed.slAtrMult === 'number' && Number.isFinite(parsed.slAtrMult)
        ? Math.max(0.5, Math.min(6, parsed.slAtrMult))
        : DEFAULT_TRAINED_RULES.slAtrMult;
    return {
      ...DEFAULT_TRAINED_RULES,
      ...parsed,
      riskMode,
      slAtrMult,
      tp1ClosePct,
      tp2ClosePct,
      tp3ClosePct,
      symbols: Array.isArray(parsed.symbols) && parsed.symbols.length ? parsed.symbols : DEFAULT_TRAINED_RULES.symbols,
      indicators: Array.isArray(parsed.indicators) && parsed.indicators.length ? parsed.indicators : DEFAULT_TRAINED_RULES.indicators,
      riskNotes: Array.isArray(parsed.riskNotes) ? parsed.riskNotes : [],
      needsClarification: Boolean(parsed.needsClarification),
      clarificationQuestion: typeof parsed.clarificationQuestion === 'string' ? parsed.clarificationQuestion : null,
      ambiguityCode: parsed.ambiguityCode ?? null,
    };
  } catch {
    return { ...DEFAULT_TRAINED_RULES };
  }
}

export function normalizeMyAiText(input: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String(persian.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(arabic.indexOf(d)))
    .replace(/[يیى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[أإ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/[\u064b-\u065f\u0670]/g, '')
    .replace(/[\u200c\u200d\u200e\u200f]/g, ' ')
    .replace(/٪/g, '%')
    .replace(/٫/g, '.')
    .replace(/،/g, ',')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function buildMyAiStructuredSummary(rules: TrainedAIRules, estimatedAtrPct?: number | null) {
  const dirLabelFa =
    rules.directionMode === 'LONG_ONLY'
      ? 'فقط خرید (LONG_ONLY)'
      : rules.directionMode === 'SHORT_ONLY'
        ? 'فقط فروش (SHORT_ONLY)'
        : 'دوطرفه (BOTH)';
  const riskMode: MyAiRiskMode = rules.riskMode === 'ATR' ? 'ATR' : 'PERCENT';
  const [c1, c2, c3] = normalizeTpCloseSplits(rules.tp1ClosePct, rules.tp2ClosePct, rules.tp3ClosePct);
  const slMult = Math.max(0.5, Math.min(6, Number(rules.slAtrMult || 1.8)));
  const atrEstPct =
    typeof estimatedAtrPct === 'number' && Number.isFinite(estimatedAtrPct) && estimatedAtrPct > 0
      ? Number(estimatedAtrPct.toFixed(3))
      : null;
  const estAtrSlPct = atrEstPct !== null ? Number((atrEstPct * slMult).toFixed(2)) : null;

  const isSingleTp = c2 === 0 && c3 === 0;
  const tp1Pct = Number(rules.takeProfitPct.toFixed(2));
  const tp2Pct = isSingleTp ? tp1Pct : Number((tp1Pct * 1.5).toFixed(2));
  const tp3Pct = isSingleTp ? tp1Pct : Number((tp1Pct * 2.0).toFixed(2));

  const rr = Math.max(1.2, rules.takeProfitPct / Math.max(0.4, rules.stopLossPct));
  const tp1R = Number(Math.max(1.0, rr * 0.5).toFixed(2));
  const tp2R = Number(Math.max(tp1R + 0.5, rr * 0.85).toFixed(2));
  const tp3R = Number(Math.max(tp2R + 0.5, rr * 1.2).toFixed(2));

  const tpTargets =
    riskMode === 'PERCENT'
      ? [
          {
            target: 'TP1' as const,
            pct: tp1Pct,
            rMult: Number((tp1Pct / Math.max(0.3, rules.stopLossPct)).toFixed(2)),
            closePct: c1,
            meaningFa: isSingleTp ? 'خروج کامل ۱۰۰٪ در هدف اصلی' : 'هدف اولیه + فعال‌سازی ریسک‌فری',
          },
          ...(!isSingleTp
            ? [
                {
                  target: 'TP2' as const,
                  pct: tp2Pct,
                  rMult: Number((tp2Pct / Math.max(0.3, rules.stopLossPct)).toFixed(2)),
                  closePct: c2,
                  meaningFa: 'هدف میانی + انتقال استاپ به TP1',
                },
                {
                  target: 'TP3' as const,
                  pct: tp3Pct,
                  rMult: Number((tp3Pct / Math.max(0.3, rules.stopLossPct)).toFixed(2)),
                  closePct: c3,
                  meaningFa: 'بستن باقی‌مانده پوزیشن',
                },
              ]
            : []),
        ]
      : [
          {
            target: 'TP1' as const,
            pct: atrEstPct !== null ? Number((atrEstPct * slMult * tp1R).toFixed(2)) : null,
            rMult: tp1R,
            closePct: c1,
            meaningFa: isSingleTp ? 'خروج کامل ۱۰۰٪ (متغیر با ATR)' : 'هدف اولیه + ریسک‌فری (متغیر با ATR)',
          },
          ...(!isSingleTp
            ? [
                {
                  target: 'TP2' as const,
                  pct: atrEstPct !== null ? Number((atrEstPct * slMult * tp2R).toFixed(2)) : null,
                  rMult: tp2R,
                  closePct: c2,
                  meaningFa: 'هدف میانی (متغیر با ATR)',
                },
                {
                  target: 'TP3' as const,
                  pct: atrEstPct !== null ? Number((atrEstPct * slMult * tp3R).toFixed(2)) : null,
                  rMult: tp3R,
                  closePct: c3,
                  meaningFa: 'هدف نهایی (متغیر با ATR)',
                },
              ]
            : []),
        ];

  const stopLossSummaryFa =
    riskMode === 'PERCENT'
      ? `دقیقاً ${rules.stopLossPct}% از قیمت ورود (≈ ${(rules.stopLossPct * rules.maxLeverage).toFixed(1)}% مارجین در ${rules.maxLeverage}x)`
      : `ضریب ${slMult}× ATR (متغیر با نوسان${estAtrSlPct !== null ? `؛ در بازار فعلی حدود ${estAtrSlPct}%` : '؛ درصد ثابت نیست'})`;

  return {
    style: rules.style,
    timeframe: rules.timeframe,
    directionMode: rules.directionMode,
    directionLabelFa: dirLabelFa,
    riskMode,
    riskModeLabelFa: riskMode === 'PERCENT' ? 'درصد ثابت از قیمت ورود (PERCENT)' : 'ضریب نوسان بازار (ATR)',
    slAtrMult: slMult,
    estimatedAtrPct: atrEstPct,
    estimatedAtrSlPct: estAtrSlPct,
    stopLossSummaryFa,
    tpClosePcts: [c1, c2, c3] as [number, number, number],
    tpTargets,
    symbols: rules.symbols,
    indicators: rules.indicators,
    ema: `${rules.emaFast}/${rules.emaSlow}`,
    rsi: `${rules.rsiOversold}/${rules.rsiOverbought}`,
    stopLossPct: rules.stopLossPct,
    takeProfitPct: rules.takeProfitPct,
    maxLeverage: rules.maxLeverage,
  };
}

function parseDirectionIntent(txt: string): {
  mode: 'LONG_ONLY' | 'SHORT_ONLY' | 'BOTH' | null;
  conflict: boolean;
  negatedExclusivity: boolean;
  ambiguousDirectionMention: boolean;
} {
  // Mask negated exclusivity phrases ("فقط معاملات لانگ باز نکن", "نه فقط لانگ", "not long only")
  const negLongExclRe =
    /(?:(?<![\p{L}\p{N}_])نه\s+(?:فقط|تنها|صرفا)(?:\s+[\p{L}\p{N}_]+){0,4}\s+(?:لانگ|خرید|صعودی|long)(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?:فقط|تنها|صرفا)(?:\s+[\p{L}\p{N}_]+){0,5}\s+(?:لانگ|خرید|صعودی|long)(?:\s+[\p{L}\p{N}_]+){0,2}\s+(?:نگیر|نزن|باز\s*نکن|نکن|نباش[هد]?|ندار(?:د|م)?|نه)(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?:not|never|don'?t(?:\s+(?:do|open|trade|take))?)\s+(?:only\s+)?(?:long|buy)\s*(?:only)?(?![\p{L}\p{N}_]))/giu;
  const negShortExclRe =
    /(?:(?<![\p{L}\p{N}_])نه\s+(?:فقط|تنها|صرفا)(?:\s+[\p{L}\p{N}_]+){0,4}\s+(?:شورت|فروش|نزولی|short)(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?:فقط|تنها|صرفا)(?:\s+[\p{L}\p{N}_]+){0,5}\s+(?:شورت|فروش|نزولی|short)(?:\s+[\p{L}\p{N}_]+){0,2}\s+(?:نگیر|نزن|باز\s*نکن|نکن|نباش[هد]?|ندار(?:د|م)?|نه)(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?:not|never|don'?t(?:\s+(?:do|open|trade|take))?)\s+(?:only\s+)?(?:short|sell)\s*(?:only)?(?![\p{L}\p{N}_]))/giu;

  const hasNegatedExclusivity = negLongExclRe.test(txt) || negShortExclRe.test(txt);
  const masked = txt.replace(negLongExclRe, ' ').replace(negShortExclRe, ' ');

  const bothForbidden =
    /(?<![\p{L}\p{N}_])(?:نه\s+لانگ(?:\s+و)?\s+نه\s+شورت|نه\s+خرید(?:\s+و)?\s+نه\s+فروش|(?:دو\s*طرفه|هر\s*دو\s*(?:جهت|سمت)|هم\s*لانگ(?:\s+و)?\s*هم\s*شورت)(?:\s+[\p{L}\p{N}_]+){0,3}\s+(?:نگیر|نزن|باز\s*نکن|ممنوع|نباش[هد]?)|no\s+long(?:\s+and)?\s+no\s+short|neither\s+long\s+nor\s+short)(?![\p{L}\p{N}_])/iu.test(
      masked
    );

  const hasExplicitBoth =
    !bothForbidden &&
    /(?<![\p{L}\p{N}_])(?:دو\s*طرفه|هر\s*دو\s*(?:جهت|سمت|طرف)|هم\s*لانگ(?:\s+و)?\s*هم\s*شورت|هم\s*خرید(?:\s+و)?\s*هم\s*فروش|لانگ\s*و\s*شورت\s*هر\s*دو|both\s*(?:directions?|sides?)?|long\s*(?:and|&|\+)\s*short)(?![\p{L}\p{N}_])/iu.test(
      masked
    );

  const wantLongOnly =
    /(?<![\p{L}\p{N}_])(?:فقط|تنها|صرفا|منحصرا)(?:\s+[\p{L}\p{N}_/\-]+){0,7}\s+(?:لانگ|خرید|صعودی|long)(?![\p{L}\p{N}_])/iu.test(masked) ||
    /(?<![\p{L}\p{N}_])(?:لانگ|خرید|صعودی)\s+(?:فقط|تنها|صرفا)(?![\p{L}\p{N}_])/iu.test(masked) ||
    /(?<![\p{L}\p{N}_])(?:شورت|فروش|نزولی|short)(?:\s+[\p{L}\p{N}_/\-]+){0,4}\s+(?:نگیر|نزن|باز\s*نکن|ندار(?:د|م)?|ممنوع|نباش[هد]?|حذف)(?![\p{L}\p{N}_])/iu.test(
      masked
    ) ||
    /(?<![\p{L}\p{N}_])(?:بدون|بی|نه|هیچ|ممنوعیت)\s+(?:معاملات\s+)?(?:شورت|فروش|short)(?![\p{L}\p{N}_])/iu.test(masked) ||
    /(?<![\p{L}\p{N}_])(?:only\s+(?:[\p{L}\p{N}_/\-]+\s+){0,3}(?:long|buy)|(?:long|buy)[\s-]+only|(?:no|never|avoid|disable|don'?t\s+(?:open|take|trade)\s+)(?:shorts?|selling))(?![\p{L}\p{N}_])/iu.test(
      masked
    );

  const wantShortOnly =
    /(?<![\p{L}\p{N}_])(?:فقط|تنها|صرفا|منحصرا)(?:\s+[\p{L}\p{N}_/\-]+){0,7}\s+(?:شورت|فروش|نزولی|short)(?![\p{L}\p{N}_])/iu.test(masked) ||
    /(?<![\p{L}\p{N}_])(?:شورت|فروش|نزولی)\s+(?:فقط|تنها|صرفا)(?![\p{L}\p{N}_])/iu.test(masked) ||
    /(?<![\p{L}\p{N}_])(?:لانگ|خرید|صعودی|long)(?:\s+[\p{L}\p{N}_/\-]+){0,4}\s+(?:نگیر|نزن|باز\s*نکن|ندار(?:د|م)?|ممنوع|نباش[هد]?|حذف)(?![\p{L}\p{N}_])/iu.test(
      masked
    ) ||
    /(?<![\p{L}\p{N}_])(?:بدون|بی|نه|هیچ|ممنوعیت)\s+(?:معاملات\s+)?(?:لانگ|خرید|long)(?![\p{L}\p{N}_])/iu.test(masked) ||
    /(?<![\p{L}\p{N}_])(?:only\s+(?:[\p{L}\p{N}_/\-]+\s+){0,3}(?:short|sell)|(?:short|sell)[\s-]+only|(?:no|never|avoid|disable|don'?t\s+(?:open|take|trade)\s+)(?:longs?|buying))(?![\p{L}\p{N}_])/iu.test(
      masked
    );

  if (bothForbidden || (wantLongOnly && wantShortOnly) || (hasExplicitBoth && (wantLongOnly || wantShortOnly))) {
    return { mode: null, conflict: true, negatedExclusivity: hasNegatedExclusivity, ambiguousDirectionMention: false };
  }
  if (hasNegatedExclusivity && !wantLongOnly && !wantShortOnly && !hasExplicitBoth) {
    return { mode: null, conflict: false, negatedExclusivity: true, ambiguousDirectionMention: true };
  }
  if (wantLongOnly) {
    return { mode: 'LONG_ONLY', conflict: false, negatedExclusivity: false, ambiguousDirectionMention: false };
  }
  if (wantShortOnly) {
    return { mode: 'SHORT_ONLY', conflict: false, negatedExclusivity: false, ambiguousDirectionMention: false };
  }
  if (hasExplicitBoth) {
    return { mode: 'BOTH', conflict: false, negatedExclusivity: false, ambiguousDirectionMention: false };
  }

  const mentionsDirectionWords = /(?<![\p{L}\p{N}_])(?:جهت|سمت|لانگ|شورت|long|short|direction)(?![\p{L}\p{N}_])/iu.test(masked);
  return {
    mode: null,
    conflict: false,
    negatedExclusivity: false,
    ambiguousDirectionMention: mentionsDirectionWords,
  };
}

export function extractRulesFromConversation(message: string, current: TrainedAIRules): {
  next: TrainedAIRules;
  learnedHighlights: string[];
  riskWarnings: string[];
  needsClarification: boolean;
  clarificationQuestion: string | null;
  ambiguityCode: TrainedAIRules['ambiguityCode'];
  directionExplicitlySet: boolean;
  riskModeExplicitlySet: boolean;
} {
  const txt = normalizeMyAiText(message);
  const lower = txt.toLowerCase();
  const next: TrainedAIRules = {
    ...current,
    symbols: [...current.symbols],
    indicators: [...current.indicators],
    riskNotes: [...current.riskNotes],
  };
  const highlights: string[] = [];
  const riskWarnings: string[] = [];

  // Timeframe extraction (supports spaceless Persian-to-ASCII e.g. "فریم1h", "فریم5دقیقه")
  const tfMatches: Array<[RegExp, Timeframe]> = [
    [/(?:(?<![0-9a-zA-Z_])30m(?![0-9a-zA-Z_])|(?:(?<![\p{L}\p{N}_])سی|(?<![0-9a-zA-Z_])30)\s*دقیقه?(?:\s*ای)?(?![\p{L}\p{N}_]))/iu, '30m'],
    [/(?:(?<![0-9a-zA-Z_])15m(?![0-9a-zA-Z_])|(?:(?<![\p{L}\p{N}_])پانزده|(?<![0-9a-zA-Z_])15)\s*دقیقه?(?:\s*ای)?(?![\p{L}\p{N}_]))/iu, '15m'],
    [/(?:(?<![0-9a-zA-Z_])5m(?![0-9a-zA-Z_])|(?:(?<![\p{L}\p{N}_])پنج|(?<![0-9a-zA-Z_])5)\s*دقیقه?(?:\s*ای)?(?![\p{L}\p{N}_]))/iu, '5m'],
    [/(?:(?<![0-9a-zA-Z_])1m(?![0-9a-zA-Z_])|(?:(?<![\p{L}\p{N}_])یک|(?<![0-9a-zA-Z_])1)\s*دقیقه?(?:\s*ای)?(?![\p{L}\p{N}_]))/iu, '1m'],
    [/(?:(?<![0-9a-zA-Z_])4h(?![0-9a-zA-Z_])|(?:(?<![\p{L}\p{N}_])چهار|(?<![0-9a-zA-Z_])4)\s*ساعت(?:\s*ه)?(?:\s*ای)?(?![\p{L}\p{N}_]))/iu, '4h'],
    [/(?:(?<![0-9a-zA-Z_])1h(?![0-9a-zA-Z_])|(?:(?<![\p{L}\p{N}_])یک|(?<![0-9a-zA-Z_])1)\s*ساعت(?:\s*ه)?(?:\s*ای)?(?![\p{L}\p{N}_]))/iu, '1h'],
    [/(?:(?<![0-9a-zA-Z_])1d(?![0-9a-zA-Z_])|(?<![\p{L}\p{N}_])روزانه(?![\p{L}\p{N}_])|(?:(?<![\p{L}\p{N}_])یک|(?<![0-9a-zA-Z_])1)\s*روز(?:\s*ه)?(?![\p{L}\p{N}_]))/iu, '1d'],
  ];
  for (const [re, tf] of tfMatches) {
    if (re.test(txt)) {
      next.timeframe = tf;
      highlights.push(`تایم‌فریم ${tf}`);
      break;
    }
  }

  // Style extraction
  if (/(?:اسکلپ|اسکالپ|scalp)/iu.test(txt)) {
    next.style = 'SCALP';
    highlights.push('سبک اسکلپ سریع');
  } else if (/(?:سوئینگ|سویینگ|swing)/iu.test(txt)) {
    next.style = 'SWING';
    highlights.push('سبک سوئینگ میان‌مدت');
  } else if (/(?:روند|trend|پرایس\s*اکشن)/iu.test(txt)) {
    next.style = 'TREND';
    highlights.push('سبک روند و پرایس‌اکشن');
  }

  // Direction intent, negation, contradiction & ambiguity analysis
  const dirIntent = parseDirectionIntent(txt);
  let directionExplicitlySet = false;
  if (dirIntent.mode === 'BOTH') {
    next.directionMode = 'BOTH';
    directionExplicitlySet = true;
    highlights.push('معامله دوطرفه (Long + Short)');
  } else if (dirIntent.mode === 'LONG_ONLY') {
    next.directionMode = 'LONG_ONLY';
    directionExplicitlySet = true;
    highlights.push('جهت فقط LONG');
  } else if (dirIntent.mode === 'SHORT_ONLY') {
    next.directionMode = 'SHORT_ONLY';
    directionExplicitlySet = true;
    highlights.push('جهت فقط SHORT');
  }

  // Symbols extraction (English tickers + normalized Persian coin aliases)
  const knownCoins = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'TON', 'LINK', 'SUI', 'PEPE', 'SHIB', 'PAXG'];
  const persianCoinAliases: Array<[RegExp, string]> = [
    [/بیت\s*کوین/iu, 'BTC'],
    [/اتریوم/iu, 'ETH'],
    [/سولانا/iu, 'SOL'],
    [/بایننس|بی\s*ان\s*بی/iu, 'BNB'],
    [/ریپل/iu, 'XRP'],
    [/دوج\s*کوین|(?<![\p{L}\p{N}_])دوج(?![\p{L}\p{N}_])/iu, 'DOGE'],
    [/کاردانو/iu, 'ADA'],
    [/اولنچ/iu, 'AVAX'],
    [/تون\s*کوین/iu, 'TON'],
    [/چین\s*لینک/iu, 'LINK'],
    [/سویی/iu, 'SUI'],
    [/پپه/iu, 'PEPE'],
    [/شیبا/iu, 'SHIB'],
    [/طلا|پکس\s*جی/iu, 'PAXG'],
  ];
  const coinSet = new Set<string>(
    knownCoins.filter((c) => new RegExp(`(?<![a-zA-Z])${c}(?:USDT)?(?![a-zA-Z0-9_])`, 'i').test(txt))
  );
  for (const [re, sym] of persianCoinAliases) {
    if (re.test(txt)) coinSet.add(sym);
  }
  const mentionedCoins = Array.from(coinSet);
  if (mentionedCoins.length > 0) {
    next.symbols = Array.from(new Set(mentionedCoins.map((c) => `${c}USDT`)));
    highlights.push(`ارزها: ${next.symbols.join('، ')}`);
  }

  // Indicators extraction
  const foundInds: string[] = [];
  if (/rsi|[آا]ر\s*اس\s*[آا]ی/iu.test(txt)) foundInds.push('RSI');
  if (/ema|میانگین\s*متحرک|مووینگ/iu.test(txt)) foundInds.push('EMA_CROSS');
  if (/macd|مکدی/iu.test(txt)) foundInds.push('MACD');
  if (/bollinger|بولینگر|\bbb\b/iu.test(txt)) foundInds.push('BOLLINGER');
  if (/supertrend|سوپر\s*ترند/iu.test(txt)) foundInds.push('SUPERTREND');
  if (/volume|حجم/iu.test(txt)) foundInds.push('VOLUME');
  if (foundInds.length > 0) {
    next.indicators = Array.from(new Set(foundInds));
    highlights.push(`اندیکاتورها: ${next.indicators.join(' + ')}`);
  }

  // EMA periods (e.g. EMA 9/21 or 20 and 50)
  const emaPair = txt.match(/ema\s*(\d{1,3})\s*[/و,\-\s]+\s*(\d{1,3})/i);
  if (emaPair) {
    const a = Math.max(3, Math.min(200, Number(emaPair[1])));
    const b = Math.max(a + 2, Math.min(250, Number(emaPair[2])));
    next.emaFast = a;
    next.emaSlow = b;
    highlights.push(`EMA ${a}/${b}`);
  }

  // RSI thresholds
  const rsiUnder = txt.match(/rsi[^0-9]{0,20}(?:زیر|پایین|کمتر|<|below|under)\s*(\d{2})/i);
  if (rsiUnder) {
    next.rsiOversold = Math.max(15, Math.min(48, Number(rsiUnder[1])));
    highlights.push(`اشباع فروش RSI < ${next.rsiOversold}`);
  }
  const rsiAbove = txt.match(/rsi[^0-9]{0,20}(?:بالا|بیشتر|>|above|over)\s*(\d{2})/i);
  if (rsiAbove) {
    next.rsiOverbought = Math.max(52, Math.min(85, Number(rsiAbove[1])));
    highlights.push(`اشباع خرید RSI > ${next.rsiOverbought}`);
  }

  // Leverage
  const levMatch = txt.match(/(?:اهرم|لوریج|leverage)\s*[:=]?\s*(\d{1,3})x?/iu) ?? lower.match(/(?<![0-9a-zA-Z_])(\d{1,3})x(?![0-9a-zA-Z_])/);
  if (levMatch) {
    const rawLev = Number(levMatch[1]);
    if (rawLev >= 1 && rawLev <= 25) {
      next.maxLeverage = rawLev;
      highlights.push(`اهرم حداکثر ${next.maxLeverage}x`);
    } else {
      riskWarnings.push(`اهرم درخواستی (${rawLev}x) خارج از بازه مجاز 1x تا 25x است و اعمال نشد (مقدار فعلی ${next.maxLeverage}x حفظ شد).`);
    }
  }

  // Explicit risk mode (ATR vs PERCENT) & SL/TP & Exit splits
  let riskModeExplicitlySet = false;
  const atrModeMentioned = /(?:حالت\s*(?:ریسک\s*)?atr|مبتنی\s*بر\s*atr|بر\s*اساس\s*atr|atr\s*mode|atr[\s-]+based)/iu.test(txt);
  const atrSlMatch =
    txt.match(
      /(?:حد\s*ضرر|استاپ(?:\s*لاس)?|stop\s*loss|\bsl\b)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:×|x|ضریب)?\s*(?:atr|ای\s*تی\s*[آا]ر)/iu
    ) ?? txt.match(/(\d+(?:\.\d+)?)\s*(?:×|x|برابر)?\s*(?:atr|ای\s*تی\s*[آا]ر)/iu);
  const percentModeMentioned = /(?:حالت\s*(?:ریسک\s*)?درصد|درصد\s*ثابت|percent\s*mode|fixed\s*percent)/iu.test(txt);

  if (atrModeMentioned || atrSlMatch) {
    next.riskMode = 'ATR';
    riskModeExplicitlySet = true;
    if (atrSlMatch) {
      const mult = Number(atrSlMatch[1]);
      if (mult >= 0.5 && mult <= 6) {
        next.slAtrMult = mult;
      } else {
        riskWarnings.push(`ضریب ATR حد ضرر (${mult}×) خارج از بازه مجاز 0.5 تا 6 است و اعمال نشد (مقدار فعلی ${next.slAtrMult}× حفظ شد).`);
      }
    }
    highlights.push(`حالت ریسک ATR (${next.slAtrMult}× ATR؛ فاصله درصدی متغیر)`);
  } else if (percentModeMentioned) {
    next.riskMode = 'PERCENT';
    riskModeExplicitlySet = true;
    highlights.push('حالت ریسک درصد ثابت (PERCENT)');
  }

  // Stop Loss % (ignored when immediately qualified as ATR multiplier)
  const slMatch = txt.match(
    /(?:حد\s*ضرر|استاپ(?:\s*لاس)?|stop\s*loss|\bsl\b)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:%|درصد)?(?!(?:\s*[×x]?\s*(?:atr|ای\s*تی\s*[آا]ر)))/iu
  );
  if (slMatch) {
    const val = Number(slMatch[1]);
    if (val >= 0.3 && val <= 15) {
      next.stopLossPct = val;
      if (!atrModeMentioned && !atrSlMatch) {
        next.riskMode = 'PERCENT';
        riskModeExplicitlySet = true;
      }
      highlights.push(next.riskMode === 'PERCENT' ? `حد ضرر دقیق ${val}% (PERCENT)` : `حد ضرر مبنا ${val}%`);
    } else {
      riskWarnings.push(`حد ضرر درخواستی (${val}%) خارج از بازه مجاز 0.3% تا 15% است و اعمال نشد (مقدار فعلی ${next.stopLossPct}% حفظ شد).`);
    }
  }

  // Take Profit %
  const tpMatch = txt.match(
    /(?:حد\s*سود|تیک\s*پروفیت|تارگت|take\s*profit|\btp\b)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:%|درصد)?/iu
  );
  if (tpMatch) {
    const val = Number(tpMatch[1]);
    if (val >= 0.5 && val <= 40) {
      next.takeProfitPct = val;
      highlights.push(`حد سود ${val}%`);
    } else {
      riskWarnings.push(`حد سود درخواستی (${val}%) خارج از بازه مجاز 0.5% تا 40% است و اعمال نشد (مقدار فعلی ${next.takeProfitPct}% حفظ شد).`);
    }
  }

  // Single-target vs multi-target exit shares
  if (/(?:تک\s*تارگت|تک\s*پله|single\s*(?:tp|target))/iu.test(txt)) {
    next.tp1ClosePct = 100;
    next.tp2ClosePct = 0;
    next.tp3ClosePct = 0;
    highlights.push('سهم خروج: ۱۰۰٪ تک‌تارگت در TP1');
  } else {
    const splitMatch = txt.match(
      /(?:خروج(?:\s*پله\s*ای)?|سهم\s*خروج|split|exit)\s*[:=]?\s*(\d{1,3})\s*[/\-,\s]+\s*(\d{1,3})\s*[/\-,\s]+\s*(\d{1,3})/iu
    );
    if (splitMatch) {
      const s1 = Number(splitMatch[1]);
      const s2 = Number(splitMatch[2]);
      const s3 = Number(splitMatch[3]);
      if (s1 >= 10 && s2 >= 0 && s3 >= 0 && s1 + s2 + s3 === 100) {
        next.tp1ClosePct = s1;
        next.tp2ClosePct = s2;
        next.tp3ClosePct = s3;
        highlights.push(`سهم خروج پله‌ای: ${s1}% / ${s2}% / ${s3}%`);
      } else {
        riskWarnings.push(`سهم خروج پله‌ای (${s1}/${s2}/${s3}) نامعتبر است؛ جمع درصدها باید دقیقاً 100% و TP1 حداقل 10% باشد.`);
      }
    }
  }

  let needsClarification = false;
  let clarificationQuestion: string | null = null;
  let ambiguityCode: TrainedAIRules['ambiguityCode'] = null;

  if (dirIntent.conflict) {
    needsClarification = true;
    ambiguityCode = 'CONFLICTING_DIRECTION';
    clarificationQuestion =
      'دستور جهت معاملات متناقض است (هم‌زمان قیود ناسازگار برای لانگ و شورت یا دوطرفه دیده شد). لطفاً دقیق بنویسید: «فقط لانگ»، «فقط شورت» یا «دوطرفه».';
  } else if (dirIntent.negatedExclusivity) {
    needsClarification = true;
    ambiguityCode = 'NEGATED_DIRECTION_ONLY';
    clarificationQuestion =
      'نفی قید تک‌جهت بدون مشخص کردن جایگزین مبهم است. لطفاً صریح مشخص کنید که معاملات «دوطرفه» باشد یا «فقط شورت» / «فقط لانگ»؟';
  } else if (dirIntent.ambiguousDirectionMention && highlights.length === 0) {
    needsClarification = true;
    ambiguityCode = 'AMBIGUOUS_DIRECTION';
    clarificationQuestion =
      'جهت معاملات در پیام شما مشخص نیست. لطفاً به‌طور صریح انتخاب کنید: «فقط لانگ»، «فقط شورت» یا «دوطرفه».';
  } else if (highlights.length === 0 && riskWarnings.length === 0 && txt.length > 0) {
    needsClarification = true;
    ambiguityCode = 'UNRECOGNIZED_INSTRUCTION';
    clarificationQuestion =
      'قانون معاملاتی مشخصی از این پیام استخراج نشد؛ لطفاً تایم‌فریم، ارزها، اندیکاتورها، جهت (فقط لانگ / فقط شورت / دوطرفه) یا حد ضرر و سود را دقیق بیان کنید.';
  } else if (highlights.length === 0 && riskWarnings.length > 0) {
    needsClarification = true;
    ambiguityCode = 'UNRECOGNIZED_INSTRUCTION';
    clarificationQuestion = riskWarnings.join(' ');
  }

  next.needsClarification = needsClarification;
  next.clarificationQuestion = clarificationQuestion;
  next.ambiguityCode = ambiguityCode;

  if (!needsClarification && txt.length >= 6) {
    next.riskNotes = [...current.riskNotes.slice(-6), txt.slice(0, 220)];
  }

  return {
    next,
    learnedHighlights: highlights,
    riskWarnings,
    needsClarification,
    clarificationQuestion,
    ambiguityCode,
    directionExplicitlySet,
    riskModeExplicitlySet,
  };
}

export function compileTrainedRulesToVisualDef(
  rules: TrainedAIRules,
  agentName = 'هوش مصنوعی شخصی من'
): VisualStrategyDefinition {
  const longRules: VisualRuleCondition[] = [];
  const shortRules: VisualRuleCondition[] = [];

  if (rules.indicators.includes('EMA_CROSS') || rules.indicators.length === 0) {
    longRules.push({ id: 'ai_l_ema', kind: 'EMA_CROSS_ABOVE', param1: rules.emaFast, param2: rules.emaSlow });
    shortRules.push({ id: 'ai_s_ema', kind: 'EMA_CROSS_BELOW', param1: rules.emaFast, param2: rules.emaSlow });
  }
  if (rules.indicators.includes('RSI')) {
    const hasCrossTrigger = rules.indicators.includes('EMA_CROSS') || rules.indicators.includes('MACD');
    longRules.push({
      id: 'ai_l_rsi',
      kind: 'RSI_BELOW',
      param1: hasCrossTrigger ? Math.min(48, rules.rsiOversold + 8) : rules.rsiOversold,
    });
    shortRules.push({
      id: 'ai_s_rsi',
      kind: 'RSI_ABOVE',
      param1: hasCrossTrigger ? Math.max(52, rules.rsiOverbought - 8) : rules.rsiOverbought,
    });
  }
  if (rules.indicators.includes('MACD')) {
    longRules.push({ id: 'ai_l_macd', kind: 'MACD_CROSS_UP', param1: 12, param2: 26 });
    shortRules.push({ id: 'ai_s_macd', kind: 'MACD_CROSS_DOWN', param1: 12, param2: 26 });
  }
  if (rules.indicators.includes('BOLLINGER')) {
    longRules.push({ id: 'ai_l_bb', kind: 'BB_LOWER_TOUCH', param1: 20, param2: 2 });
    shortRules.push({ id: 'ai_s_bb', kind: 'BB_UPPER_TOUCH', param1: 20, param2: 2 });
  }
  if (rules.indicators.includes('SUPERTREND')) {
    longRules.push({ id: 'ai_l_st', kind: 'SUPERTREND_BULL', param1: 10, param2: 3 });
    shortRules.push({ id: 'ai_s_st', kind: 'SUPERTREND_BEAR', param1: 10, param2: 3 });
  }
  if (rules.indicators.includes('VOLUME')) {
    longRules.push({ id: 'ai_l_vol', kind: 'VOLUME_SPIKE', param1: 1.2 });
    shortRules.push({ id: 'ai_s_vol', kind: 'VOLUME_SPIKE', param1: 1.2 });
  }

  const riskMode: MyAiRiskMode = rules.riskMode === 'ATR' ? 'ATR' : 'PERCENT';
  const tpClosePcts = normalizeTpCloseSplits(rules.tp1ClosePct, rules.tp2ClosePct, rules.tp3ClosePct);
  const isSingleTp = tpClosePcts[1] === 0 && tpClosePcts[2] === 0;
  const slPct = Math.max(0.3, Math.min(15, Number(rules.stopLossPct || 2)));
  const tp1Pct = Math.max(0.4, Math.min(40, Number(rules.takeProfitPct || 4)));
  const tp2Pct = isSingleTp ? tp1Pct : Number((tp1Pct * 1.5).toFixed(2));
  const tp3Pct = isSingleTp ? tp1Pct : Number((tp1Pct * 2.0).toFixed(2));
  const rr = Math.max(1.2, tp1Pct / Math.max(0.4, slPct));

  if (riskMode === 'ATR') {
    const slAtrMult = Math.max(0.5, Math.min(6, Number(rules.slAtrMult || 1.8)));
    const tp1R = Number(Math.max(1.0, rr * 0.5).toFixed(2));
    const tp2R = Number(Math.max(tp1R + 0.5, rr * 0.85).toFixed(2));
    const tp3R = Number(Math.max(tp2R + 0.5, rr * 1.2).toFixed(2));
    return {
      name: agentName,
      logic: longRules.length > 2 ? 'ANY' : 'ALL',
      riskMode: 'ATR',
      slAtrMult,
      tp1R,
      tp2R,
      tp3R,
      tpClosePcts,
      longRules: rules.directionMode === 'SHORT_ONLY' ? [] : longRules,
      shortRules: rules.directionMode === 'LONG_ONLY' ? [] : shortRules,
    };
  }

  return {
    name: agentName,
    logic: longRules.length > 2 ? 'ANY' : 'ALL',
    riskMode: 'PERCENT',
    stopLossPct: slPct,
    takeProfitPct: tp1Pct,
    tp1Pct,
    tp2Pct,
    tp3Pct,
    tpClosePcts,
    slAtrMult: Math.max(0.5, Math.min(6, Number(rules.slAtrMult || 1.8))),
    tp1R: Number((tp1Pct / slPct).toFixed(2)),
    tp2R: Number((tp2Pct / slPct).toFixed(2)),
    tp3R: Number((tp3Pct / slPct).toFixed(2)),
    longRules: rules.directionMode === 'SHORT_ONLY' ? [] : longRules,
    shortRules: rules.directionMode === 'LONG_ONLY' ? [] : shortRules,
  };
}

async function ensureAgent(db: D1Database, userId: string) {
  let agent = await db.prepare(`SELECT * FROM user_ai_agents WHERE user_id = ?`).bind(userId).first<{
    id: string;
    user_id: string;
    name: string;
    training_notes: string;
    system_rules_json: string;
    is_active_for_trading: number;
    last_trained_at: string | null;
    updated_at: string;
  }>();

  if (!agent) {
    const id = randomId('myai');
    await db.prepare(
      `INSERT INTO user_ai_agents (id, user_id, name, training_notes, system_rules_json, is_active_for_trading)
       VALUES (?, ?, 'هوش مصنوعی شخصی من', '', ?, 0)`
    ).bind(id, userId, JSON.stringify(DEFAULT_TRAINED_RULES)).run();

    const welcomeId = randomId('msg');
    await db.prepare(
      `INSERT INTO user_ai_messages (id, user_id, role, content)
       VALUES (?, ?, 'assistant', ?)`
    ).bind(
      welcomeId,
      userId,
      'سلام! من «هوش مصنوعی خام» شما هستم و از صفر آماده یادگیری از خودتان هستم.\nاستراتژی، تایم‌فریم، ارزها، اندیکاتورها (مثل RSI، EMA، MACD یا سوپرترند)، حد ضرر و حد سود دلخواهتان را برایم بنویسید تا فوراً یاد بگیرم، روی چارت تست کنم و برایتان ترید کنم!'
    ).run();

    agent = await db.prepare(`SELECT * FROM user_ai_agents WHERE user_id = ?`).bind(userId).first();
  }
  return agent!;
}

export const myAiRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();
myAiRoutes.use('*', requireAuth);

myAiRoutes.get('/', async (c) => {
  const user = c.get('user');
  const [agent, messagesRes, entitlement] = await Promise.all([
    ensureAgent(c.env.DB, user.id),
    c.env.DB.prepare(
      `SELECT id, role, content, extracted_rules_json, created_at FROM user_ai_messages WHERE user_id = ? ORDER BY created_at ASC LIMIT 80`
    ).bind(user.id).all().catch(() => ({ results: [] })),
    resolveUserEntitlement(c.env.DB, user),
  ]);

  const rules = parseRulesJson(agent.system_rules_json);
  const needsClarification = Boolean(rules.needsClarification);
  const isTrained = Boolean(
    !needsClarification && (agent.last_trained_at || String(agent.training_notes || '').trim().length > 0)
  );
  return c.json({
    agent: {
      ...agent,
      isTrained,
      needsClarification,
      clarificationQuestion: rules.clarificationQuestion || null,
      ambiguityCode: rules.ambiguityCode || null,
      structuredSummary: buildMyAiStructuredSummary(rules),
      rules,
    },
    messages: messagesRes.results,
    hasActivePlan: entitlement.hasPaidPlan || !entitlement.subscriptionRequired,
  });
});

myAiRoutes.post('/chat', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ message?: string; agentName?: string; imageDataUrl?: string | null }>()
    .catch(() => ({} as { message?: string; agentName?: string; imageDataUrl?: string | null }));
  const imageDataUrl =
    body.imageDataUrl && String(body.imageDataUrl).startsWith('data:image/') && String(body.imageDataUrl).length < 5_000_000
      ? String(body.imageDataUrl)
      : null;
  const msgText = String(body.message || '').trim() || (imageDataUrl ? 'لطفاً سبک و ستاپ این تصویر چارت را به قوانین من اضافه کن.' : '');
  if (!msgText && !imageDataUrl) return c.json({ error: 'پیام یا تصویر آموزشی نمی‌تواند خالی باشد.' }, 400);

  const agent = await ensureAgent(c.env.DB, user.id);
  const currentRules = parseRulesJson(agent.system_rules_json);
  const extracted = extractRulesFromConversation(msgText, currentRules);
  const {
    next,
    learnedHighlights,
    riskWarnings,
    needsClarification,
    clarificationQuestion,
    ambiguityCode,
    directionExplicitlySet,
    riskModeExplicitlySet,
  } = extracted;

  const ensemble = imageDataUrl || !needsClarification
    ? await resolveAIEnsemble(c.env, user.id).catch(() => ({ engines: [] }))
    : { engines: [] };
  let replyText = '';

  if (ensemble.engines.length > 0 && !needsClarification) {
    const orderedEngines = imageDataUrl
      ? [
          ...ensemble.engines.filter((e) => detectVisionSupport(e.provider, e.model, e.label, e.baseUrl)),
          ...ensemble.engines.filter((e) => !detectVisionSupport(e.provider, e.model, e.label, e.baseUrl)),
        ]
      : ensemble.engines;

    const extractorSys = [
      'You are the user’s blank, personal trainable AI trading assistant inside Dollarino ("هوش مصنوعی من").',
      'Analyze the user’s instructions (and optional chart/setup screenshot) and return a warm concise reply + updated JSON rules at the very end wrapped in <RULES_JSON>{...}</RULES_JSON>.',
      'CRITICAL RULE: Never change or override `directionMode` or `riskMode` if the baseline already sets a specific constraint or explicit mode.',
      'Allowed JSON keys: style ("SCALP"|"SWING"|"TREND"|"HYBRID"), timeframe ("1m"|"5m"|"15m"|"30m"|"1h"|"4h"|"1d"), directionMode ("BOTH"|"LONG_ONLY"|"SHORT_ONLY"), riskMode ("PERCENT"|"ATR"), slAtrMult (0.5-6), symbols (string[] like ["BTCUSDT","ETHUSDT"]), indicators (subset of ["EMA_CROSS","RSI","MACD","BOLLINGER","SUPERTREND","VOLUME"]), rsiOversold (10-45), rsiOverbought (55-90), emaFast (3-50), emaSlow (10-200), stopLossPct (0.3-15), takeProfitPct (0.5-40), maxLeverage (1-25).',
      `Current rules baseline: ${JSON.stringify(next)}`,
    ].join('\n');

    for (const eng of orderedEngines) {
      try {
        const useVision = Boolean(imageDataUrl && detectVisionSupport(eng.provider, eng.model, eng.label, eng.baseUrl));
        const rawReply = useVision
          ? await callMultimodalChatAI(eng, extractorSys, [], msgText, imageDataUrl)
          : await callBYOAI(eng, extractorSys, msgText, { fastJson: false });

        const cleanRaw = stripReasoningArtifacts(rawReply);
        const jsonMatch = cleanRaw.match(/<RULES_JSON>([\s\S]*?)<\/RULES_JSON>/i);
        if (jsonMatch?.[1]) {
          try {
            const parsed = JSON.parse(jsonMatch[1].trim()) as Partial<TrainedAIRules>;
            if (parsed.timeframe) next.timeframe = parsed.timeframe;
            if (parsed.style) next.style = parsed.style;
            if (
              !directionExplicitlySet &&
              (parsed.directionMode === 'BOTH' || parsed.directionMode === 'LONG_ONLY' || parsed.directionMode === 'SHORT_ONLY')
            ) {
              next.directionMode = parsed.directionMode;
            }
            if (!riskModeExplicitlySet && (parsed.riskMode === 'PERCENT' || parsed.riskMode === 'ATR')) {
              next.riskMode = parsed.riskMode;
            }
            if (typeof parsed.slAtrMult === 'number' && parsed.slAtrMult >= 0.5 && parsed.slAtrMult <= 6) {
              next.slAtrMult = Number(parsed.slAtrMult);
            }
            if (Array.isArray(parsed.symbols) && parsed.symbols.length) {
              next.symbols = parsed.symbols.map((s) => String(s).toUpperCase()).slice(0, 12);
            }
            if (Array.isArray(parsed.indicators) && parsed.indicators.length) {
              const validInd = parsed.indicators.filter((x) =>
                ['EMA_CROSS', 'RSI', 'MACD', 'BOLLINGER', 'SUPERTREND', 'VOLUME'].includes(String(x))
              );
              if (validInd.length) next.indicators = Array.from(new Set(validInd));
            }
            if (!riskModeExplicitlySet && typeof parsed.stopLossPct === 'number' && parsed.stopLossPct >= 0.3 && parsed.stopLossPct <= 15) {
              next.stopLossPct = Number(parsed.stopLossPct);
            }
            if (typeof parsed.takeProfitPct === 'number' && parsed.takeProfitPct >= 0.5 && parsed.takeProfitPct <= 40) {
              next.takeProfitPct = Number(parsed.takeProfitPct);
            }
            if (typeof parsed.maxLeverage === 'number' && parsed.maxLeverage >= 1 && parsed.maxLeverage <= 25) {
              next.maxLeverage = Math.round(parsed.maxLeverage);
            }
            if (typeof parsed.emaFast === 'number' && parsed.emaFast >= 3 && parsed.emaFast <= 100) {
              next.emaFast = Math.round(parsed.emaFast);
            }
            if (typeof parsed.emaSlow === 'number' && parsed.emaSlow >= 10 && parsed.emaSlow <= 250) {
              next.emaSlow = Math.round(parsed.emaSlow);
            }
            if (typeof parsed.rsiOversold === 'number' && parsed.rsiOversold >= 10 && parsed.rsiOversold <= 48) {
              next.rsiOversold = Math.round(parsed.rsiOversold);
            }
            if (typeof parsed.rsiOverbought === 'number' && parsed.rsiOverbought >= 52 && parsed.rsiOverbought <= 90) {
              next.rsiOverbought = Math.round(parsed.rsiOverbought);
            }
          } catch {
            /* keep regex extraction */
          }
        }
        replyText = cleanRaw.replace(/<RULES_JSON>[\s\S]*?<\/RULES_JSON>/gi, '').trim();
        if (replyText) break;
      } catch {
        // fail over to next engine (e.g. DeepSeek -> Arena AI)
      }
    }
  }

  const nextNotes = needsClarification
    ? agent.training_notes || ''
    : `${agent.training_notes ? `${agent.training_notes}\n` : ''}• ${msgText}`.slice(-4000);
  const nextName = body.agentName?.trim() ? body.agentName.trim().slice(0, 60) : agent.name;

  if (needsClarification) {
    await c.env.DB.prepare(
      `UPDATE user_ai_agents
       SET name = ?, system_rules_json = ?, is_active_for_trading = 0, updated_at = datetime('now')
       WHERE user_id = ?`
    ).bind(nextName, JSON.stringify(next), user.id).run();
    await toggleTradingEngine(c.env.DB, user.id, 'MY_AI', false, {
      auditSource: 'my_ai_needs_clarification',
    }).catch(() => {});
  } else {
    await c.env.DB.prepare(
      `UPDATE user_ai_agents
       SET name = ?, training_notes = ?, system_rules_json = ?, last_trained_at = datetime('now'), updated_at = datetime('now')
       WHERE user_id = ?`
    ).bind(nextName, nextNotes, JSON.stringify(next), user.id).run();
  }

  await c.env.DB.prepare(
    `INSERT INTO user_ai_messages (id, user_id, role, content) VALUES (?, ?, 'user', ?)`
  ).bind(randomId('msg'), user.id, imageDataUrl ? `📷 [تصویر ستاپ] ${msgText}` : msgText).run();

  const structuredSummary = buildMyAiStructuredSummary(next);

  if (needsClarification) {
    replyText = `⚠️ پیش از ثبت یا فعال‌سازی استراتژی، نیاز به شفاف‌سازی دارم:\n\n${clarificationQuestion}\n\n📌 تنظیمات فعلی بدون تغییر باقی ماند:\n• جهت فعلی: ${structuredSummary.directionLabelFa}\n• تایم‌فریم: ${structuredSummary.timeframe} · ارزها: ${structuredSummary.symbols.join('، ')}`;
  } else if (!replyText.trim()) {
    const tpLine = structuredSummary.tpTargets
      .map((t) => `${t.target} (${t.closePct}% خروج): ${t.pct !== null ? `${t.pct}%` : `${t.rMult}R`}`)
      .join(' / ');
    const summaryParts = [
      `جهت: ${structuredSummary.directionLabelFa}`,
      `حالت ریسک: ${structuredSummary.riskModeLabelFa}`,
      `حد ضرر: ${structuredSummary.stopLossSummaryFa}`,
      `اهداف: ${tpLine}`,
      `تایم‌فریم: ${structuredSummary.timeframe} · اهرم ${structuredSummary.maxLeverage}x`,
      `ارزها: ${structuredSummary.symbols.join('، ')}`,
    ];
    const warnBlock = riskWarnings.length > 0 ? `\n\n⚠️ هشدارهای محدودیت ریسک:\n• ${riskWarnings.join('\n• ')}` : '';
    replyText = learnedHighlights.length > 0
      ? `✅ عالی! این موارد را یاد گرفتم و در مغز معاملاتی‌ام ثبت کردم:\n• ${learnedHighlights.join('\n• ')}${warnBlock}\n\n📌 خلاصه ساختاریافته برای تایید شما:\n${summaryParts.join(' | ')}\n\nاگر این قوانین تایید است، می‌توانید روی بازار تست بگیرید یا دکمه «فعال‌سازی ترید با هوش مصنوعی من» را بزنید.`
      : `🧠 پیام شما دریافت شد! برای اینکه استراتژی دقیق بر اساس کندل و ریسک شما ساخته شود، لطفاً این موارد را مشخص کنید: تایم‌فریم (مثلاً 15m یا 1h)، جهت معامله (فقط خرید / فقط فروش / دوطرفه)، حد ضرر (مثلاً 2%)، حد سود و اهرم مجاز (1x تا 25x).${warnBlock}\n\n📌 وضعیت فعلی استراتژی: ${summaryParts.join(' | ')}`;
  } else if (riskWarnings.length > 0) {
    replyText = `${replyText}\n\n⚠️ هشدارهای محدودیت ریسک:\n• ${riskWarnings.join('\n• ')}`;
  }

  const assistantMsgId = randomId('msg');
  await c.env.DB.prepare(
    `INSERT INTO user_ai_messages (id, user_id, role, content, extracted_rules_json) VALUES (?, ?, 'assistant', ?, ?)`
  ).bind(assistantMsgId, user.id, replyText, JSON.stringify(next)).run();

  const isTrainedAfter = Boolean(!needsClarification && (nextNotes.trim().length > 0 || agent.last_trained_at));

  return c.json({
    ok: true,
    isTrained: isTrainedAfter,
    needsClarification,
    clarificationQuestion,
    ambiguityCode,
    structuredSummary,
    reply: replyText,
    rules: next,
    learnedHighlights,
    riskWarnings,
  });
});

function ensureUsdtSymbol(raw: string): string {
  const clean = normalizeCanonicalSymbol(raw || 'BTCUSDT');
  if (!clean) return 'BTCUSDT';
  return clean.endsWith('USDT') || clean.endsWith('USDC') || clean.endsWith('USD') ? clean : `${clean}USDT`;
}

myAiRoutes.post('/risk-config', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      riskMode?: MyAiRiskMode;
      stopLossPct?: number;
      takeProfitPct?: number;
      slAtrMult?: number;
      tpClosePcts?: [number, number, number];
    }>()
    .catch(() => ({} as Record<string, unknown>));

  const agent = await ensureAgent(c.env.DB, user.id);
  const rules = parseRulesJson(agent.system_rules_json);

  if (body.riskMode === 'PERCENT' || body.riskMode === 'ATR') {
    rules.riskMode = body.riskMode;
  }
  if (typeof body.stopLossPct === 'number' && Number.isFinite(body.stopLossPct)) {
    if (body.stopLossPct < 0.3 || body.stopLossPct > 15) {
      return c.json({ ok: false, error: 'حد ضرر درصدی باید بین 0.3% تا 15% باشد.' }, 400);
    }
    rules.stopLossPct = Number(body.stopLossPct);
  }
  if (typeof body.takeProfitPct === 'number' && Number.isFinite(body.takeProfitPct)) {
    if (body.takeProfitPct < 0.4 || body.takeProfitPct > 40) {
      return c.json({ ok: false, error: 'حد سود درصدی باید بین 0.4% تا 40% باشد.' }, 400);
    }
    rules.takeProfitPct = Number(body.takeProfitPct);
  }
  if (typeof body.slAtrMult === 'number' && Number.isFinite(body.slAtrMult)) {
    if (body.slAtrMult < 0.5 || body.slAtrMult > 6) {
      return c.json({ ok: false, error: 'ضریب ATR حد ضرر باید بین 0.5 تا 6 باشد.' }, 400);
    }
    rules.slAtrMult = Number(body.slAtrMult);
  }
  if (Array.isArray(body.tpClosePcts)) {
    if (body.tpClosePcts.length !== 3) {
      return c.json({ ok: false, error: 'سهم خروج تارگت‌ها باید دقیقاً ۳ عدد باشد.' }, 400);
    }
    const [a, b, cVal] = body.tpClosePcts.map(Number);
    if (
      !Number.isFinite(a) ||
      !Number.isFinite(b) ||
      !Number.isFinite(cVal) ||
      a! < 10 ||
      b! < 0 ||
      cVal! < 0 ||
      Math.abs(a! + b! + cVal! - 100) > 0.1
    ) {
      return c.json({ ok: false, error: 'مجموع سهم خروج پله‌های حد سود باید دقیقاً ۱۰۰٪ باشد.' }, 400);
    }
    rules.tp1ClosePct = Math.round(a!);
    rules.tp2ClosePct = Math.round(b!);
    rules.tp3ClosePct = 100 - rules.tp1ClosePct - rules.tp2ClosePct;
  }

  await c.env.DB.prepare(
    `UPDATE user_ai_agents SET system_rules_json = ?, updated_at = datetime('now') WHERE user_id = ?`
  )
    .bind(JSON.stringify(rules), user.id)
    .run();

  return c.json({
    ok: true,
    rules,
    structuredSummary: buildMyAiStructuredSummary(rules),
  });
});

myAiRoutes.post('/test', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ symbol?: string; initialBalance?: number }>().catch(
    () => ({} as { symbol?: string; initialBalance?: number })
  );
  const agent = await ensureAgent(c.env.DB, user.id);
  const rules = parseRulesJson(agent.system_rules_json);
  const symbol = ensureUsdtSymbol(body.symbol || rules.symbols[0] || 'BTCUSDT');
  const tf = rules.timeframe || '15m';

  const [{ adapter }, cfgRow] = await Promise.all([
    resolveUserExchangeAdapter(c.env, user.id, 'paper'),
    c.env.DB.prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`).bind(user.id).first<{ paper_balance?: string }>().catch(() => null),
  ]);
  const userPaperCap = Number(cfgRow?.paper_balance || 0);
  const initialBalance =
    typeof body.initialBalance === 'number' && Number.isFinite(body.initialBalance) && body.initialBalance >= 100
      ? Math.min(1_000_000, body.initialBalance)
      : userPaperCap >= 100
        ? userPaperCap
        : 10000;

  const candles = await adapter.getKlines(symbol, tf, 320);
  const visualDef = compileTrainedRulesToVisualDef(rules, agent.name);
  const evalRes = evaluateCustomStrategy('visual', JSON.stringify(visualDef), candles, tf);
  const lastSig = evalRes.signals[evalRes.signals.length - 1];
  const estimatedAtrPct =
    lastSig && lastSig.price > 0 && lastSig.atr > 0
      ? Number(((lastSig.atr / lastSig.price) * 100).toFixed(3))
      : null;

  const [tp1ClosePct, tp2ClosePct, tp3ClosePct] = normalizeTpCloseSplits(
    rules.tp1ClosePct,
    rules.tp2ClosePct,
    rules.tp3ClosePct
  );

  const bt = candles.length >= 40
    ? runBacktest(candles, [], {
        symbol,
        strategyKey: 'my_custom_ai',
        timeframe: tf,
        initialBalance,
        marginPct: 10,
        leverage: rules.maxLeverage,
        tp1ClosePct,
        tp2ClosePct,
        tp3ClosePct,
        autoBreakevenOnTp1: true,
        moveSlToTp1OnTp2: true,
        customSignals: evalRes.signals,
      })
    : null;

  return c.json({
    ok: true,
    symbol,
    timeframe: tf,
    initialBalance,
    riskMode: rules.riskMode,
    estimatedAtrPct,
    structuredSummary: buildMyAiStructuredSummary(rules, estimatedAtrPct),
    latestSignal: evalRes.latestSignal,
    markersCount: evalRes.markers.length,
    backtest: bt ? { metrics: bt.metrics, equityCurve: bt.equityCurve } : null,
  });
});

myAiRoutes.post('/activate', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ active?: boolean; startBot?: boolean }>().catch(
    () => ({} as { active?: boolean; startBot?: boolean })
  );
  const active = body.active !== false;

  const agent = await ensureAgent(c.env.DB, user.id);
  const rules = parseRulesJson(agent.system_rules_json);
  const isTrained = Boolean(agent.last_trained_at || String(agent.training_notes || '').trim().length > 0);

  if (active) {
    if (rules.needsClarification) {
      return c.json(
        {
          ok: false,
          code: 'MY_AI_NEEDS_CLARIFICATION',
          error:
            rules.clarificationQuestion ||
            'دستور جهت یا قوانین هوش مصنوعی شخصی هنوز مبهم است و نیاز به شفاف‌سازی دارد.',
        },
        400
      );
    }
    if (!isTrained) {
      return c.json(
        {
          ok: false,
          code: 'MY_AI_UNTRAINED',
          error: 'هوش مصنوعی شخصی شما هنوز آموزش ندیده است. ابتدا حداقل یک قانون یا استراتژی به آن آموزش دهید.',
        },
        400
      );
    }

    if (body.startBot) {
      const onboardingGate = await checkPreTradeOnboardingGate(c.env.DB, user.id);
      if (!onboardingGate.ok) {
        return c.json({ ok: false, error: onboardingGate.error, code: onboardingGate.code }, 403);
      }
    }

    // V11.0 Multi-Engine: enable MY_AI concurrently without disabling Copy-Trade, Central AI, Strategy, or Sniper
    await toggleTradingEngine(c.env.DB, user.id, 'MY_AI', true, {
      auditSource: 'my_ai_activate',
    });

    const [tp1ClosePct, tp2ClosePct, tp3ClosePct] = normalizeTpCloseSplits(
      rules.tp1ClosePct,
      rules.tp2ClosePct,
      rules.tp3ClosePct
    );
    const cfg = await c.env.DB.prepare(`SELECT trading_mode FROM bot_configs WHERE user_id = ?`)
      .bind(user.id).first<{ trading_mode: string }>();
    const nextState = body.startBot ? (cfg?.trading_mode === 'LIVE' ? 'RUNNING_LIVE' : 'RUNNING_PAPER') : undefined;
    await c.env.DB.prepare(
      `UPDATE bot_configs
       SET entry_timeframe = ?,
           max_leverage = ?,
           direction_mode = ?,
           tp1_close_pct = ?,
           tp2_close_pct = ?,
           tp3_close_pct = ?,
           watchlist_json = ?,
           symbol = ?,
           ${nextState ? 'bot_state = ?,' : ''}
           updated_at = datetime('now')
       WHERE user_id = ?`
    ).bind(
      ...(nextState
        ? [
            rules.timeframe,
            rules.maxLeverage,
            rules.directionMode,
            tp1ClosePct,
            tp2ClosePct,
            tp3ClosePct,
            JSON.stringify(rules.symbols),
            rules.symbols[0] || 'BTCUSDT',
            nextState,
            user.id,
          ]
        : [
            rules.timeframe,
            rules.maxLeverage,
            rules.directionMode,
            tp1ClosePct,
            tp2ClosePct,
            tp3ClosePct,
            JSON.stringify(rules.symbols),
            rules.symbols[0] || 'BTCUSDT',
            user.id,
          ])
    ).run();

    if (body.startBot && c.env.TRADING_BOT_DO) {
      const id = c.env.TRADING_BOT_DO.idFromName('global-coordinator');
      const stub = c.env.TRADING_BOT_DO.get(id);
      await stub.fetch(`https://do.internal/tick?userId=${encodeURIComponent(user.id)}`).catch(() => {});
    }
    await logAudit(c.env.DB, user.id, 'AI_AGENT', 'INFO', `Personal trained AI "${agent.name}" activated (${rules.timeframe}, ${rules.symbols.join(', ')})`);
  } else {
    await toggleTradingEngine(c.env.DB, user.id, 'MY_AI', false, {
      auditSource: 'my_ai_deactivate',
    });
  }

  return c.json({ ok: true, isActiveForTrading: active });
});

myAiRoutes.post('/reset', async (c) => {
  const user = c.get('user');
  await ensureAgent(c.env.DB, user.id);
  await c.env.DB.prepare(
    `UPDATE user_ai_agents
     SET training_notes = '', system_rules_json = ?, is_active_for_trading = 0, last_trained_at = NULL, updated_at = datetime('now')
     WHERE user_id = ?`
  ).bind(JSON.stringify(DEFAULT_TRAINED_RULES), user.id).run();
  await toggleTradingEngine(c.env.DB, user.id, 'MY_AI', false, {
    auditSource: 'my_ai_reset',
  }).catch(() => {});
  await c.env.DB.prepare(`DELETE FROM user_ai_messages WHERE user_id = ?`).bind(user.id).run();
  await c.env.DB.prepare(
    `INSERT INTO user_ai_messages (id, user_id, role, content) VALUES (?, ?, 'assistant', ?)`
  ).bind(
    randomId('msg'),
    user.id,
    '🔄 حافظه هوش مصنوعی خام ریست شد! حالا می‌توانید استراتژی جدید خودتان را از صفر به من آموزش دهید.'
  ).run();

  return c.json({ ok: true, isTrained: false, rules: DEFAULT_TRAINED_RULES });
});

function buildPineFromRules(title: string, r: TrainedAIRules): string {
  const fast = Math.max(3, Math.min(50, Number(r.emaFast || 9)));
  const slow = Math.max(fast + 2, Math.min(200, Number(r.emaSlow || 21)));
  const rsiLow = Math.max(15, Math.min(45, Number(r.rsiOversold || 35)));
  const rsiHigh = Math.max(55, Math.min(85, Number(r.rsiOverbought || 65)));
  const useMacd = r.indicators.includes('MACD');
  return [
    `//@version=5`,
    `strategy("${title.replace(/"/g, '')}", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=10)`,
    `emaFast = ta.ema(close, ${fast})`,
    `emaSlow = ta.ema(close, ${slow})`,
    `rsiVal = ta.rsi(close, 14)`,
    ...(useMacd ? [`[macdLine, signalLine, _] = ta.macd(close, 12, 26, 9)`] : []),
    `longCond = ta.crossover(emaFast, emaSlow) or (close > emaSlow and rsiVal < ${rsiLow})${useMacd ? ' and macdLine > signalLine' : ''}`,
    `shortCond = ta.crossunder(emaFast, emaSlow) or (close < emaSlow and rsiVal > ${rsiHigh})${useMacd ? ' and macdLine < signalLine' : ''}`,
    `plot(emaFast, color=color.green, title="EMA Fast")`,
    `plot(emaSlow, color=color.orange, title="EMA Slow")`,
    `if (longCond)`,
    `    strategy.entry("Long", strategy.long)`,
    `if (shortCond)`,
    `    strategy.entry("Short", strategy.short)`,
  ].join('\n');
}

function buildPythonFromRules(title: string, r: TrainedAIRules): string {
  const fast = Math.max(3, Math.min(50, Number(r.emaFast || 9)));
  const slow = Math.max(fast + 2, Math.min(200, Number(r.emaSlow || 21)));
  const rsiLow = Math.max(15, Math.min(45, Number(r.rsiOversold || 35)));
  const rsiHigh = Math.max(55, Math.min(85, Number(r.rsiOverbought || 65)));
  return [
    `# Dollarino Quant Strategy: ${title}`,
    `def generate_signal(df):`,
    `    df['ema_fast'] = df['close'].ewm(span=${fast}).mean()`,
    `    df['ema_slow'] = df['close'].ewm(span=${slow}).mean()`,
    `    rsi_val = df['rsi_14'].iloc[-1] if 'rsi_14' in df else 50`,
    `    if df['ema_fast'].iloc[-1] > df['ema_slow'].iloc[-1] and rsi_val <= ${rsiHigh}:`,
    `        return 'LONG'`,
    `    if df['ema_fast'].iloc[-1] < df['ema_slow'].iloc[-1] and rsi_val >= ${rsiLow}:`,
    `        return 'SHORT'`,
    `    return 'HOLD'`,
  ].join('\n');
}

myAiRoutes.post('/convert-strategy', async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as {
    rawInput?: string;
    prompt?: string;
    targetMode?: 'visual' | 'pine' | 'python';
    targetLanguage?: 'visual' | 'pine' | 'python';
  };
  const rawInput = String(body.rawInput || body.prompt || '').trim();
  if (!rawInput) return c.json({ error: 'لطفاً ایده یا کد استراتژی خودتان را وارد کنید.' }, 400);
  const lang = body.targetLanguage || body.targetMode || 'pine';

  const { next } = extractRulesFromConversation(rawInput, { ...DEFAULT_TRAINED_RULES });
  let visualDef = compileTrainedRulesToVisualDef(next, 'AI Converted Strategy');
  let title = visualDef.name;
  let code =
    lang === 'python'
      ? buildPythonFromRules(title, next)
      : lang === 'visual'
        ? JSON.stringify(visualDef, null, 2)
        : buildPineFromRules(title, next);

  const ensemble = await resolveAIEnsemble(c.env, user.id).catch(() => ({ engines: [] }));
  if (ensemble.engines.length > 0) {
    try {
      const sys = [
        `Convert the user strategy idea or snippet into a valid Dollarino VisualStrategyDefinition JSON and clean ${lang} code.`,
        'Allowed rule kind values: EMA_CROSS_ABOVE, EMA_CROSS_BELOW, PRICE_ABOVE_EMA, PRICE_BELOW_EMA, RSI_BELOW, RSI_ABOVE, MACD_CROSS_UP, MACD_CROSS_DOWN, BB_LOWER_TOUCH, BB_UPPER_TOUCH, SUPERTREND_BULL, SUPERTREND_BEAR, VOLUME_SPIKE.',
        'Return STRICT JSON ONLY: {"name":"string","logic":"ALL"|"ANY","slAtrMult":1.8,"tp1R":1.4,"tp2R":2.5,"tp3R":3.8,"longRules":[{"id":"l1","kind":"...","param1":9,"param2":21}],"shortRules":[{"id":"s1","kind":"...","param1":9,"param2":21}],"code":"..."}',
      ].join('\n');
      const out = await callBYOAI(ensemble.engines[0]!, sys, rawInput.slice(0, 3500), { fastJson: true });
      const cleaned = out.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned) as Partial<VisualStrategyDefinition> & { code?: string };
      if (Array.isArray(parsed.longRules) || Array.isArray(parsed.shortRules)) {
        title = String(parsed.name || title).slice(0, 60);
        visualDef = {
          ...visualDef,
          name: title,
          logic: parsed.logic === 'ANY' ? 'ANY' : 'ALL',
          slAtrMult: visualDef.riskMode === 'PERCENT' ? visualDef.slAtrMult : Number(parsed.slAtrMult || visualDef.slAtrMult || 1.8),
          tp1R: Number(parsed.tp1R || visualDef.tp1R || 1.4),
          tp2R: Number(parsed.tp2R || visualDef.tp2R || 2.5),
          tp3R: Number(parsed.tp3R || visualDef.tp3R || 3.8),
          longRules: Array.isArray(parsed.longRules) ? parsed.longRules.slice(0, 6) : visualDef.longRules,
          shortRules: Array.isArray(parsed.shortRules) ? parsed.shortRules.slice(0, 6) : visualDef.shortRules,
        };
      }
      if (typeof parsed.code === 'string' && parsed.code.trim().length > 20 && lang !== 'visual') {
        code = parsed.code.trim();
      } else if (lang === 'visual') {
        code = JSON.stringify(visualDef, null, 2);
      }
    } catch {
      /* fallback to deterministic extracted visualDef + code */
    }
  }

  return c.json({
    ok: true,
    title,
    language: lang,
    code,
    visualDef,
    summary: `استراتژی «${title}» (${lang.toUpperCase()}) با EMA ${next.emaFast}/${next.emaSlow} و RSI ${next.rsiOversold}/${next.rsiOverbought} تولید شد.`,
  });
});

