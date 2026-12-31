// Putting a list in order by dragging, the same in every app. The rule: never ↑ / ↓ (or before / after) buttons on the
// items. Bringing the last one to the top would take a tap per row, and the buttons crowd every line.
//
// A list is an element with data-sort="<name>"; its items are its children with data-key; each item has a handle (⠿),
// handle(lang, name) or grip(label). One drags the handle with a mouse, a finger or a pen: the item follows, the others
// make room, the page (or the box that scrolls) scrolls near its edges, and Escape puts everything back. The handle is a
// real button: ↑ ↓ move the item (← → too in a grid), Home and End bring it to an end of the list, and a screen reader
// hears its name and its new place. The page's handler, onSort(name, keys), gets the new order, on the page already.
//
// enableDrag() listens once, for every list the page draws, now or later.
import { langOf, type Lang, type LangChoice } from '../i18n/index.ts';

/** The words of the handle, in each language: its name, and what is said once the item has moved. */
export const DRAG_TEXT: Record<Lang, { move: string; moved: string }> = {
  fr: { move: 'Déplacer {name}', moved: '{name} : place {n} sur {total}' },
  en: { move: 'Move {name}', moved: '{name}: place {n} of {total}' },
  es: { move: 'Mover {name}', moved: '{name}: puesto {n} de {total}' },
  pt: { move: 'Mover {name}', moved: '{name}: posição {n} de {total}' },
  de: { move: '{name} verschieben', moved: '{name}: Platz {n} von {total}' },
  it: { move: 'Sposta {name}', moved: '{name}: posizione {n} di {total}' },
  zh: { move: '移动 {name}', moved: '{name}：第 {n} 位，共 {total} 位' },
  ja: { move: '{name} を移動', moved: '{name}：{total} 件中 {n} 番目' },
  ru: { move: 'Переместить: {name}', moved: '{name}: место {n} из {total}' },
  ko: { move: '{name} 이동', moved: '{name}: {total}개 중 {n}번째' },
  hi: { move: '{name} को खिसकाएँ', moved: '{name}: {total} में से स्थान {n}' },
  ht: { move: 'Deplase {name}', moved: '{name}: plas {n} sou {total}' },
};

/**
 * Gets the new order. While its promise is pending, the page may be drawn again and further moves wait: only the last
 * order is then given, so that two saves never cross.
 */
export type SortHandler = (keys: string[], name: string) => unknown;
const handlers = new Map<string, SortHandler>();

/**
 * A list's handler: its name is data-sort's value up to the first « : » (data-sort="items:standing" → « items »).
 * Returns how to take it away.
 */
export function onSort(name: string, fn: SortHandler): () => void {
  handlers.set(name, fn);
  return () => {
    if (handlers.get(name) === fn) handlers.delete(name);
  };
}

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fill = (text: string, params: Record<string, string | number>): string => text.replace(/\{(\w+)\}/g, (_, k) => String(params[k]));

/** The handle of an item, with a label of the app's own (« Move Squat »); `name`, what is said once it has moved. */
export const grip = (label: string, name = label): string =>
  `<button type="button" class="grip" data-name="${esc(name)}" aria-label="${esc(label)}" title="${esc(label)}" aria-keyshortcuts="ArrowUp ArrowDown Home End">⠿</button>`;
/** The handle of an item, labelled in the page's language from the item's name. */
export const handle = (lang: LangChoice, name: string): string => grip(fill(DRAG_TEXT[langOf(lang)].move, { name }), name);
/** Names a handle again, in place, when its item's name is being typed. */
export function renameHandle(g: Element, lang: LangChoice, name: string): void {
  const label = fill(DRAG_TEXT[langOf(lang)].move, { name });
  for (const [attribute, value] of Object.entries({ 'data-name': name, 'aria-label': label, title: label }))
    g.setAttribute(attribute, value);
}

/**
 * What the gesture needs has the weight of a class; the look is :where(), of no specificity, so that the app's own .grip
 * and .dragging win. --drag-bg is what is behind an item while it is held.
 */
