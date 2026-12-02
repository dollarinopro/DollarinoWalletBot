import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Brain,
  CheckCircle2,
  Cpu,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Lang } from '../../i18n';
import { platformApi } from '../../lib/platformApi';

type MonitorData = Awaited<ReturnType<typeof platformApi.admin.getMonitor>>;

export function AdminAiMonitorTab({
  lang,
  onNotify,
}: {
  lang: Lang;
  onNotify: (msg: string, ok?: boolean) => void;
}) {
  const isFa = lang === 'fa';
  const [monitor, setMonitor] = useState<MonitorData | null>(null);
  const [agents, setAgents] = useState<any[]>([]);
  const [providers, setProviders] = useState<any[]>([]);
  const [rolePresets, setRolePresets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modeFilter, setModeFilter] = useState<'all' | 'demo' | 'live'>('all');

  // Add AI Model form
  const [showAddAi, setShowAddAi] = useState(false);
  const [aiName, setAiName] = useState('');
  const [aiProvider, setAiProvider] = useState('openai');
  const [aiModel, setAiModel] = useState('gpt-4o-mini');
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiBaseUrl, setAiBaseUrl] = useState('');
  const [aiRole, setAiRole] = useState('risk_officer');
  const [aiWeight, setAiWeight] = useState('60');
  const [aiPrompt, setAiPrompt] = useState('');
  const [savingAi, setSavingAi] = useState(false);

  // Quick Token Security Scan & Global Shield Manager
  const [scanChain, setScanChain] = useState('solana');
  const [scanAddress, setScanAddress] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanReport, setScanReport] = useState<any>(null);
  const [shieldData, setShieldData] = useState<Awaited<ReturnType<typeof platformApi.admin.getGlobalShield>> | null>(null);
  const [shieldFloorDraft, setShieldFloorDraft] = useState('45');
  const [banChain, setBanChain] = useState('solana');
  const [banAddress, setBanAddress] = useState('');
  const [banSymbol, setBanSymbol] = useState('');
  const [banReason, setBanReason] = useState('');
  const [savingShield, setSavingShield] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [monRes, aiRes, shRes] = await Promise.all([
        platformApi.admin.getMonitor(),
        platformApi.admin.getAiModels(),
        platformApi.admin.getGlobalShield().catch(() => null),
      ]);
      setMonitor(monRes);
      setAgents(aiRes.agents || []);
      setProviders(aiRes.providers || []);
      setRolePresets(aiRes.rolePresets || []);
      if (shRes) {
        setShieldData(shRes);
        setShieldFloorDraft(String(shRes.globalMinSafetyFloor ?? 45));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load monitor', false);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredPositions = useMemo(() => {
    const list = monitor?.openPositions || [];
    if (modeFilter === 'all') return list;
    return list.filter((p) => p.mode === modeFilter);
  }, [monitor?.openPositions, modeFilter]);

  const filteredRules = useMemo(() => {
    const list = monitor?.activeRules || [];
    if (modeFilter === 'all') return list;
    return list.filter((r) => r.mode === modeFilter);
  }, [monitor?.activeRules, modeFilter]);

  const handleSaveAiModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiName.trim() || !aiModel.trim()) {
      onNotify(isFa ? 'نام ایجنت و شناسه مدل را وارد کنید.' : 'Agent name and model ID required.', false);
      return;
    }
    setSavingAi(true);
    try {
      const res = await platformApi.admin.saveAiModel({
        name: aiName.trim(),
        provider: aiProvider,
        model: aiModel.trim(),
        apiKey: aiApiKey.trim() || undefined,
        baseUrl: aiBaseUrl.trim() || undefined,
        role: aiRole,
        weight: Number(aiWeight || 50),
        strategyPrompt: aiPrompt.trim() || undefined,
        enabled: true,
      });
      setAgents(res.agents || []);
      setAiName('');
      setAiApiKey('');
      setAiPrompt('');
      setShowAddAi(false);
      onNotify(isFa ? 'مدل هوش مصنوعی در شورای مرکزی ذخیره شد ✓' : 'AI model added to central council ✓', true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save AI failed', false);
    } finally {
      setSavingAi(false);
    }
  };

  const handleToggleAi = async (agent: any) => {
    try {
      const res = await platformApi.admin.patchAiModel(agent.id, { enabled: !agent.enabled });
      setAgents(res.agents || []);
      onNotify(isFa ? 'وضعیت مدل تغییر کرد.' : 'Model toggled.', true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed', false);
    }
  };

  const handleDeleteAi = async (id: string) => {
    try {
      const res = await platformApi.admin.deleteAiModel(id);
      setAgents(res.agents || []);
      onNotify(isFa ? 'مدل حذف شد.' : 'Model deleted.', true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed', false);
    }
  };

  const handleForceClose = async (walletAddress: string, positionId: string, symbol: string) => {
    try {
      await platformApi.admin.forceClosePosition(walletAddress, positionId);
      onNotify(isFa ? `پوزیشن ${symbol} با دستور مدیر بسته شد ✓` : `Closed ${symbol} ✓`, true);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Close failed', false);
    }
  };

  const handleGlobalKillSwitch = async () => {
    try {
      const res = await platformApi.admin.globalKillSwitch();
      onNotify(
        isFa
          ? `توقف اضطراری کل سایت انجام شد (${res.pausedRules} ربات متوقف)`
          : `Global Kill Switch executed (${res.pausedRules} bots paused)`,
        true
      );
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Kill switch failed', false);
    }
  };

  const handleSecurityScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanAddress.trim()) return;
    setScanning(true);
    try {
      const res = await platformApi.admin.securityScan(scanChain, scanAddress.trim());
      setScanReport(res.report);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Scan failed', false);
    } finally {
      setScanning(false);
    }
  };

  const chainEntries = Object.entries(monitor?.aiGlobal?.chainCalibration || {});

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="tg-card p-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-violet-500" />
          <span className="text-xs font-black">
            {isFa ? 'مانیتورینگ زنده ربات‌ها، شورای هوش مصنوعی و سپر امنیتی' : 'Live Bots, Multi-AI Council & Security Shield'}
          </span>
          {monitor && (
            <span className="px-2 py-0.5 rounded-full surface-soft text-[10px] font-bold text-dim num">
              {monitor.walletsScanned} {isFa ? 'کیف‌پول پایش‌شده' : 'wallets'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="px-2.5 py-1.5 rounded-xl surface-soft border border-[var(--glass-border)] text-[11px] font-black flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isFa ? 'بروزرسانی زنده' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleGlobalKillSwitch()}
            className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[11px] font-black flex items-center gap-1 cursor-pointer"
          >
            <ShieldOff className="w-3.5 h-3.5" />
            <span>{isFa ? 'توقف اضطراری کل سایت' : 'Global Kill Switch'}</span>
          </button>
        </div>
      </div>

      {/* 1. Central Multi-AI Council Manager (Admin/Owner Only) */}
      <div className="tg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-500" />
              <span>{isFa ? 'شورای مرکزی چند هوش مصنوعی (Multi-AI Council)' : 'Central Multi-AI Council Models'}</span>
            </h3>
            <p className="text-[11px] text-dim">
              {isFa
                ? 'مدل‌ها و کلیدهای API این بخش کل پلتفرم را تغذیه می‌کنند (کاربران عادی هرگز دسترسی تغییر ندارند).'
                : 'Central AI models & API keys serving all platform users (restricted strictly to Admin/Owner).'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddAi((v) => !v)}
            className="px-3 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddAi ? (isFa ? 'بستن فرم' : 'Close') : isFa ? 'افزودن مدل AI' : 'Add AI Model'}</span>
          </button>
        </div>

        {showAddAi && (
          <form onSubmit={handleSaveAiModel} className="p-3 rounded-xl surface-soft border border-[var(--glass-border)] space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={aiName}
                onChange={(e) => setAiName(e.target.value)}
                placeholder={isFa ? 'نام ایجنت (مثلاً: شکارچی جم)' : 'Agent Name'}
                className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
              />
              <select
                value={aiProvider}
                onChange={(e) => {
                  const p = e.target.value;
                  setAiProvider(p);
                  const found = providers.find((x: any) => x.provider === p);
                  if (found?.defaultModel) setAiModel(found.defaultModel);
                }}
                className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
              >
                {providers.length > 0 ? (
                  providers.map((p: any) => (
                    <option key={p.provider} value={p.provider}>
                      {p.label}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic Claude</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="deepseek">DeepSeek</option>
                    <option value="openrouter">OpenRouter</option>
                    <option value="custom">Custom OpenAI-Compatible</option>
                  </>
                )}
              </select>
              <input
                type="text"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                placeholder="gpt-4o-mini / claude-3-5-sonnet..."
                dir="ltr"
                className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="password"
                value={aiApiKey}
                onChange={(e) => setAiApiKey(e.target.value)}
                placeholder={isFa ? 'کلید API اختصاصی مدل...' : 'API Key (sk-...)'}
                dir="ltr"
                className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
              />
              <select
                value={aiRole}
                onChange={(e) => setAiRole(e.target.value)}
                className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
              >
                {rolePresets.length > 0 ? (
                  rolePresets.map((rp: any) => (
                    <option key={rp.role} value={rp.role}>
                      {isFa ? rp.titleFa : rp.titleEn}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="risk_officer">Risk Officer</option>
                    <option value="alpha_hunter">Alpha Hunter</option>
                    <option value="anti_scam_auditor">Anti-Scam Auditor</option>
                    <option value="custom">Custom Strategist</option>
                  </>
                )}
              </select>
              <input
                type="number"
                value={aiWeight}
                onChange={(e) => setAiWeight(e.target.value)}
                min={1}
                max={100}
                placeholder={isFa ? 'وزن رأی (1-100)' : 'Vote weight (1-100)'}
                className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs num"
              />
            </div>

            {aiProvider === 'custom' && (
              <input
                type="text"
                value={aiBaseUrl}
                onChange={(e) => setAiBaseUrl(e.target.value)}
                placeholder="https://api.example.com/v1"
                dir="ltr"
                className="w-full px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
              />
            )}

            <textarea
              rows={2}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder={isFa ? 'پرامپت استراتژی اختصاصی این ایجنت (اختیاری)...' : 'Custom strategy prompt (optional)...'}
              className="w-full px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />

            <button
              type="submit"
              disabled={savingAi}
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black cursor-pointer"
            >
              {savingAi ? (isFa ? 'در حال ذخیره...' : 'Saving...') : isFa ? 'ثبت در شورای هوش مصنوعی' : 'Save AI Agent'}
            </button>
          </form>
        )}

        {agents.length === 0 ? (
          <div className="p-3 rounded-xl surface-soft border border-[var(--glass-border)] text-xs text-dim">
            {isFa
              ? 'هنوز مدل خارجی اضافه نشده است — در حال حاضر موتور هوشمند داخلی (Built-in Adaptive AI) سرویس‌دهی می‌کند.'
              : 'No external AI keys configured yet — Built-in Adaptive AI is serving requests.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {agents.map((a) => (
              <div key={a.id} className="p-3 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-black">{a.name}</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-500 text-[9px] font-black uppercase">
                      {a.provider}/{a.model}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${a.hasApiKey ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}`}>
                      {a.hasApiKey ? (a.apiKeyMasked || 'API SET') : (isFa ? 'بدون کلید' : 'No Key')}
                    </span>
                  </div>
                  <div className="text-[10px] text-dim">
                    {isFa ? a.roleTitleFa : a.roleTitleEn} • {isFa ? `وزن رأی: ${a.weight}` : `Weight: ${a.weight}`}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleAi(a)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                      a.enabled ? 'bg-emerald-500/15 text-emerald-500' : 'surface-soft text-dim'
                    }`}
                  >
                    {a.enabled ? (isFa ? 'فعال' : 'ON') : (isFa ? 'خاموش' : 'OFF')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAi(a.id)}
                    className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Self-Improving AI Chain Calibration & Recent Lessons */}
      {monitor?.aiGlobal && (
        <div className="tg-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs font-black flex items-center gap-2 text-violet-500">
              <Brain className="w-4 h-4" />
              <span>{isFa ? 'کالیبراسیون یادگیری شبکه‌ها و آخرین درس‌های AI' : 'AI Chain Calibration & Recent Lessons'}</span>
            </div>
            <span className="text-[11px] font-black num">
              IQ {Number(monitor.aiGlobal.iqScore ?? monitor.aiGlobal.intelligenceScore ?? 10).toFixed(2)} • {monitor.aiGlobal.tokensTracked ?? 0}{' '}
              {isFa ? 'توکن در حافظه' : 'tokens tracked'}
            </span>
          </div>

          {chainEntries.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {chainEntries.map(([chain, stat]) => {
                const trades = Number(stat?.trades || 0);
                const wins = Number(stat?.wins || 0);
                const wr = trades > 0 ? Math.round((wins / trades) * 100) : 0;
                const sl = Number(stat?.recommendedSlPct ?? 18);
                const tp1 = Number(stat?.recommendedTp1Pct ?? 45);
                return (
                  <div key={chain} className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] text-[11px] space-y-0.5">
                    <div className="font-black uppercase text-blue-500">{chain}</div>
                    <div className="num font-bold">
                      {trades} {isFa ? 'ترید' : 'trades'} ({wr}%)
                    </div>
                    <div className="text-[10px] text-dim num">
                      SL {sl.toFixed(0)}% • TP1 {tp1.toFixed(0)}%
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {monitor.aiGlobal.recentLessons.length > 0 && (
            <div className="space-y-1 max-h-44 overflow-y-auto">
              {monitor.aiGlobal.recentLessons.slice(0, 8).map((ls) => (
                <div key={ls.id} className="px-3 py-1.5 rounded-xl surface-soft border border-[var(--glass-border)] text-[11px] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                    <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-500 text-[9px] font-black uppercase shrink-0">
                      {ls.chain || ls.category}
                    </span>
                    <span className="text-dim truncate">{isFa ? ls.lessonFa : ls.lessonEn}</span>
                  </div>
                  <span className="font-black num shrink-0 text-emerald-500">
                    +{Number(ls.impactWeight || 1).toFixed(1)}w
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. Live Platform Open Positions & Active Copy Rules */}
      <div className="tg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-black flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-500" />
            <span>
              {isFa
                ? `پوزیشن‌های باز (${filteredPositions.length}) و قوانین ربات فعال (${filteredRules.length})`
                : `Open Positions (${filteredPositions.length}) & Active Bots (${filteredRules.length})`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {(['all', 'demo', 'live'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModeFilter(m)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase cursor-pointer ${
                  modeFilter === m ? 'bg-blue-500 text-white' : 'surface-soft text-sub'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Open Positions */}
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            <div className="text-[11px] font-black text-dim">{isFa ? 'پوزیشن‌های باز کل پلتفرم' : 'Platform Open Positions'}</div>
            {filteredPositions.length === 0 ? (
              <p className="text-xs text-dim">{isFa ? 'هیچ پوزیشن بازی وجود ندارد.' : 'No open positions.'}</p>
            ) : (
              filteredPositions.map((p) => (
                <div key={p.id} className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-black">{p.tokenSymbol}</span>
                      <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-500 text-[9px] uppercase font-black">{p.chain}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[9px] uppercase font-black ${p.mode === 'live' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}`}>
                        {p.mode}
                      </span>
                    </div>
                    <div className="text-[10px] text-dim num truncate" dir="ltr">
                      {p.walletAddress.slice(0, 10)}... • ${Number(p.initialAmountUsd || 0).toFixed(0)} •{' '}
                      <span className={Number(p.unrealizedPnlUsd || 0) >= 0 ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                        {Number(p.unrealizedPnlUsd || 0) >= 0 ? '+' : ''}${Number(p.unrealizedPnlUsd || 0).toFixed(2)} ({Number(p.unrealizedPnlPct || 0).toFixed(1)}%)
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleForceClose(p.walletAddress, p.id, p.tokenSymbol)}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-500 text-[10px] font-black shrink-0 cursor-pointer"
                  >
                    {isFa ? 'بستن فوری' : 'Force Close'}
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Active Copy Rules */}
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            <div className="text-[11px] font-black text-dim">{isFa ? 'ربات‌های کپی‌ترید فعال' : 'Active Copy Bots'}</div>
            {filteredRules.length === 0 ? (
              <p className="text-xs text-dim">{isFa ? 'ربات فعالی یافت نشد.' : 'No active bots.'}</p>
            ) : (
              filteredRules.map((r) => (
                <div key={r.id} className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Bot className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span className="font-black truncate">{r.traderName}</span>
                      <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-500 text-[9px] uppercase font-black">{r.chain}</span>
                    </div>
                    <div className="text-[10px] text-dim num truncate" dir="ltr">
                      {r.walletAddress.slice(0, 12)}... • ${Number(r.allocatedBudgetUsd || 0).toFixed(0)} • {(r.mode || 'demo').toUpperCase()}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[9px] font-black uppercase">
                    ACTIVE
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* 4. Quick Anti-Scam Token Security Check */}
      <div className="tg-card p-4 space-y-2.5">
        <div className="text-xs font-black flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <span>{isFa ? 'اسکنر سریع امنیت قرارداد توکن (Anti-Scam Check)' : 'Quick Anti-Scam Token Security Check'}</span>
        </div>
        <form onSubmit={handleSecurityScan} className="flex flex-wrap items-center gap-2">
          <select
            value={scanChain}
            onChange={(e) => setScanChain(e.target.value)}
            className="px-2.5 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-bold"
          >
            <option value="solana">Solana</option>
            <option value="bsc">BNB Chain</option>
            <option value="ethereum">Ethereum</option>
            <option value="base">Base</option>
            <option value="arbitrum">Arbitrum</option>
            <option value="tron">TRON</option>
          </select>
          <input
            type="text"
            value={scanAddress}
            onChange={(e) => setScanAddress(e.target.value)}
            placeholder={isFa ? 'آدرس قرارداد یا مینت توکن...' : 'Token contract / mint address...'}
            dir="ltr"
            className="flex-1 min-w-[200px] px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs num"
          />
          <button
            type="submit"
            disabled={scanning || !scanAddress.trim()}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-black cursor-pointer"
          >
            {scanning ? (isFa ? 'در حال اسکن...' : 'Scanning...') : isFa ? 'بررسی امنیتی' : 'Scan Token'}
          </button>
        </form>
        {scanReport && (
          <div className="p-3 rounded-xl surface-soft border border-[var(--glass-border)] text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-black">
                {scanReport.verdict || scanReport.riskLevel || 'SCANNED'} • Score: {scanReport.safetyScore ?? scanReport.score ?? '--'}/100
              </span>
              <span className="text-[11px] text-dim">
                {scanReport.isHoneypot ? '⚠️ HONEYPOT' : '✓ Not Honeypot'}
              </span>
            </div>
            {Array.isArray(scanReport.warnings) && scanReport.warnings.length > 0 && (
              <div className="text-[11px] text-amber-500">
                {scanReport.warnings.slice(0, 4).join(' • ')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. Global Pre-Trade Security Shield Governance & Blacklist */}
      <div className="tg-card p-4 space-y-3 border border-rose-500/25">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-black flex items-center gap-2 text-rose-500 dark:text-rose-300">
            <ShieldOff className="w-4 h-4" />
            <span>{isFa ? 'مدیریت سراسری سپر امنیتی ضداسکم (Global Pre-Trade Shield)' : 'Global Pre-Trade Security Shield Governance'}</span>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-black num">
            <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-sky-300">
              {isFa ? `اسکن‌ها: ${shieldData?.totalScans ?? 0}` : `Scans: ${shieldData?.totalScans ?? 0}`}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300">
              {isFa ? `مسدودشده: ${shieldData?.totalBlocked ?? 0}` : `Blocked: ${shieldData?.totalBlocked ?? 0}`}
            </span>
          </div>
        </div>

        {/* Global Min Safety Score Floor */}
        <div className="p-3 rounded-xl surface-soft border border-[var(--glass-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-black">
              {isFa ? 'کف اجباری امتیاز سپر امنیتی کل پلتفرم' : 'Platform-Wide Minimum Safety Score Floor'}
            </div>
            <div className="text-[11px] text-dim">
              {isFa
                ? 'هیچ ربات یا سواپی اجازه ورود به توکن‌های زیر این امتیاز را در کل سایت نخواهد داشت.'
                : 'Blocks all bots and swaps across the platform from entering tokens below this score.'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={95}
              value={shieldFloorDraft}
              onChange={(e) => setShieldFloorDraft(e.target.value)}
              className="w-20 px-2.5 py-1.5 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-black num text-center"
            />
            <button
              type="button"
              disabled={savingShield}
              onClick={async () => {
                setSavingShield(true);
                try {
                  const res = (await platformApi.admin.setGlobalShieldFloor(Number(shieldFloorDraft || 45))) as any;
                  setShieldData(res);
                  onNotify(isFa ? `کف امتیاز سپر سراسری روی ${shieldFloorDraft} تنظیم شد ✓` : 'Global shield floor updated ✓', true);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Failed', false);
                } finally {
                  setSavingShield(false);
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-black cursor-pointer"
            >
              {isFa ? 'ذخیره کف سپر' : 'Save Floor'}
            </button>
          </div>
        </div>

        {/* Add Token to Global Platform Blacklist */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!banAddress.trim()) return;
            setSavingShield(true);
            try {
              const res = (await platformApi.admin.addGlobalBlacklist({
                chain: banChain,
                tokenAddress: banAddress.trim(),
                tokenSymbol: banSymbol.trim() || undefined,
                reason: banReason.trim() || undefined,
              })) as any;
              setShieldData(res);
              setBanAddress('');
              setBanSymbol('');
              setBanReason('');
              onNotify(isFa ? 'توکن در لیست سیاه سراسری کل پلتفرم مسدود شد ✓' : 'Token added to global blacklist ✓', true);
            } catch (err) {
              onNotify(err instanceof Error ? err.message : 'Failed', false);
            } finally {
              setSavingShield(false);
            }
          }}
          className="grid grid-cols-1 sm:grid-cols-5 gap-2"
        >
          <select
            value={banChain}
            onChange={(e) => setBanChain(e.target.value)}
            className="px-2.5 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-bold"
          >
            <option value="solana">Solana</option>
            <option value="bsc">BNB Chain</option>
            <option value="ethereum">Ethereum</option>
            <option value="base">Base</option>
            <option value="arbitrum">Arbitrum</option>
            <option value="tron">TRON</option>
          </select>
          <input
            type="text"
            value={banAddress}
            onChange={(e) => setBanAddress(e.target.value)}
            placeholder={isFa ? 'آدرس قرارداد برای مسدودیت سراسری...' : 'Contract address to ban globally...'}
            dir="ltr"
            required
            className="sm:col-span-2 px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs num"
          />
          <input
            type="text"
            value={banSymbol}
            onChange={(e) => setBanSymbol(e.target.value)}
            placeholder={isFa ? 'نماد (مثلاً SCAM)' : 'Symbol'}
            dir="ltr"
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <button
            type="submit"
            disabled={savingShield || !banAddress.trim()}
            className="px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-black cursor-pointer"
          >
            {isFa ? 'مسدودیت سراسری' : 'Global Ban'}
          </button>
          <input
            type="text"
            value={banReason}
            onChange={(e) => setBanReason(e.target.value)}
            placeholder={isFa ? 'دلیل مسدودسازی (اختیاری)...' : 'Ban reason (optional)...'}
            className="sm:col-span-5 px-3 py-1.5 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
        </form>

        {/* Global Blacklist + Recent Blocked Threats */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            <div className="text-[11px] font-black text-dim">
              {isFa ? `لیست سیاه سراسری (${shieldData?.globalBlacklist?.length ?? 0})` : `Global Blacklist (${shieldData?.globalBlacklist?.length ?? 0})`}
            </div>
            {!shieldData?.globalBlacklist?.length ? (
              <p className="text-xs text-dim">{isFa ? 'هیچ توکنی در لیست سیاه سراسری نیست.' : 'No global blacklisted tokens.'}</p>
            ) : (
              shieldData.globalBlacklist.map((b) => (
                <div key={`${b.chain}:${b.tokenAddress}`} className="p-2.5 rounded-xl surface-soft border border-rose-500/25 flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0">
                    <div className="font-black flex items-center gap-1.5">
                      <span className="text-rose-500">{b.tokenSymbol}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-500/15 text-[9px] uppercase">{b.chain}</span>
                    </div>
                    <div className="text-[10px] text-dim num truncate" dir="ltr">{b.tokenAddress}</div>
                    <div className="text-[10px] text-sub truncate">{b.reason}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = (await platformApi.admin.removeGlobalBlacklist(b.chain, b.tokenAddress)) as any;
                      setShieldData(res);
                      onNotify(isFa ? `${b.tokenSymbol} از لیست سیاه سراسری حذف شد.` : 'Removed from global blacklist.', true);
                    }}
                    className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            <div className="text-[11px] font-black text-dim">
              {isFa ? `آخرین مسدودسازی‌های سپر در کل سایت (${shieldData?.recentBlockedEvents?.length ?? 0})` : `Recent Shield Blocks (${shieldData?.recentBlockedEvents?.length ?? 0})`}
            </div>
            {!shieldData?.recentBlockedEvents?.length ? (
              <p className="text-xs text-dim">{isFa ? 'هنوز معامله پرخطری مسدود نشده است.' : 'No pre-trade shield blocks yet.'}</p>
            ) : (
              shieldData.recentBlockedEvents.map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] text-[11px] space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-rose-500">{ev.tokenSymbol} ({ev.chain.toUpperCase()})</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[9.5px] font-black">
                      {ev.source} · {ev.safetyScore}/100
                    </span>
                  </div>
                  <div className="text-[10px] text-sub truncate">{ev.reasons.join(' · ')}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
