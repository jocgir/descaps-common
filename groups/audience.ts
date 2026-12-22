// Who is invited to a meal, and who was at a past one. Pure rules, shared by Potluck and every app that changes its groups.
// The stored format (events.audience) is unchanged: JSON of {all, families, add, remove}, or NULL for the whole group.
// It is read into an Audience (a union, one kind per way of inviting) and written back by storeAudience.
import { message } from './messages.ts';
import { DEFAULT_LANG, formatList, type Lang } from '../i18n/index.ts';

/**
 * Who is invited to a meal. Each kind carries only the lists that mean something for it:
 * - `group`: the whole group, its future members included, minus `remove`, plus former members named in `add`;
 * - `families`: the members of some families, plus `add`, minus `remove`;
 * - `people`: a fixed list, as a past meal keeps it once frozen.
 */
export type Audience =
  | { kind: 'group'; add: string[]; remove: string[] }
  | { kind: 'families'; families: string[]; add: string[]; remove: string[] }
  | { kind: 'people'; ids: string[] };

/** events.audience as stored (JSON); NULL is the whole group. Read by readAudience, written by storeAudience. */
interface StoredAudience {
  all: boolean;
  families: string[];
  add: string[];
  remove: string[];
}

/** The whole group, nobody added or removed: what NULL means in events.audience. */
export const wholeGroup = (): Audience => ({ kind: 'group', add: [], remove: [] });

/** A fixed list of people, as past meals store it once frozen or edited. */
export const fixedList = (ids: string[]): Audience => ({ kind: 'people', ids });

/** The kind of guest list a stored one is. Lists that mean nothing for that kind are dropped. */
function fromStored(o: StoredAudience): Audience {
  if (o.all) return { kind: 'group', add: o.add, remove: o.remove };
  if (o.families.length) return { kind: 'families', families: o.families, add: o.add, remove: o.remove };
  return fixedList(o.add.filter(id => !o.remove.includes(id)));
}

const ids = (x: unknown) => [...new Set((Array.isArray(x) ? x : []).map(String))].slice(0, 300);

/** Unique string ids, at most 300 per list, from a stored object or one an older page sent. */
function cleanStored(o: Record<string, unknown>): StoredAudience {
  return { all: !!o.all, families: ids(o.families), add: ids(o.add), remove: ids(o.remove) };
}

/** Reads events.audience. NULL, empty or invalid JSON all mean the whole group. */
export function readAudience(s: string | null | undefined): Audience {
  if (!s) return wholeGroup();
  try {
    const o: unknown = JSON.parse(s);
    return o && typeof o === 'object' ? fromStored(cleanStored(o as Record<string, unknown>)) : wholeGroup();
  } catch {
    return wholeGroup();
  }
}

/** What to write in events.audience: NULL for the whole group, otherwise the stored JSON (its format is unchanged). */
export function storeAudience(a: Audience): string | null {
  const o: StoredAudience =
    a.kind === 'group'
      ? { all: true, families: [], add: a.add, remove: a.remove }
      : a.kind === 'families'
        ? { all: false, families: a.families, add: a.add, remove: a.remove }
        : { all: false, families: [], add: a.ids, remove: [] };
  return a.kind === 'group' && !a.add.length && !a.remove.length ? null : JSON.stringify(o);
}

/**
 * Cleans an audience sent by the browser before it is stored: unique string ids, at most 300 per list.
 * Takes an Audience, or the stored shape that pages from before 2.0.0 still send. Missing means the whole group;
 * `'empty'` means no family or person was chosen (the caller rejects it).
 */
export function normalizeAudience(a: unknown): Audience | 'empty' {
  if (!a || typeof a !== 'object') return wholeGroup();
  const o = a as Record<string, unknown>;
  const stored = !('kind' in o)
    ? cleanStored(o)
    : o.kind === 'group'
      ? cleanStored({ all: true, add: o.add, remove: o.remove })
      : o.kind === 'families'
        ? cleanStored({ all: false, families: o.families, add: o.add, remove: o.remove })
        : cleanStored({ all: false, add: o.ids });
  if (o.kind === 'families' && !stored.families.length) return 'empty';
  const r = fromStored(stored);
  return r.kind === 'people' && !r.ids.length ? 'empty' : r;
}

/** The people a guest list names, who are on it even when they are no longer active members. */
const named = (a: Audience) => (a.kind === 'people' ? a.ids : a.add);

/** The columns of an `events` row these rules need. */
export interface EventLike {
  audience: string | null;
  date?: string | null;
}

/** The columns of a `members` row these rules need. SQLite booleans are 0/1. */
export interface MemberLike {
  id: string;
  active: number | boolean;
  in_memory: number | boolean;
}

/** member id → ids of the families they belong to. */
export type FamilyMap = Record<string, string[]>;

export interface FamilyName {
  id: string;
  name: string;
}

/** Today as YYYY-MM-DD (UTC), the format of events.date. */
export const today = () => new Date().toISOString().slice(0, 10);

/** A meal is past from the day after its date. A meal without a date is never past. */
export const isPast = (ev: EventLike, on: string = today()) => !!ev.date && ev.date < on;

/** On the guest list: by the whole group, by family or by name, and not removed by name. */
export function isInvited(ev: EventLike, memberId: string, familiesOf: FamilyMap): boolean {
  const a = readAudience(ev.audience);
  switch (a.kind) {
    case 'group':
      return !a.remove.includes(memberId);
    case 'families':
      return !a.remove.includes(memberId) && (a.add.includes(memberId) || (familiesOf[memberId] || []).some(f => a.families.includes(f)));
    case 'people':
      return a.ids.includes(memberId);
  }
}

/** Guest of an upcoming meal. A former member (not "in memory") can only be added by name. */
export function isGuest(ev: EventLike, p: MemberLike, familiesOf: FamilyMap): boolean {
  if (p.active) return isInvited(ev, p.id, familiesOf);
  return !p.in_memory && named(readAudience(ev.audience)).includes(p.id);
}

/** On a past meal's list: by name (even a former or in-memory member), or as an active member by family. */
export function inPastList(ev: EventLike, p: MemberLike, familiesOf: FamilyMap): boolean {
  if (named(readAudience(ev.audience)).includes(p.id)) return true;
  return !!p.active && !p.in_memory && isInvited(ev, p.id, familiesOf);
}

/** A past meal whose list still depends on today's families or group, and must be frozen before they change. */
export function dependsOnFamilies(ev: EventLike): boolean {
  return readAudience(ev.audience).kind !== 'people';
}

const people = (n: number, lang: Lang) => message('audience.people', { n }, lang);

/**
 * A short label for a guest list: "Gagnon family", "Tremblay family + 2 people", "3 people"; null = the whole group.
 * UI text, in the person's language (French by default).
 */
export function audienceText(a: Audience, families: FamilyName[], lang: Lang = DEFAULT_LANG): string | null {
  if (a.kind === 'people') return people(a.ids.length, lang);
  if (a.kind === 'group' && !a.add.length && !a.remove.length) return null;
  const names =
    a.kind === 'group'
      ? [message('audience.wholeGroup', {}, lang)]
      : a.families.map(id => families.find(f => f.id === id)?.name).filter((x): x is string => !!x);
  let text = names.length ? formatList(lang, names) : message('audience.somePeople', {}, lang);
  if (a.add.length) text = message('audience.plus', { text, people: people(a.add.length, lang) }, lang);
  if (a.remove.length) text = message('audience.except', { text, n: a.remove.length }, lang);
  return text;
}
