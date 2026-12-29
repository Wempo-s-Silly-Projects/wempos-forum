# Phone notifications (Web Push)

Members who turn it on get a phone notification for replies to their posts and
@mentions. It works in Android browsers (Firefox,
Chrome, Samsung Internet, Edge) and on iPhone/iPad (iOS 16.4+) once the forum
is added to the home screen and opened from there. Desktop browsers work too.

It's standard Web Push: VAPID (RFC 8292) proves the forum sent the message,
and every message is encrypted for that one browser (RFC 8291, aes128gcm),
so Google/Mozilla/Apple's push servers only ever carry ciphertext. All of it
runs on the free Workers plan with WebCrypto, no packages
(`api/core/web-push.js`, tested against the RFC 8291 example in
`tests/push.test.js`). The browser's side is `public/js/members/push.js` and
`push-device.js`, and the part about phone notifications in `public/sw.js`.

## What the owner has to do

Without these three Worker secrets the whole feature stays off: Settings
says "phone notifications aren't set up on this forum yet" and nothing is
ever sent.

| Secret | What it is |
|---|---|
| `VAPID_PUBLIC_KEY` | base64url P-256 public key (65 bytes, starts with `B`) |
| `VAPID_PRIVATE_KEY` | base64url P-256 private key (32 bytes). Secret. |
| `VAPID_SUBJECT` | a contact the push services can reach you at: `mailto:you@example.com` or an `https://` URL |

1. Make a key pair on your own machine:

   ```sh
   pnpm vapid:keys            # writes .vapid/public.txt and .vapid/private.txt (git-ignored)
   ```

   It prints the public key and the exact commands below. It never prints
   the private key.

2. Put them on the live Worker, values on stdin only:

   ```sh
   pnpm exec wrangler secret put VAPID_PUBLIC_KEY < .vapid/public.txt
   pnpm exec wrangler secret put VAPID_PRIVATE_KEY < .vapid/private.txt
   printf '%s' 'mailto:you@example.com' | pnpm exec wrangler secret put VAPID_SUBJECT
   ```

   For beta add `--env beta` to each (beta can use the same pair or its own).
   For local dev put the three lines in `.dev.vars`.

3. Apply migration `0134_push_subscriptions.sql` to the remote database under
   the NAME-PRESENCE ritual (the `wempos-forum-ritual` skill).

4. Keep a copy of the private key in your password manager, then delete
   `.vapid/`. Changing the key pair later means every member's phone stops
   getting notifications until they turn them on again (browsers bind a
   subscription to the public key).

Never commit the keys, paste them in chat, or pass them as a command-line
argument.

## What members see

Settings > account & data > **install the forum** puts the forum on the
home screen or desktop with its own icon. Browsers that offer an install
prompt get a button; the others get told which menu item to pick.

Settings > account & data > **phone notifications**:

- One switch, **off by default**. The browser's permission prompt only shows
  when the member taps it.
- On iPhone/iPad outside the home-screen app, the switch can't be used
  and a note says why: add the forum to the home screen first (Share, then Add to Home
  Screen) and open it from there. That's an Apple rule.
- What may buzz: replies to my posts, mentions.
- The devices getting notifications, each with a remove button, and a
  "send a test" button.

A notification only says who did what ("bob replied to you"), never what was
written: a phone lying on a table is anyone's to read.

## Who gets a buzz (and who doesn't)

- **Replies / mentions** come from the bell notification the forum already
  makes, so everything that stops a bell row stops the buzz: notification
  type mutes, thread mutes, blocks (mentions never cross a block pair). On
  top of that the post is checked again when the push goes out: it must pass
  the visibility law for that member (the post, its parent and the thread
  public, no actively banned author, no block pair either way). That check
  runs for staff too: a hidden post never lands on anyone's lock screen.
  A reply in a thread you follow (not to your own post) is sent as "posted
  in a thread you follow" and uses the replies switch.
- Replies by WemposClaude and through `/mcp` buzz like anyone else's.
- Held posts (waiting for approval) don't send a push, and neither does
  approving one: nobody but its author gets a bell row for it either. Edits
  never do.
- **Signing out** takes that browser off the list, so the next person using it
  never sees somebody else's notifications.

## Limits (free plan)

- Sending runs after the response, in `ctx.waitUntil`, and never fails or
  slows the post.
- A browser only gets notifications while the sign-in that turned them on is
  good. Signing out, "sign out everywhere", a password reset, a ban or 30 days
  all end that. The sign-out button also switches the browser itself off.
  After the other endings, signing in again with the same account in the same
  browser turns them back on; another account signing in there turns them off.
- When an event has more devices than it can send to, everyone's newest device
  goes first, and people who were mentioned or replied to go before followers.
- At most 10 devices per member (the oldest is dropped), and at most 10
<<<<<<< HEAD
  pushes per event (`MAX_PUSH_SENDS_PER_EVENT`). This leaves extra CPU headroom
  for Web Push signing and encryption; each event costs 2 database calls and
  up to 5 outbound requests, inside the free plan's 50.
=======
  pushes per event (`MOST_SENDS` in `api/push.js`). Each event costs 2 database
  calls and up to 10 outbound requests, inside the free plan's 50.
>>>>>>> origin/claude/project-thread-d14gsv
- A push service answering 404 or 410 means the browser dropped the
  subscription: that device row is deleted. Other errors keep it.
- The Worker only calls known push services (FCM, Mozilla, Apple, Windows):
  a subscription with any other endpoint is refused. Add a host to
  `PUSH_HOSTS` in `api/core/web-push.js` if a new browser needs it.

## How well it works

Staff see it under admin > Site health > phone notifications, last 30 days:

- how many of the signed-in members have at least one device on;
- per day: sent (the push service took it), failed (it didn't, or the device
  was gone) and opened (tapped within an hour of being sent).

Only totals are kept (`push_daily`: day, kind, four numbers), for 90 days.
Who got or tapped what is never stored. Test notifications aren't counted.

If a browser drops or swaps its subscription, the service worker signs up
again and the new one takes the old one's place and name.

## Data

Migration 0134 adds `push_subscriptions` (per device: member, endpoint, the
browser's public encryption key and auth secret, a label like "Firefox ·
Android", added and last-delivered times) and `push_prefs` (per member: the
switches; its private message columns are from an older version and unused). Both go away with the account.
`push_daily` holds totals only, nothing about a member.

**Download my data** includes `pushDevices` (label and times) and
`settings.pushPrefs`. The endpoint URL and the browser's keys are left out:
they are delivery plumbing that would let whoever holds the file push to
that phone, and they're useless anywhere else.

## API

| Route | |
|---|---|
| `GET /api/me/push` | `{configured, publicKey, prefs, devices}` |
| `PUT /api/me/push/prefs` | `{reply, mention}` |
| `POST /api/me/push/subscriptions` | the browser's `PushSubscription.toJSON()` plus `label`, or `replaces` (the old endpoint) from the service worker |
| `DELETE /api/me/push/subscriptions/:id` | remove one of my devices |
| `POST /api/me/push/unsubscribe` | `{endpoint}`: this browser turned it off |
| `POST /api/me/push/test` | a test notification to my devices |
| `POST /api/me/push/opened` | `{type, at}`: a tap within the hour, adds one to that day's total |
| `GET /api/admin/push-stats?days=7\|30` | staff: the totals above |

Writes are signed in + same Origin + CSRF and on the write rate limit;
removing a device works for banned members too, adding one doesn't.

The service worker (`public/sw.js`) shows the notification, in words the
settings page and every later visit hand over in the member's language, and
opens the right page on a tap.
