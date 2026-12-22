// The installable app's page side: its texts in every language, the manifest of a language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCatalogs } from '../../i18n/check.ts';
import { PWA_CATALOGS, manifestUrl, PWA_CSS } from '../../ui/pwa.ts';

test('the update bar and the offline page have every text in every language', () => {
  assert.deepEqual(checkCatalogs(PWA_CATALOGS), []);
});

test("manifestUrl: one manifest per language, a region using its language's", () => {
  assert.equal(manifestUrl('fr'), '/manifest.fr.webmanifest');
  assert.equal(manifestUrl('en-GB'), '/manifest.en.webmanifest');
});

test("the bar's styles never win over the app's", () => {
  for (const rule of PWA_CSS.trim()
    .split('\n')
    .filter(l => /^:/.test(l)))
    assert.match(rule, /^:where\(/);
});
