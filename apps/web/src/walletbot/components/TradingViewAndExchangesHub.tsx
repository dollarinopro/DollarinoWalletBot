import { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react';
import type { QuantTimeframe } from '@dollarino/core';
import { api } from '../lib/api';

const SAMPLE_TV_WEBHOOK_TEXT = `🟢 DOLLARINO SIGNAL
Symbol: BTCUSDT
Direction: LONG
Timeframe: 15m
Entry: 96400
SL: 95100
TP1: 97900
TP2: 99400
Leverage: 5x`;

export function TradingViewAndExchangesHub({
  isFa,
  symbol,
  timeframe,
  onExecutedSignal,
}: {
  isFa: boolean;
  symbol: string;
  timeframe: QuantTimeframe;
  onExecutedSignal?: () => void;
}) {
  const [subTab, setSubTab] = useState<'tv_webhooks' | 'cex_connectors'>('tv_webhooks');

  // Webhook & TV Alerts State
  const [webhookPath, setWebhookPath] = useState('');
  const [templates, setTemplates] = useState<
    Array<{ id: string; nameFa: string; nameEn: string; descriptionFa: string }>
  >([]);
  const [alerts, setAlerts] = useState<
    Array<{
      id: string;
      name: string;
      symbol: string;
      timeframe: string;
      margin_usd: number;
      leverage: number;
      trigger_count: number;
      last_reason: string;
    }>
  >([]);
  const [selectedRuleId, setSelectedRuleId] = useState('RSI_OVERSOLD');
  const [alertMargin, setAlertMargin] = useState(25);
  const [alertLev, setAlertLev] = useState(5);
  const [rawSignalText, setRawSignalText] = useState(SAMPLE_TV_WEBHOOK_TEXT);
  const [parseFeedback, setParseFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // CEX / Perp Exchange Connections State
  const [providers, setProviders] = useState<
    Array<{ id: string; name: string; modeFa: string; modeEn: string; requiresSecret: boolean }>
  >([]);
  const [connections, setConnections] = useState<
    Array<{
      id: string;
      provider: string;
      label: string;
      api_key_masked: string;
      proxy_url: string | null;
      last_status: string;
    }>
  >([]);
  const [exProvider, setExProvider] = useState('hyperliquid');
  const [exLabel, setExLabel] = useState('Main Perp Account');
  const [exApiKey, setExApiKey] = useState('');
  const [exSecret, setExSecret] = useState('');
  const [exProxy, setExProxy] = useState('');
  const [exMsg, setExMsg] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [wh, ex] = await Promise.all([api.getProWebhooksOverview(), api.getProExchanges()]);
      setWebhookPath(wh.webhookPath);
      setTemplates(wh.templates || []);
      setAlerts(wh.alerts || []);
      setProviders(ex.supportedProviders || []);
      setConnections(ex.connections || []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const fullWebhookUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${webhookPath}` : webhookPath;

  return (
    <div className="space-y-4 rounded-2xl border border-slate-800/90 bg-[#070b14] p-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('tv_webhooks')}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
              subTab === 'tv_webhooks'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Webhook className="h-4 w-4" />
            {isFa
              ? 'پل وب‌هوک TradingView + ۱۹ آلارم رایگان اندیکاتوری'
              : 'TradingView Webhook Bridge & 19 Free Alerts'}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('cex_connectors')}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
              subTab === 'cex_connectors'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Link2 className="h-4 w-4" />
            {isFa
              ? 'اتصال صرافی‌های فیوچرز (Hyperliquid / Bitunix / Toobit / KCEX)'
              : 'Exchange API Connectors (Hyperliquid / Bitunix / Toobit / KCEX)'}
          </button>
        </div>
      </div>

      {subTab === 'tv_webhooks' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Left: Personal Webhook Endpoint + 19 Free TV Indicator Rules */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="flex items-center justify-between">
              <h4 className="flex items-center gap-1.5 text-sm font-extrabold text-cyan-300">
                <BellRing className="h-4 w-4" />
                {isFa ? 'آلارم رایگان بدون نیاز به اکانت پولی TradingView' : 'Zero-Subscription Free TV Alert Engine'}
              </h4>
            </div>

            {/* Dedicated Webhook URL */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="mb-1 text-[11px] text-slate-400">
                {isFa ? 'آدرس وب‌هوک اختصاصی کیف‌پول شما (برای اتصال مستقیم TradingView یا ربات تلگرام):' : 'Your Dedicated TradingView Webhook URL:'}
              </div>
              <div className="flex items-center gap-2">
                <code dir="ltr" className="flex-1 truncate rounded bg-slate-950 px-2 py-1 text-[11px] text-cyan-300">
                  {fullWebhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(fullWebhookUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="flex items-center gap-1 rounded-lg bg-cyan-500/20 px-2.5 py-1 text-xs font-bold text-cyan-300 hover:bg-cyan-500/30"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? (isFa ? 'کپی شد' : 'Copied') : isFa ? 'کپی' : 'Copy'}
                </button>
              </div>
            </div>

            {/* Create Free Server-Side Indicator Alert */}
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] text-slate-400">
                  {isFa ? 'انتخاب قانون اندیکاتوری (اجرای ۲۴/۷ روی سرور کلودفلر):' : 'Select Indicator Rule:'}
                </label>
                <select
                  value={selectedRuleId}
                  onChange={(e) => setSelectedRuleId(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {isFa ? t.nameFa : t.nameEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{isFa ? 'مارجین ($)' : 'Margin ($)'}</label>
                <input
                  type="number"
                  value={alertMargin}
                  onChange={(e) => setAlertMargin(Number(e.target.value))}
                  className="num w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{isFa ? 'اهرم (x)' : 'Leverage'}</label>
                <input
                  type="number"
                  value={alertLev}
                  onChange={(e) => setAlertLev(Number(e.target.value))}
                  className="num w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={async () => {
                    await api.createProTvAlert({
                      symbol,
                      timeframe,
                      indicatorId: selectedRuleId,
                      autoTrade: true,
                      marginUsd: alertMargin,
                      leverage: alertLev,
                    });
                    await refreshAll();
                  }}
                  className="flex w-full items-center justify-center gap-1 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-extrabold text-slate-950 hover:bg-cyan-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {isFa ? `ثبت روی ${symbol}` : `Add Alert (${symbol})`}
                </button>
              </div>
            </div>

            {/* Active Free Alerts List */}
            <div className="space-y-1.5 pt-1">
              {alerts.map((al) => (
                <div
                  key={al.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-200">
                      {al.name} <span className="text-cyan-400">({al.timeframe})</span>
                    </div>
                    <div className="text-[11px] text-slate-400">{al.last_reason}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteProTvAlert(al.id);
                      await refreshAll();
                    }}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Signal Parser & One-Click Telegram / TradingView Signal Executor */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <h4 className="flex items-center gap-1.5 text-sm font-extrabold text-emerald-300">
              <Zap className="h-4 w-4" />
              {isFa
                ? 'مترجم هوشمند سیگنال تلگرام / JSON و اجرای آنی در صندوق'
                : 'Smart Signal Parser (Telegram / JSON) & Instant Execution'}
            </h4>
            <p className="text-xs text-slate-400">
              {isFa
                ? 'هر سیگنال متنی کانال‌های تلگرام یا JSON تریدینگ‌ویو را جایگذاری کنید تا Entry، SL، TP1-TP3 استخراج و مستقیماً اجرا شود:'
                : 'Paste any Telegram VIP text signal or TradingView JSON payload to parse & execute:'}
            </p>
            <textarea
              dir="ltr"
              rows={7}
              value={rawSignalText}
              onChange={(e) => setRawSignalText(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-[#04070e] p-2.5 font-mono text-xs text-emerald-200"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await api.parseAndTestWebhookSignal({ rawSignal: rawSignalText, executeNow: false });
                    setParseFeedback(
                      isFa
                        ? `سیگنال معتبر شناسایی شد: ${res.signal.symbol} (${res.signal.direction}) · ورود ${res.signal.price}`
                        : `Valid Signal Parsed: ${res.signal.symbol} ${res.signal.direction}`
                    );
                  } catch (e) {
                    setParseFeedback(e instanceof Error ? e.message : 'Parse error');
                  }
                }}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-200 hover:border-cyan-500/50"
              >
                {isFa ? 'تست و استخراج سیگنال' : 'Test Parser'}
              </button>

              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await api.parseAndTestWebhookSignal({
                      rawSignal: rawSignalText,
                      executeNow: true,
                      marginUsd: alertMargin,
                    });
                    setParseFeedback(
                      res.executedPositionId
                        ? isFa
                          ? `پوزیشن با موفقیت در صندوق پرپچوال باز شد! (${res.executedPositionId})`
                          : `Executed Position ${res.executedPositionId}!`
                        : isFa
                          ? 'سیگنال ثبت شد (موجودی آزاد صندوق را بررسی کنید).'
                          : 'Signal logged.'
                    );
                    onExecutedSignal?.();
                  } catch (e) {
                    setParseFeedback(e instanceof Error ? e.message : 'Execution error');
                  }
                }}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
              >
                <Send className="h-3.5 w-3.5" />
                {isFa ? `اجرای آنی سیگنال ($${alertMargin})` : `Execute Signal Now ($${alertMargin})`}
              </button>
            </div>

            {parseFeedback && (
              <div className="flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{parseFeedback}</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* CEX / Perp Exchange Connections Panel */
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <h4 className="flex items-center gap-1.5 text-sm font-extrabold text-emerald-300">
              <KeyRound className="h-4 w-4" />
              {isFa ? 'افزودن اتصال صرافی یا Perp DEX (بدون دسترسی برداشت)' : 'Connect Exchange / Perp DEX Account'}
            </h4>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-slate-400">{isFa ? 'انتخاب صرافی:' : 'Provider:'}</label>
                <select
                  value={exProvider}
                  onChange={(e) => setExProvider(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-100"
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {isFa ? p.modeFa : p.modeEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">{isFa ? 'برچسب حساب:' : 'Account Label:'}</label>
                <input
                  value={exLabel}
                  onChange={(e) => setExLabel(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  {isFa ? 'رله پروکسی (اختیاری - Toobit):' : 'Relay Proxy URL (Optional):'}
                </label>
                <input
                  dir="ltr"
                  value={exProxy}
                  onChange={(e) => setExProxy(e.target.value)}
                  placeholder="https://relay.example.com"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>

              {exProvider !== 'kcex' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      {exProvider === 'hyperliquid' ? 'EVM / Agent Address' : 'API Key'}
                    </label>
                    <input
                      dir="ltr"
                      value={exApiKey}
                      onChange={(e) => setExApiKey(e.target.value)}
                      placeholder={exProvider === 'hyperliquid' ? '0x...' : 'API Key'}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      {exProvider === 'hyperliquid' ? 'Agent Private Key (Trade-Only)' : 'API Secret'}
                    </label>
                    <input
                      dir="ltr"
                      type="password"
                      value={exSecret}
                      onChange={(e) => setExSecret(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                    />
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={async () => {
                try {
                  await api.connectProExchange({
                    provider: exProvider,
                    label: exLabel,
                    apiKey: exApiKey,
                    apiSecret: exSecret,
                    proxyUrl: exProxy,
                  });
                  setExApiKey('');
                  setExSecret('');
                  setExMsg(isFa ? 'اتصال صرافی با رمزنگاری امن ثبت شد.' : 'Exchange connected securely.');
                  await refreshAll();
                } catch (e) {
                  setExMsg(e instanceof Error ? e.message : 'Connection failed');
                }
              }}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
            >
              <ShieldCheck className="h-4 w-4" />
              {isFa ? 'ذخیره و تست اتصال صرافی' : 'Verify & Save Exchange'}
            </button>

            {exMsg && <div className="text-xs font-semibold text-cyan-300">{exMsg}</div>}
          </div>

          {/* Connected Exchanges List */}
          <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <h4 className="text-sm font-extrabold text-slate-200">
              {isFa ? `حساب‌های متصل (${connections.length})` : `Active Exchange Bridges (${connections.length})`}
            </h4>
            {connections.length === 0 ? (
              <p className="text-xs text-slate-400">
                {isFa
                  ? 'در حال حاضر معاملات روی موتور آن‌چین Hyperliquid / Paper Vault اجرا می‌شوند. برای اتصال حساب شخصی Bitunix، Toobit، KCEX یا Agent Wallet هایپرلیکویید از فرم روبه‌رو استفاده کنید.'
                  : 'Currently routing via built-in Hyperliquid / Paper Vault. Add Bitunix, Toobit, KCEX, or Hyperliquid Agent keys on the left.'}
              </p>
            ) : (
              connections.map((cn) => (
                <div
                  key={cn.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-extrabold uppercase text-emerald-300">
                      {cn.provider} · <span className="text-slate-100">{cn.label}</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      Key: {cn.api_key_masked} · Status: {cn.last_status}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteProExchange(cn.id);
                      await refreshAll();
                    }}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
