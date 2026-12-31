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

// login_required (Discourse's setting of the same name, off by default).
// While it's on, a signed-out visitor sees only the sign-in page. Rebuilt
// with Discourse's advisories in mind:
//   - GHSA-v3h7-c287-pfg9: the homepage leaked topic data to anonymous
//     visitors. Here the page shell carries no post data, and every content
//     API refuses guests.
//   - GHSA-5f4f-35fx-gqhq: the global notice showed to logged-out visitors.
//     Here guests get only { login_required: true } and the sign-up rules.
// One gate in worker.js covers the API, the agent surfaces and the page shell.
import { readSession } from "./auth.js";
import { HttpError } from "./errors.js";
import { json } from "./http.js";
import { getSetting } from "./settings.js";

export { GUEST_ROUTES } from "../../public/js/shared/guest-routes.js";
export const LOGIN_REQUIRED_SETTING = "login_required";

// What a guest still needs to sign in, sign up or set the forum up, plus the
// calls that carry their own proof instead of a cookie (the Accounts relay,
// AutoMod's key), the terms a new member agrees to, whether they can join
// without a code (api/core/experiments.js), and
// TAKE IT DOWN requests, which the law says anyone can send.
const GUEST_API_PATHS = new Set([
  "/api/session", "/api/setup", "/api/setup/status", "/api/version", "/api/version/schema", "/api/branding", "/api/vitals",
  "/api/client-errors", "/api/take-it-down", "/api/app-signin", "/api/app-signin/redeem", "/api/experiments",
]);
const GUEST_API_PREFIXES = ["/api/auth/", "/api/relay/", "/api/automod/", "/api/key/", "/api/legal/", "/api/admin/import/upload/"];

export const guestApiAllowed = (path) => GUEST_API_PATHS.has(path) || GUEST_API_PREFIXES.some((prefix) => path.startsWith(prefix));

// Browser features that ask the server something on every page, the sign-in
// page included. A guest at a closed forum only gets a 403 for them, so their
// page isn't told about them (signing in always loads a fresh page).
const MEMBERS_ONLY_FEATURES = ["site-texts", "banner", "custom-sidebar-sections"];
export const featuresForGuest = (ids) => ids.filter((id) => !MEMBERS_ONLY_FEATURES.includes(id));

const gateCache = new WeakMap();

/**
 * null when the setting is off or someone is signed in, else { guest: true }.
 * Cached per request; a broken session read counts as a guest (fail closed).
 */
export function loginGate(request, env) {
  const cached = gateCache.get(request);
  if (cached) return cached;
  const pending = (async () => {
    if (!env?.FORUM_DB || !(await getSetting(env, LOGIN_REQUIRED_SETTING, request))) return null;
    let session = null;
    try {
      session = await readSession(request, env);
    } catch {
      // fail closed: a guest
    }
    return session?.user ? null : { guest: true };
  })();
  gateCache.set(request, pending);
  return pending;
}

/**
 * While login_required is on, a `public` response becomes `private` (no
 * s-maxage) and varies on Cookie, so a member's page never lands in a shared
 * cache. A failed setting read counts as on: private only costs a cache hit.
 */
export async function privateWhenLoginRequired(response, request, env) {
  const cache = response?.headers?.get("Cache-Control") || "";
  if (!/\bpublic\b/i.test(cache)) return response;
  let on = true;
  try {
    on = Boolean(env?.FORUM_DB) && Boolean(await getSetting(env, LOGIN_REQUIRED_SETTING, request));
  } catch {
    // fail closed
  }
  if (!on) return response;
  const copy = new Response(response.body, response);
  const kept = cache.split(",").map((part) => part.trim()).filter((part) => part && !/^(public|s-maxage=\d+)$/i.test(part));
  copy.headers.set("Cache-Control", ["private", ...kept].join(", "));
  copy.headers.append("Vary", "Cookie");
  return copy;
}

const SIGN_IN_REQUIRED = "sign in to do that!";

/** For /api/*: the coded 403 when a guest asks for anything but the sign-in calls. */
export async function requireLoginForApi(request, env, path) {
  if (guestApiAllowed(path)) return;
  if (await loginGate(request, env)) throw new HttpError(403, SIGN_IN_REQUIRED, { headers: { "Cache-Control": "no-store" } });
}

const isAgentSurface = (path, markdown) =>
  ["/mcp", "/a2a", "/feed.xml", "/llms.txt", "/sitemap.xml"].includes(path) || /^\/c\/[a-z0-9-]+\/feed\.xml$/.test(path) || Boolean(markdown);

/**
 * For the agent surfaces: a plain 403 an agent can read, or null. An agent
 * with a valid bearer token acts as a member on /mcp; that check is passed in
 * (agentSignedIn) until agent auth lands.
 */
export async function loginRequiredAgentResponse(request, env, path, markdown, agentSignedIn = async () => false) {
  if (!isAgentSurface(path, markdown) || !(await loginGate(request, env))) return null;
  if (path === "/mcp" && (await agentSignedIn(request, env).catch(() => false))) return null;
  return json({ error: SIGN_IN_REQUIRED, code: "sign_in_required" }, 403, { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" });
}

// What a guest may see of the public settings while the gate is on: the
// switch itself, invite_only when it's on (so the form asks for a code), the
// terms and privacy links (an owner's "" counts too, or the browser would fall
// back to the built-in pages), the forum's language, and the sign-up rules the server already
// spells out in its refusals.
const GUEST_VISIBLE_LINKS = ["tos_url", "privacy_policy_url", "default_locale"];
const GUEST_VISIBLE_RULES = ["min_username_length", "max_username_length", "min_password_length", "password_unique_characters"];

export async function settingsForVisitor(request, env, settings) {
  if (!(await loginGate(request, env))) return settings;
  const links = GUEST_VISIBLE_LINKS.filter((key) => typeof settings?.[key] === "string").map((key) => [key, settings[key]]);
  const rules = GUEST_VISIBLE_RULES.filter((key) => Number.isFinite(settings?.[key])).map((key) => [key, settings[key]]);
  return {
    [LOGIN_REQUIRED_SETTING]: true,
    ...(settings?.invite_only === true ? { invite_only: true } : {}),
    ...Object.fromEntries(links),
    ...Object.fromEntries(rules),
  };
}
