// The end of every app's top bar, decided once for all of them: signed in, the account menu alone, since the language
// is chosen on « My account » (accountPage.ts); signed out, the language menu. An app that works without an account can
// add its « Sign in » button after it. An app without a « My account » page of its own keeps the language menu.
//
// headerEnd() returns the HTML, for any template, last in the bar; bindHeaderEnds() makes both menus work and gives the
// styles. A menu alone is an item of the app's own bar (its box is display: contents), so an app's rules for .lp and .am
// still apply; two menus stay side by side in their box. On a phone, they take the free space before them, so that the
// last one is at the edge even when the app's links are on a line of their own.
import { langPicker, bindLangPickers, type LangPickerOptions } from './langPicker.ts';
import { accountMenu, bindAccountMenus, signInMenu, type AccountMenuOptions, type SignInMenuOptions } from './accountMenu.ts';
import type { LangChoice } from '../i18n/index.ts';

export interface HeaderEndOptions {
  /** The page's language. */
  lang: LangChoice;
  /** The account menu of the person signed in; null when nobody is; undefined while the app does not know yet (nothing
   *  is drawn, rather than a menu that would be replaced at once). */
  account: Omit<AccountMenuOptions, 'lang'> | null | undefined;
  /** The language menu, as for langPicker(). */
  picker: LangPickerOptions;
  /** Signed out, in an app that works without an account: its « Sign in » button, after the language menu. */
  signIn?: Omit<SignInMenuOptions, 'lang'> | null;
  /** Keeps the language menu for someone signed in: for an app that has no « My account » page of its own. */
  keepLang?: boolean;
}

/** The end of the top bar: the account menu, or the language menu for someone signed out. */
export function headerEnd({ lang, account, picker, signIn, keepLang = false }: HeaderEndOptions): string {
  if (account === undefined) return '';
  const language = !account || keepLang ? langPicker(lang, picker) : '';
  const button = account ? accountMenu({ ...account, lang }) : signIn ? signInMenu({ ...signIn, lang }) : '';
  return `<div class="he">${language}${button}</div>`;
}

/** The styles of the bar's end, of no specificity: the app's own rules win. bindHeaderEnds() adds them. */
export const HEADER_END_CSS = `
:where(.he){display:contents}
:where(.he:has(>:nth-child(2))){display:flex;align-items:center;gap:10px}
@media (max-width:640px){:where(.he,.he>:only-child){margin-inline-start:auto}}
`;

const styledDocs = new WeakSet<Document>();
/**
 * Makes the bar's menus work, now and once drawn again, and every other language menu of the page (« My account »'s):
 * it replaces bindAccountMenus() and bindLangPickers(). onChoose is bindLangPickers()'s: when it returns the promise of
 * the page drawn again, the focus goes back to the menu used. Returns a function that stops listening.
 */
export function bindHeaderEnds(onChoose: Parameters<typeof bindLangPickers>[0], doc: Document = document): () => void {
  const unbind = [bindAccountMenus(doc), bindLangPickers(onChoose, doc)];
  if (!styledDocs.has(doc)) {
    styledDocs.add(doc);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HEADER_END_CSS);
    doc.adoptedStyleSheets = [sheet, ...doc.adoptedStyleSheets];
  }
  return () => {
    for (const u of unbind) u();
  };
}
