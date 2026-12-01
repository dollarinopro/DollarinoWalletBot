import { describe, expect, it } from 'vitest';
import type { CopyPosition } from '@dollarino/core';
import {
  render24hDigestPctCardPng,
  renderBotDashboardCardPng,
  renderTradeResultPctCardPng,
} from '../telegram/card-renderer.js';
import { buildSingleTradeResultCaptionFa, computePositionRoiPct } from '../telegram/publisher.js';

describe('Telegram Results Channel Percentage-Only Cards & Captions', () => {
  it('renders a valid 1200x675 PNG card for profit and loss trades using percentage only', async () => {
    const winPng = await renderTradeResultPctCardPng({
      tokenSymbol: 'BONKAI',
      chain: 'solana',
      strategyLabel: 'COPY TRADE ANTI-MEV',
      executionMode: 'paper',
      roiPct: 42.75,
      entryPriceUsd: 0.00041,
      exitPriceUsd: 0.000585,
      holdMinutes: 55,
      exitReason: 'TP2_HIT',
      traderName: 'SolanaWhale #1',
    });
    expect(winPng.byteLength).toBeGreaterThan(15_000);
    // PNG magic header: 89 50 4E 47
    expect(Array.from(winPng.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const lossPng = await renderTradeResultPctCardPng({
      tokenSymbol: 'MEMEX',
      chain: 'bsc',
      strategyLabel: 'DEX MEME RADAR',
      executionMode: 'live_vault',
      roiPct: -11.4,
      entryPriceUsd: 0.024,
      exitPriceUsd: 0.0212,
      holdMinutes: 19,
      exitReason: 'STOP_LOSS',
    });
    expect(lossPng.byteLength).toBeGreaterThan(15_000);
    expect(Array.from(lossPng.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('renders a valid 24h percentage-only digest PNG card', async () => {
    const digestPng = await render24hDigestPctCardPng({
      netRoiPct: 68.4,
      avgTradePct: 17.1,
      winRatePct: 75.0,
      bestTradeSymbol: 'WIFAI',
      bestTradePct: 41.2,
      totalTrades: 4,
      winTrades: 3,
      shieldedSlTrades: 1,
      dateLabel: '2026-11-29',
    });
    expect(digestPng.byteLength).toBeGreaterThan(15_000);
    expect(Array.from(digestPng.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('renders a valid web-matched bot dashboard PNG card', async () => {
    const dashPng = await renderBotDashboardCardPng({
      displayName: 'Avid Kiya',
      handle: 'avidkiya',
      roleLabel: 'OWNER',
      planLabel: 'VIP 1Y',
      executionMode: 'paper',
      mainBalanceUsd: 1000,
      copyVaultUsd: 100,
      radarVaultUsd: 50,
      openPositionsCount: 2,
      activeBotsCount: 1,
      compoundActive: true,
      killSwitchEngaged: false,
      webUrl: 'https://dollarino.app',
    });
    expect(dashPng.byteLength).toBeGreaterThan(15_000);
    expect(Array.from(dashPng.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('builds profit & loss captions strictly with percentage ROI and zero dollar trade capital/profit disclosure', () => {
    const pos: CopyPosition = {
      id: 'pos_test_1',
      walletAddress: '0x1234',
      source: 'copy_bot',
      mode: 'paper',
      chain: 'solana',
      tokenAddress: 'So11111111111111111111111111111111111111112',
      tokenSymbol: 'PEPEAI',
      tokenName: 'Pepe AI',
      entryPriceUsd: 0.001,
      currentPriceUsd: 0.00135,
      highestPriceUsd: 0.0014,
      initialAmountUsd: 2500,
      remainingAmountUsd: 0,
      remainingPct: 0,
      realizedPnlUsd: 875,
      unrealizedPnlUsd: 0,
      tpslUnit: 'percent',
      slPriceUsd: 0.00085,
      slValue: 15,
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      breakevenActive: true,
      tp1PriceUsd: 0.0012,
      tp1Target: 20,
      tp1SellPct: 40,
      tp1Hit: true,
      tp2PriceUsd: 0.0014,
      tp2Target: 40,
      tp2SellPct: 40,
      tp2Hit: false,
      tp3PriceUsd: 0.0018,
      tp3Target: 80,
      tp3SellPct: 20,
      tp3Hit: false,
      safetyScore: 92,
      status: 'closed',
      closeReason: 'TP1_HIT',
      openedAt: new Date(Date.now() - 35 * 60_000).toISOString(),
      closedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const roi = computePositionRoiPct(pos);
    expect(roi).toBe(35);
    const caption = buildSingleTradeResultCaptionFa(pos, roi);
    expect(caption).toContain('+35.00%');
    // Ensure trade dollar capital ($2500) and dollar PnL ($875) are NEVER exposed
    expect(caption).not.toContain('2500');
    expect(caption).not.toContain('875');
  });
});
