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

// Modules: whole features an instance can switch off. Each one resolves, in
// order:
//   1. env hard-off: MODULE_<ID>=off (upper case, "-" as "_"), or its old
//      switch (AUTOMOD_ENABLED, ANALYTICS_ENABLED, CAPTCHA, SATURDAY_FOOLS)
//      not holding its "on" value;
//   2. setup: a module whose binding or secret is missing stays off;
//   3. the owner's row in instance_modules (PUT /api/admin/modules);
//   4. the registry default.
// Then dependencies: a module whose dependency is off is off too.
// Defaults match wempos-forum.com today; every Discourse-parity module ships off.

import { CAPTCHA_MODES, captchaMode } from "./captcha.js";
import { fail } from "./errors.js";
import { forgetOwnerConfig, ownerConfig } from "./owner-config.js";

export const MODULE_ON = "on";
export const MODULE_OFF = "off";
export const MODULE_ENV_PREFIX = "MODULE_";
// Why a module resolved the way it did (the admin page shows it).
export const MODULE_REASONS = Object.freeze({ ENV: "env", SETUP: "setup", STORED: "stored", DEFAULT: "default", DEP: "dep" });

const secretSet = (value) => typeof value === "string" && value.trim() !== "";
const hasAi = (env) => typeof env.AI?.run === "function";

/**
 * paths: the API routes the module owns (exact, a prefix ending in "/", or a
 * RegExp); while the module is off they answer 404 before any handler.
 * client: it also runs in the browser; when off, its id rides the page's
 * site-modules-off meta. optIn: a browser module that runs only when the
 * page's site-modules-on meta names it.
 */
function module(id, category, labelKey, descriptionKey, defaultState, extra = {}) {
  return Object.freeze({
    id, category, labelKey, descriptionKey, default: defaultState,
    deps: Object.freeze([]), paths: Object.freeze([]), readOnly: false, client: false, optIn: false,
    ...extra,
  });
}

// A Discourse-parity module: off by default, keys modules.label/desc.<name>.
function parity(id, category, name, extra = {}) {
  return module(id, category, "modules.label." + name, "modules.desc." + name, MODULE_OFF, {
    client: true, optIn: true, ...extra,
  });
}

const paths = (...list) => Object.freeze(list);

