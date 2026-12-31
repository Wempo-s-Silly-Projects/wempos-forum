# What breaks if...

Find what you're **seeing** and do the steps in order. This is written for
someone standing in for Wempo who isn't an expert. Most things here can wait
an hour. Three can't: [a person in danger](#a-member-might-hurt-themselves-or-someone-is-in-danger),
[an adult after a child](#an-adult-is-writing-to-a-child-in-a-way-that-feels-wrong)
and [someone has broken in](#someone-has-broken-in).

## Find it fast

- [Is the live site healthy?](#is-the-live-site-healthy), [Nothing on this page matches](#nothing-on-this-page-matches), [Which site uses what](#which-site-uses-what), [Pause the site](#pause-the-site)
- **[A member might hurt themselves, or someone is in danger](#a-member-might-hurt-themselves-or-someone-is-in-danger)**: [An adult is writing to a child in a way that feels wrong](#an-adult-is-writing-to-a-child-in-a-way-that-feels-wrong), [Someone posted a member's address, school or a threat](#someone-posted-a-members-address-school-or-a-threat)
- **[Someone has broken in](#someone-has-broken-in)**: [An admin account is doing things its owner wouldn't](#an-admin-account-is-doing-things-its-owner-wouldnt), [Code nobody wrote is going live, or a login box looks wrong](#code-nobody-wrote-is-going-live-or-a-login-box-looks-wrong), [People are logged in as somebody else, or see others' messages](#people-are-logged-in-as-somebody-else-or-see-others-messages), [Opening one thread does strange things](#opening-one-thread-does-strange-things), [A token or key is public (GitHub, a screenshot, a chat)](#a-token-or-key-is-public-github-a-screenshot-a-chat), [Someone says they have the user table and wants money](#someone-says-they-have-the-user-table-and-wants-money), [Someone who says they're Wempo wants the envelope](#someone-who-says-theyre-wempo-wants-the-envelope), [Your computer, your key or the envelope was stolen](#your-computer-your-key-or-the-envelope-was-stolen)
- **[Posts or members are missing or wrong](#posts-or-members-are-missing-or-wrong)**: [Something is wrong, but people kept posting](#something-is-wrong-but-people-kept-posting), [Rewinding the database (Time Travel)](#rewinding-the-database-time-travel), [I rewound to the wrong time](#i-rewound-to-the-wrong-time), [The database was deleted](#the-database-was-deleted), [The damage is older than 7 days](#the-damage-is-older-than-7-days), [The backups look tiny or old](#the-backups-look-tiny-or-old), [Search is empty or wrong](#search-is-empty-or-wrong)
- **[The site is down or acting up](#the-site-is-down-or-acting-up)**: ["Error 1027", or pages load but nobody can post](#error-1027-or-pages-load-but-nobody-can-post), [Posting still fails after midnight, "Exceeded maximum DB size"](#posting-still-fails-after-midnight-exceeded-maximum-db-size), ["Sorry, you have been blocked"](#sorry-you-have-been-blocked), [The browser says "Deceptive site ahead"](#the-browser-says-deceptive-site-ahead), [Hundreds of new accounts are posting spam](#hundreds-of-new-accounts-are-posting-spam), [The site broke after a deploy](#the-site-broke-after-a-deploy), [The site is a parking page, or the address doesn't work](#the-site-is-a-parking-page-or-the-address-doesnt-work), [Pushes to `production` don't go live](#pushes-to-production-dont-go-live)
- **[Sign-in trouble](#sign-in-trouble)**: [Every password is suddenly wrong](#every-password-is-suddenly-wrong), [A member lost their password, email and phone, and asks you to let them in](#a-member-lost-their-password-email-and-phone-and-asks-you-to-let-them-in), ["Sign in with accounts" or chat stopped after a secret changed](#sign-in-with-accounts-or-chat-stopped-after-a-secret-changed), [Replacing a secret](#replacing-a-secret), [Cloudflare wants a code you don't have](#cloudflare-wants-a-code-you-dont-have), [GitHub access is lost](#github-access-is-lost)
- **[The envelope or a backup won't open](#the-envelope-or-a-backup-wont-open)**
- **[People](#people)**: [A lawyer, a company or "the police" want something](#a-lawyer-a-company-or-the-police-want-something), [A parent wants their child's account gone](#a-parent-wants-their-childs-account-gone), [A security hole is reported](#a-security-hole-is-reported), [The admins are angry, or don't believe you](#the-admins-are-angry-or-dont-believe-you)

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
- `blog.wempos-forum.com` opens.
- `accounts.wempos-forum.com` sends you to the forum's sign-in page, and
  `chat.wempos-forum.com` doesn't open at all. Both were taken offline on purpose
  in December 2026, so don't repair them.

**Everything is down, and the Cloudflare dashboard and other websites too?**
Then it's Cloudflare, not you. Check <https://www.cloudflarestatus.com>, change
nothing, and wait. Moving to another host would take longer than the outage.
Tell members somewhere that isn't the forum, if there is such a place, and go
through the list above when it's over.

### Nothing on this page matches

You will meet things nobody thought of. This order is safe for all of them:

1. **Is a person or members' private data at risk?** Then stop it spreading
   first: [pause the site](#pause-the-site), ban the account, take the thing
   down. All of that can be undone.
2. **What changed last?** A setting, a rule, a deploy, a script, you yourself?
   Ask the admins and read the audit log. Undo **that one thing** and look
   again. It's the answer more often than not.
3. **Write down** the exact words of the error, the time, and who sees it. Try
   another browser and another network: is it everyone, or only some people?
4. **Don't** rewind, restore, redeploy or replace secrets just to try
   something. Those are for problems you've recognised.
5. **Nothing getting worse?** Then it can wait for Wempo or a developer. Tell
   members it's known. A quiet forum for a few days is fine, lost data isn't.

### Which site uses what

| Site | Worker | Database | In the weekly backup? |
|---|---|---|---|
| wempos-forum.com | `wempos-forum` | `wempo-forum-data` | **yes** |
| forum search | `wempos-forum` | `wempo-forum-search` | no, it can be rebuilt |
| accounts (offline, only redirects) | `accounts` | `wempo-forum-data`, the **same one** | yes, it's the forum's |
| chat (offline) | `wempo-chat` | `wempo-chat-data`, the old messages | **no** |
| blog | `wempos-blog` | `wempo-blog-data` | **no** |
| beta.wempos-forum.com | `wempos-forum-beta` | `wempo-forum-data-beta` | no |

Beta has its own database, but it holds a copy of real members' data, so it's
private too. A command without `beta` in it goes to the **live** site. If
something you did on beta shows up on the live forum, stop using beta, check
that the two `database_id`s in `wrangler.toml` still differ, and repair the
live data as below. A forum backup never goes into another site's database.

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
the blog keeps running. If the live code itself was tampered with,
don't trust the pause. Roll back first.

---

## A member might hurt themselves, or someone is in danger

Do this now. You don't need Wempo's OK, and you don't have to be sure.

1. **Danger right now** (a method, a time, a goodbye, an attack happening):
   call the emergency number **where the person is**, if anything they posted
   says where: 911 in the US and Canada, 999 in the UK, 112 in the EU. If you
   don't know where they are, call your own and say so. Tell them what was
   posted, when, and the username.
2. **Write to the person,** kindly and plainly, in a reply to their post: "I read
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

### An adult is writing to a child in a way that feels wrong

Asking for photos, for secrets, or to meet. You don't have to be sure, and it
doesn't matter how popular they are.

1. **A meeting is planned, or the child is in danger now:** call the police
   (the emergency numbers above).
2. **Answer the child:** "You did the right thing telling me. This isn't your
   fault. Don't go, don't answer them, don't delete anything, and tell a
   grown-up you trust today." Don't promise to keep it secret.
3. **Stop the adult quietly.** Ban the account (desk, **bans & users**) with a
   neutral reason. Don't write to them, warn them or accuse them in public.
4. **Keep the evidence where it is.** Delete nothing. Write down both usernames
   and the dates. **Don't open, copy, save or send on any picture of a child.**
5. **Report it.** In the US: <https://report.cybertip.org> or 1-800-843-5678.
   In the UK: the police or <https://www.ceopeducation.co.uk>. Elsewhere: the
   local police.
6. **Tell the child's parent,** through the contact on the consent record if
   there is one, unless the parent may be part of the problem. Then leave that
   to the police.
7. **Do this with an adult admin,** and tell Wempo's parent or guardian. Check
   whether the same person wrote to other children, and tell the police.

**There's a sexual image of a child:** hide it, don't delete, copy or forward
it, and follow section 2 of [the runbook](../docs/take-it-down-runbook.md)
straight away.

### Someone posted a member's address, school or a threat

1. **A threat with a place or a time, or a child:** call the police where the
   member is, now.
2. Take **one** private screenshot with the link, the username and the time,
   then **hide** the post. Look for copies in other threads and in search,
   and hide those too. Don't repeat the details anywhere.
3. **Ban the account that posted it,** and leave its posts and messages in place
   for the police.
4. Write to the member: it's not their fault, they shouldn't answer, and they
   should tell a grown-up they trust. For a kid, tell the parent too, as above.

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

### People are logged in as somebody else, or see others' messages

Pages meant for one person are being stored and shown to others. Usually
someone just turned on caching ("cache everything", a speed setting).

1. Turn **that change off**: Cloudflare dashboard, the domain, **Caching**,
   **Cache Rules**. Ordinary Cloudflare settings don't store pages.
2. **Then** throw away the stored pages: **Caching**, **Configuration**, **Purge
   Everything**. Pausing the forum alone may not help, because stored pages
   don't reach it.
3. Test with two accounts in two browsers: each sees only its own name.
4. If it came from a deploy and not a setting,
   [roll back](#the-site-broke-after-a-deploy).
5. Write down since when, and what people could see. It's a data leak, so the
   72 hours below apply.

### Opening one thread does strange things

Posts nobody wrote, pop-ups, being signed out: a script may be hidden in it. It
can do anything the person who opens it can do, so **nobody opens it while
signed in**, least of all an admin.

1. Ban the account that posted it (desk, **bans & users**). That hides all its
   posts without opening them. Do this before pausing, because the pause locks
   the desk too.
2. If it goes on, [pause the site](#pause-the-site) until a developer has fixed
   the hole. Hiding the thread isn't the cure.
3. **Everyone who opened it** signs out everywhere, changes their password and
   checks what their account did. Admins first.
4. Report it privately, the way `SECURITY.md` says. Don't explain it on the
   forum.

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
- **`PASSWORD_PEPPER`:** take the picture or post down **first**, and write down
  who may have seen it. Don't change it, that locks everyone out. On its own it
  opens nothing: it's dangerous together with a copy of the database. So check
  the audit log for exports, and ask whether a backup or a laptop is missing.
  If the database leaked too, everyone needs a new password by recovery email,
  and planning that is for Wempo.
- **A database backup or export:** it holds members' DMs, emails and password
  hashes. Take it down, note where it was and for how long, and get a lawyer's
  advice quickly. Many places have a deadline for reporting it (72 hours in
  the EU and UK), and members have to be told if the risk to them is high.

  **In a GitHub repo,** deleting the file isn't enough. This is the one case
  where the history has to be rewritten, which needs a force-push: get someone
  who has done it, with a copy of the repo first, following
  [GitHub's guide](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).
  Then ask GitHub Support to clear stored views and forks, and ask the owners of
  forks to delete them. Making the repo private doesn't make public forks
  private. Treat the data as copied anyway: plan new passwords for everyone.

### Someone says they have the user table and wants money

1. **Don't pay, don't negotiate, don't answer.** Paying doesn't get data back.
2. Save the whole message. Don't open its files or links.
3. **Is it real?** Look up a few of the names they sent. If the emails match
   real accounts, treat it as real.
4. **Close the way in:** audit log, tokens and admin accounts, as above.
5. **Tell the police** (in the US also <https://www.ic3.gov>) and get a lawyer
   the same day. If it's real, the 72-hour clock above started when you found
   out, and children's data makes it more serious.
6. Wempo, his parent or the lawyer decides what members are told. Don't deny it
   in public meanwhile.

### Someone who says they're Wempo wants the envelope

A new number, a hurry, "don't call", "the site is about to be hacked": that's
what scams look like, even with his nickname and an in-joke. **Send nothing.**

1. Reach him some way you already had: his old number, his email, his family.
   If you agreed on a code word, ask for it.
2. Wempo has his own key and logins, so he never needs **yours**. The envelope
   and your key never travel together, and never by email or chat.
3. Warn the admins that someone is pretending to be him.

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

## Posts or members are missing or wrong

Is it a lot, or one thing? Hidden posts aren't gone (desk, **hidden posts**).
Then work out **when** it happened, to the hour:

| What you see | Do this |
|---|---|
| A lot is **gone**, and it just happened | [Rewind](#rewinding-the-database-time-travel) |
| Things are **wrong** (names, dates, text), or people kept posting for a day or more since | [Save the old state, repair later](#something-is-wrong-but-people-kept-posting) |
| The database is **gone from the list** | [Undelete it](#the-database-was-deleted) |
| Damage **older than 7 days** | [Copy back only what's missing](#the-damage-is-older-than-7-days) |
| Only search is wrong | [Search](#search-is-empty-or-wrong) |

### Something is wrong, but people kept posting

Don't rewind and leave it there: everyone would lose everything since. You need
a **copy** of the old state to repair from. Rewinding reaches back exactly 7
days, **to the minute**, so if the damage is almost a week old, do this today.

1. **You have a good backup from before the damage?** That's your copy. Keep it
   where the weekly job can't delete it, and go to step 3.
2. **You don't?** Borrow the old state for a few minutes. **LIVE**, and not
   rehearsed yet. Nothing is lost as long as the site stays paused throughout:
   1. [Pause the site](#pause-the-site), then `pnpm handover:backup` (today).
   2. Rewind to just before the damage, with the commands in the next section.
      **Write down the undo bookmark it prints.**
   3. `pnpm handover:backup` again. This one is the old state. Note its name.
   4. Restore to the undo bookmark, check that today's posts are there, and
      open the site.
3. **Stop it from happening again:** nobody runs that script or button.
4. **Repairing** means changing only the wrong part of only the damaged rows,
   from the old copy, matched by id. That's for Wempo or a developer, tested on
   a local copy first. It can wait now that the old state is safe. After a wrong
   find-and-replace, never run the opposite one: it breaks words that were
   right. Afterwards check a few posts and links, and rebuild search once. Tell
   members you know about it.

### Rewinding the database (Time Travel)

This puts the **whole** database back to one moment in the last 7 days.
**Everything written after that moment goes away for everyone**: posts, DMs,
sign-ups, bans. If only a few things are missing, fixing them by hand is
kinder. **LIVE**:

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
   `binding = "FORUM_DB"`, the `database_id` line. (`SEARCH_DB` is search. For
   chat and the blog, look in the `wrangler` file of their own repo.)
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
backup into a new database: RUNBOOK step 9. That's for the **forum's** database
only.

**It was the chat's or the blog's, more than 7 days ago?** The weekly backup
doesn't cover those. Unless someone made a separate copy, the old messages are
gone, and it's best to say so honestly. Wempo or a developer can set up an
empty one from that site's own repo: a new database, its id in the `wrangler`
file, then its migrations. Never load the forum's backup into it.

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

### The backups look tiny or old

A real backup is several megabytes, about as big as the one before it. One of a
few KB is a **failed** backup, whatever its name says. Until you have a good
one, the 7-day rewind is the only safety net.

1. Copy the last good (big) backup to another folder, before the weekly job
   deletes it.
2. Make a fresh one now and test it: RUNBOOK step 8. The drill has to say
   `DRILL PASSED`.
3. See why it failed in `~/wempos-forum-backups/weekly.log`. A likely reason is
   a Cloudflare login that ran out (`pnpm exec wrangler login`).
4. From now on, look at the size and the drill report every week.

### Search is empty or wrong

Nothing is lost: search is a copy of the public posts. The owner's account has
a rebuild button on the forum's full search page. Press it **once**: it writes
a row per post, and the whole account shares 100,000 written rows a day. If the
search database itself is gone, undelete it as above. Locally,
`pnpm handover:restore` rebuilds it.

---

## The site is down or acting up

### "Error 1027", or pages load but nobody can post

A free daily allowance is used up. The forum, the blog and beta all share
it:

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

### Posting still fails after midnight, "Exceeded maximum DB size"

The database is **full**: 500 MB on the free plan. Reading works, writing
doesn't, on the accounts site too. Waiting won't help, and neither does hiding
posts. Never upgrade the plan.

1. `pnpm handover:backup`, and drill it. You're about to delete things.
2. See how big it is: `pnpm exec wrangler d1 info wempo-forum-data`.
3. Uploaded pictures are usually the biggest part. The safe thing to clear is
   the pictures waiting for approval: refusing one (desk, **images**) really
   deletes it. Don't empty tables by hand, and don't touch `users`, posts or
   `d1_migrations`.
4. Anything bigger, like moving pictures out or clearing old rows in batches,
   is for Wempo or a developer. Tell members the forum is read-only for now and
   nothing is lost.

### "Sorry, you have been blocked"

That page is Cloudflare's, not the forum's: a security rule stops visitors
before they reach it. The forum is fine, so don't roll back or restore.

1. Did someone add a rule lately, you included? **Security**, **Events** shows
   which rule blocked whom.
2. Switch **that rule** off under **Security**, **Security rules**. Check from a
   phone without Wi-Fi too.
3. Still need it? Start a new rule on **Managed Challenge**, watch **Events** for
   a day, and only then think about **Block**. Never block by something ordinary
   visitors share, like a whole browser or country.

### The browser says "Deceptive site ahead"

That red page comes from Google Safe Browsing, usually because of a link or
file somebody posted. Tell members not to click past it.

1. Hide the bad post and every copy of the link, without clicking it, and ban
   the account. Check that no login page was changed (see
   [a break-in](#code-nobody-wrote-is-going-live-or-a-login-box-looks-wrong)).
2. In [Google Search Console](https://search.google.com/search-console),
   **Security Issues** says what they found. (It needs an account that owns the
   site there, or a TXT record in the DNS.)
3. Only when it's all gone: **Request Review**. It takes a few days to a few
   weeks, and asking too early makes it take longer.
4. Anyone who typed a password on the bad page changes it.

### Hundreds of new accounts are posting spam

1. **Close the door, not the site.** The owner turns on **invite only** in the
   site settings: new accounts then need a code from an admin, and everyone
   else carries on. Can't, and it's getting worse?
   [Pause the site](#pause-the-site).
2. **Slow them down at Cloudflare.** **Security**, **Events** shows what they
   have in common (a country, a network, a browser). Make one WAF custom rule
   for that, with **Managed Challenge**, instead of blocking every address.
3. **Clean up by pattern, after a sample.** Find what only the spam has (the
   same link, the same hour), check ten by hand, then ban those accounts. A ban
   hides all their posts, and unbanning brings them back. Don't mass-delete
   with SQL.
4. Keep an eye on the daily limits. Turn **invite only** off when it's quiet.

### The site broke after a deploy

A new version tests itself, and puts the old one back if a test fails. Read the
last lines of the build log first (**Workers & Pages**, **wempos-forum**,
**Deployments**):

- **`STOPPED`** or **`ROLLED BACK`:** the old version is running, so there's no
  hurry. Until a new version ships, don't change a setting or secret in
  Cloudflare unless you must: that can put the failed version live.
- **`SHIPPED`** or **`STUCK`**, and the site is broken: roll back yourself.

**Roll back.** Run `pnpm exec wrangler rollback` and pick the last good version
(**LIVE**). It's also a button in the dashboard: **wempos-forum**,
**Deployments**, the old version, **Rollback**. Then **also** put a revert
commit on `production`, or the next deploy brings the bug back:

```bash
git switch production && git pull
git revert --no-commit <the bad commit>
git restore --source=HEAD --staged --worktree migrations
git commit -m "revert: what broke"
```

The `restore` line keeps the files in `migrations/`: without them the deploy is
refused. Then push it the way RUNBOOK step 10 says.

A rollback changes the **code only**, the database stays as it is. New
migrations may only add things, so the old code should still work. If you do get
errors like `no such column` or `no such table` after a rollback, **go forward
again**: `pnpm exec wrangler rollback` lets you pick the newer version too. If
it's still broken, or Cloudflare refuses to go back that far,
[pause the site](#pause-the-site) and wait for someone who can write the small
code fix. Rewinding the database is the last resort, because it loses every post
since.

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
- **Not expired:** a DNS record was probably changed or deleted. Ask whether
  someone was tidying, and read **Manage Account**, **Audit Log**, which shows
  the change. Nobody you know did it? Then it's
  [a break-in](#someone-has-broken-in).

  Each address belongs to its Worker, and Cloudflare makes the record itself,
  so don't type one in by hand. Go to **Workers & Pages**, the Worker,
  **Settings**, **Domains & Routes**, remove the address if it's still listed,
  and add it again with **Add**, **Custom domain**. **LIVE**. If a wrong CNAME
  record is in the way, write it down, then delete it.

  | Address | Worker |
  |---|---|
  | `wempos-forum.com`, `admin.wempos-forum.com` | `wempos-forum` |
  | `accounts.wempos-forum.com` (only redirects to the forum) | `accounts` |
  | `blog.wempos-forum.com` | `wempos-blog` |

  Leave the mail records (MX and TXT) alone. If those were deleted too, copy
  them back from the audit log.

### Pushes to `production` don't go live

Look at the build log first (**Workers & Pages**, **wempos-forum**,
**Deployments**). The usual reasons:

- **`STOPPED` because GitHub's checks aren't green yet:** the build only waits 5
  minutes, and the checks can take longer. Wait until `Check` and `Browser
  check` are green on your commit, then run the build again from its page.
- **`STOPPED` for another reason, or `ROLLED BACK`:** the log says which test
  failed. The live site keeps running the old version, so there's no hurry.
  What each word means: [the release train](../docs/release-train.md).
- **The build token was deleted or rolled:** choose a new one in **Settings**,
  **Builds**.
- **The 3,000 free build minutes of this month are used up,** shared by all the
  sites and beta. They come back next month, not at midnight. Merge less, and
  let small fixes wait.

If something really can't wait, deploy by hand, from the live branch and nothing
else. It needs a Cloudflare API token: dashboard, **My Profile**, **API
Tokens**, start from the **Edit Cloudflare Workers** template and add **D1**.
The account ID is on the **Workers & Pages** page. **LIVE**:

```bash
git switch production && git pull
pnpm install --frozen-lockfile
read -rs CLOUDFLARE_API_TOKEN && export CLOUDFLARE_API_TOKEN    # paste the token, press Enter
export CLOUDFLARE_ACCOUNT_ID=<the account ID>
pnpm run deploy --doctor      # says what the token can't do yet, changes nothing
pnpm run deploy --by-hand
```

Delete the token in the dashboard afterwards. (Not rehearsed yet.)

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

### A member lost their password, email and phone, and asks you to let them in

It may well be true, and it's also how accounts get stolen. A sad story, a
hurry or a friend who vouches isn't proof.

1. Point them to the normal ways first: the recovery email (a reset link from the
   sign-in page) and their 2FA backup codes.
2. **Don't** change an email address, switch off 2FA or set a password for
   anyone. Real proof is something set up **before**, like those codes.
3. No proof? Say no kindly, and offer a new account. Write to the address on
   record, so the real owner hears that someone tried.
4. If it looks stolen already, ban the old account to freeze it. Wempo can look
   at it later.

### "Sign in with accounts" or chat stopped after a secret changed

Nothing is broken: both were taken offline on purpose in December 2026. Members
sign in on the forum itself, at <https://wempos-forum.com/signin>.

### Replacing a secret

Not for the pepper. A new value works right away, without a deploy. **LIVE**:

```bash
openssl rand -hex 32 > ~/new-secret && chmod 600 ~/new-secret
pnpm exec wrangler secret put NAME < ~/new-secret                      # the forum
pnpm exec wrangler secret put NAME --name wempos-blog < ~/new-secret   # only if it was the blog's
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
6. Don't post about it on the forum.

### A parent wants their child's account gone

A real parent may see what's stored, stop it and have it deleted, so "delete
nothing" above isn't for this. But a stranger must not get a child's messages,
so check who's asking.

1. **Point them to <https://wempos-forum.com/kids/parent>.** They type the
   child's username, and a link goes to the parent email **on the consent
   record**. There they can see everything, pause the account and delete it
   all, without you.
2. **The mail came from another address?** Send nothing there, not even whether
   the account exists. If they can't use the old address, write to the one on
   the record and ask.
3. **No consent record?** Have an admin ban the account for now, which is safe
   whoever is asking, and let Wempo's parent or guardian check the request. The
   owner can delete the account after that.
4. Do it within days. Old messages from Wempo Chat are still stored in
   `wempo-chat-data`, so have Wempo or a developer check there too. Write down
   the username and date: if anyone ever restores an older backup, the account
   has to be deleted **again**.
5. If someone may be hurting the child, delete nothing and go to
   [this section](#an-adult-is-writing-to-a-child-in-a-way-that-feels-wrong).

How it works: [kid accounts](../docs/kid-accounts.md).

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
