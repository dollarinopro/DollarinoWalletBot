import type { Env } from '../env.js';
import { runAutonomousTickForAllWallets } from '../services/copy-engine.js';

/**
 * Cloudflare Durable Object: CopyBotCoordinator
 * Keeps a resilient 24/7 autonomous alarm loop running at the Cloudflare Edge
 * (default every 15 seconds) so SL, TP1/TP2/TP3, Trailing SL, and Copy-Trade mirroring
 * execute even while the user's phone is completely offline.
 */
export class CopyBotCoordinator implements DurableObject {
  private readonly state: DurableObjectState;
  private readonly env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const intervalSec = Math.max(15, Number(this.env.EXECUTION_TICK_SECONDS || '30'));

    if (url.pathname === '/ensure-alarm') {
      const existing = await this.state.storage.getAlarm();
      if (!existing || existing < Date.now() || existing > Date.now() + intervalSec * 1000) {
        await this.state.storage.setAlarm(Date.now() + intervalSec * 1000);
      }
      return Response.json({ ok: true, intervalSec, alarmScheduled: true });
    }

    if (url.pathname === '/tick-now') {
      const walletsProcessed = await runAutonomousTickForAllWallets(this.env);
      const nextSec = walletsProcessed > 0 ? intervalSec : Math.max(120, intervalSec * 4);
      await this.state.storage.setAlarm(Date.now() + nextSec * 1000);
      return Response.json({ ok: true, walletsProcessed, nextSec });
    }

    const nextAlarm = await this.state.storage.getAlarm();
    return Response.json({ ok: true, nextAlarmAt: nextAlarm ? new Date(nextAlarm).toISOString() : null });
  }

  async alarm(): Promise<void> {
    const intervalSec = Math.max(15, Number(this.env.EXECUTION_TICK_SECONDS || '30'));
    let walletsProcessed = 0;
    try {
      walletsProcessed = await runAutonomousTickForAllWallets(this.env);
    } finally {
      // Adaptive Sleep: 30s when active trades/bots exist; 120s low-power sleep when idle
      const nextSec = walletsProcessed > 0 ? intervalSec : Math.max(120, intervalSec * 4);
      await this.state.storage.setAlarm(Date.now() + nextSec * 1000);
    }
  }
}
