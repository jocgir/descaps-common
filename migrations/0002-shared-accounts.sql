-- descaps-common 1.3.0: open, shared accounts. For a database created before it (schema.sql has it for new ones).
-- Run once on Potluck's database, before deploying any app that uses 1.3.0. It only adds: the apps still running
-- 1.2.0 keep working until they are deployed, and every account and session stays valid.

-- Passwords (PBKDF2, per-account salt and iteration count). NULL = the account signs in by emailed code, as before.
ALTER TABLE accounts ADD COLUMN pw_hash TEXT;
ALTER TABLE accounts ADD COLUMN pw_salt TEXT;
ALTER TABLE accounts ADD COLUMN pw_iter INTEGER;

CREATE TABLE IF NOT EXISTS account_emails (
  email TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  confirmed TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS account_emails_account ON account_emails(account_id);
-- Every existing account's address was confirmed by a login code: it counts as confirmed.
INSERT OR IGNORE INTO account_emails (email, account_id, confirmed)
  SELECT lower(email), id, created FROM accounts WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS account_codes (
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  hash TEXT NOT NULL,
  account_id TEXT,
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  last_sent INTEGER NOT NULL,
  PRIMARY KEY (email, purpose)
);
CREATE INDEX IF NOT EXISTS account_codes_account ON account_codes(account_id);

CREATE TABLE IF NOT EXISTS descaps_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated TEXT NOT NULL
);
