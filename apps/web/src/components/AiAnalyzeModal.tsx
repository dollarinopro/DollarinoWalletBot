import type { AiEntityAnalysis, AiExecutableAction, DexMemeToken } from '@dollarino/core';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Loader2,
  Play,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { AiCouncilVerdictCard, ExecutionSourceBadge } from './AiCouncilVerdictCard';

export type AiAnalyzeRequest =
  | { entityType: 'trader'; traderId: string; titleHint?: string }
  | { entityType: 'position'; positionId: string; titleHint?: string }
  | { entityType: 'token'; token: Partial<DexMemeToken>; titleHint?: string };

interface AiAnalyzeModalProps {
  open: boolean;
  request: AiAnalyzeRequest | null;
  lang: 'fa' | 'en';
  onClose: () => void;
  onActionExecuted: (message: string) => void;
}

export function AiAnalyzeModal({
  open,
  request,
  lang,
  onClose,
  onActionExecuted,
}: AiAnalyzeModalProps) {
  const isFa = lang === 'fa';
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AiEntityAnalysis | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [doneActionIds, setDoneActionIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open || !request) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAnalysis(null);
    setDoneActionIds(new Set());

    api
      .analyzeWithAi(request)
      .then((res) => {
        if (!cancelled) setAnalysis(res.analysis);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'خطا در تحلیل AI');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, request]);

  if (!open || !request) return null;

  async function runAction(action: AiExecutableAction) {
    setBusyActionId(action.id);
    setError(null);
    try {
      const res = await api.executeAiAction({ kind: action.kind, payload: action.payload });
      setDoneActionIds((prev) => new Set(prev).add(action.id));
      onActionExecuted(isFa ? res.messageFa : res.messageEn);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در اجرای دستور');
    } finally {
      setBusyActionId(null);
    }
  }

  const verdictStyle = (() => {
    switch (analysis?.verdict) {
      case 'strong_buy':
        return {
          cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35',
          fa: 'تأیید ویژه AI',
          en: 'AI Strong Pick',
        };
      case 'buy':
        return {
          cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/35',
          fa: 'قابل ورود کنترل‌شده',
          en: 'Qualified Entry',
        };
      case 'take_profit':
        return {
          cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35',
          fa: 'پیشنهاد سیو سود',
          en: 'Take Profit Zone',
        };
      case 'hold':
        return {
          cls: 'bg-blue-500/15 text-blue-600 dark:text-blue-300 border-blue-500/35',
          fa: 'حفظ با تریلینگ',
          en: 'Hold & Trail',
        };
      case 'tighten_risk':
      case 'caution':
        return {
          cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
          fa: 'احتیاط / قفل ریسک',
          en: 'Tighten Risk',
        };
      case 'avoid':
      default:
        return {
          cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35',
          fa: 'هشدار خطر / اجتناب',
          en: 'High Risk / Avoid',
        };
    }
  })();

  const pros = analysis ? (isFa ? analysis.prosFa : analysis.prosEn) : [];
  const warnings = analysis ? (isFa ? analysis.warningsFa : analysis.warningsEn) : [];

  return (
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-md p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="panel-elevated w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-[28px] border border-[var(--line-strong)] shadow-2xl p-4 sm:p-5 space-y-4 animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500/20 via-cyan-500/20 to-indigo-500/20 border border-emerald-500/35 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-emerald-500 dark:text-emerald-300" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-300 flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5" />
                {isFa ? 'تحلیل لحظه‌ای همکار هوش مصنوعی دلارینو' : 'Dollarino AI Instant Co-Pilot Audit'}
              </div>
              <h3 className="text-base sm:text-lg font-black text-main truncate">
                {analysis?.title || request.titleHint || (isFa ? 'در حال تحلیل هوشمند...' : 'Analyzing...')}
              </h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl surface-soft border hairline flex items-center justify-center text-dim hover:text-main cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="py-12 text-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-500 mx-auto" />
            <div className="text-sm font-bold text-main">
              {isFa
                ? 'در حال اسکن زنده قرارداد، نقدینگی، کپی‌پذیری و کالیبراسیون با موجودی خزانه شما...'
                : 'Scanning contract safety, copyability & calibrating to your Vault balance...'}
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="rounded-2xl bg-rose-500/12 border border-rose-500/30 p-3 text-xs font-bold text-rose-600 dark:text-rose-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Analysis Content */}
        {analysis && !loading && (
          <>
            {/* Score & Verdict Banner */}
            <div className="rounded-2xl border hairline surface-soft p-4 flex items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`inline-flex items-center gap-1 text-[11px] font-black px-2.5 py-1 rounded-full border ${verdictStyle.cls}`}>
                    <TrendingUp className="w-3 h-3" />
                    {isFa ? verdictStyle.fa : verdictStyle.en}
                  </span>
                  <ExecutionSourceBadge
                    source={analysis.executionSource}
                    agentsCount={analysis.councilDecision?.agentsSucceeded}
                    compact
                  />
                </div>
                <p className="text-sm font-black text-main leading-snug">
                  {isFa ? analysis.headlineFa : analysis.headlineEn}
                </p>
                <p className="text-xs text-sub leading-relaxed">
                  {isFa ? analysis.summaryFa : analysis.summaryEn}
                </p>
              </div>
              <div className="shrink-0 w-16 h-16 rounded-2xl border-2 border-emerald-500/40 panel flex flex-col items-center justify-center">
                <span
                  className={`text-xl font-black num ${
                    analysis.score >= 72
                      ? 'text-emerald-500'
                      : analysis.score >= 50
                        ? 'text-amber-500'
                        : 'text-rose-500'
                  }`}
                >
                  {analysis.score}
                </span>
                <span className="text-[9px] font-bold text-dim">/100</span>
              </div>
            </div>

            {analysis.councilDecision && (
              <AiCouncilVerdictCard decision={analysis.councilDecision} compact />
            )}

            {/* Recommended AI Config Snapshot */}
            {analysis.recommendedStrategy && (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-3.5 space-y-2">
                <div className="text-xs font-black text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  {isFa ? 'تنظیمات پیشنهادی AI (کالیبره با موجودی خزانه شما)' : 'AI-Calibrated Strategy for Your Vault'}
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                  <div className="rounded-xl panel border hairline p-2">
                    <div className="text-[10px] text-dim">{isFa ? 'بودجه' : 'Budget'}</div>
                    <div className="text-xs font-black num text-main">
                      ${analysis.recommendedStrategy.allocatedBudgetUsd}
                    </div>
                  </div>
                  <div className="rounded-xl panel border hairline p-2">
                    <div className="text-[10px] text-dim">{isFa ? 'هر معامله' : 'Per Trade'}</div>
                    <div className="text-xs font-black num text-main">
                      ${analysis.recommendedStrategy.perTradeValue}
                    </div>
                  </div>
                  <div className="rounded-xl panel border hairline p-2">
                    <div className="text-[10px] text-dim">SL</div>
                    <div className="text-xs font-black num text-rose-500">
                      -{analysis.recommendedStrategy.slValue}%
                    </div>
                  </div>
                  <div className="rounded-xl panel border hairline p-2">
                    <div className="text-[10px] text-dim">TP1</div>
                    <div className="text-xs font-black num text-emerald-500">
                      +{analysis.recommendedStrategy.tp1Target}%
                    </div>
                  </div>
                  <div className="rounded-xl panel border hairline p-2">
                    <div className="text-[10px] text-dim">TP2</div>
                    <div className="text-xs font-black num text-emerald-500">
                      +{analysis.recommendedStrategy.tp2Target}%
                    </div>
                  </div>
                  <div className="rounded-xl panel border hairline p-2">
                    <div className="text-[10px] text-dim">TP3</div>
                    <div className="text-xs font-black num text-emerald-500">
                      +{analysis.recommendedStrategy.tp3Target}%
                    </div>
                  </div>
                </div>
              </div>
            )}

            {analysis.recommendedScalp && (
              <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/8 p-3.5 grid grid-cols-4 gap-2 text-center">
                <div className="rounded-xl panel border hairline p-2">
                  <div className="text-[10px] text-dim">{isFa ? 'حجم ایمن' : 'Safe Size'}</div>
                  <div className="text-xs font-black num text-main">
                    ${analysis.recommendedScalp.amountUsd}
                  </div>
                </div>
                <div className="rounded-xl panel border hairline p-2">
                  <div className="text-[10px] text-dim">SL</div>
                  <div className="text-xs font-black num text-rose-500">
                    -{analysis.recommendedScalp.slPct}%
                  </div>
                </div>
                <div className="rounded-xl panel border hairline p-2">
                  <div className="text-[10px] text-dim">TP1 / TP2</div>
                  <div className="text-xs font-black num text-emerald-500">
                    +{analysis.recommendedScalp.tp1Pct}% / +{analysis.recommendedScalp.tp2Pct}%
                  </div>
                </div>
                <div className="rounded-xl panel border hairline p-2">
                  <div className="text-[10px] text-dim">TP3</div>
                  <div className="text-xs font-black num text-emerald-500">
                    +{analysis.recommendedScalp.tp3Pct}%
                  </div>
                </div>
              </div>
            )}

            {/* Pros & Warnings */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {pros.length > 0 && (
                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/8 p-3 space-y-1.5">
                  <div className="text-[11px] font-black text-emerald-600 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {isFa ? 'نقاط قوت شناسایی‌شده' : 'Key Strengths'}
                  </div>
                  <ul className="space-y-1.5 text-[11px] text-sub leading-relaxed">
                    {pros.map((p, idx) => (
                      <li key={idx}>• {p}</li>
                    ))}
                  </ul>
                </div>
              )}
              {warnings.length > 0 && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/8 p-3 space-y-1.5">
                  <div className="text-[11px] font-black text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {isFa ? 'هشدارها و ریسک‌ها' : 'Risks & Warnings'}
                  </div>
                  <ul className="space-y-1.5 text-[11px] text-sub leading-relaxed">
                    {warnings.map((w, idx) => (
                      <li key={idx}>• {w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* 1-Click Executable AI Actions */}
            {analysis.actions.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-xs font-black text-main flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-emerald-500" />
                  {isFa ? 'اجرای فوری تصمیم AI با ۱ کلیک:' : 'Execute AI Recommendation (1-Click):'}
                </div>
                <div className="space-y-2">
                  {analysis.actions.map((act) => {
                    const isDone = doneActionIds.has(act.id);
                    const isBusy = busyActionId === act.id;
                    const isDanger = act.kind === 'quarantine_trader' || act.kind === 'blacklist_token';
                    return (
                      <button
                        key={act.id}
                        disabled={isBusy || isDone}
                        onClick={() => runAction(act)}
                        className={`w-full text-start rounded-2xl p-3 border transition cursor-pointer flex items-center justify-between gap-3 ${
                          isDone
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : isDanger
                              ? 'bg-rose-500/10 hover:bg-rose-500/18 border-rose-500/35 text-rose-700 dark:text-rose-200'
                              : 'bg-gradient-to-l from-emerald-500/15 to-cyan-500/15 hover:from-emerald-500/25 hover:to-cyan-500/25 border-emerald-500/40 text-main'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-black flex items-center gap-1.5">
                            {isDone ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                            ) : (
                              <Play className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{isFa ? act.titleFa : act.titleEn}</span>
                          </div>
                          <div className="text-[11px] text-sub mt-0.5 leading-relaxed">
                            {isFa ? act.descriptionFa : act.descriptionEn}
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] font-black px-2.5 py-1 rounded-xl panel border hairline">
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isDone ? (
                            isFa ? 'انجام شد ✓' : 'Done ✓'
                          ) : (
                            isFa ? 'اجرا' : 'Run'
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
