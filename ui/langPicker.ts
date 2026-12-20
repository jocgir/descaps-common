// The language menu of the descaps.ca apps: a flag and each language named in itself. A native <select> cannot show
// an image in its options, so this is a custom dropdown with the semantics of a select-only combobox (WAI-ARIA APG):
// a button (role combobox) that keeps the focus, and a listbox whose active option is aria-activedescendant.
// Keyboard: ↓ ↑ Home End PageUp PageDown move, Enter or Space choose, Escape closes, Tab leaves, typing letters jumps
// to a language. A tap or a click works the same on a phone.
//
// langPicker() returns the menu's HTML, for any template; bindLangPickers() listens once on the document, so a menu
// drawn again (a page redrawn in the new language) needs no new binding. The app decides what a choice does (a
// cookie, the account's language): it is the callback. Its styles come with bindLangPickers(), at no specificity
// (:where), so an app's own CSS wins; --lp-bg, --lp-ink, --lp-line and --lp-active colour the list.
import { LANGS, LANG_NAMES, isLang, locale, type Lang } from '../i18n/index.ts';
import { langFlag } from './flags.ts';

export { FLAGS, FLAG_OF, flagSvg, langFlag, type Flag } from './flags.ts';

export interface LangPickerOptions {
  /** The menu's accessible name, in the page's language ("Language"). */
  label: string;
  /** Names the menu, so after a redraw the focus goes back to the menu of the same name. Default: "lang". */
  name?: string;
  /** Classes for the button (the app's own look). */
  className?: string;
  /** The languages offered, in this order. Default: every language. */
  langs?: readonly Lang[];
  /** Which side of the button the list lines up with: the end (right in a left-to-right page, the default) or the start. */
  align?: 'start' | 'end';
}

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let count = 0;

/** The language menu's HTML: the button shows the current language; the list is hidden until opened. */
export function langPicker(current: Lang, { label, name = 'lang', className = '', langs = LANGS, align = 'end' }: LangPickerOptions): string {
  const id = `lp${++count}`;
  const options = langs.map(l =>
    `<li role="option" id="${id}-${l}" class="lp-opt" data-lang="${l}" lang="${locale(l)}" aria-selected="${l === current}">${langFlag(l)}<span class="lp-name">${esc(LANG_NAMES[l])}</span></li>`).join('');
  return `<div class="lp" data-lang-picker="${esc(name)}" data-align="${align}">`
    + `<button type="button" class="lp-btn ${esc(className)}" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}" aria-label="${esc(label)}" title="${esc(label)}">`
    + `${langFlag(current)}<span class="lp-name" lang="${locale(current)}">${esc(LANG_NAMES[current])}</span></button>`
    + `<ul role="listbox" id="${id}" class="lp-list" aria-label="${esc(label)}" tabindex="-1" hidden>${options}</ul></div>`;
}

/** The styles of the menu; bindLangPickers() adds them to the document. */
export const LANG_PICKER_CSS = `
:where(.lp){position:relative;display:inline-block}
:where(.lp-btn){display:inline-flex;align-items:center;gap:.45em;cursor:pointer;font:inherit;color:inherit;white-space:nowrap}
:where(.lp-btn)::after{content:"";flex:none;width:.38em;height:.38em;border:solid currentColor;border-width:0 .13em .13em 0;transform:translateY(-.12em) rotate(45deg);margin-inline-start:.1em;opacity:.85}
:where(.lp-btn[aria-expanded=true])::after{transform:translateY(.12em) rotate(-135deg)}
:where(.lp-flag){flex:none;display:block;width:1.5em;height:1em;border-radius:.14em;box-shadow:0 0 0 1px rgb(0 0 0/.2)}
:where(.lp-list){position:absolute;z-index:1000;top:calc(100% + 6px);inset-inline-end:0;box-sizing:border-box;margin:0;padding:4px;list-style:none;min-width:max-content;max-width:calc(100vw - 16px);max-height:min(70vh,28rem);overflow-y:auto;overscroll-behavior:contain;background:var(--lp-bg,Canvas);color:var(--lp-ink,CanvasText);border:1px solid var(--lp-line,color-mix(in srgb,CanvasText 18%,transparent));border-radius:10px;box-shadow:0 12px 32px rgb(0 0 0/.28);font-size:15px;font-weight:400;letter-spacing:normal;text-align:start;text-transform:none}
:where(.lp[data-align=start] .lp-list){inset-inline-end:auto;inset-inline-start:0}
:where(.lp-list[hidden]){display:none}
:where(.lp-opt){display:flex;align-items:center;gap:.65em;padding:.5em .8em;border-radius:6px;cursor:pointer;white-space:nowrap;user-select:none;-webkit-user-select:none}
:where(.lp-opt.lp-active){background:var(--lp-active,color-mix(in srgb,CanvasText 11%,transparent))}
:where(.lp-opt[aria-selected=true]){font-weight:700}
:where(.lp-opt[aria-selected=true])::after{content:"";width:.3em;height:.6em;border:solid currentColor;border-width:0 .14em .14em 0;transform:rotate(45deg);margin-inline-start:auto;padding-inline-start:0;translate:0 -.1em}
:where(.lp-opt[aria-selected=true]) .lp-name{margin-inline-end:1.2em}
@media (pointer:coarse){:where(.lp-opt){padding:.75em 1em}}
@media (forced-colors:active){:where(.lp-opt.lp-active){outline:2px solid Highlight}}
`;

