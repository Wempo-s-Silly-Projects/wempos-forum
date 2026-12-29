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

// v4.0 core leaf: request/response glue — the typed error, JSON responses,
// the security-header set, rate limiting, bounded
// body reading, and field validation.
//
// The error/response/rate-limit vocabulary lives in api/core/http-base.ts
// (the vendored experience/http file until 2026-12-16, app-owned since).
// This leaf re-exports that surface
// unchanged so every api module imports exactly the way it did — public
// signatures and messages never moved — and keeps the app-side pieces: the
// App CSP adjustments and the forum's limiter binding map (the CAPTCHA
// lives in the CAPTCHA helpers).
import { parse as parseMediaType } from "content-type";
import secureJson from "secure-json-parse";
import {
  POLYTORIA_SANDBOX_SCRIPT_HASH, RATE_LIMIT_BINDINGS, VENDOR_CDN_SOURCE, VENDOR_IMPORT_MAP_HASH, WAVESURFER_STYLE_HASH, YOUTUBE_EMBED_ORIGIN,
} from "../../constants.ts";
import {
  HttpError,
  MAX_JSON_BYTES,
  errorReply,
  json as vendorJson,
  makeHttp,
  securityHeaders as vendorSecurityHeaders,
} from "./http-base.ts";

// The vendored surface, unchanged; since phase 2, worker.ts consumes errorReply
// and dispatch from here (the vendor import is theirs — one classifier, one
// dispatch chain, no twin); since phase 4 also the static leg (secureResponse
// above, unconditional re-exported from the vendor).
export { HttpError, MAX_JSON_BYTES, errorReply };
// Batch F: Turnstile is retired, so its origin leaves the policy. The vendor
// file stays untouched (never-touch law); the app strips the origin from the
// vendor CSP and drops the frame-src it leaves empty. Every app-built
// response (JSON through json(), documents through the static leg) carries
// the stripped policy.
const RETIRED_CSP_ORIGIN = " https://challenges.cloudflare.com";

function withoutRetiredOrigin(csp: string): string {
  return csp
    .split(RETIRED_CSP_ORIGIN).join("")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part && part !== "frame-src")
    .join("; ");
}

export function securityHeaders(headers: HeadersInit = new Headers()): Headers {
  const result = vendorSecurityHeaders(headers);
  const csp = result.get("Content-Security-Policy");
  if (csp) result.set("Content-Security-Policy", withoutRetiredOrigin(csp));
  return result;
}

export function json(data: unknown, status: number = 200, headers: HeadersInit = {}): Response {
  const response = vendorJson(data, status, headers);
  const csp = response.headers.get("Content-Security-Policy");
  if (csp) response.headers.set("Content-Security-Policy", withoutRetiredOrigin(csp));
  return response;
}

// The static leg binds this app-owned header set via makeHttp's
// securityHeaders hook (the framework's own extension point for a divergent
// app); the vendored framework file stays untouched. Only static-leg
// (ASSETS) responses carry it; JSON, feeds, images and discovery keep the
// vendor set. Slate 2026-11-22-e replaced the cdnjs polyfill service with a
// self-hosted core-js build. Since 2026-12-13 (owner decision) the vendored
// libraries load from jsDelivr: script-src, style-src, font-src (KaTeX) and
// connect-src admit only its /npm/ path, every
// file there is pinned to a version and checked by SRI (public/js/vendor-cdn.js),
// and script-src admits the inline import map by its exact hash.
// Splices run on the policy AFTER securityHeaders has retired Turnstile (its
// origin is gone and the then-empty frame-src dropped). Each names the exact
// directive it widens. v5.76 embeds: frame-src admits youtube-nocookie only
// (the iframe exists only after the reader presses play); img-src gains no
// thumbnail host; blob: covers hls.js MediaSource and <model-viewer> textures;
// the style hash admits exactly WaveSurfer's static shadow <style> (TypeIt's
// :before rule hash went with TypeIt, site health 2026-12-17).
const DOCUMENT_CSP_SPLICES: ReadonlyArray<readonly [from: string, to: string]> = [
  ["script-src 'self';", "script-src 'self' '" + VENDOR_IMPORT_MAP_HASH + "' " + VENDOR_CDN_SOURCE + ";"],
  ["style-src 'self';", "style-src 'self' '" + WAVESURFER_STYLE_HASH + "' " + VENDOR_CDN_SOURCE + ";"],
  ["img-src 'self' data:;", "img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' " + VENDOR_CDN_SOURCE + ";"],
  ["connect-src 'self';", "connect-src 'self' blob: " + VENDOR_CDN_SOURCE + ";"],
  // 'self' is for the Polytoria preview's sealed page only: every other
  // same-origin document answers frame-ancestors 'none' and X-Frame-Options
  // DENY, so it is the one page a forum document can actually frame.
  ["object-src 'none';", "frame-src 'self' " + YOUTUBE_EMBED_ORIGIN + "; object-src 'none';"],
];

export function forumDocumentSecurityHeaders(headers: HeadersInit = new Headers()): Headers {
  const result = securityHeaders(headers);
  const csp = result.get("Content-Security-Policy") ?? "";
  // Fail closed: if the vendor policy ever changes shape, keep it as-is
  // rather than splicing an origin into an unknown directive.
  if (!DOCUMENT_CSP_SPLICES.every(([from]) => csp.includes(from))) return result;
  result.set(
    "Content-Security-Policy",
    DOCUMENT_CSP_SPLICES.reduce((policy, [from, to]) => policy.replace(from, to), csp),
  );
  return result;
}

