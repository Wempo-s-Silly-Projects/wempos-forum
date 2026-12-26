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

// A forum where every optional feature has been used and every capped list
// is exactly full. Rules that read a feature's rows (or refuse one row too
// many) can only show once those rows exist. Thread 201 by alice wears
// everything at once, so moving, deleting or hiding it has a lot to tidy up.
import { createHash } from "node:crypto";
import { inserter } from "./fullness.js";
import { INVITE_CODES, uuid } from "./outcasts.js";

const DAY = 86400;
const HOUR = 3600;
const sha = (text) => createHash("sha256").update(text).digest("hex");
export const LADEN_THREAD = 201;
export const LADEN_POSTS = [201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211];

// The caps development declares; a list holds exactly this many.
const FULL = { sharedDrafts: 50, apiKeys: 5, siteLinks: 20, myLinks: 10, folders: 20, cannedReplies: 200, inviteCodes: 100, userFields: 20, passkeys: 10, reminders: 100, whispers: 50, groupMembers: 10, pendingEmoji: 5 };
const upTo = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

function seedThreads(add, at) {
  const post = (id, author, body, more = {}) => ({ id, author_id: author, body, visibility: "public", created_at: at(3 * DAY - id), last_activity_at: at(3 * DAY - id), board: "general", ...more });
  add("posts",
    post(201, 3, "alice's thread with everything on it", { pinned_at: at(DAY), edited_at: at(DAY), view_count: 77 }),
    post(202, 4, "bob's accepted answer @alice", { parent_id: 201, edited_at: at(HOUR) }),
    post(203, 11, "carol answers too", { parent_id: 201 }),
    post(204, 6, "kiddo answers as well", { parent_id: 201 }),
    post(206, 6, "kiddo asks for help", { board: "help" }),
    post(207, 2, "news by an admin", { board: "updates" }),
    post(208, 4, "bob's quiet thread"),
    post(205, 3, "alice's own reply, the best liked thing she wrote", { parent_id: 208 }),
    post(209, 4, "bob's suggestion with everything", { board: "suggestions", suggestion_status: "resolved", suggestion_decided_by: 2, suggestion_decided_at: at(DAY) }),
    post(210, 22, "the new member's second thread", { created_at: at(HOUR / 2), last_activity_at: at(HOUR / 2) }),
    post(211, 2, "a staff reply", { parent_id: 206 }));
}

// What features keep in the settings table, row for row as development
// writes them.
function seedFeatureRows(add, now, at) {
  const row = (key, value) => add("site_settings", { key, value: typeof value === "string" ? value : JSON.stringify(value), updated_at: at(DAY) });
  for (const [thread, answer, author, by] of [[201, 202, 4, 3], [206, 211, 2, 6]]) row(`solved.${thread}`, { answer, author, by, at: at(DAY) });
  for (const id of [201, 202, 209]) row(`post_notice.${id}`, { type: "custom", text: `note on ${id}`, at: at(DAY) });
  for (const id of [201, 206, 208]) {
    row(`published_page.${id}`, { slug: `page-${id}`, by: 1, at: at(DAY) });
    row(`published_slug.page-${id}`, String(id));
    row(`featured_link.${id}`, `https://example.com/${id}`);
  }
  for (const [id, author] of [[201, 3], [202, 4], [206, 6], [208, 4]]) row(`wiki.${id}`, { author, by: 1, at: at(DAY) });
  row("topic_timer.201.close", { at: now + DAY, setBy: 1, setAt: at(DAY) });
  row("topic_timer.206.close", { at: now, setBy: 1, setAt: at(DAY) });
  row("topic_timer.209.open", { at: now - 60, setBy: 2, setAt: at(DAY) });
  row("pin_until.201", String(now + DAY));
  row("pin_board_only.201", "1");
  row("pin_until.3", String(now));
  row("pin_cleared.4.201", String(at(HOUR)));
  row("unlisted.208", String(at(DAY)));
  for (const board of ["general", "help", "suggestions", "showcase", "updates", "polls"]) row(`board_template.${board}`, `template for ${board}`);
  for (const [from, to] of [["/old/201", { kind: "post", value: 201 }], ["/old/202", { kind: "post", value: 202 }], ["/old/hidden", { kind: "post", value: 4 }], ["/old/out", { kind: "url", value: "https://example.com/a" }], ["/old/path", { kind: "path", value: "/rules" }]]) row(`permalink.${from}`, to);
  for (const [word, value] of [["block.zorkone", ""], ["require_approval.zorktwo", ""], ["flag.zorkthree", ""], ["replace.zorkfour", "kindly"], ["link.zorkfive", "https://example.com/five"]]) row(`watched_word.${word}`, value);
  for (const [i, action] of ["block", "flag", "watch"].entries()) row(`screened_url.${action}.example`, { action, matches: i, lastMatchAt: i ? at(DAY) : null, createdAt: at(2 * DAY) });
  row("site_text.en.nav.home", "the front porch");
  row("site_text.es.nav.home", "el porche");
  row("banner.post_id", "201");
  row("composer_nudge.dominating_topic.201.3", "1");
  row("translate_off.4", String(at(DAY)));
  upTo(FULL.cannedReplies - 1, (i) => row(`canned_reply.${String(i).padStart(12, "0")}`, { title: `reply ${i}`, body: `text ${i}`, uses: i % 7, createdAt: at(DAY + i), updatedAt: at(DAY + i) }));
  // The five codes of lib/outcasts.js count too.
  upTo(FULL.inviteCodes - Object.keys(INVITE_CODES).length, (i) => row(`invite_code.${sha(`laden ${i}`)}`, { by: 1 + (i % 2), created: at(DAY + i), expires: now + DAY + i, left: 1 + (i % 5) }));
}

