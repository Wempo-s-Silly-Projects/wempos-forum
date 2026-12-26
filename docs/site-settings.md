# site settings

the owner's switchboard for the whole forum, modelled on Discourse's admin
site settings (credit: [Discourse](https://github.com/discourse/discourse),
GPL-2.0-or-later; we borrowed the idea and the category and setting names,
not its code). it lives in the moderation desk at **`/admin/settings`**
(owner only). the old `/admin/modules` link sends you there.

## what's on the page

- **categories** down the side, named like Discourse's: basics, posting,
  members, chat, link previews, search, spam, AI, languages, stats. "all"
  shows everything. each one shows how many settings match right now.
- **find a setting**: searches the label, the description and the setting's
  key (so `global_notice` works too).
- **only show what I changed**: hides everything still at its default.
- each row has its label, its key, a description, the control, its
  **default**, and **reset to default** once you've changed it.
- a row the server decides (an env hard-off, missing setup, or the read-only
  CAPTCHA) is shown but locked.

two kinds of row share the list:

1. **module switches**: whole features on or off. these are the modules from
   [modules.md](modules.md), stored in `instance_modules`. every new feature
   (every Discourse-parity feature too) ships as a module that starts **off**.
2. **typed settings**: one value each (`bool`, `int`, `float`, `string` or `enum`),
   with a default and limits, stored in the `site_settings` table under
   `setting.<key>`. a stored value is checked again when it's read; anything
   that doesn't fit any more falls back to the default.

## the settings today

| key | category | type | default | what it does |
|---|---|---|---|---|
| `global_notice` | basics | string (300) | empty | one line shown under the header on every page, for everyone (only signed-in people while `login_required` is on). empty hides it. same name as Discourse's `global_notice`. public |
| `enable_markdown_typographer` | posting | bool | off | curly quotes, real dashes for `--`/`---`, `…` for `...`, and (c)/(r)/(tm) in post text (never inside code or links). Discourse ships it on; here it starts off. public |
| `post_edit_time_limit` | posting | integer (0-525600 minutes) | 0 | after this many minutes since posting, the author can't edit the post anymore (`PATCH /api/posts/:id` answers 403). 0 means no limit. same name as Discourse's. not public |
| `editing_grace_period` | posting | integer (0-3600 seconds) | 0 | a small fix this soon after the post (or after its last recorded edit) replaces the body without an edit-history row or an "edited" stamp. narrower than Discourse's on purpose: it never removes or hides a stored version, and it stops as soon as anyone has replied to or reacted to the post (checked inside the same `UPDATE`). 0 records every edit. checked against Discourse advisories GHSA-6rw5-7wfj-29mw, GHSA-fq69-f929-wp96 and GHSA-q456-4f8q-42vx. same name as Discourse's. not public |
| `editing_grace_period_max_diff` | posting | integer (0-10000 characters) | 100 | a quiet edit can change at most this many characters (code points, counted after the shared start and end); bigger edits are always recorded. only matters while `editing_grace_period` is on. same name as Discourse's. not public |
| `gamification_thread_points` | users | integer (0-100) | 2 | points one public post (thread) is worth on the leaderboard. only used while the `discourse-gamification` module is on. not public |
| `gamification_reply_points` | users | integer (0-100) | 1 | points one public reply is worth on the leaderboard. only used while `discourse-gamification` is on. not public |
| `gamification_reaction_points` | users | integer (0-100) | 1 | points one reaction received on a public post is worth on the leaderboard. only used while `discourse-gamification` is on. not public |
| `login_required` | users | bool | off | guests only get the sign-in pages (`/signin`, `/setup`, `/join`); any other page sends them to `/signin`. every API except sign-in, setup, session, version, branding, telemetry and the Wempo Accounts relay answers `403 sign_in_required`, and so do `/mcp`, the feeds, `llms.txt`, `sitemap.xml` and markdown-for-agents. the guest's page shell carries no post data and only `{"login_required":true}` as settings, so the global notice stays hidden (built against Discourse advisories GHSA-v3h7-c287-pfg9 and GHSA-5f4f-35fx-gqhq). same name as Discourse's. public |
| `invite_only` | users | bool | off | new accounts need an invite code. staff (admins and the owner) make codes under this setting on the Site settings page (1-50 uses, 1-30 days), see the live ones and revoke them; a new code is shown once and only its SHA-256 is stored (`invite_code.<hash>` rows in `site_settings`). `POST /api/auth/register` then needs `inviteCode`; one use is taken atomically and given back if the account can't be made. a code only creates a plain member account: no role, no group, never an existing account. `GET`/`POST /api/admin/invite-codes`, `DELETE /api/admin/invite-codes/:id`. a sign-up link is `/signin?invite=<code>`. built against Discourse advisories GHSA-x8w7-rwmr-w278, GHSA-p63q-jp48-h8xh, GHSA-x7jh-mx5q-6f9q, GHSA-6wj5-4ph2-c7qg, GHSA-rvp8-459h-282r, GHSA-3r67-rvgq-ggwq and GHSA-cvp5-h7p8-mjj6. Wempo Accounts employee sign-in is separate and not gated. same name as Discourse's. public |
| `min_username_length` | users | integer (3-24) | 3 | the shortest username a new account can pick. sign-up only: existing accounts keep their names and still sign in. same name as Discourse's. public, so the sign-up form can show it |
| `max_username_length` | users | integer (3-24) | 24 | the longest username a new account can pick. 24 is the forum's hard cap; if it's set below `min_username_length`, the minimum wins. same name as Discourse's. public |
| `reserved_usernames` | users | text, names split by `\|` | empty | names nobody can sign up with, matched without caring about case. `*` matches any run of letters, numbers or `_`, so `mod*` blocks `moderator`. entries may use letters, numbers, `_` and `*` only. sign-up says "that username isn't allowed." and never which rule it hit. same name as Discourse's. unlike Discourse, usernames stay ASCII (no unicode usernames, to avoid look-alike names), and there's no rename cooldown because members can't rename |
| `kid_accounts_enabled` | users | on/off (public) | off | lets kids 9 to 12 in the U.S. ask for an account with a parent's signed consent (docs/kid-accounts.md). stays off until an adult has reviewed the setup; does nothing until outgoing mail is set up and `kid_consent_inbox` is filled in. public so the sign-in page can show the parent link |
| `kid_consent_inbox` | users | email address | `itswempo@wempos-forum.com` | where parents email the signed consent form; parents see it on the consent page and in the form |
| `eu_consent_age_enforced` | users | bool | off | adding a recovery email needs the age each European country sets for agreeing to data use alone (13 to 16; laws and sources in `api/core/eu-consent-ages.ts`). it never blocks an account or a sign-up. see [the country switches](#the-country-switches). not a Discourse setting. not public |
| `national_minimum_age_enforced` | users | bool | off | new sign-ups follow laws that set a minimum age for using social networks (`api/core/national-minimum-ages.ts`; only Greece for now, under 15 from 2027). it isn't clear if that law covers this forum, so Wempo decides. see [the country switches](#the-country-switches). not a Discourse setting. not public |
| `uk_block_enabled` | users | bool | off | closes the forum to visitors from the UK with HTTP 451, except for what a UK member needs to leave with their data. see [the country switches](#the-country-switches). not a Discourse setting. not public |
| `automatically_unpin_topics` | posting | bool | on | with the `pin-options` module on, opening a pinned post unpins it for that reader (Discourse waits until the reader reaches the bottom; this forum counts the open). members can always unpin a post for themselves. does nothing while the module is off. same name and default as Discourse's |
| `suggested_topics` | posting | int | 5 | with the `suggested-topics` module on, how many posts show under a post (0 to 25; 0 shows none). same name and default as Discourse's |
| `suggested_topics_max_days_old` | posting | int | 180 | with the `suggested-topics` module on, posts with no activity for this many days aren't suggested (0 means no limit). same name and default as Discourse's |
| `educate_until_posts` | posting | int | 2 | with the `composer-messages` module on, members with fewer posts than this don't get the get-a-room or dominating hints (0 to 1000). same name and default as Discourse's |
| `get_a_room_threshold` | posting | int | 3 | with the `composer-messages` module on, replies in a row, each right after the same member, before the get-a-room hint (2 to 20). same name and default as Discourse's |
| `dont_feed_the_trolls_threshold` | posting | int | 2 | with the `composer-messages` module on, distinct reporters before replying to a post shows the troll heads-up (your own report counts right away) (1 to 50). same name and default as Discourse's |
| `dominating_topic_minimum_percent` | posting | int | 40 | with the `composer-messages` module on, share of a conversation one member must have written to get the dominating hint (1 to 100). same name and default as Discourse's |
| `summary_posts_required` | posting | int | 50 | with the `composer-messages` module on, posts a conversation needs (counting the post) before the dominating hint can show (2 to 10000). same name and default as Discourse's |
| `top_menu` | basic | string | `latest\|new\|unread\|hot\|categories` | with the `top-menu` module on, the feed chips in order, split by `\|`. `latest`, `new`, `bookmarks` and `posted` work here; other names are kept but skipped (at most 20 names, 300 characters). same name and default as Discourse's |
| `default_homepage` | basic | enum | (empty) | with the `top-menu` module on, what a bare `/` opens on: `latest` or `new`. empty means the first of those two in `top_menu`. same name and default as Discourse's (Discourse also offers pages this forum doesn't have) |
| `allow_users_to_hide_profile` | users | bool | off | lets members hide their profile (Settings > Account). a hidden profile shows everyone but staff and the member only the name, avatar and role: no bio, counts, join date, recent posts, wall (read or write), profile theme or cakeday chip. the choice is a `hide_profile.<id>` row; turning this off shows every profile again and keeps the choices. same name as Discourse's. public, so the settings page knows to offer the switch |
| `default_hide_presence` | users | bool | off | members with no Who's Online row yet start invisible there (the usual visible/invisible switch turns it back on). hiding a profile never hides presence: they're separate, as in Discourse since 2024. same name as Discourse's |
| `default_hide_profile` | users | bool | off | new sign-ups start with their profile hidden (the same row as ticking Hide my profile). only matters while `allow_users_to_hide_profile` is on; the first owner account is never hidden this way. same name and default as Discourse's |
| `default_locale` | localization | enum | (empty) | the language everyone starts in until they pick their own. empty follows each visitor's browser. the first-run form sets it, and the sign-in page of a members-only forum uses it too. same name as [Discourse's](https://github.com/discourse/discourse/blob/main/config/site_settings.yml) (read 2026-12-26) |
| `default_text_size` | users | enum | normal | the text size on devices that never picked one: `normal`, `larger` (our Large) or `largest` (our Larger). the worker paints it on `<html>` before the styles load, and a saved choice (Default included) always wins. same name and default as Discourse's; its smaller sizes don't exist here |
| `old_post_notice_days` | posting | int | 14 | automatic post notices (first post, welcome back) stop showing once the post is this many days old; custom notices from admins always show. same name and default as Discourse. needs the `post-notices` module |
| `returning_users_days` | posting | int | 120 | how long a member has to be away before their next post gets a "welcome back" notice; 0 turns that notice off. same name and default as Discourse. needs the `post-notices` module |
| `edit_wiki_post_allowed_groups` | posting | enum | members | who may edit a wiki post (the `wiki-posts` module): `members` (everyone signed in, like Discourse's trust level 1 default) or `staff` (admins and the owner). public, so posts can show the edit button; the API checks it again |
| `self_wiki_allowed_groups` | posting | enum | staff | who may turn their own post into a wiki (the `wiki-posts` module), while it can still be edited: `staff` (Discourse's default leans on trust level 3, which doesn't exist here) or `members`. staff can wiki any public post either way. public; the API checks it again |
| `post_voting_undo_vote_action_window` | posting | int (0-1440) | 10 | minutes a member can flip or take back a vote (the `discourse-post-voting` module). 0 makes votes final as soon as they're cast. |
| `canned_replies_groups` | posting | enum | staff | who may insert canned replies (the `discourse-templates` module): `staff` (admins and the owner, Discourse's default) or `members` (everyone signed in). only staff ever write them. public, so the composer can hide the button; the API checks it again |
| `discourse_reactions_enabled_reactions` | posting | string (emoji list) | `❤️ 👍 😆 😮 👏 🎊 🤗` | the reaction set for the `discourse-reactions` module: Unicode emoji separated by spaces, up to 10, duplicates dropped (`public/js/reaction-set.js` checks it on the server and in the browser). empty = no emoji reactions. an emoji taken out keeps its old reactions (shown, frozen, nobody can add it). public, so posts can draw the buttons; `PUT /api/post-reactions` checks it again |
| `discourse_reactions_reaction_for_like` | posting | string (one emoji) | `❤️` | the main reaction: the emoji the like button wears while the `discourse-reactions` module is on (likes themselves don't change). public |
| `allow_solved_on_all_topics` | posting | bool | false | let answers be marked on posts in every board, not just the help board. same name and default as Discourse. needs the `discourse-solved` module |
| `reviewable_claiming` | spam | enum | optional | how report claiming works on the desk queue: `disabled` (no claim button, new claims refused; old claims can still be released), `optional` (claim if you like), `required` (only the admin holding a report's claim can resolve it). same name and choices as Discourse; the default is `optional` here because claiming already existed (Discourse defaults to `disabled`) |
| `crawler_share_percent` | spam | int (0-100) | 20 | the daily crawler budget: how much of the free plan's daily Worker requests (100k) and D1 rows read (5M) crawlers and AI agents may use before they get a 503 until 00:00 UTC. signed-in members are never counted or blocked. 0 turns every crawler away. see [crawler-budget.md](crawler-budget.md). |
| `newuser_period_days` | spam | int (0-365) | 1 | how many days a new account counts as a "new member" for the `newuser-limits` module (there are no trust levels here). 0 means nobody is new. staff never are. |
| `newuser_max_links` | spam | int (0-50) | 2 | most links a new member can put in one post, reply or edit. |
| `newuser_max_embedded_media` | spam | int (0-50) | 1 | most images and GIFs (attached or in the text) a new member can put in one post, reply or edit. |
| `newuser_max_mentions_per_post` | spam | int (0-10) | 2 | most different @mentions a new member can put in one post, reply or edit. |
| `newuser_max_replies_per_topic` | spam | int (1-1000) | 3 | most replies a new member can leave in one conversation (replies to replies count). |
| `approve_post_count` | spam | int (1-100) | 1 | how many approved posts a member needs before new ones skip the admin queue (approve-post-count module). |
| `hide_post_sensitivity` | spam | enum (low, medium, high) | medium | how many different members' reports hide a post on their own (hide-post-sensitivity module): `low` = 5, `medium` = 3, `high` = 2. same name and choices as Discourse. |
| `max_drafts_per_user` | posting | int (1-1000) | 100 | most server-side drafts one member can keep (server-drafts module); the oldest go first when there's no room. same name as Discourse's; the default is lower here (Discourse ships 10000) to stay inside D1's free tier. |
| `delete_drafts_older_than_n_days` | posting | int (1-3650) | 180 | server-side drafts nobody touched for this many days are pruned on the member's next save and never read back. same name and default as Discourse's. |
| `max_assigned_topics` | posting | int (1-1000) | 10 | how many open assignments one admin can hold at a time (discourse-assign module). same name as Discourse. |
| `topic_views_heat_low`, `topic_views_heat_medium`, `topic_views_heat_high` | posting | integer (0-10000000) | 0 | a card's view count turns warm, hot, then on fire once it reaches these. 0 turns that step off; all three start at 0 here (Discourse ships them on). same names as Discourse's. public, so cards can read them |
| `topic_post_like_heat_low`, `topic_post_like_heat_medium`, `topic_post_like_heat_high` | posting | number (0-1000) | 0 | the like count turns warm, hot, then on fire once likes per post reach these. likes per post = the root post's likes divided by the posts in the thread (root + replies), close to Discourse's topic likes over posts. 0 turns that step off; all start at 0. same names as Discourse's. public |
| `min_password_length` | users | integer (12-128) | 12 | how long a new password has to be, counted in characters (an emoji counts once). checked on sign-up, on change password, on the Accounts v2 upgrade and on the employee sign-in's password reset (`/api/relay/password-set`). 12 is the hard floor, so this can only make it stricter. same name as Discourse's. public, so the forms can show the right minimum |
| `password_unique_characters` | users | integer (0-20) | 0 | a new password needs at least this many different characters. 0 turns it off. same places as `min_password_length`. same name as Discourse's. public |
| `max_new_accounts_per_registration_ip` | users | integer (0-100) | 0 | how many accounts one network can make per day (UTC); 0 means no cap. Discourse stores each account's IP; this forum never does. it counts under the same keyed hash IP bans use (HMAC with `PASSWORD_PEPPER`, IPv6 by /64) in `signup_ip.<day>.<hash>` rows in `site_settings`, and earlier days' rows are deleted on the next counted sign-up. the check and the count are one statement, and the slot is given back if the account can't be made. over the cap, `POST /api/auth/register` answers 429. same name as Discourse's. not public |
| `tos_url` | basic | string (500, link) | `/terms` | the terms of service link in the footer and on the sign-up consent boxes. the default is the built-in terms page (`api/legal.ts`); point it somewhere else, or clear it to show no link. an `https://` URL (no user:password) or a same-site path like `/terms`; `javascript:`, `data:`, `http:`, `//host` and backslashes are refused on save and skipped again when painted. still shown to guests while `login_required` is on, so people signing up can read it. same name as Discourse's. public |
| `privacy_policy_url` | basic | string (500, link) | `/privacy` | the privacy policy link in the footer and on the sign-up consent boxes. the default is the built-in privacy page (`api/legal.ts`). same rules as `tos_url`, and also shown to guests under `login_required`. same name as Discourse's. public |
| `faq_url` | basic | string (500, link) | empty | a link to the FAQ or guidelines in the footer. same rules as `tos_url` (hidden from guests under `login_required`). same name as Discourse's. public |
| `site_description` | basic | string (500) | empty | one line about the forum, shown on the about page (the `about` module). same name as Discourse's. not public: it only rides `GET /api/about` |
| `enable_welcome_banner` | basic | bool | on | guests and new members see a welcome banner on top of home (the `welcome` module). same name as Discourse's. not public: the banner rides `GET /api/welcome` |
| `welcome_banner_text` | basic | string (280) | empty | one line of plain text for the welcome banner; empty uses the built-in, translated welcome |
| `welcome_banner_new_member_days` | basic | int (0-365) | 7 | members see the welcome banner this many days after joining; 0 shows it to guests only |
| `send_welcome_message` | users | bool | on | new members get one welcome notification right after sign-up (the `welcome` module). same name as Discourse's |
| `welcome_message_text` | users | string (200) | empty | one line of plain text for the welcome notification; empty uses the built-in, translated one |
| `translation_use_gemma` | localization | bool | off | the `translate` module uses Workers AI's `@cf/google/gemma-4-26b-a4b-it` instead of `@cf/meta/m2m100-1.2b`. did better than m2m100 on 6 of 10 sample sentences in a small side-by-side (2026-12-17; it still garbles the rarest languages), about the same neurons. opt-in until a bigger, blind test says otherwise. still Cloudflare-hosted with zero data retention. flipping it translates posts afresh (the model is part of the cache hash). not a Discourse setting |

## the country switches

all three start off, and all three are Wempo's call. this isn't legal advice.

### `eu_consent_age_enforced`

**when to use it:** you want optional things that rest on consent to follow each
European country's own age for agreeing alone (GDPR article 8).

**what it does:** the recovery email is the one optional thing here with its own
consent box, so that's what it covers. a member can only add one if they're old
enough by the country on their account *and* the one Cloudflare sees. if they
aren't, the answer is the same "isn't switched on here yet" as when email is
off, with no mention of an age.

**what it doesn't do:**

- it never blocks a sign-up or an account. accounts rest on the contract with
  the member (section 3 of `/privacy`), not on consent, and nothing optional is
  asked for at sign-up, so there's nothing there to gate.
- it doesn't remove a recovery email someone already has.
- the forum only keeps an age group, so everyone in "13-15" counts as 13. in a
  country that says 14 or 15, someone who is already 15 can't add one yet
  either. they can still save backup codes and use a passkey.
- it does nothing for Switzerland, which has no fixed age.
- it doesn't update itself. rows with `verified: false` weren't read in the law
  or on an official page, so check those before you rely on them.

### `national_minimum_age_enforced`

this is a different kind of law: a minimum age to *use* a social network, not to
agree to data use.

**when to use it:** you've decided the forum should follow these laws. whether
Greece's Law 5350/2026 covers a forum this small, run from outside the EU, isn't
clear, so Wempo decides.

**what it does:** from 1 January 2027, someone who picks Greece, or whose
connection is there, can't make an account in a year when they turn 14 or
younger. Greece counts everyone's birthday as 1 January, so only the birth year
matters: in 2027 that's anyone born in 2013 or later. the refusal is the
sign-up form's usual neutral one, and nothing is stored.

**what it doesn't do:**

- it does nothing before the law's start date, even when it's on.
- it doesn't touch members who already joined.
- it doesn't check anyone's real age. it goes by what people type in.
- it doesn't edit the terms. `/terms` only names the usual minimums, so add a
  line there before you turn this on.

### `uk_block_enabled`

**when to use it:** the forum can't meet the UK's online safety rules right
now, and closing it there beats running it without them.

**what it does:** a request Cloudflare places in the UK (`GB`) gets a short 451
page, or JSON with the code `uk_unavailable` on `/api`, `/mcp` and `/a2a`.
that's posts, chat, DMs, search, feeds, the sitemap, uploaded images and
sign-up. it's the same on every address the forum answers on. nobody anywhere can sign up with the UK as their country either.
members in the UK can still sign in, but that only lets them download their
data, delete their account and sign out. they can't read anything, and the
session they get back leaves out who invited them, unread counts and the
welcome post. `/privacy`, `/terms`, `/take-it-down` and `/report-illegal` stay
open to everyone. staff in the UK can open the desk's site settings, so you can
turn it off again from there, but not reports, posts or members.

**the log:** every time the switch really changes, the date and "on" or "off"
are saved in the same step, as a `uk_block_log.<time>` row in `site_settings`.
nothing in the forum edits or deletes those rows. the owner's
`GET /api/admin/settings` returns the last 100 as `ukBlockLog`, newest first.

**what it doesn't do:**

- it doesn't delete or hide UK members' accounts or posts. everyone else still
  sees them.
- it doesn't cover the Isle of Man, Jersey or Guernsey. they have their own
  country codes (`IM`, `JE`, `GG`) and their own laws.
- it doesn't block a request with no known country.
- it doesn't close the blog or Wempo Accounts. those are separate Workers with
  their own code.
- a UK member's download has their uploaded pictures listed, but not the
  picture files, because images are blocked. they can email for those.
- it goes by where the connection comes from, so it can be wrong about someone.
- it doesn't replace the UK paperwork for the time the forum was open there.

if the settings can't be read, UK requests are blocked until they can. new
routes are blocked for the UK by default: the allowlist is in
`api/core/uk-block.ts`, and `tests/uk-block.test.ts` checks every route.

## naming (for people coming from Discourse)

the forum aims to feel familiar if you've run Discourse. so:

- typed settings use **Discourse's setting name** when one exists
  (`global_notice`, not `site_notice`), with the same meaning;
- a new module that matches a Discourse plugin uses **the plugin's name** as
  its id where it fits (for example `discourse-solved`);
- categories use Discourse's category names in the code
  (`basic`, `posting`, `users`, `onebox`, `spam`, ...).

## API

- `GET /api/admin/settings` (owner only) returns
  `{ categories: [{id, labelKey}], settings: [...] }`. each setting has
  `key`, `kind` (`module` or `setting`), `category`, `type`, `labelKey`,
  `descriptionKey`, `default`, `value`, `changed`, `locked`, plus `min`/`max`,
  `maxLength` or `choices` where they apply, and for modules `reason`,
  `envVar`, `deps` and `dependents`.
- `PUT /api/admin/settings` (owner only, CSRF, write rate limit) with
  `{"key": "global_notice", "value": "back in 5 :3"}` saves one value;
  `{"key": "global_notice", "reset": true}` puts it back to its default.
  module keys are module ids (`{"key": "chat", "value": false}`). a locked
  module, an unknown key or a value of the wrong type or size answers `400`.
  the write lands only while you're still an unbanned owner.
- **public settings** (marked `public` in the registry) that the owner
  changed ride every page as `<meta name="site-settings" content="{...}">`
  (JSON, attribute-escaped) and `GET /api/site` as `settings`.
  `public/js/site-settings.js` reads them; nothing private is ever public.

## adding a setting

1. add an entry to `SETTINGS` in `api/core/site-settings.ts`: `key` (the
   Discourse name if there is one), `category`, `type`, `default`, limits
   (`min`/`max`, `maxLength` or `choices`), `labelKey`, `descriptionKey`, and
   `public: true` only if the browser needs it and it's safe for everyone;
2. a public setting also goes in `PUBLIC_SETTING_DEFAULTS` in
   `public/js/site-settings.js` (a test keeps the two equal);
3. its label and description in every `public/locales/*.json`;
4. read it on the server with `getSetting(env, key, request)`;
5. add a row to the table above (a test checks every key is documented).
