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

// The seeded world every build is judged in: one cast of viewers (one per
// viewer kind in the brief), a small forum of posts, replies, DMs, reports
// and pair states, written by SQL into development's schema. The referee
// builds the database files once ("templates") and every build under test
// gets byte-identical copies, so the second build never seeds anything.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { applyMigrations, openDatabase } from "./d1.js";
import { EPOCH_MS, installDeterminism, resetDeterminism } from "./determinism.js";

export const NOW = Math.floor(EPOCH_MS / 1000);
const DAY = 86400;
export const PEPPER = "referee-pepper-0123456789abcdef0123456789abcdef";
export const PASSWORD = "referee correct horse battery";
export const RELAY_TOKEN = "referee-relay-token-0123456789abcdef";
export const AGENT_TOKEN = "referee-agent-token-0123456789abcdef";
export const API_KEY = "wk_" + "R".repeat(43);
export const ORIGIN = "https://wempos-forum.com";
export const ADMIN_ORIGIN = "https://admin.wempos-forum.com";

export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// One row per viewer kind. id is fixed: the cast is inserted in this order.
export const CAST = [
  { id: 1, name: "wempo", role: "admin", viewer: "owner", password: true },
  { id: 2, name: "moddy", role: "moderator", viewer: "admin" },
  { id: 3, name: "alice", role: "member", viewer: "member", password: true },
  { id: 4, name: "bob", role: "member", viewer: "member-2" },
  { id: 5, name: "nofacts", role: "member", viewer: "member-without-facts", facts: false },
  { id: 6, name: "kiddo", role: "member", viewer: "kid", age: "9-12", kid: "live" },
  { id: 7, name: "pausedkid", role: "member", viewer: "paused-kid", age: "9-12", kid: "suspended" },
  { id: 8, name: "banned", role: "member", viewer: "banned", password: true },
  { id: 9, name: "silenced", role: "member", viewer: "silenced" },
  { id: 10, name: "pending", role: "member", viewer: "pending-approval", password: true },
  { id: 11, name: "carol", role: "member", viewer: "blocked" },
  { id: 12, name: "hidey", role: "member", viewer: "hidden-profile" },
  { id: 13, name: "twofa", role: "member", viewer: "2fa", password: true },
  { id: 14, name: "agentbot", role: "member", viewer: "agent-key" },
  { id: 15, name: "keyholder", role: "member", viewer: "api-key" },
];

export const VIEWERS = [
  "guest", "guest-session", ...CAST.map((member) => member.viewer), "relay",
];

// Fixed tokens so a recording never holds a random cookie.
export function sessionToken(viewer) {
  return createHash("sha256").update("session:" + viewer).digest("base64url").slice(0, 44);
}
export function csrfToken(viewer) {
  return createHash("sha256").update("csrf:" + viewer).digest("base64url").slice(0, 32);
}

function run(sqlite, log, sql, ...params) {
  try {
    return sqlite.prepare(sql).run(...params);
  } catch (error) {
    log.push(`${sql.slice(0, 60)} :: ${error.message}`);
    return null;
  }
}

