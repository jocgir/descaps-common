// Signing in and up, the same form in every app of descaps.ca, drawn in the app's own look (its classes): an address;
// its password, or a 6-digit code (a new address: the code creates the account, with an optional password, under the
// strength hint); « Forgot password » (a reset code and a new password); « Use another address »; « Resend the code ».
// The steps are signInFlow.ts's: each visit starts at the address (the last one prefilled, editable), a redraw (a
// change of language) keeps the step, signing in forgets the address. The fields carry the autocomplete tokens
// password managers need (username, current-password, new-password, one-time-code). Locally, without a mail
// key, the code the server gives back is shown.
import type { LangChoice, Params } from '../i18n/index.ts';
import type { SignedIn } from '../accounts/pageTypes.ts';
import { PASSWORD_MIN, PASSWORD_MAX } from '../accounts/passwordRules.ts';
import { accountText, loadAccountTexts, type AccountTextKey } from './accountText.ts';
import { bindPasswordHint } from './passwordHint.ts';
import { addAccountStyles } from './accountStyles.ts';
import { SignInFlow, type SignInRoutes, type SignInRequest } from './signInFlow.ts';
import type { AccountPageClasses } from './accountPage.ts';

export { SignInFlow, CODE_MS, DEFAULT_SIGN_IN_ROUTES, type SignInStep, type SignInRoutes } from './signInFlow.ts';
export { signOut } from './signOut.ts';

export interface SignInOptions {
  /** Where the app's sign-in API is (signInApi mounted there, or the app's own routes, see `routes`), e.g. '/api/auth'. */
  api: string;
  /** The app's routes when they differ from signInApi's (relative to `api`, or absolute when they start with '/'). */
  routes?: Partial<SignInRoutes>;
  /** The page's language. */
  lang: LangChoice;
  /** The app's classes, for its look (the same as « My account »'s). */
  classes?: Partial<AccountPageClasses>;
  /** Draw the form's title (h1, or h2 with heading: 2). Default: true, h1. */
  title?: boolean;
  heading?: 1 | 2;
  /** A note above the form, in HTML the app has escaped (why to sign in: an invitation, another app). */
  note?: string;
  /** The address to prefill on a first visit (e.g. the last one this browser used). */
  email?: string;
  /** Keep the current step (a redraw, e.g. a change of language). Default: true when the page still shows a sign-in
   *  form at the time of the call, false otherwise (a new visit starts at the address). An app that clears its page
   *  before mounting the form again passes it explicitly. */
  resume?: boolean;
  /** How to call the API (the app's own helper: it must throw an Error with the message to show). Default: fetch. */
  request?: SignInRequest;
  /** A short message (the app's toast). Default: a status line in the form. */
  notify?: (text: string, error?: boolean) => void;
  /** Signed in (the session cookie is set): the app reads its session again, and goes back where the person was. */
  onSignedIn: (r: SignedIn & { email: string }) => void | Promise<void>;
  /** Where to go once signed in, after onSignedIn (e.g. the page that asked to sign in, or another app). */
  returnTo?: string | null;
}

const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const flows = new Map<string, SignInFlow>();

async function defaultRequest<T>(method: 'POST', url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = (await res.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!res.ok) throw new Error(j?.error || j?.message || `HTTP ${res.status}`);
  return j as T;
}

/** The flow of an API (one per route, kept while the page lives). */
export function signInFlow(api: string, request: SignInRequest = defaultRequest, routes?: Partial<SignInRoutes>): SignInFlow {
  let f = flows.get(api);
  if (!f) {
    f = new SignInFlow(api, request, routes);
    flows.set(api, f);
  }
  return f;
}