export const POLYTORIA_SANDBOX_CSP =
  "default-src 'none'; script-src '" + POLYTORIA_SANDBOX_SCRIPT_HASH + "' blob: 'wasm-unsafe-eval'; " +
  "worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; " +
  "media-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; " +
  "frame-ancestors 'self'; sandbox allow-scripts";

export function polytoriaSandboxHeaders(headers: HeadersInit = new Headers()): Headers {
  const result = securityHeaders(headers);
  result.set("Content-Security-Policy", POLYTORIA_SANDBOX_CSP);
  result.set("X-Frame-Options", "SAMEORIGIN");
  result.set("Referrer-Policy", "no-referrer");
  result.set("X-Robots-Tag", "noindex, nofollow");
  result.set("Cache-Control", "no-cache");
  return result;
}

// On-device translation (translation_on_device, off by default): the reader's
// browser compiles Firefox's translation engine, which is WebAssembly, and
// CSP blocks that without 'wasm-unsafe-eval'. Only while the setting is on,
// and only on the page shell and the translation worker's own script, does
// script-src gain that one token (it allows compiling WebAssembly, not
// eval). The models come from this origin, so connect-src stays as it is.
// Off, the policy is byte for byte the document policy above.
export const ON_DEVICE_WORKER_PATH = "/js/on-device-translate-worker.js";
const WASM_SCRIPT_SRC = "script-src 'self' ";

export function withWasmCompile(headers: Headers): Headers {
  const csp = headers.get("Content-Security-Policy") ?? "";
  if (!csp.includes(WASM_SCRIPT_SRC) || csp.includes("'wasm-unsafe-eval'")) return headers;
  const result = new Headers(headers);
  result.set("Content-Security-Policy", csp.replace(WASM_SCRIPT_SRC, WASM_SCRIPT_SRC + "'wasm-unsafe-eval' "));
  return result;
}

// The config-bound half: the forum's limiter map, the shared JSON cap, and
// (since v5.71.2) the document header set above for the static leg.
const app = makeHttp({
  rateLimitBindings: RATE_LIMIT_BINDINGS,
  maxJsonBytes: MAX_JSON_BYTES,
  securityHeaders: forumDocumentSecurityHeaders,
});
export const rateLimit = app.rateLimit;
export const requireMutationApplied = app.requireMutationApplied;
export const readLimitedBody = app.readLimitedBody;

// ---- Content-Type (RFC 9110 media type) ----------------------------------

const MEDIA_TYPE_PATTERN = /^[!#$%&'*+.^_`|~0-9a-z-]+\/[!#$%&'*+.^_`|~0-9a-z-]+$/;
const JSON_MEDIA_TYPE = "application/json";
const UTF8_CHARSETS = new Set(["", "utf-8", "utf8"]);

// parseContentType(header) -> { type, charset } (both lowercase; charset ""
// when absent), or null for a missing or malformed header. One parser for
// every route that branches on the body's media type.
export interface ContentType {
  readonly type: string;
  readonly charset: string;
}

export function parseContentType(header: unknown): ContentType | null {
  if (typeof header !== "string" || !header.trim()) return null;
  let parsed: ReturnType<typeof parseMediaType>;
  try {
    parsed = parseMediaType(header);
  } catch {
    return null;
  }
  const type = String(parsed.type || "").toLowerCase();
  if (!MEDIA_TYPE_PATTERN.test(type)) return null;
  const charset = typeof parsed.parameters?.charset === "string" ? parsed.parameters.charset.toLowerCase() : "";
  return { type, charset };
}

export function requestContentType(request: Request): ContentType | null {
  return parseContentType(request.headers.get("Content-Type"));
}

export function isMultipartRequest(request: Request): boolean {
  return requestContentType(request)?.type === "multipart/form-data";
}

// ---- JSON bodies ----------------------------------------------------------

const SAFE_JSON_OPTIONS = Object.freeze({ protoAction: "error", constructorAction: "error" });

// parseJsonSafely(text) -> the parsed value; throws SyntaxError on invalid
// JSON or on a "__proto__" key / "constructor.prototype" pair at any depth
// (secure-json-parse semantics), so request data can never reach an object
// prototype however a route later copies it.
export function parseJsonSafely(text: string): unknown {
  return secureJson.parse(text, null, SAFE_JSON_OPTIONS);
}

// readJson(request) -> the JSON object body. Same contract and copy as the
// vendor helper it replaces, plus: the media type must be exactly
// application/json with a UTF-8 (or absent) charset — look-alikes such as
// application/jsonp answer 415 — and the parse refuses prototype keys.
export async function readJson(request: Request, bytesOverride: number = MAX_JSON_BYTES): Promise<Record<string, unknown>> {
  const contentType = requestContentType(request);
  if (!contentType || contentType.type !== JSON_MEDIA_TYPE || !UTF8_CHARSETS.has(contentType.charset)) {
    throw new HttpError(415, "send this form as JSON.");
  }
  const bytes = await readLimitedBody(request, bytesOverride);
  let value: unknown;
  try {
    value = parseJsonSafely(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    throw new HttpError(400, "the request body is not valid JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "the request body must be a JSON object.");
  }
  // A parsed, non-array JSON object: plain string keys, unknown values.
  return value as Record<string, unknown>;
}
export const requiredText = app.requiredText;
export const secureResponse = app.secureResponse;

// Phase-4: the conditional-get force-200 trade (documents only) is the
// framework verbatim — re-exported so worker.ts's static branch keeps its
// exact call shape.
export { unconditional, isDocumentRequest } from "./http-base.ts";
