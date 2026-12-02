// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Timeframe } from '@dollarino/core';
import { ConfirmTradeSheet } from '../components/ConfirmTradeSheet';
import { MultiChartGrid } from '../components/tv/MultiChartGrid';
import * as apiMod from '../lib/api';
import {
  loadSavedMultiPanes,
  restoreTerminalSessionState,
  saveMultiPanes,
  saveTerminalLayoutMode,
  saveTerminalSingleSelection,
} from '../lib/multichart-state';
import type { DashboardPayload } from '../lib/types';
import { RadarLabPage } from '../pages/RadarLabPage';

function makeMinimalDashboard(): DashboardPayload {
  return {
    user: {
      id: 'u_test',
      email: 'paper@dollarino.test',
      username: 'paper_tester',
      role: 'user',
      trading_mode: 'PAPER',
    },
    config: {
      user_id: 'u_test',
      bot_state: 'RUNNING_PAPER',
      trading_mode: 'PAPER',
      market_type: 'FUTURES',
      direction_mode: 'BOTH',
      trade_execution_mode: 'MANUAL',
      symbol: 'BTCUSDT',
      strategy_key: 'signal_mixer',
      entry_timeframe: '15m',
      higher_timeframe: '1h',
      margin_pct: 25,
      use_signal_leverage: 1,
      max_leverage: 5,
      tp1_close_pct: 40,
      tp2_close_pct: 35,
      tp3_close_pct: 25,
      auto_breakeven_on_tp1: 1,
      move_sl_to_tp1_on_tp2: 1,
      trailing_stop_enabled: 1,
      trailing_stop_pct: 1.2,
      trail_after_tp1: 1,
      daily_max_loss_pct: 5,
      max_open_positions: 5,
      block_weekends: 0,
      macro_blackout: 0,
      ai_gate_enabled: 1,
      ai_min_confidence: 65,
      mixer_threshold: 65,
      paper_balance: '10000',
      margin_mode: 'ISOLATED',
      webhook_secret: '',
      signal_channel_handle: '',
    } as unknown as DashboardPayload['config'],
    balance: { total: '10000', free: '10000', used: '0' },
    openTrades: [],
    closedTrades: [],
    recentSignals: [],
    logs: [],
    stats: {
      totalClosed: 0,
      winRate: 0,
      realizedPnl: 0,
      unrealizedPnl: 0,
      todayRealizedPnl: 0,
      todayFeesPaid: 0,
      equity: 10000,
      allTimePct: 0,
      totalDeposited: 10000,
      dailyPnl: [],
      weeklyResults: [],
      equityCurve: [],
      strategyPerformance: [],
    },
  } as unknown as DashboardPayload;
}

