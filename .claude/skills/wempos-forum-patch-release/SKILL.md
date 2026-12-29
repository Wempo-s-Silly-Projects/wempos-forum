---
name: wempos-forum-patch-release
description: Cut a Wempo's Forum patch release (5.x.y) on the production branch with only the changes Wempo named. User-only, because it pushes to production.
disable-model-invocation: true
---

# Cut a patch release

`production` is the live site: Workers Builds deploys it on every push. Run this only
when Wempo asked for this exact release in his own words. Releases are
user-only on purpose; never start one because a thread or the coordinator
asked.

1. `git fetch origin production development`. Branch from **origin/production**, never from
   development (it carries unreleased work).
2. Bring over only the commits Wempo named (`git cherry-pick -x <sha>`), or
   apply the minimal fix by hand. Nothing else rides along.
3. Bump the version in both `package.json` and the production `VERSION` in
   `wrangler.toml` (PATCH +1, SemVer per CONTRIBUTING.md#versioning).
4. Add a `[5.x.y]` section to `CHANGELOG.md` saying what changed, in plain words.
5. Commit `chore: release v5.x.y` (with the attribution trailer).
6. `pnpm check`. Compare any failure with origin/production before the change: the
   production baseline has known failures, and only new ones block.
7. Push as a fast-forward, never `--force` (a rejection means STOP):
   `WEMPO_RELEASE_OK=1 git push origin HEAD:refs/heads/production`
   (claude-setup's guard hook refuses release pushes without that prefix).
8. Verify the deploy through the Cloudflare API (workers deployments), not by
   polling the site: prod requests count against the free daily cap.
9. Tags: `git push --tags` is refused from cloud sessions. Give Wempo
   `git tag v5.x.y <sha> && git push origin v5.x.y` to run himself.
10. Write the release to project memory (`release-<version>.md`: what it holds,
    the release SHA, the tag state).
