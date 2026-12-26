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

// Serves public/ the way Workers Static Assets does for this forum:
// exact file, then name.html, then name/index.html, then (for a page
// navigation) index.html as a single-page-app fallback. ETags come from the
// file's size and time so browsers can revalidate cheaply. The rules in
// public/_headers are applied to every file, as Cloudflare does at the edge.
import { readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
};

interface Found { readonly path: string; readonly size: number; readonly mtimeMs: number }

function parseHeadersFile(root: string): [string, string][] {
  let text: string;
  try {
    text = readFileSync(join(root, "_headers"), "utf8");
  } catch {
    return [];
  }
  const pairs: [string, string][] = [];
  let inAll = false;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { inAll = line.trim() === "/*"; continue; }
    const at = line.indexOf(":");
    if (inAll && at > 0) pairs.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
  }
  return pairs;
}

export interface AssetsBinding {
  fetch(request: Request | string): Promise<Response>;
}

export function makeAssets(root: string): AssetsBinding {
  const base = normalize(root + sep);
  const extraHeaders = parseHeadersFile(root);

  function locate(pathname: string): Found | null {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return null;
    }
    if (decoded.includes("\0")) return null;
    const candidates = decoded.endsWith("/")
      ? [decoded + "index.html"]
      : [decoded, decoded + ".html", decoded + "/index.html"];
    for (const candidate of candidates) {
      const full = normalize(join(base, candidate));
      if (!full.startsWith(base)) return null; // no climbing out of public/
      if (full.endsWith(sep + "_headers")) continue;
      try {
        const info = statSync(full);
        if (info.isFile()) return { path: full, size: info.size, mtimeMs: info.mtimeMs };
      } catch {
        // try the next shape
      }
    }
    return null;
  }

  function respond(request: Request, found: Found, status = 200): Response {
    const etag = `"${found.size.toString(16)}-${Math.floor(found.mtimeMs).toString(16)}"`;
    const headers = new Headers(extraHeaders);
    headers.set("Content-Type", TYPES[extname(found.path).toLowerCase()] || "application/octet-stream");
    headers.set("ETag", etag);
    headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    if (status === 200 && request.headers.get("If-None-Match") === etag) {
      return new Response(null, { status: 304, headers });
    }
    const body = request.method === "HEAD" ? null : readFileSync(found.path);
    headers.set("Content-Length", String(found.size));
    return new Response(body, { status, headers });
  }

  return {
    async fetch(input: Request | string): Promise<Response> {
      const request = typeof input === "string" ? new Request(input) : input;
      const url = new URL(request.url);
      const found = locate(url.pathname);
      if (found) return respond(request, found);
      // single-page-application fallback, like not_found_handling in wrangler.toml
      const shell = locate("/index.html");
      const isFile = /\.[a-z0-9]{1,8}$/i.test(url.pathname);
      if (shell && !isFile) return respond(request, shell);
      return new Response("not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    },
  };
}

// Paths that skip the Worker on Cloudflare (run_worker_first exclusions).
const DIRECT = [/^\/js\//, /^\/locales\//, /^\/icons\//, /^\/img\//, /^\/fonts\//,
  /^\/styles\.css$/, /^\/fun\.css$/, /^\/responsive\.css$/, /^\/og-image\./, /^\/favicon\.ico$/];

export function servedDirectly(pathname: string): boolean {
  return DIRECT.some((pattern) => pattern.test(pathname));
}
