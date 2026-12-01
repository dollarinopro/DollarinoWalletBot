import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Code2,
  FileCode2,
  Play,
  Rocket,
  Save,
  Sparkles,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import type { QuantTimeframe } from '@dollarino/core';
import { api } from '../lib/api';
import type { CustomPineOverlayData } from './TvSuperChartPro';

const DEFAULT_PINE_V6_CODE = `//@version=6
strategy("Dollarino Quantum EMA + RSI v6", overlay=true)
fastLen = input.int(12, "Fast EMA")
slowLen = input.int(26, "Slow EMA")
rsiLen  = input.int(14, "RSI Filter")

fastEma = ta.ema(close, fastLen)
slowEma = ta.ema(close, slowLen)
rVal    = ta.rsi(close, rsiLen)

plot(fastEma, "EMA Fast", color=color.aqua, linewidth=2)
plot(slowEma, "EMA Slow", color=color.orange, linewidth=2)

longCond  = ta.crossover(fastEma, slowEma) and rVal > 48
shortCond = ta.crossunder(fastEma, slowEma) and rVal < 52

strategy.entry("Long", strategy.long, when=longCond)
strategy.entry("Short", strategy.short, when=shortCond)
`;

export function PineScriptIdeDock({
  isFa,
  symbol,
  timeframe,
  onApplyOverlay,
  onClearOverlay,
  onClose,
}: {
  isFa: boolean;
  symbol: string;
  timeframe: QuantTimeframe;
  onApplyOverlay: (ov: CustomPineOverlayData) => void;
  onClearOverlay: () => void;
  onClose?: () => void;
}) {
  const [language, setLanguage] = useState<'pine' | 'python' | 'visual'>('pine');
  const [scriptName, setScriptName] = useState('Dollarino Quantum EMA + RSI v6');
  const [code, setCode] = useState(DEFAULT_PINE_V6_CODE);
  const [samples, setSamples] = useState<
    Array<{
      id: string;
      nameFa: string;
      nameEn: string;
      language: 'pine' | 'python' | 'visual';
      category: string;
      code: string;
    }>
  >([]);
  const [savedScripts, setSavedScripts] = useState<
    Array<{
      id: string;
      name: string;
      language: 'pine' | 'python' | 'visual';
      code: string;
      is_active_bot: number;
    }>
  >([]);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [logs, setLogs] = useState<Array<{ time: number; level: string; message: string }>>([]);
  const [backtest, setBacktest] = useState<{
    netPnlUsd: number;
    netReturnPct: number;
    totalTrades: number;
    winRatePct: number;
    profitFactor: number;
    maxDrawdownPct: number;
    trades: Array<{
      id: number;
      direction: 'LONG' | 'SHORT';
      entryPrice: number;
      exitPrice: number;
      netPnlUsd: number;
      pnlPct: number;
      reason: string;
    }>;
  } | null>(null);
  const [bottomTab, setBottomTab] = useState<'tester' | 'console' | 'library'>('tester');

  const loadLibrary = useCallback(async () => {
    try {
      const res = await api.getProIdeSamples();
      setSamples(res.samples || []);
      setSavedScripts(res.saved || []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const handleCompileAndRun = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.evaluateProScript({
        language,
        code,
        symbol,
        timeframe,
        initialCapitalUsd: 1000,
        leverage: 5,
      });
      setErrors(res.eval.errors || []);
      setLogs(res.eval.logs || []);
      setBacktest(res.backtest);
      if (res.eval.valid) {
        onApplyOverlay({
          title: res.eval.title || scriptName,
          plots: res.eval.plots || [],
          hlines: res.eval.hlines || [],
          markers: res.eval.markers || [],
          tables: res.eval.tables || [],
        });
        setStatusMsg(
          isFa
            ? `کامپایل موفق! ${res.eval.plots.length} خط اندیکاتور و ${res.eval.markers.length} سیگنال روی چارت رسم شد.`
            : `Compiled! Plotted ${res.eval.plots.length} series & ${res.eval.markers.length} signals on chart.`
        );
      }
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'Compile error']);
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (activateOnBot: boolean) => {
    setBusy(true);
    try {
      await api.saveProScript({
        name: scriptName,
        language,
        code,
        timeframe,
        symbol,
        activateOnBot,
      });
      await loadLibrary();
      setStatusMsg(
        activateOnBot
          ? isFa
            ? 'اسکریپت ذخیره شد و به عنوان موتور فعال ربات تنظیم گردید.'
            : 'Script saved and activated on live bot.'
          : isFa
            ? 'اسکریپت در کتابخانه شخصی ذخیره شد.'
            : 'Script saved to personal library.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-purple-500/35 bg-[#070b14] p-3.5 shadow-2xl">
      {/* Top IDE Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-xl bg-purple-500/15 px-3 py-1 text-xs font-extrabold text-purple-300">
            <Code2 className="h-4 w-4" />
            {isFa ? 'محیط کدنویسی Pine Script v6 / Python' : 'Pine Script v6 & Python Strategy IDE'}
          </span>

          {(['pine', 'python', 'visual'] as const).map((langOpt) => (
            <button
              key={langOpt}
              type="button"
              onClick={() => setLanguage(langOpt)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold uppercase ${
                language === langOpt
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              {langOpt === 'pine' ? 'Pine v6' : langOpt === 'python' ? 'Python Quant' : 'Visual JSON'}
            </button>
          ))}

          <input
            value={scriptName}
            onChange={(e) => setScriptName(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-100 focus:border-cyan-500 focus:outline-none"
            placeholder={isFa ? 'نام استراتژی...' : 'Strategy Name...'}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleCompileAndRun}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-lg hover:opacity-95 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {busy
              ? isFa
                ? 'در حال کامپایل...'
                : 'Compiling...'
              : isFa
                ? 'اجرا روی چارت + بک‌تست'
                : 'Add to Chart & Backtest'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleSave(false)}
            className="flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-cyan-500/50"
          >
            <Save className="h-3.5 w-3.5 text-cyan-400" />
            {isFa ? 'ذخیره' : 'Save'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleSave(true)}
            className="flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
          >
            <Rocket className="h-3.5 w-3.5" />
            {isFa ? 'اتصال به ربات زنده' : 'Activate on Bot'}
          </button>

          <button
            type="button"
            onClick={onClearOverlay}
            className="rounded-xl border border-slate-800 px-2 py-1.5 text-xs text-slate-400 hover:text-rose-300"
          >
            {isFa ? 'پاک‌سازی از چارت' : 'Clear Overlay'}
          </button>

          {onClose && (
            <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Preset Selector Bar */}
      <div className="mb-2.5 flex items-center gap-2 overflow-x-auto pb-1">
        <span className="shrink-0 text-[11px] font-semibold text-slate-400">
          <Sparkles className=" me-1 inline h-3.5 w-3.5 text-amber-400" />
          {isFa ? 'قالب‌های آماده Pine v6 / Python:' : 'Built-in Templates:'}
        </span>
        {samples.slice(0, 8).map((smp) => (
          <button
            key={smp.id}
            type="button"
            onClick={() => {
              setLanguage(smp.language);
              setScriptName(isFa ? smp.nameFa : smp.nameEn);
              setCode(smp.code);
            }}
            className="shrink-0 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1 text-[11px] text-slate-300 hover:border-purple-500/50 hover:text-purple-200"
          >
            {isFa ? smp.nameFa : smp.nameEn}
          </button>
        ))}
      </div>

      {/* Code Editor Textarea (LTR Monospace) */}
      <textarea
        dir="ltr"
        spellCheck={false}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        rows={10}
        className="w-full rounded-xl border border-slate-800 bg-[#04070e] p-3 font-mono text-xs leading-relaxed text-cyan-100 focus:border-purple-500/60 focus:outline-none"
      />

      {statusMsg && (
        <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errors.length > 0 && (
        <div className="mt-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
          {errors.map((err, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span dir="ltr">{err}</span>
            </div>
          ))}
        </div>
      )}

      {/* Bottom Strategy Tester / Console / Saved Scripts Tabs */}
      <div className="mt-3 border-t border-slate-800 pt-2.5">
        <div className="mb-2 flex items-center gap-2">
          {[
            { id: 'tester', fa: 'تستر استراتژی (Backtest)', en: 'Strategy Tester' },
            { id: 'console', fa: `کنسول لاگ (${logs.length})`, en: `Pine Console (${logs.length})` },
            { id: 'library', fa: `اسکریپت‌های ذخیره‌شده (${savedScripts.length})`, en: `Saved Scripts (${savedScripts.length})` },
          ].map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setBottomTab(tb.id as typeof bottomTab)}
              className={`rounded-lg px-3 py-1 text-xs font-bold ${
                bottomTab === tb.id ? 'bg-slate-800 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {isFa ? tb.fa : tb.en}
            </button>
          ))}
        </div>

        {bottomTab === 'tester' && (
          <div>
            {!backtest ? (
              <p className="py-3 text-xs text-slate-400">
                {isFa
                  ? 'روی دکمه «اجرا روی چارت + بک‌تست» کلیک کنید تا بازده، افت سرمایه و لیست معاملات اسکریپت محاسبه شود.'
                  : 'Click "Add to Chart & Backtest" to simulate script performance on real candles.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
                    <div className="text-[10px] text-slate-400">{isFa ? 'سود خالص ($1,000)' : 'Net PnL'}</div>
                    <div
                      className={`num text-sm font-extrabold ${
                        backtest.netPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {backtest.netPnlUsd >= 0 ? '+' : ''}${backtest.netPnlUsd} ({backtest.netReturnPct}%)
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
                    <div className="text-[10px] text-slate-400">{isFa ? 'نرخ برد (Win Rate)' : 'Win Rate'}</div>
                    <div className="num text-sm font-extrabold text-cyan-300">{backtest.winRatePct}%</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
                    <div className="text-[10px] text-slate-400">{isFa ? 'تعداد معاملات' : 'Total Trades'}</div>
                    <div className="num text-sm font-extrabold text-slate-100">{backtest.totalTrades}</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
                    <div className="text-[10px] text-slate-400">Profit Factor</div>
                    <div className="num text-sm font-extrabold text-purple-300">{backtest.profitFactor}</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
                    <div className="text-[10px] text-slate-400">Max Drawdown</div>
                    <div className="num text-sm font-extrabold text-amber-300">-{backtest.maxDrawdownPct}%</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {bottomTab === 'console' && (
          <div className="max-h-36 overflow-y-auto rounded-xl bg-slate-950 p-2.5 font-mono text-xs text-slate-300">
            {logs.length === 0 ? (
              <span className="text-slate-500">
                <TerminalIcon className="me-1 inline h-3.5 w-3.5" />
                No `log.info()` output yet.
              </span>
            ) : (
              logs.map((l, idx) => (
                <div key={idx} dir="ltr">
                  [{l.level.toUpperCase()}] {l.message}
                </div>
              ))
            )}
          </div>
        )}

        {bottomTab === 'library' && (
          <div className="grid gap-2 sm:grid-cols-2">
            {savedScripts.length === 0 ? (
              <div className="text-xs text-slate-500">
                {isFa ? 'هنوز اسکریپتی ذخیره نکرده‌اید.' : 'No saved scripts yet.'}
              </div>
            ) : (
              savedScripts.map((sc) => (
                <div
                  key={sc.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-2.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setScriptName(sc.name);
                      setLanguage(sc.language);
                      setCode(sc.code);
                    }}
                    className="flex items-center gap-2 text-start text-xs font-bold text-slate-200 hover:text-cyan-300"
                  >
                    <FileCode2 className="h-4 w-4 text-purple-400" />
                    <span>{sc.name}</span>
                    {sc.is_active_bot ? (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                        <Bot className="me-0.5 inline h-3 w-3" />
                        ACTIVE
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteProScript(sc.id);
                      await loadLibrary();
                    }}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
