// The shared client sign-out (ui/signOut.ts): what it sends, against a router that refuses a write that is not JSON
// (415) as the apps' do, and that it never throws. The server side (`/signout` in signInApi) is in sign-in.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signOut } from '../../ui/signOut.ts';
import { signOut as fromSignIn } from '../../ui/signIn.ts';

interface Seen {
  method: string;
  path: string;
  type: string | null;
  body: string;
  credentials?: RequestCredentials;
}

/** fetch replaced while `run` runs: what it was asked, answered by `answer`. */
async function withFetch<T>(answer: (s: Seen) => Response, run: () => Promise<T>): Promise<{ result: T; seen: Seen[] }> {
  const real = globalThis.fetch,
    seen: Seen[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const req = new Request(new URL(url, 'https://pep.descaps.ca'), init);
    const s: Seen = {
      method: req.method,
      path: new URL(req.url).pathname,
      type: req.headers.get('content-type'),
      body: await req.text(),
      credentials: init?.credentials,
    };
    seen.push(s);
    return answer(s);
  }) as typeof fetch;
  try {
    return { result: await run(), seen };
  } finally {
    globalThis.fetch = real;
  }
}

/** An app's router: a write that is not JSON is refused before it reaches signInApi; /signout answers { ok: true }. */
const appRouter = (s: Seen): Response =>
  !(s.type || '').startsWith('application/json')
    ? new Response('{"error":"request.jsonExpected"}', { status: 415 })
    : s.path === '/api/auth/signout'
      ? new Response('{"ok":true}', { headers: { 'content-type': 'application/json', 'set-cookie': 'pl_session=; Max-Age=0; Path=/' } })
      : new Response('{"error":"notFound"}', { status: 404 });

test('signOut is exported with the sign-in helpers (descaps-common/ui/signin)', () => {
  assert.equal(fromSignIn, signOut);
});

test('it posts {} as JSON to <api>/signout, same-origin, which a router guarding writes accepts', async () => {
  for (const api of ['/api/auth', '/api/auth/']) {
    const { result, seen } = await withFetch(appRouter, () => signOut(api));
    assert.equal(result, true, api);
    assert.deepEqual(seen, [
      { method: 'POST', path: '/api/auth/signout', type: 'application/json', body: '{}', credentials: 'same-origin' },
    ]);
  }
});

test('a bare POST, as the apps sent before, is what the guard refuses', async () => {
  const { seen } = await withFetch(appRouter, () => fetch('/api/auth/signout', { method: 'POST' }));
  assert.equal(appRouter(seen[0]).status, 415);
});

test('it never throws: offline or refused, it resolves to false', async () => {
  assert.equal(
    (
      await withFetch(
        () => {
          throw new TypeError('Failed to fetch');
        },
        () => signOut('/api/auth'),
      )
    ).result,
    false,
  );
  assert.equal(
    (
      await withFetch(
        () => new Response('{"error":"x"}', { status: 500 }),
        () => signOut('/api/auth'),
      )
    ).result,
    false,
  );
});

test("it uses the app's own request helper when given, with the same body", async () => {
  const calls: unknown[][] = [];
  assert.equal(
    await signOut('/api/auth', async (...a) => {
      calls.push(a);
      return { ok: true } as never;
    }),
    true,
  );
  assert.deepEqual(calls, [['POST', '/api/auth/signout', {}]]);
  assert.equal(
    await signOut('/api/auth', async () => {
      throw new Error('HTTP 500');
    }),
    false,
  );
});
