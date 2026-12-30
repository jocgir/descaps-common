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

/** A passkey as « My account » lists it. */
export interface PasskeyView {
  id: string;
  name: string;
  created: string;
  /** The last sign-in with it, or null. */
  used: string | null;
}
/** What navigator.credentials.get() needs, in JSON (WebAuthn's PublicKeyCredentialRequestOptionsJSON). */
export interface PasskeyRequest {
  challenge: string;
  rpId: string;
  allowCredentials: [];
  userVerification: 'required';
  timeout: number;
}
/** What navigator.credentials.create() needs, in JSON (WebAuthn's PublicKeyCredentialCreationOptionsJSON). */
export interface PasskeyCreation {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { type: 'public-key'; alg: number }[];
  authenticatorSelection: { residentKey: 'required'; requireResidentKey: true; userVerification: 'required' };
  excludeCredentials: { type: 'public-key'; id: string; transports?: string[] }[];
  attestation: 'none';
  timeout: number;
}

/** What « My account » shows. */
export interface AccountPageView extends AccountImages {
  emails: { email: string; primary: boolean }[];
  pending: string[];
  password: boolean;
  passkeys: PasskeyView[];
  /** A passkey can be added from this address (not from pages.dev, for one). */
  passkeysHere: boolean;
  maxPasskeys: number;
  /** An old account without a confirmed address: the page asks for one first. */
  needsEmail: boolean;
  lang: Lang | null;
  /** The person's own date of birth, YYYY-MM-DD; null: none given; absent: the database cannot keep one yet. */
  birthDate?: string | null;
  app: AppId;
  maxImages: number;
  passwordMin: number;
  passwordMax: number;
  /** Locally, without a mail key: the code just "sent". */
  devCode?: string;
}

/** What signing in's /start answers. */
export type SignInStart = { method: 'password' } | { method: 'code'; known: boolean; devCode?: string };
/** What /code, /password and /passkey answer (with the session cookie). */
export interface SignedIn {
  ok: true;
  created: boolean;
  /** /passkey: the account's primary address, which the page did not ask for. */
  email?: string;
  /** /code: the account may be offered a passkey (it never was, and has none). */
  offerPasskey?: true;
}
/** What /reset answers. */
export interface CodeSent {
  ok: true;
  devCode?: string;
}
