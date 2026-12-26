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

// Site settings (Discourse-parity G1, owner ask 2026-12-16): the typed
// switchboard behind the desk's Site settings page. Modelled on Discourse's
// admin site settings (config/site_settings.yml, GPL-2.0-or-later; the idea
// and category names, not its code): every setting has a category, a type,
// a default and a translated label + description, and the owner can reset any
// of them to its default.
//
// Two kinds of row share the page:
//   - modules (api/core/modules.ts): whole features on or off, stored in
//     instance_modules; each module entry names its category;
//   - typed settings (SETTINGS below): one value each, stored in the
//     existing site_settings table under "setting.<key>" so they can never
//     collide with branding, rules or maintenance rows.
// A stored value is validated again when read; anything that no longer fits
// (a removed choice, an out-of-range number) falls back to the default.
import { boundForumDb, type ForumDb } from "./forum-db.ts";
import { cachedRawConfig, forgetConfigCache, SETTING_ROWS_SQL, type SettingRow } from "./config-cache.ts";
import { cleanReservedList } from "./username-rules.ts";
import { HttpError } from "./http.ts";
import { safeLegalUrl } from "../../src/client/site-settings.ts";
import { LOCALES } from "../../src/client/i18n.ts";
import { cleanTopMenu } from "../../src/client/top-menu.ts";
import { cleanEmojiList, DEFAULT_MAIN_REACTION, DEFAULT_REACTION_SET, isSingleEmoji, MAX_REACTION_SET } from "../../src/client/reaction-set.ts";

export const SETTING_KEY_PREFIX = "setting.";

// Discourse's category names, in Discourse's order, for the features this
// forum has. A category with nothing in it is hidden by the page.
export const SETTING_CATEGORIES = Object.freeze([
  "basic", "posting", "users", "chat", "onebox", "search", "spam", "ai", "localization", "dashboard",
].map((id) => Object.freeze({ id, labelKey: "siteSettings.category." + id })));

export const SETTING_TYPES = Object.freeze({ BOOL: "bool", INT: "int", FLOAT: "float", STRING: "string", ENUM: "enum" });

// One registry row. min/max only on numbers, maxLength/format on text,
// choices on enums; public rows ride the page shell (see SETTINGS).
export interface SettingEntry {
  readonly key: string;
  readonly category: string;
  readonly type: string;
  readonly default: unknown;
  readonly labelKey: string;
  readonly descriptionKey: string;
  readonly public: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly maxLength?: number;
  readonly format?: string;
  readonly choices?: readonly unknown[];
}
// The effective value of one setting and whether the owner changed it.
export interface SettingState { readonly value: unknown; readonly changed: boolean }
export type SettingStates = Map<string, SettingState>;
// Only D1 is read; tests and health probes pass partial envs (or none).
export type SettingsEnv = { readonly FORUM_DB?: ForumDb | undefined } | null | undefined;

const setting = (fields: Omit<SettingEntry, "public"> & { readonly public?: boolean }): SettingEntry =>
  Object.freeze({ public: false, ...fields });

