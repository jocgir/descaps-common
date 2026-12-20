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
  b64(crypto.getRandomValues(new Uint8Array(n))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** A uniform 6-digit code. */
export function sixDigits(): string {
  const max = 4294967296 - (4294967296 % 1000000);
  let x: number;
  do { x = crypto.getRandomValues(new Uint32Array(1))[0]; } while (x >= max);
  return String(x % 1000000).padStart(6, '0');
}

// ---------- passwords ----------

/** PBKDF2-SHA256 iterations for new passwords: Cloudflare Workers refuse more than 100,000. Each hash stores its own
 *  count, so raising it later only applies to passwords set afterwards (and to the next sign-in, see needsRehash). */
export const PBKDF2_ITERATIONS = 100_000;
export interface PasswordHash { hash: string; salt: string; iter: number }

export async function hashPassword(password: string, salt?: string, iter = PBKDF2_ITERATIONS): Promise<PasswordHash> {
  const s = salt ?? hex(crypto.getRandomValues(new Uint8Array(16)));
  const k = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(s), iterations: iter }, k, 256);
  return { hash: hex(bits), salt: s, iter };
}
export async function checkPassword(password: string, stored: PasswordHash): Promise<boolean> {
  return sameText((await hashPassword(password, stored.salt, stored.iter)).hash, stored.hash);
}
export const needsRehash = (stored: Pick<PasswordHash, 'iter'>): boolean => stored.iter < PBKDF2_ITERATIONS;

// ---------- secrets kept in the database ----------

// AES-GCM, the key being the SHA-256 of a secret held by the app; stored as "iv.ciphertext" in base64. The same format
// as Potluck's group keys (groups.mail_key under CONFIG_KEY), with another secret.
async function aesKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(secret)), 'AES-GCM', false, ['encrypt', 'decrypt']);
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
