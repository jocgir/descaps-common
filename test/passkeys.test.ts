// Passkeys: adding one from « My account », signing in with it, and everything that must be refused; driven through the
// two handlers every app mounts, with a software authenticator (authenticator.ts) and with answers recorded from Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { memoryD1, rows, sql } from './d1.ts';
import { Authenticator, type Twist } from './authenticator.ts';
import {
  MAX_PASSKEYS,
  NOTICES_PER_DAY,
  PASSKEY_LIMITS,
  PASSKEY_ORIGINS,
  accountApi,
  accountPasskeys,
  accountsConfig,
  passkeyLabel,
  passkeySite,
  sessionAccount,
  setPassword,
  sha256,
  signInApi,
  type AccountPageView,
  type AccountsConfig,
  type Mail,
  type PasskeyCreation,
  type PasskeyRequest,
  type SignedIn,
} from '../accounts/index.ts';
import { LIMITS } from '../accounts/codes.ts';
import { APP_IDS, descapsApp } from '../apps/index.ts';
import { LANGS } from '../i18n/index.ts';
import { Refusal } from '../groups/index.ts';

const root = fileURLToPath(import.meta.url).replace(/test\/[^/]*$/, '');
const noBreach: typeof fetch = async () => new Response('');
const POTLUCK = 'https://potluck.descaps.ca';

/** A browser on an app: its cookie, its calls to the two handlers, the emails sent. */
function browser(cfg: AccountsConfig, origin = POTLUCK, ip = '10.0.0.1') {
  const b = {
    cookie: '',
    codes: [] as string[],
    notices: [] as { to: string; mail: Mail }[],
    ip,
    async call<T>(url: string, body: unknown = {}, method = 'POST'): Promise<T> {
      const req = new Request(origin + url, {
        method,
        headers: { cookie: b.cookie, 'content-type': 'application/json', 'accept-language': 'en' },
        ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
      });
      const sendCode = async (_p: string, _to: string, code: string) => {
        b.codes.push(code);
        return {};
      };
      try {
        const res = url.startsWith('/api/auth')
          ? await signInApi(cfg, req, { path: url.slice('/api/auth'.length), domain: 'descaps.ca', ip: b.ip, sendCode })
          : await accountApi(cfg, req, {
              app: 'potluck',
              path: url.slice('/api/account'.length),
              domain: 'descaps.ca',
              imageBase: '/api/account/images',
              ip: b.ip,
              sendCode,
              sendNotice: async (to, mail) => b.notices.push({ to, mail }),
            });
        if (!res) throw new Error('404 ' + url);
        for (const c of res.headers.getSetCookie()) {
          const m = /^pl_session=([^;]*)/.exec(c);
          if (m?.[1]) b.cookie = `pl_session=${m[1]}`;
        }
        return (await res.json()) as T;
      } catch (e) {
        throw e instanceof Refusal ? new Error(e.key) : e;
      }
    },
    async signIn(email: string, password?: string): Promise<SignedIn> {
      await b.call('/api/auth/start', { email });
      return b.call<SignedIn>('/api/auth/code', { email, code: b.codes.at(-1), password });
    },
    view: () => b.call<AccountPageView>('/api/account', undefined, 'GET'),
    async add(a: Authenticator, name = 'iPhone', t: Twist = {}): Promise<AccountPageView> {
      const o = await b.call<PasskeyCreation>('/api/account/passkeys/options');
      return b.call('/api/account/passkeys/add', { response: await a.create(o, t), name });
    },
    async use(a: Authenticator, t: Twist = {}, key = a.passkeys[0]): Promise<SignedIn> {
      const o = await b.call<PasskeyRequest>('/api/auth/passkey-start');
      return b.call('/api/auth/passkey', { response: await a.get(o, t, key) });
    },
    account: async () => sessionAccount(cfg.db, new Request(origin, { headers: { cookie: b.cookie } })),
  };
  return b;
}
function setup() {
  const db = memoryD1(),
    cfg = accountsConfig(db, 's', false, { fetch: noBreach });
  return { db, cfg, b: browser(cfg), a: new Authenticator(POTLUCK) };
}
/** The 30 seconds between two codes, passed. */
const wait = (db: D1Database) => sql(db, 'UPDATE account_codes SET last_sent=0');

