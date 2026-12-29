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

// GET /cdn-copy/npm/<package>@<version>/<file>: the way round a blocked
// cdn.jsdelivr.net (ad blockers, school and work networks). When a browser
// can't get a library there, the service worker (public/sw.js) asks here.
//
// Only the exact files the page itself lists, only when their bytes match the
// listed hash, and nothing about the visitor is passed on. Cloudflare and the
// browser keep the answer, so a visitor asks once per file.
import { vendorPins } from "../public/js/core/vendor.js";
import { securityHeaders } from "./core/http.js";

const PREFIX = "/cdn-copy/npm/";
const JSDELIVR = "https://cdn.jsdelivr.net/npm/";
const EDGE_SECONDS = 30 * 24 * 60 * 60;
const SCRIPT = "text/javascript; charset=utf-8";
const TYPES = { js: SCRIPT, mjs: SCRIPT, css: "text/css; charset=utf-8" };

// The list only changes with a deploy, and that starts new isolates.
let listed = null;
async function hashOf(url, env) {
  listed ??= env.ASSETS.fetch(new Request("https://assets.local/index.html")).then((page) => page.text())
    .then((html) => new Map([...vendorPins(html).values()].map((pin) => [pin.url, pin.integrity])));
  listed.catch(() => { listed = null; });
  return (await listed).get(url);
}

async function sha384(body) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-384", body));
  return "sha384-" + btoa(String.fromCharCode(...digest));
}

const refuse = (status, text) => new Response(`${text}\n`, {
  status, headers: securityHeaders({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }),
});

export async function handleCdnCopy(request, env, { pathname }) {
  if (!pathname.startsWith(PREFIX)) return null;
  if (request.method !== "GET") return refuse(405, "Only GET works here.");
  const file = JSDELIVR + pathname.slice(PREFIX.length);
  try {
    const integrity = await hashOf(file, env);
    if (!integrity) return refuse(404, "Not one of the forum's libraries.");
    const reply = await fetch(file, { cf: { cacheEverything: true, cacheTtl: EDGE_SECONDS } });
    if (!reply.ok) throw new Error(`jsDelivr answered ${reply.status}`);
    const body = await reply.arrayBuffer();
    if (await sha384(body) !== integrity) throw new Error("the bytes don't match the hash");
    return new Response(body, { headers: securityHeaders({
      "Content-Type": TYPES[file.split(".").at(-1)] ?? "application/octet-stream", "Cache-Control": "public, max-age=31536000, immutable",
    }) });
  } catch (error) {
    console.error("a library copy failed:", file, error instanceof Error ? error.message : "unknown");
    return refuse(502, "Couldn't get that library right now. Try again in a bit.");
  }
}
