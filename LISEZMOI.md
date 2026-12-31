# descaps-common

*English: [README.md](README.md)*

Le code commun des apps de descaps.ca ([Potluck](https://github.com/jocgir/potluck), [Pigeon](https://github.com/jocgir/pigeon), [Popote](https://github.com/jocgir/popote), [Pep](https://github.com/jocgir/pep)) : **les comptes** (voir [Comptes](#comptes)) et **les groupes**. Un groupe, ses membres, ses couples, ses parents responsables et ses familles sont les mêmes dans chaque app. On les crée et on les modifie dans l'une ou l'autre, avec les mêmes règles :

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
- `groups/manageApi.ts` : le gestionnaire de « Gérer le groupe » que chaque app monte ;
- `groups/types.ts`, `groups/utils.ts` ; `groups/index.ts` exporte le code des groupes ;
- `accounts/` : les comptes communs : sessions (`session.ts`), inscription, connexion, mots de passe et adresses (`accounts.ts`), ce que doit être un nouveau mot de passe (`passwordRules.ts`) et la vérification des mots de passe divulgués (`pwned.ts`), les images (`images.ts`), le gestionnaire de « Mon compte » (`api.ts`) et celui de la connexion (`signInApi.ts`), codes par courriel et leurs limites (`codes.ts`), appartenance par adresse confirmée et invitations (`membership.ts`), courriels des comptes (`mail.ts`), hachage et chiffrement (`crypto.ts`) ; leurs textes sont dans `groups/locales/` (`account.*`, `mail.*`) ;
- `apps/` : les apps qui partagent la connexion (Potluck, Pigeon, Popote, Panier, Pep, Pluriel (identifiant `ensemble`), Popcorn, Pissenlit, Pochette, Patente), pour passer de l'une à l'autre : `descapsApps(lang, current)` donne le nom, l'adresse, l'icône SVG et la description d'une ligne de chacune (`apps/locales/<langue>.json`) ; on l'importe de `descaps-common/apps`, qui n'a pas de code serveur. `ui/appSwitcher.ts` (`descaps-common/ui/apps`) les met sur le logo de l'app : voir [Le sélecteur d'apps](#le-sélecteur-dapps) ;
- `scripts/account-mail.mjs` : écrit le SQL qui enregistre la clé Resend de descaps, chiffrée ; `scripts/avatars-to-accounts.sql` : copie une fois les photos d'avatar de Potluck dans les images des comptes ;
- `i18n/` : le seul moteur de langues des apps (plus bas) ; `index.ts` exporte le tout ;
- `pwa/` et `ui/pwa.ts` : ce qui rend les apps installables (manifestes, service worker, la barre « nouvelle version »), et `scripts/pwa-icons.mjs` pour leurs icônes ; voir [Apps installables](#apps-installables) ;
- `ui/` : le menu des langues des pages, avec ses drapeaux (`descaps-common/ui`, plus bas), « Mon compte », la même page dans chaque app, avec l'indice de mot de passe (`descaps-common/ui/account`, voir [Mon compte](#mon-compte--une-seule-page-dans-chaque-app)), le formulaire de connexion (`descaps-common/ui/signin`, voir [Se connecter](#se-connecter--un-seul-formulaire-dans-chaque-app)), « Gérer le groupe » (`descaps-common/ui/group`, voir [Gérer le groupe](#gérer-le-groupe--un-seul-écran-dans-chaque-app)), et les listes mises en ordre en les glissant (`descaps-common/ui/drag`, voir [Mettre une liste en ordre](#mettre-une-liste-en-ordre)) ; leurs textes sont dans `ui/locales/`.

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

- **Tout le monde s'inscrit** avec une adresse courriel : un code de 6 chiffres y est envoyé, et l'entrer crée le compte, l'adresse confirmée. À cette étape, la personne choisit un mot de passe (voir [Mots de passe](#mots-de-passe)), ou continue de se connecter par code reçu par courriel.
- **Dès qu'un compte a un mot de passe**, il se connecte avec lui sur tous ses appareils, et on ne lui envoie plus de code de connexion (`startSignIn` répond `{ method: 'password' }`). Un mot de passe oublié se remplace avec un code de réinitialisation : il sert seulement à choisir un nouveau mot de passe, ne connecte jamais, et ferme les sessions du compte. Un compte connecté peut ajouter ou changer son mot de passe (l'actuel est demandé) ; ses autres sessions se ferment.
- **D'autres adresses** : un compte ajoute une adresse, qui compte seulement une fois confirmée par le code qu'elle reçoit (`account_emails` ne contient que des adresses confirmées). Une adresse appartient à un seul compte. Toute adresse confirmée permet de se connecter ; la principale (`accounts.email`) sert aux nouveaux groupes et ne peut pas être retirée.
- **Les groupes** : se connecter ne fait jamais de personne un membre. Un compte fait partie d'un groupe seulement si une de ses adresses confirmées est le courriel d'un membre actif de ce groupe (`MINE`, `accountGroupIds`). Les anciens liens faits par un lien personnel (`members.account_id`) comptent encore pour un membre sans courriel, ou pour un compte sans aucune adresse ; quand un tel compte confirme une adresse, ses membres sans courriel la reçoivent, et il fait ensuite partie du groupe par son adresse (`needsEmail` dit à une app d'en demander une). Aucun nouveau lien de ce genre n'est créé.
- **Les invitations** : le lien personnel d'un organisateur (`members.link_hash`) est une invitation pour le premier accès. `invitation(db, jeton)` montre à quoi il invite ; une fois connectée (ou inscrite), `acceptInvitation` inscrit sur le membre l'adresse confirmée de la personne elle-même et use le lien.
- **Créer un groupe** demande un compte connecté avec une adresse confirmée (`createGroup`, `needConfirmedEmail`).
- **Les clés d'accès** : un compte peut aussi se connecter avec un visage, une empreinte, le code d'un appareil ou une clé de sécurité, sans donner d'adresse (voir [Clés d'accès](#clés-daccès)). Les codes et les mots de passe restent le chemin de retour.
- **Les sessions** : le témoin `pl_session` (HttpOnly, Secure, SameSite=Lax, pour tout le domaine sur descaps.ca), 180 jours après la dernière visite, prolongé une fois par jour. La base n'en garde que le SHA-256. `sessionAccount`, `openSession`, `closeSession`, `sessionCookies`.
- **La déconnexion** : `signOut(db, req, domain)` est le gestionnaire que chaque app sert (POST). Il efface les sessions de ce navigateur et retire le témoin pour tout le domaine et pour l'hôte, si bien que la personne est déconnectée de toutes les apps et peut se connecter avec un autre compte. « Me déconnecter de tous mes appareils » (`signOutEverywhere(db, req, domain)`, dans « Mon compte ») efface toutes les sessions du compte, sur tous les appareils, celui-ci compris ; ses clés d'accès restent.
- **Les limites** : 30 secondes entre deux codes pour une adresse, 6 codes par heure par adresse, 15 par adresse IP, 5 essais par code, 10 minutes par code ; 10 mauvais mots de passe par adresse et 30 par adresse IP en 15 minutes, et 10 mauvais mots de passe actuels par compte quand on le change ; 30 mauvaises clés d'accès et 100 demandes de clé par adresse IP en 15 minutes, 20 demandes d'ajout par heure et 5 ajouts par jour par compte ; 5 adresses ajoutées par jour par compte ; 40 avis par jour (clés et adresses) pour tout le monde. Chaque essai est compté avant d'être vérifié, en une seule instruction : les limites tiennent donc aussi pour des demandes envoyées en même temps. Les codes sont gardés en HMAC sous `ACCOUNTS_SECRET` ; les mots de passe comme plus bas.

Chaque fonction prend `accountsConfig(db, ACCOUNTS_SECRET, dev)` et lance un `Refusal` dont l'app montre le texte dans la langue de la personne.

### Mots de passe

- **Au moins 12 caractères**, au plus 200, tous les caractères permis (espaces, accents, émojis), et aucune règle de composition : quelques mots sans lien entre eux en font un bon. La personne le voit en tapant : `bindPasswordHint(input, { lang, emails })` (`descaps-common/ui/account`) montre sous le champ une barre en cinq crans et un mot, d'après les règles mêmes du serveur (`passwordRules.ts`, petit, sans dictionnaire).
- **Pas évident** : une fois retirés les adresses de la personne et leur partie avant le @, les noms des apps (descaps, Potluck, Pigeon, Popote), quelques mots très courants (password, motdepasse, azerty…), les années et les suites (abcd, 4321, qwerty, aaaa), il doit rester au moins 5 caractères (`obviousPassword`), sinon `account.passwordObvious`.
- **Pas divulgué** : `pwned.ts` interroge l'API par plage de [Have I Been Pwned](https://haveibeenpwned.com/API/v3#PwnedPasswords) avec seulement les 5 premiers caractères hexadécimaux du SHA-1 du mot de passe et l'en-tête `Add-Padding` ; les suffixes qu'elle répond sont comparés sur le serveur, si bien que ni le mot de passe ni son hachage complet n'en sortent. Trouvé : `account.passwordPwned`. Si le service échoue ou ne répond pas en 2 secondes, le mot de passe est accepté et c'est noté dans le journal. Les tests hors ligne d'une app peuvent sauter la vérification avec `accountsConfig(db, secret, dev, { breachCheck: false })` ; jamais en production.
- Ces règles s'appliquent à un nouveau mot de passe : à l'inscription, à une réinitialisation, quand on le choisit ou le change. Un mot de passe choisi avant continue de marcher.
- **Hachage** : PBKDF2-SHA256, un sel par compte, le nombre d'itérations gardé avec (100 000, le maximum de Cloudflare Workers). Depuis 1.5.0, le mot de passe passe d'abord par un HMAC sous un **poivre**, une clé tirée de `ACCOUNTS_SECRET` : une copie de la base seule ne permet pas de deviner les mots de passe ; `accounts.pw_ver` dit comment chaque hachage a été fait (NULL : le mot de passe lui-même, 1 : poivré). Les anciens hachages continuent de marcher et sont refaits à la prochaine connexion réussie. Changer `ACCOUNTS_SECRET` briserait tous les mots de passe poivrés : ne jamais le changer.

### Clés d'accès

Une seule clé d'accès connecte à toutes les apps de descaps.ca : son propriétaire (rp.id) est `descaps.ca`, pas une app. `accounts/passkeys.ts` contient les règles, `accounts/passkeySite.ts` où elles marchent, `ui/passkey.ts` le côté du navigateur.

- **Ajoutée depuis « Mon compte »** (10 au plus) : listée avec la date d'ajout et de dernière utilisation, renommée, retirée. Le compte doit avoir une adresse confirmée : perdre toutes ses clés n'enferme donc jamais personne dehors. Un courriel prévient l'adresse principale et la plus ancienne qu'une clé a été ajoutée ; il ne répète pas le nom qu'on lui a donné. Si les courriels du jour sont épuisés, la clé est refusée plutôt qu'ajoutée en silence ; si l'envoi échoue pour une autre raison, elle reste et l'échec est noté dans le journal.
- **Se connecter** : un bouton « Utiliser une clé d'accès », et les suggestions du navigateur dans le champ de l'adresse quand il le peut (conditional UI). Aucune adresse n'est demandée, et chaque refus dit la même chose : rien n'indique si un compte existe. Un navigateur sans clés d'accès ne voit ni l'un ni l'autre.
- **Proposée une seule fois** par compte, après une connexion par code, sur un appareil qui sait vérifier un visage, un doigt ou son code (`accounts.passkey_asked`). Pas à un nouveau compte, ni à un compte qui en a une.
- **Où** : `PASSKEY_ORIGINS`, une liste exacte, sans joker ni pages.dev ; la réponse doit aussi venir de l'adresse même où elle est envoyée. **Une nouvelle app, ou une nouvelle adresse, doit y être ajoutée.** En local (`dev`), elles marchent sur `http://localhost`, peu importe le port, avec le rp.id `localhost` : `127.0.0.1` ne marche pas.
- **Vérifications** : la personne vérifiée, pas seulement présente ; un défi aléatoire, gardé haché, pour un seul but (se connecter, ou ajouter pour un compte), usé par la première réponse, bonne ou mauvaise, et périmé après 10 minutes ; l'identifiant de l'utilisateur ; le compteur de signatures, qui doit monter (une clé synchronisée dit toujours 0). L'attestation n'est ni demandée ni lue. Ces vérifications sont celles de [@simplewebauthn/server](https://simplewebauthn.dev), chargé quand une clé sert.
- **« Me déconnecter de tous mes appareils »** ferme les sessions ouvertes par les clés et garde les clés, comme il garde le mot de passe ; la page le dit. Retirer une clé garde les sessions qu'elle a ouvertes. Un mot de passe changé ne touche pas aux clés. Un mot de passe **réinitialisé** (oublié) les retire toutes, pour qu'une clé ajoutée par un intrus n'y survive pas ; le formulaire le dit avant. Effacer la ligne d'un compte efface ses clés (`ON DELETE CASCADE`).
- **Leur nom** : dans un gestionnaire de mots de passe, une nouvelle clé s'appelle « DesCaps – Connexion », dans la langue de la personne (`account.passkeyLabel`), suivi de l'adresse : dans `rp.name`, `user.name` et `displayName`, car chaque gestionnaire choisit celui qu'il montre. `user.id` ne change jamais. Avant d'en créer une, la page dit ce nom et conseille une nouvelle entrée : 1Password garde une seule clé par entrée. Dans Pissenlit seulement, elle dit aussi que ces clés n'ouvrent pas les catégories verrouillées. « Mon compte » demande au navigateur de donner ce nom aux anciennes clés (`signalCurrentUserDetails` : Chrome, Edge, Safari 26), une fois par navigateur et par nom, et jamais par la fonction d'une extension ; ailleurs, une aide courte dit comment les trouver et les renommer.
- **Dans la liste**, une nouvelle clé porte le nom du gestionnaire qui la garde (son AAGUID, que rien ne prouve) ou, si elle ne peut pas être synchronisée, celui de l'appareil ; jamais celui d'un appareil quand elle peut être sur plusieurs. La page dit si elle est synchronisée juste après sa création seulement : la base ne le garde pas.
- **Les clés propres à une app** (le Jardin secret de Pissenlit) ont l'adresse de l'app comme rp.id : le navigateur ne propose jamais l'une pour l'autre. L'identifiant d'utilisateur commence ici par `signin:`, ce qui les sépare aussi sur localhost.

### Avis de changement

Une adresse ajoutée, retirée ou devenue principale est annoncée par courriel, comme une clé d'accès ajoutée (`accounts/notices.ts`) : à l'adresse principale et à la plus ancienne **telles qu'elles étaient avant le changement**, et à l'adresse retirée. Quelqu'un qui a mis la main sur une session ne peut donc pas être le seul prévenu.

- **Ajouter** une adresse est refusé quand les courriels du jour ne permettent pas de l'annoncer, comme pour une clé.
- **En retirer** une, ou changer la principale, n'est jamais refusé : 6 changements par jour sont annoncés par compte, et au-delà ils sont seulement notés dans le journal. Quand les courriels restants ne suffisent pas pour tout le monde, l'adresse retirée est prévenue en premier. Les refuser permettrait à un intrus d'empêcher la personne de remettre les choses en ordre.
- Un avis n'annule rien : une personne dont toutes les adresses ont été retirées du compte ne peut plus y entrer par elle-même.

### Mon compte : une seule page dans chaque app

« Mon compte » est la même page dans Potluck, Pigeon et Popote, dans l'allure de chaque app : ses adresses (ajouter, confirmer par code, rendre principale, retirer), son mot de passe (le choisir ou le changer, avec l'indice), ses clés d'accès, sa date de naissance (facultative), sa langue, ses images et « Me déconnecter de tous mes appareils ».

- **Serveur** : l'app monte `accountApi(cfg, req, { app, path, body?, domain, imageBase, sendCode, sendNotice? })` sous une de ses routes (p. ex. `/api/account`), quel que soit son routeur ; il rend `null` pour un chemin qui n'est pas le sien. `sendCode(but, à, code)` envoie un code dans le cadre de l'app ; `sendNotice(à, courriel)` fait de même pour un avis (une clé d'accès ajoutée, une adresse changée), qui part sinon en texte simple au nom de l'app. Ses routes et ses réponses sont listées en haut de `accounts/api.ts` ; chaque réponse est la vue de la page (`AccountPageView`). Le routeur de l'app doit accepter un corps d'environ 70 Ko sur `POST …/images` (une image en URL de données) ; les autres routes demandent peu.
- **Page** : `mountAccountPage(élément, { api, lang, classes, request?, notify?, onChange?, onSignedOut? })` (`descaps-common/ui/account`) la dessine et la fait marcher. `classes` donne les classes de l'app (cartes, boutons, champs, indices, erreurs, étiquettes) ; ses propres styles sont en `:where()`, sans spécificité. Ses textes sont ceux de descaps-common (`ui/locales/<langue>.json`, chargés pour la langue utilisée), si bien que chaque app dit la même chose. `onChange(vue)` suit chaque changement : l'app relit ce qu'elle montre elle-même (sa session, l'image de sa barre du haut). `notify(texte, erreur?)` est le toast de l'app ; `erreur` est vrai pour un refus qui n'a pas de ligne d'erreur à lui. Les champs du mot de passe ne sont dans la page qu'après un appui sur « Changer le mot de passe » (ou « Choisir un mot de passe »), pour que les gestionnaires de mots de passe ne proposent pas de les remplir à chaque visite ; le formulaire ouvert, avec ce qui y est tapé, reste quand la page se redessine. Le menu des langues qu'elle montre est un `langPicker` : le gestionnaire `bindLangPickers` de l'app fait ce que fait un choix, comme pour le menu de son en-tête.

### Se connecter : un seul formulaire dans chaque app

Le formulaire de connexion est lui aussi le même dans chaque app, dans son allure : une adresse ; puis son mot de passe si le compte en a un, sinon un code de 6 chiffres (une nouvelle adresse : le code crée le compte, avec un mot de passe facultatif sous l'indice de solidité) ; « Mot de passe oublié » (un code de réinitialisation, un nouveau mot de passe, puis l'étape du mot de passe) ; « Utiliser une autre adresse » ; « Renvoyer le code ». En local, sans clé de courriel, le code rendu par le serveur est affiché. Les champs portent les jetons autocomplete dont les gestionnaires de mots de passe ont besoin (`username`, `current-password`, `new-password`, `one-time-code`) ; une adresse connue se connecte dès que ses six chiffres sont tapés.

- **Serveur** : `signInApi(cfg, req, { path, body?, domain, sendCode, ip?, startSession? })`, monté sous une route (p. ex. `/api/auth`) : `/start`, `/code`, `/password`, `/reset`, `/reset/finish`, `/passkey-start`, `/passkey`, `/signout` (POST). `sendCode(but, à, code, connu)` envoie dans le cadre de l'app ; `startSession` remplace l'ouverture de session par défaut quand une app a besoin de ses propres témoins.
- **Page** : `mountSignIn(élément, { api, routes?, account?, lang, classes, note?, email?, resume?, request?, notify?, onSignedIn, returnTo? })`. Une app qui garde ses propres routes les donne dans `routes` (relatives à `api`, ou absolues). `account` est l'endroit où `accountApi` est monté : avec lui, une clé d'accès est proposée après une connexion par code. `note` est du HTML que l'app a échappé (une invitation, une autre app qui attend) ; `onSignedIn` relit la session et revient en arrière ; `returnTo`, s'il est donné, est où va ensuite le navigateur.
- **Se déconnecter** : `signOut(api, request?)` (`descaps-common/ui/signin`) envoie `{}` en JSON à `${api}/signout`, que le routeur de l'app, qui refuse toute écriture qui n'est pas du JSON (415), laisse donc passer ; il déconnecte ce navigateur de toutes les apps du domaine. Il ne lève jamais d'erreur : il se résout à `true` une fois la session terminée, à `false` si l'appel a échoué (hors ligne, refusé), et l'app oublie le compte et dessine sa page déconnectée dans les deux cas.
- **Étapes** (`ui/signInFlow.ts`, testé seul) : chaque visite commence à l'étape de l'adresse, la dernière adresse préremplie et modifiable ; un redessin (un changement de langue) garde l'étape (`resume`, vrai par défaut tant que la page montre encore le formulaire) ; une étape de code plus vieille qu'un code (10 minutes) recommence ; se connecter oublie l'adresse.

### Gérer le groupe : un seul écran dans chaque app

« Gérer le groupe » est le même écran dans Potluck, Pigeon et Popote, avec l'allure de chaque app, pour les gestionnaires du groupe : le nom du groupe ; ses membres (ajouter, renommer, courriel, gestionnaire, actif, en mémoire, retirer) ; les couples ; les parents responsables ; et les sous-groupes (la table `families`), selon les règles plus haut. Tout membre actif peut l'ouvrir et voit les membres et les sous-groupes sans les adresses ; seuls les gestionnaires changent quoi que ce soit.

- **Serveur** : l'app monte `manageApi(db, req, { app, groupId, path, body?, account?, imageBase?, memberStmts?, added?, changed?, keep?, view? })` sous la même route dans chaque app, `/api/groups/:gid/manage`, quel que soit son routeur ; elle rend `null` pour un chemin qui n'est pas le sien. Routes : `GET ''` (la vue), `POST /name`, `POST /members`, `POST /members/:id`, `POST /members/:id/remove`, `POST /families` ; chaque réponse est la vue de l'écran (`ManageView` : `readGroup` avec l'image de chaque membre dans cette app). Tout changement demande un gestionnaire (`403 group.adminOnly`) ; une personne qui n'est pas membre actif est refusée (`403 group.notMember`). Les crochets sont ce qui reste propre à l'app : `memberStmts` ajoute des requêtes au changement d'un membre (Potluck : les besoins alimentaires), `added` suit un ajout et complète la réponse (Potluck : le courriel d'invitation), `changed` suit un changement (Pigeon : le nom gardé dans les anciens échanges), `keep` dit qu'un membre a un passé propre à l'app et reste inactif quand on le retire (Pigeon : un échange), `view` ajoute à la vue ce qui est propre à l'app (`extra`, sur le groupe ou un membre).
- **Page** : `mountGroupManager(element, { api, lang, classes, request?, notify?, confirm?, onChange?, sections?, memberExtra?, bindMembers?, editorExtra?, addedText? })` (`descaps-common/ui/group`). `classes` sont celles de « Mon compte », plus `row`. L'app ajoute ses propres **sections** après celles en commun (`{ id, html(view), bind(el, ctx) }`, pour les gestionnaires seulement sauf `everyone`), par exemple les catégories de plats de Potluck et la clé Resend du groupe ; du HTML dans la ligne de chaque membre (`memberExtra`, branché par `bindMembers`, par exemple les boutons de lien personnel et d'invitation de Potluck) ; et des champs dans l'éditeur d'un membre (`editorExtra` : `html(membre | null)` et `read(form)`, envoyés avec le changement). Les textes sont ceux de descaps-common (`ui/locales/`, `manage.*`). La logique de l'écran (étiquettes, ce que permet l'éditeur, le changement envoyé, les brouillons des sous-groupes) est dans `ui/groupManageLogic.ts`, testée seule. Les sous-groupes se [mettent en ordre en les glissant](#mettre-une-liste-en-ordre) ; un déplacement ne redessine rien d'autre : ce qu'on est en train de taper reste.

### Date de naissance

Un compte peut avoir une **date de naissance** (`accounts.birth_date`) : facultative, demandée une seule fois pour toutes les apps dans « Mon compte », où elle se change et s'efface en tout temps. Elle est **privée** : elle sert à calculer quelque chose pour sa propriétaire ou son propriétaire (« depuis mes 8 ans »), et personne d'autre ne la reçoit jamais.

- **La lire, côté serveur** : `sessionBirthDate(db, account)`, où `account` est ce que `sessionAccount()` a rendu pour la requête. Elle donne `'AAAA-MM-JJ'`, ou `null` (aucune date, personne de connecté, ou pas encore de colonne). Elle passe par la session ouverte, jamais par l'identifiant d'un compte : on ne peut pas demander celle de quelqu'un d'autre. Ne la répondre qu'à cette personne, ne jamais l'écrire dans un journal, ne jamais la copier dans une table de l'app.
- **C'est un jour, pas un instant** : comparer son année, son mois et son jour ; `new Date('1971-03-09')` lu en heure locale donne la veille en Amérique.
- **La demander** : là où elle devient utile, une ligne avec un lien vers « Mon compte » (`#account` dans les apps), jamais comme condition pour utiliser l'app. Le titre de la section a l'id `ap-h-birth`, pour une app qui veut y défiler une fois `mountAccountPage` terminée.
- **Ce qu'une app montre d'après elle** est son propre choix : un âge à côté d'une année dit l'année de naissance. La date elle-même n'est jamais montrée aux autres.
- Acceptée : un vrai jour, de 1900 à aujourd'hui (aujourd'hui n'importe où sur terre). Elle est effacée avec la ligne du compte.

### Images

Un compte a **jusqu'à 6 images** de la personne (`account_images`). La page fait de chacune un carré de 256 pixels en WebP, à la meilleure qualité sous environ 20 Ko (`resizeImage`) ; un navigateur qui ne sait pas encoder le WebP envoie du JPEG. Le serveur vérifie le type d'après les octets, et la taille (48 Ko au plus).

- La première image est celle **par défaut** ; une autre peut le devenir. Dans chaque app, la personne peut choisir **« l'image utilisée ici »** (`account_app_images`) ; sans choix, l'app montre celle par défaut. Retirer une image ramène à celle par défaut les apps qui l'utilisaient ; retirer celle par défaut fait de la plus ancienne qui reste la nouvelle image par défaut.
- Une image est servie par son identifiant (`serveImage`, sous l'`imageBase` de l'app). L'identifiant est aléatoire et jamais réutilisé : c'est aussi la version de l'image, si bien que son adresse est gardée en cache pour de bon, et qu'une nouvelle image a une nouvelle adresse. L'adresse ne demande pas de session : l'identifiant ne se devine pas et n'est montré qu'aux personnes qui voient la personne dans une app.
- Une app montre les images des gens avec `appImageIds(db, accountIds, app)` ou, pour les membres d'un groupe, `memberImageIds(db, groupId, app)` (le compte d'un membre tel que `MINE` le trouve), et `imageUrl(base, id)`.
- Les photos d'avatar de Potluck (`members.avatar`) peuvent être copiées une fois dans les images des comptes, après la migration 0003 : `scripts/avatars-to-accounts.sql` (chaque photo différente des membres d'un compte, la plus récemment vue d'abord, 6 au plus ; la plus récente devient celle par défaut ; le relancer n'ajoute rien ; `members.avatar` reste tel quel). Rien ne le lance : une personne le fait, avec `npx wrangler d1 execute potluck --remote --file node_modules/descaps-common/scripts/avatars-to-accounts.sql`.