export const DRAG_CSS = `
.grip {cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.dragging {position:relative;z-index:10;transition:none}
.sorting {overflow-anchor:none}
:root:has(.sorting), :root:has(.sorting) * {cursor:grabbing!important;user-select:none;-webkit-user-select:none}
:where(.grip) {flex:none;min-width:2.75rem;min-height:2.75rem;padding:0;border:0;background:none;color:inherit;font-size:1.35rem;line-height:1}
:where(.dragging) {background:var(--drag-bg,Canvas);box-shadow:0 6px 22px rgb(0 0 0/.25)}
.drag-said {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
`;

/** How near an edge the page scrolls, and by how much at most each time it is drawn. */
const EDGE = 80;
const SPEED = 14;

const itemsOf = (list: HTMLElement): HTMLElement[] => ([...list.children] as HTMLElement[]).filter(c => c.dataset?.key !== undefined);
const keysOf = (list: HTMLElement): string[] => itemsOf(list).map(i => i.dataset.key!);
const gripOf = (t: EventTarget | null): HTMLElement | null => (t as Element | null)?.closest?.<HTMLElement>('.grip') ?? null;
function partsOf(g: Element): { item: HTMLElement; list: HTMLElement } | null {
  const item = g.closest<HTMLElement>('[data-key]'),
    list = item?.parentElement;
  return item && list?.dataset.sort ? { item, list } : null;
}

/**
 * Brings an item to the place of another child of its list, by moving those it passes to its other side: it never leaves
 * the page itself, or it would lose the finger on it, and the keyboard's focus.
 */
function pass(item: HTMLElement, other: Element | undefined): void {
  const list = item.parentElement!,
    all = [...list.children],
    at = all.indexOf(item),
    to = other ? all.indexOf(other) : at,
    before = to > at ? item : item.nextSibling;
  for (const c of to > at ? all.slice(at + 1, to + 1) : all.slice(to, at)) list.insertBefore(c, before);
}

/** Where something is on screen when nothing shifts it: offsets, unlike boxes, leave transforms out. */
function rest(e: HTMLElement, list: HTMLElement): { x: number; y: number } {
  const r = list.getBoundingClientRect(),
    inside = e.offsetParent === list;
  return {
    x: r.left - list.scrollLeft + e.offsetLeft + (inside ? list.clientLeft : -list.offsetLeft),
    y: r.top - list.scrollTop + e.offsetTop + (inside ? list.clientTop : -list.offsetTop),
  };
}
/** Slides something to its place from where it was seen. */
function slide(e: HTMLElement, list: HTMLElement, seen: { x: number; y: number }): void {
  if (!e.animate || e.ownerDocument.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const a of e.getAnimations()) if (a.id === 'drag') a.cancel();
  const { x, y } = rest(e, list);
  if (seen.x === x && seen.y === y) return;
  e.animate([{ translate: `${seen.x - x}px ${seen.y - y}px` }, { translate: '0px 0px' }], {
    id: 'drag',
    duration: 160,
    easing: 'ease-out',
  });
}

/** Where the thing held would land, from its box: the place of an item, or its own. */
function landing(list: HTMLElement, item: HTMLElement, left: number, top: number): number {
  const all = itemsOf(list),
    at = all.indexOf(item),
    spots = all.map(e => ({ ...rest(e, list), w: e.offsetWidth, h: e.offsetHeight })),
    { w, h } = spots[at]!;
  if (spots.every(s => Math.abs(s.x - spots[0]!.x) < 1)) {
    // One under the other, of any height: past the middle of another one, it takes its place.
    const up = spots.findIndex((s, i) => i < at && top < s.y + s.h / 2),
      down = spots.reduce((to, s, i) => (i > at && top + h > s.y + s.h / 2 ? i : to), at);
    return up >= 0 ? up : down;
  }
  // A grid: the nearest place.
  const far = spots.map(s => Math.hypot(s.x + s.w / 2 - left - w / 2, s.y + s.h / 2 - top - h / 2));
  return far.indexOf(Math.min(...far));
}

/** What scrolls around a list: a box of its own (a dialog), or the page (null). */
function scrollerOf(list: HTMLElement): HTMLElement | null {
  const doc = list.ownerDocument;
  for (let e: HTMLElement | null = list; e && e !== doc.body && e !== doc.documentElement; e = e.parentElement)
    if (e.scrollHeight > e.clientHeight && /auto|scroll/.test(doc.defaultView!.getComputedStyle(e).overflowY)) return e;
  return null;
}

