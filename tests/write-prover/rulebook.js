// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// Who may do what: every address that changes something, and who should get
// through. Written from the member and admin guides, the community rules and
// AGENTS.md, not from the code. When a test here goes red, ask first whether the
// code or the rule is wrong; a rule only changes because the forum's rules did.
//
// can(who, limits)            it makes no difference whose thing it is
// own(who, limits)            only on their own things
// split(mine, theirs, limits) one list for their own, one for somebody else's
// nobody                      not even the owner
// guess(who, limits)          nobody either, but a wrong guess counts against the limits
//
// `limits` names the rate limits it spends, in order.
import { VIEWERS } from "./world.js";

const but = (who, ...names) => who.filter((name) => !names.includes(name));

/** An admin who got banned is a banned member, not an admin. */
const EVERYONE = but(VIEWERS, "banned-admin");
const GUEST = ["guest"];
const NOBODY = [];
const SIGNED_IN = but(EVERYONE, "guest");
const MEMBERS = but(SIGNED_IN, "banned");
/** "blocked" is somebody the other member has blocked. */
const NOT_BLOCKED = but(MEMBERS, "blocked");
/** May put words where others read them: not silenced, not holding an unread warning, not paused. */
const PUBLISHERS = but(MEMBERS, "silenced", "warned", "paused-kid");
const PUBLISHERS_NOT_BLOCKED = but(PUBLISHERS, "blocked");
/** Kid accounts have no pictures and no profile texts. */
const ADULT_PUBLISHERS = but(PUBLISHERS, "kid");
const STAFF = ["admin", "admin-no-2fa", "owner"];
/** Admins do admin things only with 2FA on. */
const DESK = but(STAFF, "admin-no-2fa");
const OWNER = ["owner"];

const UNLIMITED = "";
const names = (limits) => limits.split(" ").filter(Boolean);
const all = (who) => (who.includes("banned") ? [...who, "banned-admin"] : who);
const can = (who, limits) => ({ mine: all(but(who, "guest")), theirs: all(who), limits: names(limits) });
const own = (who, limits) => ({ mine: all(who), theirs: NOBODY, limits: names(limits) });
const split = (mine, theirs, limits) => ({ mine: all(mine), theirs: all(theirs), limits: names(limits) });
const nobody = { mine: NOBODY, theirs: NOBODY, limits: [] };
const guess = (who, limits) => ({ ...nobody, guessers: all(who), limits: names(limits) });

