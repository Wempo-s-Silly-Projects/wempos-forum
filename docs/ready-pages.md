# Ready-made pages

Every page a guest can read is also a plain file on Cloudflare's network. A file costs nothing to serve: no Worker runs, no database is asked, and there's no daily limit. So a crowd or a crawler can read all day, even when the forum's own Worker has used up its free 100,000 requests.

Members don't get these files' answers: their browser asks the forum, as always.

## How it works

1. **The log.** Triggers in `migrations/0310_page_changes.sql` write a row to `page_changes` for every change a guest could notice, whichever code made it. Every bump of `guest_cache_gen` has exactly one row with `bumps = 1`.
2. **The publisher** (`api/ready/hub.js`, `publisher.js`), one Durable Object, looks after every write and every minute. It takes away every file that mentions what changed and publishes that first. Only then does it make new pages.
3. **Making a page** (`build.js`) asks the forum's own Worker for it, as a guest. All rules about who may see what stay in one place.
4. **The place** (`cloudflare-target.js`): a second Worker with only files, in front of the forum's Worker (`ready/wrangler.toml`). An address with no file goes on to the forum.

Taking a file away is always safe. Leaving one isn't. So whenever something doesn't add up, everything goes: a gap in the log, a new release, a change of settings, a kind of change the publisher doesn't know.

## Search

`search-files.js` makes files that let the reader's browser search every thread by itself (`public/js/read/static-search.js`). How they're laid out is at the top of `search-files.js`.

- A thread's text comes from its own page, so search can't know more than a guest. An unlisted thread keeps its page and isn't in search.
- A thread is in search only while its page has a file. What takes the page away takes it out of search in the same publish.
- Search goes up once every page was made. Until then, and when a file is missing, the browser asks the forum.
- If the files can't be made, all of search goes until the next release, and the pages stay. That's also so above 5,000 search files, which takes thousands of very long threads.
- Measured with 12,000 real threads: 1,407 files, 26 MB. A new thread changes 6 files. Taking an old one out took up to 1.1 s of computing. Everything from nothing wrote 43,600 rows of the 100,000 a free Durable Object may write in a day.

## What makes sure a hidden post is gone

- "Mentions" is too much on purpose: every whole number and every one-word value in a page's data counts (`mentions.js`). A number counts as a member's too unless `mentions.js` knows it isn't one (a count, a post's or board's own id), so a new field is safe before anyone lists it.
- The sitemap is made again once an hour for new posts, because it reads every thread. A removal still takes it down and remakes it right away.
- A page is only published after the log was read again, so nothing hidden while it was being made gets out.
- When the publisher can't be reached after a write, or a change waits longer than 40 seconds, the forum itself takes every file away (`checkReady` in `ready.js`). An upload that's still on its way then stops.
- Files have `Cache-Control: no-cache`, so browsers ask again each time.
- The files Worker has no address of its own and no preview addresses. An older version could still hold a hidden post.
- `tests/ready-changes.test.js` fails when a guest's page reads a table the log doesn't watch.

What can't be helped: when Cloudflare's own API is down, nobody can take a file away until it's back.

## What's different on a page from a file

- Like, reaction and view counts aren't in it, and reading it isn't counted as a view.
- "Who's online" isn't in it.
- `Accept: text/markdown` gets the normal page. Agents have `/mcp` and `llms.txt`. Fediverse servers find their version through a link in the page.

There are no files while the forum is in maintenance, asks everybody to sign in, or has the site lock on.

## Switching it on (Cloudflare)

It's off until all of this is there:

1. Migrations `0310` and `0590` are applied.
2. The forum's Worker has its settings: `FILES_ACCOUNT_ID` and `FILES_SCRIPT` as vars in `wrangler.toml` (for beta `wempos-forum-beta-files`). With `FILES_SCRIPT` there, the [release train](release-train.md) puts up the files Worker after a release, when it's missing or `ready/` changed. It starts with no files, so visitors don't notice.
3. `FILES_TOKEN`, a secret of the forum's Worker: an account API token for **the files Worker only** (scope "Specified Workers", role Editor), so it's made after step 2. Never put it in a file or a chat.

## Switching it off

Set `READY_PAGES = "off"` and release: the publisher takes every file away within a minute.

Don't take away the token or the binding first. Files that are up would stay, with nobody left to remove them.

## On your own server

Put `READY_PAGES=on` in `data/forum.env` and restart. The files are in `data/ready/` and are made again after every restart. Taking the line away switches it off.

## Limits (Cloudflare's free plan, read 2026-12-31)

- The service worker (`/sw.js`), which every new visitor's browser asks for, is a free file too.
- 20,000 files of at most 25 MiB: the publisher stops at 18,500 files, so search has room, the 12,000 threads with the newest activity first. Older ones are answered by the forum, like before.
- A run of a Worker may ask the database 50 questions, so every page is made in a run of its own.
