// Shared accounts on an in-memory database: sign-up and sign-in by code or password, resets, addresses, sessions,
// membership by confirmed address, invitations, account emails and the migration of an existing database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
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
  accountEmails,
  startAddEmail,
  finishAddEmail,
  removeEmail,
  makePrimary,
  needConfirmedEmail,
  sessionAccount,
  openSession,
  closeSession,
  signOut,
  sessionCookies,
  sha256,
  hashPassword,
  checkPassword,
  PBKDF2_ITERATIONS,
  accountGroupIds,
  needsEmail,
  invitation,
  acceptInvitation,
  inviteHash,
  sendAccountMail,
  saveAccountMailerStmt,
  accountMailer,
  accountMail,
  encryptText,
  decryptText,
  type AccountsConfig,
} from '../accounts/index.ts';
import { membership, myGroups, createGroup, Refusal } from '../groups/index.ts';

const T = '2026-01-01T00:00:00.000Z',
  IP = '10.0.0.1';
/** The breached-password service, never reached by the tests: it knows no password unless told. */
const noBreach: typeof fetch = async () => new Response('');
const cfgOf = (db: D1Database, dev = false, f: typeof fetch = noBreach): AccountsConfig =>
  accountsConfig(db, 'test-secret', dev, { fetch: f });
const refused = (p: Promise<unknown>, status: number, key: string) =>
  assert.rejects(p, (e: unknown) => e instanceof Refusal && e.status === status && e.key === key, `refused ${status} ${key}`);
const req = (cookie = '', url = 'https://potluck.descaps.ca/api/x') => new Request(url, { headers: { cookie, 'user-agent': 'test' } });
/** Lets the next code be sent at once (the 30-second gap between two codes). */
const unwait = (db: D1Database) => sql(db, 'UPDATE account_codes SET last_sent=0');

async function signUp(cfg: AccountsConfig, email: string, password?: string) {
  const s = await startSignIn(cfg, { email, ip: IP });
  assert.equal(s.method, 'code');
  return finishSignIn(cfg, { email, code: (s as { code: string }).code, password });
}
async function signedIn(cfg: AccountsConfig, accountId: string): Promise<string> {
  const s = await openSession(cfg.db, req(), accountId);
  await s.stmt.run();
  return `pl_session=${s.token}`;
}

test('passwords: PBKDF2 with a salt per hash and its iteration count', async () => {
  const a = await hashPassword('correct horse'),
    b = await hashPassword('correct horse');
  assert.equal(a.iter, PBKDF2_ITERATIONS);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
  assert.ok(await checkPassword('correct horse', a));
  assert.ok(!(await checkPassword('correct horse!', a)));
  const old = await hashPassword('pw-of-old', undefined, 1000);
  assert.ok(await checkPassword('pw-of-old', old), 'a stored count is honored');
});

test('sign-up by code: anyone, the address confirmed, no group joined', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const s = await startSignIn(cfg, { email: ' New@X.test ', ip: IP });
  assert.equal(s.method, 'code');
  assert.equal((s as { known: boolean }).known, false);
  assert.match((s as { code: string }).code, /^\d{6}$/);
  assert.deepEqual(rows(db, 'SELECT email, purpose FROM account_codes'), [{ email: 'new@x.test', purpose: 'signin' }]);
  assert.notEqual(rows<{ hash: string }>(db, 'SELECT hash FROM account_codes')[0].hash, (s as { code: string }).code, 'never in clear');
  await refused(
    finishSignIn(cfg, { email: 'new@x.test', code: '000000' === (s as { code: string }).code ? '111111' : '000000' }),
    400,
    'account.wrongCode',
  );
  const r = await finishSignIn(cfg, { email: 'new@x.test', code: (s as { code: string }).code });
  assert.equal(r.created, true);
  assert.deepEqual(rows(db, 'SELECT email FROM accounts WHERE id=?', r.accountId), [{ email: 'new@x.test' }]);
  assert.deepEqual(rows(db, 'SELECT email FROM account_emails WHERE account_id=?', r.accountId), [{ email: 'new@x.test' }]);
  assert.equal(rows(db, 'SELECT * FROM account_codes').length, 0, 'the code is used up');
  assert.deepEqual(await accountGroupIds(db, r.accountId), [], 'signing up joins nothing');
  unwait(db);
  const again = await signUp(cfg, 'new@x.test');
  assert.deepEqual(again, { accountId: r.accountId, created: false }, 'the same address signs in to the same account');
});

