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

// The forum's Worker. Every request comes through here: /api routes, the
// agent surfaces and the static files (the app shell and its assets).

import { anubisCheck, anubisProxy } from "./api/core/anubis.js";
import { HttpError, dispatch, errorReply, json, negotiateApiError, secureResponse, unconditional } from "./api/core/http.js";
import { agentFromRequest, isSignedIn } from "./api/core/agent-auth.js";
import { recordStaffAction } from "./api/core/staff-log.js";
import { serveEmojiStylesheet } from "./api/core/emoji-set.js";
import { assertKeyLetIn } from "./api/core/key-access.js";
import { withCrawlerBudget } from "./api/core/crawler-budget.js";
import { withoutFeedbackCounts } from "./api/core/feedback-counts.js";
import { honestStatus, stampPage } from "./api/core/page-shell.js";
import { boundDb, withRequestDb } from "./api/core/db.js";
import { maybeFlushCounts } from "./api/core/write-behind.js";
import { loginRequiredAgentResponse, privateWhenLoginRequired, requireLoginForApi } from "./api/core/login-required.js";
import { gateModulePath } from "./api/core/modules.js";
import { configuredOrigin } from "./api/core/site.js";
import { handleA2a } from "./api/a2a.js";
import { handleCdnCopy } from "./api/cdn-copy.js";
import { answerDocument, challengeMarkdownRedirect, withChallengeLinks, withDiscoveryHeaders } from "./api/discovery.js";
import { wantsMarkdown } from "./api/markdown-pages.js";
import { handleMcp } from "./api/mcp/server.js";
import { handleVersionRoutes } from "./api/version.js";
import { handleAuthRoutes } from "./api/session.js";
import { handleAccountsV2Routes } from "./api/accounts-v2.js";
import { handleAccountSecurityRoutes } from "./api/account-security.js";
import { handleTotpRoutes } from "./api/twofa.js";
import { handlePasskeyRoutes } from "./api/passkeys.js";
import { handleBrandingRoutes } from "./api/branding.js";
import { handlePronounsRoutes } from "./api/pronouns.js";
import { handleStatusRoutes } from "./api/user-status.js";
import { handleProfileReportRoutes } from "./api/profile-reports.js";
import { handleProfileThemeRoutes } from "./api/profile-theme.js";
import { handleProfileRoutes } from "./api/profiles.js";
import { handleWallRoutes } from "./api/wall.js";
import { handleFollowRoutes } from "./api/follows.js";
import { handleUserCardRoutes } from "./api/user-cards.js";
import { handleUserSummaryRoutes } from "./api/user-summary.js";
import { handleUserFieldRoutes } from "./api/user-fields.js";
import { handleUserDirectoryRoutes } from "./api/user-directory.js";
import { handleProfilePinRoutes } from "./api/profile-pin.js";
import { handleApiKeyRoutes } from "./api/api-keys.js";
import { handleRecoveryEmailRoutes } from "./api/recovery-email.js";
import { handleExportRoutes } from "./api/export.js";
import { handleMaintenanceRoutes, maintenancePage, maintenanceRefusal, maintenanceScene } from "./api/maintenance.js";
import { siteLock } from "./api/site-lock.js";
import { handleSiteSettingsRoutes } from "./api/site-settings.js";
import { handleSiteTextRoutes } from "./api/site-texts.js";
import { handlePostMarkRoutes } from "./api/post-marks.js";
import { handlePollRoutes } from "./api/polls.js";
import { handleOfflineVisibilityRoutes } from "./api/offline-visibility.js";
import { handlePostFeedRoutes } from "./api/posts-feed.js";
import { handlePostCreateRoutes } from "./api/post-create.js";
import { handlePostEditRoutes } from "./api/post-edit.js";
import { handlePostApprovalRoutes } from "./api/post-approvals.js";
import { handleWatchedWordRoutes } from "./api/watched-words.js";
import { handleScreenedUrlRoutes } from "./api/screened-urls.js";
import { handleThreadGateRoutes } from "./api/thread-gates.js";
import { handleBoardWatchRoutes } from "./api/board-watch.js";
import { handleWikiPostRoutes } from "./api/wiki-posts.js";
import { handleFeaturedLinkRoutes } from "./api/featured-link.js";
import { handlePostVoteRoutes } from "./api/post-votes.js";
import { handleEmojiReactionRoutes } from "./api/emoji-reactions.js";
import { handleSolvedRoutes } from "./api/solved.js";
import { handlePolicyRoutes } from "./api/policy.js";
import { handlePostTimerRoutes } from "./api/post-timers.js";
import { handlePostAssignRoutes } from "./api/post-assign.js";
import { handleBannerRoutes } from "./api/banner.js";
import { handleWhisperRoutes } from "./api/whispers.js";
import { handleUnlistRoutes } from "./api/unlist.js";
import { handlePostPageRoutes } from "./api/post-page.js";
import { handleSavedPostRoutes } from "./api/saved-posts.js";
import { handleSearchRoutes } from "./api/search.js";
import { handleFullSearchRoutes } from "./api/full-search.js";
import { handleAttachmentRoutes } from "./api/attachments.js";
import { handleGifRoutes } from "./api/gifs.js";
import { handleCommunityEmojiRoutes } from "./api/community-emoji.js";
import { handleLinkPreviewRoutes } from "./api/link-preview.js";
import { handleWebhookRoutes } from "./api/webhooks.js";
import { handlePinOptionsRoutes } from "./api/pin-options.js";
import { handlePostNoticeRoutes } from "./api/post-notices.js";
import { handleSharedDraftRoutes } from "./api/shared-drafts.js";
import { handleServerDraftRoutes } from "./api/server-drafts.js";
import { handleCannedReplyRoutes } from "./api/canned-replies.js";
import { handleBoardTemplateRoutes } from "./api/board-templates.js";
import { handleComposerHintRoutes } from "./api/composer-hints.js";
import { handleMoveBoardRoutes } from "./api/move-board.js";
import { handleMoveReplyRoutes } from "./api/move-reply.js";
import { handleTagRoutes } from "./api/tags.js";
import { handleSuggestedPostRoutes } from "./api/suggested-posts.js";
import { handlePostListRoutes } from "./api/post-lists.js";
import { handlePublishedPageRoutes } from "./api/published-pages.js";
import { handlePermalinkRoutes, permalinkRedirect } from "./api/permalinks.js";
import { handleBookmarkFolderRoutes } from "./api/bookmark-folders.js";
import { handleBookmarkReminderRoutes } from "./api/bookmark-reminders.js";
import { handleReportRoutes } from "./api/reports.js";
import { handleDsaReportRoutes } from "./api/dsa-reports.js";
import { handleAutoModRoutes } from "./api/automod.js";
import { handlePostTranslationRoutes } from "./api/post-translations.js";
import { handleTranslateModelRoutes } from "./api/translate-models.js";
import { handleCaseRoutes } from "./api/cases.js";
import { handleAppealRoutes } from "./api/appeals.js";
import { handleBanRoutes } from "./api/bans.js";
import { handleStaffPostRoutes } from "./api/staff-posts.js";
import { handleMemberAdminRoutes } from "./api/members-admin.js";
import { handleMemberFactsRoutes } from "./api/member-facts.js";
import { handleOwnershipRoutes } from "./api/ownership.js";
import { handlePepperCopyRoutes } from "./api/pepper-copy.js";
import { handleSilenceRoutes } from "./api/silence.js";
import { handleBlockRoutes } from "./api/blocks.js";
import { handleKidRoutes } from "./api/kids/index.js";
import { handleTakeItDownRoutes } from "./api/take-it-down.js";
import { handleRemovalDeskRoutes } from "./api/removal-desk.js";
import { handleRemovalEmail } from "./api/removal-email.js";
import { handleLegalHoldRoutes } from "./api/legal-holds.js";
import { handleMemberApprovalRoutes } from "./api/member-approval.js";
import { handleRulesRoutes } from "./api/rules.js";
import { handleAboutRoutes } from "./api/about.js";
import { handleLegalRoutes } from "./api/legal.js";
import { LIVE_PATH, openLiveConnection, pokeAfterWrite } from "./api/live/live.js";
import { handlePlain, isPlain, throughPlainDoor, withPlainWayIn } from "./api/plain/index.js";
import { runScheduledJobs } from "./api/scheduled.js";
import { handleAvatarRoutes } from "./api/avatars.js";
import { handleNotificationsRoutes } from "./api/notifications.js";
import { ensureFilterWords, handleFilterAdminRoutes } from "./api/filterstore.js";
import { handleInviteCodeRoutes } from "./api/invite-codes.js";
import { handleInviteRoutes } from "./api/invites.js";
import { handleWelcomeRoutes } from "./api/welcome.js";
import { handleAutoTranslateRoutes, handleHideProfileRoutes } from "./api/core/member-prefs.js";
import { adminHostRouting, envForHost, handleAdminHandoff, markAdminHost } from "./api/admin-host.js";
import { countPageView, handleAnalyticsRoutes } from "./api/analytics.js";
import { handleClientErrorRoutes } from "./api/client-errors.js";
import { handleExperimentRoutes } from "./api/experiments.js";
import { handleFediverse, handleFediverseApiRoutes } from "./api/fediverse/routes.js";
import { handleLeaderboardRoutes } from "./api/leaderboard.js";
import { handleClaimRoutes } from "./api/import/claim.js";
import { handleImportRoutes } from "./api/import/routes.js";
import { handleImportUploadRoutes } from "./api/import/uploads.js";
import { polytoriaSandbox } from "./api/polytoria-sandbox.js";
import { handlePresenceRoutes } from "./api/presence.js";
import { handlePushRoutes } from "./api/push.js";
import { handleRelayRoutes } from "./api/relay.js";
import { handleRewindRoutes } from "./api/rewind.js";
import { handleSaturdayFoolsRoutes } from "./api/saturday-fools.js";
import { handleSidebarLinkRoutes } from "./api/sidebar-links.js";
import { handleTraditionRoutes } from "./api/traditions.js";
import { handleTutorialRoutes } from "./api/tutorial.js";
import { handleVitalsRoutes } from "./api/vitals.js";

