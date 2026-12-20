// Small inline SVG flags for the language menus. Flag emoji do not render on Windows (it shows two letters), so the
// flags are drawn here, each in a 3:2 frame (viewBox 0 0 30 20), simplified to what still reads at 21×14 pixels:
// no coats of arms, no ids (a page may show the same flag many times, and an id must be unique).
// A language is spoken in several countries: FLAG_OF says which flag each language shows. Change it there.
import type { LangChoice } from '../i18n/index.ts';

const rect = (fill: string, x: number, y: number, w: number, h: number): string =>
  `<path fill="${fill}" d="M${x} ${y}h${w}v${h}h${-w}z"/>`;
/** Equal horizontal bands, top to bottom. */
const bands = (...fills: string[]): string => fills.map((f, i) => rect(f, 0, (20 / fills.length) * i, 30, 20 / fills.length)).join('');
/** Equal vertical bands, left to right. */
const pales = (...fills: string[]): string => fills.map((f, i) => rect(f, 10 * i, 0, 10, 20)).join('');
/** A five-pointed star of radius 1, pointing up, centred on 0 0. */
const STAR = 'M0-1 .225-.309h.726L.363.118l.225.691L0 .382-.588.809l.225-.691-.588-.427h.726z';
const star = (x: number, y: number, r: number, turn = 0): string =>
  `<path d="${STAR}" transform="translate(${x} ${y})rotate(${turn})scale(${r})"/>`;
/** A fleur-de-lis in a 10×10 box. */
const FLEUR = 'M5 0C6.4 1.8 6.4 4.2 5 6.2 3.6 4.2 3.6 1.8 5 0zM4.5 6.3C2.2 6.8.2 4.7 1.4 2.8 2 2 3.3 2.4 2.9 3.4 2.6 4.4 3.6 5.3 4.6 5zM5.5 6.3C7.8 6.8 9.8 4.7 8.6 2.8 8 2 6.7 2.4 7.1 3.4 7.4 4.4 6.4 5.3 5.4 5zM2.6 6.1h4.8v1.1H2.6zM3.6 7.2 5 9.8l1.4-2.6z';
const fleur = (x: number, y: number): string => `<path d="${FLEUR}" transform="translate(${x} ${y})scale(.6)"/>`;

