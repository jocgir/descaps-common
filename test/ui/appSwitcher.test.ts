// The app switcher on each app's logo: its words in every language, and its menu (home first, then the other apps).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS } from '../../i18n/index.ts';
import { APP_SWITCHER_TEXT, appSwitcher } from '../../ui/appSwitcher.ts';

test('its words in every language', () => {
  assert.deepEqual(Object.keys(APP_SWITCHER_TEXT).sort(), [...LANGS].sort());
  for (const lang of LANGS) for (const [k, v] of Object.entries(APP_SWITCHER_TEXT[lang])) assert.ok(v.trim(), `${lang}: ${k}`);
});

test('the logo is a menu button; the menu has the app’s home, then the other apps', () => {
  const html = appSwitcher('pigeon', { lang: 'fr-FR', logo: '<img src="/logo.svg" alt="">', home: '#/', className: 'brand' });
  assert.match(html, /^<div class="as" data-app-switcher lang="fr-FR">/);
  assert.match(
    html,
    /<button type="button" class="as-btn brand" aria-haspopup="menu" aria-expanded="false" aria-controls="(as\d+)" aria-label="Pigeon · Changer d’app"[^>]*><img src="\/logo.svg" alt=""><\/button>/,
  );
  assert.match(html, /<div role="menu" id="as\d+" class="as-menu "[^>]* hidden>/);
  const links = [
    ...html.matchAll(/<a role="menuitem" tabindex="-1" class="([^"]+)" href="([^"]+)"[^>]*>.*?<b>([^<]+)<\/b><small>([^<]+)<\/small>/g),
  ].map(m => [m[1], m[2], m[3]]);
  assert.deepEqual(links, [
    ['as-item as-home', '#/', 'Pigeon'],
    ['as-item', 'https://potluck.descaps.ca/', 'Potluck'],
    ['as-item', 'https://popote.descaps.ca/', 'Popote'],
    ['as-item', 'https://panier.descaps.ca/', 'Panier'],
    ['as-item', 'https://pep.descaps.ca/', 'Pep'],
    ['as-item', 'https://pluriel.descaps.ca/', 'Pluriel'],
    ['as-item', 'https://popcorn.descaps.ca/', 'Popcorn'],
    ['as-item', 'https://pissenlit.descaps.ca/', 'Pissenlit'],
    ['as-item', 'https://pochette.descaps.ca/', 'Pochette'],
    ['as-item', 'https://patente.descaps.ca/', 'Patente'],
  ]);
  assert.match(html, /aria-current="page"><svg/);
  assert.match(html, /<small>Accueil<\/small>/);
  assert.match(html, /class="as-h">Les autres apps</);
});

test('the names and words follow the language; the home defaults to /', () => {
  const html = appSwitcher('ensemble', { lang: 'en', logo: 'E' });
  assert.match(html, /href="\/"[^>]*>.*?<b>Pluriel<\/b><small>Home<\/small>/);
  assert.match(html, /href="https:\/\/pie.descaps.ca\/"/);
  assert.match(html, />Other apps</);
});

test('an app outside the list gives its name and icon; its menu lists every app of the list', () => {
  const icon = '<svg viewBox="0 0 24 24"></svg>';
  const html = appSwitcher({ name: 'Pigment', icon }, { lang: 'fr', logo: 'P', home: '#' });
  assert.match(html, /aria-label="Pigment · Changer d’app"/);
  assert.match(html, new RegExp(`href="#" aria-current="page">${icon}<span class="as-text"><b>Pigment</b><small>Accueil</small>`));
  const names = [...html.matchAll(/class="as-item" href="[^"]+">.*?<b>([^<]+)<\/b>/g)].map(m => m[1]);
  assert.deepEqual(names, ['Potluck', 'Pigeon', 'Popote', 'Panier', 'Pep', 'Pluriel', 'Popcorn', 'Pissenlit', 'Pochette', 'Patente']);
});
