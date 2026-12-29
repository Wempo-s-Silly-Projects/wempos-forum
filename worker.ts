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

import { forumDb, withRequestDb } from "./api/core/forum-db.ts";
import { HttpError, json, ON_DEVICE_WORKER_PATH, polytoriaSandboxHeaders, secureResponse, securityHeaders, unconditional, withWasmCompile } from "./api/core/http.ts";
import { sealLegacyTotpSecrets } from "./api/core/totp-secret-box.ts";
import { withoutFeedbackCounts } from "./api/core/feedback-counts.ts";
import { POLYTORIA_SANDBOX_PATH, STATIC_HTML_PAGES } from "./constants.ts";
import { dispatch, errorReply } from "./api/core/http-base.ts";
import { codedErrorReply } from "./api/core/error-codes.ts";
import { negotiateApiError } from "./api/core/problem-details.ts";
import { handleAuthRoutes } from "./api/session.ts";
import { handlePostRoutes } from "./api/posts.ts";
import { handleStillVisibleRoutes } from "./api/offline-visibility.ts";
import { handleProfileRoutes } from "./api/profiles.ts";
import { handleModerationRoutes } from "./api/moderation.ts";
import { handleNotificationsRoutes } from "./api/notifications.ts";
import { handleSubscriptionsRoutes } from "./api/subscriptions.ts";
import { handleThreadMuteRoutes } from "./api/thread-mutes.ts";
import { handleThreadLockRoutes } from "./api/thread-locks.ts";
import { handlePasskeyRoutes } from "./api/passkeys.ts";
import { anubisCheck, anubisProxy } from "./api/core/anubis.ts";
import { withCrawlerBudget } from "./api/core/crawler-budget.ts";
import { LIVE_PATH, openLiveConnection, pokeAfterWrite } from "./api/live/live.ts";
import { siteLock } from "./api/site-lock.js";
import { adminHostRouting, adminOrigin, envForHost, handleAdminHandoff, isAdminHost, markAdminHost } from "./api/admin-host.ts";
import { EMOJI_SETS, emojiSetFor, handleEmojiStylesheet } from "./api/core/emoji-set.ts";
import { BOOT_ISLAND_ANCHOR, buildBootIsland, islandScript, routeDataPath, wantsBootIsland, type AnswerRequest, type IslandEntry } from "./api/boot-island.ts";
import { handleCdnCopy } from "./api/cdn-copy.ts";
import { handlePollRoutes } from "./api/polls.ts";
import { handleBookmarkRoutes } from "./api/bookmarks.ts";
import { handleGifRoutes } from "./api/gifs.ts";
import { handleLeaderboardRoutes } from "./api/leaderboard.ts";
import { handleRulesRoutes } from "./api/rules.ts";
import { handleLegalRoutes } from "./api/legal.ts";
import { handleAttachmentRoutes } from "./api/attachments.ts";
import { handleAppealRoutes } from "./api/appeals.ts";
import { handleWallRoutes } from "./api/wall.ts";
import { handleModLogRoutes } from "./api/modlogs.ts";
import { handleBlockRoutes } from "./api/blocks.ts";
import { handleTotpRoutes } from "./api/twofa.ts";
import { handleAccountSecurityRoutes } from "./api/account-security.ts";
import { handleRecoveryEmailRoutes, pruneEmailTokens } from "./api/recovery-email.ts";
import { handleKidAccountRoutes, pruneKidRequests } from "./api/kid-accounts.ts";
import { handleMemberFactsRoutes } from "./api/member-facts.ts";
import { handleAccountsRoutes } from "./api/accounts.ts";
import { handleAccountsV2Routes } from "./api/accounts-v2.ts";
import { ensureFilterWords, handleFilterAdminRoutes } from "./api/filterstore.ts";
import { handleChatRoutes } from "./api/chat.ts";
import { handleDmGroupRoutes } from "./api/dm-groups.ts";
import { handleConversationSearchRoutes } from "./api/conversation-search.ts";
import { handleDmImageRoutes } from "./api/dm-images.ts";
import { handleChatLinkRoutes } from "./api/chat-link.ts";
import { handleWempoChatModRoutes } from "./api/wempo-chat-mod.ts";
import { handleTraditionRoutes } from "./api/traditions.ts";
import { handleExportRoutes } from "./api/export.ts";
import { handlePushRoutes } from "./api/push.ts";
import { handleAutoModRoutes, runWemposClaudeNightlyAutoMod } from "./api/automod.ts";
import { handleCaseRoutes } from "./api/cases.ts";
import { handleDmReportRoutes } from "./api/dm-reports.ts";
import { handleBrandingRoutes, readStoredBranding } from "./api/branding.ts";
import { handleSaturdayFoolsRoutes, saturdayFoolsMeta } from "./api/saturday-fools.ts";
import { handleAnalyticsRoutes, scheduleCount } from "./api/analytics.ts";
import { handleVitalsRoutes, pruneVitals } from "./api/vitals.ts";
import { handleClientErrorRoutes, pruneClientErrors } from "./api/client-errors.ts";
import { handleMaintenanceRoutes, maintenanceEnabled } from "./api/maintenance.ts";
import { readSession } from "./api/core/auth.ts";
import {
  challengeMarkdownRedirect, handleDiscovery, wantsMarkdown, withChallengeLinkHeader, withDiscoveryHeaders,
} from "./api/discovery.ts";
import { handleFeeds } from "./api/feeds.ts";
import { handleFediverse, handleFediverseApiRoutes } from "./api/fediverse/routes.ts";
import { deliverChunks, pruneFediverse, sweepFediverse } from "./api/fediverse/outbox.ts";
import { handleInviteRoutes } from "./api/invites.ts";
import { handleAdminToolRoutes } from "./api/admin-tools.ts";
import { handleBookmarkFolderRoutes } from "./api/bookmark-folders.ts";
import { handleFollowRoutes } from "./api/follows.ts";
import { handleDmReactionRoutes } from "./api/dm-reactions.ts";
import { handleTagRoutes } from "./api/tags.ts";
import { handleMcp } from "./api/mcp.ts";
import { handleA2a } from "./api/a2a.ts";
import { handleLinkPreviewRoutes } from "./api/link-preview.ts";
import { handleModuleRoutes } from "./api/modules.ts";
import { handleSiteSettingsRoutes } from "./api/site-settings.ts";
import { handleBannerRoutes } from "./api/banner.ts";
import { handleWelcomeRoutes } from "./api/welcome.ts";
import { handlePermalinkRoutes, permalinkRedirect } from "./api/permalinks.ts";
import { handleScreenedUrlRoutes } from "./api/screened-urls.ts";
import { handlePostNoticeRoutes } from "./api/post-notices.ts";
import { handleDsaReportRoutes } from "./api/dsa-reports.ts";
import { handleCannedReplyRoutes } from "./api/canned-replies.ts";
import { handleBoardTemplateRoutes } from "./api/board-templates.ts";
import { handlePostTimerRoutes, runDuePostTimers } from "./api/post-timers.ts";
import { handlePostReactionRoutes } from "./api/post-emoji-reactions.ts";
import { handleUserCardRoutes } from "./api/user-cards.ts";
import { handleSolvedRoutes } from "./api/solved.ts";
import { handlePolicyRoutes } from "./api/policy.ts";
import { handleBoardWatchRoutes } from "./api/board-watch.ts";
import { handleUserSummaryRoutes } from "./api/user-summary.ts";
import { handleRewindRoutes } from "./api/rewind.ts";
import { handleListFilterRoutes } from "./api/list-filter.ts";
import { handleTopListsRoutes } from "./api/top-lists.ts";
import { handleSharedDraftRoutes } from "./api/shared-drafts.ts";
import { handleSilenceRoutes } from "./api/silence.ts";
import { handleBulkRoutes } from "./api/bulk-actions.ts";
import { handleMoveRoutes } from "./api/move-posts.ts";
import { handleMoveBoardRoutes } from "./api/move-board.ts";
import { handleWhisperRoutes } from "./api/whispers.ts";
import { handleApiKeyRoutes } from "./api/api-keys.ts";
import { handleTutorialRoutes } from "./api/tutorial.ts";
import { handleUserDirectoryRoutes } from "./api/user-directory.ts";
import { handleWikiPostRoutes } from "./api/wiki-posts.ts";
import { handleBookmarkReminderRoutes, runDueBookmarkReminders } from "./api/bookmark-reminders.ts";
import { runMediaTick } from "./api/media-tick.ts";
import { runLookoutTick } from "./api/lookout/lookout.ts";
import { flushCounts, maybeFlushCounts } from "./api/core/write-behind.ts";
import { handlePostVoteRoutes } from "./api/post-votes.ts";
import { handlePublishedPageRoutes } from "./api/published-pages.ts";
import { handleMemberApprovalRoutes } from "./api/member-approval.ts";
import { handlePostApprovalRoutes } from "./api/post-approvals.ts";
import { handleServerDraftRoutes } from "./api/server-drafts.ts";
import { handlePostAssignRoutes } from "./api/post-assign.ts";
import { handleSiteTextRoutes } from "./api/site-texts.ts";
import { handleUserFieldRoutes } from "./api/user-fields.ts";
import { handleSidebarLinkRoutes } from "./api/sidebar-links.ts";
import { handleCommunityEmojiRoutes } from "./api/community-emoji.ts";
import { clearOldTakeItDownContacts, handleTakeItDownRoutes } from "./api/take-it-down.ts";
import { runPictureSearch, runRemovalClock } from "./api/removal-clock.ts";
import { runRemovalDrills } from "./api/removal-drill.ts";
import { handleRemovalEmail } from "./api/removal-email.ts";
import { pruneOrphanPrints } from "./api/image-copies.ts";
import { handleImportRoutes } from "./api/import/routes.ts";
import { runImportTick } from "./api/import/jobs.ts";
import { runImageScanTick } from "./api/image-scan-job.ts";
import { handleWatchedWordRoutes } from "./api/watched-words.ts";
import { handleComposerMessageRoutes } from "./api/composer-messages.ts";
import { handleUnlistRoutes } from "./api/unlist.ts";
import { handlePinOptionsRoutes } from "./api/pin-options.ts";
import { handleFeaturedLinkRoutes } from "./api/featured-link.ts";
import { handleSuggestedTopicsRoutes } from "./api/suggested-topics.ts";
import { handleAboutRoutes } from "./api/about.ts";
import { handleInviteCodeRoutes } from "./api/invite-codes.ts";
import { handleExperimentRoutes } from "./api/experiments.ts";
import { handleFullSearchRoutes } from "./api/full-search.ts";
import { handlePostTranslationRoutes } from "./api/post-translations.ts";
import { rememberExecutionContext } from "./api/search-index.ts";
import { gateModulePath, offClientModuleIds, optInClientModuleIds } from "./api/core/modules.ts";
import { getSetting, publicSettings } from "./api/core/site-settings.ts";
import { handleTranslateModelRoutes, ON_DEVICE_SETTING } from "./api/translate-models.ts";
import {
  featuresForGuest, GUEST_ROUTES, loginGate, loginRequiredAgentResponse, privateWhenLoginRequired, requireLoginForApi, settingsForVisitor,
} from "./api/core/login-required.ts";
import { attributeEscape, withPageHead } from "./api/seo.ts";
import {
  acceptLanguages, firstScreenPath, localeStrings, readsNothing, renderFirstScreen, type PageChrome,
} from "./api/first-screen.ts";
import { DEFAULT_SITE_NAME, createTranslator, detectLocale } from "./src/client/i18n.ts";
import { MEMBER_PATHS } from "./api/first-screen-lists.ts";
import { isFirstScreenRead, markFirstScreenRead } from "./api/core/first-screen-read.ts";
import { accountsOrigin, configuredOrigin } from "./api/core/site.ts";
import { sourceUrl } from "./api/core/source-url.ts";
import { isAutoMaintenanceActive, healthCheckedLately, recordMaintenanceHealth } from "./api/core/maintenance.ts";
import { GUARD_EVERY_MINUTES, runTursoUsageGuard } from "./api/core/turso-usage.ts";
import { MCP_SETUP_PATH, routeForPath, routeModuleId } from "./src/client/router.ts";
import { textSizeAttribute } from "./src/client/site-settings.ts";

