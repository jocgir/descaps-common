// Passkeys in the pages, in a simulated page (happy-dom) with a stand-in for the browser's dialogs: the sign-in form's
// button and its offer, « My account »'s list. The real dialogs are tried in Chrome with its virtual authenticator.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import type { AccountPageView, SignedIn } from '../../accounts/pageTypes.ts';
import { mountAccountPage } from '../../ui/accountPage.ts';
import { mountSignIn } from '../../ui/signIn.ts';
import { deviceName } from '../../ui/passkey.ts';

const win = new Window({ url: 'https://potluck.descaps.ca/' });
const bytes = new Uint8Array([1, 2, 3]).buffer;
/** What the browser's dialog answers: a passkey, or the error it throws. */
let dialog: () => Promise<unknown>;
const passkey = async () => ({
  id: 'AQID',
  rawId: bytes,
  type: 'public-key',
  response: {
    clientDataJSON: bytes,
    authenticatorData: bytes,
    signature: bytes,
    attestationObject: bytes,
    getTransports: () => ['internal'],
  },
  getClientExtensionResults: () => ({}),
});
const FakePublicKeyCredential = Object.assign(() => {}, {
  device: true,
  isUserVerifyingPlatformAuthenticatorAvailable: async (): Promise<boolean> => FakePublicKeyCredential.device,
});
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    userAgent: 'iPhone',
    maxTouchPoints: 5,
    language: 'en',
    languages: ['en'],
    credentials: { get: () => dialog(), create: () => dialog() },
  },
});
Object.assign(globalThis, {
  document: win.document,
  CSS: win.CSS,
  CSSStyleSheet: win.CSSStyleSheet,
  HTMLButtonElement: win.HTMLButtonElement,
});
const at = (url: string | null) => Object.assign(globalThis, { location: new URL(url ?? 'https://potluck.descaps.ca/') });
const support = (yes: boolean) => Object.assign(globalThis, { PublicKeyCredential: yes ? FakePublicKeyCredential : undefined });

let el: HTMLElement;
let posts: { url: string; body: unknown }[];
let answers: Record<string, () => unknown>;
let toDestroy: (() => void) | null;
const request = async <R>(method: string, url: string, body?: unknown): Promise<R> => {
  if (method === 'POST') posts.push({ url, body });
  const a = answers[url];
  if (!a) throw new Error('no answer for ' + url);
  return a() as R;
};
beforeEach(() => {
  at(null);
  support(true);
  FakePublicKeyCredential.device = true;
  dialog = passkey;
  el = document.createElement('div');
  document.body.replaceChildren(el);
  posts = [];
  toDestroy = null;
});
afterEach(() => toDestroy?.());
const $ = <E extends HTMLElement = HTMLInputElement>(s: string): E | null => el.querySelector<E>(s);
const settle = () => new Promise(r => setTimeout(r, 10));
const click = async (s: string): Promise<void> => {
  $(s)!.click();
  await settle();
};
const urls = () => posts.map(p => p.url);

// ---------- the sign-in form ----------

const options = { challenge: 'AAAA', rpId: 'descaps.ca', allowCredentials: [], userVerification: 'required', timeout: 1 };
const creation = {
  challenge: 'AAAA',
  rp: { id: 'descaps.ca', name: 'descaps.ca' },
  user: { id: 'AAAA', name: 'x', displayName: 'x' },
  pubKeyCredParams: [],
  excludeCredentials: [],
};
async function signInForm(account?: string): Promise<{ in: (SignedIn & { email: string })[] }> {
  const signedIn: (SignedIn & { email: string })[] = [];
  answers = {
    '/api/auth/start': () => ({ method: 'code', known: true }),
    '/api/auth/code': () => ({ ok: true, created: false, offerPasskey: true }),
    '/api/auth/passkey-start': () => options,
    '/api/auth/passkey': () => ({ ok: true, created: false, email: 'jo@x.test' }),
    '/api/account/passkeys/offered': () => ({ ok: true, label: 'DesCaps – Sign-in' }),
    '/api/account/passkeys/options': () => creation,
    '/api/account/passkeys/add': () => ({}),
  };
  const form = await mountSignIn(el, {
    api: '/api/auth',
    account,
    lang: 'en',
    resume: false,
    request,
    onSignedIn: r => void signedIn.push(r),
  });
  toDestroy = form.destroy;
  return { in: signedIn };
}
async function byCode(): Promise<void> {
  $('#si-email')!.value = 'jo@x.test';
  await click('button[type=submit]');
  $('#si-code')!.value = '123456';
  await click('button[type=submit]');
}

