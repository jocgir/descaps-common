// An account's images: up to 6 square pictures of the person, kept in the shared database. One is the default; in
// each app the person may pick « the image used here », and without a choice the app shows the default.
//
// - The page makes each image a 256-pixel square in WebP (about 20 KB) before sending it, as a data: URL; a browser
//   that cannot encode WebP (older Safari) sends JPEG. The server checks the type from the bytes, and the size.
// - The image's id is random and never reused: it is also its version, so its address (imageUrl) is cached for good
//   (a new image is a new id). The address needs no session: the id cannot be guessed, and is only shown to the people
//   who see the person in an app (their groups), like a photo in a shared album.
import { refuse, now, rid } from '../groups/utils.ts';
import { APP_IDS, type AppId } from '../apps/index.ts';
import { unb64 } from './crypto.ts';

export const MAX_IMAGES = 6;
/** The square side the page makes, in pixels. */
export const IMAGE_SIZE = 256;
/** At most this many bytes once decoded (the page aims at about 20 KB). */
export const IMAGE_MAX_BYTES = 48 * 1024;
/** The image types accepted, read from the bytes: WebP, or JPEG from a browser that cannot encode WebP. */
const TYPES = ['image/webp', 'image/jpeg'] as const;

export interface AccountImage { id: string; url: string; default: boolean }
export interface AccountImages {
  images: AccountImage[];
  /** The default image's id, or null. */
  default: string | null;
  /** The image this app was told to use, or null (then it uses the default). */
  here: string | null;
  /** What this app shows: its choice, else the default, or null. */
  used: string | null;
}

export const isAppId = (x: unknown): x is AppId => typeof x === 'string' && (APP_IDS as readonly string[]).includes(x);
/** The cacheable address of an image, under the app's route for images (e.g. /api/account/images). */
export const imageUrl = (base: string, id: string): string => `${base.replace(/\/$/, '')}/${encodeURIComponent(id)}`;

/** The type of some image bytes (WebP or JPEG), else null. */
export function imageBytesType(b: Uint8Array): (typeof TYPES)[number] | null {
  const s = (i: number, n: number): string => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length > 12 && s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}
/** A data: URL's type and bytes, or null when it is not a base64 image. */
function decode(data: string): { type: string; bytes: Uint8Array } | null {
  const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!m) return null;
  try { return { type: m[1], bytes: unb64(m[2]) }; } catch { return null; }
}
/** A valid image from the page, or a refusal: a data: URL of a WebP (or JPEG) of at most IMAGE_MAX_BYTES, whose bytes
 *  are of the type it says. */
export function cleanImage(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > IMAGE_MAX_BYTES * 1.4 + 64) refuse(413, 'account.imageTooBig', { kb: IMAGE_MAX_BYTES / 1024 });
  const d = decode(raw as string);
  if (!d || !(TYPES as readonly string[]).includes(d.type) || imageBytesType(d.bytes) !== d.type) return refuse(415, 'account.imageType');
  if (d.bytes.length > IMAGE_MAX_BYTES) refuse(413, 'account.imageTooBig', { kb: IMAGE_MAX_BYTES / 1024 });
  return raw as string;
}

/** An account's images (oldest first), its default one and the one an app uses. */
export async function accountImages(db: D1Database, accountId: string, app: AppId, base: string): Promise<AccountImages> {
  const rows = (await db.prepare('SELECT id FROM account_images WHERE account_id=? ORDER BY created, id').bind(accountId).all<{ id: string }>()).results;
  const a = await db.prepare(`SELECT a.image_id, c.image_id here FROM accounts a LEFT JOIN account_app_images c ON c.account_id=a.id AND c.app=? WHERE a.id=?`)
    .bind(app, accountId).first<{ image_id: string | null; here: string | null }>();
  const ids = new Set(rows.map(r => r.id));
  const def = a?.image_id && ids.has(a.image_id) ? a.image_id : null;
  const here = a?.here && ids.has(a.here) ? a.here : null;
  return { images: rows.map(r => ({ id: r.id, url: imageUrl(base, r.id), default: r.id === def })), default: def, here, used: here ?? def };
}

/** Adds an image (at most MAX_IMAGES). The first one becomes the default. Returns its id. */
export async function addImage(db: D1Database, accountId: string, raw: unknown): Promise<string> {
  const data = cleanImage(raw);
  const n = (await db.prepare('SELECT COUNT(*) n FROM account_images WHERE account_id=?').bind(accountId).first<{ n: number }>())?.n ?? 0;
  if (n >= MAX_IMAGES) refuse(409, 'account.tooManyImages', { max: MAX_IMAGES });
  const id = rid(12);
  await db.batch([
    db.prepare('INSERT INTO account_images (id,account_id,data,created) VALUES (?,?,?,?)').bind(id, accountId, data, now()),
    db.prepare('UPDATE accounts SET image_id=? WHERE id=? AND (image_id IS NULL OR image_id NOT IN (SELECT id FROM account_images WHERE account_id=?))')
      .bind(id, accountId, accountId)
  ]);
  return id;
}
/** The id if it is one of the account's images, or a refusal. */
async function ownImage(db: D1Database, accountId: string, raw: unknown): Promise<string> {
  const id = typeof raw === 'string' ? raw : '';
  if (!id || !(await db.prepare('SELECT 1 FROM account_images WHERE id=? AND account_id=?').bind(id, accountId).first())) refuse(404, 'account.imageNotFound');
  return id;
}
/** Removes an image. The apps that used it go back to the default; if it was the default, the oldest image left
 *  becomes the default (or none). */
