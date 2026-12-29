// Account emails (sign-in or sign-up code, confirming an address, resetting a password) go out with ONE descaps-wide
// Resend key, kept once in the shared database, encrypted under ACCOUNTS_SECRET. A group's emails are not sent here:
// they use that group's own key (Potluck's groups.mail_key), as before.
import { refuse } from '../groups/utils.ts';
import { message } from '../groups/messages.ts';
import { DEFAULT_LANG, type Lang } from '../i18n/index.ts';
import { encryptText, decryptText } from './crypto.ts';
import { throttle, LIMITS, CODE_MINUTES, type CodePurpose } from './codes.ts';
import type { AccountsConfig } from './config.ts';

/** The row of descaps_settings holding the encrypted { key, from }. */
export const ACCOUNT_MAIL_SETTING = 'accounts.mail';
export interface AccountMailer {
  key: string;
  from: string;
}

/** The descaps-wide sender, decrypted, or null when none is saved. */
export async function accountMailer(cfg: AccountsConfig): Promise<AccountMailer | null> {
  const row = await cfg.db.prepare('SELECT value FROM descaps_settings WHERE key=?').bind(ACCOUNT_MAIL_SETTING).first<{ value: string }>();
  if (!row) return null;
  try {
    return JSON.parse(await decryptText(cfg.secret, row.value)) as AccountMailer;
  } catch {
    return refuse(500, 'account.notConfigured');
  } // another secret than the one that encrypted it
}
/** The SQL statement that saves the sender, encrypted (see scripts/account-mail.ts). */
export async function saveAccountMailerStmt(cfg: AccountsConfig, m: AccountMailer): Promise<D1PreparedStatement> {
  return cfg.db
    .prepare(
      'INSERT INTO descaps_settings (key,value,updated) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated',
    )
    .bind(ACCOUNT_MAIL_SETTING, await encryptText(cfg.secret, JSON.stringify(m)), new Date().toISOString());
}

export interface Mail {
  subject: string;
  text: string;
  html: string;
}
/**
 * Sends an account email. `fromName` replaces the sender's display name (the app's name: an email whose sender does
 * not match its content is classed as junk). Locally (dev) without a saved key, or with the key `simulated`, nothing
 * is sent: the email is logged and { simulated: true } returned, so the app may show the code.
 */
export async function sendAccountMail(cfg: AccountsConfig, to: string, mail: Mail, fromName?: string): Promise<{ simulated?: true }> {
  const m = await accountMailer(cfg);
  if (!m || m.key === 'simulated') {
    if (!cfg.dev) return refuse(503, 'account.mailNotConfigured');
    console.log(`[simulated email] to ${to}: ${mail.subject}\n${mail.text}`);
    return { simulated: true };
  }
  await throttle(cfg.db, 'day:app', LIMITS.perDay, 86400000, 'account.tooManyMailsToday');
  const address = /<([^<>]+)>/.exec(m.from)?.[1] || m.from;
  const from = fromName ? `"${fromName.replace(/["\\<>]/g, '')}" <${address}>` : m.from;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${m.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: mail.subject, html: mail.html, text: mail.text }),
  });
  if (!r.ok) {
    console.log('Resend', r.status, await r.text());
    refuse(502, 'account.mailFailed');
  }
  return {};
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** An email of plain paragraphs, its texts escaped. */
export const mailText = (subject: string, paragraphs: readonly string[]): Mail => ({
  subject,
  text: paragraphs.join('\n\n'),
  html: paragraphs.map(p => `<p>${esc(p)}</p>`).join(''),
});
/**
 * The text of an account email, in a language: `html` is the inner part, which each app puts in its own frame.
 * The code shows as "123 456".
 */
export function accountMail(purpose: CodePurpose, o: { code: string; app: string; host: string }, lang: Lang = DEFAULT_LANG): Mail {
  const code = `${o.code.slice(0, 3)} ${o.code.slice(3)}`,
    p = { app: o.app, host: o.host, minutes: CODE_MINUTES };
  const t = (k: 'subject' | 'intro' | 'outro') => message(`mail.${purpose}.${k}`, p, lang);
  const ignore = message('mail.ignore', p, lang);
  return {
    subject: t('subject'),
    text: `${t('intro')}\n\n${code}\n\n${t('outro')}\n${ignore}`,
    html:
      `<p>${esc(t('intro'))}</p><p style="font-size:30px;font-weight:bold;letter-spacing:4px;margin:18px 0">${code}</p>` +
      `<p>${esc(t('outro'))}</p><p style="color:#777;font-size:13px">${esc(ignore)}</p>`,
  };
}
