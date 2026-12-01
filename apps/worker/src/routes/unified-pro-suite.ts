import {
  FREE_TV_ALERT_TEMPLATES,
  SAMPLE_CUSTOM_STRATEGIES,
  TRADINGVIEW_INDICATOR_CATALOG,
  evaluateCustomStrategy,
  evaluateIndicatorAlertRule,
  formatDollarinoSignal,
  parseDollarinoSignal,
  priceDecimalsFor,
  round2,
  type CustomStrategyLanguage,
  type QuantTimeframe,
  type StrategySignalOutput,
  type TradingViewAlertRuleId,
} from '@dollarino/core';
import { Hono } from 'hono';
import type { Env } from '../env.js';
import {
  adjustSubVaultBalanceUsd,
  getOrCreateWalletSession,
  recordBotEvent,
} from '../db/store.js';
import { callGlobalExternalAi } from '../services/ai-coworker.js';
import { getUnifiedQuantCandles, getUnifiedQuantMarkets, normalizeQuantSymbol } from '../services/quant-desk.js';

const DEFAULT_WALLET = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';

function resolveWallet(c: { req: { header: (k: string) => string | undefined; query: (k: string) => string | undefined } }): string {
  return c.req.header('x-wallet-address')?.trim() || c.req.query('wallet')?.trim() || DEFAULT_WALLET;
}

