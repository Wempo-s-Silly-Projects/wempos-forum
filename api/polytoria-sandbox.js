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

// The sealed page a ```polytoria block runs in (public/polytoria-sandbox.html).
// It has a policy of its own: no network, no origin, only the script below by
// its hash, blob: workers and WebAssembly. No other page may do any of that.
import { json, securityHeaders } from "./core/http.js";

export const SANDBOX_PATH = "/polytoria-sandbox";
// The sha256 of what's between the page's script tags; tests/polytoria.test.js says when it changed.
export const SANDBOX_SCRIPT_HASH = "sha256-slW57xKIw8XQcoOnC9UoriAcfYU9wLM3CHBVG22K6aM=";

export const SANDBOX_CSP = [
  "default-src 'none'",
  `script-src '${SANDBOX_SCRIPT_HASH}' blob: 'wasm-unsafe-eval'`,
  "worker-src blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
  "sandbox allow-scripts",
].join("; ");

function sealed(body, status, type) {
  const headers = securityHeaders({ "Content-Type": type, "Cache-Control": "no-cache", "X-Robots-Tag": "noindex, nofollow" });
  headers.set("Content-Security-Policy", SANDBOX_CSP);
  headers.set("X-Frame-Options", "SAMEORIGIN");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(body, { status, headers });
}

/** The sealed page, exactly as the file is, or null for any other address. */
export async function polytoriaSandbox(request, env, url) {
  if (url.pathname !== SANDBOX_PATH && url.pathname !== `${SANDBOX_PATH}.html`) return null;
  if (!["GET", "HEAD"].includes(request.method)) return json({ error: "that method isn't supported." }, 405, { Allow: "GET, HEAD" });
  if (!env.ASSETS) return json({ error: "static assets are not configured." }, 503);
  const file = await env.ASSETS.fetch(new Request(new URL(SANDBOX_PATH, url)));
  if (file.status !== 200) {
    await file.body?.cancel();
    return sealed("not found\n", 404, "text/plain; charset=utf-8");
  }
  return sealed(request.method === "HEAD" ? null : file.body, 200, "text/html; charset=utf-8");
}
