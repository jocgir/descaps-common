// The account menu of every top bar: its words in every language, its button (never the address) and its entries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS } from '../../i18n/index.ts';
import { ACCOUNT_MENU_TEXT, accountMenu, signInMenu } from '../../ui/accountMenu.ts';

const buttonOf = (html: string): string => /<button type="button" class="am-btn".*?<\/button>/.exec(html)![0];
const entriesOf = (html: string): string[] => [...html.matchAll(/role="menuitem"[^>]*>([^<]+)</g)].map(m => m[1]!);

test('its words in every language', () => {
  assert.deepEqual(Object.keys(ACCOUNT_MENU_TEXT).sort(), [...LANGS].sort());
  for (const lang of LANGS) for (const [k, v] of Object.entries(ACCOUNT_MENU_TEXT[lang])) assert.ok(v.trim(), `${lang}: ${k}`);
});

test('the button shows the image, or a silhouette, and never the address', () => {
  const html = accountMenu({ lang: 'fr', image: '/api/account/images/1?a&b', email: 'a@example.com' });
  assert.match(buttonOf(html), /<img class="am-img" src="\/api\/account\/images\/1\?a&#38;b" alt=""><svg/);
  assert.match(buttonOf(html), /aria-label="Menu du compte"/);
  assert.doesNotMatch(buttonOf(html), /example/);
  assert.match(html, /hidden><p role="presentation" class="am-line">a@example.com<\/p>/);
  const none = accountMenu({ lang: 'fr' });
  assert.doesNotMatch(none, /<img|am-line/);
  assert.match(buttonOf(none), /<svg/);
});

test('My account first, the app’s entries, Sign out last', () => {
  const html = accountMenu({
    lang: 'en',
    items: [
      { label: 'Reminders', href: '#reminders', current: true },
      { label: 'A <b>', action: 'x"y' },
    ],
  });
  assert.match(html, /href="#account">My account</);
  assert.match(html, /href="#reminders" aria-current="page">Reminders</);
  assert.match(html, /data-account-action="x&#34;y">A &#60;b&#62;</);
  assert.match(html, /data-signout>Sign out<\/button><\/div><\/div>$/);
  assert.equal(entriesOf(html).length, 4);
  assert.match(accountMenu({ lang: 'en', account: { action: 'account' } }), /data-account-action="account">My account</);
});

test('signed out: the same button, why sign in, and Sign in', () => {
  const html = signInMenu({ lang: 'fr', href: '#signin', note: 'Pour retrouver vos parties.' });
  assert.match(buttonOf(html), /<svg/);
  assert.match(html, /class="am-line">Pour retrouver vos parties.</);
  assert.deepEqual(entriesOf(html), ['Me connecter']);
  assert.doesNotMatch(html, /data-signout/);
});
