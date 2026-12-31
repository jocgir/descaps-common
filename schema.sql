-- The group database: the one schema of Potluck's database, shared with Pigeon. Potluck creates its database from it; the tests of this package and of both apps use it.

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created TEXT NOT NULL,
  created_by TEXT,                     -- the creator's account
  mail_key TEXT,                       -- the group's Resend key, encrypted (AES-GCM with CONFIG_KEY)
  mail_from TEXT,                      -- sender address, e.g. "Tremblay Family <meals@tremblay.test>"
  platform_mail INTEGER NOT NULL DEFAULT 0  -- 1 = may use the app's Resend key (our own groups only)
);

-- A group creation waiting for its creator to confirm their email.
CREATE TABLE IF NOT EXISTS pending_groups (
  email TEXT PRIMARY KEY,
  payload TEXT NOT NULL,               -- JSON; the Resend key in it is encrypted
  hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  last_sent INTEGER NOT NULL
);

-- ===== Identity: accounts, their addresses, sessions and codes. =====
-- These tables are descaps-common's (accounts/): only its migrations/ change them, and only Potluck applies those
-- (the database is Potluck's). The apps never change their schema on their own.

-- An account = a person who signs in, in any app of descaps.ca. Created by signing up with an address (confirmed by a
-- code); older accounts made by a member's personal link have no address.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,                   -- the primary address, one of account_emails; NULL for an old link-only account
  created TEXT NOT NULL,
  lang TEXT,                           -- the language the person chose (fr, en…), shared by every app; NULL = the browser's
  pw_hash TEXT,                        -- PBKDF2-SHA256 of the password (hex); NULL = signs in by emailed code
  pw_salt TEXT,                        -- its salt, 16 random bytes (hex), one per account
  pw_iter INTEGER,                     -- its iteration count
  pw_ver INTEGER,                      -- how it was hashed: NULL/0 = the password itself, 1 = peppered (HMAC first)
  image_id TEXT,                       -- the default image (account_images.id), NULL = none
  passkey_asked TEXT,                  -- when a passkey was offered after a sign-in by code (once); NULL = never
  birth_date TEXT                      -- the person's date of birth, YYYY-MM-DD, optional; private: only ever read for the person signed in
);

-- An account's confirmed addresses (only confirmed ones: an address waiting for its code is an account_codes row).
-- An address belongs to one account. Group membership goes by these addresses (members.email).
CREATE TABLE IF NOT EXISTS account_emails (
  email TEXT PRIMARY KEY,              -- lowercase
  account_id TEXT NOT NULL,
  confirmed TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS account_emails_account ON account_emails(account_id);

-- Emailed codes, one per address and purpose, never stored in clear (HMAC under ACCOUNTS_SECRET).
-- purpose: signin (sign in or sign up), add (confirm an added address), reset (choose a new password; never signs in).
CREATE TABLE IF NOT EXISTS account_codes (
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  hash TEXT NOT NULL,
  account_id TEXT,                     -- the account adding this address, or resetting its password
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  last_sent INTEGER NOT NULL,
  PRIMARY KEY (email, purpose)
);
CREATE INDEX IF NOT EXISTS account_codes_account ON account_codes(account_id);

-- An account's passkeys (10 at most): what a device or a password manager signs in with. Only the public key is here.
-- They are the account's, so they go with it. Every app of descaps.ca accepts them (rp.id descaps.ca).
CREATE TABLE IF NOT EXISTS account_passkeys (
  id TEXT PRIMARY KEY,                 -- the credential's id (base64url)
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,                  -- what the person calls it
  public_key TEXT NOT NULL,            -- COSE key (base64url)
  counter INTEGER NOT NULL DEFAULT 0,  -- the last signature counter; a synced passkey always says 0
  transports TEXT,                     -- how the browser reaches it, comma-separated (internal, hybrid, usb…)
  created TEXT NOT NULL,
  used TEXT                            -- the last sign-in with it; NULL = none yet
);
CREATE INDEX IF NOT EXISTS account_passkeys_account ON account_passkeys(account_id);
-- The challenges of passkeys being added or used: random, for one purpose (signin, add), used up by the first answer.
CREATE TABLE IF NOT EXISTS passkey_challenges (
  hash TEXT PRIMARY KEY,               -- SHA-256 of the challenge
  purpose TEXT NOT NULL,
  account_id TEXT,                     -- the account adding a passkey; NULL to sign in
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS passkey_challenges_expires ON passkey_challenges(expires);

-- An account's images (6 at most): a square picture of the person, 256 px, WebP (JPEG where the browser cannot
-- encode WebP), as a data: URL. The id is random and never reused, so it is also the image's cache version.
CREATE TABLE IF NOT EXISTS account_images (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  data TEXT NOT NULL,                  -- data:image/webp;base64,…
  created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS account_images_account ON account_images(account_id);
-- The image an app shows for an account ("the image used here"); without a row, the account's default image.
CREATE TABLE IF NOT EXISTS account_app_images (
  account_id TEXT NOT NULL,
  app TEXT NOT NULL,                   -- an app id: potluck, pigeon, popote, panier, pep, ensemble, popcorn, pissenlit, pochette, patente
  image_id TEXT NOT NULL,
  PRIMARY KEY (account_id, app)
);

-- Settings shared by every app, e.g. the descaps-wide Resend key for account emails (accounts.mail), encrypted.
CREATE TABLE IF NOT EXISTS descaps_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated TEXT NOT NULL
);

-- Members of a group. The same person can be a member of several groups.
-- One enters a group by email (if the group sends emails) or by a personal link,
-- which the organizer passes on however they like (text message, Messenger…).
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT,                          -- lowercase; used to log in by email
  account_id TEXT,                     -- the account linked by a personal link or by email
  link_hash TEXT,                      -- SHA-256 of the personal link not used yet
  link_created TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  in_memory INTEGER NOT NULL DEFAULT 0,
  diet TEXT,                           -- dietary needs (JSON); the group only sees their anonymous summary. in_memory = a deceased person: 🕊️ next to their name, no more invitations
  active INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL,
  invited TEXT,
  last_seen TEXT,
  avatar TEXT,                         -- an emoji, or a small square photo (data:image/jpeg;base64,…)
  avatar_v TEXT                        -- photo version (for the browser cache)
);
CREATE INDEX IF NOT EXISTS members_group ON members(group_id);
CREATE UNIQUE INDEX IF NOT EXISTS members_group_email ON members(group_id, email);
CREATE INDEX IF NOT EXISTS members_email ON members(email);

