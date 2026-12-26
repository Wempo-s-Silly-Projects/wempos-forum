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

// The admin panel lives on its own host (owner ask, 2026-12-17: "admin
// panel- gone moved to admin.wempos-forum.com, button is now a hyperlink to
// it"). The same Worker answers both hosts; ADMIN_ORIGIN names the admin one.
// Unset (or equal to SITE_ORIGIN) means the desk stays at /admin on the forum,
// which is what a self-hosted copy without a second hostname gets.
//
// Sessions are host-only (__Host- cookies), so the admin host keeps its own
// session. A forum admin gets one through a short handoff:
//   1. admin host  /admin-handoff/start   sets a random state cookie (host-only)
//                                        and sends the browser to the forum;
//   2. forum host  /admin-handoff/issue   needs a live forum session whose
//                                        member is an admin or the owner, and
//                                        sends back a 60-second ticket signed
//                                        with a key derived from PASSWORD_PEPPER,
//                                        bound to that state;
//   3. admin host  /admin-handoff/redeem  checks the signature, the expiry and
//                                        that the state matches its own cookie
//                                        (so a ticket only works in the browser
//                                        that started the trip), re-reads the
//                                        member's role from D1 and makes an
//                                        admin-host session with the same ban
//                                        gate every sign-in uses.
// The ticket's only destination is the fixed ADMIN_ORIGIN, never a parameter.
import { createSession, readSession } from "./core/auth.ts";
import { cookieValue, sessionCookie } from "./core/cookies.ts";
import { nowSeconds, randomToken } from "./core/crypto.ts";
import { publicRole } from "./core/roles.ts";
import { userById } from "./core/shapers.ts";
import { configuredOrigin } from "./core/site.ts";

const STATE_COOKIE = "__Host-wempo_admin_handoff";
const STATE_TTL_SECONDS = 300;
const TICKET_TTL_SECONDS = 60;
const STATE_PATTERN = /^[A-Za-z0-9_-]{32}$/;
const DESK_PATH_PATTERN = /^\/admin(?:\/[\w-]+)?$/;
const KEY_INFO = "wempos-forum admin handoff v1";
const ALLOWED_FETCH_SITES = new Set(["same-origin", "same-site", "none"]);
const NOINDEX = "noindex, nofollow";
const encoder = new TextEncoder();

// adminOrigin(env) -> the admin host's origin, or "" when the desk stays put.
export function adminOrigin(env: Env) {
  const admin = configuredOrigin(env && env.ADMIN_ORIGIN);
  const site = configuredOrigin(env && env.SITE_ORIGIN);
  return admin && site && admin !== site ? admin : "";
}

export function isAdminHost(env: Env, url: URL) {
  const admin = adminOrigin(env);
  return Boolean(admin) && url.origin === admin;
}

// A desk path to land on after the handoff; anything else is the overview.
export function deskPath(value: unknown): string {
  return typeof value === "string" && DESK_PATH_PATTERN.test(value) ? value : "/admin";
}

const isDeskPath = (pathname: string): boolean => pathname === "/admin" || pathname.startsWith("/admin/");
// Page-shaped paths: no file extension, not a dot-folder (Anubis lives at
// /.within.website/). Files the page shell loads pass through untouched.
const isPagePath = (pathname: string): boolean => !pathname.startsWith("/.") && !/\.[A-Za-z0-9]+$/.test(pathname);

type HeaderPair = readonly [string, string];

function redirect(location: string, extraHeaders: readonly HeaderPair[] = []): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  for (const [name, value] of extraHeaders) headers.append(name, value);
  return new Response(null, { status: 302, headers });
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
export const isLocalHost = (hostname: string): boolean => LOCAL_HOSTS.has(hostname) || hostname.endsWith(".localhost");

// `wrangler dev` runs with the live site's config, so on this machine a desk
// page used to redirect to the REAL admin panel. A forum opened at a local
// address keeps the desk to itself unless its admin host is local too.
export function envForHost(env: Env, url: URL): Env {
  const admin = configuredOrigin(env && env.ADMIN_ORIGIN);
  if (!admin || !isLocalHost(url.hostname) || isLocalHost(new URL(admin).hostname)) return env;
  return Object.assign({}, env, { ADMIN_ORIGIN: "" });
}

// adminHostRouting(request, env, url) -> a Response for page requests that
// belong on the other host, or null. Runs for non-API paths only.
export function adminHostRouting(request: Request, env: Env, url: URL) {
  const admin = adminOrigin(env);
  if (!admin || url.pathname.startsWith("/api/")) return null;
  const site = configuredOrigin(env.SITE_ORIGIN);
  if (url.origin === admin) {
    if (url.pathname === "/robots.txt") {
      return new Response("User-agent: *\nDisallow: /\n", {
        headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": NOINDEX },
      });
    }
    if (url.pathname === "/") return redirect("/admin");
    if (isDeskPath(url.pathname) || url.pathname.startsWith("/admin-handoff/")) return null;
    if (isPagePath(url.pathname)) return redirect(site + url.pathname + url.search);
    return null;
  }
  if (isDeskPath(url.pathname) && (request.method === "GET" || request.method === "HEAD")) {
    return redirect(admin + url.pathname + url.search);
  }
  return null;
}

