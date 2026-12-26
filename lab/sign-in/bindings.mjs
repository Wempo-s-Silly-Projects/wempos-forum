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
/* global process */

// THE binding map for the sign-in lab. Every name a Worker reads from `env`
// that the lab has to fill lives here, so when a builder renames a binding
// this is the one file to change. Values mirror each repo's wrangler config;
// keys are obviously fake lab values (never real secrets).

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const FORUM_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sibling = (name, envName) => resolve(process.env[envName] || join(FORUM_ROOT, "..", name));

// Sibling checkouts. Override with LAB_ACCOUNTS_REPO / LAB_BLOG_REPO / LAB_CHAT_REPO.
export const REPOS = Object.freeze({
  forum: FORUM_ROOT,
  accounts: sibling("wempo-accounts", "LAB_ACCOUNTS_REPO"),
  blog: sibling("wempos-blog", "LAB_BLOG_REPO"),
  chat: sibling("wempo-chat", "LAB_CHAT_REPO"),
});

export const missingRepos = () => Object.entries(REPOS)
  .filter(([, path]) => !existsSync(path))
  .map(([name, path]) => `${name} (${path})`);

// Public host names: each Worker's default fetch handler answers here, so a
// test can prove a route is NOT reachable from the internet.
export const HOSTS = Object.freeze({
  forum: "wempos-forum.com",
  admin: "admin.wempos-forum.com",
  accounts: "accounts.wempos-forum.com",
  blog: "blog.wempos-forum.com",
  chat: "chat.wempos-forum.com",
});

export const PEPPER = "lab-pepper-not-a-secret-0000000000000000000000";
export const SETUP_SECRET = "lab-setup-secret-not-a-secret-000000000000000";
// Pre-entrypoint shared tokens. Only set when bootLab({ legacyTokens: true }).
export const LEGACY = Object.freeze({
  RELAY_TOKEN: "lab-legacy-relay-token-000000000000000000000000",
  CHAT_LINK_TOKEN: "lab-legacy-chat-link-token-00000000000000000000",
});

// One key per caller per callee (contract table, BRIEF-common.md). The
// generation suffix lets the rotation drill mint v1, v2, ...
export const labKey = (callee, caller, generation = 1) =>
  `lab-key-${callee}-${caller}-v${generation}-`.padEnd(48, "0");

// Callee side: env var -> the caller whose keys it holds.
export const CALLEE_KEY_VARS = Object.freeze({
  forum: { RELAY_KEYS_ACCOUNTS: ["relay", "accounts"], CHAT_LINK_KEYS_CHAT: ["chatlink", "chat"] },
  accounts: {
    REDEEM_KEYS_FORUM: ["redeem", "forum"],
    REDEEM_KEYS_FORUM_BETA: ["redeem", "forum-beta"],
    REDEEM_KEYS_CHAT: ["redeem", "chat"],
    REDEEM_KEYS_BLOG: ["redeem", "blog"],
  },
  chat: { CHAT_MOD_KEYS_FORUM: ["chatmod", "forum"], CHAT_MOD_KEYS_FORUM_BETA: ["chatmod", "forum-beta"] },
  blog: {},
});

// Caller side: env var -> [callee door, this caller].
export const CALLER_KEY_VARS = Object.freeze({
  accounts: { RELAY_KEY: ["relay", "accounts"] },
  forum: { REDEEM_KEY: ["redeem", "forum"], CHAT_MOD_KEY: ["chatmod", "forum"] },
  chat: { REDEEM_KEY: ["redeem", "chat"], CHAT_LINK_KEY: ["chatlink", "chat"] },
  blog: { REDEEM_KEY: ["redeem", "blog"] },
});

// Cross-app doors: [callee worker, named entrypoint]. Header names per contract.
export const DOORS = Object.freeze({
  relay: { worker: "forum", entrypoint: "SignInRelay", header: "X-Relay-Key", callers: ["accounts"] },
  chatlink: { worker: "forum", entrypoint: "ChatLink", header: "X-Chat-Link-Key", callers: ["chat"] },
  redeem: { worker: "accounts", entrypoint: "TicketRedeem", header: "X-Redeem-Key", callers: ["forum", "forum-beta", "chat", "blog"] },
  chatmod: { worker: "chat", entrypoint: "ForumMod", header: "X-Chat-Mod-Key", callers: ["forum", "forum-beta"] },
});

// Service bindings: env name(s) on the caller -> door + props.caller. Several
// names map to one door where a repo still reads an older binding name.
export const SERVICE_BINDINGS = Object.freeze({
  accounts: [{ names: ["FORUM_RELAY", "FORUM_WORKER"], door: "relay", caller: "accounts" }],
  forum: [
    { names: ["ACCOUNTS_WORKER"], door: "redeem", caller: "forum" },
    { names: ["CHAT"], door: "chatmod", caller: "forum" },
  ],
  chat: [
    { names: ["ACCOUNTS"], door: "redeem", caller: "chat" },
    { names: ["FORUM"], door: "chatlink", caller: "chat" },
  ],
  blog: [{ names: ["ACCOUNTS_WORKER"], door: "redeem", caller: "blog" }],
});

