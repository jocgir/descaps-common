// descaps-common 1.7.0: « Manage the group », the handler every app mounts (manageApi), its permissions, the app's hooks,
// and the screen's logic (ui/groupManageLogic.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryD1, sql, rows } from './d1.ts';
import { openSession } from '../accounts/index.ts';
import { manageApi, Refusal, type ManageApiOptions, type ManageView } from '../groups/index.ts';
import {
  memberTags,
  editorChoices,
  memberChange,
  splitMembers,
  draftsOf,
  subgroupsBody,
  subgroupsChanged,
  move,
} from '../ui/groupManageLogic.ts';

const T = '2026-01-01T00:00:00.000Z';
function setup() {
  const db = memoryD1();
  sql(
    db,
    `INSERT INTO accounts (id,email,created) VALUES ('acc-jules','jules@x.test','${T}'), ('acc-kim','kim@x.test','${T}'), ('acc-fan','fan@x.test','${T}'), ('acc-out','out@x.test','${T}');
    INSERT INTO account_emails (email,account_id,confirmed) SELECT email, id, created FROM accounts;
    INSERT INTO groups (id,name,created,created_by) VALUES ('G','Family','${T}','acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,created) VALUES
      ('jules','G','Jules','jules@x.test','acc-jules',1,1,'${T}'), ('kim','G','Kim','kim@x.test',NULL,1,1,'${T}'),
      ('fan','G','Fanny','fan@x.test',NULL,0,1,'${T}'), ('luc','G','Luc',NULL,NULL,0,1,'${T}');`,
  );
  return db;
}
async function cookieOf(db: D1Database, accountId: string): Promise<string> {
  const s = await openSession(db, new Request('https://x.test/'), accountId);
  await s.stmt.run();
  return `pl_session=${s.token}`;
}
/** Calls the handler as an app would: under /api/groups/G/manage. */
async function call(db: D1Database, cookie: string, method: string, path: string, body?: unknown, more: Partial<ManageApiOptions> = {}) {
  const req = new Request(`https://potluck.descaps.ca/api/groups/G/manage${path}`, {
    method,
    headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  try {
    const r = await manageApi(db, req, { app: 'potluck', groupId: 'G', path, imageBase: '/api/account/images', ...more });
    return r ? { status: r.status, view: (await r.json()) as ManageView } : null;
  } catch (e) {
    if (e instanceof Refusal) return { status: e.status, key: e.key };
    throw e;
  }
}

test('manageApi: the view, with addresses and images for managers only', async () => {
  const db = setup(),
    jules = await cookieOf(db, 'acc-jules'),
    fan = await cookieOf(db, 'acc-fan');
  sql(db, `INSERT INTO account_images (id,account_id,data,created) VALUES ('img1','acc-kim','data:image/webp;base64,AA==','${T}')`);
  sql(db, "UPDATE accounts SET image_id='img1' WHERE id='acc-kim'");
  const a = await call(db, jules, 'GET', '');
  assert.equal(a?.status, 200);
  assert.equal(a!.view!.admin, true);
  assert.equal(a!.view!.members.find(m => m.id === 'kim')!.email, 'kim@x.test');
  assert.equal(a!.view!.members.find(m => m.id === 'kim')!.image, '/api/account/images/img1');
  const b = await call(db, fan, 'GET', '');
  assert.equal(b!.view!.admin, false);
  assert.equal(b!.view!.members.find(m => m.id === 'kim')!.email, undefined, 'a member sees no address');
});

test('manageApi: only managers change anything; others, and strangers, are refused', async () => {
  const db = setup(),
    fan = await cookieOf(db, 'acc-fan'),
    out = await cookieOf(db, 'acc-out');
  for (const [path, body] of [
    ['/name', { name: 'X' }],
    ['/members', { name: 'Y' }],
    ['/members/luc', { name: 'Z' }],
    ['/members/luc/remove', {}],
    ['/families', { families: [] }],
  ] as const) {
    assert.deepEqual(await call(db, fan, 'POST', path, body), { status: 403, key: 'group.adminOnly' }, `member: ${path}`);
    assert.deepEqual(await call(db, out, 'POST', path, body), { status: 403, key: 'group.notMember' }, `stranger: ${path}`);
  }
  // Even oneself: a member renames themselves elsewhere (their app's profile), not here.
  assert.deepEqual(await call(db, fan, 'POST', '/members/fan', { name: 'Flo' }), { status: 403, key: 'group.adminOnly' });
  assert.deepEqual(await call(db, out, 'GET', ''), { status: 403, key: 'group.notMember' });
  assert.deepEqual(await call(db, '', 'GET', ''), { status: 401, key: 'account.signInRequired' });
  assert.deepEqual(rows(db, "SELECT name FROM groups WHERE id='G'"), [{ name: 'Family' }]);
  assert.equal(rows(db, "SELECT * FROM members WHERE group_id='G'").length, 4);
});

test('manageApi: other paths and methods are not its own', async () => {
  const db = setup(),
    jules = await cookieOf(db, 'acc-jules');
  assert.equal(await call(db, jules, 'GET', '/name'), null);
  assert.equal(await call(db, jules, 'POST', ''), null);
  assert.equal(await call(db, jules, 'POST', '/dishes'), null);
  assert.equal(await call(db, jules, 'POST', '/members/luc/diet'), null);
});

test('manageApi: a manager renames, adds, edits, sets couples and parents, removes, and saves sub-groups', async () => {
  const db = setup(),
    jules = await cookieOf(db, 'acc-jules');
  assert.equal((await call(db, jules, 'POST', '/name', { name: 'The Family' }))!.view!.name, 'The Family');
  const add = await call(db, jules, 'POST', '/members', { name: 'Baby' });
  const baby = add!.view!.added!;
  assert.ok(add!.view!.members.some(m => m.id === baby && m.name === 'Baby'));
  let v = (await call(db, jules, 'POST', `/members/${baby}`, { parents: ['jules', 'kim'] }))!.view!;
  assert.deepEqual(v.members.find(m => m.id === baby)!.parents.sort(), ['jules', 'kim']);
  v = (await call(db, jules, 'POST', '/members/kim', { partner: 'jules' }))!.view!;
  assert.equal(v.members.find(m => m.id === 'jules')!.partner, 'kim');
  assert.deepEqual(await call(db, jules, 'POST', '/members/luc', { email: 'kim@x.test' }), { status: 409, key: 'member.emailTaken' });
  v = (await call(db, jules, 'POST', '/members/fan', { admin: true }))!.view!;
  assert.equal(v.members.find(m => m.id === 'fan')!.admin, true);
  v = (await call(db, jules, 'POST', '/members/luc', { active: false }))!.view!;
  v = (await call(db, jules, 'POST', '/members/luc', { memory: true }))!.view!;
  assert.deepEqual([v.members.find(m => m.id === 'luc')!.active, v.members.find(m => m.id === 'luc')!.memory], [false, true]);
  assert.deepEqual(await call(db, jules, 'POST', '/members/luc', { active: true }), { status: 400, key: 'member.unsetMemoryFirst' });
  v = (await call(db, jules, 'POST', '/families', {
    families: [
      { name: 'Kids', members: [baby, 'nobody'] },
      { name: 'Parents', members: ['jules', 'kim'] },
    ],
  }))!.view!;
  assert.deepEqual(
    v.families.map(f => [f.name, f.members]),
    [
      ['Kids', [baby]],
      ['Parents', ['jules', 'kim']],
    ],
  );
  assert.deepEqual(await call(db, jules, 'POST', '/families', { families: [{ name: '' }] }), { status: 400, key: 'family.nameRequired' });
  const r = await call(db, jules, 'POST', `/members/${baby}/remove`);
  assert.equal(r!.view!.kept, false);
  assert.ok(!r!.view!.members.some(m => m.id === baby));
  assert.deepEqual(await call(db, jules, 'POST', '/members/jules/remove'), { status: 403, key: 'member.ownerStays' });
  assert.deepEqual(await call(db, jules, 'POST', '/members/nobody/remove'), { status: 404, key: 'member.notFound' });
});

test('manageApi: the app adds its own (statements, after an addition, a past to keep, the view)', async () => {
  const db = setup(),
    jules = await cookieOf(db, 'acc-jules');
  const seen: string[] = [];
  const hooks: Partial<ManageApiOptions> = {
    memberStmts: (_ctx, id, b) =>
      b.diet !== undefined ? [db.prepare('UPDATE members SET diet=? WHERE id=?').bind(JSON.stringify(b.diet), id)] : [],
    added: (_ctx, m, b) => ({ mailed: !!(b.send && m.email) }),
    changed: (_ctx, id, change) => {
      seen.push(`${id}:${Object.keys(change).join(',')}`);
    },
    keep: (_ctx, id) => id === 'luc',
    view: (_ctx, v) => {
      v.extra = { canMail: false };
      for (const m of v.members) m.extra = { dishes: m.id === 'kim' ? 2 : 0 };
    },
  };
  let r = await call(db, jules, 'POST', '/members/luc', { name: 'Luc C.', diet: { vegan: true } }, hooks);
  assert.deepEqual(rows(db, "SELECT name, diet FROM members WHERE id='luc'"), [{ name: 'Luc C.', diet: '{"vegan":true}' }]);
  assert.deepEqual(seen, ['luc:name']);
  assert.deepEqual(r!.view!.extra, { canMail: false });
  assert.deepEqual(r!.view!.members.find(m => m.id === 'kim')!.extra, { dishes: 2 });
  r = await call(db, jules, 'POST', '/members', { name: 'Ana', email: 'ana@x.test', send: true }, hooks);
  assert.equal((r!.view as ManageView & { mailed: boolean }).mailed, true);
  r = await call(db, jules, 'POST', '/members/luc/remove', undefined, hooks);
  assert.equal(r!.view!.kept, true, "a past of the app's own keeps the member, inactive");
  assert.deepEqual(rows(db, "SELECT active FROM members WHERE id='luc'"), [{ active: 0 }]);
});

test('manageApi: a manager who drops their own role gets the member view back', async () => {
  const db = setup(),
    kim = await cookieOf(db, 'acc-kim');
  const r = await call(db, kim, 'POST', '/members/kim', { admin: false });
  assert.equal(r!.view!.admin, false);
  assert.equal(r!.view!.members.find(m => m.id === 'jules')!.email, undefined);
});

// ---------- the screen's logic ----------

const V: ManageView = {
  id: 'G',
  name: 'Family',
  me: 'kim',
  admin: true,
  owner: 'jules',
  families: [{ id: 'f1', name: 'Kids', members: ['luc'] }],
  members: [
    {
      id: 'jules',
      name: 'Jules',
      active: true,
      memory: false,
      admin: true,
      owner: true,
      partner: 'kim',
      parents: [],
      families: [],
      canLogin: true,
    },
    {
      id: 'kim',
      name: 'kim',
      active: true,
      memory: false,
      admin: true,
      owner: false,
      partner: 'jules',
      parents: [],
      families: [],
      canLogin: true,
    },
    {
      id: 'luc',
      name: 'Luc',
      active: true,
      memory: false,
      admin: false,
      owner: false,
      partner: null,
      parents: ['jules', 'kim'],
      families: ['f1'],
      canLogin: false,
    },
    {
      id: 'old',
      name: 'Aldo',
      active: false,
      memory: true,
      admin: false,
      owner: false,
      partner: null,
      parents: [],
      families: [],
      canLogin: false,
    },
  ],
};

test('screen: members split and sorted, their tags', () => {
  const s = splitMembers(V);
  assert.deepEqual(
    s.active.map(m => m.id),
    ['jules', 'kim', 'luc'],
    'by name, case aside',
  );
  assert.deepEqual(
    s.former.map(m => m.id),
    ['old'],
  );
  assert.deepEqual(memberTags(V.members[0], V), [{ key: 'manage.owner' }, { key: 'manage.partnerOf', params: { name: 'kim' } }]);
  assert.deepEqual(memberTags(V.members[2], V), [
    { key: 'manage.childOf', params: { names: 'Jules, kim' } },
    { key: 'manage.inSubgroup', params: { name: 'Kids' } },
    { key: 'manage.noLogin' },
  ]);
  assert.deepEqual(memberTags(V.members[3], V), [{ key: 'manage.inMemory' }, { key: 'manage.noLogin' }]);
});

test('screen: the editor offers active partners and parents who sign in; only the owner unlocks the owner', () => {
  const c = editorChoices(V.members[0], V);
  assert.deepEqual([c.lockRole, c.lockActive, c.removable], [true, true, false], 'Kim cannot demote the owner');
  assert.deepEqual(
    c.partners.map(m => m.id),
    ['kim', 'luc'],
  );
  assert.deepEqual(
    c.parents.map(m => m.id),
    ['kim'],
  );
  const asOwner = editorChoices(V.members[0], { ...V, me: 'jules' });
  assert.deepEqual([asOwner.lockRole, asOwner.lockActive], [false, false]);
  assert.equal(editorChoices(V.members[3], V).lockActive, true, 'in memory: not reactivated by mistake');
});

test('screen: the change sent for a member', () => {
  assert.deepEqual(
    memberChange(V.members[2], { name: ' Luc ', email: ' ', partner: '', parents: ['kim', 'kim', 'luc'], admin: false, active: true }),
    { name: 'Luc', email: null, partner: null, parents: ['kim'], admin: false, active: true },
  );
  assert.deepEqual(
    memberChange(V.members[0], { name: 'Jules', email: 'j@x.test', partner: 'kim', parents: [] }),
    { name: 'Jules', email: 'j@x.test', partner: 'kim', parents: [] },
    'locked boxes are not sent',
  );
  assert.equal('active' in memberChange(V.members[3], { name: 'Aldo', email: '', partner: '', parents: [], active: true }), false);
});

test('screen: sub-groups drafted, reordered, sent only when changed', () => {
  let d = draftsOf(V);
  assert.equal(subgroupsChanged(d, V), false);
  d.push({ id: '', name: ' Adults ', members: ['jules', 'kim', 'gone'] });
  assert.equal(subgroupsChanged(d, V), true);
  d = move(d, 1, 0);
  assert.deepEqual(subgroupsBody(d, V), {
    families: [
      { name: 'Adults', members: ['jules', 'kim'] },
      { id: 'f1', name: 'Kids', members: ['luc'] },
    ],
  });
  assert.deepEqual(move([1, 2, 3], 0, 5), [1, 2, 3]);
  d[1].members.reverse();
  assert.equal(subgroupsChanged([d[1]], V), false, 'the order of members does not count');
});
