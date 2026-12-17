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

// Route composition and the Worker entrypoint. All handler logic lives under
// api/; worker.mjs re-exports the functions that tests import. workerd
// validates every Worker export as a function or ExportedHandler, so besides
// the default fetch only `export { ... } from` re-exports appear here.
import { HttpError, json, secureResponse, securityHeaders, unconditional } from "./api/core/http.mjs";
import { STATIC_HTML_PAGES } from "./constants.mjs";
// Phase-2 Kitskey migration: the ONE error classifier and the dispatch chain
// come from the vendored framework (core re-exports both; the byte-pin keeps
// them identical). worker.mjs stops carrying its second copy of the mapping.
import { dispatch, errorReply } from "./api/vendor/http.mjs";
import { codedErrorReply } from "./api/core/error-codes.mjs";
import { handleAuthRoutes } from "./api/session.mjs";
import { handlePostRoutes } from "./api/posts.mjs";
import { handleProfileRoutes } from "./api/profiles.mjs";
import { handleModerationRoutes } from "./api/moderation.mjs";
import { handleNotificationsRoutes } from "./api/notifications.mjs";
import { handleSubscriptionsRoutes } from "./api/subscriptions.mjs";
import { handleThreadMuteRoutes } from "./api/thread-mutes.mjs";
import { handlePrivateNoteRoutes } from "./api/private-notes.mjs";
import { handleSavedSearchRoutes } from "./api/saved-searches.mjs";
import { handleThreadSummaryRoutes } from "./api/thread-summaries.mjs";
import { handleThreadLockRoutes } from "./api/thread-locks.mjs";
import { handlePasskeyRoutes } from "./api/passkeys.mjs";
import { anubisCheck, anubisProxy } from "./api/core/anubis.mjs";
import { adminHostRouting, adminOrigin, handleAdminHandoff, markAdminHost } from "./api/admin-host.mjs";
import { handleEmojiStylesheet } from "./api/core/emoji-set.mjs";
import { handlePollRoutes } from "./api/polls.mjs";
import { handleBookmarkRoutes } from "./api/bookmarks.mjs";
import { handleArchiveRoutes } from "./api/archive.mjs";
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
import { ensureFilterWords, handleFilterAdminRoutes } from "./api/filterstore.mjs";
import { handleChatLinkRoutes } from "./api/chat-link.mjs";
import { handleChatRoutes } from "./api/chat.mjs";
import { handleDmGroupRoutes } from "./api/dm-groups.mjs";
import { handleConversationSearchRoutes } from "./api/conversation-search.mjs";
import { handleDmImageRoutes } from "./api/dm-images.mjs";
import { handleRelayRoutes } from "./api/relay.mjs";
import { handleTraditionRoutes } from "./api/traditions.mjs";
import { handleExportRoutes } from "./api/export.mjs";
import { handleAutoModRoutes, runWemposClaudeNightlyAutoMod } from "./api/automod.mjs";
import { handleDmReportRoutes } from "./api/dm-reports.mjs";
import { handleBrandingRoutes, readStoredBranding } from "./api/branding.mjs";
import { handleSaturdayFoolsRoutes, saturdayFoolsMeta } from "./api/saturday-fools.mjs";
import { handleAnalyticsRoutes, scheduleCount } from "./api/analytics.mjs";
import { handleVitalsRoutes } from "./api/vitals.mjs";
import { handleClientErrorRoutes, pruneClientErrors } from "./api/client-errors.mjs";
import { handleMaintenanceRoutes, maintenanceEnabled } from "./api/maintenance.mjs";
import { readSession } from "./api/core/auth.mjs";
import {
  challengeMarkdownRedirect, handleDiscovery, withChallengeLinkHeader, withDiscoveryHeaders,
} from "./api/discovery.mjs";
import { handleFeeds } from "./api/feeds.mjs";
import { handleInviteRoutes } from "./api/invites.mjs";
import { handleWeekRoutes } from "./api/week.mjs";
import { handleNewcomerRoutes } from "./api/newcomers.mjs";
import { handleStaffPickRoutes } from "./api/staff-picks.mjs";
import { handleStaffToolRoutes } from "./api/staff-tools.mjs";
import { handleBookmarkFolderRoutes } from "./api/bookmark-folders.mjs";
import { handleFollowRoutes } from "./api/follows.mjs";
import { handleDmReactionRoutes } from "./api/dm-reactions.mjs";
import { handleTagRoutes } from "./api/tags.mjs";
import { handleMcp } from "./api/mcp.mjs";
import { handleLinkPreviewRoutes } from "./api/link-preview.mjs";
import { handleModuleRoutes } from "./api/modules.mjs";
import { handleFullSearchRoutes } from "./api/full-search.mjs";
import { rememberExecutionContext } from "./api/search-index.mjs";
import { gateModulePath, offClientModuleIds } from "./api/core/modules.mjs";
import { attributeEscape, withPageHead } from "./api/seo.mjs";
import { accountsOrigin, configuredOrigin } from "./api/core/site.mjs";
import { sourceUrl } from "./api/core/source-url.mjs";
import { isAutoMaintenanceActive, recordMaintenanceHealth } from "./api/core/maintenance.mjs";
// The client router is the single source of truth for page routes (v5.2): a
// path it can't match answers the shell with an honest 404.
import { routeForPath, routeModuleId } from "./public/js/router.js";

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

