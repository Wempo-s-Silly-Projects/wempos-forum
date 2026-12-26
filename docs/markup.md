# Extra post markup (Discourse-style)

Four switches on the [site settings](site-settings.md) page (category
**posting**) add Discourse's post markup. They are all **off** to start. While one
is off, its text shows exactly as typed, so turning a switch off never breaks a
post. The ids and the syntax match Discourse's plugins, so posts written for
Discourse keep working here.

| Module | Write | You get |
|---|---|---|
| `discourse-details` | `[details="title"]` on its own line, the hidden text, then `[/details]` on its own line. `[details="title" open]` starts it open. No title: the box says "details" | A collapsible `<details>` box. Up to 4 nested. Tags inside code fences don't count |
| `footnote` | `^[the note]` inline, or `[^1]` in the text plus a line `[^1]: the note` anywhere in the post | A small numbered button that opens the note in place, plus the list of notes under the post (50 per post at most) |
| `discourse-local-dates` | `[date=2026-12-24]`, or with `time=18:00` and `timezone="Europe/Paris"` (no timezone means UTC) | The date (and time) in the reader's own time zone and language. The original value is in the tooltip. A bad date, time or zone stays as typed |
| `checklist` | `[ ]` or `[]` (open), `[x]` (done), `[X]` (done for good) | Checkboxes. The post's author can tick `[ ]`/`[x]` right on the post. Each tick saves as a normal edit (`PATCH /api/posts/:id`, so the server's author check, CSRF, word filter and edit history all apply). `[X]` can't be changed. If the marks in the text don't line up one-to-one with the boxes shown (spoilers, odd markup), the list stays read-only rather than risk flipping the wrong one |

The `enable_markdown_typographer` setting (Discourse's name, off here) turns
`"quotes"` and `'quotes'` curly, `--` into –, `---` into —, `...` into …, and
(c)/(r)/(tm) into ©/®/™.

None of this touches code, inline code, links, spoilers or math.

## How it's built

`public/js/markup-extras.js`, called from `renderBodyBlocks` in
`public/js/render.js`, so posts, replies, profile walls and pages all get it.
`[details]` blocks and footnote definition lines are handled on the raw body
before the normal block parser runs. Everything else is a pass over the rendered
text nodes. Every node is built with `createElement` and `textContent`
(footnote text goes through the same safe inline parser as posts), never
`innerHTML`. If the pass throws, the body stays as rendered without it.

Discourse's published advisories for these features, and what we do about each:

- [CVE-2021-43827](https://github.com/discourse/discourse-footnote/security/advisories/GHSA-58vr-c56v-qr57)
  (bad footnote markup broke the topic page): the pass is wrapped in try/catch,
  and refs to an undefined `[^id]` stay plain text.
- [GHSA-rw96-2xg7-h54g](https://github.com/discourse/discourse/security/advisories/GHSA-rw96-2xg7-h54g)
  (stored XSS in local dates): dates are built with `textContent`, the time
  zone must match `[A-Za-z0-9_+-/]` and pass `Intl.DateTimeFormat`, and the
  date and time must round-trip.

Discourse is GPL-2.0-or-later. These follow its syntax but share no code with it.