export { canViewPost } from "./api/core/visibility.ts";
export { isValidUsername } from "./api/core/shapers.ts";
export { createSession } from "./api/core/auth.ts";
export {
  hashPassword,
  isValidPassword,
  isValidPasswordPepper,
  isValidSetupSecret,
  verifyPassword,
} from "./api/core/passwords.ts";
export {
  createAvatarVersion,
  imageResponse,
  sanitizeImage,
  sniffImageMime,
  blobToUint8Array,
} from "./api/core/images.ts";
export { rateLimit } from "./api/core/http.ts";
export { AnubisRuntime } from "./api/core/anubis.ts";
// Service-binding doors for Wempo Accounts and Wempo Chat (named
// entrypoints, never routed from the internet): api/internal-entrypoints.ts.
export { SignInRelay, ChatLink } from "./api/internal-entrypoints.ts";
export { LiveHub } from "./api/live/hub.ts";
export { createUserBan } from "./api/moderation.ts";
export { fanOutStatements, notificationBatchStatements, unreadCount } from "./api/notifications.ts";
function notFound(request: Request, env: Env, url: URL, path: string): never {
  if (path.startsWith("/api/")) throw new HttpError(404, "that API endpoint doesn't exist!");
  throw new HttpError(404, "not found");
}

const API_HANDLERS = [handleAuthRoutes, handleStillVisibleRoutes, handlePostRoutes, handleProfileRoutes, handleModerationRoutes, handleNotificationsRoutes, handlePushRoutes, handleSubscriptionsRoutes, handleThreadMuteRoutes, handlePollRoutes, handleBookmarkRoutes, handleAttachmentRoutes, handleGifRoutes, handleLeaderboardRoutes, handleRulesRoutes, handleLegalRoutes, handleAppealRoutes, handleWallRoutes, handleModLogRoutes, handleBlockRoutes, handleTotpRoutes, handleAccountSecurityRoutes, handleRecoveryEmailRoutes, handleKidAccountRoutes, handleMemberFactsRoutes, handleAccountsRoutes, handleAccountsV2Routes, handleFilterAdminRoutes, handleRelayRoutes, handleChatLinkRoutes, handleWempoChatModRoutes, handleChatRoutes, handleDmGroupRoutes, handleConversationSearchRoutes, handleDmImageRoutes, handleTraditionRoutes, handleExportRoutes, handleAutoModRoutes, handleCaseRoutes, handleDmReportRoutes, handleBrandingRoutes, handleSaturdayFoolsRoutes, handleAnalyticsRoutes, handleVitalsRoutes, handleClientErrorRoutes, handleMaintenanceRoutes, handleInviteRoutes, handleBookmarkFolderRoutes, handleFollowRoutes, handleAdminToolRoutes, handleDmReactionRoutes, handleTagRoutes, handleThreadLockRoutes, handlePasskeyRoutes, handleLinkPreviewRoutes, handleModuleRoutes, handleSiteSettingsRoutes, handleFullSearchRoutes, handlePostTranslationRoutes, handleBannerRoutes, handleWelcomeRoutes, handleUnlistRoutes, handlePinOptionsRoutes, handleFeaturedLinkRoutes, handleSuggestedTopicsRoutes, handleInviteCodeRoutes, handleExperimentRoutes, handleAboutRoutes, handlePermalinkRoutes, handleComposerMessageRoutes, handleScreenedUrlRoutes, handlePostNoticeRoutes, handleDsaReportRoutes, handleCannedReplyRoutes, handleBoardTemplateRoutes, handlePostTimerRoutes, handlePostReactionRoutes, handleUserCardRoutes, handleSolvedRoutes, handleUserSummaryRoutes, handleRewindRoutes, handleListFilterRoutes, handleTopListsRoutes, handleSharedDraftRoutes, handleApiKeyRoutes, handleTutorialRoutes, handleSilenceRoutes, handleBulkRoutes, handleMoveRoutes, handleMoveBoardRoutes, handleWhisperRoutes, handleUserDirectoryRoutes, handleWikiPostRoutes, handleBookmarkReminderRoutes, handlePostVoteRoutes, handlePublishedPageRoutes, handleMemberApprovalRoutes, handlePostApprovalRoutes, handleServerDraftRoutes, handlePostAssignRoutes, handleSiteTextRoutes, handleWatchedWordRoutes, handleUserFieldRoutes, handlePolicyRoutes, handleBoardWatchRoutes, handleSidebarLinkRoutes, handleCommunityEmojiRoutes, handleTakeItDownRoutes, handleImportRoutes, handleFediverseApiRoutes];
const answerApiRoute = dispatch(API_HANDLERS, notFound);

