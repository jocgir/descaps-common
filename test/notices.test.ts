// What protects an account's owner from someone who got hold of a session: a change of address is told to the addresses of
// before, and resetting a forgotten password removes the passkeys. Driven through the two handlers every app mounts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryD1, rows, sql } from './d1.ts';
import { Authenticator } from './authenticator.ts';
import {
  ADDRESS_LIMITS,
  LIMITS,
  NOTICES_PER_DAY,
  accountApi,
  accountsConfig,
  addressMail,
  finishAddPasskey,
  signInApi,
  type Mail,
  type PasskeyCreation,
  type PasskeyRequest,
} from '../accounts/index.ts';
import { LANGS } from '../i18n/index.ts';
import { Refusal } from '../groups/index.ts';

const POTLUCK = 'https://potluck.descaps.ca';
function setup(dev = false) {
  const db = memoryD1(),
    cfg = accountsConfig(db, 's', dev, { fetch: async () => new Response('') });
  const p = {
    cookie: '',
    code: '',
    notices: [] as { to: string; mail: Mail }[],
    cfg,
    fail: null as Error | null,
    meanwhile: null as (() => void) | null,
    async call<T>(url: string, body: unknown = {}): Promise<T> {
      const req = new Request(POTLUCK + url, {
        method: 'POST',
        headers: { cookie: p.cookie, 'content-type': 'application/json', 'accept-language': 'en' },
        body: JSON.stringify(body),
      });
      const sendCode = async (_p: string, _to: string, code: string) => {
        p.code = code;
        return {};
      };
      const sendNotice = async (to: string, mail: Mail) => {
        if (p.fail) throw p.fail;
        p.meanwhile?.();
        p.notices.push({ to, mail });
      };
      try {
        const res = url.startsWith('/api/auth')
          ? await signInApi(cfg, req, { path: url.slice(9), ip: '10.0.0.1', sendCode })
          : await accountApi(cfg, req, { app: 'potluck', path: url.slice(12), imageBase: '/i', ip: '10.0.0.1', sendCode, sendNotice });
        const c = res!.headers.getSetCookie().find(x => /^pl_session=[^;]/.test(x));
        if (c) p.cookie = c.split(';')[0];
        return (await res!.json()) as T;
      } catch (e) {
        throw e instanceof Refusal ? new Error(e.key) : e;
      }
    },
    async signUp(email: string, password?: string) {
      await p.call('/api/auth/start', { email });
      await p.call('/api/auth/code', { email, code: p.code, password });
    },
    async addAddress(email: string) {
      sql(db, "DELETE FROM throttle WHERE key LIKE 'ip:%'");
      await p.call('/api/account/emails', { email });
      await p.call('/api/account/emails/confirm', { email, code: p.code });
    },
    /** Who was told since the last time, and the last text. */
    told() {
      const to = p.notices.map(n => n.to),
        text = p.notices.at(-1)?.mail.text ?? '';
      p.notices.length = 0;
      return { to, text };
    },
  };
  return { db, p };
}
const emails = (db: D1Database) => rows(db, 'SELECT email FROM account_emails ORDER BY email').map(r => r.email);

test('an intruder who brings their own address cannot become the only one told', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test');
  assert.deepEqual(p.told().to, [], 'nobody is told of a new account');
  await p.addAddress('evil@x.test');
  let t = p.told();
  assert.deepEqual(t.to, ['jo@x.test'], 'the address of before, not the new one');
  assert.match(t.text, /evil@x\.test was just added to your account from Potluck \(potluck\.descaps\.ca\)/);
  sql(db, "UPDATE account_emails SET confirmed='2999-01-01' WHERE email='evil@x.test'");
  await p.call('/api/account/emails/primary', { email: 'evil@x.test' });
  t = p.told();
  assert.deepEqual(t.to, ['jo@x.test', 'evil@x.test']);
  assert.match(t.text, /evil@x\.test is now your account's primary address/);
  await p.call('/api/account/emails/remove', { email: 'JO@x.test ' });
  t = p.told();
  assert.deepEqual(t.to, ['jo@x.test', 'evil@x.test'], 'the removed address learns of it, first');
  assert.match(t.text, /jo@x\.test was just removed/);
  assert.deepEqual(emails(db), ['evil@x.test']);
});