### Courriels des comptes : une seule clé Resend pour descaps

Les codes d'inscription et de connexion, les confirmations d'adresse et les réinitialisations partent avec **une seule clé Resend pour tout descaps.ca**. Les courriels d'un groupe (invitations, annonces) utilisent toujours la clé de ce groupe (`groups.mail_key` de Potluck). La clé et son adresse d'envoi sont gardées **une seule fois, dans la base commune** (`descaps_settings`, ligne `accounts.mail`), chiffrées en AES-GCM avec le secret `ACCOUNTS_SECRET`, que chaque app détient (c'est un secret de chaque app, jamais dans la base). Pigeon et Popote n'ont pas le `CONFIG_KEY` de Potluck : ils ne peuvent pas lire les clés des groupes. Pour enregistrer ou changer la clé (rien n'est envoyé ailleurs, le SQL va à wrangler) :

```bash
ACCOUNTS_SECRET=… RESEND_KEY=re_… MAIL_FROM='descaps <comptes@descaps.ca>' node node_modules/descaps-common/scripts/account-mail.mjs > /tmp/mail.sql
npx wrangler d1 execute potluck --remote --file /tmp/mail.sql && rm /tmp/mail.sql
```

Chaque app donne au courriel son propre cadre et son nom (`accountMail(but, { code, app, host }, langue)` donne le texte, `sendAccountMail` l'envoie). La limite par jour (90) est le compteur `day:app` que Potluck utilise déjà pour sa clé. En local (`dev`), sans clé enregistrée ou avec la clé `simulated`, les courriels sont seulement écrits dans le journal.

## Le sélecteur d'apps

Chaque app met le sélecteur sur son logo, pour tout le monde, connecté ou non : toucher le logo ouvre un menu dont la première entrée est l'accueil de l'app, puis les autres apps (icône, nom, une ligne). `appSwitcher(app, { lang, logo, home?, className?, menuClass? })` (`descaps-common/ui/apps`) en donne le HTML pour un gabarit : `logo` est le logo de l'app en HTML, `home` l'adresse de son accueil (`/` par défaut). `bindAppSwitchers()` fait fonctionner tous les sélecteurs de la page, même redessinés. C'est un bouton de menu WAI-ARIA : Entrée, Espace ou ↓ l'ouvrent sur la première entrée, ↑ sur la dernière, ↓ ↑ Début Fin déplacent, Échap ferme, Tab en sort. Ses mots (`APP_SWITCHER_TEXT`) sont inclus pour les 12 langues. Ses styles sont en `:where()`, sans spécificité ; `--as-bg`, `--as-ink`, `--as-line`, `--as-muted` et `--as-active` colorent le menu. Les apps ne listent plus les autres dans le menu du compte ni sous la page de connexion. Une app hors de la liste (sans connexion partagée, comme Pigment) peut aussi avoir le sélecteur : elle donne son nom et son icône, `appSwitcher({ name, icon }, { … })` ; son menu liste toutes les apps de la liste, et aucune ne la liste.

## Le menu du compte

La barre du haut de chaque app se termine par le même bouton rond (« La fin de la barre du haut », plus bas, dit quand le menu des langues y est aussi) : l'image du compte, ou une silhouette s'il n'y en a pas. Ni « Compte », ni nom, ni adresse courriel dans la barre : l'adresse est une ligne en haut du menu ouvert, au-dessus de « Mon compte », des entrées propres à l'app et de « Me déconnecter ». `accountMenu({ lang, image?, email?, account?, items? })` (`descaps-common/ui/account-menu`) en donne le HTML : `account` est `{ href }` (`#account` par défaut) ou `{ action }`, et `items` les entrées de l'app, `{ label, href }` ou `{ label, action }` ; une action devient le `data-account-action` du bouton, que l'app traite. « Me déconnecter » a `data-signout`. `signInMenu({ lang, href, note? })` est le même bouton pour une personne déconnectée, dans une app qui marche sans compte. `bindAccountMenus()` les fait fonctionner, même redessinés, avec le comportement au clavier du sélecteur (`ui/menuButton.ts`). Ses mots (`ACCOUNT_MENU_TEXT`) sont inclus pour les 12 langues. Le menu prend les couleurs `.as-menu` de l'app ; `--am-size` règle la taille du bouton (38px).

## La fin de la barre du haut

`headerEnd({ lang, account, picker, signIn?, keepLang? })` (`descaps-common/ui/header-end`) décide pour toutes les apps de ce qui termine leur barre du haut, et en donne le HTML, à mettre en dernier dans la barre :

- connecté (`account` : les options d'`accountMenu`), le menu du compte seul : la langue se choisit dans « Mon compte » ;
- déconnecté (`account: null`), le menu des langues (`picker` : les options de `langPicker`), puis le bouton « Me connecter » d'une app qui marche sans compte (`signIn` : les options de `signInMenu`) ;
- tant que l'app ne le sait pas encore (`account: undefined`), rien, plutôt qu'un menu aussitôt remplacé.

Une app sans page « Mon compte » à elle passe `keepLang: true` : son menu des langues reste alors pour une personne connectée.

`bindHeaderEnds(onChoose)` remplace `bindAccountMenus()` et `bindLangPickers(onChoose)` : un seul appel pour les menus de la barre et le menu des langues de « Mon compte », qui aboutissent tous deux à `onChoose(choix)`. Quand « Mon compte » se dessine après un appel, `onChoose` rend la promesse de la page redessinée, pour que le focus revienne à son menu des langues. Sur un téléphone (640px ou moins), la fin de la barre prend l'espace libre qui la précède : le dernier menu est au bord même quand les liens de l'app sont sur leur propre ligne. Un menu seul est un élément de la barre de l'app (sa boîte est en `display: contents`), dont les règles pour `.lp` et `.am` s'appliquent toujours ; deux menus restent côte à côte. Ses styles sont en `:where()`.

## Mettre une liste en ordre

**La règle, dans toutes les apps : on ne met jamais une liste en ordre avec des boutons ↑ / ↓ (ou avant / après) sur ses éléments.** Amener le dernier en haut demanderait un geste par ligne, et les boutons encombrent chaque ligne. On glisse l'élément par sa poignée, ⠿, avec la souris, un doigt ou un stylet ; la poignée est un vrai bouton, pour le clavier et les lecteurs d'écran.

`descaps-common/ui/drag` s'en charge, dans une liste, une grille ou un tableau, avec des éléments de toute hauteur :

```ts
import { enableDrag, handle, onSort } from 'descaps-common/ui/drag';

enableDrag(); // une fois, au démarrage de l'app
html = `<ul data-sort="ideas">${ideas.map(i => `<li data-key="${esc(i.id)}">${handle(lang, i.title)}…</li>`).join('')}</ul>`;
onSort('ideas', async keys => { await api('PUT', '/order', { ids: keys }); });
```

- **La page** : une liste est un élément avec `data-sort`, ses éléments sont ses enfants avec `data-key`, et chacun a une poignée : `handle(lang, name)`, dont le libellé (« Déplacer … ») vient dans les 12 langues, ou `grip(label, name?)`, avec un libellé propre à l'app. `renameHandle(element, lang, name)` le change sur place. Un enfant sans `data-key` n'est pas un élément de la liste. Une liste d'un seul élément n'a pas besoin de poignée.
- **Le nouvel ordre** : `onSort(name, (keys, fullName) => …)` reçoit les clés dans leur nouvel ordre, que la page montre déjà ; `data-sort="items:7"` va à la fonction de `items`, et `fullName` dit quelle liste. Si la fonction rend une promesse, les déplacements suivants l'attendent et seul le dernier ordre est donné : deux enregistrements ne se croisent jamais. Quand un enregistrement est refusé, la fonction le dit et redessine la liste. `onSort` rend de quoi retirer la fonction.
- **Le geste** : l'élément suit le pointeur, les autres font de la place, et la page, ou la boîte qui défile (un dialogue), défile près de ses bords. Échap, ou un geste que le système interrompt, remet tout en place. L'élément tenu n'est jamais retiré de la page : ce qu'on y tape reste.
- **Le clavier** : sur une poignée, ↑ et ↓ déplacent l'élément d'une place (← et → aussi dans une grille), Début et Fin l'amènent à un bout de la liste. Sa nouvelle place est dite aux lecteurs d'écran (« Tente : place 2 sur 5 »), dans la langue de `<html lang>`, et la poignée garde le focus, même si la page est redessinée.
- **L'allure** : `.grip`, `.dragging` (l'élément tenu) et `.sorting` (sa liste) sont à l'app de décorer ; l'allure par défaut est en `:where()`, sans spécificité, et `--drag-bg` colore le fond de l'élément tenu.

Pour que ces boutons ne reviennent pas, les tests de chaque app lisent ses sources avec `orderButtons(paths, { allow? })` (`descaps-common/ui/testing`), qui donne les flèches dans des boutons, dans les deux sens dans un même fichier, et les paires de textes comme `idea.up` et `idea.down` dans les catalogues ; `allow` nomme ce qui est autre chose :

```ts
import { orderButtons } from 'descaps-common/ui/testing';

test('lists are put in order by dragging', () => assert.deepEqual(orderButtons(['src', 'locales']), []));
```

## Apps installables

Les apps s'installent sur un téléphone, une tablette ou un ordinateur (« Sur l'écran d'accueil ») : plein écran, leur propre icône, un démarrage instantané et une page qui s'ouvre encore hors ligne. Ce qu'elles partagent est ici :

- `pwa/build.mjs` (`descaps-common/pwa/build`, du JavaScript simple lancé par le build de l'app) : `buildPwa(dist, app)` écrit dans un `dist/` déjà construit un manifeste d'app web par langue (`manifest.<lang>.webmanifest`, et `manifest.webmanifest` en anglais) avec `display: standalone`, `start_url` et `scope` `/`, les couleurs et les icônes de l'app ; la page hors ligne (`offline.html`, servie à `/offline`, dans la langue du navigateur) ; le service worker (`sw.js`) ; et leurs en-têtes, ajoutés à `_headers`. `app` est `{ id, themeColor, backgroundColor, texts }` ; `textsFromCatalogs(dir, { name, description })` lit le nom et la description dans les catalogues de l'app (une clé, ou le texte lui-même). Le build échoue quand `index.html` n'a pas le lien du manifeste, l'`apple-touch-icon` ou les balises meta d'iOS, ou quand une icône manque. Il écrit aussi dans `index.html` quelle version c'est et quand elle a été construite (`<meta name="pwa-version">`, `<meta name="pwa-built">` ; `app.built`, une Date, pour la fixer) ; la version est celle du contenu : reconstruire le même contenu n'en fait pas une nouvelle.
- `pwa/sw.js`, le service worker : à l'installation, il garde la coquille de l'app (`/`, chaque fichier que charge `index.html`, les morceaux, les icônes, la page hors ligne), demandée sans témoins ; une page de l'app s'ouvre aussitôt à partir d'elle ; les polices Google sont gardées aussi. Il ne garde ni ne sert jamais rien sous `/api`, une requête autre que GET, ou une réponse marquée `private` ou `no-store`, qui varie selon `Cookie`, qui pose un témoin ou qui est redirigée. Sa version est un hachage de tout ce qu'il garde : un déploiement qui en change quoi que ce soit est un nouveau worker, qui s'installe en arrière-plan (en reprenant les fichiers nommés par leur contenu) et attend que tous les onglets soient fermés. Entre-temps, le worker en place donne **la nouvelle version à toute page ouverte ou rechargée**, hors ligne aussi, sans second chargement : l'adresse et son `#…` restent. Les onglets déjà ouverts sont laissés tranquilles : ils ne sont ni rechargés ni confiés à un autre worker, et le worker en place, quel qu'il soit, répond à chaque page avec les fichiers de sa propre version (`/app.js?v=…`, les morceaux), retirés à une ouverture suivante, une fois que chaque page ouverte a dit qu'elle utilise une autre version. Pendant qu'un déploiement de Cloudflare Pages se propage, une adresse peut encore répondre avec le fichier de la version précédente (Pages ignore `?v=…`) : l'installation compare chaque script et chaque feuille de style à l'empreinte du build, vérifie que la page charge les fichiers de cette version, et échoue sinon ; la version en place reste, et le navigateur réessaie à une prochaine visite.
- `ui/pwa.ts` (`descaps-common/ui/pwa`) : `startPwa({ lang, name, classes })` inscrit le worker, affiche une barre discrète « Une nouvelle version est prête · Recharger · Plus tard » quand une version est trouvée pendant que la page est ouverte (jamais un changement en douce ; une page déjà à la nouvelle version n'affiche rien), un avis discret hors ligne, et garde le lien du manifeste et le titre de l'écran d'accueil d'iOS dans la langue de la page (`setLang(lang, name)`). Ses textes sont `ui/pwaLocales/<lang>.json`, tous inclus (ils doivent s'afficher hors ligne) ; ses styles sont des règles `:where()` colorées par `--pwa-bg` et `--pwa-fg`. `appVersion()` est la version de la page, `{ version, built }` (null quand `buildPwa` n'a pas écrit la page), à montrer par une app ; « Mon compte » la montre à sa dernière ligne.
- `scripts/pwa-icons.mjs` : dessine les icônes d'une app à partir de son logo (un dessin de 64×64 sur une couleur) dans `public/icons/` : `icon.svg`, `icon-192.png`, `icon-512.png`, `maskable-512.png` (le dessin dans le cercle sûr) et `apple-touch-icon.png` (180 px, opaque). Il a besoin de Chrome (`CHROME` s'il n'est pas à l'endroit habituel) ; les icônes sont versionnées, donc un build n'en a pas besoin.
- `pwa/testing.mjs` (`descaps-common/pwa/testing`) : `loadServiceWorker(source, { origin, fetch })` lance un `sw.js` construit dans Node contre un faux réseau et une fausse cache, pour les tests des apps (« aucune réponse de `/api` n'est jamais gardée ») ; ses options `windows` et `registration`, avec `fakePeer(version)`, sont les pages ouvertes et le worker qui attend ; `distFetch(dir)` est un réseau qui répond avec un `dist/` construit.

Dans une app : `scripts/pwa.mjs` exporte `icon` et `app` ; `scripts/build.mjs` appelle `buildPwa(out, app)` après le hachage de `app.js` et `style.css` ; `index.html` a, après son `theme-color` :

```html
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Pigeon">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
```

et la page appelle `startPwa` dès que sa langue est connue. Sur iPhone et iPad, une app installée a ses propres témoins, à part de ceux de Safari : la personne s'y connecte une fois (le code par courriel : iOS l'offre au-dessus du clavier, et le formulaire reste à l'étape du code pendant qu'elle passe à Mail et revient).

## Dans une app

Chaque app dépend de ce dépôt comme d'un paquet npm, fixé à une étiquette de version, et importe depuis lui ; aucune app n'en garde de copie :

```json
"dependencies": { "descaps-common": "github:jocgir/descaps-common#v2.0.0" }
```

```ts
import { createGroup, pickLang, Refusal } from 'descaps-common';
```

`npm install` construit le paquet (`prepare` compile `groups/` dans `dist/`). Le schéma de la base des groupes vient avec : `node_modules/descaps-common/schema.sql` est le seul schéma de la base de Potluck, utilisé par Potluck pour la créer et par les tests des deux apps.

Pour publier un changement : le fusionner ici, étiqueter une nouvelle version (`git tag v1.1.0 && git push --tags`), puis changer l'étiquette dans le `package.json` de chaque app. Pour essayer un changement pas encore publié dans une app, lancer `npm link ../descaps-common` dans l'app.

## Les secrets d'une app

Tous les secrets de descaps.ca sont dans un seul élément de 1Password, `Descaps`, dans le coffre `Private` du compte personnel (`my.1password.com` ; `DESCAPS_OP_ACCOUNT` en nomme un autre). `npx descaps-secrets` (`scripts/secrets.mjs`), lancé dans le dossier d'une app, les envoie où il faut. Il lui faut `op`, `gh` et wrangler, connectés.

Chaque champ porte le nom que le code donne à son secret ; les sections sont libres. La commande ne lit que les champs nommés dans `secrets.json`.

| Champ | Pour |
|---|---|
| `ACCOUNTS_SECRET` | toutes les apps qui ont des comptes |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | le déploiement par GitHub Actions |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | les rappels de Pep |

- `init <projet> [--db <app>]` écrit `secrets.json`, à versionner : où prendre chaque secret (`op://Private/Descaps/CHAMP`) et où l'envoyer, jamais une valeur. `--db pigeon` : l'app utilise la base de Pigeon. On y ajoute au besoin d'autres secrets, ceux d'un Worker (`"workers": { "worker/wrangler.toml": { … } }`) et les `[vars]` qui ne sont pas dans `wrangler.example.toml` (`wrangler.vars`).
- `check` dit ce qui manque dans 1Password, Cloudflare et GitHub, et ce qui diffère dans `wrangler.toml`. Il ne compare pas les valeurs : ni Cloudflare ni GitHub ne les redonnent.
- `push` dit ce qu'il enverrait ; `push --yes` l'envoie. Un secret déjà en place n'est jamais remplacé, sauf si on le nomme : `--replace CLOUDFLARE_API_TOKEN`. **Ne jamais remplacer `ACCOUNTS_SECRET` par une autre valeur** (voir [Mots de passe](#mots-de-passe)).
- `local` écrit `.dev.vars`, avec les valeurs de test de `secrets.json`, et `wrangler.toml`, fait de `wrangler.example.toml` ; il garde ceux qui existent, sauf avec `--force`.

Aucune valeur n'est affichée, mise dans une ligne de commande ni écrite sur le disque. Les bases sont données par leur nom (`wrangler.databases`) : leurs identifiants, qui ne sont pas des secrets, viennent de Cloudflare.

## Changements de base

`schema.sql` crée une nouvelle base. `migrations/` contient ce qu'il faut à une base existante, à lancer une fois sur celle de Potluck : `0001-account-lang.sql` (1.2.0) ajoute `accounts.lang` ; `0002-shared-accounts.sql` (1.3.0) ajoute les mots de passe, `account_emails` (rempli avec l'adresse de chaque compte existant, qui compte comme confirmée), `account_codes` et `descaps_settings` ; `0003-account-center.sql` (1.5.0) ajoute `accounts.pw_ver` et `accounts.image_id`, `account_images` et `account_app_images` ; `0004-passkeys.sql` (2.11.0) ajoute `accounts.passkey_asked`, `account_passkeys` et `passkey_challenges` ; `0005-birth-date.sql` (2.16.0) ajoute `accounts.birth_date`. Les migrations ne font qu'ajouter : les apps encore à la version précédente continuent de marcher jusqu'à leur déploiement, et chaque session reste valide.

**Ce dépôt est le propriétaire des tables d'identité** (`accounts`, `account_emails`, `account_codes`, `account_passkeys`, `passkey_challenges`, `account_images`, `account_app_images`, `sessions`, `device_links`, `throttle`, `descaps_settings`) et des tables des groupes : seule une migration d'ici les change, et seul Potluck l'applique, sur sa propre base. Pigeon et Popote ne changent jamais ce schéma (leurs `migrations/` sont pour leurs propres bases). Les tables des groupes (`groups`, `members`, `families`…) gardent leur schéma.

## Tests

```bash
npm test
npm run lint
```

`npm run lint` vérifie le style du code et les erreurs courantes avec [Biome](https://biomejs.dev) (`biome.json`) ; `npm run format` corrige ce qui peut l'être.

Les tests tournent sur une base en mémoire (`node:sqlite`) créée à partir de `schema.sql`. `test/accounts.test.ts` couvre l'inscription et la connexion par code et par mot de passe, les limites, les réinitialisations, les sessions, les adresses, l'appartenance par adresse confirmée et les anciens liens, les invitations, les courriels des comptes (la clé chiffrée, jamais en clair) et les migrations 0002 à 0005 sur une base 1.2.0. `test/birth-date.test.ts` couvre la date de naissance : gardée, changée, effacée, de vrais jours seulement, la migration 0005 et la page avant elle, et le fait que personne d'autre ne la reçoit (chaque route demandée par un gestionnaire du même groupe, un inconnu et une personne déconnectée : aucune réponse, aucun courriel ni journal ne la contient, et aucune requête ne la lit pour un autre compte) ; `test/ui/birthDate.test.ts` couvre sa section de la page. `test/passkeys.test.ts` couvre les clés d'accès à travers les deux gestionnaires, avec un authentificateur logiciel (`test/authenticator.ts`) et des réponses enregistrées de celui de Chrome (`test/fixtures/passkeys.json`) : l'ajout, la connexion, tout ce qui doit être refusé, les limites, le courriel, la proposition, et la migration 0004 sur une base qui a des données ; `test/ui/passkey.test.ts` couvre le côté de la page. `test/account-center.test.ts` couvre les règles des mots de passe, la vérification des mots de passe divulgués (le service simulé : seul le préfixe envoyé, l'en-tête de remplissage, une panne ou un délai dépassé laissent passer le mot de passe), le poivre et la mise à jour des anciens hachages, les images (types, taille, 6 au plus, celle par défaut, le choix de chaque app, les images des membres, l'adresse en cache), « Me déconnecter de tous mes appareils », le gestionnaire de « Mon compte » et le script de copie des avatars. `test/sign-in.test.ts` mène les étapes de la connexion contre `signInApi` : un nouveau compte par code avec son mot de passe, l'étape du mot de passe, « Mot de passe oublié », « Renvoyer », « Utiliser une autre adresse », ce que gardent une nouvelle visite et un redessin, les routes propres aux apps. `test/group-manage.test.ts` couvre « Gérer le groupe » : son gestionnaire (la vue, chaque changement, les crochets de l'app, les routes qui ne sont pas les siennes), ses permissions (gestionnaires seulement ; un membre, une personne étrangère au groupe, une personne déconnectée sont refusés) et la logique de l'écran. `test/ui/accountPage.test.ts` vérifie les catalogues de la page et les mots de l'indice de mot de passe ; `test/ui/accountPassword.test.ts`, dans une page simulée (happy-dom), le formulaire du mot de passe : absent tant qu'on ne le demande pas, annulé, accepté, refusé, gardé quand la page se redessine. `test/pwa.test.mjs` couvre les apps installables : les manifestes, `buildPwa` sur un `dist/` inventé (la coquille tirée d'`index.html`, la version qui change avec n'importe quel fichier, les balises ou icônes manquantes refusées), la page hors ligne, et le service worker lancé contre un faux réseau : la coquille gardée sans témoins, aucune requête `/api` (GET ou non, navigation ou non, avec un témoin de session) jamais gardée ni servie, aucune réponse privée, `no-store`, `Vary: Cookie` ou en erreur gardée, les pages qui s'ouvrent hors ligne à partir de la coquille, une nouvelle version qui attend, reprend les fichiers inchangés, puis retire l'ancienne cache, le fichier d'une autre version refusé pendant qu'un déploiement se propage. `test/ui/pwa.test.ts` vérifie les catalogues de la barre. `test/ui/signOut.test.ts` vérifie ce qu'envoie `signOut()` (`{}` en JSON, qu'accepte un routeur qui refuse les autres écritures) et qu'il ne lève jamais d'erreur. `test/ui/drag.test.ts` couvre les listes mises en ordre, dans une page simulée à la mise en page inventée : le pointeur, Échap, une page redessinée entre-temps, une grille, le clavier, ce qui est dit, un enregistrement à la fois ; `test/ui/groupManage.test.ts`, les sous-groupes déplacés pendant qu'on tape ; `test/ui/orderButtons.test.ts`, la vérification des boutons ↑ / ↓, qui lit aussi les écrans de ce dépôt.

### Passer à 2.18.0

Rien à migrer. Les sous-groupes de « Gérer le groupe » se [mettent maintenant en ordre en les glissant](#mettre-une-liste-en-ordre), sans les boutons ↑ et ↓ : une app qui utilise l'écran n'a rien à changer, mais devrait le regarder une fois, car ses propres styles `.grip`, `.dragging` et `.sorting`, si elle en a, s'y appliquent aussi. La fonction `move` de `descaps-common/ui/group`, qu'aucune app n'utilisait, n'existe plus. Pep, Panier, Potluck, Pigeon et Pissenlit peuvent remplacer leur propre glissement par `descaps-common/ui/drag` ; pour Pep et Panier (`src/ui/drag.ts`), seul l'import change. Chaque app devrait ajouter le test `orderButtons`.

### Passer à 2.17.0

Rien à migrer, et rien à changer dans une app : monter la version, reconstruire et déployer. Recharger (ou ouvrir) une app donne alors la nouvelle version dès que le navigateur l'a, sans la barre « nouvelle version » ; la barre reste pour une version trouvée pendant que la page est ouverte. Cela commence au déploiement **suivant** celui qui apporte la 2.17.0 : jusque-là, le worker en place est l'ancien. Pour revenir à un build d'avant la 2.17.0, publier son code avec la 2.17.0 ou une version suivante plutôt que ce build : un rechargement ne donne pas une version dont le worker ne dit pas laquelle il est, seule la barre le fait. Une version que le navigateur n'a pas encore trouvée demande encore un rechargement de plus, ou la barre. « Mon compte » se termine par la version de la page. L'`index.html` du `dist/` construit a deux balises `<meta>` de plus, dont une avec l'heure du build. Dans un test d'app avec `loadServiceWorker`, un script ou une feuille de style dont le build ne connaît pas le `?v=…` reçoit maintenant sa réponse du worker (des fichiers d'une autre version, sinon du réseau) ; il n'est plus laissé au navigateur.

### Passer à 2.16.0

« Mon compte » a une [date de naissance](#date-de-naissance) facultative et privée.

1. Lancer une fois `migrations/0005-birth-date.sql` sur la base de Potluck (elle ne fait qu'ajouter une colonne vide), de préférence avant de déployer une app en 2.16.0. Dans l'autre ordre, rien ne casse : tant que la colonne n'est pas là, « Mon compte » ne montre pas la section et `sessionBirthDate` rend `null`.
2. Mettre à jour chaque app, dans n'importe quel ordre. Une app sur une version plus ancienne continue de fonctionner et ne lit jamais la date. Le routeur de l'app doit laisser passer `POST …/birth-date` sous sa route du compte.

### Passer à 2.15.0

Rien à migrer, et rien à changer dans une app : montez la version. Les clés d'accès existantes marchent toujours. Celles d'un compte s'appellent maintenant « DesCaps – Connexion · adresse » dans les gestionnaires de mots de passe. Dans « Mon compte », en ajouter une ne demande plus de nom d'abord ; on peut la renommer après. Le test d'une app qui ajoute une clé depuis la page clique `[data-ap=make-passkey]` après `[data-ap=add-passkey]`. `PASSKEY_RP_NAME` n'existe plus (`passkeyLabel(lang)` le remplace), et `finishAddPasskey` renvoie `{ id, synced }`.

### Passer à 2.14.0

Reconstruire et déployer. Le service worker ne garde plus le script, la feuille de style ou la page d'une autre version, reçus pendant qu'un déploiement se propage, et remplace ceux qu'il aurait déjà gardés. Le test d'une app qui installe son `sw.js` construit avec des réponses inventées échoue maintenant (« another version's file ») : répondre avec les fichiers du build, `fetch: distFetch(dir)` (`descaps-common/pwa/testing`). Une page sans service worker n'est pas protégée : seul un fichier unique pour le code et ses styles la protège.

### Passer à 2.13.0

Rien à migrer. Patente (patente.descaps.ca, les tâches de la maison) rejoint les apps qui partagent la connexion : `descapsApps` la liste, son identifiant est `patente`, et les clés d'accès marchent à son adresse. Une app qui passe à 2.13.0 la montre dans son menu.

### Passer à 2.12.0

Aucune nouvelle migration (depuis une version d'avant 2.11.0, lancer d'abord `0004-passkeys.sql` : réinitialiser un mot de passe en a maintenant besoin aussi), et rien à changer dans une app : il suffit de changer la version. Une app qui donne `sendNotice` reçoit les nouveaux avis dans son propre cadre.

- Réinitialiser un mot de passe oublié retire maintenant les clés d'accès du compte.
- Un changement d'adresse est annoncé par courriel. Des tests qui comptent les courriels de « Mon compte », ou qui ajoutent plus de 5 adresses par jour à un compte, peuvent demander un changement.

### Passer à 2.11.0

1. **Avant de déployer une app en 2.11.0**, lancer une fois `migrations/0004-passkeys.sql` sur la base de Potluck (elle ne fait qu'ajouter). Sans elle, « Mon compte » échoue dans une app en 2.11.0, et personne ne peut utiliser une clé d'accès.
2. Mettre chaque app à jour, dans n'importe quel ordre. « Mon compte » et le formulaire de connexion ont alors les clés d'accès sans rien d'autre à faire, si le routeur de l'app laisse passer `/passkey-start` et `/passkey` sous sa route de connexion, et `/passkeys/…` sous celle du compte.
3. Pour proposer une clé d'accès après une connexion par code, donner `account: '/api/account'` à `mountSignIn`.
4. Les deux gestionnaires refusent maintenant (403) une demande qu'un navigateur envoie depuis une autre adresse que celle de l'app, ce qui empêche un autre site de connecter quelqu'un au compte d'un autre. Une app dont les pages appellent sa propre adresse n'a rien à faire.
5. Au choix, donner `sendNotice` à `accountApi` pour que le courriel ait le cadre de l'app.

Aucun changement de Content-Security-Policy n'est nécessaire ; un `Permissions-Policy` ne doit pas couper `publickey-credentials-get` ni `publickey-credentials-create`. L'adresse de l'app doit être dans `PASSKEY_ORIGINS` ; ailleurs (pages.dev), les clés d'accès sont cachées. Une app qui bâtit une `AccountPageView` dans ses tests y ajoute `passkeys`, `passkeysHere` et `maxPasskeys`.

Ensemble s'appelle maintenant Pluriel (pluriel.descaps.ca) dans le menu des apps ; son identifiant reste `ensemble`. Pochette s'ajoute au menu.

### Passer à 2.10.0

Rien à migrer. Dans « Mon compte », les champs du mot de passe ne sont dans la page qu'après un appui sur « Changer le mot de passe » (ou « Choisir un mot de passe ») : les gestionnaires de mots de passe ne proposent plus de les remplir à chaque visite.

### Passer à 2.9.0

Rien à migrer. Pissenlit (pissenlit.descaps.ca, les listes de rêves) rejoint les apps qui partagent la connexion : `descapsApps` la liste, et son identifiant est `pissenlit`. Une app qui passe à 2.9.0 la montre dans son menu.

### Passer à 2.8.0

Rien à migrer. Une app peut maintenant prendre ses secrets dans 1Password avec `npx descaps-secrets` : voir [Les secrets d'une app](#les-secrets-dune-app).

### Passer à 2.7.0

Rien à migrer : une app qui ne change rien reste comme elle est. Pour suivre la règle commune, mettre `headerEnd(...)` en dernier dans la barre du haut à la place de `langPicker(...)` et d'`accountMenu(...)`, et appeler `bindHeaderEnds(onChoose)` une fois à la place de `bindLangPickers(onChoose)` et de `bindAccountMenus()`.

### Passer à 2.6.0

Rien à migrer. Popcorn (popcorn.descaps.ca, les coupons de cinéma partagés en petit groupe) rejoint les apps qui partagent la connexion : `descapsApps` la liste, et son identifiant est `popcorn`. Une app qui passe à 2.6.0 la montre dans son menu. Popcorn elle-même, jusqu'ici une app hors de la liste, doit donner son identifiant (`appSwitcher('popcorn', { … })`) au lieu de `{ name, icon }`, sinon son menu la montre deux fois.

### Passer à 2.4.1

Rien à migrer : reconstruire et déployer. Le service worker ne garde plus une page reçue à la place d'un script (Cloudflare Pages répond `index.html` à un chemin inconnu, par exemple pendant qu'un déploiement se propage), et remplace celle qu'il aurait déjà gardée. Dans le `_headers` de l'app, donner à `/chunks/*` `Cache-Control: no-cache` plutôt que `immutable`, pour qu'aucune autre cache ne la garde non plus.

### Passer à 2.5.0

Rien à migrer. Panier (panier.descaps.ca, la liste de courses) rejoint les apps qui partagent la connexion : `descapsApps` la liste, et son identifiant est `panier`. Une app qui passe à 2.5.0 la montre dans son menu.

### Passer à 2.4.0

Rien à migrer. Remplacer le menu du compte propre à l'app par `accountMenu(...)`, en dernier dans la barre du haut, appeler `bindAccountMenus()` une fois, et retirer l'ancien balisage, ses styles et ses textes.

### Passer à 2.3.0

Rien à migrer. Se déconnecter avec `signOut('/api/auth')` (`descaps-common/ui/signin`) au lieu de l'appel propre à l'app : un POST sans corps JSON est refusé (415) par les routeurs des apps, et la session restait ouverte. Puis oublier le compte et dessiner la page déconnectée, quel que soit le résultat.

### Passer à 2.2.0

Rien à migrer. `appSwitcher()` accepte aussi `{ name, icon }` pour une app hors de la liste.

### Passer à 2.1.0

Rien à migrer. Pour passer les autres apps du menu du compte au logo : dessiner le logo avec `appSwitcher(...)`, appeler `bindAppSwitchers()` une fois, et retirer l'ancienne liste.

### Passer à 2.0.0

Rien à migrer : `events.audience` garde son format. `Audience` est maintenant une union, une sorte par façon d'inviter : `{ kind: 'group', add, remove }`, `{ kind: 'families', families, add, remove }` ou `{ kind: 'people', ids }`. Dans une app :

- `parseAud(s)` devient `readAudience(s)`, qui ne rend jamais `null` : tout le groupe, c'est `wholeGroup()`.
- On écrit avec `storeAudience(a)` (NULL pour tout le groupe), jamais avec `JSON.stringify` d'une `Audience`.
- `normalizeAudience(body)` rend une `Audience` ou `'empty'`, jamais `null`. Elle accepte encore l'ancienne forme `{ all, families, add, remove }` : les pages chargées avant la mise à jour peuvent encore enregistrer.
- `audienceText(a, …)` prend une `Audience` ; il rend toujours `null` pour tout le groupe.

### Passer à 1.9.0

Rien à migrer. Ensemble (ensemble.descaps.ca, le jeu de mots) rejoint les apps qui partagent la connexion : `descapsApps` la liste, et son identifiant `ensemble` sert à « Mon compte » (l'image utilisée dans l'app). Une app qui passe à 1.9.0 la montre dans son menu.
### Passer à 1.8.0

Rien à migrer. Pour rendre une app installable, suivez [Apps installables](#apps-installables) : `scripts/pwa.mjs`, les icônes, les balises dans `index.html`, `buildPwa` dans le build et `startPwa` dans la page. Les apps qui s'en passent ne changent pas.
### Passer à 1.7.0

Aucune migration : « Gérer le groupe » utilise les tables telles quelles. Chaque app monte `manageApi` sous `/api/groups/:gid/manage` et l'écran, et retire sa propre copie. Les apps peuvent être déployées dans n'importe quel ordre ; tant qu'une ne l'est pas, elle garde son propre écran, sur les mêmes données et règles.

### Passer à 1.5.0

1. Lancer `migrations/0003-account-center.sql` sur la base de Potluck (elle ne fait qu'ajouter).
2. Déployer Potluck, Pigeon et Popote l'un juste après l'autre. Tant que les trois ne sont pas en 1.5.0, un mot de passe choisi ou mis à jour dans une app en 1.5.0 est poivré, et une app encore en 1.4.x le refuse (elle croit à un mauvais mot de passe).
3. Au besoin, une fois Potluck déployé, copier ses photos d'avatar dans les images des comptes (`scripts/avatars-to-accounts.sql`, plus haut).

## Licence

[AGPL-3.0](LICENSE).
