# Modules: switch whole features on or off

Wempo's Forum is built so a small forum or a self-hosted copy only runs what
it wants. Each optional feature is a **module**. A module that is off is
gone: its API routes answer `404`, its browser code is not loaded, and its
menu entries are hidden. Nothing is half on.

The list lives in one place: `api/core/modules.ts`.

## The modules today

| Module | What it is | Default | Env switch |
|---|---|---|---|
| `automod` | Optional local AutoMod runner can read its queue and apply bounded actions. WemposClaude's internal review is report-only and is documented under `wemposclaude`. | on, once set up | `AUTOMOD_ENABLED = "true"` and the `AUTOMOD_KEY` secret |
| `analytics` | Aggregate page-view counts (no cookies, no visitor data) | on, once set up | `ANALYTICS_ENABLED = "true"` |
| `web-vitals` | Anonymous page-speed reports | on | `MODULE_WEB_VITALS=off` |
| `captcha` | The Anubis CAPTCHA in front of the forum | read-only | `CAPTCHA` (`anubis` or `off`) |
| `chat` | The chat lobby and direct messages | on | `MODULE_CHAT=off` |
| `polls` | Polls on threads | on | `MODULE_POLLS=off` |
| `wall` | Posts members leave on each other's profiles | on | `MODULE_WALL=off` |
| `fun` | The fun extras members can switch on for themselves | on | `MODULE_FUN=off` |
| `saturday-fools` | The Saturday joke (needs `fun`) | on, once set up | `SATURDAY_FOOLS = "on"` |
| `link-previews` | The "show link preview" button | on | `MODULE_LINK_PREVIEWS=off` |
| `embeds` | Video, audio and 3D players for links in posts | on | `MODULE_EMBEDS=off` |
| `search` | Full-text search of every post body (D1 FTS5 in its own database, binding `SEARCH_DB`): the `/search` page, the header search box opens it, and `GET /api/search/full`. Results obey the visibility law; spoilers stay masked. The classic people-and-threads search (`GET /api/search`, `/?q=`) is core and stays on. Needs the `SEARCH_DB` binding; the owner builds the index once ([self-hosting](self-hosting.md#13-full-text-search-optional)) | **off**, and off until set up | `MODULE_SEARCH=off`, setup: `SEARCH_DB` |
| `wemposclaude` | WemposClaude answers when tagged in posts, replies, the public Chatroom, 1:1 DMs or group DMs. Private conversations are read only after a participant explicitly mentions it; the assistant is never added as a human DM member, and only that conversation's visible recent messages are sent to Workers AI. It obeys block and ban visibility, answers each source once, uses the normal word filter, and has global/per-member daily caps. Its AutoMod path is report-only and has its own forum-wide daily cap (200 reviews), so it never spends a member's 10 daily tags or the members' 300-a-day cap: it reviews public posts/replies and Chatroom messages at write time plus a bounded nightly sweep, and never reads unreported private DMs or hides/bans automatically. Reports appear in the Admin Desk AutoMod log. Chatroom and 1:1 DM replies also appear in the existing Chat & DM log. Needs the `AI` binding and a `WemposClaude` account. Workers AI [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), read 2026-11-23 | **off**, and off until set up | `MODULE_WEMPOSCLAUDE=off`, setup: `[ai] binding = "AI"` |
| `wempogpt` | WempoGPT answers when tagged in the public Chatroom, 1:1 DMs or group DMs. Private context is limited to the conversation where a participant mentioned it; WempoGPT is not added as a DM member. It uses its own Workers AI profile and conservative daily caps, and its module can be enabled independently from WemposClaude. Needs the `AI` binding and a `WempoGPT` account | **off**, and off until set up | `MODULE_WEMPOGPT=off`, setup: `[ai] binding = "AI"` |
| `clef-sorter` | WempoGPT's first-pass sorter: after a public post, reply or Chatroom message is written, one Cloudflare Clef-flash call (`@cf/cloudflare/clef-flash`, in `waitUntil`, never on the request path) sorts it into fine / spam / abuse with probabilities. Report-only: spam or abuse at 0.90 or more files one AutoMod report for admins; it never hides, bans or replies. Skips staff, the AI bots, anything a logged-out reader can't see, and tiny messages (under 10 characters once emoji, `:shortcodes:` and spaces are gone) unless they carry a link. Capped at 300 calls a day (about 1,350 of the 10,000 free daily neurons at most). Verdicts are kept in `clef_sorts` for tuning. Needs the `AI` binding, `AUTOMOD_ENABLED = "true"` and the `wempogpt` module | **off**, and off until set up | `MODULE_CLEF_SORTER=off`, setup: `[ai] binding = "AI"` |
| `translate` | Auto-translated posts: a post or reply the reader's browser detects (on-device, `lang-detect.js`) as another language shows in the reader's interface language, with "Translated from …" and a **Show original** toggle under it. Posts already in the reader's language never leave the browser. Only prose goes to the model: code, inline code, link targets, URLs, @mentions, :shortcodes:, math and every line holding a spoiler stay as written. Served by `GET /api/posts/:id/translation?from=&to=` under the visibility law (canViewPost), rate limited per reader, run through the word filter, and cached per post and language pair with a hash of the body it came from (migration 0104; an edit makes a fresh one, deleting the post deletes them). A daily cap (150,000 translated characters forum-wide) keeps it inside the Workers AI free allocation; past it readers see the original until 00:00 UTC, with no paid fallback. Privacy: the post text (never the reader's identity) goes to Cloudflare Workers AI's `@cf/meta/m2m100-1.2b`, the same provider that already hosts the forum. Needs the `AI` binding ([pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), read 2026-12-15). Replaced read aloud | on, once set up | `MODULE_TRANSLATE=off`, setup: `[ai] binding = "AI"` |
| `discourse-details` | Collapsible sections: `[details="title"]` … `[/details]` (add ` open` to start open) folds text into a `<details>` box, nested up to 4 deep. Same tag as Discourse's discourse-details plugin. See [markup](markup.md) | **off** | `MODULE_DISCOURSE_DETAILS=off` |
| `footnote` | Footnotes: `^[inline note]`, or `[^id]` with a `[^id]: note` line. Each becomes a numbered button that opens the note in place, and the notes are listed under the post. Same syntax as Discourse's footnote plugin. See [markup](markup.md) | **off** | `MODULE_FOOTNOTE=off` |
| `discourse-local-dates` | `[date=2026-12-24 time=18:00 timezone="Europe/Paris"]` shows in each reader's own time zone and language. Same tag as Discourse's discourse-local-dates plugin (its `format` option is ignored). See [markup](markup.md) | **off** | `MODULE_DISCOURSE_LOCAL_DATES=off` |
| `checklist` | `[ ]`, `[x]` and `[X]` render as checkboxes, and the author can tick them (saved as a normal edit; `[X]` is final). Same marks as Discourse's checklist plugin. See [markup](markup.md) | **off** | `MODULE_CHECKLIST=off` |
| `discourse-graphviz` | Discourse's Graphviz plugin: ```` ```graphviz ```` or ```` ```dot ```` code blocks become diagrams. Graphviz itself is EPL-2.0 with no GPL secondary licence, so it is **not** loaded (owner's pick, 2026-12-17): `public/js/graphviz.js` reads the DOT language and turns it into a Mermaid flowchart, drawn by the existing Mermaid renderer (strict mode, DOMPurify, lazy). Carries over nodes, labels, shapes, edges with labels and dashed/bold/dir styles, `rankdir` and `cluster…` subgraphs (up to 500 nodes + edges); colours, ports, record fields, HTML labels and engines other than dot are ignored. Discourse's `[graphviz]` BBCode isn't parsed; anything unreadable stays the plain code block | **off** | `MODULE_DISCOURSE_GRAPHVIZ=off` |
| `discourse-templates` | Discourse's templates plugin (once discourse-canned-replies): canned replies. Staff keep a shared library of saved replies (title + Markdown text) from a panel under the switch on Site settings (`GET`/`POST`/`PUT`/`DELETE /api/admin/canned-replies`, at most 200, text up to 5000 characters). A 📋 button in the composer toolbar opens a searchable list (titles and text both searched, `GET /api/canned-replies`); a pick goes in at the caret, after any selection, never over it, and is undoable. Who gets the button: the `canned_replies_groups` setting (Discourse's name), `staff` by default or `members` for everyone signed in; only staff ever write replies. Each pick bumps a private use count (`POST /api/canned-replies/<id>/use`) that sorts the list, most used first; members never see it. Discourse stores templates as topics in a private category, but every board here is public, so replies live in `canned_reply.<id>` rows in `site_settings` (no migration). Personal (private) templates are not in v1. | **off** | `MODULE_DISCOURSE_TEMPLATES=off` |
| `topic-templates` | Discourse's per-category topic template (A12, core in Discourse): post templates. Admins give any board a starting text from a panel under the switch on Site settings (`GET`/`PUT`/`DELETE /api/admin/board-templates?board=<board>`, text up to 5000 characters; saving a blank box removes it). The new-post composer loads the templates fresh when it opens (`GET /api/board-templates`, signed in; members never get the staff-only boards' templates) and puts the board's template into an EMPTY body (a restored draft or typed text wins). Picking another board swaps the text only while it still matches the template that went in; anything the member wrote is never overwritten. A "reset to template" link puts it back, asking first when the text was changed. Fills are announced to screen readers, and an untouched template is never saved as a draft. Plain text only, never rendered as HTML; a sent post keeps no link to its template. Stored as `board_template.<board>` rows in `site_settings` (no migration). Replies get no template; Discourse's form templates (`enable_form_templates`, structured fields) are not in v1. | **off** | `MODULE_TOPIC_TEMPLATES=off` |
| `topic-timers` | Discourse's topic timers (A5, core in Discourse): post timers. Admins schedule a post to close or reopen at a set time from a "post timers" panel under the post (`GET`/`PUT`/`DELETE /api/admin/post-timers?post=<id>&kind=close\|open`, presets of 1 hour / 1 day / 1 week or an exact local time, stored in UTC, at least 1 minute and at most 1 year ahead; root posts only). Everyone who can see the post gets a neutral notice (`GET /api/post-timers?post=<id>`: kind and time in their own time zone, never who set it). The Worker's every-minute cron fires due timers: close adds a `thread_locks` row, reopen removes a lock made before the timer was set (a later manual lock wins). Before firing it re-checks that whoever set the timer is still an admin and not banned, and it deletes each fired row by key and value, so a re-run or a replaced timer never fires twice. Overdue timers run on the next cron tick. Stored as `topic_timer.<post>.<close\|open>` rows in `site_settings` (no migration). Discourse's other timer kinds (auto-delete, bump, publish to board, delete replies) are not in v1. | **off** | `MODULE_TOPIC_TIMERS=off` |
| `discourse-reactions` | Discourse's reactions plugin (C5): emoji reactions on posts and replies. Admins pick the set in Site settings (`discourse_reactions_enabled_reactions`: Unicode emoji only, space separated, up to 10; default ❤️ 👍 😆 😮 👏 🎊 🤗) and the main reaction the like button wears (`discourse_reactions_reaction_for_like`, default ❤️; likes themselves are unchanged). Members pick one reaction per post (picking another switches, picking yours again removes it): `PUT`/`DELETE /api/post-reactions?post=<id>`, checked against the set on the server. Counts for up to 50 posts in one grouped read (`GET /api/post-reactions?posts=1,2,3`) on the post page only, with your own pick marked; hidden posts and banned members' reactions are left out. An emoji dropped from the set keeps its rows and still shows its count, but can't be picked (frozen). Stored in `post_emoji_reactions` (migration 0109); in the account-deletion sweep. Who-reacted lists are not in v1. | **off** | `MODULE_DISCOURSE_REACTIONS=off` |
| `user-card` | Discourse's user card (D5, core in Discourse): a plain click or tap on a post's author name or avatar opens a small card under the author line instead of leaving the page (ctrl/cmd/shift/middle clicks still open the profile). One read per open (`GET /api/user-card/<username>`), cached in the page for a minute and shared by repeat clicks; nothing on hover, nothing preloaded. Shows avatar (owner crown), @username, role chip, join date, a one-line bio excerpt (200 characters, plain text) and one post count (public posts only, unless it's your own card or you're staff), plus "view profile" and "message" (signed-in, not yourself, chat on; the DM route still checks blocks and DM settings). Private (D8 hidden), block-paired and actively banned accounts get the minimal card (name, avatar, one line), and the API sends nothing else for them. Escape, the close button or a click outside closes it; focus goes back to the name or avatar. Discourse's local time on the card isn't in v1 (we don't store time zones). | **off** | `MODULE_USER_CARD=off` |
| `banner` | staff (admins and the owner) pick one public post as the site banner from the post's staff menu ("make banner"); everyone who can see that post gets a bar under the header with a plain-text excerpt and a link, until they dismiss it. `GET /api/banner`, `PUT`/`DELETE /api/admin/banner`. Discourse's banner topic, rebuilt against advisories GHSA-8v26-9f7h-jc8x, GHSA-5f4f-35fx-gqhq and GHSA-5mm6-j5vq-6884 | **off** | `MODULE_BANNER=off` |
| `welcome` | a welcome banner on top of home for guests and for members in their first `welcome_banner_new_member_days` days (never established members), dismissible per browser; plus one welcome notification right after sign-up. text, window and both halves are site settings (`enable_welcome_banner`, `welcome_banner_text`, `welcome_banner_new_member_days`, `send_welcome_message`, `welcome_message_text`). `GET /api/welcome`. Discourse's welcome banner + welcome message, rebuilt against advisories GHSA-5mm6-j5vq-6884, GHSA-5f4f-35fx-gqhq and GHSA-8v26-9f7h-jc8x | **off** | `MODULE_WELCOME=off` |
| `unlist` | staff (admins and the owner) unlist a post from its staff menu: it drops out of the feed, categories, search, tags, profiles, the showcase, RSS, the sitemap and the MCP tools for members, guests and robots, but its link keeps working and staff still see it in lists. Stored as `unlisted.<id>` rows in `site_settings`; turning the module off lists everything again. `PUT`/`DELETE /api/admin/threads/:id/unlist`. Discourse's unlisted topics, rebuilt against advisories GHSA-qf99-xpx6-hgxp and GHSA-h2q4-93mj-v5xr | **off** | `MODULE_UNLIST=off` |
| `pin-options` | staff pin a post with an end date (it unpins itself for everyone once the day is over) and choose whether it is pinned on the home feed too or only in its board; members get an "unpin for me" button on pinned posts, and with the `automatically_unpin_topics` setting on (its default) opening a pinned post unpins it for that reader. Stored as `pin_until.<id>`, `pin_board_only.<id>` and `pin_cleared.<id>.<member>` rows in `site_settings`; unpinning drops them. While off, every pin shows everywhere until staff unpin it, like before. `PUT /api/admin/threads/:id/pin-options`, `POST /api/threads/:id/pin-clear`. Discourse's pin until / pin globally / automatically unpin, rebuilt against advisories GHSA-9c7p-fqc5-c24f and GHSA-8v26-9f7h-jc8x | **off** | `MODULE_PIN_OPTIONS=off` |
| `featured-link` | link posts: a root post can carry one outside link, shown as a host chip on its card (`rel="nofollow ugc noopener noreferrer"`, opens in a new tab). The author or staff add, change or remove it from the post's menu; authors can't change a locked post's link. Only absolute `http`/`https` links without credentials are kept (the server checks before saving, the card checks again before painting; `public/js/featured-link-url.js`). Stored as `featured_link.<id>` rows in `site_settings`; turning the module off hides every chip and keeps the links. `PUT`/`DELETE /api/posts/:id/featured-link`. Discourse's `topic_featured_link_enabled`, rebuilt against advisory GHSA-695w-7fv8-mxg3 | **off** | `MODULE_FEATURED_LINK=off` |
| `suggested-topics` | suggested posts: under a post, a short "keep reading" list of other posts, same board first, then the most recently active (never the post itself). The list goes through the feed's own filters (public roots only, banned authors, unlisted posts and blocks both ways), and the post it hangs off must be one you can read (404 otherwise), so it never shows a title the feed wouldn't. Each entry is only an excerpt (spoilers masked), the author's name and the board. How many and how old: `suggested_topics` and `suggested_topics_max_days_old` in Site settings. `GET /api/posts/:id/suggested`. Discourse's suggested topics, rebuilt against advisories GHSA-824f-66wh-xx3g and GHSA-32v2-x274-vfhr | **off** | `MODULE_SUGGESTED_TOPICS=off` |
| `fast-edit` | fast edit: select a bit of your own post and press Edit to type what it should say instead. Only that bit changes, and only when it appears exactly once in the post's raw text (and holds no masked spoiler); otherwise the full editor opens with a short note. Saving is the normal author edit (`PATCH /api/posts/:id`), so edit history, `post_edit_time_limit`, the word filter and the length cap all still apply. Client only. Discourse's `enable_fast_edit`, checked against advisory GHSA-xv43-5gcp-wgw8 (nothing here renders markup) | **off** | `MODULE_FAST_EDIT=off` |
| `about` | an `/about` page: the forum's name, the `site_description` setting, the staff list (the owner and admins; actively banned staff never show, and a row is only name and role) and a few public numbers (posts, replies, members, plus this week's posts and replies). The numbers count only what a guest could read: public chain, no banned authors, nothing unlisted. `GET /api/about`; while `login_required` is on guests get the usual sign-in 403. While off, `/about` is an honest 404. Discourse's about page, rebuilt against advisories GHSA-c4ch-cx6c-7rf7, GHSA-v3h7-c287-pfg9 and GHSA-rrpc-6h6v-cq9h | **off** | `MODULE_ABOUT=off` |
| `permalinks` | Discourse's admin permalinks: staff map an old path (from a site that moved here) to a post, a path on this forum or an https link, from a panel under the switch on Site settings (`GET`/`POST`/`DELETE /api/admin/permalinks`, at most 2000). A visit to a mapped path that is no page here gets a 301, keeping the visitor's query string. Only paths that already ended up a 404 are looked up, so real pages and files never pay for it. A source can't be a page or `/api/`, a path target can't be another permalink's source (no loops, one hop). A post target only redirects visitors who can see the post (others get the plain 404), guests under `login_required` are never redirected, and links must be https without credentials. Rebuilt against advisories GHSA-v5jw-rxc6-4cvv and GHSA-378j-ccw4-4fwh | **off** | `MODULE_PERMALINKS=off` |
| `screened-urls` | Discourse's screened URLs (screened emails are N/A: sign-up here takes no email). Staff list links or whole domains spammers use, from a panel under the switch on Site settings (`GET`/`POST`/`DELETE /api/admin/screened-urls`, at most 2000). After a new post, reply or edit, its links are checked detached from the write: every match is counted and logged on the entry (its last 10 matches: link, post, author, time, reported or not). "count matches" (Discourse's default) does nothing else; "flag for review" also files one AutoMod report per post, shown in the desk's AutoMod log. Monitoring, not enforcement: a post is never blocked or hidden, and staff authors are never flagged | **off** | `MODULE_SCREENED_URLS=off` |
| `dsa-reporting` | Discourse's illegal-content flag (`dsa_reporting_enabled`), for the EU Digital Services Act (Art. 16 notices). Adds an "it's illegal" part to the post report dialog: an optional law/country (max 200 characters), the report reason as the explanation, and a required accuracy statement. Nothing is hidden on report: these reports sort to the top of the desk queue and wait for an admin. Details and the decision audit live in `site_settings` rows `dsa_report.<reportId>`; staff read the audit list at `GET /api/admin/dsa-reports` (also shown under the switch on Site settings). The reporter gets a receipt and the outcome; the author is told only when the post is hidden, with the post, the law and the appeal route, and is never told who reported. **Signed-in members only**: guests are pointed at the About contact. Whether Art. 16 needs a guest route before this goes on in production is the owner's legal call | **off** | `MODULE_DSA_REPORTING=off` |
| `post-notices` | Discourse's post notices. Automatic ones are written detached after a post or reply is created: "new_user" on a member's very first post, "returning_user" when their previous post is older than `returning_users_days`. They show only to signed-in members who aren't the author, and only while the post is at most `old_post_notice_days` old. Admins can write a custom plain-text notice (max 400 characters) on any post from its Staff menu (`PUT`/`DELETE /api/admin/post-notices/:id`); custom notices always show. Painted with textContent above the body. Discourse's trust-level settings (`new_user_notice_tl`, `returning_user_notice_tl`) are N/A: no trust levels here | **off** | `MODULE_POST_NOTICES=off` |
| `composer-messages` | Discourse's composer messages: a small hint above the reply box of a post, fetched once when you start typing (`GET /api/composer-messages?postId=`). "don't feed the trolls" when you've reported the post or at least `dont_feed_the_trolls_threshold` members have; "get a room" when your last `get_a_room_threshold` replies each came right after the same member's reply in a post with 5+ people (never for a banned or blocked member); "dominating" when you wrote at least `dominating_topic_minimum_percent`% of a conversation of `summary_posts_required`+ posts. The last two start after `educate_until_posts` posts and show once per post. Only root posts the viewer can see, never their own. Text is painted with textContent. Rebuilt against advisories GHSA-4fx9-5m29-83p4 and GHSA-c5h6-6gg5-84fh | **off** | `MODULE_COMPOSER_MESSAGES=off` |
| `top-menu` | Discourse's `top_menu` and `default_homepage`: the order of the feed chips above the home and category feeds, and what a bare `/` opens on. Items: `latest` (Active), `new` (Newest, `?view=new`), `bookmarks` (`/bookmarks`) and `posted` (`/mine`); the last two show on the home feed for members only. Other Discourse items (`unread`, `hot`, `categories`, ...) are kept in the setting but skipped. Category feeds only take Active and Newest and always open on Active. With Newest as the home page, Active links to `/?view=latest`. Client only and presentation only: every list keeps its own server checks (Discourse's GHSA-v3h7-c287-pfg9 leaked homepage content to guests) | **off** | `MODULE_TOP_MENU=off` |
| `discourse-cakeday` | a 🎂 next to a member's name on posts and their profile on the UTC anniversary of the day they joined (from the first anniversary; a 29 February join counts on 1 March in other years, as in Discourse). posts carry only a server-computed `author.cakeday` boolean, so the join time still never leaves the server there. no birthdays: no date of birth is stored. same id as Discourse's discourse-cakeday plugin | **off** | `MODULE_DISCOURSE_CAKEDAY=off` |
| `emoji-picker` | A 🙂 button in the composer toolbar opens a searchable emoji grid (groups, skin tones, recently used, and the pride flags as `:name_flag:` shortcodes). It inserts plain emoji, so whatever `EMOJI_SET` is active draws them; the list loads only when the picker first opens. Like Discourse's composer emoji picker, built for the forum (no Discourse code, no extra library: Discourse's own picker loads none either) | on (owner ask, 2026-12-16) | `MODULE_EMOJI_PICKER=off` |

