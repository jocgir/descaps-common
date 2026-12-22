// The server side of « Manage the group », the same in every app: one handler each app mounts under the same route
// (/api/groups/:gid/manage), whatever its router. It covers the group's name, its members (add, rename, email,
// manager, active, in memory, remove), couples, responsible parents and sub-groups (the `families` table), with the
// shared rules (rules.ts). What is the app's own (Potluck's dish categories, its Resend key, a member's diet…) stays
// in the app: hooks let it add to a member's change, keep a member who has a past in it, and add to the view.
//
// Routes, relative to the mount point (bodies are JSON; every answer is the screen's view, ManageView):
//   GET  ''                       the view: any active member; managers also see addresses and logins
//   POST /name                    { name }
//   POST /members                 { name, email?, admin?, ...app's own }   the answer's `added` is the new member's id
//   POST /members/:id             { name?, email?, admin?, active?, memory?, parents?, partner?, ...app's own }
//   POST /members/:id/remove      a member with a past in the group stays, inactive (the answer's `kept`)
//   POST /families                { families: [{ id?, name, members }] }   the sub-groups, in order
// Every change is for the group's managers only; anyone else is refused (403 group.adminOnly).
// Refusals are thrown (Refusal): the app answers them in the person's language, as for the rest of its API.
import { refuse } from './utils.ts';
import {
  membership,
  needAdmin,
  readGroup,
  renameGroup,
  addMember,
  updateMemberStmts,
  removeMember,
  saveFamilies,
  memberOf,
} from './rules.ts';
import { sessionAccount, type SessionAccount } from '../accounts/session.ts';
import { memberImageIds, imageUrl } from '../accounts/images.ts';
import type { AppId } from '../apps/index.ts';
import type { Ctx, MemberChange, ManageView } from './types.ts';

export type { ManageView, ManageMemberView } from './types.ts';

export interface ManageApiOptions {
  /** The app serving the screen: the members' images are the ones they chose for it. */
  app: AppId;
  /** The group's id (from the app's route). */
  groupId: string;
  /** The path under the mount point: '' for the view, '/members', '/members/abc/remove'… */
  path: string;
  /** The JSON body, when the app's router has read it already; otherwise it is read from the request. */
  body?: Record<string, unknown>;
  /** The signed-in account, if the app has read it already. */
  account?: SessionAccount | null;
  /** Where account images are served (the « My account » mount point + '/images'); without it, no images. */
  imageBase?: string;
  /** The app's own statements for a member's change (e.g. Potluck: dietary needs), run in the same batch. */
  memberStmts?: (ctx: Ctx, id: string, body: Record<string, unknown>) => Promise<D1PreparedStatement[]> | D1PreparedStatement[];
  /** After a member is added (e.g. Potluck: an invitation email). What it returns is added to the answer. */
  added?: (
    ctx: Ctx,
    member: { id: string; name: string; email: string | null },
    body: Record<string, unknown>,
  ) => Promise<object | void> | object | void;
  /** After a member's change was saved (e.g. Pigeon: their name in past exchanges). */
  changed?: (ctx: Ctx, id: string, change: MemberChange) => Promise<void> | void;
  /** Whether a member has a past of the app's own in the group (e.g. Pigeon: an exchange), so stays inactive when removed. */
  keep?: (ctx: Ctx, id: string) => Promise<boolean> | boolean;
  /** Adds the app's own to the view (e.g. a member's `extra`, the group's `extra`) before it is sent. */
  view?: (ctx: Ctx, view: ManageView) => Promise<void> | void;
}

const json = (x: unknown): Response =>
  new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

const CHANGE_KEYS = ['name', 'email', 'admin', 'active', 'memory', 'parents', 'partner'] as const;

/** The screen's view of a group: readGroup, with each member's image in this app. */
export async function manageView(db: D1Database, ctx: Ctx, o: Pick<ManageApiOptions, 'app' | 'imageBase' | 'view'>): Promise<ManageView> {
  const v: ManageView = await readGroup(db, ctx);
  if (o.imageBase) {
    const ids = await memberImageIds(db, ctx.g.id, o.app);
    for (const m of v.members) m.image = ids[m.id] ? imageUrl(o.imageBase, ids[m.id]) : null;
  }
  await o.view?.(ctx, v);
  return v;
}

/** Handles a request of « Manage the group », or returns null when the path and method are none of its routes. */
export async function manageApi(db: D1Database, req: Request, o: ManageApiOptions): Promise<Response | null> {
  const path = o.path.replace(/\/+$/, ''),
    method = req.method.toUpperCase();
  const member = /^\/members\/([^/]+)(\/remove)?$/.exec(path);
  const known = path === '' || path === '/name' || path === '/members' || path === '/families' || !!member;
  if (!known || (path === '' ? method !== 'GET' : method !== 'POST' && method !== 'PUT')) return null;

  const a = o.account ?? (await sessionAccount(db, req));
  if (!a) return refuse(401, 'account.signInRequired');
  const ctx = await membership(db, a, o.groupId);
  const view = async (extra: object = {}): Promise<Response> => {
    // The member who acts may have changed (their own name, their role): read it again.
    const again = await membership(db, a, o.groupId).catch(() => null);
    return json({ ...(again ? await manageView(db, again, o) : null), ...extra });
  };
  if (path === '') return view();

  needAdmin(ctx.m);
  let b = o.body;
  if (!b) {
    try {
      b = (await req.json()) as Record<string, unknown>;
    } catch {
      b = {};
    }
    if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
  }
  if (path === '/name') {
    await renameGroup(db, ctx, b.name);
    return view();
  }
  if (path === '/families') {
    await saveFamilies(db, ctx, b.families);
    return view();
  }
  if (path === '/members') {
    const m = await addMember(db, ctx, { name: b.name, email: b.email, admin: b.admin });
    const more = await o.added?.(ctx, m, b);
    return view({ ...(more || {}), added: m.id });
  }
  let id = '';
  try {
    id = decodeURIComponent(member![1]);
  } catch {
    return refuse(404, 'member.notFound');
  }
  if (member![2]) {
    await memberOf(db, ctx.g.id, id);
    const r = await removeMember(db, ctx, id, !!(await o.keep?.(ctx, id)));
    return view({ kept: r.kept });
  }
  const change: MemberChange = {};
  for (const k of CHANGE_KEYS) if (b[k] !== undefined) change[k] = b[k];
  const stmts = await updateMemberStmts(db, ctx, id, change);
  if (o.memberStmts) stmts.push(...(await o.memberStmts(ctx, id, b)));
  await db.batch(stmts);
  await o.changed?.(ctx, id, change);
  return view();
}