-- Responsible parents of a member who does not log in (a child): they manage the child's dishes and needs.
CREATE TABLE IF NOT EXISTS guardians (
  child_id TEXT NOT NULL,
  parent_id TEXT NOT NULL,
  PRIMARY KEY (child_id, parent_id)
);
CREATE INDEX IF NOT EXISTS guardians_parent ON guardians(parent_id);

-- Partners: each can manage the other's attendance, dishes and dietary needs.
-- One row each way; at most one partner per member. Only organizers declare them.
CREATE TABLE IF NOT EXISTS partners (
  member_id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS partners_partner ON partners(partner_id);

-- Families inside a group (e.g. a blended family): used to choose a meal's guests.
CREATE TABLE IF NOT EXISTS families (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  pos INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS families_group ON families(group_id);
CREATE TABLE IF NOT EXISTS member_families (
  member_id TEXT NOT NULL,
  family_id TEXT NOT NULL,
  PRIMARY KEY (member_id, family_id)
);
CREATE INDEX IF NOT EXISTS member_families_family ON member_families(family_id);

-- Organizers of a meal (its creator and co-organizers), in addition to the group's organizers.
CREATE TABLE IF NOT EXISTS event_owners (
  event_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  PRIMARY KEY (event_id, member_id)
);
CREATE INDEX IF NOT EXISTS event_owners_member ON event_owners(member_id);

-- Each guest's attendance at a meal: yes, no or maybe.
CREATE TABLE IF NOT EXISTS attendance (
  event_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  status TEXT NOT NULL,
  updated TEXT NOT NULL,
  PRIMARY KEY (event_id, member_id)
);
CREATE INDEX IF NOT EXISTS attendance_member ON attendance(member_id);
CREATE INDEX IF NOT EXISTS members_account ON members(account_id);
CREATE UNIQUE INDEX IF NOT EXISTS members_link ON members(link_hash);

-- Potluck's login codes before shared accounts (account_codes replaces them). Unused since descaps-common 1.3.0;
-- kept while an older Potluck may still be running, to drop in a later migration.
CREATE TABLE IF NOT EXISTS login_codes (
  email TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  last_sent INTEGER NOT NULL
);

-- Email sending limits (per IP address, per day) to protect the quota.
CREATE TABLE IF NOT EXISTS throttle (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  start INTEGER NOT NULL
);

-- Logged-in devices: the token is in an HttpOnly cookie, only its SHA-256 is kept here.
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created TEXT NOT NULL,
  seen TEXT NOT NULL,
  agent TEXT
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);

-- "Connect another device": a single-use link, valid 15 minutes.
CREATE TABLE IF NOT EXISTS device_links (
  hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires INTEGER NOT NULL
);

-- A meal: a holiday dinner, a sugar shack, a team lunch…
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  title TEXT NOT NULL,
  theme TEXT NOT NULL DEFAULT 'neutre',
  date TEXT,                           -- YYYY-MM-DD
  place TEXT,
  note TEXT,
  locked INTEGER NOT NULL DEFAULT 0,
  audience TEXT,                       -- guests (JSON); NULL = the whole group
  confidential INTEGER NOT NULL DEFAULT 0, -- 1 = only guests (and their parents) see this meal
  created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_group ON events(group_id);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  emoji TEXT,
  pos INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS categories_group ON categories(group_id);

CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  category_id TEXT,
  real_name TEXT,                      -- what it really is
  fancy TEXT,                          -- the fancy name
  note TEXT,
  tags TEXT,                           -- comma-separated list
  url TEXT,                            -- link to the original recipe (http/https)
  created TEXT NOT NULL,
  updated TEXT,
  created_by TEXT,                     -- member who added it (may be an organizer or a parent)
  updated_by TEXT                      -- member who last changed it
);
CREATE INDEX IF NOT EXISTS dishes_event ON dishes(event_id);
CREATE INDEX IF NOT EXISTS dishes_group ON dishes(group_id);
CREATE INDEX IF NOT EXISTS dishes_member ON dishes(member_id);

CREATE TABLE IF NOT EXISTS reactions (
  dish_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (dish_id, member_id, emoji)
);
