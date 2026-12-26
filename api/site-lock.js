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

// The site lock (Wempo, 2026-12-26: "its a code to see the entire site").
// While the owner has a code set, beta.wempos-forum.com and its admin host
// answer nothing but the lock page until the visitor types the code. It has
// nothing to do with accounts: being signed in, even as the owner, doesn't
// open it. The idea (one shared password in front of the whole site, asked for
// on a small page of its own) comes from VERTEXIA's site lock; the code is ours.
//
//   GET  /site-lock   locked: the lock page. Open: the owner sets, changes or
//                     removes the code here; everybody else goes home.
//   POST /site-lock   locked: {code, next} opens it. Open: the owner's form.
//
// Only beta has a lock: SITE_ORIGIN must be beta's, so the live site and
// self-hosted copies can't be locked, whatever their database says. The big
// static files (/js, /css, /icons...) never reach the Worker (wrangler.toml,
// run_worker_first); they are the public source code and hold no posts.
//
// The code is stored like a password (salt, pepper, PBKDF2) in one
// site_settings row. The cookie is signed over that row, so a new code, even
// the same one again, ends every cookie given out before.
import { isLocalHost } from "./admin-host.ts";
import { assertSameOrigin, readSession, requestIpHash } from "./core/auth.ts";
import { cookieValue } from "./core/cookies.ts";
import { equalConstantTime, hex, nowSeconds, randomToken } from "./core/crypto.ts";
import { forumDb } from "./core/forum-db.ts";
import { HttpError, json, rateLimit, readLimitedBody, requireMutationApplied, securityHeaders } from "./core/http.ts";
import { hashPassword, isValidPasswordPepper, verifyPassword } from "./core/passwords.ts";
import { ROLE_OWNER_DB } from "./core/roles.ts";
import { configuredOrigin } from "./core/site.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";

export const SITE_LOCK_PATH = "/site-lock";
export const SITE_LOCK_SETTING = "site_lock";
const LOCKABLE_ORIGIN = "https://beta.wempos-forum.com";
// __Secure-, not __Host-: beta and its admin host share it, so it has a Domain.
const COOKIE = "__Secure-wempo_site_lock";
const COOKIE_TTL_SECONDS = 30 * 86_400;
const CACHE_MS = 2_000;
const MAX_FORM_BYTES = 8 * 1024;
const MIN_CODE_LENGTH = 10;
const MAX_CODE_LENGTH = 100;
const MIN_DIFFERENT_CHARACTERS = 5;
const EASY_LINES = ["abcdefghijklmnopqrstuvwxyz", "1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"];
const KEY_INFO = "wempos-forum site lock v1";
const COOKIE_SHAPE = /^([0-9]{1,12})\.([0-9a-f]{64})$/;
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const WRONG_CODE = "that's not the code. check it and try again!";
const TOO_MANY = "whoa, slow down a little! wait a minute and try again.";
const encoder = new TextEncoder();

/** @typedef {{ salt: string, hash: string, version: number }} Lock */

/** @param {Env} env */
export const siteCanLock = (env) => configuredOrigin(env.SITE_ORIGIN) === LOCKABLE_ORIGIN;

// Where the owner changes the code, for the admin settings; nothing on a site
// that can't lock. A local copy runs with beta's config, and its link has to
// stay on this machine instead of opening the real beta.
/** @param {Env} env @param {URL} url @returns {{ siteLockUrl?: string }} */
export function siteLockUrl(env, url) {
  if (!siteCanLock(env)) return {};
  return { siteLockUrl: (isLocalHost(url.hostname) ? url.origin : LOCKABLE_ORIGIN) + SITE_LOCK_PATH };
}

// --- the stored code --------------------------------------------------------

/** @type {WeakMap<object, { at: number, lock: Lock | null }>} */
const cache = new WeakMap();

/** @param {Env} env @param {Lock | null} lock */
function remember(env, lock) {
  cache.set(forumDb(env), { at: Date.now(), lock });
  return lock;
}

