// The steps of signing in and up, without the page (so they are tested alone): an address first; then its password
// when the account has one, else a 6-digit code (a new address: the code creates the account, with a password if one
// is chosen); « Forgot password »: a reset code and a new password, then the password step again.
//
// What is kept between two drawings: the flow is one object per API route. A new visit to the form (mount without
// `resume`) starts at the address step, the last address prefilled and editable; a redraw of the same form (a change
// of language) keeps the step. Signing in forgets the address. A code step older than a code's life (10 minutes)
// starts over.
import type { CodeSent, PasskeyRequest, SignedIn, SignInStart } from '../accounts/pageTypes.ts';

export type SignInStep =
  { kind: 'email' } | { kind: 'password' } | { kind: 'code'; known: boolean; devCode?: string } | { kind: 'reset'; devCode?: string };

/** The routes of the sign-in API (relative to its base, or absolute when they start with '/'). */
export interface SignInRoutes {
  start: string;
  code: string;
  password: string;
  reset: string;
  resetFinish: string;
  passkeyStart: string;
  passkey: string;
}
export const DEFAULT_SIGN_IN_ROUTES: SignInRoutes = {
  start: 'start',
  code: 'code',
  password: 'password',
  reset: 'reset',
  resetFinish: 'reset/finish',
  passkeyStart: 'passkey-start',
  passkey: 'passkey',
};

export type SignInRequest = <T>(method: 'POST', url: string, body: unknown) => Promise<T>;

/** How long a code lives: a code step left longer starts over. */
export const CODE_MS = 10 * 60000;

export class SignInFlow {
  email = '';
  step: SignInStep = { kind: 'email' };
  /** When the step was last set. */
  at = 0;
  private request: SignInRequest;
  private url: (r: keyof SignInRoutes) => string;
  private now: () => number;

  constructor(api: string, request: SignInRequest, routes: Partial<SignInRoutes> = {}, now: () => number = Date.now) {
    const all = { ...DEFAULT_SIGN_IN_ROUTES, ...routes };
    this.url = r => (all[r].startsWith('/') ? all[r] : `${api.replace(/\/$/, '')}/${all[r]}`);
    this.request = request;
    this.now = now;
  }
  private go(step: SignInStep): SignInStep {
    this.step = step;
    this.at = this.now();
    return step;
  }

  /** A new visit (resume = false) starts at the address, keeping it; a redraw keeps the step unless it is too old. */
  visit(resume: boolean): SignInStep {
    if (!resume || this.now() - this.at > CODE_MS) this.go({ kind: 'email' });
    return this.step;
  }
  /** The address entered: its password, or a code sent to it. */
  async start(email: string): Promise<SignInStep> {
    const e = email.trim().toLowerCase();
    const r = await this.request<SignInStart>('POST', this.url('start'), { email: e });
    this.email = e;
    return this.go(r.method === 'password' ? { kind: 'password' } : { kind: 'code', known: r.known, devCode: r.devCode });
  }
  /** Another code (or the password step, if one was set meanwhile). */
  resend(): Promise<SignInStep> {
    return this.start(this.email);
  }
  /** Back to the address, which stays to be changed. */
  other(): SignInStep {
    return this.go({ kind: 'email' });
  }
  /** Signs in with the password. */
  async password(password: string): Promise<SignedIn> {
    return this.signedIn(await this.request<SignedIn>('POST', this.url('password'), { email: this.email, password }));
  }
  /** Signs in with the code (a new account: with its password, if one was chosen). */
  async code(code: string, password?: string): Promise<SignedIn> {
    return this.signedIn(
      await this.request<SignedIn>('POST', this.url('code'), { email: this.email, code, ...(password ? { password } : {}) }),
    );
  }
  /** What the browser needs to ask for a passkey. */
  passkeyRequest(): Promise<PasskeyRequest> {
    return this.request<PasskeyRequest>('POST', this.url('passkeyStart'), {});
  }
  /** Signs in with the passkey's answer. */
  async passkey(response: unknown): Promise<SignedIn> {
    return this.signedIn(await this.request<SignedIn>('POST', this.url('passkey'), { response }));
  }
  /** « Forgot password »: a reset code is sent. */
  async forgot(): Promise<SignInStep> {
    const r = await this.request<CodeSent>('POST', this.url('reset'), { email: this.email });
    return this.go({ kind: 'reset', devCode: r.devCode });
  }
  /** The reset code and the new password: then the password step, to sign in with it. */
  async finishReset(code: string, password: string): Promise<SignInStep> {
    await this.request('POST', this.url('resetFinish'), { email: this.email, code, password });
    return this.go({ kind: 'password' });
  }
  /** Signed in: the address is forgotten, the next visit starts empty. */
  private signedIn(r: SignedIn): SignedIn {
    this.email = '';
    this.go({ kind: 'email' });
    return r;
  }
}
