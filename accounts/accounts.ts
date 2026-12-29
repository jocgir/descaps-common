// Accounts, the same in every app of descaps.ca: anyone signs up with an email address, and chooses a password or
// sign-in by emailed code. An account may have several addresses; each counts only once confirmed by a code.
//
// - An address is confirmed when its code is entered: sign-up and sign-in by code confirm it, adding an address too.
//   account_emails only holds confirmed addresses; one waiting for its code is only an account_codes row.
// - Once an account has a password, it signs in with it on every device, and no sign-in code is sent to it any more.
//   A forgotten password is replaced with a 'reset' code, which never signs anyone in.
// - Signing in never makes anyone a member of a group: see membership.ts.
// Each function throws a Refusal (status, message key) that the app returns in the person's language.
import { refuse, now, normEmail, validEmail } from '../groups/utils.ts';
import { hashPassword, checkPassword, needsRehash, randomToken as newToken, type PasswordHash } from './crypto.ts';
import { PASSWORD_MIN, PASSWORD_MAX, obviousPassword } from './passwordRules.ts';
import { pwnedCount } from './pwned.ts';
import { issueCode, checkCode, pendingEmails, throttle, uncount, underLimit } from './codes.ts';
import { addressLimit, canBeTold, noticeAudience } from './notices.ts';
import { endSessions } from './session.ts';
import type { AccountsConfig } from './config.ts';

export { PASSWORD_MIN, PASSWORD_MAX } from './passwordRules.ts';
/** Wrong passwords allowed in 15 minutes: per address, then per IP address, to sign in; per account, to change it. */
const PW_LIMITS = { perEmail: 10, perIp: 30, perAccount: 10, windowMs: 15 * 60000 };
/** The counter of wrong current passwords: apart from signing in, so that a stolen session cannot lock its owner out. */
const changeKey = (accountId: string): string => 'pwset:' + accountId;

interface AccountRow {
  id: string;
  email: string | null;
  pw_hash: string | null;
  pw_salt: string | null;
  pw_iter: number | null;
  pw_ver: number | null;
}
const ROW = 'a.id, a.email, a.pw_hash, a.pw_salt, a.pw_iter, a.pw_ver';
const storedOf = (a: AccountRow): PasswordHash | null =>
  a.pw_hash ? { hash: a.pw_hash, salt: a.pw_salt!, iter: a.pw_iter!, ver: a.pw_ver ?? 0 } : null;

/** A valid address in lowercase, or a refusal. */
export function cleanEmail(raw: unknown): string {
  const e = normEmail(raw);
  if (!validEmail(e)) refuse(400, 'account.emailInvalid');
  return e;
}
/** A password as typed: its length only (to check one, or before the rules of a new one). */
function typedPassword(raw: unknown): string {
  const p = typeof raw === 'string' ? raw : '';
  if ([...p].length < PASSWORD_MIN) refuse(400, 'account.passwordTooShort', { min: PASSWORD_MIN });
  if (p.length > PASSWORD_MAX) refuse(400, 'account.passwordTooLong', { max: PASSWORD_MAX });
  return p;
}
/**
 * A new password, or a refusal: 12 to 200 characters (any), not built on the person's addresses, an app's name, a
 * common word or a simple run, and not found in known breaches (Have I Been Pwned, k-anonymity; if the service does
 * not answer within 2 seconds, the password is accepted and that is logged).
 */
export async function newPassword(cfg: AccountsConfig, raw: unknown, emails: readonly (string | null)[]): Promise<string> {
  const p = typedPassword(raw);
  if (obviousPassword(p, emails)) refuse(400, 'account.passwordObvious');
  if (cfg.breachCheck !== false && (await pwnedCount(p, cfg.fetch ?? fetch))) refuse(400, 'account.passwordPwned');
  return p;
}
/** The confirmed addresses of an account, for the rules of its new password. */
const emailsOf = async (db: D1Database, accountId: string): Promise<string[]> =>
  (await db.prepare('SELECT email FROM account_emails WHERE account_id=?').bind(accountId).all<{ email: string }>()).results.map(
    r => r.email,
  );

/** The account a confirmed address belongs to, or null. */
export async function accountOfEmail(db: D1Database, email: string): Promise<AccountRow | null> {
  return db
    .prepare(`SELECT ${ROW} FROM account_emails e JOIN accounts a ON a.id=e.account_id WHERE e.email=?`)
    .bind(email)
    .first<AccountRow>();
}
/** Saves a password, peppered with the apps' secret (the current PASSWORD_VERSION). */
const passwordStmt = async (cfg: AccountsConfig, accountId: string, password: string): Promise<D1PreparedStatement> => {
  const h = await hashPassword(password, undefined, undefined, cfg.secret);
  return cfg.db
    .prepare('UPDATE accounts SET pw_hash=?, pw_salt=?, pw_iter=?, pw_ver=? WHERE id=?')
    .bind(h.hash, h.salt, h.iter, h.ver, accountId);
};
/** Members tied to this account by an old personal link, with no address yet, get the account's newly confirmed one
 *  (unless another member of their group already has it): from then on they belong to their group by email. */
