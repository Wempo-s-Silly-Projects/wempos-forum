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

import { HttpError, json, secureResponse, securityHeaders, unconditional } from "./api/core/http.mjs";
import { STATIC_HTML_PAGES } from "./constants.mjs";
import { dispatch, errorReply } from "./api/core/http-base.mjs";
import { codedErrorReply } from "./api/core/error-codes.mjs";
import { handleAuthRoutes } from "./api/session.mjs";
import { handlePostRoutes } from "./api/posts.mjs";
import { handleProfileRoutes } from "./api/profiles.mjs";
import { handleModerationRoutes } from "./api/moderation.mjs";
import { handleNotificationsRoutes } from "./api/notifications.mjs";
import { handleSubscriptionsRoutes } from "./api/subscriptions.mjs";
import { handleThreadMuteRoutes } from "./api/thread-mutes.mjs";
import { handleThreadLockRoutes } from "./api/thread-locks.mjs";
import { handlePasskeyRoutes } from "./api/passkeys.mjs";
import { anubisCheck, anubisProxy } from "./api/core/anubis.mjs";
import { adminHostRouting, adminOrigin, handleAdminHandoff, markAdminHost } from "./api/admin-host.mjs";
import { handleEmojiStylesheet } from "./api/core/emoji-set.mjs";
import { handlePollRoutes } from "./api/polls.mjs";
import { handleBookmarkRoutes } from "./api/bookmarks.mjs";
import { handleGifRoutes } from "./api/gifs.mjs";
import { handleLeaderboardRoutes } from "./api/leaderboard.mjs";
import { handleRulesRoutes } from "./api/rules.mjs";
import { handleAttachmentRoutes } from "./api/attachments.mjs";
import { handleAppealRoutes } from "./api/appeals.mjs";
import { handleWallRoutes } from "./api/wall.mjs";
import { handleModLogRoutes } from "./api/modlogs.mjs";
import { handleBlockRoutes } from "./api/blocks.mjs";
import { handleTotpRoutes } from "./api/twofa.mjs";
import { handleAccountSecurityRoutes } from "./api/account-security.mjs";
import { handleAccountsRoutes } from "./api/accounts.mjs";
import { handleAccountsV2Routes } from "./api/accounts-v2.mjs";
import { ensureFilterWords, handleFilterAdminRoutes } from "./api/filterstore.mjs";
import { handleChatRoutes } from "./api/chat.mjs";
import { handleDmGroupRoutes } from "./api/dm-groups.mjs";
import { handleConversationSearchRoutes } from "./api/conversation-search.mjs";
import { handleDmImageRoutes } from "./api/dm-images.mjs";
import { handleRelayRoutes } from "./api/relay.mjs";
import { handleChatLinkRoutes } from "./api/chat-link.mjs";
import { handleTraditionRoutes } from "./api/traditions.mjs";
import { handleExportRoutes } from "./api/export.mjs";
import { handleAutoModRoutes, runWemposClaudeNightlyAutoMod } from "./api/automod.mjs";
import { handleCaseRoutes } from "./api/cases.mjs";
import { handleDmReportRoutes } from "./api/dm-reports.mjs";
import { handleBrandingRoutes, readStoredBranding } from "./api/branding.mjs";
import { handleSaturdayFoolsRoutes, saturdayFoolsMeta } from "./api/saturday-fools.mjs";
import { handleAnalyticsRoutes, scheduleCount } from "./api/analytics.mjs";
import { handleVitalsRoutes } from "./api/vitals.mjs";
import { handleClientErrorRoutes, pruneClientErrors } from "./api/client-errors.mjs";
import { handleMaintenanceRoutes, maintenanceEnabled } from "./api/maintenance.mjs";
import { readSession } from "./api/core/auth.mjs";
import {
  challengeMarkdownRedirect, handleDiscovery, wantsMarkdown, withChallengeLinkHeader, withDiscoveryHeaders,
} from "./api/discovery.mjs";
import { handleFeeds } from "./api/feeds.mjs";
import { handleInviteRoutes } from "./api/invites.mjs";
import { handleAdminToolRoutes } from "./api/admin-tools.mjs";
import { handleBookmarkFolderRoutes } from "./api/bookmark-folders.mjs";
import { handleFollowRoutes } from "./api/follows.mjs";
import { handleDmReactionRoutes } from "./api/dm-reactions.mjs";
import { handleTagRoutes } from "./api/tags.mjs";
import { handleMcp } from "./api/mcp.mjs";
import { handleA2a } from "./api/a2a.mjs";
import { handleLinkPreviewRoutes } from "./api/link-preview.mjs";
import { handleModuleRoutes } from "./api/modules.mjs";
import { handleSiteSettingsRoutes } from "./api/site-settings.mjs";
import { handleBannerRoutes } from "./api/banner.mjs";
import { handleWelcomeRoutes } from "./api/welcome.mjs";
import { handlePermalinkRoutes, permalinkRedirect } from "./api/permalinks.mjs";
import { handleScreenedUrlRoutes } from "./api/screened-urls.mjs";
import { handlePostNoticeRoutes } from "./api/post-notices.mjs";
import { handleDsaReportRoutes } from "./api/dsa-reports.mjs";
import { handleCannedReplyRoutes } from "./api/canned-replies.mjs";
import { handleComposerMessageRoutes } from "./api/composer-messages.mjs";
import { handleUnlistRoutes } from "./api/unlist.mjs";
import { handlePinOptionsRoutes } from "./api/pin-options.mjs";
import { handleFeaturedLinkRoutes } from "./api/featured-link.mjs";
import { handleSuggestedTopicsRoutes } from "./api/suggested-topics.mjs";
import { handleAboutRoutes } from "./api/about.mjs";
import { handleInviteCodeRoutes } from "./api/invite-codes.mjs";
import { handleExperimentRoutes } from "./api/experiments.mjs";
import { handleFullSearchRoutes } from "./api/full-search.mjs";
import { handlePostTranslationRoutes } from "./api/post-translations.mjs";
import { rememberExecutionContext } from "./api/search-index.mjs";
import { gateModulePath, offClientModuleIds, optInClientModuleIds } from "./api/core/modules.mjs";
import { publicSettings } from "./api/core/site-settings.mjs";
import {
  GUEST_ROUTES, loginGate, loginRequiredAgentResponse, requireLoginForApi, settingsForVisitor,
} from "./api/core/login-required.mjs";
import { attributeEscape, withPageHead } from "./api/seo.mjs";
import { accountsOrigin, configuredOrigin } from "./api/core/site.mjs";
import { sourceUrl } from "./api/core/source-url.mjs";
import { isAutoMaintenanceActive, recordMaintenanceHealth } from "./api/core/maintenance.mjs";
import { routeForPath, routeModuleId } from "./public/js/router.js";
import { textSizeAttribute } from "./public/js/site-settings.js";