interface ShellBranding { readonly name: string; readonly tagline: string; readonly footer: string }

function shellMetas(
  env: Env, branding: ShellBranding, fools = "", offModules: readonly string[] = [],
  settings: Record<string, unknown> | null | undefined = {}, optInModules: readonly string[] = [],
  mayConnect = true,
): string {
  const build = env.VERSION ? [env.VERSION, env.COMMIT_SHA].filter(Boolean).join("@") : "";
  const accounts = accountsOrigin(env);
  // The admin panel's own host (api/admin-host.ts): the desk link and the
  // router read these two; both are absent when the desk stays at /admin.
  const admin = adminOrigin(env);
  return [
    ["app-build", build], ["accounts-origin", accounts],
    ["admin-origin", admin], ["site-origin", admin ? configuredOrigin(env.SITE_ORIGIN) : ""],
    ["site-name", branding.name], ["site-tagline", branding.tagline], ["site-footer", branding.footer],
    ["source-url", sourceUrl(env)], ["saturday-fools", fools], ["site-modules-off", offModules.join(",")],
    ["site-modules-on", optInModules.join(",")],
    // Tabs open a live connection only where the hub exists; else they poll.
    // A guest at a closed forum would only be turned away.
    ["live-connection", env.LIVE_HUB && mayConnect ? "1" : ""],
    // Public site settings the owner changed (api/core/site-settings.ts), as JSON.
    ["site-settings", Object.keys(settings ?? {}).length ? JSON.stringify(settings) : ""],
  ]
    .filter(([, content]) => content)
    .map(([name, content]) => `<meta name="${name}" content="${attributeEscape(content)}">`)
    .join("");
}

// The document links the emoji set's own stylesheet (an edge asset under
// /fonts/) instead of /emoji.css, so the page view costs no Worker request
// for it; /emoji.css still answers for anyone who asks.
const EMOJI_LINK = '<link rel="stylesheet" href="/emoji.css">';
export function withEmojiStylesheet(html: string, env: Env): string {
  if (!html.includes(EMOJI_LINK)) return html;
  const source = EMOJI_SETS[emojiSetFor(env)];
  return html.replace(EMOJI_LINK, () => (source ? `<link rel="stylesheet" href="${attributeEscape(source)}">` : ""));
}

