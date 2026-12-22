// What « My account » exchanges between its handler (api.ts) and its page (ui/accountPage.ts). Types only, with no
// dependency on Workers, so that the page shares them.
import type { Lang } from '../i18n/index.ts';
import type { AppId } from '../apps/index.ts';

export interface AccountImage {
  id: string;
  url: string;
  default: boolean;
}
export interface AccountImages {
  images: AccountImage[];
  /** The default image's id, or null. */
  default: string | null;
  /** The image this app was told to use, or null (then it uses the default). */
  here: string | null;
  /** What this app shows: its choice, else the default, or null. */
  used: string | null;
}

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

/** What signing in's /start answers. */
export type SignInStart = { method: 'password' } | { method: 'code'; known: boolean; devCode?: string };
/** What /code and /password answer (with the session cookie). */
export interface SignedIn {
  ok: true;
  created: boolean;
}
/** What /reset answers. */
export interface CodeSent {
  ok: true;
  devCode?: string;
}
