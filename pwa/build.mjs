// What makes a descaps.ca app installable (« Add to Home Screen »), written by the app's build into its dist/:
// one web app manifest per language, the service worker (pwa/sw.js) with the build's version and the app shell, an
// offline page, and their HTTP headers. Plain JavaScript run by Node from the app's node_modules:
//
//   import { buildPwa, textsFromCatalogs } from 'descaps-common/pwa/build';
//   await buildPwa(new URL('../dist/', import.meta.url), {
//     id: 'pigeon', themeColor: '#a3123a', backgroundColor: '#ffffff',
//     texts: textsFromCatalogs(new URL('../locales/ui/', import.meta.url), { name: 'Pigeon', description: 'layout.description' })
//   });
//
// The app's index.html links /manifest.webmanifest (English) and the icons in /icons/ (scripts/pwa-icons.mjs draws
// them from the app's logo); the page switches the manifest to its language (descaps-common/ui/pwa).
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';

/** The languages of the apps (descaps-common/i18n's LANGS), French first, and the default one. */
export const LANGS = ['fr', 'en', 'es', 'pt', 'de', 'it', 'zh', 'ja', 'ru', 'ko', 'hi', 'ht'];
export const DEFAULT_LANG = 'en';

/** The icons every app ships in public/icons/ (scripts/pwa-icons.mjs). */
export const ICONS = [
  { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
];
export const APPLE_TOUCH_ICON = '/icons/apple-touch-icon.png';

/** The offline page's address: offline.html, which Cloudflare Pages serves at /offline (it redirects the .html one). */
export const OFFLINE = '/offline';

/** The hosts of Google Fonts: their files are kept for offline (stale while revalidate). */
export const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

const here = new URL('./', import.meta.url);
const pwaTexts = Object.fromEntries(LANGS.map(l => [l, JSON.parse(readFileSync(new URL(`../ui/pwaLocales/${l}.json`, here), 'utf8'))]));
const path = p => (p instanceof URL ? fileURLToPath(p) : p);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/**
 * An app's name and description in each language, from its UI catalogs (<dir>/<lang>.json): `name` and
 * `description` are catalog keys, or the text itself when the catalog has no such key (a name that never changes).
 * `shortName` (optional, same rule) is what a home screen shows under the icon; the name when absent.
 */
export function textsFromCatalogs(dir, { name, shortName, description }) {
  const texts = {};
  for (const lang of LANGS) {
    const file = join(path(dir), `${lang}.json`);
    const cat = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    const pick = key => (key === undefined ? undefined : (cat[key] ?? key));
    texts[lang] = { name: pick(name), short_name: pick(shortName ?? name), description: pick(description) };
  }
  return texts;
}

/** The web app manifest of an app in a language (an object: JSON.stringify it). */
export function manifest(app, lang = DEFAULT_LANG) {
  const t = app.texts[lang] || app.texts[DEFAULT_LANG];
  return {
    id: '/',
    name: t.name,
    short_name: t.short_name || t.name,
    description: t.description,
    lang,
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    theme_color: app.themeColor,
    background_color: app.backgroundColor,
    icons: ICONS,
  };
}

/**
 * The service worker's source for a version and a shell (the list of same-origin URLs kept for offline). `hashes`: the
 * start (16 hex digits) of the SHA-256 of the scripts and styles among them, which the worker checks before it keeps one.
 */
export function serviceWorker({ app, version, shell, hashes = {}, offline = OFFLINE, fonts = FONT_HOSTS }) {
  const config = { app, version, shell: [...new Set(shell)], hashes, offline, fonts };
  return `const PWA = ${JSON.stringify(config)};\n` + readFileSync(new URL('./sw.js', here), 'utf8');
}

/** The page shown when a navigation fails and no shell is kept yet: self-contained, in the browser's language. */
export function offlinePage(app) {
  const texts = Object.fromEntries(
    LANGS.map(l => {
      const name = (app.texts[l] || app.texts[DEFAULT_LANG]).name;
      const p = pwaTexts[l];
      return [
        l,
        { title: p['offlinePage.title'], text: p['offlinePage.text'].replace('{app}', name), retry: p['offlinePage.retry'], name },
      ];
    }),
  );
  const en = texts[DEFAULT_LANG];
  return `<!DOCTYPE html>
<html lang="${DEFAULT_LANG}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="${esc(app.themeColor)}">
<title>${esc(en.name)}</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.5 system-ui,sans-serif;background:${esc(app.backgroundColor)};color:#222;text-align:center}
@media (prefers-color-scheme:dark){body{background:#151515;color:#eee}}
main{padding:24px;max-width:28em}
img{width:96px;height:96px;border-radius:22px}
h1{font-size:1.5em;margin:.6em 0 .3em}
button{font:inherit;font-weight:700;border:0;border-radius:12px;padding:.7em 1.4em;margin-top:1em;background:${esc(app.themeColor)};color:#fff;cursor:pointer}
</style>
</head>
<body>
<main>
<img src="/icons/icon-192.png" alt="">
<h1 id="t">${esc(en.title)}</h1>
<p id="p">${esc(en.text)}</p>
<button type="button" id="b" onclick="location.reload()">${esc(en.retry)}</button>
</main>
<script>
(function () {
  var T = ${JSON.stringify(texts).replace(/</g, '\\u003c')};
  var m = /(?:^|; )lang=([a-z]{2})/.exec(document.cookie), l = m && T[m[1]] ? m[1] : null;
  (navigator.languages || [navigator.language]).forEach(function (x) { var k = String(x).slice(0, 2).toLowerCase(); if (!l && T[k]) l = k; });
  var t = T[l || '${DEFAULT_LANG}'];
  document.documentElement.lang = l || '${DEFAULT_LANG}';
  document.title = t.name;
  document.getElementById('t').textContent = t.title;
  document.getElementById('p').textContent = t.text;
  document.getElementById('b').textContent = t.retry;
  addEventListener('online', function () { location.reload(); });
})();
</script>
</body>
</html>
`;
}

function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

/** The tags index.html must have for an installable app (the build fails without them). */
export const REQUIRED_TAGS = [
  /<link rel="manifest" href="\/manifest\.webmanifest">/,
  /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png">/,
  /<meta name="apple-mobile-web-app-capable" content="yes">/,
  /<meta name="mobile-web-app-capable" content="yes">/,
  /<meta name="apple-mobile-web-app-title" content="[^"]+">/,
  /<meta name="theme-color" content="[^"]+">/,
];

