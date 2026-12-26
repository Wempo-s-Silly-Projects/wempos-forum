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

// Project Designer — experience/http
// The response/error/dispatch vocabulary, extracted from wempos-forum's
// api/core/http.ts + worker.ts's api chain (GooberCord carries the same
// vocabulary in its own api/core — the two were twins first).
//
// THE HOUSE RULES this module enforces by construction:
//   - EVERY response rides the security header set: json() applies it to the
//     API surface, and the static leg's secureResponse (on makeHttp, with the
//     app's securityHeaders riding config) applies it to the asset surface —
//     the apps' worker.ts carried byte-identical secureResponse/unconditional
//     twins, which is now this module (static-leg deliverable).
//   - errors are thrown, never returned: the route handlers raise HttpError
//     and ONE classifier (errorReply) turns the whole API's possible
//     failures into the single response shape — { error: message }, the
//     payload passthrough when a route needs a richer body (the ban screen),
//     and the ONE shared 500 that never echoes internals ("Forum request
//     failed:" was the forum's console label; apps pass their own label).
//   - the shared 403/401/410/429 lives in the route module that owns it —
//     this module only guarantees the classification plumbing, so no route
//     can grow its own rival error shape.
//   - rate limits key through a SHA-256 of scope:actor (actor when given,
//     else the connecting IP), resolved through the app's binding-name map;
//     a missing limiter is a hard 503, never a silently unlimited route.
//
// No dependencies, no build step. The D1/database surface is NOT here —
// experience/db owns it (deliverable 4).

export class HttpError extends Error {
  status: number;
  headers: HeadersInit;
  payload: unknown;

  // `payload` replaces the JSON body when present (the ban-screen login
  // response, which carries reason/expiresAt beyond the error message).
  constructor(status: number, message: string, headers: HeadersInit = {}, payload: unknown = null) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.headers = headers;
    this.payload = payload;
  }
}

export const MAX_JSON_BYTES = 16 * 1024;

// sha256Hex: the same identity-hashing the apps' crypto leaf performs
// (crypto.subtle digest, hex-encoded). Rate-limiter keys arrive normalized;
// WebCrypto is global in Workers and Node 18+, so no dependency is needed.
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function securityHeaders(headers: HeadersInit = new Headers()): Headers {
  const result = new Headers(headers);
  result.set("X-Content-Type-Options", "nosniff");
  result.set("Strict-Transport-Security", "max-age=31536000");
  result.set("X-Frame-Options", "DENY");
  result.set("Referrer-Policy", "strict-origin-when-cross-origin");
  result.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  result.set("Cross-Origin-Resource-Policy", "same-origin");
  result.set("Cross-Origin-Opener-Policy", "same-origin");
  result.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; " +
    "img-src 'self' data:; connect-src 'self' https://challenges.cloudflare.com; " +
    "frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; " +
    "form-action 'self'; frame-ancestors 'none'",
  );
  return result;
}

export function json(data: unknown, status: number = 200, headers: HeadersInit = {}): Response {
  const resultHeaders = securityHeaders(new Headers(headers));
  resultHeaders.set("Content-Type", "application/json; charset=utf-8");
  resultHeaders.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { status, headers: resultHeaders });
}

// The ONE error classifier: HttpErrors ride their own status/shape (payload
// passthrough included); anything else is console-logged with the app's label
// and answers the single shared 500. Extraction note: the original inlined
// this in worker.ts (apiError); the framework makes it named and shared.
export function errorReply(error: unknown, consoleLabel: string = "Request failed:"): Response {
  if (error instanceof HttpError) {
    return json(error.payload || { error: error.message }, error.status, error.headers);
  }
  console.error(consoleLabel, error);
  return json({ error: "Something went wrong. Please try again." }, 500);
}

