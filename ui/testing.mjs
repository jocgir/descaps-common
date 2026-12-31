// The rule of every app, as a test: a list is put in order by dragging (ui/drag.ts), never with ↑ / ↓ (or before / after)
// buttons on its items.
//
//   import { orderButtons } from 'descaps-common/ui/testing';
//   test('lists are put in order by dragging', () => assert.deepEqual(orderButtons(['src', 'locales']), []));
//
// It reads the sources, so it sees what tells such buttons: a button's text, or a string that is only an arrow, both
// ways in one file; and a pair of catalog keys, « x.up » and « x.down ». Arrows drawn as images are not seen, but their
// labels are, in the catalogs.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const UP = '(?:[↑⬆▲△⇧⇑↥⏫🔼]\\uFE0F?|&uarr;|&#8593;|&#x2191;)';
const DOWN = '(?:[↓⬇▼▽⇩⇓↧⏬🔽]\\uFE0F?|&darr;|&#8595;|&#x2193;)';
/** An arrow alone in a string or an element, or anywhere in the text of a button. */
const shows = arrow =>
  new RegExp(`(["'\`>])\\s*${arrow}\\s*(?:\\1|<)|<button\\b(?:(?!</button>)[^])*?>[^<>]*${arrow}[^<>]*</button>`, 'gu');
const ARROWS = [shows(UP), shows(DOWN)];
const PAIRS = [
  ['up', 'down'],
  ['earlier', 'later'],
  // Only as « moveBefore »: alone, they are also « Previous » and « Next ».
  ['before', 'after'],
];
/** A catalog's key: what it is about, then a way (« round.up », « item.moveUp », « move_up »). */
const KEY = /"([\w.-]*?)[._-]?((?:move[_-]?)?(?:up|down|earlier|later)|move[_-]?(?:before|after))"\s*:/gi;

/** @param {string} source @param {string} file */
export function orderButtonsIn(source, file) {
  const line = at => source.slice(0, at).split('\n').length;
  const found = [];
  const [ups, downs] = ARROWS.map(re => [...source.matchAll(re)]);
  if (ups.length && downs.length)
    for (const m of [...ups, ...downs]) found.push({ at: m.index + m[0].length - 1, what: 'an arrow to put a list in order' });
  if (file.endsWith('.json')) {
    const keys = [...source.matchAll(KEY)].map(m => ({
      at: m.index,
      about: m[1],
      way: m[2].toLowerCase().replace(/^move[_-]?/, ''),
      key: m[0],
    }));
    for (const [one, other] of PAIRS)
      for (const k of keys)
        if ((k.way === one || k.way === other) && keys.some(x => x.about === k.about && x.way === (k.way === one ? other : one)))
          found.push({ at: k.at, what: `the text ${k.key.replace(/\s*:$/, '')} of a button to put a list in order` });
  }
  const said = new Set(
    found.sort((a, b) => a.at - b.at).map(f => `${file}:${line(f.at)}: ${f.what}; drag the items instead (descaps-common/ui/drag)`),
  );
  return [...said];
}

function* files(path) {
  if (!statSync(path).isDirectory()) yield path;
  else
    for (const name of readdirSync(path).sort())
      if (!/^(\.|node_modules$|dist$)/.test(name)) {
        const p = join(path, name);
        if (statSync(p).isDirectory()) yield* files(p);
        else if (/\.([cm]?[jt]sx?|html?|json)$/.test(name)) yield p;
      }
}
/** @param {string[]} paths @param {{ allow?: string[] }} [options] */
export function orderButtons(paths, { allow = [] } = {}) {
  return paths
    .flatMap(p => [...files(p)])
    .flatMap(f => orderButtonsIn(readFileSync(f, 'utf8'), f))
    .filter(x => !allow.some(a => x.includes(a)));
}
