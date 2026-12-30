// The server side of « My account », the same in every app: one handler each app mounts under its own route (e.g.
// /api/account), whatever its router. It covers the account's addresses (add, confirm, make primary, remove), its
// password (set or change), its date of birth, its language, its images and « the image used here », and « Sign out of all my devices ».
// The app only gives its id, how it emails a code (its own frame), and where images are served.
//
// Routes, relative to the mount point (bodies are JSON; every answer but an image is the page's view, AccountPageView):
//   GET  ''                   the view
//   POST /emails              { email }        a code is sent to a new address ({ devCode } locally, without a key)
//   POST /emails/confirm      { email, code }  these three: an email tells the account's addresses of before
//   POST /emails/primary      { email }
//   POST /emails/remove       { email }
//   POST /password            { current?, password }   the account's other sessions end
//   POST /lang                { lang }         null forgets it
//   POST /birth-date          { date }         YYYY-MM-DD; null erases it
//   POST /images              { data }         a data: URL (WebP, 256 px)
//   POST /images/default      { id }
//   POST /images/here         { id }           null: this app follows the default again
//   POST /images/remove       { id }
//   GET  /images/:id                           the image (no session needed; cached for good)
//   POST /passkeys/options                     what the browser needs to make a passkey (PasskeyCreation)
//   POST /passkeys/add         { response, device? }   an email tells the person; the answer also has addedPasskey
//   POST /passkeys/rename      { id, name }
//   POST /passkeys/remove      { id }
//   POST /passkeys/offered                     the sign-in form offered a passkey: not again ({ ok, label })
//   POST /signout-everywhere                   every session of the account ends, this one too; its passkeys stay
// Refusals are thrown (Refusal): the app answers them in the person's language, as for the rest of its API.
import { normEmail, refuse, Refusal } from '../groups/utils.ts';
import { setAccountLang } from '../groups/account.ts';
import { isLang, pickLang, type Lang } from '../i18n/index.ts';
import { descapsApp, type AppId } from '../apps/index.ts';
import type { AccountsConfig } from './config.ts';
import type { CodePurpose } from './codes.ts';
import { sessionAccount, signOutEverywhere, type SessionAccount } from './session.ts';
import { accountEmails, startAddEmail, finishAddEmail, makePrimary, removeEmail, setPassword } from './accounts.ts';
import { needOwnPage } from './origin.ts';
import { needsEmail } from './membership.ts';
import { PASSWORD_MIN, PASSWORD_MAX } from './passwordRules.ts';
import { MAX_IMAGES, accountImages, addImage, chooseAppImage, removeImage, serveImage, setDefaultImage } from './images.ts';
import { ownBirthDate, setBirthDate } from './birthDate.ts';
import { sendAccountMail, type Mail } from './mail.ts';
import { addressMail, canBeTold, changeLimit, noticeAudience, type Told } from './notices.ts';
import {
  MAX_PASSKEYS,
  accountPasskeys,
  finishAddPasskey,
  langOfAccount,
  passkeyIdentity,
  passkeyLabel,
  passkeyMail,
  passkeyOffered,
  passkeySite,
  removePasskey,
  renamePasskey,
  startAddPasskey,
} from './passkeys.ts';
import type { AccountPageView } from './pageTypes.ts';

export type { AccountPageView } from './pageTypes.ts';

export interface AccountApiOptions {
  /** The app serving the page: its « image used here ». */
  app: AppId;
  /** The path under the mount point: '' for the view, '/emails', '/images/abc'… */
  path: string;
  /** The JSON body, when the app's router has read it already; otherwise it is read from the request. */
  body?: Record<string, unknown>;
  /** The session cookie's shared domain (COOKIE_DOMAIN), for « Sign out of all my devices ». */
  domain?: string | null;
  /** Where images are served: the mount point + '/images' (e.g. '/api/account/images'). */
  imageBase: string;
  /** Emails a code in the app's own frame, in the person's language; { devCode } when it was only simulated. */
  sendCode: (purpose: CodePurpose, to: string, code: string) => Promise<{ devCode?: string }>;
  /** Emails a notice (a passkey was added, an address changed) in the app's own frame. Default: the plain text, under the app's name. */
  sendNotice?: (to: string, mail: Mail) => Promise<unknown>;
  /** The request's IP address, for the codes' limits (default: cf-connecting-ip). */
  ip?: string | null;
  /** The signed-in account, if the app has read it already. */
  account?: SessionAccount | null;
}

const json = (x: unknown): Response =>
  new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

