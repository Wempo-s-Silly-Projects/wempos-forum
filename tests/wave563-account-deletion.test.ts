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

// v5.63 regression: deleting an account through POST /api/me/delete removes
// every row that names the member, across every table with a users FK, and
// leaves no orphan (PRAGMA foreign_key_check is empty). The completeness pin
// fails when a future migration adds a users-FK table this test does not seed,
// so new tables must join the sweep.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";

const ROOT = new URL("../", import.meta.url);

type Posts = { alice: number; bob: number; bob2: number; replyInAlice: number; aliceReply: number };
type SeedCtx = { a: number; b: number; p: Posts; t: number };
type Seed = (ctx: SeedCtx) => [string, SQLInputValue[]];
type FkColumn = { table: string; column: string; onDelete: unknown };
const json = async (res: Response) => await res.json<{ deleted: boolean }>();

// One INSERT per users-FK table; `a` is the member being deleted, `b` a
// bystander. Every users column that can hold `a` does.
const SEEDS: Record<string, Seed | null> = {
  removal_responders: ({ a, t }) => [`INSERT INTO removal_responders (user_id, alert_email, added_by, created_at) VALUES (?, 'x@example.com', ?, ?)`, [a, a, t]],
  removal_alerts: ({ a, t }) => [`INSERT INTO ncii_requests (id, locations, acting_for, good_faith, created_at, due_at, acked_by) VALUES (77, 'x', 'self', 1, ?, ?, ?);
     INSERT INTO removal_alerts (request_id, step, user_id, channel, ok, created_at) VALUES (77, 0, ?, 'email', 1, ?)`, [t, t, a, a, t]],
  sessions: null, // forgeSession seeds it
  bans: ({ a, b, t }) => [`INSERT INTO bans (user_id, reason, created_at, created_by, revoked_by) VALUES (?, 'r', ?, ?, ?)`, [b, t, a, a]],
  post_archive: ({ a, t }) => [`INSERT INTO post_archive (original_post_id, author_id, author_name, body, created_at, deleted_at, deleted_because, deleted_by_user_id) VALUES (999, ?, 'alice', 'x', ?, ?, 'post-delete', ?)`, [a, t, t, a]],
  profile_reports: ({ a, b, t }) => [`INSERT INTO profile_reports (profile_user_id, reporter_id, reason, created_at) VALUES (?, ?, 'r', ?), (?, ?, 'r', ?)`, [a, b, t, b, a, t]],
  revoked_attachment_hashes: ({ a, t }) => [`INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES ('h1', ?, ?)`, [t, a]],
  gifs: ({ a, t }) => [`INSERT INTO gifs (id, hash, uploader_id, mime, version, created_at) VALUES ('g1', 'h', ?, 'image/gif', 'v', ?)`, [a, t]],
  // Avatar bytes in R2 (0145): the ledger row goes with the account and its key is queued for deletion.
  r2_avatar_objects: ({ a, t }) => [`INSERT INTO r2_avatar_objects (user_id, version, size, sha256, stored_at) VALUES (?, 'v1', 1, ?, ?)`, [a, "a".repeat(64), t]],
  presence: ({ a, t }) => [`INSERT INTO presence (user_id, last_seen) VALUES (?, ?)`, [a, t]],
  chat_messages: ({ a, t }) => [`INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, 'hi', ?)`, [a, t]],
  dm_threads: ({ a, b, t }) => [`INSERT INTO dm_threads (id, user_a, user_b, created_at) VALUES (1, ?, ?, ?)`, [Math.min(a, b), Math.max(a, b), t]],
  dm_messages: ({ a, b, t }) => [`INSERT INTO dm_messages (id, thread_id, user_id, body, created_at) VALUES (1, 1, ?, 'hi', ?), (2, 1, ?, 'yo', ?)`, [a, t, b, t]],
  wall_posts: ({ a, b, t }) => [`INSERT INTO wall_posts (owner_id, author_id, body, created_at) VALUES (?, ?, 'w', ?), (?, ?, 'w', ?)`, [a, b, t, b, a, t]],
  posts: null, // seeded in seedEverything
  reactions: ({ a, p, t }) => [`INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?)`, [p.bob, a, t]],
  reports: ({ a, b, p, t }) => [`INSERT INTO reports (post_id, reporter_id, reason, created_at, resolved_by) VALUES (?, ?, 'r', ?, NULL), (?, ?, 'r', ?, ?)`, [p.bob, a, t, p.bob2, b, t, a]],
  // alice edited her own post and bob's wiki post: bob's history has to stay.
  post_edits: ({ a, p, t }) => [`INSERT INTO post_edits (post_id, editor_id, body, edited_at) VALUES (?, ?, 'old', ?), (?, ?, 'bob before', ?)`, [p.alice, a, t, p.bob, a, t]],
  thread_subscriptions: ({ a, p, t }) => [`INSERT INTO thread_subscriptions (user_id, post_id, created_at) VALUES (?, ?, ?)`, [a, p.bob, t]],
  bookmarks: ({ a, p, t }) => [`INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)`, [a, p.bob, t]],
  attachments: ({ a, p, t }) => [`INSERT INTO attachments (id, post_id, created_by, created_at, mime, version) VALUES ('at1', ?, ?, ?, 'image/png', 'v')`, [p.alice, a, t]],
  poll_votes: ({ a, p, t }) => [
    `INSERT INTO polls (id, post_id, question, created_at) VALUES (1, ?, 'q', ?);
     INSERT INTO poll_options (id, poll_id, label, position) VALUES (1, 1, 'o', 0);
     INSERT INTO poll_votes (poll_id, user_id, option_id, voted_at) VALUES (1, ?, 1, ?)`, [p.bob, t, a, t]],
  totp_challenges: ({ a, t }) => [`INSERT INTO totp_challenges (token_hash, user_id, created_at, expires_at) VALUES ('tc', ?, ?, ?)`, [a, t, t + 60]],
  notifications: ({ a, p, t }) => [`INSERT INTO notifications (user_id, target_post_id, created_at) VALUES (?, ?, ?)`, [a, p.bob, t]],
  blocks: ({ a, b, t }) => [`INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?), (?, ?, ?)`, [a, b, t, b, a, t]],
  totp_backup_codes: ({ a, t }) => [`INSERT INTO totp_backup_codes (user_id, code_hash, created_at) VALUES (?, 'c', ?)`, [a, t]],
  gc_fleet_boosts: ({ a, p, t }) => [`INSERT INTO gc_fleet_boosts (forum_post_id, author_id, thread_title, thread_excerpt, created_at) VALUES (?, ?, 't', 'e', ?)`, [p.alice, a, t]],
  dm_groups: ({ a, t }) => [`INSERT INTO dm_groups (id, creator_id, name, created_at) VALUES (1, ?, 'g', ?)`, [a, t]],
  dm_group_members: ({ a, b, t }) => [`INSERT INTO dm_group_members (group_id, user_id, joined_at) VALUES (1, ?, ?), (1, ?, ?)`, [a, t, b, t]],
  // Moderation v4: a case on bob opened (and overturned) by alice, and its mod-log row.
  mod_cases: ({ a, b, t }) => [`INSERT INTO mod_cases (id, public_id, user_id, created_by, source, outcome, points, status, created_at, overturned_by) VALUES (1, 'ABCDEF0123', ?, ?, 'staff', 'warning', 1, 'overturned', ?, ?), (2, 'ABCDEF0124', ?, NULL, 'automod', 'warning', 1, 'active', ?, NULL)`, [b, a, t, a, a, t]],
  mod_case_events: ({ a, t }) => [`INSERT INTO mod_case_events (case_id, actor_id, actor_kind, action, created_at) VALUES (1, ?, 'staff', 'open', ?)`, [a, t]],
  dm_group_messages: ({ a, t }) => [`INSERT INTO dm_group_messages (group_id, user_id, body, created_at) VALUES (1, ?, 'hi', ?)`, [a, t]],
  dm_images: ({ a, t }) => [`INSERT INTO dm_images (id, uploader_id, group_id, mime, hash, created_at) VALUES ('di', ?, 1, 'image/png', 'h', ?)`, [a, t]],
  automod_actions: ({ a, t }) => [`INSERT INTO automod_actions (action, target_type, target_id, target_user_id, reason, created_at) VALUES ('report', 'post', 1, ?, 'r', ?)`, [a, t]],
  dm_reports: ({ a, t }) => [`INSERT INTO dm_reports (thread_id, reporter_id, reason, created_at) VALUES (1, ?, 'r', ?)`, [a, t]],
  automod_profile_edits: ({ a, t }) => [`INSERT INTO automod_profile_edits (user_id, created_at) VALUES (?, ?)`, [a, t]],
  totp_algorithms: ({ a, t }) => [`INSERT INTO totp_algorithms (user_id, algorithm, created_at) VALUES (?, 'SHA256', ?)`, [a, t]],
  // Batch F (migration 0081).
  totp_used_steps: ({ a }) => [`INSERT INTO totp_used_steps (user_id, last_step) VALUES (?, 1)`, [a]],
  chat_link_codes: ({ a, t }) => [`INSERT INTO chat_link_codes (code_hash, state_hash, user_id, expires_at) VALUES (?, ?, ?, ?)`, ["c".repeat(64), "s".repeat(64), a, t + 60]],
  // Sign-up consent record (migration 0107), gone with the account.
  member_facts: ({ a, t }) => [`INSERT OR REPLACE INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', 'NY', '16-17', ?)`, [a, t]],
  // Phone notifications (migration 0134), gone with the account.
  push_subscriptions: ({ a, t }) => [`INSERT OR IGNORE INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES ('push-session', ?, 'c', ?, ?); INSERT INTO push_subscriptions (user_id, session_hash, endpoint, p256dh, auth, label, created_at) VALUES (?, 'push-session', 'https://fcm.googleapis.com/fcm/send/x', 'k', 'a', 'phone', ?)`, [a, t, t + 60, a, t]],
  push_prefs: ({ a, t }) => [`INSERT INTO push_prefs (user_id, updated_at) VALUES (?, ?)`, [a, t]],
  signup_consents: ({ a, t }) => [`INSERT INTO signup_consents (user_id, country, detected_country, mode, items, notice_version, created_at) VALUES (?, 'KR', 'KR', 'itemized', 'terms,privacy,overseas', '2026-12-17', ?)`, [a, t]],
  // Optional recovery email (migration 0128), gone with the account.
  kid_tokens: ({ a, t }) => [`INSERT INTO kid_tokens (token_hash, purpose, user_id, created_at, expires_at) VALUES (?, 'parent', ?, ?, ?)`, ["k".repeat(64), a, t, t + 60]],
  kid_accounts: ({ a, t }) => [`INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'peb1.x', ?, ?)`, [a, t, t]],
  // Community import (migration 0140): a placeholder account's map row, gone with the account.
  import_members: ({ a, t }) => [`INSERT INTO import_jobs (source, created_at, updated_at) VALUES ('discord', ?, ?); INSERT INTO import_members (job_id, source_id, user_id) SELECT MAX(id), 'old-1', ? FROM import_jobs`, [t, t, a]],
  kid_limit_log: ({ a, t }) => [`INSERT INTO kid_limit_log (user_id, change, changed_by, created_at) VALUES (?, 'dms_off', 'parent', ?)`, [a, t]],
  account_emails: ({ a, t }) => [`INSERT INTO account_emails (user_id, email, consent_version, verified_at, created_at) VALUES (?, 'a@example.com', '2026-12-20', ?, ?)`, [a, t, t]],
  email_tokens: ({ a, t }) => [`INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'reset', ?, ?)`, ["e".repeat(64), a, t, t + 60]],
  email_sends: ({ a, t }) => [`INSERT INTO email_sends (user_id, kind, created_at) VALUES (?, 'reset', ?)`, [a, t]],
  passkeys: ({ a, t }) => [`INSERT INTO passkeys (user_id, credential_id, public_key, name, created_at) VALUES (?, 'cred', 'pk', 'n', ?)`, [a, t]],
  webauthn_challenges: ({ a, t }) => [`INSERT INTO webauthn_challenges (challenge_hash, purpose, session_hash, user_id, expires_at) VALUES ('ch', 'register', 's', ?, ?)`, [a, t]],
  profile_pronouns: ({ a, t }) => [`INSERT INTO profile_pronouns (user_id, pronouns, updated_at) VALUES (?, 'she/her', ?)`, [a, t]],
  profile_header_styles: ({ a, t }) => [`INSERT INTO profile_header_styles (user_id, header_style, updated_at) VALUES (?, 'dots', ?)`, [a, t]],
  invites: ({ a, b, t }) => [`INSERT INTO invites (user_id, inviter_id, created_at) VALUES (?, ?, ?)`, [b, a, t]],
  featured_posts: ({ a, p, t }) => [`INSERT INTO featured_posts (post_id, picked_by, picked_at) VALUES (?, ?, ?)`, [p.bob, a, t]],
  staff_pick_log: ({ a, p, t }) => [`INSERT INTO staff_pick_log (post_id, actor_id, action, created_at) VALUES (?, ?, 'pick', ?)`, [p.bob, a, t]],
  profile_pins: ({ a, p, t }) => [`INSERT INTO profile_pins (user_id, post_id, pinned_at) VALUES (?, ?, ?)`, [a, p.alice, t]],
  user_status: ({ a, t }) => [`INSERT INTO user_status (user_id, text, updated_at) VALUES (?, 'busy', ?)`, [a, t]],
  bookmark_folders: ({ a, t }) => [`INSERT INTO bookmark_folders (user_id, name, created_at) VALUES (?, 'f', ?)`, [a, t]],
  user_follows: ({ a, b, t }) => [`INSERT INTO user_follows (follower_id, followee_id, created_at) VALUES (?, ?, ?), (?, ?, ?)`, [a, b, t, b, a, t]],
  notification_prefs: ({ a, t }) => [`INSERT INTO notification_prefs (user_id, muted, updated_at) VALUES (?, '', ?)`, [a, t]],
  member_notes: ({ a, b, t }) => [`INSERT INTO member_notes (member_id, author_id, body, created_at) VALUES (?, ?, 'n', ?), (?, ?, 'n', ?)`, [a, b, t, b, a, t]],
  report_claims: ({ a, t }) => [`INSERT INTO report_claims (report_id, staff_id, claimed_at) VALUES ((SELECT MAX(id) FROM reports), ?, ?)`, [a, t]],
  thread_slowmode: ({ a, p, t }) => [`INSERT INTO thread_slowmode (post_id, seconds, set_by, set_at) VALUES (?, 60, ?, ?)`, [p.bob, a, t]],
  dm_message_reactions: ({ a, t }) => [`INSERT INTO dm_message_reactions (message_id, user_id, emoji, created_at) VALUES (2, ?, 'like', ?)`, [a, t]],
  forum_tags: ({ a, t }) => [`INSERT INTO forum_tags (slug, label, created_by, created_at) VALUES ('t', 'T', ?, ?)`, [a, t]],
  thread_mutes: ({ a, p, t }) => [`INSERT INTO thread_mutes (user_id, post_id, created_at) VALUES (?, ?, ?)`, [a, p.bob, t]],
  private_notes: ({ a, b, t }) => [`INSERT INTO private_notes (owner_id, subject_id, body, updated_at) VALUES (?, ?, 'n', ?), (?, ?, 'n', ?)`, [a, b, t, b, a, t]],
  saved_searches: ({ a, t }) => [`INSERT INTO saved_searches (owner_id, name, q, created_at) VALUES (?, 's', 'q', ?)`, [a, t]],
  thread_summaries: ({ a, p, t }) => [`INSERT INTO thread_summaries (post_id, body, updated_by, updated_at) VALUES (?, 'sum', ?, ?)`, [p.bob, a, t]],
  // The translate module (0096): alice wrote 901 and reviewed bob's 900.
  translate_suggestions: ({ a, b }) => [`INSERT INTO translate_suggestions (id, locale, msg_key, source_hash, value, user_id, status, reviewer_id, created_day) VALUES (900, 'fr', 'translate.nav', ?, 'Traduire', ?, 'rejected', ?, 1), (901, 'fr', 'translate.title', ?, 'Aider', ?, 'pending', NULL, 1)`, ["0".repeat(64), b, a, "0".repeat(64), a]],
  translate_votes: ({ a }) => [`INSERT INTO translate_votes (suggestion_id, user_id) VALUES (900, ?)`, [a]],
  thread_locks: ({ a, p, t }) => [`INSERT INTO thread_locks (post_id, locked_by, locked_at) VALUES (?, ?, ?)`, [p.bob2, a, t]],
  // The mention-only AI module (0099): alice invited WempoGPT in a private conversation.
  ai_dm_replies: ({ a }) => [`INSERT INTO ai_dm_replies (source_kind, source_id, agent_key, requester_id, day) VALUES ('chat', 1, 'wempogpt', ?, 1)`, [a]],
  // The wemposclaude module (0097): alice tagged the bot on bob's root.
  wemposclaude_replies: ({ a, p }) => [`INSERT INTO wemposclaude_replies (source_kind, source_id, requester_id, day) VALUES ('post', ?, ?, 1)`, [p.bob, a]],
  clef_sorts: ({ a, p, t }) => [`INSERT INTO clef_sorts (source_kind, source_id, author_id, day, verdict, fine, spam, abuse, created_at) VALUES ('post', ?, ?, 1, 'fine', 0.98, 0.01, 0.01, ?)`, [p.alice, a, t]],
  // The discourse-reactions module (0109): alice reacted to bob's root.
  post_emoji_reactions: ({ a, p, t }) => [`INSERT INTO post_emoji_reactions (post_id, user_id, emoji, created_at) VALUES (?, ?, '🎉', ?)`, [p.bob, a, t]],
  bookmark_reminders: ({ a, p, t }) => [`INSERT INTO bookmark_reminders (user_id, post_id, remind_at, set_at) VALUES (?, ?, ?, ?)`, [a, p.bob, t + 3600, t]],
  post_votes: ({ a, p, t }) => [`INSERT INTO post_votes (post_id, user_id, direction, created_at) VALUES (?, ?, ?, ?)`, [p.bob, a, 1, t]],
  user_approvals: ({ a, t }) => [`INSERT INTO user_approvals (user_id, status, created_at) VALUES (?, ?, ?)`, [a, 'approved', t]],
  user_drafts: ({ a, t }) => [`INSERT INTO user_drafts (user_id, draft_key, body, updated_at) VALUES (?, ?, ?, ?)`, [a, 'reply:1', 'unsent', t]],
  user_field_values: ({ a, t }) => [
    `INSERT INTO user_fields (id, label, kind, created_at) VALUES (1, 'pets', 'text', ?);
     INSERT INTO user_field_values (user_id, field_id, value, updated_at) VALUES (?, 1, 'a cat', ?)`, [t, a, t]],
  // The discourse-policy module (0118): alice made bob's root a policy and accepted it.
  post_policies: ({ a, p, t }) => [`INSERT INTO post_policies (post_id, version, created_by, created_at, updated_at) VALUES (?, 1, ?, ?, ?)`, [p.bob, a, t, t]],
  policy_acceptances: ({ a, p, t }) => [`INSERT INTO policy_acceptances (post_id, user_id, version, accepted_at) VALUES (?, ?, 1, ?)`, [p.bob, a, t]],
  // The category-notification-levels module (0119): alice muted the help board.
  // The shared-drafts module (0121): alice wrote a draft (author goes NULL, the draft stays).
  // The user-api-keys module (0122): alice made a key (it goes with her account).
  api_keys: ({ a, t }) => [`INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (?, 'k', '0000000000000000000000000000000000000000000000000000000000000000', 'abcdefgh', 'whoami', ?)`, [a, t]],
  user_silences: ({ a, t }) => [`INSERT INTO user_silences (user_id, reason, created_by, created_at, expires_at) VALUES (?, 'r', ?, ?, ?)`, [a, a, t, t + 3600]],
  mod_staff_events: ({ a, t }) => [`INSERT INTO mod_staff_events (actor_id, action, reason, created_at) VALUES (?, 'silence', 'r', ?)`, [a, t]],
  whispers: ({ a, t }) => [`INSERT INTO whispers (root_id, author_id, body, created_at) VALUES ((SELECT id FROM posts LIMIT 1), ?, 'w', ?)`, [a, t]],
  shared_drafts: ({ a, t }) => [`INSERT INTO shared_drafts (author_id, body, board, created_at, updated_at) VALUES (?, 'draft', NULL, ?, ?)`, [a, t, t]],
  sidebar_links: ({ a, t }) => [`INSERT INTO sidebar_links (user_id, label, href, position, created_at) VALUES (?, 'mine', '/c/general', 1, ?)`, [a, t]],
  board_watches: ({ a, t }) => [`INSERT INTO board_watches (user_id, board, level, updated_at) VALUES (?, 'help', 'mute', ?)`, [a, t]],
  post_assignments: ({ a, p, t }) => [`INSERT INTO post_assignments (post_id, assignee_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)`, [p.bob, a, a, t]],
  post_assignment_events: ({ a, p, t }) => [`INSERT INTO post_assignment_events (post_id, actor_id, assignee_id, action, created_at) VALUES (?, ?, ?, ?, ?)`, [p.bob, a, a, 'assign', t]],
  // Community emoji (0127): alice uploaded one and approved bob's (uploader/decider go NULL, the emoji stays).
  community_emoji: ({ a, b, t }) => [`INSERT INTO community_emoji (name, uploader_id, mime, data, hash, status, version, created_at, decided_by, decided_at) VALUES ('alice_e', ?, 'image/png', x'00', 'h1', 'approved', 'v', ?, ?, ?), ('bob_e', ?, 'image/png', x'00', 'h2', 'approved', 'v', ?, ?, ?)`, [a, t, b, t, b, t, a, t]],
  post_approvals: ({ a, p, t }) => [`INSERT INTO post_approvals (post_id, status, created_at, decided_by, decided_at) VALUES (?, ?, ?, ?, ?)`, [p.bob, 'approved', t, a, t]],
  // TAKE IT DOWN (0129): alice decided a request and placed a hold (decider/placer go NULL, the records stay).
  // The hold names a post nobody deletes here, so its trigger never blocks this sweep.
  ncii_requests: ({ a, t }) => [`INSERT INTO ncii_requests (status, locations, acting_for, good_faith, created_at, due_at, decided_at, decided_by) VALUES ('declined', '/posts/1', 'self', 1, ?, ?, ?, ?)`, [t, t, t, a]],
  // Fediverse (0240): alice opted out (goes with her account), blocked a server and
  // approved an outside post (blocker/decider go NULL, the records stay).
  fedi_member_prefs: ({ a, t }) => [`INSERT INTO fedi_member_prefs (user_id, opt_out, updated_at) VALUES (?, 1, ?)`, [a, t]],
  fedi_blocks: ({ a, t }) => [`INSERT INTO fedi_blocks (kind, value, created_by, created_at) VALUES ('domain', 'spam.example', ?, ?)`, [a, t]],
  fedi_remote_posts: ({ a, t }) => [`INSERT INTO fedi_remote_posts (ap_id, actor_id, domain, board, text, status, created_at, decided_by) VALUES ('https://remote.example/p/1', 'https://remote.example/u/x', 'remote.example', 'general', 'hi', 'visible', ?, ?)`, [t, a]],
  legal_holds: ({ a, t }) => [`INSERT INTO legal_holds (target_kind, target_id, created_by, created_at) VALUES ('post', 999999, ?, ?)`, [a, t]],
};