test('a removed address is told even when it is neither the primary one nor the oldest', async () => {
  const { db, p } = setup();
  await p.signUp('a@x.test');
  for (const [i, e] of ['b@x.test', 'c@x.test'].entries()) {
    await p.addAddress(e);
    sql(db, `UPDATE account_emails SET confirmed='299${i}-01-01' WHERE email='${e}'`);
  }
  await p.call('/api/account/emails/primary', { email: 'b@x.test' });
  p.told();
  await p.call('/api/account/emails/remove', { email: 'c@x.test' });
  assert.deepEqual(p.told().to, ['c@x.test', 'b@x.test', 'a@x.test']);
});

test('nothing is told of what did not change: a refused change, or the primary address chosen again', async () => {
  const { p } = setup();
  await p.signUp('jo@x.test');
  await p.call('/api/account/emails/primary', { email: 'jo@x.test' });
  await assert.rejects(p.call('/api/account/emails/primary', { email: 'no@x.test' }), /account\.emailNotFound/);
  await assert.rejects(p.call('/api/account/emails/remove', { email: 'jo@x.test' }), /account\.primaryStays/);
  await p.call('/api/account/emails', { email: 'new@x.test' });
  await assert.rejects(p.call('/api/account/emails/confirm', { email: 'new@x.test', code: '000000' }), /account\./);
  assert.deepEqual(p.told().to, []);
});

test('an address nobody could be told of is not added; removing one is never held back', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test');
  await p.addAddress('b@x.test');
  await p.call('/api/account/emails', { email: 'c@x.test' });
  p.told();
  const full = (key: string, n: number) => sql(db, `INSERT OR REPLACE INTO throttle (key,n,start) VALUES ('${key}',${n},${Date.now()})`);
  for (const [key, max] of [
    ['day:app', LIMITS.perDay],
    ['day:pkmail', NOTICES_PER_DAY],
  ] as const) {
    full(key, max - 1); // room for one, and two would be told
    await assert.rejects(p.call('/api/account/emails', { email: 'd@x.test' }), /account\.tooManyMailsToday/);
    await assert.rejects(p.call('/api/account/emails/confirm', { email: 'c@x.test', code: p.code }), /account\.tooManyMailsToday/);
    sql(db, `DELETE FROM throttle WHERE key='${key}'`);
  }
  await p.call('/api/account/emails/confirm', { email: 'c@x.test', code: p.code }); // the refusals did not use up the code
  full('day:pkmail', NOTICES_PER_DAY);
  p.told();
  await p.call('/api/account/emails/remove', { email: 'c@x.test' });
  await p.call('/api/account/emails/primary', { email: 'b@x.test' });
  assert.deepEqual([emails(db), p.told().to], [['b@x.test', 'jo@x.test'], []]);
});

test('limits per account and per day: addresses added, then refused; other changes told, then done without', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test');
  const add = async (e: string) => {
    sql(db, "DELETE FROM throttle WHERE key='day:pkmail'");
    await p.addAddress(e);
  };
  for (let i = 0; i < ADDRESS_LIMITS.addedPerDay; i++) await add(`a${i}@x.test`);
  await assert.rejects(add('more@x.test'), /account\.tooManyMailsToday/);
  for (let i = 0; i <= ADDRESS_LIMITS.changesToldPerDay; i++) {
    sql(db, "DELETE FROM throttle WHERE key='day:pkmail'");
    p.told();
    await p.call('/api/account/emails/primary', { email: i % 2 ? 'jo@x.test' : 'a0@x.test' });
    assert.equal(p.told().to.length > 0, i < ADDRESS_LIMITS.changesToldPerDay, `change ${i + 1}`);
  }
});