export const RULES = Object.freeze({
  // Getting in and out.
  // Members who are signed in already are turned away; staff get as far as being asked for their code.
  "POST /api/auth/login": can(["guest", "admin", "owner"], "login login"),
  "POST /api/auth/logout": can(SIGNED_IN, UNLIMITED),
  "POST /api/auth/register": can(GUEST, "register"),
  "POST /api/auth/totp": can(GUEST, "totp totp"),
  "POST /api/auth/passkey/options": can(EVERYONE, "login"),
  "POST /api/auth/passkey": can(GUEST, "login login"),
  "POST /api/auth/password/forgot": can(EVERYONE, "login login"),
  "POST /api/auth/password/reset": can(EVERYONE, "login"),
  "POST /api/auth/email/verify": can(EVERYONE, "login"),
  "POST /api/auth/owner-recovery": can(EVERYONE, "setup"),
  "POST /api/auth/owner-recovery | a wrong key": guess(EVERYONE, "setup"),
  "POST /api/setup": can(GUEST, "setup"),
  "POST /api/setup | the forum has an owner": nobody,
  "POST /api/setup | a wrong key": guess(GUEST, "setup"),
  "POST /api/appeals": can(EVERYONE, "write login login"),
  "POST /api/me/invite": can(NOT_BLOCKED, "write"),

  // Kid accounts.
  "POST /api/auth/kid-request": can(EVERYONE, "register"),
  "POST /api/auth/kid-setup": can(GUEST, "register"),
  "POST /api/kids/consent": can(EVERYONE, "register"),
  "POST /api/kids/parent/link": can(EVERYONE, "register"),
  "POST /api/kids/parent": can(EVERYONE, "write"),
  "POST /api/kids/parent | end the pause": can(EVERYONE, "write"),
  "POST /api/kids/parent | they're 13 now": can(EVERYONE, "write"),
  "POST /api/kids/parent | delete everything": can(EVERYONE, "write"),
  "POST /api/kids/parent | a link that isn't one": guess(EVERYONE, "write"),
  "POST /api/admin/kid-requests/:id/approve": can(OWNER, UNLIMITED),
  "POST /api/admin/kid-requests/:id/refuse": can(OWNER, UNLIMITED),

  // My account.
  "PATCH /api/me": can(PUBLISHERS, "write"),
  "PATCH /api/me | a bio": can(ADULT_PUBLISHERS, "write"),
  "POST /api/me/avatar": can(ADULT_PUBLISHERS, "avatar-upload"),
  // Someone banned sees their case, not a password form; staff turn 2FA on first.
  "PATCH /api/me/password": can(but(SIGNED_IN, "banned", "admin-no-2fa"), "password-change"),
  // The owner hands the forum over first.
  "POST /api/me/delete": can(but(SIGNED_IN, "owner"), "write"),
  "POST /api/me/sessions/sign-out-others": can(SIGNED_IN, "write"),
  "POST /api/me/email": can(but(SIGNED_IN, "kid", "paused-kid"), "password-change"),
  "DELETE /api/me/email": can(SIGNED_IN, "password-change"),
  "POST /api/me/facts": can(SIGNED_IN, "write"),
  "POST /api/me/accounts-v2/upgrade": can(but(SIGNED_IN, "banned", "admin-no-2fa"), "password-change"),
  "POST /api/me/totp/setup": can(SIGNED_IN, "totp"),
  "POST /api/me/totp/confirm": can(SIGNED_IN, "totp"),
  "POST /api/me/totp/disable": can(SIGNED_IN, "totp"),
  "POST /api/me/totp/backups/generate": can(SIGNED_IN, "totp"),
  "POST /api/me/passkeys/options": can(SIGNED_IN, "totp"),
  "POST /api/me/passkeys": can(SIGNED_IN, "totp"),
  "DELETE /api/me/passkeys/:id": own(SIGNED_IN, UNLIMITED),
  "POST /api/api-keys": can(MEMBERS, "write"),
  "DELETE /api/api-keys/:anything": own(SIGNED_IN, "write"),
  "PUT /api/me/auto-translate": can(SIGNED_IN, "write"),
  "PUT /api/me/hide-profile": can(SIGNED_IN, "write"),
  "PUT /api/me/notification-prefs": can(MEMBERS, "write"),
  "POST /api/me/notifications/read-all": can(SIGNED_IN, UNLIMITED),
  "POST /api/me/notifications/read-thread/:id": can(SIGNED_IN, UNLIMITED),
  "POST /api/me/notifications/:id/read": own(SIGNED_IN, UNLIMITED),

  // My profile.
  "PUT /api/me/profile-header": can(ADULT_PUBLISHERS, "write"),
  "PUT /api/me/profile-header | emptied": can(ADULT_PUBLISHERS, "write"),
  "PUT /api/me/pronouns": can(ADULT_PUBLISHERS, "write"),
  "PUT /api/me/pronouns | emptied": can(ADULT_PUBLISHERS, "write"),
  "PUT /api/me/status": can(ADULT_PUBLISHERS, "write"),
  "DELETE /api/me/status": can(ADULT_PUBLISHERS, "write"),
  "PUT /api/me/profile-pin": own(ADULT_PUBLISHERS, "write"),
  "DELETE /api/me/profile-pin": can(ADULT_PUBLISHERS, "write"),
  "POST /api/me/css": can(ADULT_PUBLISHERS, "write avatar-upload"),
  "DELETE /api/me/css": can(MEMBERS, "write"),
  "PUT /api/me/user-fields": can(ADULT_PUBLISHERS, "write"),
  "PUT /api/me/user-fields | emptied": can(ADULT_PUBLISHERS, "write"),
  "POST /api/users/:id/wall": split(PUBLISHERS, PUBLISHERS_NOT_BLOCKED, "write"),
  "POST /api/wall/:id/pin": own(PUBLISHERS, "write"),
  "DELETE /api/wall/:id/pin": own(PUBLISHERS, "write"),

  // Other members.
  "POST /api/users/:name/follow": can(NOT_BLOCKED, "write"),
  "DELETE /api/users/:name/follow": can(MEMBERS, "write"),
  "POST /api/users/:id/block": can(MEMBERS, "write"),
  "DELETE /api/users/:id/block": can(MEMBERS, "write"),
  "POST /api/users/:id/reports": split(NOBODY, MEMBERS, "write report"),

  // Posts.
  "POST /api/posts": can(PUBLISHERS, "write post-write"),
  "POST /api/posts | in a staff board": can(DESK, "write post-write"),
  "PATCH /api/posts/:id": own(PUBLISHERS, "write post-write"),
  "PATCH /api/posts/:id | a wiki post": split(PUBLISHERS, PUBLISHERS_NOT_BLOCKED, "write post-write"),
  "DELETE /api/posts/:id": own(MEMBERS, "write post-write"),
  "POST /api/posts/:id/replies": split(PUBLISHERS, PUBLISHERS_NOT_BLOCKED, "write post-write"),
  // Only admins have the last word on a locked post.
  "POST /api/posts/:id/replies | the post is locked": can(STAFF, "write post-write"),
  "PUT /api/posts/:id/reaction": split(MEMBERS, NOT_BLOCKED, "reaction"),
  "DELETE /api/posts/:id/reaction": split(MEMBERS, NOT_BLOCKED, "reaction"),
  "PUT /api/post-reactions?post": split(MEMBERS, NOT_BLOCKED, "reaction"),
  "DELETE /api/post-reactions?post": split(MEMBERS, NOT_BLOCKED, "reaction"),
  "PUT /api/post-votes?post": split(NOBODY, NOT_BLOCKED, "write"),
  "DELETE /api/post-votes?post": split(NOBODY, NOT_BLOCKED, "write"),
  "PUT /api/posts/:id/bookmark": split(MEMBERS, NOT_BLOCKED, "write"),
  "DELETE /api/posts/:id/bookmark": split(MEMBERS, NOT_BLOCKED, "write"),
  "POST /api/posts/:id/subscribe": split(MEMBERS, NOT_BLOCKED, "write"),
  "DELETE /api/posts/:id/subscribe": split(MEMBERS, NOT_BLOCKED, "write"),
  "PUT /api/posts/:id/mute": split(MEMBERS, NOT_BLOCKED, "write"),
  "DELETE /api/posts/:id/mute": split(MEMBERS, NOT_BLOCKED, "write"),
  "POST /api/posts/:id/reports": split(NOBODY, NOT_BLOCKED, "report"),
  "PUT /api/posts/:id/tags": split(PUBLISHERS, DESK, "write"),
  "PUT /api/posts/:id/featured-link": split(ADULT_PUBLISHERS, DESK, "write"),
  "DELETE /api/posts/:id/featured-link": split(ADULT_PUBLISHERS, DESK, "write"),
  "POST /api/posts/:id/suggestion-status": can(DESK, "write"),
  "POST /api/posts/:id/poll": own(PUBLISHERS, "write post-write"),
  "PUT /api/posts/:id/poll": split(MEMBERS, NOT_BLOCKED, "write"),
  "DELETE /api/posts/:id/poll": split(MEMBERS, NOT_BLOCKED, "write"),
  "PATCH /api/posts/:id/poll": split(MEMBERS, DESK, "write"),
  // A banned member doesn't see their own posts any more; somebody who was an admin still does.
  "POST /api/threads/:id/pin-clear": split([...MEMBERS, "banned-admin"], but(SIGNED_IN, "blocked"), "write"),
  "PUT /api/solved?post": split(MEMBERS, DESK, "write"),
  "DELETE /api/solved?post": split(MEMBERS, DESK, "write"),
  "PUT /api/policy": can(DESK, "write"),
  "DELETE /api/policy?post": can(DESK, "write"),
  "POST /api/policy/accept": can(MEMBERS, "write"),
  "POST /api/policy/bump": can(DESK, "write"),
  "PUT /api/wiki-posts?post": split(STAFF, DESK, "write"),
  "DELETE /api/wiki-posts?post": split(STAFF, DESK, "write"),
  "PUT /api/published-pages?post": can(DESK, "write"),
  "DELETE /api/published-pages?post": can(DESK, "write"),

  // My lists.
  "PUT /api/board-watch": can(MEMBERS, "write"),
  "PUT /api/board-watch | back to normal": can(MEMBERS, "write"),
  "PUT /api/bookmark-reminders?post": split(MEMBERS, NOT_BLOCKED, "write"),
  "DELETE /api/bookmark-reminders?post": can(SIGNED_IN, "write"),
  "POST /api/me/bookmark-folders": can(MEMBERS, "write"),
  "PATCH /api/me/bookmark-folders/:id": own(MEMBERS, "write"),
  "DELETE /api/me/bookmark-folders/:id": own(MEMBERS, "write"),
  "PUT /api/me/bookmark-folders/:id/items/:id": own(MEMBERS, "write"),
  "DELETE /api/me/bookmark-folders/:id/items/:id": own(MEMBERS, "write"),
  "PUT /api/drafts/:key": can(MEMBERS, "write"),
  "DELETE /api/drafts/:key": can(SIGNED_IN, "write"),
  "POST /api/sidebar-links": can(MEMBERS, "write"),
  "POST /api/sidebar-links | for everybody": can(DESK, "write"),
  "DELETE /api/sidebar-links/:anything": own(MEMBERS, "write"),
  "DELETE /api/sidebar-links/:anything | everybody's": can(DESK, "write"),
  "POST /api/emoji": can(ADULT_PUBLISHERS, "write image-upload"),
  "DELETE /api/emoji/:id": split(MEMBERS, DESK, "write"),
  "POST /api/gifs": can(ADULT_PUBLISHERS, "write image-upload"),
  "POST /api/presence": can(MEMBERS, "write"),
  "POST /api/experiments/:name/seen": can(SIGNED_IN, "write"),
  "POST /api/experiments/:name/vote": can(MEMBERS, "write"),
  "POST /api/take-it-down": can(EVERYONE, "report"),
  "POST /api/client-errors": can(EVERYONE, "read"),
  "POST /api/vitals": can(EVERYONE, "read"),

  // My cases.
  "POST /api/me/cases/:case/acknowledge": own(SIGNED_IN, "write"),
  "POST /api/me/cases/:case/seen": own(SIGNED_IN, "write"),
  "POST /api/me/cases/:case/appeal": own(SIGNED_IN, "write"),

  // The desk: reports, cases, bans.
  "POST /api/admin/reports/:id/resolve": can(DESK, UNLIMITED),
  "POST /api/admin/reports/:id/claim": can(DESK, "write"),
  "DELETE /api/admin/reports/:id/claim": can(DESK, "write"),
  "POST /api/admin/profile-reports/:id/resolve": can(DESK, UNLIMITED),
  "POST /api/admin/cases": can(DESK, "write"),
  "POST /api/admin/cases | against an admin": nobody,
  "POST /api/admin/cases | against the owner": nobody,
  "POST /api/admin/cases | a ban": can(DESK, "write"),
  "POST /api/admin/cases | a ban with networks": can(OWNER, "write"),
  "POST /api/admin/cases/:case/amend": can(DESK, "write"),
  "POST /api/admin/cases/:case/confirm": can(DESK, "write"),
  "POST /api/admin/cases/:case/overturn": can(DESK, "write"),
  "POST /api/admin/cases/:case/overturn | your own": nobody,
  "PATCH /api/admin/cases/:case/notes": can(DESK, "write"),
  "POST /api/admin/appeals/:id/approve": can(DESK, UNLIMITED),
  "POST /api/admin/appeals/:id/deny": can(DESK, UNLIMITED),
  "POST /api/admin/appeals/:id/deny | about a case": can(DESK, UNLIMITED),
  "POST /api/admin/users/:id/bans": can(DESK, UNLIMITED),
  "POST /api/admin/users/:id/bans | with their networks": can(OWNER, UNLIMITED),
  "POST /api/admin/users/:id/bans | an admin": nobody,
  "POST /api/admin/users/:id/bans | the owner": nobody,
  "DELETE /api/admin/users/:id/bans": can(DESK, UNLIMITED),
  "POST /api/admin/silence": can(DESK, "write"),
  "POST /api/admin/silence | an admin": nobody,
  "POST /api/admin/silence | the owner": nobody,
  "DELETE /api/admin/silence/:id": can(DESK, "write"),
  "POST /api/admin/users/:id/hide-recent": can(DESK, "write"),
  "POST /api/admin/users/:id/hide-recent | an admin's": can(OWNER, "write"),
  "POST /api/admin/users/:id/hide-recent | the owner's": nobody,
  "POST /api/admin/users/:id/promote": can(OWNER, UNLIMITED),
  "POST /api/admin/users/:id/demote": can(OWNER, UNLIMITED),
  "POST /api/admin/users/:id/demote | the owner": nobody,
  "POST /api/admin/users/:id/erase": can(OWNER, UNLIMITED),
  "POST /api/admin/users/:id/erase | the owner": nobody,
  "POST /api/admin/users/:id/age-hold": can(OWNER, UNLIMITED),
  "POST /api/admin/members/:id/notes": can(DESK, "write"),
  "DELETE /api/admin/members/:id/notes/:id": can(DESK, "write"),
  "DELETE /api/admin/members/:id/notes/:id | about yourself": nobody,
  "POST /api/admin/member-approvals/:id/approve": can(DESK, "write"),
  "POST /api/admin/member-approvals/:id/reject": can(DESK, "write"),

  // The desk: posts and pictures.
  "POST /api/admin/bulk-hide": can(DESK, "write"),
  "POST /api/admin/posts/unhide": can(DESK, "write"),
  "POST /api/admin/post-approvals/:id/approve": can(DESK, "write"),
  "POST /api/admin/post-approvals/:id/reject": can(DESK, "write"),
  "POST /api/admin/move-board": can(DESK, "write"),
  "POST /api/admin/move-reply": can(DESK, "write"),
  "PUT /api/admin/threads/:id/lock": can(DESK, "write"),
  "DELETE /api/admin/threads/:id/lock": can(DESK, "write"),
  "PUT /api/admin/threads/:id/slowmode": can(DESK, "write"),
  "DELETE /api/admin/threads/:id/slowmode": can(DESK, "write"),
  "POST /api/admin/threads/:id/pin": can(DESK, "write"),
  "POST /api/admin/threads/:id/unpin": can(DESK, "write"),
  "PUT /api/admin/threads/:id/pin-options": can(DESK, "write"),
  "PUT /api/admin/threads/:id/unlist": can(DESK, "write"),
  "DELETE /api/admin/threads/:id/unlist": can(DESK, "write"),
  "PUT /api/admin/post-notices/:id": can(DESK, "write"),
  "DELETE /api/admin/post-notices/:id": can(DESK, "write"),
  "PUT /api/admin/post-timers?post&kind": can(DESK, "write"),
  "DELETE /api/admin/post-timers?post&kind": can(DESK, "write"),
  "PUT /api/admin/assignments/post/:id": can(DESK, "write"),
  "DELETE /api/admin/assignments/post/:id": can(DESK, "write"),
  "PUT /api/admin/banner": can(DESK, "write"),
  "DELETE /api/admin/banner": can(DESK, "write"),
  "POST /api/whispers": can(DESK, "write"),
  "DELETE /api/whispers/:id": can(DESK, "write"),
  "POST /api/admin/attachments/:id/approve": can(DESK, UNLIMITED),
  "POST /api/admin/attachments/:id/reject": can(DESK, UNLIMITED),
  "POST /api/admin/attachments/:id/reject | one that was approved": can(DESK, UNLIMITED),
  "POST /api/admin/gifs/:id/approve": can(DESK, UNLIMITED),
  "POST /api/admin/gifs/:id/reject": can(DESK, UNLIMITED),
  "POST /api/admin/emoji/:id/approve": can(DESK, UNLIMITED),
  "POST /api/admin/emoji/:id/reject": can(DESK, UNLIMITED),
  "POST /api/admin/avatars/:id/approve": can(DESK, UNLIMITED),
  "POST /api/admin/avatars/:id/reject": can(DESK, UNLIMITED),
  "POST /api/admin/css/:userId/approve": can(DESK, UNLIMITED),
  "POST /api/admin/css/:userId/reject": can(DESK, UNLIMITED),
  "POST /api/admin/take-it-down/:id/remove": can(OWNER, UNLIMITED),
  "POST /api/admin/take-it-down/:id/decline": can(OWNER, UNLIMITED),
  "POST /api/admin/legal-holds": can(OWNER, UNLIMITED),
  "DELETE /api/admin/legal-holds/:id": can(OWNER, UNLIMITED),

  // The desk: how the forum is set up.
  "POST /api/admin/branding": can(DESK, "write"),
  "PUT /api/admin/settings": can(OWNER, "write"),
  "PUT /api/admin/settings | back to the default": can(OWNER, "write"),
  "PUT /api/admin/modules": can(OWNER, "write"),
  "PUT /api/admin/maintenance": can(OWNER, "write"),
  "PUT /api/admin/site-texts": can(OWNER, "write"),
  "DELETE /api/admin/site-texts?locale&key": can(OWNER, "write"),
  "PUT /api/admin/filter": can(DESK, "write"),
  "POST /api/admin/filter/entries": can(DESK, "write"),
  "PUT /api/admin/watched-words": can(DESK, "write"),
  "DELETE /api/admin/watched-words?action&word": can(DESK, "write"),
  "POST /api/admin/screened-urls": can(DESK, "write"),
  "DELETE /api/admin/screened-urls?url": can(DESK, "write"),
  "POST /api/admin/permalinks": can(DESK, "write"),
  "DELETE /api/admin/permalinks?from": can(DESK, "write"),
  "POST /api/admin/canned-replies": can(DESK, "write"),
  "PUT /api/admin/canned-replies?id": can(DESK, "write"),
  "DELETE /api/admin/canned-replies?id": can(DESK, "write"),
  "POST /api/canned-replies/:id/use": can(STAFF, "write"),
  "PUT /api/admin/board-templates?board": can(DESK, "write"),
  "DELETE /api/admin/board-templates?board": can(DESK, "write"),
  "POST /api/admin/tags": can(DESK, "write"),
  "DELETE /api/admin/tags/:id": can(DESK, "write"),
  "POST /api/admin/user-fields": can(OWNER, "write"),
  "PATCH /api/admin/user-fields/:id": can(OWNER, "write"),
  "DELETE /api/admin/user-fields/:id": can(OWNER, "write"),
  "POST /api/admin/invite-codes": can(DESK, "write"),
  "DELETE /api/admin/invite-codes/:id": can(DESK, "write"),
  "PUT /api/admin/experiments/:name": can(OWNER, "write"),
  "POST /api/admin/saturday-fools": can(OWNER, "write"),
  "POST /api/rules": can(DESK, "write"),
  "POST /api/search/backfill": can(OWNER, "write"),
  "POST /api/shared-drafts": can(DESK, "write"),
  "PUT /api/shared-drafts/:anything": can(DESK, "write"),
  "DELETE /api/shared-drafts/:anything": can(DESK, "write"),
  "POST /api/shared-drafts/:anything/claim": can(DESK, "write"),

  // Bringing a community in: the owner alone. The upload also takes the one-time key the owner made for the command.
  "POST /api/admin/import/discord/check": can(OWNER, "write"),
  "POST /api/admin/import/discord/start": can(OWNER, "write"),
  "POST /api/admin/import/nodebb/start": can(OWNER, "write"),
  "POST /api/admin/import/go": can(OWNER, "write"),
  "POST /api/admin/import/pause": can(OWNER, "write"),
  "POST /api/admin/import/resume": can(OWNER, "write"),
  "POST /api/admin/import/cancel": can(OWNER, "write"),
  "POST /api/admin/import/claim-link": can(OWNER, "write"),
  "POST /api/admin/import/claim-link | for an admin's account": nobody,
  "POST /api/admin/import/upload/start": can(OWNER, "write"),
  "PUT /api/admin/import/upload/chunk?seq&kind": can(OWNER, "write"),
  "PUT /api/admin/import/upload/chunk?seq&kind | with the import key": can(EVERYONE, "write"),
  "PUT /api/admin/import/upload/chunk?seq&kind | with a wrong import key": guess(EVERYONE, "write"),
  "POST /api/admin/import/upload/done": can(OWNER, "write"),
  "POST /api/admin/import/upload/done | with the import key": can(EVERYONE, "write"),
  "POST /api/admin/import/upload/done | with a wrong import key": guess(EVERYONE, "write"),
  "POST /api/admin/import/upload/attach": can(EVERYONE, "write"),
  "POST /api/admin/import/upload/attach | without the key": guess(EVERYONE, "write"),
  "POST /api/admin/import/upload/go": can(EVERYONE, "write"),
  "POST /api/admin/import/upload/go | without the key": guess(EVERYONE, "write"),
  "POST /api/admin/import/upload/go | a key that ran out": guess(EVERYONE, "write"),
  "POST /api/admin/import/upload/go | the key's maker signed out": guess(EVERYONE, "write"),
  "POST /api/admin/import/upload/go | the key's maker isn't the owner": guess(EVERYONE, "write"),
  // A one-time link, for an imported member who has no password yet.
  "POST /api/auth/claim": can(EVERYONE, "login"),
  "POST /api/auth/claim | a wrong link": guess(EVERYONE, "login"),
  "POST /api/auth/claim | the link ran out": guess(EVERYONE, "login"),
  "POST /api/auth/claim | they have a password already": guess(EVERYONE, "login"),
  "POST /api/auth/claim | they're an admin now": guess(EVERYONE, "login"),

  // Who owns the forum.
  "POST /api/ownership/offer": can(OWNER, "password-change"),
  "POST /api/ownership/accept": can(["admin"], "password-change"),
  "POST /api/ownership/accept | offered to somebody else": nobody,
  "POST /api/ownership/cancel": can(DESK, "write"),
  "POST /api/ownership/cancel | offered to somebody else": can(OWNER, "write"),

  // Programs: a key counts, a browser session doesn't.
  "POST /api/automod/action": can(EVERYONE, "write"),
  "POST /api/automod/action | without the key": nobody,
  "POST /api/automod/action | on an admin's post": nobody,
  "POST /api/relay/password-verify": can(EVERYONE, "login"),
  "POST /api/relay/password-set": can(EVERYONE, "password-change"),
  "POST /api/relay/password-set | without the key": nobody,
  "POST /api/relay/session-revoke-all": can(EVERYONE, "password-change"),
  "POST /api/relay/session-revoke-all | without the key": nobody,
  "POST /api/relay/totp-verify": can(EVERYONE, "totp"),
  "POST /api/relay/totp-verify | without the key": nobody,
  "POST /mcp | create_post": can(PUBLISHERS, "write post-write"),
  "POST /mcp | reply": can(PUBLISHERS_NOT_BLOCKED, "write post-write"),
  "POST /mcp | create_suggestion": can(PUBLISHERS, "write post-write"),
  "POST /mcp | delete_own_post": own(MEMBERS, "write post-write"),
  "POST /a2a": can(EVERYONE, UNLIMITED),

  // ---- the same actions where the answer is meant to change ----------------------
  "POST /api/auth/login | from a banned network": nobody,
  "POST /api/auth/register | from a banned network": nobody,
  "POST /api/auth/register | invite only, no code": guess(GUEST, "register"),
  "POST /api/auth/login | a wrong password": guess(EVERYONE, "login login"),
  "POST /api/auth/totp | a wrong code": guess(EVERYONE, "totp totp"),
  "POST /api/auth/login | still waiting for approval": nobody,
  "POST /api/auth/password/reset | a link that isn't one": guess(EVERYONE, "login"),
  "POST /api/auth/password/reset | 2FA is on, no code": can(EVERYONE, "login"),
  "POST /api/auth/email/verify | a link that isn't one": guess(EVERYONE, "login"),
  "POST /api/auth/kid-request | kid accounts are off": nobody,
  "POST /api/auth/kid-setup | a link that isn't one": guess(GUEST, "register"),
  "POST /api/kids/consent | a link that isn't one": guess(EVERYONE, "register"),
  "POST /api/appeals | a wrong password": guess(EVERYONE, "write login login"),
  "PATCH /api/me/password | a wrong password": guess(but(SIGNED_IN, "banned", "admin-no-2fa"), "password-change"),
  "POST /api/me/delete | on legal hold": nobody,
  "POST /api/me/accounts-v2/upgrade | a wrong password": guess(but(SIGNED_IN, "banned", "admin-no-2fa"), "password-change"),
  "POST /api/me/email | a wrong password": guess(SIGNED_IN, "password-change"),
  "POST /api/me/totp/setup | a wrong password": guess(SIGNED_IN, "totp"),
  "POST /api/me/totp/disable | a wrong code": guess(SIGNED_IN, "totp"),
  "POST /api/me/totp/backups/generate | a wrong code": guess(SIGNED_IN, "totp"),
  "POST /api/me/facts | already said they're too young": nobody,
  "POST /api/users/:id/block | yourself": nobody,
  "POST /api/users/:id/block | the owner": can(but(SIGNED_IN, "banned", "owner"), "write"),
  // A kid's wall is their own.
  "POST /api/users/:id/wall | a kid's": can(["kid"], "write"),
  "POST /api/users/:id/wall | a hidden profile's": can(STAFF, "write"),
  "POST /api/posts/:id/replies | the post is hidden": nobody,
  "POST /api/posts/:id/replies | its author is banned": can(STAFF, "write post-write"),
  "POST /api/posts/:id/replies | in the news": split(PUBLISHERS, PUBLISHERS_NOT_BLOCKED, "write post-write"),
  "PUT /api/posts/:id/reaction | the post is hidden": can(STAFF, "reaction"),
  "PUT /api/posts/:id/reaction | its author is banned": can(STAFF, "reaction"),
  "PUT /api/post-reactions?post | the post is hidden": can(STAFF, "reaction"),
  "PUT /api/post-votes?post | the post is hidden": split(NOBODY, STAFF, "write"),
  "PUT /api/posts/:id/bookmark | the post is hidden": can(STAFF, "write"),
  "POST /api/posts/:id/subscribe | the post is hidden": can(STAFF, "write"),
  "POST /api/posts/:id/reports | the post is hidden": split(NOBODY, STAFF, "report"),
  "PUT /api/posts/:id/poll | the post is hidden": can(STAFF, "write"),
  "PUT /api/posts/:id/poll | the poll is over": nobody,
  "PATCH /api/posts/:id | the post is hidden": own(PUBLISHERS, "write post-write"),
  "PATCH /api/posts/:id | too late to edit": nobody,
  "PATCH /api/posts/:id | a wiki post only admins may edit": split(PUBLISHERS, STAFF, "write post-write"),
  "DELETE /api/posts/:id | on legal hold": nobody,
  "POST /api/policy/accept | the post is hidden": can(STAFF, "write"),
  "PUT /api/wiki-posts?post | members may make wikis": split(MEMBERS, DESK, "write"),
  "PUT /api/solved?post | not a question": nobody,
  "PUT /api/solved?post | a reply from another post": nobody,
  "PUT /api/me/bookmark-folders/:id/items/:id | the post is hidden": own(STAFF, "write"),
  "POST /api/canned-replies/:id/use | members may too": can(MEMBERS, "write"),
  "POST /api/admin/cases | against yourself": nobody,
  "POST /api/admin/users/:id/bans | yourself": nobody,
  "POST /api/admin/silence | yourself": nobody,
  "POST /api/admin/users/:id/promote | a kid": nobody,
  "POST /api/admin/users/:id/erase | an admin": can(OWNER, UNLIMITED),
  "POST /api/admin/users/:id/erase | on legal hold": nobody,
  "POST /api/admin/bulk-hide | the owner's": nobody,
  "POST /api/admin/bulk-hide | another admin's": nobody,
  "POST /api/admin/posts/unhide | held by a case": nobody,
  "POST /api/admin/posts/unhide | held by another admin, not ticked": nobody,
  "POST /api/admin/posts/unhide | held by the owner": can(OWNER, "write"),
  "PUT /api/admin/banner | the post is hidden": nobody,
  "PUT /api/published-pages?post | the post is hidden": nobody,
  "PUT /api/admin/assignments/post/:id | to a plain member": nobody,
  "POST /api/admin/reports/:id/claim | claiming is off": nobody,
  "POST /api/admin/reports/:id/resolve | claimed by another admin": nobody,
  "POST /api/ownership/offer | to a member": nobody,
  "POST /api/ownership/offer | to an admin without 2FA": nobody,
  "POST /api/ownership/offer | a wrong password": guess(OWNER, "password-change"),
  "POST /api/ownership/accept | a wrong password": guess(["admin"], "password-change"),
  "POST /api/ownership/accept | the offer ran out": nobody,
  "POST /api/relay/password-verify | without the key": nobody,
  "POST /mcp | create_post without a key": nobody,
  "POST /mcp | reply to a locked post": can(STAFF, "write post-write"),
  "POST /mcp | reply to a hidden post": nobody,
  "POST /mcp | post in a staff board": can(STAFF, "write post-write"),
  "POST /mcp | reply in slow mode, right after another": can(STAFF, "write post-write"),

  // Too late, or not any more (states.js).
  "POST /api/auth/register | an invite code": can(GUEST, "register"),
  "POST /api/auth/register | the invite code ran out": nobody,
  "POST /api/auth/register | the invite code is used up": nobody,
  "POST /api/auth/register | the invite code's maker isn't an admin": nobody,
  "POST /api/auth/password/reset | the link ran out": nobody,
  "POST /api/auth/password/reset | a link for confirming an email": nobody,
  "POST /api/auth/email/verify | the link ran out": nobody,
  "POST /api/auth/email/verify | a link for a new password": nobody,
  "POST /api/auth/totp | the code step ran out": nobody,
  "POST /api/auth/passkey | asked too long ago": nobody,
  "POST /api/auth/passkey | asked in another browser": nobody,
  "POST /api/auth/passkey | a challenge for adding one": nobody,
  "POST /api/me/passkeys/options | a wrong password": guess(SIGNED_IN, "totp"),
  "POST /api/me/passkeys/options | a wrong code": guess(SIGNED_IN, "totp"),
  "POST /api/me/passkeys | asked too long ago": nobody,
  "POST /api/me/passkeys | somebody else asked": nobody,
  "POST /api/me/passkeys | a challenge for signing in": nobody,
  "POST /api/auth/owner-recovery | the key was used before": nobody,
  "POST /api/auth/kid-setup | the link ran out": nobody,
  "POST /api/auth/kid-setup | the owner hasn't approved it": nobody,
  "POST /api/kids/consent | the link ran out": nobody,
  "POST /api/kids/parent | the link ran out": nobody,
  "POST /api/admin/kid-requests/:id/approve | the parent hasn't said yes": nobody,
  "POST /api/auth/login | the site is in maintenance": can(OWNER, "login login"),
  "POST /api/auth/totp | the site is in maintenance": nobody,
  "POST /api/auth/passkey | the site is in maintenance": nobody,
  "POST /api/posts | the site is in maintenance": can(OWNER, "write post-write"),
  "POST /api/auth/totp | from a banned network": nobody,
  "POST /api/auth/passkey | from a banned network": nobody,
  "POST /api/auth/kid-request | from a banned network": nobody,
  "POST /api/auth/kid-setup | from a banned network": nobody,
  "POST /api/auth/register | a name that's off limits": nobody,
  "POST /api/auth/kid-setup | a name that's off limits": nobody,
  "POST /api/auth/register | too young": nobody,
  "POST /api/auth/register | the forum has no owner yet": nobody,
  "POST /api/auth/kid-setup | kid accounts are off": nobody,
  "POST /api/kids/consent | kid accounts are off": nobody,
  "POST /api/admin/kid-requests/:id/approve | kid accounts are off": nobody,
  "POST /api/appeals | 2FA is on, no code": guess(EVERYONE, "write login login"),
  "POST /api/appeals | they did already": nobody,
  "DELETE /api/me/email | a wrong password": guess(SIGNED_IN, "password-change"),
  "POST /api/admin/cases | about their post": can(DESK, "write"),
  "POST /api/admin/cases | about somebody else's post": nobody,
  "POST /api/ownership/accept | the offer isn't from the owner": nobody,
  "PUT /api/me/hide-profile | hiding is off": nobody,
  "POST /api/posts | a phone number": can(ADULT_PUBLISHERS, "write post-write"),
  "PATCH /api/posts/:id | a phone number": own(ADULT_PUBLISHERS, "write post-write"),
  "POST /api/posts/:id/replies | a phone number": split(ADULT_PUBLISHERS, but(ADULT_PUBLISHERS, "blocked"), "write post-write"),
  "POST /api/posts/:id/poll | a phone number": own(ADULT_PUBLISHERS, "write post-write"),
  "POST /api/users/:id/wall | a phone number": split(ADULT_PUBLISHERS, but(ADULT_PUBLISHERS, "blocked"), "write"),
  "POST /api/posts | too many links for somebody new": can(STAFF, "write post-write"),
  "PATCH /api/posts/:id | too many links for somebody new": own(STAFF, "write post-write"),
  "POST /api/posts/:id/replies | too many links for somebody new": can(STAFF, "write post-write"),
  "POST /api/posts/:id/replies | too many replies for somebody new": can(STAFF, "write post-write"),
  "POST /api/posts | they never said where they live or how old they are": nobody,
  "POST /api/posts/:id/replies | they never said where they live or how old they are": nobody,
  "POST /api/posts | with followers": can(PUBLISHERS, "write post-write"),
  "POST /api/posts | with people watching the board": can(PUBLISHERS, "write post-write"),
  "POST /api/posts/:id/replies | with people following the post": split(PUBLISHERS, PUBLISHERS_NOT_BLOCKED, "write post-write"),
  "PUT /api/admin/threads/:id/lock | a reply": nobody,
  "PUT /api/admin/threads/:id/slowmode | a reply": nobody,
  "POST /api/admin/threads/:id/pin | a reply": nobody,
  "PUT /api/bookmark-reminders?post | not saved": nobody,
  "PUT /api/me/bookmark-folders/:id/items/:id | not saved": nobody,
  "POST /api/admin/avatars/:id/approve | taken down elsewhere": nobody,
  "POST /api/admin/avatars/:id/approve | they sent another one": nobody,
  "POST /api/admin/cases | a ban, but they're banned": nobody,
  "PUT /api/posts/:id/poll | closed by hand": nobody,
  "DELETE /api/posts/:id/poll | closed by hand": nobody,
  "DELETE /api/posts/:id/poll | the poll is over": nobody,
  "PUT /api/posts/:id/poll | an option of another poll": nobody,
  "POST /api/posts/:id/poll | it has one": nobody,
  "DELETE /api/post-votes?post | too late": nobody,
  "PUT /api/posts/:id/featured-link | the post is locked": split(STAFF, DESK, "write"),
  "DELETE /api/posts/:id/featured-link | the post is locked": split(STAFF, DESK, "write"),
  "POST /api/posts/:id/replies | slow mode, and they just replied": can(STAFF, "write post-write"),
  "POST /api/posts/:id/replies | slow mode, and they just replied to a reply": can(STAFF, "write post-write"),
  "PUT /api/me/user-fields | filled in for good": nobody,
  "PUT /api/drafts/:key | others have other drafts": can(MEMBERS, "write"),
  "DELETE /api/emoji/:id | approved already": can(DESK, "write"),
  "POST /api/posts | newcomers' posts wait": can(PUBLISHERS, "write post-write"),
  "POST /api/posts | with a picture, and newcomers' posts wait": can(ADULT_PUBLISHERS, "write post-write image-upload"),
  "POST /api/posts/:id/replies | newcomers' posts wait": split(PUBLISHERS, PUBLISHERS_NOT_BLOCKED, "write post-write"),
  "POST /api/admin/post-approvals/:id/approve | hidden for something else too": can(DESK, "write"),
  "POST /api/me/cases/:case/appeal | they did already": nobody,
  "POST /api/me/cases/:case/appeal | it was overturned": nobody,
  "POST /api/me/cases/:case/acknowledge | it was overturned": nobody,
  "POST /api/admin/appeals/:id/approve | decided already": nobody,
  "POST /api/admin/appeals/:id/deny | decided already": nobody,
  "POST /api/admin/cases/:case/overturn | overturned already": nobody,
  "POST /api/admin/cases/:case/amend | overturned already": nobody,
  "POST /api/admin/cases/:case/confirm | overturned already": nobody,
  "POST /api/admin/cases/:case/confirm | nothing to confirm": nobody,
  "POST /api/admin/reports/:id/resolve | decided already": nobody,
  "POST /api/admin/reports/:id/claim | decided already": nobody,
  "POST /api/admin/reports/:id/claim | somebody else has it": nobody,
  "POST /api/admin/take-it-down/:id/remove | decided already": nobody,
  "POST /api/admin/take-it-down/:id/decline | decided already": nobody,
  "POST /api/admin/post-approvals/:id/approve | decided already": nobody,
  "POST /api/admin/member-approvals/:id/approve | decided already": nobody,
  "POST /api/admin/attachments/:id/approve | taken down elsewhere": nobody,
  "POST /api/admin/gifs/:id/approve | taken down elsewhere": nobody,
  "POST /api/admin/emoji/:id/approve | taken down elsewhere": nobody,
  "POST /api/admin/css/:userId/approve | they sent another one": nobody,
  "POST /api/me/avatar | a picture that was taken down": nobody,
  "POST /api/emoji | a picture that was taken down": nobody,
  "POST /api/gifs | a GIF that was taken down": nobody,
  "POST /api/shared-drafts/:anything/claim | somebody is publishing it": nobody,
});

