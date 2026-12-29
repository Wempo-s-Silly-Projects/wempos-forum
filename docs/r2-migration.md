# Moving image storage from D1 to R2

**Status (2026-12-26): the code is written and tested against fakes, and does
nothing until `MEDIA_STEP` is set.** Production has no `MEDIA` binding, so
every image there stays in D1. Beta binds `MEDIA` to the bucket
`wempos-forum-r2`.

Why: the D1 database is capped at 5 GB on the free plan. It was about 165 MB
on 2026-12-26, and about 160 MB of that was image bytes. R2 has its own free
10 GB.

It covers post and reply attachments, gallery GIFs and avatars.

## The one switch: `MEDIA_STEP`

Set under `[vars]` (production) or `[env.beta.vars]` (beta). Unset, or without
the `MEDIA` binding, it is 0.

| Step | What happens | Way back |
|---|---|---|
| 0 | images live in D1, as always; queued R2 deletions still drain | |
| 1 | the minute cron copies old images to R2 and checks each one; D1 keeps everything | set 0 |
| 2 | new uploads are written to both D1 and R2 | set 1 |
| 3 | reads try R2 first, then D1 | set 2 |
| 4 | new uploads go to R2 only, and the cron swaps D1 bytes for a zero-length marker after a fresh check | set 3 with `MEDIA_RESTORE = "yes"` |

**Leaving step 4:** go to step 3 (2 and 1 also work) with
`MEDIA_RESTORE = "yes"`. Images that only live in R2 keep being served from R2
while the cron writes them back into D1. Don't go to step 0, and don't remove
the `MEDIA` binding, until the restore is done: at 0 an image that has only
its marker left is a 404. It is done when all three of these are 0:

```sql
SELECT COUNT(*) FROM r2_attachment_objects o WHERE NOT EXISTS
  (SELECT 1 FROM attachment_chunks c WHERE c.attachment_id = o.attachment_id AND length(c.data) > 0);
SELECT COUNT(*) FROM r2_gif_objects o WHERE NOT EXISTS
  (SELECT 1 FROM gif_chunks c WHERE c.gif_id = o.gif_id AND length(c.data) > 0);
SELECT COUNT(*) FROM users WHERE length(avatar_data) = 0 OR length(pending_avatar_data) = 0;
```

**Previews** share beta's database and bucket but run at step 0. Once beta is
at step 4, images that only live in R2 are 404s in a Preview. Nothing is lost.

## Before each step

1. Migrations 0142 to 0145 must be on that environment's database **before**
   it runs this code with `MEDIA` bound (NAME-PRESENCE ritual).
2. Move up one step at a time, only after the last one has finished its pass
   and an audit found no mismatch: every image's SHA-256 in R2 equals the one
   in D1.
3. Step 4 waits until `r2_usage.d1_fallbacks` stops growing at step 3, and
   until there is a backup of the image bytes. It is the only step that
   deletes anything.
4. **Production:** each switch needs Wempo's OK in his own words. R2 bills
   anything over the free allowance instead of blocking it.

## How it works

| Kind | Code | R2 key | Ledger table |
|---|---|---|---|
| Attachments | `api/attachment-media.ts` | `attachments/<id>` | `r2_attachment_objects` (0142) |
| GIFs | `api/gif-media.ts` | `gifs/<id>` | `r2_gif_objects` (0144) |
| Avatars | `api/avatar-media.ts` | `avatars/<user id>/v/<version>` | `r2_avatar_objects` (0145) |

- **Ledger:** a row means R2 holds this image, with the size and SHA-256 that
  R2 itself confirmed after the upload. Nothing is ever read from R2 without
  one, because an old bucket can hold stale objects. Keys named
  `avatars/<user id>` without `/v/` are old, and are never touched.
- **Marker:** when the bytes live only in R2, D1 keeps one zero-length chunk
  (or a zero-length avatar), so every "does this have an image" check, the
  approve step and the delete cascade work as before.
- **Reading bytes:** `attachmentBytes`, `gifBytes` and `fetchAvatarBytes` are
  the only functions that fetch bytes. Don't read the chunk tables directly:
  at step 4 they hold only markers. Who may see an image is decided before
  these are called, from D1 rows.
  The picture scanner looks in D1 first and calls these when it finds only a
  marker; if R2 can't answer, it waits and asks again the next minute.
- **Deleting:** `drainDeletions` in `api/core/media-store.ts` is the only code
  that deletes from R2. Removing the D1 row in any way removes the ledger row,
  and a trigger queues the object in `r2_deletions`. The cron deletes it
  within a minute or so, and only if nothing in D1 names it any more.
- **Failed writes:** every upload queues its own key first, ten minutes ahead.
  If a ledger row turns up, the entry is dropped. If the image is gone from
  D1, the object is deleted. Otherwise the entry waits. Never delete an object
  straight after a failed write: D1 can report an error for a write that went
  through, and from step 4 the object may be the only copy.
- **The cron job** (`api/media-tick.ts`) handles a few images of one kind a
  minute, and the kind that goes first takes turns. It writes its place to the
  `r2_*copy_state` tables before it starts, so a tick that dies can't repeat
  the same image forever. After a full pass it rests a day, or ten minutes if
  `failures` isn't 0. The daily pass also picks up images the community
  importer writes to D1. Changing the step starts a new pass at once.

## The usage guard

The Worker counts its own R2 calls in `r2_usage` (0143) and stops at 80% of
the free allowance: 800,000 writes and 8,000,000 reads a month, 8 GB stored.
`R2_MAX_CLASS_A`, `R2_MAX_CLASS_B` and `R2_MAX_BYTES` change the limits. Over
them, uploads stay in D1 and reads fall back to D1. At step 4 there is no D1
copy to fall back to, so over the read limit R2-only images are 404 until the
next month or a higher limit.