test('a passkey is added from « My account », then signs in without an address, in every app', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  assert.deepEqual((await b.view()).passkeys, []);
  const v = await b.add(a, '  My\n iPhone ');
  assert.equal(v.passkeysHere, true);
  assert.deepEqual(
    v.passkeys.map(k => [k.id, k.name, k.used]),
    [[a.passkeys[0].id, 'My iPhone', null]],
  );
  // Another browser, another app: the same passkey (rp.id descaps.ca), the page naming its own address.
  const other = browser(cfg, 'https://pigeon.descaps.ca');
  const r = await other.use(a, { origin: 'https://pigeon.descaps.ca' });
  assert.deepEqual(r, { ok: true, created: false, email: 'jo@x.test' });
  assert.equal((await other.account())?.id, (await b.account())?.id);
  assert.ok((await accountPasskeys(db, (await b.account())!.id))[0].used, 'the last use is kept');
  assert.equal(rows(db, 'SELECT * FROM passkey_challenges').length, 0, 'no challenge is left');
});

test('what the browser is asked: a discoverable passkey, the person verified, no attestation, nothing on an account', async () => {
  const { b, a } = setup();
  const get = await b.call<PasskeyRequest>('/api/auth/passkey-start');
  assert.deepEqual(
    { ...get, challenge: '' },
    { challenge: '', rpId: 'descaps.ca', allowCredentials: [], userVerification: 'required', timeout: 600000 },
  );
  assert.equal(Buffer.from(get.challenge, 'base64url').length, 32);
  assert.notEqual((await b.call<PasskeyRequest>('/api/auth/passkey-start')).challenge, get.challenge);
  await b.signIn('jo@x.test');
  await b.add(a);
  const o = await b.call<PasskeyCreation>('/api/account/passkeys/options');
  const id = (await b.account())!.id;
  assert.deepEqual(o.rp, { id: 'descaps.ca', name: 'DesCaps – Sign-in' });
  const name = 'DesCaps – Sign-in · jo@x.test';
  assert.deepEqual(o.user, { id: Buffer.from('signin:' + id).toString('base64url'), name, displayName: name });
  assert.deepEqual(o.authenticatorSelection, { residentKey: 'required', requireResidentKey: true, userVerification: 'required' });
  assert.equal(o.attestation, 'none');
  assert.deepEqual(o.excludeCredentials, [{ type: 'public-key', id: a.passkeys[0].id, transports: ['internal', 'hybrid'] }]);
});

test('the name in a password manager: in the person’s language, with the address; what a passkey answers with never changes', async () => {
  const { db, b, a } = setup();
  await b.signIn('jo@x.test');
  // Made before the names changed (« descaps.ca », the bare address): only the names differ.
  const o = await b.call<PasskeyCreation>('/api/account/passkeys/options');
  const old = { ...o, rp: { ...o.rp, name: 'descaps.ca' }, user: { ...o.user, name: 'jo@x.test', displayName: 'jo@x.test' } };
  await b.call('/api/account/passkeys/add', { response: await a.create(old), name: 'iPhone' });
  sql(db, "UPDATE accounts SET lang='fr'");
  const v = await b.view();
  assert.deepEqual(v.passkeyIdentity, {
    label: 'DesCaps – Connexion',
    id: a.passkeys[0].user,
    name: 'DesCaps – Connexion · jo@x.test',
    displayName: 'DesCaps – Connexion · jo@x.test',
  });
  assert.equal((await b.call<PasskeyCreation>('/api/account/passkeys/options')).rp.name, 'DesCaps – Connexion');
  assert.equal((await b.use(a)).email, 'jo@x.test');
  const labels = LANGS.map(passkeyLabel);
  assert.ok(labels.every(l => /^DesCaps – ./.test(l)));
});

test('a new passkey is called after what keeps it, never after one device when it may be on several', async () => {
  const { b } = setup();
  await b.signIn('jo@x.test');
  const add = async (t: Twist, device: unknown = 'iPhone') => {
    const o = await b.call<PasskeyCreation>('/api/account/passkeys/options');
    const a = new Authenticator(POTLUCK);
    const v = await b.call<AccountPageView>('/api/account/passkeys/add', { response: await a.create(o, t), device });
    assert.equal(v.addedPasskey!.id, a.passkeys[0].id);
    return [v.passkeys.find(k => k.id === v.addedPasskey!.id)!.name, v.addedPasskey!.synced];
  };
  const onePassword = 'bada5566-a7aa-401f-bd96-45619a55120d';
  assert.deepEqual(await add({ syncable: true, synced: true, aaguid: onePassword }), ['1Password', true]);
  assert.deepEqual(await add({ syncable: true, aaguid: onePassword }), ['1Password', null], 'not synced yet: nothing is said');
  assert.deepEqual(await add({ syncable: true, synced: true }), ['Passkey', true], 'an unknown manager');
  assert.deepEqual(await add({}), ['iPhone', false], 'it cannot leave the device');
  assert.deepEqual(await add({ attachment: 'cross-platform' }), ['Passkey', false], 'a security key is not this device');
  assert.equal((await b.view()).addedPasskey, undefined);
});