// The lock, or null when no code is set. A row that can't be read throws:
// "is it locked?" must never quietly turn into "no".
/** @param {Env} env @returns {Promise<Lock | null>} */
async function readLock(env) {
  const known = cache.get(forumDb(env));
  if (known && Date.now() - known.at < CACHE_MS) return known.lock;
  const row = await forumDb(env).prepare("SELECT value FROM site_settings WHERE key = ? LIMIT 1").bind(SITE_LOCK_SETTING).first();
  if (!row) return remember(env, null);
  const { salt, hash, version } = JSON.parse(String(row.value));
  if (typeof salt !== "string" || typeof hash !== "string" || !Number.isInteger(version)) throw new Error("the stored site lock is damaged");
  return remember(env, { salt, hash, version });
}

const OWNER_SQL = "u.id = ? AND u.role = '" + ROLE_OWNER_DB + "' AND NOT " + ACTIVE_BAN_SQL("u.id");

/** @param {Env} env @param {number} userId @param {string} code */
async function saveLock(env, userId, code) {
  const lock = await hashPassword(code, env.PASSWORD_PEPPER);
  requireMutationApplied(await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) SELECT ?, ?, ? FROM users u WHERE " + OWNER_SQL + " " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(SITE_LOCK_SETTING, JSON.stringify(lock), nowSeconds(), userId).run());
  remember(env, lock);
  return lock;
}

/** @param {Env} env @param {number} userId */
async function removeLock(env, userId) {
  await forumDb(env).prepare(
    "DELETE FROM site_settings WHERE key = ? AND EXISTS (SELECT 1 FROM users u WHERE " + OWNER_SQL + ")",
  ).bind(SITE_LOCK_SETTING, userId).run();
  cache.delete(forumDb(env));
  // Never "it's off" while it's on: the owner may have been demoted just now.
  if (await readLock(env)) throw new HttpError(409, "that didn't work, so the lock is still on. reload the page and try again.");
}

// How many characters don't just follow the one before: "1234567890",
// "aaaa" and "qwerty" are one step each, however long they are.
/** @param {string} code */
function surprises(code) {
  const text = code.toLowerCase();
  /** @param {string} line @param {number} i */
  const next = (line, i) => {
    const [before, now] = [line.indexOf(text.charAt(i - 1)), line.indexOf(text.charAt(i))];
    return before >= 0 && now >= 0 && Math.abs(now - before) <= 1;
  };
  return [...Array(text.length).keys()].filter((i) => i === 0 || !(text[i] === text[i - 1] || EASY_LINES.some((line) => next(line, i)))).length;
}

/** @param {string} code */
function codeProblem(code) {
  if (code.length < MIN_CODE_LENGTH) return `make it at least ${MIN_CODE_LENGTH} characters, so nobody can guess it.`;
  if (code.length > MAX_CODE_LENGTH) return `keep it to ${MAX_CODE_LENGTH} characters or fewer.`;
  if (CONTROL_CHARACTERS.test(code)) return "keep it to one line of plain text.";
  if (new Set(code.toLowerCase()).size < MIN_DIFFERENT_CHARACTERS || surprises(code) < MIN_DIFFERENT_CHARACTERS) return "that's too easy to guess. mix in more different characters.";
  return "";
}

// --- the cookie -------------------------------------------------------------

/** @param {Env} env @param {Lock} lock @param {string} expires */
async function sign(env, lock, expires) {
  if (!isValidPasswordPepper(env.PASSWORD_PEPPER)) throw new Error("PASSWORD_PEPPER is not configured");
  const material = await crypto.subtle.importKey("raw", encoder.encode(env.PASSWORD_PEPPER), "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) },
    material, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"],
  );
  const signed = await crypto.subtle.sign("HMAC", key, encoder.encode([expires, lock.salt, lock.hash].join(".")));
  return hex(new Uint8Array(signed));
}

/** @param {Request} request @param {Env} env @param {Lock} lock */
async function hasPass(request, env, lock) {
  const [, expires, signature] = COOKIE_SHAPE.exec(cookieValue(request, COOKIE) ?? "") ?? [];
  if (!expires || !signature || Number(expires) <= nowSeconds()) return false;
  return equalConstantTime(signature, await sign(env, lock, expires));
}

