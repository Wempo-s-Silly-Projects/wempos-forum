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

// Ready files on your own machine: the same `publish(files, readBody)` as
// api/ready/cloudflare-target.js, writing to a folder, and the answers that
// come from it before the forum itself is asked.
//
// Only the bodies are on disk, each under its hash. Which address has which
// body is in memory and changes in one step, so an address never becomes a
// path on disk. A restart begins with no files at all: what was in the folder
// may have been hidden, or come from before a backup was put back.
import { mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readyHeaders } from "../../api/ready/cloudflare-target.js";

const HASH = /^[0-9a-f]{32}$/;
const PAGE_END = ".html";
// These readers get another version of a page than a browser does
// (api/markdown-pages.js, api/fediverse/core.js), so the forum answers them.
const OTHER_VERSION = /text\/markdown|application\/(?:activity|ld)\+json/i;

const nameOf = (path) => path.replace(/^\//, "");

/** The file name an address stands for, first choice first. */
function namesFor(pathname) {
  let name;
  try {
    name = nameOf(decodeURIComponent(pathname));
  } catch {
    return [];
  }
  if (name === "") return ["index.html"];
  // /posts/12.html and /index aren't addresses of the forum.
  return name.endsWith(PAGE_END) || name === "index" ? [] : [name, name + PAGE_END];
}

function hasCopy(request, etag) {
  const known = request.headers.get("If-None-Match") ?? "";
  return known.split(",").some((one) => one.trim().replace(/^W\//, "") === etag);
}

/** `adminOrigin`: the admin panel's own host, which has no ready files. */
export function readyFolder(folder, adminOrigin = "") {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const adminHost = URL.canParse(adminOrigin) ? new URL(adminOrigin).host : null;
  const pathOf = (hash) => join(folder, hash);
  const stored = new Set();
  let current = new Map();
  let newest = 0;

  function dropUnused() {
    const used = new Set([...current.values()].map(({ hash }) => hash));
    for (const hash of [...stored].filter((one) => !used.has(one))) {
      stored.delete(hash);
      unlinkSync(pathOf(hash));
    }
  }

  return {
    /**
     * Makes `files` the complete set at once. The newest call wins: an older
     * one that is still busy then changes nothing and throws.
     * @param {Map<string, { hash: string, size: number, type: string }>} files
     * @param {(hash: string) => Promise<Uint8Array | null>} readBody
     * @param {{ check?: () => boolean | Promise<boolean> }} [options] false stops it before the change
     */
    async publish(files, readBody, { check } = {}) {
      newest += 1;
      const turn = newest;
      const missing = new Set();
      const next = new Map();
      for (const [path, { hash, size, type }] of files) {
        if (!HASH.test(hash)) throw new TypeError("not the hash of a ready file");
        if (!stored.has(hash) && !missing.has(hash)) {
          const bytes = await readBody(hash);
          if (bytes?.byteLength === size) {
            writeFileSync(pathOf(hash), bytes, { mode: 0o600 });
            stored.add(hash);
          } else missing.add(hash);
        }
        if (!missing.has(hash)) next.set(nameOf(path), { hash, size, type });
      }
      if (check && !(await check())) throw new Error("stopped before the change: the set is out of date");
      if (turn !== newest) throw new Error("a newer set went first");
      // A newer set may have dropped a body this one counted on, but then this
      // one stopped above.
      current = next;
      dropUnused();
      return { missing: [...missing], later: [] };
    },

    /** The ready answer for a request, or null: then the forum makes it. */
    async answer(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      if (OTHER_VERSION.test(request.headers.get("Accept") ?? "")) return null;
      const { host, pathname, search } = new URL(request.url);
      if (host === adminHost) return null;
      // Like the route for "/" on Cloudflare: /?q=, /?settings and old forums' links are the forum's.
      if (pathname === "/" && search) return null;
      const name = namesFor(pathname).find((one) => current.has(one));
      if (!name) return null;
      const { hash, size, type } = current.get(name);
      const headers = readyHeaders(name);
      headers.set("Content-Type", type);
      headers.set("ETag", `"${hash}"`);
      if (hasCopy(request, `"${hash}"`)) return new Response(null, { status: 304, headers });
      headers.set("Content-Length", String(size));
      if (request.method === "HEAD") return new Response(null, { headers });
      const bytes = await readFile(pathOf(hash)).catch(() => null);
      // Taken away while it was being read: not even this visitor gets it.
      return bytes && current.get(name)?.hash === hash ? new Response(bytes, { headers }) : null;
    },
  };
}
