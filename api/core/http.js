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

// Request and response helpers for every route: JSON replies with the
// security headers, the one error classifier, the route chain, body
// reading, rate limits and the static-asset leg.

import { parse as parseMediaType } from "content-type";
import secureJson from "secure-json-parse";
import {
  MAX_JSON_BYTES, RATE_LIMIT_BINDINGS, VENDOR_CDN_SOURCE, VENDOR_IMPORT_MAP_HASH, WAVESURFER_STYLE_HASH,
  YOUTUBE_EMBED_ORIGIN,
} from "./config.js";
import { wroteRow } from "./db.js";
import { ERROR_MESSAGES, HttpError, databaseRefusal, fail } from "./errors.js";

export { HttpError, fail };

// ---- headers ---------------------------------------------------------------

const BASE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

// The app page needs a little more: the CDN libraries, the import map, blob:
// media (hls.js, model textures), KaTeX fonts, the YouTube embed frame and
// our own sealed page for script previews (api/polytoria-sandbox.js).
const DOCUMENT_CSP = [
  "default-src 'self'",
  `script-src 'self' '${VENDOR_IMPORT_MAP_HASH}' ${VENDOR_CDN_SOURCE}`,
  `style-src 'self' '${WAVESURFER_STYLE_HASH}' ${VENDOR_CDN_SOURCE}`,
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  `font-src 'self' ${VENDOR_CDN_SOURCE}`,
  `connect-src 'self' blob: ${VENDOR_CDN_SOURCE}`,
  `frame-src 'self' ${YOUTUBE_EMBED_ORIGIN}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

function withCommonHeaders(headers, csp) {
  const result = new Headers(headers);
  result.set("X-Content-Type-Options", "nosniff");
  result.set("Strict-Transport-Security", "max-age=31536000");
  result.set("X-Frame-Options", "DENY");
  result.set("Referrer-Policy", "strict-origin-when-cross-origin");
  result.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  result.set("Cross-Origin-Resource-Policy", "same-origin");
  result.set("Cross-Origin-Opener-Policy", "same-origin");
  result.set("Content-Security-Policy", csp.join("; "));
  return result;
}

/** The header set for API replies, feeds and images. @param {HeadersInit} [headers] */
export function securityHeaders(headers = {}) {
  return withCommonHeaders(headers, BASE_CSP);
}

/** The header set for pages and other static files. @param {HeadersInit} [headers] */
export function documentSecurityHeaders(headers = {}) {
  return withCommonHeaders(headers, DOCUMENT_CSP);
}

/** A static (ASSETS) response with the page header set; body and status untouched. */
export function secureResponse(response) {
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: documentSecurityHeaders(response.headers),
  });
}

/**
 * A JSON reply. Never cached unless the caller says otherwise.
 * @param {unknown} data @param {number} [status] @param {HeadersInit} [headers]
 */
export function json(data, status = 200, headers = {}) {
  const result = securityHeaders(headers);
  result.set("Content-Type", "application/json; charset=utf-8");
  if (!result.has("Cache-Control")) result.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { status, headers: result });
}

// ---- errors ----------------------------------------------------------------

/**
 * The one error classifier. HttpErrors answer their own status and shape;
 * anything else is logged and answers a 500 that never shows internals.
 * @param {unknown} error @param {string} [label]
 */
export function errorReply(error, label = "forum request failed:") {
  const refusal = databaseRefusal(error);
  if (refusal) return json({ error: ERROR_MESSAGES[refusal], code: refusal }, 409);
  if (error instanceof HttpError) {
    const body = error.payload ?? { error: error.message, ...(error.code ? { code: error.code } : {}) };
    // "Slow down" always says for how long.
    const wait = error.status === 429 ? { "Retry-After": "60" } : {};
    return json(body, error.status, { ...wait, ...error.headers });
  }
  console.error(label, error instanceof Error ? error.name + ": " + error.message : "unknown error");
  return json({ error: "Something went wrong. Please try again." }, 500);
}

const PROBLEM_JSON = "application/problem+json";
const STATUS_TITLES = Object.freeze({
  400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed",
  409: "Conflict", 410: "Gone", 413: "Content Too Large", 415: "Unsupported Media Type",
  422: "Unprocessable Content", 423: "Locked", 429: "Too Many Requests", 500: "Internal Server Error",
  501: "Not Implemented", 502: "Bad Gateway", 503: "Service Unavailable", 504: "Gateway Timeout",
});

function acceptQuality(accept, mediaType) {
  let best = 0;
  for (const part of accept.split(",")) {
    const [range, ...params] = part.split(";").map((piece) => piece.trim().toLowerCase());
    if (range !== mediaType) continue;
    const q = params.find((param) => param.startsWith("q="));
    const value = q === undefined ? 1 : Number(q.slice(2));
    if (Number.isFinite(value)) best = Math.max(best, Math.min(1, Math.max(0, value)));
  }
  return best;
}

/** True when the caller ranks problem+json at least as high as plain JSON. */
export function wantsProblemJson(request) {
  const accept = request.headers.get("Accept") || "";
  const problem = acceptQuality(accept, PROBLEM_JSON);
  return problem > 0 && problem >= acceptQuality(accept, "application/json");
}

function retryAfterSeconds(headers, now = Date.now()) {
  const value = (headers.get("Retry-After") || "").trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - now) / 1000)) : null;
}

/**
 * RFC 9457 problem details for /api errors, by content negotiation only.
 * Every /api error answers `Vary: Accept`; everyone else keeps the plain body.
 */
export async function negotiateApiError(request, response) {
  if (response.status < 400) return response;
  if (!(response.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) return response;
  const headers = new Headers(response.headers);
  const vary = headers.get("Vary");
  if (!vary) headers.set("Vary", "Accept");
  else if (!vary.split(",").some((part) => part.trim().toLowerCase() === "accept")) headers.set("Vary", vary + ", Accept");
  const init = { status: response.status, statusText: response.statusText, headers };
  if (!wantsProblemJson(request)) return new Response(response.body, init);
  let body;
  try {
    body = await response.json();
  } catch {
    return new Response(null, init);
  }
  const original = body && typeof body === "object" && !Array.isArray(body) ? body : { value: body };
  const retryAfter = retryAfterSeconds(headers);
  const problem = {
    ...original,
    type: "about:blank",
    title: STATUS_TITLES[response.status] ?? "Error",
    status: response.status,
    ...(typeof original.error === "string" ? { detail: original.error } : {}),
    retryable: response.status === 429 || response.status === 503 || retryAfter !== null,
    ...(retryAfter !== null ? { retry_after: retryAfter } : {}),
  };
  headers.set("Content-Type", PROBLEM_JSON + "; charset=utf-8");
  headers.delete("Content-Length");
  return new Response(JSON.stringify(problem), init);
}

// ---- routing ---------------------------------------------------------------

/**
 * Chains route handlers. Each gets (request, env, url, path, method, ctx)
 * and answers a Response or nothing; the first answer wins.
 * @param {Array<Function>} handlers @param {Function | null} [after]
 */
export function dispatch(handlers, after = null) {
  return async (request, env, url, path, method, ctx) => {
    for (const handler of handlers) {
      const response = await handler(request, env, url, path, method, ctx);
      if (response) return response;
    }
    if (after) return after(request, env, url, path, method, ctx);
    return fail(404, "not_found");
  };
}

// ---- bodies ----------------------------------------------------------------

/** Reads the body, refusing anything over `maximum` bytes (413). */
export async function readLimitedBody(request, maximum) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > maximum) fail(413, "upload_too_large");
  const reader = typeof request.body?.getReader === "function" ? request.body.getReader() : null;
  if (!reader) return new Uint8Array();
  const chunks = [];
  let total = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > maximum) {
      // Not waited for: with a clone it only ends when the other copy does.
      reader.cancel().catch(() => {});
      fail(413, "upload_too_large");
    }
    chunks.push(part.value);
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

const MEDIA_TYPE = /^[!#$%&'*+.^_`|~0-9a-z-]+\/[!#$%&'*+.^_`|~0-9a-z-]+$/;

/** { type, charset } in lowercase, or null for a missing or broken header. */
export function parseContentType(header) {
  if (typeof header !== "string" || !header.trim()) return null;
  let parsed;
  try {
    parsed = parseMediaType(header);
  } catch {
    return null;
  }
  const type = String(parsed.type || "").toLowerCase();
  if (!MEDIA_TYPE.test(type)) return null;
  const charset = typeof parsed.parameters?.charset === "string" ? parsed.parameters.charset.toLowerCase() : "";
  return { type, charset };
}

export function isMultipartRequest(request) {
  return parseContentType(request.headers.get("Content-Type"))?.type === "multipart/form-data";
}

/** The form in a multipart upload of at most `maximum` bytes. */
export async function readUploadForm(request, maximum) {
  const body = await readLimitedBody(request, maximum);
  const headers = { "Content-Type": request.headers.get("Content-Type") };
  return new Request(request.url, { method: "POST", headers, body }).formData().catch(() => fail(400, "upload_unreadable"));
}

const SAFE_JSON = Object.freeze({ protoAction: "error", constructorAction: "error" });

/** SQLite stops reading a text at a zero character, so one that starts with it is empty there and fails its own checks. */
export const withoutZerosFirst = (text) => text.replace(/^[\s\0]*\0/, "");

// An object that brings its own toString or valueOf breaks String() and Number().
const BREAKS_CONVERSION = new Set(["toString", "valueOf"]);
const NEEDS_CLEANING = /\\u00|"(?:toString|valueOf)"/;
function cleaned(key, value) {
  if (BREAKS_CONVERSION.has(key)) return undefined;
  return typeof value === "string" ? withoutZerosFirst(value) : value;
}

/** JSON.parse that refuses __proto__ and constructor.prototype keys, and leaves out what breaks later reads. */
export function parseJsonSafely(text) {
  return secureJson.parse(text, NEEDS_CLEANING.test(text) ? cleaned : null, SAFE_JSON);
}

/**
 * The JSON object body. The type must be exactly application/json in UTF-8.
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readJson(request, maximum = MAX_JSON_BYTES) {
  const type = parseContentType(request.headers.get("Content-Type"));
  if (!type || type.type !== "application/json" || !["", "utf-8", "utf8"].includes(type.charset)) {
    throw new HttpError(415, "send this form as JSON.");
  }
  const bytes = await readLimitedBody(request, maximum);
  let value;
  try {
    value = parseJsonSafely(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new HttpError(400, "the request body is not valid JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "the request body must be a JSON object.");
  }
  return value;
}

/** A trimmed string of 1..maximum characters, or a 400 naming the field. */
export function requiredText(value, field, maximum) {
  if (typeof value !== "string") throw new HttpError(400, "enter a valid " + field + ".");
  const text = value.trim();
  if (!text || text.length > maximum) {
    throw new HttpError(400, field + " needs to be between 1 and " + maximum + " characters.");
  }
  return text;
}

/**
 * A guarded write whose WHERE clause carries the ban check: no row changed
 * means the caller was refused. Use it only on writes that always change a
 * row when allowed; a save that may change nothing must check bans itself.
 */
export function requireRowChanged(result) {
  if (!wroteRow(result)) fail(403, "account_banned");
  return result;
}

// ---- rate limits -----------------------------------------------------------

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * One hit against a scope's limiter, keyed by actor (or the caller's IP).
 * A scope with no limiter bound is a hard 503, never an unlimited route.
 */
