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

// The Anubis gate, ported into the Worker (owner order, Dec 15). In
// CAPTCHA=anubis mode the worker hands every HTML document navigation to
// anubisGate() before the static assets answer. The policy follows upstream
// Anubis's defaults (TecharoHQ/anubis, data/meta/default-config.yaml):
// verified search crawlers pass, AI/LLM scrapers are denied, anything that
// claims to be a browser must solve the proof of work, and honest
// non-browser clients pass. A visitor without a pass gets the challenge page
// IN PLACE of the page they asked for; their browser solves it and visits
// /.within.website/x/cmd/anubis/api/pass-challenge (anubisPassChallenge),
// which checks the work, sets the pass cookie and sends them back.
// Nothing here fails open to another check: there is no other server to
// reach, so a broken secret simply means no CAPTCHA (anubisConfigured).
import {
  ANUBIS_API_CHALLENGE_ERROR, ANUBIS_API_EXEMPT_EXACT, ANUBIS_API_EXEMPT_PREFIXES, ANUBIS_BROWSER_AGENTS,
  ANUBIS_CHALLENGE_PAGE, ANUBIS_CHALLENGE_TTL_SECONDS, ANUBIS_DENIED_AGENTS, ANUBIS_DIFFICULTY,
  ANUBIS_MAX_DIFFICULTY, ANUBIS_PAGE_CSP, ANUBIS_PASS_PATH, ANUBIS_RESERVED_PREFIX, ANUBIS_TRUSTED_CRAWLERS,
  STATIC_HTML_PAGES,
} from "../../constants.mjs";
import { agentFromRequest } from "./agent-auth.mjs";
import {
  anubisKeys, clientIpOf, createChallenge, hasAnubisPass, meetsDifficulty, passCookie, readChallenge, signPass,
  solutionHash,
} from "./anubis-pass.mjs";
import { readSession } from "./auth.mjs";
import { captchaConfigured } from "./captcha.mjs";

// Never gated: the JSON API, agent and discovery surfaces, feeds, the
// worker's standalone pages, Anubis's own reserved paths, and static assets.
const EXEMPT_PREFIXES = Object.freeze(["/api/", "/.well-known/", ANUBIS_RESERVED_PREFIX, "/js/", "/locales/", "/icons/", "/fonts/"]);
const EXEMPT_EXACT = new Set([
  "/mcp", "/feed.xml", "/llms.txt", "/robots.txt", "/sitemap.xml", "/openapi.json", "/auth.md",
  ...STATIC_HTML_PAGES, ...STATIC_HTML_PAGES.map((page) => page.replace(/\.html$/, "")),
]);
const BOARD_FEED = /^\/c\/[^/]+\/feed\.xml$/;
// A top-level file (/styles.css, /sw.js, /favicon.ico...) with one of these
// extensions is a static asset; deeper paths are exempt only under the
// static prefixes above (review L4: /c/x/y.json is a page route).
const STATIC_EXTENSION = /\.(?:css|m?js|json|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|webmanifest|wasm|txt|xml|mp3)$/i;
const GATED_METHODS = new Set(["GET", "HEAD"]);
const NONCE = /^\d{1,15}$/;
const RESPONSE_HEX = /^[0-9a-f]{64}$/;
const DIGITS = /^\d+$/;

export const POLICY = Object.freeze({ ALLOW: "ALLOW", DENY: "DENY", CHALLENGE: "CHALLENGE" });

