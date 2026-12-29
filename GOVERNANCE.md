# Governance

Wempo's Forum is a small hobby project with **only one maintainer**. This page
says how decisions get made, who does what, and what happens if that one
person disappears. It describes how things really are today, gaps included.

## How decisions are made

The project uses a **single-maintainer model** (sometimes called "benevolent
dictator"). I **ItsWempo** (GitHub
[@ItsWempo](https://github.com/ItsWempo)), own the repo, the
`Wempo-s-Silly-Projects` GitHub organization and the site at
<https://wempos-forum.com>, and makes the final call on:

- what gets built, merged and released;
- the roadmap;
- security fixes and disclosures ([SECURITY.md](SECURITY.md));
- moderation of the project's own spaces under the
  [Code of Conduct](CODE_OF_CONDUCT.md).

Anyone can take part in a decision. Open an issue, a pull request or a GitHub
Discussion, or post in the forum's **Suggestions** board, and I
answer there in public. Big or hard-to-reverse choices are written down in
[CHANGELOG.md](CHANGELOG.md) and, for project-wide rules, in
[docs/decisions.md](docs/decisions.md).

**Disagreements.** If you disagree with a decision, say so on the issue or
pull request and explain why. I will reply with the reasoning.
Since the only maintainer is me, my decision is final, but a decision can
always be reopened with new information.

## AI-assisted development

Much of the code and tests was written with AI coding agents
(Claude Code), working under my direction; many past commits
carry a `Co-Authored-By: Claude Code` trailer. AI commits are still allowed until work on 6.0 starts; after that there will be
no new AI commits.

## Roles and responsibilities

| Role | Who | Responsibilities |
|---|---|---|
| **ItsWempo** (also owner and maintainer) | Wempo | I set direction and the roadmap; review and merge changes; cut releases (version bump, CHANGELOG, signed `vX.Y.Z` tag, GitHub Release) and deploy them; apply database migrations; holds the deploy credentials and production secrets; triages issues; handles private vulnerability reports per [SECURITY.md](SECURITY.md); enforces the Code of Conduct. |
| **Contributor** | Anyone | Proposes changes through issues and pull requests that follow [CONTRIBUTING.md](CONTRIBUTING.md): tests included, `pnpm test` and `pnpm lint` passing, license headers in place. |
| **Forum staff** (admins and moderators on the hosted site) | Appointed by me on the site | Moderate the community at wempos-forum.com, as described in the [admin guide](docs/admin-guide.md). This role is about running the community. It doesn't give any rights over the code or releases. |

Today I do every task in the first row. No one else holds
those responsibilities.

## Continuity and bus factor

The project's **bus factor is 1**: if I suddenly became
unavailable, development and releases would stop. This is the plain truth,
and it is the project's biggest weakness.

What exists today:

- **The code can't be lost.** The full history, every tag and every release
  is public on GitHub under AGPLv3-or-later. Anyone can fork the project and
  keep it going, and [docs/self-hosting.md](docs/self-hosting.md) explains how
  to run your own copy from scratch.
- **The steps are written down.** Releasing ([docs/release-checklist.md](docs/release-checklist.md)),
  versioning ([CONTRIBUTING.md](CONTRIBUTING.md#versioning)), migrations and
  deploys ([docs/architecture.md](docs/architecture.md)) are all documented,
  so a successor wouldn't have to work them out again.
- **There's a hand-over kit.** [handover/](handover/README.md) takes someone
  from a clean computer to a working copy with the data back from a sealed
  backup, and says what to do when something breaks.
- **Account recovery.** My GitHub and hosting accounts have
  my providers' normal recovery options.

What is missing rn:

- **No second person** with documented authority to create and close issues,
  accept changes, and cut releases if I am gone.
- **The hosted site's credentials** (the Cloudflare account and the owner-held
  secrets, such as the password pepper) are held only by me. If
  they were lost, the hosted site couldn't be redeployed under its current
  domain within a week. A fork could be deployed, but existing passwords
  can't be checked without the original pepper.

Fixing this means adding a second trusted maintainer with organization owner
rights, plus a sealed, documented hand-over of the hosting credentials. The
routine for sealing them is written ([handover/SECRETS.md](handover/SECRETS.md)),
but nobody has been picked to hold the envelope and nothing real is sealed
yet. Until then, the project does **not** meet the "continue within a week"
bar for access continuity.

## Changing this document

I change this file through a normal pull request, and the
change is recorded in CHANGELOG.md.
