// Passkeys (Face ID, Touch ID, a fingerprint, a security key): one signs in to every app of descaps.ca. They come on top
// of emailed codes and passwords, which stay the way back in: only an account with a confirmed address may add one.
//
// - Each ceremony answers a random challenge kept here (hashed), for one purpose, for a few minutes, used up by the
//   first answer, right or wrong. A challenge to add a passkey is also tied to the account that asked.
// - The answer must come from the very address it is posted to, one of PASSKEY_ORIGINS, never from another site's frame,
//   and the person must have been verified (a face, a finger, a code), not only present.
// - Signing in asks for no address, and every refusal is the same: nothing says whether an account or a passkey exists.
// - The checks themselves (CBOR, COSE keys, signatures) are @simplewebauthn/server's, loaded only when a passkey is used.
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { refuse, now, clip } from '../groups/utils.ts';
import { message } from '../groups/messages.ts';
import type { Lang } from '../i18n/index.ts';
import { sha256, randomToken } from './crypto.ts';
import { LIMITS, throttle, uncount, underLimit } from './codes.ts';
import { needConfirmedEmail } from './accounts.ts';
import { mailText, type Mail } from './mail.ts';
import { passkeySite, type PasskeySite } from './passkeySite.ts';
import type { AccountsConfig } from './config.ts';
import type { PasskeyCreation, PasskeyRequest, PasskeyView } from './pageTypes.ts';

export type { PasskeyCreation, PasskeyRequest, PasskeyView } from './pageTypes.ts';
export { PASSKEY_ORIGINS, PASSKEY_RP_ID, passkeySite, type PasskeySite } from './passkeySite.ts';

/** Passkeys per account. */
export const MAX_PASSKEYS = 10;
export const PASSKEY_NAME_MAX = 60;
/** How long a challenge lives. */
export const PASSKEY_MINUTES = 10;
/** Per IP address: challenges to sign in (each visit to a sign-in page takes one) and wrong answers, in 15 minutes. Per
 *  account: challenges to add a passkey, in an hour, and passkeys added, in a day. For everyone: emails about added
 *  passkeys, in a day, less than half of the day's (LIMITS.perDay), so that they never use up the codes'. */
export const PASSKEY_LIMITS = {
  startPerIp: 100,
  wrongPerIp: 30,
  windowMs: 15 * 60000,
  addPerAccount: 20,
  addWindowMs: 3600000,
  addedPerDay: 5,
  noticesPerDay: 40,
};
const DAY = 86400000;
/** ES256 (every device) and RS256 (Windows Hello). */
const ALGORITHMS = [-7, -257];

type ChallengePurpose = 'signin' | 'add';

const siteOf = (cfg: AccountsConfig, req: Request): PasskeySite =>
  passkeySite(req.url, cfg.dev) ?? refuse(400, 'account.passkeyUnavailable');

/** The user handle an authenticator keeps with the passkey. The prefix keeps it apart from an app's own passkeys (e.g.
 *  Pissenlit's garden) where both have the same rp.id, on a local run. */