/** @param {Env} env @param {Lock} lock @param {URL} url */
async function passCookie(env, lock, url) {
  const expires = String(nowSeconds() + COOKIE_TTL_SECONDS);
  const { hostname } = new URL(LOCKABLE_ORIGIN);
  // On another host (a local test) a Domain of beta's would be refused.
  const domain = url.hostname === hostname || url.hostname.endsWith("." + hostname) ? `; Domain=${hostname}` : "";
  return `${COOKIE}=${expires}.${await sign(env, lock, expires)}; Max-Age=${COOKIE_TTL_SECONDS}${domain}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

// --- the pages --------------------------------------------------------------

/** @param {unknown} value */
const escaped = (value) => String(value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const STYLE = `
@font-face{font-family:"Forum";src:url(/fonts/forum/comic-neue-bold.woff2);font-display:swap}
@font-face{font-family:"Forum";src:url(/fonts/forum/comic-relief-bold-latin.woff2);font-weight:700;font-display:swap}
:root{color-scheme:light dark;--bg:#397357;--dot:#4b8a6b;--bar:#245f49;--pane:#fffaf0;--ink:#24364a;--muted:#52606f;--line:#8a7d62;--field:#fff;--red:#a33d3d;--focus:#0758c9}
@media (prefers-color-scheme:dark){:root{--bg:#131b27;--dot:#26344a;--bar:#245f49;--pane:#1d2836;--ink:#e8e4d8;--muted:#a4aeba;--line:#71839a;--field:#131b27;--red:#ff8f8f;--focus:#8ab6ff}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100svh;padding:clamp(1rem,12vh,7rem) 1rem 1rem;color:var(--ink);background:var(--bg) radial-gradient(var(--dot) 1.5px,transparent 1.5px) 0 0/18px 18px;font:1rem/1.5 "Comic Sans MS","Forum","Trebuchet MS","Segoe UI",sans-serif}
main{width:min(100%,40rem);margin:0 auto;filter:drop-shadow(0 3px 6px #0006)}
.studs{height:8px;margin:0 14px;background-image:linear-gradient(90deg,transparent 6px,var(--bar) 6px 26px,transparent 26px);background-size:32px 100%;background-repeat:round no-repeat}
.bar{margin:0;padding:.8rem 1.2rem;border-radius:.5rem .5rem 0 0;color:#fff;background:var(--bar);font-size:1.6rem;font-weight:700;line-height:1.3}
.pane{padding:clamp(1.2rem,6vw,2.5rem);min-height:18rem;border-radius:0 0 .5rem .5rem;background:var(--pane)}
h1{margin:0;font-size:1.6rem;line-height:1.3}
p{margin:.4rem 0 1.2rem;color:var(--muted);text-wrap:pretty}
label{display:block;margin-bottom:.35rem;font-weight:700}
.field{position:relative;max-width:22rem}
.field svg{position:absolute;left:.8rem;top:50%;width:1.1rem;height:1.1rem;translate:0 -50%;fill:none;stroke:var(--muted);stroke-width:2;stroke-linecap:round;pointer-events:none}
input{width:100%;min-height:2.75rem;padding:.4rem .8rem .4rem 2.5rem;border:2px solid var(--line);border-radius:.5rem;color:inherit;background:var(--field);font:inherit}
input[aria-invalid]{border-color:var(--red)}
.error{margin:.4rem 0 0;color:var(--red);font-weight:700}
button{min-height:2.75rem;margin-top:1rem;padding:.4rem 1.4rem;border:0;border-radius:.5rem;color:#fff;background:#245f49;font:inherit;font-weight:700;cursor:pointer}
button:hover{filter:brightness(1.15)}
.plain{color:var(--red);background:none;border:2px solid currentcolor}
a{color:inherit}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
@media (prefers-reduced-motion:no-preference){main{animation:in .3s ease-out}@keyframes in{from{opacity:0;translate:0 12px}}}
`;
const KEY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="16" r="4.5"/><path d="M11.5 12.5 20 4m-4 4 3 3"/></svg>';

/**
 * @param {Env} env @param {Request} request @param {string} title @param {string} body
 * @param {number} status @param {Record<string, string>} [extra]
 */
function pageResponse(env, request, title, body, status, extra = {}) {
  const nonce = randomToken(18);
  const build = env.VERSION ? [env.VERSION, env.COMMIT_SHA].filter(Boolean).join("@") : "";
  const headers = securityHeaders(new Headers({
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", ...extra,
  }));
  headers.set("Content-Security-Policy",
    `default-src 'none'; style-src 'nonce-${nonce}'; img-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
  // Not no-referrer: with that, browsers send "Origin: null" with a form.
  headers.set("Referrer-Policy", "same-origin");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">${status === 200 ? "" : '<meta name="site-lock" content="1">'}${build ? `<meta name="app-build" content="${escaped(build)}">` : ""}
<title>${escaped(title)} · Wempo's Forum beta</title><link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<style nonce="${nonce}">${STYLE}</style></head>
<body><main><div class="studs"></div><div class="bar">Wempo's Forum</div><div class="pane">
<h1>${escaped(title)}</h1>
${body}
</div></main></body></html>`;
  return new Response(request.method === "HEAD" ? null : html, { status, headers });
}

/** @param {string} type @param {string} label @param {string} error @param {string} complete */
function codeField(type, label, error, complete) {
  return `<label for="code">${escaped(label)}</label>
<div class="field">${KEY_ICON}<input id="code" name="code" type="${type}" maxlength="${MAX_CODE_LENGTH}" autocomplete="${complete}" autocapitalize="none" spellcheck="false" required autofocus${error ? ' aria-invalid="true" aria-describedby="error"' : ""}></div>
${error ? `<p class="error" id="error" role="alert">${escaped(error)}</p>` : ""}`;
}

/**
 * @param {Env} env @param {Request} request @param {string} next
 * @param {{ error?: string, status?: number, headers?: Record<string, string> }} [options]
 */
function lockPage(env, request, next, { error = "", status = 403, headers } = {}) {
  return pageResponse(env, request, "enter the site code", `<p>this is Wempo's test site, so it's friends only for now. got the code? pop it in :3<br>${escaped(env.VERSION ?? "")}</p>
<form method="post" action="${SITE_LOCK_PATH}"><input type="hidden" name="next" value="${escaped(next)}">
${codeField("password", "site code", error, "current-password")}
<button>let me in</button></form>`, status, headers);
}

/**
 * @param {Env} env @param {Request} request @param {string} csrf
 * @param {{ locked: boolean, error?: string, note?: string, status?: number, headers?: Record<string, string> }} state
 */
function ownerPage(env, request, csrf, { locked, error = "", note = "", status = 200, headers }) {
  const token = `<input type="hidden" name="csrf" value="${escaped(csrf)}">`;
  const now = locked
    ? "the lock is on. nobody sees anything here without the code. a new code locks everybody out until they type it."
    : "the lock is off, so anyone can look around. set a code and only people who have it get in.";
  return pageResponse(env, request, "site code", `${note ? `<p role="status"><strong>${escaped(note)}</strong></p>` : ""}<p>${now}</p>
<form method="post" action="${SITE_LOCK_PATH}">${token}<input type="hidden" name="action" value="save">
${codeField("text", locked ? "new code" : "code", error, "off")}
<p>${MIN_CODE_LENGTH} characters or more. write it down: it's stored scrambled, so nobody can look it up later.</p>
<button>${locked ? "change the code" : "lock the site"}</button></form>
${locked ? `<form method="post" action="${SITE_LOCK_PATH}">${token}<input type="hidden" name="action" value="off"><button class="plain">take the lock off</button></form>` : ""}
<p><a href="/">back to the forum</a></p>`, status, headers);
}

// --- requests ---------------------------------------------------------------

// Where to go after the code: a page of this site, never the lock itself.
// Always a whole address, because a path like "//evil.test" is another site.
/** @param {string} next @param {URL} url */
function landing(next, url) {
  const home = url.origin + "/";
  if (!next.startsWith("/") || !URL.canParse(next, url)) return home;
  const target = new URL(next, url);
  return target.origin === url.origin && target.pathname !== SITE_LOCK_PATH ? target.href : home;
}

/** @param {string} location @param {string} [cookie] */
const goTo = (location, cookie) => new Response(null, {
  status: 303, headers: { Location: location, "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) },
});

/** @param {Request} request */
async function readForm(request) {
  return new URLSearchParams(new TextDecoder().decode(await readLimitedBody(request, MAX_FORM_BYTES)));
}

/** @param {URLSearchParams} fields */
const typedCode = (fields) => (fields.get("code") ?? "").normalize("NFC").trim();

// Five tries a minute for one network (a whole IPv6 /64 counts as one).
/** @param {Request} request @param {Env} env */
async function limitTries(request, env) {
  await rateLimit(request, env, "setup", "site-lock:" + await requestIpHash(request, env));
}

/** @param {Request} request @param {Env} env @param {URL} url @param {Lock} lock */
async function unlock(request, env, url, lock) {
  const fields = await readForm(request);
  const next = fields.get("next") ?? "";
  try {
    await limitTries(request, env);
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 429) throw error;
    return lockPage(env, request, next, { error: TOO_MANY, status: 429, headers: { "Retry-After": "60" } });
  }
  const code = typedCode(fields);
  const right = code.length > 0 && code.length <= MAX_CODE_LENGTH &&
    await verifyPassword(code, lock.salt, lock.hash, env.PASSWORD_PEPPER, lock.version);
  if (!right) return lockPage(env, request, next, { error: WRONG_CODE });
  return goTo(landing(next, url), await passCookie(env, lock, url));
}

/** @param {Request} request @param {Env} env @param {URL} url @param {Lock} lock */
async function lockedAnswer(request, env, url, lock) {
  if (url.pathname === SITE_LOCK_PATH && request.method === "POST") return unlock(request, env, url, lock);
  if (url.pathname.startsWith("/api/") || url.pathname === "/mcp" || url.pathname === "/a2a") {
    return json({ error: "this site is locked. open it in a browser and type the site code first.", code: "site_locked" }, 403, {
      "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow",
    });
  }
  return lockPage(env, request, url.pathname + url.search);
}

// /site-lock on an open site (or for someone who is in): the owner's form.
/** @param {Request} request @param {Env} env @param {URL} url @param {Lock | null} lock */
async function manage(request, env, url, lock) {
  const session = await readSession(request, env);
  if (session?.user?.role !== "owner") return goTo(url.origin + "/");
  if (request.method !== "POST") return ownerPage(env, request, session.csrfToken, { locked: lock !== null });
  const userId = Number(session.user.id);
  try {
    assertSameOrigin(request);
    await limitTries(request, env);
    const fields = await readForm(request);
    if (!equalConstantTime(fields.get("csrf") ?? "", session.csrfToken)) {
      throw new HttpError(403, "your security token is out of date. reload the page and try again.");
    }
    if (fields.get("action") === "off") {
      await removeLock(env, userId);
      return ownerPage(env, request, session.csrfToken, { locked: false, note: "done, the lock is off." });
    }
    const code = typedCode(fields);
    const problem = codeProblem(code);
    if (problem) throw new HttpError(400, problem);
    const saved = await saveLock(env, userId, code);
    return ownerPage(env, request, session.csrfToken, {
      locked: true, note: "saved! the site is locked with your new code, and this browser is already in.",
      headers: { "Set-Cookie": await passCookie(env, saved, url) },
    });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return ownerPage(env, request, session.csrfToken, { locked: lock !== null, error: error.message, status: error.status });
  }
}

// siteLock(request, env, url) -> the lock's answer, or null to carry on.
// worker.ts asks before it does anything else with a request.
/** @param {Request} request @param {Env} env @param {URL} url @returns {Promise<Response | null>} */
export async function siteLock(request, env, url) {
  if (!siteCanLock(env)) return null;
  try {
    const lock = await readLock(env);
    if (lock && !await hasPass(request, env, lock)) return await lockedAnswer(request, env, url, lock);
    // The admin host sends /site-lock on to the forum, like any other page.
    const onAdminHost = url.origin === configuredOrigin(env.ADMIN_ORIGIN) && request.method === "GET";
    return url.pathname === SITE_LOCK_PATH && !onAdminHost ? await manage(request, env, url, lock) : null;
  } catch (error) {
    if (error instanceof HttpError && error.status < 500) return json({ error: error.message }, error.status, { "Cache-Control": "no-store" });
    console.error("site lock failed, so beta stays shut:", error instanceof Error ? error.name : "unknown");
    return json({ error: "the site lock can't be checked right now. try again in a minute.", code: "site_lock_unavailable" }, 503, {
      "Cache-Control": "no-store", "Retry-After": "60",
    });
  }
}