export const MODULES = Object.freeze([
  module("automod", "spam", "admin.section.automod", "modules.desc.automod", MODULE_ON, {
    envKill: "AUTOMOD_ENABLED", envAllows: (env) => env.AUTOMOD_ENABLED === "true",
    setupDone: (env) => secretSet(env.AUTOMOD_KEY), paths: paths("/api/automod", "/api/automod/"),
  }),
  module("analytics", "dashboard", "admin.section.visits", "modules.desc.analytics", MODULE_ON, {
    envKill: "ANALYTICS_ENABLED", envAllows: (env) => env.ANALYTICS_ENABLED === "true",
  }),
  module("web-vitals", "dashboard", "admin.section.siteHealth", "modules.desc.webVitals", MODULE_ON, {
    client: true, paths: paths("/api/vitals"),
  }),
  // Read-only: CAPTCHA stays the one source of truth.
  module("captcha", "spam", "modules.label.captcha", "modules.desc.captcha", MODULE_ON, {
    envKill: "CAPTCHA", readOnly: true, envAllows: (env) => captchaMode(env) !== CAPTCHA_MODES.OFF,
  }),
  module("polls", "posting", "boards.pollsLabel", "modules.desc.polls", MODULE_ON, {
    client: true, paths: paths(/^\/api\/posts\/[0-9]+\/poll$/),
  }),
  module("wall", "users", "wall.title", "modules.desc.wall", MODULE_ON, {
    paths: paths(/^\/api\/users\/[0-9]+\/wall$/, "/api/wall/"),
  }),
  module("fun", "basic", "fun.title", "modules.desc.fun", MODULE_ON, { client: true }),
  // On only where SATURDAY_FOOLS = "on".
  module("saturday-fools", "basic", "modules.label.saturdayFools", "modules.desc.saturdayFools", MODULE_ON, {
    envKill: "SATURDAY_FOOLS", deps: Object.freeze(["fun"]), envAllows: (env) => env.SATURDAY_FOOLS === "on",
  }),
  module("link-previews", "onebox", "safety.previewLabel", "modules.desc.linkPreviews", MODULE_ON, {
    client: true, paths: paths("/api/link-preview"),
  }),
  module("embeds", "onebox", "modules.label.embeds", "modules.desc.embeds", MODULE_ON, { client: true }),
  // New .poly uploads only; worlds that are already on posts still open.
  module("poly-worlds", "posting", "modules.label.polyWorlds", "embed.worldNote", MODULE_OFF, { client: true, optIn: true }),
  // Full-text search in its own SEARCH_DB database. The classic
  // GET /api/search (members + posts) isn't under the prefix and stays on.
  module("search", "search", "modules.label.search", "modules.desc.search", MODULE_OFF, {
    client: true, paths: paths("/api/search/"), setupDone: (env) => Boolean(env.SEARCH_DB),
  }),
  // The AI agent answers when tagged, on Workers AI's free allocation.
  module("wemposclaude", "ai", "modules.label.wemposclaude", "modules.desc.wemposclaude", MODULE_OFF, { setupDone: hasAi }),
  // WempoGPT's first-pass sorter: only ever files AutoMod reports.
  module("clef-sorter", "ai", "modules.label.clefSorter", "modules.desc.clefSorter", MODULE_OFF, { setupDone: hasAi }),
  // Lookout reads every new public post within minutes and only ever files
  // AutoMod reports. Its free rule checks work without Workers AI too.
  module("lookout", "ai", "modules.label.lookout", "modules.desc.lookout", MODULE_OFF),
  // Lookout works as WemposClaude, and hides what it's very sure about until an admin decides.
  module("wemposclaude-automod", "ai", "modules.label.wemposclaudeAutomod", "modules.desc.wemposclaudeAutomod", MODULE_OFF, { deps: Object.freeze(["lookout"]) }),
  // Posts in another language show in the reader's, with "show original".
  module("translate", "localization", "modules.label.translate", "modules.desc.translate", MODULE_ON, {
    client: true, setupDone: hasAi, paths: paths(/^\/api\/posts\/[0-9]+\/translation$/),
  }),
  // Discourse-parity features, all off until the owner turns them on.
  parity("discourse-details", "posting", "details"),
  parity("footnote", "posting", "footnote"),
  parity("discourse-local-dates", "posting", "localDates"),
  parity("checklist", "posting", "checklist"),
  parity("discourse-graphviz", "posting", "graphviz"),
  parity("discourse-templates", "posting", "cannedReplies", {
    paths: paths("/api/canned-replies", "/api/canned-replies/", "/api/admin/canned-replies"),
  }),
  parity("topic-templates", "posting", "boardTemplates", { paths: paths("/api/board-templates", "/api/admin/board-templates") }),
  parity("topic-timers", "posting", "postTimers", { paths: paths("/api/post-timers", "/api/admin/post-timers") }),
  parity("discourse-reactions", "posting", "emojiReactions", { paths: paths("/api/post-reactions") }),
  parity("user-card", "users", "userCard", { paths: paths("/api/user-card/") }),
  parity("hashtags", "posting", "hashtags"),
  parity("discourse-solved", "posting", "solved", { paths: paths("/api/solved") }),
  parity("discourse-policy", "posting", "policy", { paths: paths("/api/policy", "/api/policy/") }),
  parity("category-notification-levels", "posting", "boardWatch", { paths: paths("/api/board-watch") }),
  parity("custom-sidebar-sections", "basic", "sidebarLinks", { paths: paths("/api/sidebar-links", "/api/sidebar-links/") }),
  parity("discourse-gamification", "users", "gamification"),
  parity("user-summary", "users", "userSummary", { paths: paths("/api/user-summary/") }),
  parity("discourse-rewind", "users", "rewind", { paths: paths("/api/me/rewind") }),
  parity("user-directory", "users", "userDirectory", { paths: paths("/api/user-directory") }),
  parity("list-filter", "posting", "listFilter", { paths: paths("/api/list-filter") }),
  parity("top-lists", "posting", "topLists", { paths: paths("/api/top-lists") }),
  parity("shared-drafts", "posting", "sharedDrafts", { paths: paths("/api/shared-drafts") }),
  parity("user-api-keys", "users", "apiKeys", { paths: paths("/api/api-keys", "/api/api-keys/", "/api/key/") }),
  // Keys that read, post, reply and react (api/core/key-access.js).
  parity("member-api", "users", "memberApi", { deps: Object.freeze(["user-api-keys"]) }),
  parity("webhooks", "users", "webhooks", { paths: paths("/api/webhooks", "/api/webhooks/") }),
  parity("user-silence", "spam", "silence", { paths: paths("/api/admin/silence", "/api/admin/silence/") }),
  parity("bulk-actions", "spam", "bulkActions", { paths: paths("/api/admin/bulk-hide") }),
  parity("move-posts", "posting", "movePosts", { paths: paths("/api/admin/move-reply") }),
  parity("whispers", "posting", "whispers", { paths: paths("/api/whispers", "/api/whispers/") }),
  parity("discourse-narrative-bot", "users", "tutorial", { paths: paths("/api/me/tutorial") }),
  parity("wiki-posts", "posting", "wikiPosts", { paths: paths("/api/wiki-posts") }),
  parity("bookmark-reminders", "posting", "bookmarkReminders", { paths: paths("/api/bookmark-reminders") }),
  parity("discourse-post-voting", "posting", "postVoting", { paths: paths("/api/post-votes") }),
  parity("page-publishing", "posting", "pagePublishing", { paths: paths("/api/published-pages", "/api/published-pages/") }),
  parity("must-approve-users", "users", "mustApproveUsers", {
    paths: paths("/api/admin/member-approvals", "/api/admin/member-approvals/"),
  }),
  parity("approve-post-count", "spam", "approvePostCount", {
    paths: paths("/api/admin/post-approvals", "/api/admin/post-approvals/"),
  }),
  parity("server-drafts", "posting", "serverDrafts", { paths: paths("/api/drafts/") }),
  parity("discourse-assign", "posting", "discourseAssign", { paths: paths("/api/admin/assignments", "/api/admin/assignments/") }),
  parity("site-texts", "localization", "siteTexts", { paths: paths("/api/site-texts", "/api/admin/site-texts") }),
  parity("user-fields", "users", "userFields", {
    paths: paths("/api/user-fields", "/api/user-fields/", "/api/me/user-fields", "/api/admin/user-fields", "/api/admin/user-fields/"),
  }),
  parity("watched-words", "spam", "watchedWords", { paths: paths("/api/admin/watched-words") }),
  parity("hide-post-sensitivity", "spam", "hidePostSensitivity", { client: false, optIn: false }),
  parity("discourse-cakeday", "users", "cakeday"),
  parity("banner", "basic", "banner", { paths: paths("/api/banner", "/api/admin/banner") }),
  parity("welcome", "basic", "welcome", { paths: paths("/api/welcome") }),
  parity("unlist", "basic", "unlist", { paths: paths(/^\/api\/admin\/threads\/\d+\/unlist$/) }),
  parity("featured-link", "posting", "featuredLink", { paths: paths(/^\/api\/posts\/\d+\/featured-link$/) }),
  parity("suggested-topics", "posting", "suggestedTopics", { paths: paths(/^\/api\/posts\/\d+\/suggested$/) }),
  parity("fast-edit", "posting", "fastEdit"),
  parity("app-sign-in", "users", "appSignIn", { paths: paths("/api/app-signin", "/api/app-signin/", "/api/me/apps", "/api/me/apps/") }),
  parity("pin-options", "basic", "pinOptions", {
    paths: paths(/^\/api\/admin\/threads\/\d+\/pin-options$/, /^\/api\/threads\/\d+\/pin-clear$/),
  }),
  parity("about", "basic", "about", { optIn: false, paths: paths("/api/about") }),
  parity("permalinks", "basic", "permalinks", { client: false, optIn: false, paths: paths("/api/admin/permalinks") }),
  parity("screened-urls", "spam", "screenedUrls", { client: false, optIn: false, paths: paths("/api/admin/screened-urls") }),
  parity("newuser-limits", "spam", "newuserLimits", { client: false, optIn: false }),
  parity("dsa-reporting", "spam", "dsaReporting", { paths: paths("/api/admin/dsa-reports") }),
  parity("post-notices", "posting", "postNotices", { paths: paths("/api/admin/post-notices/") }),
  parity("composer-messages", "posting", "composerMessages", { paths: paths("/api/composer-messages") }),
  parity("top-menu", "basic", "topMenu"),
  // "Bring your community in": the page, the one-command version and the timer.
  // Old links and accounts of an import that already ran keep working.
  module("community-import", "basic", "admin.section.import", "admin.lede.import", MODULE_OFF, {
    client: true, optIn: true, paths: paths("/api/admin/import/"),
  }),
  // Boards and public posts as ActivityPub, so Lemmy, Mastodon and the like can
  // follow them (api/fediverse/). On sends members' posts to other servers.
  module("fediverse", "basic", "modules.label.fediverse", "modules.desc.fediverse", MODULE_OFF, {
    client: true, optIn: true, setupDone: (env) => secretSet(env.SITE_ORIGIN),
    paths: paths("/api/me/fediverse", "/api/fediverse/", "/api/admin/fediverse/", /^\/api\/posts\/[0-9]+\/fediverse-replies$/),
  }),
  module("emoji-picker", "posting", "modules.label.emojiPicker", "modules.desc.emojiPicker", MODULE_ON, { client: true }),
]);