export { canViewPost } from "./api/core/visibility.mjs";
export { isValidUsername } from "./api/core/shapers.mjs";
export { createSession } from "./api/core/auth.mjs";
export {
  hashPassword,
  isValidPassword,
  isValidPasswordPepper,
  isValidSetupSecret,
  verifyPassword,
} from "./api/core/passwords.mjs";
export {
  createAvatarVersion,
  imageResponse,
  sanitizeImage,
  sniffImageMime,
  blobToUint8Array,
} from "./api/core/images.mjs";
export { rateLimit } from "./api/core/http.mjs";
export { AnubisRuntime } from "./api/core/anubis.mjs";
export { createUserBan } from "./api/moderation.mjs";
export { fanOutStatements, notificationBatchStatements, unreadCount } from "./api/notifications.mjs";
function notFound(request, env, url, path) {
  if (path.startsWith("/api/")) throw new HttpError(404, "that API endpoint doesn't exist!");
  throw new HttpError(404, "not found");
}

const API_HANDLERS = [handleAuthRoutes, handlePostRoutes, handleProfileRoutes, handleModerationRoutes, handleNotificationsRoutes, handleSubscriptionsRoutes, handleThreadMuteRoutes, handlePollRoutes, handleBookmarkRoutes, handleAttachmentRoutes, handleGifRoutes, handleLeaderboardRoutes, handleRulesRoutes, handleAppealRoutes, handleWallRoutes, handleModLogRoutes, handleBlockRoutes, handleTotpRoutes, handleAccountSecurityRoutes, handleAccountsRoutes, handleAccountsV2Routes, handleFilterAdminRoutes, handleRelayRoutes, handleChatLinkRoutes, handleChatRoutes, handleDmGroupRoutes, handleConversationSearchRoutes, handleDmImageRoutes, handleTraditionRoutes, handleExportRoutes, handleAutoModRoutes, handleCaseRoutes, handleDmReportRoutes, handleBrandingRoutes, handleSaturdayFoolsRoutes, handleAnalyticsRoutes, handleVitalsRoutes, handleClientErrorRoutes, handleMaintenanceRoutes, handleInviteRoutes, handleBookmarkFolderRoutes, handleFollowRoutes, handleAdminToolRoutes, handleDmReactionRoutes, handleTagRoutes, handleThreadLockRoutes, handlePasskeyRoutes, handleLinkPreviewRoutes, handleModuleRoutes, handleSiteSettingsRoutes, handleFullSearchRoutes, handlePostTranslationRoutes, handleBannerRoutes, handleWelcomeRoutes, handleUnlistRoutes, handlePinOptionsRoutes, handleFeaturedLinkRoutes, handleSuggestedTopicsRoutes, handleInviteCodeRoutes, handleExperimentRoutes, handleAboutRoutes, handlePermalinkRoutes, handleComposerMessageRoutes, handleScreenedUrlRoutes, handlePostNoticeRoutes, handleDsaReportRoutes, handleCannedReplyRoutes];
const answerApiRoute = dispatch(API_HANDLERS, notFound);

