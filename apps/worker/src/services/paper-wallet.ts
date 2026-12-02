import { randomId } from '../crypto.js';

const userExecutionQueues = new Map<string, Promise<unknown>>();

/**
 * Serializes execution/balance-mutating workflows per user within the active isolate
 * so concurrent ticks, parallel symbol scans, and HTTP routes never interleave
 * read-modify-write checks (open count, margin cap, paper_balance).
 */
export async function runWithUserExecutionLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  if (!userId) return fn();
  const prev = userExecutionQueues.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.catch(() => {}).then(() => gate);
  userExecutionQueues.set(userId, chained);

  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (userExecutionQueues.get(userId) === chained) {
      userExecutionQueues.delete(userId);
    }
  }
}

export async function atomicDebitPaperBalance(
  db: D1Database,
  userId: string,
  amountUsd: number
): Promise<{ ok: boolean; balanceAfter: number }> {
  const debit = Math.max(0, Number(amountUsd) || 0);
  if (debit <= 0) {
    const row = await db
      .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
      .bind(userId)
      .first<{ paper_balance: string }>()
      .catch(() => null);
    return { ok: true, balanceAfter: Number(row?.paper_balance ?? 0) };
  }

  const res = await db
    .prepare(
      `UPDATE bot_configs
       SET paper_balance = printf('%.4f', MAX(0, CAST(paper_balance AS REAL) - ?)),
           updated_at = datetime('now')
       WHERE user_id = ? AND CAST(paper_balance AS REAL) >= ? - 0.01`
    )
    .bind(debit, userId, debit)
    .run();

  const row = await db
    .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
    .bind(userId)
    .first<{ paper_balance: string }>()
    .catch(() => null);

  return {
    ok: Boolean(res.meta?.changes && res.meta.changes > 0),
    balanceAfter: Number(row?.paper_balance ?? 0),
  };
}

export async function atomicCreditPaperBalance(
  db: D1Database,
  userId: string,
  deltaUsd: number
): Promise<number> {
  const delta = Number.isFinite(Number(deltaUsd)) ? Number(deltaUsd) : 0;
  if (delta !== 0) {
    await db
      .prepare(
        `UPDATE bot_configs
         SET paper_balance = printf('%.4f', MAX(0, CAST(paper_balance AS REAL) + ?)),
             updated_at = datetime('now')
         WHERE user_id = ?`
      )
      .bind(delta, userId)
      .run();
  }

  const row = await db
    .prepare(`SELECT paper_balance FROM bot_configs WHERE user_id = ?`)
    .bind(userId)
    .first<{ paper_balance: string }>()
    .catch(() => null);

  return Number(row?.paper_balance ?? 0);
}

export async function recordPaperWalletLedger(
  db: D1Database,
  params: {
    userId: string;
    eventType: string;
    amountUsd: number;
    balanceAfter: number;
    note: string;
    mode?: 'PAPER' | 'LIVE';
  }
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO wallet_ledger (id, user_id, mode, event_type, amount_usd, balance_after, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      randomId('wl'),
      params.userId,
      params.mode ?? 'PAPER',
      params.eventType,
      Number((Number(params.amountUsd) || 0).toFixed(2)),
      Number((Number(params.balanceAfter) || 0).toFixed(2)),
      params.note.slice(0, 240)
    )
    .run()
    .catch(() => {});
}