test('codes: 30 seconds apart, 6 an hour per address, 15 per IP, 5 tries, 10 minutes', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  await startSignIn(cfg, { email: 'a@x.test', ip: IP });
  await refused(startSignIn(cfg, { email: 'a@x.test', ip: IP }), 429, 'account.codeJustSent');
  for (let i = 0; i < 5; i++) {
    unwait(db);
    await startSignIn(cfg, { email: 'a@x.test', ip: IP });
  }
  unwait(db);
  await refused(startSignIn(cfg, { email: 'a@x.test', ip: IP }), 429, 'account.tooManyCodes');
  for (let i = 0; i < 9; i++) await startSignIn(cfg, { email: `b${i}@x.test`, ip: IP });
  await refused(startSignIn(cfg, { email: 'c@x.test', ip: IP }), 429, 'account.tooManyCodesDevice');
  await startSignIn(cfg, { email: 'c@x.test', ip: '10.0.0.2' });

  const db2 = memoryD1(),
    cfg2 = cfgOf(db2);
  const s = (await startSignIn(cfg2, { email: 'd@x.test', ip: IP })) as { code: string };
  const wrong = s.code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) await refused(finishSignIn(cfg2, { email: 'd@x.test', code: wrong }), 400, 'account.wrongCode');
  await refused(finishSignIn(cfg2, { email: 'd@x.test', code: wrong }), 400, 'account.wrongCodeLast');
  await refused(finishSignIn(cfg2, { email: 'd@x.test', code: s.code }), 429, 'account.tooManyTries');
  unwait(db2);
  const s2 = (await startSignIn(cfg2, { email: 'd@x.test', ip: IP })) as { code: string };
  sql(db2, 'UPDATE account_codes SET expires=1');
  await refused(finishSignIn(cfg2, { email: 'd@x.test', code: s2.code }), 400, 'account.codeExpired');
  await refused(finishSignIn(accountsConfig(db2, 'another-secret'), { email: 'd@x.test', code: s2.code }), 400, 'account.codeExpired');
});

test('a password: chosen at sign-up, then it is the only way in, on every device', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  await refused(signUp(cfg, 'p@x.test', 'short'), 400, 'account.passwordTooShort');
  unwait(db);
  const { accountId } = await signUp(cfg, 'p@x.test', 'plum kettle orbit');
  assert.deepEqual(await startSignIn(cfg, { email: 'P@x.test', ip: IP }), { method: 'password' }, 'no code is offered');
  assert.equal(rows(db, 'SELECT * FROM account_codes').length, 0);
  assert.deepEqual(await passwordSignIn(cfg, { email: 'p@x.test', password: 'plum kettle orbit', ip: IP }), { accountId });
  await refused(passwordSignIn(cfg, { email: 'p@x.test', password: 'wrong one', ip: IP }), 400, 'account.wrongPassword');
  await refused(passwordSignIn(cfg, { email: 'nobody@x.test', password: 'whatever!', ip: IP }), 400, 'account.wrongPassword');
  // A code sent before the password was set no longer signs in.
  const db2 = memoryD1(),
    cfg2 = cfgOf(db2);
  const { accountId: id2 } = await signUp(cfg2, 'q@x.test');
  unwait(db2);
  const s = (await startSignIn(cfg2, { email: 'q@x.test', ip: IP })) as { code: string };
  await setPassword(cfg2, id2, { password: 'violet tundra ferry' }, null);
  await refused(finishSignIn(cfg2, { email: 'q@x.test', code: s.code }), 400, 'account.usePassword');
});