/** Says where an item is now, to a screen reader. In a dialog, what is out of it is not heard. */
function say(item: HTMLElement, list: HTMLElement): void {
  const all = itemsOf(list),
    g = item.querySelector<HTMLElement>('.grip'),
    lang = langOf((item.closest('[lang]')?.getAttribute('lang') || 'en') as LangChoice);
  regionFor(item).textContent = fill(DRAG_TEXT[lang]?.moved ?? DRAG_TEXT.en.moved, {
    name: g?.dataset.name ?? g?.getAttribute('aria-label') ?? '',
    n: all.indexOf(item) + 1,
    total: all.length,
  });
}
function regionFor(e: Element): HTMLElement {
  const root = e.closest('dialog') ?? e.ownerDocument.body;
  let region = root.querySelector<HTMLElement>(':scope > .drag-said');
  if (!region) {
    region = e.ownerDocument.createElement('div');
    region.className = 'drag-said';
    region.setAttribute('role', 'status');
    root.append(region);
  }
  return region;
}

const wanted = new Map<string, string[]>();
const running = new Set<string>();
/** Gives the new order to the page, one at a time for each list; then the handle keeps the focus, if the page was drawn again. */
async function report(item: HTMLElement, list: HTMLElement): Promise<void> {
  const doc = list.ownerDocument,
    name = list.dataset.sort!,
    key = item.dataset.key!;
  wanted.set(name, keysOf(list));
  if (!running.has(name)) {
    running.add(name);
    for (let keys = wanted.get(name); keys; keys = wanted.get(name)) {
      wanted.delete(name);
      try {
        await handlers.get(name.split(':')[0]!)?.(keys, name);
      } catch (e) {
        // The handler's own to tell; the next order still goes.
        console.error(e);
      }
    }
    running.delete(name);
  }
  doc.defaultView!.requestAnimationFrame(() => {
    if (doc.activeElement && doc.activeElement !== doc.body) return;
    doc.querySelector<HTMLElement>(`[data-sort="${CSS.escape(name)}"] > [data-key="${CSS.escape(key)}"] .grip`)?.focus();
  });
}