const BY_ID = new Map(MODULES.map((entry) => [entry.id, entry]));

// A new forum starts without these, so there's less to take in on day one. The
// owner switches them on from the desk. A forum that already has members keeps
// what it has (POST /api/setup).
export const OFF_AT_FIRST = Object.freeze(["fun", "wall"]);
export const moduleById = (id) => BY_ID.get(id) ?? null;
export const moduleEnvName = (id) => MODULE_ENV_PREFIX + id.toUpperCase().replace(/-/g, "_");

/** Every module that depends on `id`, directly or not. */
export function dependentsOf(id) {
  const found = new Set();
  const walk = (target) => {
    for (const entry of MODULES) {
      if (entry.deps.includes(target) && !found.has(entry.id)) {
        found.add(entry.id);
        walk(entry.id);
      }
    }
  };
  walk(id);
  return [...found];
}

function envHardOff(entry, env) {
  if (String(env[moduleEnvName(entry.id)] ?? "").trim().toLowerCase() === MODULE_OFF) return true;
  return typeof entry.envAllows === "function" && !entry.envAllows(env);
}

function ownState(entry, env, stored) {
  const row = stored.get(entry.id) ?? null;
  if (envHardOff(entry, env)) return { enabled: false, reason: MODULE_REASONS.ENV, stored: row };
  if (typeof entry.setupDone === "function" && !entry.setupDone(env)) {
    return { enabled: false, reason: MODULE_REASONS.SETUP, stored: row };
  }
  if (row !== null && !entry.readOnly) return { enabled: row, reason: MODULE_REASONS.STORED, stored: row };
  return { enabled: entry.default === MODULE_ON, reason: MODULE_REASONS.DEFAULT, stored: row };
}

