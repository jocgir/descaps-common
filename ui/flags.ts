// Small inline SVG flags for the language menus. Flag emoji do not render on Windows (it shows two letters), so the
// flags are SVG. The country flags come from the country-flag-icons package (MIT), in their 3:2 plain string form,
// imported one by one so a bundle keeps only these; the package has no Québec flag, so it is drawn here.
// The flags carry no ids (a page may show the same flag many times, and an id must be unique), and they are decorative:
// the language's name is always next to its flag.
// A language is spoken in several countries: FLAG_OF says which flag each language shows. Change it there.
import { BR, CA, CN, DE, ES, FR, GB, HT, IN, IT, JP, KR, MX, PT, RU, US } from 'country-flag-icons/string/3x2';
import type { LangChoice } from '../i18n/index.ts';

/** A fleur-de-lis in a 10×10 box. */
const FLEUR =
  'M5 0C6.4 1.8 6.4 4.2 5 6.2 3.6 4.2 3.6 1.8 5 0zM4.5 6.3C2.2 6.8.2 4.7 1.4 2.8 2 2 3.3 2.4 2.9 3.4 2.6 4.4 3.6 5.3 4.6 5zM5.5 6.3C7.8 6.8 9.8 4.7 8.6 2.8 8 2 6.7 2.4 7.1 3.4 7.4 4.4 6.4 5.3 5.4 5zM2.6 6.1h4.8v1.1H2.6zM3.6 7.2 5 9.8l1.4-2.6z';
const fleur = (x: number, y: number): string => `<path d="${FLEUR}" transform="translate(${x} ${y})scale(.6)"/>`;

/** Québec's Fleurdelisé, in a 3:2 frame like the others. */
const QC =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20"><path fill="#003da5" d="M0 0h30v20H0z"/>' +
  `<g fill="#fff"><path d="M13 0h4v20h-4zM0 8h30v4H0z"/>${fleur(3.5, 1)}${fleur(20.5, 1)}${fleur(3.5, 13)}${fleur(20.5, 13)}</g></svg>`;

/** Each flag's SVG, by its region code (ISO 3166-1, lowercase; qc for Québec). */
export const FLAGS = {
  qc: QC,
  ca: CA,
  fr: FR,
  gb: GB,
  us: US,
  es: ES,
  mx: MX,
  br: BR,
  pt: PT,
  de: DE,
  it: IT,
  cn: CN,
  jp: JP,
  ru: RU,
  kr: KR,
  in: IN,
  ht: HT,
} as const;
export type Flag = keyof typeof FLAGS;

/**
 * The flag each language (or regional choice) shows. French is the Québec flag, French of France France's, and
 * English Canada's (the apps are made in Québec); Spanish is Spain's, Portuguese Brazil's (its locale is pt-BR); each
 * regional choice shows its country's.
 */
export const FLAG_OF: Record<LangChoice, Flag> = {
  fr: 'qc',
  'fr-FR': 'fr',
  en: 'ca',
  'en-US': 'us',
  'en-GB': 'gb',
  es: 'es',
  'es-MX': 'mx',
  pt: 'br',
  'pt-PT': 'pt',
  de: 'de',
  it: 'it',
  zh: 'cn',
  ja: 'jp',
  ru: 'ru',
  ko: 'kr',
  hi: 'in',
  ht: 'ht',
};

/** A flag as an inline, decorative SVG, 22×15 (3:2, cropped to fill if a drawing is not quite 3:2). */
export const flagSvg = (flag: Flag, className = 'lp-flag'): string =>
  FLAGS[flag].replace(
    '<svg ',
    `<svg class="${className}" width="22" height="15" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid slice" `,
  );

/** A language's flag, as an inline SVG. */
export const langFlag = (lang: LangChoice, className?: string): string => flagSvg(FLAG_OF[lang], className);
