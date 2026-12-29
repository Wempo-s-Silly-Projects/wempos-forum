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

// Per-deployment modules (docs/modules.md; parity audit 2026-11-22 §3). One
// frozen registry of the features an instance can switch off as a whole.
// Each module resolves, in order:
//   1. env hard-off: MODULE_<ID>=off (id upper-cased, "-" becomes "_"), or
//      the module's legacy switch (envKill: AUTOMOD_ENABLED,
//      ANALYTICS_ENABLED, CAPTCHA, SATURDAY_FOOLS) not holding its "on"
//      value;
//   2. setup: a module whose secret is missing stays off (AutoMod's key);
//   3. the owner's row in instance_modules (desk, PUT /api/admin/modules);
//   4. the registry default.
// Then dependencies: a module whose dependency resolves off is off too.
// Defaults equal today's behaviour on wempos-forum.com; every NEW
// (Discourse-parity) module ships with default "off".
import { boundForumDb, type ForumDb } from "./forum-db.ts";
import { cachedRawConfig, forgetConfigCache, MODULE_ROWS_SQL, type ModuleRow } from "./config-cache.ts";
import { CAPTCHA_MODES } from "../../constants.ts";
import { HttpError } from "./http.ts";
import { captchaMode } from "./captcha.ts";

export const MODULE_ON = "on";
export const MODULE_OFF = "off";
export const MODULE_ENV_PREFIX = "MODULE_";
// Why a module resolved the way it did (the desk shows it).
export const MODULE_REASONS = Object.freeze({
  ENV: "env", SETUP: "setup", STORED: "stored", DEFAULT: "default", DEP: "dep",
});

// Only what the registry reads: the flags and bindings named below, and the
// MODULE_<ID> kill switches by name (envHardOff). Structural, so Env, a
// feature's own narrower env and test envs all fit.
export type ModuleEnv = {
  readonly FORUM_DB?: ForumDb | undefined;
  readonly SEARCH_DB?: unknown;
  readonly AI?: { readonly run?: unknown } | undefined;
  readonly CAPTCHA?: unknown;
  readonly AUTOMOD_ENABLED?: unknown;
  readonly AUTOMOD_KEY?: unknown;
  readonly ANALYTICS_ENABLED?: unknown;
  readonly SATURDAY_FOOLS?: unknown;
};
type PathPattern = string | RegExp;

export interface ModuleEntry {
  readonly id: string;
  readonly category: string;
  readonly labelKey: string;
  readonly descriptionKey: string;
  readonly default: string;
  readonly envKill?: string;
  readonly readOnly: boolean;
  readonly client: boolean;
  readonly optIn: boolean;
  readonly deps: readonly string[];
  readonly paths: readonly PathPattern[];
  readonly envAllows?: (env: ModuleEnv) => boolean;
  readonly setupDone?: (env: ModuleEnv) => boolean;
}
type ModuleFields = Pick<ModuleEntry, "id" | "category" | "labelKey" | "descriptionKey" | "default">
  & Partial<Omit<ModuleEntry, "id" | "category" | "labelKey" | "descriptionKey" | "default">>;
export interface ModuleState {
  readonly enabled: boolean;
  readonly reason: string;
  readonly stored: boolean | null;
}
type ModuleStates = Map<string, ModuleState>;

const secretSet = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";

const entry = (fields: ModuleFields): ModuleEntry => Object.freeze({
  deps: Object.freeze([]), paths: Object.freeze([]), readOnly: false, client: false, optIn: false, ...fields,
});