function seedAround(add, now, at) {
  for (const id of [201, 202, 206, 209]) {
    add("post_policies", { post_id: id, version: 2, created_by: 1, created_at: at(DAY), updated_at: at(HOUR) });
    add("policy_acceptances", { post_id: id, user_id: 4, version: 1, accepted_at: at(DAY) }, { post_id: id, user_id: 3, version: 2, accepted_at: at(HOUR) });
    add("post_assignments", { post_id: id, assignee_id: 2, assigned_by: 1, assigned_at: at(DAY) });
    add("post_translations", { post_id: id, source_lang: "en", target_lang: "de", body_hash: sha("old words"), body: "alte Worte", created_at: at(DAY) });
    add("post_edits", { post_id: id, editor_id: 1, body: "before the edit", edited_at: at(DAY) });
    add("bookmark_reminders", { user_id: 4, post_id: id, remind_at: now + HOUR, set_at: at(DAY) });
    add("post_votes", { post_id: id, user_id: 11, direction: 1, created_at: at(DAY) }, { post_id: id, user_id: 12, direction: -1, created_at: at(DAY) });
    add("attachments", { id: uuid(id), post_id: id, created_by: id === 201 ? 3 : 4, created_at: at(DAY), mime: "image/png", version: `attachv${id}`, status: "approved", hash: sha(`picture ${id}`), source_kind: "upload" });
    for (const user of [3, 4]) {
      add("bookmarks", { user_id: user, post_id: id, created_at: at(DAY) });
      add("thread_subscriptions", { user_id: user, post_id: id, created_at: at(DAY) });
    }
    for (const reporter of [9, 12]) add("reports", { id: id * 10 + (reporter % 9), post_id: id, reporter_id: reporter, reason: "please look", status: "open", created_at: at(HOUR) });
    add("report_claims", { report_id: id * 10, staff_id: 2, claimed_at: at(HOUR) });
    add("notifications", { user_id: 3, target_post_id: id === 202 ? 201 : id, reply_id: id === 202 ? 202 : null, created_at: at(HOUR), label: id === 202 ? null : "a row about this post" });
  }
  // Most liked: a reply for alice, so "your best post" and "its thread" differ.
  for (const user of [1, 2, 4, 5, 9, 12, 13, 22]) add("reactions", { post_id: 205, user_id: user, value: "like", created_at: at(HOUR) }, { post_id: 201, user_id: user, value: user % 2 ? "like" : "dislike", created_at: at(HOUR) });
  add("polls", { id: 20, post_id: 201, question: "everything?", created_at: at(DAY) });
  add("poll_options", { id: 41, poll_id: 20, label: "yes", position: 0 }, { id: 42, poll_id: 20, label: "no", position: 1 });
  add("poll_votes", { poll_id: 20, user_id: 4, option_id: 41, voted_at: at(HOUR) }, { poll_id: 20, user_id: 3, option_id: 42, voted_at: at(HOUR) });
  add("poll_deadlines", { post_id: 201, closes_at: now + DAY });
  for (const [i, tag] of [[201, 1], [201, 2], [206, 2]]) add("thread_tags", { post_id: i, tag_id: tag });
  for (const user of [4, 12]) add("thread_mutes", { user_id: user, post_id: 201, created_at: at(DAY) });
  add("thread_summaries", { post_id: 201, body: "it has everything", updated_by: 2, updated_at: at(DAY) });
  add("thread_locks", { post_id: 209, locked_by: 2, reason: null, locked_at: at(HOUR) }, { post_id: 208, locked_by: 1, reason: "bedtime", locked_at: at(HOUR) });
  add("thread_slowmode", { post_id: 201, seconds: 60, set_by: 2, set_at: at(DAY) });
  add("legal_holds", { id: 20, target_kind: "post", target_id: 207, created_by: 1, created_at: at(DAY) });
  add("mod_holds", { id: 20, target_kind: "reply", target_id: 203, target_field: null, holder_kind: "staff", holder_id: 2, created_at: at(DAY) }, { id: 21, target_kind: "post", target_id: 4, target_field: null, holder_kind: "case", holder_id: 2, created_at: at(DAY) });
  add("banned_ips", { ip_hash: sha("somewhere else"), ban_id: 1, created_at: at(DAY) });
  add("known_ips", { ip_hash: sha("alice's house"), user_id: 3, last_seen: at(HOUR) });
  add("user_drafts", { user_id: 3, draft_key: "reply:201", body: "half a reply", updated_at: at(HOUR) }, { user_id: 3, draft_key: "post", body: "half a post", updated_at: at(HOUR) });
  add("wemposclaude_replies", { source_kind: "post", source_id: 201, requester_id: 3, day: Math.floor(now / DAY) });
}

