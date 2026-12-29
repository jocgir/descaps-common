// The apps of descaps.ca that share sign-in (one account, one session cookie for the whole domain), for an app switcher:
// each app's menu lists the others, and a signed-out page lists them in its footer. Apps without accounts are not here.
// Import it from 'descaps-common/apps': it is small and has no server code, so a page bundles it as is.
import { DEFAULT_LANG, type Lang } from '../i18n/index.ts';
import fr from './locales/fr.json' with { type: 'json' };
import en from './locales/en.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };
import pt from './locales/pt.json' with { type: 'json' };
import de from './locales/de.json' with { type: 'json' };
import it from './locales/it.json' with { type: 'json' };
import zh from './locales/zh.json' with { type: 'json' };
import ja from './locales/ja.json' with { type: 'json' };
import ru from './locales/ru.json' with { type: 'json' };
import ko from './locales/ko.json' with { type: 'json' };
import hi from './locales/hi.json' with { type: 'json' };
import ht from './locales/ht.json' with { type: 'json' };

export const APP_IDS = ['potluck', 'pigeon', 'popote', 'panier', 'pep', 'ensemble', 'popcorn', 'pissenlit', 'pochette', 'patente'] as const;
export type AppId = (typeof APP_IDS)[number];

/** The one-line descriptions, one catalog per language (keys: the app ids). */
export const APP_MESSAGES: Record<Lang, Record<AppId, string>> = { fr, en, es, pt, de, it, zh, ja, ru, ko, hi, ht };

/** An app as a switcher shows it: its name and address in a language, its icon (inline SVG) and description. */
export interface DescapsApp {
  id: AppId;
  name: string;
  url: string;
  /** A 24×24 inline SVG drawn with currentColor: safe to put in innerHTML as is. */
  icon: string;
  description: string;
}

const svg = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS: Record<AppId, string> = {
  // A pot with its lid.
  potluck: svg('<path d="M4 11h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z"/><path d="M2 11h20M8 8h8M12 5v3"/>'),
  // A gift box with its ribbon.
  pigeon: svg(
    '<rect x="3" y="9" width="18" height="4" rx="1"/><path d="M5 13v7h14v-7M12 9v11"/><path d="M12 9C10 5 7 5 7 7s3 2 5 2c2 0 5 0 5-2s-3-2-5 2"/>',
  ),
  // An open book.
  popote: svg('<path d="M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z"/>'),
  // A shopping basket.
  panier: svg('<path d="M6 10c0-9 12-9 12 0M3 10h18l-2.5 10h-13zM9 14v3M15 14v3"/>'),
  // A dumbbell.
  pep: svg('<path d="M6 7v10M18 7v10M3 9.5v5M21 9.5v5M6 12h12"/>'),
  // Four letter tiles, two by two.
  ensemble: svg(
    '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/>',
  ),
  // A box of popcorn.
  popcorn: svg(
    '<path d="M5 10h14l-2 11H7zM10 10l.7 11M14 10l-.7 11M5 10a3 3 0 0 1 2.5-4.5A3.5 3.5 0 0 1 12 4a3.5 3.5 0 0 1 4.5 1.5A3 3 0 0 1 19 10"/>',
  ),
  // A dandelion's seed.
  pissenlit: svg('<path d="M12 21v-9M12 12 5 7M12 12 8.5 4.5M12 12V3.5M12 12l3.5-7.5M12 12l7-5M11 21h2"/>'),
  // A gift bag with its bow.
  pochette: svg(
    '<path d="M5 9h14l1 12H4zM9 9V7a3 3 0 0 1 6 0v2"/><path d="M12 15c-1.5-2.5-4-2-4-.5s2.5 1.5 4 .5c1.5 1 4 1 4-.5s-2.5-2-4 .5"/>',
  ),
  // A house and the key that winds it up.
  patente: svg(
    '<path d="M2 12l7-7 7 7v8H2zM6 14l2.5 2.5L12.5 12"/><path d="M16 15h2c1-3.5 4-3.5 4-1.5S20 15 18 15c2 0 4 0 4 1.5s-3 2-4-1.5"/>',
  ),
};

/** Popote's name and address follow the language: Popote (popote.descaps.ca) in French, Pie (pie.descaps.ca) elsewhere.
 *  Pluriel was called Ensemble, and keeps that id: the accounts' images are saved under it. */
const NAMES: Record<AppId, (lang: Lang) => { name: string; host: string }> = {
  potluck: () => ({ name: 'Potluck', host: 'potluck.descaps.ca' }),
  pigeon: () => ({ name: 'Pigeon', host: 'pigeon.descaps.ca' }),
  popote: lang => (lang === 'fr' ? { name: 'Popote', host: 'popote.descaps.ca' } : { name: 'Pie', host: 'pie.descaps.ca' }),
  panier: () => ({ name: 'Panier', host: 'panier.descaps.ca' }),
  pep: () => ({ name: 'Pep', host: 'pep.descaps.ca' }),
  ensemble: () => ({ name: 'Pluriel', host: 'pluriel.descaps.ca' }),
  popcorn: () => ({ name: 'Popcorn', host: 'popcorn.descaps.ca' }),
  pissenlit: () => ({ name: 'Pissenlit', host: 'pissenlit.descaps.ca' }),
  pochette: () => ({ name: 'Pochette', host: 'pochette.descaps.ca' }),
  patente: () => ({ name: 'Patente', host: 'patente.descaps.ca' }),
};

/** One app in a language. */
export function descapsApp(id: AppId, lang: Lang): DescapsApp {
  const { name, host } = NAMES[id](lang);
  return { id, name, url: `https://${host}/`, icon: ICONS[id], description: (APP_MESSAGES[lang] || APP_MESSAGES[DEFAULT_LANG])[id] };
}

/** The apps that share sign-in, in a language, without the current one (the app showing the list). */
export const descapsApps = (lang: Lang, current?: AppId | null): DescapsApp[] =>
  APP_IDS.filter(id => id !== current).map(id => descapsApp(id, lang));
