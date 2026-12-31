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

// Site settings: the typed switchboard behind the admin's Site settings
// page, modelled on Discourse's admin site settings (the idea and names,
// not its code). Each setting has a category, a type, a default and a
// translated label and description; the owner can reset any to its default.
//
// Values live in site_settings under "setting.<key>", so they can't collide
// with branding, rules or maintenance rows. A stored value is checked again
// when read; anything that no longer fits falls back to the default.
//
// public: the value rides the page shell and GET /api/site, so a public
// setting must never hold anything private.

import { HttpError } from "./errors.js";
import { forgetOwnerConfig, ownerConfig, readOwnerConfig } from "./owner-config.js";
import { cleanReservedList } from "./username-rules.js";
import { safeLegalUrl } from "../../public/js/shared/legal-url.js";
import { LOCALES } from "../../public/js/shared/locales.js";
import { cleanTopMenu } from "../../public/js/shared/top-menu.js";
import {
  DEFAULT_MAIN_REACTION, DEFAULT_REACTION_SET, MAX_REACTION_SET, cleanEmojiList, isSingleEmoji,
} from "../../public/js/shared/reaction-set.js";

export const SETTING_KEY_PREFIX = "setting.";

// Discourse's category names, in its order. Empty categories are hidden.
export const SETTING_CATEGORIES = Object.freeze(
  ["basic", "posting", "users", "onebox", "search", "spam", "ai", "localization", "dashboard"]
    .map((id) => Object.freeze({ id, labelKey: "siteSettings.category." + id })),
);

export const SETTING_TYPES = Object.freeze({ BOOL: "bool", INT: "int", FLOAT: "float", STRING: "string", ENUM: "enum" });
const { BOOL, INT, FLOAT, STRING, ENUM } = SETTING_TYPES;

/**
 * One registry row. `label` names the locale keys siteSettings.label.<label>
 * and (unless `desc` says otherwise) siteSettings.desc.<label>.
 */
function setting(key, category, type, defaultValue, label, extra = {}) {
  const { desc = label, ...rest } = extra;
  return Object.freeze({
    key, category, type, default: defaultValue, public: false,
    labelKey: "siteSettings.label." + label, descriptionKey: "siteSettings.desc." + desc,
    ...rest,
  });
}

const choices = (...values) => Object.freeze(values);

