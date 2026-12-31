// The service worker of a descaps.ca app (Potluck, Pigeon, Popote): the app shell for an instant start and offline.
// buildPwa (pwa/build.mjs) writes it to the app's dist/sw.js, after one line that sets PWA:
//   { app, version, shell: ['/', '/app.js?v=…', …], hashes: { '/app.js?v=…': '…', … }, offline: '/offline', fonts: ['fonts.googleapis.com', …] }
// The version comes from the build's content: a deploy that changes any shell file changes this file, so the browser
// installs the new worker in the background, where it waits until every tab is closed, as browsers do. The worker in charge
// already gives the new version to a page opened or reloaded meanwhile (page() below); a page already open asks first
// (the « new version » bar, ui/pwa.ts). So several versions can be open at once, in different tabs: whichever worker is in
// charge answers each page with its own version's files, and a version's files stay until no page of it is open.
// The new worker is not made to take over sooner: with tabs open, Chrome may wait 30 seconds, and then no longer send it
// the requests of the pages it claims (seen in Chrome in December 2026), which breaks them offline.
//
// What it never does: cache or answer anything under /api, a request other than GET, or a response that could carry
// the session (private, no-store, Vary: Cookie, a redirect). Those go to the network, untouched.
/* global PWA */
const SHELLS = `${PWA.app}-shell-`;
const SHELL_CACHE = SHELLS + PWA.version;
const FONTS_CACHE = `${PWA.app}-fonts`;
const SHELL = new Set(PWA.shell);
const HASHES = PWA.hashes || {};
const FONT_HOSTS = new Set(PWA.fonts || []);

/** /api and everything under it: the app's data and the session. The worker leaves them alone. */
const isApi = path => path === '/api' || path.startsWith('/api/');
/** A navigation that the app's page answers (no file extension, or .html): the shell's index. */
const isPage = path => !/\.[a-z0-9]+$/i.test(path) || /\.html?$/i.test(path);

/** A response the worker may keep: a complete answer, not personal, not a redirect. */
function cacheable(res) {
  if (!res || res.redirected) return false;
  if (res.type === 'opaque') return true; // cross-origin fonts without CORS: no headers to read, never personal
  if (!res.ok || res.status !== 200) return false;
  const cc = (res.headers.get('Cache-Control') || '').toLowerCase();
  if (/\b(no-store|private)\b/.test(cc)) return false;
  if (/\bcookie\b/i.test(res.headers.get('Vary') || '')) return false;
  if (res.headers.has('Set-Cookie')) return false;
  return true;
}

/** A page in place of a file: Cloudflare Pages answers a path it does not know with index.html and a 200, so a script
 *  asked for while a deploy spreads can come back as HTML. Kept, it would break the app for good. */
const isWrongFile = (res, path) => !isPage(path) && /\btext\/html\b/i.test(res.headers.get('Content-Type') || '');

/** The start of a content's SHA-256, as pwa/build.mjs writes it in PWA.hashes. */
async function hashOf(res) {
  const sum = await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer());
  return [...new Uint8Array(sum, 0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** The version a page says it is (pwa/build.mjs writes it in index.html), if any. */
const versionIn = html => /<meta name="pwa-version" content="([^"]+)"/.exec(html)?.[1];

/** Another version's file: Cloudflare Pages ignores « ?v=… », so while a deploy spreads an address can answer with the
 *  previous version's content. Scripts and styles are compared with the build's. The page cannot be (an app's server may
 *  write its language in it): it must load this version's files. */
async function isOtherVersion(res, url) {
  if (url === '/') {
    const html = (await res.clone().text()).replace(/&amp;/g, '&');
    if ((versionIn(html) ?? PWA.version) !== PWA.version) return true;
    return Object.keys(HASHES).some(u => !u.startsWith('/chunks/') && !html.includes(`"${u}"`));
  }
  return Object.hasOwn(HASHES, url) && (await hashOf(res)) !== HASHES[url];
}

/** The shell is fetched without cookies and around the HTTP cache: what is kept is never someone's. */
const fresh = url => new Request(new URL(url, self.location.origin), { credentials: 'omit', cache: 'reload' });

self.addEventListener('install', e => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        [...SHELL].map(async url => {
          // A file named by its content (a chunk, /app.js?v=…) that the previous version kept is the same file: no download.
          const kept = (url.startsWith('/chunks/') || /[?&]v=/.test(url)) && (await caches.match(url));
          if (kept && !isWrongFile(kept, new URL(url, self.location.origin).pathname) && !(await isOtherVersion(kept, url))) {
            await cache.put(url, kept);
            return;
          }
          const res = await fetch(fresh(url));
          if (!cacheable(res)) throw new Error(`${url}: ${res.status}`);
          // The install fails, the current version stays, and the browser tries again at a next visit.
          if (isWrongFile(res, new URL(url, self.location.origin).pathname)) throw new Error(`${url}: a page instead of the file`);
          if (await isOtherVersion(res, url)) throw new Error(`${url}: another version's file`);
          await cache.put(url, res);
        }),
      );
      // The worker in charge may have been tidying up a shell of the same version (tidy below): try again at a next visit.
      if (!(await caches.has(SHELL_CACHE)) || !(await (await caches.open(SHELL_CACHE)).match('/'))) throw new Error('the shell is gone');
    })(),
  );
});

