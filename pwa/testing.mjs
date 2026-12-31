// Runs a service worker's source (sw.js as buildPwa writes it) in Node, against a fake network and cache, for the
// apps' tests: what does it answer, what does it keep?
//
//   import { loadServiceWorker } from 'descaps-common/pwa/testing';
//   const sw = loadServiceWorker(source, { origin: 'https://pigeon.descaps.ca', fetch: req => new Response('…') });
//   await sw.install(); await sw.activate();
//   const { handled, response } = await sw.fetch('/api/session');   // handled: false = the network, untouched
//   sw.puts  // every URL ever put in a cache
//
// The install checks the scripts and the styles against the build: a test that installs a built sw.js answers with the
// build's own files, `fetch: distFetch(dir)`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

class FakeCache {
  constructor(log, origin) {
    this.entries = new Map();
    this.log = log;
    this.origin = origin;
  }
  key(req) {
    return new URL(typeof req === 'string' ? req : req.url, this.origin).href;
  }
  async match(req) {
    const r = this.entries.get(this.key(req));
    return r ? r.clone() : undefined;
  }
  async put(req, res) {
    const k = this.key(req);
    this.log.push(k);
    this.entries.set(k, res.clone());
  }
  async delete(req) {
    return this.entries.delete(this.key(req));
  }
  async keys() {
    return [...this.entries.keys()].map(k => new Request(k));
  }
}

class FakeCacheStorage {
  constructor(origin) {
    this.map = new Map();
    this.puts = [];
    this.origin = origin;
  }
  async open(name) {
    if (!this.map.has(name)) this.map.set(name, new FakeCache(this.puts, this.origin));
    return this.map.get(name);
  }
  async keys() {
    return [...this.map.keys()];
  }
  async delete(name) {
    return this.map.delete(name);
  }
  async has(name) {
    return this.map.has(name);
  }
  async match(req) {
    for (const c of this.map.values()) {
      const r = await c.match(req);
      if (r) return r;
    }
    return undefined;
  }
}

const TYPES = { js: 'application/javascript', css: 'text/css', png: 'image/png', svg: 'image/svg+xml' };

/** A network that answers like Cloudflare Pages with a built dist/ (a folder's path): an unknown path gets index.html. */
export const distFetch = dir => req => {
  const path = new URL(req.url).pathname;
  const file = [path.slice(1), `${path.slice(1)}.html`].find(f => /\.\w+$/.test(f) && existsSync(join(dir, f))) ?? 'index.html';
  return new Response(readFileSync(join(dir, file)), { headers: { 'Content-Type': TYPES[file.split('.').pop()] ?? 'text/html' } });
};

/** A page or another worker, as a worker sees it: it says its version, or (undefined, one from before 2.17.0) nothing. */
export const fakePeer = version => ({
  messages: [],
  postMessage(data, ports = []) {
    this.messages.push(data);
    if (version && data?.type === 'PWA_VERSION') ports[0]?.postMessage({ version });
  },
});

/**
 * Loads a worker. `windows` are the app's open pages and `registration` its { installing, waiting }, both to change at
 * will (fakePeer). `fetch(request)` answers its network requests (default: 200 with the URL as body); every request it
 * makes is in `requests`. Returns install(), activate(), fetch(url | Request | init), message(data), and what it kept.
 */
export function loadServiceWorker(source, { origin = 'https://app.descaps.test', fetch: net, windows = [], registration = {} } = {}) {
  const listeners = {};
  const requests = [];
  const caches = new FakeCacheStorage(origin);
  let skipped = false,
    claimed = false;
  const network = net || (req => new Response(`body of ${req.url}`, { status: 200, headers: { 'Content-Type': 'text/plain' } }));
  const self = {
    location: new URL('/sw.js', origin),
    addEventListener: (type, fn) => {
      (listeners[type] ||= []).push(fn);
    },
    skipWaiting: async () => {
      skipped = true;
    },
    registration,
    clients: {
      matchAll: async () => [...windows],
      claim: async () => {
        claimed = true;
      },
    },
  };
  const context = vm.createContext({
    self,
    caches,
    URL,
    Request,
    Response,
    Headers,
    Promise,
    Set,
    Map,
    JSON,
    Error,
    console,
    crypto,
    MessageChannel,
    setTimeout,
    clearTimeout,
    fetch: async (input, init) => {
      const req = input instanceof Request ? input : new Request(new URL(input, origin), init);
      requests.push(req);
      return network(req);
    },
  });
  vm.runInContext(source, context, { filename: 'sw.js' });

  const extendable = () => {
    const waits = [];
    return { event: { waitUntil: p => waits.push(p) }, done: () => Promise.all(waits) };
  };
  const dispatch = async (type, extra = {}) => {
    const { event, done } = extendable();
    Object.assign(event, extra);
    for (const fn of listeners[type] || []) fn(event);
    await done();
    return event;
  };

  return {
    caches,
    requests,
    /** Every absolute URL put in any cache, in order. */
    get puts() {
      return caches.puts;
    },
    get skipped() {
      return skipped;
    },
    get claimed() {
      return claimed;
    },
    install: () => dispatch('install'),
    activate: () => dispatch('activate'),
    message: (data, ports = []) => dispatch('message', { data, ports }),
    /**
     * A fetch event. `input` is a path, a URL or a Request; `init` may carry mode: 'navigate' (a Request cannot).
     * Returns { handled, response }: handled is false when the worker let the browser go to the network itself.
     */
    async fetch(input, init = {}) {
      const { mode, ...rest } = init;
      const request = input instanceof Request ? input : new Request(new URL(input, origin), rest);
      const proxy = new Proxy(request, { get: (t, k) => (k === 'mode' && mode ? mode : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
      let responded = null;
      const { event, done } = extendable();
      event.request = proxy;
      event.respondWith = p => {
        responded = Promise.resolve(p);
      };
      for (const fn of listeners.fetch || []) fn(event);
      const response = responded ? await responded : undefined;
      await done();
      return { handled: !!responded, response };
    },
  };
}
