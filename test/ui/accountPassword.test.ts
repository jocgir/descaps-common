// « My account »'s password form, in a simulated page: its fields are in the page only once asked for (password
// managers offer to fill any they find), and an open form stays through the page's redraws.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import type { AccountPageView } from '../../accounts/pageTypes.ts';
import { mountAccountPage } from '../../ui/accountPage.ts';

const win = new Window({ url: 'https://app.test/' });
Object.assign(globalThis, {
  document: win.document,
  CSS: win.CSS,
  CSSStyleSheet: win.CSSStyleSheet,
  HTMLButtonElement: win.HTMLButtonElement,
});

const view = (password: boolean): AccountPageView => ({
  app: 'potluck',
  emails: [
    { email: 'jo@x.test', primary: true },
    { email: 'jo2@x.test', primary: false },
  ],
  pending: [],
  needsEmail: false,
  password,
  passwordMin: 12,
  passwordMax: 200,
  lang: 'en',
  images: [],
  default: null,
  maxImages: 6,
  used: null,
  here: null,
});

let el: HTMLElement;
let page: Awaited<ReturnType<typeof mountAccountPage>>;
let server: AccountPageView;
let posts: { url: string; body: unknown }[];
/** What the server answers to POST /password. */
let answer: () => Promise<AccountPageView>;

async function mount(password: boolean): Promise<void> {
  server = view(password);
  page = await mountAccountPage(el, {
    api: '/api/account',
    lang: 'en',
    request: async <R>(method: string, url: string, body?: unknown) => {
      if (method === 'POST') posts.push({ url, body });
      return (url.endsWith('/password') ? await answer() : server) as R;
    },
  });
}
beforeEach(() => {
  el = document.createElement('div');
  document.body.replaceChildren(el);
  posts = [];
  answer = async () => view(true);
});
afterEach(() => page.destroy());

const $ = <E extends HTMLElement = HTMLInputElement>(s: string): E | null => el.querySelector<E>(s);
const opener = () => $<HTMLButtonElement>('[data-ap="open-password"]');
const fields = () => el.querySelectorAll('input[type="password"], input[autocomplete="username"]').length;
const settle = () => new Promise(r => setTimeout(r, 5));
const type = (s: string, value: string): void => {
  $(s)!.value = value;
  $(s)!.dispatchEvent(new win.Event('input', { bubbles: true }) as unknown as Event);
};
const submit = async (): Promise<void> => {
  $('form[data-ap="password"] button[type="submit"]')!.click();
  await settle();
};

for (const had of [true, false]) {
  const who = had ? 'an account with a password' : 'an account without a password';
  const first = had ? 'ap-current' : 'ap-new-pw';

  test(`${who}: no password field until the button is pressed; the first one then has the focus`, async () => {
    await mount(had);
    assert.equal(fields(), 0);
    assert.equal(opener()!.textContent, had ? 'Change password' : 'Choose a password');
    opener()!.click();
    assert.equal(opener(), null);
    assert.equal(el.querySelectorAll('input[type="password"]').length, had ? 2 : 1);
    assert.equal(document.activeElement!.id, first);
    type('#ap-new-pw', 'plum');
    assert.equal($('.ap-meter-text')!.textContent, '8 more characters');
  });

  test(`${who}: « Cancel » removes the fields and gives the focus back to the button`, async () => {
    await mount(had);
    opener()!.click();
    type('#ap-new-pw', 'Plum kettle, orbit');
    $('[data-ap="cancel-password"]')!.click();
    assert.equal(fields(), 0);
    assert.equal(document.activeElement, opener());
    assert.deepEqual(posts, []);
    opener()!.click();
    assert.equal($('#ap-new-pw')!.value, '');
  });

  test(`${who}: once accepted, the form closes and the confirmation shows`, async () => {
    await mount(had);
    opener()!.click();
    if (had) type('#ap-current', 'old one');
    type('#ap-new-pw', 'Plum kettle, orbit');
    await submit();
    assert.deepEqual(posts, [
      { url: '/api/account/password', body: { current: had ? 'old one' : undefined, password: 'Plum kettle, orbit' } },
    ]);
    assert.equal(fields(), 0);
    assert.equal(opener()!.textContent, 'Change password');
    assert.equal(document.activeElement, opener());
    assert.equal($('.ap-status')!.textContent, 'Password saved. Your other devices are signed out.');
  });

  test(`${who}: once refused, the form stays open with the message and what was typed`, async () => {
    await mount(had);
    answer = () => Promise.reject(new Error('Too easy to guess.'));
    opener()!.click();
    type('#ap-new-pw', 'Potluck2026!!');
    await submit();
    assert.equal($('form[data-ap="password"] .ap-error')!.textContent, 'Too easy to guess.');
    assert.equal($('#ap-new-pw')!.value, 'Potluck2026!!');
    assert.equal($<HTMLButtonElement>('form[data-ap="password"] button[type="submit"]')!.disabled, false);
  });
}

test('another action redraws the page: an open form stays as it was, a closed one stays closed', async () => {
  await mount(true);
  $('[data-ap="primary"]')!.click();
  await settle();
  assert.equal(fields(), 0);

  opener()!.click();
  type('#ap-current', 'old one');
  type('#ap-new-pw', 'plum');
  server = { ...server, emails: [{ email: 'jo2@x.test', primary: true }] };
  $('#ap-new-pw')!.focus();
  await page.refresh();
  assert.equal($('#ap-current')!.value, 'old one');
  assert.equal($('#ap-new-pw')!.value, 'plum');
  assert.equal(document.activeElement!.id, 'ap-new-pw');
  assert.equal($('[autocomplete="username"]')!.value, 'jo2@x.test');
  type('#ap-new-pw', 'plum kettle');
  assert.equal($('.ap-meter-text')!.textContent, '1 more character');
  assert.equal(el.querySelectorAll('.ap-meter').length, 1);
});

test('the account got a password elsewhere: the open form asks for the current one', async () => {
  await mount(false);
  opener()!.click();
  server = view(true);
  await page.refresh();
  assert.ok($('#ap-current'));
});

test('opening and closing the form keeps what is typed elsewhere in the page', async () => {
  await mount(true);
  $('#ap-new-email')!.value = 'new@x.te';
  opener()!.click();
  assert.equal($('#ap-new-email')!.value, 'new@x.te');
  $('[data-ap="cancel-password"]')!.click();
  assert.equal($('#ap-new-email')!.value, 'new@x.te');
});

test('a form cancelled before the server refuses it leaves no message in another section', async () => {
  await mount(true);
  let refuse: (e: Error) => void = () => {};
  answer = () => new Promise((_, no) => (refuse = no));
  opener()!.click();
  await submit();
  $('[data-ap="cancel-password"]')!.click();
  refuse(new Error('Wrong password.'));
  await settle();
  assert.equal(fields(), 0);
  assert.doesNotMatch(el.textContent!, /Wrong password/);
});

test('the last line says which version of the app the page runs, when its build wrote it', async () => {
  await mount(true);
  assert.equal(el.querySelector('.ap-version'), null);
  page.destroy();
  document.head.innerHTML = '<meta name="pwa-version" content="0123456789ab"><meta name="pwa-built" content="2026-12-30T17:05:00.000Z">';
  try {
    await mount(true);
    assert.match(el.querySelector('.ap')!.lastElementChild!.textContent!, /^Version of December 30, 2026.* \(0123456\)$/);
  } finally {
    document.head.innerHTML = '';
  }
});