test('wrong passwords are limited per address and per IP address', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  await signUp(cfg, 'p@x.test', 'plum kettle orbit');
  for (let i = 0; i < 10; i++)
    await refused(passwordSignIn(cfg, { email: 'p@x.test', password: 'nope nope', ip: `10.1.0.${i}` }), 400, 'account.wrongPassword');
  await refused(
    passwordSignIn(cfg, { email: 'p@x.test', password: 'plum kettle orbit', ip: '10.9.9.9' }),
    429,
    'account.tooManyPasswordTries',
  );
  for (let i = 0; i < 30; i++)
    await refused(passwordSignIn(cfg, { email: `z${i}@x.test`, password: 'nope nope', ip: '10.2.0.1' }), 400, 'account.wrongPassword');
  await refused(passwordSignIn(cfg, { email: 'other@x.test', password: 'nope nope', ip: '10.2.0.1' }), 429, 'account.tooManyPasswordTries');
});

test('a code-only account cannot use a password; it may set one while signed in', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId } = await signUp(cfg, 'c@x.test');
  await refused(passwordSignIn(cfg, { email: 'c@x.test', password: 'anything at all', ip: IP }), 400, 'account.useCode');
  const mine = await signedIn(cfg, accountId),
    other = await signedIn(cfg, accountId);
  const me = (await sessionAccount(db, req(mine)))!;
  assert.equal(me.password, false);
  await setPassword(cfg, accountId, { password: 'quiet maple harbor' }, me.hash);
  assert.ok(await sessionAccount(db, req(mine)), 'the session that set it stays');
  assert.equal(await sessionAccount(db, req(other)), null, 'the others end');
  assert.equal((await sessionAccount(db, req(mine)))!.password, true);
  await refused(setPassword(cfg, accountId, { current: 'wrong', password: 'brisk lantern cobalt' }, me.hash), 400, 'account.wrongPassword');
  await setPassword(cfg, accountId, { current: 'quiet maple harbor', password: 'brisk lantern cobalt' }, me.hash);
  await passwordSignIn(cfg, { email: 'c@x.test', password: 'brisk lantern cobalt', ip: IP });
});

test('a forgotten password: the reset code only sets a new one, never signs in, and ends the sessions', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId } = await signUp(cfg, 'r@x.test', 'amber falcon river');
  const cookie = await signedIn(cfg, accountId);
  assert.equal(await startReset(cfg, { email: 'nobody@x.test', ip: IP }), null);
  const r = (await startReset(cfg, { email: 'r@x.test', ip: IP }))!;
  assert.deepEqual(rows(db, 'SELECT purpose, account_id FROM account_codes'), [{ purpose: 'reset', account_id: accountId }]);
  await refused(finishSignIn(cfg, { email: 'r@x.test', code: r.code }), 400, 'account.usePassword');
  await refused(finishReset(cfg, { email: 'r@x.test', code: r.code, password: 'tiny' }), 400, 'account.passwordTooShort');
  const sessions = rows(db, 'SELECT * FROM sessions').length;
  await finishReset(cfg, { email: 'r@x.test', code: r.code, password: 'copper meadow sail' });
  assert.equal(rows(db, 'SELECT * FROM sessions').length, sessions - 1, 'no session was opened, the old one ended');
  assert.equal(await sessionAccount(db, req(cookie)), null);
  await refused(passwordSignIn(cfg, { email: 'r@x.test', password: 'amber falcon river', ip: IP }), 400, 'account.wrongPassword');
  await passwordSignIn(cfg, { email: 'r@x.test', password: 'copper meadow sail', ip: IP });
  await refused(finishReset(cfg, { email: 'r@x.test', code: r.code, password: 'silver canyon drum' }), 400, 'account.codeExpired');
});

