// The one i18n runtime of the descaps.ca apps: which language a request or a page uses, ICU messages from JSON
// catalogs, and dates, numbers, money and lists through Intl. Code never carries a sentence: only a key and params.
import { IntlMessageFormat } from 'intl-messageformat';

/** The supported languages, French first (the default and the fallback). Add one here and give it its catalogs. */
export const LANGS = ['fr', 'en', 'es', 'pt', 'de', 'it', 'zh', 'ja'] as const;
export type Lang = typeof LANGS[number];
export const DEFAULT_LANG: Lang = 'fr';
/** The cookie holding the chosen language, shared by every app of the domain. */
export const LANG_COOKIE = 'lang';

/** Each language in itself, for a language menu. */
export const LANG_NAMES: Record<Lang, string> = {
  fr: 'Français', en: 'English', es: 'Español', pt: 'Português', de: 'Deutsch', it: 'Italiano', zh: '中文', ja: '日本語'
};
const LOCALES: Record<Lang, string> = {
  fr: 'fr-CA', en: 'en-CA', es: 'es', pt: 'pt-BR', de: 'de', it: 'it', zh: 'zh-CN', ja: 'ja'
};
/** The BCP 47 locale for Intl and `<html lang>`. */
export const locale = (lang: Lang): string => LOCALES[lang];

export const isLang = (x: unknown): x is Lang => typeof x === 'string' && (LANGS as readonly string[]).includes(x);

/** The language in a Cookie header, if any. */
export function langFromCookie(cookie: string | null | undefined): Lang | null {
  const v = new RegExp(`(?:^|;\\s*)${LANG_COOKIE}=([^;]*)`).exec(cookie || '')?.[1]?.trim().toLowerCase();
  return isLang(v) ? v : null;
}

/** The preferred supported language of an Accept-Language header (by q) or of navigator.languages (in order). */
export function langFromAccept(accept: string | readonly string[] | null | undefined): Lang | null {
  const tags = typeof accept === 'string'
    ? accept.split(',').map((part, i) => {
        const [tag, ...attrs] = part.trim().split(';');
        const q = attrs.map(a => a.trim()).find(a => a.startsWith('q='));
        return { tag: tag.trim(), q: q ? Number(q.slice(2)) || 0 : 1, i };
      }).filter(x => x.q > 0).sort((a, b) => b.q - a.q || a.i - b.i).map(x => x.tag)
    : [...(accept || [])];
  for (const tag of tags) {
    const base = tag.toLowerCase().split('-')[0];
    if (isLang(base)) return base;
  }
  return null;
}

/** The language of a request: the `lang` cookie, then Accept-Language, else French. */
export const pickLang = (req: Request): Lang =>
  langFromCookie(req.headers.get('Cookie')) ?? langFromAccept(req.headers.get('Accept-Language')) ?? DEFAULT_LANG;

/** The language of a page: the `lang` cookie, then the browser's languages, else French. */
export const pageLang = (cookie: string, languages: readonly string[]): Lang =>
  langFromCookie(cookie) ?? langFromAccept(languages) ?? DEFAULT_LANG;

/** A Set-Cookie value keeping the language a year, for a whole domain (e.g. descaps.ca) when given. */
export const langCookie = (lang: Lang, domain?: string): string =>
  `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax; Secure${domain ? `; Domain=${domain}` : ''}`;

export type Params = Record<string, string | number | Date>;
/** One catalog per language: French complete, the others complete in tests, French filling any gap at run time. */
export type Catalogs<K extends string> = { fr: Record<K, string> } & { [L in Lang]?: Partial<Record<K, string>> };

/**
 * A translator over a set of JSON catalogs, in ICU MessageFormat: `{name}`, `{n, plural, one {# item} other {# items}}`,
 * `{x, select, …}`, `{d, date, long}`, `{n, number}`. A missing key shows as the key; a missing param, as the raw text.
 */
export function createI18n<K extends string>(catalogs: Catalogs<K>) {
  const cache = new Map<string, IntlMessageFormat>();
  function t(lang: Lang, key: K, params: Params = {}): string {
    const own = catalogs[lang]?.[key];
    const [text, from] = own !== undefined ? [own, lang] : [catalogs.fr[key], DEFAULT_LANG];
    if (text === undefined) return key;
    const id = `${from}\u0000${key}`;
    let fmt = cache.get(id);
    if (!fmt) cache.set(id, fmt = new IntlMessageFormat(text, locale(from)));
    try { return String(fmt.format(params)); } catch { return text; }
  }
  return { t, catalogs, has: (key: string): key is K => key in catalogs.fr };
}

/** A calendar day ('2026-12-24') as a local date, or a Date as is. */
const asDate = (d: Date | string): Date => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : new Date(d));

export const formatDate = (lang: Lang, d: Date | string, options: Intl.DateTimeFormatOptions = { dateStyle: 'long' }): string =>
  new Intl.DateTimeFormat(locale(lang), options).format(asDate(d));
export const formatNumber = (lang: Lang, n: number, options?: Intl.NumberFormatOptions): string =>
  new Intl.NumberFormat(locale(lang), options).format(n);
/** Money, Canadian dollars unless told otherwise; no cents when whole. */
export const formatMoney = (lang: Lang, amount: number, currency = 'CAD'): string =>
  new Intl.NumberFormat(locale(lang), { style: 'currency', currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount);
/** A ratio (0.25) as a percentage. */
export const formatPercent = (lang: Lang, ratio: number, maximumFractionDigits = 0): string =>
  new Intl.NumberFormat(locale(lang), { style: 'percent', maximumFractionDigits }).format(ratio);
/** "A, B and C" (conjunction) or "A, B or C" (disjunction). */
export const formatList = (lang: Lang, items: readonly string[], type: Intl.ListFormatType = 'conjunction'): string =>
  new Intl.ListFormat(locale(lang), { style: 'long', type }).format(items);
