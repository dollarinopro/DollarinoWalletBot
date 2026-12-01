-- Dollarino Wallet Autonomous Copy-Trade Platform — D1 SQLite Schema

CREATE TABLE IF NOT EXISTS wallet_sessions (
  wallet_address TEXT PRIMARY KEY,
  chain_type TEXT NOT NULL DEFAULT 'multichain',
  provider TEXT NOT NULL DEFAULT 'trust_wallet',
  main_wallet_balance_usd REAL NOT NULL DEFAULT 1000.0,
  vault_balance_usd REAL NOT NULL DEFAULT 250.0,
  vault_contract_address TEXT,
  session_key_id TEXT,
  session_key_active INTEGER NOT NULL DEFAULT 1,
  execution_mode TEXT NOT NULL DEFAULT 'paper', -- 'paper' | 'live_vault'
  kill_switch_engaged INTEGER NOT NULL DEFAULT 0,
  auto_loop_enabled INTEGER NOT NULL DEFAULT 0,
  last_heartbeat_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS copy_rules (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  trader_id TEXT NOT NULL,
  trader_name TEXT NOT NULL,
  trader_address TEXT NOT NULL,
  chain TEXT NOT NULL DEFAULT 'solana',
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'paused' | 'stopped'
  mode TEXT NOT NULL DEFAULT 'paper', -- 'paper' | 'live_vault'
  allocated_budget_usd REAL NOT NULL DEFAULT 10.0,
  spent_budget_usd REAL NOT NULL DEFAULT 0.0,
  per_trade_mode TEXT NOT NULL DEFAULT 'fixed_usd', -- 'fixed_usd' | 'percent_of_budget'
  per_trade_value REAL NOT NULL DEFAULT 5.0,
  max_open_positions INTEGER NOT NULL DEFAULT 2,
  tpsl_unit TEXT NOT NULL DEFAULT 'percent', -- 'percent' | 'usd'
  sl_value REAL NOT NULL DEFAULT 15.0,
  trailing_sl_enabled INTEGER NOT NULL DEFAULT 1,
  auto_breakeven_after_tp1 INTEGER NOT NULL DEFAULT 1,
  tp1_target REAL NOT NULL DEFAULT 20.0,
  tp1_sell_pct REAL NOT NULL DEFAULT 40.0,
  tp2_target REAL NOT NULL DEFAULT 50.0,
  tp2_sell_pct REAL NOT NULL DEFAULT 35.0,
  tp3_target REAL NOT NULL DEFAULT 110.0,
  tp3_sell_pct REAL NOT NULL DEFAULT 25.0,
  exit_mode TEXT NOT NULL DEFAULT 'hybrid', -- 'hybrid' | 'custom_tpsl' | 'mirror_sell'
  max_slippage_pct REAL NOT NULL DEFAULT 1.5,
  max_entry_deviation_pct REAL NOT NULL DEFAULT 6.0,
  speed_tier TEXT NOT NULL DEFAULT 'turbo', -- 'fast' | 'turbo' | 'anti_mev'
  anti_rug_min_score INTEGER NOT NULL DEFAULT 60,
  min_liquidity_usd REAL NOT NULL DEFAULT 25000.0,
  total_trades INTEGER NOT NULL DEFAULT 0,
  realized_pnl_usd REAL NOT NULL DEFAULT 0.0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_copy_rules_wallet ON copy_rules(wallet_address, status);

CREATE TABLE IF NOT EXISTS copy_positions (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  rule_id TEXT,
  trader_id TEXT,
  trader_name TEXT,
  source TEXT NOT NULL DEFAULT 'copy_bot', -- 'copy_bot' | 'quick_scalp'
  mode TEXT NOT NULL DEFAULT 'paper',
  chain TEXT NOT NULL,
  token_address TEXT NOT NULL,
  token_symbol TEXT NOT NULL,
  token_name TEXT NOT NULL,
  token_image TEXT,
  pair_address TEXT,
  entry_price_usd REAL NOT NULL,
  current_price_usd REAL NOT NULL,
  highest_price_usd REAL NOT NULL,
  initial_amount_usd REAL NOT NULL,
  remaining_amount_usd REAL NOT NULL,
  remaining_pct REAL NOT NULL DEFAULT 100.0,
  realized_pnl_usd REAL NOT NULL DEFAULT 0.0,
  unrealized_pnl_usd REAL NOT NULL DEFAULT 0.0,
  tpsl_unit TEXT NOT NULL DEFAULT 'percent',
  sl_price_usd REAL NOT NULL,
  sl_value REAL NOT NULL,
  trailing_sl_enabled INTEGER NOT NULL DEFAULT 1,
  auto_breakeven_after_tp1 INTEGER NOT NULL DEFAULT 1,
  breakeven_active INTEGER NOT NULL DEFAULT 0,
  tp1_price_usd REAL NOT NULL,
  tp1_target REAL NOT NULL,
  tp1_sell_pct REAL NOT NULL,
  tp1_hit INTEGER NOT NULL DEFAULT 0,
  tp2_price_usd REAL NOT NULL,
  tp2_target REAL NOT NULL,
  tp2_sell_pct REAL NOT NULL,
  tp2_hit INTEGER NOT NULL DEFAULT 0,
  tp3_price_usd REAL NOT NULL,
  tp3_target REAL NOT NULL,
  tp3_sell_pct REAL NOT NULL,
  tp3_hit INTEGER NOT NULL DEFAULT 0,
  safety_score INTEGER NOT NULL DEFAULT 80,
  status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'closed'
  close_reason TEXT,
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_copy_positions_wallet_status ON copy_positions(wallet_address, status);

CREATE TABLE IF NOT EXISTS bot_events (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'info', -- 'info' | 'success' | 'warn' | 'danger'
  category TEXT NOT NULL DEFAULT 'engine', -- 'engine' | 'buy' | 'tp' | 'sl' | 'shield' | 'vault' | 'kill_switch'
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  chain TEXT,
  token_symbol TEXT,
  pnl_usd REAL,
  latency_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bot_events_wallet_time ON bot_events(wallet_address, created_at DESC);
