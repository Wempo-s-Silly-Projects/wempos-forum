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

// Serves public/ the way Cloudflare's static assets do for this forum: the
// exact file, then name.html, then name/index.html, and the app's page for any
// other address that doesn't look like a file. The "/*" rules in
// public/_headers go on everything.
import { readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { textIfThere } from "./config.js";

const HEADERS_FILE = "_headers";
const UTF8 = "; charset=utf-8";
const TYPES = Object.freeze({
  ".html": "text/html" + UTF8, ".css": "text/css" + UTF8, ".js": "text/javascript" + UTF8, ".mjs": "text/javascript" + UTF8,
  ".json": "application/json" + UTF8, ".map": "application/json" + UTF8, ".webmanifest": "application/manifest+json",
  ".txt": "text/plain" + UTF8, ".md": "text/markdown" + UTF8, ".xml": "application/xml" + UTF8,
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".wasm": "application/wasm",
});

// What wrangler.toml keeps away from the Worker (run_worker_first).
const DIRECT = /^\/(?:(?:js|locales|icons|img|fonts|translate|polytoria)\/|(?:styles|fun|responsive)\.css$|og-image\.|favicon\.ico$|manifest\.webmanifest$|sw\.js$)/;

/** Is this one of the paths that are served without asking the forum? */
export const servedDirectly = (pathname) => DIRECT.test(pathname);

function headersForEverything(root) {
  const lines = (textIfThere(join(root, HEADERS_FILE)) ?? "").split("\n").filter((line) => line.trim() && !line.trim().startsWith("#"));
  const start = lines.findIndex((line) => line.trim() === "/*");
  if (start < 0) return [];
  const rules = lines.slice(start + 1);
  const end = rules.findIndex((line) => !/^\s/.test(line));
  return (end < 0 ? rules : rules.slice(0, end))
    .filter((line) => line.indexOf(":") > 0)
    .map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]);
}

function decoded(pathname) {
  try {
    const path = decodeURIComponent(pathname);
    return path.includes("\0") ? null : path;
  } catch {
    return null;
  }
}

// null for anything that can't be looked at, such as a name that is too long
// or a "folder" that is really a file.
function fileInfo(path) {
  try {
    const info = statSync(path);
    return info.isFile() ? info : null;
  } catch {
    return null;
  }
}

export function makeAssets(root) {
  const base = normalize(root + sep);
  const extraHeaders = headersForEverything(root);

  function find(pathname) {
    const path = decoded(pathname);
    if (path === null) return null;
    const shapes = path.endsWith("/") ? [path + "index.html"] : [path, path + ".html", path + "/index.html"];
    for (const full of shapes.map((shape) => normalize(join(base, shape)))) {
      // Never outside public/.
      if (!full.startsWith(base)) return null;
      const info = full.endsWith(sep + HEADERS_FILE) ? null : fileInfo(full);
      if (info) return { full, size: info.size, changed: Math.floor(info.mtimeMs) };
    }
    return null;
  }

  function answer(request, { full, size, changed }) {
    const etag = `"${size.toString(16)}-${changed.toString(16)}"`;
    const headers = new Headers(extraHeaders);
    headers.set("Content-Type", TYPES[extname(full).toLowerCase()] ?? "application/octet-stream");
    headers.set("ETag", etag);
    headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
    headers.set("Content-Length", String(size));
    return new Response(request.method === "HEAD" ? null : readFileSync(full), { headers });
  }

  return {
    async fetch(input) {
      const request = input instanceof Request ? input : new Request(input);
      const { pathname } = new URL(request.url);
      const looksLikeFile = /\.[a-z0-9]{1,8}$/i.test(pathname);
      const file = find(pathname) ?? (looksLikeFile ? null : find("/index.html"));
      return file ? answer(request, file) : new Response("not found", { status: 404, headers: { "Content-Type": "text/plain" + UTF8 } });
    },
  };
}
