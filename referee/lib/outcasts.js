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

// The awkward company: rows made by, or pointing at, people and things a
// viewer must not see (banned, blocked, temp-banned, hidden, unlisted,
// revoked, rejected, closed, expired). Without them a list that forgets its
// filter still gives the right answer.
import { createHash } from "node:crypto";
import { GIF, inserter } from "./fullness.js";

const DAY = 86400;
const HOUR = 3600;
const sha = (text) => createHash("sha256").update(text).digest("hex");

// Ids of pictures, GIFs and group images are uuids; number n becomes one.
export const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const INVITE_CODES = { good: "referee-invite-good", lastUse: "referee-invite-last", spent: "referee-invite-spent", expired: "referee-invite-expired", byMember: "referee-invite-member" };
export const OUTCAST_POSTS = Array.from({ length: 22 }, (_, i) => 101 + i);
export const FIRST_NEW_POST = 123;

// Cast: 1 owner, 2 admin, 3 alice, 4 bob, 6 kid, 8 banned, 9 silenced,
// 11 carol (alice blocked her), 12 hidden profile, 17 ban just ended,
// 21 banned for a week.
const SHUNNED = [8, 11, 21];

function seedPosts(add, at, now) {
  const thread = (id, author, body, more = {}) => ({ id, author_id: author, body, visibility: "public", created_at: at(5 * DAY - id), last_activity_at: at(5 * DAY - id), board: "general", ...more });
  const reply = (id, author, parent, body, more = {}) => thread(id, author, body, { parent_id: parent, ...more });
  add("posts",
    thread(101, 3, "alice's unlisted thread"),
    reply(102, 4, 101, "bob replies on the unlisted thread @alice"),
    reply(103, 3, 5, "alice replies on the banned member's thread"),
    reply(104, 8, 1, "the banned member replies on alice's thread @alice"),
    reply(105, 4, 4, "bob replied before alice's thread was hidden"),
    reply(106, 3, 101, "alice replies on her unlisted thread"),
    thread(107, 1, "owner's poll, closed by hand"),
    thread(108, 4, "bob's poll that closes this very second"),
    thread(109, 3, "alice's poll with a day to go"),
    thread(110, 8, "poll by the banned member"),
    thread(111, 21, "thread by someone banned for a week"),
    thread(112, 17, "thread by someone whose ban just ended"),
    reply(113, 4, 1, "bob's reply, hidden by staff", { visibility: "hidden" }),
    thread(114, 3, "suggestion: no more mondays", { board: "suggestions", suggestion_status: "declined", suggestion_decided_by: 1, suggestion_decided_at: at(DAY) }),
    reply(115, 6, 1, "kid replies on alice's thread"),
    thread(116, 9, "thread by the silenced member"),
    reply(117, 3, 6, "alice replied to carol before blocking her"),
    thread(118, 11, "poll by carol"),
    thread(119, 4, "bob's unlisted suggestion", { board: "suggestions" }),
    reply(120, 21, 101, "a banned reply on an unlisted thread"),
    thread(121, 12, "help from a hidden profile", { board: "help" }),
    reply(122, 11, 109, "carol replies on alice's poll @alice"));
  const flag = (key, value = "1") => add("site_settings", { key, value, updated_at: at(DAY) });
  flag("unlisted.101", JSON.stringify({ by: 1, at: at(DAY) }));
  flag("unlisted.119", JSON.stringify({ by: 2, at: at(DAY) }));
  add("polls", { id: 2, post_id: 107, question: "closed?", created_at: at(4 * DAY), closed_at: at(DAY) }, { id: 3, post_id: 108, question: "closing?", created_at: at(4 * DAY) },
    { id: 4, post_id: 109, question: "still open?", created_at: at(4 * DAY) }, { id: 5, post_id: 110, question: "banned poll?", created_at: at(4 * DAY) }, { id: 6, post_id: 118, question: "carol's poll?", created_at: at(4 * DAY) });
  for (let poll = 2; poll <= 6; poll += 1) add("poll_options", { id: poll * 2 - 1, poll_id: poll, label: "yes", position: 0 }, { id: poll * 2, poll_id: poll, label: "no", position: 1 });
  add("poll_deadlines", { post_id: 108, closes_at: now }, { post_id: 109, closes_at: now + DAY });
  for (let poll = 1; poll <= 6; poll += 1) {
    for (const voter of [...SHUNNED.filter((id) => poll > 1 || id !== 11), 17]) add("poll_votes", { poll_id: poll, user_id: voter, option_id: poll * 2 - (voter % 2), voted_at: at(DAY) });
  }
}

