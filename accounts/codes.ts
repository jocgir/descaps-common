// Emailed 6-digit codes (sign in or sign up, confirm an address, reset a password) and the limits that protect the
// mail quota and the codes themselves. A code is never stored in clear: only an HMAC under the apps' shared secret.
import { refuse } from '../groups/utils.ts';
import type { MessageKey } from '../groups/messages.ts';
import { hmac, sameText, sixDigits } from './crypto.ts';
import type { AccountsConfig } from './config.ts';

/** What a code is for. A 'reset' code only lets its holder choose a new password; it never signs them in. */
export type CodePurpose = 'signin' | 'add' | 'reset';
export const CODE_MINUTES = 10;
/** Wrong answers allowed for one code. */
export const CODE_TRIES = 5;
/** Sending limits: per address and per IP address per hour, and per day for the descaps-wide Resend key (Resend's
 *  free tier is 100). The counters are Potluck's (`ip:` and `day:app`), so its group mails count too. */
export const LIMITS = { gapMs: 30000, perEmailHour: 6, perIpHour: 15, perDay: 90 };
const HOUR = 3600000;

/** A fixed-window counter in the throttle table: counts one more, or refuses past the limit. One statement, so that
 *  requests sent at the same time cannot all read the same count and go past it. */
export async function throttle(db: D1Database, key: string, limit: number, windowMs: number, refusal: MessageKey): Promise<void> {
  const t = Date.now();
  const r = await db
    .prepare(
      `INSERT INTO throttle (key,n,start) VALUES (?1,1,?2)
       ON CONFLICT(key) DO UPDATE SET n=CASE WHEN throttle.start>?3 THEN throttle.n+1 ELSE 1 END,
         start=CASE WHEN throttle.start>?3 THEN throttle.start ELSE excluded.start END
       WHERE throttle.start<=?3 OR throttle.n<?4`,
    )
    .bind(key, t, t - windowMs, limit)
    .run();
  if (!r.meta.changes) refuse(429, refusal);
}
/** Takes back one count of a throttle: what was counted beforehand turned out not to count. */
export const uncount = (db: D1Database, key: string): D1PreparedStatement =>
  db.prepare('UPDATE throttle SET n=n-1 WHERE key=? AND n>0').bind(key);
/** Refuses when a counter is already at its limit, without counting (e.g. before checking a password). */
export async function underLimit(db: D1Database, key: string, limit: number, windowMs: number, refusal: MessageKey): Promise<void> {
  const row = await db.prepare('SELECT n, start FROM throttle WHERE key=?').bind(key).first<{ n: number; start: number }>();
  if (row && row.start > Date.now() - windowMs && row.n >= limit) refuse(429, refusal);
}

const codeHash = (cfg: AccountsConfig, purpose: CodePurpose, email: string, code: string): Promise<string> =>
  hmac(cfg.secret, `${purpose}:${email}:${code}`);

/**
 * A new code for an address (the previous one of the same purpose no longer works), within the limits: 30 seconds
 * between two, 6 an hour per address and 15 per IP address. Returns the code for the app to email it.
 */
export async function issueCode(
  cfg: AccountsConfig,
  o: { email: string; purpose: CodePurpose; ip: string | null; accountId?: string | null },
): Promise<string> {
  const { db } = cfg,
    t = Date.now();
  const prev = await db
    .prepare('SELECT last_sent FROM account_codes WHERE email=? AND purpose=?')
    .bind(o.email, o.purpose)
    .first<{ last_sent: number }>();
  if (prev && prev.last_sent > t - LIMITS.gapMs) refuse(429, 'account.codeJustSent');
  await throttle(db, 'code:' + o.email, LIMITS.perEmailHour, HOUR, 'account.tooManyCodes');
  await throttle(db, 'ip:' + (o.ip || 'local'), LIMITS.perIpHour, HOUR, 'account.tooManyCodesDevice');
  const code = sixDigits();
  await db
    .prepare(
      `INSERT INTO account_codes (email,purpose,hash,account_id,expires,tries,last_sent) VALUES (?,?,?,?,?,0,?)
     ON CONFLICT(email,purpose) DO UPDATE SET hash=excluded.hash, account_id=excluded.account_id, expires=excluded.expires, tries=0, last_sent=excluded.last_sent`,
    )
    .bind(o.email, o.purpose, await codeHash(cfg, o.purpose, o.email, code), o.accountId ?? null, t + CODE_MINUTES * 60000, t)
    .run();
  return code;
}

/**
 * Checks a code: 5 tries at most, then it no longer works; the right one is used up. Returns the account it was issued
 * for. The try is counted before the code is compared, in one statement: of many requests sent at the same time, only
 * 5 get an answer. The right code, sent twice at once, works once.
 */
export async function checkCode(
  cfg: AccountsConfig,
  o: { email: string; purpose: CodePurpose; code: unknown },
): Promise<{ accountId: string | null }> {
  const { db } = cfg,
    t = Date.now();
  const row = await db
    .prepare(
      'UPDATE account_codes SET tries=tries+1 WHERE email=? AND purpose=? AND expires>=? AND tries<? RETURNING hash, account_id, tries',
    )
    .bind(o.email, o.purpose, t, CODE_TRIES)
    .first<{ hash: string; account_id: string | null; tries: number }>();
  if (!row) {
    const live = await db
      .prepare('SELECT 1 FROM account_codes WHERE email=? AND purpose=? AND expires>=?')
      .bind(o.email, o.purpose, t)
      .first();
    return live ? refuse(429, 'account.tooManyTries') : refuse(400, 'account.codeExpired');
  }
  const code = String(o.code ?? '').replace(/\D/g, '');
  if (!sameText(await codeHash(cfg, o.purpose, o.email, code), row.hash))
    refuse(400, row.tries >= CODE_TRIES ? 'account.wrongCodeLast' : 'account.wrongCode');
  const used = await db
    .prepare('DELETE FROM account_codes WHERE email=? AND purpose=? AND hash=?')
    .bind(o.email, o.purpose, row.hash)
    .run();
  if (!used.meta.changes) refuse(400, 'account.codeExpired');
  return { accountId: row.account_id };
}
/** The addresses an account is confirming (a code sent, not yet entered nor expired). */
export async function pendingEmails(db: D1Database, accountId: string): Promise<string[]> {
  return (
    await db
      .prepare("SELECT email FROM account_codes WHERE purpose='add' AND account_id=? AND expires>? ORDER BY email")
      .bind(accountId, Date.now())
      .all<{ email: string }>()
  ).results.map(r => r.email);
}
