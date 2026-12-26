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

// RFC 9457 problem details for /api errors, by content negotiation only.
// A caller that sends `Accept: application/problem+json` gets that media type
// and the standard members (type, title, status, detail) next to the fields
// our own client already reads (error, code, and any payload extras such as
// the ban screen's). Everyone else gets the exact JSON body as before.
// Cloudflare's agent error pages do the same thing (blog.cloudflare.com/
// rfc-9457-agent-error-pages, read 2026-12-17). Every /api error answers
// `Vary: Accept`, so a cache can never hand one shape to the other caller.

export const PROBLEM_JSON = "application/problem+json";

const STATUS_TITLES: Readonly<Record<number, string>> = Object.freeze({
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  410: "Gone",
  413: "Content Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  451: "Unavailable For Legal Reasons",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
});

// Honours q-values: problem+json wins only when the caller ranks it above
// zero and at least as high as plain application/json. A bare */* or
// application/json keeps the old shape.
function acceptQuality(accept: string, mediaType: string): number {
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

export function wantsProblemJson(request: Request): boolean {
  const accept = request.headers.get("Accept") || "";
  const problem = acceptQuality(accept, PROBLEM_JSON);
  return problem > 0 && problem >= acceptQuality(accept, "application/json");
}

function addVaryAccept(headers: Headers): void {
  const vary = headers.get("Vary");
  if (!vary) headers.set("Vary", "Accept");
  else if (!vary.split(",").some((part) => part.trim().toLowerCase() === "accept")) headers.set("Vary", `${vary}, Accept`);
}

// Retry-After is delta-seconds or an HTTP-date (RFC 9110 10.2.3). A date is
// turned into whole seconds from now, rounded up; a past date or junk gives
// 0 or null, never a negative delay.
function retryAfterSeconds(headers: Headers, nowMs: number = Date.now()): number | null {
  const value = (headers.get("Retry-After") || "").trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value);
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.ceil((at - nowMs) / 1000));
}

type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Only JSON error responses are touched: successes, HTML, feeds and empty
// bodies pass through as they are.
export async function negotiateApiError(request: Request, response: Response): Promise<Response> {
  if (response.status < 400) return response;
  const type = (response.headers.get("Content-Type") || "").toLowerCase();
  if (!type.startsWith("application/json")) return response;
  const headers = new Headers(response.headers);
  addVaryAccept(headers);
  if (!wantsProblemJson(request)) {
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return new Response(null, { status: response.status, statusText: response.statusText, headers });
  }
  const original: JsonObject = isJsonObject(body) ? body : { value: body };
  const detail = typeof original.error === "string" ? original.error : undefined;
  const retryAfter = retryAfterSeconds(headers);
  const problem: JsonObject = {
    ...original,
    type: "about:blank",
    title: STATUS_TITLES[response.status] ?? "Error",
    status: response.status,
    ...(detail ? { detail } : {}),
    retryable: response.status === 429 || response.status === 503 || retryAfter !== null,
    ...(retryAfter !== null ? { retry_after: retryAfter } : {}),
  };
  headers.set("Content-Type", `${PROBLEM_JSON}; charset=utf-8`);
  headers.delete("Content-Length");
  return new Response(JSON.stringify(problem), { status: response.status, statusText: response.statusText, headers });
}