function shellMetas(env, branding, fools = "", offModules = [], settings = {}, optInModules = []) {
  const build = env.VERSION ? [env.VERSION, env.COMMIT_SHA].filter(Boolean).join("@") : "";
  const accounts = accountsOrigin(env);
  // The admin panel's own host (api/admin-host.mjs): the desk link and the
  // router read these two; both are absent when the desk stays at /admin.
  const admin = adminOrigin(env);
  return [
    ["app-build", build], ["accounts-origin", accounts],
    ["admin-origin", admin], ["site-origin", admin ? configuredOrigin(env.SITE_ORIGIN) : ""],
    ["site-name", branding.name], ["site-tagline", branding.tagline], ["site-footer", branding.footer],
    ["source-url", sourceUrl(env)], ["saturday-fools", fools], ["site-modules-off", offModules.join(",")],
    ["site-modules-on", optInModules.join(",")],
    // Public site settings the owner changed (api/core/site-settings.mjs), as JSON.
    ["site-settings", Object.keys(settings).length ? JSON.stringify(settings) : ""],
  ]
    .filter(([, content]) => content)
    .map(([name, content]) => `<meta name="${name}" content="${attributeEscape(content)}">`)
    .join("");
}

async function stampedAssetResponse(assetResponse, env, request, url) {
  const type = assetResponse.headers.get("Content-Type") || "";
  if (!type.includes("text/html")) return assetResponse;
  // login_required: a guest gets the sign-in page's head (never a post's)
  // and is sent to /signin from any other page (api/core/login-required.mjs).
  const guest = await loginGate(request, env);
  const routeName = routeForPath(url.pathname, url.search).name;
  if (guest && assetResponse.status === 200 && !GUEST_ROUTES.includes(routeName) && routeName !== "not-found") {
    await assetResponse.body?.cancel();
    return new Response(null, {
      status: 302,
      headers: { Location: "/signin", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
    });
  }
  const headUrl = guest ? new URL("/signin", url) : url;
  const brandingRead = readStoredBranding(env);
  const [branding, offModules, fools, settings, html, optInModules] = await Promise.all([
    brandingRead,
    offClientModuleIds(env, request),
    saturdayFoolsMeta(env),
    publicSettings(env, request).then((all) => settingsForVisitor(request, env, all)),
    assetResponse.text().then((shell) => withPageHead(shell, request, env, headUrl, brandingRead)),
    optInClientModuleIds(env, request),
  ]);
  const stamp = shellMetas(env, branding, fools, offModules, settings, optInModules);
  const headers = new Headers(assetResponse.headers);
  headers.delete("Content-Length");
  headers.delete("ETag");
  headers.delete("Last-Modified");
  headers.set("Cache-Control", "no-store");
  if (guest) headers.set("X-Robots-Tag", "noindex, nofollow");
  const pageModule = routeModuleId(routeName);
  const moduleOff = assetResponse.status === 200 && pageModule !== null && offModules.includes(pageModule);
  // default_text_size (G15): painted before CSS for devices with no saved
  // size; theme-preload.js drops it for an explicit "default".
  const textSize = textSizeAttribute(settings.default_text_size);
  const sized = textSize ? html.replace("<html", () => `<html data-text-size="${textSize}"`) : html;
  return new Response(sized.includes("</head>") ? sized.replace("</head>", () => stamp + "</head>") : sized, {
    status: moduleOff ? 404 : assetResponse.status,
    statusText: moduleOff ? "not found" : assetResponse.statusText,
    headers,
  });
}

const PLAIN_404_PREFIXES = ["/.well-known/", "/locales/"];
const PLAIN_404_CACHE = "public, max-age=60";

function honestAssetResponse(assetResponse, url) {
  const type = assetResponse.headers.get("Content-Type") || "";
  if (assetResponse.status !== 200 || !type.includes("text/html")) return assetResponse;
  if (STATIC_HTML_PAGES.some((page) => url.pathname === page || url.pathname === page.replace(/\.html$/, ""))) {
    return assetResponse;
  }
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
  // Wempo Accounts' sign out everywhere and password reset: relay-token
  // gated, they end sessions and never start one, so maintenance mustn't
  // block them.
  "/api/relay/session-revoke-all",
  "/api/relay/password-set",
]);

