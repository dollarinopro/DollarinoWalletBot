import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Brain,
  Cpu,
  ImagePlus,
  PauseCircle,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Lang } from '../lib/i18n';
import { pushFloatingToast } from '../lib/toast';
import type { NavTab } from '../lib/types';
import { AreaChart } from '../components/DollarinoViz';
import { compressChartImageFile } from '../components/FloatingAiChat';

interface TrainedAIRules {
  style: string;
  timeframe: string;
  directionMode: string;
  riskMode?: 'PERCENT' | 'ATR';
  slAtrMult?: number;
  tp1ClosePct?: number;
  tp2ClosePct?: number;
  tp3ClosePct?: number;
  symbols: string[];
  indicators: string[];
  rsiOversold: number;
  rsiOverbought: number;
  emaFast: number;
  emaSlow: number;
  stopLossPct: number;
  takeProfitPct: number;
  maxLeverage: number;
  needsClarification?: boolean;
  clarificationQuestion?: string | null;
  ambiguityCode?: string | null;
}

interface MyAiStructuredSummary {
  riskMode: 'PERCENT' | 'ATR';
  riskModeLabelFa: string;
  slAtrMult: number;
  estimatedAtrPct?: number | null;
  estimatedAtrSlPct?: number | null;
  stopLossSummaryFa: string;
  tpClosePcts: [number, number, number];
  tpTargets: Array<{
    target: 'TP1' | 'TP2' | 'TP3';
    pct: number | null;
    rMult: number;
    closePct: number;
    meaningFa: string;
  }>;
}

function formatDirectionLabel(mode: string | undefined, isFa: boolean): string {
  if (mode === 'LONG_ONLY') return isFa ? 'فقط خرید (LONG_ONLY)' : 'Long Only (LONG_ONLY)';
  if (mode === 'SHORT_ONLY') return isFa ? 'فقط فروش (SHORT_ONLY)' : 'Short Only (SHORT_ONLY)';
  return isFa ? 'دوطرفه (BOTH)' : 'Both Sides (BOTH)';
}

