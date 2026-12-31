// Putting a list in order by dragging its handles, in a simulated page whose rows are 50 px high (happy-dom draws nothing):
// the pointer, the keyboard, what is said, and what the page's handler gets. Real fingers and real scrolling are tried in
// a browser.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { LANGS } from '../../i18n/index.ts';
import { DRAG_TEXT, enableDrag, grip, handle, onSort, renameHandle } from '../../ui/drag.ts';

const win = new Window({ url: 'https://app.test/', width: 400, height: 800 });
Object.assign(globalThis, { document: win.document, CSS: win.CSS, CSSStyleSheet: win.CSSStyleSheet });
const HIGH = 50;
let columns = 1;
/** Rows (or cells of a grid) by their place in their parent. */
const placeOf = (e: Element): number => [...(e.parentElement?.children ?? [])].indexOf(e);
const isItem = (e: HTMLElement): boolean => !!e.parentElement?.dataset?.sort;
for (const [name, of] of Object.entries({
  offsetTop: (e: HTMLElement) => (isItem(e) ? Math.floor(placeOf(e) / columns) * HIGH : 0),
  offsetLeft: (e: HTMLElement) => (isItem(e) ? (placeOf(e) % columns) * 100 : 0),
  offsetWidth: () => 100,
  offsetHeight: () => HIGH,
}))
  Object.defineProperty(win.HTMLElement.prototype, name, {
    configurable: true,
    get(this: HTMLElement) {
      return of(this);
    },
  });

enableDrag();
enableDrag();
const settle = () => new Promise(r => setTimeout(r, 30));
const $ = (s: string): HTMLElement => document.querySelector<HTMLElement>(s)!;
const order = (): string => [...document.querySelectorAll<HTMLElement>('[data-sort] > [data-key]')].map(e => e.dataset.key).join('');
const gripOf = (key: string): HTMLElement => $(`[data-key="${key}"] .grip`);
function draw(keys = 'abcd', name = 'rows'): void {
  document.body.innerHTML = `<ul data-sort="${name}">${[...keys].map(k => `<li data-key="${k}">${handle('en', `Row ${k}`)}<input value="${k}"></li>`).join('')}</ul>`;
}
const pointer = (type: string, target: EventTarget, x: number, y: number, more = {}): void => {
  const e = new win.PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true, ...more });
  target.dispatchEvent(e as unknown as Event);
};
/** Presses on an item's handle, goes to a height of the window, step by step, and lets go unless told not to. */
function drag(key: string, to: number, letGo = true, x = 10): void {
  const from = $(`[data-key="${key}"]`).offsetTop + 20;
  pointer('pointerdown', gripOf(key), 10, from);
  for (let i = 1; i <= 5; i++) pointer('pointermove', win as never, x, from + ((to - from) * i) / 5);
  if (letGo) pointer('pointerup', win as never, x, to);
}
const press = (key: string, more = {}): boolean =>
  document.activeElement!.dispatchEvent(
    new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }) as unknown as Event,
  );
let undo = (): void => {};
afterEach(() => {
  undo();
  columns = 1;
});
function record(name = 'rows'): string[] {
  const got: string[] = [];
  undo = onSort(name, (keys, full) => {
    got.push(`${full}=${keys.join('')}`);
  });
  return got;
}

test('its words in every language, with their arguments', () => {
  assert.deepEqual(Object.keys(DRAG_TEXT).sort(), [...LANGS].sort());
  for (const lang of LANGS) {
    assert.match(DRAG_TEXT[lang].move, /\{name\}/, lang);
    for (const a of ['{name}', '{n}', '{total}']) assert.ok(DRAG_TEXT[lang].moved.includes(a), `${lang} ${a}`);
  }
});

test('the handle is a button with a name, escaped', () => {
  assert.match(handle('fr-FR', 'L’« été » <b>'), /^<button type="button" class="grip" .*aria-label="Déplacer L’« été » &#60;b&#62;"/);
  assert.match(grip('Move "x"'), /data-name="Move &#34;x&#34;" aria-label="Move &#34;x&#34;"/);
  document.body.innerHTML = handle('en', 'Old');
  renameHandle($('.grip'), 'en', 'New <i>');
  assert.deepEqual(
    [$('.grip').getAttribute('aria-label'), $('.grip').title, $('.grip').dataset.name],
    ['Move New <i>', 'Move New <i>', 'New <i>'],
  );
});

test('the first dragged to the end, the last to the top: one report each, and what is typed stays', async () => {
  draw();
  const got = record();
  $('[data-key="a"] input').setAttribute('id', 'typed');
  (document.querySelector('#typed') as HTMLInputElement).value = 'being typed';
  drag('a', 195);
  assert.equal(order(), 'bcda');
  await settle();
  drag('d', 2);
  assert.equal(order(), 'dbca');
  await settle();
  assert.deepEqual(got, ['rows=bcda', 'rows=dbca']);
  assert.equal((document.querySelector('#typed') as HTMLInputElement).value, 'being typed');
  assert.equal(document.querySelector('.dragging, .sorting'), null);
  assert.equal($('[data-key="d"]').style.translate, '');
});