test('the button signs in without an address; given up, it says so and the form stays', async () => {
  const seen = await signInForm();
  dialog = async () => {
    throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
  };
  await click('[data-si=passkey]');
  assert.match($('.ap-error')!.textContent!, /not completed/);
  assert.deepEqual(urls(), ['/api/auth/passkey-start']);
  dialog = passkey;
  await click('[data-si=passkey]');
  assert.deepEqual(seen.in, [{ ok: true, created: false, email: 'jo@x.test' }]);
});

test('no button where passkeys do not work: an old browser, or pages.dev', async () => {
  support(false);
  await signInForm();
  assert.equal($('[data-si=passkey]'), null);
  toDestroy!();
  support(true);
  at('https://abc.potluck.pages.dev/');
  await signInForm();
  assert.equal($('[data-si=passkey]'), null);
  assert.deepEqual(posts, []);
});

test('after a code, a passkey is offered; « Not now » goes on, and so does taking the form away', async () => {
  let seen = await signInForm('/api/account');
  await byCode();
  assert.ok($('.si-offer'));
  assert.ok(urls().includes('/api/account/passkeys/offered'), 'the server is told it was shown');
  assert.equal(seen.in.length, 0);
  await click('[data-si=offer-no]');
  assert.equal(seen.in.length, 1);
  toDestroy!();
  seen = await signInForm('/api/account');
  await byCode();
  toDestroy!();
  await settle();
  assert.equal(seen.in.length, 1, 'the person is signed in: the app is told');
});

test('the offer accepted: what it will be called, then made; given up, it can be tried again', async () => {
  const seen = await signInForm('/api/account');
  await byCode();
  assert.match($('.si-offer')!.textContent!, /called “DesCaps – Sign-in”.*create a new entry/);
  dialog = async () => {
    throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
  };
  await click('[data-si=offer-yes]');
  assert.match($('.si-offer .ap-error')!.textContent!, /No passkey was added/);
  dialog = passkey;
  await click('[data-si=offer-yes]');
  assert.equal((posts.at(-1)!.body as { device: string }).device, 'iPhone');
  assert.equal(seen.in.length, 1);
});

test('nothing is offered without the account route, on a device that cannot, or if the server cannot be told', async () => {
  let seen = await signInForm();
  await byCode();
  assert.equal(seen.in.length, 1);
  toDestroy!();
  FakePublicKeyCredential.device = false;
  seen = await signInForm('/api/account');
  await byCode();
  assert.equal(seen.in.length, 1);
  toDestroy!();
  FakePublicKeyCredential.device = true;
  seen = await signInForm('/api/account');
  delete answers['/api/account/passkeys/offered'];
  await byCode();
  assert.equal(seen.in.length, 1);
});

// ---------- « My account » ----------

