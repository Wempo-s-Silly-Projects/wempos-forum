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
   the scripts, the sign-in link to Accounts.
5. **Steps** (off for now, see below).
6. **100%, then watch.** The same test again on the real address, and again for
   three minutes. If it fails, the old version goes back by itself.

It ends one of four ways:

| the build says | what visitors saw | what to do |
|---|---|---|
| `SHIPPED` | the new version | nothing |
| `STOPPED` | never the new version | read the reason, fix it, release again |
| `ROLLED BACK` | the new version for a moment, the old one now | same |
| `STUCK` | unclear | look at the site now, then roll back by hand |

After `production` moves, the GitHub workflow **Live site after deploy** checks
the live site on its own. It also turns red when a build never ran or somebody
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
- **A new Durable Object class is a wall.** Cloudflare can't roll back past it.

## Special cases

- **Percentage steps.** Script files have the same address in every version, so
  a visitor who gets the old page and the new scripts sees a broken site. Steps
  need a rule on the Cloudflare zone that keeps each visitor on one version
  (`Cloudflare-Workers-Version-Key`). Once it exists, set `RELEASE_STEPS=10,50`
  in the build's variables.
- **Removing a setting on purpose.** Name it in the build variable
  `RELEASE_ALLOW_REMOVED`, or the compare step stops the release.
- **Durable Object classes.** Cloudflare won't upload a version that adds or
  removes one without releasing it to everybody. Put `Release-Direct: <why>`
  in the last paragraph of the release commit. The gate still has to be green
  and the site is tested right after, but nothing rolls back by itself.
- **Beta** gets the same upload, test and rollback. A red GitHub check or a
  migration that isn't applied yet only prints a warning there.
- **Wempo Accounts** rides the same train. `release.mjs` in its repository
  fetches one pinned commit of this one and runs `deploy.ts --app accounts
  --root <its folder>` when its `main` moves. A change to the train reaches
  Accounts when `FORUM_COMMIT` there moves. Roll back by hand with
  `pnpm run release:rollback --app accounts`.
- **By hand.** Outside Workers Builds the train wants `--by-hand`, so nobody
  releases by accident.
- **Your own copy of the forum.** If the name, address and databases in
  `wrangler.toml` are yours, `pnpm run deploy` is a plain deploy with the build
  stamped.