async function stampedAssetResponse(
  assetResponse: Response, env: Env, request: Request, url: URL, ctx: ExecutionContext, answer: AnswerRequest | null = null,
): Promise<Response> {
  const type = assetResponse.headers.get("Content-Type") || "";
  if (!type.includes("text/html")) return assetResponse;
  // login_required: a guest gets the sign-in page's head (never a post's)
  // and is sent to /signin from any other page (api/core/login-required.ts).
  const guest = await loginGate(request, env);
  const route = routeForPath(url.pathname, url.search);
  const routeName = route.name;
  // The admin panel's own host shows its door (a "sign in through the forum"
  // button, nothing else): without it an owner whose admin session ran out
  // could never get back in to switch login_required off.
  const adminDoor = routeName === "admin" && isAdminHost(env, url);
  if (guest && assetResponse.status === 200 && !adminDoor && !GUEST_ROUTES.includes(routeName) && routeName !== "not-found") {
    await assetResponse.body?.cancel();
    return new Response(null, {
      status: 302,
      headers: { Location: "/signin", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
    });
  }
  const headUrl = guest ? new URL("/signin", url) : url;
  const brandingRead = readStoredBranding(env);
  const optInRead = optInClientModuleIds(env, request);
  const offRead = offClientModuleIds(env, request);
  const pageModule = routeModuleId(routeName);
  const pageOff = (off: readonly string[]) => assetResponse.status === 200 && pageModule !== null && off.includes(pageModule);
  const shellRead = assetResponse.text();
  // The boot island (api/boot-island.ts): start-up reads answered in this
  // request. Built per request into a no-store document, never cached.
  const islandRead = Promise.all([shellRead, offRead, optInRead]).then(([shell, off, optIn]) =>
    answer && assetResponse.status === 200 && !pageOff(off) && wantsBootIsland(request, shell) ? buildBootIsland(request, url, route, answer, optIn) : null);
  // First screen: only a real 200 page the visitor may see gets one.
  // Staff get none: their reads can hold the desk view (hidden posts, banned
  // members' replies), and a saved copy of a page must never hold those.
  // A members-only guest still gets the sign-in form: it holds no forum data.
  const firstScreenPathRead = (guest && routeName !== "signin") || assetResponse.status !== 200 ? Promise.resolve(null)
    : Promise.all([optInRead, notStaff(request, env)])
      .then(([optIn, allowed]) => allowed ? firstScreenPath(route, url, optIn) : null);
  const firstScreenRead = firstScreenPathRead.then(async (path) => {
    // A thread (or a small page) is already in the island: paint that answer,
    // don't read twice.
    const shared = path !== null && path === routeDataPath(route, await optInRead);
    const answered = shared ? (await islandRead)?.entries[path] : undefined;
    if (answered) return firstScreenFromIsland(path, answered);
    // Robots get no island; only threads are worth a read of their own to them.
    return shared && routeName !== "post" ? null : readFirstScreen(request, env, ctx, path);
  });
  const chromeRead = firstScreenRead.then((read) => read
    ? optInRead.then((optIn) => readPageChrome(request, env, ctx, url, optIn, brandingRead, !read.path.startsWith("/api/posts/"))) : null);
  const [branding, offModules, fools, settings, shellHtml, optInModules, firstScreen, chrome, island] = await Promise.all([
    brandingRead,
    offRead,
    saturdayFoolsMeta(env),
    publicSettings(env, request).then((all) => settingsForVisitor(request, env, all)),
    shellRead.then((shell) => withPageHead(shell, request, env, headUrl, brandingRead)),
    optInRead,
    firstScreenRead,
    chromeRead,
    islandRead,
  ]);
  const html = withFirstScreen(shellHtml, firstScreen, chrome);
  const stamp = shellMetas(
    env, branding, fools, offModules, settings, guest ? featuresForGuest(optInModules) : optInModules, !guest,
  );
  const headers = new Headers(assetResponse.headers);
  headers.delete("Content-Length");
  headers.delete("ETag");
  headers.delete("Last-Modified");
  headers.set("Cache-Control", "no-store");
  if (guest) headers.set("X-Robots-Tag", "noindex, nofollow");
  const moduleOff = pageOff(offModules);
  // default_text_size (G15): painted before CSS for devices with no saved
  // size; theme-preload.js drops it for an explicit "default".
  const textSize = textSizeAttribute(String(settings?.default_text_size));
  const sized = textSize ? html.replace("<html", () => `<html data-text-size="${textSize}"`) : html;
  let page = withEmojiStylesheet(sized.includes("</head>") ? sized.replace("</head>", () => stamp + "</head>") : sized, env);
  if (island) {
    page = page.replace(BOOT_ISLAND_ANCHOR, () => islandScript(island.entries) + BOOT_ISLAND_ANCHOR);
    for (const cookie of island.setCookies) headers.append("Set-Cookie", cookie);
  }
  return new Response(page, {
    status: moduleOff ? 404 : assetResponse.status,
    statusText: moduleOff ? "not found" : assetResponse.statusText,
    headers,
  });
}

// translation_on_device (api/translate-models.ts): the page shell and the
// translation worker's script may compile WebAssembly while it is on. Other
// assets never read the setting (no extra D1 read per file).
async function withOnDeviceCsp(page: Response, env: Env, request: Request, url: URL): Promise<Response> {
  const html = (page.headers.get("Content-Type") || "").includes("text/html");
  if (!html && url.pathname !== ON_DEVICE_WORKER_PATH) return page;
  if ((await getSetting(env, ON_DEVICE_SETTING, request)) !== true) return page;
  return new Response(page.body, { status: page.status, statusText: page.statusText, headers: withWasmCompile(page.headers) });
}

const PLAIN_404_PREFIXES = ["/.well-known/", "/locales/"];
const PLAIN_404_CACHE = "public, max-age=60";

// The Polytoria preview's sealed page: the static file as it is (never the
// app shell, never stamped) under its own policy (api/core/http.ts). Both
// spellings answer.
async function polytoriaSandboxResponse(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname !== POLYTORIA_SANDBOX_PATH && url.pathname !== POLYTORIA_SANDBOX_PATH + ".html") return null;
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "that method isn't supported." }, 405);
  if (!env.ASSETS) return json({ error: "static assets are not configured." }, 503);
  // The binding may answer the .html spelling with a redirect to the bare path.
  let asset = await env.ASSETS.fetch(new Request(new URL(POLYTORIA_SANDBOX_PATH + ".html", url), { method: "GET", redirect: "manual" }));
  if (asset.status >= 300 && asset.status < 400) {
    await asset.body?.cancel();
    asset = await env.ASSETS.fetch(new Request(new URL(POLYTORIA_SANDBOX_PATH, url), { method: "GET" }));
  }
  const type = asset.headers.get("Content-Type") || "";
  if (asset.status !== 200 || !type.includes("text/html")) {
    await asset.body?.cancel();
    return new Response("not found\n", { status: 404, headers: polytoriaSandboxHeaders({ "Content-Type": "text/plain; charset=utf-8" }) });
  }
  return new Response(request.method === "HEAD" ? null : asset.body, { status: 200, headers: polytoriaSandboxHeaders(asset.headers) });
}

function honestAssetResponse(assetResponse: Response, url: URL): Response {
  const type = assetResponse.headers.get("Content-Type") || "";
  if (assetResponse.status !== 200 || !type.includes("text/html")) return assetResponse;
  if (STATIC_HTML_PAGES.some((page) => url.pathname === page || url.pathname === page.replace(/\.html$/, ""))) {
    return assetResponse;
  }
  // /.well-known/mcp-setup is a real page (the MCP setup guide); every other
  // /.well-known/ miss stays a plain 404.
  if (url.pathname === MCP_SETUP_PATH) return assetResponse;
  if (PLAIN_404_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    return new Response("not found\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": PLAIN_404_CACHE },
    });
  }
  if (routeForPath(url.pathname, url.search).name !== "not-found") return assetResponse;
  return new Response(assetResponse.body, { status: 404, statusText: "not found", headers: assetResponse.headers });
}

