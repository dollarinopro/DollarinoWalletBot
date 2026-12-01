import {
  QUANT_STRATEGIES_CATALOG,
  getQuantStrategyMeta,
  priceDecimalsFor,
  round2,
  runQuantBacktest,
  type QuantDirection,
  type QuantStrategyKey,
  type QuantStrategyParams,
  type QuantTimeframe,
} from '@dollarino/core';
import { Hono } from 'hono';
import type { Env } from '../env.js';
import {
  adjustSubVaultBalanceUsd,
  getOrCreateWalletSession,
  recordBotEvent,
} from '../db/store.js';
import {
  getQuantDeskOverview,
  getUnifiedQuantCandles,
  getUnifiedQuantMarkets,
  normalizeQuantSymbol,
  scanLiveQuantSignalsAcrossUniverse,
} from '../services/quant-desk.js';

const DEFAULT_WALLET = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';

function resolveWallet(c: { req: { header: (k: string) => string | undefined; query: (k: string) => string | undefined } }): string {
  return c.req.header('x-wallet-address')?.trim() || c.req.query('wallet')?.trim() || DEFAULT_WALLET;
}

export interface QuantPerpPositionRow {
  id: string;
  walletAddress: string;
  symbol: string;
  provider: 'HYPERLIQUID' | 'BITUNIX' | 'PAPER_QUANT';
  direction: QuantDirection;
  strategyKey: string;
  strategyLabel: string;
  marginUsd: number;
  leverage: number;
  notionalUsd: number;
  entryPrice: number;
  markPrice: number;
  liquidationPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  tp1Hit: boolean;
  tp2Hit: boolean;
  tp3Hit: boolean;
  remainingPct: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  feesPaidUsd: number;
  roePct: number;
  status: 'OPEN' | 'CLOSED';
  closeReason?: string | null;
  openedAt: string;
  closedAt?: string | null;
}

const memPerpPositions = new Map<string, QuantPerpPositionRow[]>();

function mapDbRowToPerpPos(r: Record<string, unknown>, liveMarkPrice?: number): QuantPerpPositionRow {
  const direction = (String(r.direction || 'LONG') === 'SHORT' ? 'SHORT' : 'LONG') as QuantDirection;
  const entryPrice = Number(r.entry_price || 0);
  const markPrice = liveMarkPrice && liveMarkPrice > 0 ? liveMarkPrice : Number(r.mark_price || entryPrice);
  const notionalUsd = Number(r.notional_usd || 0);
  const marginUsd = Math.max(0.01, Number(r.margin_usd || 1));
  const remainingPct = Number(r.remaining_pct ?? 100);
  const activeNotional = notionalUsd * (remainingPct / 100);
  const status = (String(r.status || 'OPEN') === 'CLOSED' ? 'CLOSED' : 'OPEN') as 'OPEN' | 'CLOSED';

  const priceDiffRatio =
    entryPrice > 0
      ? direction === 'LONG'
        ? (markPrice - entryPrice) / entryPrice
        : (entryPrice - markPrice) / entryPrice
      : 0;

  const unrealizedPnlUsd = status === 'OPEN' ? round2(activeNotional * priceDiffRatio) : 0;
  const realizedPnlUsd = round2(Number(r.realized_pnl_usd || 0));
  const roePct = round2(((realizedPnlUsd + unrealizedPnlUsd) / marginUsd) * 100);

  return {
    id: String(r.id),
    walletAddress: String(r.wallet_address),
    symbol: String(r.symbol),
    provider: (r.provider as QuantPerpPositionRow['provider']) || 'HYPERLIQUID',
    direction,
    strategyKey: String(r.strategy_key || 'astra_pulse_v1'),
    strategyLabel: String(r.strategy_label || 'AstraPulse Regime Flow'),
    marginUsd: round2(marginUsd),
    leverage: Number(r.leverage || 5),
    notionalUsd: round2(notionalUsd),
    entryPrice,
    markPrice,
    liquidationPrice: Number(r.liquidation_price || 0),
    stopLoss: Number(r.stop_loss || 0),
    tp1: Number(r.tp1 || 0),
    tp2: Number(r.tp2 || 0),
    tp3: Number(r.tp3 || 0),
    tp1Hit: Boolean(r.tp1_hit),
    tp2Hit: Boolean(r.tp2_hit),
    tp3Hit: Boolean(r.tp3_hit),
    remainingPct,
    realizedPnlUsd,
    unrealizedPnlUsd,
    feesPaidUsd: round2(Number(r.fees_paid_usd || 0)),
    roePct,
    status,
    closeReason: r.close_reason ? String(r.close_reason) : null,
    openedAt: String(r.opened_at || new Date().toISOString()),
    closedAt: r.closed_at ? String(r.closed_at) : null,
  };
}