export async function removeImage(db: D1Database, accountId: string, raw: unknown): Promise<void> {
  const id = await ownImage(db, accountId, raw);
  await db.batch([
    db.prepare('DELETE FROM account_images WHERE id=? AND account_id=?').bind(id, accountId),
    db.prepare('DELETE FROM account_app_images WHERE account_id=? AND image_id=?').bind(accountId, id),
    db.prepare(`UPDATE accounts SET image_id=(SELECT i.id FROM account_images i WHERE i.account_id=?1 ORDER BY i.created, i.id LIMIT 1)
      WHERE id=?1 AND image_id=?2`).bind(accountId, id)
  ]);
}
/** Makes an image the default: every app without its own choice shows it. */
export async function setDefaultImage(db: D1Database, accountId: string, raw: unknown): Promise<void> {
  const id = await ownImage(db, accountId, raw);
  await db.prepare('UPDATE accounts SET image_id=? WHERE id=?').bind(id, accountId).run();
}
/** « The image used here »: the image an app shows for the account, or null to follow the default again. */
export async function chooseAppImage(db: D1Database, accountId: string, app: AppId, raw: unknown): Promise<void> {
  if (!isAppId(app)) refuse(400, 'account.imageNotFound');
  if (raw == null || raw === '') {
    await db.prepare('DELETE FROM account_app_images WHERE account_id=? AND app=?').bind(accountId, app).run();
    return;
  }
  const id = await ownImage(db, accountId, raw);
  await db.prepare('INSERT INTO account_app_images (account_id,app,image_id) VALUES (?,?,?) ON CONFLICT(account_id,app) DO UPDATE SET image_id=excluded.image_id')
    .bind(accountId, app, id).run();
}

/** The SQL of the image an app shows for account a (alias of accounts): its choice, else the default. The app id is
 *  checked by the caller (isAppId): one of three fixed words. */
const USED = (app: string) => `COALESCE((SELECT c.image_id FROM account_app_images c WHERE c.account_id=a.id AND c.app='${app}'), a.image_id)`;

/** The image each of some accounts shows in an app (accounts without one are left out). */
export async function appImageIds(db: D1Database, accountIds: readonly string[], app: AppId): Promise<Record<string, string>> {
  if (!isAppId(app) || !accountIds.length) return {};
  const out: Record<string, string> = {};
  // D1 limits a statement to 100 bound parameters.
  for (let i = 0; i < accountIds.length; i += 90) {
    const ids = accountIds.slice(i, i + 90);
    const r = await db.prepare(`SELECT a.id, ${USED(app)} image FROM accounts a WHERE a.id IN (${ids.map(() => '?').join(',')})`).bind(...ids)
      .all<{ id: string; image: string | null }>();
    for (const x of r.results) if (x.image) out[x.id] = x.image;
  }
  return out;
}
/**
 * The image each member of a group shows in an app, by member id: the image of the account the member belongs to (by
 * confirmed address, or an old link tie, as membership.ts's MINE), for members with such an account and an image.
 */
export async function memberImageIds(db: D1Database, groupId: string, app: AppId): Promise<Record<string, string>> {
  if (!isAppId(app)) return {};
  const r = await db.prepare(`SELECT m.id, ${USED(app)} image FROM members m JOIN accounts a ON a.id = COALESCE(
      (SELECT e.account_id FROM account_emails e WHERE e.email=m.email),
      CASE WHEN m.email IS NULL OR NOT EXISTS (SELECT 1 FROM account_emails e WHERE e.account_id=m.account_id) THEN m.account_id END)
    WHERE m.group_id=?`).bind(groupId).all<{ id: string; image: string | null }>();
  return Object.fromEntries(r.results.filter(x => x.image).map(x => [x.id, x.image!]));
}

/** GET of an image by id: its bytes, cached for good (the id is its version), or 404. No session needed. */
export async function serveImage(db: D1Database, raw: unknown): Promise<Response> {
  const id = typeof raw === 'string' ? raw : '';
  const row = id ? await db.prepare('SELECT data FROM account_images WHERE id=?').bind(id).first<{ data: string }>() : null;
  const d = row && decode(row.data);
  if (!d) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  return new Response(d.bytes, {
    headers: { 'content-type': d.type, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' }
  });
}