// paths: the API routes the module owns (an exact string, a prefix ending in
// "/", or a RegExp). A path of an off module answers 404 before any handler.
// Staff read-back of stored history (/api/admin/automod, /api/admin/analytics,
// /api/admin/site-health, the chat and DM logs) is not gated.
// category: where the module's switch sits on the Site settings page
// (SETTING_CATEGORIES in api/core/site-settings.ts).
// client: the module also runs in the browser; when off, its id rides the
// shell's site-modules-off meta so public/js/site-modules.js skips it.
// optIn: a browser module that runs only when the shell's site-modules-on
// meta names it (siteModuleOptedIn), so no meta means off.
export const MODULES: readonly ModuleEntry[] = Object.freeze([
  entry({
    id: "automod", category: "spam", labelKey: "admin.section.automod", descriptionKey: "modules.desc.automod",
    default: MODULE_ON, envKill: "AUTOMOD_ENABLED",
    envAllows: (env) => env.AUTOMOD_ENABLED === "true",
    setupDone: (env) => secretSet(env.AUTOMOD_KEY),
    paths: Object.freeze(["/api/automod", "/api/automod/"]),
  }),
  entry({
    id: "analytics", category: "dashboard", labelKey: "admin.section.visits", descriptionKey: "modules.desc.analytics",
    default: MODULE_ON, envKill: "ANALYTICS_ENABLED",
    envAllows: (env) => env.ANALYTICS_ENABLED === "true",
  }),
  entry({
    id: "web-vitals", category: "dashboard", labelKey: "admin.section.siteHealth", descriptionKey: "modules.desc.webVitals",
    default: MODULE_ON, client: true, paths: Object.freeze(["/api/vitals"]),
  }),
  // Read-only: CAPTCHA stays the one source of truth (anubis|off).
  entry({
    id: "captcha", category: "spam", labelKey: "modules.label.captcha", descriptionKey: "modules.desc.captcha",
    default: MODULE_ON, envKill: "CAPTCHA", readOnly: true,
    envAllows: (env) => captchaMode(env) !== CAPTCHA_MODES.OFF,
  }),
  // Chat moved out to Wempo Chat (chat.wempos-forum.com) on 2026-12-19, owner's
  // ask. The forum's own chatroom and DMs stay off, and the owner's switch
  // can't bring them back; LEGACY_FORUM_CHAT=on is the emergency undo (and
  // keeps the old chat tests running until that code is deleted). Stored
  // chat and DM rows are kept and still exported.
  entry({
    id: "chat", category: "chat", labelKey: "chat.title", descriptionKey: "modules.desc.chat",
    default: MODULE_ON, client: true,
    envAllows: (env) => String(Reflect.get(env, "LEGACY_FORUM_CHAT") ?? "") === MODULE_ON,
    paths: Object.freeze(["/api/chat", "/api/chat/", "/api/dm/", "/api/dm-messages/"]),
  }),
  entry({
    id: "polls", category: "posting", labelKey: "boards.pollsLabel", descriptionKey: "modules.desc.polls",
    default: MODULE_ON, client: true, paths: Object.freeze([/^\/api\/posts\/[0-9]+\/poll$/]),
  }),
  entry({
    id: "wall", category: "users", labelKey: "wall.title", descriptionKey: "modules.desc.wall",
    default: MODULE_ON, paths: Object.freeze([/^\/api\/users\/[0-9]+\/wall$/, "/api/wall/"]),
  }),
  entry({
    id: "fun", category: "basic", labelKey: "fun.title", descriptionKey: "modules.desc.fun", default: MODULE_ON, client: true,
  }),
  // Built by the Saturday Fools lane: on only where SATURDAY_FOOLS = "on".
  entry({
    id: "saturday-fools", category: "basic", labelKey: "modules.label.saturdayFools", descriptionKey: "modules.desc.saturdayFools",
    default: MODULE_ON, envKill: "SATURDAY_FOOLS", deps: Object.freeze(["fun"]),
    envAllows: (env) => env.SATURDAY_FOOLS === "on",
  }),
  entry({
    id: "link-previews", category: "onebox", labelKey: "safety.previewLabel", descriptionKey: "modules.desc.linkPreviews",
    default: MODULE_ON, client: true, paths: Object.freeze(["/api/link-preview"]),
  }),
  entry({
    id: "embeds", category: "onebox", labelKey: "modules.label.embeds", descriptionKey: "modules.desc.embeds",
    default: MODULE_ON, client: true,
  }),
  // Full-text search of post bodies (D1 FTS5 in its own SEARCH_DB database,
  // migrations-search/): the /search page, its API under /api/search/ and
  // the owner's index rebuild. Off until the SEARCH_DB binding exists. The
  // classic GET /api/search (members + threads) is not under the prefix and
  // stays on. New, so default off.
  entry({
    id: "search", category: "search", labelKey: "modules.label.search", descriptionKey: "modules.desc.search",
    default: MODULE_OFF, client: true, paths: Object.freeze(["/api/search/"]),
    setupDone: (env) => Boolean(env.SEARCH_DB),
  }),
  // The bot answers on demand when tagged (api/wemposclaude.ts), through
  // Workers AI on the free daily allocation. Off until the AI binding exists
  // (self-hosters without it get nothing); new, so default off. No routes:
  // the trigger rides the post, reply and lobby writes.
  entry({
    id: "wemposclaude", category: "ai", labelKey: "modules.label.wemposclaude", descriptionKey: "modules.desc.wemposclaude",
    default: MODULE_OFF, setupDone: (env) => typeof env.AI?.run === "function",
  }),
  entry({
    id: "wempogpt", category: "ai", labelKey: "modules.label.wempogpt", descriptionKey: "modules.desc.wempogpt",
    default: MODULE_OFF, setupDone: (env) => typeof env.AI?.run === "function",
  }),
  // WempoGPT's Clef-flash first-pass sorter (api/ai/clef-sorter.ts, beta
  // trial 2026-12-17): sorts new public posts and chatroom messages into
  // fine / spam / abuse and only ever files AutoMod reports. New, so off.
  entry({
    id: "clef-sorter", category: "ai", labelKey: "modules.label.clefSorter", descriptionKey: "modules.desc.clefSorter",
    default: MODULE_OFF, deps: Object.freeze(["wempogpt"]),
    setupDone: (env) => typeof env.AI?.run === "function",
  }),
  // Lookout (api/lookout/lookout.ts, owner ask 2026-12-26): reads every new
  // public post and reply on the minute cron (free rule checks, then Clef
  // screen/judge inside its own daily neuron cap) and only ever files AutoMod
  // reports. The rule checks need no AI binding, so it works without one.
  entry({
    id: "lookout", category: "ai", labelKey: "modules.label.lookout", descriptionKey: "modules.desc.lookout",
    default: MODULE_OFF,
  }),
  // Auto-translated posts (api/post-translations.ts, owner ask 2026-12-15):
  // posts in another language show in the reader's, with a "show original"
  // toggle, through Workers AI's m2m100 on the same AI binding. On by owner
  // request (it replaces read aloud); off until the AI binding exists.
  entry({
    id: "translate", category: "localization", labelKey: "modules.label.translate", descriptionKey: "modules.desc.translate",
    default: MODULE_ON, client: true, setupDone: (env) => typeof env.AI?.run === "function",
    paths: Object.freeze([/^\/api\/posts\/[0-9]+\/translation$/]),
  }),
  // Discourse-parity markup (B1-B4): browser-only renderers in
  // public/js/markup-extras.js. Ids are the Discourse plugin names so
  // people moving over find the same switch. Off: the text shows as typed.
  entry({
    id: "discourse-details", category: "posting", labelKey: "modules.label.details",
    descriptionKey: "modules.desc.details", default: MODULE_OFF, client: true, optIn: true,
  }),
  entry({
    id: "footnote", category: "posting", labelKey: "modules.label.footnote",
    descriptionKey: "modules.desc.footnote", default: MODULE_OFF, client: true, optIn: true,
  }),
  entry({
    id: "discourse-local-dates", category: "posting", labelKey: "modules.label.localDates",
    descriptionKey: "modules.desc.localDates", default: MODULE_OFF, client: true, optIn: true,
  }),
  entry({
    id: "checklist", category: "posting", labelKey: "modules.label.checklist",
    descriptionKey: "modules.desc.checklist", default: MODULE_OFF, client: true, optIn: true,
  }),
  // Discourse's discourse-graphviz plugin (B5): ```graphviz / ```dot blocks
  // become diagrams. Graphviz itself is EPL-2.0, so public/js/graphviz.js
  // reads DOT and the existing Mermaid renderer draws it. Browser only.
  entry({
    id: "discourse-graphviz", category: "posting", labelKey: "modules.label.graphviz",
    descriptionKey: "modules.desc.graphviz", default: MODULE_OFF, client: true, optIn: true,
  }),
  // Discourse's discourse-templates plugin (C6, once discourse-canned-
  // replies): a staff-kept library of saved replies, picked from a composer
  // toolbar button (api/canned-replies.ts, public/js/canned-replies.js).
  // Who may use them: the canned_replies_groups setting (staff by default).
  entry({
    id: "discourse-templates", category: "posting", labelKey: "modules.label.cannedReplies",
    descriptionKey: "modules.desc.cannedReplies", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/canned-replies", "/api/canned-replies/", "/api/admin/canned-replies"]),
  }),
  // Discourse's per-category topic template (A12, core in Discourse): an
  // admin-set starting text per board that fills an empty new-post composer
  // (api/board-templates.ts, public/js/board-templates.js). Text only; form
  // templates are a later module.
  entry({
    id: "topic-templates", category: "posting", labelKey: "modules.label.boardTemplates",
    descriptionKey: "modules.desc.boardTemplates", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/board-templates", "/api/admin/board-templates"]),
  }),
  // Discourse's topic timers (A5, core in Discourse): admins schedule a post
  // to close (lock) or open (unlock) later; the every-minute cron fires them
  // (api/post-timers.ts, public/js/post-timers.js). Close/open only in v1.
  entry({
    id: "topic-timers", category: "posting", labelKey: "modules.label.postTimers",
    descriptionKey: "modules.desc.postTimers", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/post-timers", "/api/admin/post-timers"]),
  }),
  // Discourse's discourse-reactions plugin (C5): emoji reactions on posts and
  // replies from the admin's reaction set (settings
  // discourse_reactions_enabled_reactions and _reaction_for_like; migration
  // 0109; api/post-emoji-reactions.ts, public/js/emoji-reactions.js). One per
  // member per post, next to like/dislike, which stay as they are.
  entry({
    id: "discourse-reactions", category: "posting", labelKey: "modules.label.emojiReactions",
    descriptionKey: "modules.desc.emojiReactions", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/post-reactions"]),
  }),
  entry({
    id: "user-card", category: "users", labelKey: "modules.label.userCard",
    descriptionKey: "modules.desc.userCard", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/user-card/"]),
  }),
  // Discourse's hashtags (A20, core in Discourse): "#board" in a post links
  // the board as a chip, "#tag" (or "#slug::tag") the tag page. Parsed in the
  // browser only (public/js/markdown.js); nothing is stored.
  entry({
    id: "hashtags", category: "posting", labelKey: "modules.label.hashtags",
    descriptionKey: "modules.desc.hashtags", default: MODULE_OFF, client: true, optIn: true,
  }),
  // Discourse's discourse-solved plugin (C1): the post's author or an admin
  // marks one reply on a help post as the answer (api/solved.ts,
  // public/js/solved.js); lists and the post show "solved".
  entry({
    id: "discourse-solved", category: "posting", labelKey: "modules.label.solved",
    descriptionKey: "modules.desc.solved", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/solved"]),
  }),
  // Discourse's discourse-policy plugin (C7): an admin makes a root post a
  // policy members accept; bumping the version asks again (api/policy.ts).
  entry({
    id: "discourse-policy", category: "posting", labelKey: "modules.label.policy",
    descriptionKey: "modules.desc.policy", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/policy", "/api/policy/"]),
  }),
  // Discourse's per-category notification levels (A18): members watch a
  // board (every post, or just new posts) or mute it (api/board-watch.ts).
  entry({
    id: "category-notification-levels", category: "posting", labelKey: "modules.label.boardWatch",
    descriptionKey: "modules.desc.boardWatch", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/board-watch"]),
  }),
  // Custom menu links (Discourse-parity G4; Discourse's custom sidebar
  // sections): community links the admins keep for everyone plus each
  // member's own, in the Browse / More menus (api/sidebar-links.ts).
  entry({
    id: "custom-sidebar-sections", category: "basic", labelKey: "modules.label.sidebarLinks",
    descriptionKey: "modules.desc.sidebarLinks", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/sidebar-links", "/api/sidebar-links/"]),
  }),
  // Points and leaderboards (Discourse-parity C10; Discourse's gamification):
  // the leaderboard uses the owner's point weights (site settings
  // gamification_*_points) and gets month / year / all-time tabs. Off, it is
  // the plain all-time board (api/leaderboard.ts). No weekly board: "this
  // week" was removed on purpose.
  entry({
    id: "discourse-gamification", category: "users", labelKey: "modules.label.gamification",
    descriptionKey: "modules.desc.gamification", default: MODULE_OFF, client: true, optIn: true,
    // No paths on purpose: the board exists with the module off, so the
    // module gate must not 404 it.
  }),
  // Discourse's user summary page (D6, core in Discourse): a summary section
  // on each profile (api/user-summary.ts, public/js/user-summary.js): counts,
  // likes given/received, top posts and replies, top boards. Public face only.
  entry({
    id: "user-summary", category: "users", labelKey: "modules.label.userSummary",
    descriptionKey: "modules.desc.userSummary", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/user-summary/"]),
  }),
  // Discourse's rewind plugin (C11): a member's own year in review (counts,
  // busiest month, top board, most-liked post) on their own profile
  // (api/rewind.ts, src/client/rewind.ts). Signed in, own data only.
  entry({
    id: "discourse-rewind", category: "users", labelKey: "modules.label.rewind",
    descriptionKey: "modules.desc.rewind", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/me/rewind"]),
  }),
  // Discourse's user directory (D4, core in Discourse, enable_user_directory):
  // /users lists members, sortable by likes, posts, replies and join date
  // (api/user-directory.ts, public/js/user-directory.js). Public face only.
  entry({
    id: "user-directory", category: "users", labelKey: "modules.label.userDirectory",
    descriptionKey: "modules.desc.userDirectory", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/user-directory"]),
  }),
  // Discourse's /filter route (A28): a query language for the thread list
  // (board:, by:, solved:, replies:, after:, before:, order:) at /filter
  // (api/list-filter.ts, src/client/list-filter.ts). Public face only.
  entry({
    id: "list-filter", category: "posting", labelKey: "modules.label.listFilter",
    descriptionKey: "modules.desc.listFilter", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/list-filter"]),
  }),
  // Discourse's /top (A16): the most liked root posts of the past day, month,
  // year or all time at /top (api/top-lists.ts, src/client/top-lists.ts). No
  // weekly tab on purpose. Bounded to the newest 300 root posts per window.
  entry({
    id: "top-lists", category: "posting", labelKey: "modules.label.topLists",
    descriptionKey: "modules.desc.topLists", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/top-lists"]),
  }),
  // Discourse's shared drafts (A8): staff write a post together in the desk,
  // then one admin publishes it through the normal composer endpoint
  // (api/shared-drafts.ts, src/client/shared-drafts.ts). Staff only, always.
  entry({
    id: "shared-drafts", category: "posting", labelKey: "modules.label.sharedDrafts",
    descriptionKey: "modules.desc.sharedDrafts", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/shared-drafts"]),
  }),
  // Discourse's `api` / `user_api` (G7): a member makes small READ-ONLY keys
  // (whoami, unread count) in Settings > security; only a SHA-256 digest is
  // stored (api/api-keys.ts, src/client/api-keys.ts, migration 0122). No write scope.
  entry({
    id: "user-api-keys", category: "users", labelKey: "modules.label.apiKeys",
    descriptionKey: "modules.desc.apiKeys", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/api-keys", "/api/api-keys/", "/api/key/"]),
  }),
  // Four staff tools that sit next to moderation v4 (migration 0123, all admin/owner
  // only, all logged in the mod log's staff events): silence (can read, can't post),
  // bulk hide by id, move one reply to another post, and staff-only whispers.
  entry({
    id: "user-silence", category: "spam", labelKey: "modules.label.silence",
    descriptionKey: "modules.desc.silence", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/admin/silence", "/api/admin/silence/"]),
  }),
  entry({
    id: "bulk-actions", category: "spam", labelKey: "modules.label.bulkActions",
    descriptionKey: "modules.desc.bulkActions", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/admin/bulk-hide"]),
  }),
  entry({
    id: "move-posts", category: "posting", labelKey: "modules.label.movePosts",
    descriptionKey: "modules.desc.movePosts", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/admin/move-reply"]),
  }),
  entry({
    id: "whispers", category: "posting", labelKey: "modules.label.whispers",
    descriptionKey: "modules.desc.whispers", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/whispers", "/api/whispers/"]),
  }),
  // Discourse's discourse-narrative-bot (C14), rebuilt WITHOUT a bot: a
  // getting-started checklist in Settings that ticks itself off from the
  // member's own activity (api/tutorial.ts, src/client/tutorial.ts). No
  // migration, nothing posted, nothing stored.
  entry({
    id: "discourse-narrative-bot", category: "users", labelKey: "modules.label.tutorial",
    descriptionKey: "modules.desc.tutorial", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/me/tutorial"]),
  }),
  // Discourse's wiki posts (A6, core in Discourse): staff, or an author when
  // self_wiki_allowed_groups allows, mark a post as a wiki; then whoever
  // edit_wiki_post_allowed_groups names can edit it (api/wiki-posts.ts; the
  // edit runs through PATCH /api/posts/:id). Flags live in site_settings.
  entry({
    id: "wiki-posts", category: "posting", labelKey: "modules.label.wikiPosts",
    descriptionKey: "modules.desc.wikiPosts", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/wiki-posts"]),
  }),
  // Discourse's bookmark reminders (A29): "remind me about this" on a saved
  // post; the minute cron sends one notification when it's due (0110).
  entry({
    id: "bookmark-reminders", category: "posting", labelKey: "modules.label.bookmarkReminders",
    descriptionKey: "modules.desc.bookmarkReminders", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/bookmark-reminders"]),
  }),
  // Discourse's discourse-post-voting plugin (C3): up/down votes on help
  // board posts and their direct replies, answers sortable by score (0111).
  entry({
    id: "discourse-post-voting", category: "posting", labelKey: "modules.label.postVoting",
    descriptionKey: "modules.desc.postVoting", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/post-votes"]),
  }),
  // Discourse's enable_page_publishing (A27): staff give a public post its
  // own reading page at /pub/<slug> (api/published-pages.ts; no table).
  entry({
    id: "page-publishing", category: "posting", labelKey: "modules.label.pagePublishing",
    descriptionKey: "modules.desc.pagePublishing", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/published-pages", "/api/published-pages/"]),
  }),
  // Discourse must_approve_users (E3): new sign-ups wait for an admin before
  // they can sign in (api/member-approval.ts, migration 0112; the hold itself
  // is in createSession, api/core/auth.ts).
  entry({
    id: "must-approve-users", category: "users", labelKey: "modules.label.mustApproveUsers",
    descriptionKey: "modules.desc.mustApproveUsers", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/admin/member-approvals", "/api/admin/member-approvals/"]),
  }),
  // Discourse approve_post_count (F1): a new member's first posts wait for
  // an admin (api/post-approvals.ts, migration 0113; the hold is decided in
  // the post and reply create routes).
  entry({
    id: "approve-post-count", category: "spam", labelKey: "modules.label.approvePostCount",
    descriptionKey: "modules.desc.approvePostCount", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/admin/post-approvals", "/api/admin/post-approvals/"]),
  }),
  // Server-side drafts (A23): composer drafts mirrored to D1 so they follow
  // a member between devices (api/server-drafts.ts, src/client/server-drafts.ts).
  entry({
    id: "server-drafts", category: "posting", labelKey: "modules.label.serverDrafts",
    descriptionKey: "modules.desc.serverDrafts", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/drafts/"]),
  }),
  // Discourse's assign plugin (C2): admins hand a post to another admin,
  // staff-only end to end (api/post-assign.ts, src/client/post-assign.ts).
  entry({
    id: "discourse-assign", category: "posting", labelKey: "modules.label.discourseAssign",
    descriptionKey: "modules.desc.discourseAssign", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/admin/assignments", "/api/admin/assignments/"]),
  }),
  // Discourse's Customize > Text (G2): the owner replaces any interface
  // string per language (api/site-texts.ts; merged in src/client/i18n.ts).
  entry({
    id: "site-texts", category: "localization", labelKey: "modules.label.siteTexts",
    descriptionKey: "modules.desc.siteTexts", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/site-texts", "/api/admin/site-texts"]),
  }),
  // Discourse user fields (D7): owner-defined "about me" fields members fill
  // in; public ones show on the profile. Private values only go to their owner.
  entry({
    id: "user-fields", category: "users", labelKey: "modules.label.userFields",
    descriptionKey: "modules.desc.userFields", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/user-fields", "/api/user-fields/", "/api/me/user-fields", "/api/admin/user-fields", "/api/admin/user-fields/"]),
  }),
  // Discourse watched words (F6): admin word lists that block, hold for
  // approval, flag, replace or link (api/watched-words.ts).
  entry({
    id: "watched-words", category: "spam", labelKey: "modules.label.watchedWords",
    descriptionKey: "modules.desc.watchedWords", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/admin/watched-words"]),
  }),
  // Discourse hide_post_sensitivity (F3): enough distinct flaggers hide a
  // post until staff look (api/flag-auto-hide.ts; server-side only).
  entry({
    id: "hide-post-sensitivity", category: "spam", labelKey: "modules.label.hidePostSensitivity",
    descriptionKey: "modules.desc.hidePostSensitivity", default: MODULE_OFF,
  }),
  // Discourse's discourse-cakeday plugin (C9): a 🎂 on join anniversaries
  // (public/js/cakeday.js; the post payload carries author.cakeday).
  entry({
    id: "discourse-cakeday", category: "users", labelKey: "modules.label.cakeday",
    descriptionKey: "modules.desc.cakeday", default: MODULE_OFF, client: true, optIn: true,
  }),
  // Discourse banner topics (A3): staff make one post the site banner
  // (api/banner.ts, public/js/banner.js).
  entry({
    id: "banner", category: "basic", labelKey: "modules.label.banner",
    descriptionKey: "modules.desc.banner", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/banner", "/api/admin/banner"]),
  }),
  // Discourse welcome banner + welcome message (D11): a dismissible banner
  // on home for guests and new members, and one notification at sign-up
  // (api/welcome.ts, public/js/welcome-banner.js).
  entry({
    id: "welcome", category: "basic", labelKey: "modules.label.welcome",
    descriptionKey: "modules.desc.welcome", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/welcome"]),
  }),
  // Unlist (Discourse-parity A2, Discourse's "unlist topic"): staff hide a
  // post from every list while its link keeps working. Off by default
  // (api/unlist.ts, api/core/unlisted.ts).
  entry({
    id: "unlist", category: "basic", labelKey: "modules.label.unlist",
    descriptionKey: "modules.desc.unlist", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze([/^\/api\/admin\/threads\/\d+\/unlist$/]),
  }),
  // Link posts (Discourse-parity A11, Discourse's topic_featured_link_enabled):
  // one outside link per root post, shown as a host chip. Off by default
  // (api/featured-link.ts, public/js/featured-link.js).
  entry({
    id: "featured-link", category: "posting", labelKey: "modules.label.featuredLink",
    descriptionKey: "modules.desc.featuredLink", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze([/^\/api\/posts\/\d+\/featured-link$/]),
  }),
  // Suggested posts (Discourse-parity A14, Discourse's suggested topics):
  // a few other posts to read under a post. Off by default
  // (api/suggested-topics.ts, public/js/suggested-topics.js).
  entry({
    id: "suggested-topics", category: "posting", labelKey: "modules.label.suggestedTopics",
    descriptionKey: "modules.desc.suggestedTopics", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze([/^\/api\/posts\/\d+\/suggested$/]),
  }),
  // Fast edit (Discourse-parity A24, Discourse's enable_fast_edit): edit a
  // selected bit of your own post in place, through the normal author edit
  // (public/js/fast-edit.js). Client only. Off by default.
  entry({
    id: "fast-edit", category: "posting", labelKey: "modules.label.fastEdit",
    descriptionKey: "modules.desc.fastEdit", default: MODULE_OFF, client: true, optIn: true,
  }),
  // Pin options (Discourse-parity A4): pin until a date, pin in one board
  // only, and unpin after reading (automatically_unpin_topics). Off by
  // default (api/pin-options.ts, api/core/pin-options.ts).
  entry({
    id: "pin-options", category: "basic", labelKey: "modules.label.pinOptions",
    descriptionKey: "modules.desc.pinOptions", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze([/^\/api\/admin\/threads\/\d+\/pin-options$/, /^\/api\/threads\/\d+\/pin-clear$/]),
  }),
  // About page (Discourse-parity D12, Discourse's /about): the blurb, the
  // staff list and public numbers (api/about.ts, /about). Off by default.
  entry({
    id: "about", category: "basic", labelKey: "modules.label.about",
    descriptionKey: "modules.desc.about", default: MODULE_OFF, client: true,
    paths: Object.freeze(["/api/about"]),
  }),
  // Permalinks (Discourse-parity G6, Discourse's admin permalinks): staff
  // map an old path to a post, a path here or an https link; visits get a
  // 301 (api/permalinks.ts). Server-side only. Off by default.
  entry({
    id: "permalinks", category: "basic", labelKey: "modules.label.permalinks",
    descriptionKey: "modules.desc.permalinks", default: MODULE_OFF,
    paths: Object.freeze(["/api/admin/permalinks"]),
  }),
  // Screened links (Discourse-parity F7, Discourse's screened URLs): staff
  // list links or domains spammers use; new posts/replies/edits linking
  // there are counted or flagged to the AutoMod log, never blocked
  // (api/screened-urls.ts). Server-side only. Off by default.
  entry({
    id: "screened-urls", category: "spam", labelKey: "modules.label.screenedUrls",
    descriptionKey: "modules.desc.screenedUrls", default: MODULE_OFF,
    paths: Object.freeze(["/api/admin/screened-urls"]),
  }),
  // New-member limits (Discourse-parity F4, Discourse's newuser_max_*):
  // caps on links, images, mentions and replies per post for accounts
  // younger than newuser_period_days (api/newuser-limits.ts). Server-side
  // only. Off by default.
  entry({
    id: "newuser-limits", category: "spam", labelKey: "modules.label.newuserLimits",
    descriptionKey: "modules.desc.newuserLimits", default: MODULE_OFF,
  }),
  // Illegal-content reports (Discourse-parity F9, Discourse's
  // dsa_reporting_enabled; EU DSA Art. 16): an "it's illegal" reason in the
  // report dialog, sorted first on the desk, with receipts, outcomes and a
  // staff-only audit trail (api/dsa-reports.ts). Signed-in members only for
  // now. The client gets the switch for the dialog. Off by default.
  entry({
    id: "dsa-reporting", category: "spam", labelKey: "modules.label.dsaReporting",
    descriptionKey: "modules.desc.dsaReporting", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/admin/dsa-reports"]),
  }),
  // Post notices (Discourse-parity A9): "first post" / "returning member"
  // notices on new posts, plus admin-written notices on any post
  // (api/post-notices.ts). The client gets the switch for the admin
  // notice button. Off by default.
  entry({
    id: "post-notices", category: "posting", labelKey: "modules.label.postNotices",
    descriptionKey: "modules.desc.postNotices", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/admin/post-notices/"]),
  }),
  // Composer nudges (Discourse-parity A25, Discourse's composer messages):
  // "get a room", "don't feed the trolls" and "dominating the conversation"
  // hints above the reply box (api/composer-messages.ts). Off by default.
  entry({
    id: "composer-messages", category: "posting", labelKey: "modules.label.composerMessages",
    descriptionKey: "modules.desc.composerMessages", default: MODULE_OFF, client: true, optIn: true,
    paths: Object.freeze(["/api/composer-messages"]),
  }),
  // Top menu (Discourse-parity G5): top_menu orders the feed chips and
  // default_homepage picks what a bare "/" shows (public/js/top-menu.js).
  // Client only, presentation only. Off by default.
  entry({
    id: "top-menu", category: "basic", labelKey: "modules.label.topMenu",
    descriptionKey: "modules.desc.topMenu", default: MODULE_OFF, client: true, optIn: true,
  }),
  // Emoji picker (Discourse-parity; Discourse's composer emoji picker): the
  // 🙂 button in the composer toolbar (public/js/emoji-picker.js). The owner
  // asked for this one ON by default (2026-12-16), unlike the other parity
  // modules. Client-only: nothing on the server changes.
  entry({
    id: "emoji-picker", category: "posting", labelKey: "modules.label.emojiPicker",
    descriptionKey: "modules.desc.emojiPicker", default: MODULE_ON, client: true,
  }),
]);