const MAINTENANCE_AUTH_EXEMPT = new Set([
  "/api/auth/login",
  "/api/auth/totp",
  "/api/auth/passkey/options",
  "/api/auth/passkey",
  "/api/auth/sso/redeem",
  "/api/relay/password-verify",
]);

async function maintenanceApiResponse(request, env, path) {
  if (MAINTENANCE_API_EXEMPT.has(path) || !(await maintenanceEnabled(env))) return null;
  let session = null;
  try { session = await readSession(request, env); } catch { /* fail closed for this request */ }
  if (["owner", "admin"].includes(session?.user?.role)) return null;
  if (MAINTENANCE_AUTH_EXEMPT.has(path) || (path === "/api/session" && !session?.user)) return null;
  return json(
    { error: "the forum is temporarily unavailable for maintenance", code: "maintenance_mode" },
    503,
    { "Cache-Control": "no-store", "Retry-After": "60" },
  );
}



async function maintenancePublicResponse(request, env, path) {
  const isAgentSurface = path === "/mcp" || path === "/a2a" || path === "/feed.xml" || path === "/llms.txt" ||
    /^\/c\/[a-z0-9-]+\/feed\.xml$/.test(path);
  if (!isAgentSurface || !(await maintenanceEnabled(env))) return null;
  let session = null;
  try { session = await readSession(request, env); } catch { /* fail closed for this request */ }
  if (["owner", "admin"].includes(session?.user?.role)) return null;
  return json(
    { error: "the forum is temporarily unavailable for maintenance", code: "maintenance_mode" },
    503,
    { "Cache-Control": "no-store", "Retry-After": "60" },
  );
}

async function routeApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  if (!env.FORUM_DB) throw new HttpError(503, "the forum database is not configured");

  await ensureFilterWords(env);
  await gateModulePath(request, env, path);

  return answerApiRoute(request, env, url, path, method, ctx);
}

