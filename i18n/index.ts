// The one i18n runtime of the descaps.ca apps: which language a request or a page uses, ICU messages from JSON
// catalogs, and dates, numbers, money and lists through Intl. Code never carries a sentence: only a key and params.
import { IntlMessageFormat } from 'intl-messageformat';

/** The supported languages. Add one here, in LANG_NAMES and LOCALES, and give it its catalogs. */
export const LANGS = ['fr', 'en', 'es', 'pt', 'de', 'it', 'zh', 'ja', 'ru', 'ko', 'hi', 'ht'] as const;
export type Lang = (typeof LANGS)[number];
/** The source language: catalogs are written in French first, and every other catalog has its keys. */
export const SOURCE_LANG: Lang = 'fr';
/** The language when nothing else tells: neither a choice, nor the account, nor a supported browser language. */
export const DEFAULT_LANG: Lang = 'en';
/** The cookie holding the chosen language, shared by every app of the domain. */
export const LANG_COOKIE = 'lang';

/**
 * Regional choices: a language as spoken elsewhere, with its own locale (dates, numbers, money) but the base
 * language's catalogs. A choice is what the `lang` cookie holds and what a language menu offers; code that only
 * needs a catalog language reads the base (langOf), and so does an account (it keeps the base language).
 */
export const VARIANTS = ['fr-FR', 'en-US', 'en-GB', 'es-MX', 'pt-PT'] as const;
export type Variant = (typeof VARIANTS)[number];
/** A language, or a regional choice of one. */
export type LangChoice = Lang | Variant;
/** What a language menu offers, in this order: each regional choice right after its language. */
export const LANG_CHOICES: readonly LangChoice[] = LANGS.flatMap(l => [l, ...VARIANTS.filter(v => v.split('-')[0] === l)]);

/** Each language in itself, for a language menu. */
export const LANG_NAMES: Record<Lang, string> = {
  fr: 'Français',
  en: 'English',
  es: 'Español',
  pt: 'Português',
  de: 'Deutsch',
  it: 'Italiano',
  zh: '中文',
  ja: '日本語',
  ru: 'Русский',
  ko: '한국어',
  hi: 'हिन्दी',
  ht: 'Kreyòl ayisyen',
};
/** Each choice in itself, for a language menu: a language with regional choices names its own region too. */
export const CHOICE_NAMES: Record<LangChoice, string> = {
  ...LANG_NAMES,
  fr: 'Français (Canada)',
  'fr-FR': 'Français (France)',
  en: 'English (Canada)',
  'en-US': 'English (United States)',
  'en-GB': 'English (United Kingdom)',
  es: 'Español (España)',
  'es-MX': 'Español (México)',
  pt: 'Português (Brasil)',
  'pt-PT': 'Português (Portugal)',
};
/** The region of each regional choice and of the language it varies, in that language, for a menu that groups them. */
export const CHOICE_REGIONS: Partial<Record<LangChoice, string>> = {
  fr: 'Canada',
  'fr-FR': 'France',
  en: 'Canada',
  'en-US': 'United States',
  'en-GB': 'United Kingdom',
  es: 'España',
  'es-MX': 'México',
  pt: 'Brasil',
  'pt-PT': 'Portugal',
};
const LOCALES: Record<LangChoice, string> = {
  'fr-FR': 'fr-FR',
  'en-US': 'en-US',
  'en-GB': 'en-GB',
  'es-MX': 'es-MX',
  'pt-PT': 'pt-PT',
  fr: 'fr-CA',
  en: 'en-CA',
  es: 'es',
  pt: 'pt-BR',
  de: 'de',
  it: 'it',
  zh: 'zh-CN',
  ja: 'ja',
  ru: 'ru',
  ko: 'ko',
  hi: 'hi',
  ht: 'ht',
};
/** For Intl: Haitian Creole has little locale data, so dates and numbers follow Haiti's French. */
const INTL_LOCALES: Partial<Record<LangChoice, string>> = { ht: 'fr-HT' };
const intlLocale = (lang: LangChoice): string => INTL_LOCALES[lang] ?? LOCALES[lang];
/** The BCP 47 locale for Intl and `<html lang>`. */
export const locale = (lang: LangChoice): string => LOCALES[lang];

export const isLang = (x: unknown): x is Lang => typeof x === 'string' && (LANGS as readonly string[]).includes(x);
export const isLangChoice = (x: unknown): x is LangChoice =>
  isLang(x) || (typeof x === 'string' && (VARIANTS as readonly string[]).includes(x));
/** A choice's language, whose catalogs it uses: fr for fr-FR. */
export const langOf = (choice: LangChoice): Lang => choice.split('-')[0] as Lang;
/** A choice written in any case (fr-fr, FR-fr) as its canonical form, or null. */
function asChoice(x: string | null | undefined): LangChoice | null {
  const [base, region] = (x || '').trim().split('-');
  const c = region ? `${base.toLowerCase()}-${region.toUpperCase()}` : base.toLowerCase();
  return isLangChoice(c) ? c : null;
}
/** The language of a stored choice (an account's, a cookie's), or null. */
const baseOf = (x: string | null | undefined): Lang | null => {
  const c = asChoice(x);
  return c && langOf(c);
};

/** The choice in a Cookie header (fr-FR, de…), if any. */
export const choiceFromCookie = (cookie: string | null | undefined): LangChoice | null =>
  asChoice(new RegExp(`(?:^|;\\s*)${LANG_COOKIE}=([^;]*)`).exec(cookie || '')?.[1]);