test('the item held never leaves the page: the others move around it', () => {
  draw();
  const removed: Node[] = [];
  const a = $('[data-key="a"]'),
    list = a.parentElement!,
    insert = list.insertBefore.bind(list);
  list.insertBefore = ((n: Node, r: Node | null) => {
    removed.push(n);
    return insert(n, r);
  }) as typeof list.insertBefore;
  drag('a', 195, false);
  assert.ok(a.classList.contains('dragging'));
  assert.ok(!removed.includes(a));
  pointer('pointerup', win as never, 10, 195);
});

test('Escape, or a gesture taken away, puts everything back and reports nothing', async () => {
  draw();
  const got = record();
  drag('a', 195, false);
  assert.equal(order(), 'bcda');
  press('Escape');
  assert.equal(order(), 'abcd');
  drag('d', 2, false);
  pointer('pointercancel', win as never, 10, 2);
  assert.equal(order(), 'abcd');
  drag('b', 72);
  await settle();
  assert.deepEqual(got, [], 'nor when it goes back to its place');
});

test('only the finger that holds it counts, and only its main button', () => {
  draw();
  pointer('pointerdown', gripOf('a'), 10, 20, { button: 2 });
  assert.equal(document.querySelector('.dragging'), null);
  pointer('pointerdown', gripOf('a'), 10, 20);
  pointer('pointermove', win as never, 10, 195, { pointerId: 2 });
  pointer('pointerup', win as never, 10, 195, { pointerId: 2 });
  assert.equal(order(), 'abcd');
  assert.ok(document.querySelector('.dragging'));
  pointer('pointerup', win as never, 10, 20);
});

test('a page drawn again meanwhile: the gesture is over, without a report', async () => {
  draw();
  const got = record();
  drag('a', 195, false);
  draw('xy');
  await settle();
  pointer('pointerup', win as never, 10, 195);
  drag('x', 95);
  await settle();
  assert.deepEqual(got, ['rows=yx']);
});

test('a grid: the nearest place, and ← → too', async () => {
  columns = 2;
  draw();
  const got = record();
  drag('a', 70, true, 110);
  assert.equal(order(), 'bcda');
  gripOf('a').focus();
  press('ArrowLeft');
  await settle();
  assert.deepEqual(got, ['rows=bcda', 'rows=bcad']);
});

test('the keyboard: ↑ ↓ one place, Home and End to an end; the new place is said and the focus stays', async () => {
  draw();
  const got = record();
  gripOf('a').focus();
  assert.equal(press('ArrowDown'), false, 'the page does not scroll');
  await settle();
  assert.equal($('.drag-said').textContent, 'Row a: place 2 of 4');
  assert.equal($('.drag-said').getAttribute('role'), 'status');
  press('End');
  await settle();
  press('ArrowDown');
  press('ArrowLeft');
  press('Home', { metaKey: true });
  await settle();
  assert.equal(document.activeElement, gripOf('a'));
  press('Home');
  await settle();
  assert.deepEqual(got, ['rows=bacd', 'rows=bcda', 'rows=abcd']);
  document.documentElement.lang = 'fr-FR';
  press('ArrowDown');
  assert.equal($('.drag-said').textContent, 'Row a : place 2 sur 4');
  document.documentElement.lang = '';
});

test('one save at a time, the last order wins; drawn again, the handle has the focus back', async () => {
  draw('abcd', 'rows:7');
  const got: string[] = [];
  let free = (): void => {};
  undo = onSort('rows', async (keys, name) => {
    got.push(`${name}=${keys.join('')}`);
    await new Promise<void>(ok => {
      free = ok;
    });
    draw(keys.join(''), 'rows:7');
  });
  gripOf('a').focus();
  press('ArrowDown');
  press('ArrowDown');
  press('ArrowDown');
  assert.deepEqual(got, ['rows:7=bacd']);
  free();
  await settle();
  assert.deepEqual(got, ['rows:7=bacd', 'rows:7=bcda']);
  free();
  await settle();
  assert.equal(order(), 'bcda');
  assert.equal(document.activeElement, gripOf('a'));
});

test('a refused save does not stop the next one', async t => {
  t.mock.method(console, 'error', () => {});
  draw();
  let calls = 0;
  undo = onSort('rows', async () => {
    calls++;
    throw new Error('refused');
  });
  drag('a', 195);
  await settle();
  drag('a', 2);
  await settle();
  assert.equal(calls, 2);
});

test('in a dialog, the new place is said in the dialog', async () => {
  document.body.innerHTML = `<dialog open><div data-sort="rows"><p data-key="a">${handle('en', 'A')}</p><p data-key="b">${handle('en', 'B')}</p><p>Not an item</p></div></dialog>`;
  const got = record();
  gripOf('a').focus();
  press('End');
  await settle();
  assert.equal($('dialog > .drag-said').textContent, 'A: place 2 of 2');
  assert.deepEqual(got, ['rows=ba']);
  assert.equal($('[data-sort]').lastElementChild!.textContent, 'Not an item');
});
