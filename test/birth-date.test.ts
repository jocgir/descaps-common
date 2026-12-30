// The date of birth on an account: a calendar day, changed and erased by its owner only, and never given to anyone else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { memoryD1, rows, sql } from './d1.ts';
import * as accounts from '../accounts/index.ts';
import * as groups from '../groups/index.ts';
import type { AccountPageView } from '../accounts/index.ts';

const { accountApi, accountsConfig, cleanBirthDate, openSession, sessionAccount, sessionBirthDate, signInApi } = accounts;
const { manageApi, Refusal } = groups;
const root = fileURLToPath(import.meta.url).replace(/test\/birth-date\.test\.ts$/, '');
const T = '2026-01-01T00:00:00.000Z';
const refused = (p: Promise<unknown>, status: number, key: string) =>
  assert.rejects(p, (e: unknown) => e instanceof Refusal && e.status === status && e.key === key, `refused ${status} ${key}`);

/** Two people of the same group: Ann, whose date is kept, and Bob, a manager like her. Cy is a stranger. */
function setup(): D1Database {
  const db = memoryD1();
  sql(
    db,
    `INSERT INTO accounts (id,email,created) VALUES ('ann','ann@x.test','${T}'), ('bob','bob@x.test','${T}'), ('cy','cy@x.test','${T}');
    INSERT INTO account_emails (email,account_id,confirmed) SELECT email, id, created FROM accounts;
    INSERT INTO groups (id,name,created,created_by) VALUES ('G','Family','${T}','ann');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,created) VALUES
      ('m-ann','G','Ann','ann@x.test','ann',1,1,'${T}'), ('m-bob','G','Bob','bob@x.test','bob',1,1,'${T}');`,
  );
  return db;
}
async function cookieOf(db: D1Database, id: string): Promise<string> {
  const s = await openSession(db, new Request('https://x.test/'), id);
  await s.stmt.run();
  return `pl_session=${s.token}`;
}
const request = (cookie: string, path: string, body?: unknown): Request =>
  new Request('https://pissenlit.descaps.ca' + path, {
    method: body ? 'POST' : 'GET',
    headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
/** « My account », as an app mounts it. */
async function account(db: D1Database, cookie: string, path = '', body?: unknown): Promise<AccountPageView> {
  const r = await accountApi(accountsConfig(db, 'k', true), request(cookie, '/api/account' + path, body), {
    app: 'pissenlit',
    path,
    imageBase: '/api/account/images',
    sendCode: async (_p, _to, code) => ({ devCode: code }),
  });
  return (await r!.json()) as AccountPageView;
}
const signedIn = (db: D1Database, cookie: string) => sessionAccount(db, request(cookie, '/'));

test('« My account »: the date is optional, changed and erased at any time, and an app reads it for the person signed in', async () => {
  const db = setup(),
    ann = await cookieOf(db, 'ann');
  assert.equal((await account(db, ann)).birthDate, null, 'none at first');
  assert.equal(await sessionBirthDate(db, await signedIn(db, ann)), null);
  assert.equal((await account(db, ann, '/birth-date', { date: '1971-03-09' })).birthDate, '1971-03-09');
  assert.equal((await account(db, ann, '/birth-date', { date: '1972-02-29' })).birthDate, '1972-02-29');
  assert.equal(await sessionBirthDate(db, await signedIn(db, ann)), '1972-02-29');
  for (const date of ['', undefined, '1972-02-30'])
    await refused(account(db, ann, '/birth-date', { date }), 400, 'account.birthDateInvalid');
  assert.equal((await account(db, ann)).birthDate, '1972-02-29', 'a refused date changes nothing');
  assert.equal((await account(db, ann, '/birth-date', { date: null })).birthDate, null);
  assert.deepEqual(rows(db, 'SELECT birth_date FROM accounts WHERE birth_date IS NOT NULL'), [], 'erased from the database');
  await refused(account(db, '', '/birth-date', { date: '1971-03-09' }), 401, 'account.signInRequired');
});

test('a real date, not in the future, and the same day in every time zone', t => {
  for (const d of ['1900-01-01', '1971-03-09', '2000-02-29']) assert.equal(cleanBirthDate(d), d);
  for (const d of ['1899-12-31', '1971-02-29', '1971-13-01', '1971-3-9', '1971-03-09T00:00:00Z', '0000-00-00', 19710309, {}, null])
    assert.throws(() => cleanBirthDate(d), { key: 'account.birthDateInvalid' }, String(d));
  // 11:00 UTC on 15 May is already 16 May at UTC+14 (Kiribati), nowhere yet 17 May.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-05-15T11:00:00Z') });
  assert.equal(cleanBirthDate('2026-05-16'), '2026-05-16');
  assert.throws(() => cleanBirthDate('2026-05-17'), { key: 'account.birthDateFuture' });
});

test('nobody else ever receives it: no answer, email or log, and no query reads it for another account', async t => {
  const db = setup(),
    ann = await cookieOf(db, 'ann'),
    bob = await cookieOf(db, 'bob'),
    cy = await cookieOf(db, 'cy');
  await account(db, ann, '/birth-date', { date: '1971-03-09' });
  sql(db, "UPDATE members SET link_hash='x', link_created=created WHERE id='m-ann'");

  const said: string[] = [],
    keep = (x: unknown): void => void said.push(typeof x === 'string' ? x : JSON.stringify(x));
  for (const m of ['log', 'info', 'warn', 'error'] as const) t.mock.method(console, m, (...a: unknown[]) => a.forEach(keep));
  // Every query that names the column, with what it was asked for.
  const asked: { sql: string; values: unknown[] }[] = [];
  const watched = {
    prepare: (q: string) => {
      const s = db.prepare(q);
      if (/birth_date/.test(q)) {
        const bind = s.bind.bind(s);
        s.bind = (...values: unknown[]) => {
          asked.push({ sql: q, values });
          return bind(...values);
        };
      }
      return s;
    },
    batch: (s: D1PreparedStatement[]) => db.batch(s),
  } as unknown as D1Database;
  const cfg = accountsConfig(watched, 'k', true);
  const mail = async (...a: unknown[]): Promise<{ devCode?: string }> => {
    keep(a);
    return {};
  };
  const ask = async (run: () => Promise<Response | null>): Promise<void> => {
    try {
      const r = await run();
      if (r) keep((await r.text()) + JSON.stringify([...r.headers]));
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      keep(e.text('en') + JSON.stringify(e.params));
    }
  };

  for (const who of [bob, cy, '']) {
    // « Manage the group »: every route.
    for (const [path, body] of [
      ['', undefined],
      ['/name', { name: 'Family 2' }],
      ['/members', { name: 'Dee' }],
      ['/members/m-ann', { name: 'Anne' }],
      ['/families', { families: [] }],
    ] as const)
      await ask(() =>
        manageApi(watched, request(who, '/api/groups/G/manage' + path, body), {
          app: 'pissenlit',
          groupId: 'G',
          path,
          imageBase: '/api/account/images',
        }),
      );
    // « My account »: one's own, whatever is asked about somebody else.
    for (const [path, body] of [
      ['', undefined],
      ['/birth-date', { date: 'no', id: 'ann', account: 'ann', email: 'ann@x.test' }],
      ['/emails', { email: 'ann@x.test' }],
      ['/lang', { lang: 'en', id: 'ann' }],
      ['/images/ann', undefined],
    ] as const)
      await ask(() =>
        accountApi(cfg, request(who, '/api/account' + path + (body ? '' : '?id=ann'), body), {
          app: 'pissenlit',
          path,
          imageBase: '/api/account/images',
          sendCode: mail,
          sendNotice: mail,
        }),
      );
    // Signing in with her address.
    for (const [path, body] of [
      ['/start', { email: 'ann@x.test' }],
      ['/code', { email: 'ann@x.test', code: '000000' }],
      ['/password', { email: 'ann@x.test', password: 'plum kettle orbit' }],
      ['/reset', { email: 'ann@x.test' }],
    ] as const)
      await ask(() => signInApi(cfg, request(who, '/api/auth' + path, body), { path, sendCode: mail }));
    keep(await sessionAccount(watched, request(who, '/')));
    keep(await sessionBirthDate(watched, await sessionAccount(watched, request(who, '/'))));
  }
  // What an app reads about a group, its members and an invitation.
  keep(await groups.readGroup(watched, await groups.membership(watched, { id: 'bob', email: 'bob@x.test' }, 'G')));
  keep(await accounts.memberImageIds(watched, 'G', 'pissenlit'));
  keep(await accounts.invitation(watched, 'x'));

  assert.ok(said.length > 40 && said.some(s => s.includes('ann@x.test')), 'the answers were read');
  assert.deepEqual(
    said.filter(s => /1971|03-09/.test(s)),
    [],
    'neither the date nor its year',
  );
  const own = new Set(['bob', 'cy', ...rows<{ hash: string }>(db, "SELECT hash FROM sessions WHERE account_id<>'ann'").map(r => r.hash)]);
  assert.ok(asked.length >= 4, 'the queries were watched');
  for (const q of asked) assert.deepEqual([q.values.length, own.has(q.values[0] as string)], [1, true], `${q.sql} ${q.values}`);
});

test('the code has one place that reads the date, by session or for « My account », and never whole account rows', async () => {
  const files = ['accounts', 'groups', 'ui', 'scripts', 'apps', 'i18n'].flatMap(d =>
    readdirSync(root + d)
      .filter(f => /\.(ts|mjs|sql)$/.test(f))
      .map(f => `${d}/${f}`),
  );
  assert.deepEqual(
    files.filter(f => /birth_date/.test(readFileSync(root + f, 'utf8'))),
    ['accounts/birthDate.ts'],
  );
  for (const f of files)
    assert.ok(!/SELECT\s+(\w+\.)?\*[^`'"]*\baccounts\b/i.test(readFileSync(root + f, 'utf8')), `${f} reads whole accounts`);
  assert.ok(!('ownBirthDate' in accounts), 'an app cannot read it by an account’s id');
  assert.equal(await sessionBirthDate(setup(), { id: 'ann' } as never), null, 'an id is not enough');
  assert.equal(await sessionBirthDate(setup(), { hash: 'ann' }), null);
});

test('it goes with the account, and is out of reach once signed out', async () => {
  const db = setup(),
    ann = await cookieOf(db, 'ann'),
    session = await signedIn(db, ann);
  await account(db, ann, '/birth-date', { date: '1971-03-09' });
  assert.equal(await sessionBirthDate(db, session), '1971-03-09');
  await accounts.closeSession(db, request(ann, '/'));
  assert.equal(await sessionBirthDate(db, session), null);
  sql(db, "DELETE FROM accounts WHERE id='ann'");
  assert.deepEqual(rows(db, 'SELECT birth_date FROM accounts WHERE birth_date IS NOT NULL'), []);
});

test('before the migration, « My account » works without the date; after it, nothing is lost and it is there', async () => {
  const db = memoryD1(),
    raw = (db as unknown as { raw: DatabaseSync }).raw;
  raw.exec('ALTER TABLE accounts DROP COLUMN birth_date');
  sql(
    db,
    `INSERT INTO accounts (id,email,created,lang) VALUES ('ann','ann@x.test','${T}','fr');
    INSERT INTO account_emails VALUES ('ann@x.test','ann','${T}')`,
  );
  const ann = await cookieOf(db, 'ann'),
    was = rows(db, 'SELECT * FROM accounts'),
    page = await account(db, ann);
  assert.ok(!('birthDate' in page), 'the page does not ask for it');
  assert.equal(page.emails[0].email, 'ann@x.test');
  assert.equal(await sessionBirthDate(db, await signedIn(db, ann)), null);

  raw.exec(readFileSync(root + 'migrations/0005-birth-date.sql', 'utf8'));
  assert.deepEqual(
    rows(db, 'SELECT * FROM accounts'),
    was.map(r => ({ ...r, birth_date: null })),
  );
  assert.equal((await account(db, ann)).birthDate, null);
  assert.equal((await account(db, ann, '/birth-date', { date: '1971-03-09' })).birthDate, '1971-03-09');
  const columns = "SELECT * FROM pragma_table_info('accounts')";
  assert.deepEqual(rows(db, columns), rows(memoryD1(), columns), 'it ends as schema.sql');
});
