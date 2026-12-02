import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BookOpen,
  Bot,
  Brain,
  CheckCircle2,
  Coins,
  Download,
  Flame,
  HeartPulse,
  Lightbulb,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Users,
  Wind,
  Zap,
} from 'lucide-react';
import type {
  AiGuardianReport,
  AiPortfolioBriefing,
  CopyPosition,
  JournalMood,
  TradingJournalEntry,
  WalletSessionState,
} from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import type { NavTab } from '../components/AppShell';
import { CoworkerChatSurface, DollarinoAiHeroOrb } from '../components/FloatingAiOrb';
import { IosSwitch } from '../components/IosSwitch';
import { CustomSelect } from '../components/CustomSelect';
import { MultiAiCouncilPanel } from '../components/MultiAiCouncilPanel';
import { PersonalTrainableAiPanel } from '../components/PersonalTrainableAiPanel';
import { fmtFullDateTime } from '../lib/format';

type AiSubTab = 'coworker' | 'council' | 'my_ai' | 'journal';
const SUBTAB_KEY = 'dollarino_ai_subtab_v1';

/** Isolates signed USD/pct tokens inside mixed Persian journal strings so -$0.11 and (-1.1%) never flip in RTL */
function renderRtlSafeJournalText(text: string) {
  const normalized = text.replace(/\$-([0-9]+(?:\.[0-9]+)?)/g, '-$$$1');
  const parts = normalized.split(/(\([+-]?[0-9]+(?:\.[0-9]+)?%\)|[+-]?\$[0-9,]+(?:\.[0-9]+)?|[+-]?[0-9]+(?:\.[0-9]+)?%)/g);
  return parts.map((part, idx) => {
    if (
      part &&
      /^(\([+-]?[0-9]+(?:\.[0-9]+)?%\)|[+-]?\$[0-9,]+(?:\.[0-9]+)?|[+-]?[0-9]+(?:\.[0-9]+)?%)$/.test(part)
    ) {
      return (
        <bdi key={idx} dir="ltr" className="num inline-block">
          {part}
        </bdi>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

const MOODS: Array<{ value: JournalMood; Icon: typeof Target; fa: string; en: string }> = [
  { value: 'focused', Icon: Target, fa: 'متمرکز و منضبط', en: 'Focused' },
  { value: 'calm', Icon: Wind, fa: 'آرام', en: 'Calm' },
  { value: 'confident', Icon: Shield, fa: 'مطمئن', en: 'Confident' },
  { value: 'fomo', Icon: Flame, fa: 'فومو (FOMO)', en: 'FOMO' },
  { value: 'greedy', Icon: Coins, fa: 'طمع', en: 'Greedy' },
  { value: 'fearful', Icon: AlertCircle, fa: 'مضطرب', en: 'Fearful' },
  { value: 'revenge', Icon: Zap, fa: 'معامله انتقامی', en: 'Revenge' },
];

export function AiCoworkerPage({
  lang,
  session,
  positions,
  guardianReports = [],
  onRunGuardian,
  onNavigate,
  onRefreshWallet,
  onNotify,
}: {
  lang: Lang;
  session: WalletSessionState;
  positions: CopyPosition[];
  guardianReports?: AiGuardianReport[];
  onRunGuardian?: () => Promise<void>;
  onNavigate: (tab: NavTab) => void;
  onRefreshWallet: () => Promise<void>;
  onNotify: (msg: string, level?: 'success' | 'warn' | 'danger' | 'info') => void;
}) {
  const isFa = lang === 'fa';
  const [subTab, setSubTab] = useState<AiSubTab>(() => {
    try {
      const saved = localStorage.getItem(SUBTAB_KEY);
      if (saved === 'coworker' || saved === 'council' || saved === 'journal') return saved;
    } catch {
      // ignore
    }
    return 'coworker';
  });

  const openPos = useMemo(() => positions.filter((p) => p.status === 'open'), [positions]);
  const unrealizedPnlUsd = useMemo(
    () => openPos.reduce((acc, p) => acc + (p.unrealizedPnlUsd || 0), 0),
    [openPos]
  );
  const totalEquityUsd = useMemo(
    () =>
      (session.vaultBalanceUsd || 0) +
      openPos.reduce((acc, p) => acc + (p.remainingAmountUsd + (p.unrealizedPnlUsd || 0)), 0),
    [session.vaultBalanceUsd, openPos]
  );

  const [briefing, setBriefing] = useState<AiPortfolioBriefing | null>(null);
  const [showIntelDock, setShowIntelDock] = useState(true);
  const [entries, setEntries] = useState<TradingJournalEntry[]>([]);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editNoteText, setEditNoteText] = useState('');
  const [editMood, setEditMood] = useState<JournalMood>('calm');
  const [savingEdit, setSavingEdit] = useState(false);
  const [loadingJournal, setLoadingJournal] = useState(false);
  const [generatingReview, setGeneratingReview] = useState(false);

  // Journal filters
  const [typeFilter, setTypeFilter] = useState<'all' | 'auto_trade' | 'daily_review' | 'manual_note'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Manual journal composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [jTitle, setJTitle] = useState('');
  const [jSummary, setJSummary] = useState('');
  const [jUserNote, setJUserNote] = useState('');
  const [jSymbol, setJSymbol] = useState('');
  const [jSetup, setJSetup] = useState('Whale Copy');
  const [jMood, setJMood] = useState<JournalMood>('focused');
  const [jDiscipline, setJDiscipline] = useState(80);
  const [jSaving, setJSaving] = useState(false);

  const changeSubTab = (tab: AiSubTab) => {
    setSubTab(tab);
    try {
      localStorage.setItem(SUBTAB_KEY, tab);
    } catch {
      // ignore
    }
  };

  const loadAll = useCallback(async () => {
    setLoadingJournal(true);
    try {
      const [bRes, jRes] = await Promise.all([
        api.getAiBriefing().catch(() => null),
        api.listJournal().catch(() => null),
      ]);
      if (bRes?.briefing) setBriefing(bRes.briefing);
      if (jRes?.entries) setEntries(jRes.entries);
    } finally {
      setLoadingJournal(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const normDiscipline = (score?: number) => {
    const raw = typeof score === 'number' && Number.isFinite(score) ? score : 75;
    return raw <= 10 ? Math.round(raw * 10) : Math.round(Math.min(100, Math.max(0, raw)));
  };

  // Live reactive journal analytics computed straight from entries
  const stats = useMemo(() => {
    const tradeEntries = entries.filter((e) => typeof e.pnlUsd === 'number');
    const wins = tradeEntries.filter((e) => (e.pnlUsd ?? 0) > 0).length;
    const winRatePct = tradeEntries.length ? (wins / tradeEntries.length) * 100 : 0;
    const avgDiscipline = entries.length
      ? entries.reduce((acc, e) => acc + normDiscipline(e.disciplineScore), 0) / entries.length
      : 0;
    const totalPnlUsd = tradeEntries.reduce((acc, e) => acc + (e.pnlUsd ?? 0), 0);
    const autoCount = entries.filter((e) => e.type === 'auto_trade').length;

    const moodCounts = new Map<JournalMood, number>();
    let bestSymbol: string | undefined;
    let bestPnl = -Infinity;
    for (const e of entries) {
      moodCounts.set(e.mood, (moodCounts.get(e.mood) || 0) + 1);
      if (e.tokenSymbol && typeof e.pnlUsd === 'number' && e.pnlUsd > bestPnl) {
        bestPnl = e.pnlUsd;
        bestSymbol = e.tokenSymbol;
      }
    }
    let topMood: JournalMood | undefined;
    let maxMoodCount = 0;
    for (const [m, c] of moodCounts.entries()) {
      if (c > maxMoodCount) {
        maxMoodCount = c;
        topMood = m;
      }
    }
    return {
      totalEntries: entries.length,
      autoTradeCount: autoCount,
      winRatePct,
      avgDiscipline,
      totalPnlUsd,
      topMood,
      bestSymbol,
    };
  }, [entries]);

  const handleGenerateAiReview = async () => {
    setGeneratingReview(true);
    try {
      const res = await api.generateAiJournalReview({ lang });
      setEntries((prev) => [res.entry, ...prev]);
      changeSubTab('journal');
      onNotify(
        t(lang, 'تحلیل و ژورنال هوشمند امروز توسط همکار AI ثبت شد.', 'Today’s AI Trading Journal review saved.'),
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to generate review', 'danger');
    } finally {
      setGeneratingReview(false);
    }
  };

  const handleSaveManualEntry = async () => {
    if (!jTitle.trim() || !jSummary.trim()) {
      onNotify(t(lang, 'عنوان و متن یادداشت ژورنال الزامی است', 'Title and summary are required'), 'warn');
      return;
    }
    setJSaving(true);
    try {
      const res = await api.createJournalEntry({
        title: jTitle.trim(),
        summary: jSummary.trim(),
        userNote: jUserNote.trim() || undefined,
        tokenSymbol: jSymbol.trim() ? jSymbol.trim().toUpperCase() : undefined,
        mood: jMood,
        disciplineScore: jDiscipline,
        tags: ['manual', jSetup],
      });
      setEntries((prev) => [res.entry, ...prev]);
      setJTitle('');
      setJSummary('');
      setJUserNote('');
      setJSymbol('');
      setComposerOpen(false);
      onNotify(t(lang, 'یادداشت جدید به ژورنال معاملاتی اضافه شد ✓', 'New Trading Journal entry added ✓'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save entry', 'danger');
    } finally {
      setJSaving(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    try {
      await api.deleteJournalEntry(id);
      setEntries((prev) => prev.filter((e) => e.id !== id));
      onNotify(t(lang, 'آیتم ژورنال حذف شد', 'Journal entry deleted'), 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed', 'danger');
    }
  };

  const exportJournalMarkdown = () => {
    const header = [
      `# Dollarino Smart Trading Journal`,
      `Exported: ${new Date().toISOString()}`,
      `Total Entries: ${stats.totalEntries} | Win Rate: ${stats.winRatePct.toFixed(1)}% | Avg Discipline: ${Math.round(stats.avgDiscipline)}/100`,
      '',
      '---',
      '',
    ].join('\n');

    const body = entries
      .map((e) => {
        const lines = [
          `## ${e.title}`,
          `- **Date:** ${new Date(e.createdAt).toLocaleString()}`,
          `- **Type:** ${e.type} | **Mood:** ${e.mood} | **Discipline:** ${normDiscipline(e.disciplineScore)}/100`,
        ];
        if (e.tokenSymbol) lines.push(`- **Token:** ${e.tokenSymbol} (${e.chain ?? '—'})`);
        if (typeof e.pnlUsd === 'number') {
          lines.push(`- **PnL:** ${e.pnlUsd >= 0 ? '+' : '-'}$${Math.abs(e.pnlUsd).toFixed(2)} (${(e.roiPct ?? 0).toFixed(1)}%)`);
        }
        lines.push('', e.summary);
        if (e.userNote) lines.push('', `> **Personal Lesson:** ${e.userNote}`);
        if (e.strengths?.length) lines.push('', `**Strengths:** ${e.strengths.join(' · ')}`);
        if (e.mistakes?.length) lines.push('', `**Mistakes:** ${e.mistakes.join(' · ')}`);
        if (e.actionPlan?.length) lines.push('', `**Action Plan:** ${e.actionPlan.join(' · ')}`);
        lines.push('', '---', '');
        return lines.join('\n');
      })
      .join('\n');

    const blob = new Blob([header + body], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dollarino-trading-journal-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(t(lang, 'فایل Markdown ژورنال معاملاتی دانلود شد.', 'Trading Journal Markdown exported.'), 'success');
  };

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (typeFilter === 'auto_trade' && e.type !== 'auto_trade') return false;
      if (typeFilter === 'daily_review' && e.type !== 'daily_review' && e.type !== 'ai_coaching') return false;
      if (typeFilter === 'manual_note' && e.type !== 'manual_note') return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.summary.toLowerCase().includes(q) ||
        (e.tokenSymbol || '').toLowerCase().includes(q) ||
        (e.userNote || '').toLowerCase().includes(q) ||
        (e.traderName || '').toLowerCase().includes(q) ||
        (e.tags || []).some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [entries, typeFilter, searchQuery]);

  const moodInfo = (m: JournalMood) => MOODS.find((x) => x.value === m) ?? MOODS[0];

  return (
    <div className="space-y-3.5">
      {/* Executive Command Header (Compact so Chat Starts Above the Fold) */}
      <section className="panel-elevated rounded-[24px] p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <DollarinoAiHeroOrb size={42} />
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-black text-blue-600 dark:text-sky-400">
                <Sparkles className="w-3 h-3" />
                {t(lang, 'استودیو همکار هوشمند و ژورنال معاملاتی', 'Dollarino AI Command Studio & Journal')}
              </div>
              <h1 className="text-base sm:text-xl font-black text-main truncate">
                {t(lang, 'همکار AI و ژورنال معاملات', 'AI Coworker & Trading Journal')}
              </h1>
            </div>
          </div>

          {/* Segmented Sub-Tab Switcher */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl surface-soft w-full sm:w-auto">
            <button
              type="button"
              onClick={() => changeSubTab('coworker')}
              className={`py-2 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer whitespace-nowrap min-w-0 ${
                subTab === 'coworker' ? 'bg-blue-600 text-white shadow-sm' : 'text-sub hover:text-main'
              }`}
            >
              <Bot className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t(lang, 'چت AI', 'AI Studio')}</span>
            </button>
            <button
              type="button"
              data-testid="ai-tab-council"
              onClick={() => changeSubTab('council')}
              className={`py-2 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer whitespace-nowrap min-w-0 ${
                subTab === 'council' ? 'bg-violet-600 text-white shadow-sm' : 'text-sub hover:text-main'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden truncate">{t(lang, 'شورای AI', 'Council')}</span>
              <span className="hidden sm:inline">{t(lang, 'شورای چند AI', 'Multi-AI')}</span>
            </button>
            <button
              type="button"
              onClick={() => changeSubTab('my_ai')}
              className={`py-2 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer whitespace-nowrap min-w-0 ${
                subTab === 'my_ai' ? 'bg-violet-600 text-white shadow-sm' : 'text-sub hover:text-main'
              }`}
            >
              <Bot className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t(lang, 'ایجنت من (My AI)', 'Train My AI')}</span>
            </button>
            <button
              type="button"
              onClick={() => changeSubTab('journal')}
              className={`py-2 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer whitespace-nowrap min-w-0 ${
                subTab === 'journal' ? 'bg-blue-600 text-white shadow-sm' : 'text-sub hover:text-main'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t(lang, 'ژورنال', 'Journal')}</span>
              {entries.length > 0 && (
                <span className="num text-[10px] px-1.5 py-0.5 rounded-full bg-black/15 dark:bg-white/15 shrink-0">
                  {entries.length}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {subTab === 'coworker' && (
              <div className="hidden lg:flex items-center gap-2 px-2.5 py-1.5 rounded-xl surface-soft">
                <span className="text-[11px] font-extrabold text-sub">
                  {t(lang, 'پنل تله‌متری', 'Intel Dock')}
                </span>
                <IosSwitch
                  checked={showIntelDock}
                  onChange={setShowIntelDock}
                  size="sm"
                  accent="blue"
                  ariaLabel={t(lang, 'نمایش پنل تله‌متری زنده', 'Toggle live telemetry dock')}
                />
              </div>
            )}
            <button
              type="button"
              disabled={generatingReview}
              onClick={() => void handleGenerateAiReview()}
              className="btn-emerald h-9 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Brain className={`w-3.5 h-3.5 ${generatingReview ? 'animate-pulse' : ''}`} />
              <span className="hidden sm:inline">
                {generatingReview
                  ? t(lang, 'در حال نگارش...', 'Writing...')
                  : t(lang, 'ژورنال امروز AI', 'AI Daily Review')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => changeSubTab('council')}
              className="btn-ghost h-9 px-2.5 sm:px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              title={t(lang, 'اتصال مدل‌های واقعی و شورای چند AI', 'Multi-AI Council & API Keys')}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(lang, 'مدل‌های AI', 'AI Keys')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* ==================== TAB 0: MULTI-AI PARALLEL COUNCIL ==================== */}
      {subTab === 'council' && (
        <section className="panel rounded-[26px] p-4 sm:p-5">
          <MultiAiCouncilPanel
            lang={lang}
            onToast={(msg, type) => onNotify(msg, type === 'error' ? 'danger' : type)}
          />
        </section>
      )}

      {/* ==================== TAB 0B: PERSONAL TRAINABLE AI (MY AI) ==================== */}
      {subTab === 'my_ai' && <PersonalTrainableAiPanel isFa={lang === 'fa'} />}

      {/* ==================== TAB 1: FULL-SCREEN PRO AI STUDIO ==================== */}
      {subTab === 'coworker' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Flagship Pro Chat Studio (With Collapsible Sessions Sidebar + Slash Commands) */}
          <div
            className={`${
              showIntelDock ? 'lg:col-span-9' : 'lg:col-span-12'
            } panel-elevated rounded-3xl overflow-hidden min-h-[520px] h-[calc(100dvh-235px)] max-h-[760px] sm:h-[740px] flex flex-col`}
          >
            <CoworkerChatSurface
              lang={lang}
              activeTab="ai"
              onRefreshWallet={async () => {
                await onRefreshWallet();
                await loadAll();
              }}
              onNotify={onNotify}
              onOpenJournalTab={() => changeSubTab('journal')}
            />
          </div>

          {/* Collapsible Live Intelligence & Guardian Dock */}
          {showIntelDock && (
            <div className="lg:col-span-3 space-y-3.5">
              {/* Health Score Card */}
              <section className="panel-elevated rounded-3xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HeartPulse className="w-4 h-4 text-jade" />
                    <h2 className="font-black text-xs text-main">
                      {t(lang, 'سلامت زنده پورتفولیو', 'Live Portfolio Health')}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadAll()}
                    className="h-7 w-7 rounded-lg surface-soft grid place-items-center text-dim hover:text-main cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingJournal ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {briefing ? (
                  <>
                    <div className="flex items-center justify-between gap-2.5 rounded-2xl surface-soft p-3">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold text-dim">{t(lang, 'امتیاز ریسک', 'Risk Score')}</div>
                        <div className="text-[11px] font-extrabold text-main mt-0.5 line-clamp-2">
                          {isFa ? briefing.headlineFa : briefing.headlineEn}
                        </div>
                      </div>
                      <div
                        className={`num text-xl font-black px-2.5 py-1.5 rounded-2xl shrink-0 ${
                          briefing.healthScore >= 75
                            ? 'bg-emerald-500/15 text-jade'
                            : briefing.healthScore >= 50
                              ? 'bg-amber-500/15 text-amber-acc'
                              : 'bg-rose-500/15 text-rose-acc'
                        }`}
                      >
                        {briefing.healthScore}
                      </div>
                    </div>

                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {briefing.alerts.map((a, idx) => (
                        <div
                          key={idx}
                          className={`rounded-xl px-2.5 py-2 text-[10.5px] flex items-start gap-2 ${
                            a.level === 'danger'
                              ? 'bg-rose-500/12 text-rose-acc'
                              : a.level === 'warn'
                                ? 'bg-amber-500/12 text-amber-acc'
                                : 'surface-soft text-sub'
                          }`}
                        >
                          {a.level === 'info' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-jade" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="font-extrabold">{isFa ? a.titleFa : a.titleEn}</div>
                            <div className="text-[10px] opacity-90 mt-0.5">{isFa ? a.detailFa : a.detailEn}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-dim py-3">{t(lang, 'در حال محاسبه سلامت خزانه...', 'Calculating vault health...')}</div>
                )}
              </section>

              {/* 24/7 Autonomous AI Guardian Card */}
              <section className="panel rounded-3xl p-4 border border-emerald-500/25 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="text-xs font-black text-main truncate">
                      {t(lang, 'نگهبان ۲۴/۷ AI', '24/7 AI Guardian')}
                    </span>
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                    {guardianReports.length}
                  </span>
                </div>
                {guardianReports[0] ? (
                  <div className="rounded-xl surface-soft p-2.5 space-y-1">
                    <div className="text-[11px] font-black text-main">
                      {isFa ? guardianReports[0].titleFa : guardianReports[0].titleEn}
                    </div>
                    <div className="text-[10.5px] text-sub leading-relaxed line-clamp-3">
                      {isFa ? guardianReports[0].summaryFa : guardianReports[0].summaryEn}
                    </div>
                  </div>
                ) : (
                  <div className="text-[10.5px] text-sub leading-relaxed">
                    {t(lang, 'پایش شبانه‌روزی تریدرهای مشکوک و قفل سود پوزیشن‌ها.', 'Continuously audits followed whales & locks profits.')}
                  </div>
                )}
                {onRunGuardian && (
                  <button
                    type="button"
                    onClick={() => void onRunGuardian()}
                    className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {t(lang, 'اسکن و گزارش جدید', 'Run Shift Audit')}
                  </button>
                )}
              </section>

              {/* Live Connected Context Pillars */}
              <section className="panel rounded-3xl p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-black text-main">
                  <ShieldCheck className="w-4 h-4 text-[var(--gold)]" />
                  {t(lang, 'تله‌متری متصل به AI', 'Live Context Sync')}
                </div>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-xl surface-soft p-2.5">
                    <div className="text-[10px] font-bold text-dim">{t(lang, 'ارزش خزانه', 'Vault Equity')}</div>
                    <div className="num text-xs font-black text-main mt-0.5">${totalEquityUsd.toFixed(2)}</div>
                  </div>
                  <div className="rounded-xl surface-soft p-2.5">
                    <div className="text-[10px] font-bold text-dim">{t(lang, 'سود/زیان باز', 'Open PnL')}</div>
                    <div
                      dir="ltr"
                      className={`num text-xs font-black mt-0.5 ${
                        unrealizedPnlUsd >= 0 ? 'text-jade' : 'text-rose-acc'
                      }`}
                    >
                      {unrealizedPnlUsd >= 0 ? '+' : '-'}${Math.abs(unrealizedPnlUsd).toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-xl surface-soft p-2.5">
                    <div className="text-[10px] font-bold text-dim">{t(lang, 'ژورنال‌ها', 'Journals')}</div>
                    <div className="num text-xs font-black text-main mt-0.5">{entries.length}</div>
                  </div>
                  <div className="rounded-xl surface-soft p-2.5">
                    <div className="text-[10px] font-bold text-dim">{t(lang, 'انضباط', 'Discipline')}</div>
                  <div className="num text-sm font-black text-jade mt-0.5">
                    {stats.totalEntries > 0 ? `${Math.round(stats.avgDiscipline)}/100` : '—'}
                  </div>
                </div>
              </div>
              <p className="text-[10px] text-dim leading-relaxed">
                {t(
                  lang,
                  'هر دستوری که همکار AI پیشنهاد دهد (بستن پوزیشن، انتقال حد ضرر به سر‌به‌سر، افزودن توکن به لیست سیاه، اسکالپ سریع یا تنظیم ریسک) تنها با کلیک تایید مستقیم شما اجرا می‌شود.',
                  'Every action suggested by the AI Coworker (closing risky trades, breakeven SL, blacklisting, quick scalp, or risk updates) executes only after your explicit click.'
                )}
              </p>
            </section>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: SMART TRADING JOURNAL ==================== */}
      {subTab === 'journal' && (
        <div className="space-y-4">
          {/* Analytics KPI Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="panel rounded-2xl p-4">
              <div className="text-[11px] font-bold text-dim">{t(lang, 'کل یادداشت‌های ژورنال', 'Journal Entries')}</div>
              <div className="num text-2xl font-black text-main mt-1">{stats.totalEntries}</div>
              <div className="text-[10px] text-dim mt-0.5">
                {t(lang, `${stats.autoTradeCount} ثبت خودکار معامله`, `${stats.autoTradeCount} auto-logged trades`)}
              </div>
            </div>
            <div className="panel rounded-2xl p-4">
              <div className="text-[11px] font-bold text-dim">{t(lang, 'نرخ برد ثبت‌شده', 'Journal Win Rate')}</div>
              <div className="num text-2xl font-black text-jade mt-1">{stats.winRatePct.toFixed(1)}%</div>
              <div className="text-[10px] text-dim mt-0.5">
                {stats.bestSymbol
                  ? t(lang, `بهترین نماد: ${stats.bestSymbol}`, `Best symbol: ${stats.bestSymbol}`)
                  : t(lang, 'آماده ثبت معاملات', 'Ready for closed trades')}
              </div>
            </div>
            <div className="panel rounded-2xl p-4">
              <div className="text-[11px] font-bold text-dim">{t(lang, 'میانگین انضباط معاملاتی', 'Avg Discipline Score')}</div>
              <div className="num text-2xl font-black text-[var(--gold)] mt-1">
                {stats.totalEntries > 0 ? `${Math.round(stats.avgDiscipline)}/100` : '—'}
              </div>
              <div className="text-[10px] text-dim mt-0.5 inline-flex items-center gap-1">
                {stats.topMood ? (
                  <>
                    {(() => {
                      const MIcon = moodInfo(stats.topMood).Icon;
                      return <MIcon className="w-3 h-3 text-blue-500" />;
                    })()}
                    <span>{isFa ? moodInfo(stats.topMood).fa : moodInfo(stats.topMood).en}</span>
                  </>
                ) : (
                  t(lang, 'روانشناسی پایدار', 'Balanced mindset')
                )}
              </div>
            </div>
            <div className="panel rounded-2xl p-4">
              <div className="text-[11px] font-bold text-dim">{t(lang, 'سود/زیان کل ژورنال', 'Journaled Realized PnL')}</div>
              <div
                dir="ltr"
                className={`num text-2xl font-black mt-1 ${stats.totalPnlUsd >= 0 ? 'text-jade' : 'text-rose-acc'}`}
              >
                {stats.totalPnlUsd >= 0 ? '+' : '-'}${Math.abs(stats.totalPnlUsd).toFixed(2)}
              </div>
              <div className="text-[10px] text-dim mt-0.5">
                {t(lang, 'بستن هر پوزیشن خودکار ثبت می‌شود', 'Auto-recorded on every close')}
              </div>
            </div>
          </div>

          {/* Toolbar: Filters + Search + New Manual Entry + Export Markdown */}
          <section className="panel rounded-3xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3">
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
              {(
                [
                  { id: 'all', fa: 'همه', en: 'All' },
                  { id: 'auto_trade', fa: 'معاملات خودکار', en: 'Auto Trades' },
                  { id: 'daily_review', fa: 'تحلیل‌های AI', en: 'AI Reviews' },
                  { id: 'manual_note', fa: 'یادداشت‌های دستی', en: 'Manual Notes' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTypeFilter(f.id)}
                  className={`px-3 py-2 sm:py-1.5 rounded-xl text-xs font-extrabold transition truncate ${
                    typeFilter === f.id ? 'btn-gold' : 'surface-soft text-sub hover:text-main'
                  }`}
                >
                  {isFa ? f.fa : f.en}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 flex-1 sm:flex-initial sm:justify-end">
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-dim absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(lang, 'جستجو در ژورنال...', 'Search journal...')}
                  className="w-full dl-input rounded-xl ps-8 pe-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 sm:flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setComposerOpen((v) => !v)}
                  className="btn-gold px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(lang, 'ثبت یادداشت جدید', 'New Note')}</span>
                </button>
                <button
                  type="button"
                  onClick={exportJournalMarkdown}
                  className="btn-ghost px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Markdown</span>
                </button>
              </div>
            </div>
          </section>

          {/* Manual Journal Entry Composer */}
          {composerOpen && (
            <section className="panel-elevated rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-black text-sm text-main">
                  {t(lang, 'ثبت یادداشت و روانشناسی معامله در ژورنال', 'Log Manual Trading Journal Entry')}
                </h3>
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="text-xs font-bold text-dim hover:text-main"
                >
                  {t(lang, 'بستن', 'Close')}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  value={jTitle}
                  onChange={(e) => setJTitle(e.target.value)}
                  placeholder={t(lang, 'عنوان یادداشت (مثلاً: ورود دقیق روی شکست سولانا)', 'Entry title...')}
                  className="md:col-span-2 dl-input rounded-xl px-3.5 py-2.5 text-xs"
                />
                <input
                  value={jSymbol}
                  onChange={(e) => setJSymbol(e.target.value)}
                  placeholder={t(lang, 'نماد توکن (اختیاری مثلاً WIF)', 'Token symbol (optional)')}
                  className="dl-input rounded-xl px-3.5 py-2.5 text-xs"
                  dir="ltr"
                />
              </div>

              <textarea
                rows={3}
                value={jSummary}
                onChange={(e) => setJSummary(e.target.value)}
                placeholder={t(
                  lang,
                  'دلیل ورود، نحوه مدیریت پوزیشن و احساس خود حین معامله را بنویسید...',
                  'Describe your setup, execution, and mindset during the trade...'
                )}
                className="w-full dl-input rounded-xl px-3.5 py-2.5 text-xs"
              />

              <input
                value={jUserNote}
                onChange={(e) => setJUserNote(e.target.value)}
                placeholder={t(lang, 'درس مهم این معامله برای آینده (اختیاری)', 'Key lesson learned for future trades (optional)')}
                className="w-full dl-input rounded-xl px-3.5 py-2.5 text-xs"
              />

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
                <div className="md:col-span-2 flex flex-wrap gap-1.5">
                  {MOODS.map((m) => {
                    const MIcon = m.Icon;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => setJMood(m.value)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition inline-flex items-center gap-1.5 ${
                          jMood === m.value ? 'btn-gold' : 'surface-soft text-sub hover:text-main'
                        }`}
                      >
                        <MIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>{isFa ? m.fa : m.en}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="rounded-xl surface-soft px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="text-dim">{t(lang, 'امتیاز انضباط', 'Discipline')}</span>
                    <span className="num font-black text-jade">{jDiscipline}/100</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={jDiscipline}
                    onChange={(e) => setJDiscipline(Number(e.target.value))}
                    className="w-full accent-[var(--gold)]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <CustomSelect
                  size="sm"
                  value={jSetup}
                  onChange={(next) => setJSetup(next)}
                  ariaLabel={t(lang, 'نوع ستاپ معامله', 'Trade Setup')}
                  options={[
                    { value: 'Whale Copy', label: 'Whale Copy' },
                    { value: 'Confluence Setup', label: 'Confluence Setup' },
                    { value: 'DEX Scalp', label: 'DEX Scalp' },
                    { value: 'Breakout', label: 'Breakout' },
                    { value: 'Mistake Review', label: 'Mistake Review' },
                  ]}
                />
                <button
                  type="button"
                  disabled={jSaving}
                  onClick={() => void handleSaveManualEntry()}
                  className="btn-emerald px-5 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Award className="w-4 h-4" />
                  {jSaving ? t(lang, 'در حال ذخیره...', 'Saving...') : t(lang, 'ذخیره در ژورنال معاملاتی', 'Save to Journal')}
                </button>
              </div>
            </section>
          )}

          {/* Journal Timeline List */}
          {filteredEntries.length === 0 ? (
            <div className="panel rounded-3xl p-8 text-center space-y-3">
              <BookOpen className="w-9 h-9 text-dim mx-auto" />
              <div className="font-black text-sm text-main">
                {t(lang, 'ژورنال معاملاتی شما هنوز خالی است', 'Your Trading Journal is empty')}
              </div>
              <p className="text-xs text-dim max-w-md mx-auto">
                {t(
                  lang,
                  'هر معامله‌ای که بسته شود به‌صورت خودکار اینجا ثبت می‌شود. همچنین می‌توانید الان دکمه «نگارش ژورنال هوشمند امروز با AI» را بزنید تا همکار هوشمند اولین گزارش تحلیلی شما را بنویسد!',
                  'Closed trades are automatically logged here. You can also click "Generate AI Daily Journal" right now to get your first full AI review!'
                )}
              </p>
              <button
                type="button"
                disabled={generatingReview}
                onClick={() => void handleGenerateAiReview()}
                className="btn-emerald px-4 py-2.5 rounded-2xl text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" />
                {t(lang, 'ساخت اولین ژورنال هوشمند با AI', 'Generate First AI Journal Review')}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredEntries.map((entry) => {
                const mi = moodInfo(entry.mood);
                const typeBadge =
                  entry.type === 'daily_review' || entry.type === 'ai_coaching'
                    ? { fa: 'تحلیل همکار AI', en: 'AI Review', cls: 'bg-sky-500/15 text-sky-acc' }
                    : entry.type === 'auto_trade'
                      ? { fa: 'ثبت خودکار معامله', en: 'Auto Trade', cls: 'bg-emerald-500/15 text-jade' }
                      : { fa: 'یادداشت دستی', en: 'Manual Note', cls: 'bg-amber-500/15 text-amber-acc' };
                return (
                  <article key={entry.id} className="panel-elevated rounded-3xl p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${typeBadge.cls}`}>
                            {isFa ? typeBadge.fa : typeBadge.en}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold surface-soft text-sub inline-flex items-center gap-1">
                            <mi.Icon className="w-3 h-3 shrink-0" />
                            <span>{isFa ? mi.fa : mi.en}</span>
                          </span>
                          <span className="num px-2 py-0.5 rounded-full text-[10px] font-black surface-soft text-main">
                            {t(lang, `انضباط ${normDiscipline(entry.disciplineScore)}/100`, `Discipline ${normDiscipline(entry.disciplineScore)}/100`)}
                          </span>
                          {entry.tokenSymbol && (
                            <span className="num px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-500/15 text-[var(--gold)]">
                              {entry.tokenSymbol}
                            </span>
                          )}
                        </div>
                        <h3 className="font-black text-sm sm:text-base text-main">{renderRtlSafeJournalText(entry.title)}</h3>
                        <div className="text-[10px] text-dim num">
                          {fmtFullDateTime(entry.createdAt, !isFa)}
                          {entry.traderName ? ` · ${entry.traderName}` : ''}
                          {entry.tags?.length ? ` · ${entry.tags.slice(0, 3).join(', ')}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {typeof entry.pnlUsd === 'number' && (
                          <div
                            dir="ltr"
                            className={`num px-3 py-1 rounded-xl text-xs font-black ${
                              entry.pnlUsd >= 0 ? 'bg-emerald-500/15 text-jade' : 'bg-rose-500/15 text-rose-acc'
                            }`}
                          >
                            {entry.pnlUsd >= 0 ? '+' : '-'}${Math.abs(entry.pnlUsd).toFixed(2)}
                            {typeof entry.roiPct === 'number'
                              ? ` (${entry.roiPct >= 0 ? '+' : ''}${entry.roiPct.toFixed(1)}%)`
                              : ''}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (editingEntryId === entry.id) {
                              setEditingEntryId(null);
                            } else {
                              setEditingEntryId(entry.id);
                              setEditNoteText(entry.userNote || '');
                              setEditMood(entry.mood || 'calm');
                            }
                          }}
                          aria-label="Edit personal lesson"
                          title={t(lang, 'ویرایش درس و حس شخصی', 'Edit personal lesson & mood')}
                          className="h-8 w-8 rounded-xl surface-soft hover:bg-blue-500/15 text-dim hover:text-[var(--gold)] grid place-items-center transition"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEntry(entry.id)}
                          aria-label="Delete journal entry"
                          className="h-8 w-8 rounded-xl surface-soft hover:bg-rose-500/15 text-dim hover:text-rose-acc grid place-items-center transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-sub leading-relaxed whitespace-pre-wrap">
                      {renderRtlSafeJournalText(entry.summary)}
                    </p>

                    {editingEntryId === entry.id ? (
                      <div className="rounded-2xl surface-soft p-3 space-y-2.5 border border-[var(--line-strong)]">
                        <div className="flex flex-wrap gap-1.5">
                          {MOODS.map((m) => {
                            const MIcon = m.Icon;
                            return (
                              <button
                                key={m.value}
                                type="button"
                                onClick={() => setEditMood(m.value)}
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition inline-flex items-center gap-1 ${
                                  editMood === m.value ? 'btn-gold' : 'panel text-sub'
                                }`}
                              >
                                <MIcon className="w-3 h-3 shrink-0" />
                                <span>{isFa ? m.fa : m.en}</span>
                              </button>
                            );
                          })}
                        </div>
                        <textarea
                          rows={2}
                          value={editNoteText}
                          onChange={(e) => setEditNoteText(e.target.value)}
                          placeholder={t(
                            lang,
                            'درس شخصی یا تحلیل خودت از این معامله را بنویس...',
                            'Write your personal lesson or reflection on this trade...'
                          )}
                          className="w-full dl-input rounded-xl p-2.5 text-xs"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingEntryId(null)}
                            className="btn-ghost px-3 py-1.5 rounded-xl text-[11px]"
                          >
                            {t(lang, 'انصراف', 'Cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={async () => {
                              setSavingEdit(true);
                              try {
                                const res = await api.updateJournalEntry(entry.id, {
                                  userNote: editNoteText.trim(),
                                  mood: editMood,
                                });
                                if (res.entry) {
                                  setEntries((prev) => prev.map((it) => (it.id === entry.id ? res.entry : it)));
                                  onNotify(t(lang, 'یادداشت ژورنال ذخیره شد ✓', 'Journal lesson saved ✓'), 'success');
                                }
                                setEditingEntryId(null);
                              } catch {
                                onNotify(t(lang, 'خطا در ذخیره یادداشت', 'Failed to save note'), 'danger');
                              } finally {
                                setSavingEdit(false);
                              }
                            }}
                            className="btn-emerald px-3.5 py-1.5 rounded-xl text-[11px] font-extrabold disabled:opacity-60"
                          >
                            {savingEdit ? '...' : t(lang, 'ذخیره یادداشت', 'Save Lesson')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      entry.userNote && (
                        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-main flex items-start gap-1.5">
                          <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                          <span>
                            <span className="font-black text-amber-acc">{t(lang, 'یادداشت و درس شخصی: ', 'Personal Lesson: ')}</span>
                            {entry.userNote}
                          </span>
                        </div>
                      )
                    )}

                    {(entry.strengths?.length > 0 || entry.mistakes?.length > 0 || entry.actionPlan?.length > 0) && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1">
                        {entry.strengths?.length > 0 && (
                          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-3 space-y-1">
                            <div className="text-[10px] font-black text-jade inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              {t(lang, 'نقاط قوت', 'Strengths')}
                            </div>
                            {entry.strengths.map((s, i) => (
                              <div key={i} className="text-[11px] text-main">• {s}</div>
                            ))}
                          </div>
                        )}
                        {entry.mistakes?.length > 0 && (
                          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 p-3 space-y-1">
                            <div className="text-[10px] font-black text-rose-acc inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              {t(lang, 'نقاط قابل اصلاح', 'Mistakes')}
                            </div>
                            {entry.mistakes.map((m, i) => (
                              <div key={i} className="text-[11px] text-main">• {m}</div>
                            ))}
                          </div>
                        )}
                        {entry.actionPlan?.length > 0 && (
                          <div className="rounded-2xl bg-sky-500/10 border border-sky-500/25 p-3 space-y-1">
                            <div className="text-[10px] font-black text-sky-acc inline-flex items-center gap-1">
                              <Target className="w-3 h-3" />
                              {t(lang, 'برنامه اقدام بعدی', 'Action Plan')}
                            </div>
                            {entry.actionPlan.map((a, i) => (
                              <div key={i} className="text-[11px] text-main">• {a}</div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
