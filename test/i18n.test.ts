// The i18n runtime: choosing a language, ICU messages, Intl formatting, catalog checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pickLang,
  pageLang,
  pageChoice,
  choiceFromCookie,
  langFromAccept,
  langCookie,
  createI18n,
  formatDate,
  formatMoney,
  formatNumber,
  formatPercent,
  formatList,
  locale,
  langOf,
  isLang,
  isLangChoice,
  LANGS,
  LANG_NAMES,
  LANG_CHOICES,
  CHOICE_NAMES,
} from '../i18n/index.ts';
import { checkCatalogs } from '../i18n/check.ts';

const req = (headers: Record<string, string>) => new Request('https://descaps.test/', { headers });

test('pickLang: the lang cookie first, then Accept-Language, else English', () => {
  assert.equal(pickLang(req({})), 'en');
  assert.equal(pickLang(req({}), 'ht'), 'ht', "the account's choice");
  assert.equal(pickLang(req({ Cookie: 'lang=ko', 'Accept-Language': 'fr' }), 'ht'), 'ko', "this browser's choice first");
  assert.equal(pickLang(req({ 'Accept-Language': 'fr' }), 'ht'), 'ht', 'the account before the browser');
  assert.equal(pickLang(req({ 'Accept-Language': 'fr' }), 'xx'), 'fr');
  assert.equal(pickLang(req({ Cookie: 'lang=en' })), 'en');
  assert.equal(pickLang(req({ Cookie: 'sid=abc; lang=es; x=1', 'Accept-Language': 'fr-CA' })), 'es');
  assert.equal(pickLang(req({ Cookie: 'lang=fr', 'Accept-Language': 'en-US' })), 'fr');
  assert.equal(pickLang(req({ Cookie: 'lang=xx', 'Accept-Language': 'en-US,en;q=0.9' })), 'en', 'an unknown cookie is ignored');
  assert.equal(pickLang(req({ Cookie: 'mylang=en' })), 'en', 'only the cookie named lang');
  assert.equal(pickLang(req({ 'Accept-Language': 'de-DE,fr;q=0.5,en;q=0.7' })), 'de');
  assert.equal(pickLang(req({ 'Accept-Language': 'sv, pt-BR;q=0.8, en;q=0.5' })), 'pt', 'the best supported one');
  assert.equal(pickLang(req({ 'Accept-Language': 'zh-Hant-TW' })), 'zh');
  assert.equal(pickLang(req({ 'Accept-Language': 'en;q=0, fr;q=0.1' })), 'fr', 'q=0 means not acceptable');
  assert.equal(pickLang(req({ 'Accept-Language': '*' })), 'en');
  assert.equal(pickLang(req({ 'Accept-Language': 'sv-SE, nb;q=0.8' })), 'en', 'no supported language: English');
});

test('pageLang and langFromAccept: the browser languages, in order', () => {
  assert.equal(pageLang('', ['ja-JP', 'en']), 'ja');
  assert.equal(pageLang('lang=it', ['ja-JP']), 'it');
  assert.equal(langFromAccept(['sv', 'nb']), null);
  assert.equal(pageLang('', ['sv'], 'ht'), 'ht');
});

test('langCookie: a year, for the whole domain when given', () => {
  assert.equal(langCookie('en'), 'lang=en; Path=/; Max-Age=31536000; SameSite=Lax; Secure');
  assert.match(langCookie('de', 'descaps.ca'), /; Domain=descaps\.ca$/);
});

test('every language has a name and a locale', () => {
  for (const l of LANGS) {
    assert.ok(LANG_NAMES[l]);
    assert.ok(locale(l));
  }
});

test('createI18n: ICU plurals, select, fallback to English then French, missing key', () => {
  const { t } = createI18n<'items' | 'who' | 'onlyFr'>({
    fr: {
      items: '{n, plural, =0 {aucun article} one {# article} other {# articles}}',
      who: '{g, select, f {elle} other {il}}',
      onlyFr: 'seulement en français',
    },
    en: { items: '{n, plural, =0 {no items} one {# item} other {# items}}', who: '{g, select, f {she} other {he}}' },
  });
  assert.equal(t('fr', 'items', { n: 0 }), 'aucun article');
  assert.equal(t('fr', 'items', { n: 1 }), '1 article');
  assert.equal(t('en', 'items', { n: 1200 }), '1,200 items');
  assert.equal(t('en', 'who', { g: 'f' }), 'she');
  assert.equal(t('en', 'onlyFr'), 'seulement en français');
  assert.equal(t('en', 'nope' as never), 'nope');
});