const key = { id: 'k1', name: '<b>Phone</b>', created: '2026-12-01T12:00:00Z', used: null as string | null };
const identity = {
  label: 'DesCaps – Sign-in',
  id: 'c2lnbmlu',
  name: 'DesCaps – Sign-in · jo@x.test',
  displayName: 'DesCaps – Sign-in · jo@x.test',
};
const view = (o: Partial<AccountPageView> = {}): AccountPageView => ({
  app: 'potluck',
  emails: [{ email: 'jo@x.test', primary: true }],
  pending: [],
  needsEmail: false,
  password: false,
  passwordMin: 12,
  passwordMax: 200,
  passkeys: [key],
  passkeysHere: true,
  passkeyIdentity: identity,
  maxPasskeys: 10,
  lang: 'en',
  images: [],
  default: null,
  maxImages: 6,
  used: null,
  here: null,
  ...o,
});
let madeSynced: boolean | null = true;
async function accountPage(v: AccountPageView, confirm = () => true): Promise<void> {
  answers = {
    '/api/account': () => v,
    '/api/account/passkeys/options': () => creation,
    '/api/account/passkeys/add': () =>
      view({ passkeys: [key, { ...key, id: 'k2', name: '1Password' }], addedPasskey: { id: 'k2', synced: madeSynced } }),
    '/api/account/passkeys/rename': () => view({ passkeys: [{ ...key, name: 'Old' }] }),
    '/api/account/passkeys/remove': () => view({ passkeys: [] }),
  };
  toDestroy = (await mountAccountPage(el, { api: '/api/account', lang: 'en', request, confirm })).destroy;
  await settle();
}
const section = () => $<HTMLElement>('[aria-labelledby=ap-h-passkeys]');

test('« My account » lists passkeys, their names escaped, and says they stay when signing out everywhere', async () => {
  await accountPage(view());
  assert.equal(section()!.querySelector('.ap-addr')!.textContent, '<b>Phone</b>');
  assert.match(section()!.textContent!, /Added on December 1, 2026 · Not used yet/);
  assert.match($<HTMLElement>('[aria-labelledby=ap-h-out]')!.textContent!, /passkeys stay/);
});

test('before a passkey is made: its name, and a new entry for it; given up or already there, it can be tried again', async () => {
  await accountPage(view());
  await click('[data-ap=add-passkey]');
  assert.match($('.ap-before')!.textContent!, /called “DesCaps – Sign-in”.*“descaps\.ca”.*create a new entry/);
  assert.equal(document.activeElement?.id, 'ap-before-title');
  assert.deepEqual(posts, [], 'nothing is made yet');
  await click('[data-ap=cancel-passkey]');
  assert.equal($('.ap-before'), null);
  assert.equal(document.activeElement?.getAttribute('data-ap'), 'add-passkey');
  await click('[data-ap=add-passkey]');
  dialog = async () => {
    throw Object.assign(new Error('no'), { name: 'InvalidStateError' });
  };
  await click('[data-ap=make-passkey]');
  assert.match($('[data-ap-err=passkeys]')!.textContent!, /already a passkey/);
  dialog = passkey;
  await click('[data-ap=make-passkey]');
  assert.equal((posts.at(-1)!.body as { device: string }).device, 'iPhone');
  assert.equal($('.ap-before'), null);
  assert.equal(section()!.querySelectorAll('li').length, 2);
});

test('a passkey just added says whether it is synced, when that is known; the others say nothing', async () => {
  const says = async (synced: boolean | null) => {
    madeSynced = synced;
    await accountPage(view());
    await click('[data-ap=add-passkey]');
    await click('[data-ap=make-passkey]');
    const [first, second] = [...section()!.querySelectorAll('li')].map(li => li.textContent!);
    assert.doesNotMatch(first, /ynced/);
    toDestroy!();
    return second;
  };
  assert.match(await says(true), /Synced: it also works/);
  assert.match(await says(false), /Not synced: it stays/);
  assert.doesNotMatch(await says(null), /ynced/);
});

