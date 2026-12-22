// The texts of « My account » and of the password hint, the same in every app: ui/locales/<lang>.json (ICU
// MessageFormat). French is bundled (the source and last fallback); another language is loaded when a page uses it
// (with a bundler that splits, its own chunk).
import { createI18n, langOf, type Catalogs, type Lang, type LangChoice, type Params } from '../i18n/index.ts';
import fr from './locales/fr.json' with { type: 'json' };

export type AccountTextKey = keyof typeof fr;
type Catalog = Partial<Record<AccountTextKey, string>>;
const LOADERS: Record<Exclude<Lang, 'fr'>, () => Promise<{ default: Catalog }>> = {
  en: () => import('./locales/en.json', { with: { type: 'json' } }),
  es: () => import('./locales/es.json', { with: { type: 'json' } }),
  pt: () => import('./locales/pt.json', { with: { type: 'json' } }),
  de: () => import('./locales/de.json', { with: { type: 'json' } }),
  it: () => import('./locales/it.json', { with: { type: 'json' } }),
  zh: () => import('./locales/zh.json', { with: { type: 'json' } }),
  ja: () => import('./locales/ja.json', { with: { type: 'json' } }),
  ru: () => import('./locales/ru.json', { with: { type: 'json' } }),
  ko: () => import('./locales/ko.json', { with: { type: 'json' } }),
  hi: () => import('./locales/hi.json', { with: { type: 'json' } }),
  ht: () => import('./locales/ht.json', { with: { type: 'json' } }),
};
const catalogs: Catalogs<AccountTextKey> = { fr };
const i18n = createI18n<AccountTextKey>(catalogs);

/** Loads a language's texts (and English, the fallback for a missing key). Offline, French fills in. */
export async function loadAccountTexts(choice: LangChoice): Promise<void> {
  await Promise.all(
    [...new Set<Lang>([langOf(choice), 'en'])].map(async l => {
      if (l !== 'fr' && !catalogs[l])
        catalogs[l] = await LOADERS[l]().then(
          m => m.default,
          () => undefined,
        );
    }),
  );
}
/** A text in a language (plain text: escape it before putting it in HTML). */
export const accountText = (choice: LangChoice, key: AccountTextKey, params: Params = {}): string => i18n.t(choice, key, params);
/** Every catalog, for the tests (checkCatalogs). */
export const ACCOUNT_TEXT_LOADERS = LOADERS;
export const ACCOUNT_TEXT_FR = fr;
