// descaps-common 1.5.0: stronger passwords (12 characters, not obvious, not breached, peppered), an account's images
// and the image each app uses, « Sign out of all my devices », and the « My account » handler every app mounts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { memoryD1, sql, rows } from './d1.ts';
import {
  accountsConfig,
  startSignIn,
  finishSignIn,
  passwordSignIn,
  startReset,
  finishReset,
  setPassword,
  openSession,
  sessionAccount,
  hashPassword,
  checkPassword,
  needsRehash,
  PASSWORD_VERSION,
  PBKDF2_ITERATIONS,
  PASSWORD_MIN,
  passwordProblem,
  obviousPassword,
  passwordStrength,
  pwnedCount,
  pwnedPrefix,
  PWNED_RANGE_URL,
  addImage,
  removeImage,
  setDefaultImage,
  chooseAppImage,
  accountImages,
  appImageIds,
  memberImageIds,
  serveImage,
  cleanImage,
  MAX_IMAGES,
  IMAGE_MAX_BYTES,
  signOutEverywhere,
  accountApi,
  b64,
  type AccountsConfig,
  type AccountPageView,
} from '../accounts/index.ts';
import { Refusal } from '../groups/index.ts';

const IP = '10.0.0.1',
  T = '2026-01-01T00:00:00.000Z';
const refused = (p: Promise<unknown>, status: number, key: string) =>
  assert.rejects(p, (e: unknown) => e instanceof Refusal && e.status === status && e.key === key, `refused ${status} ${key}`);
