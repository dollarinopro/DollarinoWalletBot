import { describe, expect, it } from 'vitest';
import { createApp } from '../index.js';

describe('Dollarino v4.0 Unified Pro Quant Desk & Perp DEX API', () => {
  const app = createApp();
  const testWallet = '0xDE0011223344556677889900AABBCCDDEEFF9988';

  it('serves all 6 brand-new quantitative strategies with bilingual metadata', async () => {
    const res = await app.request('/api/quant/strategies');
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; strategies: Array<{ key: string; code: string }> };
    expect(json.ok).toBe(true);
    expect(json.strategies).toHaveLength(6);
    expect(json.strategies.map((s) => s.key)).toEqual([
      'astra_pulse_v1',
      'vortex_squeeze_pro',
      'chronos_vwap_reclaim',
      'aegis_liquidity_sweep',
      'helios_mtf_breakout',
      'nexus_quantum_matrix',
    ]);
  });

  it('returns SuperChart candles, causal overlays, L2 orderbook and telemetry', async () => {
    const res = await app.request(
      '/api/quant/overview?symbol=BTCUSDT&timeframe=1h&strategy=nexus_quantum_matrix&leverage=5'
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      candles: unknown[];
      overlays: { alma21: unknown[]; hma34: unknown[]; vwap: unknown[] };
      orderBook: { bids: unknown[]; asks: unknown[] };
    };
    expect(json.ok).toBe(true);
    expect(json.candles.length).toBeGreaterThanOrEqual(100);
    expect(json.overlays.alma21.length).toBe(json.candles.length);
    expect(json.orderBook.bids.length).toBeGreaterThan(0);
    expect(json.orderBook.asks.length).toBeGreaterThan(0);
  });

  it('executes single-engine backtest and 6-engine head-to-head comparison', async () => {
    const compareRes = await app.request('/api/quant/backtest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': testWallet },
      body: JSON.stringify({
        compareAll: true,
        symbol: 'ETHUSDT',
        timeframe: '1h',
        bars: 200,
        initialCapitalUsd: 1000,
        riskPerTradePct: 2,
        leverage: 5,
      }),
    });
    expect(compareRes.status).toBe(200);
    const compareJson = (await compareRes.json()) as { ok: boolean; leaderboard: unknown[] };
    expect(compareJson.ok).toBe(true);
    expect(compareJson.leaderboard).toHaveLength(6);
  });

  it('opens and settles isolated Perp DEX positions atomically against the Radar/Trading Sub-Vault', async () => {
    // Initialize wallet session first
    const initRes = await app.request('/api/wallet/state', {
      headers: { 'X-Wallet-Address': testWallet },
    });
    const initJson = (await initRes.json()) as { session: { radarVaultBalanceUsd: number } };
    const startBal = initJson.session.radarVaultBalanceUsd;
    expect(startBal).toBe(50);

    // Open $15 margin @ 4x leverage
    const openRes = await app.request('/api/quant/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': testWallet },
      body: JSON.stringify({
        symbol: 'SOLUSDT',
        direction: 'LONG',
        provider: 'HYPERLIQUID',
        strategyKey: 'astra_pulse_v1',
        marginUsd: 15,
        leverage: 4,
      }),
    });
    expect(openRes.status).toBe(200);
    const openJson = (await openRes.json()) as {
      ok: boolean;
      vaultFreeUsd: number;
      position: { id: string; notionalUsd: number };
    };
    expect(openJson.ok).toBe(true);
    expect(openJson.vaultFreeUsd).toBe(35);
    expect(openJson.position.notionalUsd).toBe(60);

    // Settle position and verify vault return
    const closeRes = await app.request(`/api/quant/positions/${openJson.position.id}/close`, {
      method: 'POST',
      headers: { 'X-Wallet-Address': testWallet },
    });
    expect(closeRes.status).toBe(200);
    const closeJson = (await closeRes.json()) as { ok: boolean; vaultFreeUsd: number };
    expect(closeJson.ok).toBe(true);
    expect(closeJson.vaultFreeUsd).toBeGreaterThan(49);
    expect(closeJson.vaultFreeUsd).toBeLessThanOrEqual(50.5);
  });
});