let styled = false;
function addStyles(doc: Document): void {
  if (styled) return;
  styled = true;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(LANG_PICKER_CSS);
  // Every rule is :where(), of no specificity: the app's own rules win wherever they apply.
  doc.adoptedStyleSheets = [sheet, ...doc.adoptedStyleSheets];
}

const parts = (picker: Element) => ({
  button: picker.querySelector<HTMLButtonElement>('.lp-btn')!,
  list: picker.querySelector<HTMLUListElement>('.lp-list')!,
  options: [...picker.querySelectorAll<HTMLLIElement>('.lp-opt')],
});
const active = (picker: Element): HTMLLIElement | null => picker.querySelector('.lp-opt.lp-active');
function setActive(picker: Element, option: HTMLLIElement | null | undefined): void {
  if (!option) return;
  const { button, options } = parts(picker);
  for (const o of options) o.classList.toggle('lp-active', o === option);
  button.setAttribute('aria-activedescendant', option.id);
  option.scrollIntoView({ block: 'nearest' });
}
function open(picker: Element, option?: HTMLLIElement | null): void {
  const { button, list, options } = parts(picker);
  list.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  setActive(picker, option ?? options.find(o => o.getAttribute('aria-selected') === 'true') ?? options[0]);
}
function close(picker: Element): void {
  const { button, list, options } = parts(picker);
  list.hidden = true;
  button.setAttribute('aria-expanded', 'false');
  button.removeAttribute('aria-activedescendant');
  for (const o of options) o.classList.remove('lp-active');
}
const isOpen = (picker: Element): boolean => !parts(picker).list.hidden;
function closeAll(doc: Document, except?: Element): void {
  for (const p of doc.querySelectorAll('[data-lang-picker]')) if (p !== except && isOpen(p)) close(p);
}

/** Type-ahead: the letters typed within half a second, matched against the names (then the codes) of the languages. */
const nameOf = (o: HTMLLIElement): string => (o.textContent ?? '').trim().toLocaleLowerCase();
let typed = '';
let typedAt = 0;
function typeAhead(picker: Element, key: string): HTMLLIElement | undefined {
  const now = Date.now();
  typed = now - typedAt > 500 ? key : typed + key;
  typedAt = now;
  const { options } = parts(picker);
  const from = Math.max(0, options.indexOf(active(picker)!));
  // The same letter again moves on to the next language starting with it.
  const same = [...typed].every(c => c === typed[0]);
  const query = (same ? typed[0] : typed).toLocaleLowerCase();
  const order = same ? [...options.slice(from + 1), ...options.slice(0, from + 1)] : [...options.slice(from), ...options.slice(0, from)];
  return order.find(o => nameOf(o).startsWith(query)) ?? order.find(o => (o.dataset.lang ?? '').startsWith(query));
}

/**
 * Makes every language menu of the page work, now and once drawn again. onChoose runs when a person picks another
 * language than the current one; when it returns (or its promise settles) and the menu was drawn again meanwhile,
 * the focus goes back to the new menu's button. Returns a function that stops listening.
 */