The count is close, not exact: each Worker instance keeps a few calls in
memory before writing them down. A billing alert for R2 in the Cloudflare
dashboard is a sensible second net.

## Expected R2 use at 500 active members a day

Assumptions (made-up but generous): every member uploads one image a day (500
uploads/day; the forum sees far fewer today), each member opens 40 pages a day
with up to 5 attachment images each, and none of that is cached (in reality
approved images carry `immutable` year-long browser caching and the Workers
edge cache, so most views never reach R2).

| Operation | Class | Per day | Per month | Free per month |
|---|---|---|---|---|
| Upload `put` | A | 500 | 15,000 | 1,000,000 |
| Upload `head` (verify) | B | 500 | 15,000 | 10,000,000 |
| Image view `get` (worst case, no cache) | B | 100,000 | 3,000,000 | 10,000,000 |
| Copy job, one-off for all old images (~2,000 attachments, `copy` then `move`) | A / B | n/a | ~2,000 A, ~6,000 B once | |
| Deletes | free | | | |
| **Total** | | | **~17,000 A, ~3,021,000 B** | 1M A, 10M B |

**Storage is the limit to watch.** 164 MB of today's database moves over
first. New images at, say, 100 uploads a day of ~300 KB each add about 0.9 GB a
month, so 10 GB lasts most of a year; the worst case above (500 a day at the
10 MiB cap) would not. The billing alert in step 4 is the safety net.

Not R2, but related: every image view is also a Worker request (the free plan
has 100,000 a day). The year-long `immutable` cache is what keeps that down.

## What stays in D1

| Content | Where | Size cap |
|---|---|---|
<<<<<<< HEAD
| Community emoji | `community_emoji.data` (`api/community-emoji.ts`) | 128 KiB, 1,000 max |
| DM group images | `dm_image_chunks` (migration 0044) | chunked |
=======
| Post and reply attachments | chunked across `attachment_chunks` (`api/attachments.js`) | 10 MiB each, up to 3 per post |
| GIF gallery | chunked across `gif_chunks` (`api/gifs.js`) | 10 MiB |
| Avatars | `users.avatar_data` and `users.pending_avatar_data` (`api/avatars.js`) | 1 MiB |
>>>>>>> origin/claude/project-thread-d14gsv

Both were empty on beta on 2026-12-26. `gc_attachment_chunks` is left over
from the old group chat; nothing in this repo reads it.

## Production, when it's time

<<<<<<< HEAD
1. Settle the bucket name. An unused `wempo-forum-media` already exists with
   152 objects of unknown origin: don't touch it.
2. Wempo's OK, in his own words, for switching R2 on.
3. Apply 0142 to 0145, bind the bucket as `MEDIA`, ship at step 0, then go up
   the steps as on beta.
=======
Attachments are content-addressed: each one is looked up by its SHA-256 (`approvedCopyOf` in `api/attachments.js`), and a missing file is a normal 404, never a crash. So R2 can become the place the bytes come from while D1 keeps all the metadata (status, hashes, moderation state). Only the byte source changes.

## Step 0: turn it on

1. Create the bucket: `pnpm exec wrangler r2 bucket create wempo-forum-media`
2. Uncomment the `[[r2_buckets]]` block in `wrangler.toml` (binding `MEDIA`).
3. Deploy with `pnpm run deploy`. The binding exists, but nothing uses it yet.

## Step 1: copy existing bytes into R2

| Content | R2 key | Source |
|---|---|---|
| Attachment | `attachments/<attachment-id>` | `attachment_chunks`, in `seq` order |
| GIF | `gifs/<gif-id>` | `gif_chunks`, in `seq` order |
| Approved avatar | `avatars/<user-id>/<avatar-version>` | `users.avatar_data` |
| Pending avatar | `avatars/<user-id>/pending-<version>` | `users.pending_avatar_data` |

Write a backfill script in `scripts/` that pages through each source and `put`s the bytes. It should be safe to re-run (a repeat `put` just overwrites) and able to resume where it stopped. Spot-check a few objects with `pnpm exec wrangler r2 object get` afterwards.

## Step 2: new uploads go to R2

- Attachments (`storePictures` in `api/attachment-intake.js`): after the image is sanitized, `put` it to R2 instead of inserting chunks. Keep the `attachments` metadata row exactly as it is, so moderation doesn't change.
- GIF uploads (`api/gifs.js`) and avatar uploads (`api/avatars.js`): same idea, with metadata staying in D1.
- Everywhere bytes get deleted (post deletion, rejected attachments or avatars, account deletion), also delete the R2 object. A missed delete just leaves an orphaned object, not visible content.
- Keep the current size caps for this step so it's a storage-only change.

## Step 3: serve from R2, with D1 as a fallback

- `attachmentBytes` and `gifBytes` (`api/attachments.js`): try R2 first, fall back to the D1 chunks, then 404.
- the avatar reads (`api/avatars.js`): try R2, then the D1 columns.
- Leave `imageResponse` (`api/core/images.js`) alone so the response headers stay the same.

## Step 4: clean up

Once nothing has needed the D1 fallback for a good while, stop writing chunks, add a migration that drops the chunk tables and avatar blob columns, and sweep orphaned R2 objects. Only delete D1 bytes at this point.

## Rolling back

D1 keeps the metadata the whole time, so every step can be undone: comment the binding back out and the D1 path serves again. Don't run step 4 until R2 has been running without problems for a while.
>>>>>>> origin/claude/project-thread-d14gsv
