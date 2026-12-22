// The behaviour of the top bar's menus (the logo's app switcher, the account menu): the WAI-ARIA menu button pattern.
// A menu is a box holding a button (aria-haspopup="menu") and a role="menu" element, hidden, whose entries (links or
// buttons) are role="menuitem". One set of listeners on the document serves every menu, even drawn again later.
const parts = (box: Element) => ({
  button: box.querySelector<HTMLButtonElement>('[aria-haspopup=menu]')!,
  menu: box.querySelector<HTMLDivElement>('[role=menu]')!,
  items: [...box.querySelectorAll<HTMLElement>('[role=menuitem]')],
});
const isOpen = (box: Element): boolean => !parts(box).menu.hidden;

/** Places the open menu under its button (above it when there is more room there), lined up with the button's start,
 *  or its end (data-align="end"), inside the window. */
function place(box: HTMLElement): void {
  const { button, menu } = parts(box);
  const r = button.getBoundingClientRect(),
    gap = 6,
    margin = 8;
  const win = box.ownerDocument.defaultView!;
  const below = win.innerHeight - r.bottom - gap - margin,
    above = r.top - gap - margin;
  const up = below < 220 && above > below;
  menu.style.maxHeight = `${Math.min(win.innerHeight * 0.8, up ? above : below)}px`;
  menu.style.top = up ? '' : `${r.bottom + gap}px`;
  menu.style.bottom = up ? `${win.innerHeight - r.top + gap}px` : '';
  const rtl = win.getComputedStyle(box).direction === 'rtl';
  const w = menu.offsetWidth;
  const left = rtl !== (box.dataset.align === 'end') ? r.right - w : r.left;
  menu.style.left = `${Math.max(margin, Math.min(left, win.innerWidth - margin - w))}px`;
}
function open(box: HTMLElement, at: 'first' | 'last' | null): void {
  const { button, menu, items } = parts(box);
  menu.hidden = false;
  place(box);
  button.setAttribute('aria-expanded', 'true');
  if (at) (at === 'first' ? items[0] : items.at(-1))?.focus();
}
function close(box: Element, refocus = false): void {
  const { button, menu } = parts(box);
  if (menu.hidden) return;
  menu.hidden = true;
  button.setAttribute('aria-expanded', 'false');
  if (refocus) button.focus();
}

/** Makes every menu matching `root` work, now and once drawn again. Returns a function that stops listening. */
export function bindMenus(root: string, doc: Document = document): () => void {
  const win = doc.defaultView ?? window;
  const menuOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>(root) : null);
  const closeAll = (except?: Element | null): void => {
    for (const box of doc.querySelectorAll(root)) if (box !== except) close(box);
  };

  const onClick = (e: MouseEvent): void => {
    const box = menuOf(e.target);
    closeAll(box);
    if (!box) return;
    const target = e.target as Element;
    if (target.closest('[aria-haspopup=menu]')) {
      // A tap opens without moving the focus (a keyboard's Enter or Space comes here too: e.detail is 0, focus the first entry).
      if (isOpen(box)) close(box);
      else open(box, e.detail === 0 ? 'first' : null);
    } else if (target.closest('[role=menuitem]')) close(box); // the link is followed; a home link to the same page just closes the menu
  };
  const onKey = (e: KeyboardEvent): void => {
    const box = menuOf(e.target);
    if (!box || e.ctrlKey || e.metaKey || e.altKey) return;
    const { items } = parts(box);
    const target = e.target as Element;
    if (target.closest('[aria-haspopup=menu]')) {
      if (e.key === 'ArrowDown') open(box, 'first');
      else if (e.key === 'ArrowUp') open(box, 'last');
      else if (e.key === 'Escape' && isOpen(box)) close(box);
      else return;
      e.preventDefault();
      return;
    }
    const at = items.indexOf(target.closest<HTMLElement>('[role=menuitem]')!);
    if (at < 0) return;
    switch (e.key) {
      case 'ArrowDown':
        items[(at + 1) % items.length]!.focus();
        break;
      case 'ArrowUp':
        items[(at - 1 + items.length) % items.length]!.focus();
        break;
      case 'Home':
        items[0]!.focus();
        break;
      case 'End':
        items.at(-1)!.focus();
        break;
      case 'Escape':
        close(box, true);
        break;
      case 'Tab':
        close(box);
        return;
      case ' ':
        items[at]!.click();
        break;
      default:
        return;
    }
    e.preventDefault();
  };
  // Leaving the menu (a tap elsewhere, Tab from its button) closes it.
  const onFocusOut = (e: FocusEvent): void => {
    const box = menuOf(e.target);
    if (box && e.relatedTarget && !box.contains(e.relatedTarget as Node)) close(box);
  };
  const onMoveWindow = (): void => {
    for (const box of doc.querySelectorAll<HTMLElement>(root)) if (isOpen(box)) place(box);
  };

  doc.addEventListener('click', onClick);
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('focusout', onFocusOut);
  win.addEventListener('scroll', onMoveWindow, { passive: true });
  win.addEventListener('resize', onMoveWindow);
  return () => {
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('keydown', onKey);
    doc.removeEventListener('focusout', onFocusOut);
    win.removeEventListener('scroll', onMoveWindow);
    win.removeEventListener('resize', onMoveWindow);
  };
}
