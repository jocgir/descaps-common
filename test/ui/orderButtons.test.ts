// The rule of every app: no ↑ / ↓ buttons to put a list in order. The check the apps run, and this repository's own sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { orderButtons, orderButtonsIn } from '../../ui/testing.mjs';

const lines = (source: string, file = 'a.ts'): number[] => orderButtonsIn(source, file).map(x => Number(x.split(':')[1]));

test('the screens of descaps-common have none', () => {
  assert.deepEqual(orderButtons(['ui', 'groups', 'accounts', 'apps', 'pwa']), []);
});

test('it sees the arrows of the apps, however they were written', () => {
  assert.deepEqual(lines('`<button data-act="up" disabled>↑</button>\n<button data-act="down">↓</button>`'), [1, 2]);
  assert.deepEqual(lines("small('move', id, '↑', say('a')) +\n  small('move', id, '↓', say('b'))"), [1, 2]);
  assert.deepEqual(lines('<button\n  aria-label="x"\n>▲ Up</button>\n<button>▼ Down</button>', 'a.html'), [3, 4]);
  assert.deepEqual(lines('<button>&uarr;</button><b>&darr;</b>', 'a.html').length, 1, 'the same line is said once');
});

test('it sees their words in the catalogs', () => {
  assert.deepEqual(lines('{\n "idea.up": "Avant",\n "idea.down": "Après",\n "idea.edit": "Changer"\n}', 'fr.json'), [2, 3]);
  assert.deepEqual(lines('{"edit.photoEarlier": "Move it earlier",\n"edit.photoLater": "Move it later"}', 'en.json'), [1, 2]);
  assert.deepEqual(lines('{"item.moveBefore": "x",\n"item.moveAfter": "y"}', 'en.json'), [1, 2]);
});

test('other arrows and words are left alone', () => {
  assert.deepEqual(lines("// never ↑ / ↓ buttons\nconst more = '↓';"), [], 'one way only: a menu that opens');
  assert.deepEqual(lines("if (e.key === 'ArrowUp' || e.key === 'ArrowDown') return;"), []);
  assert.deepEqual(
    lines('{"dream.before": "Previous", "dream.after": "Next", "server.down": "Offline", "sign.up": "Sign up"}', 'en.json'),
    [],
  );
});

test('it reads folders, but not what is built or installed; what is something else can be allowed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'order-buttons-'));
  try {
    const bad = '<button>↑</button><button>↓</button>';
    for (const d of ['src/ui', 'node_modules/x', 'dist']) {
      mkdirSync(join(dir, d), { recursive: true });
      writeFileSync(join(dir, d, 'page.html'), bad);
    }
    const found = orderButtons([dir]);
    assert.equal(found.length, 1);
    assert.match(found[0]!, /src\/ui\/page\.html:1: .*drag/);
    assert.deepEqual(orderButtons([dir], { allow: ['src/ui/page.html'] }), []);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
