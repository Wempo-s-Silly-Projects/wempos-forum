# translating Wempo's Forum

Wempo's Forum is free software, and every translation is made by
volunteers (thank you so much!!). this guide covers where to translate, how
the locale files work, the style to keep, and where help is needed most.
maintainers will find the translation platform setup at the end.

## where to translate

volunteers translate through GitHub pull requests only; the forum has no
translation page of its own. edit the file for your language in
`public/locales/` (for example `public/locales/de.json`) and open a pull
request against `development`. read [CONTRIBUTING.md](../CONTRIBUTING.md) first.

instances that prefer Weblate can use it; the maintainer settings at the end
of this guide describe a Weblate component for these files, and Weblate also
works by opening pull requests.

## how the files work

- `public/locales/en.json` is the English source. every other
  `public/locales/<code>.json` file is one language.
- each file is one flat JSON object. the keys are dotted names such as
  `"twofa.secret"`, and the values are the text people see. the dots are
  part of the key name. they do not mean nesting.
- **every key in `en.json` must exist in every locale, and no locale may
  have extra keys** (except the extra plural forms described below). each
  value must be a non-empty string.
- **`{placeholders}` must match exactly.** if English says
  `"{author} — hidden post (until {when})"`, your text must contain
  `{author}` and `{when}`, spelled the same. move them wherever your grammar
  needs them, but never rename, translate or drop them.
- **values must really be translated.** the test suite rejects a locale
  where more than 8% of the values are identical to English (the
  `MAX_ENGLISH_SHARE` check in `tests/i18n.test.ts`). some identical values
  are fine, such as brand names or "GIF". a copied English file is not.
- **plurals.** countable text has a `.one` key and an `.other` key, for
  example `counts.threads.one` and `counts.threads.other`. `tn()` picks the
  form for the count with the browser's `Intl.PluralRules`. if your
  language has more forms, add them: `.zero`, `.two`, `.few` and `.many`
  are read too, but only the categories your language really has (check
  with `new Intl.PluralRules("<code>").resolvedOptions().pluralCategories`);
  the tests reject any other extra key. if your language also uses the
  "one" form for numbers other than 1 (french uses it for 0, russian for 21,
  31...), the `.one` text must contain `{count}`, even when the English
  `.one` doesn't.
- **serbian has two files.** `sr.json` is cyrillic and is the one to edit.
  `sr-Latn.json` is the latin form, generated from `sr.json` by
  transliteration (`tests/helpers/serbian-script.ts`). never edit
  `sr-Latn.json` by hand. `tests/serbian-scripts.test.ts` fails if it
  drifts from `sr.json`.

run the tests before you open a pull request:

```sh
pnpm install
pnpm test
```

## style

- **keep the forum's tone:** friendly, plain and short. match how people
  talk on a small community forum in your language, not a legal document.
  keep one form of address (for example informal *ti* or formal *vi*)
  across the whole file. the review found pages that switch mid-screen.
- **don't translate brand names.** "Wempo's Forum", "Wempo Accounts",
  "WemposClaude", "GIF", "YouTube" and file format names stay as they are.
- **don't change `{placeholder}` names.** see above.
- **security wording must be precise.** these are different things, and
  each needs its own word in your language:
  - **password**: what you type to sign in;
  - **passphrase**: a password made of several words;
  - **secret**: the two-factor (TOTP) setup key that your authenticator app
    stores;
  - **passkey**: a device-held sign-in key that replaces the password;
  - **recovery code** (backup code): a one-time code for when you lose your
    authenticator.

  never use the same word for two of these. keep words such as "only",
  "anyway" and "may not". in a security warning they carry the meaning.
- **translate what the English says now.** if the English string changed,
  re-translate it. don't keep an older meaning.

## the checker and the stale gate

`pnpm i18n:check` checks every string of every locale against `en.json`
and prints a table (errors, warnings, stale, same-as-English per locale).
`pnpm i18n:check --locale de` lists every issue for one language.
`tests/i18n-quality.test.ts` runs the same checker in CI and fails on any
error.

what it proves (errors): the key set, `{placeholders}`, HTML tags, broken
braces, plural forms (see above), letters from the wrong script, bidi
override controls, and **stale** strings. what it points at (warnings):
odd length, a brand name that went missing, a glossary word to avoid,
`.other` identical to `.one`, and a low translate-back score.

**stale strings.** `i18n/sources/<code>.json` records, for every key, a
short hash of the English text the translation was made from. when someone
changes the English, the hash stops matching and every translation of that
key is stale, so CI fails. then either:

- re-translate it, and record that: `pnpm i18n:check --accept <code> <key>...`
  (one locale) — or
- reset it to the new English in every locale:
  `pnpm i18n:check --reset <key>...`. members then see the current English
  instead of an outdated meaning, which is the honest choice until someone
  translates it.

`pnpm i18n:add` and `pnpm i18n:remove` keep the ledger in step on their own;
after adding keys some other way, run `pnpm i18n:check --sync-new`.
`sr-Latn` shares `sr`'s ledger.

**glossaries.** `i18n/glossary/<code>.json` holds the form of address, how
the forum's casual, warm voice is kept in that language, the writer's
honest confidence, and the words to use and avoid for the terms that must
not be mixed up (password, passphrase, secret, passkey, recovery code,
post, reply, board, ban, report...). read yours before you translate.

**translate-back scores (optional).** with `WEMPO_I18N_BT_DIR` set to a
folder of `<code>.tsv` files (`key`, `chrf`, `labse`, `engine`, `bt`), the
checker also warns about strings whose machine back-translation is far from
the English on both scores. these come from free models run locally
(Helsinki-NLP OPUS-MT, LaBSE); they are pointers, not proof.

**languages nobody here can verify.** `i18n/confidence.json` says, per
locale, how far the text could be verified (machine-checked, partly, or
can't verify) and why. a clean checker result in a "can't verify" language
only means nothing provable is wrong. a native speaker's read is the most
valuable help there is.

## maintainers: setting up a Weblate component (optional)

the main instance does not use Weblate (Hosted Weblate's free plan needs
three months of project history). for
self-hosters or a later move, use these settings on hosted or self-hosted
Weblate:

| setting | value |
|---|---|
| plan | libre (free, for free software projects) |
| source code repository | this GitHub repository, branch `development` |
| version control system | GitHub pull request (Weblate pushes to its own branch and opens a PR against `development`; it never pushes to `development` directly) |
| file format | **JSON file** (Weblate id `json`, flat key/value). Not "JSON nested structure file": the keys are flat dotted strings, and a nested format would split them at the dots. |
| file mask | `public/locales/*.json` |
| monolingual base language file | `public/locales/en.json` |
| template for new translations | `public/locales/en.json` |
| source language | English |
| language code style | BCP style using hyphen (to match `zh-Hans`, `zh-Hant` and `sr-Latn`) |
| language filter | exclude `sr-Latn`, for example `^(?!sr-Latn$).*` |

- **`sr-Latn` stays out of Weblate.** it is generated from `sr.json` by
  transliteration, so translators edit only `sr`. a maintainer regenerates
  `sr-Latn.json` when `sr.json` changes.
- **Weblate's pull requests go through the same CI as any other.** the full
  `pnpm test` suite must pass, including the key-set, placeholder
  and `MAX_ENGLISH_SHARE` checks in `tests/i18n.test.ts` and the serbian
  script check. merge only green pull requests.
- turn off any Weblate add-on that removes or reorders keys. the key set is
  owned by `en.json` in this repository.
