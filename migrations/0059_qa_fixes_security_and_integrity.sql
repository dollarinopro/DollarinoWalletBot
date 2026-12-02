-- Migration 0059: QA Phase-1 Security & Integrity Hardening
-- Resolves D01 (secure owner bootstrap without public default credentials),
-- D02 (DB-level guard invariants on pending_orders), and D11 (server-side JWT revocation & token_version).

-- 1. Server-side JWT revocation & global token version tracking (D11)
ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens(expires_at);
CREATE INDEX IF NOT EXISTS idx_revoked_tokens_user ON revoked_tokens(user_id);

-- 2. One-time cryptographic Owner bootstrap tokens (D01)
CREATE TABLE IF NOT EXISTS owner_bootstrap_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  used_by_user_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_owner_bootstrap_tokens_hash ON owner_bootstrap_tokens(token_hash);

-- 3. Remove ONLY unconfigured default seed account ('usr_admin_bootstrap' still holding default username 'admin' and must_change_credentials = 1)
--    Fresh installs end with zero hardcoded public admin credentials; existing configured owners remain untouched.
DELETE FROM exchange_connections
WHERE user_id = 'usr_admin_bootstrap'
  AND EXISTS (
    SELECT 1 FROM users
    WHERE id = 'usr_admin_bootstrap'
      AND LOWER(username) = 'admin'
      AND COALESCE(must_change_credentials, 0) = 1
  );

DELETE FROM bot_configs
WHERE user_id = 'usr_admin_bootstrap'
  AND EXISTS (
    SELECT 1 FROM users
    WHERE id = 'usr_admin_bootstrap'
      AND LOWER(username) = 'admin'
      AND COALESCE(must_change_credentials, 0) = 1
  );

DELETE FROM users
WHERE id = 'usr_admin_bootstrap'
  AND LOWER(username) = 'admin'
  AND COALESCE(must_change_credentials, 0) = 1;

-- Ensure any already-configured existing owner sets bootstrap_locked = '1' cleanly on upgrade
INSERT INTO system_settings (key, value, updated_at)
SELECT 'bootstrap_locked', '1', datetime('now')
WHERE EXISTS (SELECT 1 FROM users WHERE role = 'owner')
ON CONFLICT(key) DO UPDATE SET
  value = '1',
  updated_at = datetime('now');

-- 4. Database-level CHECK guard triggers for pending_orders (D02)
DROP TRIGGER IF EXISTS trg_pending_orders_guard_ins;
CREATE TRIGGER trg_pending_orders_guard_ins
BEFORE INSERT ON pending_orders
FOR EACH ROW
WHEN (
  NEW.direction NOT IN ('LONG', 'SHORT')
  OR CAST(NEW.price AS REAL) <= 0
  OR CAST(NEW.quantity AS REAL) <= 0
  OR NEW.leverage < 1
  OR NEW.leverage > 150
  OR (NEW.margin_pct IS NOT NULL AND (NEW.margin_pct <= 0 OR NEW.margin_pct > 100))
  OR CAST(NEW.stop_loss AS REAL) <= 0
  OR CAST(NEW.tp1 AS REAL) <= 0
  OR (NEW.direction = 'LONG' AND (CAST(NEW.stop_loss AS REAL) >= CAST(NEW.price AS REAL) OR CAST(NEW.tp1 AS REAL) <= CAST(NEW.price AS REAL)))
  OR (NEW.direction = 'SHORT' AND (CAST(NEW.stop_loss AS REAL) <= CAST(NEW.price AS REAL) OR CAST(NEW.tp1 AS REAL) >= CAST(NEW.price AS REAL)))
)
BEGIN
  SELECT RAISE(ABORT, 'INVALID_PENDING_ORDER_INVARIANT');
END;

DROP TRIGGER IF EXISTS trg_pending_orders_guard_upd;
CREATE TRIGGER trg_pending_orders_guard_upd
BEFORE UPDATE OF direction, price, quantity, leverage, margin_pct, stop_loss, tp1 ON pending_orders
FOR EACH ROW
WHEN (
  NEW.direction NOT IN ('LONG', 'SHORT')
  OR CAST(NEW.price AS REAL) <= 0
  OR CAST(NEW.quantity AS REAL) <= 0
  OR NEW.leverage < 1
  OR NEW.leverage > 150
  OR (NEW.margin_pct IS NOT NULL AND (NEW.margin_pct <= 0 OR NEW.margin_pct > 100))
  OR CAST(NEW.stop_loss AS REAL) <= 0
  OR CAST(NEW.tp1 AS REAL) <= 0
  OR (NEW.direction = 'LONG' AND (CAST(NEW.stop_loss AS REAL) >= CAST(NEW.price AS REAL) OR CAST(NEW.tp1 AS REAL) <= CAST(NEW.price AS REAL)))
  OR (NEW.direction = 'SHORT' AND (CAST(NEW.stop_loss AS REAL) <= CAST(NEW.price AS REAL) OR CAST(NEW.tp1 AS REAL) >= CAST(NEW.price AS REAL)))
)
BEGIN
  SELECT RAISE(ABORT, 'INVALID_PENDING_ORDER_INVARIANT');
END;
