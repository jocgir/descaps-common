// The person's chosen language, kept on their account so it follows them to every device and every app.
import { isLang, type Lang } from '../i18n/index.ts';

/** The account's chosen language, or null (then the browser decides). */
export async function accountLang(db: D1Database, accountId: string | null | undefined): Promise<Lang | null> {
  if (!accountId) return null;
  const row = await db.prepare('SELECT lang FROM accounts WHERE id = ?').bind(accountId).first<{ lang: string | null }>();
  return isLang(row?.lang) ? row.lang : null;
}

/** Keeps a language choice on the account (null forgets it). */
export async function setAccountLang(db: D1Database, accountId: string, lang: Lang | null): Promise<void> {
  await db
    .prepare('UPDATE accounts SET lang = ? WHERE id = ?')
    .bind(lang && isLang(lang) ? lang : null, accountId)
    .run();
}