describe('QA-004 D16 & D19 Real React Mount Regressions (jsdom)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    if (!window.matchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    }
    vi.spyOn(apiMod, 'apiFetch').mockResolvedValue({
      ok: true,
      candles: [],
      market24h: { lastPrice: '95000', changePct24h: '1.2' },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('D16: clicking ETHUSDT 1h pane in 2x2 persists activePaneId & atomically restores exact active pane after full unmount/remount reload without mutating BTCUSDT 15m', async () => {
    // Seed 2x2 layout defaults: BTCUSDT 15m (p1), ETHUSDT 1h (p2), SOLUSDT 15m (p3), BNBUSDT 4h (p4)
    saveTerminalLayoutMode('2x2');
    const markets = [
      { symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT', lastPrice: '95000', changePct24h: '1.5', volume24h: 100000, maxLeverage: 50 },
      { symbol: 'ETHUSDT', base: 'ETH', quote: 'USDT', lastPrice: '3200', changePct24h: '2.1', volume24h: 90000, maxLeverage: 50 },
      { symbol: 'SOLUSDT', base: 'SOL', quote: 'USDT', lastPrice: '180', changePct24h: '3.0', volume24h: 80000, maxLeverage: 25 },
      { symbol: 'BNBUSDT', base: 'BNB', quote: 'USDT', lastPrice: '610', changePct24h: '0.5', volume24h: 70000, maxLeverage: 25 },
    ];

    let headerSymbol = 'BTCUSDT';
    let headerTf: Timeframe = '15m';

    const { container, unmount } = render(
      <MultiChartGrid
        lang="en"
        primarySymbol={headerSymbol}
        primaryTimeframe={headerTf}
        layoutMode="2x2"
        markets={markets as never}
        onSelectSymbol={(s) => {
          headerSymbol = s;
        }}
        onSelectPane={(s, tf) => {
          headerSymbol = s;
          headerTf = tf;
        }}
        onChangeLayoutMode={vi.fn()}
      />
    );

    const p2 = screen.getByTestId('multichart-pane-p2');
    expect(p2.getAttribute('data-pane-symbol')).toBe('ETHUSDT');
    expect(p2.getAttribute('data-pane-tf')).toBe('1h');

    // Step 2: Click ETH pane (p2)
    fireEvent.click(p2);
    expect(headerSymbol).toBe('ETHUSDT');
    expect(headerTf).toBe('1h');
    expect(screen.getByTestId('multichart-pane-p1').getAttribute('data-pane-tf')).toBe('15m');
    expect(screen.getByTestId('multichart-pane-p2').getAttribute('data-pane-active')).toBe('true');

    // Step 3: Simulate full page reload — unmount React tree completely and re-hydrate like App.tsx & TerminalPage.tsx
    unmount();
    const restored = restoreTerminalSessionState('BTCUSDT', '15m');
    expect(restored.layoutMode).toBe('2x2');
    expect(restored.activePaneId).toBe('p2');
    expect(restored.symbol).toBe('ETHUSDT');
    expect(restored.timeframe).toBe('1h');

    let reloadedHeaderSym = restored.symbol;
    let reloadedHeaderTf = restored.timeframe;

    const reloaded = render(
      <MultiChartGrid
        lang="en"
        primarySymbol={reloadedHeaderSym}
        primaryTimeframe={reloadedHeaderTf}
        layoutMode={restored.layoutMode === '1x1' ? '2x2' : restored.layoutMode}
        markets={markets as never}
        onSelectSymbol={(s) => {
          reloadedHeaderSym = s;
        }}
        onSelectPane={(s, tf) => {
          reloadedHeaderSym = s;
          reloadedHeaderTf = tf;
        }}
        onChangeLayoutMode={vi.fn()}
      />
    );

    const activePanes = reloaded.container.querySelectorAll('[data-pane-active="true"]');
    expect(activePanes.length).toBe(1);
    expect(activePanes[0]?.getAttribute('data-pane-id')).toBe('p2');
    expect(activePanes[0]?.getAttribute('data-pane-symbol')).toBe('ETHUSDT');
    expect(activePanes[0]?.getAttribute('data-pane-tf')).toBe('1h');
    expect(reloaded.getByTestId('multichart-pane-p1').getAttribute('data-pane-tf')).toBe('15m');
    expect(reloaded.getByTestId('multichart-pane-p3').getAttribute('data-pane-tf')).toBe('15m');
    expect(reloaded.getByTestId('multichart-pane-p4').getAttribute('data-pane-tf')).toBe('4h');
    expect(reloadedHeaderSym).toBe('ETHUSDT');
    expect(reloadedHeaderTf).toBe('1h');
    expect(container).toBeTruthy();
  });

  it('D16: preserves neighbor TFs on watchlist sync, handles 2x2 <-> 2x1 clamping, and recovers cleanly from corrupted/legacy storage', () => {
    saveTerminalLayoutMode('2x2');
    saveMultiPanes(
      [
        { id: 'p1', symbol: 'BTCUSDT', timeframe: '15m' },
        { id: 'p2', symbol: 'ETHUSDT', timeframe: '1h' },
        { id: 'p3', symbol: 'SOLUSDT', timeframe: '5m' },
        { id: 'p4', symbol: 'BNBUSDT', timeframe: '4h' },
      ],
      'p4'
    );

    const onSelectPane = vi.fn();
    const { rerender, unmount } = render(
      <MultiChartGrid
        lang="en"
        primarySymbol="BNBUSDT"
        primaryTimeframe="4h"
        layoutMode="2x2"
        markets={[] as never}
        onSelectSymbol={vi.fn()}
        onSelectPane={onSelectPane}
        onChangeLayoutMode={vi.fn()}
      />
    );

    // Watchlist click on SOLUSDT in 2x2: activates p3 and syncs header/ticket TF to SOL's 5m without touching ETH 1h
    rerender(
      <MultiChartGrid
        lang="en"
        primarySymbol="SOLUSDT"
        primaryTimeframe="4h"
        layoutMode="2x2"
        markets={[] as never}
        onSelectSymbol={vi.fn()}
        onSelectPane={onSelectPane}
        onChangeLayoutMode={vi.fn()}
      />
    );
    expect(screen.getByTestId('multichart-pane-p3').getAttribute('data-pane-active')).toBe('true');
    expect(screen.getByTestId('multichart-pane-p2').getAttribute('data-pane-tf')).toBe('1h');
    expect(onSelectPane).toHaveBeenCalledWith('SOLUSDT', '5m');

    // Change timeframe on pane p2 via its <select> control: must activate p2 and preserve neighbor TFs
    const selects = document.querySelectorAll('select');
    expect(selects.length).toBeGreaterThanOrEqual(4);
    fireEvent.change(selects[1]!, { target: { value: '4h' } });
    expect(screen.getByTestId('multichart-pane-p2').getAttribute('data-pane-tf')).toBe('4h');
    expect(screen.getByTestId('multichart-pane-p1').getAttribute('data-pane-tf')).toBe('15m');
    expect(screen.getByTestId('multichart-pane-p3').getAttribute('data-pane-tf')).toBe('5m');
    expect(onSelectPane).toHaveBeenLastCalledWith('ETHUSDT', '4h');
    const afterPaneTfReload = restoreTerminalSessionState('BTCUSDT', '15m');
    expect(afterPaneTfReload.activePaneId).toBe('p2');
    expect(afterPaneTfReload.symbol).toBe('ETHUSDT');
    expect(afterPaneTfReload.timeframe).toBe('4h');

    // Click pane p3 (visible only in 2x2) then switch 2x2 -> 2x1: clamps cleanly to p1 instead of leaving zero active panes
    fireEvent.click(screen.getByTestId('multichart-pane-p3'));
    expect(screen.getByTestId('multichart-pane-p3').getAttribute('data-pane-active')).toBe('true');
    rerender(
      <MultiChartGrid
        lang="en"
        primarySymbol="SOLUSDT"
        primaryTimeframe="5m"
        layoutMode="2x1"
        markets={[] as never}
        onSelectSymbol={vi.fn()}
        onSelectPane={onSelectPane}
        onChangeLayoutMode={vi.fn()}
      />
    );
    const active2x1 = document.querySelectorAll('[data-pane-active="true"]');
    expect(active2x1.length).toBe(1);
    expect(active2x1[0]?.getAttribute('data-pane-id')).toBe('p1');
    unmount();

    // Corrupt & legacy storage recovery
    window.localStorage.setItem('dollarino.multichart.panes.v1', '{broken-json');
    window.localStorage.setItem('dollarino.multichart.active.v1', 'p99');
    window.localStorage.setItem('dollarino.terminal.layout.v1', 'weird');
    saveTerminalSingleSelection('BAD!@#', 'invalid_tf' as Timeframe);
    const recovered = restoreTerminalSessionState('BTCUSDT', '15m');
    expect(recovered.layoutMode).toBe('1x1');
    expect(recovered.activePaneId).toBe('p1');
    expect(recovered.symbol).toBe('BTCUSDT');
    expect(recovered.timeframe).toBe('15m');
    expect(loadSavedMultiPanes('BTCUSDT', '15m').length).toBe(4);
  });

  it('D19 UI ConfirmTradeSheet: blocks Confirm while loadingPreview or previewError, requires explicit stale consent toggle, and allows retry', () => {
    const onConfirm = vi.fn();
    const onRetry = vi.fn();
    const onToggle = vi.fn();

    const { rerender } = render(
      <ConfirmTradeSheet
        open
        lang="en"
        busy={false}
        onToggleStaleConsent={onToggle}
        onRetryPreview={onRetry}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        order={{
          reviewId: 'rev_1',
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          entryPrice: '95000',
          leverage: 5,
          stopLoss: '93000',
          tp1: '97500',
          tradingMode: 'PAPER',
          loadingPreview: true,
        }}
      />
    );

    const loadingConfirmBtn = screen.getByRole('button', { name: '...' });
    expect((loadingConfirmBtn as HTMLButtonElement).disabled).toBe(true);

    // Error state disables confirm and surfaces Retry
    rerender(
      <ConfirmTradeSheet
        open
        lang="en"
        busy={false}
        onToggleStaleConsent={onToggle}
        onRetryPreview={onRetry}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        order={{
          reviewId: 'rev_1',
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          entryPrice: '95000',
          leverage: 5,
          stopLoss: '93000',
          tp1: '97500',
          tradingMode: 'PAPER',
          loadingPreview: false,
          previewError: 'Network timeout',
        }}
      />
    );
    expect((screen.getByRole('button', { name: /Confirm/i }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Retry Preview/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    // Stale setup without consent checkbox checked -> Confirm disabled; checking enables it
    rerender(
      <ConfirmTradeSheet
        open
        lang="en"
        busy={false}
        onToggleStaleConsent={onToggle}
        onRetryPreview={onRetry}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        order={{
          reviewId: 'rev_1',
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          entryPrice: '95000',
          leverage: 5,
          amountUsd: 500,
          estimatedFeesUsd: 2.5,
          stopLoss: '93000',
          tp1: '97500',
          tradingMode: 'PAPER',
          isStaleSetup: true,
          staleConsentRequired: true,
          staleConsentChecked: false,
          signalAgeSec: 1200,
          loadingPreview: false,
        }}
      />
    );
    expect(screen.getAllByText(/20m ago/i).length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: /Confirm/i }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onToggle).toHaveBeenCalledWith(true);

    rerender(
      <ConfirmTradeSheet
        open
        lang="en"
        busy={false}
        onToggleStaleConsent={onToggle}
        onRetryPreview={onRetry}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        order={{
          reviewId: 'rev_1',
          symbol: 'BTCUSDT',
          direction: 'LONG',
          orderType: 'MARKET',
          marketType: 'FUTURES',
          entryPrice: '95000',
          leverage: 5,
          amountUsd: 500,
          estimatedFeesUsd: 2.5,
          stopLoss: '93000',
          tp1: '97500',
          tradingMode: 'PAPER',
          isStaleSetup: true,
          staleConsentRequired: true,
          staleConsentChecked: true,
          signalAgeSec: 1200,
          loadingPreview: false,
        }}
      />
    );
    const enabledBtn = screen.getByRole('button', { name: /Confirm/i }) as HTMLButtonElement;
    expect(enabledBtn.disabled).toBe(false);
  });

  it('D19 RadarLabPage race condition: late /orders/preview for an older BTCUSDT setup cannot overwrite a newer BTCUSDT review bound to a fresh reviewId', async () => {
    let resolveSlowPreviewA!: (v: unknown) => void;
    const slowPreviewA = new Promise((res) => {
      resolveSlowPreviewA = res;
    });
    let scanCallCount = 0;
    let previewCallCount = 0;

    vi.spyOn(apiMod, 'apiFetch').mockImplementation((path: string) => {
      if (path.includes('/api/trading/scanner')) {
        scanCallCount++;
        const isFirst = scanCallCount === 1;
        return Promise.resolve({
          ok: true,
          scannedCount: 1,
          totalUniverse: 1,
          hasMore: false,
          nextOffset: 1,
          results: [
            {
              symbol: 'BTCUSDT',
              base: 'BTC',
              nameEn: 'Bitcoin',
              price: isFirst ? 94000 : 95000,
              rsi: 55,
              trend: 'BULLISH',
              signalDirection: 'LONG',
              signalConfidence: isFirst ? 72 : 88,
              signalLeverage: isFirst ? 3 : 8,
              formatted: `BTCUSDT LONG @ ${isFirst ? 94000 : 95000} SL ${isFirst ? 92000 : 93000} TP1 ${isFirst ? 96000 : 98000}`,
              setupTimestamp: Date.now() - (isFirst ? 1800_000 : 0),
              barsAgo: isFirst ? 3 : 0,
              signalAgeSec: isFirst ? 1800 : 5,
              isStaleSetup: isFirst,
              setupHash: isFirst ? 'hash_old_A' : 'hash_new_B',
              scannerVersion: '11.7.2',
              setupPreview: {
                tradingMode: 'PAPER',
                marketType: 'FUTURES',
                marginPct: 25,
                marginUsd: isFirst ? 111.11 : 444.44,
                notionalUsd: isFirst ? 333.33 : 3555.52,
                estimatedFeesUsd: isFirst ? 0.33 : 3.56,
              },
              signal: {
                symbol: 'BTCUSDT',
                direction: 'LONG',
                timeframe: '15m',
                price: isFirst ? '94000' : '95000',
                stopLoss: isFirst ? '92000' : '93000',
                tp1: isFirst ? '96000' : '98000',
                tp2: isFirst ? '97500' : '100000',
                tp3: isFirst ? '99000' : '103000',
                leverage: isFirst ? 3 : 8,
              },
            },
          ],
        });
      }
      if (path.includes('/api/trading/orders/preview')) {
        previewCallCount++;
        if (previewCallCount === 1) {
          return slowPreviewA;
        }
        return Promise.resolve({
          ok: true,
          preview: {
            tradingMode: 'PAPER',
            marketType: 'FUTURES',
            marginPct: 25,
            marginUsd: 777.77,
            notionalUsd: 6222.16,
            estimatedFeesUsd: 6.22,
            leverage: 8,
            stopLoss: '93000',
            tp1: '98000',
            tp2: '100000',
            tp3: '103000',
            previewVersion: 'pv_new_B',
            setupHash: 'hash_new_B_locked',
            approved: true,
          },
        });
      }
      return Promise.resolve({ ok: true });
    });

    const dash = makeMinimalDashboard();
    render(
      <RadarLabPage
        lang="en"
        data={dash}
        markets={[] as never}
        onTradeSymbol={vi.fn()}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );

    // Scan #1 -> open review A (its preview stays pending) -> cancel review A
    fireEvent.click(screen.getByRole('button', { name: /Scan Trust Wallet Assets|اسکن/i }));
    const execBtnA = await screen.findByRole('button', { name: /Execute Setup/i });
    fireEvent.click(execBtnA);
    expect(await screen.findByRole('dialog')).toBeTruthy();
    // Stale candidate A must NOT auto-consent
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    // Scan #2 -> open review B (same symbol BTCUSDT, fresh reviewId) -> resolves with $777.77
    fireEvent.click(screen.getByRole('button', { name: /Scan Trust Wallet Assets|اسکن/i }));
    await waitFor(() => expect(screen.getByText(/88%/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Execute Setup/i }));
    await waitFor(() => expect(screen.getByText('$777.77 USDT')).toBeTruthy());

    // Now the stale late response from review A finally resolves with $111.11!
    await act(async () => {
      resolveSlowPreviewA({
        ok: true,
        preview: {
          tradingMode: 'PAPER',
          marketType: 'FUTURES',
          marginPct: 25,
          marginUsd: 111.11,
          notionalUsd: 333.33,
          estimatedFeesUsd: 0.33,
          leverage: 3,
          previewVersion: 'pv_old_A',
          setupHash: 'hash_old_A_late',
          approved: true,
        },
      });
    });

    // Review B's $777.77 & $6.22 must remain intact; late response for review A must be ignored!
    expect(screen.getByText('$777.77 USDT')).toBeTruthy();
    expect(screen.queryByText('$111.11 USDT')).toBeNull();
    expect(screen.getByText(/8×/)).toBeTruthy();
  });
});