const req = (cookie = '', url = 'https://pigeon.descaps.ca/api/account', init: RequestInit = {}) =>
  new Request(url, { ...init, headers: { cookie, 'user-agent': 'test', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
const unwait = (db: D1Database) => sql(db, 'UPDATE account_codes SET last_sent=0');

/** A stand-in for the range API that knows some passwords, and records what it was asked. */
function breaches(known: Record<string, number> = {}) {
  const asked: { url: string; padding: string | null }[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    asked.push({ url: String(url), padding: new Headers(init?.headers).get('add-padding') });
    const prefix = String(url).slice(PWNED_RANGE_URL.length);
    const lines = ['0018A45C4D1DEF81644B54AB7F969B88D65:0']; // padding
    for (const [pw, n] of Object.entries(known)) {
      const p = await pwnedPrefix(pw);
      if (p.prefix === prefix) lines.push(`${p.suffix}:${n}`);
    }
    return new Response(lines.join('\r\n'));
  }) as typeof fetch;
  return { fetch: f, asked };
}
const cfgOf = (db: D1Database, f: typeof fetch = breaches().fetch): AccountsConfig =>
  accountsConfig(db, 'test-secret', false, { fetch: f });

async function signUp(cfg: AccountsConfig, email: string, password?: string) {
  const s = (await startSignIn(cfg, { email, ip: IP })) as { code: string };
  return finishSignIn(cfg, { email, code: s.code, password });
}
async function cookieOf(db: D1Database, accountId: string): Promise<string> {
  const s = await openSession(db, req(), accountId);
  await s.stmt.run();
  return `pl_session=${s.token}`;
}

// ---------- password rules ----------

test('passwords: 12 characters at least, any characters, no composition rule', () => {
  assert.equal(PASSWORD_MIN, 12);
  assert.equal(passwordProblem('plum kettle'), 'short');
  assert.equal(passwordProblem('plumkettleor'), null, '12 letters, nothing else required');
  assert.equal(passwordProblem('été à la mer ☀️ 🐚'), null, 'accents, spaces and emoji are fine');
  assert.equal(passwordProblem('x'.repeat(100) + 'y'.repeat(101)), 'long');
});

test('passwords: obvious ones are refused (address, local part, app names, common words, years, runs)', () => {
  const me = ['jean.tremblay@example.test'];
  for (const p of [
    'jean.tremblay@example.test',
    'JeanTremblay2026!',
    'tremblay123456',
    'Potluck2026!!',
    'pigeonpigeon1',
    'popote-popote',
    'descaps.ca 2025',
    'motdepasse123',
    'Password1234',
    'aaaaaaaaaaaa',
    'abcdefghijkl',
    '123456789012',
    'qwertyuiop12',
    'azertyuiop!!',
    '987654321abc',
    'Soleil 2024 !!',
  ])
    assert.ok(obviousPassword(p, me), p);
  for (const p of ['plum kettle orbit', 'correct horse battery staple', 'Le chat dort sur 3 coussins', 'tremblay aime les kiwis verts'])
    assert.ok(!obviousPassword(p, me), p);
  assert.ok(!obviousPassword('jeantremblay99', []), 'the address only counts for its own account');
});

test('passwords: the strength hint grows with the password, and stays low for an obvious one', () => {
  const s = (p: string) => passwordStrength(p, ['jo@x.test']).score;
  assert.equal(s(''), 0);
  assert.ok(s('plum') <= 1);
  assert.ok(s('Potluck2026!!') <= 1, 'obvious');
  assert.ok(s('plum kettle') < s('plum kettle orbit'));
  assert.ok(s('plum kettle orbit') <= s('plum kettle orbit lantern'));
  assert.equal(s('Plum kettle, orbit & 7 lanterns'), 4);
  assert.equal(passwordStrength('short', []).problem, 'short');
});

// ---------- breached passwords ----------

test('breached passwords: only 5 hex characters of the SHA-1 are sent, with padding, and compared here', async () => {
  const b = breaches({ 'correct horse battery staple': 312 });
  assert.equal(await pwnedCount('correct horse battery staple', b.fetch), 312);
  assert.equal(await pwnedCount('plum kettle orbit lantern', b.fetch), 0);
  assert.equal(b.asked.length, 2);
  for (const a of b.asked) {
    assert.match(a.url, /^https:\/\/api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/, 'nothing but the prefix');
    assert.equal(a.padding, 'true');
  }
  assert.equal(b.asked[0].url, PWNED_RANGE_URL + (await pwnedPrefix('correct horse battery staple')).prefix);
  // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8: the prefix is its first 5 characters.
  assert.deepEqual(await pwnedPrefix('password'), { prefix: '5BAA6', suffix: '1E4C9B93F3F0682250B6CF8331B7EE68FD8' });
});

test('breached passwords: refused at sign-up, at reset and when changed; a failing or slow service lets them through', async () => {
  const db = memoryD1(),
    b = breaches({ 'correct horse battery staple': 312 }),
    cfg = cfgOf(db, b.fetch);
  const s = (await startSignIn(cfg, { email: 'b@x.test', ip: IP })) as { code: string };
  await refused(
    finishSignIn(cfg, { email: 'b@x.test', code: s.code, password: 'correct horse battery staple' }),
    400,
    'account.passwordPwned',
  );
  await refused(finishSignIn(cfg, { email: 'b@x.test', code: s.code, password: 'b@x.test b@x.test' }), 400, 'account.passwordObvious');
  // The code is still good: the person chooses another password.
  const { accountId } = await finishSignIn(cfg, { email: 'b@x.test', code: s.code, password: 'plum kettle orbit' });
  const me = await sessionAccount(db, req(await cookieOf(db, accountId)));
  await refused(
    setPassword(cfg, accountId, { current: 'plum kettle orbit', password: 'correct horse battery staple' }, me!.hash),
    400,
    'account.passwordPwned',
  );
  await refused(
    setPassword(cfg, accountId, { current: 'plum kettle orbit', password: 'short' }, me!.hash),
    400,
    'account.passwordTooShort',
  );
  const r = await startReset(cfg, { email: 'b@x.test', ip: IP });
  await refused(
    finishReset(cfg, { email: 'b@x.test', code: r!.code, password: 'correct horse battery staple' }),
    400,
    'account.passwordPwned',
  );
  await finishReset(cfg, { email: 'b@x.test', code: r!.code, password: 'violet tundra ferry' });
  // breachCheck: false (an app's offline tests): the service is not asked at all.
  const asked = b.asked.length,
    off = accountsConfig(db, cfg.secret, true, { fetch: b.fetch, breachCheck: false });
  const s2 = (await startSignIn(off, { email: 'c@x.test', ip: IP })) as { code: string };
  await finishSignIn(off, { email: 'c@x.test', code: s2.code, password: 'correct horse battery staple' });
  assert.equal(b.asked.length, asked);

  const logs: string[] = [],
    log = console.log;
  console.log = (...a: unknown[]) => {
    logs.push(a.join(' '));
  };
  try {
    const down = (async () => new Response('busy', { status: 503 })) as typeof fetch;
    assert.equal(await pwnedCount('correct horse battery staple', down), null);
    const slow = ((_u: string, init?: RequestInit) =>
      new Promise<Response>((_, no) => init?.signal?.addEventListener('abort', () => no(init.signal!.reason)))) as typeof fetch;
    const t0 = Date.now();
    assert.equal(await pwnedCount('correct horse battery staple', slow, 50), null);
    // A service that never answers would hang the test: it gives up at the timeout given (well below the 2 s default).
    assert.ok(Date.now() - t0 < 1900, 'it gives up at the timeout');
    const broken = (async () => {
      throw new TypeError('network down');
    }) as typeof fetch;
    const db2 = memoryD1();
    await signUp(cfgOf(db2, broken), 'c@x.test', 'correct horse battery staple');
    assert.equal(rows(db2, 'SELECT 1 FROM accounts WHERE pw_hash IS NOT NULL').length, 1, 'accepted when the service fails');
  } finally {
    console.log = log;
  }
  assert.equal(logs.filter(l => l.startsWith('Breached-password check skipped')).length, 3, 'each failure is logged');
});

// ---------- the pepper ----------

test('pepper: new hashes are HMAC-then-PBKDF2 under a key from ACCOUNTS_SECRET, with their version', async () => {
  const h = await hashPassword('plum kettle orbit', undefined, undefined, 'test-secret');
  assert.equal(h.ver, PASSWORD_VERSION);
  assert.ok(await checkPassword('plum kettle orbit', h, 'test-secret'));
  assert.ok(!(await checkPassword('plum kettle orbit', h, 'another secret')), 'useless without the secret');
  await assert.rejects(checkPassword('plum kettle orbit', h), /ACCOUNTS_SECRET/);
  const raw = await hashPassword('plum kettle orbit', h.salt, h.iter);
  assert.equal(raw.ver, 0);
  assert.notEqual(raw.hash, h.hash, 'the pepper changes the hash');
  assert.ok(needsRehash(raw));
  assert.ok(needsRehash({ ...h, iter: 1000 }));
  assert.ok(!needsRehash(h));

  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId } = await signUp(cfg, 'p@x.test', 'plum kettle orbit');
  assert.deepEqual(rows(db, 'SELECT pw_ver, pw_iter FROM accounts WHERE id=?', accountId), [
    { pw_ver: PASSWORD_VERSION, pw_iter: PBKDF2_ITERATIONS },
  ]);
});

test('pepper: a hash from before 1.5.0 still signs in, and is upgraded at that sign-in', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  // An account whose password was set by 1.4.x (no pepper, NULL version), even one today's rules would refuse.
  const old = await hashPassword('password', undefined, 1000);
  sql(
    db,
    `INSERT INTO accounts (id,email,created,pw_hash,pw_salt,pw_iter) VALUES ('a1','old@x.test','${T}','${old.hash}','${old.salt}',${old.iter});
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('old@x.test','a1','${T}')`,
  );
  await refused(passwordSignIn(cfg, { email: 'old@x.test', password: 'Password', ip: IP }), 400, 'account.wrongPassword');
  assert.deepEqual(rows(db, 'SELECT pw_ver FROM accounts'), [{ pw_ver: null }], 'a wrong password upgrades nothing');
  assert.deepEqual(await passwordSignIn(cfg, { email: 'old@x.test', password: 'password', ip: IP }), { accountId: 'a1' });
  const row = rows<{ pw_hash: string; pw_ver: number; pw_iter: number }>(db, 'SELECT pw_hash, pw_ver, pw_iter FROM accounts')[0];
  assert.equal(row.pw_ver, PASSWORD_VERSION);
  assert.equal(row.pw_iter, PBKDF2_ITERATIONS);
  assert.notEqual(row.pw_hash, old.hash);
  assert.deepEqual(
    await passwordSignIn(cfg, { email: 'old@x.test', password: 'password', ip: IP }),
    { accountId: 'a1' },
    'and signs in after',
  );
  await refused(
    passwordSignIn(accountsConfig(db, 'another secret', false, { fetch: breaches().fetch }), {
      email: 'old@x.test',
      password: 'password',
      ip: IP,
    }),
    400,
    'account.wrongPassword',
  );
  // Changing it from an old hash: the current one is checked the old way.
  const o2 = await hashPassword('ancient words', undefined, 1000);
  sql(
    db,
    `INSERT INTO accounts (id,email,created,pw_hash,pw_salt,pw_iter) VALUES ('a2','two@x.test','${T}','${o2.hash}','${o2.salt}',${o2.iter});
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('two@x.test','a2','${T}')`,
  );
  await setPassword(cfg, 'a2', { current: 'ancient words', password: 'violet tundra ferry' }, null);
  assert.deepEqual(rows(db, "SELECT pw_ver FROM accounts WHERE id='a2'"), [{ pw_ver: PASSWORD_VERSION }]);
});

