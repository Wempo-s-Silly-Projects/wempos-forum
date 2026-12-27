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

// login_required (Discourse-parity E1, owner ask 2026-12-16): Discourse's
// setting of the same name, off by default. While it is on, a visitor who is
// not signed in sees only the sign-in page. Rebuilt for this forum (no
// Discourse code), with Discourse's published advisories in mind:
//   - GHSA-v3h7-c287-pfg9: the homepage leaked topic data to anonymous
//     visitors under login_required. Here the page shell is served without
//     any post data in its <head>, and every content API refuses guests.
//   - GHSA-5f4f-35fx-gqhq: the global notice / banner showed to logged-out
//     visitors. Here guests get only { login_required: true } as settings.
// One gate in worker.ts covers the API, the agent surfaces (MCP, feeds,
// llms.txt, sitemap, markdown-for-agents) and the page shell.
import { agentFromRequest } from "./agent-auth.ts";
import { readSession } from "./auth.ts";
import { ERROR_CODES } from "./error-codes.ts";
import { HttpError, json } from "./http.ts";
import { getSetting } from "./site-settings.ts";

export const LOGIN_REQUIRED_SETTING = "login_required";

// What a guest still needs to sign in, sign up or set the forum up: the
// session probe, setup, every /api/auth/* step (password, TOTP, passkey,
// SSO), branding for the page, health/telemetry, and the calls that carry
// their own proof instead of a session cookie: the Wempo Accounts relay
// (relay token), the Wempo Chat link (one-time code; /start already sends a
// signed-out visitor back to chat) and AutoMod (bearer key). Plus the
// built-in terms and privacy policy (api/legal.ts): someone signing up must be
// able to read what they agree to.
const GUEST_API_PATHS = new Set([
  "/api/session",
  "/api/setup",
  "/api/setup/status",
  "/api/version",
  "/api/version/schema",
  "/api/branding",
  "/api/vitals",
  "/api/client-errors",
  // TAKE IT DOWN requests (api/take-it-down.ts): the law wants anyone to be
  // able to ask, account or not.
  "/api/take-it-down",
]);
const GUEST_API_PREFIXES = ["/api/auth/", "/api/relay/", "/api/chat-link/", "/api/automod/", "/api/key/", "/api/legal/"];

export const guestApiAllowed = (path: string): boolean =>
  GUEST_API_PATHS.has(path) || GUEST_API_PREFIXES.some((prefix) => path.startsWith(prefix));

// Pages a guest may still open (router.js route names): one list, shared
// with the browser's in-app check.
export { GUEST_ROUTES } from "../../src/client/site-settings.ts";

// loginGate(request, env) -> null when the setting is off or someone is
// signed in, else { guest: true }. Cached per request through the setting
// cache; a broken session read counts as a guest (fail closed).
type GateEnv = Env | null | undefined;
const gateCache = new WeakMap<Request, Promise<{ guest: true } | null>>();
export function loginGate(request: Request, env: GateEnv): Promise<{ guest: true } | null> {
  const cached = gateCache.get(request);
  if (cached) return cached;
  const pending = (async () => {
    if (!env?.FORUM_DB || !(await getSetting(env, LOGIN_REQUIRED_SETTING, request))) return null;
    let session = null;
    try { session = await readSession(request, env); } catch { /* fail closed: a guest */ }
    return session?.user ? null : { guest: true as const };
  })();
  gateCache.set(request, pending);
  return pending;
}

// privateWhenLoginRequired(response, request, env) -> the same response, but
// while login_required is on anything marked `public` becomes `private` (no
// s-maxage) and varies on Cookie: a member's feed, sitemap, markdown or image
// must never sit in a shared cache where a guest could pick it up. A failed
// setting read counts as on (fail closed: private costs only a cache hit).
export async function privateWhenLoginRequired(response: Response, request: Request, env: GateEnv): Promise<Response> {
  const cache = response?.headers?.get("Cache-Control") || "";
  if (!/\bpublic\b/i.test(cache)) return response;
  let on = true;
  try { on = Boolean(env?.FORUM_DB) && Boolean(await getSetting(env, LOGIN_REQUIRED_SETTING, request)); } catch { /* fail closed */ }
  if (!on) return response;
  const copy = new Response(response.body, response);
  const kept = cache.split(",").map((part) => part.trim())
    .filter((part) => part && !/^(public|s-maxage=\d+)$/i.test(part));
  copy.headers.set("Cache-Control", ["private", ...kept].join(", "));
  copy.headers.append("Vary", "Cookie");
  return copy;
}