interface MyAiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export function MyAiPage({
  lang,
  hasPaidPlan: _hasPaidPlan,
  onNavigate,
  onRefresh,
}: {
  lang: Lang;
  hasPaidPlan?: boolean;
  onNavigate: (tab: NavTab) => void;
  onRefresh: () => Promise<void>;
}) {
  const isFa = lang === 'fa';
  const [agentName, setAgentName] = useState('هوش مصنوعی شخصی من');
  const [rules, setRules] = useState<TrainedAIRules | null>(null);
  const [summary, setSummary] = useState<MyAiStructuredSummary | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [isTrained, setIsTrained] = useState(false);
  const [testSymbol, setTestSymbol] = useState('BTCUSDT');
  const [messages, setMessages] = useState<MyAiMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!notice) return;
    pushFloatingToast(notice.text, notice.ok ? 'success' : 'warn');
    setNotice(null);
  }, [notice, isFa, onNavigate]);
  const [testResult, setTestResult] = useState<{
    symbol: string;
    timeframe: string;
    riskMode?: 'PERCENT' | 'ATR';
    estimatedAtrPct?: number | null;
    latestSignal: { signal: string; price: number; rsi: number } | null;
    markersCount: number;
    backtest: {
      metrics: { netReturnPct: number; totalTrades: number; winRatePct: number; profitFactor: number; maxDrawdownPct: number };
      equityCurve: Array<{ equity: number }>;
    } | null;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const [chartImg, setChartImg] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await apiFetch<{
        agent: {
          name: string;
          is_active_for_trading: number;
          isTrained?: boolean;
          last_trained_at?: string | null;
          training_notes?: string;
          structuredSummary?: MyAiStructuredSummary;
          rules: TrainedAIRules;
        };
        messages: MyAiMessage[];
      }>('/api/my-ai');
      setAgentName(res.agent.name);
      setRules(res.agent.rules);
      if (res.agent.structuredSummary) setSummary(res.agent.structuredSummary);
      setIsActive(Boolean(res.agent.is_active_for_trading));
      setIsTrained(
        typeof res.agent.isTrained === 'boolean'
          ? res.agent.isTrained
          : Boolean(res.agent.last_trained_at || String(res.agent.training_notes || '').trim().length > 0)
      );
      if (res.agent.rules?.symbols?.length) {
        setTestSymbol((prev) => (res.agent.rules.symbols.includes(prev) ? prev : res.agent.rules.symbols[0]!));
      }
      setMessages(res.messages);
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Failed to load My AI' });
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const sendMessage = async (customText?: string) => {
    const txt = (customText ?? input).trim();
    if (!txt && !chartImg) return;
    setBusy(true);
    setNotice(null);
    const imgToSend = chartImg;
    if (!customText) {
      setInput('');
      setChartImg(null);
    }
    try {
      const res = await apiFetch<{
        ok: boolean;
        isTrained?: boolean;
        needsClarification?: boolean;
        clarificationQuestion?: string | null;
        reply: string;
        rules: TrainedAIRules;
      }>('/api/my-ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: txt,
          agentName,
          imageDataUrl: imgToSend || undefined,
        }),
      });
      setRules(res.rules);
      setIsTrained(res.isTrained ?? !res.needsClarification);
      if (res.needsClarification) {
        setIsActive(false);
        setNotice({
          ok: false,
          text:
            res.clarificationQuestion ||
            (isFa
              ? 'دستور شما دارای ابهام یا تناقض است. لطفاً پیش از فعال‌سازی در چت شفاف‌سازی کنید.'
              : 'Instruction is ambiguous or contradictory. Please clarify in chat before activating.'),
        });
      }
      await load();
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Error teaching AI' });
    } finally {
      setBusy(false);
    }
  };

  const runTest = async () => {
    setTestBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        symbol: string;
        timeframe: string;
        riskMode?: 'PERCENT' | 'ATR';
        estimatedAtrPct?: number | null;
        structuredSummary?: MyAiStructuredSummary;
        latestSignal: { signal: string; price: number; rsi: number } | null;
        markersCount: number;
        backtest: {
          metrics: { netReturnPct: number; totalTrades: number; winRatePct: number; profitFactor: number; maxDrawdownPct: number };
          equityCurve: Array<{ equity: number }>;
        } | null;
      }>('/api/my-ai/test', {
        method: 'POST',
        body: JSON.stringify({ symbol: testSymbol || rules?.symbols[0] || 'BTCUSDT' }),
      });
      if (res.structuredSummary) setSummary(res.structuredSummary);
      setTestResult(res);
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Test failed' });
    } finally {
      setTestBusy(false);
    }
  };

  const switchRiskMode = async (targetMode: 'PERCENT' | 'ATR') => {
    if (!rules || rules.riskMode === targetMode) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; rules: TrainedAIRules; structuredSummary: MyAiStructuredSummary }>(
        '/api/my-ai/risk-config',
        {
          method: 'POST',
          body: JSON.stringify({ riskMode: targetMode }),
        }
      );
      setRules(res.rules);
      setSummary(res.structuredSummary);
      setNotice({
        ok: true,
        text:
          targetMode === 'PERCENT'
            ? isFa
              ? 'حالت ریسک روی درصد ثابت (PERCENT) تنظیم شد؛ حد ضرر دقیقاً از قیمت ورود محاسبه می‌شود.'
              : 'Risk mode switched to exact entry PERCENT.'
            : isFa
              ? 'حالت ریسک روی ضریب نوسان ATR تنظیم شد؛ فاصله حد ضرر متناسب با نوسان تغییر می‌کند.'
              : 'Risk mode switched to volatility-scaled ATR.',
      });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Failed to update risk mode' });
    } finally {
      setBusy(false);
    }
  };

  const toggleActivate = async (targetActive: boolean) => {
    if (targetActive && rules?.needsClarification) {
      setNotice({
        ok: false,
        text:
          rules.clarificationQuestion ||
          (isFa
            ? 'دستور جهت معاملات مبهم یا متناقض است؛ ابتدا در چت آن را شفاف‌سازی کنید.'
            : 'Strategy direction is ambiguous or conflicting. Please clarify in chat first.'),
      });
      return;
    }
    if (targetActive && !isTrained) {
      setNotice({
        ok: false,
        text: isFa
          ? 'ابتدا حداقل یک دستورالعمل یا استراتژی در چت به هوش مصنوعی خود آموزش دهید، سپس فعال‌سازی کنید.'
          : 'Please teach at least one strategy rule in chat before activating My AI.',
      });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await apiFetch('/api/my-ai/activate', {
        method: 'POST',
        body: JSON.stringify({ active: targetActive, startBot: targetActive }),
      });
      setIsActive(targetActive);
      await onRefresh();
      setNotice({
        ok: true,
        text: targetActive
          ? isFa
            ? 'هوش مصنوعی شخصی شما فعال شد و همزمان با قوانین مدیریت ریسک شما آماده ترید است!'
            : 'Your personal AI is active and synced with your multi-engine bot!'
          : isFa
            ? 'هوش مصنوعی شخصی متوقف شد.'
            : 'Personal AI paused.',
      });
    } catch (e) {
      setNotice({
        ok: false,
        text: e instanceof Error ? e.message : isFa ? 'خطا در فعال‌سازی موتور هوشمند' : 'Activation error',
      });
    } finally {
      setBusy(false);
    }
  };

  const resetAi = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok: boolean; isTrained?: boolean; rules: TrainedAIRules }>('/api/my-ai/reset', { method: 'POST' });
      setRules(res.rules);
      setIsActive(false);
      setIsTrained(false);
      setTestResult(null);
      await load();
      setNotice({ ok: true, text: isFa ? 'هوش مصنوعی به حالت خام اولیه برگشت.' : 'Reset to blank AI state.' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Reset failed' });
    } finally {
      setBusy(false);
    }
  };

  const starterPrompts = isFa
    ? [
        'سبک اسکلپ ۱۵ دقیقه روی BTC و ETH با EMA 9/21 و RSI زیر ۳۵، حد ضرر ۱.۵٪ و حد سود ۴٪ و اهرم ۵x',
        'فقط معاملات لانگ در تایم‌فریم ۱ ساعته روی SOL و BNB با سوپرترند و مکدی، حد ضرر ۲٪ و حد سود ۶٪',
        'معامله دوطرفه با شکست باند بولینگر و جهش حجم روی تایم ۱۵ دقیقه با اهرم ۳x',
        'اسوئینگ ۴ ساعته کم‌ریسک روی BTC/ETH/XRP با تقاطع EMA 20/50 و RSI، حد ضرر ۲٪ و سود ۷٪ با اهرم ۳x',
      ]
    : [
        '15m scalp on BTC and ETH with EMA 9/21 and RSI below 35, SL 1.5%, TP 4%, 5x leverage',
        'Long only 1h swing on SOL & BNB using SuperTrend + MACD, SL 2%, TP 6%',
        '4h low-risk trend on BTC/ETH/XRP using EMA 20/50 + RSI, SL 2%, TP 7%, 3x',
      ];

  return (
    <div className="space-y-6 tab-enter">
      <div className="panel rounded-[28px] p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <img
            src="/images/my-ai-brain.webp"
            alt="My Personal Trainable AI"
            className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl object-cover border hairline shadow-lg shrink-0 mx-auto sm:mx-0"
          />
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 badge-signal px-3 py-1 rounded-full text-[11px] font-black">
              <Brain className="w-3.5 h-3.5" />
              <span>{isFa ? 'هوش مصنوعی خامِ اختصاصی شما (قابل آموزش)' : 'MY TRAINABLE RAW AI'}</span>
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-main">
              {isFa ? 'هوش مصنوعی من — بهش یاد بده و بذار ترید کنه' : 'My AI — Teach Your Strategy, Let It Trade'}
            </h2>
            <p className="text-xs sm:text-sm text-dim max-w-2xl leading-relaxed">
              {isFa
                ? 'این هوش مصنوعی هیچ استراتژی از پیش‌تعیین‌شده‌ای ندارد! فقط با زبان ساده و چت فارسی استراتژی، تایم‌فریم، اندیکاتورها و مدیریت ریسک خودت را به او بگو تا یاد بگیرد و برایت ترید کند.'
                : 'Starts completely blank. Chat in plain language to teach your exact strategy, indicators, timeframe, SL/TP, and coins — test live and activate.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void resetAi()}
            className="btn-ghost px-4 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isFa ? 'ریست به هوش خام' : 'Reset Blank AI'}</span>
          </button>
          {isActive && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleActivate(false)}
              className="btn-ghost px-4 py-2.5 rounded-2xl text-xs font-black text-loss border border-rose-500/30 inline-flex items-center gap-1.5"
            >
              <PauseCircle className="w-4 h-4" />
              <span>{isFa ? 'توقف هوش من' : 'Pause My AI'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy || Boolean(rules?.needsClarification)}
            onClick={() => void toggleActivate(true)}
            className={`px-5 py-2.5 rounded-2xl text-xs font-black inline-flex items-center gap-1.5 ${
              rules?.needsClarification
                ? 'btn-ghost border border-amber-500/40 text-amber-300 opacity-75 cursor-not-allowed'
                : isActive
                  ? 'btn-emerald'
                  : isTrained
                    ? 'btn-lime'
                    : 'btn-ghost border hairline opacity-80'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span>
              {rules?.needsClarification
                ? isFa ? 'نیازمند شفاف‌سازی جهت' : 'Clarification Needed'
                : isActive
                  ? isFa ? 'فعال روی ربات (اجرا مجدد)' : 'Active & Trading 24/7'
                  : isFa ? 'فعال‌سازی ترید با هوش مصنوعی من' : 'Activate & Start My AI'}
            </span>
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[1.25fr_0.95fr] gap-5 items-start">
        {/* Conversational Training Chat */}
        <div className="panel rounded-[28px] overflow-hidden flex flex-col min-h-[520px] max-h-[680px]">
          <div className="px-5 py-3.5 border-b hairline flex items-center justify-between gap-2 bg-[var(--soft)]">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#1652f0]/15 border border-[#1652f0]/30 grid place-items-center">
                <Bot className="w-4.5 h-4.5 text-brand" />
              </div>
              <div>
                <p className="text-xs font-black text-main">{agentName}</p>
                <p className="text-[11px] text-dim inline-flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                  {isActive
                    ? isFa ? 'در حال معامله با استراتژی شما' : 'Actively trading your rules'
                    : isFa ? 'آماده دریافت آموزش جدید' : 'Ready to learn'}
                </p>
              </div>
            </div>
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full surface-soft text-dim">
              {messages.length} {isFa ? 'پیام' : 'msgs'}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
            {messages.map((m) => {
              const isAssistant = m.role === 'assistant';
              return (
                <div key={m.id} className={`flex ${isAssistant ? 'justify-start' : 'justify-end'}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                      isAssistant
                        ? 'surface-soft border hairline text-main'
                        : 'bg-[#1652f0] text-white shadow-md'
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          <div className="p-4 border-t hairline space-y-3 bg-[var(--panel)]">
            <div className="flex flex-wrap gap-1.5">
              {starterPrompts.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={busy}
                  onClick={() => void sendMessage(p)}
                  className="text-[11px] px-3 py-1.5 rounded-xl surface-soft hover:border-[var(--gold)] border border-transparent text-sub hover:text-main transition text-start"
                >
                  <Sparkles className="w-3 h-3 inline me-1 text-amber" />
                  {p.slice(0, 62)}...
                </button>
              ))}
            </div>

            {chartImg && (
              <div className="flex items-center gap-2 surface-soft p-2 rounded-xl border hairline w-fit">
                <img src={chartImg} alt="Chart preview" className="w-12 h-12 rounded-lg object-cover" />
                <span className="text-[11px] text-sub">{isFa ? 'تصویر چارت آماده تحلیل' : 'Chart attached'}</span>
                <button type="button" onClick={() => setChartImg(null)} className="text-loss p-1">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                ref={imgInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    const dataUrl = await compressChartImageFile(file);
                    setChartImg(dataUrl);
                  } catch {
                    setNotice({ ok: false, text: isFa ? 'خطا در خواندن تصویر چارت.' : 'Failed to load image.' });
                  }
                }}
              />
              <button
                type="button"
                onClick={() => imgInputRef.current?.click()}
                title={isFa ? 'ارسال اسکرین‌شات چارت یا ستاپ معاملاتی' : 'Attach Chart Image'}
                className="btn-ghost p-3 rounded-2xl shrink-0"
              >
                <ImagePlus className="w-4 h-4 text-brand" />
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  isFa
                    ? 'استراتژی‌ات را بنویس یا عکس چارتت را بفرست (تایم، اندیکاتور، ریسک)...'
                    : 'Describe your strategy or attach a chart screenshot...'
                }
                className="field text-xs flex-1 py-3"
              />
              <button
                type="button"
                disabled={busy || (!input.trim() && !chartImg)}
                onClick={() => void sendMessage()}
                className="btn-gold px-5 py-3 rounded-2xl text-xs font-black inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{busy ? '...' : isFa ? 'آموزش بده' : 'Teach AI'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Learned Strategy Memory + Live Test */}
        <div className="space-y-4">
          <div className="panel rounded-[28px] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-main flex items-center gap-2">
                <Cpu className="w-4 h-4 text-brand" />
                <span>{isFa ? 'حافظه قوانین استخراج‌شده' : 'Extracted Strategy Brain'}</span>
              </h3>
              <span className="badge-signal px-2.5 py-0.5 rounded-full text-[10px] font-black">
                {rules?.style || 'TREND'}
              </span>
            </div>

            {rules?.needsClarification && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 space-y-1">
                <p className="font-black">
                  {isFa ? '⚠️ پیش از فعال‌سازی نیاز به شفاف‌سازی دارد' : '⚠️ Clarification required before activation'}
                </p>
                <p className="leading-relaxed text-[11px] opacity-90">
                  {rules.clarificationQuestion ||
                    (isFa
                      ? 'لطفاً در چت به‌طور صریح مشخص کنید که فقط معاملات خرید (LONG)، فقط فروش (SHORT) یا دوطرفه (BOTH) اجرا شود.'
                      : 'Please specify clearly in chat: LONG_ONLY, SHORT_ONLY, or BOTH.')}
                </p>
              </div>
            )}

            {rules && (
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="surface-soft rounded-2xl p-3">
                  <p className="text-[10px] text-dim">{isFa ? 'تایم‌فریم' : 'Timeframe'}</p>
                  <p dir="ltr" className="font-num font-black text-main mt-0.5">{rules.timeframe}</p>
                </div>
                <div className="surface-soft rounded-2xl p-3">
                  <p className="text-[10px] text-dim">{isFa ? 'جهت معاملات (قفل‌شده)' : 'Direction (Locked)'}</p>
                  <p
                    className={`font-black mt-0.5 ${
                      rules.directionMode === 'LONG_ONLY'
                        ? 'text-jade'
                        : rules.directionMode === 'SHORT_ONLY'
                          ? 'text-loss'
                          : 'text-main'
                    }`}
                  >
                    {formatDirectionLabel(rules.directionMode, isFa)}
                  </p>
                </div>
                <div className="surface-soft rounded-2xl p-3 col-span-2 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[10px] text-dim">{isFa ? 'قرارداد محاسبه حد ضرر و حد سود' : 'SL/TP Calculation Mode'}</p>
                    <div className="inline-flex rounded-xl bg-black/25 p-0.5 border hairline">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void switchRiskMode('PERCENT')}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition ${
                          (rules.riskMode ?? 'PERCENT') === 'PERCENT'
                            ? 'bg-emerald-500/20 text-jade'
                            : 'text-dim hover:text-main'
                        }`}
                      >
                        {isFa ? 'درصد ثابت (PERCENT)' : 'PERCENT'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void switchRiskMode('ATR')}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition ${
                          rules.riskMode === 'ATR'
                            ? 'bg-amber-500/20 text-goldsoft'
                            : 'text-dim hover:text-main'
                        }`}
                      >
                        {isFa ? 'ضریب نوسان (ATR)' : 'ATR'}
                      </button>
                    </div>
                  </div>

                  {rules.riskMode === 'ATR' ? (
                    <div className="space-y-1">
                      <p dir="ltr" className="font-num font-black text-goldsoft">
                        {rules.slAtrMult ?? 1.8}× ATR
                        <span className="font-sans text-[11px] font-normal text-dim ml-1.5">
                          {isFa ? '(فاصله درصدی ثابت نیست؛ با نوسان تغییر می‌کند)' : '(Volatility-scaled, not fixed %)'}
                        </span>
                      </p>
                      {typeof summary?.estimatedAtrPct === 'number' && (
                        <p className="text-[11px] text-dim">
                          {isFa
                            ? `ATR فعلی بازار: ${summary.estimatedAtrPct}% ← فاصله SL تقریبی در لحظه: ${summary.estimatedAtrSlPct ?? (summary.estimatedAtrPct * (rules.slAtrMult ?? 1.8)).toFixed(2)}%`
                            : `Current ATR: ${summary.estimatedAtrPct}% → est. SL distance: ${summary.estimatedAtrSlPct ?? (summary.estimatedAtrPct * (rules.slAtrMult ?? 1.8)).toFixed(2)}%`}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p dir="ltr" className="font-num font-black text-jade">
                        SL {rules.stopLossPct}% · TP1 {rules.takeProfitPct}%
                        <span className="font-sans text-[11px] font-normal text-dim ml-1.5">
                          {isFa
                            ? `(دقیق از قیمت ورود ≈ ${(rules.stopLossPct * rules.maxLeverage).toFixed(1)}% مارجین در ${rules.maxLeverage}x)`
                            : `(Exact from entry ≈ ${(rules.stopLossPct * rules.maxLeverage).toFixed(1)}% margin at ${rules.maxLeverage}x)`}
                        </span>
                      </p>
                    </div>
                  )}

                  {summary?.tpTargets && summary.tpTargets.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1">
                      {summary.tpTargets.map((t) => (
                        <div key={t.target} className="rounded-xl bg-black/20 border hairline px-2.5 py-1.5 text-[10px]">
                          <div className="flex items-center justify-between font-black">
                            <span className="text-main">{t.target}</span>
                            <span dir="ltr" className="font-num text-jade">
                              {t.pct !== null ? `+${t.pct}%` : `${t.rMult}R`}
                            </span>
                          </div>
                          <p className="text-dim mt-0.5">
                            {isFa ? `خروج ${t.closePct}% · ${t.meaningFa}` : `Close ${t.closePct}%`}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="surface-soft rounded-2xl p-3">
                  <p className="text-[10px] text-dim">{isFa ? 'حداکثر اهرم' : 'Max Leverage'}</p>
                  <p dir="ltr" className="font-num font-black text-main mt-0.5">{rules.maxLeverage}x</p>
                </div>
                <div className="surface-soft rounded-2xl p-3">
                  <p className="text-[10px] text-dim">{isFa ? 'سهم خروج پله‌ای' : 'TP Exit Split'}</p>
                  <p dir="ltr" className="font-num font-black text-main mt-0.5">
                    {rules.tp1ClosePct ?? 50}% / {rules.tp2ClosePct ?? 30}% / {rules.tp3ClosePct ?? 20}%
                  </p>
                </div>
                <div className="surface-soft rounded-2xl p-3 col-span-2">
                  <p className="text-[10px] text-dim mb-1.5">{isFa ? 'ارزهای انتخابی' : 'Target Symbols'}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {rules.symbols.map((s) => (
                      <span key={s} dir="ltr" className="px-2.5 py-0.5 rounded-lg bg-[#1652f0]/15 text-brand font-num font-bold text-[11px]">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="surface-soft rounded-2xl p-3 col-span-2">
                  <p className="text-[10px] text-dim mb-1.5">{isFa ? 'اندیکاتورها و منطق' : 'Indicators & Logic'}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {rules.indicators.map((ind) => (
                      <span key={ind} dir="ltr" className="px-2.5 py-0.5 rounded-lg badge-signal font-bold text-[11px]">
                        {ind}
                      </span>
                    ))}
                    <span dir="ltr" className="px-2.5 py-0.5 rounded-lg surface-soft font-num text-[11px] text-sub">
                      EMA {rules.emaFast}/{rules.emaSlow} · RSI {rules.rsiOversold}/{rules.rsiOverbought}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              {rules && rules.symbols.length > 0 && (
                <select
                  value={testSymbol}
                  onChange={(e) => setTestSymbol(e.target.value)}
                  aria-label={isFa ? 'نماد تست' : 'Backtest symbol'}
                  className="field py-2.5 px-3 text-xs font-num font-bold sm:w-36"
                  dir="ltr"
                >
                  {rules.symbols.map((sym) => (
                    <option key={sym} value={sym}>{sym}</option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={testBusy}
                onClick={() => void runTest()}
                className="btn-cobalt flex-1 py-3 rounded-2xl text-xs font-black inline-flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4" />
                <span>{testBusy ? '...' : isFa ? 'تست و شبیه‌سازی روی بازار زنده' : 'Test on Live Market Candles'}</span>
              </button>
            </div>
          </div>

          {testResult && (
            <div className="panel rounded-[28px] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="font-display font-bold text-sm text-main flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-jade" />
                  <span>
                    {isFa ? `نتیجه تست زنده ${testResult.symbol}` : `Live Backtest (${testResult.symbol})`}
                  </span>
                </h4>
                {testResult.latestSignal && (
                  <span className="badge-signal px-2.5 py-0.5 rounded-full text-[11px] font-black">
                    {testResult.latestSignal.signal}
                  </span>
                )}
              </div>

              {testResult.backtest && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center text-xs">
                    <div className="surface-soft rounded-2xl p-2.5">
                      <p dir="ltr" className={`font-num font-black text-sm ${testResult.backtest.metrics.netReturnPct >= 0 ? 'text-jade' : 'text-loss'}`}>
                        {testResult.backtest.metrics.netReturnPct >= 0 ? '+' : ''}
                        {testResult.backtest.metrics.netReturnPct.toFixed(2)}%
                      </p>
                      <p className="text-[10px] text-dim">{isFa ? 'بازده شبیه‌سازی' : 'Net Return'}</p>
                    </div>
                    <div className="surface-soft rounded-2xl p-2.5">
                      <p dir="ltr" className="font-num font-black text-sm text-main">
                        {testResult.backtest.metrics.winRatePct.toFixed(1)}%
                      </p>
                      <p className="text-[10px] text-dim">{isFa ? 'نرخ برد' : 'Win Rate'}</p>
                    </div>
                    <div className="surface-soft rounded-2xl p-2.5 col-span-2 sm:col-span-1">
                      <p dir="ltr" className="font-num font-black text-sm text-main">
                        {testResult.backtest.metrics.totalTrades}
                      </p>
                      <p className="text-[10px] text-dim">{isFa ? 'تعداد ترید' : 'Trades'}</p>
                    </div>
                  </div>
                  {testResult.backtest.equityCurve.length >= 2 && (
                    <div className="h-44 rounded-2xl surface-soft border hairline p-3">
                      <AreaChart
                        values={testResult.backtest.equityCurve.map((x) => x.equity)}
                        baseline={testResult.backtest.equityCurve[0]?.equity}
                        height={150}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="surface-soft rounded-2xl p-4 text-[11px] text-dim flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-jade shrink-0 mt-0.5" />
            <span>
              {isFa
                ? 'پس از فعال‌سازی، ربات ۲۴/۷ بازار را دقیقاً طبق قوانین آموزش‌دیده شما بررسی کرده و با مدیریت ۳ تارگت و استاپ‌لاس خودکار معامله باز می‌کند.'
                : 'Once activated, your bot checks markets 24/7 strictly following your trained rules with 3-TP & stop-loss protection.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
