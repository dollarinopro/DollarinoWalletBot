-- Dollarino Unified Super-Platform Schema (0006):
-- Merges V11.7.2 Pine v6 / Python / Visual Custom Strategies, TradingView Alerts & Webhooks,
-- Exchange Connections (Bitunix / Toobit / KCEX / Hyperliquid), Listing Sniper Configs,
-- Trainable Personal AI Agent ("My AI"), and Treasury Banking Invoices into DollarinoWalletBot D1.

CREATE TABLE IF NOT EXISTS custom_strategies (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'pine', -- 'pine' | 'python' | 'visual'
  code TEXT NOT NULL,
  timeframe TEXT NOT NULL DEFAULT '1h',
  is_active_bot INTEGER NOT NULL DEFAULT 0,
  symbol TEXT NOT NULL DEFAULT 'BTCUSDT',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_custom_strategies_wallet
  ON custom_strategies(wallet_address, updated_at DESC);

CREATE TABLE IF NOT EXISTS tv_indicator_alerts (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL DEFAULT 'BTCUSDT',
  timeframe TEXT NOT NULL DEFAULT '15m',
  indicator_id TEXT NOT NULL,
  params_json TEXT NOT NULL DEFAULT '{}',
  direction_override TEXT NOT NULL DEFAULT 'AUTO',
  auto_trade INTEGER NOT NULL DEFAULT 1,
  margin_usd REAL NOT NULL DEFAULT 20.0,
  leverage REAL NOT NULL DEFAULT 5.0,
  is_active INTEGER NOT NULL DEFAULT 1,
  trigger_count INTEGER NOT NULL DEFAULT 0,
  last_triggered_at TEXT,
  last_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tv_alerts_wallet
  ON tv_indicator_alerts(wallet_address, is_active);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  wallet_address TEXT PRIMARY KEY,
  webhook_secret TEXT NOT NULL UNIQUE,
  execution_mode TEXT NOT NULL DEFAULT 'AUTO', -- 'AUTO' | 'ALERT_ONLY'
  default_margin_usd REAL NOT NULL DEFAULT 25.0,
  default_leverage REAL NOT NULL DEFAULT 5.0,
  signals_received INTEGER NOT NULL DEFAULT 0,
  last_signal_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS webhook_signals_log (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'tradingview_webhook',
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  entry_price TEXT NOT NULL,
  stop_loss TEXT NOT NULL,
  tp1 TEXT NOT NULL,
  tp2 TEXT,
  tp3 TEXT,
  leverage INTEGER NOT NULL DEFAULT 5,
  raw_text TEXT NOT NULL,
  executed_position_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_webhook_signals_wallet
  ON webhook_signals_log(wallet_address, created_at DESC);

CREATE TABLE IF NOT EXISTS exchange_connections_v2 (
  id TEXT PRIMARY KEY,
  wallet_address TEXT NOT NULL,
  provider TEXT NOT NULL, -- 'bitunix' | 'toobit' | 'kcex' | 'hyperliquid' | 'paper'
  label TEXT NOT NULL,
  api_key_masked TEXT NOT NULL,
  encrypted_json TEXT NOT NULL,
  proxy_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_status TEXT NOT NULL DEFAULT 'CONNECTED',
  last_balance_usd REAL,
  tested_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_exchange_conn_v2_wallet
  ON exchange_connections_v2(wallet_address, is_active DESC);

CREATE TABLE IF NOT EXISTS sniper_configs_v2 (
  wallet_address TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT 'PAPER', -- 'PAPER' | 'LIVE_VAULT'
  networks_json TEXT NOT NULL DEFAULT '["solana","bsc","base","ethereum"]',
  max_pair_age_minutes INTEGER NOT NULL DEFAULT 30,
  min_liquidity_usd REAL NOT NULL DEFAULT 15000.0,
  min_safety_score INTEGER NOT NULL DEFAULT 68,
  buy_amount_usd REAL NOT NULL DEFAULT 15.0,
  slippage_pct REAL NOT NULL DEFAULT 2.5,
  tp1_pct REAL NOT NULL DEFAULT 35.0,
  tp2_pct REAL NOT NULL DEFAULT 85.0,
  sl_pct REAL NOT NULL DEFAULT 16.0,
  trailing_stop INTEGER NOT NULL DEFAULT 1,
  require_socials INTEGER NOT NULL DEFAULT 0,
  snipes_executed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS personal_trained_ai (
  wallet_address TEXT PRIMARY KEY,
  agent_name TEXT NOT NULL DEFAULT 'ایجنت کوانت شخصی من',
  is_active INTEGER NOT NULL DEFAULT 0,
  rules_json TEXT NOT NULL,
  chat_history_json TEXT NOT NULL DEFAULT '[]',
  signals_generated INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS treasury_invoices_v2 (
  id TEXT PRIMARY KEY,
  invoice_no TEXT NOT NULL,
  wallet_address TEXT NOT NULL,
  network TEXT NOT NULL, -- 'BEP20' | 'TRC20' | 'ERC20' | 'SOLANA' | 'BASE' | 'ARBITRUM'
  asset TEXT NOT NULL DEFAULT 'USDT',
  amount_usd REAL NOT NULL,
  tx_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CONFIRMED',
  purpose TEXT NOT NULL DEFAULT 'VAULT_TOPUP',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_treasury_inv_wallet
  ON treasury_invoices_v2(wallet_address, created_at DESC);
