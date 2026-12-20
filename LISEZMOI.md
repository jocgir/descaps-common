# descaps-common

*English: [README.md](README.md)*

Le code commun des apps de descaps.ca ([Potluck](https://github.com/jocgir/potluck), [Pigeon](https://github.com/jocgir/pigeon), [Popote](https://github.com/jocgir/popote)) : **les comptes** (voir [Comptes](#comptes)) et **les groupes**. Un groupe, ses membres, ses couples, ses parents responsables et ses familles sont les mêmes dans chaque app. On les crée et on les modifie dans l'une ou l'autre, avec les mêmes règles :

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
- `accounts/` : les comptes communs : sessions (`session.ts`), inscription, connexion, mots de passe et adresses (`accounts.ts`), codes par courriel et leurs limites (`codes.ts`), appartenance par adresse confirmée et invitations (`membership.ts`), courriels des comptes (`mail.ts`), hachage et chiffrement (`crypto.ts`) ; leurs textes sont dans `groups/locales/` (`account.*`, `mail.*`) ;
- `apps/` : les apps qui partagent la connexion (Potluck, Pigeon, Popote), pour passer de l'une à l'autre : `descapsApps(lang, current)` donne le nom, l'adresse, l'icône SVG et la description d'une ligne de chacune (`apps/locales/<langue>.json`) ; on l'importe de `descaps-common/apps`, qui n'a pas de code serveur ;
- `scripts/account-mail.mjs` : écrit le SQL qui enregistre la clé Resend de descaps, chiffrée ;
- `i18n/` : le seul moteur de langues des apps (plus bas) ; `index.ts` exporte le tout ;
- `ui/` : le menu des langues des pages, avec ses drapeaux (`descaps-common/ui`, plus bas).

Le code, ses commentaires et ses noms sont en anglais ; seul ce fichier est en français.

## Langues

Les apps sont multilingues : aucune phrase ne vit dans le code, seulement une clé de message. Les phrases sont des catalogues JSON, un fichier par langue (`locales/<langue>.json`), au format ICU MessageFormat (`{name}`, `{n, plural, one {# personne} other {# personnes}}`, `{x, select, …}`). Les langues sont le français (la source : les catalogues s'écrivent d'abord en français), l'anglais, l'espagnol, le portugais, l'allemand, l'italien, le chinois, le japonais, le russe, le coréen, l'hindi et le créole haïtien (`LANGS`, `LANG_NAMES`). Les dates et les nombres du créole haïtien suivent le français d'Haïti (`fr-HT`), car Intl a peu de données pour lui. Les langues écrites de droite à gauche (arabe, hébreu, ourdou) demanderaient aussi que la mise en page des pages suive `dir`.

`i18n/` est le seul moteur de langues de toutes les apps, côté serveur comme dans les pages (`descaps-common/i18n` pour une page) :

- `pickLang(req)` et `pageLang(cookie, navigator.languages)` choisissent la langue : le témoin `lang` d'abord (`langCookie(lang, domain)` le pose pour tout le domaine), puis le choix de la personne gardé dans son compte (`accountLang(db, id)`, enregistré par `setAccountLang` ; il la suit sur un autre appareil et dans l'autre app), puis les langues du navigateur, sinon l'anglais ;
- `createI18n(catalogs)` donne `t(lang, key, params)`, avec repli sur l'anglais puis le français quand un catalogue n'a pas une clé ; le type des clés vient du catalogue français, donc une clé erronée ne passe pas la vérification de types ;
- `formatDate`, `formatNumber`, `formatMoney`, `formatPercent`, `formatList` passent par `Intl` ;
- `checkCatalogs(catalogs)` (`descaps-common/i18n/check`) liste ce qui manque à des catalogues : une clé absente d'une langue, une clé inconnue en français, de l'ICU invalide, d'autres arguments qu'en français. Les tests de chaque dépôt l'appellent sur ses propres catalogues.

Pour ajouter une langue : l'ajouter à `LANGS`, `LANG_NAMES` et aux locales dans `i18n/index.ts`, lui donner un drapeau dans `ui/flags.ts` (`FLAG_OF`), puis ajouter son catalogue ici et dans chaque app ; les tests disent ce qui manque.

### Le menu des langues

`descaps-common/ui` est le menu des langues de toutes les apps : une ligne par langue, avec un petit drapeau et son nom dans sa propre langue. Les émojis de drapeaux ne s'affichent pas sous Windows, donc les drapeaux sont en SVG intégré (`ui/flags.ts`), en 3:2, tirés du paquet [country-flag-icons](https://www.npmjs.com/package/country-flag-icons) (MIT ; seuls les drapeaux utilisés sont importés) ; celui du Québec, qu'il n'a pas, est dessiné là. Ils sont décoratifs (`aria-hidden`), larges de 22 pixels, aux coins arrondis et au contour discret. Un `<select>` natif ne peut pas montrer d'image : le menu est donc une liste déroulante sur mesure, avec la sémantique d'une liste déroulante à sélection seule (WAI-ARIA) dont la fenêtre est un arbre : un bouton qui garde le focus, et une ligne par langue. Une langue offerte dans plusieurs régions (plus bas) a un › qui ouvre ses régions en dessous ; choisir sa ligne prend sa région par défaut (l'actuelle, sinon celle du navigateur, sinon celle de la langue). ↓ ↑ Début Fin PgPréc PgSuiv déplacent, → ouvre les régions d'une langue puis y entre, ← revient et les ferme, Entrée ou Espace choisissent, Échap ferme, taper des lettres saute à une langue ; un toucher fait de même sur un téléphone, le › étant sa propre cible. Les sous-menus en cascade ont été écartés : ils marchent mal au doigt ou au clavier.

