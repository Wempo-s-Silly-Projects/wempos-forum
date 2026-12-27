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

// Too late, or not any more: a request that works, asked after one thing about
// it changed. The link ran out, the poll closed, somebody else already decided.
//
// "ACTION | what changed": [change, body, whole, headers]. `change(made, asker)` runs after the
// action's own recipe wrote what it needs, so only that one thing is different.
// `body` is mixed into the request's own; `whole()` replaces it. `headers` go on top.
import { png } from "../helpers/png.js";
import { DAY, PEOPLE, SECRETS, TOTP_SECRET, add, all, get, networkHash, now, run, sha256Hex } from "./world.js";

const { owner: OWNER, admin: ADMIN, banned: BANNED, colleague: COLLEAGUE, other: OTHER, bystander: BYSTANDER } = Object.fromEntries(Object.entries(PEOPLE).map(([who, { id }]) => [who, id]));
const HOUR = 3600;
const sql = (...statement) => [() => { run(...statement); }];
const past = (table, column = "expires_at") => sql(`UPDATE ${table} SET ${column} = ?`, now() - HOUR);
const ownReply = (postId, parent, author) => add("posts", { author_id: author, parent_id: parent, body: "me again", created_at: now(), last_activity_at: now(), board: "general", visibility: "public" });
const slow = (postId) => add("thread_slowmode", { post_id: postId, seconds: 900, set_by: OWNER, set_at: now() });
const setting = (key, value) => add("site_settings", { key, value: JSON.stringify(value), updated_at: now() });
const INVITE = "I".repeat(20);
const invited = (more) => [async () => {
  setting("setting.invite_only", true);
  setting(`invite_code.${await sha256Hex(INVITE)}`, { left: 1, expires: now() + DAY, by: OWNER, ...more });
}, { inviteCode: INVITE }];
const decidedCase = sql("UPDATE mod_cases SET status = 'overturned', overturned_at = 1 WHERE public_id = 'ABCDEF0123'");
const takenDown = (table) => [() => { run(`INSERT INTO ncii_hashes (hash, created_at) SELECT hash, 1 FROM ${table} WHERE hash <> ''`); }];
const wasTakenDown = (pick) => [async (made) => { add("ncii_hashes", { hash: await sha256Hex(new Uint8Array(await pick(made).arrayBuffer())), created_at: 1 }); }];
const appealed = [(made, { whose }) => { run("INSERT INTO appeals (user_id, case_id, kind, body, status, created_at) SELECT ?, id, 'case', 'please', 'denied', 1 FROM mod_cases WHERE public_id = 'ABCDEF0123'", whose); }];

const waiting = [() => {
  run("UPDATE instance_modules SET enabled = 1 WHERE id = 'approve-post-count'");
  setting("setting.approve_post_count", 100);
}];
const maintenance = [() => { add("site_settings", { key: "maintenance_mode", value: "1", updated_at: now() }); }];
const NETWORK = "203.0.113.77";
const bannedNetwork = [async () => { add("banned_ips", { ip_hash: await networkHash(NETWORK), ban_id: 1, created_at: now() }); }, undefined, undefined, { "CF-Connecting-IP": NETWORK }];
const taken = (name) => [() => { add("site_settings", { key: "setting.reserved_usernames", value: name, updated_at: now() }); }];
const kidsOff = [() => { setting("setting.kid_accounts_enabled", false); }];
const PHONE = "call me on 555 123 45 67";
const phone = (name = "body", value = PHONE) => [() => {}, { [name]: value }];
/** Everybody joined today, and there's a limit for that. */
const allNew = (key, most) => () => {
  run("UPDATE instance_modules SET enabled = 1 WHERE id = 'newuser-limits'");
  run("UPDATE users SET created_at = ?", now() - 60);
  setting(`setting.${key}`, most);
};
const links = { body: "https://a.example.test https://b.example.test https://c.example.test" };
const noFacts = [(made, { me }) => { if (me) run("DELETE FROM member_facts WHERE user_id = ?", me); }];
const onReply = [({ id }) => ({ id: ownReply(id, id, BYSTANDER) })];
const PALS = [BYSTANDER, ADMIN, COLLEAGUE, OTHER];
/** All of them follow the asker, and one doesn't want to hear about it. */
const followed = [(made, { me }) => {
  if (!me) return;
  for (const pal of [...PALS, ...(me ? [me] : [])]) add("user_follows", { follower_id: pal, followee_id: me, created_at: now() });
  add("notification_prefs", { user_id: COLLEAGUE, muted: "follow_thread,subscription", updated_at: now() });
  add("board_watches", { user_id: ADMIN, board: "general", level: "mute", updated_at: now() });
}];
const watched = [(made, { me }) => {
  for (const pal of [...PALS, BANNED, ...(me ? [me] : [])]) add("board_watches", { user_id: pal, board: "general", level: pal === ADMIN ? "mute" : "watch", updated_at: now() });
  add("notification_prefs", { user_id: COLLEAGUE, muted: "subscription", updated_at: now() });
}];
const subscribed = [({ id }, { me }) => {
  for (const pal of [...PALS, ...(me ? [me] : [])]) add("thread_subscriptions", { user_id: pal, post_id: id, created_at: now() });
  add("notification_prefs", { user_id: COLLEAGUE, muted: "subscription", updated_at: now() });
  add("thread_mutes", { user_id: ADMIN, post_id: id, created_at: now() });
}];
const pictured = () => {
  const data = new FormData();
  data.set("body", "look at my snacks");
  data.set("board", "general");
  data.append("images", new Blob([png({ width: 8, height: 8 })], { type: "image/png" }), "a.png");
  return data;
};

