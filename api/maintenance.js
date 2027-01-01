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

// Maintenance, both kinds:
//
// - The owner's switch in the admin panel. API and agent routes answer 503,
//   everybody else sees the maintenance page, and only the owner can sign in and
//   look around.
// - The whole-site page: MAINTENANCE_MODE ("moving" for the database move,
//   "on" for upkeep) or the automatic monitor. Nobody gets past it.

/* global HTMLRewriter */
import { readSession, requireAdmin } from "./core/auth.js";
import { isAutoMaintenanceActive } from "./core/auto-maintenance.js";
import { db, nowSeconds, saveSettingRow } from "./core/db.js";
import { HttpError, json, negotiateApiError, rateLimit, readJson, securityHeaders } from "./core/http.js";
import { MAINTENANCE_SETTING, maintenanceEnabled, setMaintenanceCache } from "./core/maintenance-state.js";
import { wantsActivityJson } from "./fediverse/core.js";
import { wantsMarkdown } from "./markdown-pages.js";
import { pageAt } from "../public/js/shared/routes.js";

// ---- the owner's switch -----------------------------------------------------

// Saves in one isolate run one after another, so the cache always ends on the
// value the database ends on.
let lastSave = Promise.resolve();

async function saveSwitch(env, enabled) {
  await saveSettingRow(db(env), MAINTENANCE_SETTING, enabled ? "1" : "0", nowSeconds()).run();
  setMaintenanceCache(enabled);
}

export async function handleMaintenanceRoutes(request, env, url, path, method) {
  if (path !== "/api/admin/maintenance") return null;
  if (method === "GET") {
    await requireAdmin(request, env, false);
    await rateLimit(request, env, "read");
    return json({ enabled: await maintenanceEnabled(env) });
  }
  if (method !== "PUT") throw new HttpError(405, "that method isn't supported.");
  await requireAdmin(request, env);
  await rateLimit(request, env, "write");
  const body = await readJson(request);
  if (typeof body?.enabled !== "boolean" || Object.keys(body).length !== 1) throw new HttpError(400, "send enabled as true or false.");
  const save = lastSave.then(() => saveSwitch(env, body.enabled));
  lastSave = save.catch(() => {});
  await save;
  return json({ saved: true, enabled: body.enabled });
}

const ALWAYS_OPEN = new Set([
  "/api/admin/maintenance", "/api/admin/client-errors", "/api/client-errors", "/api/vitals", "/api/version",
  "/api/version/schema",
  // Without these two no page draws at all, the owner's sign-in included. The
  // rest is what the legal pages and the takedown form ask for.
  "/api/session", "/api/setup/status",
  "/api/legal/terms", "/api/legal/privacy", "/api/legal/copyright", "/api/legal/take-it-down", "/api/take-it-down",
  // Wempo Accounts' "sign out everywhere" and password reset end sessions and
  // never start one.
  "/api/relay/session-revoke-all", "/api/relay/password-set",
]);
// Signing in stays reachable; assertMaintenanceLoginAllowed then lets only
// the owner through.
const SIGN_IN_PATHS = new Set([
  "/api/auth/login", "/api/auth/totp", "/api/auth/passkey/options", "/api/auth/passkey",
  "/api/relay/password-verify", "/api/auth/owner-recovery", "/api/app-signin", "/api/app-signin/redeem",
]);
// What programs read: agents, feed readers, search engines and other servers of
// the fediverse. robots.txt and the documents that only describe the forum stay.
const AGENT_SURFACE = /^\/(?:mcp|a2a|llms\.txt|sitemap\.xml|(?:c\/[a-z0-9-]+\/)?feed\.xml|(?:ap|nodeinfo)\/.*|\.well-known\/(?:webfinger|nodeinfo))$/;

// Pages that stay up while the switch is on: the owner's way back in, and the
// ones people have to be able to read.
const OPEN_PAGES = new Set(["signin", "recover-owner", "admin", "setup", "terms", "privacy", "copyright", "take-it-down"]);

const closes = ({ pathname, search }) => {
  const { name } = pageAt(pathname, search);
  return name !== "not-found" && name !== "mcp-setup" && !OPEN_PAGES.has(name);
};
// The same pages have a version for programs, answered before the browser check.
const asksAsProgram = (request) => (wantsMarkdown(request) || wantsActivityJson(request)) && closes(new URL(request.url));

