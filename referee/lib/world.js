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
import { LINK_TOKENS, seedBusy, seedDetails, seedEdges } from "./fullness.js";
import { seedLaden } from "./laden.js";

export const NOW = Math.floor(EPOCH_MS / 1000);
export const DAY = 86400;
export const PEPPER = "referee-pepper-0123456789abcdef0123456789abcdef";
export const PASSWORD = "correct horse battery";
export const RELAY_TOKEN = "referee-relay-token-0123456789abcdef";
export const AGENT_TOKEN = "referee-agent-token-0123456789abcdef";
export const TOTP_SECRET = "JBSWY3DPEHPK3PXP";
export const API_KEY = "wk_" + "R".repeat(43);
export const ORIGIN = "https://wempos-forum.com";
export const ADMIN_ORIGIN = "https://admin.wempos-forum.com";

export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// One row per viewer kind. id is fixed: the cast is inserted in this order.
export const CAST = [
  { id: 1, name: "wempo", role: "admin", viewer: "owner", password: true, totp: true },
  { id: 2, name: "moddy", role: "moderator", viewer: "admin", password: true, totp: true },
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
  { id: 13, name: "twofa", role: "member", viewer: "2fa", password: true, totp: true },
  { id: 14, name: "agentbot", role: "member", viewer: "agent-key" },
  { id: 15, name: "keyholder", role: "member", viewer: "api-key" },
  { id: 16, name: "newmod", role: "moderator", viewer: "admin-without-2fa", password: true },
  // On the edge: a ban, a silence and a session that end this very second.
  { id: 17, name: "unbanned", role: "member", viewer: "ban-just-ended", password: true },
  { id: 18, name: "unsilenced", role: "member", viewer: "silence-just-ended" },
  { id: 19, name: "sleepy", role: "member", viewer: "session-just-ended", sessionEnds: 0 },
  { id: 20, name: "rejected", role: "member", viewer: "approval-rejected", password: true },
  { id: 21, name: "outlaw", role: "member", viewer: "banned-no-appeal", password: true },
  // Newcomer rules: one joined an hour ago, one exactly a week ago.
  { id: 22, name: "freshie", role: "member", viewer: "new-member", password: true, joined: 3600 },
  { id: 23, name: "weekling", role: "member", viewer: "member-one-week", joined: 7 * DAY },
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
export async function seedWorld(sqlite, hash, hashToken) {
  const log = [];
  const at = (offset) => NOW - offset;
  for (const member of CAST) {
    const pw = member.password ? await hash(PASSWORD) : { salt: "0".repeat(32), hash: "0".repeat(64), version: 1 };
    run(sqlite, log,
      "INSERT INTO users (id, username, username_key, password_salt, password_hash, role, created_at, bio) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      member.id, member.name, member.name.toLowerCase(), pw.salt, pw.hash, member.role, at(member.joined ?? 90 * DAY - member.id * 3600), `hi, i'm ${member.name}`);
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
  run(sqlite, log, "INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (21, 'a week off', ?, ?)", at(DAY), NOW + 6 * DAY);
  run(sqlite, log, "UPDATE users SET totp_pending_secret = ? WHERE id = 12", TOTP_SECRET);
  run(sqlite, log, "INSERT INTO user_silences (user_id, reason, created_at, expires_at) VALUES (9, 'referee silence', ?, ?)", at(3600), NOW + DAY);
  run(sqlite, log, "INSERT INTO user_approvals (user_id, status, created_at) VALUES (10, 'pending', ?)", at(DAY));
  // carol and alice block each other's view: alice blocked carol.
  run(sqlite, log, "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (3, 11, ?)", at(10 * DAY));
  run(sqlite, log, "INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.allow_users_to_hide_profile', 'true', ?)", at(DAY));
  run(sqlite, log, "INSERT INTO site_settings (key, value, updated_at) VALUES ('hide_profile.12', '1', ?)", at(DAY));
  for (const member of CAST.filter((m) => m.totp)) run(sqlite, log, "UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?", TOTP_SECRET, member.id);
  run(sqlite, log, "INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (15, 'referee', ?, ?, 'whoami,unread', ?)",
    await hashToken(API_KEY), API_KEY.slice(0, 8), at(DAY));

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
    [4, null, "how do i bake cookies?", "public", "help", 5],
    [11, 16, "carol says: use butter", "public", "help", 5],
    [3, 16, "alice says: ten minutes at 180", "public", "help", 4],
    [3, null, "look at my cat drawing", "public", "showcase", 3],
    [3, null, "alice posted this five minutes ago", "public", "general", 5 / 1440],
    [4, 20, "bob answered a minute ago", "public", "general", 1 / 1440],
    [22, null, "hi i'm new here", "public", "general", 1 / 48],
  ];
  for (const [author, parent, body, visibility, board, age] of posts) {
    run(sqlite, log,
      "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (?, ?, ?, ?, ?, ?, ?)",
      author, parent, body, visibility, at(Math.round(age * DAY)), at(Math.round(age * DAY)), board);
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
  seedDetails(sqlite, log, NOW);
  seedEdges(sqlite, log, NOW);
  // A session row per signed-in viewer, plus one guest session.
  for (const member of CAST) {
    run(sqlite, log, "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      sha256(sessionToken(member.viewer)), member.id, csrfToken(member.viewer), at(DAY), NOW + (member.sessionEnds ?? 30 * DAY));
  }
  run(sqlite, log, "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, NULL, ?, ?, ?)",
    sha256(sessionToken("guest-session")), csrfToken("guest-session"), at(3600), NOW + DAY);
  return log;
}

// Development has no experiment running, so the worlds bring their own: one
// that is on, one ready to start, one that is not ready yet.
const EXPERIMENTS = ["running", "test-ready", "not-ready"].map((id) => ({ id, labelKey: `experiments.${id}`, descriptionKey: `experiments.${id}.about`, ready: id !== "not-ready" }));

// Worlds: a database variant (template) plus env changes. The default world
// is development's own defaults; the others flip one big switch each.
export const WORLDS = {
  default: { db: [], env: {} },
  "modules-on": { db: ["modules-on"], env: { AUTOMOD_ENABLED: "true", AUTOMOD_KEY: "referee-automod-key", ANALYTICS_ENABLED: "true", SATURDAY_FOOLS: "on" }, search: true },
  "modules-off": { db: ["modules-off"], env: {} },
  "login-required": { db: ["login-required"], env: {} },
  "maintenance": { db: ["maintenance"], env: {} },
  "rate-limited": { db: [], env: {}, limited: true },
  "site-down": { db: [], env: { MAINTENANCE_MODE: "on" } },
  "busy-modules": { db: ["modules-on", "busy"], env: {}, search: true },
  busy: { db: ["busy"], env: {} },
  // Every feature in use, every capped list full (lib/laden.js).
  laden: { db: ["modules-on", "laden"], env: { AUTOMOD_ENABLED: "true", AUTOMOD_KEY: "referee-automod-key", ANALYTICS_ENABLED: "true" }, search: true },
  // Mail, Wempo Chat, Wempo Accounts and the kid switch all hooked up.
  connected: {
    db: ["kids-on"], services: true, search: true,
    env: { RESEND_API_KEY: "referee", MAIL_FROM: "forum@example.test", CHAT_ORIGIN: "https://chat.example.test", CHAT_LINK_TOKEN: LINK_TOKENS.chat, ACCOUNTS_ORIGIN: "https://accounts.example.test", EXPERIMENTS: "on", __experimentRegistry: EXPERIMENTS },
  },
  // Every module on and every site setting moved off its default.
  "settings-flipped": { db: ["modules-on", "settings-flipped"], env: {}, search: true },
  // The robot check switched on.
  gated: { db: ["modules-on"], env: { CAPTCHA: "anubis", SITE_ORIGIN: ORIGIN }, robotCheck: true },
  // A forum nobody has set up yet.
  empty: { db: ["empty"], env: { SETUP_SECRET: LINK_TOKENS.setup } },
  "admin-host": { db: [], env: { ADMIN_ORIGIN, SITE_ORIGIN: ORIGIN } },
};

export function templateName(world) {
  const variant = WORLDS[world].db.join("+");
  return variant || "base";
}

// Free-text settings, by the shape their editor accepts.
const TEXT_BY_KEY = {
  reserved_usernames: "root|mod*|*bot|sn*ck*s",
  discourse_reactions_enabled_reactions: "🎊 👍 😮",
  discourse_reactions_reaction_for_like: "👍",
  top_menu: "categories|latest",
};
const TEXT_BY_FORMAT = { email: "someone-else@example.test", url: "https://example.test/page" };

// A legal value that is not the default, or null to leave a setting alone.
function flipped(entry) {
  if (/^(login_required|invite_only)$/.test(entry.key)) return null;
  if (typeof entry.default === "boolean") return String(!entry.default);
  if (typeof entry.default === "number") return String(entry.default + 1 <= entry.max ? entry.default + 1 : entry.min);
  if (Array.isArray(entry.choices)) return entry.choices.find((choice) => choice !== entry.default) ?? null;
  if (entry.type === "string") return TEXT_BY_KEY[entry.key] ?? TEXT_BY_FORMAT[entry.format] ?? `referee text for ${entry.key}`;
  return null;
}

function applyVariant(sqlite, variant, { moduleIds, settings }, log) {
  if (variant === "modules-on" || variant === "modules-off") {
    const on = variant === "modules-on" ? 1 : 0;
    for (const id of moduleIds) {
      run(sqlite, log, "INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES (?, ?, ?, NULL)", id, on, NOW - DAY);
    }
  }
  if (variant === "settings-flipped") {
    for (const entry of settings) {
      const value = flipped(entry);
      if (value !== null) run(sqlite, log, "INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)", "setting." + entry.key, value, NOW - DAY);
    }
  }
  if (variant === "kids-on") {
    run(sqlite, log, "INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.kid_accounts_enabled', 'true', ?)", NOW - DAY);
    run(sqlite, log, "INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.kid_consent_inbox', 'kids@example.test', ?)", NOW - DAY);
  }
  if (variant === "kids-on") {
    run(sqlite, log, "INSERT INTO site_settings (key, value, updated_at) VALUES ('experiment.running', ?, ?)", JSON.stringify({ on: true, share: 50, started: NOW - 3 * DAY }), NOW - 3 * DAY);
  }
  if (variant === "busy") seedBusy(sqlite, log, NOW);
  if (variant === "laden") seedLaden(sqlite, log, NOW);
  if (variant === "login-required") {
    run(sqlite, log, "INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.login_required', 'true', ?)", NOW - DAY);
  }
  if (variant === "maintenance") {
    run(sqlite, log, "INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('maintenance_mode', '1', ?)", NOW - DAY);
  }
}

// The word index lives in a database of its own. It starts with every post
// (spoilers and all) that isn't hidden, plus one that was hidden since.
const HIDDEN_SINCE = 4;
export const searchTemplate = (name) => `${name}.search`;

function buildSearchTemplate(baselineDir, forumPath, path) {
  rmSync(path, { force: true });
  const forum = openDatabase(forumPath);
  const search = openDatabase(path);
  applyMigrations(search, join(baselineDir, "migrations-search"));
  const add = search.prepare("INSERT INTO post_search (rowid, body) VALUES (?, ?)");
  for (const row of forum.prepare("SELECT id, body FROM posts WHERE visibility = 'public' OR id = ? ORDER BY id").all(HIDDEN_SINCE)) add.run(row.id, row.body);
  search.close();
  forum.close();
}

// Parent addresses are stored sealed, so the baseline build seals the seeds.
async function sealParentEmails(sqlite, { sealParentEmail, boundToRequest, boundToUser }) {
  const env = { PASSWORD_PEPPER: PEPPER };
  for (const row of sqlite.prepare("SELECT id, code, parent_email FROM kid_requests").all()) {
    sqlite.prepare("UPDATE kid_requests SET parent_email = ? WHERE id = ?").run(await sealParentEmail(env, boundToRequest(row.code), row.parent_email), row.id);
  }
  for (const row of sqlite.prepare("SELECT user_id, parent_email FROM kid_accounts").all()) {
    sqlite.prepare("UPDATE kid_accounts SET parent_email = ? WHERE user_id = ?").run(await sealParentEmail(env, boundToUser(row.user_id), row.parent_email), row.user_id);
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
  const { SETTINGS: settings } = await import(pathToFileURL(join(baselineDir, findModule(baselineDir, "api/core/site-settings"))).href);
  const moduleIds = modules.MODULES.map((entry) => entry.id);
  const hash = (password) => passwords.hashPassword(password, PEPPER);
  const { sha256Hex: hashToken } = await import(pathToFileURL(join(baselineDir, findModule(baselineDir, "api/core/crypto"))).href);
  const basePath = join(outDir, "base.sqlite");
  rmSync(basePath, { force: true });
  let sqlite = openDatabase(basePath);
  const migrations = applyMigrations(sqlite, join(baselineDir, "migrations"));
  sqlite.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, NULL, ?, ?, ?)").run(sha256(sessionToken("guest-session")), csrfToken("guest-session"), NOW - 3600, NOW + DAY);
  sqlite.close();
  const emptyPath = join(outDir, "fresh.sqlite");
  copyFileSync(basePath, emptyPath);
  sqlite = openDatabase(basePath);
  sqlite.exec("DELETE FROM sessions");
  const seedLog = await seedWorld(sqlite, hash, hashToken);
  await sealParentEmails(sqlite, await import(pathToFileURL(join(baselineDir, findModule(baselineDir, "api/core/parent-email-box"))).href));
  sqlite.close();
  const variantLog = [];
  for (const world of Object.keys(WORLDS)) {
    const name = templateName(world);
    if (name === "base") continue;
    const path = join(outDir, name + ".sqlite");
    copyFileSync(name === "empty" ? emptyPath : basePath, path);
    const db = openDatabase(path);
    for (const variant of WORLDS[world].db) applyVariant(db, variant, { moduleIds, settings }, variantLog);
    db.close();
    if (WORLDS[world].search) buildSearchTemplate(baselineDir, path, join(outDir, searchTemplate(name) + ".sqlite"));
  }
  const info = { migrations: migrations.files.length, skipped: migrations.skipped, seedErrors: seedLog, variantErrors: variantLog, moduleIds };
  writeFileSync(join(outDir, "templates.json"), JSON.stringify(info, null, 1));
  return info;
}

export function findModule(dir, stem) {
  for (const ext of [".ts", ".js", ".mjs"]) if (existsSync(join(dir, stem + ext))) return stem + ext;
  throw new Error(`no ${stem}.{ts,js} in ${dir}`);
}
