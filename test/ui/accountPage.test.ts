// « My account »'s texts in every language, and the password hint's words (the page itself is tried in a browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LANGS } from '../../i18n/index.ts';
import { checkCatalogs } from '../../i18n/check.ts';
import { loadAccountTexts, accountText } from '../../ui/accountText.ts';
import { passwordHintText } from '../../ui/passwordHint.ts';

const dir = fileURLToPath(new URL('../../ui/locales/', import.meta.url));

test('« My account » has every text in every language, with the same arguments as in French', () => {
  const catalogs = Object.fromEntries(readdirSync(dir).map(f => [f.replace('.json', ''), JSON.parse(readFileSync(dir + f, 'utf8'))]));
  assert.deepEqual(Object.keys(catalogs).sort(), [...LANGS].sort());
  assert.deepEqual(checkCatalogs(catalogs), []);
});

test('the password hint: how many characters are missing, then too easy, then its strength', async () => {
  await loadAccountTexts('en');
  assert.deepEqual(passwordHintText('', 'en'), { step: -1, text: 'At least 12 characters' });
  assert.deepEqual(passwordHintText('plum kettle', 'en'), { step: 1, text: '1 more character' });
  assert.equal(passwordHintText('plum', 'en').text, '8 more characters');
  assert.deepEqual(passwordHintText('Potluck2026!!', 'en'), { step: 0, text: 'Too easy to guess' });
  assert.deepEqual(passwordHintText('jo.tremblay 1234', 'en', ['jo.tremblay@x.test']), { step: 0, text: 'Too easy to guess' });
  assert.equal(passwordHintText('Plum kettle, orbit & 7 lanterns', 'en').text, 'Excellent');
  await loadAccountTexts('fr-FR');
  assert.equal(passwordHintText('plum', 'fr-FR').text, 'Encore 8 caractères');
  await loadAccountTexts('ru');
  assert.equal(accountText('ru', 'hint.short', { n: 3 }), 'Ещё 3 символа');
});
