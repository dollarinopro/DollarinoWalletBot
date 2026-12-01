-- Dollarino Wallet v3.1.0 — Auth, 2FA, Subscriptions, Direct Gateway, Feature Docs & Admin Panel

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  username TEXT UNIQUE,
  display_name TEXT NOT NULL DEFAULT 'Trader',
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'user', -- 'user' | 'admin' | 'owner'
  is_blocked INTEGER NOT NULL DEFAULT 0,
  auth_provider TEXT NOT NULL DEFAULT 'email_otp', -- 'email_otp' | 'google' | 'telegram' | 'wallet' | 'password'
  email_verified INTEGER NOT NULL DEFAULT 0,
  telegram_id TEXT UNIQUE,
  telegram_username TEXT,
  telegram_photo_url TEXT,
  primary_wallet TEXT,
  linked_evm_wallet TEXT,
  linked_solana_wallet TEXT,
  linked_tron_wallet TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_secret TEXT,
  token_version INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_telegram_id ON users(telegram_id);
CREATE INDEX IF NOT EXISTS idx_users_primary_wallet ON users(primary_wallet);

CREATE TABLE IF NOT EXISTS email_otps (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'login', -- 'login' | 'signup' | 'verify_email'
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_email_otps_email ON email_otps(email, created_at DESC);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY, -- '1m' | '3m' | '6m' | '1y'
  slug TEXT NOT NULL UNIQUE,
  name_fa TEXT NOT NULL,
  name_en TEXT NOT NULL,
  duration_days INTEGER NOT NULL,
  price_usd REAL NOT NULL,
  badge_fa TEXT,
  badge_en TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS user_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'expired' | 'revoked'
  source TEXT NOT NULL DEFAULT 'gateway', -- 'gateway' | 'admin_grant' | 'promo'
  started_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  payment_intent_id TEXT,
  granted_by TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_user_subs_user_status ON user_subscriptions(user_id, status, expires_at DESC);

CREATE TABLE IF NOT EXISTS promo_codes (
  code TEXT PRIMARY KEY,
  discount_pct INTEGER NOT NULL DEFAULT 0, -- 0..100
  grant_plan_id TEXT, -- optional 100% gift plan id ('1m' | '3m' | '6m' | '1y')
  max_uses INTEGER NOT NULL DEFAULT 100,
  used_count INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS gateway_payments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  promo_code TEXT,
  expected_usd REAL NOT NULL,
  discount_usd REAL NOT NULL DEFAULT 0,
  final_usd REAL NOT NULL,
  chain TEXT NOT NULL,
  asset_symbol TEXT NOT NULL,
  asset_address TEXT,
  asset_decimals INTEGER NOT NULL DEFAULT 18,
  expected_amount_raw TEXT NOT NULL,
  expected_amount_display TEXT NOT NULL,
  sender_wallet TEXT NOT NULL,
  receiver_wallet TEXT NOT NULL,
  min_block_time_ms INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'watching_chain', -- 'watching_chain' | 'confirmed' | 'expired' | 'cancelled'
  detected_tx_hash TEXT,
  detected_amount_raw TEXT,
  detected_at TEXT,
  confirmed_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_gateway_user_status ON gateway_payments(user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS feature_docs (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL DEFAULT 'core',
  version TEXT NOT NULL DEFAULT 'v3.1.0',
  title_fa TEXT NOT NULL,
  title_en TEXT NOT NULL,
  summary_fa TEXT NOT NULL,
  summary_en TEXT NOT NULL,
  details_fa TEXT NOT NULL,
  details_en TEXT NOT NULL,
  badge TEXT,
  icon TEXT NOT NULL DEFAULT 'sparkles',
  sort_order INTEGER NOT NULL DEFAULT 1,
  is_published INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_label TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT,
  detail_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_time ON admin_audit_logs(created_at DESC);
