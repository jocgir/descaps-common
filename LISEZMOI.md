# descaps-common

*English: [README.md](README.md)*

Le code commun des apps de descaps.ca ([Potluck](https://github.com/jocgir/potluck), [Pigeon](https://github.com/jocgir/pigeon)) : **les groupes**. Un groupe, ses membres, ses couples, ses parents responsables et ses familles sont les mêmes dans chaque app. On les crée et on les modifie dans l'une ou l'autre, avec les mêmes règles :

- un groupe a un **propriétaire** (le compte qui l'a créé) et des **gestionnaires** ; seul le propriétaire peut se retirer son rôle ou se désactiver, et il reste toujours au moins un gestionnaire ;
- seuls les gestionnaires ajoutent, modifient ou retirent un membre, déclarent les couples et les familles ;
- un membre qui a un passé dans le groupe (des plats apportés, une pige) n'est pas effacé : il devient inactif ;
- avant de changer les membres ou les familles, les repas passés gardent leur liste d'invités.

Les apps lisent et écrivent la même base (celle de Potluck, une base Cloudflare D1). Chaque app y ajoute ce qui lui est propre : les repas et les besoins alimentaires pour Potluck, les piges pour Pigeon.

## Contenu

- `groups/rules.ts` : adhésion, membres, couples, parents, familles, nom, création, lecture d'un groupe ;
- `groups/freeze.ts` : les listes d'invités des repas passés, figées avant un changement ;
- `groups/audience.ts` : qui est invité à un repas (règles pures) ;
- `groups/messages.ts` et `groups/locales/<langue>.json` : tous les textes des règles des groupes montrés aux personnes ;
- `groups/types.ts`, `groups/utils.ts` ; `groups/index.ts` exporte le code des groupes ;
- `i18n/` : le seul moteur de langues des apps (plus bas) ; `index.ts` exporte le tout.

Le code, ses commentaires et ses noms sont en anglais ; seul ce fichier est en français.

## Langues

Les apps sont multilingues : aucune phrase ne vit dans le code, seulement une clé de message. Les phrases sont des catalogues JSON, un fichier par langue (`locales/<langue>.json`), au format ICU MessageFormat (`{name}`, `{n, plural, one {# personne} other {# personnes}}`, `{x, select, …}`). Les langues sont le français (la source : les catalogues s'écrivent d'abord en français), l'anglais, l'espagnol, le portugais, l'allemand, l'italien, le chinois, le japonais, le russe, le coréen, l'hindi et le créole haïtien (`LANGS`, `LANG_NAMES`). Les dates et les nombres du créole haïtien suivent le français d'Haïti (`fr-HT`), car Intl a peu de données pour lui. Les langues écrites de droite à gauche (arabe, hébreu, ourdou) demanderaient aussi que la mise en page des pages suive `dir`.

`i18n/` est le seul moteur de langues de toutes les apps, côté serveur comme dans les pages (`descaps-common/i18n` pour une page) :

- `pickLang(req)` et `pageLang(cookie, navigator.languages)` choisissent la langue : le témoin `lang` d'abord (`langCookie(lang, domain)` le pose pour tout le domaine), puis le choix de la personne gardé dans son compte (`accountLang(db, id)`, enregistré par `setAccountLang` ; il la suit sur un autre appareil et dans l'autre app), puis les langues du navigateur, sinon l'anglais ;
- `createI18n(catalogs)` donne `t(lang, key, params)`, avec repli sur l'anglais puis le français quand un catalogue n'a pas une clé ; le type des clés vient du catalogue français, donc une clé erronée ne passe pas la vérification de types ;
- `formatDate`, `formatNumber`, `formatMoney`, `formatPercent`, `formatList` passent par `Intl` ;
- `checkCatalogs(catalogs)` (`descaps-common/i18n/check`) liste ce qui manque à des catalogues : une clé absente d'une langue, une clé inconnue en français, de l'ICU invalide, d'autres arguments qu'en français. Les tests de chaque dépôt l'appellent sur ses propres catalogues.

Pour ajouter une langue : l'ajouter à `LANGS`, `LANG_NAMES` et aux locales dans `i18n/index.ts`, puis ajouter son catalogue ici et dans chaque app ; les tests disent ce qui manque.

Un refus est lancé comme `Refusal(status, key, params)` par `refuse(status, key, params?)` ; chaque app le rend en JSON avec `refusal.text(lang)`. Les libellés des listes d'invités (`audienceText(audience, families, lang)`) et les catégories de plats d'un nouveau groupe (`defaultCategories(lang)`, utilisées par `createGroup(db, account, body, lang)` et `newGroupStmts({ …, lang })`) suivent aussi la langue.

## Dans une app

Chaque app dépend de ce dépôt comme d'un paquet npm, fixé à une étiquette de version, et importe depuis lui ; aucune app n'en garde de copie :

```json
"dependencies": { "descaps-common": "github:jocgir/descaps-common#v1.2.0" }
```

```ts
import { createGroup, pickLang, Refusal } from 'descaps-common';
```

`npm install` construit le paquet (`prepare` compile `groups/` dans `dist/`). Le schéma de la base des groupes vient avec : `node_modules/descaps-common/schema.sql` est le seul schéma de la base de Potluck, utilisé par Potluck pour la créer et par les tests des deux apps.

Pour publier un changement : le fusionner ici, étiqueter une nouvelle version (`git tag v1.1.0 && git push --tags`), puis changer l'étiquette dans le `package.json` de chaque app. Pour essayer un changement pas encore publié dans une app, lancer `npm link ../descaps-common` dans l'app.

## Changements de base

`schema.sql` crée une nouvelle base. `migrations/` contient ce qu'il faut à une base existante, à lancer une fois sur celle de Potluck : `0001-account-lang.sql` (1.2.0) ajoute `accounts.lang`.

## Tests

```bash
npm test
```

Les tests tournent sur une base en mémoire (`node:sqlite`) créée à partir de `schema.sql`.

## Licence

[AGPL-3.0](LICENSE).