// ---------- images ----------

/** A data: URL of fake image bytes of a type, of about n bytes. */
function image(type: 'webp' | 'jpeg' | 'png', n = 2000): string {
  const head =
    type === 'webp'
      ? [...'RIFF']
          .map(c => c.charCodeAt(0))
          .concat(
            [0, 0, 0, 0],
            [...'WEBPVP8 '].map(c => c.charCodeAt(0)),
          )
      : type === 'jpeg'
        ? [0xff, 0xd8, 0xff, 0xe0]
        : [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const b = new Uint8Array(Math.max(n, head.length + 1));
  b.set(head);
  for (let i = head.length; i < b.length; i++) b[i] = (i * 31) & 255;
  return `data:image/${type};base64,${b64(b)}`;
}

test('images: WebP (or JPEG) only, by their bytes, and not too big', () => {
  assert.equal(cleanImage(image('webp')), image('webp'));
  assert.equal(cleanImage(image('jpeg')), image('jpeg'), 'a browser that cannot encode WebP sends JPEG');
  assert.throws(
    () => cleanImage(image('png')),
    (e: unknown) => e instanceof Refusal && e.key === 'account.imageType',
  );
  assert.throws(
    () => cleanImage(image('jpeg').replace('image/jpeg', 'image/webp')),
    (e: unknown) => e instanceof Refusal && e.key === 'account.imageType',
    'the bytes decide',
  );
  assert.throws(
    () => cleanImage('data:image/svg+xml;base64,PHN2Zz4='),
    (e: unknown) => e instanceof Refusal && e.key === 'account.imageType',
  );
  assert.throws(
    () => cleanImage('https://example.test/me.webp'),
    (e: unknown) => e instanceof Refusal && e.key === 'account.imageType',
  );
  assert.throws(
    () => cleanImage(42),
    (e: unknown) => e instanceof Refusal && e.key === 'account.imageTooBig',
  );
  assert.throws(
    () => cleanImage(image('webp', IMAGE_MAX_BYTES + 1)),
    (e: unknown) => e instanceof Refusal && e.key === 'account.imageTooBig',
  );
  assert.equal(cleanImage(image('webp', IMAGE_MAX_BYTES)).length > 0, true);
});

test('images: 6 per account, the first is the default, removing the default makes the oldest left the default', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId: a } = await signUp(cfg, 'a@x.test');
  const ids: string[] = [];
  for (let i = 0; i < MAX_IMAGES; i++) {
    ids.push(await addImage(db, a, image('webp', 1000 + i)));
    sql(db, `UPDATE account_images SET created='2026-01-0${i + 1}' WHERE id='${ids[i]}'`);
  }
  await refused(addImage(db, a, image('webp')), 409, 'account.tooManyImages');
  let v = await accountImages(db, a, 'potluck', '/api/account/images');
  assert.equal(v.images.length, 6);
  assert.equal(v.default, ids[0]);
  assert.equal(v.used, ids[0]);
  assert.equal(v.images[1].url, `/api/account/images/${encodeURIComponent(ids[1])}`);
  await setDefaultImage(db, a, ids[3]);
  await removeImage(db, a, ids[3]);
  v = await accountImages(db, a, 'potluck', '/x');
  assert.equal(v.default, ids[0], 'the oldest left');
  assert.equal(v.images.length, 5);
  await addImage(db, a, image('webp'));
  for (const id of (await accountImages(db, a, 'potluck', '/x')).images.map(i => i.id)) await removeImage(db, a, id);
  assert.deepEqual(await accountImages(db, a, 'potluck', '/x'), { images: [], default: null, here: null, used: null });
  const first = await addImage(db, a, image('webp'));
  assert.equal((await accountImages(db, a, 'pigeon', '/x')).default, first, 'a new first image is the default again');
});

