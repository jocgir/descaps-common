// Emails that tell an account's owner of a change to how it is signed in to (a passkey added, an address added, removed
// or made primary), so that whoever got hold of a session cannot make it in silence. The emails of a day are few and
// shared by everyone (Resend's free tier): these notices have a part of them, and each account a few a day.
import { message } from '../groups/messages.ts';
import type { MessageKey } from '../groups/messages.ts';
import type { Lang } from '../i18n/index.ts';
import type { AccountsConfig } from './config.ts';
import { LIMITS, throttle, uncount, underLimit } from './codes.ts';
import { mailText, type Mail } from './mail.ts';

/** Notices a day for everyone: less than half of the day's emails (LIMITS.perDay), so that they never use up the codes'. */
export const NOTICES_PER_DAY = 40;
/** Per account and per day: addresses added, and other changes of address told. */
export const ADDRESS_LIMITS = { addedPerDay: 5, changesToldPerDay: 6 };
const DAY = 86400000;

/** Someone to tell: a confirmed address of the account, and the language the account chose. */
export interface Told {
  email: string;
  lang: string | null;
}
/** Who is told of a change: the account's primary address and its oldest one, no more. */
export async function noticeAudience(db: D1Database, accountId: string): Promise<Told[]> {
  return (
    await db
      .prepare(
        'SELECT e.email, a.lang FROM account_emails e JOIN accounts a ON a.id=e.account_id WHERE a.id=? ORDER BY e.email=a.email DESC, e.confirmed, e.email LIMIT 2',
      )
      .bind(accountId)
      .all<Told>()
  ).results;
}

/** An account's own daily limit on a kind of change: its counter, its limit, and the refusal past it. */
export interface NoticeLimit {
  key: string;
  perDay: number;
  refusal: MessageKey;
}
/**
 * Refuses a change that `mails` emails could not tell of today (`codes`: and that many codes, sent before it). `count`: the
 * change is happening, so it counts; returns what takes the count back. On a local run, emails are only simulated: nothing is refused nor counted.
 */
export async function canBeTold(
  cfg: AccountsConfig,
  mails: number,
  own: NoticeLimit,
  count: boolean,
  codes = 0,
): Promise<D1PreparedStatement[]> {
  if (cfg.dev) return [];
  const { db } = cfg;
  await underLimit(db, 'day:app', LIMITS.perDay - mails - codes + 1, DAY, 'account.tooManyMailsToday');
  await underLimit(db, 'day:pkmail', NOTICES_PER_DAY - mails + 1, DAY, 'account.tooManyMailsToday');
  await underLimit(db, own.key, own.perDay, DAY, own.refusal);
  if (!count) return [];
  await throttle(db, own.key, own.perDay, DAY, own.refusal);
  for (let i = 0; i < mails; i++) await throttle(db, 'day:pkmail', NOTICES_PER_DAY, DAY, 'account.tooManyMailsToday');
  return [uncount(db, own.key), ...Array.from({ length: mails }, () => uncount(db, 'day:pkmail'))];
}
/** Adding an address: refused rather than done in silence. */
export const addressLimit = (accountId: string): NoticeLimit => ({
  key: 'addrday:' + accountId,
  perDay: ADDRESS_LIMITS.addedPerDay,
  refusal: 'account.tooManyMailsToday',
});
/** Removing an address or making it primary: past this, it is done all the same, but no longer told. Refusing it would let
 *  an intruder who used up the limits keep the owner from putting things right. */
export const changeLimit = (accountId: string): NoticeLimit => ({
  key: 'chgday:' + accountId,
  perDay: ADDRESS_LIMITS.changesToldPerDay,
  refusal: 'account.tooManyMailsToday',
});

/** What happened to an address. */
export type AddressChange = 'added' | 'removed' | 'primary';
/** The email sent when an address of the account changes. */
export function addressMail(change: AddressChange, o: { email: string; app: string; host: string }, lang: Lang): Mail {
  const t = (k: 'subject' | AddressChange | 'outro'): string => message(`mail.address.${k}`, o, lang);
  return mailText(t('subject'), [t(change), t('outro')]);
}
