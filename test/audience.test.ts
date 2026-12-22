// Unit tests for the guest-list rules (groups/audience.ts). No server needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readAudience,
  storeAudience,
  wholeGroup,
  normalizeAudience,
  fixedList,
  type Audience,
  isPast,
  isInvited,
  isGuest,
  inPastList,
  dependsOnFamilies,
  audienceText,
  type FamilyMap,
} from '../groups/audience.ts';

const fam: FamilyMap = { alice: ['famA'], bob: ['famA'], carl: ['famC'] };
// A meal as stored: an Audience is written with storeAudience; a plain object is the stored JSON itself (older rows).
const ev = (audience: Audience | object | null, date: string | null = '2099-12-24') => ({
  audience: audience && ('kind' in audience ? storeAudience(audience as Audience) : JSON.stringify(audience)),
  date,
});
const member = (id: string, active = 1, in_memory = 0) => ({ id, active, in_memory });
const famA = { all: false, families: ['famA'], add: [], remove: [] };

test('readAudience: null, empty or broken JSON means the whole group', () => {
  assert.deepEqual(readAudience(null), wholeGroup());
  assert.deepEqual(readAudience(''), wholeGroup());
  assert.deepEqual(readAudience('{oops'), wholeGroup());
  assert.deepEqual(readAudience('7'), wholeGroup());
});

test('readAudience: each stored shape becomes one kind, keeping only the lists that mean something for it', () => {
  assert.deepEqual(readAudience(JSON.stringify(famA)), { kind: 'families', families: ['famA'], add: [], remove: [] });
  assert.deepEqual(readAudience(JSON.stringify({ all: true, families: ['famA'], add: ['old'], remove: ['bob'] })), {
    kind: 'group',
    add: ['old'],
    remove: ['bob'],
  });
  assert.deepEqual(readAudience(JSON.stringify({ all: false, families: [], add: ['a', 'b'], remove: ['b'] })), {
    kind: 'people',
    ids: ['a'],
  });
  assert.deepEqual(
    readAudience(JSON.stringify({ all: false, add: [1, 1, 'c'] })),
    { kind: 'people', ids: ['1', 'c'] },
    'missing lists, numbers and duplicates',
  );
});

test('storeAudience: the stored format is unchanged and reads back the same', () => {
  assert.equal(storeAudience(wholeGroup()), null);
  assert.equal(storeAudience(fixedList(['a', 'b'])), JSON.stringify({ all: false, families: [], add: ['a', 'b'], remove: [] }));
  assert.equal(
    storeAudience({ kind: 'group', add: [], remove: ['bob'] }),
    JSON.stringify({ all: true, families: [], add: [], remove: ['bob'] }),
  );
  assert.equal(
    storeAudience({ kind: 'families', families: ['famA'], add: ['x'], remove: [] }),
    JSON.stringify({ all: false, families: ['famA'], add: ['x'], remove: [] }),
  );
  for (const a of [
    wholeGroup(),
    fixedList(['a']),
    { kind: 'group', add: ['old'], remove: ['bob'] },
    { kind: 'families', families: ['f'], add: ['x'], remove: ['y'] },
  ] as Audience[])
    assert.deepEqual(readAudience(storeAudience(a)), a);
});

test('normalizeAudience: cleans ids, missing is the whole group, nothing chosen is "empty"', () => {
  assert.deepEqual(normalizeAudience(null), wholeGroup());
  assert.deepEqual(normalizeAudience({ kind: 'group' }), wholeGroup());
  assert.deepEqual(normalizeAudience({ kind: 'families', families: ['f', 'f'], add: [7] }), {
    kind: 'families',
    families: ['f'],
    add: ['7'],
    remove: [],
  });
  assert.equal(normalizeAudience({ kind: 'families', families: [], add: ['x'] }), 'empty');
  assert.deepEqual(normalizeAudience({ kind: 'people', ids: ['a', 'a', 3] }), fixedList(['a', '3']));
  assert.equal(normalizeAudience({ kind: 'people', ids: [] }), 'empty');
  assert.equal(normalizeAudience({ kind: 'people' }), 'empty');
});

