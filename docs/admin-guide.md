# admin guide

hey admins (and owner)! this page is for you. regular users never see these
tools. for a section-by-section walk through the moderation desk, check the
[moderation desk reference](moderation.md); this page is the big-picture
overview. thanks for helping keep the forum chill :3

## roles

| role | can do |
|---|---|
| user | read, post, reply, react, chat, report |
| admin | everything a user can, plus the moderation desk, posting on the Updates board, marking suggestions resolved or declined, pinning and locking posts, slow mode, tags, and editing any post's tags |
| owner | everything an admin can, plus promoting members to admin and demoting admins |

notes:

- admins and the owner are listed under **admins** on Who's Online,
  unless they go invisible.
- the owner's account can't be banned, demoted or bulk-hidden from the desk,
  and admins can't use the bulk tools on their own posts.
- role changes take effect on the user’s next request; nobody needs to sign
  out.

## the moderation desk

open **moderation desk** from the **account** menu in the header (on phones,
from **more** in the bottom bar) while signed in as an admin or the owner. usees never see
the entry. its sections:

- **overview** — the front page of the desk, with a tile for each section.
- **post reports** and **profile reports** — what users have flagged. each
  report lets you dismiss it, hide the post, or ban the user. **recent
  activity** shows the user’s 10 newest posts at a glance, and **hide posts**
  cleans up a spam run (1–50 of their newest public posts) in one step.
  - **claim** a post report so other admins know you're handling it ("claimed
    by @name"); anyone who’s an admin can release it, and resolving or dismissing
    the report clears the claim. profile and DM reports can't be claimed yet.
  - **admin notes**: inside **recent activity** you can add short notes
    about the user (up to 500 characters) and delete them. only admins ever
    see them: not on profiles, feeds, search, exports, agent tools or page
    previews, and never the user they're about.
- **hidden posts** — everything hidden by admins plus everything by actively
  banned user. hidden posts can always be restored; nothing is deleted.
- **bans & users** — ban a user for a set time or permanently, search
  users to unban them. timed bans lift on their own when they expire.
- **appeals** — banned users can appeal; approve or deny here.
- **word filter** — the list of masked words and patterns. plain words match
  whole words; `/regex/` and `*glob*` entries keep their pattern power. saving
  an empty list turns the filter off.
- **rules** — edit the house rules shown on the rules page.
- **images**, **avatars**, **profile CSS** and **GIF library** — uploads and
  profile styling waiting for approval. nothing a user uploads goes public
  until it's approved here.
- **Chat log** and **DM log**.
- **DM reports** — DMs a user reported with **report
  conversation**. read them in the DM log, then resolve.
- **AutoMod** — everything AutoMod did, with its reason. restore a hide right
  there; lift an AutoMod ban from **bans & users** like any other ban.
- **tags** — create the tags people can add to their posts (up to 50 in
  all). each tag has a slug of 2–24 characters (a–z, 0–9 and `-`), used in
  its page address `/tag/<slug>`, and a label of up to 24 characters.
- **branding** — the forum's name, tagline and footer. an empty box goes back
  to the default.