// Seeds the cast and the forum. `hash` is the baseline build's password
// hasher (stored hashes are data both builds must read).
export async function seedWorld(sqlite, hash) {
  const log = [];
  const at = (offset) => NOW - offset;
  for (const member of CAST) {
    const pw = member.password ? await hash(PASSWORD) : { salt: "0".repeat(32), hash: "0".repeat(64), version: 1 };
    run(sqlite, log,
      "INSERT INTO users (id, username, username_key, password_salt, password_hash, role, created_at, bio) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      member.id, member.name, member.name.toLowerCase(), pw.salt, pw.hash, member.role, at(90 * DAY - member.id * 3600), `hi, i'm ${member.name}`);
    if (pw.version && pw.version !== 1) run(sqlite, log, "UPDATE users SET password_version = ? WHERE id = ?", pw.version, member.id);
    if (member.facts !== false) {
      run(sqlite, log, "INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', 'FL', ?, ?)",
        member.id, member.age ?? "18+", at(80 * DAY));
    }
    if (member.kid) {
      run(sqlite, log, "INSERT INTO kid_accounts (user_id, parent_email, status, dms_allowed, created_at, updated_at) VALUES (?, 'parent@example.test', ?, 0, ?, ?)",
        member.id, member.kid, at(30 * DAY), at(30 * DAY));
    }
  }
  run(sqlite, log, "INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (8, 'referee ban', ?, NULL)", at(DAY));
  run(sqlite, log, "INSERT INTO user_silences (user_id, reason, created_at, expires_at) VALUES (9, 'referee silence', ?, ?)", at(3600), NOW + DAY);
  run(sqlite, log, "INSERT INTO user_approvals (user_id, status, created_at) VALUES (10, 'pending', ?)", at(DAY));
  // carol and alice block each other's view: alice blocked carol.
  run(sqlite, log, "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (3, 11, ?)", at(10 * DAY));
  run(sqlite, log, "INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.allow_users_to_hide_profile', 'true', ?)", at(DAY));
  run(sqlite, log, "INSERT INTO site_settings (key, value, updated_at) VALUES ('hide_profile.12', '1', ?)", at(DAY));
  run(sqlite, log, "UPDATE users SET totp_enabled = 1, totp_secret = 'JBSWY3DPEHPK3PXP' WHERE id = 13");
  run(sqlite, log, "INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (15, 'referee', ?, ?, 'whoami,unread', ?)",
    sha256(API_KEY), API_KEY.slice(0, 8), at(DAY));

  // Posts: ids are fixed by insertion order. Threads, replies, hidden,
  // a banned author, a blocked author, other boards, a pinned one.
  const posts = [
    // [author, parent, body, visibility, board, ageDays]
    [3, null, "welcome thread by alice: hello everyone :3", "public", "general", 20],
    [4, 1, "reply from bob to alice", "public", "general", 19],
    [1, null, "owner announcement, please read the rules", "public", "general", 18],
    [3, null, "alice's hidden thread", "hidden", "general", 17],
    [8, null, "thread by the banned member", "public", "general", 16],
    [11, null, "thread by carol (alice blocked her)", "public", "general", 15],
    [11, 1, "carol replies on alice's thread", "public", "general", 14],
    [6, null, "kid thread about minecraft", "public", "general", 13],
    [12, null, "thread by a hidden-profile member", "public", "general", 12],
    [4, null, "suggestion: add dark mode", "public", "suggestions", 11],
    [2, 3, "moderator reply on the announcement", "public", "general", 10],
    [3, 1, "alice hidden reply", "hidden", "general", 9],
    [13, null, "twofa member's post with a link https://example.com", "public", "general", 8],
    [4, null, "bob's poll thread", "public", "general", 7],
    [5, null, "nofacts posted before the facts check", "public", "general", 6],
  ];
  for (const [author, parent, body, visibility, board, age] of posts) {
    run(sqlite, log,
      "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (?, ?, ?, ?, ?, ?, ?)",
      author, parent, body, visibility, at(age * DAY), at(age * DAY), board);
  }
  run(sqlite, log, "UPDATE posts SET pinned_at = ? WHERE id = 3", at(18 * DAY));
  run(sqlite, log, "INSERT INTO polls (post_id, question, created_at) VALUES (14, 'best snack?', ?)", at(7 * DAY));
  run(sqlite, log, "INSERT INTO poll_options (poll_id, label, position) VALUES (1, 'chips', 0), (1, 'cookies', 1)");
  run(sqlite, log, "INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (1, 4, 'like', ?), (1, 11, 'like', ?), (3, 3, 'like', ?)", at(DAY), at(DAY), at(DAY));
  run(sqlite, log, "INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (3, 3, ?), (4, 1, ?)", at(DAY), at(DAY));
  run(sqlite, log, "INSERT INTO thread_subscriptions (user_id, post_id, created_at) VALUES (3, 1, ?)", at(DAY));
  run(sqlite, log, "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, read_at, label) VALUES (3, 1, 2, ?, NULL, NULL), (3, 1, 7, ?, NULL, NULL), (1, 3, 11, ?, ?, NULL)",
    at(19 * DAY), at(14 * DAY), at(10 * DAY), at(9 * DAY));
  run(sqlite, log, "INSERT INTO reports (post_id, reporter_id, reason, status, created_at) VALUES (5, 3, 'spam from the banned member', 'open', ?), (6, 4, 'rude', 'open', ?)", at(2 * DAY), at(DAY));
  run(sqlite, log, "INSERT INTO dm_threads (user_a, user_b, created_at, unread_a, unread_b) VALUES (3, 4, ?, 0, 1), (1, 3, ?, 1, 0)", at(5 * DAY), at(4 * DAY));
  run(sqlite, log, "INSERT INTO dm_messages (thread_id, user_id, created_at, body) VALUES (1, 3, ?, 'hey bob, private message'), (1, 4, ?, 'hey alice'), (2, 1, ?, 'owner to alice in private')",
    at(5 * DAY), at(5 * DAY - 60), at(4 * DAY));
  run(sqlite, log, "INSERT INTO wall_posts (owner_id, author_id, body, created_at) VALUES (3, 4, 'bob was here', ?)", at(3 * DAY));
  run(sqlite, log, "INSERT INTO thread_locks (post_id, locked_by, reason, locked_at) VALUES (10, 2, 'decided', ?)", at(2 * DAY));
  run(sqlite, log, "INSERT INTO user_follows (follower_id, followee_id, created_at) VALUES (4, 3, ?)", at(DAY));
  run(sqlite, log, "INSERT INTO mod_cases (public_id, user_id, created_by, source, outcome, status, created_at) VALUES ('0000000001', 8, 2, 'staff', 'ban', 'active', ?)", at(DAY));
  // A session row per signed-in viewer, plus one guest session.
  for (const member of CAST) {
    run(sqlite, log, "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      sha256(sessionToken(member.viewer)), member.id, csrfToken(member.viewer), at(DAY), NOW + 30 * DAY);
  }
  run(sqlite, log, "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, NULL, ?, ?, ?)",
    sha256(sessionToken("guest-session")), csrfToken("guest-session"), at(3600), NOW + DAY);
  return log;
}

// Worlds: a database variant (template) plus env changes. The default world
// is development's own defaults; the others flip one big switch each.
export const WORLDS = {
  default: { db: [], env: {} },
  "modules-on": { db: ["modules-on"], env: { AUTOMOD_ENABLED: "true", AUTOMOD_KEY: "referee-automod-key", ANALYTICS_ENABLED: "true", SATURDAY_FOOLS: "on" } },
  "modules-off": { db: ["modules-off"], env: {} },
  "login-required": { db: ["login-required"], env: {} },
  "maintenance": { db: ["maintenance"], env: {} },
  "rate-limited": { db: [], env: {}, limited: true },
  "site-down": { db: [], env: { MAINTENANCE_MODE: "on" } },
  "admin-host": { db: [], env: { ADMIN_ORIGIN, SITE_ORIGIN: ORIGIN } },
};

export function templateName(world) {
  const variant = WORLDS[world].db.join("+");
  return variant || "base";
}

function applyVariant(sqlite, variant, moduleIds, log) {
  if (variant === "modules-on" || variant === "modules-off") {
    const on = variant === "modules-on" ? 1 : 0;
    for (const id of moduleIds) {
      run(sqlite, log, "INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES (?, ?, ?, NULL)", id, on, NOW - DAY);
    }
  }
  if (variant === "login-required") {
    run(sqlite, log, "INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.login_required', 'true', ?)", NOW - DAY);
  }
  if (variant === "maintenance") {
    run(sqlite, log, "INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('maintenance_mode', '1', ?)", NOW - DAY);
  }
}

// Builds every template file under outDir from the baseline build: its
// migrations, its password hasher and its module list.
export async function buildTemplates(baselineDir, outDir) {
  mkdirSync(outDir, { recursive: true });
  installDeterminism();
  resetDeterminism(7);
  const passwords = await import(pathToFileURL(join(baselineDir, findModule(baselineDir, "api/core/passwords"))).href);
  const modules = await import(pathToFileURL(join(baselineDir, findModule(baselineDir, "api/core/modules"))).href);
  const moduleIds = modules.MODULES.map((entry) => entry.id);
  const hash = (password) => passwords.hashPassword(password, PEPPER);
  const basePath = join(outDir, "base.sqlite");
  rmSync(basePath, { force: true });
  const sqlite = openDatabase(basePath);
  const migrations = applyMigrations(sqlite, join(baselineDir, "migrations"));
  const seedLog = await seedWorld(sqlite, hash);
  sqlite.close();
  const variantLog = [];
  for (const world of Object.keys(WORLDS)) {
    const name = templateName(world);
    if (name === "base") continue;
    const path = join(outDir, name + ".sqlite");
    copyFileSync(basePath, path);
    const db = openDatabase(path);
    for (const variant of WORLDS[world].db) applyVariant(db, variant, moduleIds, variantLog);
    db.close();
  }
  const info = { migrations: migrations.files.length, skipped: migrations.skipped, seedErrors: seedLog, variantErrors: variantLog, moduleIds };
  writeFileSync(join(outDir, "templates.json"), JSON.stringify(info, null, 1));
  return info;
}

export function findModule(dir, stem) {
  for (const ext of [".ts", ".js", ".mjs"]) if (existsSync(join(dir, stem + ext))) return stem + ext;
  throw new Error(`no ${stem}.{ts,js} in ${dir}`);
}