// A session that can't be read counts as nobody.
const visitor = async (request, env) => (await readSession(request, env).catch(() => null))?.user;

/** The 503 for API and agent routes while the owner's switch is on, or null. */
export async function maintenanceRefusal(request, env, path) {
  const isApi = path.startsWith("/api/");
  if (ALWAYS_OPEN.has(path) || !(isApi || AGENT_SURFACE.test(path) || asksAsProgram(request)) || !(await maintenanceEnabled(env))) return null;
  if (SIGN_IN_PATHS.has(path) || (await visitor(request, env))?.role === "owner") return null;
  return json({ error: "the forum is temporarily unavailable for maintenance", code: "maintenance_mode" }, 503, { "Retry-After": "60" });
}

// ---- the whole-site page ----------------------------------------------------

/** @returns {Promise<"moving" | "upkeep" | null>} */
export async function maintenanceScene(env) {
  if (env.MAINTENANCE_MODE === "moving") return "moving";
  if (env.MAINTENANCE_MODE === "on" || env.MAINTENANCE_MODE === "true") return "upkeep";
  return (await isAutoMaintenanceActive(env)) ? "upkeep" : null;
}

const RETRY_LATER = Object.freeze({ "Retry-After": "300" });
const DOWN_MESSAGE = "the forum is temporarily unavailable for maintenance...";
// What the page itself loads, the visitor's language file included.
const PAGE_FILES = new Set(["/maintenance.css", "/maintenance.js", "/img/maintenance-music.mp3", "/icons/icon.svg", "/icons/icon-192.png"]);
const LOCALE_FILE = /^\/locales\/[A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?\.json$/;
const PAGE_CSP = "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; media-src 'self'; " +
  "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const PLAIN_PAGE = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  "<title>Maintenance · Wempo's Forum</title><main><h1>We're down for maintenance</h1>" +
  '<p>Wempo\'s Forum is temporarily unavailable. Please try again soon.</p><p><a href="/">Try again</a></p></main></html>';

function pageHeaders(from) {
  const headers = securityHeaders(from);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("Content-Security-Policy", PAGE_CSP);
  return headers;
}

const withScene = (page, scene) => (typeof HTMLRewriter === "function"
  ? new HTMLRewriter().on("body", { element: (body) => { body.setAttribute("data-scene", scene); } }).transform(page)
  : page);

/** The same page while the owner's switch is on, for a page somebody other than the owner asked for, or null. */
export async function closedPage(request, env, url) {
  if (!closes(url) || !(await maintenanceEnabled(env))) return null;
  return (await visitor(request, env))?.role === "owner" ? null : maintenancePage(request, env, "upkeep");
}

/** What every request gets while the whole site is down. */
export async function maintenancePage(request, env, scene) {
  const url = new URL(request.url);
  const isFile = PAGE_FILES.has(url.pathname) || LOCALE_FILE.test(url.pathname);
  if (url.pathname.startsWith("/api/")) return negotiateApiError(request, json({ error: DOWN_MESSAGE, code: "maintenance_mode", scene }, 503, RETRY_LATER));
  if (url.pathname === "/mcp" || url.pathname === "/a2a") {
    return json({ jsonrpc: "2.0", error: { code: -32000, message: DOWN_MESSAGE }, id: null }, 503, RETRY_LATER);
  }
  // No static files bound, or they fail: the plain page below still works.
  const found = await env.ASSETS?.fetch(new Request(new URL(isFile ? url.pathname : "/maintenance.html", url))).catch(() => null);
  const asset = found?.ok ? found : null;
  const headers = pageHeaders(found?.headers);
  if (!isFile) headers.set("Retry-After", RETRY_LATER["Retry-After"]);
  if (!asset) headers.set("Content-Type", "text/html; charset=utf-8");
  const serveFile = isFile && asset;
  const body = asset ? (isFile ? asset : withScene(asset, scene)).body : PLAIN_PAGE;
  return new Response(request.method === "HEAD" ? null : body, {
    status: serveFile ? asset.status : 503,
    statusText: serveFile ? asset.statusText : "service unavailable:(",
    headers,
  });
}