const claimStmt = (db: D1Database, accountId: string, email: string): D1PreparedStatement =>
  db
    .prepare(`UPDATE members SET email=?1 WHERE account_id=?2 AND email IS NULL AND active=1
    AND EXISTS (SELECT 1 FROM account_emails WHERE email=?1 AND account_id=?2)
    AND NOT EXISTS (SELECT 1 FROM members o WHERE o.group_id=members.group_id AND o.email=?1)`)
    .bind(email, accountId);

// ---------- signing in, signing up ----------

/**
 * First step, an address entered: an account with a password signs in with it ({ method: 'password' }, nothing sent);
 * any other address, known or new, gets a code to email ({ method: 'code', code, created: false when it is new }).
 */
export async function startSignIn(
  cfg: AccountsConfig,
  o: { email: unknown; ip: string | null },
): Promise<{ method: 'password' } | { method: 'code'; email: string; code: string; known: boolean }> {
  const email = cleanEmail(o.email);
  const a = await accountOfEmail(cfg.db, email);
  if (a?.pw_hash) return { method: 'password' };
  return { method: 'code', email, code: await issueCode(cfg, { email, purpose: 'signin', ip: o.ip }), known: !!a };
}

/**
 * The code entered: signs in to the address's account, or creates it (the address is then its first, confirmed).
 * A new account may choose a password at once; without one it keeps signing in by code. Returns the account to open a
 * session for.
 */
export async function finishSignIn(
  cfg: AccountsConfig,
  o: { email: unknown; code: unknown; password?: unknown },
): Promise<{ accountId: string; created: boolean }> {
  const { db } = cfg,
    email = cleanEmail(o.email);
  const known = await accountOfEmail(db, email);
  if (known?.pw_hash) refuse(400, 'account.usePassword'); // a password was set since the code was sent
  // The password is checked before the code is used up, so a refused one can be changed and the code entered again.
  const password = o.password && !known ? await newPassword(cfg, o.password, [email]) : null;
  await checkCode(cfg, { email, purpose: 'signin', code: o.code });
  if (known) return { accountId: known.id, created: false };
  const id = newToken(9),
    t = now();
  // An old account may still hold this address without its account_emails row (none should: the migration copies
  // them); take it rather than fail on accounts.email's uniqueness.
  const old = await db.prepare('SELECT id FROM accounts WHERE email=?').bind(email).first<{ id: string }>();
  const accountId = old?.id ?? id;
  await db.batch([
    ...(old ? [] : [db.prepare('INSERT INTO accounts (id,email,created) VALUES (?,?,?)').bind(id, email, t)]),
    db.prepare('INSERT INTO account_emails (email,account_id,confirmed) VALUES (?,?,?)').bind(email, accountId, t),
    ...(password ? [await passwordStmt(cfg, accountId, password)] : []),
  ]);
  return { accountId, created: !old };
}

/** Sign-in with a password. Wrong passwords are limited per address and per IP address. Each try is counted before the
 *  password is checked, so that many sent at once cannot go past the limit, and taken back when it was not a wrong one. */
export async function passwordSignIn(
  cfg: AccountsConfig,
  o: { email: unknown; password: unknown; ip: string | null },
): Promise<{ accountId: string }> {
  const { db } = cfg,
    email = cleanEmail(o.email),
    pwKey = 'pw:' + email,
    ipKey = 'pwip:' + (o.ip || 'local');
  // An address already at its limit does not use up the tries of the people behind the same IP address.
  await underLimit(db, pwKey, PW_LIMITS.perEmail, PW_LIMITS.windowMs, 'account.tooManyPasswordTries');
  await throttle(db, ipKey, PW_LIMITS.perIp, PW_LIMITS.windowMs, 'account.tooManyPasswordTries');
  await throttle(db, pwKey, PW_LIMITS.perEmail, PW_LIMITS.windowMs, 'account.tooManyPasswordTries');
  const notWrong = (): Promise<unknown> => db.batch([uncount(db, pwKey), uncount(db, ipKey)]);
  const a = await accountOfEmail(db, email);
  if (a && !a.pw_hash) {
    await notWrong();
    refuse(400, 'account.useCode');
  }
  const stored = a ? storedOf(a) : null;
  const pw = typeof o.password === 'string' ? o.password : '';
  if (!stored || !(await checkPassword(pw, stored, cfg.secret))) return refuse(400, 'account.wrongPassword');
  await notWrong();
  // An older hash (fewer iterations, or not peppered) is made again now that the password is known. Only the hash
  // changes: an old password that would not pass today's rules still works.
  if (needsRehash(stored)) await (await passwordStmt(cfg, a!.id, pw)).run();
  return { accountId: a!.id };
}

