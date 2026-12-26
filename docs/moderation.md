# moderation desk reference

new to being an admin? welcome to the team! start with the
[admin guide](admin-guide.md) for the overview.

this page is for the forum's admins and the owner. everything here happens on
the moderation desk, which you reach from the header once you're signed in
with an admin or owner account. members never see these tools.

## the desk at a glance

the desk is split into sections:

- **overview**: the desk's front page.
- **illegal content**: reports from anyone, guests too, sent from
  `/report-illegal`. see [illegal content](#illegal-content).
- **post reports** and **profile reports**: what members have flagged.
- **hidden posts**: hidden posts and everything by actively banned members.
- **bans & members** and **appeals**: ban a member, and answer ban appeals.
- **word filter** and **rules**: the filter list and the house rules.
- **images**, **avatars**, **profile CSS** and **GIF library**: uploads and
  profile styling that wait for approval.
- **Chat log** and **DM log**.

## illegal content

reports of child sexual abuse and terrorism come first, then the oldest. the
page tells people we usually look within a few days, so check this list often.

- **child sexual abuse**: don't copy, save or share the material. hide the
  post and follow the
  [runbook](take-it-down-runbook.md).
- **hide post** hides every post number in the box (up to 20). the author is
  told their post was hidden and can appeal; they're never told who reported it.
- if it isn't a post (a profile, an image), handle it with its own tool, empty
  the box and write what you did.
- **dismiss** needs a short reason. whoever holds the report's code can read
  the reason, so don't put names or private details in it.
- if they left an email, they get a receipt and your decision by mail (when
  the forum's mail is set up). they can ask once for a second look, and the
  report comes back to the list with what they wrote.
- a year after the decision the name, the email and everything they typed are
  deleted by themselves.

## working a report

**post reports** lists open reports, newest first. each one shows the post and
who reported it, and you can dismiss it, hide the post, or ban the
member.

### recent activity

press **recent activity** on a report to see the reported member's 10 newest
posts, including ones that are already hidden (marked "hidden"). it also shows
how many public posts they have and whether they're currently banned. it's
read-only, so looking changes nothing. press **hide recent activity** to fold
it away again.

### hide a spam run

when one member has flooded the forum, use **hide posts** on the report. pick
how many of their newest public posts to hide (1 to 50) and confirm. open reports on
those posts are closed as handled in the same step. nothing is deleted: every
hidden post can be restored.

## restoring hidden posts

**hidden posts** lists what admins have hidden, plus everything written by
members with an active ban. each post an admin hid has a **restore** button
that makes it public again. posts by a banned member come back on their own
when the ban ends or is lifted. a member's upload that is still waiting for
approval has no restore button; it goes public through the usual approval
path.

after a restore or a bulk hide, the desk redraws and puts keyboard focus on the
page heading, so screen reader and keyboard users don't lose their place.

## statements of reasons

every decision that restricts a member (hiding or locking a thread, rejecting
an image, a warning, a silence, a ban, AutoMod's actions, ...) saves a statement
of reasons in the same step, so there's never a restriction without one. that's
article 17 of the EU's Digital Services Act. you don't have to do anything for
it, but you can add your own words.

- the member reads theirs in settings, under their moderation cases: what we
  did and until when, what it was based on, whether it came from a report or
  from us, whether an automatic tool was involved, the rule or law, why, and
  how to challenge it (the forum's appeal, email, or a court). it's in their
  data export too.
- they never see who reported them, who decided, a staff note, or the reason
  you give for a lock or a bulk hide. **they do see the reason for a ban or a
  silence**, so write it for them.
- optional fields in the JSON body of the deciding request: `memberReason` (up
  to 1000 characters, shown to the member), `rule` and `law` (up to 200 each).
  naming a law makes it a legal ground instead of a house rule. without them
  the statement uses a standard text for that kind of decision. the desk has
  no boxes for these yet.
- restoring a post, lifting a ban, lock or silence, an approved appeal and an
  overturned case all mark the statement reversed; it isn't deleted.
- `GET /api/admin/statements` lists them for admins, newest first, 20 a page:
  `user` (a username), `kind` (`post`, `reply`, `image`, `account`, ...),
  `restriction` and `before` narrow it down.
- they're deleted 6 months after the restriction ends or is reversed, 3 years
  after the decision at most, and together with the account.

which path writes which statement, and the few that write none and why, is
the table in `api/core/statements.ts`. a new restricting path that isn't on it
fails `tests/statements-sweep.test.ts`.

## what members see

- a hidden post disappears from feeds, search, profiles, the showcase gallery
  and every other public list.
- a member with an active ban has their threads left out of public lists
  until the ban ends or is lifted, without anyone editing those posts.
- hidden replies and replies by actively banned members don't count toward a
  thread's reply count. the count goes back up once a reply is restored or
  the ban ends.
- hidden suggestions drop out of the Suggestions board's vote order, so the
  rank numbers (#1, #2, ...) skip them.
- a hidden post drops out of members' saved lists, and so does a saved reply
  whose thread or parent reply is hidden. it isn't unsaved: it comes back
  when you restore it. "remove all saved from" a board only removes what the
  member can see, so hidden saved posts survive it.
- Who's Online lists the owner and admins under an **admins** heading. admins
  who turn on invisible mode stay off the roster entirely, so the heading never
  gives them away.
- the desk shows post text as written, spoilers included, so you can judge
  what was actually posted.
