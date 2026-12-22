// scripts/account-mail.mjs: runs as plain JavaScript (as the apps run it, from node_modules) and prints SQL whose value
// decrypts, under the same secret, to the key and the sender.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { decryptText } from '../accounts/crypto.ts';

const run = (env: Record<string, string>): string =>
  execFileSync(process.execPath, ['scripts/account-mail.mjs'], { env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8' });

test('the script prints the saved key, encrypted under ACCOUNTS_SECRET', async () => {
  const sql = run({ ACCOUNTS_SECRET: 'test-secret', RESEND_KEY: 're_0123456789abcdef', MAIL_FROM: 'descaps <comptes@descaps.ca>' });
  const m = sql.match(/VALUES \('accounts\.mail','([^']+)'/);
  assert.ok(m, sql);
  assert.deepEqual(JSON.parse(await decryptText('test-secret', m[1])), {
    key: 're_0123456789abcdef',
    from: 'descaps <comptes@descaps.ca>',
  });
  assert.match(sql, /ON CONFLICT\(key\) DO UPDATE/);
});

test('the script refuses missing values and a key that is not a Resend key', () => {
  assert.throws(() => run({ RESEND_KEY: 're_0123456789abcdef', MAIL_FROM: 'x <x@x.ca>' }));
  assert.throws(() => run({ ACCOUNTS_SECRET: 's', RESEND_KEY: 'not-a-key', MAIL_FROM: 'x <x@x.ca>' }));
});