function seedFullLists(add, now, at) {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  upTo(FULL.sharedDrafts, (i) => add("shared_drafts", { id: i + 1, author_id: 1 + (i % 2), body: `shared draft ${i}`, board: i % 3 ? "general" : null, claimed_at: null, created_at: at(DAY + i), updated_at: at(DAY + i) }));
  upTo(FULL.apiKeys, (i) => add("api_keys", { user_id: 3, name: `key ${i}`, token_hash: sha(`key ${i}`), token_prefix: `wf_key${i}`, scopes: "whoami", created_at: at(DAY + i) }));
  upTo(FULL.siteLinks - 1, (i) => add("sidebar_links", { label: `link ${i}`, href: `/link-${i}`, position: i + 2, created_at: at(DAY) }));
  upTo(FULL.myLinks - 1, (i) => add("sidebar_links", { user_id: 3, label: `mine ${i}`, href: `/mine-${i}`, position: i + 2, created_at: at(DAY) }));
  upTo(FULL.folders - 1, (i) => add("bookmark_folders", { user_id: 3, name: `folder ${i}`, created_at: at(DAY + i) }));
  // Every mix of "on the profile", "members may edit it" and kind.
  upTo(FULL.userFields - 1, (i) => {
    const kind = ["text", "dropdown", "checkbox"][i % 3];
    add("user_fields", { id: i + 2, label: `field ${i}`, kind, options: kind === "dropdown" ? JSON.stringify(["cat", "dog"]) : "[]", show_on_profile: i % 2, editable: Math.floor(i / 2) % 2, position: 30 - i, created_at: at(DAY) });
    for (const user of [3, 4]) add("user_field_values", { user_id: user, field_id: i + 2, value: { text: `answer ${i}`, dropdown: i % 4 ? "cat" : "a lizard", checkbox: "yes" }[kind], updated_at: at(DAY) });
  });
  upTo(FULL.passkeys - 1, (i) => add("passkeys", { user_id: 3, credential_id: `bGFkZW4${i}`, public_key: png, counter: 0, transports: "[]", name: `key ${i}`, created_at: at(DAY + i) }));
  upTo(FULL.whispers, (i) => add("whispers", { root_id: 201, author_id: 2, body: `whisper ${i}`, created_at: at(DAY + i) }));
  upTo(FULL.pendingEmoji, (i) => add("community_emoji", { name: `waiting_${i}`, uploader_id: 3, mime: "image/png", data: png, hash: sha(`waiting ${i}`), status: "pending", version: `w${i}`, created_at: at(DAY + i) }));
  for (const user of [2, 5, 6, 9, 12, 13, 22]) add("dm_group_members", { group_id: 1, user_id: user, joined_at: at(DAY), unread: 0 });
  upTo(FULL.reminders, (i) => add("posts", { id: 1000 + i, author_id: 2, parent_id: 207, body: `filler ${i}`, visibility: "public", created_at: at(2 * DAY - i), last_activity_at: at(2 * DAY - i), board: "updates" }));
  upTo(FULL.reminders - 1, (i) => add("bookmark_reminders", { user_id: 3, post_id: 1000 + i, remind_at: now + DAY + i, set_at: at(DAY) }));
}

export function seedLaden(sqlite, log, now) {
  const add = inserter(sqlite, log);
  const at = (seconds) => Math.floor(now - seconds);
  sqlite.exec("BEGIN");
  seedThreads(add, at);
  seedFeatureRows(add, now, at);
  seedAround(add, now, at);
  seedFullLists(add, now, at);
  sqlite.exec("COMMIT");
}
