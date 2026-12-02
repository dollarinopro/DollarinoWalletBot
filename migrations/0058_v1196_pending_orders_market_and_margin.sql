-- Migration 0058: Persist market_type, margin_pct, and margin_mode on pending LIMIT orders
ALTER TABLE pending_orders ADD COLUMN market_type TEXT NOT NULL DEFAULT 'FUTURES';
ALTER TABLE pending_orders ADD COLUMN margin_pct REAL;
ALTER TABLE pending_orders ADD COLUMN margin_mode TEXT NOT NULL DEFAULT 'ISOLATED';
