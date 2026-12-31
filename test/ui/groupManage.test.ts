// « Manage the group », in a simulated page: its sub-groups are put in order with their handles, and what is being typed,
// there or elsewhere on the screen, survives a move.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import type { ManageView } from '../../groups/types.ts';
import { mountGroupManager } from '../../ui/groupManage.ts';

const win = new Window({ url: 'https://app.test/' });
Object.assign(globalThis, {
  document: win.document,
  CSS: win.CSS,
  CSSStyleSheet: win.CSSStyleSheet,
  HTMLButtonElement: win.HTMLButtonElement,
});
const settle = () => new Promise(r => setTimeout(r, 30));
const member = (id: string, name: string, admin = false) => ({
  id,
  name,
  admin,
  owner: admin,
  active: true,
  memory: false,
  canLogin: true,
  partner: null,
  parents: [],
  families: [],
});

async function mount() {
  let view = {
    id: 'G',
    name: 'Family',
    admin: true,
    me: 'ann',
    members: [member('ann', 'Ann', true), member('bob', 'Bob')],
    families: ['Reds', 'Blues', 'Greens'].map((name, i) => ({ id: `f${i}`, name, members: [] as string[] })),
  } as unknown as ManageView;
  const posts: { families: { id?: string; name: string; members: string[] }[] }[] = [];
  const el = document.createElement('div');
  document.body.replaceChildren(el);
  const page = await mountGroupManager(el, {
    api: '/api/groups/G/manage',
    lang: 'en',
    request: async <R>(method: string, _url: string, body?: unknown) => {
      if (method === 'POST') {
        const b = body as (typeof posts)[number];
        posts.push(b);
        view = { ...view, families: b.families.map((f, i) => ({ ...f, id: f.id ?? `new${i}` })) } as ManageView;
      }
      return view as R;
    },
  });
  const $$ = (s: string): HTMLInputElement[] => [...el.querySelectorAll<HTMLInputElement>(s)];
  const $ = (s: string): HTMLInputElement => $$(s)[0]!;
  const names = () => $$('[data-gm="sub-name"]').map(i => i.value);
  const type = (i: HTMLInputElement, value: string): void => {
    i.value = value;
    i.dispatchEvent(new win.Event('input', { bubbles: true }) as unknown as Event);
  };
  const press = (key: string): void => {
    document.activeElement!.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }) as unknown as Event);
  };
  return { el, page, posts, $, $$, names, type, press };
}

test('a sub-group has a handle, and no arrows', async () => {
  const { el, $$ } = await mount();
  assert.deepEqual(
    $$('.gm-sub .grip').map(g => g.getAttribute('aria-label')),
    ['Move Reds', 'Move Blues', 'Move Greens'],
  );
  assert.doesNotMatch(el.innerHTML, /[↑↓]/);
});

test('the last to the top: everything typed stays, and the new order is saved', async () => {
  const { $, $$, names, type, press, posts } = await mount();
  const save = () => $('[data-gm="sub-save"]');
  assert.equal(save().disabled, true);
  type($('#gm-add-name'), 'Someone being added');
  $('[data-gm="sub-add"]').click();
  assert.equal($$('.gm-sub .grip')[3]!.getAttribute('aria-label'), 'Move Sub-group name', 'nothing typed yet');
  type($$('[data-gm="sub-name"]')[3]!, 'Yellows');
  assert.equal($$('.gm-sub .grip')[3]!.getAttribute('aria-label'), 'Move Yellows');
  type($$('[data-gm="sub-name"]')[0]!, 'Crimsons');
  const box = $$('.gm-sub')[3]!.querySelector<HTMLInputElement>('input[value="bob"]')!;
  box.click();
  type($('#gm-add-name'), 'Someone being added');
  $$('.gm-sub .grip')[3]!.focus();
  press('Home');
  await settle();
  assert.deepEqual(names(), ['Yellows', 'Crimsons', 'Blues', 'Greens']);
  assert.equal(document.activeElement, $$('.gm-sub .grip')[0]);
  assert.equal($('#gm-add-name').value, 'Someone being added');
  assert.equal(box.checked, true);
  // Typing and deleting go to the right one, once moved.
  type($$('[data-gm="sub-name"]')[1]!, 'Scarlets');
  $$('[data-gm="sub-delete"]')[2]!.click();
  assert.deepEqual(names(), ['Yellows', 'Scarlets', 'Greens']);
  save().click();
  await settle();
  assert.deepEqual(posts, [
    {
      families: [
        { name: 'Yellows', members: ['bob'] },
        { id: 'f0', name: 'Scarlets', members: [] },
        { id: 'f2', name: 'Greens', members: [] },
      ],
    },
  ]);
  assert.deepEqual(names(), ['Yellows', 'Scarlets', 'Greens']);
  assert.equal(save().disabled, true);
});

test('moved and put back, there is nothing to save; one alone has no handle', async () => {
  const { $, $$, press } = await mount();
  $$('.gm-sub .grip')[0]!.focus();
  press('ArrowDown');
  await settle();
  assert.equal($('[data-gm="sub-save"]').disabled, false);
  press('ArrowUp');
  await settle();
  assert.equal($('[data-gm="sub-save"]').disabled, true);
  $('[data-gm="sub-delete"]').click();
  $('[data-gm="sub-delete"]').click();
  assert.equal($$('.gm-sub').length, 1);
  assert.equal($$('.gm-sub .grip').length, 0);
});