// isAnubisExemptPath(pathname) -> true when the gate must never see it. A
// value that is not an absolute path is not a document route: exempt.
export function isAnubisExemptPath(pathname) {
  if (typeof pathname !== "string" || !pathname.startsWith("/")) return true;
  if (EXEMPT_EXACT.has(pathname) || BOARD_FEED.test(pathname)) return true;
  if (EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  const topLevelFile = pathname.lastIndexOf("/") === 0;
  return topLevelFile && STATIC_EXTENSION.test(pathname.slice(1));
}

// anubisGateApplies(request) -> true for a GET/HEAD that asks for an HTML
// document at a non-exempt path. Mutations are never gated.
export function anubisGateApplies(request) {
  if (!GATED_METHODS.has(String(request.method).toUpperCase())) return false;
  if (!(request.headers.get("Accept") || "").toLowerCase().includes("text/html")) return false;
  return !isAnubisExemptPath(new URL(request.url).pathname);
}

// isTrustedCrawler(request) -> true only when the User-Agent claims a known
// good crawler AND request.cf.asn is that crawler's own network. No cf data
// -> false.
export function isTrustedCrawler(request) {
  const asn = Number(request.cf && request.cf.asn);
  if (!Number.isInteger(asn) || asn <= 0) return false;
  const ua = request.headers.get("User-Agent") || "";
  return ANUBIS_TRUSTED_CRAWLERS.some((crawler) => crawler.asns.includes(asn) && crawler.ua.test(ua));
}

// anubisPolicy(request) -> ALLOW | DENY | CHALLENGE, upstream's rule order.
export function anubisPolicy(request) {
  if (isTrustedCrawler(request)) return POLICY.ALLOW;
  const ua = request.headers.get("User-Agent") || "";
  if (ANUBIS_DENIED_AGENTS.test(ua)) return POLICY.DENY;
  return ANUBIS_BROWSER_AGENTS.test(ua) ? POLICY.CHALLENGE : POLICY.ALLOW;
}

// ANUBIS_DIFFICULTY unless the env sets a whole number 1..ANUBIS_MAX_DIFFICULTY.
export function anubisDifficulty(env) {
  const raw = env && env.ANUBIS_DIFFICULTY !== undefined ? String(env.ANUBIS_DIFFICULTY).trim() : "";
  const value = DIGITS.test(raw) ? Number(raw) : NaN;
  return value >= 1 && value <= ANUBIS_MAX_DIFFICULTY ? value : ANUBIS_DIFFICULTY;
}

function pageHeaders(extra = {}) {
  return new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": ANUBIS_PAGE_CSP,
    "Cache-Control": "no-store",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-Robots-Tag": "noindex, nofollow",
    ...extra,
  });
}

