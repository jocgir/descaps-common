// Catalog checks for tests: every language has every key of the French catalog, no extra key, valid ICU, and the
// same arguments. Each app's test calls checkCatalogs on its own catalogs.
import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import { LANGS } from './index.ts';

function args(elements: MessageFormatElement[], into = new Set<string>()): Set<string> {
  for (const el of elements) {
    if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
    into.add(el.value);
    if (el.type === TYPE.plural || el.type === TYPE.select) for (const o of Object.values(el.options)) args(o.value, into);
    if (el.type === TYPE.tag) args(el.children, into);
  }
  return into;
}

/** The problems of a set of catalogs (an empty list when they are complete and consistent). */
export function checkCatalogs(catalogs: Partial<Record<string, Record<string, string>>>): string[] {
  const problems: string[] = [];
  const fr = catalogs.fr || {};
  const argsOf = (lang: string, key: string, text: string): string | null => {
    try {
      return [...args(parse(text))].sort().join(',');
    } catch (e) {
      problems.push(`${lang}: ${key} is not valid ICU (${(e as Error).message})`);
      return null;
    }
  };
  for (const lang of LANGS) {
    const cat = catalogs[lang];
    if (!cat) {
      problems.push(`${lang}: no catalog`);
      continue;
    }
    for (const key of Object.keys(fr)) {
      if (!(key in cat)) {
        problems.push(`${lang}: missing ${key}`);
        continue;
      }
      if (!cat[key].trim()) problems.push(`${lang}: ${key} is empty`);
      const want = argsOf('fr', key, fr[key]),
        got = argsOf(lang, key, cat[key]);
      if (want !== null && got !== null && want !== got) problems.push(`${lang}: ${key} has arguments {${got}}, French has {${want}}`);
    }
    for (const key of Object.keys(cat)) if (!(key in fr)) problems.push(`${lang}: ${key} is not in French`);
  }
  return problems;
}