test('a challenge works once, for its purpose and its account, before it expires', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  await b.add(a);
  const start = () => b.call<PasskeyRequest>('/api/auth/passkey-start');
  const send = (response: unknown) => b.call('/api/auth/passkey', { response });
  const answer = await a.get(await start());
  await send(answer);
  await assert.rejects(send(answer), /account\.passkeyExpired/, 'replayed');
  // The same answer sent twice at once.
  const twice = await a.get(await start());
  const both = await Promise.allSettled([send(twice), send(twice)]);
  assert.deepEqual(both.map(r => r.status).sort(), ['fulfilled', 'rejected']);
  // A wrong answer uses the challenge up too.
  const o = await start();
  await assert.rejects(send(await a.get(o, { verified: false })), /account\.passkeyRefused/);
  await assert.rejects(send(await a.get(o)), /account\.passkeyExpired/);
  const late = await start();
  sql(db, `UPDATE passkey_challenges SET expires=${Date.now() - 1}`);
  await assert.rejects(send(await a.get(late)), /account\.passkeyExpired/);
  assert.equal(rows(db, 'SELECT * FROM passkey_challenges').length, 1);
  await start();
  assert.equal(rows(db, 'SELECT * FROM passkey_challenges').length, 1, 'expired ones are swept');
  // One made up, one to add a passkey used to sign in, and the other way round.
  await assert.rejects(send(await a.get({ ...late, challenge: 'made-up' })), /account\.passkeyExpired/);
  const add = await b.call<PasskeyCreation>('/api/account/passkeys/options');
  await assert.rejects(send(await a.get({ ...late, challenge: add.challenge })), /account\.passkeyExpired/);
  const signin = await start();
  await assert.rejects(
    b.call('/api/account/passkeys/add', { response: await a.create({ ...add, challenge: signin.challenge }) }),
    /account\.passkeyExpired/,
  );
  // One given to another account.
  const eve = browser(cfg);
  await eve.signIn('eve@x.test');
  await assert.rejects(eve.call('/api/account/passkeys/add', { response: await a.create(add) }), /account\.passkeyExpired/);
});

test('wrong answers are refused, all in the same words, and open nothing', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  await b.add(a);
  const eve = browser(cfg),
    hers = new Authenticator(POTLUCK);
  await eve.signIn('eve@x.test');
  await eve.add(hers);
  const guest = browser(cfg);
  const sessions = rows(db, 'SELECT hash FROM sessions').length;
  const twists: Record<string, Twist> = {
    'another site': { origin: 'https://evil.test' },
    'another site of the domain': { origin: 'https://blog.descaps.ca' },
    'a preview on pages.dev': { origin: 'https://potluck.pages.dev' },
    'another app than the one asked': { origin: 'https://pigeon.descaps.ca' },
    'plain http': { origin: 'http://potluck.descaps.ca' },
    'the address as the start of another': { origin: POTLUCK + '.evil.test' },
    'another rp.id': { rpId: 'pissenlit.descaps.ca' },
    'nobody verified': { verified: false },
    'nobody present': { present: false, verified: false },
    "in another site's frame": { crossOrigin: true },
    'an answer to making a passkey': { type: 'webauthn.create' },
    "someone else's passkey id": { id: hers.passkeys[0].id, userHandle: hers.passkeys[0].user },
    "someone else's user handle": { userHandle: hers.passkeys[0].user },
    'no user handle': { userHandle: '' },
    'an unknown passkey': { id: 'AAAAAAAAAAAAAAAAAAAAAAAAAAA' },
  };
  for (const [what, t] of Object.entries(twists)) await assert.rejects(guest.use(a, t), /account\.passkeyRefused/, what);
  // A changed signature.
  const o = await guest.call<PasskeyRequest>('/api/auth/passkey-start');
  const r = await a.get(o),
    s = Buffer.from(r.response.signature, 'base64url');
  s[s.length - 1] ^= 1;
  r.response.signature = s.toString('base64url');
  await assert.rejects(guest.call('/api/auth/passkey', { response: r }), /account\.passkeyRefused/);
  for (const response of [undefined, null, 'x', {}, { response: {} }, { id: {}, response: { clientDataJSON: 'e30' } }])
    await assert.rejects(guest.call('/api/auth/passkey', { response }), /account\.passkeyRefused/);
  assert.equal(guest.cookie, '');
  assert.equal(rows(db, 'SELECT hash FROM sessions').length, sessions);
  await guest.use(a);
  assert.ok(await guest.account(), 'the right one still works');
});

