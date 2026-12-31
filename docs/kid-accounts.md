# Kid accounts (9 to 12, with a parent's ok)

Kids aged 9 to 12 in the U.S. can ask for an account. A parent or guardian
signs a consent form, and a person on our side checks it before the account
exists. This is built to follow COPPA (16 CFR part 312, as amended in 2025,
compliance date 2026-04-22).

**The switch is OFF.** 13+ (14+ in South Korea and China) stays the rule until
an adult has reviewed this whole setup and Wempo turns it on. With the switch
off, sign-up works exactly like it did before, and nothing on this page
reaches members.

## The switch

| Site setting | Default | What it does |
| --- | --- | --- |
| `kid_accounts_enabled` | `false` | Turns the 9 to 12 path on (Users category). It's public so the sign-in page can show the "i'm a parent" link. |
| `kid_consent_inbox` | `itswempo@wempos-forum.com` | Where parents email the signed form. Parents see this address. |

Even with the switch on, nothing happens until outgoing mail works
(`RESEND_API_KEY` and `MAIL_FROM`) and the inbox is filled in
(`kidAccountsActive`, `api/core/kid-switch.js`). The parent gets the notice
by email, so without mail there's no lawful way to ask.

## The flow

1. **Sign-up.** A visitor whose birth month and year work out to 9 to 12,
   who says the U.S. and whose connection is also from the U.S., gets
   `kid_consent_needed` instead of an account. The form becomes "ask a
   grown-up", which takes only the parent's email (the 312.5(c)(1)
   exception). No username or password is kept, and no account is made.
2. **Direct notice.** `POST /api/auth/kid-request` seals the parent's email,
   makes a request code and emails the 312.4(c)(1) notice with a one-use
   link (`/kids/consent#token=...`).
3. **Parent's page.** The parent reads the notice and ticks: "i agree",
   "posts are public, indexed and can be copied" (required, its own box),
   and "direct messages" (optional). The page then shows the consent form
   to print or copy.
4. **Signed form.** The parent signs it and emails a scan or photo to the
   consent inbox with the code in the subject. This is the 312.5(b)(2)(i)
   method (a signed form returned by scan). Email plus is NOT allowed here,
   because posts and profiles count as disclosure.
5. **Review.** The owner opens `/kids/review`, matches the sender to the
   parent email shown and types the code to approve or refuse. Opening the
   link or ticking boxes is never approval.
6. **Setup.** Approval emails the parent a one-use setup link
   (`/kids/setup#token=...`). The kid picks a username and password. The
   account is made with age group `9-12`, U.S. and the state.

Requests nobody finishes are deleted after 14 days (`pruneKidRequests`,
daily cron).

## Limits on kid accounts

Enforced on the server (`api/core/kid-limits.js`):

- **No photos** (avatars, post uploads, custom emoji, GIF uploads),
  **no bio, socials, banner text, flair, status, profile pin, custom CSS,
  header or featured links.** Accent and banner colours are fine.
- **A personal-info backstop** on posts, replies, wall notes and polls:
  text that looks like an email, a phone number, a street address or a
  social handle is refused. This is a backstop. The safety plan is still
  reports and human review.
- **Nobody else writes on a kid's wall.**
- **Hidden** from member search and the member directory.
- **No recovery email of their own.** A kid can't add one, only take away one
  that's already there. "Forgot your password?" with the kid's username sends
  the reset link to the parent, who also hears about it once it's used.
- **Paused** accounts can't post, reply or write on a wall (the publishing
  gate). They can still read, react, vote, follow and change their colours.

## Parent dashboard

`/kids/parent`: the parent types the username, and a 30-minute link goes to
the parent email on file (the answer is the same whether or not it matched).
The dashboard shows everything we hold (the full export), the consent records
and the change log. Each change uses the link up, so every change needs a
fresh link.

- pause / unpause (stop collection without deleting, 312.6(a)(2))
- "my child is 13 now": the age group becomes `13-15`, consent is closed and
  the kid limits come off
- delete everything (needs a tick): the whole account, like an owner erase

## What's stored

