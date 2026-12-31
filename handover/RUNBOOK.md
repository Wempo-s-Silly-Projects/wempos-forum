# Runbook: from a clean computer to a working forum

For whoever is looking after Wempo's Forum while Wempo is away (an adult,
SECRETS.md step 1). Follow it top to bottom. Every command is copy-paste into a
**Terminal** window. Plan an hour the first time.

**Something is on fire right now?** Go to [WHAT-BREAKS-IF.md](WHAT-BREAKS-IF.md)
instead.

You need:

- a Mac or a Linux computer with internet (Windows: use WSL, not tested yet);
- the newest **backup** file, `wempos-forum-production-....tar.age`;
- the **sealed envelope**, `wempos-forum-envelope-....age` (only for real
  members' passwords and for redeploys);
- your **age key**, `trustee.key`, which opens both.

**Where the backup is:** the weekly job puts it on Wempo's Mac, in
`~/wempos-forum-backups/`. The date is in the name, newest is best. If you
can't get to that Mac, use the copy you were given with the envelope, or, if
you have your own Cloudflare login, do steps 1 to 3, then make a fresh one with
step 8.

Steps 1 to 7 happen only on your computer. You can't break the live site there.

## Your key

The commands below expect your key at `~/.wempos-forum/trustee.key`. If it's
somewhere else, put it there:

```bash
mkdir -p ~/.wempos-forum && chmod 700 ~/.wempos-forum
cp ~/path/to/trustee.key ~/.wempos-forum/trustee.key
chmod 600 ~/.wempos-forum/trustee.key
```

Only have it on paper? Make that file with a text editor and type in the line
that starts with `AGE-SECRET-KEY-`, exactly. Then `age-keygen -y
~/.wempos-forum/trustee.key` should print the `age1...` line from the paper
(after step 1, which installs `age`).

## 1. Install the tools (10 min)

macOS (with [Homebrew](https://brew.sh)):

```bash
brew install git age
```

Debian or Ubuntu:

```bash
sudo apt update && sudo apt install -y git age curl libatomic1
```

Fedora: `sudo dnf install git age curl libatomic`.

Then, on all of them, pnpm (never npm or npx):

```bash
curl -fsSL https://get.pnpm.io/install.sh | env PNPM_VERSION=12.30.1 sh -
```

**Close the Terminal and open a new one**, so it finds pnpm. Then:

```bash
pnpm runtime set node 24 -g
pnpm --version        # 12.30.1
node --version        # v24-something
```

(Tested on Debian 13. The Mac and Fedora lines haven't been rehearsed yet.)

## 2. Get the code (2 min)

```bash
git clone https://github.com/Wempo-s-Silly-Projects/wempos-forum.git
cd wempos-forum
git checkout development      # beta = newest code
pnpm install --frozen-lockfile
```

`production` is what the live site runs, `development` is beta. For a local
copy either is fine.

Run everything from now on inside this `wempos-forum` folder. In a new
Terminal, that's `cd ~/wempos-forum` first.

## 3. Make the local setup (1 min)

```bash
pnpm setup:local
```

This writes `.dev.vars` with throwaway local secrets and makes empty local
databases. It never touches anything online. Its last lines suggest starting
the forum and opening `/setup`: skip that, your data comes from the backup.

## 4. Put the data back (1 min)

```bash
pnpm handover:restore ~/path/to/wempos-forum-production-....tar.age --identity ~/.wempos-forum/trustee.key
```

It opens the backup, checks its checksum and every table's row count against
the manifest, loads it into the local database, applies newer migrations and
rebuilds search. Look for `row counts match the manifest in all ... tables`:
that means nothing was lost. The last line says how many members and posts came
back. Fewer posts are "searchable" than there are posts, and that's normal:
search only holds public ones.

If it says the local database already has data, add `--replace`. If it can't
open the file, see WHAT-BREAKS-IF.md, "The envelope or a backup won't open".

Your computer now holds members' private data. Don't copy it anywhere, and
delete it when you're done ("Clean up", after step 7).

## 5. Start it and look (2 min)

```bash
pnpm dev
```

It prints a lot of warnings. Wait for `Ready on http://localhost:8787`, then
open <http://localhost:8787>: you should see the real posts. The Terminal stays
busy while the forum runs.

- **Warnings about remote bindings or AI charges** are fine to ignore. You
  aren't signed in to Cloudflare, so it can't reach or cost anything. Never add
  `--remote` to make one go away.
- **Stuck on "loading"?** The page needs `cdn.jsdelivr.net`. An ad blocker or a
  school or work network may block it. Your data is fine: try another browser
  or network.

**Press Ctrl+C in that Terminal to stop it** before the next step.

## 6. Make real passwords work (optional, 1 min)

Right now the local copy has a throwaway pepper, so members (and you) can't
sign in with their real passwords. With the envelope:

```bash
pnpm handover:unseal ~/path/to/wempos-forum-envelope-....age --identity ~/.wempos-forum/trustee.key --dev-vars
pnpm dev
```

Open <http://localhost:8787/signin> and sign in with your own forum account.

- **It works:** the pepper in this envelope is the right one. (A green box that
  asks where you live may show up on top. That's normal, leave it.)
- **"that username or password isn't right.":** check the password on the live
  site first. If it works there and not here, this envelope has the wrong
  pepper. Try an older envelope.

Do this yourself: agents must never open a real envelope, and the script won't
let them. Press Ctrl+C when you're done.

## 7. Run the restore drill (2 min)

```bash
pnpm handover:drill ~/path/to/wempos-forum-production-....tar.age --identity ~/.wempos-forum/trustee.key
```

It restores into a throwaway folder, proves the copy is whole, boots the
forum and checks it answers. `DRILL PASSED` means the backup is good.

### Clean up

When you don't need the local copy any more, stop the forum (Ctrl+C) and delete
the members' data **and** the opened secrets, both in the `wempos-forum` folder:

```bash
rm -r .wrangler/state .dev.vars
```

To use it again, start at step 3.

That's a working copy. **Steps 8 to 10 are only for when the live site itself
needs work**, and steps 9 and 10 change it: do them only with Wempo's OK, or
under the hand-over trigger you and he agreed (SECRETS.md, "When the trustee
opens it").

## 8. Take a fresh backup of the live site

Needs your own Cloudflare login on the account (SECRETS.md step 4: Wempo
adds you as a member). **Try this once while Wempo is still around,** not for
the first time when something is broken:

```bash
pnpm exec wrangler login
pnpm exec wrangler whoami       # your email, and the forum's account in the list
pnpm exec wrangler d1 list      # has to show wempo-forum-data
```

- **"command not found":** you're not in the `wempos-forum` folder, or steps 1
  and 2 aren't done on this computer.
- **Another account, or no `wempo-forum-data`:** run nothing else. `pnpm exec
  wrangler logout`, and sign in with the email address Wempo invited. If `whoami`
  lists several accounts, choose the one with the forum when it asks, or set
  `CLOUDFLARE_ACCOUNT_ID` to its id.
- **No terminal at hand?** The Cloudflare dashboard can roll back a Worker,
  change `MAINTENANCE_MODE`, renew the domain and show the audit log.

Then:

```bash
pnpm handover:backup                                              # production; --env beta for beta
pnpm handover:drill --identity ~/.wempos-forum/trustee.key        # checks the backup it just made
```

The backup lands in `~/wempos-forum-backups/`, sealed for the keys in
`handover/recipients.txt`. Make sure **your** public key is in that file first,
or you can't open it. Taking a backup is a read: it changes nothing on the site
(the database pauses for a few seconds while it copies). Look at the size: it
should be several megabytes, about like the one before.

That covers the forum. The blog, and the old messages of Wempo Chat (offline
since December 2026), have their own databases that the weekly job doesn't save.
For the blog (chat's is `wempo-chat-data`):

```bash
pnpm exec wrangler d1 export wempo-blog-data --remote --output ~/blog.sql
age -R handover/recipients.txt -o ~/wempos-forum-backups/blog-$(date +%F).sql.age ~/blog.sql && rm ~/blog.sql
```

## 9. Put the data back online

Pick the smallest fix that works. The first three are in WHAT-BREAKS-IF.md:

1. **Bad change in the last 7 days:** "Rewinding the database".
2. **Database deleted in the last 7 days:** "The database was deleted".
3. **Damage older than 7 days:** "The damage is older than 7 days". Don't load
   an old backup over newer posts.
4. **The database is gone for good:** load the newest backup into a **new**
   database, below. You lose everything written after that backup.

### Load a backup into a new database

```bash
git switch production && git pull && pnpm install --frozen-lockfile
pnpm handover:restore <backup> --identity ~/.wempos-forum/trustee.key --replace --d1-sql ~/forum-d1.sql
pnpm exec wrangler d1 create wempo-forum-data-restored
pnpm exec wrangler d1 execute wempo-forum-data-restored --remote --file ~/forum-d1.sql
rm ~/forum-d1.sql
```

`--d1-sql` writes a copy Cloudflare accepts. That file is **not encrypted** and
holds everyone's data, which is why the last line deletes it. If `d1 create`
offers to change `wrangler.toml` for you, say no. Loading it uses about a third
of the day's free writes, so do it once.

Then check it by name. Every migration in the backup must be in this list:

```bash
pnpm exec wrangler d1 execute wempo-forum-data-restored --remote --command "SELECT name FROM d1_migrations ORDER BY id"
```

### Point the forum at a different database

1. In `wrangler.toml` on the `production` branch, in the **top**
   `[[d1_databases]]` block with `binding = "FORUM_DB"`, put the new
   `database_name` and `database_id` (`pnpm exec wrangler d1 list` shows it).
2. Apply newer migrations:
   `D1_DATABASE=wempo-forum-data-restored pnpm run db:migrate:remote`.
3. **Commit that change to `production` and push it** (step 10). The deploy
   refuses a different database unless the commit says it's on purpose, so use
   this commit:

   ```bash
   git commit -am "fix: use the restored database" -m "Release-Ack: d1"
   ```

   If you only deploy it from your computer, the next push puts the old
   database back.
4. **Only if Wempo Accounts is ever switched back on** (it's offline since
   December 31, 2026): do the same there, it uses the same database. That's the
   `database_name` and `database_id` in `wrangler.toml` of
   <https://github.com/Wempo-s-Silly-Projects/wempo-accounts>, on `main`,
   with the same `Release-Ack: d1` line. Pushing there deploys it live.
5. The secrets are still on the Workers, so leave them alone. Only if the
   Worker itself was deleted: `pnpm handover:unseal <envelope> --identity
   ~/.wempos-forum/trustee.key --wrangler`.
6. Rebuild search once (WHAT-BREAKS-IF.md, "Search is empty or wrong"), and go
   through "Is the live site healthy?" there.

## 10. Deploy

Normally you don't deploy by hand: pushing to the `production` branch makes
Cloudflare Workers Builds deploy it.

```bash
git switch production && git pull
git add wrangler.toml && git commit -m "fix: what you changed"
git push origin HEAD:refs/heads/release/fix     # GitHub checks it, nothing goes live
```

Wait until `Check` and `Browser check` are green on that commit on GitHub (10
to 30 minutes). The deploy refuses a commit without them. Then, **LIVE**:

```bash
git push origin production
```

Cloudflare tests the new version before visitors get it, and puts the old one
back if a test fails. The build log ends with `SHIPPED` when it worked. If it
says anything else, or Builds isn't working, see WHAT-BREAKS-IF.md, "Pushes to
`production` don't go live". It also has the way to deploy by hand.

Never a bare `wrangler deploy` (it skips all those tests), never from
`development` (that puts beta code on the live site), and never force-push.
To undo a deploy, see WHAT-BREAKS-IF.md, "The site broke after a deploy".

## Keeping it running for a week

- **Moderation:** the forum's admins handle it from the admin panel, see
  [the admin guide](../docs/admin-guide.md).
- **A look each day:** "Is the live site healthy?" in WHAT-BREAKS-IF.md.
- **Once a week:** a backup and a drill (step 8).
- **Never change the account's plan or billing.** The forum stays on the free
  plan, that's Wempo's hard rule. The daily limits reset by themselves.
- **Maintenance page:** the forum turns it on and off by itself when its
  database checks fail three times
  ([how](../docs/automatic-maintenance.md)).
- **Who to ask:** ONLY-WEMPO-KNOWS.md lists what's still in Wempo's head.

## If it's longer than a week

- **What you may do stays the same:** everything Wempo can do (SECRETS.md,
  "When the trustee opens it"). Still, choose what's easy to undo: big changes
  can usually wait for him. Anything about money or the law goes to Wempo's
  parent or guardian.
- **Nobody gets the passwords,** family included. If they want someone else to
  help, that person gets their own login (SECRETS.md step 4).
- **Ask his family who decides from here,** and write it down. After a month
  without word it's their call, not yours. Closing the forum kindly is allowed
  too: take a backup, and tell members well ahead.
- **Tell members something short and true:** Wempo is away and the forum is
  being looked after. The reason is private.
- **Watch the dates.** Cloudflare first tries to renew the domain about 30 days
  before it runs out, with the card on the account, so check that the card
  works. Logins and tokens run out too, and the backup job needs one.
- **Share the work.** Ask an adult admin to be the second person.

## If git complains

If `git pull` complains that `pnpm-workspace.yaml` was changed, pnpm did that
while installing: `git checkout pnpm-workspace.yaml` and pull again.