- **visits** — the private visit totals: visits per day, the most visited
  kinds of page and the referring sites, for the last 7 or 30 days. only
  totals are kept (see [Privacy: what the forum counts](using-the-forum.md#privacy-what-the-forum-counts)).
  if counting is switched off (`ANALYTICS_ENABLED`), the page says so and
  older totals show until they expire.

the full details, including exactly what users see after a hide or a ban,
are in [moderation.md](moderation.md).

### banning with care

the ban form has an option to also block the user’s known networks. it
refuses sign-in and new accounts from every network address they've signed in
from, and unbanning removes it. shared connections (schools, homes, cafés)
get blocked too, so only use it when you really need it.

## admin tools on a post

on a post, admins get a **admin** menu inside **more**:

- **pin** / **unpin** keeps a post at the top of the feed.
- **lock** / **unlock**: a locked post shows "this post is locked" and
  no reply box. users can't reply on the site or through the agent (MCP)
  reply tool; admins can’t either. reading, reactions and edits to existing
  replies carry on, and unlocking brings replies back. you can add an
  optional reason (up to 200 characters, one line). the reason and who
  locked the post are shown to admins only.
- **suggestion status** (Suggestions board): mark an idea resolved or
  declined, or reopen it.
- **slow mode**: one reply every 30 seconds, 1 minute, 5 minutes or
  15 minutes, or off. the post shows a "slow mode" note, and a user who
  replies again too soon is asked to wait. admins are never slowed down.

admins can also edit any post's tags from the same post page.

## AutoMod API

AutoMod is an optional automatic moderator: a program you run yourself polls
the forum and acts on what breaks the rules. it ships **switched off**. (it is
switched on for wempos-forum.com, where the owner runs the program.) the
API answers 404 unless `AUTOMOD_ENABLED = "true"` is set in `[vars]` **and**
the `AUTOMOD_KEY` secret is set (`wrangler secret put AUTOMOD_KEY`). the key
alone never turns it on.

every request sends `Authorization: Bearer <AUTOMOD_KEY>`. a wrong or missing
key gets 401. AutoMod has no account, no cookies and no session.

- `GET /api/automod/queue?after=<cursor>&limit=<1-50>` lists new posts,
  replies, Lobby messages, wall posts, profile edits and **reported** DM
  conversations, oldest first, and returns the next `cursor`. leave out
  `after` to start from now. nothing written by an admin or the owner ever appears, and no
  DM appears unless one of its two members reported it.
- `POST /api/automod/action` with
  `{"type", "id", "action", "reason", "ban_hours"}`. `type` is one of `post`,
  `reply`, `lobby`, `wall`, `profile` or `dm` (a DM message in a reported
  conversation). `action` is one of:
  - `hide` hides a post or reply, the same way admins hide one.
  - `ban` bans the author. bans last at most 24 hours (longer requests are
    cut to 24), and the member can appeal like any other ban.
  - `report` flags the item for admins on the desk's AutoMod page.

AutoMod can never act on admins or the owner (403). repeating an action does nothing new.
every action shows on the desk's **AutoMod** page with its reason, and its
bans read "AutoMod: …". admins undo anything with the normal restore and
unban.

if the key ever leaks, anyone holding it can hide posts and hand out 24-hour
bans to members (never admins or the owner) at about 45 actions a minute. revoke it at
once: `wrangler secret delete AUTOMOD_KEY` switches the API off within
seconds (every `/api/automod/*` path answers 404 again), or
`wrangler secret put AUTOMOD_KEY` with a fresh random value rotates it so
the old key gets 401 (then give your runner the new one). setting
`AUTOMOD_ENABLED` to anything but `"true"` and redeploying also switches it
off. then check the desk's **AutoMod** page and use restore and unban on
anything the leaked key did.

## what a hide or ban does

hiding is the forum's main tool, and it's always reversible:

- hidden posts and posts by actively banned members disappear from every
  public place: feeds, search, profiles, notifications, the Showcase gallery,
  tag pages, RSS feeds, link previews, saved lists, counts and the leaderboard.
- admins still see them on the desk, with spoilers shown, so you can judge
  what was really posted.
- when a ban ends or a post is restored, everything comes back on its own.

## running the forum's traditions

- **forum news board**: only admins can post there. use it for site news.
- **ideas & suggestions**: members vote with likes and dislikes; mark each idea
  resolved or declined when it's handled.

## when something's wrong

- a bug in the forum: post in **help & bugs**, or open an
  issue on GitHub.
- a security problem: follow [SECURITY.md](../SECURITY.md) — never post it
  publicly.
- releases and database changes are handled by the maintainers; see the
  [release checklist](release-checklist.md).

## Trying an old-forum import before you do it

The **bring your community in** page in the admin panel counts everything in
your backup before you press go. If you're comfortable with a command line,
you can run the same check on your own computer first, from a copy of this
repository:

```
pnpm import:check phpbb backup.sql --list missing.tsv
```

Use `phpbb`, `xenforo`, `discourse`, `mybb` or `flarum`. It says how much
would come over, what can't, and how many days it takes on the free plan.
Nothing is uploaded, and it never prints post text, email addresses or
passwords. `missing.tsv` lists everything that can't come over; it can hold
names of boards and files, so treat it as private.

NodeBB is the exception: it needs no backup. Pick **NodeBB** on the import
page, give your old forum's `https://` address, and your new forum reads it a
bit every minute, the way a visitor who isn't signed in would. Boards that
need a sign-in stay out and are listed. It goes best once people have stopped
posting on the old one.

You can do the whole import with one command too, which is handy for a big
backup. On the import page, pick your old forum, fill in its name and
address, tick the boxes, open **use one command instead** and make your
command. You need [Node.js](https://nodejs.org/) and
[pnpm](https://pnpm.io/installation), then, in a copy of this repository:

```
pnpm install
pnpm import:run backup.sql https://your-admin-address
```

It asks for the key from the page, reads the backup on your computer, shows
how much will come over, and asks before it starts. The backup file itself is
never uploaded. If it gets cut off, run the same command again. Paste the key
only when the command asks for it: anyone who has it can put posts in your
forum until the import starts.
