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
import { AGE_HOLD_REPORT_REASON } from "../../api/core/member-facts.js";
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
/** They have as many as they may: `row(n, me)` is one of them. */
const full = (table, most, row) => [(made, { me }) => {
  if (!me) return;
  for (let n = 0; n < most; n += 1) add(table, { created_at: now(), ...row(n, me) });
}];
const claiming = [() => { add("site_settings", { key: "setting.reviewable_claiming", value: "required", updated_at: now() }); }];
/** Every authenticator code of this half minute was typed before. */
const codeUsed = [() => { run("INSERT OR REPLACE INTO totp_used_steps (user_id, last_step) SELECT id, ? FROM users", Math.floor(now() / 30)); }];
const letter = async (user, purpose = "verify") => { add("email_tokens", { token_hash: await sha256Hex(`${purpose} letter`), user_id: user, purpose, ...(purpose === "verify" ? { email: "old@example.test", consent_version: "1" } : {}), created_at: now(), expires_at: now() + HOUR }); };
/** Everything a thief could have left open: letters, a sign-in key, a half-done sign-in, an offer to hand the forum over. */
const leaveOpen = async (user) => {
  await letter(user);
  await letter(user, "reset");
  add("passkeys", { user_id: user, credential_id: "left-open", public_key: "x", name: "key", created_at: now() });
  add("totp_challenges", { token_hash: "left-open", user_id: user, created_at: now(), expires_at: now() + HOUR });
  session(user);
  add("ownership_offers", { id: 1, from_id: user, to_id: user === ADMIN ? COLLEAGUE : ADMIN, created_at: now(), expires_at: now() + DAY });
};
const leftOpen = [async (made, { me }) => { if (me) await leaveOpen(me); }];
const pictured = () => {
  const data = new FormData();
  data.set("body", "look at my snacks");
  data.set("board", "general");
  data.append("images", new Blob([png({ width: 8, height: 8 })], { type: "image/png" }), "a.png");
  return data;
};

// Loose ends: what an action has to tidy up besides the thing itself. effects.js
// says what a yes changes, so a clean-up that's forgotten shows there.
const HASH = "ab".repeat(32);
const session = (user) => add("sessions", { token_hash: "left-open", user_id: user, csrf_token: "c", created_at: now(), expires_at: now() + DAY });
const secondFactors = [(made, { me }) => {
  if (!me) return;
  add("totp_backup_codes", { user_id: me, code_hash: "old", created_at: now() });
  run("INSERT OR IGNORE INTO totp_algorithms (user_id, algorithm, created_at) VALUES (?, 'SHA1', ?)", me, now());
}];
const consent = (more) => add("parental_consents", { request_code: "KIDCODE1", method: "signed_form", public_posts_ok: 1, dms_ok: 0, reviewer_id: OWNER, consented_at: now(), ...more });
const reported = (postId, holder = ADMIN) => {
  const id = add("reports", { post_id: postId, reporter_id: BYSTANDER, reason: "rude", status: "open", created_at: now() });
  add("report_claims", { report_id: id, staff_id: holder, claimed_at: now() });
};
const banNetwork = () => add("banned_ips", { ip_hash: "old network", ban_id: 1, created_at: now() });
const gifOf = (hash) => add("gifs", { id: "left-open", hash, uploader_id: OTHER, mime: "image/gif", status: "approved", version: "v1", created_at: now() });
const pinned = [({ id }) => {
  for (const key of ["pin_until", "pin_board_only", `pin_cleared.${id}`]) setting(`${key}.${id}`, 1);
}];
const REPLIES = [({ id }) => { ownReply(id, id, BYSTANDER); }];
const kid = PEOPLE.kid.id;
/** Whatever hangs on one member and has to go when they go. */
const belongings = async (user) => {
  await leaveOpen(user);
  add("banned_ips", { ip_hash: "old network", ban_id: add("bans", { user_id: user, reason: "x", created_at: 1, created_by: OWNER, revoked_at: 2 }), created_at: 1 });
  setting(`translate_off.${user}`, 1);
  setting(`hide_profile.${user}`, 1);
  add("forum_tags", { slug: "theirs", label: "Theirs", created_by: user, created_at: 1 });
  const theirs = add("posts", { author_id: user, body: "mine", created_at: 1, last_activity_at: 1, board: "general", visibility: "public" });
  ownReply(theirs, theirs, COLLEAGUE);
};

