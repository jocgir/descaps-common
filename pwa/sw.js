// The service worker of a descaps.ca app (Potluck, Pigeon, Popote): the app shell for an instant start and offline.
// buildPwa (pwa/build.mjs) writes it to the app's dist/sw.js, after one line that sets PWA:
//   { app, version, shell: ['/', '/app.js?v=…', …], hashes: { '/app.js?v=…': '…', … }, offline: '/offline', fonts: ['fonts.googleapis.com', …] }
// The version comes from the build's content: a deploy that changes any shell file changes this file, so the browser
// installs the new worker in the background; it waits until the page asks it to take over (the « new version » prompt).
//
// What it never does: cache or answer anything under /api, a request other than GET, or a response that could carry
// the session (private, no-store, Vary: Cookie, a redirect). Those go to the network, untouched.
/* global PWA */
const SHELL_CACHE = `${PWA.app}-shell-${PWA.version}`;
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

/** Another version's file: Cloudflare Pages ignores « ?v=… », so while a deploy spreads an address can answer with the
 *  previous version's content. Scripts and styles are compared with the build's. The page cannot be (an app's server may
 *  write its language in it): it must load this version's files. */
async function isOtherVersion(res, url) {
  if (url === '/') {
    const html = (await res.clone().text()).replace(/&amp;/g, '&');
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
    })(),
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith(`${PWA.app}-shell-`) && key !== SHELL_CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// The page's « Reload » button: the waiting worker takes over, the page reloads on controllerchange.
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function page(req) {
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

async function shellFile(req, key) {
  const cache = await caches.open(SHELL_CACHE);
  const path = new URL(req.url).pathname;
  const hit = await cache.match(key);
  if (hit && !isWrongFile(hit, path)) return hit;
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
    return;
  }
  if (FONT_HOSTS.has(url.host)) e.respondWith(font(e));
});
