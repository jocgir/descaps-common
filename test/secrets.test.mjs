// The `descaps-secrets` command, in a throwaway app folder, with stand-ins for op, wrangler, gh and git: nothing leaves
// the machine and no real secret is read.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { differences, main, manifestFor, problems, wranglerToml } from '../scripts/secrets.mjs';

const EXAMPLE = `name = "essai"
[[d1_databases]]
binding = "DB"
database_name = "pigeon"
database_id = "replace-with-your-database-id"  # npx wrangler d1 create

[[d1_databases]]
database_id = "replace-with-the-potluck-database-id"
binding = "PL"

[vars]
# A comment
COOKIE_DOMAIN = ""
`;
const VALUES = {
  'op://Private/Descaps/ACCOUNTS_SECRET': 'valeur-secrete-1',
  'op://Private/Descaps/CLOUDFLARE_API_TOKEN': 'valeur-secrete-2',
  'op://Private/Descaps/CLOUDFLARE_ACCOUNT_ID': 'valeur-secrete-3',
};
const BASES = { pigeon: 'id-pigeon', potluck: 'id-potluck' };
let bases, locked, dir, vault, pages, github, calls, said, ignored, putFails;

const yes = (out = '') => ({ ok: true, out, err: '' }),
  no = { ok: false, out: '', err: 'refused' };
function run(cmd, args, { input } = {}) {
  calls.push({ cmd, args, input });
  if (cmd === 'op') {
    if (locked) return { ...no, err: 'authorization timeout' };
    return vault[args.at(-1)] ? yes(vault[args.at(-1)]) : { ...no, err: "item 'Private/Descaps' does not have a field" };
  }
  if (cmd === 'git') return ignored ? yes() : no;
  if (cmd === 'gh') return args[1] === 'list' ? yes(JSON.stringify(github.map(name => ({ name })))) : yes();
  if (args.includes('d1')) return bases ? yes(JSON.stringify(Object.entries(bases).map(([name, uuid]) => ({ name, uuid })))) : no;
  if (args.includes('list'))
    return pages ? yes(`The "production" environment…\n${pages.map(n => `  - ${n}: Value Encrypted\n`).join('')}`) : no;
  return putFails ? { ...no, err: input } : yes();
}
const go = (...argv) => main(argv, { cwd: dir, run, say: x => said.push(x), account: 'essai.1password.com' });
const sent = () => calls.filter(c => c.input).map(c => [c.args.find(a => /^[A-Z_]+$/.test(a)), c.input]);
const file = name => readFileSync(join(dir, name), 'utf8');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'secrets-'));
  writeFileSync(join(dir, 'wrangler.example.toml'), EXAMPLE);
  vault = { ...VALUES };
  pages = [];
  github = [];
  calls = [];
  said = [];
  bases = { ...BASES };
  locked = false;
  ignored = true;
  putFails = false;
  assert.equal(go('init', 'essai', '--db', 'pigeon'), 0);
  said = [];
});
afterEach(() => {
  // Whatever a test did, no value was shown nor put on a command line.
  const shown = said.join('\n') + JSON.stringify(calls.map(c => c.args));
  for (const v of Object.values(VALUES)) assert.ok(!shown.includes(v), `${v} was shown`);
  rmSync(dir, { recursive: true });
});

test('init writes references only, and never over a manifest', () => {
  const m = JSON.parse(file('secrets.json'));
  assert.deepEqual(problems(m), []);
  assert.equal(m.wrangler.databases.DB, 'pigeon');
  assert.equal(go('init', 'autre'), 2);
  assert.equal(JSON.parse(file('secrets.json')).project, 'essai');
  assert.equal(manifestFor('mon-app').wrangler.databases.DB, 'mon-app');
  assert.throws(() => manifestFor('../x'));
});

test('a value in the manifest is refused, without repeating it', () => {
  const m = manifestFor('essai');
  m.cloudflare.ACCOUNTS_SECRET = 'valeur-secrete-1';
  m.local.ACCOUNTS_SECRET = 'op://Private/Descaps/ACCOUNTS_SECRET';
  assert.equal(problems(m).length, 2);
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify(m));
  assert.equal(go('push', '--yes'), 2);
  assert.deepEqual(sent(), []);
});

test('check says what is missing, and 1Password is always asked in the chosen account', () => {
  delete vault['op://Private/Descaps/CLOUDFLARE_API_TOKEN'];
  pages = ['ACCOUNTS_SECRET'];
  assert.equal(go('check'), 1);
  assert.ok(said.some(l => /missing\s+op:.*API_TOKEN/.test(l)));
  assert.ok(said.some(l => /ok\s+ACCOUNTS_SECRET/.test(l)));
  assert.ok(said.some(l => /missing\s+WRANGLER_TOML/.test(l)));
  assert.ok(calls.filter(c => c.cmd === 'op').every(c => c.args.includes('essai.1password.com')));
  assert.deepEqual(sent(), []);
});

test('1Password locked is not a missing field: the command stops at the first try', () => {
  locked = true;
  assert.equal(go('check'), 2);
  assert.ok(!said.some(l => /missing/.test(l)));
  assert.equal(calls.filter(c => c.cmd === 'op').length, 1);
  assert.equal(go('push', '--yes'), 2);
  assert.deepEqual(sent(), []);
});

