-- Unified Dollarino V12.0: WalletBot Non-Custodial Sub-Vaults, Copy Engine, Security Shield, Multi-AI Council & Quant Perp DEX

CREATE TABLE IF NOT EXISTS wallet_sessions (
  wallet_address TEXT PRIMARY KEY,
  chain_type TEXT NOT NULL DEFAULT 'multichain',
  provider TEXT NOT NULL DEFAULT 'trust_wallet',
  main_wallet_balance_usd REAL NOT NULL DEFAULT 1000.0,
  vault_balance_usd REAL NOT NULL DEFAULT 250.0,
  copy_vault_balance_usd REAL DEFAULT 125.0,
  radar_vault_balance_usd REAL DEFAULT 62.5,
  compound_vault_balance_usd REAL DEFAULT 62.5,
  vault_contract_address TEXT,
  session_key_id TEXT,
  session_key_active INTEGER NOT NULL DEFAULT 1,
  execution_mode TEXT NOT NULL DEFAULT 'paper',
  kill_switch_engaged INTEGER NOT NULL DEFAULT 0,
  auto_loop_enabled INTEGER NOT NULL DEFAULT 0,
  last_heartbeat_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wallet_sessions_kill_switch ON wallet_sessions(kill_switch_engaged, wallet_address);

CREATE TABLE IF NOT EXISTS copy_rules (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  trader_id TEXT NOT NULL,
  trader_name TEXT NOT NULL,
  trader_address TEXT NOT NULL,
  chain TEXT NOT NULL DEFAULT 'solana',
  status TEXT NOT NULL DEFAULT 'active',
  mode TEXT NOT NULL DEFAULT 'paper',
  allocated_budget_usd REAL NOT NULL DEFAULT 10.0,
  spent_budget_usd REAL NOT NULL DEFAULT 0.0,
  per_trade_mode TEXT NOT NULL DEFAULT 'fixed_usd',
  per_trade_value REAL NOT NULL DEFAULT 5.0,
  max_open_positions INTEGER NOT NULL DEFAULT 2,
  tpsl_unit TEXT NOT NULL DEFAULT 'percent',
  sl_value REAL NOT NULL DEFAULT 15.0,
  trailing_sl_enabled INTEGER NOT NULL DEFAULT 1,
  auto_breakeven_after_tp1 INTEGER NOT NULL DEFAULT 1,
  tp1_target REAL NOT NULL DEFAULT 20.0,
  tp1_sell_pct REAL NOT NULL DEFAULT 40.0,
  tp2_target REAL NOT NULL DEFAULT 50.0,
  tp2_sell_pct REAL NOT NULL DEFAULT 35.0,
  tp3_target REAL NOT NULL DEFAULT 110.0,
  tp3_sell_pct REAL NOT NULL DEFAULT 25.0,
  exit_mode TEXT NOT NULL DEFAULT 'hybrid',
  max_slippage_pct REAL NOT NULL DEFAULT 1.5,
  max_entry_deviation_pct REAL NOT NULL DEFAULT 6.0,
  speed_tier TEXT NOT NULL DEFAULT 'turbo',
  anti_rug_min_score INTEGER NOT NULL DEFAULT 60,
  min_liquidity_usd REAL NOT NULL DEFAULT 25000.0,
  total_trades INTEGER NOT NULL DEFAULT 0,
  realized_pnl_usd REAL NOT NULL DEFAULT 0.0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_copy_rules_wallet ON copy_rules(wallet_address, status);
CREATE INDEX IF NOT EXISTS idx_copy_rules_status_wallet ON copy_rules(status, wallet_address);

CREATE TABLE IF NOT EXISTS copy_positions (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  rule_id TEXT,
  trader_id TEXT,
  trader_name TEXT,
  source TEXT NOT NULL DEFAULT 'copy_bot',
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
  status TEXT NOT NULL DEFAULT 'open',
  close_reason TEXT,
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_copy_positions_wallet_status ON copy_positions(wallet_address, status);
CREATE INDEX IF NOT EXISTS idx_copy_positions_status_wallet ON copy_positions(status, wallet_address);

CREATE TABLE IF NOT EXISTS bot_events (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'info',
  category TEXT NOT NULL DEFAULT 'engine',
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  chain TEXT,
  token_symbol TEXT,
  pnl_usd REAL,
  latency_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bot_events_wallet_time ON bot_events(wallet_address, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_events_wallet_created ON bot_events(wallet_address, created_at DESC);

CREATE TABLE IF NOT EXISTS quant_perp_positions (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  symbol TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'HYPERLIQUID',
  direction TEXT NOT NULL,
  strategy_key TEXT,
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
  status TEXT NOT NULL DEFAULT 'OPEN',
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
