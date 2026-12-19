// The user-facing text of the group rules: refusals, guest-list labels, default dish categories. The sentences live
// in locales/<lang>.json (ICU MessageFormat); code carries a key and params, and each app shows message(key, params, lang).
import { createI18n, DEFAULT_LANG, type Lang, type Params } from '../i18n/index.ts';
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

export type MessageKey = keyof typeof fr;
/** The catalogs, one per language. */
export const MESSAGES = { fr, en, es, pt, de, it, zh, ja, ru, ko, hi, ht };
const i18n = createI18n<MessageKey>(MESSAGES);

/** The text of a key in a language (English, then French when a language lacks it; the key itself when nobody has it). */
export const message = (key: MessageKey, params: Params = {}, lang: Lang = DEFAULT_LANG): string => i18n.t(lang, key, params);