const MAINTENANCE_API_EXEMPT = new Set([
  "/api/admin/maintenance",
  "/api/admin/client-errors",
  "/api/client-errors",
  "/api/vitals",
  "/api/version",
  "/api/version/schema",
]);

const MAINTENANCE_AUTH_EXEMPT = new Set([
  "/api/auth/login",
  "/api/auth/totp",
  "/api/auth/passkey/options",
  "/api/auth/passkey",
  "/api/auth/sso/redeem",
]);

async function maintenanceApiResponse(request: Request, env: Env, path: string) {
  if (MAINTENANCE_API_EXEMPT.has(path) || !(await maintenanceEnabled(env))) return null;
  let session = null;
  try { session = await readSession(request, env); } catch { /* fail closed for this request */ }
  // Owner only, the same rule as maintenance sign-in
  // (assertMaintenanceLoginAllowed): an admin's existing session gets the
  // maintenance answer too (security audit 2026-12-17).
  if (session?.user?.role === "owner") return null;
  if (MAINTENANCE_AUTH_EXEMPT.has(path) || (path === "/api/session" && !session?.user)) return null;
  return json(
    { error: "the forum is temporarily unavailable for maintenance", code: "maintenance_mode" },
    503,
    { "Cache-Control": "no-store", "Retry-After": "60" },
  );
}



async function maintenancePublicResponse(request: Request, env: Env, path: string) {
  const isAgentSurface = path === "/mcp" || path === "/a2a" || path === "/feed.xml" || path === "/llms.txt" ||
    /^\/c\/[a-z0-9-]+\/feed\.xml$/.test(path);
  if (!isAgentSurface || !(await maintenanceEnabled(env))) return null;
  let session = null;
  try { session = await readSession(request, env); } catch { /* fail closed for this request */ }
  // Owner only, the same rule as maintenance sign-in
  // (assertMaintenanceLoginAllowed): an admin's existing session gets the
  // maintenance answer too (security audit 2026-12-17).
  if (session?.user?.role === "owner") return null;
  return json(
    { error: "the forum is temporarily unavailable for maintenance", code: "maintenance_mode" },
    503,
    { "Cache-Control": "no-store", "Retry-After": "60" },
  );
}

async function routeApi(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  if (!forumDb(env)) throw new HttpError(503, "the forum database is not configured");

  await ensureFilterWords(env);
  await gateModulePath(request, env, path);

  // notFound throws, so a route always answers; the check is for the type.
  const response = await answerApiRoute(request, env, url, path, method, ctx);
  if (!response) throw new HttpError(404, "that API endpoint doesn't exist!");
  return response;
}

// Every /api/ request, and the first screen's own read (below), go through
// this one pipeline: maintenance, Anubis, login_required, the route, then the
// private/feedback-count shaping.
async function apiResponse(request: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  try {
    const maintenance = await maintenanceApiResponse(request, env, url.pathname);
    if (maintenance) return negotiateApiError(request, maintenance);
    // The page itself passed Anubis just now; asking twice costs a request.
    const refused = isFirstScreenRead(request) ? null : await anubisCheck(request, env);
    if (refused) return negotiateApiError(request, refused);
    await requireLoginForApi(request, env, url.pathname);
    if (url.pathname === LIVE_PATH) return await openLiveConnection(request, env);
    // Australian visitors get no feedback counts (api/core/feedback-counts.ts).
    return await negotiateApiError(request, await withoutFeedbackCounts(request, await privateWhenLoginRequired(await routeApi(request, env, ctx), request, env)));
  } catch (error) {
    return negotiateApiError(request, codedErrorReply(error, "forum request failed:"));
  }
}

interface FirstScreenRead { readonly path: string; readonly data: unknown }

// A guest, or a signed-in member who isn't staff (a failed read counts as
// staff: no first screen, the page loads as before).
async function notStaff(request: Request, env: Env): Promise<boolean> {
  if (!request.headers.get("Cookie")) return true;
  try {
    const session = await readSession(request, env);
    return !session?.user || session.user.role === "member";
  } catch {
    return false;
  }
}

function firstScreenFromIsland(path: string | null, entry: IslandEntry): FirstScreenRead | null {
  if (path && entry.s === 401 && MEMBER_PATHS.has(path)) return { path, data: { signedOut: true } };
  if (!path || entry.s !== 200) return null;
  try {
    return { path, data: JSON.parse(entry.b) as unknown };
  } catch {
    return null;
  }
}

