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

// The admin panel's own address (admin.wempos-forum.com). The same Worker
// answers both hosts; ADMIN_ORIGIN names the admin one. Unset, or the same as
// SITE_ORIGIN, means the panel stays at /admin on the forum.
//
// A session belongs to one host, so staff get their admin-host session through
// a short trip:
//   1. admin host  /admin-handoff/start   leaves a random state in a cookie and
//                                         sends the browser to the forum
//   2. forum       /admin-handoff/issue   needs a signed-in admin or owner, and
//                                         sends back a signed ticket that lasts
//                                         a minute and names that state
//   3. admin host  /admin-handoff/redeem  checks the ticket and that the state
//                                         is its own cookie, so a ticket only
//                                         works in the browser that asked for
//                                         it; reads the member's role again and
//                                         signs them in, unless they're banned
// The ticket only ever goes to ADMIN_ORIGIN, never to an address from the URL.
import { createSession, readSession } from "./core/auth.js";
import { cookieValue, sessionCookie } from "./core/cookies.js";
import { base64Url, fromBase64Url, randomToken } from "./core/crypto.js";
import { nowSeconds } from "./core/db.js";
import { isAdminOrOwner, publicRole } from "./core/roles.js";
import { userById } from "./core/shapers.js";
import { configuredOrigin } from "./core/site.js";

const STATE_COOKIE = "__Host-wempo_admin_handoff";
const STATE_SECONDS = 300;
const STATE_BYTES = 24;
const STATE_SHAPE = /^[A-Za-z0-9_-]{32}$/;
const TICKET_SECONDS = 60;
const TICKET_MAX_CHARS = 1024;
const KEY_INFO = "wempos-forum admin handoff v1";
const PANEL_PAGE = /^\/admin(?:\/[\w-]+)?$/;
const FETCH_SITES = new Set(["same-origin", "same-site", "none"]);
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/;
const NOINDEX = "noindex, nofollow";
const encoder = new TextEncoder();

export const isLocalHost = (hostname) => LOCAL_HOST.test(hostname);

/** The admin host's origin, or "" when the panel stays on the forum. */
export function adminOrigin(env) {
  const admin = configuredOrigin(env?.ADMIN_ORIGIN);
  const site = configuredOrigin(env?.SITE_ORIGIN);
  return admin && site && admin !== site ? admin : "";
}

export const isAdminHost = (env, url) => url.origin === adminOrigin(env);

/**
 * `wrangler dev` runs with the live site's config. A forum opened at a local
 * address keeps the panel to itself, or /admin would open the real one.
 */
export function envForHost(env, url) {
  const admin = configuredOrigin(env?.ADMIN_ORIGIN);
  const leavesThisMachine = admin && isLocalHost(url.hostname) && !isLocalHost(new URL(admin).hostname);
  return leavesThisMachine ? { ...env, ADMIN_ORIGIN: "" } : env;
}

function redirect(location, cookies = []) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

const isPanel = (path) => path === "/admin" || path.startsWith("/admin/");
// The files a page loads have an extension; the bot check lives in a dot folder.
const isPage = (path) => !path.startsWith("/.") && !/\.[A-Za-z0-9]+$/.test(path);

function onAdminHost(env, { pathname, search }) {
  if (pathname === "/robots.txt") {
    return new Response("User-agent: *\nDisallow: /\n", { headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": NOINDEX } });
  }
  if (pathname === "/") return redirect("/admin");
  const staysHere = isPanel(pathname) || pathname.startsWith("/admin-handoff/") || !isPage(pathname);
  return staysHere ? null : redirect(configuredOrigin(env.SITE_ORIGIN) + pathname + search);
}

/** The answer for a page that belongs on the other host, or null. */
export function adminHostRouting(request, env, url) {
  const admin = adminOrigin(env);
  if (!admin || url.pathname.startsWith("/api/")) return null;
  if (url.origin === admin) return onAdminHost(env, url);
  const opensPanel = isPanel(url.pathname) && ["GET", "HEAD"].includes(request.method);
  return opensPanel ? redirect(admin + url.pathname + url.search) : null;
}

/** Keeps the admin host out of search engines. */
export function markAdminHost(response, env, url) {
  if (!isAdminHost(env, url)) return response;
  const marked = new Response(response.body, response);
  marked.headers.set("X-Robots-Tag", NOINDEX);
  return marked;
}

// ---- the ticket: base64url JSON { u: member, s: state, e: expiry, n: page }, a dot, its HMAC ----

async function ticketKey({ PASSWORD_PEPPER: pepper }) {
  if (!pepper) return null;
  const material = await crypto.subtle.importKey("raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) },
    material, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"],
  );
}

/** The signed ticket, or "" on a forum without a pepper. */
export async function signTicket(env, payload) {
  const key = await ticketKey(env);
  if (!key) return "";
  const body = base64Url(encoder.encode(JSON.stringify(payload)));
  return body + "." + base64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body))));
}