/** Which version a worker or a page is; undefined when it does not say in time (one from before 2.17.0, a tab asleep). */
function versionOf(target, ms) {
  return new Promise(done => {
    const { port1, port2 } = new MessageChannel();
    const end = version => {
      clearTimeout(timer);
      port1.close();
      done(version);
    };
    const timer = setTimeout(end, ms);
    port1.onmessage = m => end(m.data?.version);
    try {
      target.postMessage({ type: 'PWA_VERSION' }, [port2]);
    } catch {
      end();
    }
  });
}

/** Removes the shells of the versions that no open page runs, but for the one that waits. When one of them does not say its
 *  version, they all stay: a page may still ask for a language or a part of the app that it has not loaded. */
async function tidy() {
  const old = (await caches.keys()).filter(key => key.startsWith(SHELLS) && key !== SHELL_CACHE);
  if (!old.length) return;
  const { waiting } = self.registration;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const used = await Promise.all([...windows, ...(waiting ? [waiting] : [])].map(w => versionOf(w, 3000)));
  if (used.includes(undefined)) return;
  for (const key of old) {
    // Another version is on its way: one of these may be its own.
    if (self.registration.installing || self.registration.waiting !== waiting) return;
    if (!used.includes(key.slice(SHELLS.length))) await caches.delete(key);
  }
}

self.addEventListener('activate', e => {
  e.waitUntil(
    (async () => {
      // With pages open, the tidying waits for one of them to ask: until this ends, their requests wait.
      if (!(await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).length) await tidy();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', e => {
  const type = e.data?.type;
  // The « Reload » button of a page whose worker in charge is from before 2.17.0 (it then reloads on controllerchange).
  if (type === 'SKIP_WAITING') self.skipWaiting();
  // From a page, or from the worker in charge (page() below).
  else if (type === 'PWA_VERSION') e.ports[0]?.postMessage({ version: PWA.version });
  // From a page, once it is open.
  else if (type === 'PWA_TIDY') e.waitUntil(tidy());
});

/** A waiting worker that did not say its version (one from before 2.17.0): not asked, nor waited for, at every page. */
let silent;

/** The page of the version that waits to take over, if there is one: opening or reloading the app gives the newest one. */
async function newerPage() {
  const waiting = self.registration.waiting;
  if (!waiting || waiting === silent) return undefined;
  const version = await versionOf(waiting, 1000);
  if (!version) silent = waiting;
  if (!version || version === PWA.version || !(await caches.has(SHELLS + version))) return undefined;
  return (await caches.open(SHELLS + version)).match('/');
}

async function page(req) {
  const newer = await newerPage().catch(() => undefined);
  if (newer) return newer;
  const cache = await caches.open(SHELL_CACHE);
  const index = await cache.match('/');
  if (index) return index;
  try {
    return await fetch(req);
  } catch (err) {
    const offline = await cache.match(PWA.offline);
    if (offline) return offline;
    throw err;
  }
}

/** A file as another version kept it, for a page of that version. The address names the content: it is the right one. */
async function otherShells(key) {
  const path = new URL(key, self.location.origin).pathname;
  for (const name of await caches.keys()) {
    if (!name.startsWith(SHELLS) || name === SHELL_CACHE) continue;
    const hit = await (await caches.open(name)).match(key);
    if (hit && !isWrongFile(hit, path)) return hit;
  }
  return undefined;
}

async function shellFile(req, key) {
  const cache = await caches.open(SHELL_CACHE);
  const path = new URL(req.url).pathname;
  const hit = await cache.match(key);
  if (hit && !isWrongFile(hit, path)) return hit;
  if (!SHELL.has(key)) {
    const other = await otherShells(key);
    if (other) return other;
  }
  let res = await fetch(req);
  const wrong = async () => isWrongFile(res, path) || (await isOtherVersion(res, key));
  // The browser's own cache may hold the wrong answer too: ask again around it.
  if (await wrong()) res = await fetch(fresh(key));
  if (cacheable(res) && !(await wrong())) await cache.put(key, res.clone());
  return res;
}

async function font(e) {
  const cache = await caches.open(FONTS_CACHE);
  const hit = await cache.match(e.request);
  const update = fetch(e.request).then(async res => {
    if (cacheable(res)) await cache.put(e.request, res.clone());
    return res;
  });
  if (hit) {
    e.waitUntil(update.catch(() => {}));
    return hit;
  }
  return update;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (isApi(url.pathname)) return;
    if (req.mode === 'navigate') {
      if (isPage(url.pathname)) e.respondWith(page(req));
      return;
    }
    const key = url.pathname + url.search;
    // The shell's own files, and the content-named chunks (a language loaded later): kept by this version.
    if (SHELL.has(key) || url.pathname.startsWith('/chunks/')) e.respondWith(shellFile(req, key));
    // The script or the styles of a page of another version.
    else if (/\.(js|css)$/.test(url.pathname) && url.searchParams.has('v')) e.respondWith(otherShells(key).then(hit => hit || fetch(req)));
    return;
  }
  if (FONT_HOSTS.has(url.host)) e.respondWith(font(e));
});
