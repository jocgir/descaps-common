// The app switcher's list: the apps that share sign-in, their names and addresses by language, their descriptions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { descapsApps, descapsApp, APP_IDS, APP_MESSAGES } from '../apps/index.ts';
import { checkCatalogs } from '../i18n/check.ts';
import { LANGS } from '../i18n/index.ts';

test('the list: Potluck, Pigeon, Popote, Panier, Pep, Pluriel, Popcorn, Pissenlit, Pochette and Patente, without the current app', () => {
  assert.deepEqual(
    descapsApps('en').map(a => a.id),
    ['potluck', 'pigeon', 'popote', 'panier', 'pep', 'ensemble', 'popcorn', 'pissenlit', 'pochette', 'patente'],
  );
  assert.deepEqual(
    descapsApps('fr', 'pigeon').map(a => a.id),
    ['potluck', 'popote', 'panier', 'pep', 'ensemble', 'popcorn', 'pissenlit', 'pochette', 'patente'],
  );
  assert.deepEqual(descapsApps('fr', null).length, 10);
});

test('names and addresses: Popote in French, Pie elsewhere; Potluck, Pigeon, Panier, Pep, Pluriel, Popcorn, Pissenlit, Pochette and Patente keep theirs', () => {
  assert.deepEqual([descapsApp('popote', 'fr').name, descapsApp('popote', 'fr').url], ['Popote', 'https://popote.descaps.ca/']);
  for (const lang of LANGS.filter(l => l !== 'fr'))
    assert.deepEqual([descapsApp('popote', lang).name, descapsApp('popote', lang).url], ['Pie', 'https://pie.descaps.ca/']);
  for (const lang of LANGS) {
    assert.deepEqual([descapsApp('potluck', lang).name, descapsApp('potluck', lang).url], ['Potluck', 'https://potluck.descaps.ca/']);
    assert.deepEqual([descapsApp('pigeon', lang).name, descapsApp('pigeon', lang).url], ['Pigeon', 'https://pigeon.descaps.ca/']);
    assert.deepEqual([descapsApp('panier', lang).name, descapsApp('panier', lang).url], ['Panier', 'https://panier.descaps.ca/']);
    assert.deepEqual([descapsApp('pep', lang).name, descapsApp('pep', lang).url], ['Pep', 'https://pep.descaps.ca/']);
    assert.deepEqual([descapsApp('ensemble', lang).name, descapsApp('ensemble', lang).url], ['Pluriel', 'https://pluriel.descaps.ca/']);
    assert.deepEqual([descapsApp('popcorn', lang).name, descapsApp('popcorn', lang).url], ['Popcorn', 'https://popcorn.descaps.ca/']);
    assert.deepEqual(
      [descapsApp('pissenlit', lang).name, descapsApp('pissenlit', lang).url],
      ['Pissenlit', 'https://pissenlit.descaps.ca/'],
    );
    assert.deepEqual([descapsApp('pochette', lang).name, descapsApp('pochette', lang).url], ['Pochette', 'https://pochette.descaps.ca/']);
    assert.deepEqual([descapsApp('patente', lang).name, descapsApp('patente', lang).url], ['Patente', 'https://patente.descaps.ca/']);
  }
});

test('descriptions in every language, and icons that are plain inline SVG', () => {
  assert.deepEqual(checkCatalogs(APP_MESSAGES), []);
  for (const lang of LANGS) for (const a of descapsApps(lang)) assert.ok(a.description.trim(), `${lang}: ${a.id}`);
  assert.equal(descapsApp('pigeon', 'de').description, APP_MESSAGES.de.pigeon);
  for (const id of APP_IDS) {
    const { icon } = descapsApp(id, 'en');
    assert.match(icon, /^<svg [^>]*viewBox="0 0 24 24"[^>]*aria-hidden="true">.*<\/svg>$/);
    assert.doesNotMatch(icon, /<script|on\w+=|href=/i);
  }
});