async function applicationHealthCheck(env) {
  if (!env.FORUM_DB || !env.ASSETS) return false;
  try {
    const db = await env.FORUM_DB.prepare("SELECT 1 AS ok").first();
    if (Number(db?.ok) !== 1) return false;

    await env.FORUM_DB.prepare("SELECT key, value FROM site_settings LIMIT 1").first();
    await env.FORUM_DB.prepare("SELECT id FROM users LIMIT 1").first();

    const checkAsset = async (path, expectedType) => {
      const response = await env.ASSETS.fetch(new Request(new URL(path, "https://health.internal")));
      const type = (response.headers.get("Content-Type") || "").toLowerCase();
      await response.body?.cancel();
      return response.status === 200 && type.includes(expectedType);
    };
    if (!(await checkAsset("/", "text/html"))) return false;
    if (!(await checkAsset("/js/app.js", "javascript"))) return false;

    const version = await routeApi(new Request("https://health.internal/api/version"), env, undefined);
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


async function maintenanceResponse(request, env) {
  const url = new URL(request.url);
  const isAsset = MAINTENANCE_ASSETS.has(url.pathname);

  if (!isAsset && url.pathname.startsWith("/api/")) {
    return json(
      { error: "the forum is temporarily unavailable for maintenance...", code: "maintenance_mode" },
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
    "default-src 'none'; style-src 'self'; script-src 'self'; media-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  if (!isAsset) headers.set("Retry-After", "300");

  const body = asset?.ok
    ? asset.body
    : "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Maintenance · Wempo's Forum</title><main><h1>We're down for maintenance</h1><p>Wempo's Forum is temporarily unavailable. Please try again soon.</p><p><a href=\"/\">Try again</a></p></main></html>";
  if (!asset?.ok) headers.set("Content-Type", "text/html; charset=utf-8");

  return new Response(request.method === "HEAD" ? null : body, {
    status: isAsset && asset?.ok ? asset.status : 503,
    statusText: isAsset && asset?.ok ? asset.statusText : "service unavailable:(",
    headers,
  });
}

export default {
  async scheduled(_controller, env) {
    try {
      await pruneClientErrors(env);
    } catch (error) {
      console.error("scheduled client-error retention cleanup failed:", error);
    }
    try {
      const healthy = await applicationHealthCheck(env);
      await recordMaintenanceHealth(env, healthy);
    } catch (error) {
      console.error("automatic maintenance monitor could not update state:", error instanceof Error ? error.name : "unknown");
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
        console.error("wemposclaude nightly automod sweep failed:", error?.message ?? error);
      }
    }
  },
  async fetch(request, env, ctx) {
    rememberExecutionContext(request, ctx);
    const url = new URL(request.url);
    const canonicalOrigin = configuredOrigin(env && env.SITE_ORIGIN);
    if (canonicalOrigin && url.hostname.endsWith(".workers.dev") && url.origin !== canonicalOrigin) {
      return Response.redirect(`${canonicalOrigin}${url.pathname}${url.search}`, 301);
    }
    if (env.MAINTENANCE_MODE === "on" || env.MAINTENANCE_MODE === "true" || await isAutoMaintenanceActive(env)) {
      return maintenanceResponse(request, env);
    }
    const otherHost = adminHostRouting(request, env, url);
    if (otherHost) return otherHost;
    if (url.pathname.startsWith("/api/")) {
      try {
        const maintenance = await maintenanceApiResponse(request, env, url.pathname);
        if (maintenance) return maintenance;
        const refused = await anubisCheck(request, env);
        if (refused) return refused;
        await requireLoginForApi(request, env, url.pathname);
        return await routeApi(request, env, ctx);
      } catch (error) {
        return codedErrorReply(error, "forum request failed:");
      }
    }
    const maintenanceSurface = await maintenancePublicResponse(request, env, url.pathname);
    if (maintenanceSurface) return maintenanceSurface;
    const loginWall = await loginRequiredAgentResponse(request, env, url.pathname, wantsMarkdown(request));
    if (loginWall) return loginWall;
    const emojiSheet = await handleEmojiStylesheet(request, env, url.pathname);
    if (emojiSheet) return emojiSheet;
    if (url.pathname === "/mcp") {
      try {
        return await handleMcp(request, env);
      } catch (error) {
        return errorReply(error, "MCP request failed:");
      }
    }
    if (url.pathname === "/a2a") {
      try {
        return await handleA2a(request, env);
      } catch (error) {
        return errorReply(error, "A2A request failed:");
      }
    }
    try {
      const feed = await handleFeeds(request, env, url.pathname);
      if (feed) return feed;
      const discovery = await handleDiscovery(request, env, url.pathname);
      if (discovery) return discovery;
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
    if (!env.ASSETS) return json({ error: "static assets are not configured." }, 503);
    try {
      const page = markAdminHost(withDiscoveryHeaders(
        secureResponse(await stampedAssetResponse(honestAssetResponse(await env.ASSETS.fetch(unconditional(request)), url), env, request, url)),
        url.pathname,
      ), env, url);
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
  },

};
