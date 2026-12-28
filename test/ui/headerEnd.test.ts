// The end of every top bar: which menu shows, signed in, signed out, and before the app knows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEADER_END_CSS, headerEnd, type HeaderEndOptions } from '../../ui/headerEnd.ts';

const menus = (o: Partial<HeaderEndOptions>): string[] =>
  [
    ...headerEnd({ lang: 'fr', account: null, picker: { label: 'Langue' }, ...o }).matchAll(
      /data-(lang-picker|account-menu|signout)|Me connecter/g,
    ),
  ].map(m => m[1] ?? m[0]);

test('signed in: the account menu alone, the language being on « My account »', () => {
  assert.deepEqual(menus({ account: { email: 'a@example.com' } }), ['account-menu', 'signout']);
});

test('signed out: the language menu, then « Sign in » in an app that offers it', () => {
  assert.deepEqual(menus({}), ['lang-picker']);
  assert.deepEqual(menus({ signIn: null }), ['lang-picker']);
  assert.deepEqual(menus({ signIn: { href: '#signin' } }), ['lang-picker', 'account-menu', 'Me connecter']);
});

test('« Sign in » is not for someone signed in', () => {
  assert.deepEqual(menus({ account: {}, signIn: { href: '#signin' } }), ['account-menu', 'signout']);
});

test('an app without a « My account » page keeps the language menu, before the account', () => {
  assert.deepEqual(menus({ account: {}, keepLang: true }), ['lang-picker', 'account-menu', 'signout']);
});

test('nothing while the app does not know who is signed in', () => {
  assert.equal(headerEnd({ lang: 'fr', account: undefined, picker: { label: 'Langue' }, keepLang: true }), '');
});

test('the menus get the page’s language and the app’s options', () => {
  const html = headerEnd({
    lang: 'fr',
    account: { image: '/i/1' },
    picker: { label: 'Langue', langs: ['fr', 'en'], className: 'x' },
    keepLang: true,
  });
  assert.match(html, /^<div class="he">.*<\/div>$/s);
  assert.match(html, /aria-label="Menu du compte"/);
  assert.match(html, /src="\/i\/1"/);
  assert.match(html, /class="[^"]*\bx\b/);
  assert.doesNotMatch(html, /data-lang="es"/);
});

test('every rule has no specificity: an app’s own rules win', () => {
  const selectors = [...HEADER_END_CSS.replace(/@media[^{]*\{/g, '').matchAll(/([^{}]+)\{[^}]*\}/g)].map(m => m[1]!.trim());
  assert.equal(selectors.length, 3);
  for (let s of selectors) {
    // Without its brackets, from the inside out, nothing but :where is left.
    while (/\([^()]*\)/.test(s)) s = s.replace(/\([^()]*\)/g, '');
    assert.equal(s, ':where');
  }
});