export const SETTINGS = Object.freeze([
  // One line on top of every page (Discourse global_notice).
  setting("global_notice", "basic", STRING, "", "globalNotice", { maxLength: 300, public: true }),
  // Smart quotes, dashes and (c)/(r)/(tm) in posts. Off here; Discourse ships it on.
  setting("enable_markdown_typographer", "posting", BOOL, false, "typographer", { public: true }),
  // Editing windows (minutes / seconds / characters). All off by default.
  setting("post_edit_time_limit", "posting", INT, 0, "postEditTimeLimit", { min: 0, max: 525600 }),
  // Leaderboard points once the gamification module is on.
  setting("gamification_thread_points", "users", INT, 2, "gamificationThreadPoints", { min: 0, max: 100 }),
  setting("gamification_reply_points", "users", INT, 1, "gamificationReplyPoints", { min: 0, max: 100 }),
  setting("gamification_reaction_points", "users", INT, 1, "gamificationReactionPoints", { min: 0, max: 100 }),
  setting("editing_grace_period", "posting", INT, 0, "editingGracePeriod", { min: 0, max: 3600 }),
  setting("editing_grace_period_max_diff", "posting", INT, 100, "editingGraceMaxDiff", { min: 0, max: 10000 }),
  // Guests see only the sign-in page; content APIs, feeds and agents refuse them.
  setting("login_required", "users", BOOL, false, "loginRequired", { public: true }),
  // New accounts need an invite code from staff.
  setting("invite_only", "users", BOOL, false, "inviteOnly", { public: true }),
  // View and like counts turn warm, hot, on fire past these. 0 = off.
  setting("topic_views_heat_low", "posting", INT, 0, "viewsHeatLow", { desc: "viewsHeat", min: 0, max: 10000000, public: true }),
  setting("topic_views_heat_medium", "posting", INT, 0, "viewsHeatMedium", { desc: "viewsHeat", min: 0, max: 10000000, public: true }),
  setting("topic_views_heat_high", "posting", INT, 0, "viewsHeatHigh", { desc: "viewsHeat", min: 0, max: 10000000, public: true }),
  setting("topic_post_like_heat_low", "posting", FLOAT, 0, "likeHeatLow", { desc: "likeHeat", min: 0, max: 1000, public: true }),
  setting("topic_post_like_heat_medium", "posting", FLOAT, 0, "likeHeatMedium", { desc: "likeHeat", min: 0, max: 1000, public: true }),
  setting("topic_post_like_heat_high", "posting", FLOAT, 0, "likeHeatHigh", { desc: "likeHeat", min: 0, max: 1000, public: true }),
  // Opening a pinned post unpins it for that reader (pin-options module).
  setting("automatically_unpin_topics", "posting", BOOL, true, "automaticallyUnpinTopics"),
  // Suggested posts under a post: how many, and how old (0 days = any age).
  setting("suggested_topics", "posting", INT, 5, "suggestedTopics", { min: 0, max: 25 }),
  setting("suggested_topics_max_days_old", "posting", INT, 180, "suggestedTopicsMaxDaysOld", { min: 0, max: 3650 }),
  // Composer nudges (composer-messages module).
  setting("educate_until_posts", "posting", INT, 2, "educateUntilPosts", { min: 0, max: 1000 }),
  setting("dont_feed_the_trolls_threshold", "posting", INT, 2, "dontFeedTheTrollsThreshold", { min: 1, max: 50 }),
  setting("dominating_topic_minimum_percent", "posting", INT, 40, "dominatingTopicMinimumPercent", { min: 1, max: 100 }),
  setting("summary_posts_required", "posting", INT, 50, "summaryPostsRequired", { min: 2, max: 10000 }),
  // Members may hide their profile from everyone but staff.
  setting("allow_users_to_hide_profile", "users", BOOL, false, "allowHideProfile", { public: true }),
  // New members start invisible in Who's Online.
  setting("default_hide_presence", "users", BOOL, false, "defaultHidePresence"),
  // Defaults for members who haven't chosen.
  setting("default_hide_profile", "users", BOOL, false, "defaultHideProfile"),
  // The language everyone starts in until they pick one ("" = the browser's).
  // The first-run form sets it.
  setting("default_locale", "localization", ENUM, "", "defaultLocale", {
    choices: choices("", ...LOCALES.map(({ code }) => code)), public: true,
  }),
  setting("default_text_size", "users", ENUM, "normal", "defaultTextSize", {
    choices: choices("normal", "larger", "largest"), public: true,
  }),
  // Username limits: can only narrow the built-in 3-24 shape.
  setting("min_username_length", "users", INT, 3, "minUsernameLength", { min: 3, max: 24, public: true }),
  setting("max_username_length", "users", INT, 24, "maxUsernameLength", { min: 3, max: 24, public: true }),
  setting("reserved_usernames", "users", STRING, "", "reservedUsernames", { format: "username-list", maxLength: 2000 }),
  // Kids 9-12 with a parent's consent (COPPA). Off until Wempo says so, and
  // even on it waits for outgoing mail and the inbox below.
  setting("kid_accounts_enabled", "users", BOOL, false, "kidAccountsEnabled", { public: true }),
  setting("kid_consent_inbox", "users", STRING, "itswempo@wempos-forum.com", "kidConsentInbox", {
    format: "email", maxLength: 254,
  }),
  // Password rules: only ever stricter than the built-in 12-128 characters.
  setting("min_password_length", "users", INT, 12, "minPasswordLength", { min: 12, max: 128, public: true }),
  setting("password_unique_characters", "users", INT, 0, "passwordUniqueCharacters", { min: 0, max: 20, public: true }),
  // New accounts per sign-up address per day. 0 = no cap. Only a peppered hash is kept.
  setting("max_new_accounts_per_registration_ip", "users", INT, 0, "maxAccountsPerIp", { min: 0, max: 100 }),
  // Who runs this copy and how to reach them. The first-run form asks for both,
  // and a new copy takes no members without them (api/core/owner-details.js).
  setting("forum_operator", "basic", STRING, "", "forumOperator", { maxLength: 80 }),
  setting("forum_contact", "basic", STRING, "", "forumContact", { format: "email", maxLength: 254 }),
  // Legal links. Terms and privacy default to the built-in pages.
  setting("tos_url", "basic", STRING, "/terms", "tosUrl", { format: "url", maxLength: 500, public: true }),
  setting("privacy_policy_url", "basic", STRING, "/privacy", "privacyPolicyUrl", { format: "url", maxLength: 500, public: true }),
  setting("faq_url", "basic", STRING, "", "faqUrl", { format: "url", maxLength: 500, public: true }),
  // Where phones get the app. Each one filled in shows those phones a banner.
  setting("android_app_url", "basic", STRING, "", "androidAppUrl", { desc: "appUrl", format: "url", maxLength: 500, public: true }),
  setting("ios_app_url", "basic", STRING, "", "iosAppUrl", { desc: "appUrl", format: "url", maxLength: 500, public: true }),
  // Automatic post notices (post-notices module).
  setting("old_post_notice_days", "posting", INT, 14, "oldPostNoticeDays", { min: 0, max: 36500 }),
  setting("returning_users_days", "posting", INT, 120, "returningUsersDays", { min: 0, max: 36500 }),
  // Who may insert canned replies (only staff write them).
  setting("canned_replies_groups", "posting", ENUM, "staff", "cannedRepliesGroups", {
    choices: choices("staff", "members"), public: true,
  }),
  // Who may edit wiki posts, and who may turn their own post into one.
  setting("edit_wiki_post_allowed_groups", "posting", ENUM, "members", "editWikiGroups", {
    choices: choices("members", "staff"), public: true,
  }),
  setting("self_wiki_allowed_groups", "posting", ENUM, "staff", "selfWikiGroups", {
    choices: choices("staff", "members"), public: true,
  }),
  // Minutes a post vote can be taken back; 0 = final at once.
  setting("post_voting_undo_vote_action_window", "posting", INT, 10, "postVotingUndoWindow", { min: 0, max: 1440 }),
  // Reaction emoji, and the one on the one-click like.
  setting("discourse_reactions_enabled_reactions", "posting", STRING, DEFAULT_REACTION_SET, "reactionSet", {
    format: "emoji-list", maxLength: 200, public: true,
  }),
  setting("discourse_reactions_reaction_for_like", "posting", STRING, DEFAULT_MAIN_REACTION, "mainReaction", {
    format: "emoji", maxLength: 32, public: true,
  }),
  // Answers can be marked in every board, not just the help board.
  setting("allow_solved_on_all_topics", "posting", BOOL, false, "solvedAllTopics"),
  // The daily crawler budget (api/core/crawler-budget.js): the percent of the
  // free plan's requests and rows read that bots may use before they get a 503
  // until 00:00 UTC. 0 turns every crawler away; members are never counted.
  setting("crawler_share_percent", "spam", INT, 20, "crawlerShare", { min: 0, max: 100 }),
  // New-member limits (newuser-limits module). "New" = younger than
  // newuser_period_days (0 = nobody). Staff are never limited.
  setting("newuser_period_days", "spam", INT, 1, "newuserPeriodDays", { min: 0, max: 365 }),
  setting("newuser_max_links", "spam", INT, 2, "newuserMaxLinks", { min: 0, max: 50 }),
  setting("newuser_max_embedded_media", "spam", INT, 1, "newuserMaxMedia", { min: 0, max: 50 }),
  setting("newuser_max_mentions_per_post", "spam", INT, 2, "newuserMaxMentions", { min: 0, max: 10 }),
  setting("newuser_max_replies_per_topic", "spam", INT, 3, "newuserMaxReplies", { min: 1, max: 1000 }),
  // Open assignments one admin can hold.
  setting("max_assigned_topics", "posting", INT, 10, "maxAssignedTopics", { min: 1, max: 1000 }),
  // Public posts a member needs before new ones skip the queue.
  setting("approve_post_count", "spam", INT, 1, "approvePostCount", { min: 1, max: 100 }),
  // Distinct flaggers that hide a post: low 5, medium 3, high 2.
  setting("hide_post_sensitivity", "spam", ENUM, "medium", "hidePostSensitivity", { choices: choices("low", "medium", "high") }),
  // Server drafts: the per-member cap and how long untouched ones are kept.
  setting("max_drafts_per_user", "posting", INT, 100, "maxDraftsPerUser", { min: 1, max: 1000 }),
  setting("delete_drafts_older_than_n_days", "posting", INT, 180, "deleteDraftsOlderThan", { min: 1, max: 3650 }),
  // Report claiming on the queue: off, optional (the default here) or required.
  setting("reviewable_claiming", "spam", ENUM, "optional", "reviewableClaiming", {
    choices: choices("disabled", "optional", "required"),
  }),
  // Feed chip order and what a bare "/" shows. Presentation only: every list
  // keeps its own server-side checks.
  setting("top_menu", "basic", STRING, "latest|new|unread|hot|categories", "topMenu", {
    format: "top-menu", maxLength: 300, public: true,
  }),
  setting("default_homepage", "basic", ENUM, "", "defaultHomepage", { choices: choices("", "latest", "new"), public: true }),
  // The about page's one-line blurb (rides GET /api/about only).
  setting("site_description", "basic", STRING, "", "siteDescription", { maxLength: 500 }),
  // Welcome banner and message (welcome module; never public).
  setting("enable_welcome_banner", "basic", BOOL, true, "enableWelcomeBanner"),
  setting("welcome_banner_text", "basic", STRING, "", "welcomeBannerText", { maxLength: 280 }),
  setting("welcome_banner_new_member_days", "basic", INT, 7, "welcomeBannerNewMemberDays", { min: 0, max: 365 }),
  setting("send_welcome_message", "users", BOOL, true, "sendWelcomeMessage"),
  setting("welcome_message_text", "users", STRING, "", "welcomeMessageText", { maxLength: 200 }),
  // What other servers send waits for an admin (fediverse module).
  setting("fediverse_review_replies", "spam", BOOL, true, "fediverseReviewReplies"),
  setting("fediverse_review_threads", "spam", BOOL, true, "fediverseReviewThreads"),
  // Auto-translate with Gemma instead of m2m100 (the translate module must be on too).
  setting("translation_use_gemma", "localization", BOOL, false, "translationUseGemma"),
  // Readers' browsers translate by themselves (api/translate-models.js).
  setting("translation_on_device", "localization", BOOL, false, "translationOnDevice", { public: true }),
]);