test('a passkey is not added from a wrong answer, nor when it is already on an account', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  const wrong: [string, Twist][] = [
    ['another site', { origin: 'https://blog.descaps.ca' }],
    ['another rp.id', { rpId: 'pissenlit.descaps.ca' }],
    ['nobody verified', { verified: false }],
    ['an answer to signing in', { type: 'webauthn.get' }],
    ['an attestation with a certificate', { fmt: 'packed', attStmt: new Map([['x5c', [new Uint8Array(3)]]]) }],
    ['an attestation of another kind', { fmt: 'fido-u2f' }],
  ];
  for (const [what, t] of wrong) await assert.rejects(b.add(a, 'x', t), /account\.passkeyNotAdded/, what);
  await assert.rejects(b.add(a, 'x', { crossOrigin: true }), /account\.passkeyRefused/);
  assert.deepEqual((await b.view()).passkeys, []);
  assert.deepEqual(b.notices, [], 'and nobody is told of one');
  const good = new Authenticator(POTLUCK);
  await b.add(good);
  // Somebody else claims the same passkey id with their own key: it stays its owner's.
  const eve = browser(cfg);
  await eve.signIn('eve@x.test');
  await assert.rejects(eve.add(new Authenticator(POTLUCK), 'x', { id: good.passkeys[0].id }), /account\.passkeyNotAdded/);
  assert.equal(rows(db, 'SELECT * FROM account_passkeys').length, 1);
  assert.equal((await browser(cfg).use(good)).email, 'jo@x.test');
});

test('signature counters: a security key must count up; a synced passkey always says 0', async () => {
  const { db, cfg, b } = setup();
  await b.signIn('jo@x.test');
  const key = new Authenticator(POTLUCK, true);
  await b.add(key, 'Security key');
  await browser(cfg).use(key);
  assert.deepEqual(rows(db, 'SELECT counter FROM account_passkeys'), [{ counter: 2 }]);
  await assert.rejects(browser(cfg).use(key, { counter: 2 }), /account\.passkeyRefused/, 'the same count: a copy');
  await assert.rejects(browser(cfg).use(key, { counter: 1 }), /account\.passkeyRefused/);
  await browser(cfg).use(key, { counter: 9 });
  const synced = new Authenticator(POTLUCK);
  await b.add(synced, 'iPhone');
  for (let i = 0; i < 3; i++) await browser(cfg).use(synced);
});

test('a removed passkey signs in no more; the account still signs in by code, and every passkey can go', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  await b.add(a);
  const id = a.passkeys[0].id;
  // Nobody else can rename or remove it.
  const eve = browser(cfg);
  await eve.signIn('eve@x.test');
  await assert.rejects(eve.call('/api/account/passkeys/remove', { id }), /account\.passkeyNotFound/);
  await assert.rejects(eve.call('/api/account/passkeys/rename', { id, name: 'Mine' }), /account\.passkeyNotFound/);
  const v = await b.call<AccountPageView>('/api/account/passkeys/rename', { id, name: ' Old  phone ' });
  assert.equal(v.passkeys[0].name, 'Old phone');
  await assert.rejects(b.call('/api/account/passkeys/rename', { id, name: ' \n ' }), /account\.passkeyNameRequired/);
  assert.deepEqual((await b.call<AccountPageView>('/api/account/passkeys/remove', { id })).passkeys, []);
  await assert.rejects(browser(cfg).use(a), /account\.passkeyRefused/);
  assert.ok(await b.account(), 'the open session stays');
  wait(db);
  const again = browser(cfg);
  assert.equal((await again.signIn('jo@x.test')).created, false);
});

test('codes and passwords keep working beside a passkey, whatever its state', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  await b.add(a);
  wait(db);
  const c = browser(cfg);
  assert.equal((await c.signIn('jo@x.test')).ok, true, 'by code, with a passkey on the account');
  await setPassword(cfg, (await b.account())!.id, { password: 'plum kettle orbit' }, null);
  assert.deepEqual(await browser(cfg).call('/api/auth/start', { email: 'jo@x.test' }), { method: 'password' });
  assert.equal((await browser(cfg).call<SignedIn>('/api/auth/password', { email: 'jo@x.test', password: 'plum kettle orbit' })).ok, true);
  await browser(cfg).use(a); // a password changed does not touch the passkeys
});

test('« Sign out of all my devices » ends the sessions a passkey opened; the passkey stays, until removed', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  await b.add(a);
  const other = browser(cfg);
  await other.use(a);
  await b.call('/api/account/signout-everywhere');
  assert.equal(await other.account(), null);
  assert.equal(rows(db, 'SELECT * FROM sessions').length, 0);
  await other.use(a);
  assert.ok(await other.account());
});

