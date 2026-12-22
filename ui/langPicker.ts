// The language menu of the descaps.ca apps: each language with a flag, named in itself, and the regions some of them
// are offered in (Français: Canada, France). A native <select> cannot show an image in its options, so this is a
// custom dropdown with the semantics of a select-only combobox (WAI-ARIA APG) whose popup is a tree: a button (role
// combobox) that keeps the focus, and a tree whose active item is aria-activedescendant. One row per language keeps
// the menu short; a language with regions has a › that opens them under it, and choosing the row itself takes its
// default region (the current one, else the browser's, else the language's own: Canada for French and English).
// Keyboard: ↓ ↑ Home End PageUp PageDown move, → opens a language's regions (then enters them), ← goes back and
// closes them, Enter or Space choose, Escape closes, Tab leaves, typing letters jumps to a language. A tap works the
// same on a phone (the › is its own target).
//
// langPicker() returns the menu's HTML, for any template; bindLangPickers() listens once on the document, so a menu
// drawn again (a page redrawn in the new language) needs no new binding. The app decides what a choice does (a
// cookie, the account's language): it is the callback. Its styles come with bindLangPickers(), at no specificity
// (:where), so an app's own CSS wins (but a closed list stays hidden); --lp-bg, --lp-ink, --lp-line and --lp-active
// colour the list.
import {
  CHOICE_NAMES,
  CHOICE_REGIONS,
  LANG_CHOICES,
  LANG_NAMES,
  browserChoice,
  isLangChoice,
  langOf,
  locale,
  type Lang,
  type LangChoice,
} from '../i18n/index.ts';
import { langFlag } from './flags.ts';

export { FLAGS, FLAG_OF, flagSvg, langFlag, type Flag } from './flags.ts';

export interface LangPickerOptions {
  /** The menu's accessible name, in the page's language ("Language"). */
  label: string;
  /** Names the menu, so after a redraw the focus goes back to the menu of the same name. Default: "lang". */
  name?: string;
  /** Classes for the button (the app's own look). */
  className?: string;
  /** The choices offered, in this order. Default: every language and regional choice (LANG_CHOICES). */
  langs?: readonly LangChoice[];
  /** Which side of the button the list lines up with: the end (right in a left-to-right page, the default) or the start. */
  align?: 'start' | 'end';
  /** The browser's languages, for a language's default region. Default: navigator.languages. */
  languages?: readonly string[];
}

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let count = 0;

/** The button's text: the language, its region for a screen reader (the flag shows it). */
const buttonText = (current: LangChoice): string =>
  `${langFlag(current)}<span class="lp-name" lang="${locale(current)}">${esc(LANG_NAMES[langOf(current)])}</span>` +
  (CHOICE_REGIONS[current] ? `<span class="lp-sr" lang="${locale(current)}"> (${esc(CHOICE_REGIONS[current]!)})</span>` : '');

/** The language menu's HTML: the button shows the current choice; the tree is hidden until opened. */
export function langPicker(
  current: LangChoice,
  { label, name = 'lang', className = '', langs = LANG_CHOICES, align = 'end', languages }: LangPickerOptions,
): string {
  const id = `lp${++count}`;
  const browser = languages ?? (typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]));
  const row = (l: LangChoice, text: string, more = ''): string =>
    `<div class="lp-row">${langFlag(l)}<span class="lp-name">${esc(text)}</span>${more}</div>`;
  const items = [...new Set(langs.map(langOf))]
    .map((base: Lang) => {
      const regions = langs.filter(l => langOf(l) === base);
      const attrs = (l: LangChoice) => `data-lang="${l}" data-name="${esc(LANG_NAMES[base])}" lang="${locale(l)}"`;
      if (regions.length === 1) {
        return `<div role="treeitem" id="${id}-${base}" class="lp-opt" ${attrs(regions[0])} aria-selected="${regions[0] === current}">${row(regions[0], LANG_NAMES[base])}</div>`;
      }
      const wanted = langOf(current) === base ? current : browserChoice(base, browser);
      const preferred = regions.includes(wanted) ? wanted : regions.includes(base) ? base : regions[0];
      const kids = regions
        .map(
          l =>
            `<div role="treeitem" id="${id}-${l}" class="lp-opt lp-kid" ${attrs(l)} aria-selected="${l === current}">${row(l, CHOICE_REGIONS[l] ?? CHOICE_NAMES[l])}</div>`,
        )
        .join('');
      return (
        `<div role="treeitem" id="${id}-all-${base}" class="lp-opt lp-parent${langOf(current) === base ? ' lp-has-current' : ''}" ${attrs(preferred)} aria-selected="false" aria-expanded="false">` +
        `${row(preferred, LANG_NAMES[base], '<span class="lp-more" aria-hidden="true"></span>')}<div role="group" class="lp-kids" hidden>${kids}</div></div>`
      );
    })
    .join('');
  return (
    `<div class="lp" data-lang-picker="${esc(name)}" data-align="${align}">` +
    `<button type="button" class="lp-btn ${esc(className)}" role="combobox" aria-haspopup="tree" aria-expanded="false" aria-controls="${id}" aria-label="${esc(label)}" title="${esc(label)}">` +
    `${buttonText(current)}</button>` +
    `<div role="tree" id="${id}" class="lp-list" aria-label="${esc(label)}" tabindex="-1" hidden>${items}</div></div>`
  );
}