// Rate limiters: name -> production limit per 60 s. The lab runs them at
// GENEROUS_LIMIT unless bootLab({ strict: true }).
export const GENEROUS_LIMIT = 100_000;
export const RATE_LIMITS = Object.freeze({
  forum: {
    READ_RATE_LIMITER: 180, WRITE_RATE_LIMITER: 45, GUEST_SESSION_RATE_LIMITER: 120, REGISTER_RATE_LIMITER: 5,
    LOGIN_RATE_LIMITER: 10, SETUP_RATE_LIMITER: 5, POST_WRITE_RATE_LIMITER: 20, PASSWORD_CHANGE_RATE_LIMITER: 6,
    REPORT_RATE_LIMITER: 5, AVATAR_UPLOAD_RATE_LIMITER: 5, REACTION_RATE_LIMITER: 30, TOTP_RATE_LIMITER: 10,
    IMAGE_UPLOAD_RATE_LIMITER: 5, RELAY_RATE_LIMITER: 30,
  },
  accounts: {
    WA_LOGIN_RATE_LIMITER: 10, WA_REGISTER_RATE_LIMITER: 10, WA_TOTP_RATE_LIMITER: 10, WA_PASSWORD_RATE_LIMITER: 10,
    WA_READ_RATE_LIMITER: 180, WA_REDEEM_RATE_LIMITER: 30, WA_WRITE_RATE_LIMITER: 45,
  },
  blog: { SIGNIN_LIMITER: 10, WRITE_LIMITER: 30 },
  chat: { READ_LIMITER: 120, WRITE_LIMITER: 30, AUTH_LIMITER: 10 },
});

// D1: binding -> database id inside the lab. FORUM_DB is ONE database shared
// by forum and accounts, exactly as in production.
export const D1 = Object.freeze({
  forum: { FORUM_DB: "shared", SEARCH_DB: "search" },
  accounts: { FORUM_DB: "shared" },
  blog: { BLOG_DB: "blog" },
  chat: { CHAT_DB: "chat" },
});

// Migrations per database, applied in this order (forum first, then accounts
// on the shared database). `roots` = { forum, accounts, blog, chat } paths.
export const migrationsFor = (roots) => ({
  shared: [join(roots.forum, "migrations"), join(roots.accounts, "migrations")],
  search: [join(roots.forum, "migrations-search")],
  blog: [join(roots.blog, "migrations")],
  chat: [join(roots.chat, "migrations")],
});

// Which [worker, binding] answers lab.d1(name).
export const D1_HANDLES = Object.freeze({
  shared: ["forum", "FORUM_DB"],
  search: ["forum", "SEARCH_DB"],
  blog: ["blog", "BLOG_DB"],
  chat: ["chat", "CHAT_DB"],
});

// Plain vars, as in each wrangler config (production top level), with the
// forum's CAPTCHA switched off (its own documented "off" mode, no Anubis wasm).
export const VARS = Object.freeze({
  forum: {
    SITE_ORIGIN: "https://wempos-forum.com",
    ADMIN_ORIGIN: "https://admin.wempos-forum.com",
    CAPTCHA: "off",
    EMOJI_SET: "twemoji",
    ACCOUNTS_ORIGIN: "https://accounts.wempos-forum.com",
    RELAY_WORKER_NAME: "wempos-forum",
    CHAT_ORIGIN: "https://chat.wempos-forum.com",
    ANALYTICS_ENABLED: "false",
    AUTOMOD_ENABLED: "false",
    SATURDAY_FOOLS: "off",
    VERSION: "lab",
    PASSWORD_PEPPER: PEPPER,
    SETUP_SECRET,
  },
  accounts: { VERSION: "lab" },
  blog: { ACCOUNTS_ORIGIN: "https://accounts.wempos-forum.com", RELAY_WORKER_NAME: "wempos-blog" },
  chat: {
    FORUM_ORIGIN: "https://wempos-forum.com",
    ACCOUNTS_ORIGIN: "https://accounts.wempos-forum.com",
    RELAY_WORKER_NAME: "wempos-chat-beta",
    PASSWORD_PEPPER: "lab-chat-pepper-not-a-secret-000000000000000000",
    COMMIT_SHA: "lab",
  },
});

// Entry file, compatibility date, routes and assets per Worker.
export const workersFor = (roots) => ({
  forum: {
    entry: join(roots.forum, "worker.ts"), compatibilityDate: "2026-12-08",
    routes: [HOSTS.forum, HOSTS.admin], assets: join(roots.forum, "public"), spa: true,
  },
  accounts: {
    entry: join(roots.accounts, "worker.mjs"), compatibilityDate: "2026-10-13",
    routes: [HOSTS.accounts], assets: join(roots.accounts, "public"), spa: false,
  },
  blog: {
    entry: join(roots.blog, "src", "worker.ts"), compatibilityDate: "2026-12-01",
    routes: [HOSTS.blog], assets: join(roots.blog, "dist"), spa: false,
  },
  chat: {
    entry: join(roots.chat, "src", "worker.js"), compatibilityDate: "2026-12-01",
    routes: [HOSTS.chat], assets: join(roots.chat, "public"), spa: true,
  },
});

export const WORKER_NAMES = Object.freeze(["forum", "accounts", "blog", "chat"]);
