// The account menu of the descaps.ca apps, the same in every top bar: a round button, last in the bar, showing the
// account's image, or a silhouette without one. No text and no address in the bar: the address is in the menu, above
// « My account », the app's own entries and « Sign out ». Signed out, an app that works without an account can offer
// the same button, whose menu says why to sign in.
//
// accountMenu() returns the HTML, for any template; bindAccountMenus() listens once on the document (the behaviour is
// the app switcher's: menuButton.ts). The menu's box and entries have the switcher's classes, so an app's .as-menu
// colours suit both; --am-size sets the button's size.
import { addSwitcherStyles } from './appSwitcher.ts';
import { bindMenus } from './menuButton.ts';
import { langOf, locale, type Lang, type LangChoice } from '../i18n/index.ts';

/** The menu's words in each language: the button's accessible name, and the entries every app has. */
export const ACCOUNT_MENU_TEXT: Record<Lang, { label: string; account: string; signOut: string; signIn: string }> = {
  fr: { label: 'Menu du compte', account: 'Mon compte', signOut: 'Me déconnecter', signIn: 'Me connecter' },
  en: { label: 'Account menu', account: 'My account', signOut: 'Sign out', signIn: 'Sign in' },
  es: { label: 'Menú de la cuenta', account: 'Mi cuenta', signOut: 'Cerrar sesión', signIn: 'Iniciar sesión' },
  pt: { label: 'Menu da conta', account: 'Minha conta', signOut: 'Sair', signIn: 'Entrar' },
  de: { label: 'Kontomenü', account: 'Mein Konto', signOut: 'Abmelden', signIn: 'Anmelden' },
  it: { label: 'Menu dell’account', account: 'Il mio account', signOut: 'Esci', signIn: 'Accedi' },
  zh: { label: '账户菜单', account: '我的账户', signOut: '退出登录', signIn: '登录' },
  ja: { label: 'アカウントメニュー', account: 'マイアカウント', signOut: 'ログアウト', signIn: 'ログイン' },
  ru: { label: 'Меню аккаунта', account: 'Мой аккаунт', signOut: 'Выйти', signIn: 'Войти' },
  ko: { label: '계정 메뉴', account: '내 계정', signOut: '로그아웃', signIn: '로그인' },
  hi: { label: 'खाता मेनू', account: 'मेरा खाता', signOut: 'साइन आउट करें', signIn: 'साइन इन करें' },
  ht: { label: 'Meni kont lan', account: 'Kont mwen', signOut: 'Dekonekte m', signIn: 'Konekte m' },
};

/** An entry of the menu: a link, or a button that the app handles (`action` becomes its data-account-action). */
export type AccountMenuItem = { label: string; current?: boolean } & ({ href: string } | { action: string });