test('an account removed takes its passkeys with it', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  await b.add(a);
  sql(db, "DELETE FROM accounts WHERE email='jo@x.test'");
  assert.deepEqual(rows(db, 'SELECT * FROM account_passkeys'), []);
  await assert.rejects(browser(cfg).use(a), /account\.passkeyRefused/);
});

test('adding needs a session and a confirmed address, the way back in', async () => {
  const { db, cfg, b } = setup();
  for (const p of ['options', 'add', 'rename', 'remove', 'offered'])
    await assert.rejects(b.call('/api/account/passkeys/' + p), /account\.signInRequired/, p);
  // An old account, made by a member link, without an address.
  await b.signIn('old@x.test');
  sql(db, 'DELETE FROM account_emails');
  sql(db, 'UPDATE accounts SET email=NULL');
  await assert.rejects(b.call('/api/account/passkeys/options'), /account\.confirmedEmailRequired/);
  assert.equal(cfg.dev, false);
});

test('an email tells the primary address and the oldest one that a passkey was added, without the name its maker chose', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  const id = (await b.account())!.id;
  sql(
    db,
    `INSERT INTO account_emails (email,account_id,confirmed) VALUES ('jo2@x.test','${id}','2999-01-01'), ('jo3@x.test','${id}','2999-01-02')`,
  );
  await b.add(a, 'Click http://evil.test');
  assert.deepEqual(
    b.notices.map(n => n.to),
    ['jo@x.test', 'jo2@x.test'],
  );
  const { mail } = b.notices[0];
  assert.equal(mail.subject, 'A passkey was added to your account');
  assert.match(mail.text, /from Potluck \(potluck\.descaps\.ca\)/);
  assert.ok(!mail.text.includes('evil') && !mail.html.includes('evil'));
  // In the account's language; a failure to send does not undo the passkey (without a mail key here, the default fails).
  sql(db, "UPDATE accounts SET lang='fr'");
  const o = await b.call<PasskeyCreation>('/api/account/passkeys/options');
  const second = new Authenticator(POTLUCK);
  const res = await accountApi(cfg, new Request(POTLUCK + '/api/account/passkeys/add', { method: 'POST', headers: { cookie: b.cookie } }), {
    app: 'potluck',
    path: '/passkeys/add',
    body: { response: await second.create(o), name: 'Mac' },
    imageBase: '/',
    sendCode: async () => ({}),
  });
  assert.equal(((await res!.json()) as AccountPageView).passkeys.length, 2);
  await b.add(new Authenticator(POTLUCK));
  assert.equal(b.notices.at(-1)!.mail.subject, "Une clé d'accès a été ajoutée à votre compte");
});

test('limits: 10 passkeys, wrong answers and challenges per IP address, additions per account', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  const pending = await b.call<PasskeyCreation>('/api/account/passkeys/options');
  await b.add(a);
  const nextDay = () => sql(db, "DELETE FROM throttle WHERE key LIKE 'pkday:%' OR key='day:pkmail'");
  for (let i = 1; i < MAX_PASSKEYS; i++) {
    nextDay();
    await b.add(new Authenticator(POTLUCK));
  }
  nextDay();
  await assert.rejects(b.call('/api/account/passkeys/options'), /account\.tooManyPasskeys/);
  await assert.rejects(
    b.call('/api/account/passkeys/add', { response: await new Authenticator(POTLUCK).create(pending) }),
    /account\.passkeyNotAdded/,
    'a challenge asked for before does not go past the limit',
  );
  sql(db, 'DELETE FROM account_passkeys WHERE rowid>1');
  for (let i = MAX_PASSKEYS + 1; i < PASSKEY_LIMITS.addPerAccount; i++) await b.call('/api/account/passkeys/options');
  await assert.rejects(b.call('/api/account/passkeys/options'), /account\.tooManyPasskeyTries/);

  const guest = browser(cfg, POTLUCK, '10.0.0.9');
  for (let i = 0; i < 3; i++) await guest.use(a);
  assert.deepEqual(rows(db, "SELECT n FROM throttle WHERE key='pk:10.0.0.9'"), [{ n: 0 }], 'right answers do not count');
  for (let i = 0; i < PASSKEY_LIMITS.wrongPerIp; i++) await assert.rejects(guest.use(a, { verified: false }), /account\.passkeyRefused/);
  await assert.rejects(guest.use(a), /account\.tooManyPasskeyTries/);
  await browser(cfg, POTLUCK, '10.0.0.8').use(a); // others are not held back
  sql(db, `UPDATE throttle SET n=${PASSKEY_LIMITS.startPerIp} WHERE key='pkstart:10.0.0.9'`);
  await assert.rejects(guest.call('/api/auth/passkey-start'), /account\.tooManyPasskeyTries/);
});