const BY_ID = new Map(MODULES.map((module) => [module.id, module]));

export const moduleById = (id: string): ModuleEntry | null => BY_ID.get(id) ?? null;
export const moduleEnvName = (id: string): string => MODULE_ENV_PREFIX + id.toUpperCase().replace(/-/g, "_");

// The modules that depend (directly or through another) on `id`.
export function dependentsOf(id: string): string[] {
  const found = new Set<string>();
  const walk = (target: string): void => {
    for (const module of MODULES) {
      if (module.deps.includes(target) && !found.has(module.id)) {
        found.add(module.id);
        walk(module.id);
      }
    }
  };
  walk(id);
  return [...found];
}

function envHardOff(module: ModuleEntry, env: ModuleEnv): boolean {
  if (String(Reflect.get(env, moduleEnvName(module.id)) ?? "").trim().toLowerCase() === MODULE_OFF) return true;
  return typeof module.envAllows === "function" && !module.envAllows(env);
}

// Own state, before dependencies: { enabled, reason, stored }.
function ownState(module: ModuleEntry, env: ModuleEnv, rows: ReadonlyMap<string, boolean>): ModuleState {
  const stored = rows.get(module.id) ?? null;
  if (envHardOff(module, env)) return { enabled: false, reason: MODULE_REASONS.ENV, stored };
  if (typeof module.setupDone === "function" && !module.setupDone(env)) {
    return { enabled: false, reason: MODULE_REASONS.SETUP, stored };
  }
  if (stored !== null && !module.readOnly) return { enabled: stored, reason: MODULE_REASONS.STORED, stored };
  return { enabled: module.default === MODULE_ON, reason: MODULE_REASONS.DEFAULT, stored };
}

