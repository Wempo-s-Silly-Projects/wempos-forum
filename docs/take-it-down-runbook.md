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

- On submit, every account with the stored role `admin` (the public **owner**
  role, at most 5) gets a forum notification, "new take it down request".
  There is **no email or push** for this: the owner sees it only when they
  open the forum.
- Emailed requests arrive in the `itswempo@` inbox only. Enter them by hand
  through the same form (on the requester's behalf, with their details) so
  the 48-hour clock and the record live in one place.
- The owner queue is on `/take-it-down` itself (only the owner sees it):
  open requests first, soonest deadline first, overdue ones flagged in red.

### The 48 hours

The law asks for removal "as soon as possible, but not later than 48 hours"
after receiving a valid request. Our clock runs from when the request is
received; the page promises removal within 48 hours **of a valid request**.

1. Open the request. Don't open the reported images more than you need to.
2. Check it's valid: the four items above are present, and it's about an
   intimate image of an identifiable person shared without consent (including
   fake/AI-made images). If an item is missing, contact the requester; if it
   isn't a TAKE IT DOWN matter, decline it and handle it as a normal report.
3. Type the post numbers and press **remove** (twice, to confirm). In one
   database transaction this:
   - hides each post and puts a staff hold on it;
   - revokes every image hash on those posts (stops serving it everywhere,
     including DM images, which check the revoked list);
   - adds the hashes to `ncii_hashes`, which blocks the same file from being
     uploaded again and stops an admin approving it back;
   - deletes other forum attachments, library GIFs and community emoji with
     the same hash, except where a legal hold covers them (those stay hidden
     and unserved, see §3);
   - marks the request removed, with counts of posts and other copies.
4. Look for copies the hash can't find (see below) and remove them by hand.

### How duplicates are matched, and what that misses

Matching is **exact SHA-256 of the stored (cleaned) image bytes**. So it finds
the same file posted again, wherever it was posted on the forum. It does
**not** find:

- re-encoded, resized, cropped, screenshotted or edited copies (there is no
  perceptual hashing);
- avatars, profile headers, and images linked from other sites;
- text in posts that describes or links the image.

Search for those by hand (the requester's description and the poster's other
posts are the best leads) and use the normal hide/delete tools.

### If the owner is away

Today **only the owner can act**, and the owner is told only inside the
forum. That's a real gap: a request that arrives while the owner is away can
miss the 48 hours. Until there's a backup:

- check `/take-it-down` before going away, and while away if at all possible;
- forward or monitor the `itswempo@` inbox;
- **open item for Wempo:** pick a trusted adult as a second owner-level
  contact, or add an email alert for new requests.

### What we keep

Signature, contact details and the optional details are cleared one year
after the decision, by the daily cron (`clearOldTakeItDownContacts`). While a
request is open they stay, so we can reach the requester. Where the image was,
what we did and when stay as the record. Requests are never shown to the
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
