// The app switcher of the descaps.ca apps, on each app's logo: a tap on the logo opens a menu whose first entry is
// the app's own home, then the other apps that share sign-in (icon, name, one line each). Everyone sees it, signed
// in or not. It follows the WAI-ARIA menu button pattern: the logo is a button (aria-haspopup menu), the menu's
// entries are links (role menuitem) that take the focus. Keyboard: Enter, Space or ↓ open on the first entry, ↑ on
// the last; in the menu ↓ ↑ Home End move, Enter follows, Escape closes (back to the logo), Tab leaves.
//
// An app outside the list (no shared sign-in) can have the switcher too: it gives its own name and icon, its menu lists
// all the apps of the list, and none of them lists it.
//
// appSwitcher() returns the HTML, for any template; bindAppSwitchers() listens once on the document, so a header
// drawn again needs no new binding. Its styles come with bindAppSwitchers(), at no specificity (:where), so an
// app's own CSS wins (but a closed menu stays hidden, and its entries keep the menu's ink against a page's link colour); --as-bg, --as-ink, --as-line, --as-muted and --as-active
// colour the menu.
import { descapsApp, descapsApps, type AppId } from '../apps/index.ts';
import { bindMenus } from './menuButton.ts';
import { langOf, locale, type Lang, type LangChoice } from '../i18n/index.ts';

/** The switcher's words in each language: the logo's accessible name, the home entry, the other apps' heading. */
export const APP_SWITCHER_TEXT: Record<Lang, { label: string; home: string; others: string }> = {
  fr: { label: 'Changer d’app', home: 'Accueil', others: 'Les autres apps' },
  en: { label: 'Switch app', home: 'Home', others: 'Other apps' },
  es: { label: 'Cambiar de app', home: 'Inicio', others: 'Otras apps' },
  pt: { label: 'Trocar de app', home: 'Início', others: 'Outros apps' },
  de: { label: 'App wechseln', home: 'Startseite', others: 'Weitere Apps' },
  it: { label: 'Cambia app', home: 'Home', others: 'Altre app' },
  zh: { label: '切换应用', home: '首页', others: '其他应用' },
  ja: { label: 'アプリを切り替え', home: 'ホーム', others: 'ほかのアプリ' },
  ru: { label: 'Сменить приложение', home: 'Главная', others: 'Другие приложения' },
  ko: { label: '앱 전환', home: '홈', others: '다른 앱' },
  hi: { label: 'ऐप बदलें', home: 'होम', others: 'अन्य ऐप' },
  ht: { label: 'Chanje aplikasyon', home: 'Akèy', others: 'Lòt aplikasyon yo' },
};

/** An app outside the list: its name and its icon (a 24×24 inline SVG, safe for innerHTML, drawn like the others'). */
export interface OutsideApp {
  name: string;
  icon: string;
}

