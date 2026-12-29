// The shared sign-in: its steps (ui/signInFlow.ts) driven against its handler (accounts/signInApi.ts) on an in-memory
// database: address → password or code, a new account at the code step, « Forgot password », « Use another address »,
// « Resend », and what is kept between visits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryD1, rows } from './d1.ts';
import { accountsConfig, signInApi, sessionAccount, type AccountsConfig } from '../accounts/index.ts';
import { Refusal } from '../groups/index.ts';
import { SignInFlow, CODE_MS } from '../ui/signInFlow.ts';

const noBreach: typeof fetch = async () => new Response('');

/** A browser against signInApi mounted at /api/auth: its cookie jar, the codes "sent", the clock. */
function browser(cfg: AccountsConfig) {
  let cookie = '';
  const sent: { purpose: string; to: string; code: string; known: boolean }[] = [];
  const clock = { t: Date.now() };
  const request = async <T>(method: 'POST', url: string, body: unknown): Promise<T> => {
    const req = new Request('https://popote.descaps.ca' + url, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    try {
      const res = await signInApi(cfg, req, {
        path: url.replace(/^\/api\/auth/, ''),
        domain: 'descaps.ca',
        ip: '10.0.0.1',
        sendCode: async (purpose, to, code, known) => {
          sent.push({ purpose, to, code, known });
          return { devCode: code };
        },
      });
      if (!res) throw new Error('404 ' + url);
      for (const c of res.headers.getSetCookie()) {
        const m = /^pl_session=([^;]*)/.exec(c);
        if (m?.[1]) cookie = `pl_session=${m[1]}`;
      }
      return (await res.json()) as T;
    } catch (e) {
      throw e instanceof Refusal ? new Error(e.key) : e;
    }
  };
  return { request, sent, clock, cookie: () => cookie, flow: () => new SignInFlow('/api/auth', request, {}, () => clock.t) };
}
const lastCode = (b: ReturnType<typeof browser>) => b.sent[b.sent.length - 1].code;

test('a new address: a code, which creates the account (with its password), and signs in', async () => {
  const db = memoryD1(),
    cfg = accountsConfig(db, 's', true, { fetch: noBreach }),
    b = browser(cfg),
    f = b.flow();
  assert.deepEqual(f.visit(false), { kind: 'email' });
  const step = await f.start('  New@X.test ');
  assert.deepEqual(step, { kind: 'code', known: false, devCode: lastCode(b) });
  assert.equal(f.email, 'new@x.test');
  assert.deepEqual(
    b.sent.map(s => [s.purpose, s.to, s.known]),
    [['signin', 'new@x.test', false]],
  );
  await assert.rejects(f.code(lastCode(b), 'short'), /account\.passwordTooShort/);
  assert.equal(f.step.kind, 'code', 'a refused password keeps the step, and the code still works');
  const r = await f.code(lastCode(b), 'plum kettle orbit');
  assert.deepEqual(r, { ok: true, created: true });
  assert.ok(
    (await sessionAccount(db, new Request('https://x/', { headers: { cookie: b.cookie() } })))?.password,
    'signed in, with a password',
  );
  assert.deepEqual([f.email, f.step], ['', { kind: 'email' }], 'signing in forgets the address');
});

test('an account with a password: the password step; « Forgot password » then the password step again', async () => {
  const db = memoryD1(),
    cfg = accountsConfig(db, 's', true, { fetch: noBreach }),
    b = browser(cfg);
  const f0 = b.flow();
  await f0.start('p@x.test');
  await f0.code(lastCode(b), 'plum kettle orbit');
  const f = b.flow();
  assert.deepEqual(await f.start('p@x.test'), { kind: 'password' });
  await assert.rejects(f.password('wrong password here'), /account\.wrongPassword/);
  assert.equal(f.step.kind, 'password');
  assert.deepEqual(await f.forgot(), { kind: 'reset', devCode: lastCode(b) });
  assert.equal(b.sent[b.sent.length - 1].purpose, 'reset');
  await assert.rejects(f.finishReset(lastCode(b), 'p@x.test p@x.test'), /account\.passwordObvious/);
  assert.deepEqual(await f.finishReset(lastCode(b), 'violet tundra ferry'), { kind: 'password' });
  assert.deepEqual(await f.password('violet tundra ferry'), { ok: true, created: false });
  assert.equal(f.email, '');
});

test('a known address without a password: a code that signs in; « Resend » and « Use another address »', async () => {
  const db = memoryD1(),
    cfg = accountsConfig(db, 's', true, { fetch: noBreach }),
    b = browser(cfg);
  const f0 = b.flow();
  await f0.start('c@x.test');
  await f0.code(lastCode(b));
  assert.deepEqual(rows(db, 'SELECT pw_hash FROM accounts'), [{ pw_hash: null }], 'an account without a password');
  const f = b.flow();
  assert.deepEqual(await f.start('c@x.test'), { kind: 'code', known: true, devCode: lastCode(b) });
  await assert.rejects(f.resend(), /account\.codeJustSent/, 'the 30-second gap still holds');
  assert.equal(f.step.kind, 'code');
  assert.deepEqual(f.other(), { kind: 'email' });
  assert.equal(f.email, 'c@x.test', 'the address stays, to be changed');
  await f.start('c@x.test').catch(() => {}); // within the 30-second gap: the step stays as it was
  f.step = { kind: 'code', known: true };
  assert.deepEqual(await f.code(lastCode(b)), { ok: true, created: false, offerPasskey: true }, 'the code sent still signs in');
});

test('visits: a new visit starts at the address (prefilled); a redraw keeps the step, unless it is too old', async () => {
  const db = memoryD1(),
    cfg = accountsConfig(db, 's', true, { fetch: noBreach }),
    b = browser(cfg),
    f = b.flow();
  await f.start('v@x.test');
  assert.equal(f.visit(true).kind, 'code', 'a redraw (a change of language) keeps the code step');
  b.clock.t += CODE_MS + 1;
  assert.deepEqual(f.visit(true), { kind: 'email' }, 'a code step older than a code starts over');
  const g = b.flow();
  g.email = 'v@x.test';
  g.step = { kind: 'password' };
  assert.deepEqual(g.visit(false), { kind: 'email' }, 'a new visit (after signing out, or coming back) starts at the address');
  assert.equal(g.email, 'v@x.test');
});

test('routes: an app may keep its own paths (relative or absolute)', async () => {
  const urls: string[] = [];
  const f = new SignInFlow(
    '/api/account',
    async <T>(_m: 'POST', url: string) => {
      urls.push(url);
      return { method: 'password' } as T;
    },
    { start: 'start', password: 'signin', resetFinish: '/api/auth/reset-finish' },
  );
  await f.start('a@x.test');
  await f.password('x').catch(() => {});
  await f.finishReset('1', 'x').catch(() => {});
  assert.deepEqual(urls, ['/api/account/start', '/api/account/signin', '/api/auth/reset-finish']);
});

test('signInApi: only its routes, POST only; sign-out removes the cookie', async () => {
  const db = memoryD1(),
    cfg = accountsConfig(db, 's', true, { fetch: noBreach });
  const opts = { path: '/start', domain: 'descaps.ca', sendCode: async () => ({}) };
  assert.equal(await signInApi(cfg, new Request('https://x/api/auth/start'), opts), null, 'GET is not a route');
  assert.equal(await signInApi(cfg, new Request('https://x/', { method: 'POST' }), { ...opts, path: '/nothing' }), null);
  const out = await signInApi(cfg, new Request('https://potluck.descaps.ca/api/auth/signout', { method: 'POST' }), {
    ...opts,
    path: '/signout',
  });
  assert.ok(out!.headers.getSetCookie().some(c => /^pl_session=;.*Max-Age=0/.test(c)));
  const r = await signInApi(cfg, new Request('https://x/', { method: 'POST', body: JSON.stringify({ email: 'nobody@x.test' }) }), {
    ...opts,
    path: '/reset',
  });
  assert.deepEqual(await r!.json(), { ok: true }, 'the same answer for an address without an account');
});
