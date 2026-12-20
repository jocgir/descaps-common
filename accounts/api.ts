// The server side of « My account », the same in every app: one handler each app mounts under its own route (e.g.
// /api/account), whatever its router. It covers the account's addresses (add, confirm, make primary, remove), its
// password (set or change), its language, its images and « the image used here », and « Sign out of all my devices ».
// The app only gives its id, how it emails a code (its own frame), and where images are served.
//
// Routes, relative to the mount point (bodies are JSON; every answer but an image is the page's view, AccountPageView):
//   GET  ''                   the view
//   POST /emails              { email }        a code is sent to a new address ({ devCode } locally, without a key)
//   POST /emails/confirm      { email, code }
//   POST /emails/primary      { email }
//   POST /emails/remove       { email }
//   POST /password            { current?, password }   the account's other sessions end
//   POST /lang                { lang }         null forgets it
//   POST /images              { data }         a data: URL (WebP, 256 px)
//   POST /images/default      { id }
//   POST /images/here         { id }           null: this app follows the default again
//   POST /images/remove       { id }
//   GET  /images/:id                           the image (no session needed; cached for good)
//   POST /signout-everywhere                   every session of the account ends, this one too
// Refusals are thrown (Refusal): the app answers them in the person's language, as for the rest of its API.
import { refuse } from '../groups/utils.ts';
import { setAccountLang } from '../groups/account.ts';
import { isLang, type Lang } from '../i18n/index.ts';
import type { AppId } from '../apps/index.ts';
import type { AccountsConfig } from './config.ts';
import type { CodePurpose } from './codes.ts';
import { sessionAccount, signOutEverywhere, type SessionAccount } from './session.ts';
import { accountEmails, startAddEmail, finishAddEmail, makePrimary, removeEmail, setPassword } from './accounts.ts';
import { needsEmail } from './membership.ts';
import { PASSWORD_MIN, PASSWORD_MAX } from './passwordRules.ts';
import { MAX_IMAGES, accountImages, addImage, chooseAppImage, removeImage, serveImage, setDefaultImage, type AccountImages } from './images.ts';

/** What « My account » shows. */
export interface AccountPageView extends AccountImages {
  emails: { email: string; primary: boolean }[];
  pending: string[];
  password: boolean;
  /** An old account without a confirmed address: the page asks for one first. */
  needsEmail: boolean;
  lang: Lang | null;
  app: AppId;
  maxImages: number;
  passwordMin: number;
  passwordMax: number;
  /** Locally, without a mail key: the code just "sent". */
  devCode?: string;
}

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
  /** The request's IP address, for the codes' limits (default: cf-connecting-ip). */
  ip?: string | null;
  /** The signed-in account, if the app has read it already. */
  account?: SessionAccount | null;
}

const json = (x: unknown): Response =>
  new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

/** The page's view of an account. */
export async function accountPageView(cfg: AccountsConfig, accountId: string, app: AppId, imageBase: string): Promise<AccountPageView> {
  const [e, images, need, row] = await Promise.all([
    accountEmails(cfg.db, accountId),
    accountImages(cfg.db, accountId, app, imageBase),
    needsEmail(cfg.db, accountId),
    cfg.db.prepare('SELECT lang FROM accounts WHERE id=?').bind(accountId).first<{ lang: string | null }>()
  ]);
  return {
    ...e, ...images, needsEmail: need, lang: isLang(row?.lang) ? row.lang : null, app,
    maxImages: MAX_IMAGES, passwordMin: PASSWORD_MIN, passwordMax: PASSWORD_MAX
  };
}

/** Handles a request of « My account », or returns null when the path and method are none of its routes. */
export async function accountApi(cfg: AccountsConfig, req: Request, o: AccountApiOptions): Promise<Response | null> {
  const path = o.path.replace(/\/+$/, ''), method = req.method.toUpperCase();
  const image = /^\/images\/([^/]+)$/.exec(path);
  if (image && method === 'GET') return serveImage(cfg.db, decodeURIComponent(image[1]));

  const routes = ['', '/emails', '/emails/confirm', '/emails/primary', '/emails/remove', '/password', '/lang', '/images',
    '/images/default', '/images/here', '/images/remove', '/signout-everywhere'];
  if (!routes.includes(path) || (path === '' ? method !== 'GET' : method !== 'POST' && method !== 'PUT')) return null;
  if (path === '/signout-everywhere') return signOutEverywhere(cfg.db, req, o.domain);

  const a = o.account ?? await sessionAccount(cfg.db, req);
  if (!a) return refuse(401, 'account.signInRequired');
  const view = async (extra: object = {}): Promise<Response> => json({ ...(await accountPageView(cfg, a.id, o.app, o.imageBase)), ...extra });
  if (path === '') return view();

  let b = o.body;
  if (!b) {
    try { b = await req.json() as Record<string, unknown>; } catch { b = {}; }
    if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
  }
  const ip = o.ip !== undefined ? o.ip : req.headers.get('cf-connecting-ip');
  switch (path) {
    case '/emails': {
      const r = await startAddEmail(cfg, a.id, { email: b.email, ip });
      return view(await o.sendCode('add', r.email, r.code));
    }
    case '/emails/confirm': await finishAddEmail(cfg, a.id, { email: b.email, code: b.code }); break;
    case '/emails/primary': await makePrimary(cfg.db, a.id, b.email); break;
    case '/emails/remove': await removeEmail(cfg.db, a.id, b.email); break;
    case '/password': await setPassword(cfg, a.id, { current: b.current, password: b.password }, a.hash); break;
    case '/lang':
      if (b.lang != null && !isLang(b.lang)) refuse(400, 'account.langInvalid');
      await setAccountLang(cfg.db, a.id, (b.lang as Lang | null) ?? null);
      break;
    case '/images': await addImage(cfg.db, a.id, b.data); break;
    case '/images/default': await setDefaultImage(cfg.db, a.id, b.id); break;
    case '/images/here': await chooseAppImage(cfg.db, a.id, o.app, b.id); break;
    case '/images/remove': await removeImage(cfg.db, a.id, b.id); break;
  }
  return view();
}
