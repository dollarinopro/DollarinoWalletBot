-- D1 Read/Write Performance Optimization Indexes (reduces Full Table Scans on background ticks)
CREATE INDEX IF NOT EXISTS idx_copy_positions_status_wallet ON copy_positions(status, wallet_address);
CREATE INDEX IF NOT EXISTS idx_copy_rules_status_wallet ON copy_rules(status, wallet_address);
CREATE INDEX IF NOT EXISTS idx_bot_events_wallet_created ON bot_events(wallet_address, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_sessions_kill_switch ON wallet_sessions(kill_switch_engaged, wallet_address);