test('a database Cloudflare does not have, or cannot list, is said and stops push', () => {
  delete bases.potluck;
  assert.equal(go('check'), 1);
  assert.ok(said.some(l => /missing\s+potluck/.test(l)));
  assert.equal(go('push', '--yes'), 2);
  bases = null;
  assert.equal(go('check'), 1);
  assert.ok(said.some(l => /unknown\s+cannot list the databases/.test(l)));
  assert.equal(go('push', '--yes'), 2);
  assert.equal(go('local'), 2);
  assert.deepEqual(sent(), []);
});

test('check is happy when all is in place', () => {
  pages = ['ACCOUNTS_SECRET'];
  github = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'WRANGLER_TOML'];
  assert.equal(go('check'), 0);
});

test('push only says what it would do, until --yes', () => {
  assert.equal(go('push'), 0);
  assert.deepEqual(sent(), []);
  assert.ok(!calls.some(c => c.cmd === 'op'));
  assert.equal(go('push', '--yes'), 0);
  const s = Object.fromEntries(sent());
  assert.equal(s.ACCOUNTS_SECRET, 'valeur-secrete-1');
  assert.equal(s.CLOUDFLARE_API_TOKEN, 'valeur-secrete-2');
  assert.match(s.WRANGLER_TOML, /database_id = "id-pigeon"/);
});

test('push leaves a secret in place, unless --replace names it', () => {
  pages = ['ACCOUNTS_SECRET'];
  github = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'WRANGLER_TOML'];
  assert.equal(go('push', '--yes'), 0);
  assert.deepEqual(sent(), []);
  assert.equal(go('push', '--yes', '--replace', 'CLOUDFLARE_API_TOKEN'), 0);
  assert.deepEqual(sent(), [['CLOUDFLARE_API_TOKEN', 'valeur-secrete-2']]);
  assert.equal(go('push', '--yes', '--replace', 'AUTRE'), 2);
});

test('push sends nothing when a value is missing or a place cannot be read', () => {
  delete vault['op://Private/Descaps/CLOUDFLARE_ACCOUNT_ID'];
  assert.equal(go('push', '--yes'), 2);
  assert.deepEqual(sent(), []);
  vault = { ...VALUES };
  pages = null;
  assert.equal(go('push', '--yes'), 2);
  assert.deepEqual(sent(), []);
});

test('push does not send a wrangler.toml that differs from the one in use', () => {
  writeFileSync(join(dir, 'wrangler.toml'), `${EXAMPLE}PIGEON_URL = "https://x"\n`);
  assert.equal(go('push', '--yes'), 2);
  assert.deepEqual(sent(), []);
  assert.match(said.join(), /PIGEON_URL/);
});

test('a failed push says so, without what the tool printed', () => {
  putFails = true;
  assert.equal(go('push', '--yes'), 1);
  assert.ok(said.some(l => /^FAILED: ACCOUNTS_SECRET/.test(l)));
});

test('a Worker has its own secrets', () => {
  const m = manifestFor('essai', 'pigeon');
  m.workers = { 'worker/wrangler.toml': { VAPID_PRIVATE_KEY: 'op://Private/Descaps/ACCOUNTS_SECRET' } };
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify(m));
  assert.equal(go('push', '--yes'), 0);
  const put = calls.find(c => c.args.includes('VAPID_PRIVATE_KEY'));
  assert.deepEqual(put.args.slice(-2), ['-c', 'worker/wrangler.toml']);
});

test('local writes test values and wrangler.toml, keeps what is there, and only where git ignores it', () => {
  ignored = false;
  assert.equal(go('local'), 2);
  assert.ok(!existsSync(join(dir, '.dev.vars')));
  ignored = true;
  assert.equal(go('local'), 0);
  assert.equal(file('.dev.vars'), 'ACCOUNTS_SECRET=local-secret\nDEV=1\n');
  assert.match(file('wrangler.toml'), /id-potluck/);
  assert.ok(!calls.some(c => c.args.includes('op://Private/Descaps/ACCOUNTS_SECRET')));
  writeFileSync(join(dir, '.dev.vars'), 'A=1\n');
  go('local');
  assert.equal(file('.dev.vars'), 'A=1\n');
  go('local', '--force');
  assert.match(file('.dev.vars'), /DEV=1/);
});

test('wranglerToml fills each database by its binding, in any order, and the vars', () => {
  const DB = { name: 'pigeon', id: 'a' },
    PL = { name: 'potluck', id: 'b' };
  const out = wranglerToml(EXAMPLE, { DB, PL }, { COOKIE_DOMAIN: 'descaps.ca', NEW: 'x' });
  assert.match(out, /binding = "DB"\ndatabase_name = "pigeon"\ndatabase_id = "a"/);
  assert.match(out, /database_id = "b"\nbinding = "PL"/);
  assert.match(out, /# A comment\nCOOKIE_DOMAIN = "descaps.ca"\nNEW = "x"/);
  assert.throws(() => wranglerToml(EXAMPLE, { DB }));
  assert.throws(() => wranglerToml(EXAMPLE, { DB, PL, AUTRE: PL }));
  assert.throws(() => wranglerToml(EXAMPLE, { DB: PL, PL }), /DB is pigeon/);
  assert.deepEqual(differences(out, out.replace('# A comment\n', '').replace('"x"', '"y"  # note')), ['[vars]1 NEW']);
});

test('unknown commands and options are refused', () => {
  for (const a of [[], ['toString'], ['check', '--yes'], ['push', '--force']]) assert.equal(go(...a), 2);
});
