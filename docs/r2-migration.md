# Moving image storage from D1 to R2

> **Being rewritten (2026-12-26).** The details below describe the first,
> attachments-only version. What the code does now: one switch, `MEDIA_STEP`
> (0 off, 1 copy and verify, 2 new uploads to both, 3 read R2 first,
> 4 R2 only), replaces `MEDIA_COPY_JOB`; `MEDIA_RESTORE = "yes"` at steps 1-3
> copies images back into D1. The migrations are 0142 (attachments),
> 0143 (usage guard), 0144 (GIFs) and 0145 (avatars), not 0133. They must be
> on a database before that environment runs this code with `MEDIA` bound.

**Status (2026-12-26): the code for post and reply attachments is in, and does
nothing until R2 is switched on.** Production has no `MEDIA` binding (the
`[[r2_buckets]]` block in `wrangler.toml` is commented out), so every image
there stays in D1 exactly as before. Beta already binds `MEDIA` to the bucket
`wempos-forum-r2`, so on beta new uploads go to R2 as soon as this code and
migration 0133 are there.

Why: the D1 database has a 5 GB cap on the free plan. It was 164 MB on
2026-12-17 and growing, and most of that growth is image bytes stored in
pieces (`attachment_chunks`). R2 has its own free 10 GB.

## What Wempo needs to do

Nothing has been switched on. These are your decisions and clicks:

1. **Check whether R2 is already on for your account.** Cloudflare dashboard →
   **Storage & databases** → **R2 object storage** → **Overview**. If you see a
   bucket list (beta's `wempos-forum-r2` should be there, since `wrangler.toml`
   binds it for beta), R2 is already on and step 2 is done.
2. **If R2 is not on yet, decide whether to turn it on.** R2 needs a payment
   method (card or PayPal) on the account before it can be activated, even if
   you only ever use the free amount (Cloudflare Community answer,
   2026-12-07: https://community.cloudflare.com/t/r2-free-tier-is-a-payment-method-required-on-the-free-plan/987997 ;
   "A primary payment method is required to purchase Cloudflare products",
   https://developers.cloudflare.com/billing/get-started/create-billing-profile/ ,
   checked 2026-12-26). This is **not** the Workers Paid plan; Workers stays on
   Free. But be clear on this: R2 has **no spending cap**. Anything over the
   free amount (10 GB-month storage, 1 million Class A and 10 million Class B
   operations a month, https://developers.cloudflare.com/r2/pricing/ , checked
   2026-12-26) is billed to that card every 30 days. The numbers below stay
   far under it, but a card on file is the price of entry. To turn it on:
   **R2 object storage** → **Overview** → the subscribe / purchase R2 button →
   add the payment method → confirm (it shows $0 for the free tier).
3. **Make the production bucket.** **R2 object storage** → **Create bucket** →
   name `wempos-forum-media`, location **Automatic**, default storage class
   **Standard** (never *Infrequent Access*: it has no free tier) → **Create**.
   (Or tell an agent "make the bucket" and it runs
   `pnpm exec wrangler r2 bucket create wempos-forum-media`.)
4. **Optional but smart:** **Billing** → **Notifications** (or **Manage
   account → Notifications**) → add a usage-based billing alert for R2, so you
   hear about it long before any charge.
5. **Say go, in your own words.** Then an agent: applies migration 0133 to the
   production database under the NAME-PRESENCE ritual, uncomments the three
   `[[r2_buckets]]` lines in `wrangler.toml`, and ships it the normal way
   (release gate, `pnpm run deploy`). From then on new uploads go to R2.
6. **Later, a separate go for the old images.** Set `MEDIA_COPY_JOB = "copy"`
   under `[vars]` (copies and verifies, keeps the D1 bytes), and once that has
   run clean for a while, `MEDIA_COPY_JOB = "move"` (also deletes the D1 bytes
   after verifying each object). Only "move" shrinks the database.

## How it works

All in `api/attachment-media.ts`, `api/attachments.ts` and migration 0133.