const BY_KEY = new Map(SETTINGS.map((entry) => [entry.key, entry]));

export const settingByKey = (key) => BY_KEY.get(key) ?? null;
export const storedKey = (key) => SETTING_KEY_PREFIX + key;

// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const EMAIL = /^[^\s@<>"'`\\]+@[^\s@<>"'`\\]+\.[^\s@<>"'`\\]+$/;

function cleanNumber(entry, value, whole) {
  const ok = typeof value === "number" && (whole ? Number.isInteger(value) : Number.isFinite(value));
  if (!ok) throw new HttpError(400, whole ? "send a whole number for that setting." : "send a number for that setting.");
  if (value < (entry.min ?? -Infinity) || value > (entry.max ?? Infinity)) {
    throw new HttpError(400, `pick a number from ${entry.min} to ${entry.max}.`);
  }
  return value;
}

function cleanText(entry, value) {
  if (typeof value !== "string") throw new HttpError(400, "send that setting as text.");
  const text = value.trim();
  if (CONTROL_CHARACTERS.test(text)) throw new HttpError(400, "keep that setting to one line of plain text.");
  if (text.length > (entry.maxLength ?? Infinity)) {
    throw new HttpError(400, `keep that setting to ${entry.maxLength} characters or fewer.`);
  }
  switch (entry.format) {
    case "username-list":
      return cleanReservedList(text);
    case "top-menu":
      return cleanTopMenu(text);
    case "emoji-list":
      try {
        return cleanEmojiList(text);
      } catch (error) {
        throw new HttpError(400, error.message === "too-many"
          ? `keep the reaction set to ${MAX_REACTION_SET} emoji or fewer.`
          : "only emoji go in the reaction set, separated by spaces.");
      }
    case "email":
      if (text && !EMAIL.test(text)) throw new HttpError(400, "that needs to be an email address, like someone@example.com.");
      return text;
    case "emoji":
      if (!isSingleEmoji(text)) throw new HttpError(400, "pick one emoji for that.");
      return text;
    case "url": {
      if (!text) return text;
      const link = safeLegalUrl(text);
      if (!link) throw new HttpError(400, "that needs to be an https:// link or a path on this site, like /terms.");
      return link;
    }
    default:
      return text;
  }
}