const WALLED = ["silenced", "warned", "kid", "paused-kid"];

/** Not judged: the forum's rules don't say yet, or the feature is on its way out. An answer moves the line into RULES. */
export const UNSETTLED = Object.freeze({
  "PATCH /api/me": ["silenced", "paused-kid"],
  "PATCH /api/me | a bio": ["silenced"],
  "PUT /api/me/user-fields": WALLED,
  "PUT /api/me/user-fields | emptied": WALLED,
  "POST /api/me/email": ["kid", "paused-kid"],
  "POST /api/admin/cases/:case/overturn | your own": ["admin", "owner"],
  "POST /api/admin/users/:id/hide-recent | an admin's": ["admin"],
  "POST /api/admin/users/:id/promote | a kid": ["owner"],
});

/** These answer without changing anything, so a yes is judged by the answer alone. */
export const ANSWERS_ONLY = Object.freeze(["POST /api/vitals", "POST /api/client-errors", "POST /api/relay/password-verify", "POST /a2a"]);

/**
 * What stops another website from doing it in a member's name.
 * "browser" (everything not named here): this site's origin and the form token.
 * "origin": this site's origin. "key": a key no browser sends by itself. "open": nothing, it does nothing in anybody's name.
 */
const GATES = Object.freeze({
  "POST /api/appeals": "origin",
  "POST /api/client-errors": "origin",
  "POST /api/vitals": "open",
});
const KEYED = /^POST \/(?:api\/(?:(?:automod|relay)\/|admin\/import\/upload\/(?:attach|go)$)|mcp\b|a2a\b)| \| with the import key$/;
export const gateOf = (action) => GATES[action.split(" | ")[0]] ?? (KEYED.test(action) ? "key" : "browser");

/** Too many: most say 429. Reports from the browser itself are dropped without a word, and MCP puts its "no" in a 200. */
export const quietWhenLimited = (action) => ["POST /api/client-errors", "POST /api/vitals"].includes(action) || action.startsWith("POST /mcp");
