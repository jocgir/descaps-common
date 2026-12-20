// The language menu's HTML and the flags (its behaviour is a page's: tried in a browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS } from '../../i18n/index.ts';
import { FLAGS, FLAG_OF, langFlag, langPicker } from '../../ui/langPicker.ts';

test('every language has a flag, each small and without ids', () => {
  for (const l of LANGS) assert.ok(FLAGS[FLAG_OF[l]], l);
  for (const [name, svg] of Object.entries(FLAGS)) {
    assert.ok(svg.length < 2000, `${name}: ${svg.length} characters`);
    assert.doesNotMatch(svg, /\bid=/, name);
  }
  assert.match(langFlag('fr'), /^<svg class="lp-flag" viewBox="0 0 30 20" width="21" height="14" aria-hidden="true"/);
});

test('langPicker: a combobox button and a listbox of every language, the current one selected', () => {
  const html = langPicker('de', { label: 'Langue "x"', className: 'lang' });
  assert.match(html, /<button type="button" class="lp-btn lang" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="(lp\d+)" aria-label="Langue &#34;x&#34;"/);
  const id = /aria-controls="(lp\d+)"/.exec(html)![1];
  assert.match(html, new RegExp(`<ul role="listbox" id="${id}" class="lp-list" aria-label="Langue &#34;x&#34;" tabindex="-1" hidden>`));
  assert.equal(html.match(/role="option"/g)!.length, LANGS.length);
  assert.match(html, new RegExp(`id="${id}-de" class="lp-opt" data-lang="de" lang="de" aria-selected="true"`));
  assert.equal(html.match(/aria-selected="true"/g)!.length, 1);
  assert.match(html, /<span class="lp-name" lang="de">Deutsch<\/span><\/button>/);
  assert.match(html, /data-lang-picker="lang" data-align="end"/);
  const other = langPicker('fr', { label: 'Language', name: 'login', langs: ['fr', 'en'], align: 'start' });
  assert.notEqual(/aria-controls="(lp\d+)"/.exec(other)![1], id, 'each menu has its own ids');
  assert.equal(other.match(/role="option"/g)!.length, 2);
  assert.match(other, /data-lang-picker="login" data-align="start"/);
});