// Phase-4 Kitskey migration: the static leg's two workers — secureResponse
// (the security-header re-wrap; the framework default set is already the
// forum's byte-identical set, so core binds no config override) and
// unconditional (the conditional-get force-200 trade for documents) — now
// come from the core leaf, which is the vendored framework verbatim.
// worker.mjs stops carrying its own copies; stampedAssetResponse (the build
// stamp) STAYS app-side — the build-meta injection is this app's document,
// not a framework concern.

// The API chain's not-found tail (phase-2 migration): the vendor dispatch
// calls it when no handler matched — the two 404 copies this worker has
// always carried, still THROWN so they classify through the one errorReply
// chain instead of growing a rival response shape.
function notFound(request, env, url, path) {
  if (path.startsWith("/api/")) throw new HttpError(404, "That API endpoint does not exist.");
  throw new HttpError(404, "Not found.");
}

// The API handler chain (phase-2 migration): each handler receives the shared
// dispatch context and answers only the paths it owns; `undefined` falls
// through to the next handler or the notFound tail — the vendor's dispatch()
// replaces the inlined handlers-for-loop, built once from the vendor import.
const API_HANDLERS = [handleAuthRoutes, handlePostRoutes, handleProfileRoutes, handleModerationRoutes, handleNotificationsRoutes, handleSubscriptionsRoutes, handleThreadMuteRoutes, handlePollRoutes, handleBookmarkRoutes, handleAttachmentRoutes, handleArchiveRoutes, handleGifRoutes, handleLeaderboardRoutes, handleRulesRoutes, handleAppealRoutes, handleWallRoutes, handleModLogRoutes, handleBlockRoutes, handleTotpRoutes, handleAccountSecurityRoutes, handleAccountsRoutes, handleFilterAdminRoutes, handleRelayRoutes, handleChatLinkRoutes, handleChatRoutes, handleDmGroupRoutes, handleConversationSearchRoutes, handleDmImageRoutes, handleTraditionRoutes, handleExportRoutes, handleAutoModRoutes, handleDmReportRoutes, handleBrandingRoutes, handleSaturdayFoolsRoutes, handleAnalyticsRoutes, handleVitalsRoutes, handleClientErrorRoutes, handleMaintenanceRoutes, handleInviteRoutes, handleWeekRoutes, handleNewcomerRoutes, handleStaffPickRoutes, handleBookmarkFolderRoutes, handleFollowRoutes, handleStaffToolRoutes, handleDmReactionRoutes, handleTagRoutes, handlePrivateNoteRoutes, handleSavedSearchRoutes, handleThreadSummaryRoutes, handleThreadLockRoutes, handlePasskeyRoutes, handleLinkPreviewRoutes, handleModuleRoutes, handleFullSearchRoutes];
const answerApiRoute = dispatch(API_HANDLERS, notFound);

// Stale-build stamp (v4.3.1): every HTML document the worker serves carries
// the build it came with (VERSION@COMMIT_SHA) as a <meta> tag. The client
// compares that stamp against the live /api/version — an SPA tab keeps the
// JS it was served with across deploys, and old JS talking to the newer
// backend is where the "page doesn't update after an action" class of
// misbehavior comes from; a mismatch offers the reload instead.
// Self-hosting (v5.17.0): the same stamp carries the instance's client config
// (Accounts origin) — each meta only when configured.
// Branding (v5.19.0): the owner-saved name/tagline/footer ride the same stamp,
// each only when saved, so a forum with no settings row serves today's bytes.
// Source link (v5.21.0, AGPL-3.0 §13): SOURCE_URL or the repo tree at
// COMMIT_SHA rides the stamp as source-url; neither set → no meta.
// Saturday Fools (v5.86): "saturday-fools" = "on" only when env SATURDAY_FOOLS
// is "on" and the owner has not forced it off (api/saturday-fools.mjs).
// Modules (docs/modules.md): the browser-side modules that are off ride
// site-modules-off; with every one on (the default) no meta is added.
function shellMetas(env, branding, fools = "", offModules = []) {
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
  ]
    .filter(([, content]) => content)
    .map(([name, content]) => `<meta name="${name}" content="${attributeEscape(content)}">`)
    .join("");
}

