// The group rules, on an in-memory database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryD1, sql, rows } from './d1.ts';
import {
  accountLang,
  setAccountLang,
  membership,
  myGroups,
  addMember,
  updateMember,
  updateMemberStmts,
  removeMember,
  saveFamilies,
  renameGroup,
  createGroup,
  readGroup,
  newGroupStmts,
  Refusal,
  type Ctx,
} from '../groups/index.ts';

const T = '2026-01-01T00:00:00.000Z';
function setup() {
  const db = memoryD1();
  sql(
    db,
    `INSERT INTO accounts (id,email,created) VALUES ('acc-jules','jules@x.test','${T}'), ('acc-kim','kim@x.test','${T}'), ('acc-fan','fan@x.test','${T}');
    INSERT INTO account_emails (email,account_id,confirmed) SELECT email, id, created FROM accounts;
    INSERT INTO groups (id,name,created,created_by) VALUES ('G','Family','${T}','acc-jules'), ('H','Office','${T}','acc-fan');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,created) VALUES
      ('jules','G','Jules','jules@x.test','acc-jules',1,1,'${T}'), ('kim','G','Kim','kim@x.test',NULL,1,1,'${T}'),
      ('fan','G','Fanny','fan@x.test',NULL,0,1,'${T}'), ('luc','G','Luc',NULL,NULL,0,1,'${T}'),
      ('autre','H','Fanny','fan@x.test','acc-fan',1,1,'${T}');`,
  );
  return db;
}
const refused = async (p: Promise<unknown>, status: number, key?: string) => {
  await assert.rejects(p, (e: unknown) => e instanceof Refusal && e.status === status && (!key || e.key === key));
};
const as = async (db: D1Database, acc: string, email: string, g = 'G'): Promise<Ctx> => membership(db, { id: acc, email }, g);

test('membership: by linked account or by email; others are refused', async () => {
  const db = setup();
  assert.equal((await as(db, 'acc-jules', 'jules@x.test')).m.id, 'jules');
  assert.equal((await as(db, 'acc-kim', 'kim@x.test')).m.id, 'kim'); // by email
  await refused(as(db, 'acc-jules', 'jules@x.test', 'H'), 403, 'group.notMember');
  assert.deepEqual(
    (await myGroups(db, { id: 'acc-fan', email: 'fan@x.test' })).map(g => [g.id, g.admin, g.owner]),
    [
      ['G', false, false],
      ['H', true, true],
    ],
  );
});

test('members: only managers add, couples go both ways, a child gets parents who log in', async () => {
  const db = setup(),
    jules = await as(db, 'acc-jules', 'jules@x.test'),
    fan = await as(db, 'acc-fan', 'fan@x.test');
  await refused(addMember(db, fan, { name: 'Intruder' }), 403);
  const m = await addMember(db, jules, { name: 'Baby' });
  await updateMember(db, jules, 'jules', { partner: 'kim' });
  assert.deepEqual(rows(db, 'SELECT * FROM partners ORDER BY member_id'), [
    { member_id: 'jules', partner_id: 'kim' },
    { member_id: 'kim', partner_id: 'jules' },
  ]);
  await updateMember(db, jules, 'fan', { partner: 'jules' }); // Jules leaves Kim for Fanny: Kim is single again
  assert.deepEqual(rows(db, 'SELECT * FROM partners ORDER BY member_id'), [
    { member_id: 'fan', partner_id: 'jules' },
    { member_id: 'jules', partner_id: 'fan' },
  ]);
  await refused(updateMember(db, jules, m.id, { parents: ['luc'] }), 400, 'member.parentCannotLogin'); // Luc doesn't log in
  await updateMember(db, jules, m.id, { parents: ['jules', 'kim'] });
  assert.equal(rows(db, 'SELECT * FROM guardians WHERE child_id=?', m.id).length, 2);
  // Fanny may rename herself, nothing more.
  await updateMember(db, fan, 'fan', { name: 'Flo', admin: true });
  assert.deepEqual(rows(db, "SELECT name, is_admin FROM members WHERE id='fan'"), [{ name: 'Flo', is_admin: 0 }]);
  await refused(updateMember(db, fan, 'luc', { name: 'X' }), 403);
  // An app adds its own statements to the same batch.
  const stmts = await updateMemberStmts(db, jules, 'luc', { name: 'Luc C.' });
  await db.batch([...stmts, db.prepare("UPDATE members SET diet='{}' WHERE id='luc'")]);
  assert.deepEqual(rows(db, "SELECT name, diet FROM members WHERE id='luc'"), [{ name: 'Luc C.', diet: '{}' }]);
});

test('the owner and the last organizer stay', async () => {
  const db = setup(),
    jules = await as(db, 'acc-jules', 'jules@x.test'),
    kim = await as(db, 'acc-kim', 'kim@x.test');
  await refused(updateMember(db, kim, 'jules', { admin: false }), 403); // Kim can't demote the owner
  await refused(removeMember(db, kim, 'jules'), 403);
  await updateMember(db, jules, 'kim', { admin: false }); // the owner can demote Kim…
  await refused(updateMember(db, jules, 'jules', { admin: false }), 400); // …but someone must stay organizer
  assert.equal((await readGroup(db, jules)).owner, 'jules');
});

