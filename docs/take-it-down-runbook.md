# TAKE IT DOWN requests and NCMEC reports: owner runbook

Written 2026-12-20. **This is not legal advice.** It describes what the forum
does, what the owner has to do by hand, and where the gaps are. Check it
against the statutes (links at the end) and, ideally, with a lawyer before
relying on it.

## 1. TAKE IT DOWN requests (47 U.S.C. § 223a)

### What comes in

Anyone, signed in or not, can file a request from `/take-it-down` (footer link
"report an intimate image shared without consent", or the line in every post's
report dialog, which pre-fills the post link). People without a browser can
email `itswempo@wempos-forum.com` with "take it down" in the subject.

A request holds: where the image is, whether it shows the requester or someone
they have permission to act for, the good-faith statement (a required box),
optional details, a typed signature, and contact details. Those cover the four
things § 223a(a)(1)(B) lists for a valid request (signature, identification and
location, good-faith statement, contact information). Nobody is asked to send
the image.

Stored in `ncii_requests` (migration 0129). `due_at` = received + 48 hours.

### Who is told, and when

The people told are the owner and up to five **second responders**: admins the
owner names on `/take-it-down`, who say they're 18 or older. They can see
requests and contact details, and decide them. Naming responders, legal holds
and the report packet stay with the owner.

- A forum notification on submit, and another with every later alert.
- An alert **outside the forum**, by push and by email, straight away and then
  1, 4, 12, 20, 24, 30, 36, 42, 45, 46 and 47 hours after the request, at the
  deadline, and every 2 hours once it's overdue. "i'm on it" quiets the ones
  in the first 24 hours, never the later ones. An alert nobody accepted is
  tried again after 10 minutes. Alerts never contain anything from the request.
- Push needs the push notification keys and a device signed up. Email needs an
  address per person that's **verified in our own Cloudflare account** (Email
  Routing > Destination addresses; the person clicks a link in one email).
  The panel says loudly when nobody can be reached outside the forum. Use
  "send me a test alert" after any change.
- Emailed requests join the same queue once the mail address is set up (see
  "Requests by email" below). Until then they only reach the `itswempo@`
  inbox: enter them by hand through the same form.

### What still needs somebody to read the inbox

A request sent with the form never waits for email: it's saved, rings the bell
on the forum and is hidden after 24 hours, even when no alert email or phone is
set up. These do depend on a person reading `itswempo@`:

- **A request sent by email, until "Requests by email" below is set up.** No
  clock runs and nobody is alerted until somebody reads it.
- **After that, a mail without "take it down" in the subject.** The Zoho filter
  doesn't copy it, so it only sits in the inbox.
- **While the forum is in maintenance.** The form is closed then, so email is
  the only way in. Check the inbox every day for as long as it lasts.

The 48 hours start when the mail **arrived**, but a request entered by hand
gets a new clock that starts when you send the form. So the time on the screen
is too late by as long as the mail was waiting. Decide it right away.

For alerts, don't use `itswempo@` unless it's open on somebody's phone all day.
Use an address or a phone that makes a sound.

### What the forum does by itself after 24 hours

If nobody decided within 24 hours, the forum hides the posts the request
names, stops serving their pictures everywhere, and does the same for
near-certain copies. Nothing is deleted, a person still has to decide, and
declining puts everything back exactly as it was. The law protects taking
something down in good faith (§ 223a(a)(4)). The brakes:

- At most 60 posts and pictures a day for requests about up to three things,
  and another 60 for bigger ones. Over the limit it tries again every hour.
- Never for an emailed request that misses something the law asks for.
- Never an emoji, or a library GIF more than five posts use: one link would
  take it away from everybody. Those wait for a person, so answer the alert.
- Never when the links don't lead to anything on the forum.

### The 48 hours

The law asks for removal "as soon as possible, but not later than 48 hours"
after receiving a valid request. Our clock runs from when the request is
received; the page promises removal within 48 hours **of a valid request**.

1. Open the request. Don't open the reported images more than you need to.
2. Check it's valid: the four items above are present, and it's about an
   intimate image of an identifiable person shared without consent (including
   fake/AI-made images). If an item is missing, contact the requester; if it
   isn't a TAKE IT DOWN matter, decline it and handle it as a normal report.
