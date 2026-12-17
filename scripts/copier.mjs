#!/usr/bin/env node
// Copie le code commun (groupes/) dans une app : node ../descaps-commun/scripts/copier.mjs <dossier de l'app>
// L'app reçoit commun/groupes/ et commun/schema.sql, avec l'origine (le commit) en tête de chaque fichier. On ne modifie jamais
// la copie : on modifie descaps-commun, puis on recopie dans chaque app.
// --verifier : ne copie rien ; échoue si la copie de l'app diffère du code commun.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [app, flag] = process.argv.slice(2);
if (!app) { console.error('Usage : copier.mjs <dossier de l\'app> [--verifier]'); process.exit(2); }
const src = join(root, 'groupes'), dest = join(app, 'commun', 'groupes');
const head = '// Copie de descaps-commun (groupes/). Ne pas modifier ici : modifier descaps-commun, puis recopier.\n';
const files = readdirSync(src).filter(f => f.endsWith('.ts'));
const want = Object.fromEntries(files.map(f => [f, head + readFileSync(join(src, f), 'utf8')]));
// Le schéma de la base des groupes accompagne le code : les tests de l'app s'en servent.
const schema = '-- ' + head.slice(3) + readFileSync(join(root, 'schema.sql'), 'utf8');
const schemaDest = join(app, 'commun', 'schema.sql');
if (flag === '--verifier') {
  const have = existsSync(dest) ? readdirSync(dest).filter(f => f.endsWith('.ts')) : [];
  const diff = [...new Set([...files, ...have])].filter(f => !existsSync(join(dest, f)) || want[f] !== readFileSync(join(dest, f), 'utf8'));
  if (!existsSync(schemaDest) || readFileSync(schemaDest, 'utf8') !== schema) diff.push('schema.sql');
  if (diff.length) { console.error('Copie du code commun pas à jour : ' + diff.join(', ')); process.exit(1); }
  console.log('Code commun à jour.');
} else {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const f of files) writeFileSync(join(dest, f), want[f]);
  writeFileSync(schemaDest, schema);
  let rev = 'non versionné';
  try { rev = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch {}
  writeFileSync(join(app, 'commun', 'ORIGINE'), `descaps-commun ${rev}\n`);
  console.log(`Code commun copié dans ${dest} (${files.length} fichiers, ${rev}).`);
}