const CHECK =
  'content:"";flex:none;width:.3em;height:.6em;border:solid currentColor;border-width:0 .14em .14em 0;transform:rotate(45deg);translate:0 -.1em';
/** The styles of the menu; bindLangPickers() adds them to the document. */
export const LANG_PICKER_CSS = `
:where(.lp){position:relative;display:inline-block}
:where(.lp-btn){display:inline-flex;align-items:center;gap:.45em;cursor:pointer;font:inherit;color:inherit;white-space:nowrap}
:where(.lp-btn)::after{content:"";flex:none;width:.38em;height:.38em;border:solid currentColor;border-width:0 .13em .13em 0;transform:translateY(-.12em) rotate(45deg);margin-inline-start:.1em;opacity:.85}
:where(.lp-btn[aria-expanded=true])::after{transform:translateY(.12em) rotate(-135deg)}
.lp-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
:where(.lp-flag){flex:none;display:block;width:22px;height:auto;border-radius:2px;box-shadow:0 0 0 1px rgb(0 0 0/.15)}
:where(.lp-list){position:fixed;z-index:1000;box-sizing:border-box;margin:0;padding:4px;min-width:max-content;max-width:calc(100vw - 16px);overflow-y:auto;overscroll-behavior:contain;background:var(--lp-bg,Canvas);color:var(--lp-ink,CanvasText);border:1px solid var(--lp-line,color-mix(in srgb,CanvasText 18%,transparent));border-radius:10px;box-shadow:0 12px 32px rgb(0 0 0/.28);font-size:15px;font-weight:400;letter-spacing:normal;text-align:start;text-transform:none}
.lp-list[hidden],.lp-kids[hidden]{display:none!important}
:where(.lp-row){display:flex;align-items:center;gap:.65em;padding:.5em .8em;border-radius:6px;cursor:pointer;white-space:nowrap;user-select:none;-webkit-user-select:none}
:where(.lp-opt.lp-active>.lp-row){background:var(--lp-active,color-mix(in srgb,CanvasText 11%,transparent))}
:where(.lp-opt[aria-selected=true]>.lp-row,.lp-has-current>.lp-row){font-weight:700}
:where(.lp-opt[aria-selected=true]>.lp-row)::after,:where(.lp-has-current[aria-expanded=false]>.lp-row)::after{${CHECK};margin-inline-start:auto;order:1}
:where(.lp-opt[aria-selected=true]>.lp-row) .lp-name,:where(.lp-has-current>.lp-row) .lp-name{margin-inline-end:1.2em}
:where(.lp-has-current[aria-expanded=false]>.lp-row .lp-more){margin-inline-start:0}
:where(.lp-more){order:2;margin-inline-start:auto;align-self:stretch;display:grid;place-items:center;width:2em;margin-block:-.5em;margin-inline-end:-.8em;padding-inline-start:1em}
:where(.lp-more)::before{content:"";width:.4em;height:.4em;border:solid currentColor;border-width:0 .14em .14em 0;transform:rotate(-45deg);opacity:.75;transition:transform .15s}
:where([dir=rtl] .lp-more)::before{transform:rotate(135deg)}
:where(.lp-parent[aria-expanded=true]>.lp-row .lp-more)::before{transform:rotate(45deg)}
:where(.lp-kid>.lp-row){padding-inline-start:2.2em}
@media (pointer:coarse){:where(.lp-row){padding:.75em 1em}:where(.lp-kid>.lp-row){padding-inline-start:2.4em}:where(.lp-more){width:2.75em;margin-block:-.75em;margin-inline-end:-1em}}
@media (forced-colors:active){:where(.lp-opt.lp-active>.lp-row){outline:2px solid Highlight}}
@media (prefers-reduced-motion:reduce){:where(.lp-more)::before{transition:none}}
`;

