// The page's side of an installable app (descaps-common/ui/pwa): registers the service worker that buildPwa
// (pwa/build.mjs) wrote, shows a discreet « A new version is ready · Reload » bar when a deploy is waiting (never a
// silent swap), a quiet notice while offline, and keeps the manifest and the iOS home-screen title in the page's
// language. Its texts are ui/pwaLocales/<lang>.json, all bundled (a few words each): they must show offline.
import { createI18n, langOf, type Catalogs, type LangChoice } from '../i18n/index.ts';
import fr from './pwaLocales/fr.json' with { type: 'json' };
import en from './pwaLocales/en.json' with { type: 'json' };
import es from './pwaLocales/es.json' with { type: 'json' };
import pt from './pwaLocales/pt.json' with { type: 'json' };
import de from './pwaLocales/de.json' with { type: 'json' };
import it from './pwaLocales/it.json' with { type: 'json' };
import zh from './pwaLocales/zh.json' with { type: 'json' };
import ja from './pwaLocales/ja.json' with { type: 'json' };
import ru from './pwaLocales/ru.json' with { type: 'json' };
import ko from './pwaLocales/ko.json' with { type: 'json' };
import hi from './pwaLocales/hi.json' with { type: 'json' };
import ht from './pwaLocales/ht.json' with { type: 'json' };

export type PwaTextKey = keyof typeof fr;
export const PWA_CATALOGS: Catalogs<PwaTextKey> = { fr, en, es, pt, de, it, zh, ja, ru, ko, hi, ht };
const { t } = createI18n<PwaTextKey>(PWA_CATALOGS);

export interface PwaOptions {
  /** The page's language: the bar's texts and the manifest (manifest.<lang>.webmanifest). */
  lang: LangChoice;
  /** The app's name in that language: the title under the icon on an iPhone's home screen. */
  name?: string;
  /** The service worker's address; false to register none (the page still follows the language). Default /sw.js. */
  worker?: string | false;
  /** The app's own classes for the bar's buttons (its look). */
  classes?: { button?: string; secondary?: string };
  /** Where the bar goes. Default document.body. */
  container?: HTMLElement;
}

export interface PwaHandle {
  /** After a language change: the bar's texts, the manifest and the home-screen title follow. */
  setLang(lang: LangChoice, name?: string): void;
  /** Asks the server whether a new version is out (the browser also does on each visit). */
  check(): Promise<void>;
  /** Removes the bar and the listeners (the worker stays registered). */
  destroy(): void;
}

/** The manifest of a language, as buildPwa writes it. */
export const manifestUrl = (lang: LangChoice): string => `/manifest.${langOf(lang)}.webmanifest`;