test('added passkeys never use up the codes’ emails, and none is added that nobody can be told of', async () => {
  const { db, b } = setup();
  await b.signIn('jo@x.test');
  const id = (await b.account())!.id;
  const names = () => rows(db, 'SELECT id FROM account_passkeys').length;
  const addThenRemove = async () => {
    const v = await b.add(new Authenticator(POTLUCK));
    await b.call('/api/account/passkeys/remove', { id: v.passkeys[0].id });
  };
  for (let i = 0; i < PASSKEY_LIMITS.addedPerDay; i++) await addThenRemove();
  await assert.rejects(addThenRemove(), /account\.tooManyPasskeyTries/);
  sql(db, "DELETE FROM throttle WHERE key LIKE 'pkday:%'");
  // Two addresses and room for one email only: refused before the device is asked, and again if asked for earlier.
  sql(db, `INSERT INTO account_emails (email,account_id,confirmed) VALUES ('jo2@x.test','${id}','2999-01-01')`);
  const early = await b.call<PasskeyCreation>('/api/account/passkeys/options');
  const told = b.notices.length;
  for (const [key, n] of [
    ['day:pkmail', NOTICES_PER_DAY - 1],
    ['day:app', LIMITS.perDay - 1],
  ] as const) {
    sql(db, `INSERT OR REPLACE INTO throttle (key,n,start) VALUES ('${key}',${n},${Date.now()})`);
    await assert.rejects(b.call('/api/account/passkeys/options'), /account\.tooManyMailsToday/);
    if (key === 'day:pkmail')
      await assert.rejects(
        b.call('/api/account/passkeys/add', { response: await new Authenticator(POTLUCK).create(early) }),
        /account\.tooManyMailsToday/,
      );
    sql(db, `DELETE FROM throttle WHERE key='${key}'`);
  }
  assert.deepEqual([names(), b.notices.length], [0, told]);
});