// The Durable Objects wrangler.toml binds: ANUBIS runs the bot check, LIVE_HUB
// holds the open tabs' live connections.
export { AnubisRuntime } from "./api/core/anubis.js";
export { LiveHub } from "./api/live/hub.js";

const API_HANDLERS = [
  handleVersionRoutes, handleAuthRoutes, handleAccountsV2Routes, handleAccountSecurityRoutes, handleTotpRoutes, handlePasskeyRoutes, handleBrandingRoutes, handleNotificationsRoutes, handlePushRoutes,
  handleFilterAdminRoutes, handleInviteCodeRoutes, handleInviteRoutes, handleWelcomeRoutes,
  handleAutoTranslateRoutes, handleHideProfileRoutes, handlePronounsRoutes, handleStatusRoutes, handleProfilePinRoutes, handleAvatarRoutes, handleProfileRoutes, handleProfileThemeRoutes, handleProfileReportRoutes, handleApiKeyRoutes, handleWebhookRoutes,
  handleWallRoutes, handleFollowRoutes, handleUserCardRoutes, handleUserSummaryRoutes, handleUserFieldRoutes, handleUserDirectoryRoutes,
  handleRecoveryEmailRoutes, handleExportRoutes, handleMaintenanceRoutes, handleSiteSettingsRoutes, handleSiteTextRoutes,
  handlePostCreateRoutes, handlePostEditRoutes, handlePostApprovalRoutes, handleWatchedWordRoutes, handleScreenedUrlRoutes,
  handleThreadGateRoutes, handleBoardWatchRoutes, handleWikiPostRoutes, handleFeaturedLinkRoutes,
  handlePostVoteRoutes, handleEmojiReactionRoutes, handleSolvedRoutes, handlePolicyRoutes, handlePostTimerRoutes, handlePostAssignRoutes,
  handleBannerRoutes, handleWhisperRoutes, handleUnlistRoutes,
  handlePostFeedRoutes, handleOfflineVisibilityRoutes, handlePostPageRoutes, handlePostMarkRoutes, handlePollRoutes, handleSavedPostRoutes,
  handleAttachmentRoutes, handleGifRoutes, handleCommunityEmojiRoutes, handleLinkPreviewRoutes, handlePinOptionsRoutes, handlePostNoticeRoutes, handleSearchRoutes, handleFullSearchRoutes,
  handleSharedDraftRoutes, handleServerDraftRoutes, handleCannedReplyRoutes, handleBoardTemplateRoutes, handleComposerHintRoutes,
  handleMoveBoardRoutes, handleMoveReplyRoutes, handleTagRoutes, handleSuggestedPostRoutes, handlePostListRoutes,
  handlePublishedPageRoutes, handlePermalinkRoutes, handleBookmarkFolderRoutes, handleBookmarkReminderRoutes,
  handlePresenceRoutes,
  handleReportRoutes, handleDsaReportRoutes, handleCaseRoutes, handleAppealRoutes, handleBanRoutes, handleAutoModRoutes, handlePostTranslationRoutes, handleTranslateModelRoutes,
  handleStaffPostRoutes, handleMemberAdminRoutes, handleMemberFactsRoutes, handleOwnershipRoutes, handlePepperCopyRoutes, handleSilenceRoutes, handleBlockRoutes,
  handleLeaderboardRoutes, handleTraditionRoutes, handleTutorialRoutes, handleRewindRoutes, handleSidebarLinkRoutes, handleExperimentRoutes,
  handleAnalyticsRoutes, handleClientErrorRoutes, handleVitalsRoutes, handleSaturdayFoolsRoutes,
  handleRelayRoutes, handleFediverseApiRoutes,
  handleImportRoutes, handleImportUploadRoutes, handleClaimRoutes,
  handleKidRoutes, handleRemovalDeskRoutes, handleTakeItDownRoutes, handleLegalHoldRoutes, handleMemberApprovalRoutes, handleRulesRoutes, handleAboutRoutes, handleLegalRoutes,
];