test('sessions: the cookie, expiry, refresh once a day, signing out, cookies for the domain', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId } = await signUp(cfg, 's@x.test');
  const cookie = await signedIn(cfg, accountId);
  const a = (await sessionAccount(db, req(`other=1; ${cookie}`)))!;
  assert.deepEqual([a.id, a.email, a.lang, a.refresh], [accountId, 's@x.test', null, false]);
  assert.equal(await sessionAccount(db, req('pl_session=unknown')), null);
  assert.ok(await sessionAccount(db, req(`pl_session=unknown; ${cookie}`)), 'two cookies: the valid one wins');
  sql(db, `UPDATE sessions SET seen='${new Date(Date.now() - 2 * 86400000).toISOString()}'`);
  assert.equal((await sessionAccount(db, req(cookie)))!.refresh, true);
  assert.equal((await sessionAccount(db, req(cookie)))!.refresh, false);
  sql(db, `UPDATE sessions SET seen='${new Date(Date.now() - 181 * 86400000).toISOString()}'`);
  assert.equal(await sessionAccount(db, req(cookie)), null);
  assert.equal(rows(db, 'SELECT * FROM sessions').length, 0, 'an expired session is deleted');
  const c2 = await signedIn(cfg, accountId);
  await closeSession(db, req(c2));
  assert.equal(await sessionAccount(db, req(c2)), null);
  assert.deepEqual(
    sessionCookies(req('', 'https://pie.descaps.ca/'), 'tok', 'descaps.ca').map(c => /Domain=([^;]+)|Max-Age=0/.exec(c)?.[0] ?? ''),
    ['Domain=descaps.ca', 'Max-Age=0'],
  );
  assert.equal(sessionCookies(req('', 'http://localhost:8790/'), 'tok', 'descaps.ca').length, 1);
});

test('signing out: the session row goes, the cookie is removed for the whole domain and this host', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId } = await signUp(cfg, 'out@x.test');
  const mine = await signedIn(cfg, accountId),
    other = await signedIn(cfg, accountId);
  const res = await signOut(db, req(mine, 'https://pigeon.descaps.ca/api/account/signout'), 'descaps.ca');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  const set = res.headers.getSetCookie();
  assert.equal(set.length, 2);
  assert.ok(set.every(c => c.startsWith('pl_session=;') && /Max-Age=0/.test(c) && /HttpOnly/.test(c)));
  assert.ok(
    set.some(c => /Domain=descaps\.ca/.test(c)),
    'signed out of every app of descaps.ca',
  );
  assert.ok(
    set.some(c => !/Domain=/.test(c)),
    'and of a host-only cookie',
  );
  assert.equal(await sessionAccount(db, req(mine)), null, 'the session row is gone: the cookie is worth nothing');
  assert.ok(await sessionAccount(db, req(other)), 'another device stays signed in');
  // Both cookies a browser may send (host and domain) are forgotten.
  const c1 = await signedIn(cfg, accountId),
    c2 = await signedIn(cfg, accountId);
  await signOut(db, req(`${c1}; ${c2}`), 'descaps.ca');
  assert.equal(await sessionAccount(db, req(c1)), null);
  assert.equal(await sessionAccount(db, req(c2)), null);
  // Nobody signed in, off the shared domain, or without the shared database: still ok, the host cookie removed.
  const local = await signOut(db, req('', 'http://localhost:8790/api/auth/logout'), 'descaps.ca');
  assert.deepEqual([local.status, local.headers.getSetCookie().length], [200, 1]);
  assert.doesNotMatch(local.headers.getSetCookie()[0], /Domain=/);
  assert.equal((await signOut(null, req(c1), 'descaps.ca')).status, 200);
  // Signed out, the same browser can sign in with another account.
  const { accountId: b } = await signUp(cfg, 'second@x.test');
  const s = await openSession(db, req(), b);
  await s.stmt.run();
  assert.equal((await sessionAccount(db, req(`pl_session=${s.token}`)))!.email, 'second@x.test');
});