/** Draws the sign-in form in an element and makes it work. Returns how to take it away. */
export async function mountSignIn(el: HTMLElement, o: SignInOptions): Promise<{ destroy: () => void; flow: SignInFlow }> {
  addAccountStyles(el.ownerDocument);
  const resume = o.resume ?? !!el.ownerDocument.querySelector('form.si');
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
  const flow = signInFlow(o.api, o.request ?? defaultRequest, o.routes);
  if (!flow.email && o.email) flow.email = o.email.trim().toLowerCase();
  flow.visit(resume);
  let unbind: (() => void) | null = null;

  const status = (text: string): void => {
    if (o.notify) o.notify(text);
    else {
      const s = el.querySelector('.si-status');
      if (s) s.textContent = text;
    }
  };
  const field = (id: string, label: string, input: string, after = ''): string =>
    `<div class="ap-field"><label for="${id}" ${cls('', c.label)}>${label}</label>${input}${after}</div>`;
  const user = (): string => `<input type="email" name="username" autocomplete="username" value="${esc(flow.email)}" hidden>`;
  const who = (): string => `<p ${cls('si-who', c.hint)}><b>${esc(flow.email)}</b></p>`;
  const dev = (code?: string): string => (code ? `<p ${cls('si-dev', c.notice)}>${T('emails.devCode', { code })}</p>` : '');
  const codeField = (): string =>
    field(
      'si-code',
      T('signin.code'),
      `<input id="si-code" name="code" ${cls('', c.input)} type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9 ]{6,7}" required>`,
    );
  const newPw = (label: AccountTextKey, required: boolean): string =>
    field(
      'si-new',
      T(label),
      `<input id="si-new" name="new-password" ${cls('', c.input)} type="password" autocomplete="new-password" minlength="${PASSWORD_MIN}" maxlength="${PASSWORD_MAX}"${required ? ' required' : ''}>`,
      `<p ${cls('', c.hint)}>${T('password.hint', { min: PASSWORD_MIN })}</p>`,
    );
  const link = (id: string, key: AccountTextKey): string =>
    `<button type="button" ${cls('si-link', c.small)} data-si="${id}">${T(key)}</button>`;

  function draw(): void {
    unbind?.();
    unbind = null;
    const s = flow.step,
      h = o.heading === 2 ? 'h2' : 'h1';
    let body = '',
      submit: AccountTextKey = 'signin.continue';
    if (s.kind === 'email') {
      body =
        `<p ${cls('', c.hint)}>${T('signin.intro')}</p>` +
        field(
          'si-email',
          T('signin.email'),
          `<input id="si-email" name="email" ${cls('', c.input)} type="email" autocomplete="username" maxlength="200" required value="${esc(flow.email)}">`,
        );
    } else if (s.kind === 'password') {
      submit = 'signin.submit';
      body =
        user() +
        who() +
        field(
          'si-pw',
          T('signin.password'),
          `<input id="si-pw" name="password" ${cls('', c.input)} type="password" autocomplete="current-password" maxlength="${PASSWORD_MAX}" required>`,
        );
    } else if (s.kind === 'code') {
      submit = s.known ? 'signin.submit' : 'signin.create';
      body =
        user() +
        `<p ${cls('', c.hint)}>${T(s.known ? 'signin.codeSent' : 'signin.codeSentNew', { email: flow.email })}</p>` +
        dev(s.devCode) +
        codeField() +
        (s.known ? '' : `<p ${cls('', c.hint)}>${T('signin.choosePasswordHint')}</p>` + newPw('signin.choosePassword', false));
    } else {
      submit = 'signin.resetSubmit';
      body =
        user() +
        `<p ${cls('', c.hint)}>${T('signin.resetSent', { email: flow.email })}</p>` +
        dev(s.devCode) +
        codeField() +
        newPw('signin.newPassword', true);
    }
    const links =
      s.kind === 'email'
        ? ''
        : `<p class="si-links">${s.kind === 'password' ? link('forgot', 'signin.forgot') : ''}${s.kind === 'code' ? link('resend', 'signin.resend') : ''}${link('other', 'signin.other')}</p>`;
    el.innerHTML = `<form class="si ap" novalidate data-step="${s.kind}">
      ${o.title === false ? '' : `<${h} ${cls('', h === 'h1' ? c.title : c.heading)}>${T(s.kind === 'reset' ? 'signin.resetTitle' : 'signin.title')}</${h}>`}
      ${o.note ? `<div ${cls('si-note', c.notice)}>${o.note}</div>` : ''}
      ${body}<p ${cls('ap-error', c.error)} role="alert"></p>
      <button type="submit" ${cls('', c.button)}>${T(submit)}</button>${links}
      <p class="si-status" role="status" aria-live="polite"></p></form>`;
    const nw = el.querySelector<HTMLInputElement>('#si-new');
    if (nw) unbind = bindPasswordHint(nw, { lang: o.lang, emails: () => [flow.email] });
    el.querySelector<HTMLInputElement>('#si-email, #si-pw, #si-code')?.focus();
  }

  const value = (id: string): string => el.querySelector<HTMLInputElement>('#' + id)?.value ?? '';
  async function act(button: HTMLButtonElement | null, run: () => Promise<void>): Promise<void> {
    const err = el.querySelector('.ap-error');
    if (button) button.disabled = true;
    if (err) err.textContent = '';
    try {
      await run();
    } catch (e) {
      const line = el.querySelector('.ap-error');
      if (line) line.textContent = (e as Error).message;
      el.querySelector<HTMLInputElement>('#si-code, #si-pw')?.select();
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }
  async function signedIn(r: SignedIn, email: string): Promise<void> {
    if (r.created) status(accountText(o.lang, 'signin.welcome'));
    await o.onSignedIn({ ...r, email });
    if (o.returnTo) location.assign(o.returnTo);
  }

  const onSubmit = (e: Event): void => {
    const f = (e.target as Element).closest('form.si');
    if (!f || !el.contains(f)) return;
    e.preventDefault();
    const button = f.querySelector<HTMLButtonElement>('button[type=submit]'),
      s = flow.step,
      email = flow.email;
    void act(button, async () => {
      if (s.kind === 'email') {
        await flow.start(value('si-email'));
        draw();
      } else if (s.kind === 'password') await signedIn(await flow.password(value('si-pw')), email);
      else if (s.kind === 'code')
        await signedIn(await flow.code(value('si-code'), s.known ? undefined : value('si-new') || undefined), email);
      else {
        await flow.finishReset(value('si-code'), value('si-new'));
        draw();
        status(accountText(o.lang, 'signin.resetDone'));
      }
    });
  };
  const onClick = (e: Event): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button[data-si]');
    if (!b || !el.contains(b)) return;
    if (b.dataset.si === 'other') {
      flow.other();
      draw();
      return;
    }
    void act(b, async () => {
      if (b.dataset.si === 'forgot') {
        await flow.forgot();
        draw();
      }
      if (b.dataset.si === 'resend') {
        await flow.resend();
        draw();
        status(accountText(o.lang, 'signin.resent'));
      }
    });
  };
  // A known address: six digits sign in at once (a new one may first choose a password).
  const onInput = (e: Event): void => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'si-code' && flow.step.kind === 'code' && flow.step.known && t.value.replace(/\D/g, '').length === 6)
      t.form?.requestSubmit();
  };
  el.addEventListener('submit', onSubmit);
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  draw();
  return {
    flow,
    destroy: () => {
      unbind?.();
      el.removeEventListener('submit', onSubmit);
      el.removeEventListener('click', onClick);
      el.removeEventListener('input', onInput);
      el.innerHTML = '';
    },
  };
}