function seedFootprints(add, at) {
  for (const id of [...SHUNNED, 12, 17]) {
    for (const post of [3, 14, 101, 109]) add("reactions", { post_id: post, user_id: id, value: id === 21 ? "dislike" : "like", created_at: at(DAY) });
    for (const post of [3, 109]) {
      add("post_emoji_reactions", { post_id: post, user_id: id, emoji: "🎉", created_at: at(DAY) });
      add("post_votes", { post_id: post, user_id: id, direction: 1, created_at: at(DAY) });
    }
    add("wall_posts", { owner_id: 3, author_id: id, body: `wall post by member ${id}`, created_at: at(DAY) }, { owner_id: id, author_id: 4, body: `bob on the wall of member ${id}`, created_at: at(DAY) });
    add("user_follows", { follower_id: id, followee_id: 3, created_at: at(DAY) }, { follower_id: 3, followee_id: id, created_at: at(DAY) }, { follower_id: id, followee_id: 4, created_at: at(DAY) });
    add("invites", { user_id: id, inviter_id: 3, created_at: at(80 * DAY) });
    add("user_status", { user_id: id, text: `status of ${id}`, emoji: "🌧️", expires_at: null, updated_at: at(DAY) });
    add("profile_pronouns", { user_id: id, pronouns: "they/them", updated_at: at(DAY) });
    add("profile_header_styles", { user_id: id, header_style: "stripes", updated_at: at(DAY) });
    add("user_field_values", { user_id: id, field_id: 1, value: `snack ${id}`, updated_at: at(DAY) });
    add("chat_messages", { user_id: id, created_at: at(HOUR / 2), body: `lobby line by member ${id} @alice` });
    add("notifications", { user_id: 3, created_at: at(HOUR), label: `You were mentioned by ${NAMES[id]} in chat` }, { user_id: 3, created_at: at(HOUR), label: `Your friend ${NAMES[id]} joined using your invite link` });
    add("policy_acceptances", { post_id: 3, user_id: id, version: 1, accepted_at: at(DAY) });
    if (id !== 11) add("presence", { user_id: id, last_seen: at(45), invisible: 0 });
  }
  add("profile_pins", { user_id: 4, post_id: 113, pinned_at: at(DAY) }, { user_id: 8, post_id: 5, pinned_at: at(DAY) }, { user_id: 11, post_id: 6, pinned_at: at(DAY) }, { user_id: 12, post_id: 9, pinned_at: at(DAY) });
  // alice's lists, pointing at every kind of post she may not open.
  for (const post of [4, 5, 6, 101, 102, 104, 111, 113, 119]) {
    add("bookmarks", { user_id: 3, post_id: post, created_at: at(DAY) }, { user_id: 4, post_id: post, created_at: at(DAY) });
    add("bookmark_folder_items", { folder_id: 1, post_id: post, added_at: at(DAY) });
    if (post !== 4) add("thread_tags", { post_id: post, tag_id: 1 });
    add("post_assignments", { post_id: post, assignee_id: 2, assigned_by: 1, assigned_at: at(DAY) });
  }
  add("thread_locks", { post_id: 101, locked_by: 1, reason: "quiet", locked_at: at(DAY) });
  add("notifications",
    { user_id: 3, target_post_id: 1, reply_id: 104, created_at: at(DAY) }, { user_id: 3, target_post_id: 101, reply_id: 102, created_at: at(DAY) }, { user_id: 3, target_post_id: 1, reply_id: 113, created_at: at(DAY) },
    { user_id: 3, target_post_id: 109, reply_id: 122, created_at: at(DAY), label: "You were mentioned by carol" },
    { user_id: 3, target_post_id: 1, created_at: at(HOUR), label: "a labelled row about your thread" }, { user_id: 3, target_post_id: 3, created_at: at(HOUR), label: "boardwatch:general" },
    { user_id: 4, target_post_id: 1, created_at: at(HOUR), label: "move:board:help" }, { user_id: 4, created_at: at(HOUR), label: "You were mentioned by alice in chat" });
}