// The ONE dispatch chain: a route file exports handler(request, env, url,
// path, method, ctx); the first truthy response wins; nobody matched falls
// to the app's 404 copy. (Original: the handlers-for-loop in worker.ts's
// routeApi — the array-of-handlers shape is kept EXACTLY so migrating a
// route file is a one-line import swap, never a rewrite.)
export type RouteResult = Response | null | undefined;
export type RouteHandler = (
  request: Request, env: Env, url: URL, path: string, method: string, ctx: ExecutionContext,
) => RouteResult | Promise<RouteResult>;

export function dispatch(
  handlers: readonly RouteHandler[], after: RouteHandler | null = null,
): (...args: Parameters<RouteHandler>) => Promise<RouteResult> {
  return async (request, env, url, path, method, ctx) => {
    for (const handler of handlers) {
      const response = await handler(request, env, url, path, method, ctx);
      if (response) return response;
    }
    if (after) return after(request, env, url, path, method, ctx);
    throw new HttpError(404, "couldn't find that.");
  };
}

// --- the static leg -----------------------------------------------------------

// Conditional gets (If-None-Match / If-Modified-Since) are dropped before the
// asset pipeline sees them — but only for DOCUMENT requests: ASSETS.fetch
// answers them with a bare 304 that bypasses the app-side stamping entirely,
// so the browser would keep its pre-stamp, pre-security-header HTML until the
// etag changed. Only HTML documents get stamped, so only document requests
// need the force-200 trade; every other asset (JS/CSS/images) keeps its
// correct 304 revalidation path instead of a full 200 per visit. (The two
// apps carried this block byte-identical in their worker.ts; the extraction
// keeps the names — unconditional, isDocumentRequest — so migrating a worker
// is an import swap, never a rewrite.)
const CONDITIONAL_HEADERS = ["If-None-Match", "If-Modified-Since"];
const DOCUMENT_SECFETCH_DESTS = new Set(["document", "iframe", "frame"]);

export function isDocumentRequest(request: Request): boolean {
  const dest = request.headers.get("Sec-Fetch-Dest");
  if (dest) return DOCUMENT_SECFETCH_DESTS.has(dest.toLowerCase());
  // Fallback without sec-fetch-dest (older agents, wrangler dev): an
  // extension-less path (SPA routes, "/") or .html is a document.
  const path = new URL(request.url).pathname;
  if (/\.html?$/i.test(path)) return true;
  const last = path.split("/").pop() ?? "";
  return last === "" || !last.includes(".");
}

export function unconditional(request: Request): Request {
  if (!isDocumentRequest(request)) return request;
  const headers = new Headers(request.headers);
  for (const name of CONDITIONAL_HEADERS) headers.delete(name);
  // The rebuilt request spells URL + method explicitly (the forum twin's
  // shape; GooberCord rebuilt by Request-copy instead). Behaviorally
  // identical for the GET document requests this leg serves — the explicit
  // spelling wins because it does not depend on the original request's
  // internals surviving a copy.
  return new Request(request.url, { method: request.method, headers });
}

// makeHttp: the config-bound half. Each app passes its limiter binding map
// ({ [scope]: bindingName }), its JSON cap, and — for the static leg — the
// securityHeaders function its surface answers with. A limiter map without
// the scope fails the route (503) instead of silently skipping the wall.
interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

function isRateLimiter(value: unknown): value is RateLimiter {
  return typeof value === "object" && value !== null && "limit" in value && typeof value.limit === "function";
}

// A thrown value's name for the log line, without trusting its shape.
function errorName(value: unknown): string {
  if (typeof value === "object" && value !== null && "name" in value && typeof value.name === "string" && value.name) {
    return value.name;
  }
  return "UnknownError";
}

export interface HttpOptions {
  rateLimitBindings?: Readonly<Record<string, string>>;
  maxJsonBytes?: number;
  securityHeaders?: (headers: HeadersInit) => Headers;
}

