// « Manage the group », the same screen in every app of descaps.ca, drawn in the app's own look: the app gives the
// element, the route its server mounted manageApi() on (/api/groups/:gid/manage), the page's language and its CSS
// classes. It covers the group's name, its members (add, rename, email, manager, active, in memory, remove), couples,
// responsible parents and sub-groups. What is the app's own goes in sections the app adds (`sections`), in each
// member's row (`memberExtra`) and in a member's editor (`editorExtra`).
//
// The texts are descaps-common's (ui/locales/, keys manage.*); the server's refusals come in the person's language
// from the app's API, and show where the action was.
import type { LangChoice, Params } from '../i18n/index.ts';
import type { ManageView, ManageMemberView } from '../groups/types.ts';
import type { AccountPageClasses } from './accountPage.ts';
import { loadGroupTexts, groupText, type GroupTextKey } from './groupText.ts';
import { addAccountStyles } from './accountStyles.ts';
import { addGroupStyles } from './groupStyles.ts';
import { enableDrag, handle, onSort, renameHandle } from './drag.ts';
import {
  splitMembers,
  memberTags,
  editorChoices,
  memberChange,
  draftsOf,
  subgroupsBody,
  subgroupsChanged,
  memberById,
  type SubgroupDraft,
} from './groupManageLogic.ts';

export type { ManageView, ManageMemberView } from '../groups/types.ts';
export * from './groupManageLogic.ts';
export { loadGroupTexts, groupText } from './groupText.ts';

/** The app's classes: those of « My account », and `row` for a member's row. */
export type GroupManageClasses = AccountPageClasses & { row: string };

/** What a section of the app's own gets: the view, how to draw it again, how to call the API, the error line. */
export interface SectionContext {
  view: ManageView;
  refresh: () => Promise<void>;
  notify: (text: string, error?: boolean) => void;
}
/** A section of the app's own (e.g. Potluck: dish categories, the group's emails), after the shared ones. */
export interface GroupSection {
  /** A short id, for its element (gm-app-<id>). */
  id: string;
  /** Its HTML, escaped by the app; the section element (with the app's section class) wraps it. Empty: no section. */
  html: (view: ManageView) => string;
  /** Makes it work after each draw; may return what to undo before the next one. */
  bind?: (el: HTMLElement, ctx: SectionContext) => void | (() => void);
}

export interface GroupManageOptions {
  /** Where the app's server mounted manageApi(), e.g. '/api/groups/abc/manage'. */
  api: string;
  /** The page's language. */
  lang: LangChoice;
  classes?: Partial<GroupManageClasses>;
  /** Draw the page's title (h1). Default: true. */
  title?: boolean;
  /** How to call the API (the app's own helper). Default: fetch, JSON, { error } on failure. */
  request?: <T>(method: 'GET' | 'POST', url: string, body?: unknown) => Promise<T>;
  /** A short message after an action (the app's toast); `error` for a refusal with no error line of its own. */
  notify?: (text: string, error?: boolean) => void;
  /** Asks before a removal. Default: window.confirm. */
  confirm?: (text: string) => boolean | Promise<boolean>;
  /** Called after every change, with the new view (e.g. the group's name in the app's header). */
  onChange?: (view: ManageView) => void;
  /** The app's sections, after the shared ones (managers only, unless `everyone`). */
  sections?: (GroupSection & { everyone?: boolean })[];
  /** HTML of the app's own in a member's row (escaped by the app), e.g. buttons; bind them in `bindMembers`. */
  memberExtra?: (m: ManageMemberView, view: ManageView) => string;
  /** Makes the app's own in the members' rows work, after each draw. */
  bindMembers?: (el: HTMLElement, ctx: SectionContext) => void | (() => void);
  /** Fields of the app's own in a member's editor (null: adding someone), and how to read them into the body sent. */
  editorExtra?: {
    html: (m: ManageMemberView | null, view: ManageView) => string;
    read: (form: HTMLFormElement, m: ManageMemberView | null) => Record<string, unknown>;
  };
  /** What to say once a member is added (e.g. Potluck: « invitation sent »), from the answer. Default: « added ». */
  addedText?: (view: ManageView, name: string) => string | null;
}

let mounts = 0;
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

async function defaultRequest<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = (await res.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!res.ok) throw new Error(j?.error || j?.message || `HTTP ${res.status}`);
  return j as T;
}

