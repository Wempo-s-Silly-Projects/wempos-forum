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
// "ACTION | what changed": [change, body, whole]. `change(made, asker)` runs after the
// action's own recipe wrote what it needs, so only that one thing is different.
// `body` is mixed into the request's own; `whole()` replaces it.
import { png } from "../helpers/png.js";
import { DAY, PEOPLE, SECRETS, TOTP_SECRET, add, get, now, run, sha256Hex } from "./world.js";

const { owner: OWNER, colleague: COLLEAGUE, other: OTHER, bystander: BYSTANDER } = Object.fromEntries(Object.entries(PEOPLE).map(([who, { id }]) => [who, id]));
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
  "POST /api/admin/css/:userId/approve | they sent another one": sql("UPDATE users SET pending_css_version = 'fedcba9876543210fedcba9876543210' WHERE css_status = 'pending'"),
  "POST /api/me/avatar | a picture that was taken down": wasTakenDown(({ body }) => body.get("avatar")),
  "POST /api/emoji | a picture that was taken down": wasTakenDown(({ body }) => body.get("image")),
  "POST /api/gifs | a GIF that was taken down": wasTakenDown(({ body }) => body.get("gif")),
  "POST /api/shared-drafts/:anything/claim | somebody is publishing it": [() => { run("UPDATE shared_drafts SET claimed_at = ?", now()); }],
};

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
  "POST /api/posts | newcomers' posts wait": staysHidden,
  "POST /api/posts | with a picture, and newcomers' posts wait": staysHidden,
  "POST /api/posts/:id/replies | newcomers' posts wait": staysHidden,
  "POST /api/admin/post-approvals/:id/approve | hidden for something else too": ({ id }) => (get("SELECT visibility FROM posts WHERE id = ?", id).visibility === "hidden" ? null : "it's public, but another admin still hides it"),
};