// resolveModules(env, rows: Map<id, boolean>) -> Map<id, { enabled, reason, stored }>
// A dep id that isn't registered is a registry bug: fail loudly.
function registered(id: string): ModuleEntry {
  const module = BY_ID.get(id);
  if (!module) throw new Error("Unknown module: " + id);
  return module;
}

export function resolveModules(
  env: ModuleEnv | null | undefined, rows: ReadonlyMap<string, boolean> = new Map(),
): ModuleStates {
  const safeEnv: ModuleEnv = env || {};
  const resolved: ModuleStates = new Map();
  const resolve = (module: ModuleEntry): ModuleState => {
    const cached = resolved.get(module.id);
    if (cached) return cached;
    const own = ownState(module, safeEnv, rows);
    const depOff = own.enabled && module.deps.some((dep) => !resolve(registered(dep)).enabled);
    const state: ModuleState = depOff ? { ...own, enabled: false, reason: MODULE_REASONS.DEP } : own;
    resolved.set(module.id, state);
    return state;
  };
  for (const module of MODULES) resolve(module);
  return resolved;
}

// The owner's rows, decoded. A failed read (rows === null; or a database
// still without migration 0095) falls back to the registry defaults: today's
// behaviour.
export function decodeModuleRows(rows: readonly ModuleRow[] | null): Map<string, boolean> {
  const decoded = new Map<string, boolean>();
  for (const row of rows || []) {
    if (BY_ID.has(String(row.id))) decoded.set(String(row.id), Number(row.enabled) === 1);
  }
  return decoded;
}

