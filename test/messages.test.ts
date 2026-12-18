// The message catalogs and the choice of language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MESSAGES, LANGS, message, pickLang, defaultCategories, DEFAULT_CATEGORIES, type MessageKey } from '../groups/index.ts';

const keys = Object.keys(MESSAGES.fr) as MessageKey[];

test('catalogs: every key in every language, with the same params', () => {
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(MESSAGES[lang]).sort(), [...keys].sort(), `${lang} has the same keys as fr`);
    for (const k of keys) {
      assert.ok(MESSAGES[lang][k].trim(), `${lang}.${k} is not empty`);
      const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
      assert.deepEqual(params(MESSAGES[lang][k]), params(MESSAGES.fr[k]), `${lang}.${k} has the same params`);
    }
  }
});

test('catalogs: every key the rules refuse with exists', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'groups');
  const src = readdirSync(dir).map(f => readFileSync(join(dir, f), 'utf8')).join('\n');
  const used = [...src.matchAll(/refuse\(\d+, '([\w.]+)'/g)].map(m => m[1]);
  assert.ok(used.length > 10);
  for (const k of used) assert.ok(k in MESSAGES.fr, `${k} is in the catalogs`);
});

test('message: params, language, French fallback', () => {
  assert.equal(message('group.full', { max: 200 }), 'Ce groupe a atteint 200 membres');
  assert.equal(message('group.full', { max: 200 }, 'en'), 'This group has reached 200 members');
  assert.equal(message('member.notFound', {}, 'de' as never), 'Membre introuvable');
  assert.equal(message('member.emailTaken', {}, 'en'), 'This email is already used by {name}', 'a missing param stays visible');
});

test('defaultCategories: names in a language, same emojis', () => {
  assert.equal(defaultCategories().length, DEFAULT_CATEGORIES.length);
  assert.deepEqual(defaultCategories('en')[0], ['Starters', '🥗']);
  assert.deepEqual(defaultCategories('fr')[6], ['Autres', '🧺']);
});

const req = (headers: Record<string, string>) => new Request('https://descaps.test/', { headers });

test('pickLang: the lang cookie first, then Accept-Language, else French', () => {
  assert.equal(pickLang(req({})), 'fr');
  assert.equal(pickLang(req({ Cookie: 'lang=en' })), 'en');
  assert.equal(pickLang(req({ Cookie: 'sid=abc; lang=en; x=1', 'Accept-Language': 'fr-CA' })), 'en');
  assert.equal(pickLang(req({ Cookie: 'lang=fr', 'Accept-Language': 'en-US' })), 'fr');
  assert.equal(pickLang(req({ Cookie: 'lang=de', 'Accept-Language': 'en-US,en;q=0.9' })), 'en', 'an unknown cookie is ignored');
  assert.equal(pickLang(req({ Cookie: 'mylang=en' })), 'fr', 'only the cookie named lang');
  assert.equal(pickLang(req({ 'Accept-Language': 'en-CA,en;q=0.9,fr;q=0.8' })), 'en');
  assert.equal(pickLang(req({ 'Accept-Language': 'de-DE,fr;q=0.5,en;q=0.7' })), 'en', 'the best quality wins');
  assert.equal(pickLang(req({ 'Accept-Language': 'de, es;q=0.8' })), 'fr');
  assert.equal(pickLang(req({ 'Accept-Language': 'en;q=0, fr;q=0.1' })), 'fr', 'q=0 means not acceptable');
  assert.equal(pickLang(req({ 'Accept-Language': '*' })), 'fr');
});