// public: the effective value rides the page shell (meta site-settings) and
// GET /api/site, so it must never hold anything private.
export const SETTINGS = Object.freeze([
  // Discourse global_notice (A3): one line shown on top of every page.
  setting({
    key: "global_notice", category: "basic", type: SETTING_TYPES.STRING, default: "", maxLength: 300,
    labelKey: "siteSettings.label.globalNotice", descriptionKey: "siteSettings.desc.globalNotice", public: true,
  }),
  // Discourse enable_markdown_typographer (B6): smart quotes, dashes, ellipses
  // and (c)/(r)/(tm) in post text. Discourse ships it on; here it starts off.
  setting({
    key: "enable_markdown_typographer", category: "posting", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.typographer", descriptionKey: "siteSettings.desc.typographer", public: true,
  }),
  // Discourse post_edit_time_limit / editing_grace_period(_max_diff) (A22):
  // all off. See api/core/edit-rules.ts for why grace is narrower here.
  setting({
    key: "post_edit_time_limit", category: "posting", type: SETTING_TYPES.INT, default: 0, min: 0, max: 525600,
    labelKey: "siteSettings.label.postEditTimeLimit", descriptionKey: "siteSettings.desc.postEditTimeLimit",
  }),
  // Discourse gamification point values (C10): what a post, a reply and a
  // received reaction are worth on the leaderboard once the module is on.
  // Defaults match the plain board (post 2, reply 1, reaction 1).
  setting({
    key: "gamification_thread_points", category: "users", type: SETTING_TYPES.INT, default: 2, min: 0, max: 100,
    labelKey: "siteSettings.label.gamificationThreadPoints", descriptionKey: "siteSettings.desc.gamificationThreadPoints",
  }),
  setting({
    key: "gamification_reply_points", category: "users", type: SETTING_TYPES.INT, default: 1, min: 0, max: 100,
    labelKey: "siteSettings.label.gamificationReplyPoints", descriptionKey: "siteSettings.desc.gamificationReplyPoints",
  }),
  setting({
    key: "gamification_reaction_points", category: "users", type: SETTING_TYPES.INT, default: 1, min: 0, max: 100,
    labelKey: "siteSettings.label.gamificationReactionPoints", descriptionKey: "siteSettings.desc.gamificationReactionPoints",
  }),
  setting({
    key: "editing_grace_period", category: "posting", type: SETTING_TYPES.INT, default: 0, min: 0, max: 3600,
    labelKey: "siteSettings.label.editingGracePeriod", descriptionKey: "siteSettings.desc.editingGracePeriod",
  }),
  setting({
    key: "editing_grace_period_max_diff", category: "posting", type: SETTING_TYPES.INT, default: 100, min: 0, max: 10000,
    labelKey: "siteSettings.label.editingGraceMaxDiff", descriptionKey: "siteSettings.desc.editingGraceMaxDiff",
  }),
  // Discourse login_required (A9): guests see only the sign-in page; every
  // content API, feed and agent surface refuses them (api/core/login-required.ts).
  setting({
    key: "login_required", category: "users", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.loginRequired", descriptionKey: "siteSettings.desc.loginRequired", public: true,
  }),
  // Discourse invite_only (E2): new accounts need an invite code staff made
  // (api/invite-codes.ts). Public so the sign-up form can ask for one.
  setting({
    key: "invite_only", category: "users", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.inviteOnly", descriptionKey: "siteSettings.desc.inviteOnly", public: true,
  }),
  // Discourse topic_views_heat_* and topic_post_like_heat_* (A19): view and
  // like counts on cards turn warm, hot, on fire past these. 0 = off (the
  // default here; Discourse ships them on). Public: the cards read them.
  setting({
    key: "topic_views_heat_low", category: "posting", type: SETTING_TYPES.INT, default: 0, min: 0, max: 10000000,
    labelKey: "siteSettings.label.viewsHeatLow", descriptionKey: "siteSettings.desc.viewsHeat", public: true,
  }),
  setting({
    key: "topic_views_heat_medium", category: "posting", type: SETTING_TYPES.INT, default: 0, min: 0, max: 10000000,
    labelKey: "siteSettings.label.viewsHeatMedium", descriptionKey: "siteSettings.desc.viewsHeat", public: true,
  }),
  setting({
    key: "topic_views_heat_high", category: "posting", type: SETTING_TYPES.INT, default: 0, min: 0, max: 10000000,
    labelKey: "siteSettings.label.viewsHeatHigh", descriptionKey: "siteSettings.desc.viewsHeat", public: true,
  }),
  setting({
    key: "topic_post_like_heat_low", category: "posting", type: SETTING_TYPES.FLOAT, default: 0, min: 0, max: 1000,
    labelKey: "siteSettings.label.likeHeatLow", descriptionKey: "siteSettings.desc.likeHeat", public: true,
  }),
  setting({
    key: "topic_post_like_heat_medium", category: "posting", type: SETTING_TYPES.FLOAT, default: 0, min: 0, max: 1000,
    labelKey: "siteSettings.label.likeHeatMedium", descriptionKey: "siteSettings.desc.likeHeat", public: true,
  }),
  setting({
    key: "topic_post_like_heat_high", category: "posting", type: SETTING_TYPES.FLOAT, default: 0, min: 0, max: 1000,
    labelKey: "siteSettings.label.likeHeatHigh", descriptionKey: "siteSettings.desc.likeHeat", public: true,
  }),
  // Discourse automatically_unpin_topics (A4, pin-options module): opening a
  // pinned post unpins it for that reader. On by default like Discourse;
  // does nothing while the module is off.
  setting({
    key: "automatically_unpin_topics", category: "posting", type: SETTING_TYPES.BOOL, default: true,
    labelKey: "siteSettings.label.automaticallyUnpinTopics", descriptionKey: "siteSettings.desc.automaticallyUnpinTopics",
  }),
  // Discourse suggested_topics / suggested_topics_max_days_old (A14,
  // suggested-topics module): how many posts to suggest under a post, and
  // how old (by last activity) they may be; 0 days means no age limit.
  setting({
    key: "suggested_topics", category: "posting", type: SETTING_TYPES.INT, default: 5, min: 0, max: 25,
    labelKey: "siteSettings.label.suggestedTopics", descriptionKey: "siteSettings.desc.suggestedTopics",
  }),
  setting({
    key: "suggested_topics_max_days_old", category: "posting", type: SETTING_TYPES.INT, default: 180, min: 0, max: 3650,
    labelKey: "siteSettings.label.suggestedTopicsMaxDaysOld", descriptionKey: "siteSettings.desc.suggestedTopicsMaxDaysOld",
  }),
  // Composer nudges (A25, the composer-messages module; Discourse's names
  // and defaults): who gets nudged, and when.
  setting({
    key: "educate_until_posts", category: "posting", type: SETTING_TYPES.INT, default: 2, min: 0, max: 1000,
    labelKey: "siteSettings.label.educateUntilPosts", descriptionKey: "siteSettings.desc.educateUntilPosts",
  }),
  setting({
    key: "get_a_room_threshold", category: "posting", type: SETTING_TYPES.INT, default: 3, min: 2, max: 20,
    labelKey: "siteSettings.label.getARoomThreshold", descriptionKey: "siteSettings.desc.getARoomThreshold",
  }),
  setting({
    key: "dont_feed_the_trolls_threshold", category: "posting", type: SETTING_TYPES.INT, default: 2, min: 1, max: 50,
    labelKey: "siteSettings.label.dontFeedTheTrollsThreshold", descriptionKey: "siteSettings.desc.dontFeedTheTrollsThreshold",
  }),
  setting({
    key: "dominating_topic_minimum_percent", category: "posting", type: SETTING_TYPES.INT, default: 40, min: 1, max: 100,
    labelKey: "siteSettings.label.dominatingTopicMinimumPercent", descriptionKey: "siteSettings.desc.dominatingTopicMinimumPercent",
  }),
  setting({
    key: "summary_posts_required", category: "posting", type: SETTING_TYPES.INT, default: 50, min: 2, max: 10000,
    labelKey: "siteSettings.label.summaryPostsRequired", descriptionKey: "siteSettings.desc.summaryPostsRequired",
  }),
  // Discourse allow_users_to_hide_profile (D8): members may hide their
  // profile from everyone but staff (api/core/hidden-profile.ts). Public so
  // the settings page knows to offer the switch.
  setting({
    key: "allow_users_to_hide_profile", category: "users", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.allowHideProfile", descriptionKey: "siteSettings.desc.allowHideProfile", public: true,
  }),
  // Discourse default_hide_presence (D8): new members start invisible in
  // Who's Online until they switch it on.
  setting({
    key: "default_hide_presence", category: "users", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.defaultHidePresence", descriptionKey: "siteSettings.desc.defaultHidePresence",
  }),
  // Discourse default_hide_profile / default_text_size (G15): defaults for
  // members who haven't chosen. default_hide_profile writes a new member's
  // hide_profile row at sign-up (only matters while allow_users_to_hide_profile
  // is on); default_text_size is stamped on <html> by the worker for devices
  // with no saved text size (public/js/text-size.js). Discourse's names and
  // defaults; its smallest/smaller sizes don't exist here.
  setting({
    key: "default_hide_profile", category: "users", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.defaultHideProfile", descriptionKey: "siteSettings.desc.defaultHideProfile",
  }),
  // Named after Discourse's default_locale (read 2026-12-26,
  // https://github.com/discourse/discourse/blob/main/config/site_settings.yml): the language everyone starts in until they pick
  // their own. "" follows each visitor's browser. The first-run form sets it.
  setting({
    key: "default_locale", category: "localization", type: SETTING_TYPES.ENUM,
    choices: Object.freeze(["", ...LOCALES.map((locale) => locale.code)]),
    default: "", labelKey: "siteSettings.label.defaultLocale", descriptionKey: "siteSettings.desc.defaultLocale", public: true,
  }),
  setting({
    key: "default_text_size", category: "users", type: SETTING_TYPES.ENUM, choices: Object.freeze(["normal", "larger", "largest"]),
    default: "normal", labelKey: "siteSettings.label.defaultTextSize", descriptionKey: "siteSettings.desc.defaultTextSize", public: true,
  }),
  // Discourse password rules (E5): only ever stricter than the built-in
  // 12-128 characters. Public so the sign-up form can show the rule.
  // Discourse min/max_username_length and reserved_usernames (D10): sign-up
  // only, can only narrow the 3-24 shape (api/core/username-rules.ts).
  setting({
    key: "min_username_length", category: "users", type: SETTING_TYPES.INT, default: 3, min: 3, max: 24,
    labelKey: "siteSettings.label.minUsernameLength", descriptionKey: "siteSettings.desc.minUsernameLength", public: true,
  }),
  setting({
    key: "max_username_length", category: "users", type: SETTING_TYPES.INT, default: 24, min: 3, max: 24,
    labelKey: "siteSettings.label.maxUsernameLength", descriptionKey: "siteSettings.desc.maxUsernameLength", public: true,
  }),
  setting({
    key: "reserved_usernames", category: "users", type: SETTING_TYPES.STRING, format: "username-list", default: "",
    maxLength: 2000, labelKey: "siteSettings.label.reservedUsernames", descriptionKey: "siteSettings.desc.reservedUsernames",
  }),
  // Kids 9-12 with a parent's consent (COPPA, 2026-12-21, migration 0132,
  // docs/kid-accounts.md). OFF by default: 13+ stays the rule until a
  // responsible adult reviews the whole flow and Wempo says to switch it on.
  // Even ON it does nothing until outgoing mail is set up and the inbox below
  // is filled in (kidAccountsActive in api/core/kid-switch.ts).
  setting({
    key: "kid_accounts_enabled", category: "users", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.kidAccountsEnabled", descriptionKey: "siteSettings.desc.kidAccountsEnabled",
    // Public so the sign-in page can show the "i'm a parent" link.
    public: true,
  }),
  // Where parents email the signed consent form (Wempo 2026-12-21: "they
  // email it to me"). The address is shown to parents on the consent page.
  setting({
    key: "kid_consent_inbox", category: "users", type: SETTING_TYPES.STRING, format: "email",
    default: "itswempo@wempos-forum.com", maxLength: 254,
    labelKey: "siteSettings.label.kidConsentInbox", descriptionKey: "siteSettings.desc.kidConsentInbox",
  }),
  // GDPR article 8 ages, for optional things that rest on consent: only the
  // recovery email today (api/core/eu-consent-ages.ts). Never an account.
  setting({
    key: "eu_consent_age_enforced", category: "users", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.euConsentAgeEnforced", descriptionKey: "siteSettings.desc.euConsentAgeEnforced",
  }),
  // Minimum ages for using social networks, new sign-ups only
  // (api/core/national-minimum-ages.ts). Not public: the form gives no hint.
  setting({
    key: "national_minimum_age_enforced", category: "users", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.nationalMinimumAgeEnforced", descriptionKey: "siteSettings.desc.nationalMinimumAgeEnforced",
  }),
  // Visitors from GB get a 451 instead of the forum (api/core/uk-block.ts).
  setting({
    key: "uk_block_enabled", category: "users", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.ukBlockEnabled", descriptionKey: "siteSettings.desc.ukBlockEnabled",
  }),
  setting({
    key: "min_password_length", category: "users", type: SETTING_TYPES.INT, default: 12, min: 12, max: 128,
    labelKey: "siteSettings.label.minPasswordLength", descriptionKey: "siteSettings.desc.minPasswordLength", public: true,
  }),
  setting({
    key: "password_unique_characters", category: "users", type: SETTING_TYPES.INT, default: 0, min: 0, max: 20,
    labelKey: "siteSettings.label.passwordUniqueCharacters", descriptionKey: "siteSettings.desc.passwordUniqueCharacters",
    public: true,
  }),
  // Discourse max_new_accounts_per_registration_ip (E6): 0 = no cap. Counted
  // per day under a peppered hash of the address; the address itself is
  // never stored (api/core/signup-ip-cap.ts).
  setting({
    key: "max_new_accounts_per_registration_ip", category: "users", type: SETTING_TYPES.INT, default: 0, min: 0, max: 100,
    labelKey: "siteSettings.label.maxAccountsPerIp", descriptionKey: "siteSettings.desc.maxAccountsPerIp",
  }),
  // Discourse legal links (G16): tos_url, privacy_policy_url, faq_url. Empty
  // means no link. tos_url and privacy_policy_url default to the built-in
  // pages (/terms, /privacy, api/legal.ts) so the footer and the sign-up
  // consent boxes always have something to link to. https:// or a same-site path only (safeLegalUrl); public
  // so the footer can show them.
  setting({
    key: "tos_url", category: "basic", type: SETTING_TYPES.STRING, format: "url", default: "/terms", maxLength: 500,
    labelKey: "siteSettings.label.tosUrl", descriptionKey: "siteSettings.desc.tosUrl", public: true,
  }),
  setting({
    key: "privacy_policy_url", category: "basic", type: SETTING_TYPES.STRING, format: "url", default: "/privacy", maxLength: 500,
    labelKey: "siteSettings.label.privacyPolicyUrl", descriptionKey: "siteSettings.desc.privacyPolicyUrl", public: true,
  }),
  setting({
    key: "faq_url", category: "basic", type: SETTING_TYPES.STRING, format: "url", default: "", maxLength: 500,
    labelKey: "siteSettings.label.faqUrl", descriptionKey: "siteSettings.desc.faqUrl", public: true,
  }),
  // Discourse old_post_notice_days / returning_users_days (A9, the
  // post-notices module): automatic notices stop showing on posts older
  // than old_post_notice_days; returning_users_days is the gap that makes
  // a post a "returning member" one (0 = never). Discourse's names/defaults.
  setting({
    key: "old_post_notice_days", category: "posting", type: SETTING_TYPES.INT, default: 14, min: 0, max: 36500,
    labelKey: "siteSettings.label.oldPostNoticeDays", descriptionKey: "siteSettings.desc.oldPostNoticeDays",
  }),
  setting({
    key: "returning_users_days", category: "posting", type: SETTING_TYPES.INT, default: 120, min: 0, max: 36500,
    labelKey: "siteSettings.label.returningUsersDays", descriptionKey: "siteSettings.desc.returningUsersDays",
  }),
  // Discourse canned_replies_groups (C6, the discourse-templates module):
  // who may insert canned replies. staff (the default, like Discourse) or
  // every signed-in member. Only staff ever write them. Public so the
  // composer can hide the button; the server checks it again.
  setting({
    key: "canned_replies_groups", category: "posting", type: SETTING_TYPES.ENUM,
    choices: Object.freeze(["staff", "members"]), default: "staff",
    labelKey: "siteSettings.label.cannedRepliesGroups", descriptionKey: "siteSettings.desc.cannedRepliesGroups", public: true,
  }),
  // Discourse edit_wiki_post_allowed_groups and self_wiki_allowed_groups (A6,
  // the wiki-posts module): who may edit a wiki post (members by default,
  // Discourse's trust level 1) and who may turn their own post into a wiki
  // (staff by default: there is no trust level 3 here). Staff can always do
  // both. Public so posts can show the buttons; api/wiki-posts.ts checks again.
  setting({
    key: "edit_wiki_post_allowed_groups", category: "posting", type: SETTING_TYPES.ENUM,
    choices: Object.freeze(["members", "staff"]), default: "members",
    labelKey: "siteSettings.label.editWikiGroups", descriptionKey: "siteSettings.desc.editWikiGroups", public: true,
  }),
  setting({
    key: "self_wiki_allowed_groups", category: "posting", type: SETTING_TYPES.ENUM,
    choices: Object.freeze(["staff", "members"]), default: "staff",
    labelKey: "siteSettings.label.selfWikiGroups", descriptionKey: "siteSettings.desc.selfWikiGroups", public: true,
  }),
  // Discourse post_voting_undo_vote_action_window (C3, the
  // discourse-post-voting module): minutes a vote can be taken back or
  // flipped; 0 makes votes final at once. api/post-votes.ts checks it.
  setting({
    key: "post_voting_undo_vote_action_window", category: "posting", type: SETTING_TYPES.INT, default: 10, min: 0, max: 1440,
    labelKey: "siteSettings.label.postVotingUndoWindow", descriptionKey: "siteSettings.desc.postVotingUndoWindow",
  }),
  // Discourse discourse_reactions_enabled_reactions and
  // discourse_reactions_reaction_for_like (C5, the discourse-reactions
  // module): the emoji people can react with (Unicode only, up to 10,
  // public/js/reaction-set.js), and the one shown on the one-click like.
  // Public so posts can draw the picker; the server checks the set again.
  setting({
    key: "discourse_reactions_enabled_reactions", category: "posting", type: SETTING_TYPES.STRING, format: "emoji-list",
    default: DEFAULT_REACTION_SET, maxLength: 200,
    labelKey: "siteSettings.label.reactionSet", descriptionKey: "siteSettings.desc.reactionSet", public: true,
  }),
  setting({
    key: "discourse_reactions_reaction_for_like", category: "posting", type: SETTING_TYPES.STRING, format: "emoji",
    default: DEFAULT_MAIN_REACTION, maxLength: 32,
    labelKey: "siteSettings.label.mainReaction", descriptionKey: "siteSettings.desc.mainReaction", public: true,
  }),
  // Discourse allow_solved_on_all_topics (C1, the discourse-solved module):
  // answers can be marked on posts in every board, not just the help board.
  setting({
    key: "allow_solved_on_all_topics", category: "posting", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.solvedAllTopics", descriptionKey: "siteSettings.desc.solvedAllTopics",
  }),
  // Discourse newuser_max_* (F4, the newuser-limits module): limits on new
  // members' posts, replies and edits. There are no trust levels, so "new"
  // is an account younger than newuser_period_days (0 = nobody is new).
  // Staff are never limited. api/newuser-limits.ts checks them.
  // The daily crawler budget (api/core/crawler-budget.ts): the percent of the
  // free plan's daily Worker requests and D1 rows read that crawlers and AI
  // agents may use before they get a 503 until 00:00 UTC. Members are never
  // counted or blocked. 0 turns every crawler away; 100 lets them use all of it.
  setting({
    key: "crawler_share_percent", category: "spam", type: SETTING_TYPES.INT, default: 20, min: 0, max: 100,
    labelKey: "siteSettings.label.crawlerShare", descriptionKey: "siteSettings.desc.crawlerShare",
  }),
  setting({
    key: "newuser_period_days", category: "spam", type: SETTING_TYPES.INT, default: 1, min: 0, max: 365,
    labelKey: "siteSettings.label.newuserPeriodDays", descriptionKey: "siteSettings.desc.newuserPeriodDays",
  }),
  setting({
    key: "newuser_max_links", category: "spam", type: SETTING_TYPES.INT, default: 2, min: 0, max: 50,
    labelKey: "siteSettings.label.newuserMaxLinks", descriptionKey: "siteSettings.desc.newuserMaxLinks",
  }),
  setting({
    key: "newuser_max_embedded_media", category: "spam", type: SETTING_TYPES.INT, default: 1, min: 0, max: 50,
    labelKey: "siteSettings.label.newuserMaxMedia", descriptionKey: "siteSettings.desc.newuserMaxMedia",
  }),
  setting({
    key: "newuser_max_mentions_per_post", category: "spam", type: SETTING_TYPES.INT, default: 2, min: 0, max: 10,
    labelKey: "siteSettings.label.newuserMaxMentions", descriptionKey: "siteSettings.desc.newuserMaxMentions",
  }),
  setting({
    key: "newuser_max_replies_per_topic", category: "spam", type: SETTING_TYPES.INT, default: 3, min: 1, max: 1000,
    labelKey: "siteSettings.label.newuserMaxReplies", descriptionKey: "siteSettings.desc.newuserMaxReplies",
  }),
  // Discourse max_assigned_topics (C2, the discourse-assign module): how many
  // open assignments one admin can hold at a time.
  setting({
    key: "max_assigned_topics", category: "posting", type: SETTING_TYPES.INT, default: 10, min: 1, max: 1000,
    labelKey: "siteSettings.label.maxAssignedTopics", descriptionKey: "siteSettings.desc.maxAssignedTopics",
  }),
  // Discourse approve_post_count (F1, the approve-post-count module): how
  // many public posts a member needs before new ones skip the admin queue.
  setting({
    key: "approve_post_count", category: "spam", type: SETTING_TYPES.INT, default: 1, min: 1, max: 100,
    labelKey: "siteSettings.label.approvePostCount", descriptionKey: "siteSettings.desc.approvePostCount",
  }),
  // Discourse hide_post_sensitivity (F3, the hide-post-sensitivity module):
  // how many distinct members flagging a post hides it (low 5, medium 3,
  // high 2; there are no trust-weighted scores here).
  setting({
    key: "hide_post_sensitivity", category: "spam", type: SETTING_TYPES.ENUM,
    choices: Object.freeze(["low", "medium", "high"]), default: "medium",
    labelKey: "siteSettings.label.hidePostSensitivity", descriptionKey: "siteSettings.desc.hidePostSensitivity",
  }),
  // Discourse max_drafts_per_user / delete_drafts_older_than_n_days (A23, the
  // server-drafts module): the per-member draft cap (oldest evicted first)
  // and how long an untouched server draft is kept.
  setting({
    key: "max_drafts_per_user", category: "posting", type: SETTING_TYPES.INT, default: 100, min: 1, max: 1000,
    labelKey: "siteSettings.label.maxDraftsPerUser", descriptionKey: "siteSettings.desc.maxDraftsPerUser",
  }),
  setting({
    key: "delete_drafts_older_than_n_days", category: "posting", type: SETTING_TYPES.INT, default: 180, min: 1, max: 3650,
    labelKey: "siteSettings.label.deleteDraftsOlderThan", descriptionKey: "siteSettings.desc.deleteDraftsOlderThan",
  }),
  // Discourse reviewable_claiming (F8): how report claiming works on the
  // desk queue. disabled = no claim buttons and claims refused; optional =
  // claim if you like (this forum's behaviour since v5.43, so it's the
  // default here, where Discourse defaults to disabled); required = a
  // report can only be resolved by the admin holding its claim.
  setting({
    key: "reviewable_claiming", category: "spam", type: SETTING_TYPES.ENUM,
    choices: Object.freeze(["disabled", "optional", "required"]), default: "optional",
    labelKey: "siteSettings.label.reviewableClaiming", descriptionKey: "siteSettings.desc.reviewableClaiming",
  }),
  // Discourse top_menu / default_homepage (G5, the top-menu module): the
  // order of the feed chips and what a bare "/" shows. Same names and
  // defaults as Discourse's; items with no page here are kept but skipped
  // (public/js/top-menu.js). Presentation only: every list keeps its own
  // server-side checks (Discourse's GHSA-v3h7-c287-pfg9 leaked homepage
  // content to guests on login-required sites).
  setting({
    key: "top_menu", category: "basic", type: SETTING_TYPES.STRING, format: "top-menu",
    default: "latest|new|unread|hot|categories", maxLength: 300,
    labelKey: "siteSettings.label.topMenu", descriptionKey: "siteSettings.desc.topMenu", public: true,
  }),
  setting({
    key: "default_homepage", category: "basic", type: SETTING_TYPES.ENUM, choices: Object.freeze(["", "latest", "new"]),
    default: "", labelKey: "siteSettings.label.defaultHomepage", descriptionKey: "siteSettings.desc.defaultHomepage", public: true,
  }),
  // Discourse site_description (D12): the one-line blurb on the about page.
  // Not public: it rides GET /api/about only, behind the about module.
  setting({
    key: "site_description", category: "basic", type: SETTING_TYPES.STRING, default: "", maxLength: 500,
    labelKey: "siteSettings.label.siteDescription", descriptionKey: "siteSettings.desc.siteDescription",
  }),
  // Discourse enable_welcome_banner / send_welcome_message (D11), plus our
  // own text and "new member" window. They only act while the "welcome"
  // module is on (api/welcome.ts). Not public: the banner text rides
  // GET /api/welcome, which guests on a login-required forum can't reach.
  setting({
    key: "enable_welcome_banner", category: "basic", type: SETTING_TYPES.BOOL, default: true,
    labelKey: "siteSettings.label.enableWelcomeBanner", descriptionKey: "siteSettings.desc.enableWelcomeBanner",
  }),
  setting({
    key: "welcome_banner_text", category: "basic", type: SETTING_TYPES.STRING, default: "", maxLength: 280,
    labelKey: "siteSettings.label.welcomeBannerText", descriptionKey: "siteSettings.desc.welcomeBannerText",
  }),
  setting({
    key: "welcome_banner_new_member_days", category: "basic", type: SETTING_TYPES.INT, default: 7, min: 0, max: 365,
    labelKey: "siteSettings.label.welcomeBannerNewMemberDays",
    descriptionKey: "siteSettings.desc.welcomeBannerNewMemberDays",
  }),
  setting({
    key: "send_welcome_message", category: "users", type: SETTING_TYPES.BOOL, default: true,
    labelKey: "siteSettings.label.sendWelcomeMessage", descriptionKey: "siteSettings.desc.sendWelcomeMessage",
  }),
  setting({
    key: "welcome_message_text", category: "users", type: SETTING_TYPES.STRING, default: "", maxLength: 200,
    labelKey: "siteSettings.label.welcomeMessageText", descriptionKey: "siteSettings.desc.welcomeMessageText",
  }),
  // Auto-translate with Gemma 4 instead of m2m100 (api/post-translations.ts,
  // owner-approved trial 2026-12-17). Off by default; the translate module
  // still has to be on.
  setting({
    key: "translation_use_gemma", category: "localization", type: SETTING_TYPES.BOOL, default: false,
    labelKey: "siteSettings.label.translationUseGemma", descriptionKey: "siteSettings.desc.translationUseGemma",
  }),
]);