export interface AccountMenuOptions {
  /** The page's language: the menu's own words follow it. */
  lang: LangChoice;
  /** The URL of the account's image; without one (or if it does not load), a silhouette. */
  image?: string | null;
  /** The account's address, shown at the top of the open menu, never in the bar. */
  email?: string | null;
  /** « My account »: its page, or an action (a dialog). Default: "#account". */
  account?: { current?: boolean } & ({ href: string } | { action: string });
  /** The app's own entries, between « My account » and « Sign out ». */
  items?: AccountMenuItem[];
}
export interface SignInMenuOptions {
  lang: LangChoice;
  /** The sign-in page. */
  href: string;
  /** Why sign in: a line at the top of the menu. */
  note?: string;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const PERSON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1.2-4 4.2-6 7.5-6s6.3 2 7.5 6"/></svg>';
let count = 0;

function menu(lang: LangChoice, image: string | null | undefined, line: string | null | undefined, entries: string): string {
  const id = `am${++count}`,
    label = esc(ACCOUNT_MENU_TEXT[langOf(lang)].label);
  return (
    `<div class="am" data-account-menu data-align="end" lang="${locale(lang)}">` +
    `<button type="button" class="am-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="${id}" aria-label="${label}" title="${label}">` +
    `${image ? `<img class="am-img" src="${esc(image)}" alt="">` : ''}${PERSON}</button>` +
    `<div role="menu" id="${id}" class="as-menu" aria-label="${label}" hidden>` +
    `${line ? `<p role="presentation" class="am-line">${esc(line)}</p>` : ''}${entries}</div></div>`
  );
}
function entry(item: AccountMenuItem): string {
  const rest = `${item.current ? ' aria-current="page"' : ''}>${esc(item.label)}`;
  return 'href' in item
    ? `<a role="menuitem" tabindex="-1" class="as-item" href="${esc(item.href)}"${rest}</a>`
    : `<button type="button" role="menuitem" tabindex="-1" class="as-item" data-account-action="${esc(item.action)}"${rest}</button>`;
}

/** The menu of someone signed in. « Sign out » has data-signout: the app listens for a click on it. */
export function accountMenu({ lang, image, email, account = { href: '#account' }, items = [] }: AccountMenuOptions): string {
  const t = ACCOUNT_MENU_TEXT[langOf(lang)];
  return menu(
    lang,
    image,
    email,
    entry({ ...account, label: t.account }) +
      items.map(entry).join('') +
      `<button type="button" role="menuitem" tabindex="-1" class="as-item am-out" data-signout>${esc(t.signOut)}</button>`,
  );
}
/** The same button for someone signed out, in an app that works without an account: why sign in, and « Sign in ». */
export function signInMenu({ lang, href, note }: SignInMenuOptions): string {
  return menu(lang, null, note, entry({ href, label: ACCOUNT_MENU_TEXT[langOf(lang)].signIn }));
}

/** The styles of the menu, on top of the switcher's; bindAccountMenus() adds them to the document. The button's shape
 *  has a class's weight, so that it stays the same whatever an app gives its buttons. */
export const ACCOUNT_MENU_CSS = `
.am{position:relative;display:inline-flex;flex:none}
.am .am-btn{position:relative;display:grid;place-items:center;box-sizing:border-box;flex:none;width:var(--am-size,38px);height:var(--am-size,38px);min-width:0;min-height:0;margin:0;padding:0;border:0;border-radius:50%;overflow:hidden;cursor:pointer;color:inherit;background:color-mix(in srgb,currentColor 16%,transparent);box-shadow:0 0 0 2px color-mix(in srgb,currentColor 55%,transparent)}
.am .am-btn:hover,.am .am-btn[aria-expanded=true]{box-shadow:0 0 0 2px currentColor}
.am .am-btn svg{width:60%;height:60%}
.am .am-img{position:absolute;inset:0;width:100%;height:100%;margin:0;object-fit:cover;border-radius:50%}
.am .am-img+svg{visibility:hidden}
.am .as-menu{min-width:min(13rem,calc(100vw - 16px))}
.am .as-item{box-sizing:border-box;width:100%;min-height:0;margin:0;border:0;border-radius:8px;background:none;color:var(--as-ink,CanvasText);font:inherit;font-weight:600;text-align:start;cursor:pointer}
.am .as-item:hover,.am .as-item:focus,.am .as-item[aria-current]{background:var(--as-active,color-mix(in srgb,CanvasText 10%,transparent))}
.am .am-line{margin:0;padding:.45em .75em .6em;max-width:20rem;font-size:.88em;overflow-wrap:anywhere;color:var(--as-muted,color-mix(in srgb,currentColor 65%,transparent))}
`;

const styledDocs = new WeakSet<Document>();
/** Makes every account menu of the page work, now and once drawn again. Returns a function that stops listening. */
export function bindAccountMenus(doc: Document = document): () => void {
  addSwitcherStyles(doc);
  if (!styledDocs.has(doc)) {
    styledDocs.add(doc);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(ACCOUNT_MENU_CSS);
    doc.adoptedStyleSheets = [sheet, ...doc.adoptedStyleSheets];
  }
  // An image that does not load (offline, removed) leaves the silhouette.
  const onError = (e: Event): void => {
    if (e.target instanceof Element && e.target.matches('.am-img')) e.target.remove();
  };
  doc.addEventListener('error', onError, true);
  const unbind = bindMenus('[data-account-menu]', doc);
  return () => {
    doc.removeEventListener('error', onError, true);
    unbind();
  };
}
