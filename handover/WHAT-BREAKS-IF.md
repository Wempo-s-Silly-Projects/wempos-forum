# What breaks if...

Find what you're **seeing** and do the steps in order. This is written for
someone standing in for Wempo who isn't an expert. Most things here can wait
an hour. Two can't: [a person in danger](#a-member-might-hurt-themselves-or-someone-is-in-danger)
and [someone has broken in](#someone-has-broken-in).

## Before you touch anything

1. **Look first.** Go through [is the live site healthy](#is-the-live-site-healthy)
   and write down the time (with your time zone) and what you saw.
2. **If data is involved, take a backup first:** `pnpm handover:backup`.
3. **Smallest fix first,** one at a time, and check after each one.
4. **Never:** change the Cloudflare plan or billing, force-push, change or
   delete `PASSWORD_PEPPER`, or paste a secret into a chat, an issue or an AI
   window.

Commands run in your `wempos-forum` folder, signed in with **your own**
Cloudflare login (RUNBOOK step 8). **LIVE** means it changes the real site: do
it only with Wempo's OK, or once the number of days you agreed has passed. The
one exception is stopping a break-in: do that right away and tell him after.

### Is the live site healthy?

- <https://wempos-forum.com/api/version> shows a version, not an error.
- The front page shows posts from today.
- You can sign in with your own account, post a reply, and find an older post
  in search.
- `accounts.`, `chat.` and `blog.wempos-forum.com` open.

### Pause the site

Stops people posting while you work, or slows down a break-in. Everyone sees
the maintenance page, admins too. **LIVE**:

```bash
echo on | pnpm exec wrangler secret put MAINTENANCE_MODE      # pause
pnpm exec wrangler secret delete MAINTENANCE_MODE             # open again
```

If it says the name is already in use, change it in the Cloudflare dashboard
instead: **Workers & Pages**, **wempos-forum**, **Settings**, **Variables and
Secrets**, `MAINTENANCE_MODE`, `on` or `off`. (These two commands haven't been
rehearsed on the live site yet.)

There's no button for this in the admin panel, and it covers the forum only:
the accounts site keeps running. If the live code itself was tampered with,
don't trust the pause. Roll back first.

---

## A member might hurt themselves, or someone is in danger

Do this now. You don't need Wempo's OK, and you don't have to be sure.

1. **Danger right now** (a method, a time, a goodbye, an attack happening):
   call the emergency number **where the person is**, if anything they posted
   says where: 911 in the US and Canada, 999 in the UK, 112 in the EU. If you
   don't know where they are, call your own and say so. Tell them what was
   posted, when, and the username.
2. **Write to the person,** kindly and plainly, in the thread or a DM: "I read
   your post and I'm worried about you. Are you safe right now? You can talk to
   someone for free, any time." In the US and Canada they can call or text
   **988**. Anywhere else, <https://findahelpline.com> lists lines by country.
   Don't argue, don't tell them off, and don't promise to keep it secret.
3. **Don't delete the post or ban them.** It may be how help finds them. Hide
   cruel replies and any details of a method. Lock the thread only once someone
   is talking to them another way.
4. **Get a second person,** an adult admin, so nobody handles this alone.
   Members can be kids: if this one is, or might be, say so when you call.
5. **If police or emergency services ask for account details:** in a
   life-threatening emergency, US law lets a site share what's needed to help
   ([18 U.S.C. § 2702](https://www.law.cornell.edu/uscode/text/18/2702), the
   emergency exceptions). Call them back on a number you looked up yourself,
   share only what helps find the person, and write down what you gave to whom.
6. **Afterwards:** write down what happened, tell Wempo, and check on the
   members who saw it, and on yourself.

**A child is being sexually exploited, or there's such an image:** hide it,
don't delete, copy or forward it, and follow section 2 of
[the runbook](../docs/take-it-down-runbook.md) straight away.

## Someone has broken in

An admin acting strangely, code nobody wrote, a leaked token, a stolen laptop.
The order is **stop them, lock them out, then repair.** Keep evidence
(screenshots, times) and don't delete anything.

### An admin account is doing things its owner wouldn't

1. Ask that person some way **other than** the forum. If you can't reach them
   in a few minutes, carry on. A lock can be undone.
2. Write down the role they have, then lock the account. If you're an admin or
   the owner, use the desk: **bans & users**, ban them (that signs them out
   too). The desk won't ban the owner's account. For that, or if you can't get
   in yourself, use this. **LIVE**. Put the username, in lower case, in place of
   all four `NAME`s:

   ```bash
   pnpm exec wrangler d1 execute wempo-forum-data --remote --command "UPDATE users SET role='member' WHERE username_key='NAME'; INSERT INTO bans (user_id, reason, created_at) SELECT id, 'locked: possible break-in', unixepoch() FROM users WHERE username_key='NAME'; DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE username_key='NAME'); DELETE FROM wa_sso_sessions WHERE user_id=(SELECT id FROM users WHERE username_key='NAME');"
   ```

   It takes away the role, bans them and signs them out everywhere. To undo
   it, unban them on the desk and give the role back.
3. If it's still happening, [pause the site](#pause-the-site).
4. Undo what they did from the desk: unban people, restore hidden posts. Only
   if posts were really deleted, [rewind](#rewinding-the-database-time-travel).
5. They could read reports, DMs and logs. Write down what they may have seen.
   Members may have to be told, and Wempo or a lawyer decides that.
6. The real owner gets the account back with a new password and 2FA.

### Code nobody wrote is going live, or a login box looks wrong

Don't type a password into it.

1. **Stop deploys.** Cloudflare dashboard: **Workers & Pages**,
   **wempos-forum**, **Settings**, **Builds**, **Disconnect**. Otherwise the
   next push undoes your repair.
2. **Roll back** to the last version from before the first strange commit:
   `pnpm exec wrangler rollback`. **LIVE**
3. **Lock GitHub.** As an org owner, remove the hijacked account's access (or
   lower it to read) and look for new deploy keys, tokens, webhooks and
   workflow files. If the account is Wempo's own, report it to GitHub Support.
4. Check the other three Workers the same way (`accounts`, `wempo-chat`,
   `wempos-blog`).
5. **The bad code could read every secret.** Replace all of them except the
   pepper ([how](#replacing-a-secret)), and leave the pepper for Wempo.
6. Tell members, on the forum, when it happened, and that anyone who typed a
   password in that time should change it here and anywhere else they use it.
7. Put `production` right with a revert commit, read the diff, and only then
   reconnect Builds.

### A token or key is public (GitHub, a screenshot, a chat)

Deleting the line isn't enough: the old commit stays readable, and bots copy
tokens within minutes. **Cancel it first**, tidy up after.

- **A Cloudflare token:** in the dashboard, **My Profile**, **API Tokens** (or
  **Manage Account**, **Account API Tokens**), then **Roll** or **Delete**. A
  personal token can only be cancelled by whoever made it, so call them. Then
  read **Manage Account**, **Audit Log** from the time it leaked: look for new
  members, new tokens, and changed Workers, DNS or databases.
- **A GitHub token:** whoever made it deletes it in GitHub, **Settings**,
  **Developer settings**.
- **A forum secret** (anything in the SECRETS.md table):
  [replace it](#replacing-a-secret). For `AUTOMOD_KEY`, also check the desk's
  **AutoMod** page and undo what it did.
- **`PASSWORD_PEPPER`:** don't change it, that locks everyone out. On its own
  it opens nothing. If the database leaked too, everyone needs a new password,
  and planning that is for Wempo.
- **A database backup or export:** it holds members' DMs, emails and password
  hashes. Take it down, note where it was and for how long, and get a lawyer's
  advice quickly. Many places have a deadline for reporting it (72 hours in
  the EU and UK).

### Your computer, your key or the envelope was stolen

If only the envelope or a backup is gone, nobody can read it without a key.
Make a new one and carry on. If your **key** went too, treat everything inside
as known:

1. From another device, change your own Cloudflare, GitHub and email passwords
   and sign out all other sessions. Lock or wipe the laptop remotely if you
   can. Tell the police.
2. Ask Wempo (or whoever can) to change the logins in the envelope's notes and
   make new recovery codes. The old ones work until someone does.
3. [Replace the secrets](#replacing-a-secret), except the pepper.
4. Make a **new** key (SECRETS.md step 1), and take your old public key **out**
   of `envelope-recipients.txt` and `recipients.txt`. Shred the old paper copy.
   A new key doesn't lock the thief out of files they already have.
5. A stolen backup plus your key is a leak of member data: see just above.

---

## Posts or members are missing

Is it a lot, or one thing? Hidden posts aren't gone (desk, **hidden posts**).
Then work out **when** it happened:

| What you see | Do this |
|---|---|
| Damage from the **last 7 days** | [Rewind](#rewinding-the-database-time-travel) |
| The database is **gone from the list** | [Undelete it](#the-database-was-deleted) |
| Damage **older than 7 days** | [Copy back only what's missing](#the-damage-is-older-than-7-days) |
| Only search is wrong | [Search](#search-is-empty-or-wrong) |

### Rewinding the database (Time Travel)

This puts the **whole** database back to one moment in the last 7 days.
**Everything written after that moment goes away for everyone**: posts, DMs,
sign-ups, bans. If only a few things are missing, fixing them by hand is
kinder. The accounts site shares this database, so it rewinds too. **LIVE**:

1. [Pause the site](#pause-the-site), so nobody posts while you rewind.
2. `pnpm handover:backup`. It's also your copy of the newer posts.
3. Pick a time a minute **before** the damage, and write it with your time
   zone: `2026-12-26T14:09:00-05:00` is 2:09 PM in New York in winter, and a
   `Z` at the end means UTC. Get this wrong and you're hours off. Look first,
   then restore:

   ```bash
   pnpm exec wrangler d1 time-travel info wempo-forum-data --timestamp=2026-12-26T14:09:00-05:00
   pnpm exec wrangler d1 time-travel restore wempo-forum-data --timestamp=2026-12-26T14:09:00-05:00
   ```
4. **Copy the "To undo this operation" bookmark it prints** into your notes.
5. Check the posts are back, open the site again, and post what happened and
   which hours were lost.

If a **migration** (a change to the database's shape) caused the damage, the
code has to match too: see [after a deploy](#the-site-broke-after-a-deploy).

### I rewound to the wrong time

It can be undone. Keep the site paused and restore to the undo bookmark:

```bash
pnpm exec wrangler d1 time-travel restore wempo-forum-data --bookmark=<the bookmark it printed>
```

Lost the bookmark? Restore again with `--timestamp=` set to just before your
wrong rewind. Rewinding doesn't erase the newer history while it's inside the
7 days. Then do it once more with the right time.

### The database was deleted

**Cloudflare keeps a deleted database for 7 days. Undelete it, don't restore a
backup:** a backup loses everything written since it was taken.

1. Get the id from `wrangler.toml`: the top `[[d1_databases]]` block with
   `binding = "FORUM_DB"`, the `database_id` line. (`SEARCH_DB` is search.)
2. **LIVE**:

   ```bash
   pnpm dlx cf auth login
   pnpm dlx cf d1 undelete <database_id>
   pnpm exec wrangler d1 list
   ```

   In the list, check that the id is the same as in `wrangler.toml`. If it
   isn't, follow RUNBOOK step 9, "Point the forum at a different database".
3. Go through the healthy list. You can't rewind to before the undelete any
   more, so take a backup now.
4. Someone or something deleted it. Check the audit log, and if it wasn't an
   accident, treat it as [a break-in](#someone-has-broken-in).

Only if the undelete fails, or more than 7 days have passed, load the newest
backup into a new database: RUNBOOK step 9.

### The damage is older than 7 days

**Don't restore an old backup over the live site.** That would throw away
everyone's newer posts. And the *newest* backup may already have the damage in
it.

1. Copy every backup you have to another folder now. The weekly job deletes
   all but the newest 8.
2. Find the newest backup from **before** the damage: restore older and older
   ones into your **local** copy (RUNBOOK step 4, with `--replace`) until the
   missing posts are there.
3. Nothing is getting worse now, so there's no hurry. Copying only the missing
   rows into the live database is a job for someone who knows SQL, tested on
   the local copy first: posts, then replies, then reactions, with the same
   ids, never overwriting (`INSERT OR IGNORE`). Leave it for Wempo or a
   developer.
4. Tell the people who miss their posts that a copy is safe.

### Search is empty or wrong

Nothing is lost: search is a copy of the public posts. The owner's account has
a rebuild button on the forum's full search page. Press it **once**: it writes
a row per post, and the whole account shares 100,000 written rows a day. If the
search database itself is gone, undelete it as above. Locally,
`pnpm handover:restore` rebuilds it.

---

## The site is down or acting up

### "Error 1027", or pages load but nobody can post

A free daily allowance is used up. The forum, accounts, chat, blog and beta
all share it:

- **Error 1027 on every page:** 100,000 requests.
- **Pages fail or show database errors:** 5 million rows **read**.
- **Pages load, but posting, liking and signing up fail:** 100,000 rows
  **written**. A search rebuild or loading a backup uses this up fast.

**It fixes itself** at 00:00 UTC (7 PM in New York in winter, 8 PM in summer).
We've seen it take up to half an hour longer. Don't restore anything, don't
redeploy, don't rebuild search again, and never upgrade the plan.

If it would happen again tomorrow, find the cause: **Workers & Pages**,
**wempos-forum**, **Metrics**, and **Security**, **Events**. If one address or
bot makes most of the requests, block it with a free WAF custom rule.

### The site broke after a deploy

**Did the change add a file in `migrations/`?** Look at the commit first.

**No migration.** Run `pnpm exec wrangler rollback` and pick the last good
version (**LIVE**). Then **also** put a revert commit on `production`, or the
next deploy brings the bug back:

```bash
git switch production && git pull
git revert --no-edit <the bad commit>
git push origin production
```

**There was a migration.** A rollback changes the **code only**, the database
stays as it is. Old code on a new database gives errors like `no such column`
or `no such table`. So don't roll back. If you already did, **go forward
again**: `pnpm exec wrangler rollback` lets you pick the newer version too. If
it's still broken, [pause the site](#pause-the-site) and wait for someone who
can write the small code fix. Rewinding the database is the last resort,
because it loses every post since.

Go through the healthy list after each step, sign-in included: a rollback can
bring back the old value of a secret that was changed since that version.

### The site is a parking page, or the address doesn't work

Public records say `wempos-forum.com` is registered **with Cloudflare itself**
and paid until **November 21, 2028** (checked December 26, 2026). Look it up
again at <https://lookup.icann.org>.

- **Expired:** nothing else is wrong, so don't redeploy or restore. Sign in to
  the Cloudflare account that holds it, **Domain Registration**, **Manage
  Domains**, and renew it. Do it today: after the grace period it gets
  expensive, and in the end anyone can buy it. This is the one bill it's fine
  to pay. It doesn't change the free plan.
- **Not expired:** the DNS or the account was changed. Check the audit log and
  treat it as [a break-in](#someone-has-broken-in).

### Pushes to `production` don't go live

Look at the build log first (**Workers & Pages**, **wempos-forum**,
**Deployments**). To deploy by hand, use the live branch and nothing else.
**LIVE**:

```bash
git switch production && git pull
pnpm install --frozen-lockfile && pnpm run deploy
```

---

## Sign-in trouble

### Every password is suddenly wrong

`PASSWORD_PEPPER` on the live site was changed or deleted. The passwords
themselves are fine. Don't make up a new one, and **don't sign out**: everyone
who's still signed in, you too, stays signed in.

1. See what changed and when: `pnpm exec wrangler versions list`, and the audit
   log.
2. If it broke with the last change, `pnpm exec wrangler rollback` to the
   version before it may bring the old value back. Try to sign in from a
   private window. **LIVE**
3. Otherwise it's in the envelope. Test it on your computer first (RUNBOOK
   step 6), then put **only** that one back. **LIVE**:

   ```bash
   pnpm handover:unseal <envelope> --identity ~/.wempos-forum/trustee.key --wrangler --only PASSWORD_PEPPER
   ```
4. People who signed up or changed their password while it was wrong need a new
   password after that.

**It's in no envelope and nobody has it?** If the live site still has the right
value, nothing is lost: leave that secret alone and don't delete the Worker. If
it's really gone, every member has to reset by recovery email (if they set
one) and 2FA stops working. That decision is Wempo's.

### "Sign in with accounts" or chat stopped after a secret changed

Two Workers share the secret, and both need the **same** value: `RELAY_TOKEN`
is on the forum and `accounts`, `CHAT_LINK_TOKEN` on the forum and
`wempo-chat`. [Replace it](#replacing-a-secret) on both, then sign in through
<https://accounts.wempos-forum.com> to check.

### Replacing a secret

Not for the pepper. A new value works right away, without a deploy. **LIVE**:

```bash
openssl rand -hex 32 > ~/new-secret && chmod 600 ~/new-secret
pnpm exec wrangler secret put NAME < ~/new-secret                    # the forum
pnpm exec wrangler secret put NAME --name accounts < ~/new-secret    # only if it's shared (or --name wempo-chat)
rm ~/new-secret
```

Keys from other companies (`RESEND_API_KEY`, the Turso ones) come from that
company's site instead. Write down what you replaced: the envelope is out of
date now, and Wempo has to seal a new one.

### Cloudflare wants a code you don't have

The site keeps running, so don't rush.

- **You're a member of the account:** use your own login.
- **It's Wempo's login:** the recovery codes are in the envelope's notes
  (`--show-notes`). Each works once. On the code page, choose the backup code
  option.
- **No codes:** choose the recovery option on the code page, or start at
  <https://dash.cloudflare.com/login-help>. From a computer that signed in
  before, it takes 3 to 5 days. It goes through the sign-in email, so guard
  that inbox.
- Nobody who really helps you will ask for a code or a password.

### GitHub access is lost

The code is public, so nothing is lost. To keep merging, you need to be an org
owner (SECRETS.md step 4), or use the recovery codes in the envelope's notes.

---

## The envelope or a backup won't open

- **`no identity matched any of the recipients`:** it was sealed for a
  different key. `age-keygen -y ~/.wempos-forum/trustee.key` shows your key's
  public half. Compare it with `handover/envelope-recipients.txt`. Try another
  key you have, the second copy, or an older envelope. If Wempo's own key is on
  that list, his opens it too.
- **`no such file`:** the path is wrong, or your key isn't where the command
  looks.
- **Damaged:** compare the file with its label (`shasum -a 256 <file>`) and try
  the second copy.
- **You only have the paper key:** RUNBOOK, "Your key".
- **A drill fails:** don't overwrite anything, and try the backup before it.
  The report in `~/wempos-forum-backups/drill-reports/` says which step failed.

Without the right key nobody can open it, not even Cloudflare. Don't send the
envelope or your key to anyone to "fix". Most secrets can be replaced. The
pepper can't, so leave the live site running as it is.

---

## People

### A lawyer, a company or "the police" want something

**Don't hand over anything** about a member (email, IP address, DMs, real
name) because an email asks, however official or urgent it looks. Don't ignore
it either.

1. Save it, with the date. Keep the post and everything about it: delete
   nothing while this is open.
2. Reply only: "We've received this and will get back to you." Don't admit,
   argue or promise.
3. Check it's real: call the office on a number you looked up, not the one in
   the email.
4. Get a real lawyer, and Wempo's parent or guardian if he can't answer.
   Account details normally need a valid court order or warrant. The one quick
   exception is someone's life being in danger
   ([above](#a-member-might-hurt-themselves-or-someone-is-in-danger)).
5. Some have a clock and their own page: intimate images, 48 hours
   ([runbook](../docs/take-it-down-runbook.md)), and copyright
   ([guide](../docs/copyright-agent.md)). A post that clearly breaks the rules
   can be hidden like any other. Hiding isn't deleting.
6. A parent asking about their child's account:
   [kid accounts](../docs/kid-accounts.md).
7. Don't post about it on the forum.

### A security hole is reported

Thank them, ask them not to share it, and follow `SECURITY.md`. Don't discuss
it in public. If it's being used right now, [pause the site](#pause-the-site).

### The admins are angry, or don't believe you

Your job is small: keep the forum running until Wempo is back. The admins still
run the community, so bans and rules are up to them, not you.

- Post once, calmly: who you are, that you only look after the machines, and
  until when. Point at anything Wempo wrote about you.
- **Nobody gets** the envelope, your key, a backup or a login, whoever asks and
  however angry they are. A vote doesn't change that.
- Don't take anyone's role away over an argument. If someone is destroying
  things, that's different:
  [lock the account](#an-admin-account-is-doing-things-its-owner-wouldnt).
- Take a backup, and keep notes for Wempo. Big decisions wait for him.
