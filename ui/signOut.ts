// Signing out of this browser, the same call in every app of descaps.ca: a POST to signInApi's `/signout` with a JSON
// body. The body matters: each app's API router refuses a write that is not JSON (415, its guard against cross-site
// forms), so a bare POST would leave the session open. It never throws: a failed or refused call resolves to false,
// so the app still forgets what it shows of the account and draws the signed-out page.
import type { SignInRequest } from './signInFlow.ts';

async function defaultRequest<T>(method: 'POST', url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json().catch(() => null)) as T;
}

/**
 * Signs this browser out of every app of the domain: POST `${api}/signout` with `{}` as JSON (e.g. api '/api/auth').
 * `request` is the app's own helper, as for mountSignIn (default: fetch, same-origin). Resolves to true when the server
 * ended the session, false when the call failed (offline, refused); it never rejects.
 */
export async function signOut(api: string, request: SignInRequest = defaultRequest): Promise<boolean> {
  try {
    await request('POST', `${api.replace(/\/+$/, '')}/signout`, {});
    return true;
  } catch {
    return false;
  }
}