test('images: each app uses its own choice, else the default; another account cannot touch them', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId: a } = await signUp(cfg, 'a@x.test');
  unwait(db);
  const { accountId: b } = await signUp(cfg, 'b@x.test');
  const one = await addImage(db, a, image('webp', 900)),
    two = await addImage(db, a, image('webp', 1100));
  await chooseAppImage(db, a, 'pigeon', two);
  assert.equal((await accountImages(db, a, 'pigeon', '/x')).used, two);
  assert.equal((await accountImages(db, a, 'pigeon', '/x')).here, two);
  assert.equal((await accountImages(db, a, 'potluck', '/x')).used, one, 'potluck follows the default');
  assert.deepEqual(await appImageIds(db, [a, b], 'pigeon'), { [a]: two });
  assert.deepEqual(await appImageIds(db, [a, b], 'popote'), { [a]: one });
  await setDefaultImage(db, a, two);
  await chooseAppImage(db, a, 'popote', one);
  await chooseAppImage(db, a, 'pigeon', null);
  assert.deepEqual(await appImageIds(db, [a], 'pigeon'), { [a]: two }, 'back to the default');
  assert.deepEqual(await appImageIds(db, [a], 'popote'), { [a]: one });
  await removeImage(db, a, one);
  assert.deepEqual(await appImageIds(db, [a], 'popote'), { [a]: two }, 'a removed choice falls back to the default');
  assert.equal(rows(db, 'SELECT * FROM account_app_images WHERE image_id=?', one).length, 0);
  await refused(setDefaultImage(db, b, two), 404, 'account.imageNotFound');
  await refused(chooseAppImage(db, b, 'pigeon', two), 404, 'account.imageNotFound');
  await refused(removeImage(db, b, two), 404, 'account.imageNotFound');
  await refused(chooseAppImage(db, a, 'nope' as 'pigeon', two), 400, 'account.imageNotFound');
});