let styled = false;
function addStyles(doc: Document): void {
  if (styled) return;
  styled = true;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(LANG_PICKER_CSS);
  // Every rule but the hiding ones is :where(), of no specificity: the app's own rules win wherever they apply.
  doc.adoptedStyleSheets = [sheet, ...doc.adoptedStyleSheets];
}

type Item = HTMLDivElement;
const parts = (picker: Element) => ({
  button: picker.querySelector<HTMLButtonElement>('.lp-btn')!,
  list: picker.querySelector<HTMLDivElement>('.lp-list')!,
  items: [...picker.querySelectorAll<Item>('.lp-opt')],
});
/** The items one can reach now: every language, and the regions of an open one. */
const visible = (picker: Element): Item[] => parts(picker).items.filter(i => !i.closest('.lp-kids[hidden]'));
const active = (picker: Element): Item | null => picker.querySelector('.lp-opt.lp-active');
const parentOf = (item: Item): Item | null => item.parentElement?.closest<Item>('.lp-parent') ?? null;
const kidsOf = (item: Item): HTMLDivElement | null => item.querySelector(':scope>.lp-kids');
function setActive(picker: Element, item: Item | null | undefined): void {
  if (!item) return;
  const { button, items } = parts(picker);
  for (const i of items) i.classList.toggle('lp-active', i === item);
  button.setAttribute('aria-activedescendant', item.id);
  item.querySelector(':scope>.lp-row')!.scrollIntoView({ block: 'nearest' });
}
function expand(item: Item, open: boolean): void {
  const kids = kidsOf(item);
  if (!kids) return;
  kids.hidden = !open;
  item.setAttribute('aria-expanded', String(open));
}
/**
 * Places the open list under its button (above it when there is more room there), lined up with the button's end or
 * start, inside the window. It is fixed, so no ancestor's overflow (a header's) can cut it.
 */
function place(picker: HTMLElement): void {
  const { button, list } = parts(picker);
  const r = button.getBoundingClientRect(),
    gap = 6,
    margin = 8;
  const below = innerHeight - r.bottom - gap - margin,
    above = r.top - gap - margin;
  const up = below < 220 && above > below;
  list.style.maxHeight = `${Math.min(innerHeight * 0.7, 448, up ? above : below)}px`;
  list.style.top = up ? '' : `${r.bottom + gap}px`;
  list.style.bottom = up ? `${innerHeight - r.top + gap}px` : '';
  const rtl = getComputedStyle(picker).direction === 'rtl';
  const atEnd = (picker.dataset.align !== 'start') !== rtl; // lined up with the button's right edge
  const w = list.offsetWidth;
  const left = atEnd ? r.right - w : r.left;
  list.style.left = `${Math.max(margin, Math.min(left, innerWidth - margin - w))}px`;
}
/** Opens the tree on the current choice: a region shows inside its open language. */
function open(picker: HTMLElement, item?: Item | null): void {
  const { button, list, items } = parts(picker);
  const selected = items.find(i => i.getAttribute('aria-selected') === 'true');
  for (const p of items) if (p.classList.contains('lp-parent')) expand(p, !!selected && parentOf(selected) === p);
  list.hidden = false;
  place(picker);
  button.setAttribute('aria-expanded', 'true');
  setActive(picker, item ?? selected ?? items[0]);
}
function close(picker: Element): void {
  const { button, list, items } = parts(picker);
  list.hidden = true;
  button.setAttribute('aria-expanded', 'false');
  button.removeAttribute('aria-activedescendant');
  for (const i of items) i.classList.remove('lp-active');
}
const isOpen = (picker: Element): boolean => !parts(picker).list.hidden;
function closeAll(doc: Document, except?: Element): void {
  for (const p of doc.querySelectorAll('[data-lang-picker]')) if (p !== except && isOpen(p)) close(p);
}