const refusal = () => new HttpError(403, ERROR_CODES.sign_in_required, { "Cache-Control": "no-store" });

// For /api/*: throws the coded 403 when a guest asks for anything but the
// sign-in endpoints.
export async function requireLoginForApi(request: Request, env: GateEnv, path: string): Promise<void> {
  if (guestApiAllowed(path)) return;
  if (await loginGate(request, env)) throw refusal();
}

// For /mcp, /a2a, feeds, llms.txt, sitemap.xml and markdown-for-agents: a plain
// 403 the agent can read, or null.
export async function loginRequiredAgentResponse(
  request: Request, env: GateEnv, path: string, markdown: unknown,
): Promise<Response | null> {
  const agentSurface = path === "/mcp" || path === "/a2a" || path === "/feed.xml" || path === "/llms.txt" ||
    path === "/sitemap.xml" || /^\/c\/[a-z0-9-]+\/feed\.xml$/.test(path) || markdown;
  if (!agentSurface || !(await loginGate(request, env))) return null;
  // An agent with a valid bearer token acts as a forum member on /mcp.
  if (path === "/mcp" && env && await agentFromRequest(request, env).catch(() => null)) return null;
  return json(
    { error: ERROR_CODES.sign_in_required, code: "sign_in_required" },
    403,
    { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
  );
}

// Browser features that ask the server something on every page, the sign-in
// page included. A guest at a closed forum only gets a 403 for them, so their
// page isn't told about them (signing in always loads a fresh page).
const MEMBERS_ONLY_FEATURES: readonly string[] = ["site-texts", "banner", "custom-sidebar-sections"];
export const featuresForGuest = (ids: readonly string[]): string[] => ids.filter((id) => !MEMBERS_ONLY_FEATURES.includes(id));

// settingsForVisitor(request, env, settings) -> the public settings a guest
// may see while login_required is on: only the switch itself, so the
// sign-in page knows to stay put (GHSA-5f4f-35fx-gqhq: no global notice),
// plus invite_only when it's on, so the sign-up form asks for a code, and the
// terms and privacy links (G16), which someone signing up should be able to
// read. Links the owner chose, never forum content. The forum's language comes
// along, so the sign-in page is in it too.
const GUEST_VISIBLE_LINKS = ["tos_url", "privacy_policy_url", "default_locale"];
// The sign-up rules too: the form reads them for its length checks, and the
// server already spells them out in its refusals, so they hide nothing.
const GUEST_VISIBLE_RULES = ["min_username_length", "max_username_length", "min_password_length", "password_unique_characters"];
export async function settingsForVisitor(
  request: Request, env: GateEnv, settings: Record<string, unknown> | null | undefined,
): Promise<Record<string, unknown> | null | undefined> {
  if (!(await loginGate(request, env))) return settings;
  const links = Object.fromEntries(GUEST_VISIBLE_LINKS
    // An owner's explicit "" (link turned off) must reach guests too, or the
    // browser would fall back to the built-in /terms and /privacy defaults.
    .filter((key) => typeof settings?.[key] === "string")
    .map((key) => [key, settings?.[key]]));
  const rules = Object.fromEntries(GUEST_VISIBLE_RULES
    .filter((key) => Number.isFinite(settings?.[key]))
    .map((key) => [key, settings?.[key]]));
  return { [LOGIN_REQUIRED_SETTING]: true, ...(settings?.invite_only === true ? { invite_only: true } : {}), ...links, ...rules };
}
