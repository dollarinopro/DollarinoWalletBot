import type { AiCouncilDecision, AiExecutionSource } from '@dollarino/core';
import { Bot, CheckCircle2, Cpu, ShieldAlert, Sparkles, Users, AlertTriangle } from 'lucide-react';
import type { Lang } from '../i18n';

function detectIsFa(lang?: Lang): boolean {
  if (lang) return lang === 'fa';
  if (typeof document !== 'undefined') return document.documentElement.lang !== 'en';
  return true;
}

export function ExecutionSourceBadge({
  source,
  agentsCount,
  compact = false,
  lang,
}: {
  source?: AiExecutionSource;
  agentsCount?: number;
  compact?: boolean;
  lang?: Lang;
}) {
  const isFa = detectIsFa(lang);
  const src = source || 'algorithmic_fallback';

  if (src === 'real_multi_ai') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-bold bg-gradient-to-l from-violet-500/15 to-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 ${
          compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
        }`}
      >
        <Users className="w-3 h-3 shrink-0" />
        {isFa
          ? `شورای AI واقعی (${agentsCount || 2} مدل موازی)`
          : `Real Multi-AI (${agentsCount || 2} parallel)`}
      </span>
    );
  }
  if (src === 'real_single_ai') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-bold bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 ${
          compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
        }`}
      >
        <Sparkles className="w-3 h-3 shrink-0" />
        {isFa ? 'هوش مصنوعی واقعی متصل' : 'Real External AI'}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-bold bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30 ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      }`}
    >
      <Cpu className="w-3 h-3 shrink-0" />
      {isFa ? 'پشتیبان الگوریتمی (بدون AI متصل)' : 'Algorithmic Fallback (No AI Key)'}
    </span>
  );
}

const STANCE_LABELS: Record<string, { fa: string; en: string; cls: string }> = {
  strong_buy: {
    fa: 'خرید قوی',
    en: 'Strong Buy',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  buy: {
    fa: 'تایید خرید',
    en: 'Buy',
    cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  },
  approve: {
    fa: 'تایید ایمن',
    en: 'Approved',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  hold: {
    fa: 'خنثی / صبر',
    en: 'Hold',
    cls: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25',
  },
  caution: {
    fa: 'احتیاط',
    en: 'Caution',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  avoid: {
    fa: 'پرهیز',
    en: 'Avoid',
    cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  },
  reject: {
    fa: 'رد / خطر اسکم',
    en: 'Rejected',
    cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35',
  },
};

export function AiCouncilVerdictCard({
  decision,
  onOpenAiSettings,
  compact = false,
  lang,
}: {
  decision: AiCouncilDecision;
  onOpenAiSettings?: () => void;
  compact?: boolean;
  lang?: Lang;
}) {
  const isFa = detectIsFa(lang);
  const stanceMeta = STANCE_LABELS[decision.consensusStance] || STANCE_LABELS.hold!;
  const isFallback = decision.executionSource === 'algorithmic_fallback';

  return (
    <div
      className={`rounded-2xl border ${
        isFallback
          ? 'border-amber-500/30 bg-amber-500/[0.05]'
          : 'border-violet-500/25 bg-gradient-to-br from-violet-500/[0.06] via-blue-500/[0.04] to-emerald-500/[0.04]'
      } ${compact ? 'p-3' : 'p-4'} space-y-2.5`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ExecutionSourceBadge
          source={decision.executionSource}
          agentsCount={decision.agentsSucceeded}
          compact={compact}
        />
        <div className="flex items-center gap-1.5">
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${stanceMeta.cls}`}>
            {isFa ? stanceMeta.fa : stanceMeta.en} · {decision.consensusConfidencePct}%
          </span>
          {decision.latencyMs > 0 && (
            <span className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">
              {decision.latencyMs}ms
            </span>
          )}
        </div>
      </div>

      <p className="text-xs leading-relaxed text-[var(--text-primary)] font-medium">
        {isFa ? decision.finalSummaryFa : decision.finalSummaryEn}
      </p>

      {isFallback && (decision.fallbackNoticeFa || decision.fallbackNoticeEn) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
          <span className="flex items-center gap-1.5 leading-relaxed">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {isFa ? decision.fallbackNoticeFa : decision.fallbackNoticeEn}
          </span>
          {onOpenAiSettings && (
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[10.5px] font-bold hover:bg-amber-600 transition shrink-0"
            >
              {isFa ? 'اتصال هوش مصنوعی ←' : 'Connect AI →'}
            </button>
          )}
        </div>
      )}

      {decision.agentVotes.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          {decision.agentVotes.map((v) => {
            const vm = STANCE_LABELS[v.stance] || STANCE_LABELS.hold!;
            return (
              <div
                key={`${v.agentId}-${v.model}`}
                className="rounded-xl bg-[var(--bg-surface)]/80 border border-[var(--border-subtle)] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {v.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    )}
                    <span className="text-[11.5px] font-black text-[var(--text-primary)] truncate">
                      {v.agentName}
                    </span>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold border shrink-0 ${vm.cls}`}>
                    {isFa ? vm.fa : vm.en} {v.ok ? `${v.confidencePct}%` : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                  <span className="truncate flex items-center gap-1">
                    <Bot className="w-3 h-3 shrink-0" />
                    {v.roleTitleFa}
                  </span>
                  <span className="font-mono shrink-0" dir="ltr">
                    {v.model.slice(0, 18)} · {v.latencyMs}ms
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  {isFa ? v.summaryFa : v.summaryEn}
                </p>
                {v.keyPoints && v.keyPoints.length > 0 && (
                  <ul className="space-y-0.5 pt-0.5">
                    {v.keyPoints.slice(0, 3).map((pt, i) => (
                      <li key={i} className="text-[10px] text-[var(--text-muted)] flex items-start gap-1">
                        <span className="text-blue-500">•</span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