export interface AppSwitcherOptions {
  /** The page's language: the apps' names, addresses and descriptions, and the switcher's words, follow it. */
  lang: LangChoice;
  /** What the button shows: the app's own logo, as HTML (an image, its name, an SVG). */
  logo: string;
  /** The app's home, for the first entry. Default: "/". */
  home?: string;
  /** Classes for the button (the app's own look). */
  className?: string;
  /** Classes for the menu's box (the app's own look). */
  menuClass?: string;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let count = 0;

/** The switcher's HTML: the logo as a button, the menu hidden until opened. `current` is the app's id, or for an app
 *  outside the list its name and icon. */
export function appSwitcher(
  current: AppId | OutsideApp,
  { lang, logo, home = '/', className = '', menuClass = '' }: AppSwitcherOptions,
): string {
  const id = `as${++count}`;
  const l = langOf(lang);
  const t = APP_SWITCHER_TEXT[l];
  const own = typeof current === 'string' ? current : null;
  const self = own ? descapsApp(own, l) : (current as OutsideApp);
  const entry = (href: string, icon: string, name: string, line: string, extra = ''): string =>
    `<a role="menuitem" tabindex="-1" class="as-item${extra ? ' as-home' : ''}" href="${esc(href)}"${extra}>${icon}<span class="as-text"><b>${esc(name)}</b><small>${esc(line)}</small></span></a>`;
  const others = descapsApps(l, own)
    .map(a => entry(a.url, a.icon, a.name, a.description))
    .join('');
  return (
    `<div class="as" data-app-switcher lang="${locale(lang)}">` +
    `<button type="button" class="as-btn ${esc(className)}" aria-haspopup="menu" aria-expanded="false" aria-controls="${id}" aria-label="${esc(`${self.name} · ${t.label}`)}" title="${esc(t.label)}">${logo}</button>` +
    `<div role="menu" id="${id}" class="as-menu ${esc(menuClass)}" aria-label="${esc(t.label)}" hidden>` +
    entry(home, self.icon, self.name, t.home, ' aria-current="page"') +
    `<div role="presentation" class="as-h">${esc(t.others)}</div>${others}</div></div>`
  );
}

/** The styles of the switcher; bindAppSwitchers() adds them to the document. */
export const APP_SWITCHER_CSS = `
:where(.as){position:relative;display:inline-flex;min-width:0}
:where(.as-btn){display:inline-flex;align-items:center;gap:.35em;min-width:0;margin:0;padding:0;border:0;background:none;cursor:pointer;font:inherit;color:inherit;text-align:start}
:where(.as-btn)::after{content:"";flex:none;width:.34em;height:.34em;border:solid currentColor;border-width:0 .12em .12em 0;transform:translateY(-.15em) rotate(45deg);margin-inline-start:.15em;opacity:.6;transition:transform .15s}
:where(.as-btn[aria-expanded=true])::after{transform:translateY(.1em) rotate(-135deg)}
:where(.as-menu){position:fixed;z-index:1000;box-sizing:border-box;display:flex;flex-direction:column;gap:2px;margin:0;padding:6px;width:max-content;max-width:min(24rem,calc(100vw - 16px));overflow-y:auto;overscroll-behavior:contain;background:var(--as-bg,Canvas);color:var(--as-ink,CanvasText);border:1px solid var(--as-line,color-mix(in srgb,CanvasText 18%,transparent));border-radius:12px;box-shadow:0 12px 32px rgb(0 0 0/.28);font-size:15px;font-weight:400;letter-spacing:normal;line-height:1.3;text-align:start;text-transform:none}
.as-menu[hidden]{display:none!important}
/* An app's own link colour (a{color:…}) would win over :where(): the entries take the menu's ink. */
.as-menu .as-item{color:var(--as-ink,CanvasText)}
:where(.as-item){display:flex;align-items:center;gap:.75em;padding:.55em .75em;border-radius:8px;color:inherit;text-decoration:none;outline:none}
:where(.as-item) svg{flex:none;width:24px;height:24px}
:where(.as-item:hover,.as-item:focus-visible,.as-item:focus){background:var(--as-active,color-mix(in srgb,CanvasText 10%,transparent))}
:where(.as-text){display:flex;flex-direction:column;min-width:0}
:where(.as-text b){font-weight:700}
:where(.as-text small){font-size:.85em;color:var(--as-muted,color-mix(in srgb,currentColor 65%,transparent))}
:where(.as-home){margin-block-end:2px}
:where(.as-h){padding:.6em .75em .25em;border-top:1px solid var(--as-line,color-mix(in srgb,CanvasText 14%,transparent));font-size:.75em;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--as-muted,color-mix(in srgb,currentColor 65%,transparent))}
@media (pointer:coarse){:where(.as-item){padding:.7em .85em}}
@media (forced-colors:active){:where(.as-item:focus){outline:2px solid Highlight}}
@media (prefers-reduced-motion:reduce){:where(.as-btn)::after{transition:none}}
`;

const styledDocs = new WeakSet<Document>();
/** Adds the styles to a document, once (the account menu's box and entries use them too). */
export function addSwitcherStyles(doc: Document): void {
  if (styledDocs.has(doc)) return;
  styledDocs.add(doc);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(APP_SWITCHER_CSS);
  doc.adoptedStyleSheets = [sheet, ...doc.adoptedStyleSheets];
}

/** Makes every switcher of the page work, now and once drawn again. Returns a function that stops listening. */
export function bindAppSwitchers(doc: Document = document): () => void {
  addSwitcherStyles(doc);
  return bindMenus('[data-app-switcher]', doc);
}
