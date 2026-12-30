// The installable app: manifests, the build into dist/, and the service worker run against a fake network.
// The rule that matters most: nothing under /api, and nothing that could carry the session, is ever cached or answered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPwa, manifest, textsFromCatalogs, serviceWorker, offlinePage, LANGS, ICONS } from '../pwa/build.mjs';
import { distFetch, fakePeer, loadServiceWorker } from '../pwa/testing.mjs';
import { iconSvgs } from '../scripts/pwa-icons.mjs';

const ORIGIN = 'https://pigeon.descaps.test';
const texts = Object.fromEntries(
  LANGS.map(l => [l, { name: l === 'fr' ? 'Popote' : 'Pie', short_name: l === 'fr' ? 'Popote' : 'Pie', description: `recipes (${l})` }]),
);
const APP = { id: 'test', themeColor: '#b8461f', backgroundColor: '#fffaf3', texts };

const HEAD = `<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Pie">
<meta name="theme-color" content="#b8461f">`;

function dist(head = HEAD) {
  const dir = mkdtempSync(join(tmpdir(), 'pwa-dist-'));
  mkdirSync(join(dir, 'chunks'));
  mkdirSync(join(dir, 'icons'));
  writeFileSync(
    join(dir, 'index.html'),
    `<!DOCTYPE html><html><head>${head}<link rel="icon" href="data:image/svg+xml,x"><link href="https://fonts.googleapis.com/css2?family=X" rel="stylesheet"><link rel="stylesheet" href="/style.css?v=abc"></head><body><a href="#/new">new</a><script type="module" src="/app.js?v=def"></script></body></html>`,
  );
  writeFileSync(join(dir, 'app.js'), 'console.log(1)');
  writeFileSync(join(dir, 'style.css'), 'body{}');
  writeFileSync(join(dir, 'chunks', 'de-XYZ.js'), 'export default {}');
  for (const i of [...ICONS.map(i => i.src), '/icons/apple-touch-icon.png']) writeFileSync(join(dir, i), 'png');
  writeFileSync(join(dir, '_headers'), '/app.js\n  Cache-Control: no-cache\n');
  return dir;
}

test('manifest: installable fields, one per language, the name following it', () => {
  const m = manifest(APP, 'en');
  assert.equal(m.name, 'Pie');
  assert.equal(manifest(APP, 'fr').name, 'Popote');
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/');
  assert.equal(m.scope, '/');
  assert.equal(m.id, '/', 'every language is the same app');
  assert.equal(m.theme_color, '#b8461f');
  assert.equal(m.background_color, '#fffaf3');
  const sizes = m.icons.map(i => `${i.sizes} ${i.purpose}`);
  for (const s of ['192x192 any', '512x512 any', '512x512 maskable']) assert.ok(sizes.includes(s), s);
});

test('textsFromCatalogs: a key from each catalog, or the text itself', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pwa-cat-'));
  for (const l of LANGS)
    writeFileSync(join(dir, `${l}.json`), JSON.stringify({ 'app.name': l === 'fr' ? 'Popote' : 'Pie', 'app.description': `d-${l}` }));
  const t = textsFromCatalogs(dir, { name: 'app.name', description: 'app.description' });
  assert.deepEqual(t.fr, { name: 'Popote', short_name: 'Popote', description: 'd-fr' });
  assert.equal(t.ja.name, 'Pie');
  assert.equal(textsFromCatalogs(dir, { name: 'Pigeon', description: 'app.description' }).de.name, 'Pigeon');
  rmSync(dir, { recursive: true });
});