test("images: a group member shows their account's image for the app (by confirmed address or old link), served for good", async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId: a } = await signUp(cfg, 'a@x.test');
  const img = await addImage(db, a, image('webp'));
  sql(
    db,
    `INSERT INTO accounts (id,email,created) VALUES ('old',NULL,'${T}');
    INSERT INTO account_images (id,account_id,data,created) VALUES ('oldimg','old','${image('jpeg')}','${T}');
    UPDATE accounts SET image_id='oldimg' WHERE id='old';
    INSERT INTO groups (id,name,created) VALUES ('g1','G','${T}');
    INSERT INTO members (id,group_id,name,email,active,is_admin,account_id,created) VALUES
      ('m1','g1','A','a@x.test',1,1,NULL,'${T}'), ('m2','g1','Kid',NULL,1,0,NULL,'${T}'), ('m3','g1','Old',NULL,1,0,'old','${T}'),
      ('m4','g1','Other','z@x.test',1,0,NULL,'${T}')`,
  );
  assert.deepEqual(await memberImageIds(db, 'g1', 'potluck'), { m1: img, m3: 'oldimg' });
  const res = await serveImage(db, img);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/webp');
  assert.match(res.headers.get('cache-control')!, /max-age=31536000, immutable/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await res.arrayBuffer()).byteLength, 2000);
  assert.equal((await serveImage(db, 'nope')).status, 404);
});

// ---------- signing out everywhere ----------