test('addresses: each one counts once confirmed; one account per address; the primary one stays', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  const { accountId } = await signUp(cfg, 'one@x.test');
  const { accountId: other } = await signUp(cfg, 'taken@x.test');
  sql(
    db,
    `INSERT INTO groups (id,name,created) VALUES ('G','Family','${T}');
    INSERT INTO members (id,group_id,name,email,active,created) VALUES ('m2','G','Two','two@x.test',1,'${T}')`,
  );
  await refused(startAddEmail(cfg, accountId, { email: 'one@x.test', ip: IP }), 409, 'account.emailAlreadyYours');
  await refused(startAddEmail(cfg, accountId, { email: 'taken@x.test', ip: IP }), 409, 'account.emailTaken');
  const s = await startAddEmail(cfg, accountId, { email: 'Two@x.test', ip: IP });
  assert.deepEqual((await accountEmails(db, accountId)).pending, ['two@x.test']);
  assert.deepEqual(await accountGroupIds(db, accountId), [], 'not before its code');
  await refused(finishAddEmail(cfg, other, { email: 'two@x.test', code: s.code }), 400, 'account.codeExpired');
  unwait(db);
  const s2 = await startAddEmail(cfg, accountId, { email: 'two@x.test', ip: IP });
  await finishAddEmail(cfg, accountId, { email: 'two@x.test', code: s2.code });
  assert.deepEqual(await accountEmails(db, accountId), {
    emails: [
      { email: 'one@x.test', primary: true },
      { email: 'two@x.test', primary: false },
    ],
    pending: [],
    password: false,
  });
  assert.deepEqual(await accountGroupIds(db, accountId), ['G'], 'now a member by that address');
  unwait(db);
  assert.equal((await signUp(cfg, 'two@x.test')).accountId, accountId, 'any confirmed address signs in');
  await refused(removeEmail(db, accountId, 'one@x.test'), 400, 'account.primaryStays');
  await makePrimary(db, accountId, 'two@x.test');
  assert.equal(await needConfirmedEmail(db, accountId), 'two@x.test');
  await removeEmail(db, accountId, 'one@x.test');
  await refused(removeEmail(db, accountId, 'one@x.test'), 404, 'account.emailNotFound');
  await refused(makePrimary(db, accountId, 'taken@x.test'), 404, 'account.emailNotFound');
});

test('membership: by confirmed address only; signing in never joins; old link-only ties keep working', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  sql(
    db,
    `INSERT INTO accounts (id,email,created) VALUES ('old-link',NULL,'${T}'), ('old-both','both@x.test','${T}');
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('both@x.test','old-both','${T}');
    INSERT INTO groups (id,name,created,created_by) VALUES ('G','Family','${T}','old-both'), ('H','Office','${T}',NULL);
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,created) VALUES
      ('kid','G','Kid',NULL,'old-link',0,1,'${T}'), ('aunt','H','Aunt','aunt@x.test','old-link',0,1,'${T}'),
      ('both','G','Both','both@x.test','old-both',1,1,'${T}'), ('mail','H','Mail','someone@x.test','old-both',0,1,'${T}'),
      ('gone','H','Gone','new@x.test',NULL,0,0,'${T}')`,
  );
  // An account without any address: all its old ties still count; it is asked for an address.
  assert.deepEqual((await accountGroupIds(db, 'old-link')).sort(), ['G', 'H']);
  assert.equal(await needsEmail(db, 'old-link'), true);
  // With addresses: by address, and by an old tie only for a member without email.
  assert.deepEqual(await accountGroupIds(db, 'old-both'), ['G']);
  assert.equal((await membership(db, { id: 'old-both', email: 'both@x.test' }, 'G')).m.id, 'both');
  await refused(membership(db, { id: 'old-both', email: 'both@x.test' }, 'H'), 403, 'group.notMember');
  // A new account whose address is an inactive member's: nothing.
  const { accountId } = await signUp(cfg, 'new@x.test');
  assert.deepEqual(await myGroups(db, { id: accountId, email: 'new@x.test' }), []);
  // The link-only account confirms an address: its members without email get it.
  const s = await startAddEmail(cfg, 'old-link', { email: 'kid@x.test', ip: IP });
  await finishAddEmail(cfg, 'old-link', { email: 'kid@x.test', code: s.code });
  assert.deepEqual(
    rows(db, "SELECT email FROM accounts WHERE id='old-link'"),
    [{ email: 'kid@x.test' }],
    'its first address is its primary one',
  );
  assert.deepEqual(rows(db, "SELECT id, email FROM members WHERE account_id='old-link' ORDER BY id"), [
    { id: 'aunt', email: 'aunt@x.test' },
    { id: 'kid', email: 'kid@x.test' },
  ]);
  assert.deepEqual(await accountGroupIds(db, 'old-link'), ['G'], 'from now on, by address');
});

