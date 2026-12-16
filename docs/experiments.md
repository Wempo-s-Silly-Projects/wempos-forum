# A/B experiments

Try a change on part of the forum before everyone gets it. Code:
`api/core/experiments.mjs` (rules), `api/experiments.mjs` (routes),
`public/js/desk/experiments.js` (Desk > Experiments).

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
- The owner sets the share (0-100 % get group B). "start over" begins a new
  run: new groups, fresh results.
- Blind: members never see a group name, label or hint.
  `GET /api/experiments` returns only opaque letters.

## Results

Staff see, per group, how many members were active since the run started and
their posts, replies and reactions, plus a thumbs up/down tally. Counts only.
A vote goes into the tally; the "already voted" marker is an HMAC of the user
id under `PASSWORD_PEPPER` and holds no vote.

## Adding an experiment

1. Add an entry to `EXPERIMENTS` with an id, `labelKey` and `descriptionKey`
   (add the keys with `pnpm i18n:add`).
2. Keep `ready: false` until the change can really be served; the owner can't
   switch on an experiment that isn't ready.
3. In the feature's code, read the member's arm (`armsForUser`) and serve
   group B only when it is `"b"`.

## Routes

| Route | Who | What |
|---|---|---|
| `GET /api/experiments` | anyone | the member's arms (`{}` for guests or when not live) |
| `POST /api/experiments/:id/vote` | members | `{vote: "up"\|"down"}`, once per run |
| `GET /api/admin/experiments` | staff | every experiment, its state and results |
| `PUT /api/admin/experiments/:id` | owner | `{on?, share?, restart?}` |