/** The language in a Cookie header, if any (fr for fr-FR). */
export function langFromCookie(cookie: string | null | undefined): Lang | null {
  const c = choiceFromCookie(cookie);
  return c && langOf(c);
}

/** The preferred supported language of an Accept-Language header (by q) or of navigator.languages (in order). */
export function langFromAccept(accept: string | readonly string[] | null | undefined): Lang | null {
  const tags =
    typeof accept === 'string'
      ? accept
          .split(',')
          .map((part, i) => {
            const [tag, ...attrs] = part.trim().split(';');
            const q = attrs.map(a => a.trim()).find(a => a.startsWith('q='));
            return { tag: tag.trim(), q: q ? Number(q.slice(2)) || 0 : 1, i };
          })
          .filter(x => x.q > 0)
          .sort((a, b) => b.q - a.q || a.i - b.i)
          .map(x => x.tag)
      : [...(accept || [])];
  for (const tag of tags) {
    const base = tag.toLowerCase().split('-')[0];
    if (isLang(base)) return base;
  }
  return null;
}

/**
 * The language of a request: the `lang` cookie (this browser's choice), then the account's choice (`accountLang`,
 * so it follows the person to another device), then Accept-Language, else English.
 */
export const pickLang = (req: Request, accountLang?: string | null): Lang =>
  langFromCookie(req.headers.get('Cookie')) ?? baseOf(accountLang) ?? langFromAccept(req.headers.get('Accept-Language')) ?? DEFAULT_LANG;

/** The language of a page: the `lang` cookie, then the account's choice, then the browser's languages, else English. */
export const pageLang = (cookie: string, languages: readonly string[], accountLang?: string | null): Lang =>
  langFromCookie(cookie) ?? baseOf(accountLang) ?? langFromAccept(languages) ?? DEFAULT_LANG;

/**
 * The choice of a page, as pageLang, with its region: the cookie's choice; else the account's; else, when the
 * browser's first tag of its chosen language is a regional choice (fr-FR), that choice.
 */
export function pageChoice(cookie: string, languages: readonly string[], accountLang?: string | null): LangChoice {
  const chosen = choiceFromCookie(cookie) ?? asChoice(accountLang);
  if (chosen) return chosen;
  return browserChoice(langFromAccept(languages) ?? DEFAULT_LANG, languages);
}

/** A language as the browser has it: the region of its first tag of that language when it is a choice (en-GB), else the language. */
export const browserChoice = (lang: Lang, languages: readonly string[]): LangChoice =>
  asChoice(languages.find(tag => tag.toLowerCase().split('-')[0] === lang)) ?? lang;

/** A Set-Cookie value keeping the language a year, for a whole domain (e.g. descaps.ca) when given. */
export const langCookie = (lang: LangChoice, domain?: string): string =>
  `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax; Secure${domain ? `; Domain=${domain}` : ''}`;

export type Params = Record<string, string | number | Date>;
/** One catalog per language: French complete, the others complete in tests; English, then French fill any gap at run time. */
export type Catalogs<K extends string> = { fr: Record<K, string> } & { [L in Lang]?: Partial<Record<K, string>> };

/**
 * A translator over a set of JSON catalogs, in ICU MessageFormat: `{name}`, `{n, plural, one {# item} other {# items}}`,
 * `{x, select, …}`, `{d, date, long}`, `{n, number}`. A missing key shows as the key; a missing param, as the raw text.
 */
export function createI18n<K extends string>(catalogs: Catalogs<K>) {
  const cache = new Map<string, IntlMessageFormat>();
  function t(choice: LangChoice, key: K, params: Params = {}): string {
    const lang = langOf(choice);
    const from = ([lang, 'en', SOURCE_LANG] as Lang[]).find(l => catalogs[l]?.[key] !== undefined);
    if (!from) return key;
    const text = catalogs[from]![key]!;
    // The choice's own locale formats the numbers and dates of its language's messages (fr-FR in a French one).
    const loc = intlLocale(from === lang ? choice : from);
    const id = `${loc}\u0000${key}`;
    let fmt = cache.get(id);
    if (!fmt) cache.set(id, (fmt = new IntlMessageFormat(text, loc)));
    try {
      return String(fmt.format(params));
    } catch {
      return text;
    }
  }
  return { t, catalogs, has: (key: string): key is K => key in catalogs.fr };
}

/** A calendar day ('2026-12-24') as a local date, or a Date as is. */
const asDate = (d: Date | string): Date =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : new Date(d);

export const formatDate = (lang: LangChoice, d: Date | string, options: Intl.DateTimeFormatOptions = { dateStyle: 'long' }): string =>
  new Intl.DateTimeFormat(intlLocale(lang), options).format(asDate(d));
export const formatNumber = (lang: LangChoice, n: number, options?: Intl.NumberFormatOptions): string =>
  new Intl.NumberFormat(intlLocale(lang), options).format(n);
/** Money, Canadian dollars unless told otherwise; no cents when whole. */
export const formatMoney = (lang: LangChoice, amount: number, currency = 'CAD'): string =>
  new Intl.NumberFormat(intlLocale(lang), { style: 'currency', currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(
    amount,
  );
/** A ratio (0.25) as a percentage. */
export const formatPercent = (lang: LangChoice, ratio: number, maximumFractionDigits = 0): string =>
  new Intl.NumberFormat(intlLocale(lang), { style: 'percent', maximumFractionDigits }).format(ratio);
/** "A, B and C" (conjunction) or "A, B or C" (disjunction). */
export const formatList = (lang: LangChoice, items: readonly string[], type: Intl.ListFormatType = 'conjunction'): string =>
  new Intl.ListFormat(intlLocale(lang), { style: 'long', type }).format(items);
