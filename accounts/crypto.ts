// Hashes, random values, passwords and secret encryption, through WebCrypto only (Workers and Node alike).
// Nothing secret is stored in clear: session tokens and codes as hashes, passwords as PBKDF2, keys encrypted.

const enc = new TextEncoder();
export const hex = (b: ArrayBuffer | Uint8Array): string => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from((s.match(/../g) || []).map(x => parseInt(x, 16)));
export const b64 = (u: Uint8Array): string => btoa(String.fromCharCode(...u));
export const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export async function sha256(s: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}
/** HMAC-SHA256 of a text under a secret, in hex. */
export async function hmac(secret: string, s: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(s)));
}
/** Two texts compared in constant time for their length (hashes of the same size). */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
/** A random url-safe token of n bytes. */
export const randomToken = (n = 32): string =>
  b64(crypto.getRandomValues(new Uint8Array(n)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
/** A uniform 6-digit code. */
export function sixDigits(): string {
  const max = 4294967296 - (4294967296 % 1000000);
  let x: number;
  do {
    x = crypto.getRandomValues(new Uint32Array(1))[0];
  } while (x >= max);
  return String(x % 1000000).padStart(6, '0');
}

// ---------- passwords ----------

/** PBKDF2-SHA256 iterations for new passwords: Cloudflare Workers refuse more than 100,000. Each hash stores its own
 *  count, so raising it later only applies to passwords set afterwards (and to the next sign-in, see needsRehash). */
export const PBKDF2_ITERATIONS = 100_000;
/**
 * How new passwords are hashed. 0: PBKDF2 of the password itself (every hash made before 1.5.0). 1: PBKDF2 of the
 * password's HMAC-SHA256 under the pepper, a key derived from ACCOUNTS_SECRET: a copy of the database alone is then of
 * no use to guess passwords, the secret being only in the apps. Each hash stores its version (accounts.pw_ver).
 */
export const PASSWORD_VERSION = 1;
export interface PasswordHash {
  hash: string;
  salt: string;
  iter: number;
  ver: number;
}

/** The pepper: a key derived from the apps' shared secret, used for nothing else. */
const pepperOf = (secret: string): Promise<string> => hmac(secret, 'descaps:password-pepper:1');

/**
 * Hashes a password. With the apps' secret (`pepper`), the password is first HMAC'd under the pepper (version 1);
 * without it, the password itself is hashed (version 0, only to check old hashes).
 */
export async function hashPassword(
  password: string,
  salt?: string,
  iter = PBKDF2_ITERATIONS,
  pepper?: string | null,
): Promise<PasswordHash> {
  const s = salt ?? hex(crypto.getRandomValues(new Uint8Array(16)));
  const clear = password.normalize('NFC');
  const input = pepper ? await hmac(await pepperOf(pepper), clear) : clear;
  const k = await crypto.subtle.importKey('raw', enc.encode(input), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(s), iterations: iter }, k, 256);
  return { hash: hex(bits), salt: s, iter, ver: pepper ? PASSWORD_VERSION : 0 };
}
/** Checks a password against a stored hash of any version (a peppered one needs the apps' secret). */
export async function checkPassword(
  password: string,
  stored: Omit<PasswordHash, 'ver'> & { ver?: number | null },
  pepper?: string | null,
): Promise<boolean> {
  const ver = stored.ver ?? 0;
  if (ver > 0 && !pepper) throw new Error('A peppered password hash needs ACCOUNTS_SECRET');
  return sameText((await hashPassword(password, stored.salt, stored.iter, ver > 0 ? pepper : null)).hash, stored.hash);
}
/** A stored hash made with fewer iterations or an older version: it is made again at the next successful sign-in. */
export const needsRehash = (stored: { iter: number; ver?: number | null }): boolean =>
  stored.iter < PBKDF2_ITERATIONS || (stored.ver ?? 0) < PASSWORD_VERSION;

// ---------- secrets kept in the database ----------

// AES-GCM, the key being the SHA-256 of a secret held by the app; stored as "iv.ciphertext" in base64. The same format
// as Potluck's group keys (groups.mail_key under CONFIG_KEY), with another secret.
async function aesKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(secret)), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}
export async function encryptText(secret: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(text)));
  return b64(iv) + '.' + b64(ct);
}
export async function decryptText(secret: string, blob: string): Promise<string> {
  const [iv, ct] = blob.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(secret), unb64(ct)));
}