// SEO + share previews (v5.31.0): the same pass swaps the shell's static
// title/description for the page's own head (api/seo.mjs, visibility law).
async function stampedAssetResponse(assetResponse, env, request, url) {
  const type = assetResponse.headers.get("Content-Type") || "";
  if (!type.includes("text/html")) return assetResponse;
  // The shell's reads are independent of one another: issued together, the
  // document pays the slowest one instead of their sum (perf, thread TTFB).
  // The page head starts with them; it only needs the branding to format.
  const brandingRead = readStoredBranding(env);
  const [branding, offModules, fools, html] = await Promise.all([
    brandingRead,
    offClientModuleIds(env, request),
    saturdayFoolsMeta(env),
    assetResponse.text().then((shell) => withPageHead(shell, request, env, url, brandingRead)),
  ]);
  const stamp = shellMetas(env, branding, fools, offModules);
  // The served bytes change length, so the original Content-Length must go —
  // a stale length would truncate the stamped document. HTML also revalidates
  // by ETag, which only tracks the asset bytes: a deploy that bumps VERSION
  // without touching index.html would otherwise keep answering 304s with the
  // browser's OLD stamp. The shell is one small file — no-store keeps every
  // document load freshly stamped.
  const headers = new Headers(assetResponse.headers);
  headers.delete("Content-Length");
  headers.delete("ETag");
  // The byte length changed, so a validator for the old body no longer
  // describes these bytes — a retained Last-Modified would advertise a lie.
  headers.delete("Last-Modified");
  headers.set("Cache-Control", "no-store");
  // An off module's page is the honest not-found page (the client paints its
  // 404 view): MODULE_ROUTES maps each module-owned page to its module.
  const pageModule = routeModuleId(routeForPath(url.pathname, url.search).name);
  const moduleOff = assetResponse.status === 200 && pageModule !== null && offModules.includes(pageModule);
  return new Response(html.includes("</head>") ? html.replace("</head>", () => stamp + "</head>") : html, {
    status: moduleOff ? 404 : assetResponse.status,
    statusText: moduleOff ? "Not Found" : assetResponse.statusText,
    headers,
  });
}

// Honest 404s (v5.2, owner order "not found should say 404"): the assets
// binding's single-page-application fallback answers index.html with 200 for
// ANY path it has no file for. A miss under these prefixes is a missing
// document or locale file, never a page — a plain text 404, briefly cached.
const PLAIN_404_PREFIXES = ["/.well-known/", "/locales/"];
const PLAIN_404_CACHE = "public, max-age=60";

// Real files pass through untouched; only the SPA fallback (a 200 HTML answer
// for a path with no file) is re-judged. A path routeForPath can't match keeps
// the shell (so the client paints its 404 view) with status 404. Known routes
// stay 200 even when the record is missing (/posts/<id> does no D1 lookup).
function honestAssetResponse(assetResponse, url) {
  const type = assetResponse.headers.get("Content-Type") || "";
  if (assetResponse.status !== 200 || !type.includes("text/html")) return assetResponse;
  // A real standalone page (e.g. the service worker's offline page), served at
  // its .html path or the extensionless one the assets binding also answers.
  if (STATIC_HTML_PAGES.some((page) => url.pathname === page || url.pathname === page.replace(/\.html$/, ""))) {
    return assetResponse;
  }
  if (PLAIN_404_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    return new Response("Not found.\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": PLAIN_404_CACHE },
    });
  }
  if (routeForPath(url.pathname, url.search).name !== "not-found") return assetResponse;
  return new Response(assetResponse.body, { status: 404, statusText: "Not Found", headers: assetResponse.headers });
}