const userHandle = (accountId: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode('signin:' + accountId);
const b64url = (u: Uint8Array): string =>
  btoa(String.fromCharCode(...u))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const unb64url = (s: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

/** What a request sent, if it is a text. */
const text = (x: unknown): string => (typeof x === 'string' ? x : '');

async function newChallenge(db: D1Database, purpose: ChallengePurpose, accountId: string | null): Promise<string> {
  const challenge = randomToken(32),
    t = Date.now();
  await db.batch([
    db.prepare('DELETE FROM passkey_challenges WHERE expires<?').bind(t),
    db
      .prepare('INSERT INTO passkey_challenges (hash,purpose,account_id,expires) VALUES (?,?,?,?)')
      .bind(await sha256(challenge), purpose, accountId, t + PASSKEY_MINUTES * 60000),
  ]);
  return challenge;
}
/** What the browser says it answered. */
interface ClientData {
  challenge: string;
  crossOrigin: boolean;
}
function clientData(response: unknown): ClientData | null {
  try {
    const raw = (response as { response: { clientDataJSON: string } }).response.clientDataJSON;
    const c = JSON.parse(new TextDecoder().decode(unb64url(raw))) as Record<string, unknown>;
    return typeof c.challenge === 'string' ? { challenge: c.challenge, crossOrigin: !!c.crossOrigin } : null;
  } catch {
    return null;
  }
}
/** Uses up the challenge an answer names, and returns it; refuses one unknown, expired, already used or made for
 *  something else. One statement: the same answer sent twice at once works once. */
async function useChallenge(db: D1Database, purpose: ChallengePurpose, accountId: string | null, response: unknown): Promise<string> {
  const c = clientData(response);
  if (!c || c.crossOrigin) return refuse(400, 'account.passkeyRefused');
  const used = await db
    .prepare('DELETE FROM passkey_challenges WHERE hash=? AND purpose=? AND account_id IS ? AND expires>=? RETURNING hash')
    .bind(await sha256(c.challenge), purpose, accountId, Date.now())
    .first();
  return used ? c.challenge : refuse(400, 'account.passkeyExpired');
}

// ---------- signing in ----------

/** What the browser needs to ask for a passkey, whoever's it is: no address is given, so nothing is said of one. */
export async function startPasskeySignIn(cfg: AccountsConfig, req: Request, ip: string | null): Promise<PasskeyRequest> {
  const site = siteOf(cfg, req);
  await throttle(cfg.db, 'pkstart:' + (ip || 'local'), PASSKEY_LIMITS.startPerIp, PASSKEY_LIMITS.windowMs, 'account.tooManyPasskeyTries');
  return {
    challenge: await newChallenge(cfg.db, 'signin', null),
    rpId: site.rpId,
    allowCredentials: [],
    userVerification: 'required',
    timeout: PASSKEY_MINUTES * 60000,
  };
}

/** The passkey's answer: the account it signs in to, or a refusal, the same whatever is wrong. */
export async function finishPasskeySignIn(
  cfg: AccountsConfig,
  req: Request,
  o: { response: unknown; ip: string | null },
): Promise<{ accountId: string; email: string | null }> {
  const { db } = cfg,
    site = siteOf(cfg, req),
    ipKey = 'pk:' + (o.ip || 'local');
  // Counted before anything is checked, taken back once it is right, as for passwords.
  await throttle(db, ipKey, PASSKEY_LIMITS.wrongPerIp, PASSKEY_LIMITS.windowMs, 'account.tooManyPasskeyTries');
  const expectedChallenge = await useChallenge(db, 'signin', null, o.response);
  const response = o.response as AuthenticationResponseJSON;
  const key = await db
    .prepare(
      'SELECT p.id, p.public_key, p.counter, a.id account_id, a.email FROM account_passkeys p JOIN accounts a ON a.id=p.account_id WHERE p.id=?',
    )
    .bind(text(response.id))
    .first<{ id: string; public_key: string; counter: number; account_id: string; email: string | null }>();
  // The authenticator also names the account, as it was told when the passkey was made.
  if (!key || response.response.userHandle !== b64url(userHandle(key.account_id))) return refuse(400, 'account.passkeyRefused');
  let counter: number;
  try {
    const { verifyAuthenticationResponse } = await import('@simplewebauthn/server');
    const r = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: site.origin,
      expectedRPID: site.rpId,
      requireUserVerification: true,
      credential: { id: key.id, publicKey: unb64url(key.public_key), counter: key.counter },
    });
    if (!r.verified) return refuse(400, 'account.passkeyRefused');
    counter = r.authenticationInfo.newCounter;
  } catch (e) {
    console.log('Passkey refused:', (e as Error).message);
    return refuse(400, 'account.passkeyRefused');
  }
  // A counter that did not grow means a copied security key (checked above, and again here against an answer sent at the
  // same time). A synced passkey always says 0, which is fine. The passkey may also have been removed in the meantime.
  const saved = await db
    .prepare('UPDATE account_passkeys SET counter=?1, used=?2 WHERE id=?3 AND account_id=?4 AND (counter<?1 OR (counter=0 AND ?1=0))')
    .bind(counter, now(), key.id, key.account_id)
    .run();
  if (!saved.meta.changes) return refuse(400, 'account.passkeyRefused');
  await uncount(db, ipKey).run();
  return { accountId: key.account_id, email: key.email };
}

// ---------- « My account » ----------

/** Who is told of an added passkey: the account's primary address and its oldest one. No more: the emails of a day are few,
 *  and shared by everyone. */