/** Draws « Manage the group » in an element and makes it work. Returns how to draw it again or take it away. */
export async function mountGroupManager(
  el: HTMLElement,
  o: GroupManageOptions,
): Promise<{ refresh: () => Promise<void>; destroy: () => void; view: () => ManageView | null }> {
  addAccountStyles(el.ownerDocument);
  addGroupStyles(el.ownerDocument);
  await loadGroupTexts(o.lang);
  const text = (key: GroupTextKey, params: Params = {}): string => groupText(o.lang, key, params);
  const T = (key: GroupTextKey, params: Params = {}): string => esc(text(key, params));
  const c: GroupManageClasses = {
    section: '',
    title: '',
    heading: '',
    button: '',
    secondary: '',
    small: '',
    input: '',
    label: '',
    hint: '',
    error: '',
    notice: '',
    tag: '',
    row: '',
    ...o.classes,
  };
  const cls = (own: string, app: string): string => `class="${esc([own, app].filter(Boolean).join(' '))}"`;
  const request = o.request ?? defaultRequest;
  const url = (p: string): string => o.api.replace(/\/$/, '') + p;
  let view: ManageView | null = null,
    open: string | null = null,
    drafts: SubgroupDraft[] = [],
    unbind: (() => void)[] = [];
  // Each draft keeps its own key while it is edited, whatever its place: a move changes nothing else on the page.
  const keys = new WeakMap<SubgroupDraft, string>(),
    sortName = `gm-sub-${++mounts}`;
  let drafted = 0;
  const keyOf = (d: SubgroupDraft): string => {
    if (!keys.has(d)) keys.set(d, String(++drafted));
    return keys.get(d)!;
  };
  const draftAt = (key: string | undefined): SubgroupDraft | undefined => drafts.find(d => keyOf(d) === key);
  const subName = (d: SubgroupDraft): string => d.name.trim() || text('manage.subgroups.name');

  const status = (t: string, error = false): void => {
    if (o.notify) {
      o.notify(t, error);
      return;
    }
    const s = el.querySelector('.ap-status');
    if (s) s.textContent = t;
  };
  const ask = async (t: string): Promise<boolean> => (o.confirm ?? ((x: string) => confirm(x)))(t);
  const ctx = (): SectionContext => ({ view: view!, refresh, notify: status });

  const avatar = (m: ManageMemberView): string =>
    m.image
      ? `<img class="gm-av" src="${esc(m.image)}" alt="" width="32" height="32" loading="lazy">`
      : `<span class="gm-av" aria-hidden="true">${esc([...m.name.trim()][0]?.toUpperCase() ?? '?')}</span>`;

  const nameSection = (
    v: ManageView,
  ): string => `<section ${cls('ap-section', c.section)} aria-labelledby="gm-h-name"><h2 id="gm-h-name" ${cls('', c.heading)}>${T('manage.name.title')}</h2>
    <form data-gm="rename" novalidate><div class="ap-field"><label for="gm-name" ${cls('', c.label)}>${T('manage.name.label')}</label>
      <div class="ap-inline"><input id="gm-name" ${cls('', c.input)} type="text" maxlength="80" value="${esc(v.name)}" required>
      <button type="submit" ${cls('', c.button)}>${T('manage.name.save')}</button></div></div>
      <p ${cls('ap-error', c.error)} role="alert"></p></form></section>`;

  const editor = (m: ManageMemberView, v: ManageView): string => {
    const ch = editorChoices(m, v),
      id = (k: string) => `gm-${k}-${esc(m.id)}`;
    return `<form data-gm="member" data-id="${esc(m.id)}" class="gm-editor" novalidate autocomplete="off">
      <div class="gm-cols"><div class="ap-field"><label for="${id('n')}" ${cls('', c.label)}>${T('manage.member.name')}</label>
        <input id="${id('n')}" name="name" ${cls('', c.input)} type="text" maxlength="60" value="${esc(m.name)}" required></div>
       <div class="ap-field"><label for="${id('e')}" ${cls('', c.label)}>${T('manage.member.email')}</label>
        <input id="${id('e')}" name="email" ${cls('', c.input)} type="email" maxlength="200" value="${esc(m.email ?? '')}" placeholder="${T('manage.member.emailOptional')}"></div></div>
      <p ${cls('', c.hint)}>${T('manage.member.emailHint')}</p>
      <label class="gm-check"><input type="checkbox" name="admin"${m.admin ? ' checked' : ''}${ch.lockRole ? ' disabled' : ''}> <span>${T('manage.member.manager')}<small ${cls('', c.hint)}>${T('manage.member.managerHint')}${ch.lockRole ? ' ' + T('manage.member.ownerOnly') : ''}</small></span></label>
      <div class="ap-field"><label for="${id('p')}" ${cls('', c.label)}>${T('manage.member.partner')}</label>
        <select id="${id('p')}" name="partner" ${cls('', c.input)}><option value="">${T('manage.member.partnerNone')}</option>${ch.partners.map(x => `<option value="${esc(x.id)}"${x.id === m.partner ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <p ${cls('', c.hint)}>${T('manage.member.partnerHint')}</p></div>
      ${
        ch.parents.length
          ? `<fieldset class="gm-boxes"><legend ${cls('', c.label)}>${T('manage.member.parents')}</legend>
        <p ${cls('', c.hint)}>${T('manage.member.parentsHint')}</p>
        ${ch.parents.map(x => `<label class="gm-check"><input type="checkbox" name="parent" value="${esc(x.id)}"${m.parents.includes(x.id) ? ' checked' : ''}> <span>${esc(x.name)}</span></label>`).join('')}</fieldset>`
          : ''
      }
      ${
        m.memory
          ? `<p ${cls('', c.notice)}>${T('manage.member.memoryNote')}</p>`
          : `<label class="gm-check"><input type="checkbox" name="active"${m.active ? ' checked' : ''}${ch.lockActive ? ' disabled' : ''}> <span>${T('manage.member.active')}<small ${cls('', c.hint)}>${T('manage.member.activeHint')}</small></span></label>`
      }
      ${o.editorExtra ? o.editorExtra.html(m, v) : ''}
      <p ${cls('ap-error', c.error)} role="alert"></p>
      <div class="ap-inline"><button type="submit" ${cls('', c.button)}>${T('manage.save')}</button>
        <button type="button" ${cls('', c.secondary)} data-gm="close">${T('manage.cancel')}</button>
        ${
          m.memory
            ? `<button type="button" ${cls('', c.secondary)} data-gm="memory" data-id="${esc(m.id)}" data-on="0">${T('manage.member.unsetMemory')}</button>`
            : !m.active
              ? `<button type="button" ${cls('', c.secondary)} data-gm="memory" data-id="${esc(m.id)}" data-on="1">${T('manage.member.setMemory')}</button>`
              : ''
        }
        ${ch.removable ? `<button type="button" ${cls('', c.secondary)} data-gm="remove" data-id="${esc(m.id)}">${T('manage.member.remove')}</button>` : ''}</div>
    </form>`;
  };

  const row = (m: ManageMemberView, v: ManageView): string => `<li ${cls('gm-row', c.row)} data-member="${esc(m.id)}">
    <div class="gm-line">${avatar(m)}<b class="gm-name">${esc(m.name)}</b>
      ${v.admin ? `<button type="button" ${cls('', c.small)} data-gm="open" data-id="${esc(m.id)}" aria-expanded="${open === m.id}" aria-label="${T('manage.member.editLabel', { name: m.name })}">${T('manage.member.edit')}</button>` : ''}</div>
    <div class="gm-tags">${memberTags(m, v)
      .map(t => `<span ${cls('ap-tag', c.tag)}>${T(t.key, t.params)}</span>`)
      .join('')}
      ${v.admin && m.email ? `<span ${cls('', c.hint)}>${esc(m.email)}</span>` : ''}</div>
    ${o.memberExtra ? o.memberExtra(m, v) : ''}
    ${v.admin && open === m.id ? editor(m, v) : ''}</li>`;

  const membersSection = (v: ManageView): string => {
    const { active, former } = splitMembers(v);
    return `<section ${cls('ap-section', c.section)} aria-labelledby="gm-h-members"><h2 id="gm-h-members" ${cls('', c.heading)}>${T('manage.members.title', { n: active.length })}</h2>
      <p ${cls('', c.hint)}>${T(v.admin ? 'manage.members.hint' : 'manage.members.hintMember')}</p>
      <ul class="gm-list">${active.map(m => row(m, v)).join('')}</ul>
      ${
        v.admin
          ? `<form data-gm="add" novalidate autocomplete="off" class="gm-add"><h3 ${cls('', c.heading)}>${T('manage.add.title')}</h3>
        <div class="gm-cols"><div class="ap-field"><label for="gm-add-name" ${cls('', c.label)}>${T('manage.member.name')}</label>
          <input id="gm-add-name" name="name" ${cls('', c.input)} type="text" maxlength="60" required></div>
         <div class="ap-field"><label for="gm-add-email" ${cls('', c.label)}>${T('manage.member.email')}</label>
          <input id="gm-add-email" name="email" ${cls('', c.input)} type="email" maxlength="200" placeholder="${T('manage.member.emailOptional')}"></div></div>
        <p ${cls('', c.hint)}>${T('manage.add.hint')}</p>
        <label class="gm-check"><input type="checkbox" name="admin"> <span>${T('manage.member.manager')}</span></label>
        ${o.editorExtra ? o.editorExtra.html(null, v) : ''}
        <p ${cls('ap-error', c.error)} role="alert"></p>
        <button type="submit" ${cls('', c.button)}>${T('manage.add.button')}</button></form>`
          : ''
      }
      </section>
      ${
        former.length
          ? `<section ${cls('ap-section', c.section)} aria-labelledby="gm-h-former"><details${former.some(m => m.id === open) ? ' open' : ''}><summary><h2 id="gm-h-former" ${cls('gm-inline', c.heading)}>${T('manage.former.title', { n: former.length })}</h2></summary>
        <p ${cls('', c.hint)}>${T('manage.former.hint')}</p>
        <ul class="gm-list">${former.map(m => row(m, v)).join('')}</ul></details></section>`
          : ''
      }`;
  };

  const subgroupsSection = (v: ManageView): string => {
    const people = splitMembers(v).active;
    if (!v.admin)
      return v.families.length
        ? `<section ${cls('ap-section', c.section)} aria-labelledby="gm-h-sub"><h2 id="gm-h-sub" ${cls('', c.heading)}>${T('manage.subgroups.title')}</h2>
      <ul class="gm-list">${v.families
        .map(
          f =>
            `<li ${cls('gm-row', c.row)}><b>${esc(f.name)}</b> <span ${cls('', c.hint)}>${esc(
              f.members
                .map(id => memberById(v, id)?.name)
                .filter(Boolean)
                .join(', '),
            )}</span></li>`,
        )
        .join('')}</ul></section>`
        : '';
    const item = (d: SubgroupDraft): string => {
      const i = keyOf(d);
      return `<li ${cls('gm-row gm-sub', c.row)} data-key="${i}">
      <div class="ap-inline">${drafts.length > 1 ? handle(o.lang, subName(d)) : ''}<label class="ap-sr" for="gm-sub-${i}">${T('manage.subgroups.name')}</label>
        <input id="gm-sub-${i}" ${cls('', c.input)} type="text" maxlength="40" value="${esc(d.name)}" placeholder="${T('manage.subgroups.name')}" data-gm="sub-name" data-i="${i}">
        <button type="button" ${cls('', c.small)} data-gm="sub-delete" data-i="${i}">${T('manage.subgroups.delete')}</button></div>
      <fieldset class="gm-boxes"><legend class="ap-sr">${T('manage.subgroups.membersOf', { name: d.name })}</legend>
        ${people.map(m => `<label class="gm-check"><input type="checkbox" data-gm="sub-member" data-i="${i}" value="${esc(m.id)}"${d.members.includes(m.id) ? ' checked' : ''}> <span>${esc(m.name)}</span></label>`).join('')}</fieldset></li>`;
    };
    return `<section ${cls('ap-section', c.section)} aria-labelledby="gm-h-sub"><h2 id="gm-h-sub" ${cls('', c.heading)}>${T('manage.subgroups.title')}</h2>
      <p ${cls('', c.hint)}>${T('manage.subgroups.hint')}</p>
      ${drafts.length ? `<ul class="gm-list" data-sort="${sortName}">${drafts.map(item).join('')}</ul>` : `<p ${cls('', c.hint)}>${T('manage.subgroups.none')}</p>`}
      <p ${cls('ap-error', c.error)} role="alert" data-gm-err="sub"></p>
      <div class="ap-inline"><button type="button" ${cls('', c.secondary)} data-gm="sub-add">${T('manage.subgroups.add')}</button>
        <button type="button" ${cls('', c.button)} data-gm="sub-save"${subgroupsChanged(drafts, v) ? '' : ' disabled'}>${T('manage.subgroups.save')}</button></div></section>`;
  };

  function focusKey(): { id?: string; gm?: string; target?: string } | null {
    const a = el.ownerDocument.activeElement as HTMLElement | null;
    if (!a || !el.contains(a)) return null;
    return { id: a.id || undefined, gm: a.dataset.gm, target: a.dataset.id ?? a.dataset.i };
  }
  function restoreFocus(k: ReturnType<typeof focusKey>): void {
    if (!k) return;
    const same =
      (k.id && el.ownerDocument.getElementById(k.id)) ||
      (k.gm &&
        [...el.querySelectorAll<HTMLElement>(`[data-gm="${CSS.escape(k.gm)}"]`)].find(b => (b.dataset.id ?? b.dataset.i) === k.target));
    if (same) (same as HTMLElement).focus();
  }

  function draw(): void {
    const v = view!,
      focused = focusKey();
    for (const u of unbind) u();
    unbind = [];
    const apps = (o.sections ?? [])
      .filter(s => v.admin || s.everyone)
      .map(s => ({ s, html: s.html(v) }))
      .filter(x => x.html);
    el.innerHTML = `<div class="ap gm">${o.title === false ? '' : `<h1 ${cls('', c.title)}>${T('manage.title')}</h1>`}
      <p class="ap-status" role="status" aria-live="polite"></p>
      ${v.admin ? nameSection(v) : ''}${membersSection(v)}${subgroupsSection(v)}
      ${apps.map(({ s, html }) => `<section id="gm-app-${esc(s.id)}" ${cls('ap-section gm-app', c.section)}>${html}</section>`).join('')}</div>`;
    for (const { s } of apps) {
      const box = el.querySelector<HTMLElement>(`#gm-app-${CSS.escape(s.id)}`);
      const u = box && s.bind?.(box, ctx());
      if (u) unbind.push(u);
    }
    const u = o.bindMembers?.(el, ctx());
    if (u) unbind.push(u);
    restoreFocus(focused);
  }
  const show = (v: ManageView, message?: string, keepDrafts = false): void => {
    view = v;
    if (!keepDrafts) drafts = draftsOf(v);
    if (open && !memberById(v, open)) open = null;
    draw();
    if (message) status(message);
    o.onChange?.(v);
  };

  async function act(from: Element, run: () => Promise<void>, errorLine?: Element | null): Promise<void> {
    let err = (errorLine ?? null) as HTMLElement | null;
    for (let at = from.closest('form, li, section'); !err && at; at = at.parentElement?.closest('form, li, section') ?? null)
      err = at.querySelector<HTMLElement>('.ap-error');
    const button = from instanceof HTMLButtonElement ? from : from.querySelector<HTMLButtonElement>('button[type=submit]');
    if (button) button.disabled = true;
    if (err) err.textContent = '';
    try {
      await run();
    } catch (e) {
      const line = from.isConnected ? err : null;
      if (line) line.textContent = (e as Error).message;
      else status((e as Error).message, true);
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }
  const post = (p: string, body: unknown = {}): Promise<ManageView> => request<ManageView>('POST', url(p), body);
  const memberUrl = (id: string, rest = ''): string => `/members/${encodeURIComponent(id)}${rest}`;
  const nameOf = (id: string | undefined): string => memberById(view!, id)?.name ?? '';

  const onClick = (e: Event): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button[data-gm]');
    if (!b || !el.contains(b) || !view) return;
    const id = b.dataset.id;
    const subErr = () => el.querySelector('[data-gm-err="sub"]');
    switch (b.dataset.gm) {
      case 'open':
        open = open === id ? null : id!;
        draw();
        el.querySelector<HTMLInputElement>(`form[data-gm="member"] input[name="name"]`)?.focus();
        break;
      case 'close': {
        const was = open;
        open = null;
        draw();
        el.querySelector<HTMLElement>(`[data-gm="open"][data-id="${CSS.escape(was ?? '')}"]`)?.focus();
        break;
      }
      case 'remove':
        void act(b, async () => {
          const name = nameOf(id);
          if (!(await ask(text('manage.member.removeConfirm', { name })))) return;
          const v = await post(memberUrl(id!, '/remove'));
          open = null;
          show(v, text(v.kept ? 'manage.member.removedKept' : 'manage.member.removed', { name }));
        });
        break;
      case 'memory':
        void act(b, async () => {
          const name = nameOf(id),
            on = b.dataset.on === '1';
          if (!(await ask(text(on ? 'manage.member.memoryConfirm' : 'manage.member.unmemoryConfirm', { name })))) return;
          show(await post(memberUrl(id!), { memory: on }), text('manage.saved'));
        });
        break;
      case 'sub-add':
        drafts.push({ id: '', name: '', members: [] });
        draw();
        [...el.querySelectorAll<HTMLInputElement>('[data-gm="sub-name"]')].at(-1)?.focus();
        break;
      case 'sub-delete':
        drafts = drafts.filter(d => keyOf(d) !== b.dataset.i);
        draw();
        el.querySelector<HTMLElement>('#gm-h-sub')?.focus();
        break;
      case 'sub-save':
        void act(
          b,
          async () => {
            show(await post('/families', subgroupsBody(drafts, view!)), text('manage.subgroups.saved'));
          },
          subErr(),
        );
        break;
    }
  };
  const onInput = (e: Event): void => {
    const x = e.target as HTMLInputElement;
    if (!el.contains(x) || !view) return;
    const d = draftAt(x.dataset.i);
    if (x.dataset.gm === 'sub-name' && d) {
      d.name = x.value;
      const g = x.closest('li')?.querySelector('.grip');
      if (g) renameHandle(g, o.lang, subName(d));
    } else if (x.dataset.gm === 'sub-member' && d)
      d.members = x.checked ? [...new Set([...d.members, x.value])] : d.members.filter(m => m !== x.value);
    else return;
    saveable();
  };
  /** « Save the sub-groups » waits for a change. */
  const saveable = (): void => {
    const save = el.querySelector<HTMLButtonElement>('[data-gm="sub-save"]');
    if (save) save.disabled = !subgroupsChanged(drafts, view!);
  };
  const onSubmit = (e: Event): void => {
    const f = (e.target as Element).closest<HTMLFormElement>('form[data-gm]');
    if (!f || !el.contains(f) || !view) return;
    e.preventDefault();
    const field = (n: string) => f.querySelector<HTMLInputElement>(`[name="${n}"]`);
    switch (f.dataset.gm) {
      case 'rename':
        void act(f, async () => {
          show(await post('/name', { name: f.querySelector<HTMLInputElement>('#gm-name')!.value }), text('manage.name.saved'), true);
        });
        break;
      case 'add':
        void act(f, async () => {
          const name = field('name')!.value.trim();
          const v = await post('/members', {
            name,
            email: field('email')!.value.trim() || null,
            admin: field('admin')!.checked,
            ...o.editorExtra?.read(f, null),
          });
          show(v, o.addedText?.(v, name) ?? text('manage.add.done', { name }), true);
          el.querySelector<HTMLInputElement>('#gm-add-name')?.focus();
        });
        break;
      case 'member':
        void act(f, async () => {
          const m = memberById(view!, f.dataset.id)!;
          const box = (n: string) => {
            const i = field(n);
            return i && !i.disabled ? i.checked : undefined;
          };
          const body = memberChange(m, {
            name: field('name')!.value,
            email: field('email')!.value,
            admin: box('admin'),
            active: box('active'),
            partner: f.querySelector<HTMLSelectElement>('[name="partner"]')!.value,
            parents: [...f.querySelectorAll<HTMLInputElement>('[name="parent"]:checked')].map(x => x.value),
          });
          const v = await post(memberUrl(m.id), { ...body, ...o.editorExtra?.read(f, m) });
          open = null;
          show(v, text('manage.saved'), true);
          el.querySelector<HTMLElement>(`[data-gm="open"][data-id="${CSS.escape(m.id)}"]`)?.focus();
        });
        break;
    }
  };
  enableDrag(el.ownerDocument);
  const offSort = onSort(sortName, order => {
    drafts = order.map(k => draftAt(k)!);
    saveable();
  });
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onInput);
  el.addEventListener('submit', onSubmit);

  const refresh = async (): Promise<void> => {
    show(await request<ManageView>('GET', url('')));
  };
  await refresh();
  return {
    refresh,
    view: () => view,
    destroy: () => {
      for (const u of unbind) u();
      offSort();
      el.removeEventListener('click', onClick);
      el.removeEventListener('input', onInput);
      el.removeEventListener('change', onInput);
      el.removeEventListener('submit', onSubmit);
      el.innerHTML = '';
    },
  };
}