/** Type-ahead: the letters typed within half a second, matched against the languages' names (then codes) in view. */
const nameOf = (i: Item): string => (i.dataset.name ?? '').toLocaleLowerCase();
let typed = '';
let typedAt = 0;
function typeAhead(picker: Element, key: string): Item | undefined {
  const now = Date.now();
  typed = now - typedAt > 500 ? key : typed + key;
  typedAt = now;
  // Regions share their language's name: only the languages are matched.
  const items = visible(picker).filter(i => !i.classList.contains('lp-kid'));
  const at = active(picker);
  const from = Math.max(0, items.indexOf(at && at.classList.contains('lp-kid') ? parentOf(at)! : at!));
  // The same letter again moves on to the next language starting with it.
  const same = [...typed].every(c => c === typed[0]);
  const query = (same ? typed[0] : typed).toLocaleLowerCase();
  const order = same ? [...items.slice(from + 1), ...items.slice(0, from + 1)] : [...items.slice(from), ...items.slice(0, from)];
  return order.find(i => nameOf(i).startsWith(query)) ?? order.find(i => (i.dataset.lang ?? '').startsWith(query));
}

/**
 * Makes every language menu of the page work, now and once drawn again. onChoose runs when a person picks another
 * choice than the current one; when it returns (or its promise settles) and the menu was drawn again meanwhile,
 * the focus goes back to the new menu's button. Returns a function that stops listening.
 */