function usersFkColumns(sqlite: DatabaseSync): FkColumn[] {
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => String(row.name));
  const out: FkColumn[] = [];
  for (const table of tables) {
    for (const fk of sqlite.prepare(`PRAGMA foreign_key_list("${table}")`).all()) {
      if (fk.table === "users") out.push({ table, column: String(fk.from), onDelete: fk.on_delete });
    }
  }
  return out;
}

const count = (sqlite: DatabaseSync, table: string, column: string, id: number) =>
  Number(sqlite.prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE "${column}" = ?`).get(id)?.n);

function runSeed(sqlite: DatabaseSync, sql: string, params: SQLInputValue[]) {
  const statements = sql.split(";").map((part) => part.trim()).filter(Boolean);
  let offset = 0;
  for (const statement of statements) {
    const binds = (statement.match(/\?/g) || []).length;
    sqlite.prepare(statement).run(...params.slice(offset, offset + binds));
    offset += binds;
  }
}

async function seedEverything(env: TestEnv) {
  const sqlite = env.__sqlite;
  const a = await seedUser(sqlite, { username: "alice" });
  const b = await seedUser(sqlite, { username: "bobby" });
  const session = forgeSession(sqlite, a);
  const alice = seedPost(sqlite, { authorId: a, body: "alice root" });
  const bob = seedPost(sqlite, { authorId: b, body: "bob root" });
  const bob2 = seedPost(sqlite, { authorId: b, body: "bob second root" });
  const p: Posts = {
    alice,
    bob,
    bob2,
    replyInAlice: seedPost(sqlite, { authorId: b, body: "bob reply in alice thread", parentId: alice }),
    aliceReply: seedPost(sqlite, { authorId: a, body: "alice reply in bob thread", parentId: bob }),
  };
  const t = now();
  for (const seed of Object.values(SEEDS)) {
    if (seed) runSeed(sqlite, ...seed({ a, b, p, t }));
  }
  return { a, b, p, session };
}

test("every users-FK table is seeded by this sweep (a new table must join it)", () => {
  const env = makeEnv();
  const tables = new Set(usersFkColumns(env.__sqlite).map((fk) => fk.table));
  assert.deepEqual([...tables].sort(), Object.keys(SEEDS).sort());
});

test("the seeded member holds a row in every users-FK table before deletion", async () => {
  const env = makeEnv();
  const { a } = await seedEverything(env);
  const fks = usersFkColumns(env.__sqlite);
  for (const table of new Set(fks.map((fk) => fk.table))) {
    const held = fks.filter((fk) => fk.table === table).some((fk) => count(env.__sqlite, table, fk.column, a) > 0);
    assert.ok(held, `${table} has no row naming the member`);
  }
});

test("POST /api/me/delete wipes the member from every users-FK table and leaves no orphan", async () => {
  const env = makeEnv();
  const { a, b, p, session } = await seedEverything(env);
  const response = await call(env, "/api/me/delete", { method: "POST", body: {}, session });
  assert.equal(response.status, 200);
  assert.deepEqual(await json(response), { deleted: true });
  const sqlite = env.__sqlite;
  const rows = (sql: string, ...params: SQLInputValue[]) => Number(sqlite.prepare(sql).get(...params)?.n);
  assert.equal(rows("SELECT COUNT(*) AS n FROM users WHERE id = ?", a), 0);
  for (const { table, column } of usersFkColumns(sqlite)) {
    assert.equal(count(sqlite, table, column, a), 0, `${table}.${column} still names the deleted member`);
  }
  assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  // The bystander and their own root threads survive; the bystander's reply
  // inside the member's thread goes with that thread, and no copy is kept.
  assert.equal(rows("SELECT COUNT(*) AS n FROM users WHERE id = ?", b), 1);
  assert.equal(rows("SELECT COUNT(*) AS n FROM posts WHERE id IN (?, ?)", p.bob, p.bob2), 2);
  assert.equal(rows("SELECT COUNT(*) AS n FROM posts WHERE id = ?", p.replyInAlice), 0);
  assert.equal(rows("SELECT COUNT(*) AS n FROM post_archive WHERE original_post_id = ?", p.replyInAlice), 0);
  // The edit alice made to bob's post stays in his history, under his name.
  assert.deepEqual({ ...sqlite.prepare("SELECT post_id, editor_id, body FROM post_edits").get() }, { post_id: p.bob, editor_id: b, body: "bob before" });
  assert.equal(rows("SELECT COUNT(*) AS n FROM post_edits"), 1);
  assert.equal(rows("SELECT COUNT(*) AS n FROM dm_messages WHERE id = 2"), 0); // the DM thread cascaded
  assert.equal(rows("SELECT COUNT(*) AS n FROM dm_groups WHERE id = 1"), 1); // creator SET NULL keeps the group
});

test("migration 0076 is CREATE-only and adds just the two FK-target stubs", () => {
  const sql = readFileSync(new URL("migrations/0076_gc_fk_targets.sql", ROOT), "utf8").replace(/--.*$/gm, "");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS gc_channels \(\s*id INTEGER PRIMARY KEY\s*\)/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS gc_messages \(\s*id INTEGER PRIMARY KEY\s*\)/);
  assert.doesNotMatch(sql, /\b(ALTER|DROP|INSERT|UPDATE|DELETE|REPLACE|RENAME)\b/i);
  assert.equal((sql.match(/CREATE TABLE/g) || []).length, 2);
});