test('the emails running out at the very moment a passkey is added take it back; a refused one does not count', async () => {
  const { db, cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  const o = await b.call<PasskeyCreation>('/api/account/passkeys/options');
  const add = (response: unknown) =>
    accountApi(cfg, new Request(POTLUCK + '/api/account/passkeys/add', { method: 'POST', headers: { cookie: b.cookie } }), {
      app: 'potluck',
      path: '/passkeys/add',
      body: { response, name: 'x' },
      imageBase: '/',
      sendCode: async () => ({}),
      sendNotice: async () => {
        throw new Refusal(429, 'account.tooManyMailsToday');
      },
    });
  const count = () => rows(db, "SELECT SUM(n) n FROM throttle WHERE key LIKE 'pkday:%' OR key='day:pkmail'")[0].n;
  await assert.rejects(add(await a.create(o)), (e: unknown) => e instanceof Refusal && e.key === 'account.tooManyMailsToday');
  assert.equal(rows(db, 'SELECT id FROM account_passkeys').length, 0);
  // Already registered: refused, and not counted.
  await b.add(a);
  const before = count();
  const again = await b.call<PasskeyCreation>('/api/account/passkeys/options');
  await assert.rejects(
    b.call('/api/account/passkeys/add', { response: await new Authenticator(POTLUCK).create(again, { id: a.passkeys.at(-1)!.id }) }),
    /account\.passkeyNotAdded/,
  );
  assert.equal(count(), before);
});

test('a request from another site’s page is refused, by both handlers; the app’s own pages and other programs pass', async () => {
  const { cfg, b, a } = setup();
  await b.signIn('jo@x.test');
  await b.add(a);
  const o = await b.call<PasskeyRequest>('/api/auth/passkey-start');
  const body = JSON.stringify({ response: await a.get(o) });
  const send = (headers: Record<string, string>, c = cfg) =>
    signInApi(c, new Request(POTLUCK + '/api/auth/passkey', { method: 'POST', headers, body }), {
      path: '/passkey',
      sendCode: async () => ({}),
    });
  const refused = (e: unknown) => e instanceof Refusal && e.status === 403;
  // A form another site sends: the attacker's own passkey, the victim's browser.
  await assert.rejects(send({ 'content-type': 'text/plain', origin: 'https://evil.test' }), refused);
  await assert.rejects(send({ origin: 'https://evil.test', 'sec-fetch-site': 'cross-site' }), refused);
  await assert.rejects(send({ origin: 'https://pigeon.descaps.ca', 'sec-fetch-site': 'same-site' }), refused);
  await assert.rejects(send({ origin: 'null' }), refused);
  const account = (headers: Record<string, string>) =>
    accountApi(cfg, new Request(POTLUCK + '/api/account/passkeys/offered', { method: 'POST', headers: { cookie: b.cookie, ...headers } }), {
      app: 'potluck',
      path: '/passkeys/offered',
      imageBase: '/',
      sendCode: async () => ({}),
    });
  await assert.rejects(account({ origin: 'https://pigeon.descaps.ca' }), refused);
  assert.equal((await account({ origin: POTLUCK, 'sec-fetch-site': 'same-origin' }))!.status, 200);
  // The challenge was not used up by the refused ones.
  assert.equal((await send({ origin: POTLUCK, 'sec-fetch-site': 'same-origin' }))!.status, 200);
});

test('ids and names that are not texts are refused, not crashed on', async () => {
  const { b, a } = setup();
  await b.signIn('jo@x.test');
  await b.add(a);
  const odd = { toString: 1, valueOf: 1 };
  await assert.rejects(b.call('/api/auth/start', { email: odd }), /account\./);
  await assert.rejects(b.call('/api/account/passkeys/rename', { id: odd, name: 'x' }), /account\.passkeyNotFound/);
  await assert.rejects(b.call('/api/account/passkeys/rename', { id: a.passkeys[0].id, name: odd }), /account\.passkeyNameRequired/);
  await assert.rejects(b.call('/api/account/passkeys/remove', { id: odd }), /account\.passkeyNotFound/);
  const o = await b.call<PasskeyRequest>('/api/auth/passkey-start');
  await assert.rejects(b.call('/api/auth/passkey', { response: { ...(await a.get(o)), id: odd } }), /account\.passkeyRefused/);
});

test('signing in by code still works when the passkeys’ tables are missing: nothing is offered', async () => {
  const { db, b } = setup();
  await b.signIn('jo@x.test');
  sql(db, 'DROP TABLE account_passkeys');
  await wait(db);
  assert.deepEqual(await b.signIn('jo@x.test'), { ok: true, created: false });
});

test('where passkeys work: the exact addresses of the apps, and localhost on a local run only, with its own rp.id', async () => {
  for (const id of APP_IDS)
    for (const lang of LANGS) assert.ok(PASSKEY_ORIGINS.includes(new URL(descapsApp(id, lang).url).origin), `${id} in ${lang}`);
  assert.ok(PASSKEY_ORIGINS.every(o => /^https:\/\/[a-z-]+\.descaps\.ca$/.test(o)));
  assert.deepEqual(passkeySite('http://localhost:8788/x', true), { rpId: 'localhost', origin: 'http://localhost:8788' });
  for (const url of [
    'http://localhost:8788',
    'https://potluck.pages.dev',
    'https://descaps.ca',
    'https://x.potluck.descaps.ca',
    'http://potluck.descaps.ca',
  ])
    assert.equal(passkeySite(url, false), null, url);
  assert.equal(passkeySite('http://localhost.evil.test', true), null);
  const { db, cfg } = setup();
  const preview = browser(cfg, 'https://abc.potluck.pages.dev');
  await assert.rejects(preview.call('/api/auth/passkey-start'), /account\.passkeyUnavailable/);
  assert.equal((await preview.signIn('p@x.test')).offerPasskey, undefined);
  assert.equal((await preview.view()).passkeysHere, false);
  await assert.rejects(preview.call('/api/account/passkeys/options'), /account\.passkeyUnavailable/);
  const local = browser(accountsConfig(db, 's', true, { fetch: noBreach }), 'http://localhost:8788'),
    a = new Authenticator('http://localhost:8788');
  await local.signIn('l@x.test');
  await local.add(a);
  await local.use(a);
  await assert.rejects(browser(cfg).use(a, { origin: POTLUCK, rpId: 'localhost' }), /account\.passkeyRefused/);
});

test('a passkey is offered after a sign-in by code, once per account, never to one that has one', async () => {
  const { db, cfg, b, a } = setup();
  assert.deepEqual(await b.signIn('jo@x.test'), { ok: true, created: true }, 'not to a new account');
  wait(db);
  const again = browser(cfg);
  assert.equal((await again.signIn('jo@x.test')).offerPasskey, true);
  wait(db);
  assert.equal((await again.signIn('jo@x.test')).offerPasskey, true, 'until the page says it was shown');
  assert.deepEqual(await again.call('/api/account/passkeys/offered'), { ok: true, label: 'DesCaps – Sign-in' });
  wait(db);
  assert.equal((await again.signIn('jo@x.test')).offerPasskey, undefined);
  const c = browser(cfg, POTLUCK, '10.0.0.2');
  await c.signIn('k@x.test');
  await c.add(a);
  wait(db);
  assert.equal((await c.signIn('k@x.test')).offerPasskey, undefined);
});

test('migration 0004 on a database that has data: nothing is lost, and it ends as schema.sql', () => {
  const old = new DatabaseSync(':memory:');
  // The schema before 2.11.0: schema.sql without what the migration adds.
  const before = readFileSync(root + 'schema.sql', 'utf8')
    .replace(/,( *-- the default image[^\n]*)\n\s*passkey_asked TEXT[^\n]*\n\s*birth_date TEXT[^\n]*/, '$1')
    .replace(/CREATE TABLE IF NOT EXISTS (account_passkeys|passkey_challenges)[\s\S]*?\n\);\nCREATE INDEX[^\n]*\n/g, '');
  assert.ok(!/birth_date|passkey_asked|account_passkeys \(|passkey_challenges \(/.test(before));
  old.exec(before);
  const T = '2026-12-01T00:00:00.000Z';
  old.exec(`INSERT INTO accounts (id,email,created,lang,pw_hash,pw_salt,pw_iter,pw_ver,image_id) VALUES
      ('a1','one@x.test','${T}','fr','h','s',100000,1,'i1'), ('a2',NULL,'${T}',NULL,NULL,NULL,NULL,NULL,NULL);
    INSERT INTO account_emails VALUES ('one@x.test','a1','${T}');
    INSERT INTO sessions VALUES ('h1','a1','${T}','${T}',NULL);`);
  const dump = () =>
    ['accounts', 'account_emails', 'sessions'].map(t =>
      old
        .prepare(`SELECT * FROM ${t}`)
        .all()
        .map(r => ({ ...r })),
    );
  const was = dump();
  old.exec(readFileSync(root + 'migrations/0004-passkeys.sql', 'utf8'));
  const [accounts, ...rest] = dump();
  assert.deepEqual(
    accounts,
    was[0].map(r => ({ ...r, passkey_asked: null })),
  );
  assert.deepEqual(rest, was.slice(1));
  old.exec(readFileSync(root + 'migrations/0005-birth-date.sql', 'utf8')); // what came after, for schema.sql's sake
  const fresh = memoryD1();
  for (const t of ['accounts', 'account_passkeys', 'passkey_challenges'])
    for (const q of [`pragma_table_info('${t}')`, `pragma_index_list('${t}')`, `pragma_foreign_key_list('${t}')`])
      assert.deepEqual(
        old
          .prepare(`SELECT * FROM ${q}`)
          .all()
          .map(r => ({ ...r })),
        rows(fresh, `SELECT * FROM ${q}`),
        q,
      );
  assert.throws(() => old.exec(readFileSync(root + 'migrations/0004-passkeys.sql', 'utf8')), /duplicate column/, 'run once');
});

// Answers of Chrome's virtual authenticator on https://potluck.descaps.ca (test/fixtures/passkeys.json).
const recorded = root + 'test/fixtures/passkeys.json';
test('fixed vectors recorded from Chrome: ES256 and RS256, added then used', { skip: !existsSync(recorded) }, async () => {
  const vectors = JSON.parse(readFileSync(recorded, 'utf8')) as {
    name: string;
    account: string;
    create: { challenge: string };
    get: { challenge: string };
  }[];
  assert.ok(vectors.length);
  for (const v of vectors) {
    const { db, b, cfg } = setup();
    sql(db, `INSERT INTO accounts (id,email,created) VALUES ('${v.account}','v@x.test','2026-01-01')`);
    sql(db, `INSERT INTO account_emails VALUES ('v@x.test','${v.account}','2026-01-01')`);
    sql(db, `INSERT INTO sessions VALUES ('${await sha256('tok')}','${v.account}','2026-01-01','2999-01-01',NULL)`);
    b.cookie = 'pl_session=tok';
    const plant = async (challenge: string, purpose: string, account: string | null) =>
      db
        .prepare('INSERT INTO passkey_challenges VALUES (?,?,?,?)')
        .bind(await sha256(challenge), purpose, account, Date.now() + 60000)
        .run();
    await plant(v.create.challenge, 'add', v.account);
    await b.call('/api/account/passkeys/add', { response: v.create, name: v.name });
    await plant(v.get.challenge, 'signin', null);
    assert.equal((await browser(cfg).call<SignedIn>('/api/auth/passkey', { response: v.get })).email, 'v@x.test', v.name);
  }
});