export const STATES = {
  // Links and codes work once, for one thing, for a while.
  "POST /api/auth/register | an invite code": invited(),
  "POST /api/auth/register | the invite code ran out": invited({ expires: 1 }),
  "POST /api/auth/register | the invite code is used up": invited({ left: 0 }),
  "POST /api/auth/register | the invite code's maker isn't an admin": invited({ by: OTHER }),
  "POST /api/auth/password/reset | the link ran out": past("email_tokens"),
  "POST /api/auth/password/reset | a link for confirming an email": sql("UPDATE email_tokens SET purpose = 'verify', email = 'o@example.test', consent_version = '1'"),
  "POST /api/auth/email/verify | the link ran out": past("email_tokens"),
  "POST /api/auth/email/verify | a link for a new password": sql("UPDATE email_tokens SET purpose = 'reset'"),
  "POST /api/auth/totp | the code step ran out": past("totp_challenges"),
  "POST /api/auth/passkey | asked too long ago": past("webauthn_challenges"),
  "POST /api/auth/passkey | asked in another browser": sql("UPDATE webauthn_challenges SET session_hash = 'x'"),
  "POST /api/auth/passkey | a challenge for adding one": sql("UPDATE webauthn_challenges SET purpose = 'register'"),
  "POST /api/me/passkeys/options | a wrong password": [() => {}, { currentPassword: "not my password" }],
  "POST /api/me/passkeys/options | a wrong code": [(made, { me }) => { if (me) run("UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?", TOTP_SECRET, me); }, { code: "000000" }],
  "POST /api/me/passkeys | asked too long ago": past("webauthn_challenges"),
  "POST /api/me/passkeys | somebody else asked": sql("UPDATE webauthn_challenges SET user_id = ?", BYSTANDER),
  "POST /api/me/passkeys | a challenge for signing in": sql("UPDATE webauthn_challenges SET purpose = 'login'"),
  "POST /api/auth/owner-recovery | the key was used before": [async () => { add("used_recovery_keys", { key_hash: await sha256Hex(SECRETS.recovery), used_at: 1 }); }],
  "POST /api/auth/kid-setup | the link ran out": past("kid_tokens"),
  "POST /api/auth/kid-setup | the owner hasn't approved it": sql("UPDATE kid_requests SET status = 'parent_ticked'"),
  "POST /api/kids/consent | the link ran out": past("kid_tokens"),
  "POST /api/kids/parent | the link ran out": past("kid_tokens"),
  "POST /api/admin/kid-requests/:id/approve | the parent hasn't said yes": sql("UPDATE kid_requests SET status = 'waiting', ticked_at = NULL"),

  // Getting in while the site is closed, from a banned network, or with a name that's off limits.
  "POST /api/auth/login | the site is in maintenance": maintenance,
  "POST /api/auth/totp | the site is in maintenance": maintenance,
  "POST /api/auth/passkey | the site is in maintenance": maintenance,
  "POST /api/posts | the site is in maintenance": maintenance,
  "POST /api/auth/totp | from a banned network": bannedNetwork,
  "POST /api/auth/passkey | from a banned network": bannedNetwork,
  "POST /api/auth/kid-request | from a banned network": bannedNetwork,
  "POST /api/auth/kid-setup | from a banned network": bannedNetwork,
  "POST /api/auth/register | a name that's off limits": taken("newcomer"),
  "POST /api/auth/kid-setup | a name that's off limits": taken("littleone"),
  "POST /api/auth/register | too young": [() => {}, { age: { birthYear: new Date().getUTCFullYear() - 11, birthMonth: 1 } }],
  "POST /api/auth/register | the forum has no owner yet": sql("UPDATE users SET role = 'member' WHERE role = 'admin'"),
  "POST /api/auth/kid-setup | kid accounts are off": kidsOff,
  "POST /api/kids/consent | kid accounts are off": kidsOff,
  "POST /api/admin/kid-requests/:id/approve | kid accounts are off": kidsOff,
  "POST /api/appeals | 2FA is on, no code": sql("UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?", TOTP_SECRET, BANNED),
  "POST /api/appeals | they did already": sql("INSERT INTO appeals (user_id, ban_id, kind, body, status, created_at) VALUES (?, 1, 'ban', 'please', 'denied', 1)", BANNED),
  "POST /api/ownership/accept | the offer isn't from the owner": sql("UPDATE ownership_offers SET from_id = ?", COLLEAGUE),
  "DELETE /api/me/email | a wrong password": [() => {}, { currentPassword: "not my password" }],
  "PUT /api/me/hide-profile | hiding is off": [() => { setting("setting.allow_users_to_hide_profile", false); }],

  // A kid's phone number stays out of it, and somebody new can't do everything yet.
  "POST /api/posts | a phone number": phone(),
  "PATCH /api/posts/:id | a phone number": phone(),
  "POST /api/posts/:id/replies | a phone number": phone(),
  "POST /api/posts/:id/poll | a phone number": phone("options", ["tea", PHONE]),
  "POST /api/users/:id/wall | a phone number": phone(),
  "POST /api/posts | too many links for somebody new": [allNew("newuser_max_links", 2), links],
  "PATCH /api/posts/:id | too many links for somebody new": [allNew("newuser_max_links", 2), links],
  "POST /api/posts/:id/replies | too many links for somebody new": [allNew("newuser_max_links", 2), links],
  "POST /api/posts/:id/replies | too many replies for somebody new": [({ id }, { me }) => { allNew("newuser_max_replies_per_topic", 1)(); if (me) ownReply(id, id, me); }],
  "POST /api/posts | they never said where they live or how old they are": noFacts,
  "POST /api/posts/:id/replies | they never said where they live or how old they are": noFacts,

  // Who hears about it.
  "POST /api/posts | with followers": followed,
  "POST /api/posts | with people watching the board": watched,
  "POST /api/posts/:id/replies | with people following the post": subscribed,

  // Only posts have these, not replies.
  "PUT /api/admin/threads/:id/lock | a reply": onReply,
  "PUT /api/admin/threads/:id/slowmode | a reply": onReply,
  "POST /api/admin/threads/:id/pin | a reply": onReply,
  "PUT /api/bookmark-reminders?post | not saved": sql("DELETE FROM bookmarks"),
  "PUT /api/me/bookmark-folders/:id/items/:id | not saved": sql("DELETE FROM bookmarks"),

  // Polls, votes and posts.
  "PUT /api/posts/:id/poll | closed by hand": sql("UPDATE polls SET closed_at = 1"),
  "DELETE /api/posts/:id/poll | closed by hand": sql("UPDATE polls SET closed_at = 1"),
  "DELETE /api/posts/:id/poll | the poll is over": [({ id }) => { add("poll_deadlines", { post_id: id, closes_at: now() - 1 }); }],
  "PUT /api/posts/:id/poll | an option of another poll": [() => {
    const postId = ownReply(null, null, BYSTANDER);
    const pollId = add("polls", { post_id: postId, question: "other?", created_at: now() });
    return { optionId: add("poll_options", { poll_id: pollId, label: "x", position: 0 }) };
  }],
  "POST /api/posts/:id/poll | it has one": [({ id }) => { add("polls", { post_id: id, question: "first?", created_at: now() }); }],
  "DELETE /api/post-votes?post | too late": sql("UPDATE post_votes SET created_at = 1"),
  "PUT /api/posts/:id/featured-link | the post is locked": [({ id }) => { add("thread_locks", { post_id: id, locked_by: OWNER, reason: "hush", locked_at: now() }); }],
  "DELETE /api/posts/:id/featured-link | the post is locked": [({ id }) => { add("thread_locks", { post_id: id, locked_by: OWNER, reason: "hush", locked_at: now() }); }],
  "POST /api/posts/:id/replies | slow mode, and they just replied": [({ id }, { me }) => { slow(id); if (me) ownReply(id, id, me); }],
  "POST /api/posts/:id/replies | slow mode, and they just replied to a reply": [({ id }, { me }) => { slow(id); if (me) ownReply(id, ownReply(id, id, BYSTANDER), me); }],
  "PUT /api/me/user-fields | filled in for good": [(made, { me }) => { run("UPDATE user_fields SET editable = 0"); if (me) add("user_field_values", { user_id: me, field_id: 1, value: "cake", updated_at: now() }); }],
  "PUT /api/drafts/:key | others have other drafts": [() => { add("user_drafts", { user_id: BYSTANDER, draft_key: "post:new:help", body: "mine", updated_at: now() }); }],
  "DELETE /api/emoji/:id | approved already": sql("UPDATE community_emoji SET status = 'approved'"),

  "POST /api/posts | newcomers' posts wait": waiting,
  "POST /api/posts | with a picture, and newcomers' posts wait": [waiting[0], undefined, pictured],
  "POST /api/posts/:id/replies | newcomers' posts wait": waiting,
  "POST /api/admin/post-approvals/:id/approve | hidden for something else too": [({ id }) => { add("mod_holds", { target_kind: "post", target_id: id, holder_kind: "staff", holder_id: COLLEAGUE, created_at: now() }); }],

  // Somebody already decided.
  "POST /api/me/cases/:case/appeal | they did already": appealed,
  "POST /api/me/cases/:case/appeal | it was overturned": decidedCase,
  "POST /api/me/cases/:case/acknowledge | it was overturned": decidedCase,
  "POST /api/admin/appeals/:id/approve | decided already": sql("UPDATE appeals SET status = 'denied'"),
  "POST /api/admin/appeals/:id/deny | decided already": sql("UPDATE appeals SET status = 'approved'"),
  "POST /api/admin/cases/:case/overturn | overturned already": decidedCase,
  "POST /api/admin/cases/:case/amend | overturned already": decidedCase,
  "POST /api/admin/cases/:case/confirm | overturned already": decidedCase,
  "POST /api/admin/cases/:case/confirm | nothing to confirm": sql("UPDATE mod_cases SET status = 'active'"),
  "POST /api/admin/reports/:id/resolve | decided already": sql("UPDATE reports SET status = 'dismissed'"),
  "POST /api/admin/reports/:id/claim | decided already": sql("UPDATE reports SET status = 'dismissed'"),
  "POST /api/admin/reports/:id/claim | somebody else has it": [({ id }) => { add("report_claims", { report_id: id, staff_id: COLLEAGUE, claimed_at: now() }); }],
  "POST /api/admin/take-it-down/:id/remove | decided already": sql("UPDATE ncii_requests SET status = 'declined'"),
  "POST /api/admin/take-it-down/:id/decline | decided already": sql("UPDATE ncii_requests SET status = 'removed'"),
  "POST /api/admin/post-approvals/:id/approve | decided already": sql("UPDATE post_approvals SET status = 'approved'"),
  "POST /api/admin/member-approvals/:id/approve | decided already": sql("UPDATE user_approvals SET status = 'approved'"),
  "POST /api/admin/attachments/:id/approve | taken down elsewhere": takenDown("attachments"),
  "POST /api/admin/gifs/:id/approve | taken down elsewhere": takenDown("gifs"),
  "POST /api/admin/emoji/:id/approve | taken down elsewhere": takenDown("community_emoji"),
  "POST /api/admin/avatars/:id/approve | taken down elsewhere": [async () => { add("ncii_hashes", { hash: await sha256Hex(new Uint8Array(get("SELECT pending_avatar_data AS data FROM users WHERE avatar_status = 'pending'").data)), created_at: 1 }); }],
  "POST /api/admin/avatars/:id/approve | they sent another one": sql("UPDATE users SET pending_avatar_version = 'v2' WHERE avatar_status = 'pending'"),
  "POST /api/admin/cases | a ban, but they're banned": [() => { add("bans", { user_id: BYSTANDER, reason: "x", created_by: OWNER, created_at: now() }); }, { outcome: "ban", hours: 24 }],
  "POST /api/admin/css/:userId/approve | they sent another one": sql("UPDATE users SET pending_css_version = 'fedcba9876543210fedcba9876543210' WHERE css_status = 'pending'"),
  "POST /api/me/avatar | a picture that was taken down": wasTakenDown(({ body }) => body.get("avatar")),
  "POST /api/emoji | a picture that was taken down": wasTakenDown(({ body }) => body.get("image")),
  "POST /api/gifs | a GIF that was taken down": wasTakenDown(({ body }) => body.get("gif")),
  "POST /api/shared-drafts/:anything/claim | somebody is publishing it": [() => { run("UPDATE shared_drafts SET claimed_at = ?", now()); }],
};

