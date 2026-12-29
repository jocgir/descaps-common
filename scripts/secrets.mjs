#!/usr/bin/env node
// An app's secrets, from one 1Password item (Private/Descaps) to Cloudflare, GitHub and a local run. Run it in the app:
//   npx descaps-secrets init <project> [--db <app>]  writes secrets.json (--db: the app whose database it shares);
//   npx descaps-secrets check                        says what is missing in 1Password, Cloudflare and GitHub;
//   npx descaps-secrets push [--yes] [--replace NAME]  sends what is missing; without --yes, only says what it would do;
//   npx descaps-secrets local [--force]              writes .dev.vars (test values) and wrangler.toml.
//
// secrets.json is committed: it holds references (op://vault/item/field), never a value. No value is ever printed, put
// on a command line or written to disk: each goes from `op` to the other tool through its standard input.
// A database is given by its name; its id, which is no secret but stays out of the public repos, comes from Cloudflare.
// A secret already in place is left alone unless --replace names it: neither Cloudflare nor GitHub gives a value back,
// and a different ACCOUNTS_SECRET would break every peppered password and the mail key.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The 1Password account the item is in, by its sign-in address: never whichever one `op` would pick. */
export const ACCOUNT = 'my.1password.com';
/** The item: each field has the name the code gives its secret; its sections are free. */
export const ITEM = 'op://Private/Descaps';
/** In `github`: not a reference, but the wrangler.toml made from wrangler.example.toml. */
const WRANGLER = 'wrangler';
const NAME = /^[A-Z][A-Z0-9_]*$/;
const PROJECT = /^[a-z][a-z0-9-]*$/;
const DATABASE = /^[a-z][a-z0-9_-]{0,31}$/;
const REF = /^op:\/\/[^/]+\/[^/]+\/.+$/;

export class Failure extends Error {}
const fail = text => {
  throw new Failure(text);
};

/** The secrets.json of a new app; `db` is the app whose database it uses, itself by default. */
export function manifestFor(project, db = project) {
  for (const x of [project, db]) if (!PROJECT.test(x || '')) fail('Give the project a name: small letters, digits and hyphens.');
  const ref = field => `${ITEM}/${field}`;
  return {
    project,
    cloudflare: { ACCOUNTS_SECRET: ref('ACCOUNTS_SECRET') },
    github: {
      CLOUDFLARE_API_TOKEN: ref('CLOUDFLARE_API_TOKEN'),
      CLOUDFLARE_ACCOUNT_ID: ref('CLOUDFLARE_ACCOUNT_ID'),
      WRANGLER_TOML: WRANGLER,
    },
    wrangler: { databases: { DB: db, PL: 'potluck' }, vars: {} },
    local: { ACCOUNTS_SECRET: 'local-secret', DEV: '1' },
  };
}

/** What is wrong in a manifest, if anything: above all a value where a reference belongs. The value is not repeated. */
export function problems(m) {
  const out = [];
  if (!PROJECT.test(m.project || '')) out.push('project: missing or invalid');
  const refs = (where, list, allowWrangler = false) => {
    for (const [name, ref] of Object.entries(list || {})) {
      if (!NAME.test(name)) out.push(`${where}.${name}: not a secret's name`);
      if (!(REF.test(ref) || (allowWrangler && ref === WRANGLER)))
        out.push(`${where}.${name}: must be a reference, op://vault/item/field, never a value`);
    }
  };
  refs('cloudflare', m.cloudflare);
  refs('github', m.github, true);
  for (const [config, list] of Object.entries(m.workers || {})) refs(`workers.${config}`, list);
  for (const [binding, name] of Object.entries(m.wrangler?.databases || {}))
    if (!DATABASE.test(name)) out.push(`wrangler.databases.${binding}: must be the name of a database`);
  if (Object.values(m.github || {}).includes(WRANGLER) && !m.wrangler) out.push('wrangler: missing, and github needs it');
  for (const [name, value] of Object.entries(m.local || {})) {
    if (!NAME.test(name)) out.push(`local.${name}: not a variable's name`);
    if (typeof value !== 'string' || /[\r\n]/.test(value)) out.push(`local.${name}: must be a text of one line`);
    else if (value.startsWith('op://')) out.push(`local.${name}: a local run takes a test value, not a real secret`);
  }
  return out;
}

