import { describe, expect, it } from 'vitest';
import { createApp } from '../index.js';

describe('Dollarino Unified Pro Suite (Pine v6 IDE, Webhooks, CEX Connectors, Sniper, MyAI)', () => {
  const app = createApp();
  const wallet = '0xAA11223344556677889900AABBCCDDEEFF001122';

  it('compiles and backtests Pine Script v6 custom strategies cleanly', async () => {
    const res = await app.request('/api/pro/ide/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': wallet },
      body: JSON.stringify({
        language: 'pine',
        symbol: 'BTCUSDT',
        timeframe: '1h',
        code: `//@version=6
strategy("Test Pine v6", overlay=true)
f = ta.ema(close, 9)
s = ta.ema(close, 21)
plot(f, color=color.aqua)
plot(s, color=color.orange)
strategy.entry("L", strategy.long, when=ta.crossover(f, s))
strategy.entry("S", strategy.short, when=ta.crossunder(f, s))`,
      }),
    });

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      eval: { valid: boolean; plots: unknown[]; markers: unknown[] };
      backtest: { totalTrades: number };
    };
    expect(json.ok).toBe(true);
    expect(json.eval.valid).toBe(true);
    expect(json.eval.plots.length).toBe(2);
    expect(json.backtest).not.toBeNull();
  });

  it('parses Telegram/TradingView webhook signals and exposes 19 free TV indicator alert templates', async () => {
    const ov = await app.request('/api/pro/webhooks/overview', {
      headers: { 'X-Wallet-Address': wallet },
    });
    expect(ov.status).toBe(200);
    const ovJson = (await ov.json()) as { ok: boolean; templates: unknown[] };
    expect(ovJson.ok).toBe(true);
    expect(ovJson.templates.length).toBeGreaterThanOrEqual(15);

    const parseRes = await app.request('/api/pro/webhooks/parse-and-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': wallet },
      body: JSON.stringify({
        rawSignal: 'Symbol: ETHUSDT\nDirection: LONG\nEntry: 3150\nSL: 3080\nTP1: 3290\nLeverage: 5x',
        executeNow: false,
      }),
    });
    expect(parseRes.status).toBe(200);
    const parseJson = (await parseRes.json()) as { ok: boolean; signal: { symbol: string; direction: string } };
    expect(parseJson.ok).toBe(true);
    expect(parseJson.signal.symbol).toBe('ETHUSDT');
    expect(parseJson.signal.direction).toBe('LONG');
  });

  it('trains Personal My-AI rules from Persian natural language instructions and serves Sniper candidates', async () => {
    const trainRes = await app.request('/api/pro/my-ai/train', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': wallet },
      body: JSON.stringify({
        instruction: 'فقط لانگ در تایم ۱ ساعته با اهرم ۶ و موتور ورتکس اسکوئیز فعال کن',
      }),
    });
    expect(trainRes.status).toBe(200);
    const trainJson = (await trainRes.json()) as {
      ok: boolean;
      rules: { directionMode: string; timeframe: string; maxLeverage: number; quantEngine: string };
    };
    expect(trainJson.ok).toBe(true);
    expect(trainJson.rules.directionMode).toBe('LONG_ONLY');
    expect(trainJson.rules.timeframe).toBe('1h');
    expect(trainJson.rules.maxLeverage).toBe(6);
    expect(trainJson.rules.quantEngine).toBe('vortex_squeeze_pro');

    const snpRes = await app.request('/api/pro/sniper', {
      headers: { 'X-Wallet-Address': wallet },
    });
    expect(snpRes.status).toBe(200);
    const snpJson = (await snpRes.json()) as { ok: boolean; candidates: unknown[] };
    expect(snpJson.ok).toBe(true);
    expect(snpJson.candidates.length).toBeGreaterThan(0);
  });
});