- `langPicker(choice, { label, name?, className?, langs?, align? })` rend le HTML du menu pour un gabarit ; `label` est son nom accessible dans la langue de la page ;
- `bindLangPickers(onChoose)` fait marcher tous les menus de la page, une seule fois, même redessinés ; l'app décide de ce que fait un choix (son témoin, la langue du compte) dans `onChoose(choice)`. Après un redessin, le focus revient au menu du même `name` ;
- les styles viennent avec `bindLangPickers` et n'ont aucune spécificité (`:where`), donc le CSS de l'app l'emporte ; `--lp-bg`, `--lp-ink`, `--lp-line` et `--lp-active` colorent la liste, qui suit sinon le thème clair ou sombre de la page ;
- `langFlag(lang)` et `flagSvg(flag)` donnent un drapeau seul.

Une langue se parle dans plusieurs pays ; `FLAG_OF` choisit chaque drapeau : le français montre le drapeau du Québec, l'anglais celui du Canada, l'espagnol celui de l'Espagne, le portugais celui du Brésil (sa locale est pt-BR), chaque autre langue celui de son pays, et chaque choix régional celui de sa région (France, États-Unis, Royaume-Uni, Mexique, Portugal).

### Choix régionaux

Certaines langues sont offertes dans plusieurs régions : le français au Canada (`fr`) et en France (`fr-FR`), l'anglais au Canada (`en`), aux États-Unis (`en-US`) et au Royaume-Uni (`en-GB`), l'espagnol en Espagne (`es`) et au Mexique (`es-MX`), le portugais au Brésil (`pt`) et au Portugal (`pt-PT`). Un choix régional (`VARIANTS`, `LangChoice`, tous dans l'ordre du menu dans `LANG_CHOICES`, nommés par `CHOICE_NAMES`) a les catalogues de sa langue (`langOf('fr-FR')` vaut `fr`) et sa propre locale pour les dates, les nombres et l'argent (en France : jour/mois/année plutôt qu'année-mois-jour, 40 $CA plutôt que 40 $). Le témoin `lang` garde le choix ; `pageChoice(cookie, navigator.languages, accountLang)` le lit pour une page (un navigateur réglé en en-GB l'obtient aussi, sans rien choisir), et `t`, `formatDate`, `formatMoney`… l'acceptent. Tout ce qui n'a besoin que d'une langue lit la langue de base : `langFromCookie`, `pickLang`, `pageLang` donnent `fr` pour `fr-FR`, et un compte garde la langue, pas la région (une app lui envoie `langOf(choice)`) ; la région suit donc la personne d'une app à l'autre du domaine par le témoin, mais pas sur un autre appareil.

Un refus est lancé comme `Refusal(status, key, params)` par `refuse(status, key, params?)` ; chaque app le rend en JSON avec `refusal.text(lang)`. Les libellés des listes d'invités (`audienceText(audience, families, lang)`) et les catégories de plats d'un nouveau groupe (`defaultCategories(lang)`, utilisées par `createGroup(db, account, body, lang)` et `newGroupStmts({ …, lang })`) suivent aussi la langue.

## Comptes

Un seul compte pour toutes les apps de descaps.ca, servi par chaque app elle-même (ses pages, son allure) avec ce code :

- **Tout le monde s'inscrit** avec une adresse courriel : un code de 6 chiffres y est envoyé, et l'entrer crée le compte, l'adresse confirmée. À cette étape, la personne choisit un mot de passe, ou continue de se connecter par code reçu par courriel.
- **Dès qu'un compte a un mot de passe**, il se connecte avec lui sur tous ses appareils, et on ne lui envoie plus de code de connexion (`startSignIn` répond `{ method: 'password' }`). Un mot de passe oublié se remplace avec un code de réinitialisation : il sert seulement à choisir un nouveau mot de passe, ne connecte jamais, et ferme les sessions du compte. Un compte connecté peut ajouter ou changer son mot de passe (l'actuel est demandé) ; ses autres sessions se ferment.
- **D'autres adresses** : un compte ajoute une adresse, qui compte seulement une fois confirmée par le code qu'elle reçoit (`account_emails` ne contient que des adresses confirmées). Une adresse appartient à un seul compte. Toute adresse confirmée permet de se connecter ; la principale (`accounts.email`) sert aux nouveaux groupes et ne peut pas être retirée.
- **Les groupes** : se connecter ne fait jamais de personne un membre. Un compte fait partie d'un groupe seulement si une de ses adresses confirmées est le courriel d'un membre actif de ce groupe (`MINE`, `accountGroupIds`). Les anciens liens faits par un lien personnel (`members.account_id`) comptent encore pour un membre sans courriel, ou pour un compte sans aucune adresse ; quand un tel compte confirme une adresse, ses membres sans courriel la reçoivent, et il fait ensuite partie du groupe par son adresse (`needsEmail` dit à une app d'en demander une). Aucun nouveau lien de ce genre n'est créé.
- **Les invitations** : le lien personnel d'un organisateur (`members.link_hash`) est une invitation pour le premier accès. `invitation(db, jeton)` montre à quoi il invite ; une fois connectée (ou inscrite), `acceptInvitation` inscrit sur le membre l'adresse confirmée de la personne elle-même et use le lien.
- **Créer un groupe** demande un compte connecté avec une adresse confirmée (`createGroup`, `needConfirmedEmail`).
- **Les sessions** : le témoin `pl_session` (HttpOnly, Secure, SameSite=Lax, pour tout le domaine sur descaps.ca), 180 jours après la dernière visite, prolongé une fois par jour. La base n'en garde que le SHA-256. `sessionAccount`, `openSession`, `closeSession`, `sessionCookies`.
- **La déconnexion** : `signOut(db, req, domain)` est le gestionnaire que chaque app sert (POST). Il efface les sessions de ce navigateur et retire le témoin pour tout le domaine et pour l'hôte, si bien que la personne est déconnectée de toutes les apps et peut se connecter avec un autre compte.
- **Les limites** : 30 secondes entre deux codes pour une adresse, 6 codes par heure par adresse, 15 par adresse IP, 5 essais par code, 10 minutes par code ; 10 mauvais mots de passe par adresse et 30 par adresse IP en 15 minutes. Les codes sont gardés en HMAC sous `ACCOUNTS_SECRET`, les mots de passe en PBKDF2-SHA256 (un sel par compte, le nombre d'itérations gardé avec : 100 000, le maximum de Cloudflare Workers).

Chaque fonction prend `accountsConfig(db, ACCOUNTS_SECRET, dev)` et lance un `Refusal` dont l'app montre le texte dans la langue de la personne.

### Courriels des comptes : une seule clé Resend pour descaps

Les codes d'inscription et de connexion, les confirmations d'adresse et les réinitialisations partent avec **une seule clé Resend pour tout descaps.ca**. Les courriels d'un groupe (invitations, annonces) utilisent toujours la clé de ce groupe (`groups.mail_key` de Potluck). La clé et son adresse d'envoi sont gardées **une seule fois, dans la base commune** (`descaps_settings`, ligne `accounts.mail`), chiffrées en AES-GCM avec le secret `ACCOUNTS_SECRET`, que chaque app détient (c'est un secret de chaque app, jamais dans la base). Pigeon et Popote n'ont pas le `CONFIG_KEY` de Potluck : ils ne peuvent pas lire les clés des groupes. Pour enregistrer ou changer la clé (rien n'est envoyé ailleurs, le SQL va à wrangler) :

```bash
ACCOUNTS_SECRET=… RESEND_KEY=re_… MAIL_FROM='descaps <comptes@descaps.ca>' node node_modules/descaps-common/scripts/account-mail.mjs > /tmp/mail.sql
npx wrangler d1 execute potluck --remote --file /tmp/mail.sql && rm /tmp/mail.sql
```

Chaque app donne au courriel son propre cadre et son nom (`accountMail(but, { code, app, host }, langue)` donne le texte, `sendAccountMail` l'envoie). La limite par jour (90) est le compteur `day:app` que Potluck utilise déjà pour sa clé. En local (`dev`), sans clé enregistrée ou avec la clé `simulated`, les courriels sont seulement écrits dans le journal.

## Dans une app

Chaque app dépend de ce dépôt comme d'un paquet npm, fixé à une étiquette de version, et importe depuis lui ; aucune app n'en garde de copie :

```json
"dependencies": { "descaps-common": "github:jocgir/descaps-common#v1.4.1" }
```

```ts
import { createGroup, pickLang, Refusal } from 'descaps-common';
```

`npm install` construit le paquet (`prepare` compile `groups/` dans `dist/`). Le schéma de la base des groupes vient avec : `node_modules/descaps-common/schema.sql` est le seul schéma de la base de Potluck, utilisé par Potluck pour la créer et par les tests des deux apps.

Pour publier un changement : le fusionner ici, étiqueter une nouvelle version (`git tag v1.1.0 && git push --tags`), puis changer l'étiquette dans le `package.json` de chaque app. Pour essayer un changement pas encore publié dans une app, lancer `npm link ../descaps-common` dans l'app.

## Changements de base

`schema.sql` crée une nouvelle base. `migrations/` contient ce qu'il faut à une base existante, à lancer une fois sur celle de Potluck : `0001-account-lang.sql` (1.2.0) ajoute `accounts.lang` ; `0002-shared-accounts.sql` (1.3.0) ajoute les mots de passe, `account_emails` (rempli avec l'adresse de chaque compte existant, qui compte comme confirmée), `account_codes` et `descaps_settings`. Les migrations ne font qu'ajouter : les apps encore à la version précédente continuent de marcher jusqu'à leur déploiement, et chaque session reste valide.

**Ce dépôt est le propriétaire des tables d'identité** (`accounts`, `account_emails`, `account_codes`, `sessions`, `device_links`, `throttle`, `descaps_settings`) et des tables des groupes : seule une migration d'ici les change, et seul Potluck l'applique, sur sa propre base. Pigeon et Popote ne changent jamais ce schéma (leurs `migrations/` sont pour leurs propres bases). Les tables des groupes (`groups`, `members`, `families`…) gardent leur schéma.

## Tests

```bash
npm test
```

Les tests tournent sur une base en mémoire (`node:sqlite`) créée à partir de `schema.sql`. `test/accounts.test.ts` couvre l'inscription et la connexion par code et par mot de passe, les limites, les réinitialisations, les sessions, les adresses, l'appartenance par adresse confirmée et les anciens liens, les invitations, les courriels des comptes (la clé chiffrée, jamais en clair) et la migration 0002 sur une base 1.2.0.

## Licence

[AGPL-3.0](LICENSE).