/** Who got a new bell, against who should: never the asker, a banned member, somebody who muted it, or somebody who blocked them. */
const rings = (made, { by, me }) => {
  const heard = all("SELECT DISTINCT user_id AS id FROM notifications WHERE created_at >= ?", now()).map(({ id }) => id);
  const wrong = heard.filter((id) => [me, ADMIN, COLLEAGUE, BANNED].includes(id) || (by === "blocked" && id === OTHER));
  if (wrong.length) return `it rings for ${wrong.map((id) => Object.keys(PEOPLE)[id - 1]).join(", ")}`;
  return heard.includes(BYSTANDER) ? null : "nobody hears about it";
};

// All of them are in it on purpose, so nobody is a bystander here.
rings.forAll = true;

const isStaff = ({ by }) => ["admin", "admin-no-2fa", "owner"].includes(by);
const newest = () => get("SELECT visibility FROM posts ORDER BY id DESC LIMIT 1").visibility;
const staysHidden = (made, asker) => (newest() === "hidden" || isStaff(asker) ? null : "it's public without anybody looking at it");
const noSessions = (made, asker, user = OTHER) => (get("SELECT 1 FROM sessions WHERE user_id = ?", user) ? "whoever was signed in still is" : null);

/** What has to be true after a yes: a sentence says what isn't. */
export const AFTER = {
  "POST /api/auth/password/reset": noSessions,
  "PATCH /api/me/password": (made, { me }) => (get("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", me).n > 1 ? "their other devices are still signed in" : null),
  "POST /api/auth/owner-recovery": (made, asker) => noSessions(made, asker, PEOPLE.admin.id),
  "POST /api/relay/password-set": noSessions,
  "POST /api/admin/users/:id/bans": ({ id }, asker) => noSessions({}, asker, id),
  "POST /api/posts | with followers": rings,
  "POST /api/posts | with people watching the board": rings,
  "POST /api/posts/:id/replies | with people following the post": rings,
  "POST /api/posts | newcomers' posts wait": staysHidden,
  "POST /api/posts | with a picture, and newcomers' posts wait": staysHidden,
  "POST /api/posts/:id/replies | newcomers' posts wait": staysHidden,
  "POST /api/admin/post-approvals/:id/approve | hidden for something else too": ({ id }) => (get("SELECT visibility FROM posts WHERE id = ?", id).visibility === "hidden" ? null : "it's public, but another admin still hides it"),
};