async function listQuantPerpPositions(env: Env, wallet: string): Promise<QuantPerpPositionRow[]> {
  const markets = await getUnifiedQuantMarkets();
  const markMap = new Map(markets.map((m) => [m.symbol, m.lastPrice]));

  if (env.DB) {
    try {
      const res = await env.DB.prepare(
        `SELECT * FROM quant_perp_positions WHERE wallet_address = ? ORDER BY opened_at DESC LIMIT 80`
      )
        .bind(wallet)
        .all<Record<string, unknown>>();
      const rows = res.results ?? [];
      return rows.map((r) => mapDbRowToPerpPos(r, markMap.get(String(r.symbol))));
    } catch {
      // Fallback to memory if migration hasn't run in unit test environment
    }
  }

  const list = memPerpPositions.get(wallet) ?? [];
  return list.map((item) => {
    const livePx = markMap.get(item.symbol) ?? item.markPrice;
    if (item.status === 'CLOSED') return item;
    const activeNotional = item.notionalUsd * (item.remainingPct / 100);
    const diff =
      item.direction === 'LONG'
        ? (livePx - item.entryPrice) / item.entryPrice
        : (item.entryPrice - livePx) / item.entryPrice;
    const uPnl = round2(activeNotional * diff);
    return {
      ...item,
      markPrice: livePx,
      unrealizedPnlUsd: uPnl,
      roePct: round2(((item.realizedPnlUsd + uPnl) / Math.max(0.01, item.marginUsd)) * 100),
    };
  });
}