export async function rateLimit(request, env, scope, actor = "") {
  const binding = RATE_LIMIT_BINDINGS[scope];
  const limiter = binding ? env?.[binding] : null;
  if (!limiter || typeof limiter.limit !== "function") {
    throw new HttpError(503, "rate limiting isn't set up for this endpoint.");
  }
  const who = actor || request.headers.get("CF-Connecting-IP") || "unknown";
  const { success } = await limiter.limit({ key: await sha256Hex(scope + ":" + who) });
  if (!success) fail(429, "rate_limited", { headers: { "Retry-After": "60" } });
}

// ---- static leg ------------------------------------------------------------

const DOCUMENT_DESTS = new Set(["document", "iframe", "frame"]);

/** True for page loads (the app shell), false for scripts, styles and images. */
export function isDocumentRequest(request) {
  const dest = request.headers.get("Sec-Fetch-Dest");
  if (dest) return DOCUMENT_DESTS.has(dest.toLowerCase());
  const path = new URL(request.url).pathname;
  if (/\.html?$/i.test(path)) return true;
  const last = path.split("/").pop() ?? "";
  return last === "" || !last.includes(".");
}

/**
 * Pages are stamped per request, so a page request drops its conditional
 * headers (a bare 304 from ASSETS would skip the stamp). Other files keep
 * their 304s.
 */
export function unconditional(request) {
  if (!isDocumentRequest(request)) return request;
  const headers = new Headers(request.headers);
  headers.delete("If-None-Match");
  headers.delete("If-Modified-Since");
  return new Request(request.url, { method: request.method, headers });
}
