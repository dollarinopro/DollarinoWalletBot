-- Dollarino Isolated Sub-Vault Columns on wallet_sessions (0005)
-- Fixes missing D1 columns (`copy_vault_balance_usd`, `radar_vault_balance_usd`, `compound_vault_balance_usd`)
-- so CopyVault, Radar/Perp DEX, and 70/20/10 Compound Vault transfers & settlements work atomically in D1.

ALTER TABLE wallet_sessions ADD COLUMN copy_vault_balance_usd REAL DEFAULT NULL;
ALTER TABLE wallet_sessions ADD COLUMN radar_vault_balance_usd REAL DEFAULT NULL;
ALTER TABLE wallet_sessions ADD COLUMN compound_vault_balance_usd REAL DEFAULT NULL;

UPDATE wallet_sessions
SET copy_vault_balance_usd = ROUND(vault_balance_usd * 0.50, 2),
    radar_vault_balance_usd = ROUND(vault_balance_usd * 0.25, 2),
    compound_vault_balance_usd = ROUND(vault_balance_usd - ROUND(vault_balance_usd * 0.50, 2) - ROUND(vault_balance_usd * 0.25, 2), 2)
WHERE copy_vault_balance_usd IS NULL;