const BY_KEY = new Map(SETTINGS.map((entry) => [entry.key, entry]));
export const settingByKey = (key: string): SettingEntry | null => BY_KEY.get(key) ?? null;
export const storedKey = (key: string): string => SETTING_KEY_PREFIX + key;

// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

// cleanValue(entry, value) -> the normalised value, or throws HttpError 400
// with a message the owner can act on. Used for writes and stored reads.
export function cleanValue(entry: SettingEntry, value: unknown): unknown {
  switch (entry.type) {
    case SETTING_TYPES.BOOL:
      if (typeof value !== "boolean") throw new HttpError(400, "send true or false for that setting.");
      return value;
    case SETTING_TYPES.INT: {
      if (typeof value !== "number" || !Number.isInteger(value)) {
        throw new HttpError(400, "send a whole number for that setting.");
      }
      if (value < (entry.min ?? -Infinity) || value > (entry.max ?? Infinity)) {
        throw new HttpError(400, `pick a number from ${entry.min} to ${entry.max}.`);
      }
      return value;
    }
    case SETTING_TYPES.FLOAT: {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new HttpError(400, "send a number for that setting.");
      }
      if (value < (entry.min ?? -Infinity) || value > (entry.max ?? Infinity)) {
        throw new HttpError(400, `pick a number from ${entry.min} to ${entry.max}.`);
      }
      return value;
    }
    case SETTING_TYPES.ENUM:
      if (!(entry.choices ?? []).includes(value)) throw new HttpError(400, "pick one of the listed choices.");
      return value;
    case SETTING_TYPES.STRING: {
      if (typeof value !== "string") throw new HttpError(400, "send that setting as text.");
      const text = value.trim();
      if (CONTROL_CHARACTERS.test(text)) throw new HttpError(400, "keep that setting to one line of plain text.");
      if (text.length > (entry.maxLength ?? Infinity)) {
        throw new HttpError(400, `keep that setting to ${entry.maxLength} characters or fewer.`);
      }
      if (entry.format === "username-list") return cleanReservedList(text);
      if (entry.format === "top-menu") return cleanTopMenu(text);
      if (entry.format === "emoji-list") {
        try {
          return cleanEmojiList(text);
        } catch (error) {
          throw new HttpError(400, error instanceof Error && error.message === "too-many"
            ? `keep the reaction set to ${MAX_REACTION_SET} emoji or fewer.`
            : "only emoji go in the reaction set, separated by spaces.");
        }
      }
      if (entry.format === "email" && text && !/^[^\s@<>"'`\\]+@[^\s@<>"'`\\]+\.[^\s@<>"'`\\]+$/.test(text)) {
        throw new HttpError(400, "that needs to be an email address, like someone@example.com.");
      }
      if (entry.format === "emoji" && !isSingleEmoji(text)) throw new HttpError(400, "pick one emoji for that.");
      if (entry.format === "url" && text) {
        const link = safeLegalUrl(text);
        if (!link) throw new HttpError(400, "that needs to be an https:// link or a path on this site, like /terms.");
        return link;
      }
      return text;
    }
    default:
      throw new Error("Unknown setting type: " + entry.type);
  }
}

// Stored text <-> value. Booleans and numbers are stored as JSON text.
export const encodeValue = (entry: SettingEntry, value: unknown): unknown =>
  (entry.type === SETTING_TYPES.STRING || entry.type === SETTING_TYPES.ENUM ? value : JSON.stringify(value));

function decodeValue(entry: SettingEntry, raw: string): unknown {
  try {
    const value = entry.type === SETTING_TYPES.STRING || entry.type === SETTING_TYPES.ENUM ? raw : JSON.parse(raw);
    return cleanValue(entry, value);
  } catch {
    return undefined;
  }
}

// Access switches that must not quietly open up when D1 hiccups: a failed
// read treats them as on (a guest sees the sign-in page for a moment rather
// than the whole forum). uk_block_enabled only ever matters to a GB request.
export const FAIL_CLOSED_ON_READ_ERROR = Object.freeze({ login_required: true, invite_only: true, uk_block_enabled: true });

// The owner's stored rows, decoded. A failed read (rows === null) falls
// back to the defaults, like the modules do, except the access switches
// above, which fail closed.
export function decodeSettingRows(rows: readonly SettingRow[] | null): Map<string, unknown> {
  const decoded = new Map<string, unknown>();
  if (rows === null) {
    for (const [key, value] of Object.entries(FAIL_CLOSED_ON_READ_ERROR)) decoded.set(key, value);
    return decoded;
  }
  for (const row of rows) {
    const entry = settingByKey(String(row.key).slice(SETTING_KEY_PREFIX.length));
    if (!entry) continue;
    const value = decodeValue(entry, String(row.value ?? ""));
    if (value !== undefined) decoded.set(entry.key, value);
  }
  return decoded;
}

// A fresh read of the owner's rows (no cache). A failed read logs and fails
// closed (decodeSettingRows). No D1 at all (tests, health probes) is plain
// defaults.
export async function readSettingRows(env: SettingsEnv): Promise<Map<string, unknown>> {
  const db = boundForumDb(env);
  if (!db) return new Map();
  try {
    const { results } = await db.prepare(SETTING_ROWS_SQL).all<SettingRow>();
    return decodeSettingRows(results || []);
  } catch (error) {
    console.error("Could not read the site settings; using the defaults (access switches closed):", error);
    return decodeSettingRows(null);
  }
}

// resolveSettings(rows) -> Map<key, { value, changed }>
export function resolveSettings(rows: ReadonlyMap<string, unknown> = new Map()): SettingStates {
  return new Map(SETTINGS.map((entry): [string, SettingState] => (rows.has(entry.key)
    ? [entry.key, { value: rows.get(entry.key), changed: true }]
    : [entry.key, { value: entry.default, changed: false }])));
}

// Per-request cache: one answer per request, however many callers ask. It
// sits on the isolate copy (api/core/config-cache.ts: one D1 read per few
// seconds per isolate, dropped at once by a desk write, never kept after a
// failed read, so login_required/invite_only fail closed).
const requestCache = new WeakMap<Request, Promise<SettingStates>>();

export function settingStates(env: SettingsEnv, request: Request | null = null): Promise<SettingStates> {
  const key = request && typeof request === "object" ? request : null;
  const cached = key ? requestCache.get(key) : undefined;
  if (cached) return cached;
  const pending = cachedRawConfig(env, key).then((raw) => resolveSettings(decodeSettingRows(raw.settings)));
  if (key) requestCache.set(key, pending);
  return pending;
}

// After a desk write: this request reads the new state, and so does every
// later request in this isolate.
export function forgetSettingStates(request: Request | null | undefined): void {
  forgetConfigCache();
  if (request && typeof request === "object") requestCache.delete(request);
}

export async function getSetting(env: SettingsEnv, key: string, request: Request | null = null): Promise<unknown> {
  if (!BY_KEY.has(key)) throw new Error("Unknown setting: " + key);
  return (await settingStates(env, request)).get(key)?.value;
}

// getNumberSetting(env, key, request) -> an INT/FLOAT setting's value. Stored
// values pass cleanValue and every numeric default is a number, so anything
// else means the key isn't a numeric setting: a bug, not bad data.
export async function getNumberSetting(env: SettingsEnv, key: string, request: Request | null = null): Promise<number> {
  const value = await getSetting(env, key, request);
  if (typeof value !== "number") throw new Error("Not a numeric setting: " + key);
  return value;
}

// The public settings that differ from their default: { key: value }. The
// page shell and GET /api/site carry this; the client falls back to the
// registry default it mirrors (public/js/site-settings.js).
export async function publicSettings(env: SettingsEnv, request: Request | null = null): Promise<Record<string, unknown>> {
  const states = await settingStates(env, request);
  return Object.fromEntries(SETTINGS
    .filter((entry) => entry.public && states.get(entry.key)?.changed)
    .map((entry) => [entry.key, states.get(entry.key)?.value]));
}
