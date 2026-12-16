# A/B experiments

Try a change on part of the forum before everyone gets it. Code:
`api/core/experiments.mjs` (rules), `api/core/experiment-results.mjs`
(results), `api/experiments.mjs` (routes), `public/js/desk/experiments.js`
(Desk > Experiments, owner only).

There are no experiments right now: the registry is empty. Flatmoji v2 was
the first candidate and got scrapped on 2026-12-16 (Twemoji stays).

## Where they run

Only on release (production). `EXPERIMENTS=on|off` forces it either way; left
unset, experiments run only when `SITE_ORIGIN` is `https://wempos-forum.com`.
`main`'s `wrangler.toml` is the beta config, so on beta every member gets the
normal forum and the desk says so.

## How members are split

- Signed-in members only. Guests always get group A (the normal forum).
- A member's group comes from a hash of the experiment id, the run's start
  time and the user id, so it stays the same on every visit. Nothing is stored
  per member.
- The owner sets the share (0-100 % get group B) before a run starts. Once
  it has started, the split is locked: pausing and resuming keep the same
  groups, and only "start over" (a new run: new groups, fresh results, old
  markers cleared) can change it.
- Several experiments can run at once. The id is part of the hash, so each
  one splits members independently of the others.
- Blind: members never see a group name, label or hint.
  `GET /api/experiments` returns only opaque letters.

## Results

Owner only, aggregate only: there is no per-member view and no export.

A member counts once they have actually **seen** their group: the feature
calls `POST /api/experiments/:id/seen` when it shows them group A or B. Being
assigned isn't enough. The "seen" marker is an HMAC of the user id under
`PASSWORD_PEPPER` and holds only the group letter and the first time.

Per group, among exposed members:

| Number | Meaning |
|---|---|
| saw it | exposed members |
| posted | share who posted or replied during the run, with a 95% Wilson range |
| came back | of members first exposed a day or more ago, share active again a day or more after that (95% range) |
| posts each | posts and replies per member who posted |
| reactions each | reactions per member who posted, replied or reacted |
| early / late | "posted" for members first exposed in the first vs second half of the run so far: a big gap means novelty |
| 👍 / 👎 | the optional vote tally; the "already voted" marker holds no vote |

The verdict line says "too few members" until each group has
`MIN_EXPOSED_PER_ARM` (100) exposed members. After that it says whether the
two "posted" ranges overlap (no clear difference yet) or not (probably real).
It never names a winner on raw numbers alone.

## Adding an experiment

1. Add an entry to `EXPERIMENTS` with an id, `labelKey` and `descriptionKey`
   (add the keys with `pnpm i18n:add`).
2. Keep `ready: false` until the change can really be served; the owner can't
   switch on an experiment that isn't ready.
3. In the feature's code, read the member's arm (`GET /api/experiments`),
   serve group B only when it is `"b"`, and send `POST .../seen` the first
   time the member actually sees either version. Keep both versions free of
   any hint about which group is which.

## Routes

| Route | Who | What |
|---|---|---|
| `GET /api/experiments` | anyone | the member's arms (`{}` for guests or when not live) |
| `POST /api/experiments/:id/seen` | members | logs exposure, once per run |
| `POST /api/experiments/:id/vote` | members | `{vote: "up"\|"down"}`, once per run |
| `GET /api/admin/experiments` | owner | every experiment, its state and results |
| `PUT /api/admin/experiments/:id` | owner | `{on?, share?, restart?}`; `share` changes only before a run or with `restart` (409 otherwise) |
