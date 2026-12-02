-- V11.9.4: Financial Schema Parity, D1 Cold-Start & Index Optimization, Paper Deduplication, and Legacy CEX Seed Cleanup

-- 1) Missing PnL / exit / trailing columns on perp_dex_orders and dex_trades
ALTER TABLE perp_dex_orders ADD COLUMN exit_price REAL;
ALTER TABLE perp_dex_orders ADD COLUMN pnl_usd REAL DEFAULT 0;
ALTER TABLE perp_dex_orders ADD COLUMN closed_at TEXT;
ALTER TABLE dex_trades ADD COLUMN peak_price_usd REAL;

-- 2) D1-persisted snapshot cache (prevents deploy/cold-start full-table scan stampedes)
CREATE TABLE IF NOT EXISTS runtime_snapshots (
  key TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  computed_at TEXT NOT NULL
);

-- 3) Deduplicate legacy 'paper' simulator rows in exchange_connections, keeping newest per user, and enforce uniqueness
DELETE FROM exchange_connections
WHERE provider = 'paper'
  AND rowid NOT IN (
    SELECT MAX(rowid)
    FROM exchange_connections
    WHERE provider = 'paper'
    GROUP BY user_id
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_ex_conn_user_paper_unique
  ON exchange_connections(user_id)
  WHERE provider = 'paper';

-- 4) SARGable composite & partial indexes for zero full-table scans on dashboard, proof, cron & admin
CREATE INDEX IF NOT EXISTS idx_trades_user_mode_status_v2
  ON trades(user_id, mode, status, closed_at DESC);

CREATE INDEX IF NOT EXISTS idx_trades_open_user_v2
  ON trades(status, user_id)
  WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_dex_trades_user_status_opened
  ON dex_trades(user_id, status, opened_at DESC);

CREATE INDEX IF NOT EXISTS idx_dex_trades_open_user_v2
  ON dex_trades(status, user_id)
  WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_copy_pos_v2_user_status
  ON copy_positions_v2(user_id, status, opened_at DESC);

CREATE INDEX IF NOT EXISTS idx_perp_orders_user_status
  ON perp_dex_orders(user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_signals_created_desc_v2
  ON signals(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_signals_user_created_v2
  ON signals(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vpc_revoked_issued
  ON verified_profit_cards(revoked, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_subs_status_expires_v2
  ON user_subscriptions(status, expires_at);

CREATE INDEX IF NOT EXISTS idx_treasury_dep_status_v2
  ON treasury_deposits(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_v2
  ON notifications(user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_v2
  ON support_tickets(status, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_bot_configs_state_v2
  ON bot_configs(bot_state, user_id);

-- 5) Align open trades that haven't hit TP1 yet so entry fee is reflected in realized_pnl & reconciliation
UPDATE trades
SET realized_pnl = printf('%.4f', -CAST(fees_paid AS REAL))
WHERE status = 'OPEN'
  AND COALESCE(tp1_hit, 0) = 0
  AND ABS(CAST(COALESCE(realized_pnl, '0') AS REAL)) < 1e-9
  AND CAST(COALESCE(fees_paid, '0') AS REAL) > 0;

-- 6) Normalize any legacy lowercase paper_ prefix in dex_trades if needed is handled in code,
-- and scrub remaining Toobit/Bitunix/KCEX strings in D1 system_settings & subscription_plans
UPDATE system_settings
SET value = '📚 راهنمای سریع ربات و پلتفرم دلارینو

۱. ابتدا از منوی «اتصال کیف‌پول Trust Wallet 🦊» آدرس عمومی کیف‌پول خود را متصل کنید یا با شبیه‌ساز دمو ($10K) رایگان تست بگیرید.
۲. از بخش «تنظیمات ⚙️ -> مدیریت ریسک و سرمایه 🪛» درصد مارجین، اهرم و تقسیم تارگت‌ها (۵۰٪ / ۲۵٪ / ۲۵٪) را تنظیم کنید.
۳. حالت «تمام‌اتوترید ۲۴/۷ 🤖» (از طریق Perp Agent Key بدون حق برداشت + Copy-Vault) یا «تایید ۱-کلیکی دستی 💪» را انتخاب کنید.
۴. با زدن TP1 نیمی از معامله بسته شده و حد ضرر به نقطه ورود منتقل می‌شود (ریسک‌فری خودکار).',
    updated_at = datetime('now')
WHERE key IN ('bot_help_text', 'help_text')
  AND (value LIKE '%Toobit%' OR value LIKE '%KCEX%' OR value LIKE '%Bitunix%' OR value LIKE '%اتصال به صرافی%');

UPDATE subscription_plans
SET description_en = REPLACE(REPLACE(REPLACE(description_en, 'Toobit & KCEX', 'Trust Wallet, Hyperliquid & DEX'), 'Toobit/KCEX', 'Trust Wallet & Hyperliquid'), 'Toobit, Bitunix & KCEX', 'Trust Wallet & Web3 DEX'),
    description_fa = REPLACE(REPLACE(REPLACE(description_fa, 'صرافی‌های Toobit و KCEX', 'کیف‌پول Trust Wallet و DEX'), 'Toobit و KCEX', 'Trust Wallet و Hyperliquid'), 'صرافی‌ها', 'تراست‌ولت و DEX'),
    features_json = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(features_json, 'اتصال همزمان صرافی‌های Toobit و KCEX + حساب دمو', 'اتصال مستقیم Trust Wallet + شبیه‌ساز دمو $10K'), 'راه‌اندازی اختصاصی رله Toobit و ربات تلگرام', 'راه‌اندازی اختصاصی ربات تلگرام و اتوترید ۲۴/۷'), 'راه‌اندازی اختصاصی رله Toobit و بات تلگرام', 'اتصال مستقیم Trust Wallet و بات تلگرام'), 'تمام موتورها و صرافی‌ها', 'تمام ۴ موتور هوشمند و DEX'), 'رله اختصاصی', 'اتصال مستقیم وب‌تری')
WHERE description_en LIKE '%Toobit%'
   OR description_en LIKE '%KCEX%'
   OR description_fa LIKE '%Toobit%'
   OR description_fa LIKE '%KCEX%'
   OR features_json LIKE '%Toobit%'
   OR features_json LIKE '%KCEX%';