const answerApi = dispatch(API_HANDLERS, () => {
  throw new HttpError(404, "that API endpoint doesn't exist!");
});

async function routeApi(request, env, ctx) {
  const url = new URL(request.url);
  if (!boundDb(env)) throw new HttpError(503, "the forum database is not configured");
  await ensureFilterWords(env);
  // A route of a switched-off module is a 404 before any handler runs.
  await gateModulePath(request, env, url.pathname);
  const answer = await answerApi(request, env, url, url.pathname, request.method.toUpperCase(), ctx);
  await recordStaffAction(request, env, answer);
  return answer;
}

async function serveStatic(request, env, ctx) {
  if (!env.ASSETS) return json({ error: "static assets are not configured." }, 503);
  try {
    const url = new URL(request.url);
    const file = honestStatus(await env.ASSETS.fetch(unconditional(request)), url);
    const page = await stampPage(file, env, request, url, (read) => answerRequest(read, env, ctx));
    // An old address may have moved; only a 404 is looked up.
    const moved = page.status === 404 ? await permalinkRedirect(request, env, url) : null;
    if (moved) await page.body?.cancel();
    else countPageView(request, env, url, page, ctx);
    return moved ? secureResponse(moved) : markAdminHost(withDiscoveryHeaders(secureResponse(page), url.pathname), env, url);
  } catch (error) {
    console.error("static asset request failed:", error instanceof Error ? error.name : "unknown");
    return json({ error: "the requested page could not be loaded:(" }, 500);
  }
}