// ctx carries waitUntil (v3.1): background work rides it where a route needs
// one; the response returns without waiting. Callers without a ctx (tests)
// simply never schedule background checks.
const MAINTENANCE_API_EXEMPT = new Set([
  "/api/admin/maintenance",
  "/api/admin/client-errors",
  "/api/client-errors",
  "/api/vitals",
  "/api/version",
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
  // Owner and admins retain access to the API while maintenance is active.
  let session = null;
  try { session = await readSession(request, env); } catch { /* fail closed for this request */ }
  if (["owner", "admin"].includes(session?.user?.role)) return null;
  if (MAINTENANCE_AUTH_EXEMPT.has(path) || (path === "/api/session" && !session?.user)) return null;
  return json(
    { error: "The forum is temporarily unavailable for maintenance.", code: "maintenance_mode" },
    503,
    { "Cache-Control": "no-store", "Retry-After": "60" },
  );
}



async function maintenancePublicResponse(request, env, path) {
  const isAgentSurface = path === "/mcp" || path === "/feed.xml" || path === "/llms.txt" ||
    /^\/c\/[a-z0-9-]+\/feed\.xml$/.test(path);
  if (!isAgentSurface || !(await maintenanceEnabled(env))) return null;
  let session = null;
  try { session = await readSession(request, env); } catch { /* fail closed for this request */ }
  if (["owner", "admin"].includes(session?.user?.role)) return null;
  return json(
    { error: "The forum is temporarily unavailable for maintenance.", code: "maintenance_mode" },
    503,
    { "Cache-Control": "no-store", "Retry-After": "60" },
  );
}

async function routeApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  if (!env.FORUM_DB) throw new HttpError(503, "The forum database is not configured.");

  // Filter store (v4.3): prime the word-filter list cache once per request —
  // the D1 row when it exists, else the FILTERED_WORDS secret.
  await ensureFilterWords(env);
  // Modules: a path an off module owns answers 404 before any handler.
  await gateModulePath(request, env, path);

  return answerApiRoute(request, env, url, path, method, ctx);
}

// Automatic maintenance: the scheduled probe checks the database, the public
// shell, the browser entry module and the real API version route. Three
// consecutive failures switch visitors to the static 503 page; three
// consecutive successful probes restore normal routing.
async function applicationHealthCheck(env) {
  if (!env.FORUM_DB || !env.ASSETS) return false;
  try {
    const db = await env.FORUM_DB.prepare("SELECT 1 AS ok").first();
    if (Number(db?.ok) !== 1) return false;

    // Check required application tables and columns, not merely D1
    // connectivity. ensureFilterWords intentionally tolerates a missing
    // setting row/table, so the monitor probes the schema directly.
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
    console.error("Automatic maintenance health check failed:", error instanceof Error ? error.name : "unknown");
    return false;
  }
}

const MAINTENANCE_ASSETS = new Set(["/maintenance.css", "/maintenance.js"]);