export function bindLangPickers(onChoose: (lang: Lang, picker: HTMLElement) => void | Promise<void>, doc: Document = document): () => void {
  addStyles(doc);
  const pickerOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>('[data-lang-picker]') : null);

  async function choose(picker: HTMLElement, option: HTMLLIElement): Promise<void> {
    const { button, options } = parts(picker);
    close(picker);
    button.focus();
    const l = option.dataset.lang;
    if (!isLang(l) || option.getAttribute('aria-selected') === 'true') return;
    for (const o of options) o.setAttribute('aria-selected', String(o === option));
    const name = button.querySelector('.lp-name')!;
    button.querySelector('.lp-flag')!.outerHTML = langFlag(l);
    name.textContent = LANG_NAMES[l];
    name.setAttribute('lang', locale(l));
    const key = picker.dataset.langPicker ?? '';
    try { await onChoose(l, picker); } finally {
      if (!picker.isConnected && (doc.activeElement === doc.body || !doc.activeElement?.isConnected)) {
        [...doc.querySelectorAll<HTMLElement>('[data-lang-picker]')].find(p => p.dataset.langPicker === key)?.querySelector<HTMLElement>('.lp-btn')?.focus();
      }
    }
  }

  const onClick = (e: MouseEvent): void => {
    const picker = pickerOf(e.target);
    closeAll(doc, picker ?? undefined);
    if (!picker) return;
    const option = (e.target as Element).closest<HTMLLIElement>('.lp-opt');
    if (option) { void choose(picker, option); return; }
    if ((e.target as Element).closest('.lp-btn')) isOpen(picker) ? close(picker) : open(picker);
  };
  const onMove = (e: PointerEvent): void => {
    const option = (e.target as Element | null)?.closest?.<HTMLLIElement>('.lp-opt');
    const picker = pickerOf(option ?? null);
    if (option && picker && e.pointerType === 'mouse' && !option.classList.contains('lp-active')) setActive(picker, option);
  };
  const onKey = (e: KeyboardEvent): void => {
    const picker = pickerOf(e.target);
    if (!picker || !(e.target as Element).closest('.lp-btn') || e.ctrlKey || e.metaKey) return;
    const { options } = parts(picker);
    const at = options.indexOf(active(picker)!);
    const go = (i: number) => setActive(picker, options[Math.max(0, Math.min(options.length - 1, i))]);
    const printable = e.key.length === 1 && e.key !== ' ' && !e.altKey;
    // Space while typing a name is part of it when a name goes on with a space ("Kreyòl ayisyen"); otherwise it chooses.
    const typing = Date.now() - typedAt < 500 && options.some(o => nameOf(o).startsWith(`${typed} `.toLocaleLowerCase()));
    if (!isOpen(picker)) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { open(picker); e.preventDefault(); }
      else if (e.key === 'Home') { open(picker, options[0]); e.preventDefault(); }
      else if (e.key === 'End') { open(picker, options.at(-1)); e.preventDefault(); }
      else if (printable) { open(picker); setActive(picker, typeAhead(picker, e.key)); e.preventDefault(); }
      return;
    }
    switch (e.key) {
      case 'ArrowDown': if (e.altKey) break; go(at + 1); break;
      case 'ArrowUp': if (e.altKey) { void choose(picker, options[at]); break; } go(at - 1); break;
      case 'Home': go(0); break;
      case 'End': go(options.length - 1); break;
      case 'PageDown': go(at + 10); break;
      case 'PageUp': go(at - 10); break;
      case 'Enter': void choose(picker, options[at]); break;
      case ' ': if (typing) { setActive(picker, typeAhead(picker, ' ')); break; } void choose(picker, options[at]); break;
      case 'Escape': close(picker); break;
      case 'Tab': close(picker); return;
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
  const onDown = (e: MouseEvent): void => { if ((e.target as Element | null)?.closest?.('.lp-list')) e.preventDefault(); };

  doc.addEventListener('mousedown', onDown);
  doc.addEventListener('click', onClick);
  doc.addEventListener('pointermove', onMove);
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('focusout', onFocusOut);
  return () => {
    doc.removeEventListener('mousedown', onDown);
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('pointermove', onMove);
    doc.removeEventListener('keydown', onKey);
    doc.removeEventListener('focusout', onFocusOut);
  };
}