test('Pissenlit’s locked categories are only spoken of in Pissenlit', async () => {
  await accountPage(view());
  assert.doesNotMatch(section()!.textContent!, /Pissenlit/i);
  assert.match(section()!.textContent!, /Find it in your password manager.*site descaps\.ca.*Don't delete/);
  toDestroy!();
  await accountPage(view({ app: 'pissenlit' }));
  assert.match(section()!.textContent!, /don't open Pissenlit's locked categories/);
  assert.match(section()!.textContent!, /pissenlit\.descaps\.ca opens the garden/);
  toDestroy!();
  await accountPage(view({ passkeys: [], passkeyIdentity: undefined }));
  assert.equal($('.ap-which'), null, 'nothing to find');
});

test('the browser is told once how the account’s passkeys are named, through its own function only', async () => {
  const told: unknown[] = [];
  const tell = async (o: unknown): Promise<void> => void told.push(o);
  const set = (f: unknown) => Object.assign(FakePublicKeyCredential, { signalCurrentUserDetails: f });
  const kept = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) },
  });
  try {
    set(tell); // an extension's own
    await accountPage(view());
    assert.deepEqual(told, []);
    toDestroy!();
    set(tell.bind(null)); // reads as the browser's
    await accountPage(view({ passkeys: [] }));
    assert.deepEqual(told, [], 'no passkey, nothing to name');
    toDestroy!();
    await accountPage(view());
    await click('[data-ap=rename-passkey]');
    $('#ap-passkey-name')!.value = 'Old';
    await click('form[data-ap=name-passkey] button[type=submit]');
    assert.deepEqual(told, [{ rpId: 'descaps.ca', userId: identity.id, name: identity.name, displayName: identity.displayName }]);
    toDestroy!();
    await accountPage(view());
    assert.equal(told.length, 1, 'a name chosen since is left alone');
    assert.ok(![...kept.values()].join().includes('jo@'), 'the address is not kept');
    toDestroy!();
    await accountPage(view({ passkeyIdentity: { ...identity, name: 'DesCaps – Sign-in · new@x.test' } }));
    assert.equal(told.length, 2, 'another address is another name');
  } finally {
    set(undefined);
    Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('renamed in place, or not; removed only once confirmed', async () => {
  let yes = false;
  await accountPage(view(), () => yes);
  await click('[data-ap=rename-passkey]');
  await click('[data-ap=cancel-passkey]');
  assert.equal(document.activeElement?.getAttribute('data-ap'), 'rename-passkey');
  await click('[data-ap=rename-passkey]');
  $('#ap-passkey-name')!.value = 'Old';
  await click('form[data-ap=name-passkey] button[type=submit]');
  assert.deepEqual(posts.at(-1), { url: '/api/account/passkeys/rename', body: { id: 'k1', name: 'Old' } });
  await click('[data-ap=remove-passkey]');
  assert.equal(posts.length, 1);
  yes = true;
  await click('[data-ap=remove-passkey]');
  assert.deepEqual(posts.at(-1), { url: '/api/account/passkeys/remove', body: { id: 'k1' } });
  assert.match(section()!.textContent!, /No passkey yet/);
});

test('the section is hidden where there is nothing to do; full, or in a browser without passkeys, it says so', async () => {
  support(false);
  await accountPage(view({ passkeys: [] }));
  assert.equal(section(), null);
  toDestroy!();
  await accountPage(view());
  assert.match(section()!.textContent!, /cannot add a passkey/);
  assert.ok($('[data-ap=remove-passkey]'), 'a passkey can still be removed');
  toDestroy!();
  support(true);
  await accountPage(view({ maxPasskeys: 1 }));
  assert.match(section()!.textContent!, /You have 1 passkeys/);
  assert.equal($('[data-ap=add-passkey]'), null);
});

test('a name for the device', () => {
  const name = (userAgent: string, maxTouchPoints = 0) => deviceName({ userAgent, maxTouchPoints });
  assert.equal(name('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'Mac');
  assert.equal(name('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'iPad');
  assert.equal(name('Mozilla/5.0 (Linux; Android 10; K)'), 'Linux');
  assert.equal(name('Mozilla/5.0 (Windows NT 10.0)'), 'Windows');
  assert.equal(name('Mozilla/5.0 (X11; CrOS x86_64)'), 'Chromebook');
  assert.equal(name('?'), '');
});
