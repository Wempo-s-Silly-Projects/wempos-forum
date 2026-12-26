# Review instructions

Failure in this repo means someone sees what they shouldn't (a hidden post, a
banned or blocked member, a private message, another member's data), someone
acts as another member, or the live site or its database breaks. Those are
always Important.

## Always check

- Every new read that returns posts, replies, members or chat uses the helpers
  in `api/core/visibility.js` and `api/core/blocks.js`.
- User text reaches the page through `textContent`, never an HTML sink.
- SQL values are bound, not joined into the query.
- A changed migration is a new numbered file, not an edit to a released one.
- New UI text is in `en.json` and every other locale.
- Everything is plain JavaScript: no `.ts` files and no build step for the pages.
- `wrangler.toml`: the top level is the live site and `[env.beta]` is beta.
  Anything that would make a beta change reach the top level is Important.

## Keep it quiet

- A claim about behavior needs a file and a line as evidence.
- If a bug is part of a pattern, say so once and list the places.
- Skip `pnpm-lock.yaml`, `public/js/vendor/**`, `docs/archive/**` and anything
  ESLint or REUSE already checks.
- Style and naming are a Nit. Report five of those at most.
