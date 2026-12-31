// « My account », the same page in every app of descaps.ca, drawn in the app's own look: the app gives the element,
// the route its server mounted accountApi() on, the page's language and its CSS classes (buttons, cards, fields…).
// It covers the account's addresses (add and confirm by a code, make primary, remove), its password (set or change,
// with the strength hint; the form is in the page only once asked for), its passkeys (add, rename, remove), its date of birth (optional, private), its language (the app's language menu), its
// images (up to 6, made 256-pixel WebP in the browser; one default; « the image used here » for this app) and « Sign
// out of all my devices ». Its last line says which version of the app the page runs.
//
// The texts are descaps-common's (ui/locales/), so every app says the same thing; the server's refusals come in the
// person's language from the app's API, and show where the action was.
import { LANG_CHOICES, formatDate, langOf, type LangChoice } from '../i18n/index.ts';
import { descapsApps } from '../apps/index.ts';
import type { AccountPageView, AddedPasskey, PasskeyCreation } from '../accounts/pageTypes.ts';
import { langPicker } from './langPicker.ts';
import { accountText, loadAccountTexts, type AccountTextKey } from './accountText.ts';
import { bindPasswordHint } from './passwordHint.ts';
import { resizeImage } from './resizeImage.ts';
import { type PasskeyError, deviceName, forgetPasskey, makePasskey, namePasskeys, passkeysWork } from './passkey.ts';
import { addAccountStyles } from './accountStyles.ts';
import { appVersion } from './version.ts';
import type { Params } from '../i18n/index.ts';

export type { AccountPageView } from '../accounts/pageTypes.ts';

/** The app's own classes for the page's parts (each one optional; the page's own ap-* classes stay). */
export interface AccountPageClasses {
  /** Each section (a card). */
  section: string;
  /** The page's title (h1) and the sections' titles (h2). */
  title: string;
  heading: string;
  /** Buttons: the main one of a form, a secondary one, a small one in a list. */
  button: string;
  secondary: string;
  small: string;
  /** Text fields and their labels. */
  input: string;
  label: string;
  /** A short explanation, an error line, a notice (an address to add first). */
  hint: string;
  error: string;
  notice: string;
  /** A tag (« Primary », « Default »). */
  tag: string;
}

export interface AccountPageOptions {
  /** Where the app's server mounted accountApi(), e.g. '/api/account'. */
  api: string;
  /** The page's language. */
  lang: LangChoice;
  /** The app's classes, for its look. */
  classes?: Partial<AccountPageClasses>;
  /** Draw the page's title (h1). Default: true. */
  title?: boolean;
  /** How to call the API (the app's own helper: its headers, its errors). Default: fetch, JSON, { error } on failure. */
  request?: <T>(method: 'GET' | 'POST', url: string, body?: unknown) => Promise<T>;
  /** A short message after an action (the app's toast); `error` for a refusal with no error line of its own. Default: a status line in the page. */
  notify?: (text: string, error?: boolean) => void;
  /** Called after every change, with the new view (e.g. to read the session again: primary address, image). */
  onChange?: (view: AccountPageView) => void;
  /** Called once signed out of every device (e.g. back to the home page). */
  onSignedOut?: () => void;
  /** Asks before a removal or signing out everywhere. Default: window.confirm. */
  confirm?: (text: string) => boolean | Promise<boolean>;
}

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

