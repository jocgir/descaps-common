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

The apps are multilingual: no sentence lives in the code, only a message key. `groups/messages.ts` holds the `fr` and `en` catalogs (every key in both), `message(key, params, lang)` (French fallback) and `pickLang(req)`, which every app uses to choose the language of a request: the `lang` cookie (`fr` or `en`) first, then `Accept-Language`, else French.

A refusal is thrown as `Refusal(status, key, params)` by `refuse(status, key, params?)`; each app returns it as JSON with `refusal.text(lang)`. Guest-list labels (`audienceText(audience, families, lang)`) and the default dish categories of a new group (`defaultCategories(lang)`, used by `createGroup(db, account, body, lang)` and `newGroupStmts({ …, lang })`) follow the language too.

## In an app

Each app depends on this repository as an npm package, pinned to a version tag, and imports from it; no app keeps a copy:

```json
"dependencies": { "descaps-common": "github:jocgir/descaps-common#v1.1.0" }
```

```ts
import { createGroup, pickLang, Refusal } from 'descaps-common';
```

`npm install` builds the package (`prepare` compiles `groups/` to `dist/`). The group database's schema ships with it: `node_modules/descaps-common/schema.sql` is the one schema of Potluck's database, used by Potluck to create it and by both apps' tests.

To release a change: merge it here, tag a new version (`git tag v1.1.0 && git push --tags`), then bump the tag in each app's `package.json`. To try an unreleased change in an app, run `npm link ../descaps-common` there.

## Tests

```bash
npm test
```

Tests run on an in-memory database (`node:sqlite`) created from `schema.sql`.

## License

[AGPL-3.0](LICENSE).
