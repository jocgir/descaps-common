// Who belongs to a group. Signing in never makes anyone a member: an account belongs to a group only when one of its
// confirmed addresses is the email of an active member of that group (the members table, managed by the group's
// organizers).
//
// One exception keeps older access working: a member tied to an account by a personal link from before shared
// accounts (members.account_id), who has no email, still belongs through that tie. So does every member tied to an
// account that has no confirmed address at all (it was made by such a link). No new tie of this kind is made: a
// personal link is now an invitation (below), and the address the person confirms becomes the member's email.
import { refuse, now } from '../groups/utils.ts';
import { sha256 } from './crypto.ts';

/**
 * The SQL condition "member m belongs to account ?1" (bind the account id as the first parameter).
 */
export const MINE = `((m.email IS NOT NULL AND m.email IN (SELECT e.email FROM account_emails e WHERE e.account_id=?1))
  OR (m.account_id=?1 AND (m.email IS NULL OR NOT EXISTS (SELECT 1 FROM account_emails e WHERE e.account_id=?1))))`;

export interface MemberOfAccount {
  id: string;
  group_id: string;
  name: string;
  is_admin: number;
}
/** The account's active members, in every group. */
export async function accountMembers(db: D1Database, accountId: string): Promise<MemberOfAccount[]> {
  return (
    await db
      .prepare(`SELECT m.id, m.group_id, m.name, m.is_admin FROM members m WHERE m.active=1 AND ${MINE}`)
      .bind(accountId)
      .all<MemberOfAccount>()
  ).results;
}
/** The ids of the account's groups. */
export async function accountGroupIds(db: D1Database, accountId: string | null | undefined): Promise<string[]> {
  return accountId ? [...new Set((await accountMembers(db, accountId)).map(m => m.group_id))] : [];
}
/** Members tied to an account without an email (old personal links): the app asks that person to add an address. */
export async function needsEmail(db: D1Database, accountId: string): Promise<boolean> {
  return !(await db.prepare('SELECT 1 FROM account_emails WHERE account_id=?').bind(accountId).first());
}

// ---------- invitations: a member's personal link ----------

/** The salt of members.link_hash: links already sent keep working. */
export const INVITE_SALT = 'lien:';
export const inviteHash = (t: string): Promise<string> => sha256(INVITE_SALT + t);

export interface Invitation {
  group: string;
  groupName: string;
  member: string;
  name: string;
  email: string | null;
}
/** What a personal link invites to (an active member whose link is not used yet), or null. Shown before signing in. */
export async function invitation(db: D1Database, t: unknown): Promise<Invitation | null> {
  if (typeof t !== 'string' || !t) return null;
  const r = await db
    .prepare(
      'SELECT m.id, m.name, m.email, m.group_id, g.name gname FROM members m JOIN groups g ON g.id=m.group_id WHERE m.link_hash=? AND m.active=1',
    )
    .bind(await inviteHash(t))
    .first<{ id: string; name: string; email: string | null; group_id: string; gname: string }>();
  return r ? { group: r.group_id, groupName: r.gname, member: r.id, name: r.name, email: r.email } : null;
}
/**
 * A signed-in account accepts a personal link: the member's email becomes one of the account's confirmed addresses
 * (its primary one unless it chooses another), so the account now belongs to the group by that address. The link is
 * used up. The person states their own address; the organizer's link is only good for this first access.
 */
export async function acceptInvitation(db: D1Database, accountId: string, t: unknown, chosen?: unknown): Promise<{ group: string }> {
  const inv = await invitation(db, t);
  if (!inv) return refuse(404, 'account.inviteUsed');
  const mine = (
    await db
      .prepare(
        'SELECT e.email, (e.email=a.email) is_primary FROM account_emails e JOIN accounts a ON a.id=e.account_id WHERE e.account_id=?',
      )
      .bind(accountId)
      .all<{ email: string; is_primary: number }>()
  ).results;
  if (!mine.length) refuse(403, 'account.confirmedEmailRequired');
  const email =
    mine.find(e => e.email === chosen)?.email ??
    mine.find(e => e.email === inv.email)?.email ??
    mine.find(e => e.is_primary)?.email ??
    mine[0].email;
  const other = await db
    .prepare('SELECT name FROM members WHERE group_id=? AND email=? AND id<>?')
    .bind(inv.group, email, inv.member)
    .first<{ name: string }>();
  if (other) refuse(409, 'member.emailTaken', { name: other.name });
  await db.prepare('UPDATE members SET email=?, link_hash=NULL, last_seen=? WHERE id=?').bind(email, now(), inv.member).run();
  return { group: inv.group };
}