test('buildPwa: manifests, offline page, worker and headers, the shell taken from index.html', () => {
  const dir = dist();
  const { version, shell } = buildPwa(dir, APP);
  assert.match(version, /^[0-9a-f]{12}$/);
  assert.equal(shell[0], '/');
  for (const u of [
    '/style.css?v=abc',
    '/app.js?v=def',
    '/chunks/de-XYZ.js',
    '/icons/icon-192.png',
    '/icons/apple-touch-icon.png',
    '/offline',
  ])
    assert.ok(shell.includes(u), u);
  assert.ok(!shell.some(u => u.startsWith('/api') || u.includes('webmanifest') || u.startsWith('/#')), shell.join(' '));
  assert.equal(JSON.parse(readFileSync(join(dir, 'manifest.webmanifest'), 'utf8')).lang, 'en');
  for (const l of LANGS) assert.equal(JSON.parse(readFileSync(join(dir, `manifest.${l}.webmanifest`), 'utf8')).lang, l);
  assert.ok(existsSync(join(dir, 'offline.html')));
  const sw = readFileSync(join(dir, 'sw.js'), 'utf8');
  assert.ok(sw.startsWith(`const PWA = {"app":"test","version":"${version}"`));
  const headers = readFileSync(join(dir, '_headers'), 'utf8');
  assert.match(headers, /^\/app\.js\n/, "the app's own headers stay");
  assert.match(headers, /\/sw\.js\n {2}Cache-Control: no-cache/);
  assert.match(headers, /\n\/offline\n {2}Cache-Control: no-cache/);
  assert.match(headers, /\/manifest\.fr\.webmanifest\n {2}Cache-Control: no-cache\n {2}Content-Type: application\/manifest\+json/);
  // Same content, same version; a changed file, a new version.
  writeFileSync(join(dir, '_headers'), '');
  assert.equal(buildPwa(dir, APP).version, version);
  writeFileSync(join(dir, 'chunks', 'de-XYZ.js'), 'export default {a:1}');
  assert.notEqual(buildPwa(dir, APP).version, version);
  rmSync(dir, { recursive: true });
});

test('buildPwa: refuses an index.html without the PWA tags, or a missing icon', () => {
  const dir = dist('<meta name="theme-color" content="#000">');
  assert.throws(() => buildPwa(dir, APP), /index\.html lacks the PWA tags/);
  rmSync(dir, { recursive: true });
  const dir2 = dist();
  rmSync(join(dir2, 'icons', 'maskable-512.png'));
  assert.throws(() => buildPwa(dir2, APP), /maskable-512\.png is missing/);
  rmSync(dir2, { recursive: true });
});