const NAMES = { 8: "banned", 11: "carol", 12: "hidey", 17: "unbanned", 21: "outlaw" };

function seedConversations(add, at, image) {
  const talk = (id, a, b) => {
    add("dm_threads", { id, user_a: a, user_b: b, created_at: at(3 * DAY), unread_a: 1, unread_b: 1 });
    add("dm_messages", { thread_id: id, user_id: a, created_at: at(2 * DAY), body: `hello ${b} from ${a} :3` }, { thread_id: id, user_id: b, created_at: at(DAY), body: `hello ${a} from ${b} :3` });
  };
  [[3, 11], [3, 8], [3, 6], [4, 11], [3, 21], [3, 31], [3, 12]].forEach(([a, b], i) => talk(3 + i, a, b));
  add("dm_groups", { id: 2, creator_id: 4, name: "mixed company", created_at: at(3 * DAY) }, { id: 3, creator_id: 3, name: "alice and the bot", created_at: at(3 * DAY) });
  for (const user of [3, 4, 8, 11]) {
    add("dm_group_members", { group_id: 2, user_id: user, joined_at: at(3 * DAY), unread: 1 });
    add("dm_group_messages", { group_id: 2, user_id: user, created_at: at(2 * DAY), body: `group line by ${user} :3` });
  }
  for (const user of [3, 4, 32]) add("dm_group_members", { group_id: 3, user_id: user, joined_at: at(3 * DAY), unread: 0 });
  add("dm_images", { id: uuid(2), uploader_id: 8, group_id: 2, mime: "image/png", hash: sha("dmimage2"), created_at: at(DAY) });
  add("dm_image_chunks", { image_id: uuid(2), seq: 0, data: image });
  // The messages that show both seeded pictures: a build may serve a picture
  // only while its message is there.
  add("dm_messages", { thread_id: 1, user_id: 3, created_at: at(4 * DAY), body: `[img:${uuid(1)}]` });
  add("dm_group_messages", { group_id: 2, user_id: 8, created_at: at(DAY), body: `[img:${uuid(2)}]` });
}

function seedPictures(add, at, image) {
  const revoked = sha("revoked picture");
  add("revoked_attachment_hashes", { hash: revoked, revoked_at: at(DAY), revoked_by: 1 });
  add("ncii_hashes", { hash: sha("taken down"), created_at: at(DAY) });
  const picture = (n, post, by, status, hash = sha(`picture ${n}`)) => {
    add("attachments", { id: uuid(n), post_id: post, created_by: by, created_at: at(DAY), mime: "image/png", version: `attachv${n}`, status, hash, source_kind: "upload" });
    add("attachment_chunks", { attachment_id: uuid(n), kind: status === "approved" ? "approved" : "pending", seq: 0, data: image });
  };
  picture(5, 1, 3, "approved", revoked);
  picture(6, 1, 3, "rejected");
  picture(7, 4, 3, "approved");
  picture(8, 5, 8, "approved");
  picture(9, 101, 3, "pending");
  picture(10, 104, 8, "pending");
  picture(11, 6, 11, "approved");
  const gif = (n, by, status, hash = sha(`gif ${n}`)) => {
    add("gifs", { id: uuid(n), hash, uploader_id: by, mime: "image/gif", status, version: `gifv${n}`, use_count: n, created_at: at(DAY) });
    add("gif_chunks", { gif_id: uuid(n), seq: 0, data: GIF });
  };
  gif(3, 3, "approved", revoked);
  gif(4, 3, "rejected");
  gif(5, 8, "approved");
  gif(6, 11, "pending");
  add("community_emoji", { id: 3, name: "bannedblob", uploader_id: 8, mime: "image/png", data: image, hash: sha("emoji3"), status: "approved", version: "emojiv3", created_at: at(DAY) });
}