export async function passkeyAudience(db: D1Database, accountId: string): Promise<{ email: string; lang: string | null }[]> {
  return (
    await db
      .prepare(
        'SELECT e.email, a.lang FROM account_emails e JOIN accounts a ON a.id=e.account_id WHERE a.id=? ORDER BY e.email=a.email DESC, e.confirmed, e.email LIMIT 2',
      )
      .bind(accountId)
      .all<{ email: string; lang: string | null }>()
  ).results;
}
/** Refuses an addition nobody could be told of today: a passkey is never added in silence because the emails ran out.
 *  `count`: the addition is happening, so it counts; returns what takes the count back. On a local run, emails are only
 *  simulated. */
async function canBeTold(cfg: AccountsConfig, accountId: string, count: boolean): Promise<D1PreparedStatement[]> {
  if (cfg.dev) return [];
  const { db } = cfg,
    mails = (await passkeyAudience(db, accountId)).length,
    { addedPerDay, noticesPerDay } = PASSKEY_LIMITS;
  await underLimit(db, 'day:app', LIMITS.perDay - mails + 1, DAY, 'account.tooManyMailsToday');
  await underLimit(db, 'day:pkmail', noticesPerDay - mails + 1, DAY, 'account.tooManyMailsToday');
  await underLimit(db, 'pkday:' + accountId, addedPerDay, DAY, 'account.tooManyPasskeyTries');
  if (!count) return [];
  await throttle(db, 'pkday:' + accountId, addedPerDay, DAY, 'account.tooManyPasskeyTries');
  for (let i = 0; i < mails; i++) await throttle(db, 'day:pkmail', noticesPerDay, DAY, 'account.tooManyMailsToday');
  return [uncount(db, 'pkday:' + accountId), ...Array.from({ length: mails }, () => uncount(db, 'day:pkmail'))];
}

/** An account's passkeys, oldest first. */
export async function accountPasskeys(db: D1Database, accountId: string): Promise<PasskeyView[]> {
  return (
    await db
      .prepare('SELECT id, name, created, used FROM account_passkeys WHERE account_id=? ORDER BY created, id')
      .bind(accountId)
      .all<PasskeyView>()
  ).results;
}

/** What the browser needs to make a passkey for a signed-in account. */
export async function startAddPasskey(cfg: AccountsConfig, req: Request, accountId: string): Promise<PasskeyCreation> {
  const { db } = cfg,
    site = siteOf(cfg, req);
  // The way back in if every passkey is lost, and where the addition is told.
  const email = await needConfirmedEmail(db, accountId);
  const have = (
    await db
      .prepare('SELECT id, transports FROM account_passkeys WHERE account_id=?')
      .bind(accountId)
      .all<{ id: string; transports: string | null }>()
  ).results;
  if (have.length >= MAX_PASSKEYS) refuse(400, 'account.tooManyPasskeys', { max: MAX_PASSKEYS });
  await canBeTold(cfg, accountId, false); // before the device makes a passkey that would be refused
  await throttle(db, 'pkadd:' + accountId, PASSKEY_LIMITS.addPerAccount, PASSKEY_LIMITS.addWindowMs, 'account.tooManyPasskeyTries');
  return {
    challenge: await newChallenge(db, 'add', accountId),
    rp: { id: site.rpId, name: PASSKEY_RP_NAME },
    user: { id: b64url(userHandle(accountId)), name: email, displayName: email },
    pubKeyCredParams: ALGORITHMS.map(alg => ({ type: 'public-key', alg })),
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: have.map(k => ({
      type: 'public-key',
      id: k.id,
      ...(k.transports ? { transports: k.transports.split(',') } : {}),
    })),
    attestation: 'none',
    timeout: PASSKEY_MINUTES * 60000,
  };
}
/** The name systems show beside the passkey. */
export const PASSKEY_RP_NAME = 'descaps.ca';

/** A passkey's name, on one line. */
const cleanName = (raw: unknown): string | null => clip(text(raw).replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' '), PASSKEY_NAME_MAX);