"On, once set up" means the module is off until its env switch (and secret,
if any) is in place, exactly as before modules existed.

## How a module decides

Each module is resolved in this order. The first rule that applies wins.

1. **Env hard-off.** `MODULE_<ID>=off` (the id upper-cased, `-` becomes `_`,
   for example `MODULE_LINK_PREVIEWS=off`) turns a module off. So does a
   module's own older switch not holding its "on" value: `AUTOMOD_ENABLED`,
   `ANALYTICS_ENABLED`, `CAPTCHA` and `SATURDAY_FOOLS`. Nothing in the
   desk can override an env hard-off.
2. **Setup.** A module that needs a secret stays off until it is set
   (`automod` needs `AUTOMOD_KEY`).
3. **The owner's choice** from the desk, stored in the `instance_modules`
   table (migration `0095_instance_modules.sql`).
4. **The default** in the registry.

Then **dependencies**: a module whose dependency is off is off too. Turning
`fun` off also turns `saturday-fools` off.

`MODULE_<ID>=on` does nothing: env can only switch a module off, never force
one on past the owner.

## Switching modules

### With env (hosting config)

Add a var to `[vars]` in your `wrangler.toml` and deploy:

```toml
[vars]
MODULE_CHAT = "off"
MODULE_EMBEDS = "off"
```