/** Draws « My account » in an element and makes it work. Returns how to draw it again or take it away. */
export async function mountAccountPage(
  el: HTMLElement,
  o: AccountPageOptions,
): Promise<{ refresh: () => Promise<void>; destroy: () => void }> {
  addAccountStyles(el.ownerDocument);
  await loadAccountTexts(o.lang);
  const T = (key: AccountTextKey, params: Params = {}): string => esc(accountText(o.lang, key, params));
  const c: AccountPageClasses = {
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
    ...o.classes,
  };
  const cls = (own: string, app: string): string => `class="${esc([own, app].filter(Boolean).join(' '))}"`;
  const request = o.request ?? defaultRequest;
  const url = (p: string): string => o.api.replace(/\/$/, '') + p;
  const devCodes = new Map<string, string>();
  let view: AccountPageView | null = null;
  /** This app's name, in the page's language. */
  const appName = (): string => descapsApps(langOf(o.lang)).find(a => a.id === view?.app)?.name ?? '';
  /** The password form while it is open, the same element through the page's redraws (what is typed in it stays). */
  let passwordForm: HTMLFormElement | null = null;
  let unbindHint: (() => void) | null = null;
  /** The passkey being renamed, with what is typed, through the page's redraws. */
  let naming: { id: string; value: string } | null = null;
  /** What to know before making a passkey is shown, with the button that makes it. */
  let adding = false;
  /** The passkeys added from this page: whether each is synced is known when it is made. */
  const added = new Map<string, AddedPasskey['synced']>();

  const status = (text: string, error = false): void => {
    if (o.notify) {
      o.notify(text, error);
      return;
    }
    const s = el.querySelector('.ap-status');
    if (s) s.textContent = text;
  };
  const ask = async (text: string): Promise<boolean> => (o.confirm ?? ((t: string) => confirm(t)))(text);

  const emailsSection = (v: AccountPageView): string => {
    const confirmed = v.emails
      .map(
        e =>
          `<li ${cls('ap-row', '')}><span class="ap-addr">${esc(e.email)}</span>` +
          (e.primary
            ? `<span ${cls('ap-tag', c.tag)}>${T('emails.primary')}</span>`
            : `<button type="button" ${cls('', c.small)} data-ap="primary" data-email="${esc(e.email)}">${T('emails.makePrimary')}</button>` +
              `<button type="button" ${cls('', c.small)} data-ap="remove-email" data-email="${esc(e.email)}" aria-label="${T('emails.removeLabel', { email: e.email })}">${T('emails.remove')}</button>`) +
          '</li>',
      )
      .join('');
    const pending = v.pending
      .map(
        (
          p,
          i,
        ) => `<li ${cls('ap-row', '')}><span class="ap-addr">${esc(p)}</span><span ${cls('ap-tag', c.tag)}>${T('emails.pending')}</span>
      <form ${cls('ap-inline', '')} data-ap="confirm" data-email="${esc(p)}" style="flex-basis:100%">
        <label class="ap-sr" for="ap-code-${i}">${T('emails.codeFor', { email: p })}</label>
        <input id="ap-code-${i}" ${cls('', c.input)} type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9 ]{6,7}" placeholder="${T('emails.code')}" required>
        <button type="submit" ${cls('', c.small)}>${T('emails.confirm')}</button></form>
      ${devCodes.has(p) ? `<p ${cls('', c.hint)} style="flex-basis:100%">${T('emails.devCode', { code: devCodes.get(p)! })}</p>` : ''}
      <p ${cls('ap-error', c.error)} role="alert" style="flex-basis:100%"></p></li>`,
      )
      .join('');
    return `<section ${cls('ap-section', c.section)} aria-labelledby="ap-h-emails"><h2 id="ap-h-emails" ${cls('', c.heading)}>${T('emails.title')}</h2>
      ${v.needsEmail ? `<p ${cls('', c.notice)} role="status">${T('emails.needsEmail')}</p>` : ''}
      <p ${cls('', c.hint)}>${T('emails.hint')}</p>
      <ul class="ap-list">${confirmed}${pending}</ul><p ${cls('ap-error', c.error)} role="alert" data-ap-err="emails"></p>
      <form data-ap="add-email" novalidate><div class="ap-field"><label for="ap-new-email" ${cls('', c.label)}>${T('emails.add')}</label>
        <div class="ap-inline"><input id="ap-new-email" ${cls('', c.input)} type="email" autocomplete="email" maxlength="200" required>
        <button type="submit" ${cls('', c.button)}>${T('emails.addButton')}</button></div></div>
        <p ${cls('ap-error', c.error)} role="alert"></p></form></section>`;
  };

  // Password managers offer to fill any password field they find, even a hidden one: the form is only put in the page
  // once its button is pressed (openPassword), and taken out of it when it closes.
  const passwordSection = (
    v: AccountPageView,
  ): string => `<section ${cls('ap-section', c.section)} aria-labelledby="ap-h-pw"><h2 id="ap-h-pw" ${cls('', c.heading)}>${T('password.title')}</h2>
    <p ${cls('', c.hint)}>${T(v.password ? 'password.on' : 'password.off')}</p>
    <div class="ap-password">${passwordButton(v)}</div></section>`;
  const passwordButton = (v: AccountPageView): string =>
    `<button type="button" ${cls('', c.secondary)} data-ap="open-password">${T(v.password ? 'password.change' : 'password.choose')}</button>`;
  const passwordFields = (v: AccountPageView): string => `<form data-ap="password" novalidate>
      <input type="email" autocomplete="username" value="${esc(v.emails[0]?.email ?? '')}" hidden>
      ${
        v.password
          ? `<div class="ap-field"><label for="ap-current" ${cls('', c.label)}>${T('password.current')}</label>
        <input id="ap-current" ${cls('', c.input)} type="password" autocomplete="current-password" maxlength="${v.passwordMax}" required></div>`
          : ''
      }
      <div class="ap-field"><label for="ap-new-pw" ${cls('', c.label)}>${T('password.new')}</label>
        <input id="ap-new-pw" ${cls('', c.input)} type="password" autocomplete="new-password" minlength="${v.passwordMin}" maxlength="${v.passwordMax}" required>
        <p ${cls('', c.hint)}>${T('password.hint', { min: v.passwordMin })}</p></div>
      <div class="ap-inline"><button type="submit" ${cls('', c.button)}>${T(v.password ? 'password.change' : 'password.set')}</button>
        <button type="button" ${cls('', c.secondary)} data-ap="cancel-password">${T('manage.cancel')}</button></div>
      <p ${cls('ap-error', c.error)} role="alert"></p></form>`;

  /** Puts the password form in the place of its button. Only this part of the page changes. */
  function openPassword(v: AccountPageView): void {
    forgetPassword();
    const slot = el.querySelector('.ap-password')!;
    slot.innerHTML = passwordFields(v);
    passwordForm = slot.querySelector('form')!;
    unbindHint = bindPasswordHint(passwordForm.querySelector<HTMLInputElement>('#ap-new-pw')!, {
      lang: o.lang,
      emails: () => view?.emails.map(e => e.email) ?? [],
    });
  }
  /** The form is closed: the next drawing shows its button. */
  function forgetPassword(): void {
    unbindHint?.();
    unbindHint = null;
    passwordForm = null;
  }
  /** After a redraw, puts the open form back as it was; a new one if the account got or lost its password meanwhile. */
  function keepPassword(v: AccountPageView): void {
    if (!passwordForm) return;
    if (!!passwordForm.querySelector('#ap-current') !== v.password) {
      openPassword(v);
      return;
    }
    passwordForm.querySelector<HTMLInputElement>('[autocomplete="username"]')!.value = v.emails[0]?.email ?? '';
    el.querySelector('.ap-password')!.replaceChildren(passwordForm);
  }

  /** The passkeys, where there are some or one can be added. A new name is asked for in place. */
  const passkeysSection = (v: AccountPageView): string => {
    const keys = v.passkeys ?? [],
      canAdd = v.passkeysHere && passkeysWork();
    if (!keys.length && !canAdd) return '';
    const label = v.passkeyIdentity?.label,
      garden = v.app === 'pissenlit'; // its locked categories have a passkey of their own
    const nameForm = (): string => `<form ${cls('ap-inline', '')} data-ap="name-passkey" novalidate style="flex-basis:100%">
        <label class="ap-sr" for="ap-passkey-name">${T('passkeys.name')}</label>
        <input id="ap-passkey-name" data-id="${esc(naming!.id)}" ${cls('', c.input)} type="text" autocomplete="off" maxlength="60" placeholder="${T('passkeys.name')}" value="${esc(naming!.value)}" required>
        <button type="submit" ${cls('', c.button)}>${T('manage.save')}</button>
        <button type="button" ${cls('', c.secondary)} data-ap="cancel-passkey">${T('manage.cancel')}</button></form>`;
    const syncLine = (id: string): string => {
      const synced = added.get(id);
      return synced == null ? '' : `<span ${cls('ap-when', c.hint)}>${T(synced ? 'passkeys.synced' : 'passkeys.notSynced')}</span>`;
    };
    const rows = keys
      .map(
        k => `<li ${cls('ap-row', '')}>${
          naming?.id === k.id
            ? nameForm()
            : `<span class="ap-addr">${esc(k.name)}</span>
        <button type="button" ${cls('', c.small)} data-ap="rename-passkey" data-id="${esc(k.id)}" aria-label="${T('passkeys.renameLabel', { name: k.name })}">${T('passkeys.rename')}</button>
        <button type="button" ${cls('', c.small)} data-ap="remove-passkey" data-id="${esc(k.id)}" aria-label="${T('passkeys.removeLabel', { name: k.name })}">${T('passkeys.remove')}</button>`
        }
        <span ${cls('ap-when', c.hint)}>${T('passkeys.addedOn', { date: formatDate(o.lang, k.created) })} · ${k.used ? T('passkeys.usedOn', { date: formatDate(o.lang, k.used) }) : T('passkeys.neverUsed')}</span>${syncLine(k.id)}</li>`,
      )
      .join('');
    const add = !canAdd
      ? `<p ${cls('', c.hint)}>${T('passkeys.notHere')}</p>`
      : keys.length >= v.maxPasskeys
        ? `<p ${cls('', c.hint)}>${T('passkeys.full', { max: v.maxPasskeys })}</p>`
        : adding
          ? `<div class="ap-before" role="group" aria-labelledby="ap-before-title"><p id="ap-before-title" tabindex="-1" ${cls('', c.hint)}>${T('passkeys.before', { name: label ?? 'DesCaps' })}</p>
        <p class="ap-inline"><button type="button" ${cls('', c.button)} data-ap="make-passkey">${T('passkeys.create')}</button>
        <button type="button" ${cls('', c.secondary)} data-ap="cancel-passkey">${T('manage.cancel')}</button></p></div>`
          : `<button type="button" ${cls('', c.secondary)} data-ap="add-passkey">${T('passkeys.add')}</button>`;
    return `<section ${cls('ap-section', c.section)} aria-labelledby="ap-h-passkeys"><h2 id="ap-h-passkeys" ${cls('', c.heading)}>${T('passkeys.title')}</h2>
      <p ${cls('', c.hint)}>${T('passkeys.hint')}</p>
      ${garden ? `<p ${cls('', c.hint)}>${T('passkeys.garden')}</p>` : ''}
      ${keys.length ? `<ul class="ap-list">${rows}</ul>` : `<p ${cls('', c.hint)}>${T('passkeys.none')}</p>`}
      ${keys.length && label && !adding ? `<details class="ap-which"><summary>${T('passkeys.which')}</summary><p ${cls('', c.hint)}>${T('passkeys.whichHelp', { name: label })}${garden ? ' ' + T('passkeys.whichGarden') : ''}</p></details>` : ''}
      <p ${cls('ap-error', c.error)} role="alert" data-ap-err="passkeys"></p>${add}</section>`;
  };
  /** Opens (or closes, null) the name's form, and puts the focus where it goes on. */
  function name(next: typeof naming): void {
    const last = naming;
    naming = next;
    adding = false;
    draw(view!);
    const field = el.querySelector<HTMLInputElement>('#ap-passkey-name');
    if (field) {
      field.focus();
      field.select();
    } else focusPasskey(last?.id ?? null);
  }
  /** Shows (or not) what to know before a passkey is made. */
  function prepare(on: boolean): void {
    naming = null;
    adding = on;
    draw(view!);
    if (on) el.querySelector<HTMLElement>('#ap-before-title')?.focus();
    else focusPasskey(null);
  }
  function focusPasskey(id: string | null): void {
    el.querySelector<HTMLElement>(id ? `[data-ap="rename-passkey"][data-id="${CSS.escape(id)}"]` : '[data-ap="add-passkey"]')?.focus();
  }

  /** This device's day, YYYY-MM-DD: the date field goes no further. The server decides. */
  const today = (): string => {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  };
  /** The date of birth, unless the server's database cannot keep one yet. */
  const birthSection = (v: AccountPageView): string =>
    v.birthDate === undefined
      ? ''
      : `<section ${cls('ap-section', c.section)} aria-labelledby="ap-h-birth"><h2 id="ap-h-birth" ${cls('', c.heading)}>${T('birth.title')}</h2>
    <p ${cls('', c.hint)}>${T('birth.hint')}</p>
    <p ${cls('', c.hint)}>${T('birth.private')}</p>
    <form data-ap="birth" novalidate><div class="ap-field"><div class="ap-inline"><label class="ap-sr" for="ap-birth">${T('birth.title')}</label>
      <input id="ap-birth" ${cls('', c.input)} type="date" autocomplete="bday" min="1900-01-01" max="${today()}" value="${esc(v.birthDate)}" required>
      <button type="submit" id="ap-birth-save" ${cls('', c.button)}>${T('manage.save')}</button>
      ${v.birthDate ? `<button type="button" ${cls('', c.secondary)} data-ap="erase-birth">${T('birth.erase')}</button>` : ''}</div></div>
      <p ${cls('ap-error', c.error)} role="alert"></p></form></section>`;

  const langSection =
    (): string => `<section ${cls('ap-section', c.section)} aria-labelledby="ap-h-lang"><h2 id="ap-h-lang" ${cls('', c.heading)}>${T('lang.title')}</h2>
    <p ${cls('', c.hint)}>${T('lang.hint')}</p>
    ${langPicker(LANG_CHOICES.includes(o.lang) ? o.lang : 'en', { label: accountText(o.lang, 'lang.label'), name: 'account-lang', className: c.secondary, align: 'start' })}</section>`;

  const imagesSection = (v: AccountPageView): string => {
    const items = v.images
      .map((im, i) => {
        const used = im.id === v.used,
          here = im.id === v.here;
        return `<li ${cls('ap-image' + (used ? ' ap-used' : ''), '')}>
        <img src="${esc(im.url)}" alt="${T('images.alt', { n: i + 1 })}" width="96" height="96" loading="lazy">
        <span class="ap-tags">${im.default ? `<span ${cls('ap-tag', c.tag)}>${T('images.default')}</span>` : ''}${used ? `<span ${cls('ap-tag', c.tag)}>${T('images.usedHere', { app: appName() })}</span>` : ''}</span>
        <span class="ap-actions">
          ${
            here
              ? `<button type="button" ${cls('', c.small)} data-ap="follow-default">${T('images.followDefault')}</button>`
              : used
                ? ''
                : `<button type="button" ${cls('', c.small)} data-ap="use-here" data-id="${esc(im.id)}">${T('images.useHere', { app: appName() })}</button>`
          }
          ${im.default ? '' : `<button type="button" ${cls('', c.small)} data-ap="make-default" data-id="${esc(im.id)}">${T('images.makeDefault')}</button>`}
          <button type="button" ${cls('', c.small)} data-ap="remove-image" data-id="${esc(im.id)}" aria-label="${T('images.removeLabel', { n: i + 1 })}">${T('images.remove')}</button>
        </span></li>`;
      })
      .join('');
    const full = v.images.length >= v.maxImages;
    return `<section ${cls('ap-section', c.section)} aria-labelledby="ap-h-img"><h2 id="ap-h-img" ${cls('', c.heading)}>${T('images.title')}</h2>
      <p ${cls('', c.hint)}>${T('images.hint', { max: v.maxImages, app: appName() })}</p>
      ${v.images.length ? `<ul class="ap-images">${items}</ul>` : `<p ${cls('', c.hint)}>${T('images.none')}</p>`}
      <p ${cls('ap-error', c.error)} role="alert" data-ap-err="images"></p>
      ${
        full
          ? `<p ${cls('', c.hint)}>${T('images.full', { max: v.maxImages })}</p>`
          : `<input id="ap-file" class="ap-file" type="file" accept="image/*" data-ap="add-image"><label for="ap-file" ${cls('', c.secondary)}>${T('images.add')}</label>`
      }
      </section>`;
  };

  const signOutSection = (
    v: AccountPageView,
  ): string => `<section ${cls('ap-section', c.section)} aria-labelledby="ap-h-out"><h2 id="ap-h-out" ${cls('', c.heading)}>${T('signout.title')}</h2>
    <p ${cls('', c.hint)}>${T('signout.hint')}</p>
    ${v.passkeys?.length ? `<p ${cls('', c.hint)}>${T('signout.passkeys')}</p>` : ''}
    <button type="button" ${cls('', c.secondary)} data-ap="signout-everywhere">${T('signout.button')}</button>
    <p ${cls('ap-error', c.error)} role="alert"></p></section>`;

  /** Which version of the app the page runs, to tell whether an update is there. */
  const versionLine = (): string => {
    const at = appVersion(el.ownerDocument);
    if (!at?.built) return '';
    const date = formatDate(o.lang, at.built, { dateStyle: 'long', timeStyle: 'short' });
    return `<p ${cls('ap-version', c.hint)}>${T('version', { date, version: at.version.slice(0, 7) })}</p>`;
  };

  /** What had the focus, to give it back after a redraw: an element with an id, or a button by its action and target. */
  function focusKey(): { el: HTMLElement; id?: string; ap?: string; target?: string; section?: string } | null {
    const a = el.ownerDocument.activeElement as HTMLElement | null;
    if (!a || !el.contains(a)) return null;
    return {
      el: a,
      id: a.id || undefined,
      ap: a.dataset.ap,
      target: a.dataset.id ?? a.dataset.email,
      section: a.closest('section')?.getAttribute('aria-labelledby') ?? undefined,
    };
  }
  function restoreFocus(k: ReturnType<typeof focusKey>): void {
    if (!k) return;
    const same =
      (k.el.isConnected && k.el) ||
      (k.id && el.ownerDocument.getElementById(k.id)) ||
      (k.ap &&
        [...el.querySelectorAll<HTMLElement>(`[data-ap="${CSS.escape(k.ap)}"]`)].find(b => (b.dataset.id ?? b.dataset.email) === k.target));
    if (same) {
      same.focus();
      return;
    }
    // The button is gone (an image removed, an address made primary): the section's title takes the focus.
    const h = k.section && el.ownerDocument.getElementById(k.section);
    if (h) {
      h.tabIndex = -1;
      h.focus();
    }
  }

  function draw(v: AccountPageView): void {
    const focused = focusKey();
    const typed = el.querySelector<HTMLInputElement>('#ap-passkey-name');
    if (naming && typed && typed.dataset.id === naming.id) naming.value = typed.value;
    el.innerHTML = `<div class="ap">${o.title === false ? '' : `<h1 ${cls('', c.title)}>${T('title')}</h1>`}
      <p class="ap-status" role="status" aria-live="polite"></p>
      ${emailsSection(v)}${passwordSection(v)}${passkeysSection(v)}${birthSection(v)}${imagesSection(v)}${langSection()}${signOutSection(v)}${versionLine()}</div>`;
    keepPassword(v);
    restoreFocus(focused);
  }
  const show = (v: AccountPageView, message?: string): void => {
    view = v;
    if (v.devCode) for (const p of v.pending) if (!devCodes.has(p)) devCodes.set(p, v.devCode);
    draw(v);
    if (message) status(message);
    if (v.passkeyIdentity && v.passkeys.length) void namePasskeys(v.passkeyIdentity);
    o.onChange?.(v);
  };

  /** Runs an action: its button waits, a refusal shows in the nearest error line (or the given one). */
  async function act(from: Element, run: () => Promise<void>, errorLine?: Element | null): Promise<void> {
    // The nearest error line: the first of the action's row, form or section that holds one (a form inside a row has none).
    let err = (errorLine ?? null) as HTMLElement | null;
    for (let at = from.closest('li, form, section'); !err && at; at = at.parentElement?.closest('li, form, section') ?? null)
      err = at.querySelector<HTMLElement>('.ap-error');
    const button = from instanceof HTMLButtonElement ? from : from.querySelector<HTMLButtonElement>('button[type=submit]');
    if (button) button.disabled = true;
    if (err) err.textContent = '';
    try {
      await run();
    } catch (e) {
      const line = errorLine ?? (from.isConnected ? err : el.querySelector('.ap-error'));
      if (line) line.textContent = (e as Error).message;
      else status((e as Error).message, true);
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }
  const post = (p: string, body: unknown = {}): Promise<AccountPageView> => request<AccountPageView>('POST', url(p), body);

  const focusPasswordButton = (): void => el.querySelector<HTMLElement>('[data-ap="open-password"]')?.focus();

  const onClick = (e: Event): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button[data-ap]');
    if (!b || !el.contains(b)) return;
    const email = b.dataset.email,
      id = b.dataset.id;
    const errOf = (k: string) => el.querySelector(`[data-ap-err="${k}"]`);
    switch (b.dataset.ap) {
      case 'primary':
        void act(
          b,
          async () => show(await post('/emails/primary', { email }), accountText(o.lang, 'emails.primaryDone', { email: email! })),
          errOf('emails'),
        );
        break;
      case 'remove-email':
        void act(
          b,
          async () => {
            if (await ask(accountText(o.lang, 'emails.removeConfirm', { email: email! })))
              show(await post('/emails/remove', { email }), accountText(o.lang, 'emails.removed', { email: email! }));
          },
          errOf('emails'),
        );
        break;
      case 'open-password':
        openPassword(view!);
        passwordForm!.querySelector<HTMLInputElement>('input:not([hidden])')!.focus();
        break;
      case 'cancel-password':
        forgetPassword();
        el.querySelector('.ap-password')!.innerHTML = passwordButton(view!);
        focusPasswordButton();
        break;
      case 'add-passkey':
        prepare(true);
        break;
      case 'make-passkey':
        void act(
          b,
          async () => {
            const options = await request<PasskeyCreation>('POST', url('/passkeys/options'), {});
            const response = await makePasskey(options).catch((e: PasskeyError) => {
              throw new Error(accountText(o.lang, `passkeys.${e.reason}`));
            });
            const v = await post('/passkeys/add', { response, device: deviceName() });
            if (v.addedPasskey) added.set(v.addedPasskey.id, v.addedPasskey.synced);
            adding = false;
            show(v, accountText(o.lang, 'passkeys.added'));
            focusPasskey(null);
          },
          errOf('passkeys'),
        );
        break;
      case 'rename-passkey':
        name({ id: id!, value: view!.passkeys.find(k => k.id === id)?.name ?? '' });
        break;
      case 'cancel-passkey':
        if (adding) prepare(false);
        else name(null);
        break;
      case 'remove-passkey':
        void act(
          b,
          async () => {
            const key = view!.passkeys.find(k => k.id === id);
            if (!key || !(await ask(accountText(o.lang, 'passkeys.removeConfirm', { name: key.name })))) return;
            show(await post('/passkeys/remove', { id }), accountText(o.lang, 'passkeys.removed'));
            void forgetPasskey(key.id);
          },
          errOf('passkeys'),
        );
        break;
      case 'erase-birth':
        void act(b, async () => show(await post('/birth-date', { date: null }), accountText(o.lang, 'birth.erased')));
        break;
      case 'use-here':
        void act(
          b,
          async () => show(await post('/images/here', { id }), accountText(o.lang, 'images.usedHereDone', { app: appName() })),
          errOf('images'),
        );
        break;
      case 'follow-default':
        void act(
          b,
          async () => show(await post('/images/here', { id: null }), accountText(o.lang, 'images.followDefaultDone', { app: appName() })),
          errOf('images'),
        );
        break;
      case 'make-default':
        void act(b, async () => show(await post('/images/default', { id }), accountText(o.lang, 'images.defaultDone')), errOf('images'));
        break;
      case 'remove-image':
        void act(
          b,
          async () => {
            if (await ask(accountText(o.lang, 'images.removeConfirm')))
              show(await post('/images/remove', { id }), accountText(o.lang, 'images.removed'));
          },
          errOf('images'),
        );
        break;
      case 'signout-everywhere':
        void act(b, async () => {
          if (!(await ask(accountText(o.lang, 'signout.confirm')))) return;
          await request('POST', url('/signout-everywhere'));
          status(accountText(o.lang, 'signout.done'));
          o.onSignedOut?.();
        });
        break;
    }
  };
  const onSubmit = (e: Event): void => {
    const f = (e.target as Element).closest<HTMLFormElement>('form[data-ap]');
    if (!f || !el.contains(f)) return;
    e.preventDefault();
    const field = (s: string): string => f.querySelector<HTMLInputElement>(s)?.value ?? '';
    switch (f.dataset.ap) {
      case 'add-email':
        void act(f, async () => {
          const email = field('#ap-new-email').trim().toLowerCase();
          const v = await post('/emails', { email });
          if (v.devCode) devCodes.set(email, v.devCode);
          show(v, accountText(o.lang, 'emails.codeSent', { email }));
          el.querySelector<HTMLInputElement>(`form[data-ap="confirm"][data-email="${CSS.escape(email)}"] input`)?.focus();
        });
        break;
      case 'confirm':
        void act(f, async () => {
          const email = f.dataset.email!;
          const v = await post('/emails/confirm', { email, code: field('input') });
          devCodes.delete(email);
          show(v, accountText(o.lang, 'emails.confirmed', { email }));
        });
        break;
      case 'birth':
        // An unfinished date reads as '': the server refuses it, and what was kept stays.
        void act(f, async () => show(await post('/birth-date', { date: field('#ap-birth') }), accountText(o.lang, 'birth.saved')));
        break;
      case 'name-passkey':
        void act(
          f,
          async () => {
            const { id } = naming!;
            const v = await post('/passkeys/rename', { id, name: field('#ap-passkey-name') });
            naming = null;
            show(v, accountText(o.lang, 'passkeys.renamed'));
            focusPasskey(id);
          },
          el.querySelector('[data-ap-err="passkeys"]'),
        );
        break;
      case 'password':
        // Its own error line: the refusal of a form cancelled meanwhile must not show in another section.
        void act(
          f,
          async () => {
            const had = view?.password;
            const v = await post('/password', { current: had ? field('#ap-current') : undefined, password: field('#ap-new-pw') });
            const active = el.ownerDocument.activeElement;
            const elsewhere = el.contains(active) && !f.contains(active);
            forgetPassword();
            show(v, accountText(o.lang, 'password.saved'));
            if (!elsewhere) focusPasswordButton();
          },
          f.querySelector('.ap-error'),
        );
        break;
    }
  };
  const onChangeFile = (e: Event): void => {
    const input = e.target as HTMLInputElement;
    if (input.dataset.ap !== 'add-image' || !el.contains(input)) return;
    const file = input.files?.[0];
    if (!file) return;
    void act(
      input,
      async () => {
        let data: string;
        try {
          data = await resizeImage(file);
        } catch {
          throw new Error(accountText(o.lang, 'images.unreadable'));
        }
        show(await post('/images', { data }), accountText(o.lang, 'images.added'));
      },
      el.querySelector('[data-ap-err="images"]'),
    );
  };
  el.addEventListener('click', onClick);
  el.addEventListener('submit', onSubmit);
  el.addEventListener('change', onChangeFile);

  const refresh = async (): Promise<void> => {
    show(await request<AccountPageView>('GET', url('')));
  };
  await refresh();
  return {
    refresh,
    destroy: () => {
      forgetPassword();
      el.removeEventListener('click', onClick);
      el.removeEventListener('submit', onSubmit);
      el.removeEventListener('change', onChangeFile);
      el.innerHTML = '';
    },
  };
}

export { bindPasswordHint, passwordHintText, type PasswordHintOptions } from './passwordHint.ts';
export { resizeImage } from './resizeImage.ts';
export { loadAccountTexts, accountText } from './accountText.ts';
export { ACCOUNT_PAGE_CSS } from './accountStyles.ts';