test('an email that fails to go out does not undo the change', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test');
  p.fail = new Error('down');
  await p.addAddress('b@x.test');
  assert.deepEqual(emails(db), ['b@x.test', 'jo@x.test']);
});

test('the emails running out at the very moment an address is added: it is not, and does not count', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test');
  sql(db, "INSERT INTO members (id,group_id,name,email,account_id,created) SELECT 'm','g','Jo',NULL,id,'2026-01-01' FROM accounts");
  p.fail = new Refusal(429, 'account.tooManyMailsToday');
  await assert.rejects(p.addAddress('evil@x.test'), /account\.tooManyMailsToday/);
  assert.deepEqual(emails(db), ['jo@x.test']);
  assert.deepEqual(rows(db, 'SELECT email FROM members'), [{ email: null }], 'nor given to a member');
  assert.deepEqual(rows(db, "SELECT SUM(n) n FROM throttle WHERE key LIKE 'addrday:%' OR key='day:pkmail'"), [{ n: 0 }]);
});

test('with one email left, the person removed is told; and no code is sent for an address that would then be refused', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test');
  await p.addAddress('evil@x.test');
  await p.call('/api/account/emails/primary', { email: 'evil@x.test' });
  p.told();
  const left = (key: string, n: number) => sql(db, `INSERT OR REPLACE INTO throttle (key,n,start) VALUES ('${key}',${n},${Date.now()})`);
  left('day:pkmail', NOTICES_PER_DAY - 1);
  await p.call('/api/account/emails/remove', { email: 'jo@x.test' });
  assert.deepEqual(p.told().to, ['jo@x.test']);
  sql(db, "DELETE FROM throttle WHERE key='day:pkmail'");
  left('day:app', LIMITS.perDay - 1); // the code itself would take it
  await assert.rejects(p.call('/api/account/emails', { email: 'c@x.test' }), /account\.tooManyMailsToday/);
  left('day:app', LIMITS.perDay - 2);
  await p.call('/api/account/emails', { email: 'c@x.test' });
});

test('an address confirmed elsewhere at the same moment is refused, not crashed on; the email sent counts', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test');
  sql(db, "INSERT INTO accounts (id,email,created) VALUES ('other','o@x.test','2026-01-01')");
  p.meanwhile = () => sql(db, "INSERT INTO account_emails (email,account_id,confirmed) VALUES ('b@x.test','other','2026-01-01')");
  await assert.rejects(p.addAddress('b@x.test'), /account\.emailTaken/);
  assert.deepEqual(rows(db, "SELECT SUM(n) n FROM throttle WHERE key LIKE 'addrday:%' OR key='day:pkmail'"), [{ n: 2 }]);
});

test('a reset while the notice of an address goes out: the address is not added, nor given to a member', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test');
  sql(db, "INSERT INTO members (id,group_id,name,email,account_id,created) SELECT 'm','g','Jo',NULL,id,'2026-01-01' FROM accounts");
  sql(db, 'UPDATE accounts SET email=NULL');
  p.meanwhile = () => sql(db, 'DELETE FROM sessions'); // what the reset does to them
  await assert.rejects(p.addAddress('evil@x.test'), /account\.signInRequired/);
  assert.deepEqual(emails(db), ['jo@x.test']);
  assert.deepEqual(rows(db, 'SELECT email FROM accounts UNION ALL SELECT email FROM members'), [{ email: null }, { email: null }]);
  assert.equal(p.told().to.length, 1);
});