test('invitations: a personal link lets the person bring their own confirmed address, once', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  sql(
    db,
    `INSERT INTO groups (id,name,created) VALUES ('G','Family','${T}');
    INSERT INTO members (id,group_id,name,email,link_hash,active,created) VALUES ('m','G','Max',NULL,'${await inviteHash('tok')}',1,'${T}'),
      ('o','G','Other','taken@x.test',NULL,1,'${T}')`,
  );
  assert.equal(await invitation(db, 'nope'), null);
  assert.deepEqual(await invitation(db, 'tok'), { group: 'G', groupName: 'Family', member: 'm', name: 'Max', email: null });
  const { accountId } = await signUp(cfg, 'max@x.test');
  unwait(db);
  sql(db, `INSERT INTO account_emails (email,account_id,confirmed) VALUES ('taken@x.test','${accountId}','${T}')`);
  await refused(acceptInvitation(db, accountId, 'tok', 'taken@x.test'), 409, 'member.emailTaken');
  assert.deepEqual(await acceptInvitation(db, accountId, 'tok'), { group: 'G' });
  assert.deepEqual(rows(db, "SELECT email, link_hash, account_id FROM members WHERE id='m'"), [
    { email: 'max@x.test', link_hash: null, account_id: null },
  ]);
  assert.ok((await accountGroupIds(db, accountId)).includes('G'));
  await refused(acceptInvitation(db, accountId, 'tok'), 404, 'account.inviteUsed');
  sql(
    db,
    `INSERT INTO accounts (id,created) VALUES ('nomail','${T}');
    UPDATE members SET link_hash='${await inviteHash('t2')}' WHERE id='o'`,
  );
  await refused(acceptInvitation(db, 'nomail', 't2'), 403, 'account.confirmedEmailRequired');
});

test('creating a group needs a confirmed address', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db);
  sql(db, `INSERT INTO accounts (id,created) VALUES ('nomail','${T}')`);
  await refused(createGroup(db, { id: 'nomail', email: null }, { name: 'G', memberName: 'Me' }), 403, 'account.confirmedEmailRequired');
  const { accountId } = await signUp(cfg, 'boss@x.test');
  const g = await createGroup(db, { id: accountId, email: 'boss@x.test' }, { name: 'G', memberName: 'Me' });
  assert.deepEqual(rows(db, 'SELECT email, is_admin FROM members WHERE id=?', g.member), [{ email: 'boss@x.test', is_admin: 1 }]);
  assert.deepEqual(await accountGroupIds(db, accountId), [g.id]);
});

