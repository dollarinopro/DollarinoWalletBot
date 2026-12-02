-- V11.9.5: Live-Mode Real Account Verification Gate, Email OTP, Password Reset & Anti-Sybil Free-Trade Protection
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN email_verified_at TEXT;
ALTER TABLE users ADD COLUMN email_verification_code_hash TEXT;
ALTER TABLE users ADD COLUMN email_verification_expires_at TEXT;
ALTER TABLE users ADD COLUMN email_verification_sent_at TEXT;
ALTER TABLE users ADD COLUMN email_verification_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN password_reset_code_hash TEXT;
ALTER TABLE users ADD COLUMN password_reset_expires_at TEXT;
ALTER TABLE users ADD COLUMN password_reset_attempts INTEGER NOT NULL DEFAULT 0;

-- Auto-mark Google OAuth accounts and existing privileged admins/owners as email-verified
UPDATE users
SET email_verified = 1,
    email_verified_at = COALESCE(email_verified_at, created_at)
WHERE google_sub IS NOT NULL
   OR auth_provider = 'google'
   OR role IN ('owner', 'admin');

-- Default verification gate & email delivery configuration
INSERT OR IGNORE INTO system_settings (key, value) VALUES ('require_live_account_verification', 'true');
INSERT OR IGNORE INTO system_settings (key, value) VALUES ('email_provider', 'none');
INSERT OR IGNORE INTO system_settings (key, value) VALUES ('email_from_address', 'Dollarino <noreply@dollarino.app>');
