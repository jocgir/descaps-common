# descaps-commun

*English: [README.md](README.md)*

Le code commun des apps de descaps.ca ([Potluck](https://github.com/jocgir/potluck), [Pigeon](https://github.com/jocgir/pigeon)) : **les groupes**. Un groupe, ses membres, ses couples, ses parents responsables et ses familles sont les mêmes dans chaque app. On les crée et on les modifie dans l'une ou l'autre, avec les mêmes règles :

- un groupe a un **propriétaire** (le compte qui l'a créé) et des **gestionnaires** ; seul le propriétaire peut se retirer son rôle ou se désactiver, et il reste toujours au moins un gestionnaire ;
- seuls les gestionnaires ajoutent, modifient ou retirent un membre, déclarent les couples et les familles ;
- un membre qui a un passé dans le groupe (des plats apportés, une pige) n'est pas effacé : il devient inactif ;
- avant de changer les membres ou les familles, les repas passés gardent leur liste d'invités.

Les apps lisent et écrivent la même base (celle de Potluck, une base Cloudflare D1). Chaque app y ajoute ce qui lui est propre : les repas et les besoins alimentaires pour Potluck, les piges pour Pigeon.

## Contenu

- `groupes/regles.ts` : adhésion, membres, couples, parents, familles, nom, création, lecture d'un groupe ;
- `groupes/figer.ts` : les listes d'invités des repas passés, figées avant un changement ;
- `groupes/audience.ts` : qui est invité à un repas (règles pures) ;
- `groupes/types.ts`, `groupes/outils.ts` ; `groupes/index.ts` exporte tout.

Un refus est lancé comme `Refus(statut, message)` ; chaque app le rend en JSON.

## Dans une app

Chaque app garde une copie du code dans `commun/groupes/` (avec `commun/ORIGINE`), pour se construire et se tester seule :

```bash
node ../descaps-commun/scripts/copier.mjs ../potluck
```

On ne modifie jamais la copie : on modifie ce dépôt, on lance ses tests, puis on recopie dans chaque app. Les tests de chaque app vérifient que sa copie est à jour quand ce dépôt est à côté.

## Tests

```bash
npm test
```

Les tests tournent sur une base en mémoire (`node:sqlite`) avec le schéma de Potluck (`schema.sql`, copié aussi dans chaque app : `commun/schema.sql`).

## Licence

[AGPL-3.0](LICENSE).
