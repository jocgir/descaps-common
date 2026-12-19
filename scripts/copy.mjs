#!/usr/bin/env node
// Copies the shared code (groups/) into an app: node ../descaps-common/scripts/copy.mjs <app folder>
// The app gets common/groups/ and common/schema.sql, with the origin (the commit) in common/ORIGIN and a header on
// each file. Never edit the copy: change descaps-common, then copy again into each app.
// --check: copies nothing; fails if the app's copy differs from the shared code.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [app, flag] = process.argv.slice(2);
if (!app || (flag && flag !== '--check')) { console.error('Usage: copy.mjs <app folder> [--check]'); process.exit(2); }
const common = join(app, 'common');
const src = join(root, 'groups'), dest = join(common, 'groups');
const head = '// Copy of descaps-common (groups/). Do not edit here: change descaps-common, then copy again.\n';
const files = readdirSync(src).filter(f => f.endsWith('.ts'));
const want = Object.fromEntries(files.map(f => [f, head + readFileSync(join(src, f), 'utf8')]));
// The group database schema travels with the code: the app's tests use it.
const schema = '-- ' + head.slice(3) + readFileSync(join(root, 'schema.sql'), 'utf8');
const schemaDest = join(common, 'schema.sql');
if (flag === '--check') {
  const have = existsSync(dest) ? readdirSync(dest).filter(f => f.endsWith('.ts')) : [];
  const diff = [...new Set([...files, ...have])].filter(f => !existsSync(join(dest, f)) || want[f] !== readFileSync(join(dest, f), 'utf8'));
  if (!existsSync(schemaDest) || readFileSync(schemaDest, 'utf8') !== schema) diff.push('schema.sql');
  if (diff.length) { console.error('Copy of the shared code is out of date: ' + diff.join(', ')); process.exit(1); }
  console.log('Shared code is up to date.');
} else {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const f of files) writeFileSync(join(dest, f), want[f]);
  writeFileSync(schemaDest, schema);
  let rev = 'unversioned';
  try { rev = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch {}
  writeFileSync(join(common, 'ORIGIN'), `descaps-common ${rev}\n`);
  console.log(`Shared code copied into ${dest} (${files.length} files, ${rev}).`);
}