const heldWord = [() => {
  run("UPDATE instance_modules SET enabled = 1 WHERE id IN ('watched-words', 'approve-post-count')");
  add("site_settings", { key: "watched_word.require_approval.zorkword", value: "", updated_at: now() });
}, { body: "that's so zorkword" }];
const notWaiting = sql("DELETE FROM user_approvals");
const crowd = (many) => Array.from({ length: many }, (_, n) => add("users", { username: `crowd${n}`, username_key: `crowd${n}`, password_salt: "s", password_hash: "!", created_at: 1 }));

export const STATES = {
  "POST /api/users/:name/follow | they follow two hundred": [(made, { me }) => { if (me) for (const id of crowd(200)) add("user_follows", { follower_id: me, followee_id: id, created_at: 1 }); }],
  "PUT /api/bookmark-reminders?post | they have a hundred": [(made, { me }) => {
    if (me) for (let n = 0; n < 100; n += 1) add("bookmark_reminders", { user_id: me, post_id: add("posts", { author_id: OTHER, body: "x", created_at: 1, last_activity_at: 1, board: "general", visibility: "public" }), remind_at: now() + DAY, set_at: 1 });
  }],
  "POST /api/whispers | the post has fifty": [({ id }) => { for (let n = 0; n < 50; n += 1) add("whispers", { root_id: id, author_id: ADMIN, body: "x", created_at: 1 }); }],
  "POST /api/auth/password/reset | an admin without 2FA": [() => { run("UPDATE email_tokens SET user_id = ?", PEOPLE["admin-no-2fa"].id); }],
  "POST /api/posts | with a word that has to wait": heldWord,
  "POST /api/posts/:id/replies | with a word that has to wait": heldWord,
  "POST /api/admin/member-approvals/:id/approve | they weren't waiting": notWaiting,
  "POST /api/admin/member-approvals/:id/reject | they weren't waiting": notWaiting,
  "POST /api/admin/users/:id/bans | with their networks, spelled \"true\"": [() => {}, { ipBan: "true" }],
  // Loose ends.
  "POST /api/me/totp/disable | with loose ends": secondFactors,
  "PUT /api/posts/:id/tags | with loose ends": [({ id }) => { add("forum_tags", { id: 2, slug: "old", label: "Old", created_by: 1, created_at: 1 }); add("thread_tags", { post_id: id, tag_id: 2 }); }],
  "POST /api/admin/reports/:id/resolve | with loose ends": [({ id }) => { add("report_claims", { report_id: id, staff_id: ADMIN, claimed_at: now() }); }],
  "POST /api/admin/bulk-hide | with loose ends": [({ id }) => reported(id)],
  "POST /api/admin/attachments/:id/approve | with loose ends": [() => { run("INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) SELECT hash, 1, ? FROM attachments", OWNER); }],
  "POST /api/admin/attachments/:id/reject | one that was approved | with loose ends": [() => gifOf(get("SELECT hash FROM attachments").hash)],
  "POST /api/admin/appeals/:id/approve | with loose ends": [banNetwork],
  "DELETE /api/admin/users/:id/bans | with loose ends": [banNetwork],
  "POST /api/admin/cases/:case/overturn | with loose ends": [() => {
    const { id, user_id: user } = get("SELECT id, user_id FROM mod_cases WHERE public_id = 'ABCDEF0123'");
    const ban = add("bans", { user_id: user, reason: "x", created_at: now(), created_by: OWNER, case_id: id });
    run("UPDATE mod_cases SET outcome = 'ban', ban_id = ? WHERE id = ?", ban, id);
    add("banned_ips", { ip_hash: "old network", ban_id: ban, created_at: now() });
    add("mod_case_effects", { case_id: id, kind: "ban", target_table: "bans", target_id: ban, applied_at: now() });
    add("appeals", { user_id: user, case_id: id, kind: "case", body: "please", status: "pending", created_at: now() });
  }],
  "POST /api/admin/kid-requests/:id/refuse | with loose ends": [() => { consent(); }],
  "POST /api/auth/kid-setup | with loose ends": [() => { consent(); }],
  "POST /api/kids/parent | they're 13 now | with loose ends": [() => { consent({ user_id: kid }); add("kid_tokens", { token_hash: "left-open", purpose: "parent", user_id: kid, created_at: now(), expires_at: now() + DAY }); }],
  "POST /api/kids/parent | delete everything | with loose ends": [async () => { consent({ user_id: kid }); await belongings(kid); }],
  "POST /api/admin/users/:id/erase | with loose ends": [() => belongings(BYSTANDER)],
  "POST /api/admin/threads/:id/unpin | with loose ends": pinned,
  "PUT /api/admin/threads/:id/pin-options | with loose ends": pinned,
  "POST /api/admin/take-it-down/:id/remove | with loose ends": [({ second }) => {
    add("attachments", { id: "left-open", post_id: second, created_by: OTHER, created_at: 1, mime: "image/png", version: "v1", status: "approved", hash: HASH, source_kind: "upload" });
    gifOf(HASH);
    add("community_emoji", { name: "leftopen", uploader_id: OTHER, mime: "image/png", data: new Uint8Array([1]), hash: HASH, status: "approved", version: "v1", created_at: 1 });
  }],
  "PUT /api/published-pages?post | with loose ends": [({ query }) => { setting(`published_page.${query.post}`, { slug: "old-address", at: 1, by: OWNER }); add("site_settings", { key: "published_slug.old-address", value: String(query.post), updated_at: 1 }); }],
  "DELETE /api/published-pages?post | with loose ends": [({ query }) => { add("site_settings", { key: "published_slug.welcome-page", value: String(query.post), updated_at: 1 }); }],
  "POST /api/users/:id/block | with loose ends": [(made, { me }) => { if (me && me !== BYSTANDER) { add("user_follows", { follower_id: me, followee_id: BYSTANDER, created_at: 1 }); add("user_follows", { follower_id: BYSTANDER, followee_id: me, created_at: 1 }); } }],
  "POST /api/admin/move-board | with loose ends": REPLIES,
  "POST /api/admin/move-reply | with loose ends": [({ id }) => { ownReply(id, id, COLLEAGUE); }, { reason: "to help" }],
  "DELETE /api/posts/:id | with loose ends": [({ id }) => { run("UPDATE posts SET idempotency_key = 'sent once' WHERE id = ?", ownReply(id, id, BYSTANDER)); }],
  "DELETE /api/posts/:id | a reply with a reply under it, with loose ends": [({ id }) => {
    run("UPDATE posts SET parent_id = ? WHERE id = ?", add("posts", { author_id: BYSTANDER, body: "the post", created_at: 1, last_activity_at: 1, board: "general", visibility: "public" }), id);
    ownReply(id, id, COLLEAGUE);
  }],
  "POST /api/admin/users/:id/age-hold | with loose ends": [() => { add("profile_reports", { profile_user_id: BYSTANDER, reporter_id: OTHER, reason: AGE_HOLD_REPORT_REASON, status: "open", created_at: 1 }); }],
  "POST /api/auth/password/forgot | with loose ends": [() => letter(OTHER, "reset")],
  "POST /api/posts | naming somebody": [() => {}, { body: "hey @other look" }],
  "POST /api/posts/:id/replies | naming somebody": [() => {}, { body: "hey @bystander look" }],
  "POST /api/posts/:id/reports | the last one it takes": [({ id }) => {
    run("UPDATE instance_modules SET enabled = 1 WHERE id = 'hide-post-sensitivity'");
    setting("setting.hide_post_sensitivity", "high");
    run("UPDATE users SET created_at = 1");
    add("reports", { post_id: id, reporter_id: COLLEAGUE, reason: "rude", status: "open", created_at: now() });
  }],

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
  "POST /api/auth/totp | the code was used before": codeUsed,
  "POST /api/me/totp/disable | the code was used before": codeUsed,
  "POST /api/me/totp/backups/generate | the code was used before": codeUsed,
  "DELETE /api/me/email | with things left open": leftOpen,
  "PATCH /api/me/password | with things left open": leftOpen,
  "POST /api/auth/password/reset | with things left open": [() => leaveOpen(OTHER)],
  "POST /api/me/accounts-v2/upgrade | with things left open": leftOpen,
  "POST /api/me/sessions/sign-out-others | with things left open": leftOpen,
  "POST /api/auth/owner-recovery | with things left open": [async () => { await leaveOpen(ADMIN); add("bans", { user_id: ADMIN, reason: "x", created_at: now(), created_by: OWNER }); }],
  "POST /api/me/delete | with things left open": leftOpen,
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
  "PATCH /api/posts/:id/poll | the poll is over": [({ id }) => { add("poll_deadlines", { post_id: id, closes_at: now() - 1 }); }, { closesIn: 3600, closed: undefined }],
  "PATCH /api/posts/:id/poll | a later end": [({ id }) => { add("poll_deadlines", { post_id: id, closes_at: now() + DAY }); }, { closesIn: 3600, closed: undefined }],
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
  "PUT /api/me/user-fields | emptied, but it was for good": [(made, { me }) => { run("UPDATE user_fields SET editable = 0"); if (me) add("user_field_values", { user_id: me, field_id: 1, value: "cake", updated_at: now() }); }, { values: { 1: "" } }],
  "PUT /api/drafts/:key | others have other drafts": [() => { add("user_drafts", { user_id: BYSTANDER, draft_key: "post:new:help", body: "mine", updated_at: now() }); }],
  "DELETE /api/emoji/:id | approved already": sql("UPDATE community_emoji SET status = 'approved'"),

  "POST /api/posts | newcomers' posts wait": waiting,
  "POST /api/posts | with a picture, and newcomers' posts wait": [waiting[0], undefined, pictured],
  "POST /api/posts/:id/replies | newcomers' posts wait": waiting,
  "POST /api/admin/post-approvals/:id/approve | hidden for something else too": [({ id }) => { add("mod_holds", { target_kind: "post", target_id: id, holder_kind: "staff", holder_id: COLLEAGUE, created_at: now() }); }],

  // One more than anybody may have.
  "POST /api/me/bookmark-folders | they have twenty": full("bookmark_folders", 20, (n, me) => ({ user_id: me, name: `folder ${n}` })),
  "POST /api/api-keys | they have five": full("api_keys", 5, (n, me) => ({ user_id: me, name: "robot", token_hash: `k${me}-${n}`, token_prefix: "x", scopes: "whoami" })),
  "POST /api/me/passkeys | they have ten": full("passkeys", 10, (n, me) => ({ user_id: me, credential_id: `p${me}-${n}`, public_key: "x", name: "key" })),
  "POST /api/sidebar-links | they have ten": full("sidebar_links", 10, (n, me) => ({ user_id: me, label: "a link", href: "/bookmarks", position: n })),
  "POST /api/emoji | five of theirs are waiting": full("community_emoji", 5, (n, me) => ({ name: `waiting${n}`, uploader_id: me, mime: "image/png", data: new Uint8Array(1), hash: `e${n}`, status: "pending", version: "v1" })),
  "POST /api/me/email | three letters this hour": full("email_sends", 3, (n, me) => ({ user_id: me, kind: "verify" })),
  "POST /api/me/email | six letters today": full("email_sends", 6, (n, me) => ({ user_id: me, kind: "verify", created_at: now() - 5 * HOUR })),
  "PUT /api/posts/:id/tags | four tags": [() => { for (const id of [2, 3, 4]) add("forum_tags", { id, slug: `tag-${id}`, label: `Tag ${id}`, created_by: OWNER, created_at: now() }); }, { tagIds: [1, 2, 3, 4] }],
  "POST /api/auth/kid-request | fifty today": [() => { for (let n = 0; n < 50; n += 1) add("kid_requests", { code: `KIDCODE-${n}`, parent_email: "x", region: "FL", status: "waiting", created_at: now() }); }],
  "POST /api/auth/register | their network made one today": [async () => {
    add("site_settings", { key: "setting.max_new_accounts_per_registration_ip", value: "1", updated_at: now() });
    add("site_settings", { key: `signup_ip.${new Date().toISOString().slice(0, 10)}.${await networkHash(NETWORK)}`, value: "1", updated_at: now() });
  }, undefined, undefined, { "CF-Connecting-IP": NETWORK }],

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
  "POST /api/admin/reports/:id/resolve | nobody claimed it, but somebody has to": claiming,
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

const nothingOpen = (user, ...kept) => {
  const open = ["email_tokens", "passkeys", "totp_challenges"].filter((table) => !kept.includes(table)).filter((table) => get(`SELECT 1 FROM ${table} WHERE user_id = ?`, user));
  if (get("SELECT 1 FROM ownership_offers WHERE from_id = ?", user)) open.push("ownership_offers");
  return open.length ? `still open: ${open.join(", ")}` : null;
};

const isStaff = ({ by }) => ["admin", "admin-no-2fa", "owner"].includes(by);
const newest = () => get("SELECT visibility FROM posts ORDER BY id DESC LIMIT 1").visibility;
const staysHidden = (made, asker) => (newest() === "hidden" || isStaff(asker) ? null : "it's public without anybody looking at it");
const noSessions = (made, asker, user = OTHER) => (get("SELECT 1 FROM sessions WHERE user_id = ?", user) ? "whoever was signed in still is" : null);

/** What has to be true after a yes: a sentence says what isn't. */
const waits = (made, { me }) => {
  if (get("SELECT role FROM users WHERE id = ?", me).role !== "member") return null;
  return get("SELECT visibility FROM posts WHERE author_id = ? ORDER BY id DESC", me).visibility === "public" ? "it's up without anybody looking at it" : null;
};

export const AFTER = {
  "POST /api/posts | with a word that has to wait": waits,
  "POST /api/posts/:id/replies | with a word that has to wait": waits,
  "POST /api/auth/password/reset": noSessions,
  "PATCH /api/me/password": (made, { me }) => (get("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", me).n > 1 ? "their other devices are still signed in" : null),
  "DELETE /api/me/email | with things left open": (made, { me }) => (get("SELECT 1 FROM email_tokens WHERE user_id = ?", me) ? "a link from an old letter still works" : null),
  "POST /api/kids/parent | they're 13 now | with loose ends": () => (get("SELECT 1 FROM kid_tokens WHERE user_id = ?", kid) ? "the parent's other link still works" : null),
  "PATCH /api/me/password | with things left open": (made, { me }) => nothingOpen(me),
  "POST /api/auth/password/reset | with things left open": () => nothingOpen(OTHER, "passkeys"), // recovery-email.js: a new password by mail keeps those
  "POST /api/me/accounts-v2/upgrade | with things left open": (made, { me }) => nothingOpen(me),
  "POST /api/auth/owner-recovery | with things left open": () => nothingOpen(ADMIN),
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