/** The normalised value, or a 400 the owner can act on. Used on writes and stored reads. */
export function cleanValue(entry, value) {
  switch (entry.type) {
    case BOOL:
      if (typeof value !== "boolean") throw new HttpError(400, "send true or false for that setting.");
      return value;
    case INT:
      return cleanNumber(entry, value, true);
    case FLOAT:
      return cleanNumber(entry, value, false);
    case ENUM:
      if (!(entry.choices ?? []).includes(value)) throw new HttpError(400, "pick one of the listed choices.");
      return value;
    case STRING:
      return cleanText(entry, value);
    default:
      throw new Error("unknown setting type: " + entry.type);
  }
}

const isTextType = (entry) => entry.type === STRING || entry.type === ENUM;

/** Value -> stored text. Booleans and numbers are stored as JSON. */
export const encodeValue = (entry, value) => (isTextType(entry) ? value : JSON.stringify(value));

function decodeValue(entry, raw) {
  try {
    return cleanValue(entry, isTextType(entry) ? raw : JSON.parse(raw));
  } catch {
    return undefined;
  }
}

// Access switches that must not open up when the database hiccups: a failed
// read treats them as on.
export const FAIL_CLOSED_ON_READ_ERROR = Object.freeze({ login_required: true, invite_only: true });

