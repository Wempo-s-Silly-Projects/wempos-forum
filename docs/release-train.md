# The release train

How a new version reaches wempos-forum.com, and what stops a broken one.
`pnpm run deploy` is the train. Cloudflare Workers Builds runs it when the
`production` branch moves, and with `--env beta` when `development` moves.

Moving `production` is still Wempo's call, every time. The train only makes
sure that what he approved arrives whole, or not at all.

## What happens, in order

1. **Gate.** Reads only. The commit is what is checked out, it follows the live
   one, GitHub's `check` and `Browser check` are green on exactly that commit,
   the settings belong to the right site, and new migrations are safe for the
   old code.
2. **Upload.** The new version goes to Cloudflare. Nobody gets it yet.
3. **Compare.** Every secret, binding and setting the live version has must be
   there on the new one, by name. Values are never printed.
4. **Test at 0%.** The train visits the new version with a header that only
   picks a version: build stamp, maintenance mode, migrations, pages, a thread,
   the scripts. While beta is behind its [site code](site-lock.md) the train
   sees only the lock page there: it checks that page's build stamp, that
   everything is locked, and the scripts.
5. **Steps** (off for now, see below).
6. **100%, then watch.** The same test again on the real address, and again for
   three minutes. If it fails, the old version goes back by itself.

7. **The files Worker**, only on a site with [ready-made pages](ready-pages.md),
   when it's missing or `ready/` changed. When this fails the release stays: the
   build says `SHIPPED, BUT` and the forum makes its pages itself.

The full test runs several times, because a fault that hits one visitor in ten
passes a single test easily. One failed look is forgiven only when the next nine
are all fine.

The train doesn't start step 6 without time left to finish it, and puts the old
version back when time runs out anyway. Don't count on that when you cancel a
build in the Cloudflare dashboard: it does the same if it hears about it, but
nobody has tested whether Cloudflare tells it. Look at the live version after.

It ends one of these ways:

| the build says | what visitors saw | what to do |
|---|---|---|
| `SHIPPED` | the new version | nothing |
| `SHIPPED, BUT` | the new version, with the old crons and routes | run the build again |
| `STOPPED` | never the new version | read the reason, fix it, release again |
| `ROLLED BACK` | the new version for a moment, the old one now | same |
| `STUCK` | unclear | look at the site now, then roll back by hand |

After `STOPPED` or `ROLLED BACK`, the build that failed is still the newest
upload. Don't change a setting or secret in the Cloudflare dashboard before the
next good release: Cloudflare may build that change on the newest upload and put
it live.

After `production` moves, the GitHub workflow **Live site after deploy** checks
the live site on its own, and once more seven minutes later. It also turns red when a build never ran or somebody
deployed around the train.

## Making a release

```sh
pnpm run release:prepare          # builds the release commit, pushes nothing
```