/** id -> { enabled, reason, stored } for every module. */
export function resolveModules(env, stored = new Map()) {
  const safeEnv = env || {};
  const resolved = new Map();
  const resolve = (entry) => {
    if (resolved.has(entry.id)) return resolved.get(entry.id);
    const own = ownState(entry, safeEnv, stored);
    const depOff = own.enabled && entry.deps.some((dep) => !resolve(BY_ID.get(dep)).enabled);
    const state = depOff ? { ...own, enabled: false, reason: MODULE_REASONS.DEP } : own;
    resolved.set(entry.id, state);
    return state;
  };
  for (const entry of MODULES) resolve(entry);
  return resolved;
}

// The owner's stored switches. A failed read (null) means the defaults.
const decodeModuleRows = (rows) =>
  new Map((rows ?? []).filter(({ id }) => BY_ID.has(id)).map(({ id, enabled }) => [id, Number(enabled) === 1]));

// Worked out once per request.
const perRequest = new WeakMap();

export function moduleStates(env, request = null) {
  const cached = request ? perRequest.get(request) : undefined;
  if (cached) return cached;
  const pending = ownerConfig(env, request).then(({ modules }) => resolveModules(env, decodeModuleRows(modules)));
  if (request) perRequest.set(request, pending);
  return pending;
}

/** After a save: this request and every later one here see the new switches. */
export function forgetModuleStates(request) {
  forgetOwnerConfig();
  if (request) perRequest.delete(request);
}

export async function isModuleOn(env, id, request = null) {
  if (!BY_ID.has(id)) throw new Error("unknown module: " + id);
  return (await moduleStates(env, request)).get(id).enabled === true;
}

/** 404s unless the module is on. */
export async function moduleGate(env, id, request = null) {
  if (!(await isModuleOn(env, id, request))) fail(404, "not_found");
}

const pathMatches = (pattern, path) => {
  if (pattern instanceof RegExp) return pattern.test(path);
  return pattern.endsWith("/") ? path.startsWith(pattern) : path === pattern;
};

export const moduleForPath = (path) =>
  MODULES.find((entry) => entry.paths.some((pattern) => pathMatches(pattern, path)))?.id ?? null;

/** Runs before any API handler: a path of an off module is a 404. */
export async function gateModulePath(request, env, path) {
  const id = moduleForPath(path);
  if (id) await moduleGate(env, id, request);
}

export async function onModuleIds(env, request = null) {
  const states = await moduleStates(env, request);
  return MODULES.filter((entry) => states.get(entry.id).enabled).map((entry) => entry.id);
}

/** Browser modules that are off (the page's site-modules-off meta). */
export async function offClientModuleIds(env, request = null) {
  const states = await moduleStates(env, request);
  return MODULES.filter((entry) => entry.client && !entry.optIn && !states.get(entry.id).enabled).map((entry) => entry.id);
}

/** Opt-in browser modules that are on (the page's site-modules-on meta). */
export async function optInClientModuleIds(env, request = null) {
  const states = await moduleStates(env, request);
  return MODULES.filter((entry) => entry.client && entry.optIn && states.get(entry.id).enabled).map((entry) => entry.id);
}