/** The owner's stored values, decoded. null rows mean the read failed. */
export function decodeSettingRows(rows) {
  if (rows === null) return new Map(Object.entries(FAIL_CLOSED_ON_READ_ERROR));
  const stored = new Map();
  for (const row of rows) {
    const entry = settingByKey(String(row.key).slice(SETTING_KEY_PREFIX.length));
    const value = entry && decodeValue(entry, String(row.value ?? ""));
    if (entry && value !== undefined) stored.set(entry.key, value);
  }
  return stored;
}

/** The stored values as they are right now, past every copy. */
export const readSettingRows = async (env) => decodeSettingRows((await readOwnerConfig(env)).settings);

/** key -> { value, changed } for every setting. */
export function resolveSettings(stored = new Map()) {
  return new Map(SETTINGS.map((entry) => [
    entry.key,
    stored.has(entry.key) ? { value: stored.get(entry.key), changed: true } : { value: entry.default, changed: false },
  ]));
}

// Decoded once per request, however many callers ask.
const perRequest = new WeakMap();

export function settingStates(env, request = null) {
  const cached = request ? perRequest.get(request) : undefined;
  if (cached) return cached;
  const pending = ownerConfig(env, request).then(({ settings }) => resolveSettings(decodeSettingRows(settings)));
  if (request) perRequest.set(request, pending);
  return pending;
}

/** After a save: this request and every later one here see the new values. */
export function forgetSettingStates(request) {
  forgetOwnerConfig();
  if (request) perRequest.delete(request);
}

export async function getSetting(env, key, request = null) {
  if (!BY_KEY.has(key)) throw new Error("unknown setting: " + key);
  return (await settingStates(env, request)).get(key).value;
}

export async function getNumberSetting(env, key, request = null) {
  const value = await getSetting(env, key, request);
  if (typeof value !== "number") throw new Error("not a numeric setting: " + key);
  return value;
}

/** Public settings the owner changed, { key: value }. Rides the page shell and GET /api/site. */
export async function publicSettings(env, request = null) {
  const states = await settingStates(env, request);
  return Object.fromEntries(SETTINGS
    .filter((entry) => entry.public && states.get(entry.key).changed)
    .map((entry) => [entry.key, states.get(entry.key).value]));
}
