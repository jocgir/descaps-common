# descaps-common

*Français : [LISEZMOI.md](LISEZMOI.md)*

The code shared by the apps of descaps.ca ([Potluck](https://github.com/jocgir/potluck), [Pigeon](https://github.com/jocgir/pigeon), [Popote](https://github.com/jocgir/popote), [Pep](https://github.com/jocgir/pep)): **accounts** (see [Accounts](#accounts)) and **groups**. A group, its members, couples, responsible parents and families are the same in every app. They are created and edited in either app, under the same rules:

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
- `groups/manageApi.ts`: the « Manage the group » handler every app mounts;
- `groups/types.ts`, `groups/utils.ts`; `groups/index.ts` exports the group code;
- `accounts/`: the shared accounts: sessions (`session.ts`), sign-up, sign-in, passwords and addresses (`accounts.ts`), what a new password must be (`passwordRules.ts`) and the breached-password check (`pwned.ts`), images (`images.ts`), passkeys (`passkeys.ts`), the « My account » handler (`api.ts`) and the sign-in handler (`signInApi.ts`), emailed codes and their limits (`codes.ts`), membership by confirmed address and invitations (`membership.ts`), account emails (`mail.ts`), hashing and encryption (`crypto.ts`); their texts are in `groups/locales/` (`account.*`, `mail.*`);
- `apps/`: the apps that share sign-in (Potluck, Pigeon, Popote, Panier, Pep, Pluriel (id `ensemble`), Popcorn, Pissenlit, Pochette, Patente) for an app switcher: `descapsApps(lang, current)` gives each one's name, address, inline SVG icon and one-line description (`apps/locales/<lang>.json`); import it from `descaps-common/apps`, which has no server code. `ui/appSwitcher.ts` (`descaps-common/ui/apps`) puts them on the app's logo: see [The app switcher](#the-app-switcher);
- `scripts/account-mail.mjs`: prints the SQL that saves the descaps-wide Resend key, encrypted; `scripts/avatars-to-accounts.sql`: copies Potluck's photo avatars into the accounts' images, once;
- `i18n/`: the one i18n runtime of the apps (below); `index.ts` exports everything;
- `pwa/` and `ui/pwa.ts`: what makes the apps installable (manifests, service worker, the « new version » bar), and `scripts/pwa-icons.mjs` for their icons; see [Installable apps](#installable-apps);
- `ui/`: the language menu of the pages, with its flags (`descaps-common/ui`, below), « My account », the same page in every app, with the password hint (`descaps-common/ui/account`, see [My account](#my-account-one-page-in-every-app)), the sign-in form (`descaps-common/ui/signin`, see [Signing in](#signing-in-one-form-in-every-app)), « Manage the group » (`descaps-common/ui/group`, see [Manage the group](#manage-the-group-one-screen-in-every-app)), and lists put in order by dragging (`descaps-common/ui/drag`, see [Putting a list in order](#putting-a-list-in-order)); their texts are in `ui/locales/`.

Code, comments and names are in English; only LISEZMOI.md is in French.

## Languages

The apps are multilingual: no sentence lives in the code, only a message key. The sentences are JSON catalogs, one file per language (`locales/<lang>.json`), in ICU MessageFormat (`{name}`, `{n, plural, one {# person} other {# people}}`, `{x, select, …}`). The languages are French (the source: catalogs are written in French first), English, Spanish, Portuguese, German, Italian, Chinese, Japanese, Russian, Korean, Hindi and Haitian Creole (`LANGS`, `LANG_NAMES`). Haitian Creole's dates and numbers follow Haiti's French (`fr-HT`), as Intl has little data for it. Languages written right to left (Arabic, Hebrew, Urdu) would also need the pages' layout to follow `dir`.

`i18n/` is the one i18n runtime of every app, server and pages alike (`descaps-common/i18n` for a page):

- `pickLang(req)` and `pageLang(cookie, navigator.languages)` choose the language: the `lang` cookie first (`langCookie(lang, domain)` sets it for the whole domain), then the person's choice kept on their account (`accountLang(db, id)`, saved by `setAccountLang`; it follows them to another device and app), then the browser's languages, else English;
- `createI18n(catalogs)` gives `t(lang, key, params)`, falling back to English, then French, when a catalog lacks a key; a key's type comes from the French catalog, so a wrong key does not typecheck;
- `formatDate`, `formatNumber`, `formatMoney`, `formatPercent`, `formatList` format through `Intl`;
- `checkCatalogs(catalogs)` (`descaps-common/i18n/check`) lists what a set of catalogs lacks: a key missing in a language, a key unknown in French, invalid ICU, other arguments than in French. Each repository's tests call it on its own catalogs.

To add a language: add it to `LANGS`, `LANG_NAMES` and the locales in `i18n/index.ts`, give it a flag in `ui/flags.ts` (`FLAG_OF`), then add its catalog here and in each app; the tests say what is missing.

### The language menu

`descaps-common/ui` is the language menu every app shows: one row per language, with a small flag and its name in itself. Flag emoji do not render on Windows, so the flags are inline SVG (`ui/flags.ts`), 3:2, from the [country-flag-icons](https://www.npmjs.com/package/country-flag-icons) package (MIT; only the flags used are imported); Québec's, which it lacks, is drawn there. They are decorative (`aria-hidden`), 22 pixels wide, with rounded corners and a faint outline. A native `<select>` cannot show an image, so the menu is a custom dropdown with the semantics of a select-only combobox (WAI-ARIA) whose popup is a tree: a button that keeps the focus, and one row per language. A language offered in several regions (below) has a › that opens its regions under it; choosing its row takes its default region (the current one, else the browser's, else the language's own). ↓ ↑ Home End PageUp PageDown move, → opens a language's regions then enters them, ← goes back and closes them, Enter or Space choose, Escape closes, typing letters jumps to a language; a tap works the same on a phone, the › being its own target. Nested flyout menus were set aside: they work badly with a finger or a keyboard.

- `langPicker(choice, { label, name?, className?, langs?, align? })` returns the menu's HTML for a template; `label` is its accessible name in the page's language;
- `bindLangPickers(onChoose)` makes every menu of the page work, once, even after it is drawn again; the app decides what a choice does (its cookie, the account's language) in `onChoose(choice)`. After a redraw, the focus goes back to the menu of the same `name`;
- the styles come with `bindLangPickers` and have no specificity (`:where`), so the app's CSS wins; `--lp-bg`, `--lp-ink`, `--lp-line` and `--lp-active` colour the list, which otherwise follows the page's light or dark scheme;
- `langFlag(lang)` and `flagSvg(flag)` give a flag alone.

A language is spoken in several countries; `FLAG_OF` picks each flag: French shows Québec's flag, English Canada's, Spanish Spain's, Portuguese Brazil's (its locale is pt-BR), each other language its country's, and each regional choice its region's (France, United States, United Kingdom, Mexico, Portugal).

### Regional choices

Some languages are offered in several regions: French in Canada (`fr`) and France (`fr-FR`), English in Canada (`en`), the United States (`en-US`) and the United Kingdom (`en-GB`), Spanish in Spain (`es`) and Mexico (`es-MX`), Portuguese in Brazil (`pt`) and Portugal (`pt-PT`). A regional choice (`VARIANTS`, `LangChoice`, all of them in menu order in `LANG_CHOICES`, named by `CHOICE_NAMES`) has the catalogs of its language (`langOf('fr-FR')` is `fr`) and its own locale for dates, numbers and money (in France: day/month/year rather than year-month-day, 40 $CA rather than 40 $). The `lang` cookie holds the choice; `pageChoice(cookie, navigator.languages, accountLang)` reads it for a page (a browser set to en-GB gets it too, with no choice made), and `t`, `formatDate`, `formatMoney`… accept it. Everything that needs only a language reads the base: `langFromCookie`, `pickLang`, `pageLang` give `fr` for `fr-FR`, and an account keeps the language, not the region (an app sends `langOf(choice)` to it), so the region follows the person across the apps of the domain through the cookie, but not to another device.

A refusal is thrown as `Refusal(status, key, params)` by `refuse(status, key, params?)`; each app returns it as JSON with `refusal.text(lang)`. Guest-list labels (`audienceText(audience, families, lang)`) and the default dish categories of a new group (`defaultCategories(lang)`, used by `createGroup(db, account, body, lang)` and `newGroupStmts({ …, lang })`) follow the language too.

## Accounts

One account for every app of descaps.ca, served by each app itself (its own pages, its own look) with this code:

- **Anyone signs up** with an email address: a 6-digit code is emailed to it, and entering it creates the account, the address confirmed. At that step the person chooses a password (see [Passwords](#passwords)), or keeps signing in by emailed code.
- **Once an account has a password**, it signs in with it on every device, and no sign-in code is sent to it any more (`startSignIn` answers `{ method: 'password' }`). A forgotten password is replaced with a reset code: it only lets the person choose a new password, never signs them in, and ends the account's sessions. A signed-in account may set or change its password (the current one is asked); its other sessions end.
- **More addresses**: an account adds an address, which counts only once confirmed by the code sent to it (`account_emails` holds confirmed addresses only). An address belongs to one account. Any confirmed address signs in; the primary one (`accounts.email`) is used for new groups and cannot be removed.
- **Groups**: signing in never makes anyone a member. An account belongs to a group only when one of its confirmed addresses is the email of an active member of that group (`MINE`, `accountGroupIds`). Older ties made by a personal link (`members.account_id`) still count for a member with no email, or for an account with no address at all; when such an account confirms an address, its members without an email get it, and from then on it belongs by address (`needsEmail` tells an app to ask for one). No new tie of this kind is made.
- **Invitations**: an organizer's personal link (`members.link_hash`) is a first-access invitation. `invitation(db, token)` shows what it invites to; once signed in (or signed up), `acceptInvitation` writes the person's own confirmed address on the member and uses the link up.
- **Creating a group** needs a signed-in account with a confirmed address (`createGroup`, `needConfirmedEmail`).
- **Passkeys**: an account may also sign in with a face, a fingerprint, a device's code or a security key, without giving an address (see [Passkeys](#passkeys)). Codes and passwords stay the way back in.
- **Sessions**: the `pl_session` cookie (HttpOnly, Secure, SameSite=Lax, for the whole domain on descaps.ca), 180 days after the last visit, extended once a day. The database keeps its SHA-256 only. `sessionAccount`, `openSession`, `closeSession`, `sessionCookies`.
- **Signing out**: `signOut(db, req, domain)` is the handler every app serves (POST). It deletes this browser's session rows and removes the cookie for the whole domain and for the host, so the person is signed out of every app and can sign in with another account. « Sign out of all my devices » (`signOutEverywhere(db, req, domain)`, on « My account ») deletes every session of the account, on every device, this one included; its passkeys stay.
- **Limits**: 30 seconds between two codes for an address, 6 codes an hour per address, 15 per IP address, 5 tries per code, 10 minutes per code; 10 wrong passwords per address and 30 per IP address in 15 minutes, and 10 wrong current passwords per account when changing it; 30 wrong passkeys and 100 passkey requests per IP address in 15 minutes, 20 requests to add one an hour and 5 added a day per account; 5 addresses added a day per account; 40 notices a day (passkeys and addresses) for everyone. Each try is counted before it is checked, in one statement, so the limits hold for requests sent at the same time. Codes are stored as an HMAC under `ACCOUNTS_SECRET`; passwords as below.

Each function takes `accountsConfig(db, ACCOUNTS_SECRET, dev)` and throws a `Refusal` whose text the app shows in the person's language.

### Passwords

- **12 characters at least**, 200 at most, every character allowed (spaces, accents, emoji), and no composition rule: a few unrelated words make a good one. The person sees it as they type: `bindPasswordHint(input, { lang, emails })` (`descaps-common/ui/account`) shows a bar in five steps and a word under the field, from the server's own rules (`passwordRules.ts`, small, without a dictionary).
- **Not obvious**: once the person's addresses and their local parts, the apps' names (descaps, Potluck, Pigeon, Popote), a few very common words (password, motdepasse, azerty…), years and runs (abcd, 4321, qwerty, aaaa) are taken out, at least 5 characters must remain (`obviousPassword`), else `account.passwordObvious`.
- **Not breached**: `pwned.ts` asks [Have I Been Pwned](https://haveibeenpwned.com/API/v3#PwnedPasswords)'s range API with only the first 5 hex characters of the password's SHA-1 and the `Add-Padding` header; the suffixes it answers are compared on the server, so neither the password nor its full hash leave it. Found: `account.passwordPwned`. If the service fails or does not answer within 2 seconds, the password is accepted and that is logged. An app's offline tests can skip the check with `accountsConfig(db, secret, dev, { breachCheck: false })`; never in production.
- These rules apply to a new password: at sign-up, at a reset, when it is set or changed. A password set before keeps working.
- **Hashing**: PBKDF2-SHA256, a salt per account, the iteration count stored with it (100,000, Cloudflare Workers' maximum). Since 1.5.0 the password is first HMAC'd under a **pepper**, a key derived from `ACCOUNTS_SECRET`, so a copy of the database alone does not allow guessing passwords; `accounts.pw_ver` says how each hash was made (NULL: the password itself, 1: peppered). Older hashes keep working and are made again at the next successful sign-in. Changing `ACCOUNTS_SECRET` would break every peppered password: never change it.

### Passkeys

One passkey signs in to every app of descaps.ca: its owner (rp.id) is `descaps.ca`, not an app. `accounts/passkeys.ts` holds the rules, `accounts/passkeySite.ts` where they work, `ui/passkey.ts` the browser's side.

- **Added from « My account »** (10 at most): listed with when it was added and last used, renamed, removed. The account needs a confirmed address, so losing every passkey never locks anyone out. An email tells the primary address and the oldest one that one was added; it does not repeat the name given to it. If the day's emails have run out, the passkey is refused rather than added in silence; if sending fails for another reason, it stays and the failure is logged.
- **Signing in**: a « Use a passkey » button, and the browser's suggestions in the address field where it can (conditional UI). No address is asked for, and every refusal says the same thing, so nothing tells whether an account exists. A browser without passkeys sees neither.
- **Offered once** per account, after a sign-in by code, on a device that can check a face, a finger or its code (`accounts.passkey_asked`). Not to a new account, nor to one that has a passkey.
- **Where**: `PASSKEY_ORIGINS`, an exact list, with no wildcard and no pages.dev; the answer must also come from the very address it is posted to. **A new app, or a new address, must be added to the list.** A local run (`dev`) works on `http://localhost`, any port, with rp.id `localhost`: `127.0.0.1` does not work.
- **Checks**: the person verified, not only present; a random challenge, kept hashed, for one purpose (signing in, or adding for one account), used up by the first answer, right or wrong, and gone after 10 minutes; the user handle; the signature counter, which must grow (a synced passkey always says 0). Attestation is neither asked for nor read. The checks are [@simplewebauthn/server](https://simplewebauthn.dev)'s, loaded when a passkey is used.
- **« Sign out of all my devices »** ends the sessions passkeys opened and keeps the passkeys, as it keeps the password; the page says so. Removing a passkey keeps the sessions it opened. A changed password leaves passkeys alone. A **reset** one (forgotten password) removes them all, so that one an intruder added does not outlive it; the form says so before. Deleting an account's row deletes its passkeys (`ON DELETE CASCADE`).
- **Their names**: a new passkey is « DesCaps – Sign-in » in a password manager, in the person's language (`account.passkeyLabel`), then the address: in `rp.name`, `user.name` and `displayName` alike, since managers differ on the one they show. `user.id` never changes. Before one is made, the page says that name and advises a new entry: 1Password keeps one passkey per entry. In Pissenlit only, it also says that these passkeys do not open the locked categories. « My account » asks the browser to give older passkeys this name (`signalCurrentUserDetails`: Chrome, Edge, Safari 26), once per browser and name, and never through an extension's own function; elsewhere, a short help says how to find and rename them.
- **In the list**, a new passkey is called after the manager that keeps it (its AAGUID, which nothing proves) or, if it cannot be synced, after the device; never after a device when it may be on several. Whether it is synced is said right after it is made only: the database does not keep it.
- **An app's own passkeys** (Pissenlit's garden) have the app's address as rp.id: browsers never offer one for the other. The user handle here starts with `signin:`, which keeps them apart on localhost too.

### Notices of a change

An address added, removed or made primary is told by email, like an added passkey (`accounts/notices.ts`): to the primary address and the oldest one **as they were before the change**, and to a removed address. Whoever got hold of a session cannot make themselves the only one told.

- **Adding** an address is refused when the day's emails could not tell of it, as for a passkey.
- **Removing** one, or changing the primary one, is never refused: 6 such changes a day are told per account, and past that they are only logged. When the emails left do not reach everyone, the removed address is told first. Refusing them would let an intruder keep the owner from putting things right.
- A notice does not undo anything: someone who loses every address of theirs from the account can no longer get in by themselves.

### My account: one page in every app

« My account » is the same page in Potluck, Pigeon and Popote, in each app's own look: its addresses (add, confirm by code, make primary, remove), its password (set or change, with the hint), its passkeys, its date of birth (optional), its language, its images and « Sign out of all my devices ».

- **Server**: the app mounts `accountApi(cfg, req, { app, path, body?, domain, imageBase, sendCode, sendNotice? })` under one of its routes (e.g. `/api/account`), whatever its router; it returns `null` for a path that is not its own. `sendCode(purpose, to, code)` emails a code in the app's frame; `sendNotice(to, mail)` does the same for a notice (a passkey was added, an address changed), which otherwise goes out as plain text under the app's name. Its routes and answers are listed at the top of `accounts/api.ts`; every answer is the page's view (`AccountPageView`). The app's router must accept a body of about 70 KB on `POST …/images` (an image as a data URL); other routes need little.
- **Page**: `mountAccountPage(element, { api, lang, classes, request?, notify?, onChange?, onSignedOut? })` (`descaps-common/ui/account`) draws it and makes it work. `classes` gives the app's own classes (cards, buttons, fields, hints, errors, tags); its own styles are `:where()`, of no specificity. Its texts are descaps-common's (`ui/locales/<lang>.json`, loaded for the language used), so every app says the same thing. `onChange(view)` runs after every change: the app reads again what it shows itself (its session, its top bar's image). `notify(text, error?)` is the app's toast; `error` is true for a refusal that has no error line of its own. The password fields are in the page only after « Change password » (or « Choose a password ») is pressed, so password managers do not offer to fill them at every visit; the open form, with what is typed in it, stays through the page's redraws. The language menu in it is a `langPicker`: the app's `bindLangPickers` handler does what a choice does, as for its header menu.

### Signing in: one form in every app

The sign-in form is also the same in every app, in its own look: an address; then its password when the account has one, else a 6-digit code (a new address: the code creates the account, with an optional password under the strength hint); « Forgot password » (a reset code, then a new password, then the password step); « Use another address »; « Send the code again ». Locally, without a mail key, the code the server gives back is shown. The fields carry the autocomplete tokens password managers need (`username`, `current-password`, `new-password`, `one-time-code`); a known address signs in as soon as its six digits are typed.

- **Server**: `signInApi(cfg, req, { path, body?, domain, sendCode, ip?, startSession? })`, mounted under one route (e.g. `/api/auth`): `/start`, `/code`, `/password`, `/reset`, `/reset/finish`, `/passkey-start`, `/passkey`, `/signout` (POST). `sendCode(purpose, to, code, known)` emails in the app's frame; `startSession` replaces the default session opening when an app needs its own cookies.
- **Page**: `mountSignIn(element, { api, routes?, account?, lang, classes, note?, email?, resume?, request?, notify?, onSignedIn, returnTo? })`. An app that keeps its own routes gives them in `routes` (relative to `api`, or absolute). `account` is where `accountApi` is mounted: with it, a passkey is offered after a sign-in by code. `note` is HTML the app has escaped (an invitation, another app waiting); `onSignedIn` reads the session again and goes back; `returnTo`, if given, is where the browser goes then.
- **Signing out**: `signOut(api, request?)` (`descaps-common/ui/signin`) posts `{}` as JSON to `${api}/signout`, so the app's router, which refuses any write that is not JSON (415), lets it through; it signs this browser out of every app of the domain. It never throws: it resolves to `true` once the session is over, `false` when the call failed (offline, refused), and the app forgets the account and draws its signed-out page either way.
- **Steps** (`ui/signInFlow.ts`, tested alone): each visit starts at the address step, the last address prefilled and editable; a redraw (a change of language) keeps the step (`resume`, by default true while the page still shows the form); a code step older than a code (10 minutes) starts over; signing in forgets the address.

### Manage the group: one screen in every app

« Manage the group » is the same screen in Potluck, Pigeon and Popote, in each app's own look, for the group's managers: the group's name; its members (add, rename, email, manager, active, in memory, remove); couples; responsible parents; and sub-groups (« sous-groupes », the `families` table), with the rules above. Any active member may open it and sees the members and sub-groups without addresses; only managers change anything.

- **Server**: the app mounts `manageApi(db, req, { app, groupId, path, body?, account?, imageBase?, memberStmts?, added?, changed?, keep?, view? })` under the same route in every app, `/api/groups/:gid/manage`, whatever its router; it returns `null` for a path that is not its own. Routes: `GET ''` (the view), `POST /name`, `POST /members`, `POST /members/:id`, `POST /members/:id/remove`, `POST /families`; every answer is the screen's view (`ManageView`: `readGroup` with each member's image in this app). Every change needs a manager (`403 group.adminOnly`); someone who is not an active member is refused (`403 group.notMember`). The hooks are what stays the app's own: `memberStmts` adds statements to a member's change (Potluck: dietary needs), `added` runs after an addition and adds to the answer (Potluck: the invitation email), `changed` runs after a change (Pigeon: the name kept in past exchanges), `keep` says a member has a past of the app's own and stays inactive when removed (Pigeon: an exchange), `view` adds the app's own to the view (`extra`, on the group or a member).
- **Page**: `mountGroupManager(element, { api, lang, classes, request?, notify?, confirm?, onChange?, sections?, memberExtra?, bindMembers?, editorExtra?, addedText? })` (`descaps-common/ui/group`). `classes` are « My account »'s, plus `row`. The app adds its own **sections** after the shared ones (`{ id, html(view), bind(el, ctx) }`, managers only unless `everyone`), e.g. Potluck's dish categories and the group's Resend key; HTML in each member's row (`memberExtra`, bound by `bindMembers`, e.g. Potluck's personal link and invitation buttons); and fields in a member's editor (`editorExtra`: `html(member | null)` and `read(form)`, sent with the change). The texts are descaps-common's (`ui/locales/`, `manage.*`). The screen's logic (tags, what the editor allows, the change sent, the sub-groups' drafts) is `ui/groupManageLogic.ts`, tested alone. The sub-groups are [put in order by dragging](#putting-a-list-in-order); a move draws nothing else again, so what is being typed stays.

### Date of birth

An account may have a **date of birth** (`accounts.birth_date`): optional, asked once for every app on « My account », changed or erased there at any time. It is **private**: it serves to work something out for its owner (« since I was 8 »), and nobody else ever receives it.

- **Reading it, on the server**: `sessionBirthDate(db, account)`, where `account` is what `sessionAccount()` returned for the request. It gives `'YYYY-MM-DD'`, or `null` (none given, nobody signed in, or no column yet). It goes by the open session, never by an account's id: there is no way to ask for somebody else's. Answer it to that person only, never log it, never copy it into an app's own table.
- **It is a day, not a moment**: compare its year, month and day; `new Date('1971-03-09')` read in local time is the day before in America.
- **Asking for it**: where it becomes useful, one line with a link to « My account » (`#account` in the apps), never a condition to use the app. The section's title has the id `ap-h-birth`, for an app that wants to scroll to it once `mountAccountPage` is done.
- **What an app shows from it** is its own choice: an age beside a year tells the year of birth. The date itself is never shown to others.
- Accepted: a real day, from 1900 to today (today anywhere on earth). It is erased with the account's row.

### Images

An account has **up to 6 images** of the person (`account_images`). The page makes each one a 256-pixel square in WebP, at the best quality under about 20 KB (`resizeImage`); a browser that cannot encode WebP sends JPEG. The server checks the type from the bytes and the size (48 KB at most).

- The first image is the **default**; another can be made the default. In each app the person may pick **« the image used here »** (`account_app_images`); without a choice, the app shows the default. Removing an image sends the apps that used it back to the default; removing the default makes the oldest image left the default.
- An image is served by its id (`serveImage`, under the app's `imageBase`). The id is random and never reused, so it is also the image's version: its address is cached for good, and a new image is a new address. The address needs no session: the id cannot be guessed and is only shown to the people who see the person in an app.
- An app shows people's images with `appImageIds(db, accountIds, app)` or, for a group's members, `memberImageIds(db, groupId, app)` (a member's account as `MINE` finds it), and `imageUrl(base, id)`.
- Potluck's photo avatars (`members.avatar`) can be copied into the accounts' images once, after migration 0003: `scripts/avatars-to-accounts.sql` (each distinct photo of an account's members, most recently seen first, 6 at most; the most recent becomes the default; running it again adds nothing; `members.avatar` is left as it is). Nothing runs it: an operator does, with `npx wrangler d1 execute potluck --remote --file node_modules/descaps-common/scripts/avatars-to-accounts.sql`.

### Account emails: one descaps-wide Resend key

Sign-up and sign-in codes, address confirmations and password resets go out with **one Resend key for all of descaps.ca**. A group's own emails (invitations, announcements) still use that group's key (Potluck's `groups.mail_key`). The key and its sender address are saved **once, in the shared database** (`descaps_settings`, row `accounts.mail`), encrypted with AES-GCM under the `ACCOUNTS_SECRET` secret, which every app holds (it is a secret of each app, never in the database). Pigeon and Popote do not hold Potluck's `CONFIG_KEY`, so they cannot read the groups' keys. To save or change the key (nothing is sent anywhere, the SQL goes to wrangler):

```bash
ACCOUNTS_SECRET=… RESEND_KEY=re_… MAIL_FROM='descaps <comptes@descaps.ca>' node node_modules/descaps-common/scripts/account-mail.mjs > /tmp/mail.sql
npx wrangler d1 execute potluck --remote --file /tmp/mail.sql && rm /tmp/mail.sql
```

Each app gives the email its own frame and name (`accountMail(purpose, { code, app, host }, lang)` gives the text, `sendAccountMail` sends it). The daily cap (90) is the `day:app` counter Potluck already uses for its key. Locally (`dev`), without a saved key or with the key `simulated`, emails are only logged.

## The app switcher

Every app puts the switcher on its logo, for everyone, signed in or not: a tap on the logo opens a menu whose first entry is the app's own home, then the other apps (icon, name, one line). `appSwitcher(app, { lang, logo, home?, className?, menuClass? })` (`descaps-common/ui/apps`) returns its HTML for a template: `logo` is the app's own logo as HTML, `home` its home's address (default `/`). `bindAppSwitchers()` makes every switcher of the page work, once drawn again too. It is a WAI-ARIA menu button: Enter, Space or ↓ open it on the first entry, ↑ on the last, ↓ ↑ Home End move, Escape closes, Tab leaves. Its words (`APP_SWITCHER_TEXT`) are bundled for the 12 languages. Its styles are `:where()`, of no specificity; `--as-bg`, `--as-ink`, `--as-line`, `--as-muted` and `--as-active` colour the menu. The apps no longer list the others in the account menu or under the sign-in page. An app outside the list (without shared sign-in, such as Pigment) can have the switcher too: it passes its own name and icon, `appSwitcher({ name, icon }, { … })`; its menu lists every app of the list, and none of them lists it.

## The account menu

The top bar of every app ends with the same round button (« The end of the top bar », below, decides when the language menu is there too): the account's image, or a silhouette without one. No « Account », no name and no email address in the bar: the address is a line at the top of the open menu, above « My account », the app's own entries and « Sign out ». `accountMenu({ lang, image?, email?, account?, items? })` (`descaps-common/ui/account-menu`) returns its HTML: `account` is `{ href }` (default `#account`) or `{ action }`, and `items` the app's entries, `{ label, href }` or `{ label, action }`; an action becomes the button's `data-account-action`, for the app to handle. « Sign out » has `data-signout`. `signInMenu({ lang, href, note? })` is the same button for someone signed out, in an app that works without an account. `bindAccountMenus()` makes them work, once drawn again too, with the switcher's keyboard behaviour (`ui/menuButton.ts`). Its words (`ACCOUNT_MENU_TEXT`) are bundled for the 12 languages. The menu takes the app's `.as-menu` colours; `--am-size` sets the button's size (38px).

## The end of the top bar

`headerEnd({ lang, account, picker, signIn?, keepLang? })` (`descaps-common/ui/header-end`) decides for every app what ends its top bar, and returns its HTML, last in the bar:

- signed in (`account`: `accountMenu`'s options), the account menu alone: the language is chosen on « My account »;
- signed out (`account: null`), the language menu (`picker`: `langPicker`'s options), then the « Sign in » button of an app that works without an account (`signIn`: `signInMenu`'s options);
- while the app does not know yet (`account: undefined`), nothing, rather than a menu replaced at once.

An app without a « My account » page of its own passes `keepLang: true`: its language menu then stays for someone signed in.

`bindHeaderEnds(onChoose)` replaces `bindAccountMenus()` and `bindLangPickers(onChoose)`: one call for the bar's menus and « My account »'s language menu, both of which end in `onChoose(choice)`. When « My account » is drawn after a call, `onChoose` returns the promise of the page drawn again, so that the focus goes back to its language menu. On a phone (640px or less), the bar's end takes the free space before it, so the last menu is at the edge even when the app's links are on their own line. A menu alone is an item of the app's bar (its box is `display: contents`), whose rules for `.lp` and `.am` still apply; two menus stay side by side. Its styles are `:where()`.

## Putting a list in order

**The rule, in every app: a list is never put in order with ↑ / ↓ (or before / after) buttons on its items.** Bringing the last one to the top would take a tap per row, and the buttons crowd every line. One drags the item by its handle, ⠿, with a mouse, a finger or a pen; the handle is a real button, for the keyboard and screen readers.

`descaps-common/ui/drag` does it, in a list, a grid or a table, with items of any height:

```ts
import { enableDrag, handle, onSort } from 'descaps-common/ui/drag';

enableDrag(); // once, when the app starts
html = `<ul data-sort="ideas">${ideas.map(i => `<li data-key="${esc(i.id)}">${handle(lang, i.title)}…</li>`).join('')}</ul>`;
onSort('ideas', async keys => { await api('PUT', '/order', { ids: keys }); });
```

- **The page**: a list is an element with `data-sort`, its items are its children with `data-key`, and each has a handle: `handle(lang, name)`, whose label (« Move … ») comes in the 12 languages, or `grip(label, name?)`, with a label of the app's own. `renameHandle(element, lang, name)` changes it in place. A child without `data-key` is not an item. A list of one item needs no handle.
- **The new order**: `onSort(name, (keys, fullName) => …)` gets the keys in their new order, which the page already shows; `data-sort="items:7"` goes to the handler of `items`, and `fullName` tells which list. If the handler returns a promise, further moves wait for it and only the last order is given: two saves never cross. When a save is refused, the handler says so and draws the list again. `onSort` returns how to take the handler away.
- **The gesture**: the item follows the pointer, the others make room, and the page, or the box that scrolls (a dialog), scrolls near its edges. Escape, or a gesture the system takes away, puts everything back. The item held is never taken out of the page, so what is typed in it stays.
- **The keyboard**: on a handle, ↑ and ↓ move the item by one place (← and → too in a grid), Home and End bring it to an end of the list. Its new place is said to screen readers (« Tent: place 2 of 5 »), in the language of `<html lang>`, and the handle keeps the focus, even if the page is drawn again.
- **The look**: `.grip`, `.dragging` (the item held) and `.sorting` (its list) are the app's to style; the default look is `:where()`, of no specificity, and `--drag-bg` colours what is behind the item held.

So that such buttons do not come back, each app's tests read its sources with `orderButtons(paths, { allow? })` (`descaps-common/ui/testing`), which lists the arrows in buttons, both ways in one file, and the pairs of texts such as `idea.up` and `idea.down` in the catalogs; `allow` names what is something else:

```ts
import { orderButtons } from 'descaps-common/ui/testing';

test('lists are put in order by dragging', () => assert.deepEqual(orderButtons(['src', 'locales']), []));
```

## Installable apps

The apps install on a phone, a tablet or a computer (« Add to Home Screen »): full screen, their own icon, an instant start and a page that still opens offline. What they share is here:

- `pwa/build.mjs` (`descaps-common/pwa/build`, plain JavaScript run by the app's build): `buildPwa(dist, app)` writes into a built `dist/` one web app manifest per language (`manifest.<lang>.webmanifest`, and `manifest.webmanifest` in English) with `display: standalone`, `start_url` and `scope` `/`, the app's colours and icons; the offline page (`offline.html`, served at `/offline`, in the browser's language); the service worker (`sw.js`); and their headers, appended to `_headers`. `app` is `{ id, themeColor, backgroundColor, texts }`; `textsFromCatalogs(dir, { name, description })` reads the name and description from the app's catalogs (a key, or the text itself). The build fails when `index.html` lacks the manifest link, the `apple-touch-icon` or the iOS meta tags, or when an icon is missing. It also writes in `index.html` which version it is and when it was built (`<meta name="pwa-version">`, `<meta name="pwa-built">`; `app.built`, a Date, for a fixed one); the version is the content's, so building the same content again is not a new one.
- `pwa/sw.js`, the service worker: at install it keeps the app shell (`/`, every file `index.html` loads, the chunks, the icons, the offline page), fetched without cookies; a page of the app opens from it at once; Google Fonts are kept too. It never caches nor answers anything under `/api`, a request other than GET, or a response marked `private` or `no-store`, varying on `Cookie`, setting a cookie or redirected. Its version is a hash of everything it keeps: a deploy that changes any of it is a new worker, which installs in the background (reusing the files named by their content) and waits until every tab is closed. Meanwhile the worker in charge gives **the new version to any page opened or reloaded**, offline too, without a second load: the address and its `#…` stay. Tabs already open are left alone: they are neither reloaded nor given another worker, and whichever worker is in charge answers each page with its own version's files (`/app.js?v=…`, the chunks), which are removed at a next opening, once every open page has said that it runs another version. While a Cloudflare Pages deploy spreads, an address may still answer with the previous version's file (Pages ignores `?v=…`): the install compares each script and style with the build's hash, checks that the page loads this version's files, and otherwise fails; the current version stays, and the browser tries again at a next visit.
- `ui/pwa.ts` (`descaps-common/ui/pwa`): `startPwa({ lang, name, classes })` registers the worker, shows a discreet bar « A new version is ready · Reload · Later » when one is found while the page is open (never a silent swap; a page that is already the new version shows nothing), a quiet notice while offline, and keeps the manifest link and the iOS home-screen title in the page's language (`setLang(lang, name)`). Its texts are `ui/pwaLocales/<lang>.json`, all bundled (they must show offline); its styles are `:where()` rules coloured by `--pwa-bg` and `--pwa-fg`. `appVersion()` is the version the page runs, `{ version, built }` (null when `buildPwa` did not write the page), for an app to show; « My account » shows it as its last line.
- `scripts/pwa-icons.mjs`: draws an app's icons from its logo (a 64×64 drawing on a colour) into `public/icons/`: `icon.svg`, `icon-192.png`, `icon-512.png`, `maskable-512.png` (the drawing inside the safe circle) and `apple-touch-icon.png` (180 px, opaque). It needs Chrome (`CHROME` if not in the usual place); the icons are committed, so a build does not.
- `pwa/testing.mjs` (`descaps-common/pwa/testing`): `loadServiceWorker(source, { origin, fetch })` runs a built `sw.js` in Node against a fake network and cache, for the apps' tests (« no `/api` response is ever cached »); its `windows` and `registration` options, with `fakePeer(version)`, are the open pages and the waiting worker; `distFetch(dir)` is a network that answers with a built `dist/`.

In an app: `scripts/pwa.mjs` exports `icon` and `app`; `scripts/build.mjs` calls `buildPwa(out, app)` after hashing `app.js` and `style.css`; `index.html` has, after its `theme-color`:

```html
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Pigeon">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
```

and the page calls `startPwa` once its language is known. On iPhone and iPad an installed app has its own cookies, apart from Safari's: the person signs in once in it (the emailed code: iOS offers it above the keyboard, and the form stays on the code step while they switch to Mail and back).

## In an app

Each app depends on this repository as an npm package, pinned to a version tag, and imports from it; no app keeps a copy:

```json
"dependencies": { "descaps-common": "github:jocgir/descaps-common#v2.0.0" }
```

```ts
import { createGroup, pickLang, Refusal } from 'descaps-common';
```

`npm install` builds the package (`prepare` compiles `groups/` to `dist/`). The group database's schema ships with it: `node_modules/descaps-common/schema.sql` is the one schema of Potluck's database, used by Potluck to create it and by both apps' tests.

To release a change: merge it here, tag a new version (`git tag v1.1.0 && git push --tags`), then bump the tag in each app's `package.json`. To try an unreleased change in an app, run `npm link ../descaps-common` there.

## An app's secrets

All the secrets of descaps.ca are in one 1Password item, `Descaps`, in the `Private` vault of the personal account (`my.1password.com`; `DESCAPS_OP_ACCOUNT` names another). `npx descaps-secrets` (`scripts/secrets.mjs`), run in an app's folder, sends them where they go. It needs `op`, `gh` and wrangler, signed in.

Each field has the name the code gives its secret; the sections are free. The command reads only the fields named in `secrets.json`.

| Field | For |
|---|---|
| `ACCOUNTS_SECRET` | every app with accounts |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | deployment by GitHub Actions |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Pep's reminders |

- `init <project> [--db <app>]` writes `secrets.json`, to commit: where each secret comes from (`op://Private/Descaps/FIELD`) and where it goes, never a value. `--db pigeon`: the app uses Pigeon's database. Add other secrets to it as needed, those of a Worker (`"workers": { "worker/wrangler.toml": { … } }`) and the `[vars]` that `wrangler.example.toml` does not have (`wrangler.vars`).
- `check` says what is missing in 1Password, Cloudflare and GitHub, and what differs in `wrangler.toml`. It does not compare values: neither Cloudflare nor GitHub gives them back.
- `push` says what it would send; `push --yes` sends it. A secret already in place is never replaced unless named: `--replace CLOUDFLARE_API_TOKEN`. **Never replace `ACCOUNTS_SECRET` with another value** (see [Passwords](#passwords)).
- `local` writes `.dev.vars`, with the test values of `secrets.json`, and `wrangler.toml`, made from `wrangler.example.toml`; it keeps those that exist, unless `--force`.

No value is shown, put on a command line or written to disk. The databases are given by their names (`wrangler.databases`): their ids, which are no secret, come from Cloudflare.

## Database changes

`schema.sql` creates a new database. `migrations/` holds what an existing database needs, to run once on Potluck's: `0001-account-lang.sql` (1.2.0) adds `accounts.lang`; `0002-shared-accounts.sql` (1.3.0) adds passwords, `account_emails` (filled with every existing account's address, which counts as confirmed), `account_codes` and `descaps_settings`; `0003-account-center.sql` (1.5.0) adds `accounts.pw_ver` and `accounts.image_id`, `account_images` and `account_app_images`; `0004-passkeys.sql` (2.11.0) adds `accounts.passkey_asked`, `account_passkeys` and `passkey_challenges`; `0005-birth-date.sql` (2.16.0) adds `accounts.birth_date`. Migrations only add: apps still on the previous version keep working until they are deployed, and every session stays valid.

**This repository owns the identity tables** (`accounts`, `account_emails`, `account_codes`, `account_passkeys`, `passkey_challenges`, `account_images`, `account_app_images`, `sessions`, `device_links`, `throttle`, `descaps_settings`) and the group tables: only a migration here changes them, and only Potluck applies it, on its own database. Pigeon and Popote never change this schema (their own `migrations/` are for their own databases). The group tables (`groups`, `members`, `families`…) keep their schema.

## Tests

```bash
npm test
npm run lint
```

`npm run lint` checks the code's style and common mistakes with [Biome](https://biomejs.dev) (`biome.json`); `npm run format` fixes what it can.

Tests run on an in-memory database (`node:sqlite`) created from `schema.sql`. `test/accounts.test.ts` covers sign-up and sign-in by code and by password, the limits, resets, sessions, addresses, membership by confirmed address and the old link ties, invitations, the account emails (the key encrypted, never in clear) and migrations 0002 to 0005 on a 1.2.0 database. `test/birth-date.test.ts` covers the date of birth: kept, changed, erased, real days only, migration 0005 and the page before it, and that nobody else receives it (every route asked by a manager of the same group, a stranger and someone signed out: no answer, email or log has it, and no query reads it for another account); `test/ui/birthDate.test.ts` covers its section of the page. `test/passkeys.test.ts` covers passkeys through the two handlers, with a software authenticator (`test/authenticator.ts`) and answers recorded from Chrome's (`test/fixtures/passkeys.json`): adding, signing in, everything that must be refused, the limits, the email, the offer, and migration 0004 on a database that has data; `test/ui/passkey.test.ts` covers the page's side. `test/account-center.test.ts` covers the password rules, the breached-password check (the service mocked: only the prefix sent, the padding header, a failure or a timeout lets the password through), the pepper and the upgrade of older hashes, the images (types, size, 6 at most, the default, each app's choice, members' images, the cached address), « Sign out of all my devices », the « My account » handler and the avatar copy script. `test/sign-in.test.ts` drives the sign-in steps against `signInApi`: a new account by code with its password, the password step, « Forgot password », « Resend », « Use another address », what a new visit and a redraw keep, the apps' own routes. `test/group-manage.test.ts` covers « Manage the group »: its handler (the view, each change, the app's hooks, the routes that are not its own), its permissions (managers only; a member, a stranger, someone signed out are refused) and the screen's logic. `test/ui/accountPage.test.ts` checks the page's catalogs and the password hint's words; `test/ui/accountPassword.test.ts`, in a simulated page (happy-dom), the password form: absent until asked for, cancelled, accepted, refused, kept through a redraw. `test/pwa.test.mjs` covers the installable apps: the manifests, `buildPwa` on a made-up `dist/` (the shell taken from `index.html`, the version changing with any file, the missing tags or icons refused), the offline page, and the service worker run against a fake network: the shell kept without cookies, no `/api` request (GET or not, a navigation or not, with a session cookie) ever cached or answered, no private, `no-store`, `Vary: Cookie` or error response kept, the pages opening from the shell offline, a new version waiting, reusing the unchanged files, then removing the old cache, another version's file refused while a deploy spreads. `test/ui/pwa.test.ts` checks the bar's catalogs. `test/ui/signOut.test.ts` checks what `signOut()` sends (`{}` as JSON, which a router refusing other writes accepts) and that it never throws. `test/ui/drag.test.ts` covers lists put in order, in a simulated page with a made-up layout: the pointer, Escape, a page drawn again meanwhile, a grid, the keyboard, what is said, one save at a time; `test/ui/groupManage.test.ts`, the sub-groups moved while something is being typed; `test/ui/orderButtons.test.ts`, the check for ↑ / ↓ buttons, which also reads this repository's own screens.

### Upgrading to 2.18.0

Nothing to migrate. The sub-groups of « Manage the group » are now [put in order by dragging](#putting-a-list-in-order), without the ↑ and ↓ buttons: an app that uses the screen has nothing to change, but should look at it once, since its own `.grip`, `.dragging` and `.sorting` styles, if it has any, apply there too. The function `move` of `descaps-common/ui/group`, which no app used, is gone. Pep, Panier, Potluck, Pigeon and Pissenlit can replace their own dragging with `descaps-common/ui/drag`; for Pep and Panier (`src/ui/drag.ts`), only the import changes. Every app should add the `orderButtons` test.

### Upgrading to 2.17.0

Nothing to migrate, and nothing to change in an app: bump the version, rebuild and deploy. Reloading (or opening) an app then gives the new version as soon as the browser has it, without the « new version » bar; the bar stays for a version found while the page is open. This starts with the deploy **after** the one that brings 2.17.0: until then the worker in charge is the older one. To go back to a build from before 2.17.0, publish its code on 2.17.0 or later rather than that build: a reload does not give a version whose worker does not say which one it is, only the bar does. A version that the browser has not found yet still takes one more reload, or the bar. « My account » ends with the version the page runs. `index.html` in the built `dist/` has two more `<meta>` tags, one with the time of the build. In an app's test with `loadServiceWorker`, a script or a style with a `?v=…` that the build does not know is now answered by the worker (from another version's files, else the network), no longer left to the browser.

### Upgrading to 2.16.0

« My account » has an optional, private [date of birth](#date-of-birth).

1. Run `migrations/0005-birth-date.sql` once on Potluck's database (it only adds an empty column), preferably before deploying an app on 2.16.0. In the other order nothing breaks: until the column is there, « My account » does not show the section and `sessionBirthDate` answers `null`.
2. Bump each app, in any order. One on an older version keeps working and never reads the date. The app's router must let `POST …/birth-date` through under its account route.

### Upgrading to 2.15.0

Nothing to migrate, and nothing to change in an app: bump the version. Existing passkeys keep working. An account's passkeys are now called « DesCaps – Sign-in · address » in password managers. In « My account », adding one no longer asks for a name first; it can be renamed after. An app's test that adds a passkey from the page clicks `[data-ap=make-passkey]` after `[data-ap=add-passkey]`. `PASSKEY_RP_NAME` is gone (`passkeyLabel(lang)` instead), and `finishAddPasskey` returns `{ id, synced }`.

### Upgrading to 2.14.0

Rebuild and deploy. The service worker no longer keeps another version's script, style or page, received while a deploy spreads, and replaces one it already kept. An app's test that installs its built `sw.js` with made-up answers now fails (« another version's file »): answer with the build's own files, `fetch: distFetch(dir)` (`descaps-common/pwa/testing`). A page without a service worker is not covered: only one file for the code and its styles is.

### Upgrading to 2.13.0

Nothing to migrate. Patente (patente.descaps.ca, jobs around the house) joins the apps that share sign-in: `descapsApps` lists it, its id is `patente`, and passkeys work at its address. An app that moves to 2.13.0 shows it in its menu.

### Upgrading to 2.12.0

No new migration (from a version before 2.11.0, run `0004-passkeys.sql` first: resetting a password now needs it too), and nothing to change in an app: bump the version. An app that gives `sendNotice` gets the new notices in its own frame.

- Resetting a forgotten password now removes the account's passkeys.
- A change of address is told by email. Tests that count the emails of « My account », or add more than 5 addresses a day to an account, may need a change.

### Upgrading to 2.11.0

1. **Before deploying any app on 2.11.0**, run `migrations/0004-passkeys.sql` once on Potluck's database (it only adds). Without it, « My account » fails in an app on 2.11.0, and nobody can use a passkey.
2. Bump each app, in any order. « My account » and the sign-in form then have passkeys with nothing else to do, if the app's router lets `/passkey-start` and `/passkey` through under its sign-in route, and `/passkeys/…` under its account route.
3. To offer a passkey after a sign-in by code, pass `account: '/api/account'` to `mountSignIn`.
4. The two handlers now refuse (403) a request that a browser sends from another address than the app's own, which stops another site from signing someone in to somebody else's account. An app whose pages call its own address has nothing to do.
5. Optionally, pass `sendNotice` to `accountApi` for the email to have the app's frame.

No Content-Security-Policy change is needed; a `Permissions-Policy` must not turn off `publickey-credentials-get` or `publickey-credentials-create`. The app's address must be in `PASSKEY_ORIGINS`; elsewhere (pages.dev), passkeys are hidden. An app that builds an `AccountPageView` in its tests adds `passkeys`, `passkeysHere` and `maxPasskeys`.

Ensemble is now called Pluriel (pluriel.descaps.ca) in the app menu; its id is still `ensemble`. Pochette joins the menu.

### Upgrading to 2.10.0

Nothing to migrate. On « My account », the password fields are in the page only after « Change password » (or « Choose a password ») is pressed, so password managers no longer offer to fill them at every visit.

### Upgrading to 2.9.0

Nothing to migrate. Pissenlit (pissenlit.descaps.ca, lists of dreams) joins the apps that share sign-in: `descapsApps` lists it, and its id is `pissenlit`. An app that moves to 2.9.0 shows it in its menu.

### Upgrading to 2.8.0

Nothing to migrate. An app can now take its secrets from 1Password with `npx descaps-secrets`: see [An app's secrets](#an-apps-secrets).

### Upgrading to 2.7.0

Nothing to migrate: an app that changes nothing stays as it is. To follow the shared rule, put `headerEnd(...)` last in the top bar instead of `langPicker(...)` and `accountMenu(...)`, and call `bindHeaderEnds(onChoose)` once instead of `bindLangPickers(onChoose)` and `bindAccountMenus()`.

### Upgrading to 2.6.0

Nothing to migrate. Popcorn (popcorn.descaps.ca, movie coupons shared in a small group) joins the apps that share sign-in: `descapsApps` lists it, and its id is `popcorn`. An app that moves to 2.6.0 shows it in its menu. Popcorn itself, until now an app outside the list, must pass its id (`appSwitcher('popcorn', { … })`) instead of `{ name, icon }`, or its menu shows it twice.

### Upgrading to 2.4.1

Nothing to migrate: rebuild and deploy. The service worker no longer keeps a page answered in place of a script (Cloudflare Pages answers an unknown path with `index.html`, for instance while a deploy spreads), and replaces one it already kept. In the app's `_headers`, give `/chunks/*` `Cache-Control: no-cache` rather than `immutable`, so that no other cache keeps it either.

### Upgrading to 2.5.0

Nothing to migrate. Panier (panier.descaps.ca, the shopping list) joins the apps that share sign-in: `descapsApps` lists it, and its id is `panier`. An app that moves to 2.5.0 shows it in its menu.

### Upgrading to 2.4.0

Nothing to migrate. Replace the app's own account menu with `accountMenu(...)` last in the top bar, call `bindAccountMenus()` once, and remove the old markup, styles and texts.

### Upgrading to 2.3.0

Nothing to migrate. Sign out with `signOut('/api/auth')` (`descaps-common/ui/signin`) instead of the app's own call: a POST without a JSON body is refused (415) by the apps' routers, so the session stayed open. Then forget the account and draw the signed-out page, whatever it resolves to.

### Upgrading to 2.2.0

Nothing to migrate. `appSwitcher()` also takes `{ name, icon }` for an app outside the list.

### Upgrading to 2.1.0

Nothing to migrate. To move the other apps from the account menu to the logo: draw the logo with `appSwitcher(...)`, call `bindAppSwitchers()` once, and remove the old list.

### Upgrading to 2.0.0

No migration: `events.audience` keeps its stored format. `Audience` is now a union with one kind per way of inviting: `{ kind: 'group', add, remove }`, `{ kind: 'families', families, add, remove }` or `{ kind: 'people', ids }`. In an app:

- `parseAud(s)` becomes `readAudience(s)`, which never returns `null`: the whole group is `wholeGroup()`.
- Write with `storeAudience(a)` (NULL for the whole group), never `JSON.stringify` an `Audience`.
- `normalizeAudience(body)` returns an `Audience` or `'empty'`, never `null`. It still takes the old `{ all, families, add, remove }` shape, so pages loaded before the upgrade keep saving.
- `audienceText(a, …)` takes an `Audience`; it still returns `null` for the whole group.

### Upgrading to 1.9.0

Nothing to migrate. Ensemble (ensemble.descaps.ca, the word game) joins the apps that share sign-in: `descapsApps` lists it, and its id `ensemble` is used by « My account » (the image used in the app). An app that moves to 1.9.0 shows it in its menu.
### Upgrading to 1.8.0

Nothing to migrate. To make an app installable, follow [Installable apps](#installable-apps): `scripts/pwa.mjs`, the icons, the tags in `index.html`, `buildPwa` in the build and `startPwa` in the page. Apps that skip it are unchanged.
### Upgrading to 1.7.0

No migration: « Manage the group » uses the tables as they are. Each app mounts `manageApi` under `/api/groups/:gid/manage` and the screen, and removes its own copy. The apps can be deployed in any order; until one is, it keeps its own screen, on the same data and rules.

### Upgrading to 1.5.0

1. Run `migrations/0003-account-center.sql` on Potluck's database (it only adds).
2. Deploy Potluck, Pigeon and Popote one right after the other. Until all three run 1.5.0, a password set or upgraded in an app on 1.5.0 is peppered and is refused by an app still on 1.4.x (that app sees a wrong password).
3. Optionally, once Potluck is deployed, copy its photo avatars into the accounts' images (`scripts/avatars-to-accounts.sql`, above).

## License

[AGPL-3.0](LICENSE).
