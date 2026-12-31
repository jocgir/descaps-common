// A person's date of birth, on their account (accounts.birth_date): optional, asked once for every app, and private. An app
// may work something out from it for the person signed in (« since I was 8 »), and for nobody else: sessionBirthDate() goes
// by the session, never by an account's id, so there is no way to ask for somebody else's. Never log it.
import { refuse } from '../groups/utils.ts';
import type { SessionAccount } from './session.ts';

/** The oldest date accepted. */
export const BIRTH_DATE_MIN = '1900-01-01';

/** The latest day it is anywhere on earth (UTC+14): a date the person's own calendar has reached is never « future ». */
const lastToday = (): string => new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10);

/** A date of birth as it is kept: a calendar day, YYYY-MM-DD, never a moment, so no time zone moves it. Refuses any other. */
export function cleanBirthDate(raw: unknown): string {
  const d = typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '';
  const at = Date.parse(`${d}T00:00:00Z`);
  // 30 February is read as 1 March by some engines: the day must come back as it was given.
  if (!d || Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== d || d < BIRTH_DATE_MIN)
    return refuse(400, 'account.birthDateInvalid');
  if (d > lastToday()) return refuse(400, 'account.birthDateFuture');
  return d;
}

/** Keeps a date of birth on the account; null erases it. */
export async function setBirthDate(db: D1Database, accountId: string, raw: unknown): Promise<void> {
  const date = raw === null ? null : cleanBirthDate(raw);
  await db.prepare('UPDATE accounts SET birth_date=? WHERE id=?').bind(date, accountId).run();
}

/** Runs a read of the date; undefined on a database that does not have its column yet (migration 0005). */
async function read(stmt: D1PreparedStatement): Promise<string | null | undefined> {
  try {
    return (await stmt.first<{ birth_date: string | null }>())?.birth_date ?? null;
  } catch (e) {
    if (/no such column/i.test((e as Error).message)) return undefined;
    throw e;
  }
}

/** For « My account » only (not exported from the package: apps use sessionBirthDate). undefined: no column yet. */
export const ownBirthDate = (db: D1Database, accountId: string): Promise<string | null | undefined> =>
  read(db.prepare('SELECT birth_date FROM accounts WHERE id=?').bind(accountId));

/**
 * The date of birth of the person signed in, YYYY-MM-DD, or null (none given, nobody signed in, or a database without the
 * column yet). `account` is what sessionAccount() returned for this request: the date is found by its session, which must
 * still be open. Answer it, or what is worked out from it, to that person only; for others, each app decides what it shows,
 * never the date itself.
 */
export async function sessionBirthDate(db: D1Database, account: Pick<SessionAccount, 'hash'> | null | undefined): Promise<string | null> {
  if (!account?.hash) return null;
  const stmt = db.prepare('SELECT a.birth_date FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.hash=?').bind(account.hash);
  return (await read(stmt)) ?? null;
}
