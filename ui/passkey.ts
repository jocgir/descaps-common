// Passkeys in a page: whether they can be used here, making one, asking for one. The browser's own dialogs do the rest;
// @simplewebauthn/browser turns the server's JSON into what they take, and lets one request at a time run.
import {
  WebAuthnAbortService,
  WebAuthnError,
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  platformAuthenticatorIsAvailable,
  sendSignal,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { passkeySite } from '../accounts/passkeySite.ts';
import type { PasskeyCreation, PasskeyIdentity, PasskeyRequest } from '../accounts/pageTypes.ts';

/** This browser can use passkeys, and this address is one they work at (a local run too: the server decides). */
export const passkeysWork = (): boolean => browserSupportsWebAuthn() && !!passkeySite(location.href, true);
/** The browser can offer passkeys in the address field's suggestions. */
export const passkeyAutofillWorks = async (): Promise<boolean> => passkeysWork() && (await browserSupportsWebAuthnAutofill());
/** This very device can check a face, a finger or its code: worth offering a passkey. */
export const deviceMakesPasskeys = async (): Promise<boolean> =>
  passkeysWork() && (await platformAuthenticatorIsAvailable().catch(() => false));

/** Why no passkey was made: given up (or timed out), one is already there, or the device cannot. */
export type PasskeyFailure = 'cancelled' | 'already' | 'failed';
export class PasskeyError extends Error {
  reason: PasskeyFailure;
  constructor(reason: PasskeyFailure) {
    super(reason);
    this.reason = reason;
  }
}
/** Makes a passkey (the browser's dialog); its answer goes to the server. */
export async function makePasskey(options: PasskeyCreation): Promise<unknown> {
  try {
    return await startRegistration({ optionsJSON: options as Parameters<typeof startRegistration>[0]['optionsJSON'] });
  } catch (e) {
    const code = e instanceof WebAuthnError ? e.code : '',
      name = (e as Error).name;
    throw new PasskeyError(
      code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' || name === 'InvalidStateError'
        ? 'already'
        : name === 'NotAllowedError' || name === 'AbortError'
          ? 'cancelled'
          : 'failed',
    );
  }
}
/** Asks for a passkey: in the browser's dialog, or (autofill) among the address field's suggestions, until one is chosen. */
export const askPasskey = (options: PasskeyRequest, autofill = false): Promise<unknown> =>
  startAuthentication({
    optionsJSON: options as Parameters<typeof startAuthentication>[0]['optionsJSON'],
    useBrowserAutofill: autofill,
    verifyBrowserAutofillInput: false,
  });
/** Gives up the request under way. */
export const stopAsking = (): void => WebAuthnAbortService.cancelCeremony();

/** Tells the browser that a passkey was removed from the account, so that it stops offering it (where it can). */
export async function forgetPasskey(id: string): Promise<void> {
  const site = passkeySite(location.href, true);
  if (!site || !browserSupportsWebAuthn()) return;
  await sendSignal({ signalName: 'unknownCredential', rpID: site.rpId, credentialID: id }).catch(() => undefined);
}

const NAMED = 'descaps-passkey-name';
/** Whether this browser was not told this yet; it has been, from now on. Only a mark is kept. */
async function firstTime(what: string): Promise<boolean> {
  try {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(what))),
      mark = [...hash.slice(0, 9)].map(x => x.toString(16).padStart(2, '0')).join('');
    const told = (localStorage.getItem(NAMED) ?? '').split(' ').filter(Boolean);
    if (told.includes(mark)) return false;
    localStorage.setItem(NAMED, [...told, mark].slice(-20).join(' '));
    return true;
  } catch {
    return false; // not known: a name someone chose would be written over each time
  }
}
/** Tells the browser how the account's passkeys are named now, so that those made under another name (or another address)
 *  can be told apart. It reaches this account's passkeys only (rp.id and user handle), renames without removing anything,
 *  and nothing says whether it was done. Once per browser and name: one the person chose since stays. Only through the browser's own function: an extension that puts its own in its
 *  place may keep the passkey and a password in one entry, whose user name must not change. */
export async function namePasskeys(who: PasskeyIdentity): Promise<void> {
  const site = passkeySite(location.href, true),
    signal = (globalThis.PublicKeyCredential as unknown as Record<string, unknown> | undefined)?.signalCurrentUserDetails;
  if (!site || typeof signal !== 'function' || !Function.prototype.toString.call(signal).includes('[native code]')) return;
  if (!(await firstTime(`${site.rpId} ${who.id} ${who.name}`))) return;
  await sendSignal({
    signalName: 'currentUserDetails',
    rpID: site.rpId,
    userID: who.id,
    userName: who.name,
    userDisplayName: who.displayName,
  }).catch(() => undefined);
}

/** What this device is called, for a passkey that stays on it (an iPad says it is a Mac, but has a touch screen). */
export function deviceName(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): string {
  const ua = nav.userAgent;
  if (/Macintosh/.test(ua)) return nav.maxTouchPoints > 1 ? 'iPad' : 'Mac';
  return /iPhone|iPad|Android|Windows|CrOS|Linux/.exec(ua)?.[0].replace('CrOS', 'Chromebook') ?? '';
}