async function maintenanceResponse(request, env) {
  const url = new URL(request.url);
  const isAsset = MAINTENANCE_ASSETS.has(url.pathname);

  // Keep machine clients machine-readable while the browser receives the
  // static maintenance document. MCP uses a JSON-RPC error envelope; ordinary
  // API routes use the forum's standard JSON error shape.
  if (!isAsset && url.pathname.startsWith("/api/")) {
    return json(
      { error: "The forum is temporarily unavailable for maintenance.", code: "maintenance_mode" },
      503,
      { "Retry-After": "300" },
    );
  }
  if (!isAsset && url.pathname === "/mcp") {
    return json(
      {
        jsonrpc: "2.0",
        error: { code: -32000, message: "The forum is temporarily unavailable for maintenance." },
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
    // The fallback below still gives visitors a useful message if assets fail.
  }

  // Reuse the shared response policy so maintenance pages retain HSTS and
  // every other baseline security header applied to ordinary responses.
  const headers = securityHeaders(new Headers(asset?.headers));
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  if (!isAsset) headers.set("Retry-After", "300");

  const body = asset?.ok
    ? asset.body
    : "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Maintenance · Wempo's Forum</title><main><h1>We're down for maintenance</h1><p>Wempo's Forum is temporarily unavailable. Please try again soon.</p><p><a href=\"/\">Try again</a></p></main></html>";
  if (!asset?.ok) headers.set("Content-Type", "text/html; charset=utf-8");

  return new Response(request.method === "HEAD" ? null : body, {
    status: isAsset && asset?.ok ? asset.status : 503,
    statusText: isAsset && asset?.ok ? asset.statusText : "Service Unavailable",
    headers,
  });
}

export default {
  async scheduled(_controller, env) {
    // client_errors_daily is keyed by UTC day with 90-day retention, so the
    // prune only ever finds work once a day: run it on the daily 03:17 cron,
    // not on all 1,440 minute ticks (each one cost Free-plan CPU, profiled
    // 2026-12-17). A call with no cron name (tests, manual) still prunes.
    if (_controller?.cron !== "* * * * *") {
      try {
        await pruneClientErrors(env);
      } catch (error) {
        console.error("Scheduled client-error retention cleanup failed:", error);
      }
    }
    try {
      const healthy = await applicationHealthCheck(env);
      await recordMaintenanceHealth(env, healthy);
    } catch (error) {
      console.error("Automatic maintenance monitor could not update state:", error instanceof Error ? error.name : "unknown");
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
    // The search module's write-path sync runs detached under waitUntil.
    rememberExecutionContext(request, ctx);
    const url = new URL(request.url);
    // Canonical host: with SITE_ORIGIN configured, every *.workers.dev request
    // (API or page) answers a 301 there with its path and query intact. Unset
    // (a fresh self-hosted copy) nothing redirects; a SITE_ORIGIN that is the
    // request's own origin never redirects to itself.
    const canonicalOrigin = configuredOrigin(env && env.SITE_ORIGIN);
    if (canonicalOrigin && url.hostname.endsWith(".workers.dev") && url.origin !== canonicalOrigin) {
      return Response.redirect(`${canonicalOrigin}${url.pathname}${url.search}`, 301);
    }
    // A manual override always wins; automatic mode is driven by the
    // concurrency-safe state row in the forum D1 database.
    if (env.MAINTENANCE_MODE === "on" || env.MAINTENANCE_MODE === "true" || await isAutoMaintenanceActive(env)) {
      return maintenanceResponse(request, env);
    }
    const otherHost = adminHostRouting(request, env, url);
    if (otherHost) return otherHost;
    if (url.pathname.startsWith("/api/")) {
      try {
        const maintenance = await maintenanceApiResponse(request, env, url.pathname);
        if (maintenance) return maintenance;
        // The CAPTCHA (stock Anubis, api/core/anubis.mjs): unauthenticated
        // API reads pass it too; null means carry on.
        const refused = await anubisCheck(request, env);
        if (refused) return refused;
        return await routeApi(request, env, ctx);
      } catch (error) {
        // The vendor's errorReply classifies; codedErrorReply (wave
        // 2026-11-21-3) adds the stable `code` for member-facing messages.
        return codedErrorReply(error, "Forum request failed:");
      }
    }
    // Public agent read surfaces stop during maintenance; owner/admin sessions
    // retain operational access, while normal visitors receive a clear 503.
    const maintenanceSurface = await maintenancePublicResponse(request, env, url.pathname);
    if (maintenanceSurface) return maintenanceSurface;
    const emojiSheet = await handleEmojiStylesheet(request, env, url.pathname);
    if (emojiSheet) return emojiSheet;
    // Agent surfaces (MCP + discovery documents + markdown negotiation) answer
    // BEFORE the assets fallback — the SPA's not_found_handling would serve
    // index.html for every one of these paths otherwise.
    if (url.pathname === "/mcp") {
      try {
        return await handleMcp(request, env);
      } catch (error) {
        return errorReply(error, "MCP request failed:");
      }
    }
    try {
      // RSS feeds + llms.txt (v5.34) answer before the discovery documents.
      const feed = await handleFeeds(request, env, url.pathname);
      if (feed) return feed;
      const discovery = await handleDiscovery(request, env, url.pathname);
      if (discovery) return discovery;
    } catch (error) {
      return errorReply(error, "Discovery request failed:");
    }
    // The CAPTCHA (CAPTCHA=anubis, the default): /.within.website/** is
    // Anubis's own, served from the Durable Object, and page navigations pass
    // the check first; each answers null (carry on) or its own response.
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
    if (!env.ASSETS) return json({ error: "Static assets are not configured." }, 503);
    try {
      // Negotiable pages vary on Accept; the homepage also advertises the
      // discovery documents in its Link header.
      const page = markAdminHost(withDiscoveryHeaders(
        secureResponse(await stampedAssetResponse(honestAssetResponse(await env.ASSETS.fetch(unconditional(request)), url), env, request, url)),
        url.pathname,
      ), env, url);
      // Private analytics (v5.30.0): an aggregate count of the page TYPE,
      // scheduled on waitUntil; it never throws and never delays the page.
      scheduleCount(ctx, request, env, url, page);
      return page;
    } catch (error) {
      console.error("Static asset request failed:", error);
      return json({ error: "The requested page could not be loaded." }, 500);
    }
  },

};
