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
  have extra keys.** each value must be a non-empty string.
- **`{placeholders}` must match exactly.** if English says
  `"{author} — hidden post (until {when})"`, your text must contain
  `{author}` and `{when}`, spelled the same. move them wherever your grammar
  needs them, but never rename, translate or drop them.
- **values must really be translated.** the test suite rejects a locale
  where more than 8% of the values are identical to English (the
  `MAX_ENGLISH_SHARE` check in `tests/i18n.test.ts`). some identical values
  are fine, such as brand names or "GIF". a copied English file is not.
- **plurals.** countable text has a `.one` key and an `.other` key, for
  example `counts.threads.one` and `counts.threads.other`. `tn()` in
  `public/js/i18n.js` picks the form for the count with the browser's
  `Intl.PluralRules`. `tn()` can also read `.few` and `.many` forms for
  languages that have them (slavic counts, for example). the key-set check
  above still requires exactly the keys in `en.json`, so do not add a `.few`
  or `.many` key on your own. until a maintainer adds those keys, make the
  `.other` text work for every count above one. croatian, serbian and slovak
  do this with a label form such as `"Tema: {count}"`.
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

## where help is needed most

a back-translation review of the rarer locales (forum v5.81.0, 2026-11-22)
found these problems. some may be fixed by the time you read this, so check
the current file first.

**top 9 fixes** (security wording first):

1. `security.captchaFailed` is stale in all 35 reviewed locales, and in
   es, fr and de. the English now says the CAPTCHA **check
   failed**. the translations still say the widget **did not load**.
   Re-translate it from the current English.
2. **fil** `twofa.introOn` drops "only" ("lang"), so the warning reads as
   permission.
3. **fa** renders the TOTP secret as `رمز`, which Persian readers take as
   "password". suggested: `کلید مخفی` (twofa.secret, currentPasswordHelp,
   introOff, introOn, setupNote).
4. **ny** `twofa.introOn` drops "only", and the words for password and
   secret are nearly the same.
5. **ak** uses the same word for the password and the TOTP secret
   (introOn, currentPasswordHelp).
6. **ce** `twofa.generateWarn` may invert the meaning. a native check is
   needed.
7. **sr** mixed cyrillic and latin within one page. serbian is now split
   into `sr` (cyrillic) and the generated `sr-Latn`. check that `sr.json` is
   fully cyrillic.
8. **my** `safety.linkWarningContinue` drops "anyway", so the escape button
   on the link warning reads as the normal path. bi and ab have similar
   problems.
9. **be** (and **bs** `counts.threads.other`): the `.other` plural is wrong
    for 2 to 4. use the label form described under plurals.

also worth a native check: **cv** renders "two-factor" as words that read as
"two hundred".

**Low-confidence locales.** in these, the reviewer read the language poorly.
flags there are pointers, and "no flag" does not mean the text is right. a
native speaker's full pass is the most valuable help:

`aa` (afar), `ab` (abkhaz), `ak` (akan), `av` (avaric), `ay` (aymara),
`bi` (bislama), `bm` (bambara), `ce` (chechen), `ch` (chamorro, which also
has 5 untranslated English keys), `cv` (chuvash), `ny` (chichewa).

the review only read the security, safety, two-factor, fun and count
strings by hand. profiles, the composer and the rest of the site are not
reviewed in any locale.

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