/** The page's view of an account. `req`: the request, whose address says whether a passkey can be added there. */
export async function accountPageView(
  cfg: AccountsConfig,
  accountId: string,
  app: AppId,
  imageBase: string,
  req?: Request,
): Promise<AccountPageView> {
  const [e, images, need, row, passkeys, birthDate] = await Promise.all([
    accountEmails(cfg.db, accountId),
    accountImages(cfg.db, accountId, app, imageBase),
    needsEmail(cfg.db, accountId),
    cfg.db.prepare('SELECT lang FROM accounts WHERE id=?').bind(accountId).first<{ lang: string | null }>(),
    accountPasskeys(cfg.db, accountId),
    ownBirthDate(cfg.db, accountId),
  ]);
  const passkeysHere = !!req && !!passkeySite(req.url, cfg.dev),
    primary = e.emails.find(x => x.primary)?.email;
  return {
    ...e,
    ...images,
    passkeys,
    passkeysHere,
    ...(passkeysHere && primary ? { passkeyIdentity: passkeyIdentity(accountId, primary, pickLang(req!, row?.lang)) } : {}),
    maxPasskeys: MAX_PASSKEYS,
    needsEmail: need,
    lang: isLang(row?.lang) ? row.lang : null,
    ...(birthDate === undefined ? {} : { birthDate }),
    app,
    maxImages: MAX_IMAGES,
    passwordMin: PASSWORD_MIN,
    passwordMax: PASSWORD_MAX,
  };
}

/** Emails a notice to each, in the account's language. One that fails is only logged. Returns how many went out, and the
 *  refusal if the day's emails ran out in the meantime. */
async function tell(
  cfg: AccountsConfig,
  req: Request,
  o: AccountApiOptions,
  to: readonly Told[],
  write: (p: { app: string; host: string }, lang: Lang) => Mail,
): Promise<{ told: number; ranOut: unknown }> {
  let told = 0,
    ranOut: unknown = null;
  for (const { email, lang: chosen } of to) {
    const lang = isLang(chosen) ? chosen : pickLang(req),
      app = descapsApp(o.app, lang).name,
      mail = write({ app, host: new URL(req.url).host }, lang);
    try {
      await (o.sendNotice ? o.sendNotice(email, mail) : sendAccountMail(cfg, email, mail, app));
      told++;
    } catch (e) {
      console.log('Notice not sent:', (e as Error).message);
      if (e instanceof Refusal && e.key === 'account.tooManyMailsToday') ranOut = e;
    }
  }
  return { told, ranOut };
}
/** Tells of an added passkey. The daily limits were checked before it was (finishAddPasskey); if the day's emails ran out
 *  in the meantime (codes sent at the same moment) before anybody was told, the passkey is taken back. */
async function tellPasskeyAdded(cfg: AccountsConfig, req: Request, accountId: string, id: string, o: AccountApiOptions): Promise<void> {
  const { told, ranOut } = await tell(cfg, req, o, await noticeAudience(cfg.db, accountId), passkeyMail);
  if (ranOut && !told) {
    await removePasskey(cfg.db, accountId, id);
    throw ranOut;
  }
}
/** Tells the account's other addresses that one is about to be added: before it is, so that if the day's emails ran out in
 *  the meantime and nobody was told, it is not. Returns how many were told. The daily limits were checked by finishAddEmail. */
async function tellAddressAdded(cfg: AccountsConfig, req: Request, accountId: string, raw: unknown, o: AccountApiOptions): Promise<number> {
  const email = normEmail(raw);
  const { told, ranOut } = await tell(cfg, req, o, await noticeAudience(cfg.db, accountId), (p, lang) =>
    addressMail('added', { ...p, email }, lang),
  );
  if (ranOut && !told) throw ranOut;
  return told;
}
/** Removes an address or makes it primary, then tells those who were to be told before it: whoever did it cannot be the only
 *  one to know. A removed address comes first; when the day's emails do not reach everyone, only the first is told. */
async function changeAddress(
  cfg: AccountsConfig,
  req: Request,
  o: AccountApiOptions,
  accountId: string,
  what: 'removed' | 'primary',
  raw: unknown,
): Promise<void> {
  const email = normEmail(raw);
  let to = await noticeAudience(cfg.db, accountId);
  const primary = to[0]?.email;
  if (what === 'removed') {
    await removeEmail(cfg.db, accountId, email);
    to = [{ email, lang: to[0]?.lang ?? null }, ...to.filter(x => x.email !== email)];
  } else {
    await makePrimary(cfg.db, accountId, email);
    if (primary === email) return; // it was already
  }
  const fits = async (n: number): Promise<boolean> => {
    try {
      await canBeTold(cfg, n, changeLimit(accountId), true);
      return true;
    } catch (e) {
      if (e instanceof Refusal) return false;
      throw e;
    }
  };
  if (!(await fits(to.length))) {
    to = to.slice(0, 1);
    if (!to.length || !(await fits(1))) return console.log('Change of address not told: no email left today');
  }
  await tell(cfg, req, o, to, (p, lang) => addressMail(what, { ...p, email }, lang));
}

