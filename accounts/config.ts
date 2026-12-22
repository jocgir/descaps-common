// What the account code needs from an app: the shared database and the secret every app of descaps.ca holds.
import { refuse } from '../groups/utils.ts';

/**
 * db: the shared database (Potluck's: `DB` in Potluck, `PL` in Pigeon and Popote).
 * secret: ACCOUNTS_SECRET, the same in every app. It decrypts the descaps-wide Resend key kept in the database and
 * keys the codes' hashes (a code sent by one app can be entered in another). Never change it: the stored mail key
 * would have to be saved again, and codes waiting would stop working.
 * It also derives the passwords' pepper: changing it would make every peppered password fail (they would have to be
 * reset).
 * dev: a local run (DEV=1): without a mail key, emails are only logged and the app may show the code.
 * fetch: how the breached-password check reaches its service (the global fetch; a stand-in in tests).
 * breachCheck: false skips that check (an app's offline tests); true by default. Never false in production.
 */
export interface AccountsConfig {
  db: D1Database;
  secret: string;
  dev: boolean;
  fetch?: typeof fetch;
  breachCheck?: boolean;
}

export function accountsConfig(
  db: D1Database | undefined,
  secret: string | undefined,
  dev = false,
  o: { fetch?: typeof fetch; breachCheck?: boolean } = {},
): AccountsConfig {
  if (!db || !secret) return refuse(500, 'account.notConfigured');
  return { db, secret, dev, ...(o.fetch ? { fetch: o.fetch } : {}), ...(o.breachCheck === false ? { breachCheck: false } : {}) };
}
