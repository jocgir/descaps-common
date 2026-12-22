// Prints the SQL that saves the descaps-wide Resend key (account emails) in the shared database, encrypted under
// ACCOUNTS_SECRET. Nothing is sent anywhere: the output goes to a file, then to wrangler, then the file is deleted.
//
//   ACCOUNTS_SECRET=… RESEND_KEY=re_… MAIL_FROM='descaps <comptes@descaps.ca>' \
//     node node_modules/descaps-common/scripts/account-mail.mjs > /tmp/mail.sql
//   npx wrangler d1 execute potluck --remote --file /tmp/mail.sql && rm /tmp/mail.sql
//
// The key `simulated` (with DEV=1 in the apps) sends nothing and logs each email instead.
// Plain JavaScript on the compiled package (dist/, built by `npm install`): Node does not strip TypeScript types for
// files under node_modules, where the apps run it.
import { encryptText } from '../dist/accounts/crypto.js';
import { ACCOUNT_MAIL_SETTING } from '../dist/accounts/mail.js';

const { ACCOUNTS_SECRET: secret, RESEND_KEY: key, MAIL_FROM: from } = process.env;
if (!secret || !key || !from) {
  console.error('Set ACCOUNTS_SECRET, RESEND_KEY and MAIL_FROM.');
  process.exit(1);
}
if (key !== 'simulated' && !/^re_[A-Za-z0-9_]{10,}$/.test(key)) {
  console.error('RESEND_KEY does not look like a Resend key (re_…).');
  process.exit(1);
}
const value = await encryptText(secret, JSON.stringify({ key, from }));
const q = s => `'${s.replace(/'/g, "''")}'`;
console.log(`INSERT INTO descaps_settings (key,value,updated) VALUES (${q(ACCOUNT_MAIL_SETTING)},${q(value)},${q(new Date().toISOString())})
  ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated;`);
