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
- `groups/messages.ts` : tous les textes montrés aux personnes, en français et en anglais ;
- `groups/types.ts`, `groups/utils.ts` ; `groups/index.ts` exporte tout.

Le code, ses commentaires et ses noms sont en anglais ; seul ce fichier est en français.

## Langues

Les apps sont multilingues : aucune phrase ne vit dans le code, seulement une clé de message. `groups/messages.ts` contient les catalogues `fr` et `en` (chaque clé dans les deux), `message(key, params, lang)` (repli sur le français) et `pickLang(req)`, que chaque app utilise pour choisir la langue d'une requête : le témoin `lang` (`fr` ou `en`) d'abord, puis `Accept-Language`, sinon le français.

Un refus est lancé comme `Refusal(status, key, params)` par `refuse(status, key, params?)` ; chaque app le rend en JSON avec `refusal.text(lang)`. Les libellés des listes d'invités (`audienceText(audience, families, lang)`) et les catégories de plats d'un nouveau groupe (`defaultCategories(lang)`, utilisées par `createGroup(db, account, body, lang)` et `newGroupStmts({ …, lang })`) suivent aussi la langue.

## Dans une app

Chaque app garde une copie du code dans `common/groups/` (avec `common/schema.sql` et `common/ORIGIN`), pour se construire et se tester seule :

```bash
node ../descaps-common/scripts/copy.mjs ../potluck
```

On ne modifie jamais la copie : on modifie ce dépôt, on lance ses tests, puis on recopie dans chaque app. Les tests de chaque app vérifient que sa copie est à jour (`copy.mjs <app> --check`) quand ce dépôt est à côté.

## Tests

```bash
npm test
```

Les tests tournent sur une base en mémoire (`node:sqlite`) avec le schéma de Potluck (`schema.sql`, copié aussi dans chaque app : `common/schema.sql`).

## Licence

[AGPL-3.0](LICENSE).