This is the right place for anything you never want on.

### From the desk

Owners (not admins) switch modules on the **Site settings** page of the
moderation desk (`/admin/settings`, see [site settings](site-settings.md)).
Each module is a switch with a short description, in its category. A switch
the server decides (an env hard-off, missing setup, or the read-only
CAPTCHA) is shown but locked. The page says what a module needs and what
turning it off also turns off, and **reset to default** drops the owner's
choice. The old `/admin/modules` link sends you there.

The page uses `GET /api/admin/settings` and `PUT /api/admin/settings` with
`{"key": "chat", "value": false}`. The older `GET /api/admin/modules` and
`PUT /api/admin/modules` with `{"id": "chat", "enabled": false}` still work.
All are owner-only; the writes need the CSRF token and are rate limited.

### For clients

`GET /api/site` is public and returns `{"modules": [...], "settings": {...}}`:
the public [site settings](site-settings.md) the owner changed, and the ids of the
modules that are on. It never includes env names, secrets or who changed
what. The page shell also carries `<meta name="site-modules-off">` listing
the browser-side modules that are off (no meta when none are), which
`public/js/site-modules.js` reads without a network request. Default-off
browser modules (the Discourse-parity ones) work the other way round: they
run only when `<meta name="site-modules-on">` names them, so a page without
the meta never switches one on by accident (`siteModuleOptedIn`).

## The rule for new features

Every **new** feature, including every Discourse-parity feature, ships as a
module with default "off". A self-hoster gets nothing they did not ask for;
the owner turns it on from the desk. Anything that sends data to a third
party stays default "off" forever.

A new module needs:

1. an entry in `MODULES` in `api/core/modules.ts` (`id`, `labelKey`,
   `descriptionKey`, `default: "off"`, `deps`, the API `paths` it owns, and
   `client: true` if it has browser code);
2. its label and description in every `public/locales/*.json`;
3. tests for both states: off answers `404` and loads nothing in the
   browser; on works.

Its tables are created by a normal migration on every deployment, whether
the module is on or not, so turning it on later needs no migration.