/** Handles a request of « My account », or returns null when the path and method are none of its routes. */
export async function accountApi(cfg: AccountsConfig, req: Request, o: AccountApiOptions): Promise<Response | null> {
  const path = o.path.replace(/\/+$/, ''),
    method = req.method.toUpperCase();
  const image = /^\/images\/([^/]+)$/.exec(path);
  if (image && method === 'GET') {
    let id = '';
    try {
      id = decodeURIComponent(image[1]);
    } catch {
      /* a malformed id is no image */
    }
    return serveImage(cfg.db, id);
  }

  const routes = [
    '',
    '/emails',
    '/emails/confirm',
    '/emails/primary',
    '/emails/remove',
    '/password',
    '/lang',
    '/birth-date',
    '/images',
    '/images/default',
    '/images/here',
    '/images/remove',
    '/passkeys/options',
    '/passkeys/add',
    '/passkeys/rename',
    '/passkeys/remove',
    '/passkeys/offered',
    '/signout-everywhere',
  ];
  if (!routes.includes(path) || (path === '' ? method !== 'GET' : method !== 'POST' && method !== 'PUT')) return null;
  if (path !== '') needOwnPage(req, cfg.dev);
  if (path === '/signout-everywhere') return signOutEverywhere(cfg.db, req, o.domain);

  const a = o.account ?? (await sessionAccount(cfg.db, req));
  if (!a) return refuse(401, 'account.signInRequired');
  const view = async (extra: object = {}): Promise<Response> =>
    json({ ...(await accountPageView(cfg, a.id, o.app, o.imageBase, req)), ...extra });
  if (path === '') return view();

  let b = o.body;
  if (!b) {
    try {
      b = (await req.json()) as Record<string, unknown>;
    } catch {
      b = {};
    }
    if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
  }
  const ip = o.ip !== undefined ? o.ip : req.headers.get('cf-connecting-ip');
  switch (path) {
    case '/emails': {
      const r = await startAddEmail(cfg, a.id, { email: b.email, ip });
      const { devCode } = await o.sendCode('add', r.email, r.code);
      return view(devCode ? { devCode } : {});
    }
    case '/emails/confirm':
      await finishAddEmail(cfg, a.id, {
        email: b.email,
        code: b.code,
        session: a.hash,
        tell: () => tellAddressAdded(cfg, req, a.id, b.email, o),
      });
      break;
    case '/emails/primary':
      await changeAddress(cfg, req, o, a.id, 'primary', b.email);
      break;
    case '/emails/remove':
      await changeAddress(cfg, req, o, a.id, 'removed', b.email);
      break;
    case '/password':
      await setPassword(cfg, a.id, { current: b.current, password: b.password }, a.hash);
      break;
    case '/lang':
      if (b.lang != null && !isLang(b.lang)) refuse(400, 'account.langInvalid');
      await setAccountLang(cfg.db, a.id, (b.lang as Lang | null) ?? null);
      break;
    case '/birth-date':
      await setBirthDate(cfg.db, a.id, b.date);
      break;
    case '/images':
      await addImage(cfg.db, a.id, b.data);
      break;
    case '/images/default':
      await setDefaultImage(cfg.db, a.id, b.id);
      break;
    case '/images/here':
      await chooseAppImage(cfg.db, a.id, o.app, b.id);
      break;
    case '/images/remove':
      await removeImage(cfg.db, a.id, b.id);
      break;
    case '/passkeys/options':
      return json(await startAddPasskey(cfg, req, a.id));
    case '/passkeys/add': {
      const addedPasskey = await finishAddPasskey(cfg, req, a.id, {
        response: b.response,
        name: b.name,
        device: b.device,
        session: a.hash,
      });
      await tellPasskeyAdded(cfg, req, a.id, addedPasskey.id, o);
      return view({ addedPasskey });
    }
    case '/passkeys/rename':
      await renamePasskey(cfg.db, a.id, b.id, b.name);
      break;
    case '/passkeys/remove':
      await removePasskey(cfg.db, a.id, b.id);
      break;
    case '/passkeys/offered':
      await passkeyOffered(cfg.db, a.id);
      return json({ ok: true, label: passkeyLabel(await langOfAccount(cfg.db, a.id, req)) });
  }
  return view();
}