// The first screen (api/first-screen.ts): the page's own first API read, made
// here with the visitor's own request headers (cookies included) through the
// same pipeline, so it answers exactly what the client would get. Anything
// but a 200 JSON answer means no first screen (the page loads as before).
async function readFirstScreen(request: Request, env: Env, ctx: ExecutionContext, path: string | null): Promise<FirstScreenRead | null> {
  if (!path || request.method !== "GET") return null;
  if (readsNothing(path)) return { path, data: {} };
  try {
    const apiUrl = new URL(path, request.url);
    const headers = new Headers(request.headers);
    headers.set("Accept", "application/json");
    headers.delete("If-None-Match");
    headers.delete("If-Modified-Since");
    const response = await apiResponse(markFirstScreenRead(new Request(apiUrl, { method: "GET", headers })), env, ctx, apiUrl);
    if (response.status === 401 && MEMBER_PATHS.has(path)) {
      await response.body?.cancel();
      return { path, data: { signedOut: true } };
    }
    if (response.status !== 200 || !(response.headers.get("Content-Type") || "").includes("application/json")) {
      await response.body?.cancel();
      return null;
    }
    return { path, data: await response.json() };
  } catch (error) {
    console.error("first screen read failed; serving the plain shell:", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

// Where the first screen goes: in place of the shell's "loading" line (and,
// on a thread, of the B1 title/excerpt seo.ts put there for crawlers).
const SHELL_LOADING = /<p data-i18n="shell\.loading">[\s\S]*?<\/p>/;
const SERVER_THREAD_TEXT = /<h1 class="server-thread-title">[\s\S]*?<\/h1><p class="server-thread-excerpt">[\s\S]*?<\/p>/;

// The page's own copy (api/first-screen.ts PageChrome), translated the way
// i18n.ts would for a first visit: the browser's languages, the owner's site
// texts when that module is on, and the saved branding.
async function readPageChrome(
  request: Request, env: Env, ctx: ExecutionContext, url: URL, optInModules: readonly string[], branding: Promise<ShellBranding>,
  home: boolean,
): Promise<PageChrome | null> {
  try {
    const code = detectLocale(null, acceptLanguages(request.headers.get("Accept-Language")));
    const siteTexts = optInModules.includes("site-texts")
      ? readFirstScreen(request, env, ctx, "/api/site-texts?locale=" + encodeURIComponent(code))
      : Promise.resolve(null);
    const [english, own, texts, brand, session] = await Promise.all([
      localeStrings(env.ASSETS, "en"),
      code === "en" ? Promise.resolve(null) : localeStrings(env.ASSETS, code),
      siteTexts,
      branding,
      home && request.headers.get("Cookie") ? readSession(request, env).catch(() => null) : Promise.resolve(null),
    ]);
    const table = (value: unknown): Record<string, string> => value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string")) : {};
    const custom = texts && texts.data && typeof texts.data === "object" ? texts.data as { texts?: unknown; fallback?: unknown } : {};
    const fallback = { ...english, ...table(custom.fallback) };
    const messages = { ...(own ?? fallback), ...table(custom.texts) };
    const translator = createTranslator(code, messages, fallback, {
      siteName: brand.name || DEFAULT_SITE_NAME, tagline: brand.tagline || "", footer: brand.footer || "",
    });
    return {
      t: (key, vars) => translator.t(key, vars),
      translator, origin: url.origin,
      guest: !(session && session.user),
      view: url.searchParams.get("view") === "new" ? "new" : "latest",
    };
  } catch (error) {
    console.error("first screen copy failed; serving the feed alone:", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

function withFirstScreen(html: string, read: FirstScreenRead | null, chrome: PageChrome | null): string {
  if (!read) return html;
  const markup = renderFirstScreen(read.path, read.data, chrome);
  if (!markup || !SHELL_LOADING.test(html)) return html;
  // A thread keeps seo.ts's title <h1> (styled as the page heading) and drops
  // its excerpt line: the card below carries the opening text.
  const titled = html.replace(SERVER_THREAD_TEXT, (text) => text
    .replace('<h1 class="server-thread-title">', '<h1 class="server-thread-title page-heading">')
    .replace(/<p class="server-thread-excerpt">[\s\S]*?<\/p>/, ""));
  return titled.replace(SHELL_LOADING, () => markup);
}

const DAILY_CRON = "17 3 * * *";

async function applicationHealthCheck(env: Env) {
  if (!forumDb(env) || !env.ASSETS) return false;
  try {
    const db = await forumDb(env).prepare("SELECT 1 AS ok").first();
    if (Number(db?.ok) !== 1) return false;

    // The tables must answer, but no row needs reading: WHERE 0 compiles
    // the query against the schema (a missing table still fails) and reads
    // 0 rows, so the every-minute check costs nothing on the free plan.
    await forumDb(env).prepare("SELECT key, value FROM site_settings WHERE 0 LIMIT 1").first();
    await forumDb(env).prepare("SELECT id FROM users WHERE 0 LIMIT 1").first();

    const checkAsset = async (path: string, expectedType: string): Promise<boolean> => {
      const response = await env.ASSETS.fetch(new Request(new URL(path, "https://health.internal")));
      const type = (response.headers.get("Content-Type") || "").toLowerCase();
      await response.body?.cancel();
      return response.status === 200 && type.includes(expectedType);
    };
    if (!(await checkAsset("/", "text/html"))) return false;
    if (!(await checkAsset("/js/app.js", "javascript"))) return false;

    // The version route never touches ctx, so the probe runs without one.
    const version = await routeApi(new Request("https://health.internal/api/version"), env, undefined as unknown as ExecutionContext);
    const ready = version?.status === 200;
    await version?.body?.cancel();
    return ready;
  } catch (error) {
    console.error("automatic maintenance health check failed:", error instanceof Error ? error.name : "unknown");
    return false;
  }
}

const MAINTENANCE_ASSETS = new Set([
  "/maintenance.css",
  "/maintenance.js",
  "/Gentle%20Stories.mp3",
]);
// The page fetches the visitor's language file for its copy.
const MAINTENANCE_LOCALE_ASSET = /^\/locales\/[A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?\.json$/;

export type MaintenanceScene = "moving" | "upkeep";

// The whole-site switch. MAINTENANCE_MODE=moving is the database move (Blaxel
// carrying boxes); "on"/"true" or the automatic monitor is upkeep (wrench).
export async function hardMaintenanceScene(env: Env): Promise<MaintenanceScene | null> {
  if (env.MAINTENANCE_MODE === "moving") return "moving";
  if (env.MAINTENANCE_MODE === "on" || env.MAINTENANCE_MODE === "true") return "upkeep";
  return (await isAutoMaintenanceActive(env)) ? "upkeep" : null;
}


export async function maintenanceResponse(request: Request, env: Env, scene: MaintenanceScene = "upkeep") {
  const url = new URL(request.url);
  const isAsset = MAINTENANCE_ASSETS.has(url.pathname) || MAINTENANCE_LOCALE_ASSET.test(url.pathname);

  if (!isAsset && url.pathname.startsWith("/api/")) {
    return json(
      { error: "the forum is temporarily unavailable for maintenance...", code: "maintenance_mode", scene },
      503,
      { "Retry-After": "300" },
    );
  }
  if (!isAsset && (url.pathname === "/mcp" || url.pathname === "/a2a")) {
    return json(
      {
        jsonrpc: "2.0",
        error: { code: -32000, message: "the forum is temporarily unavailable for maintenance..." },
        id: null,
      },
      503,
      { "Retry-After": "300" },
    );
  }

  const path = isAsset ? url.pathname : "/maintenance.html";
  let asset;
  try {
    if (env.ASSETS) {
      asset = await env.ASSETS.fetch(new Request(new URL(path, url), { method: "GET" }));
    }
  } catch {
    asset = null;
    // The static asset binding is optional; use the inline maintenance page below.
  }

  const headers = securityHeaders(new Headers(asset?.headers));
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; media-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  if (!isAsset) headers.set("Retry-After", "300");

  const page = asset?.ok && !isAsset && typeof HTMLRewriter === "function"
    ? new HTMLRewriter().on("body", { element(body) { body.setAttribute("data-scene", scene); } }).transform(asset)
    : asset;
  const body = page?.ok
    ? page.body
    : "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Maintenance · Wempo's Forum</title><main><h1>We're down for maintenance</h1><p>Wempo's Forum is temporarily unavailable. Please try again soon.</p><p><a href=\"/\">Try again</a></p></main></html>";
  if (!asset?.ok) headers.set("Content-Type", "text/html; charset=utf-8");

  return new Response(request.method === "HEAD" ? null : body, {
    status: isAsset && asset?.ok ? asset.status : 503,
    statusText: isAsset && asset?.ok ? asset.statusText : "service unavailable:(",
    headers,
  });
}

export default {
  // Removal requests by email. Only a dedicated address may be routed here.
  async email(message: ForwardableEmailMessage, sharedEnv: Env, ctx: ExecutionContext): Promise<void> {
    await handleRemovalEmail(message, withRequestDb(sharedEnv), ctx);
  },
  async scheduled(_controller: ScheduledController | null | undefined, sharedEnv: Env): Promise<void> {
    const env = withRequestDb(sharedEnv);
    // Picture removal requests (47 USC 223a): alerts and the 24-hour safety
    // hide come before everything else in the tick.
    if (_controller?.cron === "* * * * *") await runRemovalClock(env);
    // client_errors_daily is keyed by UTC day with 90-day retention, so the
    // prune only ever finds work once a day: run it on the daily 03:17 cron,
    // not on all 1,440 minute ticks (each one cost Free-plan CPU, profiled
    // 2026-12-17). A call with no cron name (tests, manual) still prunes.
    if (_controller?.cron !== "* * * * *") {
      try {
        await pruneClientErrors(env);
      } catch (error) {
        console.error("scheduled client-error retention cleanup failed:", error);
      }
      // Recovery email: expired links and send counts older than 2 days.
      try {
        await pruneEmailTokens(env);
      } catch (error) {
        console.error("recovery email sweep failed:", error instanceof Error ? error.name : "unknown");
      }
      // Kid accounts (0132): unapproved requests and parent emails after 14
      // days, expired links, consent records 3 years after an account closed.
      try {
        await pruneKidRequests(env);
      } catch (error) {
        console.error("kid account sweep failed:", error instanceof Error ? error.name : "unknown");
      }
      // Fediverse: old outside posts, seen ids and finished deliveries.
      try {
        await pruneFediverse(env);
      } catch (error) {
        console.error("fediverse prune failed:", error instanceof Error ? error.name : "unknown");
      }
      // Web vitals retention (the beacon no longer sweeps on every sample).
      try {
        await pruneVitals(env);
      } catch (error) {
        console.error("web vitals retention sweep failed:", error instanceof Error ? error.name : "unknown");
      }
      // TAKE IT DOWN requests: signature, contact and details go a year after the decision.
      try {
        await clearOldTakeItDownContacts(env);
      } catch (error) {
        console.error("take it down contact cleanup failed:", error instanceof Error ? error.name : "unknown");
      }
      try {
        await pruneOrphanPrints(env);
      } catch (error) {
        console.error("picture fingerprint cleanup failed:", error instanceof Error ? error.name : "unknown");
      }
      // 2FA secrets at rest: seal any legacy plain seed nobody used since.
      try {
        const totp = await sealLegacyTotpSecrets(env);
        if (totp.sealed) console.info("sealed legacy 2FA secrets", totp);
      } catch (error) {
        console.error("2FA secret sealing sweep failed:", error instanceof Error ? error.name : "unknown");
      }
    }
    // Counts held by this isolate (view counts, page views, vitals; see
    // api/core/write-behind.ts) go out in one batch; nothing when none.
    try {
      await flushCounts(env);
    } catch (error) {
      console.error("write-behind flush failed:", error instanceof Error ? error.name : "unknown");
    }
    // Both crons fire at 03:17. Only one may count, or one bad moment is two
    // of the three strikes that put the maintenance page up.
    try {
      if (_controller?.cron !== DAILY_CRON || !(await healthCheckedLately(env))) {
        const healthy = await applicationHealthCheck(env);
        await recordMaintenanceHealth(env, healthy);
      }
    } catch (error) {
      console.error("automatic maintenance monitor could not update state:", error instanceof Error ? error.name : "unknown");
    }
    // Turso usage guard: a Platform API read every 15 minutes, no DB reads.
    // Goes by when the tick was due: one that starts late must not skip it.
    if (_controller?.cron === "* * * * *" && new Date(_controller.scheduledTime).getUTCMinutes() % GUARD_EVERY_MINUTES === 0) {
      try {
        // withRequestDb() blanked the URL in env; the guard needs it to know Turso is on.
        await runTursoUsageGuard({ ...env, TURSO_DATABASE_URL: sharedEnv.TURSO_DATABASE_URL });
      } catch (error) {
        console.error("turso usage guard failed:", error instanceof Error ? error.name : "unknown");
      }
    }
    // Post timers (A5): due close/open timers fire on the minute tick (one
    // small index read and nothing else when none is due).
    if (_controller?.cron === "* * * * *") {
      try {
        const timers = await runDuePostTimers(env);
        if (timers.fired || timers.skipped) console.info("post timers", timers);
      } catch (error) {
        console.error("post timers sweep failed:", error instanceof Error ? error.message : "unknown");
      }
      // Fediverse: note new posts, recheck the ledger, send a few delivery
      // chunks (one settings read and nothing else while it's off).
      try {
        const fedi = await sweepFediverse(env);
        if (fedi.created || fedi.updated || fedi.deleted || fedi.sent || fedi.failed) console.info("fediverse sweep", fedi);
      } catch (error) {
        console.error("fediverse sweep failed:", error instanceof Error ? error.message : "unknown");
      }
      // Bookmark reminders (A29): due reminders become notifications (one
      // small index read and nothing else when none is due).
      try {
        const reminders = await runDueBookmarkReminders(env);
        if (reminders.sent || reminders.dropped) console.info("bookmark reminders", reminders);
      } catch (error) {
        console.error("bookmark reminders sweep failed:", error instanceof Error ? error.message : "unknown");
      }
      // Lookout: reads every new public post within a minute or two, report
      // only (one settings read and nothing else while the module is off).
      try {
        const lookout = await runLookoutTick(env);
        if (lookout.read || lookout.reported || lookout.raid) console.info("lookout", lookout);
      } catch (error) {
        console.error("lookout sweep failed:", error instanceof Error ? error.message : "unknown");
      }
      // Image bytes in R2 (api/media-tick.ts, docs/r2-migration.md): nothing
      // at all without the MEDIA binding; with it, queued deletions plus the
      // copy / move / restore job that MEDIA_STEP and MEDIA_RESTORE call for.
      try {
        const media = await runMediaTick(env);
        if (Object.keys(media).length > 0) console.info("image media", media);
      } catch (error) {
        console.error("image media tick failed:", error instanceof Error ? error.message : "unknown");
      }
      }
      // Community import (api/import/jobs.ts): one bounded step of the
      // active job, if any (one small read and nothing else otherwise).
      try {
        const step = await runImportTick(env);
        if (step.ran) console.info("community import", step);
      } catch (error) {
        console.error("community import tick failed:", error instanceof Error ? error.name : "unknown");
      }
      // Picture scanner (docs/image-scanner.md): checks one stored picture.
      // Off by default, and then it returns without touching the database.
      try {
        await runImageScanTick(env, new Date(_controller.scheduledTime));
      } catch (error) {
        console.error("image scan tick failed:", error instanceof Error ? error.name : "unknown");
      }
    }
    // The every-minute cron runs a bounded sweep during the nightly UTC
    // window. The separate 03:17 cron remains available for other scheduled
    // maintenance and does not trigger a duplicate AutoMod batch.
    const scheduledAt = new Date();
    if (_controller?.cron === "* * * * *" && scheduledAt.getUTCHours() === 3 && scheduledAt.getUTCMinutes() >= 17) {
      try {
        const result = await runWemposClaudeNightlyAutoMod(env);
        if (result.attempted || result.reported || result.failed) {
          console.info("wemposclaude nightly automod batch", result);
        }
      } catch (error) {
        console.error("wemposclaude nightly automod sweep failed:", (error as { message?: unknown } | null | undefined)?.message ?? error);
      }
    }
    // The search for altered copies of reported pictures: one small slice.
    if (_controller?.cron === "* * * * *") {
      // A tick that set up or cleaned a drill has spent its CPU budget.
      let drill: string | null = null;
      try {
        drill = await runRemovalDrills(env);
      } catch (error) {
        console.error("removal drill failed:", error instanceof Error ? error.name : "unknown");
      }
      if (!drill) await runPictureSearch(env);
    }
  },
  // Fediverse delivery queue (optional FEDI_QUEUE binding): each message
  // names delivery chunks; a failed send is rescheduled in the table, so
  // the message is always acked.
  async queue(batch: MessageBatch<{ readonly ids: readonly number[] }>, sharedEnv: Env): Promise<void> {
    const env = withRequestDb(sharedEnv);
    const ids = batch.messages.flatMap((message) => (Array.isArray(message.body?.ids) ? message.body.ids.map(Number).filter(Number.isInteger) : []));
    try {
      if (ids.length) await deliverChunks(env, ids, ids.length);
    } catch (error) {
      console.error("fediverse queue delivery failed:", error instanceof Error ? error.message : "unknown");
    }
    batch.ackAll();
  },
  async fetch(request: Request, sharedEnv: Env, ctx: ExecutionContext): Promise<Response> {
    const requestEnv = withRequestDb(envForHost(sharedEnv, new URL(request.url)));
    rememberExecutionContext(request, ctx);
    // The daily crawler budget (api/core/crawler-budget.ts): members and
    // guests go straight through; crawlers are counted, and refused once
    // their share is spent. It never skips Anubis or any check below.
    const response = await withCrawlerBudget(request, requestEnv, ctx, (env) => answerRequest(request, env, ctx));
    // Held counts go out only when old or many (api/core/write-behind.ts).
    maybeFlushCounts(requestEnv, ctx);
    // Open tabs hear about it over the live connection (api/live/).
    pokeAfterWrite(request, response, requestEnv, ctx);
    return response;
  },

};

async function answerRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const canonicalOrigin = configuredOrigin(env && env.SITE_ORIGIN);
  if (canonicalOrigin && url.hostname.endsWith(".workers.dev") && url.origin !== canonicalOrigin) {
    return Response.redirect(`${canonicalOrigin}${url.pathname}${url.search}`, 301);
  }
  const scene = await hardMaintenanceScene(env);
  if (scene) return maintenanceResponse(request, env, scene);
  // Beta's site code comes before every page, file and API below.
  const locked = await siteLock(request, env, url);
  if (locked) return locked;
  const otherHost = adminHostRouting(request, env, url);
  if (otherHost) return otherHost;
  if (url.pathname.startsWith("/api/")) return apiResponse(request, env, ctx, url);
  const library = await handleCdnCopy(request, url);
  if (library) return library;
  const maintenanceSurface = await maintenancePublicResponse(request, env, url.pathname);
  if (maintenanceSurface) return maintenanceSurface;
  const loginWall = await loginRequiredAgentResponse(request, env, url.pathname, wantsMarkdown(request));
  if (loginWall) return loginWall;
  const emojiSheet = await handleEmojiStylesheet(request, env, url.pathname);
  if (emojiSheet) return emojiSheet;
  try {
    const modelFile = await handleTranslateModelRoutes(request, env, url.pathname);
    if (modelFile) return modelFile;
  } catch (error) {
    return errorReply(error, "translation file request failed:");
  }
  if (url.pathname === "/mcp") {
    try {
      return await handleMcp(request, env);
    } catch (error) {
      return errorReply(error, "MCP request failed:");
    }
  }
  if (url.pathname === "/a2a") {
    try {
      return await withoutFeedbackCounts(request, await handleA2a(request, env));
    } catch (error) {
      return errorReply(error, "A2A request failed:");
    }
  }
  // Fediverse (ActivityPub): other servers can't solve the CAPTCHA, so
  // these paths answer before it. Every route 404s while the owner's
  // switch is off or the forum needs a sign-in (api/fediverse/routes.ts).
  try {
    const fediverse = await handleFediverse(request, env, url.pathname);
    if (fediverse) return fediverse;
  } catch (error) {
    return errorReply(error, "fediverse request failed:");
  }
  try {
    const feed = await handleFeeds(request, env, url.pathname);
    if (feed) return await privateWhenLoginRequired(feed, request, env);
    const discovery = await handleDiscovery(request, env, url.pathname);
    if (discovery) return await privateWhenLoginRequired(discovery, request, env);
  } catch (error) {
    return errorReply(error, "discovery request failed:");
  }
  const toMarkdown = challengeMarkdownRedirect(request, url);
  if (toMarkdown) return toMarkdown;
  const anubisPage = await anubisProxy(request, env);
  if (anubisPage) return withChallengeLinkHeader(anubisPage, url.pathname);
  const gated = await anubisCheck(request, env);
  if (gated) return gated;
  try {
    const handoff = await handleAdminHandoff(request, env, url);
    if (handoff) return secureResponse(handoff);
  } catch (error) {
    return errorReply(error, "admin handoff failed:");
  }
  try {
    const sandbox = await polytoriaSandboxResponse(request, env, url);
    if (sandbox) return sandbox;
  } catch (error) {
    return errorReply(error, "preview sandbox request failed:");
  }
  if (!env.ASSETS) return json({ error: "static assets are not configured." }, 503);
  try {
    const page = await withOnDeviceCsp(markAdminHost(withDiscoveryHeaders(
      secureResponse(await stampedAssetResponse(
        honestAssetResponse(await env.ASSETS.fetch(unconditional(request)), url), env, request, url, ctx,
        (sub) => answerRequest(sub, env, ctx),
      )),
      url.pathname,
    ), env, url), env, request, url);
    // Permalinks (G6): only a path that ended up a 404 is looked up.
    if (page.status === 404) {
      const moved = await permalinkRedirect(request, env, url);
      if (moved) return secureResponse(moved);
    }
    scheduleCount(ctx, request, env, url, page);
    return page;
  } catch (error) {
    console.error("static asset request failed:", error);
    return json({ error: "the requested page could not be loaded:(" }, 500);
  }
}

