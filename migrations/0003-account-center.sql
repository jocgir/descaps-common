-- descaps-common 1.5.0: the shared account page, images per account, peppered passwords. For a database created
-- before it (schema.sql has it for new ones). Run once on Potluck's database, before deploying any app that uses
-- 1.5.0. It only adds: apps still on 1.4.x keep working until they are deployed, and every session stays valid.

-- How a password was hashed: NULL (every existing one) = PBKDF2 of the password itself; 1 = PBKDF2 of its HMAC under
-- a key derived from ACCOUNTS_SECRET (the pepper). Existing hashes keep working and are upgraded at the next sign-in.
ALTER TABLE accounts ADD COLUMN pw_ver INTEGER;
-- The account's default image (account_images.id).
ALTER TABLE accounts ADD COLUMN image_id TEXT;

CREATE TABLE IF NOT EXISTS account_images (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  data TEXT NOT NULL,
  created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS account_images_account ON account_images(account_id);

CREATE TABLE IF NOT EXISTS account_app_images (
  account_id TEXT NOT NULL,
  app TEXT NOT NULL,
  image_id TEXT NOT NULL,
  PRIMARY KEY (account_id, app)
);