async function answerApiRequest(request, env, ctx, path, isChecked) {
  try {
    const closed = await maintenanceRefusal(request, env, path);
    if (closed) return negotiateApiError(request, closed);
    // The key's own two addresses check it themselves, after their module's switch.
    if (!path.startsWith("/api/key/")) await assertKeyLetIn(request, env);
    const gated = isChecked ? null : await anubisCheck(request, env, isSignedIn);
    if (gated) return negotiateApiError(request, gated);
    await requireLoginForApi(request, env, path);
    if (path === LIVE_PATH) return await openLiveConnection(request, env);
    const answer = await privateWhenLoginRequired(await routeApi(request, env, ctx), request, env);
    return await negotiateApiError(request, await withoutFeedbackCounts(request, answer));
  } catch (error) {
    return negotiateApiError(request, errorReply(error));
  }
}

// What AI agents, feed readers and crawlers ask for, or null. None of it is
// behind the browser check: a program can't pass one.
async function answerAgents(request, env, ctx, url) {
  const { pathname } = url;
  const wall = await loginRequiredAgentResponse(request, env, pathname, wantsMarkdown(request), agentFromRequest);
  if (wall) return wall;
  try {
    if (pathname === "/mcp") return await handleMcp(request, env, ctx);
    if (pathname === "/a2a") return await withoutFeedbackCounts(request, await handleA2a(request, env));
    const federated = await handleFediverse(request, env, url);
    if (federated) return federated;
    const document = await answerDocument(request, env, pathname);
    return document ? await privateWhenLoginRequired(document, request, env) : challengeMarkdownRedirect(request, url);
  } catch (error) {
    return errorReply(error, `${pathname} failed:`);
  }
}

