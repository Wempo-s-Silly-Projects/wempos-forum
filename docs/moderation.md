# moderation desk reference

new to being an admin? welcome to the team! start with the
[admin guide](admin-guide.md) for the overview.

this page is for the forum's admins and the owner. everything here happens on
the moderation desk, which you reach from the header once you're signed in
with an admin or owner account. members never see these tools.

## the desk at a glance

the desk is split into sections:

- **overview**: the desk's front page.
- **reports**: what members have flagged, posts and profiles.
- **appeals**: answer ban appeals.
- **media**: images, avatars and GIFs that wait for approval.
- **profile CSS**: profile styling that waits for approval.
- **hidden posts**: hidden posts and everything by actively banned members.
- **bans & members**: ban a member, or lift a ban.
- **word filter** and **rules**: the filter list and the house rules.

the rest is in the [admin guide](admin-guide.md). some sections only show when
their module is on, and a few are for the owner.

## working a report

**reports** lists the open post reports, the ones about illegal content first,
then oldest first. each one shows the post and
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