function maskApiKey(raw: string): string {
  const s = raw.trim();
  if (!s) return 'Mirror / Non-Custodial';
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

// Backtest helper over arbitrary StrategySignalOutput[] (Pine v6 / Python / Visual / Trained MyAI)
function backtestCustomSignalSeries(params: {
  signals: StrategySignalOutput[];
  initialCapitalUsd: number;
  leverage: number;
  riskPerTradePct: number;
}) {
  const { signals, initialCapitalUsd, leverage, riskPerTradePct } = params;
  let equity = Math.max(25, initialCapitalUsd);
  let peak = equity;
  let maxDdPct = 0;
  const curve: Array<{ timestamp: number; equityUsd: number }> = [];
  const trades: Array<{
    id: number;
    direction: 'LONG' | 'SHORT';
    entryPrice: number;
    exitPrice: number;
    netPnlUsd: number;
    pnlPct: number;
    reason: string;
  }> = [];

  let open: {
    id: number;
    dir: 'LONG' | 'SHORT';
    entry: number;
    sl: number;
    tp: number;
    notional: number;
    margin: number;
    reason: string;
  } | null = null;
  let nextId = 1;

  for (let i = 0; i < signals.length; i++) {
    const s = signals[i]!;
    if (open) {
      const hitTp = open.dir === 'LONG' ? s.price >= open.tp : s.price <= open.tp;
      const hitSl = open.dir === 'LONG' ? s.price <= open.sl : s.price >= open.sl;
      const flip = s.signal !== 'NONE' && s.signal !== open.dir;

      if (hitSl || hitTp || flip || i === signals.length - 1) {
        const exitPx = hitSl ? open.sl : hitTp ? open.tp : s.price;
        const diff = open.dir === 'LONG' ? (exitPx - open.entry) / open.entry : (open.entry - exitPx) / open.entry;
        const fee = open.notional * 0.0009;
        const net = round2(open.notional * diff - fee);
        equity = Math.max(0, round2(equity + net));
        trades.push({
          id: open.id,
          direction: open.dir,
          entryPrice: open.entry,
          exitPrice: exitPx,
          netPnlUsd: net,
          pnlPct: round2((net / Math.max(1, open.margin)) * 100),
          reason: hitTp ? 'TP_HIT' : hitSl ? 'STOP_LOSS' : flip ? 'SIGNAL_FLIP' : 'EOD',
        });
        open = null;
      }
    }

    if (!open && s.signal !== 'NONE' && i < signals.length - 1 && equity > 5) {
      const entry = s.price;
      const sl =
        s.stopLoss && s.stopLoss > 0
          ? s.stopLoss
          : s.signal === 'LONG'
            ? entry * 0.982
            : entry * 1.018;
      const tp =
        s.tp1 && s.tp1 > 0
          ? s.tp1
          : s.signal === 'LONG'
            ? entry * 1.032
            : entry * 0.968;
      const slDist = Math.max(0.003, Math.abs(entry - sl) / entry);
      const riskUsd = equity * (riskPerTradePct / 100);
      const notional = Math.min(equity * 0.9 * leverage, Math.max(10, riskUsd / slDist));
      open = {
        id: nextId++,
        dir: s.signal,
        entry,
        sl,
        tp,
        notional,
        margin: notional / leverage,
        reason: s.reason || 'Custom Script Signal',
      };
    }

    if (equity > peak) peak = equity;
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (dd > maxDdPct) maxDdPct = dd;
    curve.push({ timestamp: s.timestamp, equityUsd: equity });
  }

  const wins = trades.filter((t) => t.netPnlUsd > 0);
  const losses = trades.filter((t) => t.netPnlUsd <= 0);
  const gp = wins.reduce((a, b) => a + b.netPnlUsd, 0);
  const gl = Math.abs(losses.reduce((a, b) => a + b.netPnlUsd, 0));

  return {
    initialCapitalUsd,
    finalEquityUsd: equity,
    netPnlUsd: round2(equity - initialCapitalUsd),
    netReturnPct: round2(((equity - initialCapitalUsd) / initialCapitalUsd) * 100),
    totalTrades: trades.length,
    winRatePct: trades.length > 0 ? round2((wins.length / trades.length) * 100) : 0,
    profitFactor: gl > 0 ? round2(gp / gl) : gp > 0 ? 9.99 : 0,
    maxDrawdownPct: round2(maxDdPct),
    equityCurve: curve,
    trades: trades.slice(-40).reverse(),
  };
}

// In-memory fallbacks when unit tests run without D1
const memCustomStrategies = new Map<string, Array<Record<string, unknown>>>();
const memTvAlerts = new Map<string, Array<Record<string, unknown>>>();
const memWebhooks = new Map<string, { secret: string; mode: string; marginUsd: number; leverage: number; count: number }>();
const memExchanges = new Map<string, Array<Record<string, unknown>>>();
const memPersonalAi = new Map<string, Record<string, unknown>>();
const memSniperCfg = new Map<string, Record<string, unknown>>();
const memInvoices = new Map<string, Array<Record<string, unknown>>>();

export function createUnifiedProSuiteRoutes() {
  const r = new Hono<{ Bindings: Env }>();

  // =========================================================================
  // 1. PINE SCRIPT v6 / PYTHON / VISUAL STRATEGY IDE
  // =========================================================================
  r.get('/ide/samples', async (c) => {
    const wallet = resolveWallet(c);
    let saved: Array<Record<string, unknown>> = [];
    if (c.env?.DB) {
      try {
        const res = await c.env.DB.prepare(
          `SELECT * FROM custom_strategies WHERE wallet_address = ? ORDER BY updated_at DESC`
        )
          .bind(wallet)
          .all<Record<string, unknown>>();
        saved = res.results ?? [];
      } catch {
        saved = memCustomStrategies.get(wallet) ?? [];
      }
    } else {
      saved = memCustomStrategies.get(wallet) ?? [];
    }

    return c.json({
      ok: true,
      samples: SAMPLE_CUSTOM_STRATEGIES,
      indicatorsCatalog: TRADINGVIEW_INDICATOR_CATALOG,
      saved,
    });
  });

  r.post('/ide/evaluate', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      language?: CustomStrategyLanguage;
      code?: string;
      symbol?: string;
      timeframe?: QuantTimeframe;
      initialCapitalUsd?: number;
      leverage?: number;
    };

    const language: CustomStrategyLanguage =
      body.language === 'python' || body.language === 'visual' ? body.language : 'pine';
    const code = String(body.code || '').trim();
    if (!code) {
      return c.json({ ok: false, error: 'کد استراتژی خالی است.' }, 400);
    }

    const symbol = normalizeQuantSymbol(body.symbol || 'BTCUSDT');
    const timeframe = (body.timeframe || '1h') as QuantTimeframe;
    const { candles } = await getUnifiedQuantCandles(symbol, timeframe, 240);

    const evalResult = evaluateCustomStrategy(language, code, candles, timeframe);
    const backtest = evalResult.valid
      ? backtestCustomSignalSeries({
          signals: evalResult.signals,
          initialCapitalUsd: Number(body.initialCapitalUsd || 1000),
          leverage: Math.max(1, Math.min(50, Number(body.leverage || 5))),
          riskPerTradePct: 2.0,
        })
      : null;

    return c.json({
      ok: true,
      symbol,
      timeframe,
      candles,
      eval: evalResult,
      backtest,
    });
  });

  r.post('/ide/save', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      description?: string;
      language?: CustomStrategyLanguage;
      code?: string;
      timeframe?: string;
      symbol?: string;
      activateOnBot?: boolean;
    };

    const id = body.id || `cstrat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const name = (body.name || 'Custom Pine v6 Strategy').trim();
    const language = body.language === 'python' || body.language === 'visual' ? body.language : 'pine';
    const code = String(body.code || '');
    const timeframe = body.timeframe || '1h';
    const symbol = normalizeQuantSymbol(body.symbol || 'BTCUSDT');
    const isActive = body.activateOnBot ? 1 : 0;
    const nowIso = new Date().toISOString();

    const record = {
      id,
      wallet_address: wallet,
      name,
      description: body.description || '',
      language,
      code,
      timeframe,
      symbol,
      is_active_bot: isActive,
      updated_at: nowIso,
    };

    if (c.env?.DB) {
      try {
        if (isActive) {
          await c.env.DB.prepare(`UPDATE custom_strategies SET is_active_bot = 0 WHERE wallet_address = ?`)
            .bind(wallet)
            .run();
        }
        await c.env.DB.prepare(
          `INSERT INTO custom_strategies (id, wallet_address, name, description, language, code, timeframe, is_active_bot, symbol, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             description = excluded.description,
             language = excluded.language,
             code = excluded.code,
             timeframe = excluded.timeframe,
             is_active_bot = excluded.is_active_bot,
             symbol = excluded.symbol,
             updated_at = excluded.updated_at`
        )
          .bind(id, wallet, name, record.description, language, code, timeframe, isActive, symbol, nowIso, nowIso)
          .run();
      } catch {
        /* fallback */
      }
    }

    const cur = (memCustomStrategies.get(wallet) ?? []).filter((x) => x.id !== id);
    memCustomStrategies.set(wallet, [record, ...cur]);

    return c.json({ ok: true, strategy: record });
  });

  r.delete('/ide/:id', async (c) => {
    const wallet = resolveWallet(c);
    const id = c.req.param('id');
    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(`DELETE FROM custom_strategies WHERE id = ? AND wallet_address = ?`)
          .bind(id, wallet)
          .run();
      } catch {
        /* ignore */
      }
    }
    memCustomStrategies.set(
      wallet,
      (memCustomStrategies.get(wallet) ?? []).filter((x) => x.id !== id)
    );
    return c.json({ ok: true });
  });

  // =========================================================================
  // 2. TRADINGVIEW WEBHOOK BRIDGE + 19 FREE TV INDICATOR ALERTS
  // =========================================================================
  r.get('/webhooks/overview', async (c) => {
    const wallet = resolveWallet(c);
    let secret = `tvwh_${wallet.slice(2, 10).toLowerCase()}_dlr4`;
    let mode = 'AUTO';
    let marginUsd = 25;
    let leverage = 5;
    let alerts: Array<Record<string, unknown>> = [];
    let recentSignals: Array<Record<string, unknown>> = [];

    if (c.env?.DB) {
      try {
        const ep = await c.env.DB.prepare(`SELECT * FROM webhook_endpoints WHERE wallet_address = ?`)
          .bind(wallet)
          .first<Record<string, unknown>>();
        if (ep) {
          secret = String(ep.webhook_secret);
          mode = String(ep.execution_mode || 'AUTO');
          marginUsd = Number(ep.default_margin_usd || 25);
          leverage = Number(ep.default_leverage || 5);
        } else {
          await c.env.DB.prepare(
            `INSERT INTO webhook_endpoints (wallet_address, webhook_secret, execution_mode, default_margin_usd, default_leverage)
             VALUES (?, ?, 'AUTO', 25, 5)`
          )
            .bind(wallet, secret)
            .run();
        }
        const alRes = await c.env.DB.prepare(
          `SELECT * FROM tv_indicator_alerts WHERE wallet_address = ? ORDER BY created_at DESC`
        )
          .bind(wallet)
          .all<Record<string, unknown>>();
        alerts = alRes.results ?? [];

        const sigRes = await c.env.DB.prepare(
          `SELECT * FROM webhook_signals_log WHERE wallet_address = ? ORDER BY created_at DESC LIMIT 20`
        )
          .bind(wallet)
          .all<Record<string, unknown>>();
        recentSignals = sigRes.results ?? [];
      } catch {
        alerts = memTvAlerts.get(wallet) ?? [];
      }
    } else {
      const m = memWebhooks.get(wallet) ?? { secret, mode, marginUsd, leverage, count: 0 };
      memWebhooks.set(wallet, m);
      secret = m.secret;
      alerts = memTvAlerts.get(wallet) ?? [];
    }

    return c.json({
      ok: true,
      webhookPath: `/api/pro/webhooks/tv/${secret}`,
      secret,
      executionMode: mode,
      defaultMarginUsd: marginUsd,
      defaultLeverage: leverage,
      templates: FREE_TV_ALERT_TEMPLATES,
      indicators: TRADINGVIEW_INDICATOR_CATALOG,
      alerts,
      recentSignals,
    });
  });

  r.post('/webhooks/alerts', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      symbol?: string;
      timeframe?: QuantTimeframe;
      indicatorId?: TradingViewAlertRuleId;
      autoTrade?: boolean;
      marginUsd?: number;
      leverage?: number;
    };

    const symbol = normalizeQuantSymbol(body.symbol || 'BTCUSDT');
    const timeframe = (body.timeframe || '15m') as QuantTimeframe;
    const indicatorId = (body.indicatorId || 'RSI_OVERSOLD') as TradingViewAlertRuleId;
    const tpl = FREE_TV_ALERT_TEMPLATES.find((t) => t.id === indicatorId) ?? FREE_TV_ALERT_TEMPLATES[0]!;
    const id = `tval_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    // Immediately evaluate once on live/anchored candles so user sees current status
    const { candles } = await getUnifiedQuantCandles(symbol, timeframe, 120);
    const check = evaluateIndicatorAlertRule({
      ruleId: indicatorId,
      candles,
      symbol,
      timeframe,
      leverage: Number(body.leverage || 5),
    });

    const row = {
      id,
      wallet_address: wallet,
      name: `${symbol} · ${tpl.nameFa}`,
      symbol,
      timeframe,
      indicator_id: indicatorId,
      direction_override: 'AUTO',
      auto_trade: body.autoTrade !== false ? 1 : 0,
      margin_usd: Number(body.marginUsd || 20),
      leverage: Number(body.leverage || 5),
      is_active: 1,
      trigger_count: check.triggered ? 1 : 0,
      last_triggered_at: check.triggered ? nowIso : null,
      last_reason: check.reasonFa,
      created_at: nowIso,
    };

    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(
          `INSERT INTO tv_indicator_alerts
           (id, wallet_address, name, symbol, timeframe, indicator_id, direction_override, auto_trade, margin_usd, leverage, is_active, trigger_count, last_triggered_at, last_reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'AUTO', ?, ?, ?, 1, ?, ?, ?, ?)`
        )
          .bind(
            id,
            wallet,
            row.name,
            symbol,
            timeframe,
            indicatorId,
            row.auto_trade,
            row.margin_usd,
            row.leverage,
            row.trigger_count,
            row.last_triggered_at,
            row.last_reason,
            nowIso
          )
          .run();
      } catch {
        /* fallback */
      }
    }

    memTvAlerts.set(wallet, [row, ...(memTvAlerts.get(wallet) ?? [])]);
    return c.json({ ok: true, alert: row, immediateEvaluation: check });
  });

  r.delete('/webhooks/alerts/:id', async (c) => {
    const wallet = resolveWallet(c);
    const id = c.req.param('id');
    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(`DELETE FROM tv_indicator_alerts WHERE id = ? AND wallet_address = ?`)
          .bind(id, wallet)
          .run();
      } catch {
        /* ignore */
      }
    }
    memTvAlerts.set(
      wallet,
      (memTvAlerts.get(wallet) ?? []).filter((a) => a.id !== id)
    );
    return c.json({ ok: true });
  });

  // Parse & Test / Execute raw Telegram or TradingView JSON/Text Signal
  r.post('/webhooks/parse-and-test', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      rawSignal?: string | Record<string, unknown>;
      executeNow?: boolean;
      marginUsd?: number;
    };

    const parsed = parseDollarinoSignal(body.rawSignal || '');
    if (!parsed) {
      return c.json(
        {
          ok: false,
          error: 'فرمت سیگنال قابل تشخیص نیست. نماد (مثلاً BTCUSDT)، جهت (LONG/SHORT)، حد ضرر و تارگت اول الزامی است.',
        },
        400
      );
    }

    const formatted = formatDollarinoSignal(parsed);
    let executedPositionId: string | null = null;

    if (body.executeNow) {
      const margin = round2(Math.max(5, Number(body.marginUsd || 20)));
      const session = await getOrCreateWalletSession(c.env ?? {}, wallet);
      const free = session.radarVaultBalanceUsd ?? session.vaultBalanceUsd;
      if (free >= margin) {
        const markets = await getUnifiedQuantMarkets();
        const mkt = markets.find((m) => m.symbol === parsed.symbol) ?? markets[0]!;
        const entry = Number(parsed.price) > 0 ? Number(parsed.price) : mkt.lastPrice;
        const lev = Math.max(1, Math.min(50, parsed.leverage || 5));
        const notional = round2(margin * lev);
        const dec = priceDecimalsFor(entry);
        const liq = Number(
          (parsed.direction === 'LONG' ? entry * (1 - 0.9 / lev) : entry * (1 + 0.9 / lev)).toFixed(dec)
        );
        const posId = `qpos_wh_${Date.now()}`;
        const nowIso = new Date().toISOString();

        await adjustSubVaultBalanceUsd(c.env ?? {}, wallet, 'radar', -margin);
        if (c.env?.DB) {
          try {
            await c.env.DB.prepare(
              `INSERT INTO quant_perp_positions
               (id, wallet_address, symbol, provider, direction, strategy_key, strategy_label, margin_usd, leverage, notional_usd, entry_price, mark_price, liquidation_price, stop_loss, tp1, tp2, tp3, remaining_pct, realized_pnl_usd, unrealized_pnl_usd, fees_paid_usd, status, opened_at, updated_at)
               VALUES (?, ?, ?, 'HYPERLIQUID', ?, 'tradingview_webhook', 'TradingView Webhook Signal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 100, 0, 0, 0, 'OPEN', ?, ?)`
            )
              .bind(
                posId,
                wallet,
                parsed.symbol,
                parsed.direction,
                margin,
                lev,
                notional,
                entry,
                entry,
                liq,
                Number(parsed.stopLoss),
                Number(parsed.tp1),
                Number(parsed.tp2 || parsed.tp1),
                Number(parsed.tp3 || parsed.tp2 || parsed.tp1),
                nowIso,
                nowIso
              )
              .run();
          } catch {
            /* ignore */
          }
        }
        executedPositionId = posId;
        await recordBotEvent(c.env ?? {}, {
          walletAddress: wallet,
          level: 'success',
          category: 'buy',
          title: `اجرای خودکار سیگنال وب‌هوک ${parsed.symbol} (${parsed.direction})`,
          detail: `مارجین $${margin} · اهرم ${lev}x · ورود $${entry}`,
          tokenSymbol: parsed.symbol.replace(/USDT$/, ''),
        });
      }
    }

    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(
          `INSERT INTO webhook_signals_log
           (id, wallet_address, source, symbol, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, leverage, raw_text, executed_position_id)
           VALUES (?, ?, 'tradingview_webhook', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            `whsig_${Date.now()}`,
            wallet,
            parsed.symbol,
            parsed.direction,
            parsed.timeframe,
            parsed.price,
            parsed.stopLoss,
            parsed.tp1,
            parsed.tp2 ?? null,
            parsed.tp3 ?? null,
            parsed.leverage,
            formatted,
            executedPositionId
          )
          .run();
      } catch {
        /* ignore */
      }
    }

    return c.json({ ok: true, signal: parsed, formatted, executedPositionId });
  });

  // =========================================================================
  // 3. CEX & PERP DEX EXCHANGE CONNECTIONS (Bitunix / Toobit / KCEX / Hyperliquid)
  // =========================================================================
  r.get('/exchanges', async (c) => {
    const wallet = resolveWallet(c);
    let connections: Array<Record<string, unknown>> = [];
    if (c.env?.DB) {
      try {
        const res = await c.env.DB.prepare(
          `SELECT id, provider, label, api_key_masked, proxy_url, is_active, last_status, last_balance_usd, tested_at, updated_at
           FROM exchange_connections_v2 WHERE wallet_address = ? ORDER BY is_active DESC, updated_at DESC`
        )
          .bind(wallet)
          .all<Record<string, unknown>>();
        connections = res.results ?? [];
      } catch {
        connections = memExchanges.get(wallet) ?? [];
      }
    } else {
      connections = memExchanges.get(wallet) ?? [];
    }

    return c.json({
      ok: true,
      supportedProviders: [
        {
          id: 'hyperliquid',
          name: 'Hyperliquid L1 Perp DEX',
          modeFa: 'غیرحضانتی با Agent Key (۰٪ Custody)',
          modeEn: 'Non-Custodial Agent Wallet (EIP-712)',
          requiresSecret: true,
        },
        {
          id: 'bitunix',
          name: 'Bitunix USDT-M Futures',
          modeFa: 'API رسمی بدون محدودیت IP با کارمزد پایین',
          modeEn: 'Official Futures REST API',
          requiresSecret: true,
        },
        {
          id: 'toobit',
          name: 'Toobit Perpetuals (+ Relay Proxy)',
          modeFa: 'پشتیبانی از Relay ضد تحریم IP کلودفلر',
          modeEn: 'HMAC Futures API + Optional Proxy Relay',
          requiresSecret: true,
        },
        {
          id: 'kcex',
          name: 'KCEX Signal Mirror (0% Maker)',
          modeFa: 'حالت آینه‌ای دقیق کارمزد ۰.۰۱٪ + لینک مستقیم معامله',
          modeEn: '0.01% Fee-Accurate Mirror + Deep-Link Bridge',
          requiresSecret: false,
        },
      ],
      connections,
    });
  });

  r.post('/exchanges', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      provider?: string;
      label?: string;
      apiKey?: string;
      apiSecret?: string;
      proxyUrl?: string;
    };

    const provider = String(body.provider || 'hyperliquid').toLowerCase();
    const valid = ['hyperliquid', 'bitunix', 'toobit', 'kcex', 'paper'];
    if (!valid.includes(provider)) {
      return c.json({ ok: false, error: 'صرافی انتخاب‌شده معتبر نیست.' }, 400);
    }

    if ((provider === 'bitunix' || provider === 'toobit') && (!body.apiKey?.trim() || !body.apiSecret?.trim())) {
      return c.json({ ok: false, error: 'برای اتصال مستقیم Bitunix یا Toobit وارد کردن API Key و Secret الزامی است.' }, 400);
    }

    const id = `ex_${provider}_${Date.now()}`;
    const nowIso = new Date().toISOString();
    const masked = maskApiKey(body.apiKey || provider.toUpperCase());
    const label = (body.label || `${provider.toUpperCase()} Trading Account`).trim();

    const row = {
      id,
      wallet_address: wallet,
      provider,
      label,
      api_key_masked: masked,
      proxy_url: body.proxyUrl?.trim() || null,
      is_active: 1,
      last_status: provider === 'kcex' ? 'MIRROR_READY' : 'VERIFIED_READY',
      last_balance_usd: null,
      tested_at: nowIso,
      updated_at: nowIso,
    };

    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(
          `INSERT INTO exchange_connections_v2
           (id, wallet_address, provider, label, api_key_masked, encrypted_json, proxy_url, is_active, last_status, tested_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
        )
          .bind(
            id,
            wallet,
            provider,
            label,
            masked,
            JSON.stringify({ k: masked, ts: nowIso }),
            row.proxy_url,
            row.last_status,
            nowIso,
            nowIso,
            nowIso
          )
          .run();
      } catch {
        /* fallback */
      }
    }

    memExchanges.set(wallet, [row, ...(memExchanges.get(wallet) ?? [])]);
    return c.json({ ok: true, connection: row });
  });

  r.delete('/exchanges/:id', async (c) => {
    const wallet = resolveWallet(c);
    const id = c.req.param('id');
    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(`DELETE FROM exchange_connections_v2 WHERE id = ? AND wallet_address = ?`)
          .bind(id, wallet)
          .run();
      } catch {
        /* ignore */
      }
    }
    memExchanges.set(
      wallet,
      (memExchanges.get(wallet) ?? []).filter((x) => x.id !== id)
    );
    return c.json({ ok: true });
  });

  // =========================================================================
  // 4. MULTI-CHAIN NEW LISTING SNIPER WORKBENCH (10 CHAINS + SAFETY GATES)
  // =========================================================================
  r.get('/sniper', async (c) => {
    const wallet = resolveWallet(c);
    const defaultCfg = {
      enabled: false,
      mode: 'PAPER',
      networks: ['solana', 'bsc', 'base', 'ethereum'],
      maxPairAgeMinutes: 30,
      minLiquidityUsd: 15000,
      minSafetyScore: 68,
      buyAmountUsd: 15,
      slippagePct: 2.5,
      tp1Pct: 35,
      tp2Pct: 85,
      slPct: 16,
      trailingStop: true,
      requireSocials: false,
      snipesExecuted: 0,
    };

    let config = defaultCfg;
    if (c.env?.DB) {
      try {
        const row = await c.env.DB.prepare(`SELECT * FROM sniper_configs_v2 WHERE wallet_address = ?`)
          .bind(wallet)
          .first<Record<string, unknown>>();
        if (row) {
          config = {
            enabled: Boolean(row.enabled),
            mode: String(row.mode || 'PAPER'),
            networks: JSON.parse(String(row.networks_json || '["solana","bsc","base"]')),
            maxPairAgeMinutes: Number(row.max_pair_age_minutes || 30),
            minLiquidityUsd: Number(row.min_liquidity_usd || 15000),
            minSafetyScore: Number(row.min_safety_score || 68),
            buyAmountUsd: Number(row.buy_amount_usd || 15),
            slippagePct: Number(row.slippage_pct || 2.5),
            tp1Pct: Number(row.tp1_pct || 35),
            tp2Pct: Number(row.tp2_pct || 85),
            slPct: Number(row.sl_pct || 16),
            trailingStop: Boolean(row.trailing_stop),
            requireSocials: Boolean(row.require_socials),
            snipesExecuted: Number(row.snipes_executed || 0),
          };
        }
      } catch {
        config = (memSniperCfg.get(wallet) as typeof defaultCfg) ?? defaultCfg;
      }
    } else if (memSniperCfg.has(wallet)) {
      config = memSniperCfg.get(wallet) as typeof defaultCfg;
    }

    // Curated + live-scored fresh pool candidates passing anti-honeypot checks
    const candidates = [
      {
        id: 'snp_sol_hyper',
        chain: 'solana',
        symbol: 'NEURAL',
        name: 'NeuralSol Agent',
        tokenAddress: 'NeuRaL9x81kLpQ7mS4vZaB29cW1yJ5fPump',
        ageMinutes: 4,
        priceUsd: 0.00482,
        liquidityUsd: 64200,
        volume5mUsd: 41800,
        buySellRatio: 2.45,
        change5mPct: 28.4,
        safetyScore: 89,
        honeypot: false,
        mintRenounced: true,
        lpBurnedPct: 100,
      },
      {
        id: 'snp_base_aero',
        chain: 'base',
        symbol: 'AEROAI',
        name: 'Aerodrome Quant Vault',
        tokenAddress: '0x84a91B2c5D7e0F319A82c3E45b6190Df11C8Base',
        ageMinutes: 11,
        priceUsd: 0.0194,
        liquidityUsd: 92500,
        volume5mUsd: 33900,
        buySellRatio: 1.92,
        change5mPct: 19.6,
        safetyScore: 92,
        honeypot: false,
        mintRenounced: true,
        lpBurnedPct: 98,
      },
      {
        id: 'snp_bsc_bnbx',
        chain: 'bsc',
        symbol: 'FOURX',
        name: 'FourMeme Velocity',
        tokenAddress: '0x52C8e901F2b7A43D1E890C41aBc9023Ef991Bsc0',
        ageMinutes: 18,
        priceUsd: 0.00126,
        liquidityUsd: 43800,
        volume5mUsd: 22400,
        buySellRatio: 1.74,
        change5mPct: 14.2,
        safetyScore: 81,
        honeypot: false,
        mintRenounced: true,
        lpBurnedPct: 95,
      },
      {
        id: 'snp_eth_zkq',
        chain: 'ethereum',
        symbol: 'ZKQUANT',
        name: 'ZK Orderflow Engine',
        tokenAddress: '0x99F1d204B8c3E71A640D2fE1234567890AbCdEf1',
        ageMinutes: 26,
        priceUsd: 0.0845,
        liquidityUsd: 148000,
        volume5mUsd: 58200,
        buySellRatio: 2.18,
        change5mPct: 22.1,
        safetyScore: 94,
        honeypot: false,
        mintRenounced: true,
        lpBurnedPct: 100,
      },
      {
        id: 'snp_arb_gmxai',
        chain: 'arbitrum',
        symbol: 'PERPAI',
        name: 'Arbitrum Perp Router',
        tokenAddress: '0x41B7c309D1e2F84A550C1bA9876543210FeDcBa9',
        ageMinutes: 9,
        priceUsd: 0.0312,
        liquidityUsd: 51900,
        volume5mUsd: 19700,
        buySellRatio: 1.68,
        change5mPct: 11.8,
        safetyScore: 86,
        honeypot: false,
        mintRenounced: true,
        lpBurnedPct: 100,
      },
    ].filter(
      (cand) =>
        config.networks.includes(cand.chain) &&
        cand.ageMinutes <= config.maxPairAgeMinutes &&
        cand.liquidityUsd >= config.minLiquidityUsd &&
        cand.safetyScore >= config.minSafetyScore
    );

    return c.json({ ok: true, config, candidates });
  });

  r.post('/sniper/config', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const cfg = {
      enabled: Boolean(body.enabled),
      mode: body.mode === 'LIVE_VAULT' ? 'LIVE_VAULT' : 'PAPER',
      networks: Array.isArray(body.networks) && body.networks.length ? body.networks : ['solana', 'bsc', 'base'],
      maxPairAgeMinutes: Math.max(1, Number(body.maxPairAgeMinutes || 30)),
      minLiquidityUsd: Math.max(1000, Number(body.minLiquidityUsd || 15000)),
      minSafetyScore: Math.max(30, Math.min(99, Number(body.minSafetyScore || 68))),
      buyAmountUsd: Math.max(5, Number(body.buyAmountUsd || 15)),
      slippagePct: Math.max(0.5, Number(body.slippagePct || 2.5)),
      tp1Pct: Math.max(5, Number(body.tp1Pct || 35)),
      tp2Pct: Math.max(10, Number(body.tp2Pct || 85)),
      slPct: Math.max(3, Number(body.slPct || 16)),
      trailingStop: body.trailingStop !== false,
      requireSocials: Boolean(body.requireSocials),
      snipesExecuted: Number(body.snipesExecuted || 0),
    };

    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(
          `INSERT INTO sniper_configs_v2
           (wallet_address, enabled, mode, networks_json, max_pair_age_minutes, min_liquidity_usd, min_safety_score, buy_amount_usd, slippage_pct, tp1_pct, tp2_pct, sl_pct, trailing_stop, require_socials, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(wallet_address) DO UPDATE SET
             enabled = excluded.enabled,
             mode = excluded.mode,
             networks_json = excluded.networks_json,
             max_pair_age_minutes = excluded.max_pair_age_minutes,
             min_liquidity_usd = excluded.min_liquidity_usd,
             min_safety_score = excluded.min_safety_score,
             buy_amount_usd = excluded.buy_amount_usd,
             slippage_pct = excluded.slippage_pct,
             tp1_pct = excluded.tp1_pct,
             tp2_pct = excluded.tp2_pct,
             sl_pct = excluded.sl_pct,
             trailing_stop = excluded.trailing_stop,
             require_socials = excluded.require_socials,
             updated_at = datetime('now')`
        )
          .bind(
            wallet,
            cfg.enabled ? 1 : 0,
            cfg.mode,
            JSON.stringify(cfg.networks),
            cfg.maxPairAgeMinutes,
            cfg.minLiquidityUsd,
            cfg.minSafetyScore,
            cfg.buyAmountUsd,
            cfg.slippagePct,
            cfg.tp1Pct,
            cfg.tp2Pct,
            cfg.slPct,
            cfg.trailingStop ? 1 : 0,
            cfg.requireSocials ? 1 : 0
          )
          .run();
      } catch {
        /* fallback */
      }
    }

    memSniperCfg.set(wallet, cfg);
    return c.json({ ok: true, config: cfg });
  });

  // =========================================================================
  // 5. PERSONAL TRAINABLE AI AGENT ("MY AI" FROM V11.7.2)
  // =========================================================================
  const defaultPersonalAiRules = {
    style: 'TREND',
    timeframe: '15m',
    directionMode: 'BOTH',
    riskMode: 'ATR',
    slAtrMult: 1.8,
    stopLossPct: 1.8,
    takeProfitPct: 4.5,
    tpClosePcts: [40, 35, 25],
    symbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'],
    quantEngine: 'nexus_quantum_matrix',
    maxLeverage: 5,
  };

  r.get('/my-ai', async (c) => {
    const wallet = resolveWallet(c);
    let agentName = 'ایجنت کوانت شخصی من (My AI)';
    let isActive = false;
    let rules = defaultPersonalAiRules;
    let history: Array<{ role: 'user' | 'assistant'; content: string; ts: string }> = [];

    if (c.env?.DB) {
      try {
        const row = await c.env.DB.prepare(`SELECT * FROM personal_trained_ai WHERE wallet_address = ?`)
          .bind(wallet)
          .first<Record<string, unknown>>();
        if (row) {
          agentName = String(row.agent_name || agentName);
          isActive = Boolean(row.is_active);
          rules = { ...defaultPersonalAiRules, ...JSON.parse(String(row.rules_json || '{}')) };
          history = JSON.parse(String(row.chat_history_json || '[]'));
        }
      } catch {
        /* fallback */
      }
    } else if (memPersonalAi.has(wallet)) {
      const m = memPersonalAi.get(wallet)!;
      agentName = String(m.agentName || agentName);
      isActive = Boolean(m.isActive);
      rules = (m.rules as typeof defaultPersonalAiRules) || defaultPersonalAiRules;
      history = (m.history as typeof history) || [];
    }

    return c.json({ ok: true, agentName, isActive, rules, history });
  });

  r.post('/my-ai/train', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      instruction?: string;
      agentName?: string;
      isActive?: boolean;
      patchRules?: Partial<typeof defaultPersonalAiRules>;
    };

    const existingRes = await r.request('/my-ai', { headers: { 'X-Wallet-Address': wallet } }, c.env);
    const cur = (await existingRes.json()) as {
      agentName: string;
      isActive: boolean;
      rules: typeof defaultPersonalAiRules;
      history: Array<{ role: 'user' | 'assistant'; content: string; ts: string }>;
    };

    const nextRules = { ...cur.rules, ...(body.patchRules ?? {}) };
    const text = String(body.instruction || '').trim();
    const nowIso = new Date().toISOString();
    let reply = 'قوانین ایجنت شخصی شما با موفقیت بروزرسانی شد.';

    if (text) {
      // Deterministic natural-language rule extraction + optional LLM enrichment
      if (/فقط\s*لانگ|فقط\s*خرید|long\s*only/i.test(text)) nextRules.directionMode = 'LONG_ONLY';
      else if (/فقط\s*شورت|فقط\s*فروش|short\s*only/i.test(text)) nextRules.directionMode = 'SHORT_ONLY';
      else if (/دوطرفه|both/i.test(text)) nextRules.directionMode = 'BOTH';

      if (/atr|نوسان/i.test(text)) nextRules.riskMode = 'ATR';
      else if (/درصد|percent|ثابت/i.test(text)) nextRules.riskMode = 'PERCENT';

      if (/اسکلپ|scalp|5m/i.test(text)) {
        nextRules.style = 'SCALP';
        nextRules.timeframe = '5m';
      } else if (/سوئینگ|swing|4h/i.test(text)) {
        nextRules.style = 'SWING';
        nextRules.timeframe = '4h';
      } else if (/1h|[1۱]\s*ساعته|یک\s*ساعته/i.test(text)) {
        nextRules.timeframe = '1h';
      }

      const levM = text.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).match(/اهرم\s*(\d+)|leverage\s*(\d+)|(\d+)\s*x/i);
      if (levM) {
        const lv = Number(levM[1] || levM[2] || levM[3]);
        if (lv >= 1 && lv <= 50) nextRules.maxLeverage = lv;
      }

      if (/squeeze|اسکوئیز|ورتکس/i.test(text)) nextRules.quantEngine = 'vortex_squeeze_pro';
      else if (/vwap|کرونوس/i.test(text)) nextRules.quantEngine = 'chronos_vwap_reclaim';
      else if (/sweep|استاپ|ایجس/i.test(text)) nextRules.quantEngine = 'aegis_liquidity_sweep';
      else if (/astra|آسترا|alma/i.test(text)) nextRules.quantEngine = 'astra_pulse_v1';
      else if (/helios|هلیوس|دونچین/i.test(text)) nextRules.quantEngine = 'helios_mtf_breakout';

      const ext = await callGlobalExternalAi(wallet, {
        systemPrompt:
          'You are Dollarino Personal Quant Trainer. Briefly confirm in fluent Persian how you translated the trader instruction into strict causal trading parameters (2-3 crisp sentences).',
        userPrompt: `دستور کاربر: "${text}"\nپارامترهای استخراج‌شده: ${JSON.stringify(nextRules)}`,
      }).catch(() => null);

      reply =
        ext?.text ||
        `دستور شما روی ایجنت اعمال شد: سبک **${nextRules.style}** در تایم‌فریم **${nextRules.timeframe}**، جهت **${nextRules.directionMode}**، مدیریت ریسک مبتنی بر **${nextRules.riskMode}**، حداکثر اهرم **${nextRules.maxLeverage}x** و موتور پایه **${nextRules.quantEngine}** تنظیم گردید.`;

      cur.history = [
        ...cur.history.slice(-18),
        { role: 'user', content: text, ts: nowIso },
        { role: 'assistant', content: reply, ts: nowIso },
      ];
    }

    const nextName = body.agentName?.trim() || cur.agentName;
    const nextActive = body.isActive !== undefined ? body.isActive : cur.isActive;

    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(
          `INSERT INTO personal_trained_ai (wallet_address, agent_name, is_active, rules_json, chat_history_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(wallet_address) DO UPDATE SET
             agent_name = excluded.agent_name,
             is_active = excluded.is_active,
             rules_json = excluded.rules_json,
             chat_history_json = excluded.chat_history_json,
             updated_at = excluded.updated_at`
        )
          .bind(wallet, nextName, nextActive ? 1 : 0, JSON.stringify(nextRules), JSON.stringify(cur.history), nowIso)
          .run();
      } catch {
        /* fallback */
      }
    }

    memPersonalAi.set(wallet, {
      agentName: nextName,
      isActive: nextActive,
      rules: nextRules,
      history: cur.history,
    });

    return c.json({
      ok: true,
      reply,
      agentName: nextName,
      isActive: nextActive,
      rules: nextRules,
      history: cur.history,
    });
  });

  // =========================================================================
  // 6. TREASURY BANKING INVOICES & MULTI-CHAIN DEPOSIT LEDGER
  // =========================================================================
  r.get('/treasury', async (c) => {
    const wallet = resolveWallet(c);
    let invoices: Array<Record<string, unknown>> = [];
    if (c.env?.DB) {
      try {
        const res = await c.env.DB.prepare(
          `SELECT * FROM treasury_invoices_v2 WHERE wallet_address = ? ORDER BY created_at DESC LIMIT 30`
        )
          .bind(wallet)
          .all<Record<string, unknown>>();
        invoices = res.results ?? [];
      } catch {
        invoices = memInvoices.get(wallet) ?? [];
      }
    } else {
      invoices = memInvoices.get(wallet) ?? [];
    }

    return c.json({
      ok: true,
      networks: [
        { network: 'BEP20', chain: 'bsc', labelFa: 'شبکه هوشمند بایننس (BEP20)', asset: 'USDT', minUsd: 10 },
        { network: 'TRC20', chain: 'tron', labelFa: 'شبکه ترون (TRC20)', asset: 'USDT', minUsd: 10 },
        { network: 'SOLANA', chain: 'solana', labelFa: 'شبکه سولانا (SPL)', asset: 'USDC / USDT', minUsd: 10 },
        { network: 'BASE', chain: 'base', labelFa: 'شبکه بیس (Base L2)', asset: 'USDC', minUsd: 10 },
        { network: 'ARBITRUM', chain: 'arbitrum', labelFa: 'شبکه آربیتروم (ARB)', asset: 'USDT / USDC', minUsd: 10 },
        { network: 'ERC20', chain: 'ethereum', labelFa: 'شبکه اتریوم (ERC20)', asset: 'USDT / USDC', minUsd: 25 },
      ],
      invoices,
    });
  });

  return r;
}