| Piece | Without `MEDIA` | With `MEDIA` |
|---|---|---|
| New upload (`insertAttachments`) | bytes in `attachment_chunks`, as before | `put` to R2 key `attachments/<attachment id>` with the image's SHA-256 (R2 refuses a mismatch), then `head` must show the same size and SHA-256. D1 gets the metadata row as before, ONE zero-length chunk row (the marker) and an `r2_attachment_objects` row (size, sha256). If R2 fails or doesn't verify, that file goes into D1 chunks as before. |
| Serving `GET /api/attachments/:id` | D1 chunks, as before | R2 first, then the D1 chunks, then the usual 404. Same row check, same visibility (pending: author and staff only), same `imageResponse` headers and edge cache, so the response is byte-identical. |
| Admin attachment desk | old SQL | size and chunk count come from `r2_attachment_objects` when only the marker is in D1, so the numbers shown don't change |
| Deletes | as before | every way an attachment row disappears (post or account deleted, reject, revoke, TAKE IT DOWN) cascades to `r2_attachment_objects`; a trigger queues the key in `r2_deletions`; the every-minute cron deletes it from R2 within a minute or so, and only if the attachment row is really gone (a table rebuild in a future migration must never cost an image) |
| Copy job | does nothing | runs only when `MEDIA_COPY_JOB` is `copy` or `move`, see below |

The marker row is why nothing else had to change: every "does this attachment
still have bytes" check (`attachmentRowsForView`, `lookupCanonicalByHash`, the
desk), the approve relabel (pending → approved) and the delete cascade all work
on `attachment_chunks` as they always did. The marker holds zero bytes.

### The copy job (old images)

Every minute, when `MEDIA` is bound and `MEDIA_COPY_JOB` is set:

1. Reads its cursor from `r2_copy_state` and the next 24 chunk rows after it
   (keyset on the primary key, so a tick reads a handful of rows, never the
   table).
2. For up to 3 attachments (and about 8 MiB, always at least one): loads the
   chunks, `put`s them with the stored SHA-256 (R2 checks it, so the job never
   hashes 10 MiB itself), then `head`s the object. Size and SHA-256 must match,
   or the object is deleted again and the D1 bytes stay.
3. `copy`: records it in `r2_attachment_objects`, D1 bytes stay.
   `move`: in one batch, records it, deletes the D1 chunks and writes the
   zero-length marker. A copy that was already verified is not uploaded again
   (just `head`ed).
4. When it reaches the end, it rests for a day, then makes one more pass for
   anything new (for example uploads made while R2 was down).

Re-running is safe at every point: already-moved attachments (marker only) are
skipped, `copy` skips anything already in `r2_attachment_objects`, and the
ledger upsert never deletes (an `INSERT OR REPLACE` would fire the delete
trigger). If an attachment is deleted halfway, the ledger's foreign key fails
the batch and the upload is removed again.

Free-plan limits per tick: about 5 subrequests per attachment (well under
1,000), D1 rows read about 24 plus the chunks of 3 attachments, CPU is one copy
of the bytes. An attachment near the 10 MiB cap is the one case that may brush
the 10 ms CPU limit; if a tick is cut off, nothing was deleted yet and the next
tick retries.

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

Old D1-only images also cost one `get` each (a miss) until they're moved;
that's inside the view row above.

**Storage is the limit to watch.** 164 MB of today's database moves over
first. New images at, say, 100 uploads a day of ~300 KB each add about 0.9 GB a
month, so 10 GB lasts most of a year; the worst case above (500 a day at the
10 MiB cap) would not. The billing alert in step 4 is the safety net.

Not R2, but related: every image view is also a Worker request (the free plan
has 100,000 a day). The year-long `immutable` cache is what keeps that down.

## What is still in D1

This change moves post and reply attachments only. Still stored in D1, same
pattern later if needed:

| Content | Where | Size cap |
|---|---|---|
| GIF gallery | `gif_chunks` (`api/gifs.ts`) | 10 MiB |
| Avatars | `users.avatar_data`, `users.pending_avatar_data` (`api/avatars.ts`) | 1 MiB |
| Community emoji | `community_emoji.data` (`api/community-emoji.ts`) | 128 KiB, 1,000 max |
| DM group images | `dm_image_chunks` (migration 0044) | chunked |

## Rolling back

- Commenting the binding back out brings back the old D1-only behaviour for
  everything still in D1. But images uploaded while R2 was on live only in R2
  (D1 holds the zero-length marker), so they 404 until the binding returns.
  Don't do it lightly.
- After `move`: the D1 bytes of moved images are gone, so R2 must stay bound.
  Turning the binding off would make those images 404 until it's back.
- Migration 0133 only adds tables; nothing reads them without `MEDIA`.

## Order of shipping (for the lead)

Migration 0133 must be applied to a database **before** that environment has
both this code and a `MEDIA` binding: uploads write `r2_attachment_objects`
and would fail without it. Beta binds `MEDIA` today, so apply 0133 to beta's
database before this reaches `development`. Production (no binding) runs the
old SQL everywhere and does not need 0133 until R2 is switched on.