test('normalizeAudience: still takes the stored shape that pages from before 2.0.0 send', () => {
  assert.deepEqual(normalizeAudience({ all: true }), wholeGroup());
  assert.equal(normalizeAudience({ all: false, families: [], add: [] }), 'empty');
  assert.deepEqual(normalizeAudience({ all: false, families: ['f', 'f'], add: [7] }), {
    kind: 'families',
    families: ['f'],
    add: ['7'],
    remove: [],
  });
  assert.deepEqual(normalizeAudience({ all: true, remove: ['bob'] }), { kind: 'group', add: [], remove: ['bob'] });
  assert.deepEqual(normalizeAudience({ all: false, families: [], add: ['a'] }), fixedList(['a']));
});

test('isPast: from the day after the date; no date is never past', () => {
  assert.equal(isPast({ audience: null, date: '2026-12-24' }, '2026-12-24'), false);
  assert.equal(isPast({ audience: null, date: '2026-12-24' }, '2026-12-25'), true);
  assert.equal(isPast({ audience: null, date: null }, '2026-12-25'), false);
});

test('isInvited: whole group, by family, by name, minus removed', () => {
  assert.equal(isInvited(ev(null), 'anyone', fam), true);
  assert.equal(isInvited(ev(famA), 'bob', fam), true);
  assert.equal(isInvited(ev(famA), 'carl', fam), false);
  assert.equal(isInvited(ev({ ...famA, add: ['carl'] }), 'carl', fam), true);
  assert.equal(isInvited(ev({ ...famA, remove: ['bob'] }), 'bob', fam), false);
  assert.equal(isInvited(ev({ all: true, families: [], add: [], remove: ['bob'] }), 'bob', fam), false);
});

test('isGuest: a former member only by name, an in-memory member never', () => {
  assert.equal(isGuest(ev(famA), member('bob'), fam), true);
  assert.equal(isGuest(ev(null), member('former', 0), fam), false);
  assert.equal(isGuest(ev(fixedList(['former'])), member('former', 0), fam), true);
  assert.equal(isGuest(ev(fixedList(['memory'])), member('memory', 0, 1), fam), false);
});

test('inPastList: by name even in memory; by family only for active members', () => {
  assert.equal(inPastList(ev(fixedList(['memory'])), member('memory', 0, 1), fam), true);
  assert.equal(inPastList(ev(famA), member('bob'), fam), true);
  assert.equal(inPastList(ev(famA), member('bob', 0), fam), false, 'a former member is not listed through a family');
  assert.equal(inPastList(ev(null), member('memory', 0, 1), fam), false);
});

test('dependsOnFamilies: only fixed lists are safe from family changes', () => {
  assert.equal(dependsOnFamilies(ev(null)), true);
  assert.equal(dependsOnFamilies(ev(famA)), true);
  assert.equal(dependsOnFamilies(ev({ all: true, families: [], add: [], remove: ['x'] })), true);
  assert.equal(dependsOnFamilies(ev(fixedList(['a', 'b']))), false);
});

test('audienceText: short label for the guest list, in French', () => {
  const families = [
    { id: 'famA', name: 'Famille A' },
    { id: 'famC', name: 'Famille C' },
  ];
  assert.equal(audienceText(wholeGroup(), families), null);
  assert.equal(audienceText(fixedList(['a']), families, 'fr'), '1 personne');
  assert.equal(audienceText(fixedList(['a', 'b', 'c']), families, 'fr'), '3 personnes');
  assert.equal(
    audienceText({ kind: 'families', families: ['famA', 'famC'], add: ['x', 'y'], remove: [] }, families, 'fr'),
    'Famille A et Famille C + 2 personnes',
  );
  assert.equal(audienceText({ kind: 'group', add: [], remove: ['bob'] }, families, 'fr'), 'Tout le groupe (sauf 1)');
});

test('audienceText: in English', () => {
  const families = [
    { id: 'famA', name: 'Family A' },
    { id: 'famC', name: 'Family C' },
  ];
  assert.equal(audienceText(fixedList(['a']), families, 'en'), '1 person');
  assert.equal(audienceText(fixedList(['a', 'b', 'c']), families, 'en'), '3 people');
  assert.equal(
    audienceText({ kind: 'families', families: ['famA', 'famC'], add: ['x', 'y'], remove: [] }, families, 'en'),
    'Family A and Family C + 2 people',
  );
  assert.equal(audienceText({ kind: 'group', add: [], remove: ['bob'] }, families, 'en'), 'The whole group (except 1)');
  assert.equal(audienceText({ kind: 'families', families: ['gone'], add: [], remove: [] }, families, 'en'), 'Some people');
});