- `kid_requests`: code, parent email (sealed), state, status and ticks.
  Deleted at setup, refusal or after 14 days.
- `kid_tokens`: SHA-256 of each link token, never the token.
- `kid_accounts`: the parent email (sealed again for the account), status,
  and a DMs switch nothing reads any more (the forum's private messages are
  gone; the parent's form still has the optional box).
- `parental_consents`: method, ticks, reviewer, dates. Kept 3 years after it
  closes, as proof of consent. No user FK, so it outlives the account.
- `kid_limit_log`: what changed and who changed it.
- `member_facts`: the age group only. **No birthdate is ever stored.**

The parent email is sealed with AES-GCM (key from `PASSWORD_PEPPER` via HKDF,
`api/kids/sealed-email.js`) and bound to its row, so a copied value
won't open anywhere else. The export never includes it.

## Before the switch goes on

These need an adult (the account holder) and Wempo's OK, in this order:

1. **Resend is set up** (`RESEND_API_KEY`, `MAIL_FROM`), and a test mail
   arrives.
2. **A postal address and a phone number** for the notice and the policy
   (312.4(d)(1)). Use a PO box or a mail service, never a home address.
3. **A written security program** for children's data (312.8(b)), signed by
   the adult, with a yearly review.
4. **Who approves.** Someone 18 or older reviews the signed forms. The
   consent inbox should be theirs, or they need access to it.
5. **A lawyer looks at state laws** for minors' accounts (GA SB 351, TX
   SCOPE Act, MS HB 1126, UT, LA, TN). Florida HB 3 doesn't apply without a
   personalised feed, but check again if that changes.
6. **A safety review** beyond COPPA: moderation coverage, how reports on kid
   accounts are handled, and what happens to a grooming report.
7. **The policy text below goes live** the same day (privacy §9, terms §2),
   with a "what changed" notice.
8. Production migration 0132 is applied under the NAME-PRESENCE ritual.
   Then flip `kid_accounts_enabled` in Site settings.

## Draft policy text (goes live with the switch)

Privacy §9, replacing the first two paragraphs and "no child accounts":

> Wempo's Forum is for a general audience. you need to be at least 13 to make
> an account on your own (14 in South Korea and China). kids aged 9 to 12 in
> the U.S. can have an account if a parent or guardian says yes first.
>
> **how a parent says yes**: the kid types a parent's email. that's the only
> thing we keep before the parent answers, and we delete it after 14 days if
> nothing happens. we email the parent this notice and a link. the parent
> reads it, ticks what they're ok with, signs a consent form and emails us a
> scan or photo. a person on our side checks the form before the account
> exists. we keep the consent record for 3 years after it ends, to show we
> asked.
>
> **what a kid account holds**: a username, a password hash, sign-in
> settings, the U.S. state and the age group 9-12 (never the birthdate),
> the parent's email (encrypted), the consent record, and what the kid
> posts. posts and replies are public: anyone can see them, search engines
> can list them, and people can copy them. kid accounts can't upload photos
> or fill in a bio, and DMs are off unless the parent turns them on. we
> never sell any of it, use it for ads, or share it with anyone except
> Cloudflare (our host) and Resend (which sends the emails), who only
> process it for us.
>
> **parents can**: see everything the account holds, pause it, turn DMs on
> or off, and delete it, from the parent dashboard at /kids/parent. we
> email you a fresh link each time.
>
> **contact**: Wempo, [postal address], [phone], ${LEGAL_CONTACT}.

Terms §2 (eligibility): add "or 9 to 12 in the U.S. with a parent or
guardian's verified consent" after "at least 13 years old".

## Files

- `migrations/0132_kid_accounts.sql`
- `api/kids/` (routes, the parent's page and letters, reviews, the sealed
  parent address)
- `api/core/kid-limits.js`, `api/core/kid-switch.js`
- `api/core/age-check.js` (`kidConsentEligible`), `api/session.js` (the sign-up branch)
- `public/js/members/kids.js` (pages), `public/js/members/sign-up.js` (the sign-up step)
- `tests/kids.test.js`
