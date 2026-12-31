# Wempo’s Forum
<picture><source media="(prefers-color-scheme: dark)" srcset="https://www.shieldcn.dev/github/ci/Wempo-s-Silly-Projects/wempos-forum.svg?variant=secondary&amp;size=sm&amp;mode=dark"><img alt="CI" src="https://www.shieldcn.dev/github/ci/Wempo-s-Silly-Projects/wempos-forum.svg?variant=secondary&amp;size=sm&amp;mode=light"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://www.shieldcn.dev/badge/Hosting-Cloudflare_Workers-F38020.svg?logo=cloudflare&amp;variant=branded&amp;size=sm&amp;mode=dark"><img alt="Hosting · Cloudflare Workers" src="https://www.shieldcn.dev/badge/Hosting-Cloudflare_Workers-F38020.svg?logo=cloudflare&amp;variant=branded&amp;size=sm&amp;mode=light"></picture>

my little small forum you can self host :3 **<https://wempos-forum.com>**.

![a demo forum's home page: a big hello at the top, then a pinned welcome post and what people posted lately](docs/images/new-forum.jpg)

## get your own forum for $0

press the button, answer a few questions, and you've got a forum. it runs on
your own free Cloudflare account, so there's no server to rent and no terminal
to open.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Wempo-s-Silly-Projects/wempos-forum/tree/community)