// Every admin-host response is kept out of search indexes.
export function markAdminHost(response: Response, env: Env, url: URL): Response {
  if (!isAdminHost(env, url)) return response;
  const marked = new Response(response.body, response);
  marked.headers.set("X-Robots-Tag", NOINDEX);
  return marked;
}

async function ticketKey(env: Env) {
  const secret = String((env && env.PASSWORD_PEPPER) || "");
  if (!secret) return null;
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) },
    material, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"],
  );
}

const toBase64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export interface TicketPayload {
  readonly u: number;
  readonly s: string;
  readonly e: number;
  readonly n?: unknown;
}

export async function signTicket(env: Env, payload: TicketPayload): Promise<string> {
  const key = await ticketKey(env);
  if (!key) return "";
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return body + "." + toBase64Url(signature);
}

export async function readTicket(env: Env, ticket: unknown): Promise<TicketPayload | null> {
  if (typeof ticket !== "string" || ticket.length > 1024) return null;
  const parts = ticket.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const key = await ticketKey(env);
  if (!key) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64Url(parts[1]), encoder.encode(parts[0]));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
    if (!payload || typeof payload !== "object") return null;
    if (!Number.isSafeInteger(payload.u) || typeof payload.s !== "string" || !Number.isSafeInteger(payload.e)) return null;
    if (payload.e < nowSeconds()) return null;
    return payload;
  } catch {
    return null;
  }
}

const isStaffRow = (row: Record<string, unknown> | null): row is Record<string, unknown> => {
  const role = row ? publicRole(String(row.role ?? "")) : "";
  return role === "owner" || role === "admin";
};

// Step 1 (admin host).
function startHandoff(env: Env, url: URL) {
  const state = randomToken(24);
  const next = deskPath(url.searchParams.get("next"));
  const issue = configuredOrigin(env.SITE_ORIGIN) + "/admin-handoff/issue?state=" + state + "&next=" + encodeURIComponent(next);
  return redirect(issue, [["Set-Cookie", sessionCookie(STATE_COOKIE, state, STATE_TTL_SECONDS)]]);
}

// Step 2 (forum host).
async function issueHandoff(request: Request, env: Env, url: URL) {
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite !== null && !ALLOWED_FETCH_SITES.has(fetchSite.trim().toLowerCase())) return redirect("/");
  const state = url.searchParams.get("state") || "";
  if (!STATE_PATTERN.test(state)) return redirect("/");
  const session = await readSession(request, env);
  if (!session || !session.user) return redirect("/signin");
  const row = await userById(env, session.user.id);
  if (!isStaffRow(row)) return redirect("/");
  const ticket = await signTicket(env, {
    u: Number(row.id), s: state, e: nowSeconds() + TICKET_TTL_SECONDS, n: deskPath(url.searchParams.get("next")),
  });
  if (!ticket) return redirect("/");
  return redirect(adminOrigin(env) + "/admin-handoff/redeem?t=" + encodeURIComponent(ticket));
}

// Step 3 (admin host).
async function redeemHandoff(request: Request, env: Env, url: URL) {
  const clearState: HeaderPair = ["Set-Cookie", sessionCookie(STATE_COOKIE, "", 0)];
  const state = cookieValue(request, STATE_COOKIE) || "";
  const payload = await readTicket(env, url.searchParams.get("t"));
  if (!payload || !STATE_PATTERN.test(state) || payload.s !== state) return redirect("/admin", [clearState]);
  const row = await userById(env, payload.u);
  if (!isStaffRow(row)) return redirect("/admin", [clearState]);
  const session = await createSession(request, env, Number(row.id), null, true);
  if (!session) return redirect("/admin", [clearState]);
  return redirect(deskPath(payload.n), [clearState, ["Set-Cookie", session.setCookie]]);
}

// handleAdminHandoff(request, env, url) -> the handoff step's Response, or null.
export async function handleAdminHandoff(request: Request, env: Env, url: URL) {
  if (!url.pathname.startsWith("/admin-handoff/") || !adminOrigin(env)) return null;
  if (request.method !== "GET") return null;
  const onAdmin = isAdminHost(env, url);
  if (url.pathname === "/admin-handoff/start" && onAdmin) return startHandoff(env, url);
  if (url.pathname === "/admin-handoff/issue" && !onAdmin) return issueHandoff(request, env, url);
  if (url.pathname === "/admin-handoff/redeem" && onAdmin) return redeemHandoff(request, env, url);
  return null;
}
