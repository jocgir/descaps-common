# descaps-commun

*Français : [LISEZMOI.md](LISEZMOI.md)*

The code shared by the apps of descaps.ca ([Potluck](https://github.com/jocgir/potluck), [Pigeon](https://github.com/jocgir/pigeon)): **groups**. A group, its members, couples, responsible parents and families are the same in every app. They are created and edited in either app, under the same rules:

- a group has an **owner** (the account that created it) and **managers**; only the owner can drop their own role or deactivate themselves, and at least one manager always remains;
- only managers add, edit or remove a member, and declare couples and families;
- a member with a past in the group (dishes brought, an exchange) is not erased: they become inactive;
- before members or families change, past meals keep their guest lists.

The apps read and write the same database (Potluck's, a Cloudflare D1 database). Each app adds what is its own: meals and dietary needs for Potluck, gift exchanges for Pigeon.

## Contents

- `groupes/regles.ts`: membership, members, couples, parents, families, name, creation, reading a group;
- `groupes/figer.ts`: guest lists of past meals, frozen before a change;
- `groupes/audience.ts`: who is invited to a meal (pure rules);
- `groupes/types.ts`, `groupes/outils.ts`; `groupes/index.ts` exports everything.

A refusal is thrown as `Refus(status, message)`; each app returns it as JSON.

## In an app

Each app keeps a copy of the code in `commun/groupes/` (with `commun/ORIGINE`), so it builds and tests on its own:

```bash
node ../descaps-commun/scripts/copier.mjs ../potluck
```

Never edit the copy: change this repository, run its tests, then copy again into each app. Each app's tests check that its copy is up to date when this repository sits next to it.

## Tests

```bash
npm test
```

Tests run on an in-memory database (`node:sqlite`) with Potluck's schema (`schema.sql`, also copied into each app: `commun/schema.sql`).

## License

[AGPL-3.0](LICENSE).