export function createQuantDeskRoutes() {
  const r = new Hono<{ Bindings: Env }>();

  // 1. Catalog of the 6 Brand-New Dollarino Quantitative Strategies
  r.get('/strategies', (c) => {
    return c.json({
      ok: true,
      strategies: QUANT_STRATEGIES_CATALOG,
    });
  });

  // 2. Unified CEX / Perp DEX Market Universe + Live Funding & OI
  r.get('/markets', async (c) => {
    const refresh = c.req.query('refresh') === '1';
    const markets = await getUnifiedQuantMarkets(refresh);
    return c.json({
      ok: true,
      count: markets.length,
      markets,
      perpProviders: [
        { id: 'HYPERLIQUID', name: 'Hyperliquid Perp L1', feeBps: 3.5, nonCustodial: true },
        { id: 'BITUNIX', name: 'Bitunix Pro Perps', feeBps: 5.0, nonCustodial: false },
        { id: 'PAPER_QUANT', name: 'Dollarino Vault Simulator', feeBps: 5.0, nonCustodial: true },
      ],
    });
  });

  // 3. SuperChart + Causal Overlays + Orderbook + Active Quant Signal
  r.get('/overview', async (c) => {
    const symbol = normalizeQuantSymbol(c.req.query('symbol') || 'BTCUSDT');
    const timeframe = (c.req.query('timeframe') || '1h') as QuantTimeframe;
    const strategyKey = (c.req.query('strategy') || 'nexus_quantum_matrix') as QuantStrategyKey;
    const leverage = Math.max(1, Math.min(100, Number(c.req.query('leverage') || 5)));

    const data = await getQuantDeskOverview({
      symbol,
      timeframe,
      strategyKey,
      leverage,
    });

    return c.json({ ok: true, ...data });
  });

  // 4. Multi-Asset Live Quant Signal Matrix Scanner
  r.get('/signals/live', async (c) => {
    const timeframe = (c.req.query('timeframe') || '1h') as QuantTimeframe;
    const strategy = (c.req.query('strategy') || 'ALL') as QuantStrategyKey | 'ALL';
    const signals = await scanLiveQuantSignalsAcrossUniverse({
      timeframe,
      strategyFilter: strategy,
    });
    return c.json({ ok: true, count: signals.length, signals });
  });

  // 5. Institutional 3-TP Causal Backtester + Multi-Strategy Head-to-Head Compare
  r.post('/backtest', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      strategyKey?: QuantStrategyKey;
      compareAll?: boolean;
      symbol?: string;
      timeframe?: QuantTimeframe;
      bars?: number;
      initialCapitalUsd?: number;
      riskPerTradePct?: number;
      leverage?: number;
      directionMode?: 'BOTH' | 'LONG_ONLY' | 'SHORT_ONLY';
      strategyParams?: QuantStrategyParams;
    };

    const symbol = normalizeQuantSymbol(body.symbol || 'BTCUSDT');
    const timeframe = (body.timeframe || '1h') as QuantTimeframe;
    const bars = Math.max(100, Math.min(500, Number(body.bars || 280)));
    const initialCapitalUsd = Math.max(25, Math.min(1_000_000, Number(body.initialCapitalUsd || 1000)));
    const riskPerTradePct = Math.max(0.25, Math.min(15, Number(body.riskPerTradePct || 2)));
    const leverage = Math.max(1, Math.min(50, Number(body.leverage || 5)));

    const { candles, source } = await getUnifiedQuantCandles(symbol, timeframe, bars);

    if (body.compareAll) {
      const leaderboard = QUANT_STRATEGIES_CATALOG.map((meta) => {
        const res = runQuantBacktest(candles, {
          strategyKey: meta.key,
          symbol,
          timeframe,
          initialCapitalUsd,
          riskPerTradePct,
          leverage,
          directionMode: body.directionMode ?? 'BOTH',
        });
        return {
          strategyKey: meta.key,
          code: meta.code,
          nameEn: meta.nameEn,
          nameFa: meta.nameFa,
          accentHex: meta.accentHex,
          netPnlUsd: res.netPnlUsd,
          totalReturnPct: res.totalReturnPct,
          winRatePct: res.winRatePct,
          profitFactor: res.profitFactor,
          sharpeRatio: res.sharpeRatio,
          maxDrawdownPct: res.maxDrawdownPct,
          totalTrades: res.totalTrades,
          tp1HitRatePct: res.tp1HitRatePct,
        };
      }).sort((a, b) => b.totalReturnPct - a.totalReturnPct);

      return c.json({ ok: true, symbol, timeframe, barsTested: candles.length, source, leaderboard });
    }

    const strategyKey = (body.strategyKey || 'nexus_quantum_matrix') as QuantStrategyKey;
    const result = runQuantBacktest(candles, {
      strategyKey,
      symbol,
      timeframe,
      initialCapitalUsd,
      riskPerTradePct,
      leverage,
      directionMode: body.directionMode ?? 'BOTH',
      strategyParams: body.strategyParams,
    });

    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(
          `INSERT INTO quant_backtest_runs
            (id, wallet_address, strategy_key, symbol, timeframe, initial_capital_usd, final_equity_usd, net_pnl_usd, win_rate_pct, profit_factor, sharpe_ratio, max_drawdown_pct, total_trades)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            `qbt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            wallet,
            strategyKey,
            symbol,
            timeframe,
            result.initialCapitalUsd,
            result.finalEquityUsd,
            result.netPnlUsd,
            result.winRatePct,
            result.profitFactor,
            result.sharpeRatio,
            result.maxDrawdownPct,
            result.totalTrades
          )
          .run();
      } catch {
        /* non-fatal */
      }
    }

    return c.json({ ok: true, source, result });
  });

  // 6. List Open & Closed Quant Perp DEX Positions (Synced with Radar/Perp Vault)
  r.get('/positions', async (c) => {
    const wallet = resolveWallet(c);
    const session = await getOrCreateWalletSession(c.env ?? {}, wallet);
    const positions = await listQuantPerpPositions(c.env ?? {}, wallet);
    const openPositions = positions.filter((p) => p.status === 'OPEN');
    const closedPositions = positions.filter((p) => p.status === 'CLOSED');

    return c.json({
      ok: true,
      vaultFreeUsd: session.radarVaultBalanceUsd ?? session.vaultBalanceUsd,
      openCount: openPositions.length,
      openPositions,
      closedPositions,
    });
  });

  // 7. Open a Perp DEX / Quant Strategy Position (with Isolated Margin + 3-TP + SL)
  r.post('/order', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      symbol?: string;
      direction?: QuantDirection;
      provider?: 'HYPERLIQUID' | 'BITUNIX' | 'PAPER_QUANT';
      strategyKey?: QuantStrategyKey | 'manual_desk';
      marginUsd?: number;
      leverage?: number;
      stopLoss?: number;
      tp1?: number;
      tp2?: number;
      tp3?: number;
      slPct?: number;
      tp1Pct?: number;
    };

    const symbol = normalizeQuantSymbol(body.symbol || 'BTCUSDT');
    const direction: QuantDirection = body.direction === 'SHORT' ? 'SHORT' : 'LONG';
    const provider = body.provider || 'HYPERLIQUID';
    const marginUsd = round2(Math.max(2, Number(body.marginUsd || 20)));
    const leverage = Math.max(1, Math.min(100, Number(body.leverage || 5)));

    const session = await getOrCreateWalletSession(c.env ?? {}, wallet);
    const availableUsd = session.radarVaultBalanceUsd ?? session.vaultBalanceUsd;
    if (marginUsd > availableUsd + 0.01) {
      return c.json(
        {
          ok: false,
          error: `موجودی آزاد خزانه معامله ($${availableUsd.toFixed(2)}) برای مارجین $${marginUsd.toFixed(2)} کافی نیست.`,
        },
        400
      );
    }

    const markets = await getUnifiedQuantMarkets();
    const mkt = markets.find((m) => m.symbol === symbol) ?? markets[0]!;
    const entryPrice = mkt.lastPrice;
    const dec = priceDecimalsFor(entryPrice);

    const slMove = Math.max(0.004, Math.min(0.5, Number(body.slPct || 1.8) / 100));
    const tp1Move = Math.max(0.005, Math.min(2.0, Number(body.tp1Pct || 2.6) / 100));

    const stopLoss = Number(
      (
        body.stopLoss && body.stopLoss > 0
          ? body.stopLoss
          : direction === 'LONG'
            ? entryPrice * (1 - slMove)
            : entryPrice * (1 + slMove)
      ).toFixed(dec)
    );
    const tp1 = Number(
      (
        body.tp1 && body.tp1 > 0
          ? body.tp1
          : direction === 'LONG'
            ? entryPrice * (1 + tp1Move)
            : entryPrice * (1 - tp1Move)
      ).toFixed(dec)
    );
    const tp2 = Number(
      (
        body.tp2 && body.tp2 > 0
          ? body.tp2
          : direction === 'LONG'
            ? entryPrice * (1 + tp1Move * 1.85)
            : entryPrice * (1 - tp1Move * 1.85)
      ).toFixed(dec)
    );
    const tp3 = Number(
      (
        body.tp3 && body.tp3 > 0
          ? body.tp3
          : direction === 'LONG'
            ? entryPrice * (1 + tp1Move * 3.0)
            : entryPrice * (1 - tp1Move * 3.0)
      ).toFixed(dec)
    );

    const liqMove = Math.max(0.008, (1 / leverage) * 0.92);
    const liquidationPrice = Number(
      (direction === 'LONG' ? entryPrice * (1 - liqMove) : entryPrice * (1 + liqMove)).toFixed(dec)
    );

    const notionalUsd = round2(marginUsd * leverage);
    const entryFeeUsd = round2(notionalUsd * 0.00045);
    const stratMeta =
      body.strategyKey && body.strategyKey !== 'manual_desk'
        ? getQuantStrategyMeta(body.strategyKey)
        : null;
    const strategyLabel = stratMeta ? stratMeta.nameEn : 'Manual Quant Desk';
    const id = `qpos_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();

    // Deduct isolated margin from Radar/Trading Sub-Vault cleanly
    await adjustSubVaultBalanceUsd(c.env ?? {}, wallet, 'radar', -marginUsd);

    const row: QuantPerpPositionRow = {
      id,
      walletAddress: wallet,
      symbol,
      provider,
      direction,
      strategyKey: body.strategyKey || 'manual_desk',
      strategyLabel,
      marginUsd,
      leverage,
      notionalUsd,
      entryPrice,
      markPrice: entryPrice,
      liquidationPrice,
      stopLoss,
      tp1,
      tp2,
      tp3,
      tp1Hit: false,
      tp2Hit: false,
      tp3Hit: false,
      remainingPct: 100,
      realizedPnlUsd: round2(-entryFeeUsd),
      unrealizedPnlUsd: 0,
      feesPaidUsd: entryFeeUsd,
      roePct: round2((-entryFeeUsd / marginUsd) * 100),
      status: 'OPEN',
      openedAt: nowIso,
      closedAt: null,
    };

    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(
          `INSERT INTO quant_perp_positions
            (id, wallet_address, symbol, provider, direction, strategy_key, strategy_label, margin_usd, leverage, notional_usd, entry_price, mark_price, liquidation_price, stop_loss, tp1, tp2, tp3, remaining_pct, realized_pnl_usd, unrealized_pnl_usd, fees_paid_usd, status, opened_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 100, ?, 0, ?, 'OPEN', ?, ?)`
        )
          .bind(
            id,
            wallet,
            symbol,
            provider,
            direction,
            row.strategyKey,
            strategyLabel,
            marginUsd,
            leverage,
            notionalUsd,
            entryPrice,
            entryPrice,
            liquidationPrice,
            stopLoss,
            tp1,
            tp2,
            tp3,
            row.realizedPnlUsd,
            entryFeeUsd,
            nowIso,
            nowIso
          )
          .run();
      } catch {
        const cur = memPerpPositions.get(wallet) ?? [];
        memPerpPositions.set(wallet, [row, ...cur]);
      }
    } else {
      const cur = memPerpPositions.get(wallet) ?? [];
      memPerpPositions.set(wallet, [row, ...cur]);
    }

    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: 'success',
      category: 'buy',
      title: `ورود پوزیشن ${direction} روی ${symbol} (${leverage}x)`,
      detail: `مارجین $${marginUsd} · حجم کل $${notionalUsd} · موتور ${strategyLabel} · ورود $${entryPrice}`,
      tokenSymbol: symbol.replace(/USDT$/, ''),
    });

    const updatedSession = await getOrCreateWalletSession(c.env ?? {}, wallet);
    return c.json({
      ok: true,
      position: row,
      vaultFreeUsd: updatedSession.radarVaultBalanceUsd ?? updatedSession.vaultBalanceUsd,
    });
  });

  // 8. Close a Quant Perp Position and Settle Margin + Net PnL back into Sub-Vault
  r.post('/positions/:id/close', async (c) => {
    const wallet = resolveWallet(c);
    const id = c.req.param('id');
    const positions = await listQuantPerpPositions(c.env ?? {}, wallet);
    const target = positions.find((p) => p.id === id && p.status === 'OPEN');

    if (!target) {
      return c.json({ ok: false, error: 'پوزیشن باز مورد نظر یافت نشد.' }, 404);
    }

    const activeNotional = target.notionalUsd * (target.remainingPct / 100);
    const exitFee = round2(activeNotional * 0.00045);
    const totalNetPnl = round2(target.realizedPnlUsd + target.unrealizedPnlUsd - exitFee);
    const payoutToVault = Math.max(0, round2(target.marginUsd + totalNetPnl));
    const nowIso = new Date().toISOString();

    if (payoutToVault > 0) {
      await adjustSubVaultBalanceUsd(c.env ?? {}, wallet, 'radar', payoutToVault);
    }

    if (c.env?.DB) {
      try {
        await c.env.DB.prepare(
          `UPDATE quant_perp_positions
             SET status = 'CLOSED',
                 mark_price = ?,
                 remaining_pct = 0,
                 realized_pnl_usd = ?,
                 unrealized_pnl_usd = 0,
                 fees_paid_usd = fees_paid_usd + ?,
                 close_reason = 'MANUAL_CLOSE',
                 closed_at = ?,
                 updated_at = ?
           WHERE id = ? AND wallet_address = ?`
        )
          .bind(target.markPrice, totalNetPnl, exitFee, nowIso, nowIso, id, wallet)
          .run();
      } catch {
        /* fallback */
      }
    }

    const mem = memPerpPositions.get(wallet);
    if (mem) {
      memPerpPositions.set(
        wallet,
        mem.map((p) =>
          p.id === id
            ? {
                ...p,
                status: 'CLOSED',
                remainingPct: 0,
                realizedPnlUsd: totalNetPnl,
                unrealizedPnlUsd: 0,
                feesPaidUsd: round2(p.feesPaidUsd + exitFee),
                closeReason: 'MANUAL_CLOSE',
                closedAt: nowIso,
              }
            : p
        )
      );
    }

    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: totalNetPnl >= 0 ? 'success' : 'warn',
      category: totalNetPnl >= 0 ? 'tp' : 'sl',
      title: `بستن پوزیشن ${target.direction} ${target.symbol}`,
      detail: `تسویه خالص: ${totalNetPnl >= 0 ? '+' : ''}$${totalNetPnl.toFixed(2)} · بازگشت $${payoutToVault.toFixed(2)} به خزانه`,
      tokenSymbol: target.symbol.replace(/USDT$/, ''),
      pnlUsd: totalNetPnl,
    });

    const updatedSession = await getOrCreateWalletSession(c.env ?? {}, wallet);
    return c.json({
      ok: true,
      settledPnlUsd: totalNetPnl,
      returnedToVaultUsd: payoutToVault,
      vaultFreeUsd: updatedSession.radarVaultBalanceUsd ?? updatedSession.vaultBalanceUsd,
    });
  });

  return r;
}
