// The language menu's HTML and the flags (its behaviour is a page's: tried in a browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS, LANG_CHOICES } from '../../i18n/index.ts';
import { FLAGS, FLAG_OF, langFlag, langPicker } from '../../ui/langPicker.ts';

test('every language and region has a flag, each small and without ids', () => {
  for (const l of LANG_CHOICES) assert.ok(FLAGS[FLAG_OF[l]], l);
  for (const [name, svg] of Object.entries(FLAGS)) {
    assert.ok(svg.length < 2000, `${name}: ${svg.length} characters`);
    assert.doesNotMatch(svg, /\bid=/, name);
  }
  assert.match(langFlag('fr'), /^<svg class="lp-flag" width="22" height="15" aria-hidden="true" focusable="false"/);
  assert.deepEqual(
    [FLAG_OF.fr, FLAG_OF['fr-FR'], FLAG_OF.en, FLAG_OF['en-US'], FLAG_OF['en-GB'], FLAG_OF.pt, FLAG_OF['pt-PT']],
    ['qc', 'fr', 'ca', 'us', 'gb', 'br', 'pt'],
  );
});

test('langPicker: a combobox button and a tree with one row per language, the current one selected', () => {
  const html = langPicker('de', { label: 'Langue "x"', className: 'lang', languages: [] });
  assert.match(
    html,
    /<button type="button" class="lp-btn lang" role="combobox" aria-haspopup="tree" aria-expanded="false" aria-controls="(lp\d+)" aria-label="Langue &#34;x&#34;"/,
  );
  const id = /aria-controls="(lp\d+)"/.exec(html)![1];
  assert.match(html, new RegExp(`<div role="tree" id="${id}" class="lp-list" aria-label="Langue &#34;x&#34;" tabindex="-1" hidden>`));
  assert.equal(html.match(/class="lp-opt(?: lp-parent)?(?: lp-has-current)?"/g)!.length, LANGS.length, 'one row per language');
  const ids = html.match(/ id="[^"]+"/g)!;
  assert.equal(new Set(ids).size, ids.length, 'every id is unique');
  assert.match(html, new RegExp(`id="${id}-de" class="lp-opt" data-lang="de" data-name="Deutsch" lang="de" aria-selected="true"`));
  assert.equal(html.match(/aria-selected="true"/g)!.length, 1);
  assert.match(html, /<span class="lp-name" lang="de">Deutsch<\/span><\/button>/);
  assert.match(html, /data-lang-picker="lang" data-align="end"/);
  const other = langPicker('fr', { label: 'Language', name: 'login', langs: ['fr', 'en'], align: 'start' });
  assert.notEqual(/aria-controls="(lp\d+)"/.exec(other)![1], id, 'each menu has its own ids');
  assert.equal(other.match(/role="treeitem"/g)!.length, 2);
  assert.doesNotMatch(other, /lp-parent/, 'a language offered in one region has no regions to open');
  assert.match(other, /data-lang-picker="login" data-align="start"/);
});

test('langPicker: a language with regions is a closed row whose regions, with their flags, are inside it', () => {
  const html = langPicker('fr-FR', { label: 'Langue', languages: ['en-US'] });
  const fr =
    /<div role="treeitem" id="lp\d+-all-fr" class="lp-opt lp-parent lp-has-current" data-lang="fr-FR" data-name="Français" lang="fr-FR" aria-selected="false" aria-expanded="false">(.*?)<\/div><\/div><\/div><\/div>/.exec(
      html,
    );
  assert.ok(fr, "French, its current region as the row's default");
  assert.match(
    fr![1],
    /^<div class="lp-row"><svg[^>]*>.*?<\/svg><span class="lp-name">Français<\/span><span class="lp-more" aria-hidden="true"><\/span><\/div><div role="group" class="lp-kids" hidden>/,
  );
  assert.match(
    fr![1],
    /id="lp\d+-fr" class="lp-opt lp-kid" data-lang="fr" data-name="Français" lang="fr-CA" aria-selected="false"><div class="lp-row"><svg[^>]*>.*?<\/svg><span class="lp-name">Canada<\/span>/,
  );
  assert.match(
    fr![1],
    /id="lp\d+-fr-FR" class="lp-opt lp-kid" data-lang="fr-FR" data-name="Français" lang="fr-FR" aria-selected="true"><div class="lp-row"><svg[^>]*>.*?<\/svg><span class="lp-name">France<\/span>/,
  );
  assert.match(html, /class="lp-opt lp-parent" data-lang="en-US" data-name="English"/, "the browser's region of English by default");
  assert.match(html, /class="lp-opt lp-parent" data-lang="es" data-name="Español"/, "else the language's own");
  assert.match(html, /<span class="lp-name" lang="fr-FR">Français<\/span><span class="lp-sr" lang="fr-FR"> \(France\)<\/span><\/button>/);
  assert.equal(html.match(/lp-parent/g)!.length, 4, 'French, English, Spanish, Portuguese');
});