export function bindLangPickers(
  onChoose: (lang: LangChoice, picker: HTMLElement) => void | Promise<void>,
  doc: Document = document,
): () => void {
  addStyles(doc);
  const pickerOf = (t: EventTarget | null): HTMLElement | null =>
    t instanceof Element ? t.closest<HTMLElement>('[data-lang-picker]') : null;

  async function choose(picker: HTMLElement, item: Item | null | undefined): Promise<void> {
    if (!item) return;
    const { button, items } = parts(picker);
    close(picker);
    button.focus();
    const l = item.dataset.lang;
    const current = items.find(i => i.getAttribute('aria-selected') === 'true')?.dataset.lang;
    if (!isLangChoice(l) || l === current) return;
    for (const i of items) {
      if (i.classList.contains('lp-parent'))
        i.classList.toggle(
          'lp-has-current',
          i.contains(items.find(k => k.dataset.lang === l && !k.classList.contains('lp-parent')) ?? null),
        );
      else i.setAttribute('aria-selected', String(i.dataset.lang === l));
    }
    button.innerHTML = buttonText(l);
    const key = picker.dataset.langPicker ?? '';
    try {
      await onChoose(l, picker);
    } finally {
      if (!picker.isConnected && (doc.activeElement === doc.body || !doc.activeElement?.isConnected)) {
        [...doc.querySelectorAll<HTMLElement>('[data-lang-picker]')]
          .find(p => p.dataset.langPicker === key)
          ?.querySelector<HTMLElement>('.lp-btn')
          ?.focus();
      }
    }
  }

  const onClick = (e: MouseEvent): void => {
    const picker = pickerOf(e.target);
    closeAll(doc, picker ?? undefined);
    if (!picker) return;
    const target = e.target as Element;
    const row = target.closest('.lp-row');
    const item = row?.parentElement as Item | null;
    if (item && target.closest('.lp-more')) {
      // the › opens or closes a language's regions
      expand(item, item.getAttribute('aria-expanded') !== 'true');
      setActive(picker, item);
      return;
    }
    if (item) {
      void choose(picker, item);
      return;
    }
    if (target.closest('.lp-btn')) isOpen(picker) ? close(picker) : open(picker);
  };
  const onMove = (e: PointerEvent): void => {
    const row = (e.target as Element | null)?.closest?.('.lp-row');
    const item = row?.parentElement as Item | null;
    const picker = pickerOf(item ?? null);
    if (item && picker && e.pointerType === 'mouse' && !item.classList.contains('lp-active')) setActive(picker, item);
  };
  const onKey = (e: KeyboardEvent): void => {
    const picker = pickerOf(e.target);
    if (!picker || !(e.target as Element).closest('.lp-btn') || e.ctrlKey || e.metaKey) return;
    const items = visible(picker);
    const cur = active(picker);
    const at = items.indexOf(cur!);
    const go = (i: number) => setActive(picker, items[Math.max(0, Math.min(items.length - 1, i))]);
    const printable = e.key.length === 1 && e.key !== ' ' && !e.altKey;
    const rtl = getComputedStyle(picker).direction === 'rtl';
    const inward = rtl ? 'ArrowLeft' : 'ArrowRight',
      outward = rtl ? 'ArrowRight' : 'ArrowLeft';
    // Space while typing a name is part of it when a name goes on with a space ("Kreyòl ayisyen"); otherwise it chooses.
    const typing = Date.now() - typedAt < 500 && items.some(i => nameOf(i).startsWith(`${typed} `.toLocaleLowerCase()));
    if (!isOpen(picker)) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        open(picker);
        e.preventDefault();
      } else if (e.key === 'Home') {
        open(picker, visible(picker)[0]);
        e.preventDefault();
      } else if (e.key === 'End') {
        open(picker);
        setActive(picker, visible(picker).at(-1));
        e.preventDefault();
      } else if (printable) {
        open(picker);
        setActive(picker, typeAhead(picker, e.key));
        e.preventDefault();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        if (e.altKey) break;
        go(at + 1);
        break;
      case 'ArrowUp':
        if (e.altKey) {
          void choose(picker, cur);
          break;
        }
        go(at - 1);
        break;
      case inward:
        if (cur && kidsOf(cur)) {
          if (cur.getAttribute('aria-expanded') !== 'true') expand(cur, true);
          else setActive(picker, kidsOf(cur)!.querySelector<Item>('.lp-opt'));
        }
        break;
      case outward:
        if (cur?.getAttribute('aria-expanded') === 'true') expand(cur, false);
        else if (cur && parentOf(cur)) setActive(picker, parentOf(cur));
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(items.length - 1);
        break;
      case 'PageDown':
        go(at + 10);
        break;
      case 'PageUp':
        go(at - 10);
        break;
      case 'Enter':
        void choose(picker, cur);
        break;
      case ' ':
        if (typing) {
          setActive(picker, typeAhead(picker, ' '));
          break;
        }
        void choose(picker, cur);
        break;
      case 'Escape':
        close(picker);
        break;
      case 'Tab':
        close(picker);
        return;
      default:
        if (!printable) return;
        setActive(picker, typeAhead(picker, e.key));
    }
    e.preventDefault();
  };
  // Leaving the menu (Tab, a tap elsewhere) closes it.
  const onFocusOut = (e: FocusEvent): void => {
    const picker = pickerOf(e.target);
    if (picker && !picker.contains(e.relatedTarget as Node | null) && e.relatedTarget) close(picker);
  };
  // A press on the list keeps the focus on the button.
  const onDown = (e: MouseEvent): void => {
    if ((e.target as Element | null)?.closest?.('.lp-list')) e.preventDefault();
  };
  // The window scrolls or turns: an open list follows its button.
  const onMoveWindow = (): void => {
    for (const p of doc.querySelectorAll<HTMLElement>('[data-lang-picker]')) if (isOpen(p)) place(p);
  };
  const win = doc.defaultView ?? window;

  doc.addEventListener('mousedown', onDown);
  doc.addEventListener('click', onClick);
  doc.addEventListener('pointermove', onMove);
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('focusout', onFocusOut);
  win.addEventListener('scroll', onMoveWindow, { passive: true });
  win.addEventListener('resize', onMoveWindow);
  return () => {
    doc.removeEventListener('mousedown', onDown);
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('pointermove', onMove);
    doc.removeEventListener('keydown', onKey);
    doc.removeEventListener('focusout', onFocusOut);
    win.removeEventListener('scroll', onMoveWindow);
    win.removeEventListener('resize', onMoveWindow);
  };
}