/** What a ticket says, or null unless it's ours and still good. */
export async function readTicket(env, ticket) {
  const [body, signature, ...rest] = (ticket ?? "").split(".");
  if (!body || !signature || rest.length || ticket.length > TICKET_MAX_CHARS) return null;
  const key = await ticketKey(env);
  if (!key) return null;
  try {
    if (!(await crypto.subtle.verify("HMAC", key, fromBase64Url(signature), encoder.encode(body)))) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
    const isWhole = Number.isSafeInteger(payload?.u) && typeof payload.s === "string" && Number.isSafeInteger(payload.e);
    return isWhole && payload.e >= nowSeconds() ? payload : null;
  } catch {
    return null; // not base64, or not JSON
  }
}

// ---- the trip --------------------------------------------------------------

const isStaff = (member) => Boolean(member) && isAdminOrOwner(publicRole(member.role));
const panelPage = (value) => (typeof value === "string" && PANEL_PAGE.test(value) ? value : "/admin");

function start(request, env, url) {
  const state = randomToken(STATE_BYTES);
  const next = encodeURIComponent(panelPage(url.searchParams.get("next")));
  return redirect(`${configuredOrigin(env.SITE_ORIGIN)}/admin-handoff/issue?state=${state}&next=${next}`, [sessionCookie(STATE_COOKIE, state, STATE_SECONDS)]);
}

async function issue(request, env, url) {
  const from = request.headers.get("Sec-Fetch-Site");
  const state = url.searchParams.get("state") ?? "";
  if ((from !== null && !FETCH_SITES.has(from.trim().toLowerCase())) || !STATE_SHAPE.test(state)) return redirect("/");
  const session = await readSession(request, env);
  if (!session?.user) return redirect("/signin");
  // An app's session stays what it is: this trip would make a whole website session out of it.
  if (session.app) return redirect("/");
  const member = await userById(env, session.user.id);
  if (!isStaff(member)) return redirect("/");
  const ticket = await signTicket(env, {
    u: Number(member.id), s: state, e: nowSeconds() + TICKET_SECONDS, n: panelPage(url.searchParams.get("next")),
  });
  return redirect(ticket ? `${adminOrigin(env)}/admin-handoff/redeem?t=${encodeURIComponent(ticket)}` : "/");
}

async function redeem(request, env, url) {
  const forgetState = sessionCookie(STATE_COOKIE, "", 0);
  const state = cookieValue(request, STATE_COOKIE) ?? "";
  const ticket = await readTicket(env, url.searchParams.get("t"));
  const isTheirs = ticket && STATE_SHAPE.test(state) && ticket.s === state;
  const member = isTheirs ? await userById(env, ticket.u) : null;
  const session = isStaff(member) ? await createSession(request, env, Number(member.id), null, true) : null;
  if (!session) return redirect("/admin", [forgetState]);
  return redirect(panelPage(ticket.n), [forgetState, session.setCookie]);
}

const STEPS = new Map([
  ["/admin-handoff/start", { onAdmin: true, answer: start }],
  ["/admin-handoff/issue", { onAdmin: false, answer: issue }],
  ["/admin-handoff/redeem", { onAdmin: true, answer: redeem }],
]);

/** The answer for one step of the trip, or null when this isn't one. */
export async function handleAdminHandoff(request, env, url) {
  const step = adminOrigin(env) && request.method === "GET" ? STEPS.get(url.pathname) : null;
  return step && step.onAdmin === isAdminHost(env, url) ? step.answer(request, env, url) : null;
}