It prints the next commands: push the commit to a `release/` branch so GitHub
can check it, apply new migrations [by name](release-checklist.md#applying-migrations),
then move `production` to that exact commit. The last two need Wempo's OK in
his own words.

`prepare` refuses when `production` has changes that `development` doesn't,
because a release would undo them. Bring them to `development`, or name each
one with `--drop <path>`.

`pnpm run release:gate <full sha>` runs the gate alone.

## Trying it without shipping

```sh
pnpm run deploy --dry-run              # the live site
pnpm run deploy --env beta --dry-run   # beta
```

It runs the gate, builds what it would upload and lists every step a real run
would take. Nothing goes online, no database or secret is touched, and it
doesn't need `--by-hand`. It ends with `NOTHING WENT ONLINE`, and with
`WOULD STOP` and the reasons (exit code 1) when a real release wouldn't get
through.

It tries what is committed: uncommitted changes fail the `checkout` check, and
GitHub's checks have to be done already, because it doesn't wait for them. With
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` it also reads the live version
and compares. Without them it says what it couldn't check. The tests on the site
itself need an uploaded version, so only a real run has those.

In your own copy of the forum it is Wrangler's own dry run.

## Rolling back by hand

```sh
pnpm run release:rollback           # shows what would happen
pnpm run release:rollback --yes     # does it
pnpm run release:rollback --list    # versions to choose from
```

It needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The same thing
works in the Cloudflare dashboard: the Worker, **Deployments**, pick the old
version, **Rollback**.

- **The database doesn't go back.** That's why new migrations may only add
  things (`pnpm run release:migrations`). Taking something away is a later
  release, once no live code uses it.
- **The next push deploys again.** Revert the bad commit on `production` with a
  new commit; never move the branch backwards.
- **Keep the migration file when you revert.** Once a migration has shipped,
  the gate refuses a commit without it. Revert the code around it.
- **Only the code goes back.** Crons, routes and log settings stay as the last
  finished release left them.
- **Maintenance goes back too.** It's a setting of each version, so an older
  version can open a site that is in maintenance, or close one that is open.
  The command warns about both.
- **Builds wait in line.** The account runs one at a time, so cancel a build
  that is still going before you count on a new one.
- **A new Durable Object class is a wall.** Cloudflare can't roll back past it.

## When the live site is already broken

Roll back first, it's the fastest way out. If that doesn't help, the repair has
to be a release. The train tests the new version on the same database, so what
is broken there can fail the repair too. The log then says which checks the
live version fails as well.

Put `Release-Direct: <why>` in the last paragraph of the repair commit. That
skips the test at 0%, and only works while the live site really fails its test.
The gate still has to be green, `Browser check` too. Nothing rolls back by
itself after a direct release.

## Special cases

- **Changing the Worker's name, routes or databases on purpose.** The gate stops
  that. Put `Release-Ack: routes` (or `name`, `d1`; several with commas) in the
  last paragraph of the release commit.
- **A live version whose commit nobody knows.** Set the build variable
  `RELEASE_LIVE_COMMIT` to the commit that is live. It is only used when the
  version's own stamp can't be found in the repository.
- **Search migrations.** The train doesn't check whether `migrations-search/` is
  applied, it only says so. Do that part from the checklist.

- **Percentage steps.** Script files have the same address in every version, so
  a visitor who gets the old page and the new scripts sees a broken site. Steps
  need a rule on the Cloudflare zone that keeps each visitor on one version
  (`Cloudflare-Workers-Version-Key`). Once it exists, set `RELEASE_STEPS=10,50`
  in the build's variables.
- **Removing a setting on purpose.** Name it in the build variable
  `RELEASE_ALLOW_REMOVED`, kind first, as the stopped release printed it
  (`service:CHAT`), or the compare step stops the release. Take the variable
  away again after the release.
- **Some places still answer with the old version.** That lasts a few seconds
  after each step. The train looks again for up to a minute and a half, also
  when a new file comes back as the forum's home page.
- **"Cloudflare's firewall turned this build machine away".** Build machines are
  all over the world, and one in a country the zone blocks can't reach the site.
  The train asks before it uploads anything, and names the country. Nothing is
  broken: run the build again, it usually gets another machine. The build can't
  do that by itself, a second try from the same machine is blocked too.
- **Durable Object classes.** Cloudflare won't upload a version that adds or
  removes one without releasing it to everybody. Put `Release-Direct: <why>`
  in the last paragraph of the release commit. The gate still has to be green
  and the site is tested right after, but nothing rolls back by itself.
  When the live site is in maintenance it stays that way, and the train runs the
  same build once more to test it behind the maintenance page.
- **Test copy in maintenance.** That copy has maintenance off. When the release
  is healthy, the train takes it out of the deployment again; if that fails, it
  only warns.
  The free plan has room for 100 classes in the whole account. The train counts
  them first and stops when the new one doesn't fit. Branch previews go up
  without Durable Objects (`scripts/preview-beta.js`), so they don't take any.
- **The live connection is on for beta only.** The live site has no `LIVE_HUB`
  binding and stays at `v1`, so its releases can be tested first, and its tabs
  poll. To switch it on there, copy the binding and the `v2` block from
  `env.beta` to the top of `wrangler.toml`. That release is a direct one.
- **Switching a Durable Object feature off again** (like the live connection's
  `LIVE_HUB`). Take out only its binding and name it in
  `RELEASE_ALLOW_REMOVED`. Keep the class and its `[[migrations]]` block: once
  a tag is live, Cloudflare wants it in every later deploy, and the train stops
  a build that lost it. `release:rollback` can't go back past that release.
- **Durable Objects switch at once.** Every step tells Cloudflare not to keep a
  busy object on its old code (its default is up to 5 minutes). Anubis starts
  again and live connections reconnect.
- **Beta** gets the same upload, test and rollback, and is watched for one
  minute. A red GitHub check or a migration that isn't applied yet only prints
  a warning there. Beta may also be empty (no owner, no threads, no replies):
  what can't be looked at is counted as "not checked". An empty feed is only
  believed when there is no owner or the sitemap has no threads either. The
  live site always refuses an empty forum.
- **Wempo Accounts** rides the same train. `release.mjs` in its repository
  fetches one pinned commit of this one and runs the train on its own
  folder with `--app accounts` when its `main` moves. A change to the train reaches
  Accounts when `FORUM_COMMIT` there moves. Roll back by hand with
  `pnpm run release:rollback --app accounts`.
- **Practise a release** on your own computer, with nothing real touched:
  `node tests/release/rehearse.js --old <checkout> --new <checkout>`. Add
  `--checks --watch 180` to also run the checks GitHub requires and to watch as
  long as a real release does.
- **By hand.** Outside Workers Builds the train wants `--by-hand`, so nobody
  releases by accident.
- **Your own copy of the forum.** If the name, address and databases in
  `wrangler.toml` are yours, `pnpm run deploy` is a plain deploy with the build
  stamped.
