# What breaks if...

Each row: what you'd notice, how bad it is, and what to do. "Kit" means a
command from this folder. Ordered roughly by how likely it is.

## The site shows "Error 1027" or a daily-limit page
Free daily allowance used up (100,000 Worker requests or 5 million D1 rows
read, account-wide). **It fixes itself** at 00:00 UTC (sometimes 15 to 35
minutes after). Meanwhile: nothing to restore. Look at Cloudflare, Workers,
the forum's Metrics for a crawler or a stuck browser tab hammering it. Don't
change the plan or billing, ever.

## A bad deploy broke the site
`pnpm exec wrangler rollback` (pick the previous version), or move the
`production` branch forward to a revert commit and let Workers Builds deploy
it. Never force-push `production`.

## A bad change wrecked data (mass delete, broken migration), database still exists
D1 Time Travel, no backup needed, for anything in the **last 7 days** (free
plan window): RUNBOOK step 9, option 1. Take a backup first (`pnpm
handover:backup`) so you can come back from the restore too.

## The database was deleted, or the damage is older than 7 days
Time Travel can't help (a deleted D1 database is gone). Restore the newest
backup into a new database: RUNBOOK step 9, option 2. You lose whatever was
written after that backup, so how often backups run (weekly job in
`handover/schedule/`) is how much you can lose.

## The search database is lost or wrong
Nothing is lost: it's a copy of public posts. Make a new empty one
(`wrangler d1 create`, `migrations-search/`), point `SEARCH_DB` at it, and
press rebuild in the admin panel. Locally, `pnpm handover:restore` rebuilds it.

## The pepper (`PASSWORD_PEPPER`) is lost
The worst one. Cloudflare never shows a secret again, so if it's in no
envelope and no password manager, **no member can sign in with their
password**, 2FA seals and admin tickets stop working, and IP-hash history
stops matching. Every member would have to reset their password (by recovery
email, if they set one) after a new pepper is set. That's why it's sealed
first. If Wempo is still around but lost his copy: as long as the live Worker
runs, the value still exists inside it, so **don't overwrite or delete that
secret**. Getting it out safely needs a small code change (the Worker seals
it to the trustee's public key) that isn't built yet.

## Another secret is lost
Make a new value and set it with `wrangler secret put NAME` on every Worker
that shares it (RELAY_TOKEN: forum + Accounts; CHAT_LINK_TOKEN: forum +
chat). Table in SECRETS.md.

## The envelope or the trustee's key is lost
An envelope without its key can't be opened, by anyone. That's the point.
The trustee makes a new key (SECRETS.md step 1) and Wempo seals a new
envelope (step 2). If Wempo can't, the paper copy of the key is the backup.

## Wempo's Cloudflare login is lost (or Wempo is unreachable)
If the trustee was added as an account member (SECRETS.md step 4), they log
in as themselves and nothing is blocked. If not, the recovery codes in the
envelope's notes get into Wempo's account. If neither exists, the site can't
be redeployed under its domain; a fork can run elsewhere from the public code
and a backup (`docs/self-hosting.md`), but members' passwords only work there
with the pepper.

## The domain `wempos-forum.com` expires
The site goes dark for everyone even though nothing else is wrong. Renew it
at the registrar (login in the envelope notes). Most registrars give a 30-day
grace period after expiry, then a costly redemption period. Prevention: auto
renew plus a second contact (SECRETS.md step 4).

## GitHub access is lost
The code is public, so nothing is lost: anyone can clone it. To keep merging
and deploying under the same repo, the trustee needs to be an org owner
(SECRETS.md step 4); otherwise use Wempo's GitHub recovery codes from the
envelope notes.

## Workers Builds stops deploying
Pushes to `production` don't go live. Deploy by hand from a checkout of
`production`: `pnpm install --frozen-lockfile && pnpm run deploy` (needs a
Cloudflare login on the account).

## A backup won't open, or the drill fails
Don't overwrite anything. Try the previous backup: `pnpm handover:drill
<older file>`. The drill report in `~/wempos-forum-backups/drill-reports/`
says which step failed.

## A security hole is reported while Wempo is away
Follow `SECURITY.md`. If it's being exploited right now, the forum's
maintenance switch (admin panel) or a rollback stops the bleeding; the fix
waits for a person who can review it.

## Someone sends a legal takedown (DMCA, TAKE IT DOWN)
`docs/take-it-down-runbook.md` and `docs/copyright-agent.md` have the steps
and the 48-hour clock.
