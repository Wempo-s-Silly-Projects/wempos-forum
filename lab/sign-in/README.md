<!-- SPDX-FileCopyrightText: 2026 ItsWempo -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
# Sign-in lab

Boots forum + accounts + blog + chat together in real workerd (Miniflare from
the forum's wrangler). Each Worker is bundled from its own entry file. Named
entrypoints are bound with `props.caller`, forum and accounts share one D1
(forum migrations, then accounts migrations), and every Worker answers on its
public host.

Run: `node --test 'lab/sign-in/*.lab.mjs'` (about 30 s). The files end in
`.lab.mjs` so a plain `pnpm test` leaves them alone: they need all four repos. Sibling repos are
expected next to the forum checkout; override them with `LAB_ACCOUNTS_REPO`,
`LAB_BLOG_REPO` and `LAB_CHAT_REPO`. `LAB_SOURCE=head` bundles each repo's
committed HEAD instead of the working tree. `LAB_VERBOSE=1` prints workerd logs.

- `bindings.mjs`: the one binding map (names, keys, limits, D1, hosts).
- `boot.mjs`: `bootLab(options)` plus seed and flow helpers.
- `flows.lab.mjs`: end-to-end sign-in flows.
- `rotation.lab.mjs`: the key-rotation drill.
- `drift.lab.mjs`: forum migrations checked against the columns Accounts uses.
- `browser.lab.mjs`: a Chromium smoke flow (proxy off; it aborts unless the pages come from the lab).

The lab has no network. Each Worker's outgoing `fetch` is refused and listed in
`lab.outbound`, and the browser resolves every name to the lab or to nothing.
Keep it that way: the Workers know the real host names.