// What the nightly and every-minute jobs are there to tidy.
function seedLeftovers(add, at, now) {
  const day = (seconds) => new Date(at(seconds) * 1000).toISOString().slice(0, 10);
  for (const age of [89, 90, 91, 200]) add("client_errors_daily", { day: day(age * DAY), route: "home", kind: "window-error", fingerprint: `old${age}`, count: 1 });
  for (const age of [1, 2, 3]) add("email_sends", { user_id: 3, kind: "reset", created_at: at(age * DAY) });
  add("email_tokens", { token_hash: sha("old mail"), user_id: 4, purpose: "reset", created_at: at(3 * DAY), expires_at: at(2 * DAY) });
  for (const [i, age] of [13, 14, 15].entries()) add("kid_requests", { id: 10 + i, code: `KIDOLD${age}`, parent_email: `old${age}@example.test`, region: "FL", status: "waiting", public_posts_ok: 0, dms_ok: 0, created_at: at(age * DAY) });
  for (const [i, age] of [364, 366].entries()) add("ncii_requests", { id: 10 + i, status: "removed", locations: "https://wempos-forum.com/post/2", details: "old one", acting_for: "self", good_faith: 1, signature: "Old Person", contact: "old@example.test", created_at: at((age + 1) * DAY), due_at: at(age * DAY), decided_at: at(age * DAY), decided_by: 1 });
  for (const [post, wait] of [[1, -60], [10, 0], [16, 60], [4, -60], [101, -60]]) add("bookmark_reminders", { user_id: 4, post_id: post, remind_at: now + wait, set_at: at(DAY) });
  for (const user of [3, 4, 8, 2]) add("automod_profile_edits", { user_id: user, created_at: at(user * HOUR) });
  add("dm_reports", { id: 2, thread_id: 3, reporter_id: 11, reason: "blocked but reported", status: "open", created_at: at(HOUR) });
  add("reports", { post_id: 104, reporter_id: 4, reason: "banned reply", status: "open", created_at: at(HOUR) }, { post_id: 113, reporter_id: 3, reason: "hidden already", status: "actioned", created_at: at(HOUR), resolved_at: at(60), resolved_by: 1 });
  const code = (text, by, left, expires) => add("site_settings", { key: `invite_code.${sha(text)}`, value: JSON.stringify({ left, expires, by }), updated_at: at(DAY) });
  code(INVITE_CODES.good, 1, 3, now + DAY);
  code(INVITE_CODES.lastUse, 2, 1, now + 1);
  code(INVITE_CODES.spent, 1, 0, now + DAY);
  code(INVITE_CODES.expired, 1, 3, now);
  code(INVITE_CODES.byMember, 4, 3, now + DAY);
}

export function seedOutcasts(sqlite, log, now, image) {
  const add = inserter(sqlite, log);
  const at = (seconds) => Math.floor(now - seconds);
  for (const [id, name] of [[31, "WempoGPT"], [32, "WemposClaude"]]) {
    add("users", { id, username: name, username_key: name.toLowerCase(), password_salt: "0".repeat(32), password_hash: "0".repeat(64), role: "member", created_at: at(90 * DAY), bio: "a bot" });
    add("member_facts", { user_id: id, country: "US", region: "FL", age_bracket: "18+", updated_at: at(DAY) });
  }
  seedPosts(add, at, now);
  seedFootprints(add, at);
  seedConversations(add, at, image);
  seedPictures(add, at, image);
  seedLeftovers(add, at, now);
  add("parental_consents", { request_code: "KIDOLDEST", user_id: 6, method: "signed_form", public_posts_ok: 1, dms_ok: 0, reviewer_id: 1, consented_at: at(30 * DAY) });
  add("kid_limit_log", { user_id: 6, change: "dms-off", changed_by: "parent", created_at: at(20 * DAY) }, { user_id: 6, change: "public-on", changed_by: "owner", created_at: at(10 * DAY) });
}