[step-by-step guide](deploy/community/README.md) · you'll need free Cloudflare
and GitHub accounts · the button is brand new, so if it trips up, please
[tell us](https://github.com/Wempo-s-Silly-Projects/wempos-forum/issues)

| | your own Wempo's Forum | Discourse, hosted by them | NodeBB, hosted by them |
|---|---|---|---|
| price a month | $0 | $0 to try it out, then $100 | $20, after a 14-day trial |
| who runs the server | nobody has to | they do | they do |
| what's included | 100,000 requests a day, 500 MB database | free: 500k page views a month, 5 GB, 10 categories, 2 staff | 50,000 page views a month, 5 GB |
| at the limit | it pauses until midnight UTC (you're never billed) | see their plans | see their plans |
| help when stuck | our issues page, no paid support | email support on paid plans | priority support |
| licence | AGPL-3.0-or-later | GPL-2.0 | GPL-3.0 |

all three are free software you can also run on your own server. prices and
limits were read on 2026-12-26 from
[Discourse](https://www.discourse.org/pricing),
[NodeBB](https://nodebb.org/pricing/) and Cloudflare
([Workers](https://developers.cloudflare.com/workers/platform/limits/),
[D1](https://developers.cloudflare.com/d1/platform/limits/)). they count
different things, so a page view and a request aren't the same size.

## pages

| you are... | start here |
|---|---|
| new to the forum, or just browsing | [using the forum](docs/using-the-forum.md) |
| an admin or self-hosting | [admin and moderation guide](docs/admin-guide.md) |
| here to write code or translations | [CONTRIBUTING.md](CONTRIBUTING.md), then [architecture](docs/architecture.md) |
| reporting a security problem | [SECURITY.md](SECURITY.md) (privately, please) |
| curious what changed | [CHANGELOG.md](CHANGELOG.md) |

## some features 

- **categories and posts** general, game development, showcase,
  help & bugs, suggestions, and updates (news from the
  owner and admins). post, reply, quote, like or dislike, attach a poll, and share a post or
  follow it by RSS.
- **friendly writing tools** drafts save themselves, `@` suggests users to mention, `||spoilers||` stay
  covered until clicked, and you can paste or drop images (up to three per
  post) or pick from da GIF gallery. edit history shows what
  changed!
- **easy reading** "new" marks on replies you haven't seen, a post
  at-a-glance strip, a "jump to" outline on long posts, a reply filter,
  posts auto-translated into your language (with a button for the original),
  and j/k keyboard navigation.
- **keeping up** subscribe to or mute a post, follow users, sort saved
  posts into folders, save searches, and choose which kinds of notification
  reach you!
- **profiles** with avatars, bios, pronouns, a custom status, a pinned post,
  custom profile styling, milestone badges, recent posts, a wall where
  friends can leave messages, you can make your profile as good as you!
- **community traditions** an all-time leaderboard and invite links for
  friends!
- **your language** teh whole UI comes in 74 languages, including
  five right-to-left ones (arabic, hebrew, persian, urdu and dhivehi).
- **your data, your rights** 2FA, blocking, reporting, and a "download my
  data" button along with absolute transparency and peace of mind! visits are counted as private daily totals only, and DNT and GPC are respected. see [using the forum](docs/using-the-forum.md) for the full list!

## running it locally

you'll need Node.js 22 or newer and [pnpm](https://pnpm.io) (this repo is npm incompatible!)

```bash
pnpm install
pnpm setup:local
pnpm dev
```

`pnpm setup:local` writes a `.dev.vars` file with random local-only secrets
(only if it doesn't exist yet) and migrates teh local databases. then open
http://localhost:8787/setup and create teh owner account; it asks for teh
`SETUP_SECRET` value from `.dev.vars`. that file is git-ignored, please keep
it that way. if you enable optional full-text search on a local forum that already has posts,
sign in as teh owner, open `/search`, and choose **build teh search index** once.
a newly created search database starts empty; this rebuild imports existing posts.

## running the tests

```bash
pnpm test
```

the suite runs in plain node with an in-memory database, so it doesn't need
teh dev server or any network access.

## deploying (self-hosters)

deploy only with `pnpm run deploy`, never EVER a bare `wrangler deploy`, as teh script
stamps teh build with teh current commit so browsers know when to load fresh
code. database migrations are a separate step. teh full steps are in
[docs/release-checklist.md](docs/release-checklist.md) :3

## moar docs

- [using the forum](docs/using-the-forum.md) — for users and guests
- [admin and moderation guide](docs/admin-guide.md) and teh
  [moderation desk reference](docs/moderation.md)
- [architecture overview](docs/architecture.md)
- [public API](docs/api.md) — reading, API keys, webhooks and a bot to start from
- [running your own instance](docs/self-hosting.md) — host your own instance
- [translating the forum](docs/translating.md) — help translate it into your language
- [release checklist](docs/release-checklist.md) and teh
  [versioning policy](CONTRIBUTING.md#versioning)
- [contributing](CONTRIBUTING.md) · [security](SECURITY.md) ·
  [code of conduct](CODE_OF_CONDUCT.md) · [changelog](CHANGELOG.md)
- [governance](GOVERNANCE.md) · [hand-over kit](handover/README.md) ·
  [security requirements](docs/security-requirements.md) ·
  [assurance case](docs/assurance-case.md)

## feedback & bugs

found a bug or have an suggestion? open an issue at
<https://github.com/Wempo-s-Silly-Projects/wempos-forum/issues/new/choose>,
or post on the forum's **help & bugs** or **ideas & suggestions**
boards. security problems go privately instead as described at yeh [SECURITY.md](SECURITY.md).

## license

<a href="https://www.gnu.org/licenses/agpl-3.0.html"><img alt="GNU AGPLv3, Free as in Freedom" src="docs/images/agplv3-with-text-162x68.png" width="162" height="68"></a>

Copyright (C) 2026 ItsWempo

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License along with this program.  If not, see <https://www.gnu.org/licenses/>.

if you run a modified version that people use over a network, teh AGPL
(section 13) asks you to offer those users yeh source of teh version you're
running. teh footer's **Source code** link does this: it points at teh
repository at teh running commit, or at your own instance once you set
`SOURCE_URL` (see [self-hosting](docs/self-hosting.md#sharing-your-source-code)) :3

## contributors
<a href="https://github.com/Wempo-s-Silly-Projects/wempos-forum/graphs/contributors">
  <img alt="the people who have contributed code" src="https://contrib.rocks/image?repo=Wempo-s-Silly-Projects/wempos-forum" />
</a>
