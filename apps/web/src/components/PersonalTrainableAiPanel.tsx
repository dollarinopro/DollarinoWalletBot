import { useCallback, useEffect, useState } from 'react';
import { Bot, BrainCircuit, CheckCircle2, Send, Sparkles, Zap } from 'lucide-react';
import { QUANT_STRATEGIES_CATALOG } from '@dollarino/core';
import { api } from '../lib/api';

const QUICK_PROMPTS_FA = [
  'فقط در روند صعودی تایم‌فریم ۱۵ دقیقه با اهرم ۵ و موتور ورتکس اسکوئیز وارد لانگ شو',
  'استراتژی سوئینگ ۴ ساعته دوطرفه با حد ضرر مبتنی بر ATR و موتور نکسوس کوانتوم تنظیم کن',
  'سبک اسکلپ ۵ دقیقه با اهرم ۳ و شکار استاپ‌هانت ایجس فعال کن',
];

export function PersonalTrainableAiPanel({ isFa }: { isFa: boolean }) {
  const [agentName, setAgentName] = useState('ایجنت کوانت شخصی من (My AI)');
  const [isActive, setIsActive] = useState(false);
  const [rules, setRules] = useState<{
    style: string;
    timeframe: string;
    directionMode: string;
    riskMode: string;
    slAtrMult: number;
    stopLossPct: number;
    takeProfitPct: number;
    quantEngine: string;
    maxLeverage: number;
  } | null>(null);
  const [history, setHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string; ts: string }>>([]);
  const [input, setInput] = useState('');
  const [training, setTraining] = useState(false);

  const loadAgent = useCallback(async () => {
    try {
      const res = await api.getPersonalMyAi();
      setAgentName(res.agentName);
      setIsActive(res.isActive);
      setRules(res.rules);
      setHistory(res.history || []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadAgent();
  }, [loadAgent]);

  const submitInstruction = async (textToSend?: string) => {
    const msg = (textToSend ?? input).trim();
    if (!msg) return;
    setTraining(true);
    try {
      const res = await api.trainPersonalMyAi({ instruction: msg });
      setRules(res.rules);
      setHistory(res.history || []);
      if (!textToSend) setInput('');
    } finally {
      setTraining(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left: Natural Language Trainer Chat */}
      <div className="lg:col-span-7 glass-card rounded-3xl p-4 border border-[var(--glass-border)] flex flex-col justify-between space-y-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="h-9 w-9 rounded-2xl bg-violet-500/15 border border-violet-500/35 grid place-items-center text-violet-400">
                <BrainCircuit className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-main">{agentName}</h3>
                <p className="text-[11px] text-sub">
                  {isFa
                    ? 'قوانین معاملاتی خودتان را به زبان فارسی بنویسید تا ایجنت کوانت اختصاصی شما آموزش ببیند'
                    : 'Teach your personal trading agent in plain language — compiled into strict causal parameters'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                const res = await api.trainPersonalMyAi({ isActive: !isActive });
                setIsActive(res.isActive);
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${
                isActive
                  ? 'bg-emerald-500 text-slate-950'
                  : 'surface-soft border border-[var(--line-strong)] text-main'
              }`}
            >
              {isActive
                ? isFa
                  ? '● ایجنت شخصی فعال است'
                  : '● Personal AI Active'
                : isFa
                  ? 'فعال‌سازی ایجنت در ربات'
                  : 'Activate Personal AI'}
            </button>
          </div>

          {/* Quick Training Prompts */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {QUICK_PROMPTS_FA.map((pr, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => void submitInstruction(pr)}
                className="text-start rounded-xl surface-soft border hairline px-2.5 py-1.5 text-[11px] text-sub hover:text-main hover:border-violet-500/40 cursor-pointer"
              >
                <Sparkles className="w-3 h-3 inline me-1 text-violet-400" />
                {pr}
              </button>
            ))}
          </div>
        </div>

        {/* Conversation Log */}
        <div className="max-h-64 overflow-y-auto space-y-2 rounded-2xl surface-soft p-3 border hairline">
          {history.length === 0 ? (
            <div className="text-xs text-dim py-6 text-center">
              {isFa
                ? 'یک دستور معاملاتی بنویسید یا از نمونه‌های بالا انتخاب کنید تا قوانین ایجنت استخراج شود.'
                : 'Send an instruction above to compile custom trading rules.'}
            </div>
          ) : (
            history.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-2xl px-3 py-2 text-xs ${
                  m.role === 'user'
                    ? 'bg-violet-600/20 border border-violet-500/30 text-main ms-8'
                    : 'bg-emerald-500/10 border border-emerald-500/25 text-main me-8'
                }`}
              >
                <div className="text-[10px] font-bold text-dim mb-0.5">
                  {m.role === 'user' ? (isFa ? 'شما' : 'Trader') : isFa ? 'مربی کوانت دلارینو' : 'Quant Trainer'}
                </div>
                <div>{m.content}</div>
              </div>
            ))
          )}
        </div>

        {/* Input Box */}
        <div className="flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submitInstruction();
            }}
            placeholder={
              isFa
                ? 'مثلاً: فقط پوزیشن لانگ در تایم ۱ ساعته با اهرم ۴ و موتور کرونوس VWAP باز کن...'
                : 'e.g. Trade 1h LONG_ONLY with 4x leverage using Chronos VWAP and ATR stop loss...'
            }
            className="flex-1 rounded-2xl surface-soft border border-[var(--line-strong)] px-3.5 py-2.5 text-xs text-main focus:outline-none"
          />
          <button
            type="button"
            disabled={training}
            onClick={() => void submitInstruction()}
            className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {training ? (isFa ? 'در حال آموزش...' : 'Training...') : isFa ? 'آموزش ایجنت' : 'Train AI'}
          </button>
        </div>
      </div>

      {/* Right: Live Compiled Quant Matrix */}
      <div className="lg:col-span-5 glass-card rounded-3xl p-4 border border-[var(--glass-border)] space-y-3">
        <h4 className="text-sm font-black text-main flex items-center gap-2">
          <Bot className="w-4 h-4 text-emerald-400" />
          {isFa ? 'پارامترهای کامپایل‌شده ایجنت شما' : 'Compiled Agent Rule Matrix'}
        </h4>

        {rules && (
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="surface-soft rounded-2xl p-3 border hairline">
              <div className="text-[10px] text-dim">{isFa ? 'موتور پایه کوانت' : 'Core Quant Engine'}</div>
              <div className="font-black text-violet-400 mt-0.5">
                {QUANT_STRATEGIES_CATALOG.find((s) => s.key === rules.quantEngine)?.code || rules.quantEngine}
              </div>
            </div>
            <div className="surface-soft rounded-2xl p-3 border hairline">
              <div className="text-[10px] text-dim">{isFa ? 'سبک و تایم‌فریم' : 'Style & Timeframe'}</div>
              <div className="font-black text-main mt-0.5">
                {rules.style} · {rules.timeframe}
              </div>
            </div>
            <div className="surface-soft rounded-2xl p-3 border hairline">
              <div className="text-[10px] text-dim">{isFa ? 'جهت مجاز معاملات' : 'Direction Mode'}</div>
              <div className="font-black text-emerald-400 mt-0.5">{rules.directionMode}</div>
            </div>
            <div className="surface-soft rounded-2xl p-3 border hairline">
              <div className="text-[10px] text-dim">{isFa ? 'مدل حد ضرر و اهرم' : 'Risk & Max Leverage'}</div>
              <div className="num font-black text-amber-400 mt-0.5">
                {rules.riskMode} · {rules.maxLeverage}x
              </div>
            </div>
          </div>
        )}

        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-3 text-[11px] text-sub space-y-1">
          <div className="font-black text-emerald-400 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isFa ? 'متصل به شورای هوش مصنوعی و خزانه غیرحضانتی' : 'Synced with AI Council & Non-Custodial Vault'}
          </div>
          <p>
            {isFa
              ? 'قوانین آموزش‌داده‌شده بدون هیچ‌گونه Repaint روی کندل‌های بسته‌شده اجرا شده و از فیلترهای ایمنی سپر ضدکلاهبرداری عبور می‌کنند.'
              : 'Trained rules execute strictly on closed candles with zero lookahead and full wallet risk guardrails.'}
          </p>
        </div>
      </div>
    </div>
  );
}