/** Follows a pointer from its press on a handle until it lets go. */
function drag(g: HTMLElement, item: HTMLElement, list: HTMLElement, press: PointerEvent): void {
  const win = g.ownerDocument.defaultView!,
    stop = new win.AbortController(),
    on = { signal: stop.signal, capture: true },
    home = [...list.children].indexOf(item),
    was = keysOf(list).join('\n'),
    start = rest(item, list),
    dx = press.clientX - start.x,
    dy = press.clientY - start.y,
    scroller = scrollerOf(list),
    scrolls = scroller ?? g.ownerDocument.documentElement,
    // The page's own end: the item held would push it further and further.
    last = scrolls.scrollHeight - scrolls.clientHeight;
  let x = press.clientX,
    y = press.clientY,
    over = false;

  const follow = (): void => {
    const at = rest(item, list),
      { left, right } = list.getBoundingClientRect(),
      // Within the list's width, or a phone would make the page wider to show it.
      to = Math.max(left, Math.min(right - item.offsetWidth, x - dx));
    item.style.translate = `${to - at.x}px ${y - dy - at.y}px`;
  };
  const seek = (): void => {
    const to = landing(list, item, x - dx, y - dy);
    if (to !== itemsOf(list).indexOf(item)) {
      const others = itemsOf(list).filter(e => e !== item),
        seen = others.map(e => e.getBoundingClientRect());
      pass(item, itemsOf(list)[to]);
      others.forEach((e, i) => {
        slide(e, list, seen[i]!);
      });
    }
    follow();
  };
  const end = (keep: boolean): void => {
    if (over) return;
    over = true;
    stop.abort();
    const seen = item.getBoundingClientRect();
    item.style.removeProperty('translate');
    item.classList.remove('dragging');
    list.classList.remove('sorting');
    // The page was drawn again meanwhile: nothing is left to move.
    if (!item.isConnected || item.parentElement !== list) return;
    if (!keep) pass(item, list.children[home]);
    slide(item, list, seen);
    if (keysOf(list).join('\n') === was) return;
    say(item, list);
    void report(item, list);
  };
  /** Near the top or the bottom, what scrolls does, faster the nearer, while there is more of the list that way. */
  const edges = (): void => {
    if (over) return;
    if (!item.isConnected) {
      end(false);
      return;
    }
    const box = scroller?.getBoundingClientRect(),
      top = Math.max(0, box?.top ?? 0),
      bottom = Math.min(win.innerHeight, box?.bottom ?? win.innerHeight),
      by = y < top + EDGE ? y - top - EDGE : Math.max(0, y - bottom + EDGE),
      // No further than the end of the list: it would be dropped out of sight.
      all = list.getBoundingClientRect(),
      room = Math.max(0, by < 0 ? top + EDGE - all.top : all.bottom - bottom + EDGE),
      was = scrolls.scrollTop,
      to = Math.min(Math.max(was, last), was + Math.sign(by) * Math.min(room, Math.min(1, Math.abs(by) / EDGE) * SPEED));
    if (by && to !== was) {
      scrolls.scrollTo({ top: to, behavior: 'instant' });
      seek();
    }
    win.requestAnimationFrame(edges);
  };

  item.classList.add('dragging');
  list.classList.add('sorting');
  try {
    g.setPointerCapture(press.pointerId);
  } catch {
    // The pointer is gone already: its end comes too.
  }
  win.addEventListener(
    'pointermove',
    e => {
      if (e.pointerId !== press.pointerId) return;
      e.preventDefault();
      x = e.clientX;
      y = e.clientY;
      seek();
    },
    { ...on, passive: false },
  );
  win.addEventListener('pointerup', e => e.pointerId === press.pointerId && end(true), on);
  win.addEventListener('pointercancel', e => e.pointerId === press.pointerId && end(false), on);
  // The wheel, meanwhile.
  win.addEventListener('scroll', seek, on);
  win.addEventListener('blur', e => e.target === win && end(false), on);
  // A long press opens a menu on Android, which would take the finger away.
  win.addEventListener('contextmenu', e => e.preventDefault(), on);
  win.addEventListener(
    'keydown',
    e => {
      // Escape puts it back, and does not close the dialog the list is in.
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      end(false);
    },
    on,
  );
  win.requestAnimationFrame(edges);
}

/** Moves an item with the keyboard. */
function key(e: KeyboardEvent, item: HTMLElement, list: HTMLElement): void {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const all = itemsOf(list),
    at = all.indexOf(item),
    column = all.every(i => i.offsetLeft === all[0]!.offsetLeft),
    to = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: all.length - 1, ...(column ? {} : { ArrowLeft: at - 1, ArrowRight: at + 1 }) }[
      e.key
    ];
  if (to === undefined) return;
  e.preventDefault();
  if (to < 0 || to >= all.length || to === at) return;
  pass(item, itemsOf(list)[to]);
  item.scrollIntoView?.({ block: 'nearest' });
  say(item, list);
  void report(item, list);
}

const enabled = new WeakSet<Document>();
/** Makes every list of the page work, once drawn again too. Call it once, or more: it listens once. */
export function enableDrag(doc: Document = document): void {
  if (enabled.has(doc)) return;
  enabled.add(doc);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(DRAG_CSS);
  doc.adoptedStyleSheets = [sheet, ...doc.adoptedStyleSheets];
  doc.addEventListener('pointerdown', e => {
    const g = gripOf(e.target),
      p = g && partsOf(g);
    if (!p || e.button > 0 || !e.isPrimary || doc.querySelector('.sorting')) return;
    e.preventDefault();
    // What was being typed elsewhere is over (its « change » goes), and the keyboard can go on from here.
    g.focus({ preventScroll: true });
    if (g.isConnected) drag(g, p.item, p.list, e);
  });
  doc.addEventListener('keydown', e => {
    const g = gripOf(e.target),
      p = g && partsOf(g);
    if (p && !doc.querySelector('.sorting')) key(e, p.item, p.list);
  });
  // What says the new place must be on the page before it speaks.
  doc.addEventListener('focusin', e => {
    const g = gripOf(e.target);
    if (g) regionFor(g);
  });
}