test("offlinePage: self-contained, every language, the app's name", () => {
  const html = offlinePage(APP);
  assert.match(html, /<title>Pie<\/title>/);
  assert.match(html, /Popote a besoin d'Internet/);
  assert.doesNotMatch(html, /<script src=|<link rel="stylesheet"/);
});

const SHELL = ['/', '/app.js?v=1', '/style.css?v=1', '/chunks/fr-A.js', '/icons/icon-192.png', '/offline'];
const worker = (net, version = 'v1') =>
  loadServiceWorker(serviceWorker({ app: 'test', version, shell: SHELL }), { origin: ORIGIN, fetch: net });

test('the worker keeps the shell at install, fetched without cookies', async () => {
  const sw = worker();
  await sw.install();
  assert.deepEqual(sw.puts.sort(), SHELL.map(u => ORIGIN + u).sort());
  assert.ok(
    sw.requests.every(r => r.credentials === 'omit'),
    'no cookie, so nothing personal is kept',
  );
  assert.deepEqual(await sw.caches.keys(), ['test-shell-v1']);
  await sw.activate();
  assert.ok(sw.claimed);
  assert.equal(sw.skipped, false, 'a new worker waits for the page');
  await sw.message({ type: 'SKIP_WAITING' });
  assert.ok(sw.skipped);
});

test('no /api response is ever cached or answered by the worker', async () => {
  const sw = worker(
    () =>
      new Response(JSON.stringify({ email: 'x@descaps.test' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'pl_session=abc' },
      }),
  );
  // The shell's install would refuse a Set-Cookie answer: install with a clean network first, then the API's.
  const clean = worker();
  await clean.install();
  await clean.activate();
  for (const s of [sw, clean]) {
    for (const [url, init] of [
      ['/api/session'],
      ['/api/account'],
      ['/api'],
      ['/api/account/images/12'],
      ['/api/x?y=1'],
      ['/api/session', { mode: 'navigate' }],
      ['/api/join/abc', { mode: 'navigate' }],
      ['/api/session', { method: 'POST', body: '{}' }],
      ['/api/lang', { method: 'PUT', body: '{}' }],
      ['/api/session', { method: 'DELETE' }],
      ['/', { method: 'POST', body: 'x' }],
    ]) {
      const before = s.puts.length;
      const { handled } = await s.fetch(url, init);
      assert.equal(handled, false, `${init?.method || 'GET'} ${url} ${init?.mode || ''} goes to the network untouched`);
      assert.equal(s.puts.length, before, `${url} is not cached`);
    }
  }
  assert.ok(![...sw.puts, ...clean.puts].some(u => new URL(u).pathname.startsWith('/api')));
});

test('a response that could carry the session is never kept, even for a shell path', async () => {
  for (const headers of [{ 'Cache-Control': 'private, max-age=60' }, { 'Cache-Control': 'no-store' }, { Vary: 'Cookie' }]) {
    const sw = worker(() => new Response('x', { status: 200, headers }));
    await assert.rejects(sw.install(), 'the install fails rather than keep it');
    const { handled } = await sw.fetch('/chunks/ja-B.js');
    assert.ok(handled);
    assert.deepEqual(sw.puts, [], JSON.stringify(headers));
  }
  const sw = worker(() => new Response('x', { status: 404 }));
  await sw.fetch('/chunks/ja-B.js');
  assert.deepEqual(sw.puts, [], 'an error is not kept');
});

// Cloudflare Pages answers an unknown path with index.html and a 200: while a deploy spreads, a chunk can be a page.
const html = () => new Response('<!DOCTYPE html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const js = () => new Response('export {}', { status: 200, headers: { 'Content-Type': 'application/javascript' } });
const isScript = req => new URL(req.url).pathname.endsWith('.js');
const file = req =>
  isScript(req)
    ? js()
    : /\.[a-z0-9]+$/.test(new URL(req.url).pathname)
      ? new Response('x', { status: 200, headers: { 'Content-Type': 'image/png' } })
      : html();

test('a page in place of a script: the install fails and keeps nothing of it, a later one succeeds', async () => {
  let spreading = true;
  const sw = worker(req => (isScript(req) && spreading ? html() : file(req)));
  await assert.rejects(sw.install(), /a page instead of the file/);
  assert.ok(!sw.puts.some(u => new URL(u).pathname.endsWith('.js')));
  spreading = false;
  await sw.install();
  assert.ok(sw.puts.some(u => new URL(u).pathname.startsWith('/chunks/')));
});

test('a page already kept in place of a script is replaced, at install and when asked for', async () => {
  const sw = worker(file);
  await sw.install();
  const [chunk] = sw.puts.filter(u => new URL(u).pathname.startsWith('/chunks/'));
  const [name] = (await sw.caches.keys()).filter(k => k.includes('-shell-'));
  // As an older version left it: its own cache, asked for first, holds the page.
  const old = await sw.caches.open('an-older-shell');
  await old.put(chunk, html());
  sw.caches.map = new Map([
    ['an-older-shell', old],
    [name, await sw.caches.open(name)],
  ]);
  await sw.install();
  const kept = async () => (await (await sw.caches.open(name)).match(chunk)).headers.get('Content-Type');
  assert.equal(await kept(), 'application/javascript');
  await (await sw.caches.open(name)).put(chunk, html());
  const { response } = await sw.fetch(chunk);
  assert.equal(response.headers.get('Content-Type'), 'application/javascript');
  assert.equal(await kept(), 'application/javascript');
});

test("the browser's cache holds the page: the script is asked for again around it", async () => {
  const sw = worker(req => (isScript(req) && req.cache === 'reload' ? js() : html()));
  const { response } = await sw.fetch('/chunks/late-ABC.js');
  assert.equal(response.headers.get('Content-Type'), 'application/javascript');
  // Still a page around the cache: answered, never kept.
  const down = worker(() => html());
  await down.fetch('/chunks/late-ABC.js');
  assert.deepEqual(down.puts, []);
});

test('pages: the kept shell at once, the offline page when nothing is kept, other files to the network', async () => {
  let online = true;
  const sw = worker(req => (online ? new Response(`net ${new URL(req.url).pathname}`) : Promise.reject(new TypeError('offline'))));
  // Nothing kept yet, offline: the network's error (no shell) — the install has not run.
  online = false;
  await assert.rejects(sw.fetch('/', { mode: 'navigate' }).then(r => r.response));
  online = true;
  await sw.install();
  await sw.activate();
  online = false;
  for (const path of ['/', '/somewhere', '/index.html']) {
    const { handled, response } = await sw.fetch(path, { mode: 'navigate' });
    assert.ok(handled);
    assert.equal(await response.text(), 'net /', `${path}: the kept index`);
  }
  assert.equal(await (await sw.fetch('/app.js?v=1')).response.text(), 'net /app.js');
  assert.equal((await sw.fetch('/robots.txt', { mode: 'navigate' })).handled, false, 'a file is not the app');
  await assert.rejects(sw.fetch('/app.js?v=2'), /offline/, "another version's file, kept by none: the network");
  assert.equal((await sw.fetch('https://elsewhere.test/x.js')).handled, false);
});

test('a new version: its own cache, the old one removed once it takes over; fonts kept apart', async () => {
  const v1 = worker();
  await v1.install();
  await v1.activate();
  const font = await v1.fetch('https://fonts.gstatic.com/s/x.woff2');
  assert.ok(font.handled);
  const v2 = loadServiceWorker(serviceWorker({ app: 'test', version: 'v2', shell: SHELL }), { origin: ORIGIN });
  // Same origin, same caches: share them.
  Object.assign(v2.caches, { map: v1.caches.map });
  await v2.install();
  assert.deepEqual(
    v2.requests.map(r => new URL(r.url).pathname).sort(),
    ['/', '/icons/icon-192.png', '/offline'],
    "the files named by their content come from the previous version's cache",
  );
  assert.deepEqual((await v1.caches.keys()).sort(), ['test-fonts', 'test-shell-v1', 'test-shell-v2']);
  await v2.activate();
  assert.deepEqual((await v1.caches.keys()).sort(), ['test-fonts', 'test-shell-v2']);
});

// While a deploy spreads, Cloudflare Pages may answer an address with the previous version's file: it ignores « ?v=… ».
/** Two versions of an app, built, whose code, styles and page all change; `net(old)`: `old` says which requests get the old one. */
function twoVersions() {
  const dirs = [dist(), dist()];
  const [was, now] = dirs.map((dir, i) => {
    const page = join(dir, 'index.html');
    writeFileSync(page, readFileSync(page, 'utf8').replace('v=abc', `v=css${i}`).replace('v=def', `v=js${i}`));
    writeFileSync(join(dir, 'app.js'), `console.log(${i})`);
    writeFileSync(join(dir, 'style.css'), `body{order:${i}}`);
    buildPwa(dir, APP);
    return { fetch: distFetch(dir), sw: readFileSync(join(dir, 'sw.js'), 'utf8') };
  });
  return {
    was,
    now,
    net: old => req => (old(new URL(req.url).pathname) ? was : now).fetch(req),
    done: () => dirs.forEach(d => rmSync(d, { recursive: true })),
  };
}

test('a file of the previous version: the install fails, and a later one keeps the right files', async () => {
  const { now, net, done } = twoVersions();
  for (const late of ['/style.css', '/app.js', '/']) {
    let spreading = true;
    const sw = loadServiceWorker(now.sw, { origin: ORIGIN, fetch: net(path => spreading && path === late) });
    await assert.rejects(sw.install(), /another version/, late);
    assert.ok(!sw.puts.includes(ORIGIN + { '/style.css': '/style.css?v=css1', '/app.js': '/app.js?v=js1', '/': '/' }[late]), late);
    spreading = false;
    await sw.install();
    await sw.activate();
    assert.equal(await (await sw.fetch('/style.css?v=css1')).response.text(), 'body{order:1}');
    assert.equal(await (await sw.fetch('/app.js?v=js1')).response.text(), 'console.log(1)');
    assert.match(await (await sw.fetch('/', { mode: 'navigate' })).response.text(), /v=js1/);
  }
  done();
});

test('a wrong file already kept under the right address is replaced at the next install', async () => {
  const { now, net, done } = twoVersions();
  const sw = loadServiceWorker(now.sw, { origin: ORIGIN, fetch: net(() => false) });
  await (await sw.caches.open('test-shell-older')).put('/style.css?v=css1', new Response('body{order:0}'));
  await sw.install();
  await sw.activate();
  assert.equal(await (await sw.fetch('/style.css?v=css1')).response.text(), 'body{order:1}');
  done();
});

test('a shell file no longer in the cache: the previous version is answered if need be, never kept', async () => {
  const { now, net, done } = twoVersions();
  let spreading = true;
  const sw = loadServiceWorker(now.sw, { origin: ORIGIN, fetch: net(() => spreading) });
  assert.equal(await (await sw.fetch('/app.js?v=js1')).response.text(), 'console.log(0)');
  assert.deepEqual(sw.puts, []);
  spreading = false;
  assert.equal(await (await sw.fetch('/app.js?v=js1')).response.text(), 'console.log(1)');
  assert.deepEqual(sw.puts, [ORIGIN + '/app.js?v=js1']);
  done();
});

// Opening or reloading gives the version that waits, and a tab of the previous one keeps its files.
const shellOf = v => ['/', `/app.js?v=${v}`, `/chunks/fr-${v}.js`, '/offline'];
const version = (v, o = {}) =>
  loadServiceWorker(serviceWorker({ app: 'test', version: v, shell: shellOf(v) }), {
    origin: ORIGIN,
    fetch: req => new Response(`${v} ${new URL(req.url).pathname}`),
    ...o,
  });
const text = async ({ handled, response }) => {
  assert.ok(handled);
  return response.text();
};
const open = sw => sw.fetch('/any/where', { mode: 'navigate' }).then(text);
/** v1 in charge, v2 installed: they share the browser's caches. */
async function twoWorkers() {
  const reg = {},
    windows = [];
  const v1 = version('v1', { registration: reg, windows });
  await v1.install();
  await v1.activate();
  const v2 = version('v2', { registration: reg, windows });
  v2.caches.map = v1.caches.map;
  await v2.install();
  return { reg, windows, v1, v2 };
}

test('a page opened while a version waits is that version, with its files; the worker in charge does not change', async () => {
  const { reg, v1 } = await twoWorkers();
  assert.equal(await open(v1), 'v1 /');
  reg.waiting = fakePeer('v2');
  assert.equal(await open(v1), 'v2 /');
  const asked = v1.requests.length;
  assert.equal(await text(await v1.fetch('/app.js?v=v2')), 'v2 /app.js');
  assert.equal(await text(await v1.fetch('/chunks/fr-v2.js')), 'v2 /chunks/fr-v2.js');
  assert.equal(v1.requests.length, asked, 'nothing asked of the network: it works offline');
  assert.equal(await text(await v1.fetch('/app.js?v=v1')), 'v1 /app.js', 'the tabs already open keep theirs');
  assert.deepEqual(
    reg.waiting.messages.map(m => m.type),
    ['PWA_VERSION'],
    'it is not made to take over',
  );
});

test('a waiting worker that says nothing, or whose files are gone: the current version opens', async () => {
  const { reg, v1 } = await twoWorkers();
  reg.waiting = fakePeer(undefined);
  assert.equal(await open(v1), 'v1 /');
  reg.waiting = fakePeer('v3');
  assert.equal(await open(v1), 'v1 /');
  assert.ok(!(await v1.caches.has('test-shell-v3')));
});

test('once the new version is in charge, a tab of the previous one keeps its files until it is closed', async () => {
  const { windows, v2 } = await twoWorkers();
  const shells = async () => (await v2.caches.keys()).sort();
  const both = ['test-shell-v1', 'test-shell-v2'];
  windows.push(fakePeer('v1'), fakePeer('v2'));
  await v2.activate();
  await v2.message({ type: 'PWA_TIDY' });
  assert.deepEqual(await shells(), both);
  const asked = v2.requests.length;
  assert.equal(await text(await v2.fetch('/chunks/fr-v1.js')), 'v1 /chunks/fr-v1.js');
  assert.equal(await text(await v2.fetch('/app.js?v=v1')), 'v1 /app.js');
  assert.equal(v2.requests.length, asked);
  assert.equal(await open(v2), 'v2 /');
  windows[0] = fakePeer(undefined); // asleep, or from before 2.17.0
  await v2.message({ type: 'PWA_TIDY' });
  assert.deepEqual(await shells(), both, 'a tab that does not answer keeps everything');
  windows.shift();
  await v2.message({ type: 'PWA_TIDY' });
  assert.deepEqual(await shells(), ['test-shell-v2']);
});

test('tidying never touches the files of a version that is on its way, and removes one that never took over', async () => {
  const { reg, windows, v1 } = await twoWorkers();
  const kept = async () => {
    await v1.message({ type: 'PWA_TIDY' });
    return v1.caches.has('test-shell-v2');
  };
  windows.push(fakePeer('v1'));
  for (const state of [{ installing: fakePeer('v2') }, { waiting: fakePeer('v2') }, { waiting: fakePeer(undefined) }]) {
    Object.assign(reg, { installing: null, waiting: null }, state);
    assert.ok(await kept(), Object.keys(state)[0]);
  }
  Object.assign(reg, { installing: null, waiting: fakePeer('v3') });
  windows.push(fakePeer('v2'));
  assert.ok(await kept(), 'a tab opened with it is still there');
  windows.pop();
  assert.ok(!(await kept()));
});

test('another version arrives while the tabs are asked: nothing is removed', async () => {
  const { reg, windows, v1 } = await twoWorkers();
  windows.push({
    postMessage(data, ports) {
      reg.waiting = fakePeer('v2');
      ports[0].postMessage({ version: 'v1' });
    },
  });
  await v1.message({ type: 'PWA_TIDY' });
  assert.ok(await v1.caches.has('test-shell-v2'));
});

test('taking over with tabs open does not wait for their answers', async () => {
  const { windows, v2 } = await twoWorkers();
  windows.push(fakePeer(undefined));
  const start = Date.now();
  await v2.activate();
  assert.ok(Date.now() - start < 1000);
  assert.ok(v2.claimed);
});

test('a waiting worker that says nothing is waited for once, not at every page', async () => {
  const { reg, v1 } = await twoWorkers();
  reg.waiting = fakePeer(undefined);
  await open(v1);
  await open(v1);
  assert.equal(reg.waiting.messages.length, 1);
});

test('back to the version in charge, or a browser that fails to say what waits: the page still opens', async () => {
  const { reg, v1 } = await twoWorkers();
  await (await v1.caches.open('test-shell-v1')).delete('/');
  await (await v1.caches.open('test-shell-v1')).put('/', new Response('in charge'));
  reg.waiting = fakePeer('v1');
  assert.equal(await open(v1), 'in charge');
  Object.defineProperty(reg, 'waiting', {
    get() {
      throw new Error('no');
    },
  });
  assert.equal(await open(v1), 'in charge');
});

test('a page kept by another version in place of a script is not answered', async () => {
  const { v1, v2 } = await twoWorkers();
  await (await v1.caches.open('test-shell-v1')).put('/chunks/fr-v1.js', html());
  assert.equal(await text(await v2.fetch('/chunks/fr-v1.js')), 'v2 /chunks/fr-v1.js', 'the network');
});

test('an install whose shell was removed meanwhile fails, to be tried again', async () => {
  const sw = version('v1');
  const has = sw.caches.has.bind(sw.caches);
  sw.caches.has = async () => false;
  await assert.rejects(sw.install(), /shell is gone/);
  sw.caches.has = has;
  await sw.install();
});

test('a worker says its version, and takes over only when told', async () => {
  const sw = version('v1');
  const said = [];
  await sw.message({ type: 'PWA_VERSION' }, [{ postMessage: m => said.push({ ...m }) }]);
  assert.deepEqual(said, [{ version: 'v1' }]);
  assert.equal(sw.skipped, false);
});

test('index.html says its version and when it was built; the day alone is not a new version', async () => {
  const dir = dist();
  const read = () => readFileSync(join(dir, 'index.html'), 'utf8');
  const { version: v } = buildPwa(dir, { ...APP, built: new Date('2026-12-30T19:05:00Z') });
  assert.match(read(), new RegExp(`<meta name="pwa-version" content="${v}">\\n<meta name="pwa-built" content="2026-12-30T19:05:00.000Z">`));
  assert.equal(buildPwa(dir, { ...APP, built: new Date('2026-12-31T19:05:00Z') }).version, v);
  assert.equal(read().match(/pwa-version/g).length, 1);
  assert.match(read(), /2026-12-31/);
  // The previous version's page with the same scripts (only its text changed) is not this version's either.
  const now = read();
  writeFileSync(join(dir, 'index.html'), now.replace(v, 'another'));
  const sw = loadServiceWorker(readFileSync(join(dir, 'sw.js'), 'utf8'), { origin: ORIGIN, fetch: distFetch(dir) });
  await assert.rejects(sw.install(), /another version/);
  writeFileSync(join(dir, 'index.html'), now);
  await sw.install();
  rmSync(dir, { recursive: true });
});

test('icons: the logo, a full maskable square and an opaque Apple icon', () => {
  const s = iconSvgs({ background: '#a3123a', glyph: '<circle cx="32" cy="32" r="10" fill="#fff"/>' });
  assert.match(s.any, /<rect width="64" height="64" rx="16" fill="#a3123a"\/>/);
  assert.match(s.maskable, /<rect width="64" height="64" fill="#a3123a"\/><g transform="translate\(8\.96 8\.96\) scale\(0\.72\)">/);
  assert.match(s.apple, /<rect width="64" height="64" fill="#a3123a"\/>/);
});