/** wrangler.example.toml with its databases (by binding: `{ name, id }`) and [vars] filled in. */
export function wranglerToml(example, databases, vars = {}) {
  const lines = example.split('\n'),
    left = new Set(Object.keys(databases)),
    toSet = new Map(Object.entries(vars));
  let section = '',
    binding = '',
    name = '',
    idLine = -1,
    varsEnd = -1;
  const place = () => {
    if (section === '[[d1_databases]]' && idLine >= 0 && Object.hasOwn(databases, binding)) {
      const d = databases[binding];
      // One base's name with another's id would send the migrations to the wrong one.
      if (name && name !== d.name) fail(`${binding} is ${name} in wrangler.example.toml, but ${d.name} in secrets.json.`);
      lines[idLine] = `database_id = ${JSON.stringify(d.id)}`;
      left.delete(binding);
    }
    binding = '';
    name = '';
    idLine = -1;
  };
  lines.forEach((line, i) => {
    const header = /^\s*(\[\[?[^\]]+\]\]?)\s*(#.*)?$/.exec(line);
    if (header) {
      place();
      section = header[1];
      if (section === '[vars]') varsEnd = i;
      return;
    }
    const [, key, text] = /^\s*([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)")?/.exec(line) || [];
    if (!key) return;
    if (section === '[[d1_databases]]' && key === 'binding') binding = text;
    if (section === '[[d1_databases]]' && key === 'database_name') name = text;
    if (section === '[[d1_databases]]' && key === 'database_id') idLine = i;
    if (section !== '[vars]') return;
    varsEnd = i;
    if (toSet.has(key)) {
      lines[i] = `${key} = ${JSON.stringify(toSet.get(key))}`;
      toSet.delete(key);
    }
  });
  place();
  if (left.size) fail(`wrangler.example.toml has no database bound to ${[...left].join(', ')}.`);
  const added = [...toSet].map(([k, v]) => `${k} = ${JSON.stringify(v)}`);
  if (added.length) {
    if (varsEnd < 0) lines.push('[vars]', ...added, '');
    else lines.splice(varsEnd + 1, 0, ...added);
  }
  if (lines.some(l => /^\s*database_id\s*=\s*"replace-with/.test(l))) fail('A database of wrangler.example.toml is not in secrets.json.');
  return lines.join('\n');
}

/** The settings of a wrangler.toml, « [section] key = value » (sections numbered when repeated), comments apart. */
function settings(toml) {
  const out = new Map(),
    seen = {};
  let section = '';
  for (const raw of toml.split('\n')) {
    const line = raw.replace(/^((?:[^"#]|"[^"]*")*)#.*$/, '$1').trim();
    if (/^\[/.test(line)) section = line + (seen[line] = (seen[line] || 0) + 1);
    else if (line) {
      const at = line.indexOf('=');
      out.set(`${section} ${at < 0 ? line : line.slice(0, at).trim()}`.trim(), at < 0 ? '' : line.slice(at + 1).trim());
    }
  }
  return out;
}
/** The names of the settings two wrangler.toml do not share. */
export function differences(a, b) {
  const x = settings(a),
    y = settings(b);
  return [...new Set([...x.keys(), ...y.keys()])].filter(k => x.get(k) !== y.get(k));
}

const spawn = (cmd, args, { cwd, input } = {}) => {
  const r = spawnSync(cmd, args, {
    cwd,
    input: input ?? '',
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', NO_COLOR: '1' },
  });
  return { ok: r.status === 0, out: r.stdout || '', err: r.error?.message || r.stderr || '' };
};

/** Runs a command line in an app's folder: its exit code. `run` and `say` are replaced by the tests. */
export function main(
  argv,
  { cwd = process.cwd(), run = spawn, say = console.log, account = process.env.DESCAPS_OP_ACCOUNT || ACCOUNT } = {},
) {
  const [command, ...rest] = argv,
    path = name => join(cwd, name),
    flags = new Set(),
    replace = new Set(),
    words = [];
  let db;

  const values = new Map();
  /**
   * A secret's value, or null when its field is not there or empty; asked once. Anything else (1Password locked, its
   * prompt left unanswered, no such item) stops the command: it says nothing about the field.
   */
  const read = ref => {
    if (!values.has(ref)) {
      const r = run('op', ['read', '--no-newline', '--account', account, ref], { cwd });
      if (!r.ok && !/does not have a field/.test(r.err))
        fail(`1Password (${account}) did not answer: ${r.err.trim() || 'no reason given'}`);
      values.set(ref, r.ok && r.out.trim() ? r.out : null);
    }
    return values.get(ref);
  };
  const need = ref => read(ref) ?? fail(`1Password (${account}) has nothing in ${ref}.`);

  let known;
  /** The ids of the account's databases, by name; null when Cloudflare cannot say. Asked once. */
  const databaseIds = () => {
    if (known === undefined) {
      const r = run('npx', ['--no-install', 'wrangler', 'd1', 'list', '--json'], { cwd });
      try {
        known = r.ok ? new Map(JSON.parse(r.out.slice(r.out.indexOf('['))).map(d => [d.name, d.uuid])) : null;
      } catch {
        known = null;
      }
    }
    return known;
  };

  const manifest = () => {
    if (!existsSync(path('secrets.json'))) fail('No secrets.json here: run « init <project> » first.');
    let m;
    try {
      m = JSON.parse(readFileSync(path('secrets.json'), 'utf8'));
    } catch {
      fail('secrets.json is not valid JSON.');
    }
    const wrong = problems(m);
    if (wrong.length) fail(`secrets.json:\n  ${wrong.join('\n  ')}`);
    return m;
  };

  const makeWrangler = m => {
    if (!existsSync(path('wrangler.example.toml'))) fail('No wrangler.example.toml here.');
    const ids = databaseIds() ?? fail('Cannot list the databases of Cloudflare: is wrangler signed in?');
    const databases = Object.fromEntries(
      Object.entries(m.wrangler.databases || {}).map(([binding, name]) => [
        binding,
        { name, id: ids.get(name) ?? fail(`Cloudflare has no database named ${name}: create it first.`) },
      ]),
    );
    return wranglerToml(readFileSync(path('wrangler.example.toml'), 'utf8'), databases, m.wrangler.vars);
  };
  /** Where the wrangler.toml in use says something else than the one made from the manifest. */
  const drift = made => (existsSync(path('wrangler.toml')) ? differences(readFileSync(path('wrangler.toml'), 'utf8'), made) : []);

  /** The places secrets go: the names each already has (null when it cannot say), and how to add one. */
  const places = m => {
    const wrangler = (args, input) => run('npx', ['--no-install', 'wrangler', ...args], { cwd, input });
    const names = (r, find) => (r.ok ? new Set([...r.out.matchAll(find)].map(x => x[1])) : null);
    const out = [];
    if (Object.keys(m.cloudflare || {}).length)
      out.push({
        title: `Cloudflare Pages (${m.project})`,
        wanted: m.cloudflare,
        has: names(wrangler(['pages', 'secret', 'list', '--project-name', m.project]), /^\s*- ([A-Z][A-Z0-9_]*):/gm),
        put: (name, value) => wrangler(['pages', 'secret', 'put', name, '--project-name', m.project], value),
      });
    for (const [config, wanted] of Object.entries(m.workers || {}))
      out.push({
        title: `Cloudflare Worker (${config})`,
        wanted,
        has: names(wrangler(['secret', 'list', '--format', 'json', '-c', config]), /"name":\s*"([A-Z][A-Z0-9_]*)"/g),
        put: (name, value) => wrangler(['secret', 'put', name, '-c', config], value),
      });
    if (Object.keys(m.github || {}).length)
      out.push({
        title: 'GitHub Actions',
        wanted: m.github,
        has: names(run('gh', ['secret', 'list', '--json', 'name'], { cwd }), /"name":\s*"([A-Z][A-Z0-9_]*)"/g),
        put: (name, value) => run('gh', ['secret', 'set', name], { cwd, input: value }),
      });
    return out;
  };

  /** Writes a file git ignores, or refuses: it must not end up in a commit. */
  const writeIgnored = (name, text) => {
    if (!run('git', ['check-ignore', '-q', name], { cwd }).ok) fail(`${name} is not ignored by git: add it to .gitignore first.`);
    writeFileSync(path(name), text, { mode: 0o600 });
    say(`Written: ${name}`);
  };

  const commands = {
    init() {
      if (existsSync(path('secrets.json'))) fail('secrets.json is already here.');
      writeFileSync(path('secrets.json'), JSON.stringify(manifestFor(words[0], db), null, 2) + '\n');
      say('Written: secrets.json (references only: commit it). Next: check.');
      return 0;
    },

    check() {
      const m = manifest();
      let missing = 0;
      const line = (state, name) => {
        if (state !== 'ok') missing++;
        say(`  ${state.padEnd(8)} ${name}`);
      };
      const refs = [m.cloudflare, ...Object.values(m.workers || {}), m.github].flatMap(x => Object.values(x || {}));
      say(`1Password (${account})`);
      for (const ref of new Set(refs.filter(r => r !== WRANGLER))) line(read(ref) === null ? 'missing' : 'ok', ref);
      for (const p of places(m)) {
        say(p.title);
        if (!p.has) line('unknown', 'cannot list its secrets: not signed in, or not created yet');
        else for (const name of Object.keys(p.wanted)) line(p.has.has(name) ? 'ok' : 'missing', name);
      }
      const bases = Object.values(m.wrangler?.databases || {});
      if (bases.length) {
        say('Cloudflare D1');
        if (!databaseIds()) line('unknown', 'cannot list the databases: is wrangler signed in?');
        else for (const name of new Set(bases)) line(databaseIds().has(name) ? 'ok' : 'missing', name);
      }
      if (m.wrangler && bases.every(name => databaseIds()?.has(name))) {
        const d = drift(makeWrangler(m));
        if (d.length) {
          say('wrangler.toml');
          for (const k of d) line('differs', k);
        }
      }
      say(missing ? `${missing} to look at.` : 'All in place. (Their values cannot be compared.)');
      return missing ? 1 : 0;
    },

    push() {
      const m = manifest(),
        all = places(m);
      const names = new Set(all.flatMap(p => Object.keys(p.wanted)));
      for (const name of replace) if (!names.has(name)) fail(`--replace ${name}: not in secrets.json.`);
      const unknown = all.filter(p => !p.has);
      if (unknown.length)
        fail(`Cannot list the secrets of ${unknown.map(p => p.title).join(', ')}: sign in, or create it first. Nothing was sent.`);
      const todo = all.flatMap(p =>
        Object.entries(p.wanted)
          .filter(([name]) => !p.has.has(name) || replace.has(name))
          .map(([name, ref]) => ({ p, name, ref })),
      );
      if (!todo.length) {
        say('Nothing to send: all in place.');
        return 0;
      }
      if (!flags.has('--yes')) {
        for (const { p, name } of todo) say(`Would ${p.has.has(name) ? 'REPLACE' : 'add'} ${name} in ${p.title}`);
        say('Nothing was sent. Add --yes to do it.');
        return 0;
      }
      // Every value first: a missing one stops everything before anything is sent.
      const ready = todo.map(t => {
        if (t.ref !== WRANGLER) return { ...t, value: need(t.ref) };
        const made = makeWrangler(m),
          d = drift(made);
        if (d.length) fail(`wrangler.toml here differs from secrets.json (${d.join('; ')}): settle it first. Nothing was sent.`);
        return { ...t, value: made };
      });
      let failed = 0;
      for (const { p, name, value } of ready) {
        const r = p.put(name, value);
        if (!r.ok) failed++;
        // What the tool says could hold what it was given: only its outcome is shown.
        say(`${r.ok ? 'Sent' : 'FAILED'}: ${name} to ${p.title}`);
      }
      return failed ? 1 : 0;
    },

    local() {
      const m = manifest(),
        force = flags.has('--force');
      if (existsSync(path('.dev.vars')) && !force) say('Kept: .dev.vars (--force writes it again)');
      else
        writeIgnored(
          '.dev.vars',
          Object.entries(m.local || {})
            .map(([k, v]) => `${k}=${v}\n`)
            .join(''),
        );
      if (!m.wrangler) return 0;
      if (existsSync(path('wrangler.toml')) && !force) say('Kept: wrangler.toml (--force writes it again)');
      else writeIgnored('wrangler.toml', makeWrangler(m));
      return 0;
    },
  };

  try {
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--replace' && command === 'push') replace.add(rest[++i] || fail('--replace needs a name.'));
      else if (a === '--db' && command === 'init') db = rest[++i] || fail('--db needs an app.');
      else if ((a === '--yes' && command === 'push') || (a === '--force' && command === 'local')) flags.add(a);
      else if (command === 'init' && !a.startsWith('-') && !words.length) words.push(a);
      else fail(`Unknown: ${a}`);
    }
    if (!Object.hasOwn(commands, command ?? ''))
      fail('Usage: descaps-secrets init <project> [--db <app>] | check | push [--yes] [--replace NAME] | local [--force]');
    return commands[command]();
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    say(e.message);
    return 2;
  }
}

// Through npx, argv[1] is a link to this file.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
