<!--
SPDX-FileCopyrightText: 2026 ItsWempo
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# the UK goodbye page

What people in the UK get while the forum is closed there: a goodbye video and
an "export your data" button.

- `worker.js` is a tiny Worker of its own, `wempos-goodbye`, on the route
  `wempos-forum.com/goodbye*`. It isn't part of the forum's deploy.
- A Cloudflare redirect rule sends page visits from the UK to `/goodbye`. The
  firewall rule "UK block" stops everything else.
- Sign-in, export, delete, the legal pages and `/goodbye` stay reachable.
- The video comes from this folder on GitHub at the commit in `MEDIA`. If that
  commit ever goes away (a history rewrite), put the new one in `MEDIA` and
  upload the Worker again.
- `script.txt` is what the video says.

To open the forum to the UK again: turn off the redirect rule and "UK block".
