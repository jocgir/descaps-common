// Who is signed in: the session cookie (pl_session, HttpOnly, for the whole domain on descaps.ca) and its row in the
// shared database. The token is only in the cookie; the database keeps its SHA-256. Every app reads and opens sessions
// here, so one sign-in is valid in all of them.
import { isLang, type Lang } from '../i18n/index.ts';
import { sha256, randomToken as newToken } from './crypto.ts';

/** The session cookie's name: Potluck's, kept so that existing sessions stay valid. */
export const SESSION_COOKIE = 'pl_session';
/** A session ends after this many days without a visit. */
export const SESSION_DAYS = 180;
const DAY = 86400000;

/** Every value of the session cookie: a browser may send two (one for the host, one for the domain). */
export function sessionTokens(req: Request): string[] {
  const out: string[] = [];
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) {
      try {
        const v = decodeURIComponent(part.slice(i + 1).trim());
        if (v) out.push(v);
      } catch {
        /* a malformed value is no session */
      }
    }
  }
  return out;
}

/** The signed-in account. email is its primary address (confirmed, or null for an old account made by a member link). */
export interface SessionAccount {
  id: string;
  email: string | null;
  lang: Lang | null;
  /** The account signs in with a password (no more codes). */
  password: boolean;
  /** The session's token (from the cookie) and its hash in the database. */
  token: string;
  hash: string;
  /** The session was extended by this request (once a day): an app may set its cookie again. */
  refresh: boolean;
}

/** The account of this request's session, or null. An expired session is deleted; a live one is extended once a day. */
export async function sessionAccount(db: D1Database, req: Request): Promise<SessionAccount | null> {
  for (const t of sessionTokens(req)) {
    const hash = await sha256(t);
    const s = await db
      .prepare('SELECT account_id, seen FROM sessions WHERE hash=?')
      .bind(hash)
      .first<{ account_id: string; seen: string }>();
    if (!s) continue;
    if (Date.parse(s.seen) < Date.now() - SESSION_DAYS * DAY) {
      await db.prepare('DELETE FROM sessions WHERE hash=?').bind(hash).run();
      continue;
    }
    const a = await db
      .prepare('SELECT id, email, lang, pw_hash FROM accounts WHERE id=?')
      .bind(s.account_id)
      .first<{ id: string; email: string | null; lang: string | null; pw_hash: string | null }>();
    if (!a) continue;
    const refresh = Date.parse(s.seen) < Date.now() - DAY;
    if (refresh) await db.prepare('UPDATE sessions SET seen=? WHERE hash=?').bind(new Date().toISOString(), hash).run();
    return { id: a.id, email: a.email, lang: isLang(a.lang) ? a.lang : null, password: !!a.pw_hash, token: t, hash, refresh };
  }
  return null;
}

/** A new session for an account: the statement to run (alone or in a batch) and the token for the cookie. */
export async function openSession(db: D1Database, req: Request, accountId: string): Promise<{ stmt: D1PreparedStatement; token: string }> {
  const t = newToken(32),
    at = new Date().toISOString();
  return {
    token: t,
    stmt: db
      .prepare('INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES (?,?,?,?,?)')
      .bind(await sha256(t), accountId, at, at, (req.headers.get('user-agent') || '').slice(0, 200) || null),
  };
}
/** Signs out: forgets every session this request carries. */
export async function closeSession(db: D1Database, req: Request): Promise<void> {
  const hashes = await Promise.all(sessionTokens(req).map(sha256));
  if (hashes.length) await db.batch(hashes.map(h => db.prepare('DELETE FROM sessions WHERE hash=?').bind(h)));
}
/** Forgets an account's sessions, except one (e.g. the one changing the password). */
export const endSessions = (db: D1Database, accountId: string, keepHash: string | null = null): D1PreparedStatement =>
  db.prepare('DELETE FROM sessions WHERE account_id=? AND hash IS NOT ?').bind(accountId, keepHash);

/** The cookie's domain for this request: the shared domain (e.g. descaps.ca) when the request is on it, else none
 *  (pages.dev, localhost: the browser would refuse it). */
export function cookieDomain(req: Request, domain: string | null | undefined): string | null {
  const d = (domain || '').replace(/^\./, '').toLowerCase(),
    host = new URL(req.url).hostname.toLowerCase();
  return d && (host === d || host.endsWith('.' + d)) ? d : null;
}
/** The session cookie for this host only (an empty token removes it). */
export const sessionCookie = (t: string, maxAge = SESSION_DAYS * 86400, domain?: string | null): string =>
  `${SESSION_COOKIE}=${t}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${t ? maxAge : 0}${domain ? `; Domain=${domain}` : ''}`;
/**
 * The Set-Cookie values that sign this browser in (token) or out (''): for the whole shared domain when the request is
 * on it, and the host-only cookie removed, so that a browser never keeps two.
 */
export function sessionCookies(req: Request, t: string, domain?: string | null): string[] {
  const d = cookieDomain(req, domain);
  return d ? [sessionCookie(t, SESSION_DAYS * 86400, d), sessionCookie('', 0)] : [sessionCookie(t)];
}

/**
 * The sign-out handler every app serves (POST): it forgets this browser's sessions (their rows) and removes the cookie,
 * for the whole shared domain and for this host, so the person is signed out of every app of descaps.ca and can sign
 * in with another account. It answers { ok: true } even when nobody was signed in. db may be missing (an app without
 * the shared database): the cookie is still removed.
 */
export async function signOut(db: D1Database | null | undefined, req: Request, domain?: string | null): Promise<Response> {
  if (db) await closeSession(db, req);
  const res = new Response(JSON.stringify({ ok: true }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
  for (const c of sessionCookies(req, '', domain)) res.headers.append('set-cookie', c);
  return res;
}

/**
 * « Sign out of all my devices » (POST): every session of this browser's account ends, on every device and in every
 * app, this one included, and the cookie is removed as signOut() does. It answers { ok: true, ended: n }, n being the
 * number of sessions that ended (0 when nobody was signed in).
 */
export async function signOutEverywhere(db: D1Database, req: Request, domain?: string | null): Promise<Response> {
  const a = await sessionAccount(db, req);
  const ended = a ? ((await endSessions(db, a.id).run()).meta.changes ?? 0) : 0;
  const res = new Response(JSON.stringify({ ok: true, ended }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
  for (const c of sessionCookies(req, '', domain)) res.headers.append('set-cookie', c);
  return res;
}