/** Whether the page runs as an installed app (from the home screen), not in a browser tab. */
export function isStandalone(win: Window = window): boolean {
  return (
    win.matchMedia?.('(display-mode: standalone)').matches || (win.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** The bar's styles: every rule is :where(), so the app's CSS wins. --pwa-bg and --pwa-fg colour it. */
export const PWA_CSS = `
:where(.pwa-bar) {position:fixed;z-index:2147483000;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));
  display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.5rem .75rem;max-width:calc(100vw - 24px);box-sizing:border-box;
  padding:.6rem .8rem .6rem 1rem;border-radius:14px;background:var(--pwa-bg,#222);color:var(--pwa-fg,#fff);
  box-shadow:0 6px 24px rgba(0,0,0,.25);font-size:15px;line-height:1.35}
:where(.pwa-bar[hidden]) {display:none}
:where(.pwa-bar button) {font:inherit;font-weight:700;cursor:pointer;border-radius:10px;padding:.35rem .8rem;border:1px solid currentColor;background:transparent;color:inherit}
:where(.pwa-bar .pwa-reload) {background:var(--pwa-fg,#fff);color:var(--pwa-bg,#222);border-color:transparent}
:where(.pwa-offline) {top:calc(10px + env(safe-area-inset-top,0px));bottom:auto;padding:.4rem .9rem;font-size:14px;opacity:.95}
`;

const styled = new WeakSet<Document>();
function addStyles(doc: Document): void {
  if (styled.has(doc)) return;
  styled.add(doc);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(PWA_CSS);
  doc.adoptedStyleSheets = [sheet, ...doc.adoptedStyleSheets];
}

const CHECK_EVERY = 30 * 60 * 1000;

/** Starts the installable app's page side: call once, when the page knows its language. */
export function startPwa(options: PwaOptions): PwaHandle {
  const doc = document;
  let lang = options.lang;
  const container = options.container || doc.body;
  const cls = (base: string, extra?: string): string => (extra ? `${base} ${extra}` : base);
  addStyles(doc);

  const bar = doc.createElement('div');
  bar.className = 'pwa-bar pwa-update';
  bar.setAttribute('role', 'status');
  bar.hidden = true;
  bar.innerHTML = `<span class="pwa-text"></span><button type="button" class="${cls('pwa-reload', options.classes?.button)}"></button><button type="button" class="${cls('pwa-later', options.classes?.secondary)}"></button>`;
  const offline = doc.createElement('div');
  offline.className = 'pwa-bar pwa-offline';
  offline.setAttribute('role', 'status');
  offline.hidden = true;
  container.append(bar, offline);

  const texts = (): void => {
    bar.querySelector('.pwa-text')!.textContent = t(lang, 'update');
    bar.querySelector('.pwa-reload')!.textContent = t(lang, 'reload');
    bar.querySelector('.pwa-later')!.textContent = t(lang, 'later');
    offline.textContent = t(lang, 'offline');
  };
  const head = (name?: string): void => {
    doc.querySelector('link[rel="manifest"]')?.setAttribute('href', manifestUrl(lang));
    if (name) doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', name);
  };
  texts();
  head(options.name);

  const online = (): void => {
    offline.hidden = navigator.onLine !== false;
  };
  addEventListener('online', online);
  addEventListener('offline', online);
  online();

  let reg: ServiceWorkerRegistration | null = null;
  let applying = false,
    lastCheck = Date.now();
  const sw = 'serviceWorker' in navigator && isSecureContext && options.worker !== false ? navigator.serviceWorker : null;
  const show = (): void => {
    bar.hidden = false;
  };
  const reload = (): void => {
    applying = true;
    const waiting = reg?.waiting;
    if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
    else location.reload();
  };
  bar.querySelector('.pwa-reload')!.addEventListener('click', reload);
  bar.querySelector('.pwa-later')!.addEventListener('click', () => {
    bar.hidden = true;
  });

  const watch = (w: ServiceWorker | null): void => {
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && sw?.controller) show();
    });
  };
  // A new worker took over: this page asked (reload now), or another tab did (this page runs the old version: offer it).
  const changed = (): void => {
    if (applying) location.reload();
    else show();
  };
  const check = async (): Promise<void> => {
    lastCheck = Date.now();
    await reg?.update().catch(() => {});
  };
  const visible = (): void => {
    if (doc.visibilityState === 'visible' && Date.now() - lastCheck > CHECK_EVERY) void check();
  };

  if (sw) {
    const hadController = !!sw.controller;
    sw.addEventListener('controllerchange', () => {
      if (hadController || applying) changed();
    });
    sw.register(typeof options.worker === 'string' ? options.worker : '/sw.js').then(
      r => {
        reg = r;
        if (r.waiting && sw.controller) show();
        watch(r.installing);
        r.addEventListener('updatefound', () => watch(r.installing));
      },
      () => {
        /* no worker here (npm run dev serves none): the page works as a plain site */
      },
    );
    doc.addEventListener('visibilitychange', visible);
  }

  return {
    setLang(next, name) {
      lang = next;
      texts();
      head(name);
    },
    check,
    destroy() {
      bar.remove();
      offline.remove();
      removeEventListener('online', online);
      removeEventListener('offline', online);
      doc.removeEventListener('visibilitychange', visible);
    },
  };
}
