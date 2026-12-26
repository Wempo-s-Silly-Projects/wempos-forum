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

// A locked beta (api/site-lock.js) shows a visitor nothing, and the train gets
// no way around the lock. So this looks at what is left: every answer has to
// be the lock's, the lock page has to be stamped with this build, and the
// files at Cloudflare's edge have to load. Only a target with `mayBeLocked`
// (beta) gets here; on the live site a lock is a failure like any other.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ASSET_CHECKS, pageAssets } from "./checks-assets.ts";
import { VERSION_CHECK } from "./checks-deployment.ts";
import { describe, errorCode, NotChecked, SmokeFailure } from "./http.ts";
import { expectBuild } from "./judge.ts";

/** @typedef {import("./context.ts").Check} Check */
/** @typedef {import("./context.ts").Context} Context */
/** @typedef {import("./http.ts").Reply} Reply */

const PUBLIC = fileURLToPath(new URL("../../../public", import.meta.url));
const WRITTEN_BY_WORKER = new Set(["/emoji.css"]);
const LOCKED = "site_locked";
const LOCK_PAGE = /<meta\s+name="site-lock"\s+content="1">/i;
const LOCK_BUILD = /<meta\s+name="app-build"\s+content="[^"@]*@([^"]*)"/i;
const HTML = { Accept: "text/html" };
const PAGES = ["/signin", "/setup", "/feed.xml", "/sitemap.xml", "/robots.txt", "/llms.txt"];
const APIS = ["/api/session", "/api/setup/status", "/api/version/schema", "/api/search?q=a", "/mcp"];

/** @param {Reply} reply */
export const isLockedApi = (reply) => reply.status === 403 && errorCode(reply) === LOCKED;

/** @param {Reply} reply */
const isLockPage = (reply) => reply.status === 403 && reply.type === "text/html" && LOCK_PAGE.test(reply.text);

/** @param {Context} context @returns {Promise<string>} */
async function version({ client, target }) {
  const reply = await client.ask("/", { headers: HTML });
  if (!isLockPage(reply)) throw new SmokeFailure(`${describe(reply)} (wanted the lock page)`);
  expectBuild(reply, LOCK_BUILD.exec(reply.text)?.[1] ?? "", target.commit, "the lock page is not stamped with this build");
  return "this commit is answering, with its lock page";
}

// All or nothing: one address that answers for real is a hole in the lock.
/** @param {Context} context @returns {Promise<string>} */
async function siteLock({ client, target, salt }) {
  const full = target.depth === "full";
  const pages = ["/", ...(full ? PAGES : [])];
  // A cursor nobody has used, so no cached copy can stand in for the answer.
  const apis = ["/api/version", `/api/posts?before=1_4102444800_${salt}`, ...(full ? APIS : [])];
  const open = [];
  for (const path of pages) {
    const reply = await client.ask(path, { headers: HTML });
    if (!isLockPage(reply)) open.push(describe(reply));
  }
  for (const path of apis) {
    const reply = await client.ask(path);
    if (!isLockedApi(reply)) open.push(describe(reply));
  }
  if (open.length) throw new SmokeFailure(`not locked like the rest: ${open.join(", ")}`);
  return `all ${pages.length + apis.length} addresses answer with the lock`;
}

// The home page names the files to load, and nobody sees it here. This build's
// own copy names the same ones. The few the Worker writes are behind the lock;
// everything else is asked for, also when this checkout has no such file.
/** @param {string} [html] @returns {string} */
export function edgeFilesPage(html = readFileSync(PUBLIC + "/index.html", "utf8")) {
  const { styles, scripts, modules } = pageAssets(html);
  /** @param {string} path */
  const atEdge = (path) => !WRITTEN_BY_WORKER.has(new URL(path, "https://forum.example").pathname);
  return [
    ...styles.filter(atEdge).map((path) => `<link rel="stylesheet" href="${path}">`),
    ...scripts.filter(({ path }) => atEdge(path)).map(({ path, module }) => `<script${module ? ' type="module"' : ""} src="${path}"></script>`),
    ...modules.filter(({ path }) => atEdge(path)).map(({ path }) => `<link rel="modulepreload" href="${path}">`),
  ].join("\n");
}

/** @param {Context} context @returns {Promise<string>} */
async function maintenance({ client }) {
  const seen = client.maintenance();
  if (seen.length) throw new SmokeFailure(`maintenance is on: ${[...new Set(seen)].slice(0, 3).join(", ")}`);
  return "no maintenance page or answer in this run";
}

/** @param {string} name @returns {Check} */
const behindTheLock = (name) => ({ name, light: true, run: async () => { throw new NotChecked("not checked: the site is locked"); } });

// The usual checks, in the usual order, as far as a locked site lets anyone
// look. The names stay the same, so a report still lists every one of them.
/** @param {readonly Check[]} checks @param {Context} context @returns {readonly Check[]} */
export function lockedChecks(checks, context) {
  context.homeHtml = edgeFilesPage();
  return [
    behindTheLock("way in (Anubis)"),
    { ...VERSION_CHECK, run: version },
    { name: "site lock", light: true, run: siteLock },
    ...checks.filter((check) => check.name !== VERSION_CHECK.name).map((check) => (ASSET_CHECKS.includes(check) ? check : { ...behindTheLock(check.name), light: check.light })),
    { name: "maintenance", light: true, run: maintenance },
  ];
}
