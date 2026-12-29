// The server side of signing in and up, the same in every app: one handler each app may mount under its own route
// (e.g. /api/auth), whatever its router. The page is ui/signIn.ts (mountSignIn), whose default routes are these.
//
// Routes, relative to the mount point (POST, JSON bodies):
//   /start         { email }                       → { method: 'password' } | { method: 'code', known, devCode? }
//   /code          { email, code, password? }      → { ok, created } and the session cookie (a new address: the code
//                                                    creates the account, with the password if one is chosen)
//   /password      { email, password }             → { ok, created: false } and the session cookie
//   /reset         { email }                       → { ok, devCode? } (the same answer whether the account exists)
//   /reset/finish  { email, code, password }       → { ok } (never signs in; every session of the account ends)
//   /passkey-start {}                              → what the browser needs to ask for a passkey (PasskeyRequest)
//   /passkey       { response }                    → { ok, created: false, email } and the session cookie
//   /signout                                       → signOut(): this browser, every app of the domain
// A request from another site's page is refused (origin.ts). Refusals are thrown (Refusal): the app answers them in the person's language, as for the rest of its API.
import type { AccountsConfig } from './config.ts';
import type { CodePurpose } from './codes.ts';
import { startSignIn, finishSignIn, passwordSignIn, startReset, finishReset } from './accounts.ts';
import { offerPasskey, startPasskeySignIn, finishPasskeySignIn } from './passkeys.ts';
import { needOwnPage } from './origin.ts';
import { openSession, sessionCookies, signOut } from './session.ts';

import type { SignInStart, SignedIn, CodeSent } from './pageTypes.ts';

export type { SignInStart, SignedIn, CodeSent } from './pageTypes.ts';

export interface SignInApiOptions {
  /** The path under the mount point: '/start', '/code'… */
  path: string;
  /** The JSON body, when the app's router has read it already; otherwise it is read from the request. */
  body?: Record<string, unknown>;
  /** The session cookie's shared domain (COOKIE_DOMAIN). */
  domain?: string | null;
  /** Emails a code in the app's own frame and language; { devCode } when it was only simulated. `known`: the address
   *  has an account (an app may then write in the account's language). */
  sendCode: (purpose: CodePurpose, to: string, code: string, known: boolean) => Promise<{ devCode?: string }>;
  /** The request's IP address, for the limits (default: cf-connecting-ip). */
  ip?: string | null;
  /** Opens the session and gives its Set-Cookie values; default: openSession and sessionCookies for `domain`. */
  startSession?: (accountId: string) => Promise<string[]>;
}

const json = (x: unknown, cookies: string[] = []): Response => {
  const res = new Response(JSON.stringify(x), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
  for (const c of cookies) res.headers.append('set-cookie', c);
  return res;
};

/** The code is used up by then: a failure to look does not keep the person out. */
const noOffer = (e: Error): boolean => {
  console.log('No passkey offered:', e.message);
  return false;
};

const ROUTES = ['/start', '/code', '/password', '/reset', '/reset/finish', '/passkey-start', '/passkey', '/signout'];
/** Handles a sign-in request, or returns null when the path and method are none of its routes. */
export async function signInApi(cfg: AccountsConfig, req: Request, o: SignInApiOptions): Promise<Response | null> {
  const path = o.path.replace(/\/+$/, '');
  if (req.method.toUpperCase() !== 'POST' || !ROUTES.includes(path)) return null;
  needOwnPage(req, cfg.dev);
  if (path === '/signout') return signOut(cfg.db, req, o.domain);
  let b = o.body;
  if (!b) {
    try {
      b = (await req.json()) as Record<string, unknown>;
    } catch {
      b = {};
    }
    if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
  }
  const ip = o.ip !== undefined ? o.ip : req.headers.get('cf-connecting-ip');
  const session = async (accountId: string): Promise<string[]> => {
    if (o.startSession) return o.startSession(accountId);
    const s = await openSession(cfg.db, req, accountId);
    await s.stmt.run();
    return sessionCookies(req, s.token, o.domain);
  };
  switch (path) {
    case '/start': {
      const r = await startSignIn(cfg, { email: b.email, ip });
      if (r.method === 'password') return json({ method: 'password' } satisfies SignInStart);
      const sent = await o.sendCode('signin', r.email, r.code, r.known);
      return json({ method: 'code', known: r.known, ...(sent.devCode ? { devCode: sent.devCode } : {}) } satisfies SignInStart);
    }
    case '/code': {
      const r = await finishSignIn(cfg, { email: b.email, code: b.code, password: b.password || undefined });
      const offer = !r.created && (await offerPasskey(cfg, req, r.accountId).catch(noOffer));
      return json(
        { ok: true, created: r.created, ...(offer ? { offerPasskey: true } : {}) } satisfies SignedIn,
        await session(r.accountId),
      );
    }
    case '/password': {
      const r = await passwordSignIn(cfg, { email: b.email, password: b.password, ip });
      return json({ ok: true, created: false } satisfies SignedIn, await session(r.accountId));
    }
    case '/passkey-start':
      return json(await startPasskeySignIn(cfg, req, ip));
    case '/passkey': {
      const r = await finishPasskeySignIn(cfg, req, { response: b.response, ip });
      return json({ ok: true, created: false, ...(r.email ? { email: r.email } : {}) } satisfies SignedIn, await session(r.accountId));
    }
    case '/reset': {
      const r = await startReset(cfg, { email: b.email, ip });
      const sent = r ? await o.sendCode('reset', r.email, r.code, true) : {};
      return json({ ok: true, ...(sent.devCode ? { devCode: sent.devCode } : {}) } satisfies CodeSent);
    }
    default: {
      // '/reset/finish'
      await finishReset(cfg, { email: b.email, code: b.code, password: b.password });
      return json({ ok: true });
    }
  }
}
