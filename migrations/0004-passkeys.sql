-- descaps-common 2.11.0: signing in with a passkey. For a database created before it (schema.sql has it for new ones).
-- Run once on Potluck's database, before deploying any app that uses 2.11.0. It only adds: apps still on an older
-- version keep working until they are deployed, and every account, password and session stays valid.

-- When the account was offered a passkey after a sign-in by code (once, in any app); NULL = never.
ALTER TABLE accounts ADD COLUMN passkey_asked TEXT;

CREATE TABLE IF NOT EXISTS account_passkeys (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,
  created TEXT NOT NULL,
  used TEXT
);
CREATE INDEX IF NOT EXISTS account_passkeys_account ON account_passkeys(account_id);

CREATE TABLE IF NOT EXISTS passkey_challenges (
  hash TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  account_id TEXT,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS passkey_challenges_expires ON passkey_challenges(expires);