/** Each flag's drawing, by a short name. */
export const FLAGS = {
  // Québec: the Fleurdelisé.
  quebec: rect('#003da5', 0, 0, 30, 20) + `<g fill="#fff">${rect('#fff', 13, 0, 4, 20)}${rect('#fff', 0, 8, 30, 4)}${fleur(3.5, 1)}${fleur(20.5, 1)}${fleur(3.5, 13)}${fleur(20.5, 13)}</g>`,
  france: pales('#002654', '#fff', '#ce1126'),
  // Canada, its red bands narrowed to fit 3:2.
  canada: rect('#d52b1e', 0, 0, 30, 20) + rect('#fff', 5, 0, 20, 20)
    + '<path fill="#d52b1e" d="m15.375 18.458-.188-3.596a.396.396 0 0 1 .463-.408l3.579.629-.483-1.333a.271.271 0 0 1 .083-.304l3.921-3.175-.883-.413a.271.271 0 0 1-.142-.329l.775-2.383-2.258.479a.271.271 0 0 1-.304-.158l-.438-1.029-1.762 1.892a.271.271 0 0 1-.463-.238l.85-4.383-1.363.788a.271.271 0 0 1-.379-.113l-1.383-2.717-1.383 2.717a.271.271 0 0 1-.379.113l-1.363-.788.85 4.383a.271.271 0 0 1-.463.238l-1.762-1.892-.438 1.029a.271.271 0 0 1-.304.158l-2.258-.479.775 2.383a.271.271 0 0 1-.142.329l-.883.413 3.921 3.175a.271.271 0 0 1 .083.304l-.483 1.333 3.579-.629a.396.396 0 0 1 .463.408l-.188 3.596z"/>',
  // The United Kingdom, its ends cropped to 3:2, the red saltire not offset (too small to see).
  uk: rect('#012169', 0, 0, 30, 20)
    + '<path stroke="#fff" stroke-width="4" d="M-5 0l40 20M35 0-5 20"/><path stroke="#c8102e" stroke-width="1.4" d="M-5 0l40 20M35 0-5 20"/>'
    + '<path stroke="#fff" stroke-width="6.6" d="M15 0v20M0 10h30"/><path stroke="#c8102e" stroke-width="4" d="M15 0v20M0 10h30"/>',
  usa: Array.from({ length: 13 }, (_, i) => rect(i % 2 ? '#fff' : '#b22234', 0, (20 / 13) * i, 30, 20 / 13)).join('') + rect('#3c3b6e', 0, 0, 12, (20 / 13) * 7),
  // Mexico: the eagle on its cactus, reduced to a brown and green emblem.
  mexico: pales('#006847', '#fff', '#ce1126') + '<circle fill="#8c5a2b" cx="15" cy="9.6" r="2.1"/><path fill="none" stroke="#006847" stroke-width=".7" d="M12.4 10.8a2.9 2.9 0 0 0 5.2 0"/>',
  // Portugal: the armillary sphere and the shield, simplified.
  portugal: rect('#006600', 0, 0, 12, 20) + rect('#ff0000', 12, 0, 18, 20)
    + '<circle fill="none" stroke="#ffcc00" stroke-width="1.1" cx="12" cy="10" r="3.6"/><path fill="#fff" stroke="#ff0000" stroke-width=".7" d="M10.2 7.9h3.6v2.7a1.8 1.8 0 0 1-3.6 0z"/>',
  spain: bands('#aa151b', '#f1bf00', '#f1bf00', '#aa151b'),
  // Brazil: the rhombus, the globe and its band, without the stars.
  brazil: rect('#009c3b', 0, 0, 30, 20) + '<path fill="#ffdf00" d="M2.5 10 15 1.8 27.5 10 15 18.2z"/><circle fill="#002776" cx="15" cy="10" r="5.2"/>'
    + '<path fill="none" stroke="#fff" stroke-width=".8" d="M10.1 8.6c3-.6 6.6-.1 9.7 2.3"/>',
  germany: bands('#000', '#dd0000', '#ffce00'),
  italy: pales('#009246', '#fff', '#ce2b37'),
  // China: on its own 30×20 grid, as in its official construction.
  china: rect('#ee1c25', 0, 0, 30, 20) + `<g fill="#ffde00">${star(5, 5, 3)}${star(10, 2, 1, 23)}${star(12, 4, 1, 46)}${star(12, 7, 1, 70)}${star(10, 9, 1, 21)}</g>`,
  japan: rect('#fff', 0, 0, 30, 20) + '<circle fill="#bc002d" cx="15" cy="10" r="6"/>',
  russia: bands('#fff', '#0039a6', '#d52b1e'),
  // South Korea: the taegeuk and the four trigrams, each drawn as three bars.
  korea: rect('#fff', 0, 0, 30, 20)
    + '<g transform="rotate(33.7 15 10)"><path fill="#cd2e3a" d="M10 10a5 5 0 0 1 10 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 0-5 0z"/><path fill="#0047a0" d="M10 10a5 5 0 0 0 10 0 2.5 2.5 0 0 0-5 0 2.5 2.5 0 0 1-5 0z"/></g>'
    + `<g fill="#000">${[[-1, -1], [1, 1], [1, -1], [-1, 1]].map(([dx, dy]) =>
      `<path d="M-1.5-1.1h3v.5h-3zm0 .85h3v.5h-3zm0 .85h3v.5h-3z" transform="translate(${15 + dx * 8.6} ${10 + dy * 5.75})rotate(${dx * dy > 0 ? 56.3 : -56.3})scale(1.15)"/>`).join('')}</g>`,
  // India: the Ashoka Chakra as a ring and its hub.
  india: bands('#ff9933', '#fff', '#138808') + '<circle fill="none" stroke="#000080" stroke-width=".6" cx="15" cy="10" r="2.6"/><circle fill="#000080" cx="15" cy="10" r=".7"/>',
  // Haiti: the arms on their white panel, reduced to the panel.
  haiti: bands('#00209f', '#d21034') + rect('#fff', 10.5, 6.5, 9, 7) + rect('#016a16', 12, 11.5, 6, 1.2),
} as const;
export type Flag = keyof typeof FLAGS;

/**
 * The flag each language (or regional choice) shows. French is the Québec flag, French of France France's, and
 * English Canada's (the apps are made in Québec); Spanish is Spain's, Portuguese Brazil's (its locale is pt-BR); each
 * regional choice shows its country's.
 */
export const FLAG_OF: Record<LangChoice, Flag> = {
  fr: 'quebec', 'fr-FR': 'france', 'en-US': 'usa', 'en-GB': 'uk', 'es-MX': 'mexico', 'pt-PT': 'portugal', en: 'canada', es: 'spain', pt: 'brazil', de: 'germany', it: 'italy',
  zh: 'china', ja: 'japan', ru: 'russia', ko: 'korea', hi: 'india', ht: 'haiti',
};

/** A flag as an inline, decorative SVG (21×14 by default; the class lp-flag sizes it in a language menu). */
export const flagSvg = (flag: Flag, className = 'lp-flag'): string =>
  `<svg class="${className}" viewBox="0 0 30 20" width="21" height="14" aria-hidden="true" focusable="false">${FLAGS[flag]}</svg>`;

/** A language's flag, as an inline SVG. */
export const langFlag = (lang: LangChoice, className?: string): string => flagSvg(FLAG_OF[lang], className);
