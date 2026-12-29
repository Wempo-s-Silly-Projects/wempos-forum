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

/* global Buffer */
// Fills the seeded forum up. seedDetails() puts at least one row in nearly
// every feature table, plus the states that sit exactly on an expiry edge.
// seedBusy() makes every list longer than one page, so a page size, a cursor
// or a sort order that changes shows up. Rows are plain SQL inserts: a table
// a later schema drops is logged as a seed error and skipped.
import { createHash } from "node:crypto";
import { seedOutcasts, uuid } from "./outcasts.js";

const DAY = 86400;
const HOUR = 3600;
const sha = (text) => createHash("sha256").update(text).digest("hex");
// A real 1x1 PNG, so image routes have bytes to serve.
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
// The smallest real GIF: pictures are checked against their type on the way out.
export const GIF = new Uint8Array(Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"));

// Links and codes a member would hold in a mail or a browser tab. Low-entropy
// on purpose: nobody may mistake them for real ones.
export const CANNED_REPLY = "abcdef012345";
export const BACKUP_CODE = "backup-1";
export const LINK_TOKENS = {
  challenge: "C".repeat(32), challengeEnded: "D".repeat(32),
  reset: "E".repeat(43), resetEnded: "F".repeat(43), verify: "G".repeat(43),
  kidConsent: "A".repeat(43), kidParent: "B".repeat(43), kidSetup: "H".repeat(43), kidConsentEnded: "I".repeat(43),
  chatCode: "J".repeat(43), chatState: "state-state-state-0001", chat: "referee-chat-link", setup: "referee setup key referee setup key",
};

export function inserter(sqlite, log) {
  return (table, ...rows) => {
    for (const row of rows) {
      const names = Object.keys(row);
      try {
        sqlite.prepare(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...Object.values(row));
      } catch (error) {
        log.push(`${table} ${JSON.stringify(row).slice(0, 80)} :: ${error.message}`);
      }
    }
  };
}

// Cast ids (lib/world.js): 1 owner, 2 admin, 3 alice, 4 bob, 6 kid, 8 banned,
// 9 silenced, 10 pending, 11 carol, 12 hidden profile, 13 2FA.
export function seedDetails(sqlite, log, now) {
  const add = inserter(sqlite, log);
  const at = (seconds) => now - seconds;
  const set = (sql, ...params) => { try { sqlite.prepare(sql).run(...params); } catch (error) { log.push(`${sql.slice(0, 60)} :: ${error.message}`); } };

  // Profiles.
  set("UPDATE users SET profile_accent = '#336699', flair = 'snack fan', social_github = 'alice', approved_css = '.profile-card { color: teal; }', css_status = 'approved' WHERE id = 3");
  set("UPDATE users SET pending_css = '.profile-card { color: red; }', css_status = 'pending', pending_css_version = 'pendingcss1' WHERE id = 4");
  set("UPDATE users SET avatar_status = 'approved', avatar_mime = 'image/png', avatar_data = ?, avatar_updated_at = ?, avatar_version = 'avatarv1' WHERE id = 3", PNG, at(9 * DAY));
  set("UPDATE users SET avatar_status = 'pending', pending_avatar_mime = 'image/png', pending_avatar_data = ?, pending_avatar_updated_at = ?, pending_avatar_version = 'pendingv1' WHERE id = 4", PNG, at(DAY));
  add("user_status", { user_id: 3, text: "baking", emoji: "🍪", expires_at: now + DAY, updated_at: at(HOUR) }, { user_id: 4, text: "gone at noon", emoji: "👋", expires_at: now, updated_at: at(DAY) });
  add("profile_pronouns", { user_id: 3, pronouns: "she/her", updated_at: at(DAY) });
  add("profile_header_styles", { user_id: 3, header_style: "dots", updated_at: at(DAY) });
  add("profile_pins", { user_id: 3, post_id: 1, pinned_at: at(DAY) });
  add("presence", { user_id: 3, last_seen: at(30), invisible: 0 }, { user_id: 4, last_seen: at(60), invisible: 1 }, { user_id: 11, last_seen: at(DAY), invisible: 0 }, { user_id: 1, last_seen: at(120), invisible: 0 });
  add("account_emails", { user_id: 3, email: "alice@example.test", consent_version: "1", verified_at: at(DAY), created_at: at(DAY) });
  add("private_notes", { owner_id: 3, subject_id: 4, body: "owes me a cookie", updated_at: at(DAY) });
  add("notification_prefs", { user_id: 4, muted: "[]", updated_at: at(DAY) });
  add("user_fields", { id: 1, label: "favourite snack", kind: "text", options: "[]", show_on_profile: 1, editable: 1, position: 1, created_at: at(9 * DAY) });
  add("user_field_values", { user_id: 3, field_id: 1, value: "cookies", updated_at: at(DAY) });
  add("signup_consents", { user_id: 3, country: "US", detected_country: "US", mode: "combined", items: "[]", notice_version: "1", created_at: at(80 * DAY) });
  add("invites", { user_id: 4, inviter_id: 3, created_at: at(80 * DAY) });
  add("passkeys", { id: 1, user_id: 3, credential_id: "cmVmZXJlZQ", public_key: PNG, counter: 1, transports: "[]", name: "laptop", created_at: at(DAY) });
  add("totp_backup_codes", { user_id: 13, code_hash: sha(BACKUP_CODE), created_at: at(DAY) }, { user_id: 13, code_hash: sha("backup-2"), created_at: at(DAY), used_at: at(HOUR) });

  // Posts and what hangs off them.
  add("forum_tags", { id: 1, slug: "snacks", label: "Snacks", created_by: 1, created_at: at(20 * DAY) }, { id: 2, slug: "news", label: "News", created_by: 2, created_at: at(19 * DAY) });
  add("thread_tags", { post_id: 1, tag_id: 1 }, { post_id: 3, tag_id: 2 }, { post_id: 4, tag_id: 1 });
  add("thread_slowmode", { post_id: 9, seconds: 300, set_by: 2, set_at: at(DAY) });
  add("thread_mutes", { user_id: 4, post_id: 3, created_at: at(DAY) });
  add("thread_summaries", { post_id: 1, body: "everyone says hi", updated_by: 1, updated_at: at(DAY) });
  add("post_edits", { id: 1, post_id: 1, editor_id: 3, body: "welcome thread, first try", edited_at: at(19 * DAY) }, { id: 2, post_id: 1, editor_id: 3, body: "welcome thread, second try", edited_at: at(18 * DAY) }, { id: 3, post_id: 4, editor_id: 3, body: "hidden first try", edited_at: at(16 * DAY) });
  set("UPDATE posts SET edited_at = ? WHERE id = 1", at(18 * DAY));
  set("UPDATE posts SET view_count = id * 7");
  add("post_votes", { post_id: 1, user_id: 4, direction: 1, created_at: at(DAY) }, { post_id: 10, user_id: 3, direction: 1, created_at: at(DAY) }, { post_id: 10, user_id: 11, direction: -1, created_at: at(DAY) });
  add("post_emoji_reactions", { post_id: 1, user_id: 4, emoji: "🎉", created_at: at(DAY) }, { post_id: 1, user_id: 3, emoji: "🎉", created_at: at(HOUR) }, { post_id: 1, user_id: 11, emoji: "😂", created_at: at(HOUR) });
  add("poll_votes", { poll_id: 1, user_id: 3, option_id: 2, voted_at: at(DAY) }, { poll_id: 1, user_id: 11, option_id: 1, voted_at: at(DAY) });
  add("post_policies", { post_id: 3, version: 1, created_by: 1, created_at: at(9 * DAY), updated_at: at(9 * DAY) });
  add("policy_acceptances", { post_id: 3, user_id: 4, version: 1, accepted_at: at(DAY) });
  add("bookmark_folders", { id: 1, user_id: 3, name: "recipes", created_at: at(3 * DAY) }, { id: 2, user_id: 4, name: "bob's things", created_at: at(3 * DAY) });
  add("bookmark_folder_items", { folder_id: 1, post_id: 3, added_at: at(DAY) });
  add("bookmark_reminders", { user_id: 3, post_id: 3, remind_at: now + DAY, set_at: at(DAY) });
  add("board_watches", { user_id: 3, board: "suggestions", level: "watch", updated_at: at(DAY) });
  add("whispers", { id: 1, root_id: 1, author_id: 2, body: "keep an eye on this one", created_at: at(DAY) });
  add("post_assignments", { post_id: 1, assignee_id: 2, assigned_by: 1, assigned_at: at(DAY) });
  add("post_assignment_events", { id: 1, post_id: 1, actor_id: 1, assignee_id: 2, action: "assign", created_at: at(DAY) });
  add("post_approvals", { post_id: 15, status: "pending", created_at: at(DAY) });
  add("post_translations", { post_id: 1, source_lang: "en", target_lang: "es", body_hash: sha("welcome"), body: "hola a todos", created_at: at(DAY) });
  add("post_archive", { id: 1, original_post_id: 900, author_id: 3, author_name: "alice", body: "a deleted post", board: "general", created_at: at(30 * DAY), deleted_at: at(9 * DAY), deleted_because: "post-delete", deleted_by_user_id: 3, deleted_by_name: "alice", visibility: "public" });
  add("link_previews", { url: "https://example.com/", ok: 1, title: "Example", description: "an example", site_name: "example.com", fetched_at: at(HOUR) });
  add("attachments", { id: uuid(1), post_id: 1, created_by: 3, created_at: at(9 * DAY), mime: "image/png", version: "attachv1", status: "approved", hash: sha("png"), source_kind: "upload" }, { id: uuid(2), post_id: 2, created_by: 4, created_at: at(DAY), mime: "image/png", version: "attachv2", status: "pending", hash: sha("png2"), source_kind: "upload" }, { id: uuid(3), post_id: 19, created_by: 3, created_at: at(3 * DAY), mime: "image/png", version: "attachv3", status: "pending", hash: sha("png3"), source_kind: "upload" }, { id: uuid(4), post_id: 19, created_by: 3, created_at: at(3 * DAY), mime: "image/png", version: "attachv4", status: "approved", hash: sha("png4"), source_kind: "upload" });
  add("attachment_chunks", { attachment_id: uuid(3), kind: "pending", seq: 0, data: PNG }, { attachment_id: uuid(4), kind: "approved", seq: 0, data: PNG }, { attachment_id: uuid(1), kind: "approved", seq: 0, data: PNG }, { attachment_id: uuid(2), kind: "pending", seq: 0, data: PNG });
  add("gifs", { id: uuid(1), hash: sha(GIF), uploader_id: 3, mime: "image/gif", status: "approved", version: "gifv1", use_count: 3, created_at: at(9 * DAY) }, { id: uuid(2), hash: sha("gif2"), uploader_id: 4, mime: "image/gif", status: "pending", version: "gifv2", use_count: 0, created_at: at(DAY) });
  add("gif_chunks", { gif_id: uuid(1), seq: 0, data: GIF }, { gif_id: uuid(2), seq: 0, data: GIF });
  add("community_emoji", { id: 1, name: "blobwave", uploader_id: 3, mime: "image/png", data: PNG, hash: sha("emoji1"), status: "approved", version: "emojiv1", created_at: at(9 * DAY), decided_by: 1, decided_at: at(8 * DAY) }, { id: 2, name: "blobnope", uploader_id: 4, mime: "image/png", data: PNG, hash: sha("emoji2"), status: "pending", version: "emojiv2", created_at: at(DAY) });

  add("site_settings", { key: "dsa_report.1", value: JSON.stringify({ law: "defamation", goodFaith: true, at: at(2 * DAY), postId: 5 }), updated_at: at(2 * DAY) });
  // One blocked word, and a saved reply for the staff desk.
  add("site_settings", { key: "filtered_words", value: "zorkblocked", updated_at: at(DAY) });
  add("site_settings", { key: `canned_reply.${CANNED_REPLY}`, value: JSON.stringify({ title: "hello", body: "hi and welcome!", uses: 2, createdAt: at(DAY), updatedAt: at(DAY) }), updated_at: at(DAY) });

  // Chat and conversations.
  add("chat_messages", { id: 1, user_id: 3, created_at: at(2 * HOUR), body: "hi lobby" }, { id: 2, user_id: 4, created_at: at(HOUR), body: "hi alice, @alice" }, { id: 3, user_id: 11, created_at: at(HOUR - 60), body: "carol says hi" }, { id: 4, user_id: 8, created_at: at(HOUR - 90), body: "banned member's old line" });
  add("dm_groups", { id: 1, creator_id: 3, name: "snack club", created_at: at(5 * DAY) });
  add("dm_group_members", { group_id: 1, user_id: 3, joined_at: at(5 * DAY), unread: 0 }, { group_id: 1, user_id: 4, joined_at: at(5 * DAY), unread: 1 }, { group_id: 1, user_id: 1, joined_at: at(4 * DAY), unread: 1 });
  add("dm_group_messages", { id: 1, group_id: 1, user_id: 3, created_at: at(4 * DAY), body: "welcome to snack club" }, { id: 2, group_id: 1, user_id: 4, created_at: at(3 * DAY), body: "chips are best" });
  add("dm_message_reactions", { message_id: 1, user_id: 4, emoji: "like", created_at: at(4 * DAY) });
  add("dm_images", { id: uuid(1), uploader_id: 3, thread_id: 1, mime: "image/png", hash: sha("dmimage"), created_at: at(4 * DAY) });
  add("dm_image_chunks", { image_id: uuid(1), seq: 0, data: PNG });
  add("dm_reports", { id: 1, thread_id: 1, reporter_id: 4, reason: "mean message", status: "open", created_at: at(DAY) });

  // Staff desks.
  add("appeals", { id: 1, user_id: 8, ban_id: 1, kind: "ban", body: "please unban me", status: "pending", created_at: at(HOUR) }, { id: 2, user_id: 4, case_id: 2, kind: "case", body: "it was a joke", status: "denied", created_at: at(5 * DAY), decided_at: at(4 * DAY), decided_by: 1 });
  add("automod_actions", { id: 1, action: "hide", target_type: "post", target_id: 4, target_user_id: 3, reason: "looked spammy", created_at: at(9 * DAY), actor: "AutoMod" });
  add("mod_cases", { id: 2, public_id: "ABCDEF0123", user_id: 4, created_by: 2, source: "staff", outcome: "warning", removed_content: 0, moderator_note: "be nice", staff_note: "second time", points: 1, status: "active", created_at: at(6 * DAY), acknowledged_at: at(5 * DAY) }, { id: 3, public_id: "00000000AA", user_id: 11, created_by: 1, source: "staff", outcome: "ban", removed_content: 0, expires_at: now, points: 3, status: "overturned", created_at: at(9 * DAY), overturned_at: at(8 * DAY), overturned_by: 1, overturn_reason: "mistake" });
  add("mod_cases", { id: 4, public_id: "00000000BB", user_id: 12, created_by: 2, source: "staff", outcome: "warning", removed_content: 0, moderator_note: "read this first", points: 1, status: "active", created_at: at(DAY) });
  add("mod_case_events", { id: 1, case_id: 2, actor_id: 2, actor_kind: "staff", action: "open", created_at: at(6 * DAY) }, { id: 2, case_id: 2, actor_id: 4, actor_kind: "member", action: "acknowledge", created_at: at(5 * DAY) });
  add("mod_infractions", { id: 1, case_id: 2, reason: "harassment", severity: "light", points: 1, content_kind: "post", content_id: 2, content_snapshot: "reply from bob to alice" });
  add("mod_staff_events", { id: 1, actor_id: 2, action: "silence", reason: "loud", created_at: at(HOUR) }, { id: 2, actor_id: 1, action: "move", reason: "wrong board", created_at: at(DAY) });
  add("member_notes", { id: 1, member_id: 4, author_id: 2, body: "watch this one", created_at: at(5 * DAY) });
  add("report_claims", { report_id: 1, staff_id: 2, claimed_at: at(HOUR) });
  add("profile_reports", { id: 1, profile_user_id: 11, reporter_id: 3, reason: "rude bio", status: "open", created_at: at(DAY) });
  add("ncii_requests", { id: 1, status: "open", locations: "https://wempos-forum.com/post/2", details: "that is me", acting_for: "self", good_faith: 1, signature: "A Person", contact: "person@example.test", created_at: at(DAY), due_at: now + DAY });
  add("legal_holds", { id: 1, target_kind: "post", target_id: 5, created_by: 1, created_at: at(DAY) });
  add("kid_requests", { id: 1, code: "KIDCODE1", parent_email: "parent@example.test", region: "FL", status: "waiting", public_posts_ok: 0, dms_ok: 0, created_at: at(HOUR) }, { id: 2, code: "KIDCODE2", parent_email: "parent2@example.test", region: "FL", status: "parent_ticked", public_posts_ok: 1, dms_ok: 0, created_at: at(DAY), ticked_at: at(HOUR) });
  add("kid_tokens", { token_hash: sha(LINK_TOKENS.kidConsent), purpose: "consent", request_id: 1, created_at: at(HOUR), expires_at: now + DAY }, { token_hash: sha(LINK_TOKENS.kidParent), purpose: "parent", user_id: 6, created_at: at(HOUR), expires_at: now + DAY });
  add("kid_requests", { id: 3, code: "KIDCODE3", parent_email: "parent3@example.test", region: "FL", status: "approved", public_posts_ok: 1, dms_ok: 0, created_at: at(DAY), ticked_at: at(HOUR), approved_at: at(HOUR), reviewer_id: 1 });
  add("kid_tokens", { token_hash: sha(LINK_TOKENS.kidSetup), purpose: "setup", request_id: 3, created_at: at(HOUR), expires_at: now + DAY }, { token_hash: sha(LINK_TOKENS.kidConsentEnded), purpose: "consent", request_id: 1, created_at: at(DAY), expires_at: now });
  add("totp_challenges", { token_hash: sha(LINK_TOKENS.challenge), user_id: 13, created_at: at(60), expires_at: now + 240 }, { token_hash: sha(LINK_TOKENS.challengeEnded), user_id: 13, created_at: at(300), expires_at: now });
  add("email_tokens", { token_hash: sha(LINK_TOKENS.reset), user_id: 3, purpose: "reset", created_at: at(60), expires_at: now + HOUR }, { token_hash: sha(LINK_TOKENS.resetEnded), user_id: 3, purpose: "reset", created_at: at(HOUR), expires_at: now }, { token_hash: sha(LINK_TOKENS.verify), user_id: 4, purpose: "verify", email: "bob@example.test", consent_version: "1", created_at: at(60), expires_at: now + HOUR });
  add("chat_link_codes", { code_hash: sha(LINK_TOKENS.chatCode), state_hash: sha(LINK_TOKENS.chatState), user_id: 3, expires_at: now + 60 });
  add("sidebar_links", { id: 1, label: "the blog", href: "https://blog.wempos-forum.com/", position: 1, created_at: at(9 * DAY) }, { id: 2, user_id: 3, label: "my link", href: "/bookmarks", position: 1, created_at: at(9 * DAY) });

  // Numbers for the analytics desks.
  const day = new Date((now - DAY) * 1000).toISOString().slice(0, 10);
  add("page_view_counts", { day, route: "/", views: 40 }, { day, route: "/post/:id", views: 25 });
  add("referrer_counts", { day, referrer_host: "example.com", views: 5 });
  add("client_errors_daily", { day, route: "/", kind: "error", fingerprint: "abc123", count: 2 });
  add("web_vitals_daily", { day, route: "/", metric: "LCP", count: 3, b4: 2, b8: 1 });
  seedOutcasts(sqlite, log, now, PNG);
}

// Exactly-on-the-edge states: something that expires this very second. A
// ">" that turns into ">=" (or back) flips what these viewers may do.
export function seedEdges(sqlite, log, now) {
  const add = inserter(sqlite, log);
  add("bans", { user_id: 17, reason: "ends this second", created_at: now - DAY, expires_at: now });
  add("user_silences", { user_id: 18, reason: "ends this second", created_by: 2, created_at: now - DAY, expires_at: now });
  add("user_approvals", { user_id: 20, status: "rejected", created_at: now - DAY, decided_by: 1, decided_at: now - HOUR });
}

// Texts of every awkward shape: short, long, cut mid-space, many lines.
const BODIES = [
  (i) => `busy thread ${i} about snacks @alice`,
  () => "a b ".repeat(200),
  () => ` ${"b a ".repeat(200)}`,
  (i) => `line one ${i}\n\n\n  line   two\t\tline three\n> a quote\n- a list\n||a spoiler||`,
  () => `x${"\u{1F600}".repeat(300)}`,
  () => "w".repeat(900),
];
const BUSY = 210;
const BUSY_FIRST_USER = 1001;
const BUSY_FIRST_POST = 2001;

// More rows than any page holds. alice (3) owns the personal lists. Times
// tie in sevens on purpose, so hardly any page ends between two times: a
// dropped tie-break reorders the page or loses a row at its edge.
export function seedBusy(sqlite, log, now) {
  const add = inserter(sqlite, log);
  const each = (fn) => { for (let i = 0; i < BUSY; i += 1) fn(i, now - DAY - Math.floor(i / 7) * 600); };
  const user = (i) => BUSY_FIRST_USER + i;
  const post = (i) => BUSY_FIRST_POST + i;
  sqlite.exec("BEGIN");
  // Things that happened on the exact second a day, month or year turns, or
  // a week or month ends: a "<" that became "<=" counts them twice.
  const day = now - (now % DAY);
  const date = new Date(now * 1000);
  const month = (back) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back, 1) / 1000;
  [day, day - DAY, now - DAY, now - 7 * DAY, now - 30 * DAY, month(0), month(1), month(date.getUTCMonth()), now - 365 * DAY].forEach((at, i) => {
    const id = BUSY_FIRST_POST + 3 * BUSY + 2 * i;
    add("posts", { id, author_id: 3, body: `right on the line ${i}`, visibility: "public", created_at: at, last_activity_at: at, board: "general" }, { id: id + 1, author_id: 4, parent_id: id, body: "me too", visibility: "public", created_at: at, last_activity_at: at, board: "general" });
    add("reactions", { post_id: id, user_id: 4, value: "like", created_at: at }, { post_id: id + 1, user_id: 3, value: "like", created_at: at });
  });
  each((i, at) => {
    const name = `busy${String(i).padStart(3, "0")}`;
    add("users", { id: user(i), username: name, username_key: name, password_salt: "0".repeat(32), password_hash: "0".repeat(64), role: i < 60 ? "moderator" : "member", created_at: at - 40 * DAY, bio: "" });
    add("member_facts", { user_id: user(i), country: "US", region: "FL", age_bracket: "18+", updated_at: at });
    add("presence", { user_id: user(i), last_seen: now - (i % 50), invisible: 0 });
  });
  each((i, at) => {
    const board = i % 3 === 0 ? "suggestions" : "general";
    const hidden = i % 17 === 0;
    add("posts", { id: post(i), author_id: i % 2 ? 3 : user(i), body: BODIES[i % BODIES.length](i), visibility: hidden ? "hidden" : "public", created_at: at, last_activity_at: at, board, view_count: (i * 37) % 101 });
  });
  each((i, at) => {
    add("posts", { id: post(BUSY + i), author_id: i % 2 ? 4 : user(i), parent_id: 1, body: BODIES[(i + 1) % BODIES.length](i), visibility: "public", created_at: at, last_activity_at: at, board: "general" });
    add("bookmarks", { user_id: 3, post_id: post(i), created_at: at });
    add("bookmark_folder_items", { folder_id: 1, post_id: post(i), added_at: at });
    add("bookmark_reminders", { user_id: 3, post_id: post(i), remind_at: now + DAY + i, set_at: at });
    add("notifications", { user_id: 3, target_post_id: 1, reply_id: post(BUSY + i), created_at: at });
    add("thread_subscriptions", { user_id: 3, post_id: post(i), created_at: at });
    add("reactions", { post_id: 1, user_id: user(i), value: i % 5 ? "like" : "dislike", created_at: at }, { post_id: post(i), user_id: user((i * 7) % BUSY), value: "like", created_at: at });
    add("post_votes", { post_id: post(i), user_id: 3, direction: i % 4 ? 1 : -1, created_at: at });
    add("post_edits", { post_id: 1, editor_id: 3, body: `edit ${i}`, edited_at: at });
    add("thread_tags", { post_id: post(i), tag_id: 1 });
    add("whispers", { root_id: 1, author_id: 2, body: `whisper ${i}`, created_at: at });
    add("post_assignments", { post_id: post(i), assignee_id: 2, assigned_by: 1, assigned_at: at });
    add("post_approvals", { post_id: post(i), status: i % 6 ? "approved" : "pending", created_at: at });
    add("wall_posts", { owner_id: 3, author_id: user(i), body: `wall ${i}`, created_at: at });
    add("user_follows", { follower_id: user(i), followee_id: 3, created_at: at }, { follower_id: 3, followee_id: user(i), created_at: at });
    add("blocks", { blocker_id: 4, blocked_id: user(i), created_at: at });
    add("invites", { user_id: user(i), inviter_id: 3, created_at: at });
  });
  each((i, at) => {
    add("chat_messages", { user_id: i % 2 ? 3 : user(i), created_at: at, body: `lobby line ${i} @alice` });
    add("user_drafts", { user_id: 3, draft_key: `reply:${post(i)}`, body: `draft ${i}`, updated_at: at });
    add("dm_messages", { thread_id: 1, user_id: i % 2 ? 3 : 4, created_at: at, body: `dm line ${i}` });
    add("dm_threads", { user_a: 3, user_b: user(i), created_at: at, unread_a: i % 2, unread_b: 0 });
    add("dm_group_messages", { group_id: 1, user_id: i % 2 ? 3 : 4, created_at: at, body: `group line ${i}` });
    add("dm_groups", { id: 100 + i, creator_id: 3, name: `club ${i}`, created_at: at });
    add("dm_group_members", { group_id: 100 + i, user_id: 3, joined_at: at, unread: 0 }, { group_id: 100 + i, user_id: 4, joined_at: at, unread: 0 });
    add("reports", { id: 100 + i, post_id: post(i), reporter_id: user((i + 1) % BUSY), reason: `report ${i}`, status: i % 5 ? "open" : "dismissed", created_at: at });
    add("dm_reports", { thread_id: 1, reporter_id: user(i), reason: `dm report ${i}`, status: "open", created_at: at });
    add("profile_reports", { profile_user_id: user(i), reporter_id: 3, reason: `profile report ${i}`, status: "open", created_at: at });
    add("bans", { user_id: 11, reason: `old ban ${i}`, created_at: at - 30 * DAY, created_by: 2, expires_at: at - 29 * DAY });
    if (i >= BUSY - 30) add("bans", { user_id: user(i), reason: `long ban ${i}`, created_at: at, created_by: 2, expires_at: i % 2 ? now + i * DAY : null });
    add("mod_cases", { id: 100 + i, public_id: `FFFFFF${String(i).padStart(4, "0")}`, user_id: 4, created_by: 2, source: "staff", outcome: "warning", removed_content: 0, points: 1, status: "active", created_at: at });
    add("mod_case_events", { case_id: 2, actor_id: 2, actor_kind: "staff", action: "notes", created_at: at }, { case_id: 2, actor_id: 2, actor_kind: "staff", action: "amend", created_at: at + 1 });
    add("appeals", { user_id: user(i), kind: "auto_text", body: `appeal ${i}`, status: "pending", created_at: at });
    add("mod_staff_events", { actor_id: 2, action: "move", reason: `move ${i}`, created_at: at });
    add("automod_actions", { action: "report", target_type: "post", target_id: post(i), target_user_id: 3, reason: `automod ${i}`, created_at: at, actor: "AutoMod" });
    add("member_notes", { member_id: 4, author_id: 2, body: `note ${i}`, created_at: at });
    add("user_silences", { user_id: user(i), reason: `silence ${i}`, created_by: 2, created_at: at, expires_at: now + DAY });
    add("user_approvals", { user_id: user(i), status: "pending", created_at: at });
    add("post_archive", { original_post_id: 3000 + i, author_id: 3, author_name: "alice", body: `deleted ${i}`, board: "general", created_at: at - DAY, deleted_at: at, deleted_because: "post-delete", visibility: "public" });
    add("gifs", { id: uuid(1000 + i), hash: sha(`busygif${i}`), uploader_id: 3, mime: "image/gif", status: i % 3 ? "approved" : "pending", version: `gif${i}`, use_count: i % 7, created_at: at });
    add("community_emoji", { name: `busy_${i}`, uploader_id: 3, mime: "image/png", data: PNG, hash: sha(`busyemoji${i}`), status: i % 3 ? "approved" : "pending", version: `v${i}`, created_at: at });
    add("ncii_requests", { status: "open", locations: `https://wempos-forum.com/post/${post(i)}`, details: "", acting_for: "self", good_faith: 1, created_at: at, due_at: at + 2 * DAY });
    add("kid_requests", { code: `BUSYKID${i}`, parent_email: `parent${i}@example.test`, region: "FL", status: "parent_ticked", created_at: at, ticked_at: at });
    add("page_view_counts", { day: new Date((now - i * DAY) * 1000).toISOString().slice(0, 10), route: `/busy/${i % 30}`, views: i });
    add("policy_acceptances", { post_id: 3, user_id: user(i), version: 1, accepted_at: at });
    add("post_emoji_reactions", { post_id: 1, user_id: user(i), emoji: ["👍", "👏", "😮"][i % 3], created_at: at });
    add("poll_votes", { poll_id: 1, user_id: user(i), option_id: 1 + (i % 2), voted_at: at });
    // Features that keep their rows in the settings table.
    const setting = (key, value) => add("site_settings", { key, value: typeof value === "string" ? value : JSON.stringify(value), updated_at: at });
    setting(`dsa_report.${100 + i}`, { law: "copyright", goodFaith: true, at, postId: post(i) });
    setting(`canned_reply.${String(i).padStart(12, "0")}`, { title: `reply ${i % 40}`, body: `text ${i}`, uses: i % 7, createdAt: at, updatedAt: at });
    setting(`wiki.${post(i)}`, "1");
    add("client_errors_daily", { day: new Date((now - (i % 20) * DAY) * 1000).toISOString().slice(0, 10), route: "/", kind: "error", fingerprint: `busy${i}`, count: i });
  });
  sqlite.exec("COMMIT");
}
