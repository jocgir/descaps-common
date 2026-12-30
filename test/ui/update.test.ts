// The page's side of an update, against a made-up browser: when the bar shows, when the page reloads, when a waiting
// version takes over. The worker's side is in test/pwa.test.mjs.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { appVersion, startPwa } from '../../ui/pwa.ts';

interface Peer extends EventTarget {
  state: string;
  sent: string[];
  postMessage(data: { type: string }, ports?: MessagePort[]): void;
}
/** A worker of a version; undefined: one from before 2.17.0, which does not say it. */
function worker(version: string | undefined, state = 'installed'): Peer {
  const sent: string[] = [];
  return Object.assign(new EventTarget(), {
    state,
    sent,
    postMessage(data: { type: string }, ports: MessagePort[] = []) {
      if (data.type !== 'PWA_VERSION') sent.push(data.type);
      else if (version) ports[0]?.postMessage({ version });
    },
  });
}

/** A page of a version, opened with a worker in charge and maybe one waiting. */
function open(
  t: TestContext,
  page: string | undefined,
  controller: Peer | null,
  waiting: Peer | null = null,
  active = controller,
  tried = '',
) {
  const win = new Window({ url: 'https://app.descaps.test/#/here' });
  const doc = win.document;
  if (page) doc.head.innerHTML = `<meta name="pwa-version" content="${page}"><meta name="pwa-built" content="2026-12-30T19:05:00.000Z">`;
  const reg = Object.assign(new EventTarget(), { waiting, active, installing: null as Peer | null, update: async () => {} });
  const sw = Object.assign(new EventTarget(), { controller, register: async () => reg, startMessages() {} });
  let reloads = 0;
  const tab = new Map(tried ? [['pwa-tried', tried]] : []);
  const globals: Record<string, unknown> = {
    document: doc,
    navigator: { serviceWorker: sw, onLine: true },
    isSecureContext: true,
    sessionStorage: { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => void tab.set(k, v) },
    CSSStyleSheet: win.CSSStyleSheet,
    location: { reload: () => reloads++ },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const restore: (() => unknown)[] = [];
  for (const [k, value] of Object.entries(globals)) {
    const was = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
    restore.push(() => (was ? Object.defineProperty(globalThis, k, was) : Reflect.deleteProperty(globalThis, k)));
  }
  const handle = startPwa({ lang: 'en' });
  t.after(() => {
    handle.destroy();
    for (const f of restore) f();
  });
  const bar = doc.querySelector('.pwa-update') as unknown as HTMLElement;
  return {
    tab,
    sw,
    reg,
    bar,
    reloads: () => reloads,
    settle: () => new Promise(r => setTimeout(r, 30)),
    takeOver(w: Peer) {
      reg.waiting = null;
      sw.controller = w;
      sw.dispatchEvent(new Event('controllerchange'));
    },
  };
}

test('opened as the version that waits: no bar, no reload, and it is not made to take over', async t => {
  const next = worker('v2');
  const p = open(t, 'v2', worker('v1'), next);
  await p.settle();
  assert.equal(p.bar.hidden, true);
  assert.deepEqual(next.sent, []);
  p.takeOver(next); // the button of a tab from before 2.17.0
  await p.settle();
  assert.equal(p.bar.hidden, true);
  assert.equal(p.reloads(), 0);
});

test('another version waits: the bar; its button only reloads, no worker takes over', async t => {
  const next = worker('v2');
  const p = open(t, 'v1', worker('v1'), next);
  await p.settle();
  assert.equal(p.bar.hidden, false);
  assert.equal(p.reloads(), 0);
  (p.bar.querySelector('.pwa-reload') as HTMLElement).click();
  await p.settle();
  assert.equal(p.reloads(), 1);
  assert.deepEqual(next.sent, []);
});

test('that reload did not give the version: the next press makes it take over', async t => {
  const next = worker('v2');
  const p = open(t, 'v1', worker('v1'), next, undefined, 'v2');
  await p.settle();
  (p.bar.querySelector('.pwa-reload') as HTMLElement).click();
  await p.settle();
  assert.deepEqual(next.sent, ['SKIP_WAITING']);
  p.takeOver(next);
  await p.settle();
  assert.equal(p.reloads(), 1);
});

test('that reload gave the version: it is forgotten', async t => {
  const p = open(t, 'v2', worker('v1'), worker('v2'), undefined, 'v2');
  await p.settle();
  assert.equal(p.tab.get('pwa-tried'), '');
});

test('a page opened around the worker, and the bar shown by the app: its button only reloads too', async t => {
  const next = worker('v2');
  const p = open(t, 'v1', null, next, worker('v1'));
  await p.settle();
  assert.equal(p.bar.hidden, true);
  (p.bar.querySelector('.pwa-reload') as HTMLElement).click();
  await p.settle();
  assert.equal(p.reloads(), 1);
  assert.deepEqual(next.sent, []);
});

test('the first visit: the worker takes charge of the page, without a bar', async t => {
  const p = open(t, undefined, null);
  await p.settle();
  p.takeOver(worker('v1'));
  await p.settle();
  assert.equal(p.bar.hidden, true);
});

test('a version replaced by another one before it answered: no bar for it', async t => {
  const slow = worker('v2');
  const post = slow.postMessage;
  slow.postMessage = (data, ports) => void setTimeout(() => post.call(slow, data, ports), 60);
  const p = open(t, 'v1', worker('v1'), slow);
  await p.settle();
  p.reg.waiting = null;
  await new Promise(r => setTimeout(r, 100));
  assert.equal(p.bar.hidden, true);
});

test('once open, and when a worker takes over, the page asks for a tidying', async t => {
  const first = worker('v1'),
    next = worker('v1');
  const p = open(t, 'v1', first);
  await p.settle();
  assert.deepEqual(first.sent, ['PWA_TIDY']);
  p.takeOver(next);
  await p.settle();
  assert.deepEqual(next.sent, ['PWA_TIDY']);
});

test('the worker in charge is from before 2.17.0: the button makes the new one take over, then reloads', async t => {
  const next = worker('v2');
  const p = open(t, 'v1', worker(undefined), next);
  await new Promise(r => setTimeout(r, 3100)); // it never says its version
  assert.equal(p.bar.hidden, false);
  (p.bar.querySelector('.pwa-reload') as HTMLElement).click();
  await p.settle();
  assert.deepEqual(next.sent, ['SKIP_WAITING']);
  p.takeOver(next);
  await p.settle();
  assert.equal(p.reloads(), 1);
});

test('found while the page is open: the bar', async t => {
  const p = open(t, 'v1', worker('v1'));
  await p.settle();
  assert.equal(p.bar.hidden, true);
  const next = worker('v2', 'installing');
  p.reg.installing = next;
  p.reg.dispatchEvent(new Event('updatefound'));
  next.state = 'installed';
  p.reg.waiting = next;
  next.dispatchEvent(new Event('statechange'));
  await p.settle();
  assert.equal(p.bar.hidden, false);
  assert.deepEqual(next.sent, []);
});

test('another tab let the new version take over: this one is offered it, and never reloads by itself', async t => {
  const p = open(t, 'v1', worker('v1'));
  await p.settle();
  p.takeOver(worker('v2'));
  await p.settle();
  assert.equal(p.bar.hidden, false);
  assert.equal(p.reloads(), 0);
});

test('the worker asks which version the page runs', async t => {
  const p = open(t, 'v1', worker('v1'));
  const { port1, port2 } = new MessageChannel();
  const said = new Promise(r => {
    port1.onmessage = m => r(m.data);
  });
  p.sw.dispatchEvent(new MessageEvent('message', { data: { type: 'PWA_VERSION' }, ports: [port2] }));
  assert.deepEqual(await said, { version: 'v1' });
  port1.close();
});

test('appVersion: what the build wrote, or null', () => {
  const doc = new Window().document as unknown as Document;
  assert.equal(appVersion(doc), null);
  doc.head.innerHTML = '<meta name="pwa-version" content="abc">';
  assert.deepEqual(appVersion(doc), { version: 'abc', built: null });
});
