# Chat and Who's Online

when you're signed in, every page has a chat button in the bottom-right corner. it opens a panel with two tabs:

- **Lobby**: one public room for everyone on the forum. come hang out :3
- **messages**: private direct messages (DMs), one-to-one or in a group of up to 10 people. you can send images in any DM.

Who's Online is a separate small card in the bottom-left corner. it lists the members active right now, split into admins (owner and admins) and members with a count on each heading, and is hidden on narrow screens (640px and below). it shows up to 12 names, then "+N more".

all of this lives in `api/chat.mjs`, `api/dm-groups.mjs` and `api/dm-images.mjs` (server), plus `public/js/chat-widget*.js`, `public/js/dm-extras.js`, `public/js/chat-mutes.js`, `public/js/who-online.js` and `public/js/who-online-groups.js` (browser). the tables come from migrations `0032_presence_chat.sql` and `0038_dm_unread_counters.sql`. migration `0059_forum_perf_indexes.sql` adds an index that makes the chat list and the unread counts faster to load.

## Lobby

| route | who | what it does |
|---|---|---|
| `GET /api/chat` | anyone | returns the newest 50 messages, or messages after `?after=<id>`, plus the online count and a roster of up to 60 visible members. Signed-in members also get their DM and notification unread totals in the same response, so one poll keeps both badges fresh. |
| `POST /api/chat` | signed in | posts a message (up to 500 characters). checks bans, rate limits, and the word filter, then pings any @mentions. |
| `DELETE /api/chat/:id` | staff | deletes a lobby message. the lobby is ephemeral, so deletion is permanent and nothing is archived. |

the lobby counts someone as online if they were seen in the last 3 minutes.

## direct messages

| route | who | what it does |
|---|---|---|
| `GET /api/dm/threads` | signed in | your conversations, newest activity first, each with the other person, your unread count, and a short preview (up to 80 characters). |
| `POST /api/dm/threads` | signed in | opens a conversation with `{userId}` or `{username}`, or returns the existing one. you can't message yourself, and blocked pairs get a 403. |
| `GET /api/dm/threads/:id` | participants | the newest 50 messages. pass `?after=<id>` to page back through older ones. messages from banned members are hidden. |
| `POST /api/dm/threads/:id` | participants | sends `{body}` (1 to 1000 characters). checks bans, rate limits, blocks, and the word filter, then bumps the other person's unread count. |
| `POST /api/dm/threads/:id/read` | participants | marks the conversation read for you. |

## group chats

a group holds up to 10 members, counting the person who made it, and can have a name of up to 60 characters. whoever made the group adds and removes members, and can rename it. anyone can leave, and the group is deleted when its last member leaves. group chats show up in the same messages list as one-to-one chats.

| route | who | what it does |
|---|---|---|
| `POST /api/dm/groups` | signed in | creates a group with 1 to 9 other members. |
| `GET /api/dm/groups/:id` | members | the member list and the newest 50 messages. |
| `POST /api/dm/groups/:id` | members | sends a message to the group. |
| `POST /api/dm/groups/:id/read` | members | marks the group read for you. |
| `PATCH /api/dm/groups/:id` | creator | renames the group with `{name}` (up to 60 characters, word filter applied). an empty name clears it back to the member-list title. other members get a 403. |
| `POST /api/dm/groups/:id/members` | creator | adds a member by `{username}`, up to the 10-member limit. |
| `DELETE /api/dm/groups/:id/members/:userId` | creator | removes a member. |
| `POST /api/dm/groups/:id/leave` | members | leaves the group. |

## images in DMs

accepted formats are JPEG, PNG, WebP and GIF, at up to 10 MiB per image. image metadata is stripped when the image is uploaded. a DM image can only be viewed by signed-in members of the conversation it was sent in, and it never goes through the public image gallery.

| route | who | what it does |
|---|---|---|
| `POST /api/dm/threads/:id/images` | participants | sends an image in a one-to-one chat. |
| `POST /api/dm/groups/:id/images` | members | sends an image in a group. |
| `GET /api/dm/images/:id` | members of that chat | shows the image. |

## presence

| route | who | what it does |
|---|---|---|
| `POST /api/presence` | signed in | heartbeat. send `{invisible: 0 or 1}` to change your invisible setting, or an empty body to keep it. the response echoes your stored setting. |
| `GET /api/presence` | anyone | members seen in the last 5 minutes who aren't invisible. it never exposes exact last-seen times. |

## in the browser

- `chat-widget.js` mounts itself. on load it calls `GET /api/dm/threads`; if that fails (signed out, or the endpoint is unavailable) the widget draws nothing and doesn't poll. the Lobby tab stays hidden until `GET /api/chat` answers. while the panel is open it refreshes conversations every 5 seconds and the lobby every 15; while it's closed it checks unread counts every 30 seconds. nothing polls while the browser tab is hidden. sending is one message at a time, so a double click can't send twice. other code can call `openChatThread(threadId)` to jump straight into a conversation (the Chat button on profiles uses this).
- `who-online.js` draws the roster for everyone, signed in or not. for signed-in members it also sends the presence heartbeat, on load and every 60 seconds.
- you can turn invisible mode on or off from your account page.
- **pinned chats**: pin up to 5 conversations, one-to-one or group, to keep them at the top of the list. pins are kept in your browser only and are cleared when you sign out.
- **mute chat**: the toggle beside pin chat in an open conversation stops it counting toward the chat button's unread badge, and the row gets a quiet "muted" mark. messages still arrive and the row still shows its own unread count. up to 50 muted chats, kept in your browser only and cleared when you sign out. nothing about it reaches the server.
- **group name**: the group's creator gets a group name field with a rename button in the member strip. it sends nothing if the name hasn't changed.
- **filter chats**: the box above the list narrows it by name. it only filters what's already loaded and sends nothing.
- **unread only** (v4.32): the checkbox under the filter box shows only chats with unread messages (muted ones included). Page-view only: nothing is stored or sent, and it resets when the panel closes. `onlyUnread` in `public/js/chat-filter.js`.
- **typing in japanese, chinese or korean**: pressing Enter to confirm a word while your keyboard is still composing it never sends the message, and never picks a name from the @mention list. the check is `isImeComposing` in `public/js/focus-utils.js`.
- **Lobby reply**: the reply button on someone's Lobby message puts `@name` in front of what you're typing, and the usual @mention ping does the rest.
- **message effects** (off by default): when you turn them on, a DM made of just 1 to 3 emoji shows extra large. the setting is kept in your browser only.
- all requests go through the shared `api()` helper in `public/js/api.js`, which uses `fetch`.