test('a reset ends what was under way: a passkey being added, a code for another address', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test', 'old lamp under rain');
  const o = await p.call<PasskeyCreation>('/api/account/passkeys/options');
  const response = await new Authenticator(POTLUCK).create(o);
  await p.call('/api/account/emails', { email: 'evil@x.test' });
  const id = rows(db, 'SELECT id FROM accounts')[0].id as string,
    session = rows(db, 'SELECT hash FROM sessions')[0].hash as string;
  sql(db, "DELETE FROM account_codes WHERE purpose='signin'");
  await p.call('/api/auth/reset', { email: 'jo@x.test' });
  // The request to add is past its challenge when the reset happens: put back, as if it had been read before.
  const challenge = rows(db, 'SELECT * FROM passkey_challenges')[0];
  await p.call('/api/auth/reset/finish', { email: 'jo@x.test', code: p.code, password: 'green door in snow' });
  assert.equal(rows(db, 'SELECT email FROM account_codes').filter(r => r.email === 'evil@x.test').length, 0);
  sql(db, `INSERT INTO passkey_challenges VALUES ('${challenge.hash}','add','${id}',${challenge.expires})`);
  await assert.rejects(
    finishAddPasskey(p.cfg, new Request(POTLUCK), id, { response, name: 'x', session }),
    (e: unknown) => e instanceof Refusal && e.key === 'account.passkeyNotAdded',
  );
  assert.equal(rows(db, 'SELECT id FROM account_passkeys').length, 0);
});

test('a local run has no limit on changes: its emails are simulated', async () => {
  const { db, p } = setup(true);
  await p.signUp('jo@x.test');
  for (let i = 0; i < ADDRESS_LIMITS.addedPerDay + 2; i++) await p.addAddress(`a${i}@x.test`);
  assert.equal(emails(db).length, ADDRESS_LIMITS.addedPerDay + 3);
});

test('resetting a forgotten password removes every passkey, the intruder’s too; changing it keeps them', async () => {
  const { db, p } = setup();
  await p.signUp('jo@x.test', 'old lamp under rain');
  const evil = new Authenticator(POTLUCK);
  const o = await p.call<PasskeyCreation>('/api/account/passkeys/options');
  await p.call('/api/account/passkeys/add', { response: await evil.create(o), name: 'x' });
  await p.call('/api/account/passkeys/options'); // one more under way
  const use = async () => {
    const q = await p.call<PasskeyRequest>('/api/auth/passkey-start');
    return p.call<{ ok: boolean }>('/api/auth/passkey', { response: await evil.get(q) });
  };
  await p.call('/api/account/password', { current: 'old lamp under rain', password: 'blue chair by river' });
  assert.equal((await use()).ok, true);
  // Somebody else's passkey stays.
  sql(db, "INSERT INTO accounts (id,email,created) VALUES ('other','o@x.test','2026-01-01')");
  sql(db, "INSERT INTO account_passkeys (id,account_id,name,public_key,created) VALUES ('k','other','n','p','2026-01-01')");
  sql(db, 'DELETE FROM account_codes');
  await p.call('/api/auth/reset', { email: 'jo@x.test' });
  await assert.rejects(p.call('/api/auth/reset/finish', { email: 'jo@x.test', code: '000000', password: 'green door in snow' }));
  assert.equal(rows(db, 'SELECT id FROM account_passkeys').length, 2, 'a wrong code removes nothing');
  await p.call('/api/auth/reset/finish', { email: 'jo@x.test', code: p.code, password: 'green door in snow' });
  assert.deepEqual(rows(db, 'SELECT id FROM account_passkeys'), [{ id: 'k' }]);
  assert.equal(rows(db, "SELECT hash FROM passkey_challenges WHERE purpose='add'").length, 0);
  assert.equal(rows(db, "SELECT hash FROM sessions WHERE account_id<>'other'").length, 0);
  await assert.rejects(use(), /account\.passkeyRefused/);
  await p.call('/api/auth/password', { email: 'jo@x.test', password: 'green door in snow' });
});

test('the notice in every language: the address, escaped, and the app', () => {
  for (const lang of LANGS)
    for (const change of ['added', 'removed', 'primary'] as const) {
      const m = addressMail(change, { email: '<b>@x.test', app: 'Potluck', host: 'potluck.descaps.ca' }, lang);
      assert.ok(m.text.includes('<b>@x.test') && m.text.includes('potluck.descaps.ca') && !/[{}]/.test(m.text), `${lang} ${change}`);
      assert.ok(m.html.includes('&lt;b&gt;@x.test') && !m.html.includes('<b>'));
    }
});