// A fresh read of the owner's rows from D1 (no cache).
export async function readModuleRows(env: ModuleEnv | null | undefined): Promise<Map<string, boolean>> {
  const db = boundForumDb(env);
  if (!db) return new Map();
  try {
    const { results } = await db.prepare(MODULE_ROWS_SQL).all<ModuleRow>();
    return decodeModuleRows(results || []);
  } catch (error) {
    console.error("Could not read instance modules; using the defaults:", error);
    return new Map();
  }
}

// Per-request cache: one answer per request, however many gates ask, on top
// of the isolate copy (api/core/config-cache.ts).
const requestCache = new WeakMap<object, Promise<ModuleStates>>();

export function moduleStates(env: ModuleEnv | null | undefined, request: Request | null = null): Promise<ModuleStates> {
  const key = request && typeof request === "object" ? request : null;
  const cached = key ? requestCache.get(key) : undefined;
  if (cached) return cached;
  const pending = cachedRawConfig(env, key).then((raw) => resolveModules(env, decodeModuleRows(raw.modules)));
  if (key) requestCache.set(key, pending);
  return pending;
}

// After a desk write: this request reads the new state, and so does every
// later request in this isolate.
export function forgetModuleStates(request: Request | null | undefined): void {
  forgetConfigCache();
  if (request && typeof request === "object") requestCache.delete(request);
}