function jsonReply(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

const attr = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A minimal page for a deployment without the static asset (tests, or a
// broken ASSETS binding): it still loads the solver.
const FALLBACK_PAGE = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
  "<meta name=\"robots\" content=\"noindex, nofollow\"><title>Wempo's Forum</title>" +
  "<script type=\"module\" src=\"/js/anubis-challenge.js\"></script></head>" +
  "<body><main id=\"main\"><noscript>Please turn on JavaScript to continue.</noscript></main></body></html>";

async function challengeShell(request, env) {
  try {
    if (env.ASSETS) {
      const asset = await env.ASSETS.fetch(new Request(new URL(ANUBIS_CHALLENGE_PAGE, request.url), { method: "GET" }));
      // Only the real challenge page: an SPA fallback (the app shell) would
      // load the app under the challenge page's strict CSP.
      const text = asset.ok ? await asset.text() : "";
      if (text.includes("/js/anubis-challenge.js")) return text;
    }
  } catch {
    // Fall through to the inline page.
  }
  return FALLBACK_PAGE;
}

// challengePage(request, env, keys[, failed]) -> the challenge page for this
// request, with a fresh signed challenge in its <meta> tags.
async function challengePage(request, env, keys, failed = false) {
  const { token, challenge, difficulty } = await createChallenge(
    keys, clientIpOf(request), anubisDifficulty(env), ANUBIS_CHALLENGE_TTL_SECONDS,
  );
  const metas = [
    ["anubis-token", token], ["anubis-challenge", challenge], ["anubis-difficulty", String(difficulty)],
    ["anubis-pass-path", ANUBIS_PASS_PATH], ...(failed ? [["anubis-failed", "1"]] : []),
  ].map(([name, content]) => `<meta name="${name}" content="${attr(content)}">`).join("");
  const shell = await challengeShell(request, env);
  const html = shell.includes("</head>") ? shell.replace("</head>", () => metas + "</head>") : metas + shell;
  const head = String(request.method).toUpperCase() === "HEAD";
  return new Response(head ? null : html, { status: failed ? 403 : 200, headers: pageHeaders() });
}

function deniedPage(request) {
  const head = String(request.method).toUpperCase() === "HEAD";
  return new Response(head ? null : "Access denied.", {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

// anubisGate(request, env) -> a Response that replaces the page (the
// challenge, or a deny), or null to serve the page.
export async function anubisGate(request, env) {
  if (!anubisGateApplies(request) || !captchaConfigured(env)) return null;
  const keys = await anubisKeys(env);
  if (!keys) return null;
  const policy = anubisPolicy(request);
  if (policy === POLICY.ALLOW) return null;
  if (policy === POLICY.DENY) return deniedPage(request);
  if (await hasAnubisPass(request, env)) return null;
  return challengePage(request, env, keys);
}

// The redirect target after a pass: a same-origin path only. Anything else
// (another origin, a protocol-relative //host, backslash tricks, controls)
// goes home.
export function safeRedirect(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/";
  if ([...value].some((char) => char === "\\" || char.charCodeAt(0) < 0x21 || char.charCodeAt(0) === 0x7f)) return "/";
  if (value.startsWith(ANUBIS_RESERVED_PREFIX)) return "/";
  try {
    const url = new URL(value, "https://forum.invalid");
    return url.origin === "https://forum.invalid" ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}

// anubisPassChallenge(request, env) -> the pass endpoint's answer for a
// request to ANUBIS_PASS_PATH, or null for any other path (the route falls
// through). A good solution sets the pass cookie and redirects back; a bad
// one re-serves a fresh challenge with a 403 so the browser can try again.
export async function anubisPassChallenge(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== ANUBIS_PASS_PATH || !captchaConfigured(env)) return null;
  const keys = await anubisKeys(env);
  if (!keys) return null;
  const method = String(request.method).toUpperCase();
  if (method !== "GET") return jsonReply(405, { error: "Method not allowed." });
  const params = url.searchParams;
  const clientIp = clientIpOf(request);
  const nonce = params.get("nonce") || "";
  const response = (params.get("response") || "").toLowerCase();
  const issued = await readChallenge(keys, params.get("challenge") || "", clientIp);
  let solved = false;
  if (issued && NONCE.test(nonce) && RESPONSE_HEX.test(response)) {
    const hash = await solutionHash(issued.c, nonce);
    solved = hash === response && meetsDifficulty(hash, issued.d);
  }
  if (!solved) return challengePage(request, env, keys, true);
  const pass = await signPass(keys, { challenge: issued.c, nonce: Number(nonce), response }, clientIp);
  return new Response(null, {
    status: 302,
    headers: { Location: safeRedirect(params.get("redir")), "Set-Cookie": passCookie(pass), "Cache-Control": "no-store" },
  });
}

// anubisApiGateApplies(request) -> true for a GET/HEAD under /api/ that is
// not one of the exempt bootstrap or machine endpoints. Writes are guarded by
// requireCAPTCHA instead.
export function anubisApiGateApplies(request) {
  if (!GATED_METHODS.has(String(request.method).toUpperCase())) return false;
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith("/api/") || ANUBIS_API_EXEMPT_EXACT.includes(pathname)) return false;
  return !ANUBIS_API_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

// A signed-in member (a session row with a user) or a configured agent
// token. Both lookups are read-only SELECTs; a lookup failure counts as no.
async function signedIn(request, env) {
  try {
    const session = await readSession(request, env);
    if (session && session.user) return true;
    return Boolean(await agentFromRequest(request, env));
  } catch {
    return false;
  }
}

// anubisApiGate(request, env) -> a JSON refusal for an unauthenticated /api
// read the policy does not pass (review M2), or null to answer. A pass
// cookie or a signed-in caller skips the check. A challenge is a 401 (JSON
// clients never follow a redirect); the shell reloads into the page gate.
export async function anubisApiGate(request, env) {
  if (!anubisApiGateApplies(request) || !captchaConfigured(env)) return null;
  const policy = anubisPolicy(request);
  if (policy === POLICY.ALLOW) return null;
  if (await signedIn(request, env)) return null;
  if (policy === POLICY.DENY) return jsonReply(403, { error: "Access denied." });
  if (await hasAnubisPass(request, env)) return null;
  return jsonReply(401, { error: ANUBIS_API_CHALLENGE_ERROR });
}