/** The new passkey: checked, then kept for the account. Returns its id. */
export async function finishAddPasskey(
  cfg: AccountsConfig,
  req: Request,
  accountId: string,
  o: { response: unknown; name: unknown },
): Promise<string> {
  const { db } = cfg,
    site = siteOf(cfg, req);
  const expectedChallenge = await useChallenge(db, 'add', accountId, o.response);
  await needConfirmedEmail(db, accountId);
  const response = o.response as RegistrationResponseJSON;
  let credential: { id: string; publicKey: Uint8Array; counter: number };
  try {
    const [{ verifyRegistrationResponse }, { decodeAttestationObject }] = await Promise.all([
      import('@simplewebauthn/server'),
      import('@simplewebauthn/server/helpers'),
    ]);
    // No attestation is asked for, so none with a certificate is read: checking one may fetch an address it names.
    const attestation = decodeAttestationObject(unb64url(response.response.attestationObject));
    const fmt = attestation.get('fmt');
    if (fmt !== 'none' && (fmt !== 'packed' || attestation.get('attStmt').get('x5c'))) throw new Error(`Attestation ${fmt}`);
    const r = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: site.origin,
      expectedRPID: site.rpId,
      requireUserVerification: true,
      supportedAlgorithmIDs: ALGORITHMS,
    });
    if (!r.verified) return refuse(400, 'account.passkeyNotAdded');
    credential = r.registrationInfo.credential;
  } catch (e) {
    console.log('Passkey not added:', (e as Error).message);
    return refuse(400, 'account.passkeyNotAdded');
  }
  const takeBack = await canBeTold(cfg, accountId, true);
  const transports = Array.isArray(response.response.transports)
    ? response.response.transports.filter(t => /^[a-z-]{1,20}$/.test(text(t))).slice(0, 8)
    : [];
  // One statement: neither the limit nor another account's passkey can be passed over by requests sent at once.
  const r = await db
    .prepare(
      `INSERT INTO account_passkeys (id,account_id,name,public_key,counter,transports,created)
       SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE (SELECT COUNT(*) FROM account_passkeys WHERE account_id=?2)<?8
       ON CONFLICT(id) DO NOTHING`,
    )
    .bind(
      credential.id,
      accountId,
      cleanName(o.name) ?? PASSKEY_RP_NAME,
      b64url(credential.publicKey),
      credential.counter,
      transports.join(',') || null,
      now(),
      MAX_PASSKEYS,
    )
    .run();
  if (!r.meta.changes) {
    if (takeBack.length) await db.batch(takeBack);
    refuse(400, 'account.passkeyNotAdded');
  }
  return credential.id;
}
export async function renamePasskey(db: D1Database, accountId: string, id: unknown, name: unknown): Promise<void> {
  const n = cleanName(name) ?? refuse(400, 'account.passkeyNameRequired');
  const r = await db.prepare('UPDATE account_passkeys SET name=? WHERE id=? AND account_id=?').bind(n, text(id), accountId).run();
  if (!r.meta.changes) refuse(404, 'account.passkeyNotFound');
}
/** Removes a passkey: it signs in no more. The sessions it opened stay (« Sign out of all my devices » ends them). */
export async function removePasskey(db: D1Database, accountId: string, id: unknown): Promise<void> {
  const r = await db.prepare('DELETE FROM account_passkeys WHERE id=? AND account_id=?').bind(text(id), accountId).run();
  if (!r.meta.changes) refuse(404, 'account.passkeyNotFound');
}

// ---------- offering one after a sign-in by code ----------

/** Whether to offer a passkey to an account that just signed in by code: once per account, never if it has one, and not on
 *  a day when one could not be added (refused, then): the offer would be lost. */
export async function offerPasskey(cfg: AccountsConfig, req: Request, accountId: string): Promise<boolean> {
  if (!passkeySite(req.url, cfg.dev)) return false;
  const offer = !!(await cfg.db
    .prepare(
      'SELECT 1 FROM accounts WHERE id=?1 AND passkey_asked IS NULL AND NOT EXISTS (SELECT 1 FROM account_passkeys WHERE account_id=?1)',
    )
    .bind(accountId)
    .first());
  if (offer) await canBeTold(cfg, accountId, false);
  return offer;
}
/** The offer was shown: it is not made again, in any app. */
export async function passkeyOffered(db: D1Database, accountId: string): Promise<void> {
  await db.prepare('UPDATE accounts SET passkey_asked=? WHERE id=? AND passkey_asked IS NULL').bind(now(), accountId).run();
}

// ---------- telling the person ----------

/** The email sent when a passkey is added. The passkey's name is left out: whoever added it chose it. */
export function passkeyMail(o: { app: string; host: string }, lang: Lang): Mail {
  const t = (k: 'subject' | 'intro' | 'outro'): string => message(`mail.passkey.${k}`, o, lang);
  return mailText(t('subject'), [t('intro'), t('outro')]);
}