test('Intl formatting per language', () => {
  assert.equal(formatDate('fr', '2026-12-24'), '24 décembre 2026');
  assert.equal(formatDate('en', '2026-12-24'), 'December 24, 2026');
  assert.equal(formatDate('de', '2026-12-24', { day: 'numeric', month: 'long' }), '24. Dezember');
  assert.equal(formatMoney('fr', 25), '25\u00a0$');
  assert.equal(formatMoney('en', 25.5), '$25.50');
  assert.equal(formatNumber('fr', 1.5), '1,5');
  assert.equal(formatPercent('fr', 0.25), '25\u00a0%');
  assert.equal(formatPercent('en', 0.25), '25%');
  assert.equal(formatList('fr', ['A', 'B', 'C']), 'A, B et C');
  assert.equal(formatList('es', ['A', 'B']), 'A y B');
});

test('checkCatalogs: missing, extra, invalid and mismatched messages', () => {
  const ok = Object.fromEntries(LANGS.map(l => [l, { a: 'x {n}' }]));
  assert.deepEqual(checkCatalogs(ok), []);
  const problems = checkCatalogs({ ...ok, en: { b: 'y' }, de: { a: 'x {m}' }, it: { a: '{n, plural, one {}' } });
  assert.ok(problems.includes('en: missing a'));
  assert.ok(problems.includes('en: b is not in French'));
  assert.ok(problems.some(p => p.startsWith('de: a has arguments {m}')));
  assert.ok(problems.some(p => p.startsWith('it: a is not valid ICU')));
});

test('regional choices: fr-FR uses the French catalogs, formats as in France, and reads as fr where a language is needed', () => {
  assert.deepEqual(LANG_CHOICES.slice(0, 3), ['fr', 'fr-FR', 'en']);
  assert.deepEqual(LANG_CHOICES.slice(3, 7), ['en-US', 'en-GB', 'es', 'es-MX']);
  assert.equal(LANG_CHOICES.length, LANGS.length + 5);
  assert.equal(pageChoice('', ['en-GB', 'fr']), 'en-GB');
  assert.equal(pageChoice('', ['pt-PT']), 'pt-PT');
  assert.equal(pageChoice('', ['en-AU']), 'en', 'a region not offered: the language');
  assert.equal(CHOICE_NAMES['fr-FR'], 'Français (France)');
  assert.equal(CHOICE_NAMES.fr, 'Français (Canada)');
  assert.equal(CHOICE_NAMES.de, LANG_NAMES.de);
  assert.ok(isLangChoice('fr-FR') && !isLang('fr-FR') && !isLangChoice('fr-BE'));
  assert.equal(langOf('fr-FR'), 'fr');
  assert.equal(locale('fr-FR'), 'fr-FR');
  assert.equal(choiceFromCookie('a=1; lang=fr-fr'), 'fr-FR', 'any case');
  assert.equal(choiceFromCookie('lang=fr-BE'), null);
  assert.equal(pickLang(req({ Cookie: 'lang=fr-FR', 'Accept-Language': 'en' })), 'fr');
  assert.equal(pickLang(req({}), 'fr-FR'), 'fr', 'an account holding a choice');
  assert.equal(pageLang('lang=fr-FR', ['en']), 'fr');
  assert.equal(pageChoice('lang=fr-FR', ['en']), 'fr-FR');
  assert.equal(pageChoice('', ['en'], 'fr-FR'), 'fr-FR');
  assert.equal(pageChoice('', ['fr-FR', 'en']), 'fr-FR', 'a browser in France');
  assert.equal(pageChoice('', ['fr-CA', 'fr-FR']), 'fr');
  assert.equal(pageChoice('', ['fr-BE']), 'fr');
  assert.equal(pageChoice('lang=de', ['fr-FR']), 'de');
  assert.match(langCookie('fr-FR'), /^lang=fr-FR;/);
  assert.equal(formatDate('fr-FR', '2026-12-24', { dateStyle: 'short' }), '24/12/2026');
  assert.equal(formatDate('fr', '2026-12-24', { dateStyle: 'short' }), '2026-12-24');
  const { t } = createI18n<'n'>({ fr: { n: '{n, number} {d, date, short}' } });
  const d = new Date('2026-12-24T12:00:00');
  assert.equal(t('fr-FR', 'n', { n: 1.5, d }), '1,5 24/12/26');
  assert.equal(t('fr', 'n', { n: 1.5, d }), '1,5 26-12-24');
});