export async function isModuleOn(env: ModuleEnv | null | undefined, id: string, request: Request | null = null): Promise<boolean> {
  if (!BY_ID.has(id)) throw new Error("Unknown module: " + id);
  return (await moduleStates(env, request)).get(id)?.enabled === true;
}

// moduleGate(env, id, request): the same 404 AutoMod answers when it is off.
export async function moduleGate(env: ModuleEnv | null | undefined, id: string, request: Request | null = null): Promise<void> {
  if (!(await isModuleOn(env, id, request))) throw new HttpError(404, "couldn't find that.");
}

const pathMatches = (pattern: PathPattern, path: string): boolean => {
  if (pattern instanceof RegExp) return pattern.test(path);
  return pattern.endsWith("/") ? path.startsWith(pattern) : path === pattern;
};

export const moduleForPath = (path: string): string | null =>
  MODULES.find((module) => module.paths.some((pattern) => pathMatches(pattern, path)))?.id ?? null;

// The router's one gate: a path an off module owns answers 404.
export async function gateModulePath(request: Request, env: ModuleEnv, path: string): Promise<void> {
  const id = moduleForPath(path);
  if (id) await moduleGate(env, id, request);
}

export async function onModuleIds(env: ModuleEnv, request: Request | null = null): Promise<string[]> {
  const states = await moduleStates(env, request);
  return MODULES.filter((module) => states.get(module.id)?.enabled).map((module) => module.id);
}

// Browser-side modules that are off (the shell's site-modules-off meta).
export async function offClientModuleIds(env: ModuleEnv, request: Request | null = null): Promise<string[]> {
  const states = await moduleStates(env, request);
  return MODULES.filter((module) => module.client && !module.optIn && !states.get(module.id)?.enabled)
    .map((module) => module.id);
}

// Opt-in browser modules that are ON (the shell's site-modules-on meta). The
// browser reads a missing meta as "all of these off", so one can never switch
// itself on where the shell is not stamped.
export async function optInClientModuleIds(env: ModuleEnv, request: Request | null = null): Promise<string[]> {
  const states = await moduleStates(env, request);
  return MODULES.filter((module) => module.client && module.optIn && states.get(module.id)?.enabled)
    .map((module) => module.id);
}
