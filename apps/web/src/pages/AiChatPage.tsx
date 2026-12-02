import { useEffect, useState } from 'react';
import {
  BrainCircuit,
  CheckCircle2,
  Cpu,
  Eye,
  KeyRound,
  MessageSquare,
  Plus,
  Radar,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { DedicatedAiChatSurface } from '../components/FloatingAiChat';
import { CoinIcon } from '../components/CoinIcon';
import { ConfirmTradeSheet, type PendingTradeConfirmation } from '../components/ConfirmTradeSheet';
import { SlidingSwitch } from '../components/ProDropdown';
import { SmoothSlider } from '../components/SmoothSlider';
import { apiFetch } from '../lib/api';
import type { Lang } from '../lib/i18n';
import { priceDecimalsFor } from '../lib/tpsl';
import type { DashboardPayload, NavTab, SelectableAIModel, TerminalTradeOverlay } from '../lib/types';
import { pushFloatingToast } from '../lib/toast';

type AiTab = 'chat' | 'models';

interface UserAiConnRow {
  id: string;
  provider: 'deepseek' | 'anthropic' | 'openai' | 'gemini' | 'openai_compatible';
  label: string;
  model: string;
  base_url: string | null;
  is_active: number;
  api_key_masked: string;
  calls_today: number;
  daily_call_cap: number;
}

interface AiScanCardItem {
  symbol: string;
  timeframe?: string;
  action: 'LONG' | 'SHORT' | 'SKIP' | 'HOLD';
  confidence: number;
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2?: number;
  tp3?: number;
  leverage?: number;
  thesis: string;
}

export function AiChatPage({
  lang,
  data,
  onRefresh,
  onNavigate,
  onSelectSymbolForTerminal,
}: {
  lang: Lang;
  data?: DashboardPayload | null;
  onRefresh?: () => Promise<void>;
  onNavigate: (tab: NavTab) => void;
  onSelectSymbolForTerminal: (symbol: string, market?: 'SPOT' | 'FUTURES', overlay?: TerminalTradeOverlay | null) => void;
}) {
  const isFa = lang === 'fa';
  const [tab, setTab] = useState<AiTab>(() => {
    try {
      const saved = sessionStorage.getItem('dollarino_aichat_tab');
      if (saved === 'models' || saved === 'chat') {
        return saved;
      }
    } catch {
      /* ignore */
    }
    return 'chat';
  });

  useEffect(() => {
    const clearTimer = window.setTimeout(() => {
      try {
        sessionStorage.removeItem('dollarino_aichat_tab');
      } catch {
        /* ignore */
      }
    }, 450);
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (detail === 'models' || detail === 'chat') {
        setTab(detail);
        try {
          sessionStorage.removeItem('dollarino_aichat_tab');
        } catch {
          /* ignore */
        }
      }
    };
    window.addEventListener('dollarino:aichat-tab', handler);
    return () => {
      window.clearTimeout(clearTimer);
      window.removeEventListener('dollarino:aichat-tab', handler);
    };
  }, []);

  const cfg = data?.config;
  const [aiGate, setAiGate] = useState<boolean>(Boolean(cfg?.ai_gate_enabled));
  const [minConf, setMinConf] = useState<number>(Number(cfg?.ai_min_confidence ?? 70));
  const [scanScope, setScanScope] = useState<'ALL_MARKET' | 'TOP_COINS' | 'SINGLE'>(
    (cfg?.scan_scope as 'ALL_MARKET' | 'TOP_COINS' | 'SINGLE') || 'ALL_MARKET'
  );
  const [entryTf, setEntryTf] = useState<string>(cfg?.entry_timeframe || '15m');
  const [dirMode, setDirMode] = useState<'BOTH' | 'LONG_ONLY' | 'SHORT_ONLY'>(
    (cfg?.direction_mode as 'BOTH' | 'LONG_ONLY' | 'SHORT_ONLY') || 'BOTH'
  );
  const [autoFlip, setAutoFlip] = useState<boolean>(Boolean(cfg?.allow_auto_flip));
  const [saving, setSaving] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanResults, setScanResults] = useState<AiScanCardItem[]>([]);
  const [pendingScanConfirm, setPendingScanConfirm] = useState<PendingTradeConfirmation | null>(null);
  const [execScanBusy, setExecScanBusy] = useState(false);

  // User AI model selector & personal BYOAI connections state
  const [selectableModels, setSelectableModels] = useState<SelectableAIModel[]>([]);
  const [activeModelId, setActiveModelId] = useState<string>('');
  const [userAiConns, setUserAiConns] = useState<UserAiConnRow[]>([]);
  const [byoProvider, setByoProvider] = useState<'openai' | 'anthropic' | 'gemini' | 'deepseek' | 'openai_compatible'>('openai');
  const [byoModel, setByoModel] = useState('gpt-4o-mini');
  const [byoBaseUrl, setByoBaseUrl] = useState('');
  const [byoKey, setByoKey] = useState('');
  const [byoLabel, setByoLabel] = useState('');
  const [byoBusy, setByoBusy] = useState(false);

  const loadAiModelControl = async () => {
    const [mRes, cRes] = await Promise.all([
      apiFetch<{ models: SelectableAIModel[]; selectedModelId?: string }>('/api/ai-assistant/models').catch(() => null),
      apiFetch<{ connections: UserAiConnRow[] }>('/api/connections/ai').catch(() => null),
    ]);
    if (mRes?.models) {
      setSelectableModels(mRes.models);
      setActiveModelId(mRes.selectedModelId || mRes.models.find((m) => m.isDefault)?.id || mRes.models[0]?.id || '');
    }
    if (cRes?.connections) {
      setUserAiConns(cRes.connections);
    }
  };

  useEffect(() => {
    if (tab === 'models') {
      void loadAiModelControl();
    }
  }, [tab]);

  useEffect(() => {
    if (!cfg) return;
    setAiGate(Boolean(cfg.ai_gate_enabled));
    setMinConf(Number(cfg.ai_min_confidence ?? 70));
    setScanScope((cfg.scan_scope as 'ALL_MARKET' | 'TOP_COINS' | 'SINGLE') || 'ALL_MARKET');
    setEntryTf(cfg.entry_timeframe || '15m');
    setDirMode((cfg.direction_mode as 'BOTH' | 'LONG_ONLY' | 'SHORT_ONLY') || 'BOTH');
    setAutoFlip(Boolean(cfg.allow_auto_flip));
  }, [cfg]);

  const saveModelSettings = async () => {
    setSaving(true);
    try {
      await apiFetch('/api/trading/config', {
        method: 'PATCH',
        body: JSON.stringify({
          ai_gate_enabled: aiGate ? 1 : 0,
          ai_min_confidence: minConf,
          scan_scope: scanScope,
          entry_timeframe: entryTf,
          direction_mode: dirMode,
          allow_auto_flip: autoFlip ? 1 : 0,
        }),
      });
      pushFloatingToast(
        isFa ? 'تنظیمات مدل هوش مصنوعی دلارینو ذخیره شد ✅' : 'Dollarino AI model settings saved ✅',
        'success'
      );
      if (onRefresh) await onRefresh();
    } catch (err) {
      pushFloatingToast(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const runLiveAiScan = async () => {
    setScanBusy(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        results?: AiScanCardItem[];
      }>('/api/trading/ai-scan-now', {
        method: 'POST',
        body: JSON.stringify({ autoExecute: false }),
      });
      setScanResults(res.results || []);
      pushFloatingToast(isFa ? 'اسکن لحظه‌ای مدل هوش مصنوعی کامل شد' : 'Live AI model scan complete', 'info');
    } catch (err) {
      pushFloatingToast(err instanceof Error ? err.message : 'AI scan failed', 'error');
    } finally {
      setScanBusy(false);
    }
  };

  const selectChatModel = async (modelId: string) => {
    setActiveModelId(modelId);
    try {
      await apiFetch('/api/ai-assistant/select-model', {
        method: 'POST',
        body: JSON.stringify({ modelId }),
      });
      pushFloatingToast(isFa ? 'مدل چت و تحلیل چارت با موفقیت تغییر یافت' : 'Active Chat/Vision model updated', 'success');
    } catch (err) {
      pushFloatingToast(err instanceof Error ? err.message : 'Model selection failed', 'error');
    }
  };

  const savePersonalAiConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!byoModel.trim() || !byoKey.trim()) return;
    setByoBusy(true);
    try {
      await apiFetch('/api/connections/ai', {
        method: 'POST',
        body: JSON.stringify({
          provider: byoProvider,
          model: byoModel.trim(),
          baseUrl: byoBaseUrl.trim() || undefined,
          label: byoLabel.trim() || undefined,
          apiKey: byoKey.trim(),
        }),
      });
      setByoKey('');
      setByoLabel('');
      pushFloatingToast(isFa ? 'مدل شخصی AI ذخیره و فعال شد ✅' : 'Personal AI model saved & activated ✅', 'success');
      await loadAiModelControl();
      if (onRefresh) await onRefresh();
    } catch (err) {
      pushFloatingToast(err instanceof Error ? err.message : 'Failed to save AI model', 'error');
    } finally {
      setByoBusy(false);
    }
  };

  const testPersonalAi = async () => {
    setByoBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; model?: string; reply?: string; error?: string }>('/api/connections/ai/test', {
        method: 'POST',
      });
      pushFloatingToast(
        res.ok
          ? isFa
            ? `اتصال مدل ${res.model || ''} تایید شد ✅`
            : `Connected to ${res.model || 'AI'} ✅`
          : res.error || 'AI connection test failed',
        res.ok ? 'success' : 'error'
      );
    } catch (err) {
      pushFloatingToast(err instanceof Error ? err.message : 'Test failed', 'error');
    } finally {
      setByoBusy(false);
    }
  };

  const activatePersonalAi = async (id: string) => {
    setByoBusy(true);
    try {
      await apiFetch(`/api/connections/ai/${id}/activate`, { method: 'POST' });
      pushFloatingToast(isFa ? 'مدل شخصی فعال شد' : 'Personal AI activated', 'success');
      await loadAiModelControl();
    } catch (err) {
      pushFloatingToast(err instanceof Error ? err.message : 'Failed', 'error');
    } finally {
      setByoBusy(false);
    }
  };

  const deletePersonalAi = async (id: string) => {
    setByoBusy(true);
    try {
      await apiFetch(`/api/connections/ai/${id}`, { method: 'DELETE' });
      await loadAiModelControl();
    } catch (err) {
      pushFloatingToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setByoBusy(false);
    }
  };

  const prepareScanSetupConfirm = (r: AiScanCardItem) => {
    if (r.action !== 'LONG' && r.action !== 'SHORT') return;
    const dec = priceDecimalsFor(r.entry || 1);
    const freeCash = Number(data?.balance?.free || 0);
    setPendingScanConfirm({
      symbol: r.symbol,
      direction: r.action,
      orderType: 'MARKET',
      marketType: 'FUTURES',
      entryPrice: r.entry ? Number(r.entry).toFixed(dec) : undefined,
      leverage: Math.max(1, Math.min(Number(cfg?.max_leverage ?? 10), Number(r.leverage ?? cfg?.max_leverage ?? 5))),
      amountUsd: freeCash > 0 ? Math.max(10, (freeCash * 5) / 100) : undefined,
      stopLoss: r.stopLoss ? Number(r.stopLoss).toFixed(dec) : undefined,
      tp1: r.tp1 ? Number(r.tp1).toFixed(dec) : undefined,
      tp2: r.tp2 ? Number(r.tp2).toFixed(dec) : undefined,
      tp3: r.tp3 ? Number(r.tp3).toFixed(dec) : undefined,
      tradingMode: cfg?.trading_mode || 'PAPER',
    });
  };

  const executeScanSetup = async () => {
    if (!pendingScanConfirm) return;
    setExecScanBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; error?: string }>('/api/trading/orders/manual', {
        method: 'POST',
        body: JSON.stringify({
          symbol: pendingScanConfirm.symbol,
          direction: pendingScanConfirm.direction,
          orderType: 'MARKET',
          marketType: 'FUTURES',
          leverage: pendingScanConfirm.leverage,
          marginPct: 5,
          stopLoss: pendingScanConfirm.stopLoss,
          tp1: pendingScanConfirm.tp1,
          tp2: pendingScanConfirm.tp2,
          tp3: pendingScanConfirm.tp3,
        }),
      });
      if (res.ok) {
        pushFloatingToast(
          isFa ? `ستاپ ${pendingScanConfirm.symbol} با محافظت SL/TP اجرا شد ✅` : `${pendingScanConfirm.symbol} setup safely executed ✅`,
          'success'
        );
        setPendingScanConfirm(null);
        if (onRefresh) await onRefresh();
      } else {
        pushFloatingToast(res.error || 'Execution error', 'error');
      }
    } catch (err) {
      pushFloatingToast(err instanceof Error ? err.message : 'Execution failed', 'error');
    } finally {
      setExecScanBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black tracking-[0.2em] uppercase inline-flex items-center gap-1" style={{ color: 'var(--gold)' }}>
            <Sparkles className="w-3 h-3" />
            DEDICATED MULTI-MODEL &amp; CHART VISION AI
          </p>
          <h2 className="font-display font-bold text-2xl sm:text-3xl text-main">
            {tab === 'models'
              ? isFa
                ? 'تنظیمات مدل هوش مصنوعی دلارینو'
                : 'Dollarino AI Model Settings'
              : isFa
                ? 'چت اختصاصی و تحلیل چارت با هوش مصنوعی'
                : 'Dollarino Dedicated AI Chat & Chart Vision'}
          </h2>
        </div>

        <div className="flex items-center gap-2 p-1 rounded-2xl surface-soft border hairline">
          <button
            type="button"
            onClick={() => setTab('chat')}
            className={`px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 transition ${
              tab === 'chat' ? 'btn-cobalt text-white shadow-sm' : 'text-dim hover:text-main'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>{isFa ? 'چت و تحلیل چارت AI' : 'AI Chat & Vision'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('models')}
            className={`px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 transition ${
              tab === 'models' ? 'btn-cobalt text-white shadow-sm' : 'text-dim hover:text-main'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{isFa ? 'تنظیمات مدل مرکزی' : 'Model Settings'}</span>
          </button>
        </div>
      </div>

      {tab === 'models' ? (
        <div className="space-y-4 tab-enter">
          {/* Dorrbin Consensus Info Banner */}
          <div className="panel rounded-[26px] p-5 sm:p-6 border border-blue-500/30 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-2xl btn-cobalt grid place-items-center shrink-0">
                  <BrainCircuit className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display font-bold text-base sm:text-lg text-main">
                      {isFa ? 'معماری اجماع چندمدلی دُرّبین (Dorrbin Consensus)' : 'Dorrbin Multi-LLM Consensus Core'}
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-jade inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      {data?.platformAI?.configured
                        ? isFa
                          ? 'مدیریت متمرکز فعال'
                          : 'Managed Consensus Active'
                        : isFa
                          ? 'آماده اجرا'
                          : 'Ready'}
                    </span>
                  </div>
                  <p className="text-xs text-sub mt-1 leading-relaxed">
                    {isFa
                      ? data?.platformAI?.effectiveModeLabelFa ||
                        'بدون نیاز به کلید API شخصی: تا ۳ مدل هوش مصنوعی همزمان ساختار بازار، مومنتوم، حجم و ریسک را امتیازدهی کرده و فقط معاملات با اجماع بالا تایید می‌شوند.'
                      : data?.platformAI?.effectiveModeLabelEn ||
                        'Zero personal API keys needed: multi-model AI consensus scores trend, liquidity, and invalidation before approving entries.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveModelSettings()}
                className="btn-gold px-5 py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 shrink-0"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? '...' : isFa ? 'ذخیره تنظیمات مدل' : 'Save Model Settings'}</span>
              </button>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
              <div className="surface-soft rounded-2xl p-4 space-y-3 border hairline">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-main inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-jade" />
                    {isFa ? 'دروازه تایید اجباری AI' : 'Mandatory AI Gate'}
                  </span>
                  <SlidingSwitch
                    checked={aiGate}
                    onChange={setAiGate}
                    accent="emerald"
                    size="sm"
                    ariaLabel="Mandatory AI Gate"
                  />
                </div>
                <p className="text-[11px] text-dim leading-relaxed">
                  {isFa
                    ? 'وقتی روشن باشد، حتی سیگنال‌های استراتژی نیز پیش از اجرا توسط مدل هوش مصنوعی تایید می‌شوند.'
                    : 'When ON, strategy signals must also pass AI consensus confidence before opening.'}
                </p>
              </div>

              <div className="surface-soft rounded-2xl p-4 space-y-2.5 border hairline">
                <div className="flex items-center justify-between">
                  <span className="font-black text-main">{isFa ? 'حداقل اطمینان ورود مدل' : 'Minimum AI Confidence'}</span>
                  <span dir="ltr" className="font-num font-black text-brand">{minConf}%</span>
                </div>
                <SmoothSlider min={50} max={95} value={minConf} onChange={setMinConf} dir="ltr" ariaLabel="Min AI Confidence" />
                <p className="text-[11px] text-dim">
                  {isFa ? 'توصیه بهینه و امن: ۶۸٪ تا ۷۵٪ برای حذف سیگنال‌های ضعیف.' : 'Optimal safe range: 68%–75% to filter weak setups.'}
                </p>
              </div>

              <div className="surface-soft rounded-2xl p-4 space-y-3 border hairline">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-main">{isFa ? 'چرخش هوشمند در تغییر روند' : 'Auto-Flip on Reversal'}</span>
                  <SlidingSwitch
                    checked={autoFlip}
                    onChange={setAutoFlip}
                    accent="cobalt"
                    size="sm"
                    ariaLabel="Auto-Flip"
                  />
                </div>
                <p className="text-[11px] text-dim leading-relaxed">
                  {isFa
                    ? 'اگر مدل AI تغییر جهت قطعی روند را تشخیص دهد، معامله قبلی بسته شده و جهت جدید بررسی می‌شود.'
                    : 'Allow AI to close opposite bias when market structure decisively reverses.'}
                </p>
              </div>

              <div className="surface-soft rounded-2xl p-4 space-y-2 border hairline">
                <label className="text-[11px] font-black text-dim block">{isFa ? 'دامنه اسکن بازار مدل' : 'Market Scan Scope'}</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    ['ALL_MARKET', isFa ? 'کل بازار' : 'All Market'],
                    ['TOP_COINS', isFa ? 'ارز برتر' : 'Top Pairs'],
                    ['SINGLE', isFa ? 'تک‌نماد' : 'Single'],
                  ] as const).map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setScanScope(v)}
                      className={`py-2 rounded-xl text-[11px] font-black transition ${
                        scanScope === v ? 'btn-cobalt text-white' : 'bg-[var(--bg)]/60 text-sub hover:text-main'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>

              <div className="surface-soft rounded-2xl p-4 space-y-2 border hairline">
                <label className="text-[11px] font-black text-dim block">{isFa ? 'تایم‌فریم تحلیل مدل' : 'Model Analysis Timeframe'}</label>
                <div className="grid grid-cols-4 gap-1.5" dir="ltr">
                  {['5m', '15m', '1h', '4h'].map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setEntryTf(tf)}
                      className={`py-2 rounded-xl text-[11px] font-mono-num font-black transition ${
                        entryTf === tf ? 'btn-cobalt text-white' : 'bg-[var(--bg)]/60 text-sub hover:text-main'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>

              <div className="surface-soft rounded-2xl p-4 space-y-2 border hairline">
                <label className="text-[11px] font-black text-dim block">{isFa ? 'جهت مجاز معاملات AI' : 'Allowed Trade Directions'}</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    ['BOTH', isFa ? 'هر دو جهت' : 'Both'],
                    ['LONG_ONLY', isFa ? 'فقط لانگ' : 'Long Only'],
                    ['SHORT_ONLY', isFa ? 'فقط شورت' : 'Short Only'],
                  ] as const).map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setDirMode(v)}
                      className={`py-2 rounded-xl text-[11px] font-black transition ${
                        dirMode === v ? 'btn-emerald text-white' : 'bg-[var(--bg)]/60 text-sub hover:text-main'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Instant Live AI Scan Preview */}
          <div className="panel rounded-[26px] p-5 space-y-3 border hairline">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base text-main">
                  {isFa ? 'تست زنده خروجی مدل هوش مصنوعی روی بازار' : 'Test Live AI Consensus Output'}
                </h3>
                <p className="text-[11px] text-dim">
                  {isFa
                    ? 'همین لحظه خروجی مدل چندلایه دلارینو را روی جفت‌ارزهای اصلی ببینید یا در بخش چت از آن بپرسید.'
                    : 'Run a live consensus check across top pairs without executing trades.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanBusy}
                  onClick={() => void runLiveAiScan()}
                  className="btn-cobalt px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5"
                >
                  <Radar className={`w-3.5 h-3.5 ${scanBusy ? 'animate-spin' : ''}`} />
                  <span>{scanBusy ? '...' : isFa ? 'اسکن زنده مدل AI' : 'Run Live Model Scan'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('chat')}
                  className="btn-ghost px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{isFa ? 'پرسش در چت AI' : 'Ask in AI Chat'}</span>
                </button>
              </div>
            </div>

            {scanResults.length > 0 && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2">
                {scanResults.map((r) => {
                  const dec = priceDecimalsFor(r.entry || 1);
                  const actionable = r.action === 'LONG' || r.action === 'SHORT';
                  return (
                    <div key={r.symbol} className="surface-soft rounded-2xl p-3.5 space-y-2 border hairline text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-black text-main">
                          <CoinIcon symbol={r.symbol} size={20} />
                          <span>{r.symbol.replace('USDT', '')}</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            r.action === 'LONG'
                              ? 'bg-emerald-500/15 text-jade'
                              : r.action === 'SHORT'
                                ? 'bg-rose-500/15 text-loss'
                                : 'bg-black/10 dark:bg-white/10 text-dim'
                          }`}
                        >
                          {r.action} · {r.confidence}%
                        </span>
                      </div>
                      <p className="text-[11px] text-dim line-clamp-2">{r.thesis}</p>
                      {actionable && (
                        <div className="space-y-1.5 pt-1">
                          <div className="text-[10px] font-num text-main" dir="ltr">
                            EN ${Number(r.entry || 0).toFixed(dec)} · SL ${Number(r.stopLoss || 0).toFixed(dec)}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => prepareScanSetupConfirm(r)}
                              className="btn-emerald flex-1 py-1.5 rounded-lg text-[10px] font-black"
                            >
                              {isFa ? 'اجرای امن' : 'Safe Execute'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSelectSymbolForTerminal(r.symbol, 'FUTURES', {
                                  symbol: r.symbol,
                                  direction: r.action as 'LONG' | 'SHORT',
                                  entryPrice: r.entry,
                                  stopLoss: r.stopLoss,
                                  tp1: r.tp1,
                                  tp2: r.tp2 ?? null,
                                  tp3: r.tp3 ?? null,
                                  sourceLabel: isFa ? 'اسکن مدل AI' : 'AI Model Scan',
                                  signalText: r.thesis,
                                })
                              }
                              className="btn-ghost px-2.5 py-1.5 rounded-lg text-[10px] font-black text-brand"
                            >
                              {isFa ? 'پایانه' : 'Chart'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Chat & Vision Model Selector + Personal BYOAI Connection Control */}
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="panel rounded-[26px] p-5 space-y-3 border hairline">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-bold text-base text-main flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-brand" />
                  <span>{isFa ? 'کنترل مدل چت و تحلیل تصویر چارت' : 'Chat & Chart Vision Model Control'}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => void loadAiModelControl()}
                  className="btn-ghost p-2 rounded-xl"
                  title={isFa ? 'بروزرسانی لیست مدل‌ها' : 'Refresh models'}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-[11px] text-dim leading-relaxed">
                {isFa
                  ? 'انتخاب کنید دستیار هوشمند و تحلیل‌گر تصویر چارت شما از کدام مدل پلتفرم یا مدل شخصی استفاده کند.'
                  : 'Choose which managed platform or personal BYOAI model powers your AI chat & chart screenshot vision.'}
              </p>
              <div className="space-y-2 max-h-64 overflow-y-auto pe-1">
                {selectableModels.length === 0 ? (
                  <p className="text-xs text-dim py-4 text-center">{isFa ? 'در حال دریافت لیست مدل‌ها...' : 'Loading models...'}</p>
                ) : (
                  selectableModels.map((m) => {
                    const isSel = activeModelId === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => void selectChatModel(m.id)}
                        className={`w-full text-start rounded-2xl p-3 border transition flex items-center justify-between gap-2 text-xs ${
                          isSel ? 'border-emerald-500/50 bg-emerald-500/10' : 'surface-soft hairline hover:border-[var(--gold)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-black text-main truncate">{m.label}</p>
                          <p dir="ltr" className="text-[10px] font-mono text-dim truncate">
                            {m.provider} · {m.model}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {m.supportsVision && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-sky-500/15 text-sky-400 inline-flex items-center gap-1">
                              <Eye className="w-2.5 h-2.5" />
                              Vision
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-black ${m.source === 'USER' ? 'bg-amber-500/15 text-amber-400' : 'surface-soft text-dim'}`}>
                            {m.source === 'USER' ? (isFa ? 'شخصی' : 'BYOAI') : (isFa ? 'مرکزی' : 'Platform')}
                          </span>
                          {isSel && <CheckCircle2 className="w-4 h-4 text-jade" />}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="panel rounded-[26px] p-5 space-y-3 border hairline">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-bold text-base text-main flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[var(--gold)]" />
                  <span>{isFa ? 'اتصال مدل هوش مصنوعی شخصی (اختیاری)' : 'Personal AI API Key (Optional BYOAI)'}</span>
                </h3>
                {userAiConns.some((c) => c.is_active) && (
                  <button
                    type="button"
                    disabled={byoBusy}
                    onClick={() => void testPersonalAi()}
                    className="btn-ghost px-3 py-1.5 rounded-xl text-[11px] font-black text-jade border border-emerald-500/30"
                  >
                    {byoBusy ? '...' : isFa ? 'تست سلامت کلید فعال' : 'Test Active Key'}
                  </button>
                )}
              </div>

              <form onSubmit={savePersonalAiConnection} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <select
                  value={byoProvider}
                  onChange={(e) => {
                    const p = e.target.value as typeof byoProvider;
                    setByoProvider(p);
                    if (p === 'openai') setByoModel('gpt-4o-mini');
                    else if (p === 'anthropic') setByoModel('claude-3-5-sonnet-latest');
                    else if (p === 'gemini') setByoModel('gemini-2.5-flash');
                    else if (p === 'deepseek') setByoModel('deepseek-chat');
                  }}
                  className="field py-2 text-xs"
                >
                  <option value="openai">OpenAI (GPT-4o / o3)</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="gemini">Google Gemini (Vision)</option>
                  <option value="deepseek">DeepSeek</option>
                  <option value="openai_compatible">Custom / Arena Gateway</option>
                </select>
                <input
                  value={byoModel}
                  onChange={(e) => setByoModel(e.target.value)}
                  placeholder="Model ID (e.g. gpt-4o-mini)"
                  dir="ltr"
                  className="field py-2 text-xs font-mono"
                  required
                />
                <input
                  value={byoKey}
                  onChange={(e) => setByoKey(e.target.value)}
                  type="password"
                  placeholder={isFa ? 'API Key شخصی شما...' : 'Your personal API key...'}
                  dir="ltr"
                  className="field py-2 text-xs font-mono"
                  required
                />
                <input
                  value={byoBaseUrl}
                  onChange={(e) => setByoBaseUrl(e.target.value)}
                  placeholder={isFa ? 'Base URL اختیاری (https://...)' : 'Optional Base URL (https://...)'}
                  dir="ltr"
                  className="field py-2 text-xs font-mono"
                />
                <input
                  value={byoLabel}
                  onChange={(e) => setByoLabel(e.target.value)}
                  placeholder={isFa ? 'برچسب نمایشی (اختیاری)' : 'Display label (optional)'}
                  className="field py-2 text-xs sm:col-span-1"
                />
                <button
                  type="submit"
                  disabled={byoBusy}
                  className="btn-cobalt py-2 px-4 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{byoBusy ? '...' : isFa ? 'افزودن و فعال‌سازی مدل' : 'Add & Activate Model'}</span>
                </button>
              </form>

              {userAiConns.length > 0 && (
                <div className="space-y-1.5 pt-1 max-h-36 overflow-y-auto">
                  {userAiConns.map((c) => (
                    <div key={c.id} className="surface-soft rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px] border hairline">
                      <div className="min-w-0">
                        <p className="font-bold text-main truncate">
                          {c.label} <span dir="ltr" className="text-dim font-mono">({c.api_key_masked})</span>
                        </p>
                        <p dir="ltr" className="text-[10px] text-dim font-mono truncate">{c.provider} · {c.model}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={byoBusy || Boolean(c.is_active)}
                          onClick={() => void activatePersonalAi(c.id)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-black ${c.is_active ? 'bg-emerald-500/15 text-jade' : 'btn-ghost text-brand'}`}
                        >
                          {c.is_active ? (isFa ? 'فعال' : 'Active') : (isFa ? 'فعال کن' : 'Use')}
                        </button>
                        <button
                          type="button"
                          disabled={byoBusy}
                          onClick={() => void deletePersonalAi(c.id)}
                          className="p-1 rounded-lg text-loss hover:bg-rose-500/15"
                          aria-label="Delete AI connection"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <DedicatedAiChatSurface
          lang={lang}
          compact={false}
          currentSymbol={data?.config?.symbol || 'BTCUSDT'}
          activeTab="aichat"
          tradingMode={cfg?.trading_mode}
          freeBalanceUsd={Number(data?.balance?.free || 0)}
          defaultLeverage={Number(cfg?.max_leverage || 5)}
          onRefresh={onRefresh}
          onNavigate={onNavigate}
          onSelectSymbolForTerminal={onSelectSymbolForTerminal}
        />
      )}

      <ConfirmTradeSheet
        open={Boolean(pendingScanConfirm)}
        lang={lang}
        order={pendingScanConfirm}
        busy={execScanBusy}
        onConfirm={executeScanSetup}
        onCancel={() => setPendingScanConfirm(null)}
      />
    </div>
  );
}
