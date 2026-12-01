-- Dollarino Unified Pro Quant Desk, Perp DEX & Strategy Backtest Ledger (0004)

CREATE TABLE IF NOT EXISTS quant_perp_positions (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  symbol TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'HYPERLIQUID', -- 'HYPERLIQUID' | 'BITUNIX' | 'PAPER_QUANT'
  direction TEXT NOT NULL, -- 'LONG' | 'SHORT'
  strategy_key TEXT, -- e.g. 'astra_pulse_v1' | 'nexus_quantum_matrix' | 'manual_desk'
  strategy_label TEXT,
  margin_usd REAL NOT NULL,
  leverage REAL NOT NULL DEFAULT 5.0,
  notional_usd REAL NOT NULL,
  entry_price REAL NOT NULL,
  mark_price REAL NOT NULL,
  liquidation_price REAL NOT NULL,
  stop_loss REAL NOT NULL,
  tp1 REAL NOT NULL,
  tp2 REAL NOT NULL,
  tp3 REAL NOT NULL,
  tp1_hit INTEGER NOT NULL DEFAULT 0,
  tp2_hit INTEGER NOT NULL DEFAULT 0,
  tp3_hit INTEGER NOT NULL DEFAULT 0,
  remaining_pct REAL NOT NULL DEFAULT 100.0,
  realized_pnl_usd REAL NOT NULL DEFAULT 0.0,
  unrealized_pnl_usd REAL NOT NULL DEFAULT 0.0,
  fees_paid_usd REAL NOT NULL DEFAULT 0.0,
  status TEXT NOT NULL DEFAULT 'OPEN', -- 'OPEN' | 'CLOSED'
  close_reason TEXT,
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_quant_perp_wallet_status
  ON quant_perp_positions(wallet_address, status, opened_at DESC);

CREATE TABLE IF NOT EXISTS quant_backtest_runs (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  strategy_key TEXT NOT NULL,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  initial_capital_usd REAL NOT NULL,
  final_equity_usd REAL NOT NULL,
  net_pnl_usd REAL NOT NULL,
  win_rate_pct REAL NOT NULL,
  profit_factor REAL NOT NULL,
  sharpe_ratio REAL NOT NULL,
  max_drawdown_pct REAL NOT NULL,
  total_trades INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_quant_backtest_wallet
  ON quant_backtest_runs(wallet_address, created_at DESC);

CREATE TABLE IF NOT EXISTS quant_custom_bots (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  name TEXT NOT NULL,
  strategy_key TEXT NOT NULL,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL DEFAULT '1h',
  margin_per_trade_usd REAL NOT NULL DEFAULT 25.0,
  leverage REAL NOT NULL DEFAULT 5.0,
  enabled INTEGER NOT NULL DEFAULT 1,
  params_json TEXT NOT NULL DEFAULT '{}',
  signals_fired INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_quant_custom_bots_wallet
  ON quant_custom_bots(wallet_address, enabled);
