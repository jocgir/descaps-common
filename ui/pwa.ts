// The page's side of an installable app (descaps-common/ui/pwa): registers the service worker that buildPwa
// (pwa/build.mjs) wrote, shows a discreet « A new version is ready · Reload » bar when a deploy arrives while the page is
// open (never a silent swap: opening or reloading the app gives the new version by itself, pwa/sw.js), a quiet notice while offline, and keeps the manifest and the iOS home-screen title in the page's
// language. Its texts are ui/pwaLocales/<lang>.json, all bundled (a few words each): they must show offline.
import { createI18n, langOf, type Catalogs, type LangChoice } from '../i18n/index.ts';
import { appVersion } from './version.ts';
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

export { appVersion, type AppVersion } from './version.ts';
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

/** Which version a worker is; undefined when it does not say (one from before 2.17.0, or none any more). */
function versionOf(worker: ServiceWorker): Promise<string | undefined> {
  return new Promise(done => {
    const { port1, port2 } = new MessageChannel();
    const end = (version?: string): void => {
      clearTimeout(timer);
      port1.close();
      done(version);
    };
    const timer = setTimeout(end, 3000);
    port1.onmessage = (m: MessageEvent<{ version?: string } | null>) => end(m.data?.version);
    try {
      worker.postMessage({ type: 'PWA_VERSION' }, [port2]);
    } catch {
      end();
    }
  });
}

/** The version that « Reload » last asked for in this tab, by a mere reload. */
function tried(version?: string): string | null {
  try {
    if (version !== undefined) sessionStorage.setItem('pwa-tried', version);
    return sessionStorage.getItem('pwa-tried');
  } catch {
    return null;
  }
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
  // The versions the workers said: a worker's never changes.
  const said = new Map<ServiceWorker, Promise<string | undefined>>();
  const ask = (w: ServiceWorker | null | undefined): Promise<string | undefined> => {
    if (!w) return Promise.resolve(undefined);
    if (!said.has(w)) said.set(w, versionOf(w));
    return said.get(w)!;
  };
  // « Reload »: the worker in charge gives the version that waits (pwa/sw.js), and the other tabs notice nothing. When it
  // cannot (it is from before 2.17.0, or a first reload did not give that version), the new one must take over.
  const reload = async (): Promise<void> => {
    const waiting = reg?.waiting;
    if (!waiting) return location.reload();
    const [next, inCharge] = await Promise.all([ask(waiting), ask(reg?.active)]);
    if (next && inCharge && tried() !== next) {
      tried(next);
      return location.reload();
    }
    applying = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
  };
  bar.querySelector('.pwa-reload')!.addEventListener('click', () => void reload());
  bar.querySelector('.pwa-later')!.addEventListener('click', () => {
    bar.hidden = true;
  });

  const version = appVersion(doc)?.version;
  if (version && tried() === version) tried('');
  // A worker waits. This page may already be its version (the worker in charge gives the newest page): nothing to say then.
  // Otherwise the page is in use: ask.
  const offer = async (w: ServiceWorker): Promise<void> => {
    void ask(reg?.active); // for the button
    const next = await ask(w);
    if (reg?.waiting !== w) return; // another one came, or it took over: their events say what to do
    bar.hidden = !!version && next === version;
  };
  const watch = (w: ServiceWorker | null): void => {
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && sw?.controller) void offer(w);
    });
  };
  // The worker removes the files of the versions that no tab runs any more.
  const tidy = (): void => sw?.controller?.postMessage({ type: 'PWA_TIDY' });
  // A new worker took over: this page asked (reload now); or a tab did, and this page is its version (nothing to do) or
  // an older one (offer to reload).
  const changed = async (): Promise<void> => {
    if (applying) return location.reload();
    const now = sw?.controller;
    bar.hidden = !!now && !!version && (await ask(now)) === version;
    tidy();
  };
  // The worker asks which version each tab runs.
  const asked = (e: MessageEvent<{ type?: string } | null>): void => {
    if (e.data?.type === 'PWA_VERSION') e.ports[0]?.postMessage({ version });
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
      if (hadController || applying) void changed();
    });
    sw.addEventListener('message', asked);
    sw.startMessages();
    sw.register(typeof options.worker === 'string' ? options.worker : '/sw.js').then(
      r => {
        reg = r;
        if (r.waiting && sw.controller) void offer(r.waiting);
        tidy();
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
      sw?.removeEventListener('message', asked);
    },
  };
}
