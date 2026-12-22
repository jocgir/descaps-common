// What makes a password acceptable, with no dependency, so that the server (which decides) and the pages (which show a
// hint while typing) use the same rules. The server also refuses passwords known from breaches (pwned.ts).
//
// - At least 12 characters, at most 200; no composition rule (no "a digit and a symbol"), every character allowed.
// - Not obvious: once the person's addresses, their local parts, the apps' names, a few very common words, years and
//   runs (abcd, 4321, qwerty, aaaa) are taken out, at least 5 characters must remain.

export const PASSWORD_MIN = 12,
  PASSWORD_MAX = 200;

/** Words nobody should build a password on: the apps, and the most common password words (French and English). */
export const OBVIOUS_WORDS = [
  'descaps',
  'potluck',
  'pigeon',
  'popote',
  'menudenoel',
  'password',
  'motdepasse',
  'passe',
  'secret',
  'letmein',
  'welcome',
  'bienvenue',
  'iloveyou',
  'jetaime',
  'admin',
  'azerty',
  'qwerty',
  'soleil',
  'bonjour',
  'monkey',
  'dragon',
  'football',
  'hockey',
  'princess',
  'sunshine',
];
/** Rows a run may follow (either way): the alphabet, the digits, the usual keyboard rows. */
const ROWS = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'azertyuiop', 'qsdfghjklm', 'wxcvbn'];

/** Letters and digits only, in lowercase and without accents: "Jean-Éric 2026!" → "jeaneric2026". */
export const core = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** True when b follows a on some row, in either direction, or repeats it. */
function follows(a: string, b: string, dir: number): boolean {
  if (a === b) return dir === 0;
  return ROWS.some(r => {
    const i = r.indexOf(a);
    return i >= 0 && r[i + dir] === b;
  });
}
/** Takes out every run of 3 or more characters that repeat (aaa) or follow a row (abc, 987, qwe). */
function withoutRuns(s: string): { rest: string; runs: number } {
  let out = '',
    runs = 0,
    i = 0;
  while (i < s.length) {
    let best = 1;
    for (const dir of [0, 1, -1]) {
      let j = i + 1;
      while (j < s.length && follows(s[j - 1], s[j], dir)) j++;
      best = Math.max(best, j - i);
    }
    if (best >= 3) {
      runs++;
      i += best;
    } else {
      out += s[i];
      i++;
    }
  }
  return { rest: out, runs };
}

/** The words a person's own password must not be built on: their addresses and the start of each one. */
export function personalWords(emails: readonly (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const e of emails) {
    if (!e) continue;
    const local = e.split('@')[0];
    for (const w of [e, local, ...local.split(/[^\p{L}\p{N}]+/u)]) {
      const c = core(w);
      if (c.length >= 3) out.add(c);
    }
  }
  return [...out];
}

/** What is left of a password once the obvious parts are out, and how many were taken out. */
export function leftover(password: string, emails: readonly (string | null | undefined)[] = []): { rest: string; parts: number } {
  let s = core(password),
    parts = 0;
  const words = [...personalWords(emails), ...OBVIOUS_WORDS].sort((a, b) => b.length - a.length);
  for (const w of words)
    if (s.includes(w)) {
      s = s.split(w).join(' ');
      parts++;
    }
  s = s.replace(/(19|20)\d\d/g, () => {
    parts++;
    return ' ';
  });
  const pieces = s.split(' ').map(withoutRuns);
  parts += pieces.reduce((n, p) => n + p.runs, 0);
  return { rest: pieces.map(p => p.rest).join(''), parts };
}

/** How many characters must remain once the obvious parts are out. */
export const OBVIOUS_REST = 5;
/** Too easy to guess: built on the person's address, an app's name, a common word, a year or a simple run. */
export const obviousPassword = (password: string, emails: readonly (string | null | undefined)[] = []): boolean =>
  leftover(password, emails).rest.length < OBVIOUS_REST;

export type PasswordProblem = 'short' | 'long' | 'obvious';
/** The first rule a new password breaks, or null (the breach check is the server's, apart). */
export function passwordProblem(password: string, emails: readonly (string | null | undefined)[] = []): PasswordProblem | null {
  if ([...password].length < PASSWORD_MIN) return 'short';
  if (password.length > PASSWORD_MAX) return 'long';
  return obviousPassword(password, emails) ? 'obvious' : null;
}

/**
 * A rough strength, 0 (very weak) to 4 (strong), for the hint under a password field: the bits of what remains once
 * the obvious parts are out (its length times the size of the alphabets it uses), plus a little for each part taken
 * out. Only a hint: the server's rules are passwordProblem() and the breach check.
 */
export function passwordStrength(
  password: string,
  emails: readonly (string | null | undefined)[] = [],
): { score: 0 | 1 | 2 | 3 | 4; problem: PasswordProblem | null } {
  const problem = passwordProblem(password, emails);
  if (!password) return { score: 0, problem };
  const { rest, parts } = leftover(password, emails);
  // The alphabets of the password as typed (case and symbols count), applied to what is left.
  let pool = 0;
  if (/\p{Ll}/u.test(password)) pool += 26;
  if (/\p{Lu}/u.test(password)) pool += 26;
  if (/\p{N}/u.test(password)) pool += 10;
  if (/[^\p{L}\p{N}]/u.test(password)) pool += 20;
  if (/[^\x00-\x7f]/.test(password)) pool += 40;
  const distinct = new Set(rest).size;
  const bits = Math.min(rest.length, distinct * 2) * Math.log2(Math.max(pool, 10)) + parts * 4;
  let score: 0 | 1 | 2 | 3 | 4 = bits < 30 ? 0 : bits < 45 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  if (problem) score = Math.min(score, 1) as 0 | 1;
  return { score, problem };
}
