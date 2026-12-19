# descaps-common

*Français : [LISEZMOI.md](LISEZMOI.md)*

The code shared by the apps of descaps.ca ([Potluck](https://github.com/jocgir/potluck), [Pigeon](https://github.com/jocgir/pigeon)): **groups**. A group, its members, couples, responsible parents and families are the same in every app. They are created and edited in either app, under the same rules:

- a group has an **owner** (the account that created it) and **managers**; only the owner can drop their own role or deactivate themselves, and at least one manager always remains;
- only managers add, edit or remove a member, and declare couples and families;
- a member with a past in the group (dishes brought, an exchange) is not erased: they become inactive;
- before members or families change, past meals keep their guest lists.

The apps read and write the same database (Potluck's, a Cloudflare D1 database). Each app adds what is its own: meals and dietary needs for Potluck, gift exchanges for Pigeon.

## Contents

- `groups/rules.ts`: membership, members, couples, parents, families, name, creation, reading a group;
- `groups/freeze.ts`: guest lists of past meals, frozen before a change;
- `groups/audience.ts`: who is invited to a meal (pure rules);
- `groups/messages.ts` and `groups/locales/<lang>.json`: every user-facing text of the group rules;
- `groups/types.ts`, `groups/utils.ts`; `groups/index.ts` exports the group code;
- `i18n/`: the one i18n runtime of the apps (below); `index.ts` exports everything.

Code, comments and names are in English; only LISEZMOI.md is in French.

## Languages

The apps are multilingual: no sentence lives in the code, only a message key. The sentences are JSON catalogs, one file per language (`locales/<lang>.json`), in ICU MessageFormat (`{name}`, `{n, plural, one {# person} other {# people}}`, `{x, select, …}`). The languages are French (the source: catalogs are written in French first), English, Spanish, Portuguese, German, Italian, Chinese, Japanese, Russian, Korean, Hindi and Haitian Creole (`LANGS`, `LANG_NAMES`). Haitian Creole's dates and numbers follow Haiti's French (`fr-HT`), as Intl has little data for it. Languages written right to left (Arabic, Hebrew, Urdu) would also need the pages' layout to follow `dir`.

`i18n/` is the one i18n runtime of every app, server and pages alike (`descaps-common/i18n` for a page):

- `pickLang(req)` and `pageLang(cookie, navigator.languages)` choose the language: the `lang` cookie first (`langCookie(lang, domain)` sets it for the whole domain), then the person's choice kept on their account (`accountLang(db, id)`, saved by `setAccountLang`; it follows them to another device and app), then the browser's languages, else English;
- `createI18n(catalogs)` gives `t(lang, key, params)`, falling back to English, then French, when a catalog lacks a key; a key's type comes from the French catalog, so a wrong key does not typecheck;
- `formatDate`, `formatNumber`, `formatMoney`, `formatPercent`, `formatList` format through `Intl`;
- `checkCatalogs(catalogs)` (`descaps-common/i18n/check`) lists what a set of catalogs lacks: a key missing in a language, a key unknown in French, invalid ICU, other arguments than in French. Each repository's tests call it on its own catalogs.

To add a language: add it to `LANGS`, `LANG_NAMES` and the locales in `i18n/index.ts`, then add its catalog here and in each app; the tests say what is missing.

A refusal is thrown as `Refusal(status, key, params)` by `refuse(status, key, params?)`; each app returns it as JSON with `refusal.text(lang)`. Guest-list labels (`audienceText(audience, families, lang)`) and the default dish categories of a new group (`defaultCategories(lang)`, used by `createGroup(db, account, body, lang)` and `newGroupStmts({ …, lang })`) follow the language too.

## In an app

Each app depends on this repository as an npm package, pinned to a version tag, and imports from it; no app keeps a copy:

```json
"dependencies": { "descaps-common": "github:jocgir/descaps-common#v1.2.0" }
```

```ts
import { createGroup, pickLang, Refusal } from 'descaps-common';
```

`npm install` builds the package (`prepare` compiles `groups/` to `dist/`). The group database's schema ships with it: `node_modules/descaps-common/schema.sql` is the one schema of Potluck's database, used by Potluck to create it and by both apps' tests.

To release a change: merge it here, tag a new version (`git tag v1.1.0 && git push --tags`), then bump the tag in each app's `package.json`. To try an unreleased change in an app, run `npm link ../descaps-common` there.

## Database changes

`schema.sql` creates a new database. `migrations/` holds what an existing database needs, to run once on Potluck's: `0001-account-lang.sql` (1.2.0) adds `accounts.lang`.

## Tests

```bash
npm test
```

Tests run on an in-memory database (`node:sqlite`) created from `schema.sql`.

## License

[AGPL-3.0](LICENSE).