3. Check the listed posts and possible copies, untick what doesn't belong, add
   other post numbers if you found more, and press **remove** (twice, to
   confirm). In one database transaction this:
   - hides each post and puts a staff hold on it;
   - revokes every image hash on those posts (stops serving it everywhere,
     including DM images, which check the revoked list);
   - adds the hashes to `ncii_hashes`, which blocks the same file from being
     uploaded again and stops an admin approving it back;
   - deletes other forum attachments, library GIFs and community emoji with
     the same hash, except where a legal hold covers them (those stay hidden
     and unserved, see §3);
   - marks the request removed, with counts of posts and other copies.
4. Look for copies the search can't find (see below) and remove them by hand.

### Requests by email

`api/removal-email.ts` turns a mail into the same kind of request as the form,
and answers the sender once. It's built but not connected. **Status
2026-12-26: nothing below is set up.**

Mail for `wempos-forum.com` goes to Zoho. Don't change the MX records of
`wempos-forum.com` itself: that would cut off `itswempo@wempos-forum.com`.
Removal mail gets its own subdomain instead:

1. Cloudflare > Compute > Email Service > Email Routing > the domain >
   Settings > Subdomains: add `removals.wempos-forum.com`. Cloudflare adds the
   DNS records for that name only. If it refuses because the main domain has
   Zoho's MX records (error 2008), STOP: don't delete them. Use a subdomain of
   another domain we own.
2. Add a routing rule: `takedown@removals.wempos-forum.com`, action "Send to a
   Worker", the forum's Worker. Try it with the beta Worker first.
3. In Zoho, add a filter on `itswempo@`: mail with "take it down" in the
   subject is **copied** (never moved) to that address. The original stays in
   the inbox, so a broken step here can't lose a request.
4. Send a test mail from an address outside the forum. It has to show up on
   `/take-it-down` within a minute. Decline it afterwards.

Alert emails use the same service: add the `ALERT_EMAIL` send binding and the
`ALERT_MAIL_FROM` variable to `wrangler.toml`, and verify each person's
address under Destination addresses. Sending to verified addresses is free.
Never add an address of somebody who hasn't agreed to be a second responder.

Sources, read 2026-12-26:
<https://developers.cloudflare.com/email-service/configuration/subdomains/>,
<https://developers.cloudflare.com/email-service/get-started/route-emails/>,
<https://developers.cloudflare.com/email-service/platform/limits/>.

### How copies are found, and what that misses

- **The same file**, wherever it was uploaded: exact SHA-256 of the stored
  bytes. Removed together with the original.
- **Changed copies** (smaller, cropped, re-saved, screenshotted, mirrored):
  every picture on the forum gets a fingerprint (`api/core/image-print.ts`),
  one a minute, reported pictures first. "Almost certainly a copy" and "maybe a
  copy" show up on the request. A person always decides before one is deleted.
- After a removal every new upload is compared with the removed pictures. A
  near-certain copy stops being served at once and wakes the responders.

It still misses heavy edits, a small part of a picture, video frames, images
linked from other sites, and text that describes an image. Search for those by
hand: the requester's description and the poster's other posts are the best
leads.

Fingerprints need the `IMAGES` binding (Cloudflare Images, free up to 5,000
different pictures a month; past that it answers with an error, never a bill,
and the queue waits). The panel says when the search isn't working.

### If the owner is away

The second responder decides instead, and the 24-hour hide covers the gap.
**Open item for Wempo:** name one trusted adult. Until then only the owner can
act.

### Drills

On beta only (`REMOVAL_DRILLS`), the forum files a made-up request about a
made-up picture at a random hour about once a week, and times the first alert
and the removal. A drill looks like any other request until it's decided.

### What we keep

Signature, contact details and the optional details are cleared one year
after the decision, by the daily cron (`clearOldTakeItDownContacts`). While a
request is open they stay, so we can reach the requester. Where the image was,
what we did and when stay as the record, with a sealed fingerprint of the
removed pictures (shape numbers only, no thumbnail) so copies are recognised. Requests are never shown to the
person who posted the image.

## 2. Child sexual abuse material (18 U.S.C. § 2258A)