test('account emails: one descaps-wide key, encrypted in the database; simulated locally', async () => {
  const db = memoryD1(),
    cfg = cfgOf(db),
    dev = cfgOf(db, true);
  const mail = accountMail('signin', { code: '123456', app: 'Pie', host: 'pie.descaps.ca' }, 'en');
  assert.equal(mail.subject, 'Your code for Pie');
  assert.match(mail.text, /123 456/);
  assert.match(accountMail('reset', { code: '123456', app: 'Popote', host: 'h' }, 'fr').text, /ne vous connecte pas/);
  await refused(sendAccountMail(cfg, 'a@x.test', mail), 503, 'account.mailNotConfigured');
  const log = console.log;
  console.log = () => {};
  try {
    assert.deepEqual(await sendAccountMail(dev, 'a@x.test', mail), { simulated: true });
  } finally {
    console.log = log;
  }
  await (await saveAccountMailerStmt(cfg, { key: 're_secretkey123456', from: 'descaps <accounts@descaps.test>' })).run();
  const stored = rows<{ value: string }>(db, 'SELECT value FROM descaps_settings')[0].value;
  assert.ok(!stored.includes('re_secret'), 'never in clear');
  assert.deepEqual(await accountMailer(cfg), { key: 're_secretkey123456', from: 'descaps <accounts@descaps.test>' });
  await refused(accountMailer(accountsConfig(db, 'wrong secret')), 500, 'account.notConfigured');
  const sent: { auth: string | null; body: { from: string; to: string[]; subject: string } }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push({ auth: new Headers(init.headers).get('authorization'), body: JSON.parse(String(init.body)) });
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  try {
    await sendAccountMail(cfg, 'a@x.test', mail, 'Pie');
    assert.deepEqual(sent, [
      {
        auth: 'Bearer re_secretkey123456',
        body: { ...sent[0].body, from: '"Pie" <accounts@descaps.test>', to: ['a@x.test'], subject: 'Your code for Pie' },
      },
    ]);
    sql(db, `INSERT OR REPLACE INTO throttle (key,n,start) VALUES ('day:app',90,${Date.now()})`);
    await refused(sendAccountMail(cfg, 'a@x.test', mail), 429, 'account.tooManyMailsToday');
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(await decryptText('k', await encryptText('k', 'hello')), 'hello');
  assert.throws(
    () => accountsConfig(db, undefined),
    (e: unknown) => e instanceof Refusal && e.key === 'account.notConfigured',
  );
});

test('migrations 0002 to 0005 on a 1.2.0 database: accounts, addresses and sessions keep working', async () => {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT UNIQUE, created TEXT NOT NULL, lang TEXT);
    CREATE TABLE sessions (hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, created TEXT NOT NULL, seen TEXT NOT NULL, agent TEXT);
    INSERT INTO accounts (id,email,created) VALUES ('a1','one@x.test','${T}'), ('a2',NULL,'${T}');`);
  raw.exec(
    readFileSync(fileURLToPath(import.meta.url).replace(/test\/accounts\.test\.ts$/, 'migrations/0002-shared-accounts.sql'), 'utf8'),
  );
  assert.deepEqual(
    raw
      .prepare('SELECT email, account_id, confirmed FROM account_emails')
      .all()
      .map(r => ({ ...r })),
    [{ email: 'one@x.test', account_id: 'a1', confirmed: T }],
  );
  assert.deepEqual(
    raw
      .prepare('SELECT pw_hash FROM accounts')
      .all()
      .map(r => ({ ...r })),
    [{ pw_hash: null }, { pw_hash: null }],
  );
  raw.exec(readFileSync(fileURLToPath(import.meta.url).replace(/test\/accounts\.test\.ts$/, 'migrations/0003-account-center.sql'), 'utf8'));
  raw.exec(readFileSync(fileURLToPath(import.meta.url).replace(/test\/accounts\.test\.ts$/, 'migrations/0004-passkeys.sql'), 'utf8'));
  raw.exec(readFileSync(fileURLToPath(import.meta.url).replace(/test\/accounts\.test\.ts$/, 'migrations/0005-birth-date.sql'), 'utf8'));
  assert.deepEqual(
    raw
      .prepare('SELECT pw_ver, image_id FROM accounts')
      .all()
      .map(r => ({ ...r })),
    [
      { pw_ver: null, image_id: null },
      { pw_ver: null, image_id: null },
    ],
  );
  // The same result as schema.sql for a new database: the identity tables have the same columns.
  const fresh = memoryD1();
  for (const t of [
    'accounts',
    'account_emails',
    'account_codes',
    'descaps_settings',
    'account_images',
    'account_app_images',
    'account_passkeys',
    'passkey_challenges',
  ])
    assert.deepEqual(
      raw
        .prepare(`SELECT name FROM pragma_table_info('${t}') ORDER BY name`)
        .all()
        .map(r => r.name),
      rows<{ name: string }>(fresh, `SELECT name FROM pragma_table_info('${t}') ORDER BY name`).map(r => r.name),
      t,
    );
  // A session opened before the migration is still valid.
  const db = memoryD1();
  sql(
    db,
    `INSERT INTO accounts (id,email,created) VALUES ('a1','one@x.test','${T}');
    INSERT INTO sessions (hash,account_id,created,seen) VALUES ('${await sha256('old-token')}','a1','${T}','${new Date().toISOString()}')`,
  );
  assert.equal((await sessionAccount(db, req('pl_session=old-token')))!.id, 'a1');
});

/** How many of these calls ended each way: a refusal's key, or 'ok'. */
async function outcomes(calls: Promise<unknown>[]): Promise<Record<string, number>> {
  const n: Record<string, number> = {};
  for (const r of await Promise.allSettled(calls)) {
    const k = r.status === 'fulfilled' ? 'ok' : r.reason instanceof Refusal ? r.reason.key : String(r.reason);
    n[k] = (n[k] ?? 0) + 1;
  }
  return n;
}
test('codes sent all at once: 5 tries, no more', async () => {
  const cfg = cfgOf(memoryD1()),
    email = 'a@x.test';
  const s = (await startSignIn(cfg, { email, ip: IP })) as { code: string };
  const wrong = Array.from({ length: 50 }, (_, i) => String((Number(s.code) + 1 + i) % 1e6).padStart(6, '0'));
  assert.deepEqual(await outcomes(wrong.map(code => finishSignIn(cfg, { email, code }))), {
    'account.wrongCode': 4,
    'account.wrongCodeLast': 1,
    'account.tooManyTries': 45,
  });
  await refused(finishSignIn(cfg, { email, code: s.code }), 429, 'account.tooManyTries');
});
test('the right code works at the fifth try, and once only when sent twice at once', async () => {
  const cfg = cfgOf(memoryD1()),
    email = 'a@x.test';
  const s = (await startSignIn(cfg, { email, ip: IP })) as { code: string };
  const bad = s.code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) await refused(finishSignIn(cfg, { email, code: bad }), 400, 'account.wrongCode');
  assert.equal((await finishSignIn(cfg, { email, code: s.code })).created, true);
  await unwait(cfg.db);
  const again = (await startSignIn(cfg, { email, ip: IP })) as { code: string };
  const twice = await outcomes([1, 2].map(() => finishSignIn(cfg, { email, code: again.code })));
  assert.deepEqual(twice, { ok: 1, 'account.codeExpired': 1 });
});
test('passwords sent all at once: 10 wrong ones per address, no more; the right one is not counted', async () => {
  const cfg = cfgOf(memoryD1()),
    email = 'a@x.test',
    password = 'correct horse battery';
  await signUp(cfg, email, password);
  for (let i = 0; i < 12; i++) await passwordSignIn(cfg, { email, password, ip: '10.3.0.1' });
  const wrong = Array.from({ length: 20 }, (_, i) => passwordSignIn(cfg, { email, password: `wrong ${i}`, ip: `10.4.0.${i}` }));
  assert.deepEqual(await outcomes(wrong), { 'account.wrongPassword': 10, 'account.tooManyPasswordTries': 10 });
  // An address at its limit leaves the other people of the same IP address alone.
  for (let i = 0; i < 35; i++)
    await refused(passwordSignIn(cfg, { email, password: 'wrong', ip: '10.3.0.1' }), 429, 'account.tooManyPasswordTries');
  await refused(passwordSignIn(cfg, { email: 'b@x.test', password: 'wrong', ip: '10.3.0.1' }), 400, 'account.wrongPassword');
});
test('codes asked all at once: the sending limits hold', async () => {
  const cfg = cfgOf(memoryD1());
  const asked = Array.from({ length: 40 }, (_, i) => startSignIn(cfg, { email: `p${i}@x.test`, ip: IP }));
  assert.deepEqual(await outcomes(asked), { ok: 15, 'account.tooManyCodesDevice': 25 });
});
test('changing the password: 10 wrong current ones, even all at once; signing in is not blocked by them', async () => {
  const cfg = cfgOf(memoryD1()),
    email = 'a@x.test',
    current = 'correct horse battery',
    next = 'plum kettle orbit';
  const { accountId } = await signUp(cfg, email, current);
  // The right one is not counted, even when the new password is refused.
  for (let i = 0; i < 12; i++)
    await refused(setPassword(cfg, accountId, { current, password: 'short' }, null), 400, 'account.passwordTooShort');
  const wrong = Array.from({ length: 20 }, (_, i) => setPassword(cfg, accountId, { current: `wrong ${i}`, password: next }, null));
  assert.deepEqual(await outcomes(wrong), { 'account.wrongPassword': 10, 'account.tooManyPasswordTries': 10 });
  await refused(setPassword(cfg, accountId, { current, password: next }, null), 429, 'account.tooManyPasswordTries');
  assert.equal((await passwordSignIn(cfg, { email, password: current, ip: IP })).accountId, accountId);
  // A password chosen again by an emailed code starts afresh.
  await unwait(cfg.db);
  const reset = (await startReset(cfg, { email, ip: IP }))!;
  await finishReset(cfg, { email, code: reset.code, password: next });
  await setPassword(cfg, accountId, { current: next, password: 'violet tundra ferry' }, null);
});
