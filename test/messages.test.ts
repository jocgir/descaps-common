// The group rules' catalogs: complete in every language, and every key the rules use exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MESSAGES, message, defaultCategories, DEFAULT_CATEGORIES } from '../groups/index.ts';
import { checkCatalogs } from '../i18n/check.ts';

test('catalogs: every key in every language, valid ICU, the same arguments', () => {
  assert.deepEqual(checkCatalogs(MESSAGES), []);
});

test('catalogs: every key the rules and accounts refuse with exists', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const src = ['groups', 'accounts']
    .flatMap(d =>
      readdirSync(join(root, d))
        .filter(f => f.endsWith('.ts'))
        .map(f => readFileSync(join(root, d, f), 'utf8')),
    )
    .join('\n');
  const used = [...src.matchAll(/refuse\(\d+, '([\w.]+)'/g)].map(m => m[1]);
  assert.ok(used.length > 10);
  for (const k of used) assert.ok(k in MESSAGES.fr, `${k} is in the catalogs`);
});

test('message: params, language, English then French fallback', () => {
  assert.equal(message('group.full', { max: 200 }, 'fr'), 'Ce groupe a atteint 200 membres');
  assert.equal(message('group.full', { max: 200 }, 'en'), 'This group has reached 200 members');
  assert.equal(message('group.full', { max: 200 }, 'de'), 'Diese Gruppe hat 200 Mitglieder erreicht');
  assert.equal(message('member.notFound', {}, 'xx' as never), 'Member not found');
  assert.equal(message('group.full', { max: 200 }), 'This group has reached 200 members', 'English by default');
  assert.equal(message('audience.people', { n: 3 }, 'ht'), '3 moun');
  assert.equal(message('audience.people', { n: 3 }, 'ru'), '3 человека');
  assert.equal(message('member.emailTaken', {}, 'en'), 'This email is already used by {name}', 'a missing param leaves the raw text');
  assert.equal(message('audience.people', { n: 1 }, 'es'), '1 persona');
  assert.equal(message('audience.people', { n: 4 }, 'ja'), '4 人');
});

test('defaultCategories: names in a language, same emojis', () => {
  assert.equal(defaultCategories().length, DEFAULT_CATEGORIES.length);
  assert.deepEqual(defaultCategories('en')[0], ['Starters', '🥗']);
  assert.deepEqual(defaultCategories('fr')[6], ['Autres', '🧺']);
  assert.deepEqual(defaultCategories('it')[4], ['Dolci', '🍰']);
});