export function makeHttp({
  rateLimitBindings = {},
  maxJsonBytes = MAX_JSON_BYTES,
  securityHeaders: appSecurityHeaders = securityHeaders,
}: HttpOptions = {}) {
  async function rateLimit(request: Request, env: object, scope: string, actor: string = ""): Promise<void> {
    const bindingName = rateLimitBindings[scope];
    const limiter: unknown = bindingName ? Reflect.get(env, bindingName) : null;
    if (!isRateLimiter(limiter)) {
      throw new HttpError(503, "rate limiting isn't set up for this endpoint.");
    }
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const identity = actor ? scope + ":" + actor : scope + ":" + ip;
    const key = await sha256Hex(identity);
    const { success } = await limiter.limit({ key });
    if (!success) {
      throw new HttpError(429, "whoa, slow down a little! wait a sec and try again.", {
        "Retry-After": "60",
      });
    }
  }

  // requireMutationApplied: the guarded-WRITE pin — an INSERT/UPDATE/DELETE
  // the row guard refused (changes === 0) answers the shared 403, exactly
  // like the original: the route's WHERE clause carries the session's ban
  // gate, so a refused mutation IS "currently banned" from the caller's
  // point of view. The message stays the pair's literal.
  function requireMutationApplied<T extends { readonly meta?: { readonly changes?: unknown } } | null | undefined>(
    result: T,
  ): T {
    // At least one row, not exactly one: D1 also counts trigger and cascade
    // rows (api/core/write-result.ts).
    if (!(Number(result?.meta?.changes) >= 1)) {
      throw new HttpError(403, "this account is banned right now.");
    }
    return result;
  }

  async function readLimitedBody(request: Request, maximum: number): Promise<Uint8Array> {
    const declared = Number(request.headers.get("Content-Length") || 0);
    if (declared > maximum) throw new HttpError(413, "that upload is too big.");
    // Duck-typed: a test double's body may have no stream reader.
    const reader = typeof request.body?.getReader === "function" ? request.body.getReader() : null;
    if (!reader) return new Uint8Array();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maximum) {
        try {
          await reader.cancel();
        } catch (cancelError) {
          console.warn(
            "Request body cancellation failed:",
            errorName(cancelError),
          );
        }
        throw new HttpError(413, "that upload is too big.");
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

  async function readJson(request: Request, bytesOverride: number = maxJsonBytes): Promise<Record<string, unknown>> {
    const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
    if (!contentType.startsWith("application/json")) {
      throw new HttpError(415, "send this form as JSON.");
    }
    const bytes = await readLimitedBody(request, bytesOverride);
    let value: unknown;
    try {
      value = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
    } catch {
      throw new HttpError(400, "the request body is not valid JSON.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new HttpError(400, "the request body must be a JSON object.");
    }
    // A parsed, non-array JSON object: plain string keys, unknown values.
    return value as Record<string, unknown>;
  }

  function requiredText(value: unknown, field: string, maximum: number): string {
    if (typeof value !== "string") throw new HttpError(400, "enter a valid " + field + ".");
    const result = value.trim();
    if (!result || result.length > maximum) {
      throw new HttpError(400, field + " needs to be between 1 and " + maximum + " characters.");
    }
    return result;
  }

  // The static leg: an upstream (ASSETS) response re-wrapped with the security
  // header set the app chose on config. Body, status, and statusText pass
  // through untouched; the header set is the only thing the leg decides. The
  // framework default serves the framework's own set; a divergent app (a
  // voice policy, say) passes ITS securityHeaders and every static response
  // rides that one instead — the same re-assertion point the apps' inline
  // secureResponse used. (The build-stamping that often surrounds this call
  // stays app-side: it differs per app — build-meta injection is an app's
  // document, not a framework concern.)
  function secureResponse(response: Response): Response {
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: appSecurityHeaders(response.headers),
    });
  }

  return {
    rateLimit,
    requireMutationApplied,
    readLimitedBody,
    readJson,
    requiredText,
    secureResponse,
  };
}

// requireTurnstile stays an app-side concern for now: it fetches siteverify
// with the app's secret/hostnames and the shared fail-closed refusals — the
// extraction lands with experience/auth (deliverable 5), which owns every
// credential-adjacent call, so the verification wall ships in one piece.
// Deliberate: half a Turnstile here is worse than the whole one there.
