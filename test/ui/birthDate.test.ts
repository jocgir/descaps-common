// « My account »'s date of birth, in a simulated page: kept, changed, erased, refused, and absent when the server has none.
import { test } from 'node:test';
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
const settle = () => new Promise(r => setTimeout(r, 5));

async function mount(birthDate: string | null | undefined) {
  let view = {
    app: 'pissenlit',
    emails: [{ email: 'jo@x.test', primary: true }],
    pending: [],
    needsEmail: false,
    password: false,
    passkeys: [],
    images: [],
    maxImages: 6,
    ...(birthDate === undefined ? {} : { birthDate }),
  } as unknown as AccountPageView;
  const posts: unknown[] = [];
  const el = document.createElement('div');
  document.body.replaceChildren(el);
  await mountAccountPage(el, {
    api: '/api/account',
    lang: 'en',
    request: async <R>(method: string, url: string, body?: unknown) => {
      if (method === 'POST') {
        posts.push([url, body]);
        const { date } = body as { date: string | null };
        if (date === '') throw new Error('Not valid');
        view = { ...view, birthDate: date };
      }
      return view as R;
    },
  });
  const $ = <E extends HTMLElement = HTMLInputElement>(s: string): E | null => el.querySelector<E>(s);
  return { $, posts };
}

test('a date is kept, then erased; the page says it is private', async () => {
  const { $, posts } = await mount(null);
  assert.match($('section[aria-labelledby="ap-h-birth"]')!.textContent!, /Optional.*private/s);
  assert.equal($('[data-ap="erase-birth"]'), null, 'nothing to erase yet');
  $('#ap-birth')!.value = '1971-03-09';
  $('#ap-birth-save')!.click();
  await settle();
  assert.equal($('#ap-birth')!.value, '1971-03-09');
  assert.equal($('.ap-status')!.textContent, 'Date of birth saved');
  $('[data-ap="erase-birth"]')!.click();
  await settle();
  assert.equal($('#ap-birth')!.value, '');
  assert.deepEqual(posts, [
    ['/api/account/birth-date', { date: '1971-03-09' }],
    ['/api/account/birth-date', { date: null }],
  ]);
});

test('an unfinished date is refused beside the field, and never erases the one kept', async () => {
  const { $ } = await mount('1971-03-09');
  $('#ap-birth')!.value = '';
  $('#ap-birth-save')!.click();
  await settle();
  assert.equal($('form[data-ap="birth"] .ap-error')!.textContent, 'Not valid');
  assert.ok($('[data-ap="erase-birth"]'), 'still kept');
});

test('a server without the column: the section is not there', async () => {
  const { $ } = await mount(undefined);
  assert.equal($('#ap-birth'), null);
  assert.ok($('#ap-h-emails'));
});
