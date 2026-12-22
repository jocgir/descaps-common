// « Manage the group »: what the screen shows and sends, without the DOM (tested alone). The page (groupManage.ts)
// draws it and calls manageApi.
import type { ManageView, ManageMemberView } from '../groups/types.ts';
import type { GroupTextKey } from './groupText.ts';
import type { Params } from '../i18n/index.ts';

/** A tag on a member's row: a text key and its arguments. */
export interface Tag {
  key: GroupTextKey;
  params?: Params;
}

export const memberById = (v: ManageView, id: string | null | undefined): ManageMemberView | undefined =>
  id ? v.members.find(m => m.id === id) : undefined;
const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/** Active members first (by name), then former ones (inactive or in memory). */
export function splitMembers(v: ManageView): { active: ManageMemberView[]; former: ManageMemberView[] } {
  const all = [...v.members].sort(byName);
  return { active: all.filter(m => m.active), former: all.filter(m => !m.active) };
}

/** The tags of a member's row: role, state, partner, responsible parents, sub-groups, login. */
export function memberTags(m: ManageMemberView, v: ManageView): Tag[] {
  const name = (id: string): string | undefined => memberById(v, id)?.name;
  const t: Tag[] = [];
  if (m.owner) t.push({ key: 'manage.owner' });
  else if (m.admin) t.push({ key: 'manage.manager' });
  if (m.memory) t.push({ key: 'manage.inMemory' });
  else if (!m.active) t.push({ key: 'manage.inactive' });
  const partner = m.partner ? name(m.partner) : undefined;
  if (partner) t.push({ key: 'manage.partnerOf', params: { name: partner } });
  const parents = m.parents.map(name).filter((x): x is string => !!x);
  if (parents.length) t.push({ key: 'manage.childOf', params: { names: parents.join(', ') } });
  for (const f of m.families) {
    const s = v.families.find(x => x.id === f);
    if (s) t.push({ key: 'manage.inSubgroup', params: { name: s.name } });
  }
  if (!m.canLogin) t.push({ key: 'manage.noLogin' });
  return t;
}

/** What the editor of a member allows: whom they may be the partner of, who may be their responsible parent, what is locked. */
export function editorChoices(
  m: ManageMemberView,
  v: ManageView,
): {
  partners: ManageMemberView[];
  parents: ManageMemberView[];
  lockRole: boolean;
  lockActive: boolean;
  removable: boolean;
} {
  const meOwner = !!memberById(v, v.me)?.owner;
  const others = v.members.filter(x => x.id !== m.id && (x.active || x.id === m.partner)).sort(byName);
  // Only the owner drops their own role or deactivates themselves (rules.updateMemberStmts).
  const lock = m.owner && !meOwner;
  return {
    partners: others,
    parents: others.filter(x => x.active && x.canLogin),
    lockRole: lock,
    lockActive: lock || m.memory,
    removable: !m.owner,
  };
}

/** The values of a member's editor, as read from the form. */
export interface EditorValues {
  name: string;
  email: string;
  admin?: boolean; // undefined when locked
  active?: boolean; // undefined when locked
  partner: string; // '' for none
  parents: string[];
}
/** The change sent for a member: only what may change, the email trimmed (null when empty). */
export function memberChange(m: ManageMemberView, x: EditorValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: x.name.trim(),
    email: x.email.trim() || null,
    partner: x.partner || null,
    parents: [...new Set(x.parents)].filter(p => p !== m.id),
  };
  if (x.admin !== undefined) body.admin = x.admin;
  if (x.active !== undefined && !m.memory) body.active = x.active;
  return body;
}

/** A sub-group as the screen edits it: `id` is empty until it is saved. */
export interface SubgroupDraft {
  id: string;
  name: string;
  members: string[];
}
export const draftsOf = (v: ManageView): SubgroupDraft[] => v.families.map(f => ({ id: f.id, name: f.name, members: [...f.members] }));
/** The sub-groups sent: in order, named, each member once and still in the group; a new one has no id. */
export function subgroupsBody(drafts: SubgroupDraft[], v: ManageView): { families: { id?: string; name: string; members: string[] }[] } {
  const ids = new Set(v.members.map(m => m.id));
  return {
    families: drafts.map(d => ({
      ...(d.id ? { id: d.id } : {}),
      name: d.name.trim(),
      members: [...new Set(d.members)].filter(x => ids.has(x)),
    })),
  };
}
/** Whether the drafts differ from what is saved (the « Save » button waits for a change). */
export function subgroupsChanged(drafts: SubgroupDraft[], v: ManageView): boolean {
  const key = (l: { id: string; name: string; members: string[] }[]) =>
    JSON.stringify(l.map(f => [f.id, f.name.trim(), [...f.members].sort()]));
  return key(drafts) !== key(draftsOf(v));
}
/** Moves an item of a list (the sub-groups' order). */
export function move<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length || to < 0 || to >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}