async function adminHandoff(request, env, url) {
  try {
    const step = await handleAdminHandoff(request, env, url);
    return step && secureResponse(step);
  } catch (error) {
    return errorReply(error, "admin handoff failed:");
  }
}

/** The pages without scripts. What they ask the API for comes back in through the front door. */
async function plainPages(request, env, ctx, url, isChecked) {
  const ask = async (read) => {
    const reply = await answerRequest(read, env, ctx, isChecked);
    pokeAfterWrite(read, reply, env, ctx);
    return reply;
  };
  try {
    return await handlePlain(request, env, ctx, url, ask);
  } catch (error) {
    return errorReply(error, "plain page failed:");
  }
}

// isChecked: a plain page asks, and its visitor is past the bot check already. Never true for a request from outside.
async function answerRequest(request, env, ctx, isChecked = false) {
  const url = new URL(request.url);
  const canonical = configuredOrigin(env?.SITE_ORIGIN);
  if (canonical && url.hostname.endsWith(".workers.dev") && url.origin !== canonical) {
    return Response.redirect(canonical + url.pathname + url.search, 301);
  }
  const scene = await maintenanceScene(env);
  if (scene) return maintenancePage(request, env, scene);
  const locked = await siteLock(request, env, url);
  if (locked) return locked;
  const otherHost = adminHostRouting(request, env, url);
  if (otherHost) return otherHost;
  if (url.pathname.startsWith("/api/")) return answerApiRequest(request, env, ctx, url.pathname, isChecked);
  const library = await handleCdnCopy(request, env, url);
  if (library) return library;
  const closed = await maintenanceRefusal(request, env, url.pathname);
  if (closed) return closed;
  if (url.pathname === "/emoji.css") return serveEmojiStylesheet(request, env);
  const document = await answerAgents(request, env, ctx, url);
  if (document) return document;
  const anubisPage = await anubisProxy(request, env);
  if (anubisPage) return withChallengeLinks(await withPlainWayIn(anubisPage, env, url), url.pathname);
  if (isPlain(url.pathname)) {
    return throughPlainDoor({ request, env, ctx, url }, () => anubisCheck(request, env), (pageEnv, passed) => plainPages(request, pageEnv, ctx, url, passed));
  }
  const gated = await anubisCheck(request, env);
  if (gated) return gated;
  return (await adminHandoff(request, env, url)) ?? (await polytoriaSandbox(request, env, url)) ?? serveStatic(request, env, ctx);
}

export default {
  // Members and guests go straight through; crawlers are counted, and refused
  // once their share of the day is spent (api/core/crawler-budget.js).
  async fetch(request, sharedEnv, ctx) {
    const requestEnv = withRequestDb(envForHost(sharedEnv, new URL(request.url)));
    const response = await withCrawlerBudget(request, requestEnv, ctx, (env) => answerRequest(request, env, ctx));
    // Open tabs hear about a write over the live connection.
    pokeAfterWrite(request, response, requestEnv, ctx);
    maybeFlushCounts(requestEnv, ctx);
    return response;
  },

  // Removal requests sent by email. Nothing reaches this until an address is routed to the Worker.
  async email(message, sharedEnv, ctx) {
    await handleRemovalEmail(message, withRequestDb(sharedEnv), ctx);
  },

  async scheduled(controller, sharedEnv) {
    // The minute it was due, not the minute it ran: a late tick still does its jobs.
    const due = controller?.scheduledTime ? new Date(controller.scheduledTime) : new Date();
    await runScheduledJobs(controller?.cron, withRequestDb(sharedEnv), routeApi, due);
  },
};