test("« Sign out of all my devices » ends every session of the account, this one too, and no one else's", async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId: a } = await signUp(cfg, 'a@x.test');
  unwait(db);
  const { accountId: b } = await signUp(cfg, 'b@x.test');
  const mine = await cookieOf(db, a);
  await cookieOf(db, a);
  await cookieOf(db, a);
  const theirs = await cookieOf(db, b);
  const res = await signOutEverywhere(db, req(mine), 'descaps.ca');
  assert.deepEqual(await res.json(), { ok: true, ended: 3 });
  assert.equal(rows(db, 'SELECT * FROM sessions WHERE account_id=?', a).length, 0);
  assert.equal(await sessionAccount(db, req(mine)), null);
  assert.equal((await sessionAccount(db, req(theirs)))!.id, b);
  const cookies = res.headers.getSetCookie();
  assert.ok(
    cookies.some(c => /^pl_session=;.*Max-Age=0.*Domain=descaps\.ca/.test(c)),
    'removed for the whole domain',
  );
  assert.deepEqual(await (await signOutEverywhere(db, req(''), 'descaps.ca')).json(), { ok: true, ended: 0 });
});

// ---------- the handler every app mounts ----------

test('« My account » handler: view, addresses, password, language, images, the image used here, and its routes', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId: a } = await signUp(cfg, 'a@x.test', 'plum kettle orbit');
  const cookie = await cookieOf(db, a),
    sent: string[] = [];
  const call = async (method: string, path: string, body?: object, c = cookie) => {
    const r = await accountApi(
      cfg,
      req(c, 'https://pigeon.descaps.ca/api/account' + path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }),
      {
        app: 'pigeon',
        path,
        imageBase: '/api/account/images',
        domain: 'descaps.ca',
        sendCode: async (purpose, to, code) => {
          sent.push(`${purpose}:${to}:${code}`);
          return { devCode: code };
        },
      },
    );
    return r;
  };
  const view = async (method: string, path: string, body?: object) => (await (await call(method, path, body))!.json()) as AccountPageView;

  assert.equal(await call('GET', '/nothing'), null, 'not one of its routes');
  assert.equal(await call('DELETE', '/emails'), null);
  await refused(call('GET', '', undefined, ''), 401, 'account.signInRequired');
  let v = await view('GET', '');
  assert.deepEqual(
    { emails: v.emails, password: v.password, app: v.app, max: v.maxImages, min: v.passwordMin, lang: v.lang },
    { emails: [{ email: 'a@x.test', primary: true }], password: true, app: 'pigeon', max: 6, min: 12, lang: null },
  );

  v = await view('POST', '/emails', { email: 'two@x.test' });
  assert.deepEqual(v.pending, ['two@x.test']);
  assert.equal(sent.length, 1);
  v = await view('POST', '/emails/confirm', { email: 'two@x.test', code: v.devCode });
  assert.deepEqual(
    v.emails.map(e => e.email),
    ['a@x.test', 'two@x.test'],
  );
  v = await view('POST', '/emails/primary', { email: 'two@x.test' });
  assert.equal(v.emails[0].email, 'two@x.test');
  v = await view('POST', '/emails/remove', { email: 'a@x.test' });
  assert.deepEqual(
    v.emails.map(e => e.email),
    ['two@x.test'],
  );

  await refused(call('POST', '/password', { current: 'plum kettle orbit', password: 'two@x.test 2026' }), 400, 'account.passwordObvious');
  await view('POST', '/password', { current: 'plum kettle orbit', password: 'violet tundra ferry' });
  await passwordSignIn(cfg, { email: 'two@x.test', password: 'violet tundra ferry', ip: IP });

  v = await view('POST', '/lang', { lang: 'de' });
  assert.equal(v.lang, 'de');
  await refused(call('POST', '/lang', { lang: 'xx' }), 400, 'account.langInvalid');
  assert.equal((await view('POST', '/lang', { lang: null })).lang, null);

  v = await view('POST', '/images', { data: image('webp') });
  const first = v.images[0].id;
  v = await view('POST', '/images', { data: image('webp', 3000) });
  // Two images added in the same millisecond keep no order between them: the second is the one that is not the first.
  const second = v.images.find(i => i.id !== first)!.id;
  assert.equal(v.used, first);
  v = await view('POST', '/images/here', { id: second });
  assert.deepEqual([v.here, v.used, v.default], [second, second, first]);
  v = await view('POST', '/images/default', { id: second });
  v = await view('POST', '/images/here', { id: null });
  assert.deepEqual([v.here, v.used], [null, second]);
  const img = await call('GET', '/images/' + first, undefined, '');
  assert.equal(img!.status, 200, 'an image needs no session');
  assert.equal((await call('GET', '/images/%E0%A4%A', undefined, ''))!.status, 404, 'a malformed id is no image');
  v = await view('POST', '/images/remove', { id: first });
  assert.deepEqual(
    v.images.map(i => i.id),
    [second],
  );
  await refused(call('POST', '/images', { data: image('png') }), 415, 'account.imageType');

  const out = await call('POST', '/signout-everywhere');
  assert.deepEqual(await out!.json(), { ok: true, ended: 1 });
  await refused(call('GET', ''), 401, 'account.signInRequired');
});

