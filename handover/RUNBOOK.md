# Runbook: from a clean computer to a working forum

For whoever is looking after Wempo's Forum while Wempo is away. Follow it top
to bottom. Every command is copy-paste. Times are estimates until the
first full rehearsal (see README.md).

You need:

- a Mac or a Linux computer (Windows: use WSL), with internet;
- the newest **backup** file, `wempos-forum-production-....tar.age`;
- the **sealed envelope**, `wempos-forum-envelope-....age` (only for real
  members' passwords and for redeploys);
- your **age key** (`~/.wempos-forum/trustee.key`), which opens both.

Nothing in steps 1 to 8 touches the live site. You can't break anything here.

## 1. Install the tools (10 min)

macOS (with [Homebrew](https://brew.sh)):

```bash
brew install git node age
```

Fedora: `sudo dnf install git nodejs age`. Debian/Ubuntu: `sudo apt install git age`
and Node from [nodejs.org](https://nodejs.org) (the apt one is too old).

Node must be **22.18 or newer** (`node --version`). Then turn on pnpm, which
the repo pins (never npm or npx):

```bash
corepack enable
corepack prepare pnpm@12.29.0 --activate
pnpm --version        # 12.29.0
```

## 2. Get the code (2 min)

```bash
git clone https://github.com/Wempo-s-Silly-Projects/wempos-forum.git
cd wempos-forum
git checkout development      # beta = newest code
pnpm install --frozen-lockfile
```

`development` is the beta branch, `production` is what the live site runs.
To match the live site exactly, use `git checkout production` instead.

## 3. Make the local setup (1 min)

```bash
pnpm setup:local
```

This writes `.dev.vars` with throwaway local secrets and makes empty local
databases. It never touches anything online.

## 4. Put the data back (1 min)

```bash
pnpm handover:restore ~/path/to/wempos-forum-production-....tar.age --identity ~/.wempos-forum/trustee.key
```

It opens the backup, checks its checksum and every table's row count against
the manifest, loads it into the local database, applies newer migrations and
rebuilds search. The last line says how many members and posts came back.

If it says the local database already has data, add `--replace`.

## 5. Start it and look (2 min)

```bash
pnpm dev
```

Open <http://localhost:8787>. You should see the real posts. Stop it with
Ctrl+C.

## 6. Make real passwords work (optional, 1 min)

Right now the local copy has a throwaway pepper, so members (and you) can't
sign in with their real passwords. With the envelope:

```bash
pnpm handover:unseal ~/path/to/wempos-forum-envelope-....age --identity ~/.wempos-forum/trustee.key --dev-vars
pnpm dev
```

Now sign in with your own forum account. If that works, the pepper in the
envelope is the right one. (Do this yourself: agents must never open a real
envelope, and the script won't let them.)

## 7. Run the restore drill (2 min)

```bash
pnpm handover:drill ~/path/to/wempos-forum-production-....tar.age --identity ~/.wempos-forum/trustee.key
```

It restores into a throwaway folder, proves the copy is whole, boots the
forum and checks it answers. `DRILL PASSED` means the backup is good.

That's a working copy. Steps 8 to 10 are only for when the live site itself
needs work.

## 8. Take a fresh backup of the live site

Needs your own Cloudflare login on the account (SECRETS.md step 4: Wempo
adds you as a member). Run `pnpm exec wrangler login` once, then:

```bash
pnpm handover:backup                 # production; --env beta for beta
pnpm handover:drill                  # checks the backup it just made
```

The backup lands in `~/wempos-forum-backups/`, sealed for the keys in
`handover/recipients.txt`. Taking one is a read: it changes nothing on the
site (D1 pauses for a few seconds while it copies).

## 9. Put the data back online (only if the live database is gone or broken)

Pick the smallest fix first:

1. **Bad change in the last 7 days, database still there:** D1 Time Travel
   puts it back to a moment in time, no backup needed:
   `pnpm exec wrangler d1 time-travel info wempo-forum-data`, then
   `pnpm exec wrangler d1 time-travel restore wempo-forum-data --timestamp=<before the problem>`.
2. **Database deleted, or older damage:** load the backup into a **new**
   database and point the forum at it:

```bash
pnpm handover:restore <backup> --identity <key> --replace --d1-sql /tmp/forum-d1.sql
pnpm exec wrangler d1 create wempo-forum-data-restored
pnpm exec wrangler d1 execute wempo-forum-data-restored --remote --file /tmp/forum-d1.sql
```

`--d1-sql` writes a copy D1 accepts (big image rows split under D1's 100 KB
statement limit, parent tables first). Then the NAME-PRESENCE check: every
migration name in the backup must be in the new database's ledger:

```bash
pnpm exec wrangler d1 execute wempo-forum-data-restored --remote --command "SELECT name FROM d1_migrations ORDER BY id"
```

Then in `wrangler.toml`, top-level `[[d1_databases]]` block with
`binding = "FORUM_DB"`, put the new `database_name` and `database_id`, apply
newer migrations (`D1_DATABASE=wempo-forum-data-restored pnpm run db:migrate:remote`),
set the secrets (`pnpm handover:unseal <envelope> --identity <key> --wrangler`)
and deploy (step 10). Rebuild search afterwards from the admin panel.

All of step 9 changes the live site: do it only with Wempo's OK, or under
the hand-over trigger you and he agreed (SECRETS.md, "When the trustee opens
it").

## 10. Deploy

Only ever with `pnpm run deploy` (never a bare `wrangler deploy`: it ships
without a version stamp). Normally you don't deploy by hand at all: pushing
to the `production` branch makes Cloudflare Workers Builds deploy it. To undo
a bad deploy, move `production` forward to a revert commit (never
force-push), or `pnpm exec wrangler rollback` to the previous version.

## Keeping it running for a week

- **Moderation:** the forum's admins handle it from the admin panel; see
  `docs/admin-guide.md`.
- **It's down / Error 1027 / "daily limit":** the forum runs on Cloudflare's
  free allowance (100,000 requests and 5 million database reads a day, reset
  at midnight UTC). It comes back by itself after the reset. Never change the
  account's plan or billing: the forum stays free, that's Wempo's hard rule.
- **Maintenance page:** the forum turns it on and off by itself when its
  database checks fail three times (`docs/automatic-maintenance.md`).
- **What breaks if...:** WHAT-BREAKS-IF.md.
- **Who to ask:** ONLY-WEMPO-KNOWS.md lists what's still in Wempo's head.