/**
 * Writes the PWA files into a built dist/ (index.html already pointing to its hashed files): manifest.webmanifest
 * (English) and manifest.<lang>.webmanifest, offline.html, sw.js, and their headers appended to _headers.
 * The shell is /, every same-origin file index.html loads (src/href), the chunks, the icons and the offline page
 * (/offline: Cloudflare Pages serves its .html files without the extension, and a redirect is never kept).
 * index.html gets the version and the day of the build (`app.built`, a Date; now by default), which the page reads
 * (ui/version.ts): the version is the content's, so the day alone is not a new version.
 * Returns { version, shell }.
 */
export function buildPwa(dist, app) {
  const dir = path(dist);
  // Without what an earlier run wrote in it.
  const html = readFileSync(join(dir, 'index.html'), 'utf8').replace(/\n<meta name="pwa-(version|built)"[^>]*>/g, '');
  const missing = REQUIRED_TAGS.filter(re => !re.test(html));
  if (missing.length) throw new Error(`index.html lacks the PWA tags: ${missing.map(String).join(', ')}`);
  for (const icon of [...ICONS.map(i => i.src), APPLE_TOUCH_ICON])
    if (!existsSync(join(dir, icon))) throw new Error(`${icon} is missing (scripts/pwa-icons.mjs)`);

  writeFileSync(join(dir, 'manifest.webmanifest'), JSON.stringify(manifest(app, DEFAULT_LANG), null, 2) + '\n');
  for (const lang of LANGS) writeFileSync(join(dir, `manifest.${lang}.webmanifest`), JSON.stringify(manifest(app, lang), null, 2) + '\n');
  writeFileSync(join(dir, 'offline.html'), offlinePage(app));

  const linked = [...html.matchAll(/\b(?:src|href)="(\/[^"/][^"]*)"/g)]
    .map(m => m[1].replace(/&amp;/g, '&'))
    .filter(u => !u.startsWith('/api') && !/\.webmanifest$/.test(u));
  const asUrl = p => '/' + relative(dir, p).split(sep).join('/');
  const shell = [...new Set(['/', ...linked, ...files(join(dir, 'chunks')).map(asUrl), ...files(join(dir, 'icons')).map(asUrl), OFFLINE])];

  // The version: everything the shell holds, so any change in it is a new worker.
  const h = createHash('sha256');
  // The scripts and styles, which must all come from this build (images may be recompressed on their way).
  const hashes = {};
  for (const url of shell) {
    const file = url === '/' ? 'index.html' : url === OFFLINE ? 'offline.html' : url.split('?')[0].slice(1);
    const content = url === '/' ? html : readFileSync(join(dir, file));
    h.update(url).update('\0').update(content).update('\0');
    if (/\.(js|css)$/.test(file)) hashes[url] = createHash('sha256').update(content).digest('hex').slice(0, 16);
  }
  const version = h.digest('hex').slice(0, 12);
  const marks = `\n<meta name="pwa-version" content="${version}">\n<meta name="pwa-built" content="${(app.built ?? new Date()).toISOString()}">`;
  writeFileSync(
    join(dir, 'index.html'),
    html.replace(REQUIRED_TAGS[0], tag => tag + marks),
  );
  writeFileSync(join(dir, 'sw.js'), serviceWorker({ app: app.id, version, shell, hashes }));

  const manifests = ['/manifest.webmanifest', ...LANGS.map(l => `/manifest.${l}.webmanifest`)];
  appendFileSync(
    join(dir, '_headers'),
    [
      '',
      "# Written by descaps-common's buildPwa: the service worker and the manifests are always revalidated.",
      '/sw.js',
      '  Cache-Control: no-cache',
      OFFLINE,
      '  Cache-Control: no-cache',
      ...manifests.flatMap(m => [m, '  Cache-Control: no-cache', '  Content-Type: application/manifest+json']),
      '/icons/*',
      '  Cache-Control: public, max-age=86400',
      '',
    ].join('\n'),
  );
  return { version, shell };
}