test('removing: someone with a past stays as inactive, otherwise disappears from everything', async () => {
  const db = setup(),
    jules = await as(db, 'acc-jules', 'jules@x.test');
  sql(
    db,
    `INSERT INTO events (id,group_id,title,created) VALUES ('e','G','Christmas','${T}');
    INSERT INTO categories (id,group_id,name,emoji,pos) VALUES ('c','G','Desserts','🍰',0);
    INSERT INTO dishes (id,group_id,event_id,member_id,category_id,real_name,created) VALUES ('d','G','e','fan','c','Pie','${T}');`,
  );
  await saveFamilies(db, jules, [{ name: 'Gagnon', members: ['fan', 'luc'] }]);
  assert.deepEqual(await removeMember(db, jules, 'fan'), { kept: true });
  assert.deepEqual(rows(db, "SELECT active, email FROM members WHERE id='fan'"), [{ active: 0, email: null }]);
  assert.deepEqual(await removeMember(db, jules, 'luc'), { kept: false });
  assert.deepEqual(rows(db, "SELECT * FROM members WHERE id='luc'"), []);
  assert.deepEqual(rows(db, "SELECT * FROM member_families WHERE member_id='luc'"), []);
  assert.deepEqual(await removeMember(db, jules, 'kim', true), { kept: true }); // the app says Kim has a past (a gift draw)
});

test('families: renamed, reordered, refilled; past meals keep their guests', async () => {
  const db = setup(),
    jules = await as(db, 'acc-jules', 'jules@x.test');
  sql(
    db,
    `INSERT INTO events (id,group_id,title,date,audience,created) VALUES ('old','G','Before','2020-01-01','{"all":false,"families":["f1"],"add":[],"remove":[]}','${T}');`,
  );
  await saveFamilies(db, jules, [{ id: 'f1', name: 'Tremblay', members: ['jules'] }]);
  const f1 = rows<{ id: string }>(db, 'SELECT id FROM families')[0].id;
  sql(db, `UPDATE events SET audience='{"all":false,"families":["${f1}"],"add":[],"remove":[]}' WHERE id='old'`);
  await saveFamilies(db, jules, [
    { name: 'Gagnon', members: ['fan'] },
    { id: f1, name: 'Tremblay', members: ['jules', 'kim', 'zzz'] },
  ]);
  const v = await readGroup(db, jules);
  assert.deepEqual(
    v.families.map(f => [f.name, f.members.sort()]),
    [
      ['Gagnon', ['fan']],
      ['Tremblay', ['jules', 'kim']],
    ],
  );
  // Kim joined Tremblay after that meal: the meal's list was frozen to who was there.
  assert.deepEqual(JSON.parse(rows<{ audience: string }>(db, "SELECT audience FROM events WHERE id='old'")[0].audience).add, ['jules']);
  await refused(saveFamilies(db, jules, [{ name: '' }]), 400);
});

test("creating and renaming a group; managers see emails and logins, others don't", async () => {
  const db = setup(),
    jules = await as(db, 'acc-jules', 'jules@x.test');
  const c = await createGroup(db, { id: 'acc-fan', email: 'fan@x.test' }, { name: 'Cousins draw', memberName: 'Fanny' });
  const fan = await as(db, 'acc-fan', 'fan@x.test', c.id);
  assert.ok(fan.m.is_admin);
  assert.equal(rows(db, 'SELECT * FROM categories WHERE group_id=?', c.id).length, 7); // ready for Potluck
  assert.equal(await renameGroup(db, fan, '  Cousins  '), 'Cousins');
  await refused(
    Promise.resolve().then(() => newGroupStmts(db, { accountId: 'x', name: '', memberName: 'X' })),
    400,
  );
  assert.equal((await readGroup(db, jules)).members.find(m => m.id === 'kim')?.email, 'kim@x.test');
  const asFlo = await as(db, 'acc-fan', 'fan@x.test');
  assert.ok(!('email' in (await readGroup(db, asFlo)).members[0]));
});

test('a refusal carries a key and params, and reads in either language', async () => {
  const db = setup(),
    jules = await as(db, 'acc-jules', 'jules@x.test');
  const e = await addMember(db, jules, { name: 'Maude', email: 'kim@x.test' }).catch(x => x);
  assert.ok(e instanceof Refusal);
  assert.deepEqual([e.status, e.key, e.params], [409, 'member.emailTaken', { name: 'Kim' }]);
  assert.equal(e.message, 'This email is already used by Kim');
  assert.equal(e.text('fr'), 'Ce courriel est déjà utilisé par Kim');
  assert.equal(e.text('en'), 'This email is already used by Kim');
});

test("a new group gets its default categories in the creator's language", async () => {
  const db = setup();
  const fr = await createGroup(db, { id: 'acc-kim', email: 'kim@x.test' }, { name: 'Gagnon', memberName: 'Kim' }, 'fr');
  const en = await createGroup(db, { id: 'acc-kim', email: 'kim@x.test' }, { name: 'Tremblay', memberName: 'Kim' }, 'en');
  const names = (g: string) => rows<{ name: string }>(db, 'SELECT name FROM categories WHERE group_id=? ORDER BY pos', g).map(c => c.name);
  assert.equal(names(fr.id)[0], 'Entrées');
  assert.deepEqual(names(en.id), ['Starters', 'Main dishes', 'Sides', 'Salads', 'Desserts', 'Drinks', 'Other']);
});

test('the language a person chose stays on their account', async () => {
  const db = setup();
  assert.equal(await accountLang(db, 'acc-kim'), null);
  await setAccountLang(db, 'acc-kim', 'ht');
  assert.equal(await accountLang(db, 'acc-kim'), 'ht');
  await setAccountLang(db, 'acc-kim', null);
  assert.equal(await accountLang(db, 'acc-kim'), null);
  assert.equal(await accountLang(db, null), null);
});