If you get **actual knowledge** of apparent child sexual abuse material (or
child sex trafficking or enticement) on the forum, US law requires a report to
NCMEC's CyberTipline "as soon as reasonably possible". Steps:

1. **Hide, don't delete.** Hide the post (or remove it with the take it down
   tool if a request came in that way) so nobody else sees it.
2. **Put it on a legal hold** (owner panel on `/take-it-down`: hold the post,
   and the account if needed). From then on nothing can delete it: author
   delete, bulk tools, account delete, owner erase and cascades all fail with
   "this can't be deleted right now".
3. **Report to the CyberTipline** at https://report.cybertip.org/. A
   provider reports through NCMEC's ESP portal, which needs a registered
   account. **Open item for Wempo:** register the forum as an ESP with NCMEC
   before it's needed. Include what the report form asks for; don't download,
   copy or forward the material yourself.
4. **Preserve for one year.** A completed report is treated as a request to
   preserve its contents for **1 year after the submission**
   (§ 2258A(h)(1), as amended by the REPORT Act, 2024), along with reasonably
   accessible files that may give context. The hold does that. Store it
   securely (§ 2258A(h)(6) points at the NIST Cybersecurity Framework) and
   don't open it again unless the law requires it.
5. **Release the hold** when the duty ends (one year, unless a legally valid
   preservation requirement extends it). Then normal deletion applies.

Never view more than you need, never store copies outside the forum's
database, and never send the material, or details that identify anyone, to an
AI tool, chat or anyone who isn't NCMEC or law enforcement acting under legal
process.

**Florida safe harbor for passing on a link.** Since 1 July 2026, Florida law
makes sharing a link, URL or login to CSAM a felony, but § 847.0137(4) (ch.
2026-20) says nobody can be prosecuted for giving a link, access credential or
other information **in good faith to a law enforcement agency, a prosecutor or
an authorized forensic examiner** to report suspected CSAM, help an
investigation, preserve evidence or seek lawful removal. So a reported link may
go to the police or into a removal request, and nowhere else: never repost it,
DM it to staff or send it to a reviewer or AI tool. That Florida text doesn't
name NCMEC; CyberTipline reports rest on federal law (18 U.S.C. § 2258A and
the provider liability limits in § 2258B).

### Law-enforcement preservation requests

A government preservation request under 18 U.S.C. § 2703(f) asks us to keep
records for 90 days, renewable once for another 90. Check it's genuine and
legally valid before acting; then use a legal hold on the named post or
account, and release it when the period ends.

**Real legal process only.** We hand over member data (account details, IP
addresses, private messages) only for valid legal process that names it, such
as a subpoena, court order or warrant, and only what it names. An email, phone
call or letter asking "informally" gets nothing but a pointer to legal
process. Tell the member before handing anything over, unless a court order
forbids it. Push back on an overbroad request, and on an administrative
subpoena aimed at someone's speech. Emergencies with a real risk of death or
serious injury are the one exception (18 U.S.C. § 2702(c)(4)): give only what
the emergency needs and write down why. Preserving records, as above, isn't
handing them over.

## 3. Legal holds: how they work

`legal_holds` (owner-only) names a post or an account. SQLite `BEFORE DELETE`
triggers on `posts`, `users`, `attachments` and `post_archive` refuse to delete:
a held post; a held account; the author of a held post; their uploads; their
archive rows. The refusal surfaces as HTTP 409, code `legal_hold`. A hold has no
reason column on purpose. If a migration ever rebuilds one of those tables, it
must recreate the triggers (see the note in migration 0129).

## Sources

- TAKE IT DOWN Act, 47 U.S.C. § 223a: https://uscode.house.gov/us/usc/t47/s223a
- 18 U.S.C. § 2258A (current through 2026-12-02): https://uscode.house.gov/us/usc/t18/s2258A
- REPORT Act, Pub. L. 118-59 (90 days → 1 year): https://www.govinfo.gov/content/pkg/PLAW-118publ59/html/PLAW-118publ59.htm
- 18 U.S.C. § 2703(f): https://www.law.cornell.edu/uscode/text/18/2703
- Florida ch. 2026-20 (HB 1159), new § 847.0137(4), in force 2026-07-01 (read 2026-12-20): http://laws.flrules.org/2026/20