// ---------- passwords ----------

/** A forgotten password: a code for an account that has one (null otherwise: the app answers the same either way). */
export async function startReset(
  cfg: AccountsConfig,
  o: { email: unknown; ip: string | null },
): Promise<{ email: string; code: string } | null> {
  const email = cleanEmail(o.email);
  const a = await accountOfEmail(cfg.db, email);
  if (!a?.pw_hash) return null;
  return { email, code: await issueCode(cfg, { email, purpose: 'reset', ip: o.ip, accountId: a.id }) };
}
/** The reset code and a new password: the password is replaced and every session of the account ends. Nobody is
 *  signed in: the person then signs in with the new password. */
export async function finishReset(cfg: AccountsConfig, o: { email: unknown; code: unknown; password: unknown }): Promise<void> {
  const { db } = cfg,
    email = cleanEmail(o.email);
  const a = await accountOfEmail(db, email);
  if (!a) return refuse(400, 'account.codeExpired');
  const password = await newPassword(cfg, o.password, await emailsOf(db, a.id));
  await checkCode(cfg, { email, purpose: 'reset', code: o.code });
  await db.batch([
    await passwordStmt(cfg, a.id, password),
    endSessions(db, a.id),
    // Whoever got in may have added one, which would outlive the reset. The owner adds theirs again.
    db.prepare('DELETE FROM account_passkeys WHERE account_id=?').bind(a.id),
    db.prepare('DELETE FROM passkey_challenges WHERE account_id=?').bind(a.id),
    db.prepare("DELETE FROM account_codes WHERE account_id=? AND purpose='add'").bind(a.id),
    db.prepare("DELETE FROM account_codes WHERE email=? AND purpose='signin'").bind(email),
    db.prepare('DELETE FROM throttle WHERE key IN (?,?)').bind('pw:' + email, changeKey(a.id)),
  ]);
}
/**
 * Sets or changes the password of a signed-in account (the current one is required to change it, its tries limited and
 * counted beforehand, as for signing in). The account's other
 * sessions end; the one asking stays. From then on, it signs in with its password only.
 */
export async function setPassword(
  cfg: AccountsConfig,
  accountId: string,
  o: { current?: unknown; password: unknown },
  keepSession: string | null,
): Promise<void> {
  const { db } = cfg;
  const a = await db.prepare(`SELECT ${ROW} FROM accounts a WHERE a.id=?`).bind(accountId).first<AccountRow>();
  if (!a) return refuse(404, 'account.notFound');
  const stored = storedOf(a);
  if (stored) {
    const key = changeKey(accountId);
    await throttle(db, key, PW_LIMITS.perAccount, PW_LIMITS.windowMs, 'account.tooManyPasswordTries');
    if (!(await checkPassword(typeof o.current === 'string' ? o.current : '', stored, cfg.secret))) refuse(400, 'account.wrongPassword');
    await uncount(db, key).run();
  }
  const emails = await emailsOf(db, accountId);
  if (!emails.length) refuse(400, 'account.confirmedEmailRequired');
  const password = await newPassword(cfg, o.password, emails);
  await db.batch([await passwordStmt(cfg, accountId, password), endSessions(db, accountId, keepSession)]);
}

// ---------- addresses ----------

export interface AccountEmails {
  emails: { email: string; primary: boolean }[];
  pending: string[];
  password: boolean;
}
/** An account's confirmed addresses (the primary one first), those waiting for their code, and whether it has a password. */
export async function accountEmails(db: D1Database, accountId: string): Promise<AccountEmails> {
  const a = await db
    .prepare('SELECT email, pw_hash FROM accounts WHERE id=?')
    .bind(accountId)
    .first<{ email: string | null; pw_hash: string | null }>();
  const rows = (
    await db.prepare('SELECT email FROM account_emails WHERE account_id=? ORDER BY confirmed').bind(accountId).all<{ email: string }>()
  ).results;
  return {
    emails: rows.map(r => ({ email: r.email, primary: r.email === a?.email })).sort((x, y) => Number(y.primary) - Number(x.primary)),
    pending: await pendingEmails(db, accountId),
    password: !!a?.pw_hash,
  };
}
/** Refuses an address nobody could be told of today (notices.ts): the account's other addresses are. */
const canTellAddress = async (cfg: AccountsConfig, accountId: string, count: boolean, codes = 0): Promise<D1PreparedStatement[]> =>
  canBeTold(cfg, (await noticeAudience(cfg.db, accountId)).length, addressLimit(accountId), count, codes);

