import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Cpu,
  Edit3,
  Loader2,
  Play,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AiAgentConfig,
  AiAgentRole,
  AiAgentScope,
  AiCouncilDecision,
} from '@dollarino/core';
import { t, type Lang } from '../i18n';
import { api } from '../lib/api';
import { IosSwitch } from './IosSwitch';
import { CustomSelect } from './CustomSelect';
import { AiCouncilVerdictCard } from './AiCouncilVerdictCard';

const SCOPE_OPTIONS: Array<{ id: AiAgentScope; fa: string; en: string }> = [
  { id: 'compound', fa: 'سود مرکب', en: 'Compound' },
  { id: 'copy_trade', fa: 'کپی‌ترید', en: 'Copy-Trade' },
  { id: 'dex_radar', fa: 'رادار دکس', en: 'DEX Radar' },
  { id: 'anti_scam', fa: 'ضداسکم', en: 'Anti-Scam' },
  { id: 'portfolio', fa: 'پورتفولیو', en: 'Portfolio' },
  { id: 'chat', fa: 'چت', en: 'Chat' },
];

export const MultiAiCouncilPanel: React.FC<{
  lang: Lang;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ lang, onToast }) => {
  const isFa = lang === 'fa';
  const [agents, setAgents] = useState<AiAgentConfig[]>([]);
  const [realAiReady, setRealAiReady] = useState(false);
  const [activeCount, setActiveCount] = useState(0);
  const [canManageAi, setCanManageAi] = useState(false);
  const [telemetry, setTelemetry] = useState<Awaited<ReturnType<typeof api.getAiLearningTelemetry>>['telemetry'] | null>(null);
  const [rolePresets, setRolePresets] = useState<
    Array<{
      role: AiAgentRole;
      nameFa: string;
      nameEn: string;
      roleTitleFa: string;
      roleTitleEn: string;
      defaultScopes: AiAgentScope[];
      defaultWeight: number;
      defaultPromptFa: string;
      defaultPromptEn: string;
    }>
  >([]);
  const [providers, setProviders] = useState<
    Record<string, { label: string; defaultBaseUrl: string; defaultModel: string; models: string[] }>
  >({});
  const [loading, setLoading] = useState(true);

  // Add / Edit Agent Form
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<AiAgentConfig['provider']>('openai');
  const [model, setModel] = useState('gpt-4o-mini');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState('');
  const [role, setRole] = useState<AiAgentRole>('risk_manager');
  const [roleTitleFa, setRoleTitleFa] = useState('مدیر ریسک و مدیریت سرمایه');
  const [roleTitleEn, setRoleTitleEn] = useState('Risk & Capital Manager');
  const [strategyPrompt, setStrategyPrompt] = useState('');
  const [scopes, setScopes] = useState<AiAgentScope[]>(['compound', 'copy_trade', 'dex_radar', 'anti_scam', 'portfolio', 'chat']);
  const [weight, setWeight] = useState(70);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Live Parallel Council Consultation Sandbox
  const [councilQuestion, setCouncilQuestion] = useState('');
  const [councilScope, setCouncilScope] = useState<AiAgentScope>('portfolio');
  const [runningCouncil, setRunningCouncil] = useState(false);
  const [councilDecision, setCouncilDecision] = useState<AiCouncilDecision | null>(null);

  const loadAgents = useCallback(async () => {
    setLoading(true);
    try {
      const [res, tel] = await Promise.all([
        api.getAiAgents(),
        api.getAiLearningTelemetry().catch(() => null),
      ]);
      setAgents(res.agents || []);
      setRealAiReady(Boolean(res.realAiReady));
      setActiveCount(res.activeRealAgentsCount || 0);
      setCanManageAi(Boolean(res.canManageAi));
      setRolePresets(res.rolePresets || []);
      setProviders(res.providers || {});
      if (tel?.telemetry) setTelemetry(tel.telemetry);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  const applyRolePreset = (targetRole: AiAgentRole) => {
    setRole(targetRole);
    const p = rolePresets.find((r) => r.role === targetRole);
    if (!p) return;
    if (!editingId) setName(isFa ? p.nameFa : p.nameEn);
    setRoleTitleFa(p.roleTitleFa);
    setRoleTitleEn(p.roleTitleEn);
    setStrategyPrompt(isFa ? p.defaultPromptFa : p.defaultPromptEn);
    setScopes(p.defaultScopes);
    setWeight(p.defaultWeight);
  };

  const handleProviderChange = (nextProv: AiAgentConfig['provider']) => {
    setProvider(nextProv);
    const meta = providers[nextProv];
    if (meta) {
      setModel(meta.defaultModel);
      setBaseUrl(meta.defaultBaseUrl);
    }
  };

  const openCreateForm = (presetRole: AiAgentRole = 'risk_manager') => {
    setEditingId(undefined);
    setApiKey('');
    setProvider('openai');
    setModel(providers.openai?.defaultModel || 'gpt-4o-mini');
    setBaseUrl(providers.openai?.defaultBaseUrl || 'https://api.openai.com/v1');
    const p = rolePresets.find((r) => r.role === presetRole);
    setRole(presetRole);
    setName(p ? (isFa ? p.nameFa : p.nameEn) : '');
    setRoleTitleFa(p?.roleTitleFa || 'تحلیلگر هوشمند');
    setRoleTitleEn(p?.roleTitleEn || 'AI Strategist');
    setStrategyPrompt(p ? (isFa ? p.defaultPromptFa : p.defaultPromptEn) : '');
    setScopes(p?.defaultScopes || ['compound', 'copy_trade', 'dex_radar', 'anti_scam', 'portfolio', 'chat']);
    setWeight(p?.defaultWeight || 65);
    setFormOpen(true);
  };

  const openEditForm = (agent: AiAgentConfig) => {
    setEditingId(agent.id);
    setName(agent.name);
    setProvider(agent.provider);
    setModel(agent.model);
    setBaseUrl(agent.baseUrl || providers[agent.provider]?.defaultBaseUrl || '');
    setApiKey(''); // Leave empty to preserve saved key unless user types a new one
    setRole(agent.role);
    setRoleTitleFa(agent.roleTitleFa);
    setRoleTitleEn(agent.roleTitleEn);
    setStrategyPrompt(agent.strategyPrompt);
    setScopes(agent.scopes);
    setWeight(agent.weight);
    setFormOpen(true);
  };

  const toggleScope = (sc: AiAgentScope) => {
    setScopes((prev) => {
      if (prev.includes(sc)) {
        return prev.length > 1 ? prev.filter((x) => x !== sc) : prev;
      }
      return [...prev, sc];
    });
  };

  const handleSaveAgent = async () => {
    if (!name.trim() || !model.trim()) {
      onToast(t(lang, 'نام ایجنت و نام مدل الزامی است.', 'Agent name and model are required.'), 'error');
      return;
    }
    if (!editingId && !apiKey.trim() && provider !== 'openai_compatible') {
      onToast(
        t(lang, 'برای اتصال واقعی هوش مصنوعی، کلید API را وارد کنید.', 'Enter an API key to connect this real AI agent.'),
        'error'
      );
      return;
    }
    setSaving(true);
    try {
      const res = await api.saveAiAgent({
        id: editingId,
        name: name.trim(),
        provider,
        model: model.trim(),
        baseUrl: baseUrl.trim() || undefined,
        apiKey: apiKey.trim() || undefined,
        role,
        roleTitleFa: roleTitleFa.trim(),
        roleTitleEn: roleTitleEn.trim(),
        strategyPrompt: strategyPrompt.trim(),
        scopes,
        weight,
        enabled: true,
      });
      setAgents(res.agents || []);
      setRealAiReady(Boolean(res.realAiReady));
      setActiveCount(res.activeRealAgentsCount || 0);
      setFormOpen(false);
      onToast(
        editingId
          ? t(lang, 'تنظیمات و پرامپت ایجنت بروزرسانی شد ✓', 'AI Agent updated ✓')
          : t(lang, 'ایجنت هوش مصنوعی جدید به شورا اضافه شد ✓', 'New AI Agent added to Council ✓'),
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAgent = async (agent: AiAgentConfig, next: boolean) => {
    setAgents((prev) => prev.map((a) => (a.id === agent.id ? { ...a, enabled: next } : a)));
    try {
      const res = await api.patchAiAgent(agent.id, { enabled: next });
      setAgents(res.agents || []);
      setRealAiReady(Boolean(res.realAiReady));
      setActiveCount(res.activeRealAgentsCount || 0);
    } catch {
      void loadAgents();
    }
  };

  const handleDeleteAgent = async (agentId: string) => {
    try {
      const res = await api.deleteAiAgent(agentId);
      setAgents(res.agents || []);
      setRealAiReady(Boolean(res.realAiReady));
      setActiveCount(res.activeRealAgentsCount || 0);
      onToast(t(lang, 'ایجنت از شورای هوش مصنوعی حذف شد.', 'AI Agent removed.'), 'info');
    } catch {
      onToast(t(lang, 'خطا در حذف ایجنت', 'Delete failed'), 'error');
    }
  };

  const handleTestAgent = async (agentId: string) => {
    setTestingId(agentId);
    try {
      const res = await api.testAiAgent(agentId);
      if (res.agents) setAgents(res.agents);
      if (res.ok) {
        onToast(
          t(lang, `اتصال واقعی برقرار شد ✓ (${res.latencyMs}ms)`, `Live connection OK ✓ (${res.latencyMs}ms)`),
          'success'
        );
      } else {
        onToast(res.error || t(lang, 'اتصال ناموفق بود', 'Connection test failed'), 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Test failed', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleRunCouncil = async () => {
    setRunningCouncil(true);
    try {
      const res = await api.runAiCouncil({
        scope: councilScope,
        question:
          councilQuestion.trim() ||
          t(
            lang,
            'با توجه به موجودی فعلی کیف‌پول و خزانه‌ها، بهترین استراتژی مدیریت سرمایه و گام بعدی من چیست؟',
            'Based on my current wallet and vault balances, what is the best capital management strategy and next step?'
          ),
      });
      setCouncilDecision(res.decision);
      onToast(
        res.decision.executionSource === 'algorithmic_fallback'
          ? t(lang, 'هیچ AI فعالی متصل نیست — پاسخ پشتیبان الگوریتمی نمایش داده شد', 'No real AI connected — showing fallback')
          : t(
              lang,
              `شورای ${res.decision.agentsSucceeded} هوش مصنوعی موازی تصمیم‌گیری کرد ✓`,
              `Parallel ${res.decision.agentsSucceeded}-AI Council deliberated ✓`
            ),
        res.decision.executionSource === 'algorithmic_fallback' ? 'info' : 'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Council run failed', 'error');
    } finally {
      setRunningCouncil(false);
    }
  };

  const providerList = Object.entries(providers);
  const currentProviderModels = providers[provider]?.models || [];

  return (
    <div className="space-y-4">
      {/* Status Banner: Transparent Real Multi-AI vs Algorithmic Fallback */}
      <div
        className={`rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3 ${
          realAiReady
            ? 'bg-gradient-to-l from-violet-500/12 via-blue-500/8 to-emerald-500/10 border-emerald-500/35'
            : 'bg-amber-500/[0.07] border-amber-500/30'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl grid place-items-center shrink-0 ${
              realAiReady
                ? 'bg-emerald-500/15 text-emerald-500'
                : 'bg-amber-500/15 text-amber-500'
            }`}
          >
            {realAiReady ? <Users className="w-5 h-5" /> : <Cpu className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-black text-main flex items-center gap-2 flex-wrap">
              <span>
                {realAiReady
                  ? t(
                      lang,
                      `شورای هوش مصنوعی واقعی فعال است (${activeCount} ایجنت موازی)`,
                      `Real Multi-AI Council Active (${activeCount} parallel agent(s))`
                    )
                  : t(
                      lang,
                      'در حال حاضر هوش مصنوعی خارجی متصل نیست (حالت پشتیبان الگوریتمی)',
                      'No External AI Connected (Algorithmic Fallback Mode)'
                    )}
              </span>
            </div>
            <p className="text-[11px] text-sub mt-0.5 leading-relaxed">
              {realAiReady
                ? t(
                    lang,
                    'مدل‌های هوش مصنوعی توسط مدیریت پلتفرم تامین شده‌اند و با حافظه اختصاصی ایزوله برای شما و یادگیری مستمر بازار کار می‌کنند.',
                    'Platform AI models are managed by Admin and operate with your isolated personal memory + continuous market learning.'
                  )
                : t(
                    lang,
                    'مدل‌های خارجی توسط مدیر پلتفرم اضافه می‌شوند؛ در این حین هوش مصنوعی خودآموز داخلی با حافظه اختصاصی شما فعال است.',
                    'External AI models are configured exclusively by the Platform Admin; meanwhile the self-learning built-in AI with isolated personal memory is active.'
                  )}
            </p>
          </div>
        </div>

        {canManageAi ? (
          <button
            type="button"
            data-testid="add-ai-agent-btn"
            onClick={() => openCreateForm('risk_manager')}
            className="btn-gold px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t(lang, 'افزودن هوش مصنوعی جدید (ادمین)', 'Add AI Agent (Admin)')}
          </button>
        ) : (
          <span className="px-3 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-black text-dim shrink-0">
            {t(lang, '🔒 افزودن مدل فقط توسط مدیر پلتفرم', '🔒 Admin-Managed AI Models')}
          </span>
        )}
      </div>

      {/* Persistent Self-Improving Market Intelligence & Isolated Per-User Memory */}
      {telemetry && (
        <div className="panel rounded-2xl p-4 border border-blue-500/25 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs sm:text-sm font-black text-main flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-500" />
              <span>
                {t(
                  lang,
                  'هوش مصنوعی خودبهبودگر و حافظه اختصاصی کاربر (ماندگار در خاموشی و ریستارت)',
                  'Self-Improving AI & Isolated Per-User Memory (Persistent Across Restarts)'
                )}
              </span>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[11px] font-black num">
              {t(lang, `ضریب هوش بازار: ${telemetry.global.intelligenceScore}/100`, `Market IQ: ${telemetry.global.intelligenceScore}/100`)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="p-2.5 rounded-xl surface-soft border hairline">
              <div className="text-[10px] text-dim">{t(lang, 'ساعات فعالیت یادگیری', 'Accumulated Learning')}</div>
              <div className="text-xs font-black text-main num mt-0.5">{telemetry.global.totalActiveBotHours}h ({telemetry.global.evolutionCycles} {t(lang, 'چرخه', 'cycles')})</div>
            </div>
            <div className="p-2.5 rounded-xl surface-soft border hairline">
              <div className="text-[10px] text-dim">{t(lang, 'رصد بازار / معامله', 'Market Scans / Trades')}</div>
              <div className="text-xs font-black text-main num mt-0.5">{telemetry.global.totalMarketScans} / {telemetry.global.totalTradesLearned}</div>
            </div>
            <div className="p-2.5 rounded-xl surface-soft border hairline">
              <div className="text-[10px] text-dim">{t(lang, 'حافظه ایزوله شما', 'Your Isolated Memory')}</div>
              <div className="text-xs font-black text-blue-500 num mt-0.5">
                {telemetry.userMemory.factsFa.length} {t(lang, 'نکته', 'facts')} · {telemetry.userMemory.interactionCount} {t(lang, 'گفتگو', 'chats')}
              </div>
            </div>
            <div className="p-2.5 rounded-xl surface-soft border hairline">
              <div className="text-[10px] text-dim">{t(lang, 'نرخ برد شخصی شما', 'Your Win Rate')}</div>
              <div className="text-xs font-black text-emerald-500 num mt-0.5">{telemetry.userMemory.personalWinRatePct}% ({telemetry.userMemory.tradesAnalyzed})</div>
            </div>
          </div>

          {telemetry.global.recentLessons[0] && (
            <div className="text-[11px] text-sub bg-[var(--bg-muted)]/60 rounded-xl px-3 py-2">
              <strong className="text-main">{t(lang, 'آخرین درس آموخته‌شده از بازار:', 'Latest Market Lesson:')}</strong>{' '}
              {isFa ? telemetry.global.recentLessons[0].lessonFa : telemetry.global.recentLessons[0].lessonEn}
            </div>
          )}

          {telemetry.userMemory.factsFa.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t hairline">
              <div className="text-[10.5px] text-dim truncate max-w-xl">
                {t(lang, 'ترجیح ثبت‌شده:', 'Saved Preference:')} {isFa ? telemetry.userMemory.factsFa[0] : telemetry.userMemory.factsEn[0] || telemetry.userMemory.factsFa[0]}
              </div>
              <button
                type="button"
                onClick={() =>
                  void api.clearUserAiMemory().then(() => {
                    onToast(t(lang, 'حافظه شخصی شما پاک شد (دانش بازار محفوظ است).', 'Your personal memory cleared.'), 'info');
                    void loadAgents();
                  })
                }
                className="text-[10px] font-black text-rose-500 hover:underline cursor-pointer"
              >
                {t(lang, 'پاکسازی حافظه شخصی من', 'Reset My Personal Memory')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Quick Role Template Launchers (Admin Only) */}
      {canManageAi && !formOpen && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-black text-dim px-1">
            {t(lang, 'افزودن سریع با نقش و استراتژی آماده:', 'Quick-Add with Role & Strategy Template:')}
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
            {rolePresets.map((rp) => (
              <button
                key={rp.role}
                type="button"
                onClick={() => openCreateForm(rp.role)}
                className="px-2.5 py-2 sm:py-1.5 rounded-xl surface-soft border hairline hover:border-blue-500/45 text-[11px] font-bold text-main inline-flex items-center justify-center sm:justify-start gap-1.5 transition cursor-pointer min-w-0"
              >
                <Sparkles className="w-3 h-3 text-violet-500 shrink-0" />
                <span className="truncate">{isFa ? rp.nameFa : rp.nameEn}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Add / Edit AI Agent Form (Admin Only) */}
      {canManageAi && formOpen && (
        <div className="panel rounded-2xl border border-blue-500/35 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2 border-b hairline">
            <div className="text-xs sm:text-sm font-black text-main flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-blue-500" />
              {editingId
                ? t(lang, 'ویرایش نقش، پرامپت و مدل ایجنت', 'Edit AI Agent Role & Strategy Prompt')
                : t(lang, 'ساخت ایجنت هوش مصنوعی جدید برای کار موازی', 'Create Parallel AI Council Agent')}
            </div>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1.5 rounded-lg surface-soft text-sub hover:text-main cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-bold text-sub block mb-1">
                {t(lang, 'نام ایجنت (مثلاً: کارآگاه ضداسکم کلود)', 'Agent Name')}
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t(lang, 'مدیر ریسک GPT', 'GPT Risk Manager')}
                className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-xs font-bold text-main outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-sub block mb-1">
                {t(lang, 'قالب نقش (Role Preset)', 'Role Template')}
              </label>
              <CustomSelect
                size="sm"
                value={role}
                onChange={(v) => applyRolePreset(v as AiAgentRole)}
                options={rolePresets.map((rp) => ({
                  value: rp.role,
                  label: isFa ? rp.roleTitleFa : rp.roleTitleEn,
                }))}
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-sub block mb-1">
                {t(lang, 'ارائه‌دهنده هوش مصنوعی (Provider)', 'AI Provider')}
              </label>
              <CustomSelect
                size="sm"
                value={provider}
                onChange={(v) => handleProviderChange(v as AiAgentConfig['provider'])}
                options={
                  providerList.length > 0
                    ? providerList.map(([id, meta]) => ({ value: id, label: meta.label }))
                    : [
                        { value: 'openai', label: 'OpenAI (GPT)' },
                        { value: 'anthropic', label: 'Anthropic (Claude)' },
                        { value: 'gemini', label: 'Google Gemini' },
                        { value: 'deepseek', label: 'DeepSeek' },
                        { value: 'openrouter', label: 'OpenRouter' },
                        { value: 'groq', label: 'Groq' },
                        { value: 'xai', label: 'xAI (Grok)' },
                        { value: 'openai_compatible', label: 'Custom OpenAI-Compatible' },
                      ]
                }
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-sub block mb-1">
                {t(lang, 'نام مدل (Model ID)', 'Model ID')}
              </label>
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                dir="ltr"
                list="ai-model-suggestions"
                placeholder="gpt-4o-mini / claude-3-5-sonnet-latest / gemini-2.0-flash"
                className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-xs font-mono text-main outline-none focus:border-blue-500"
              />
              <datalist id="ai-model-suggestions">
                {currentProviderModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="text-[11px] font-bold text-sub block mb-1">
                {t(
                  lang,
                  editingId ? 'کلید API (خالی بگذارید تا کلید فعلی حفظ شود)' : 'کلید API (API Key)',
                  editingId ? 'API Key (leave blank to keep saved key)' : 'API Key'
                )}
              </label>
              <input
                type="password"
                dir="ltr"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-... / AIza... / sk-ant-..."
                className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-xs font-mono text-main outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-sub block mb-1">
                {t(lang, 'آدرس Endpoint (اختیاری / برای Ollama یا Proxy)', 'Base URL (Optional / Custom Gateway)')}
              </label>
              <input
                dir="ltr"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-xs font-mono text-main outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Custom Role & Strategy Prompt */}
          <div>
            <label className="text-[11px] font-black text-main block mb-1">
              {t(
                lang,
                'پرامپت نقش و استراتژی اختصاصی این هوش مصنوعی (دستورالعمل تصمیم‌گیری):',
                'Custom Role & Strategy Prompt (Mandate for this AI Agent):'
              )}
            </label>
            <textarea
              rows={3}
              value={strategyPrompt}
              onChange={(e) => setStrategyPrompt(e.target.value)}
              placeholder={t(
                lang,
                'مثال: نقش تو مدیر ریسک است. فقط زمانی اجازه ورود بده که نقدینگی بالای ۵۰ هزار دلار باشد و بیش از ۲۰٪ کل موجودی درگیر نشود...',
                'Example: Act as Chief Risk Manager. Reject any trade below $50k liquidity and cap allocation under 20%...'
              )}
              className="w-full p-3 rounded-xl surface-soft border hairline text-xs leading-relaxed text-main outline-none focus:border-blue-500"
            />
          </div>

          {/* Active Scopes + Voting Weight */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-[11px] font-bold text-sub">
                {t(lang, 'بخش‌هایی که این هوش مصنوعی مشارکت می‌کند:', 'Active Modules (Parallel Collaboration):')}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SCOPE_OPTIONS.map((sc) => {
                  const active = scopes.includes(sc.id);
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => toggleScope(sc.id)}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black transition cursor-pointer ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'surface-soft text-sub border hairline'
                      }`}
                    >
                      {isFa ? sc.fa : sc.en}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="min-w-[140px]">
              <label className="text-[11px] font-bold text-sub block mb-1">
                {t(lang, `وزن رأی در اجماع: ${weight}`, `Consensus Weight: ${weight}`)}
              </label>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={weight}
                onChange={(e) => setWeight(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t hairline">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-3.5 py-2 rounded-xl surface-soft text-xs font-bold text-sub cursor-pointer"
            >
              {t(lang, 'انصراف', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAgent()}
              className="btn-gold px-5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              {t(lang, 'ذخیره ایجنت در شورا', 'Save Agent')}
            </button>
          </div>
        </div>
      )}

      {/* Configured AI Agents Grid */}
      {loading ? (
        <div className="py-6 text-center text-xs text-dim">
          <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1 text-blue-500" />
          {t(lang, 'در حال بارگذاری شورای هوش مصنوعی...', 'Loading AI Council...')}
        </div>
      ) : agents.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {agents.map((ag) => (
            <div
              key={ag.id}
              className={`rounded-2xl border p-3.5 space-y-2.5 transition ${
                ag.enabled
                  ? 'panel border-blue-500/30'
                  : 'surface-soft border-[var(--border-subtle)] opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs sm:text-sm font-black text-main truncate">{ag.name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-violet-500/15 text-violet-700 dark:text-violet-300">
                      {isFa ? ag.roleTitleFa : ag.roleTitleEn}
                    </span>
                  </div>
                  <div className="text-[10.5px] font-mono text-dim mt-0.5 flex items-center gap-2 flex-wrap" dir="ltr">
                    <span>{ag.provider}</span>
                    <span>·</span>
                    <span>{ag.model}</span>
                    {ag.apiKeyMasked && <span>· {ag.apiKeyMasked}</span>}
                  </div>
                </div>
                {canManageAi && (
                  <IosSwitch
                    checked={ag.enabled}
                    onChange={(v) => void handleToggleAgent(ag, v)}
                    accent="emerald"
                    size="sm"
                    ariaLabel={`Toggle ${ag.name}`}
                  />
                )}
              </div>

              <p className="text-[11px] text-sub leading-relaxed bg-[var(--bg-muted)]/60 rounded-xl px-2.5 py-2 line-clamp-3">
                {ag.strategyPrompt}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <div className="flex flex-wrap gap-1">
                  {ag.scopes.map((sc) => {
                    const meta = SCOPE_OPTIONS.find((s) => s.id === sc);
                    return (
                      <span key={sc} className="px-1.5 py-0.5 rounded-md surface-soft font-bold text-dim">
                        {meta ? (isFa ? meta.fa : meta.en) : sc}
                      </span>
                    );
                  })}
                  <span className="px-1.5 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-sky-300 font-black">
                    W:{ag.weight}
                  </span>
                </div>

                {ag.lastTestOk !== undefined && (
                  <span
                    className={`font-black ${ag.lastTestOk ? 'text-emerald-500' : 'text-rose-500'}`}
                  >
                    {ag.lastTestOk ? `✓ ${ag.lastLatencyMs}ms` : '✗ Error'}
                  </span>
                )}
              </div>

              {canManageAi && (
                <div className="flex items-center gap-1.5 pt-1.5 border-t hairline">
                  <button
                    type="button"
                    disabled={testingId === ag.id}
                    onClick={() => void handleTestAgent(ag.id)}
                    className="flex-1 py-1.5 px-2.5 rounded-xl bg-emerald-500/12 hover:bg-emerald-600 hover:text-white text-emerald-700 dark:text-emerald-300 text-[10.5px] font-black inline-flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    {testingId === ag.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wifi className="w-3 h-3" />}
                    {t(lang, 'تست اتصال زنده', 'Live Ping')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(ag)}
                    className="px-2.5 py-1.5 rounded-xl surface-soft hover:border-blue-500/40 border hairline text-main text-[10.5px] font-black inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    {t(lang, 'ویرایش پرامپت', 'Edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAgent(ag.id)}
                    className="p-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-600 hover:text-white text-rose-500 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : null}

      {/* Live Parallel Multi-AI Council Deliberation Box */}
      <div className="panel rounded-2xl border hairline p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div className="text-xs sm:text-sm font-black text-main flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5 text-violet-500 shrink-0" />
              {t(lang, 'اجرای آزمایشی نشست موازی شورای هوش مصنوعی', 'Run Live Parallel Multi-AI Deliberation')}
            </div>
            <p className="text-[11px] text-sub mt-0.5">
              {t(
                lang,
                'یک سوال یا سناریوی معاملاتی بنویسید تا همه هوش مصنوعی‌های فعال همزمان (موازی) طبق نقش و پرامپت خودشان نظر بدهند و اجماع بگیرند.',
                'Ask any capital/trading question — all active AI agents run simultaneously in parallel and synthesize a consensus.'
              )}
            </p>
          </div>
          <CustomSelect
            size="sm"
            className="w-full sm:w-auto shrink-0"
            value={councilScope}
            onChange={(v) => setCouncilScope(v as AiAgentScope)}
            options={SCOPE_OPTIONS.map((s) => ({ value: s.id, label: isFa ? s.fa : s.en }))}
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={councilQuestion}
            onChange={(e) => setCouncilQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRunCouncil();
            }}
            placeholder={t(
              lang,
              'مثلاً: با موجودی فعلی چقدر به سود مرکب و کپی‌ترید اختصاص دهم و چه ریسکی بگیرم؟',
              'e.g. How should I split my current balance across Compound & Copy-Trade?'
            )}
            className="flex-1 min-w-0 px-3 py-2.5 sm:py-2 rounded-xl surface-soft border hairline text-xs text-main outline-none focus:border-violet-500"
          />
          <button
            type="button"
            disabled={runningCouncil}
            onClick={() => void handleRunCouncil()}
            className="btn-gold px-4 py-2.5 sm:py-2 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60 w-full sm:w-auto"
          >
            {runningCouncil ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {runningCouncil ? t(lang, 'در حال مشورت...', 'Running...') : t(lang, 'اجرای موازی شورا', 'Run Council')}
          </button>
        </div>

        {councilDecision && <AiCouncilVerdictCard decision={councilDecision} />}
      </div>
    </div>
  );
};