test('the one-time avatar copy: each member photo becomes an image of its account, once, 6 at most', async () => {
  const script = readFileSync(
    fileURLToPath(import.meta.url).replace(/test\/account-center\.test\.ts$/, 'scripts/avatars-to-accounts.sql'),
    'utf8',
  );
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId: a } = await signUp(cfg, 'a@x.test');
  unwait(db);
  const { accountId: b } = await signUp(cfg, 'b@x.test');
  const p = (n: number) => image('jpeg', 500 + n);
  sql(
    db,
    `INSERT INTO accounts (id,email,created) VALUES ('old',NULL,'${T}');
    INSERT INTO groups (id,name,created) VALUES ('g1','G','${T}'), ('g2','H','${T}'), ('g3','I','${T}');
    INSERT INTO members (id,group_id,name,email,account_id,created,last_seen,avatar) VALUES
      ('m1','g1','A','a@x.test',NULL,'${T}','2026-03-01','${p(1)}'),
      ('m2','g2','A','a@x.test',NULL,'${T}','2026-05-01','${p(2)}'),
      ('m3','g3','A again','a@x.test',NULL,'${T}','2026-01-01','${p(2)}'),
      ('m4','g1','Old',NULL,'old','${T}',NULL,'${p(3)}'),
      ('m5','g1','Emoji','b@x.test',NULL,'${T}',NULL,'🎅'),
      ('m6','g1','Nobody','z@x.test',NULL,'${T}',NULL,'${p(4)}')`,
  );
  for (let i = 0; i < 5; i++) await addImage(db, b, image('webp', 700 + i));
  sql(
    db,
    `INSERT INTO members (id,group_id,name,email,created,avatar) VALUES ('m7','g2','B','b@x.test','${T}','${p(5)}'), ('m8','g3','B','b@x.test','${T}','${p(6)}')`,
  );
  sql(db, script);
  const ofA = rows<{ id: string; data: string }>(db, 'SELECT id, data FROM account_images WHERE account_id=? ORDER BY created, id', a);
  assert.deepEqual(
    ofA.map(r => r.data),
    [p(2), p(1)],
    'one image per distinct photo, the most recent first',
  );
  assert.deepEqual(rows(db, 'SELECT image_id FROM accounts WHERE id=?', a), [{ image_id: ofA[0].id }], 'the most recent is the default');
  assert.equal(rows(db, "SELECT 1 FROM account_images WHERE account_id='old'").length, 1, 'an old link tie counts');
  assert.equal(rows(db, 'SELECT 1 FROM account_images WHERE account_id=?', b).length, 6, 'never more than 6');
  assert.equal(rows(db, 'SELECT 1 FROM account_images WHERE data=?', p(4)).length, 0, 'no account, no copy');
  const before = rows(db, 'SELECT id FROM account_images ORDER BY id');
  sql(db, script);
  assert.deepEqual(rows(db, 'SELECT id FROM account_images ORDER BY id'), before, 'running it again adds nothing');
  assert.equal((await memberImageIds(db, 'g1', 'potluck')).m1, ofA[0].id);
});
