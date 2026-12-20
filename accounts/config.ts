// What the account code needs from an app: the shared database and the secret every app of descaps.ca holds.
import { refuse } from '../groups/utils.ts';

/**
 * db: the shared database (Potluck's: `DB` in Potluck, `PL` in Pigeon and Popote).
 * secret: ACCOUNTS_SECRET, the same in every app. It decrypts the descaps-wide Resend key kept in the database and
 * keys the codes' hashes (a code sent by one app can be entered in another). Never change it: the stored mail key
 * would have to be saved again, and codes waiting would stop working.
 * dev: a local run (DEV=1): without a mail key, emails are only logged and the app may show the code.
 */
export interface AccountsConfig { db: D1Database; secret: string; dev: boolean }

export function accountsConfig(db: D1Database | undefined, secret: string | undefined, dev = false): AccountsConfig {
  if (!db || !secret) return refuse(500, 'account.notConfigured');
  return { db, secret, dev };
}