/** Adds an address: a code is sent to it; it counts once the code is entered (finishAddEmail). */
export async function startAddEmail(
  cfg: AccountsConfig,
  accountId: string,
  o: { email: unknown; ip: string | null },
): Promise<{ email: string; code: string }> {
  const email = cleanEmail(o.email);
  const owner = await accountOfEmail(cfg.db, email);
  if (owner) refuse(409, owner.id === accountId ? 'account.emailAlreadyYours' : 'account.emailTaken');
  await canTellAddress(cfg, accountId, false, 1); // before a code is sent for an address that would be refused
  return { email, code: await issueCode(cfg, { email, purpose: 'add', ip: o.ip, accountId }) };
}
/** The code of an added address: it is confirmed. An account without a primary address (made by an old member link)
 *  takes it as its primary one, and its linked members without an address get it. `tell` sends the notices before that and
 *  returns how many went out. `session`: the session that asks (its hash), which must still be open once they have: resetting
 *  the password meanwhile ends it. */
export async function finishAddEmail(
  cfg: AccountsConfig,
  accountId: string,
  o: { email: unknown; code: unknown; tell?: () => Promise<number>; session?: string },
): Promise<void> {
  const { db } = cfg,
    email = cleanEmail(o.email);
  await canTellAddress(cfg, accountId, false);
  const { accountId: forAccount } = await checkCode(cfg, { email, purpose: 'add', code: o.code });
  if (forAccount !== accountId) refuse(400, 'account.codeExpired');
  if (await accountOfEmail(db, email)) refuse(409, 'account.emailTaken'); // confirmed elsewhere in the meantime
  const taken = await db.prepare('SELECT id FROM accounts WHERE email=? AND id<>?').bind(email, accountId).first();
  if (taken) refuse(409, 'account.emailTaken');
  const takeBack = await canTellAddress(cfg, accountId, true);
  let told = 0;
  try {
    told = (await o.tell?.()) ?? 0;
    const [added] = await db.batch([
      db
        .prepare(
          `INSERT INTO account_emails (email,account_id,confirmed) SELECT ?1,?2,?3
           WHERE ?4 IS NULL OR EXISTS (SELECT 1 FROM sessions WHERE hash=?4 AND account_id=?2)
           RETURNING email`,
        )
        .bind(email, accountId, now(), o.session ?? null),
      db
        .prepare(
          `UPDATE accounts SET email=?1 WHERE id=?2 AND email IS NULL
           AND EXISTS (SELECT 1 FROM account_emails WHERE email=?1 AND account_id=?2)`,
        )
        .bind(email, accountId),
      claimStmt(db, accountId, email),
    ]);
    if (!added.results.length) refuse(401, 'account.signInRequired');
  } catch (e) {
    if (!told && takeBack.length) await db.batch(takeBack); // emails that went out count, whatever came of the address
    if (await accountOfEmail(db, email)) refuse(409, 'account.emailTaken'); // confirmed elsewhere at the same moment
    throw e;
  }
}
/** Removes a confirmed address (not the primary one: make another primary first). */
export async function removeEmail(db: D1Database, accountId: string, raw: unknown): Promise<void> {
  const email = normEmail(raw);
  const a = await db.prepare('SELECT email FROM accounts WHERE id=?').bind(accountId).first<{ email: string | null }>();
  if (a?.email === email) refuse(400, 'account.primaryStays');
  const r = await db.prepare('DELETE FROM account_emails WHERE email=? AND account_id=?').bind(email, accountId).run();
  if (!r.meta.changes) refuse(404, 'account.emailNotFound');
}
/** Makes a confirmed address the primary one: sign-in emails and new groups use it. */
export async function makePrimary(db: D1Database, accountId: string, raw: unknown): Promise<void> {
  const email = normEmail(raw);
  if (!(await db.prepare('SELECT 1 FROM account_emails WHERE email=? AND account_id=?').bind(email, accountId).first()))
    refuse(404, 'account.emailNotFound');
  await db.prepare('UPDATE accounts SET email=? WHERE id=?').bind(email, accountId).run();
}
/** The account's primary address, confirmed, or a refusal: creating a group needs one. */
export async function needConfirmedEmail(db: D1Database, accountId: string): Promise<string> {
  const r = await db
    .prepare('SELECT e.email FROM accounts a JOIN account_emails e ON e.email=a.email AND e.account_id=a.id WHERE a.id=?')
    .bind(accountId)
    .first<{ email: string }>();
  return r?.email ?? refuse(403, 'account.confirmedEmailRequired');
}
