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

// Old addresses (module permalinks). Staff point a path from the site they
// moved from at a post, another path here or an https link, and a visit to it
// gets a 301.
//
//   GET    /api/admin/permalinks          { permalinks: [{ from, to: { kind, value } }] }
//   POST   /api/admin/permalinks          { from, and one of postId, path, url }
//   DELETE /api/admin/permalinks?from=
//
// Each is a site_settings row, "permalink.<old path>" = { kind, value }. Only
// addresses that are no page here can be one, one hop is all it ever takes,
// and somebody who can't see the post it leads to gets the plain 404.
import { requireStaff } from "./core/auth.js";
import { db, nowSeconds, parsedRow, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, readJson } from "./core/http.js";
import { loginGate } from "./core/login-required.js";
import { isModuleOn } from "./core/modules.js";
import { isPostId, isReply } from "./core/post-access.js";
import { viewerOrGuest } from "./core/profile-gate.js";
import { viewableBySql } from "./core/visibility.js";
import { startStaffWrite } from "./core/writers.js";
import { isXenforoPostPath } from "../public/js/shared/old-paths.js";
import { oldLinkLocation } from "./import/old-links.js";
import { pageAt } from "../public/js/shared/routes.js";

const PREFIX = "permalink.";
const MOST_PERMALINKS = 2000;
const MAX_PATH_CHARS = 300;
const MAX_LINK_CHARS = 500;
const UNSAFE = /[\s\p{Cc}\\]/u;
const KINDS = Object.freeze(["post", "path", "url"]);

const TAKEN = "that old path already has a permalink.";

const IS_PERMALINK = `substr(key, 1, ${PREFIX.length}) = '${PREFIX}'`;
const LEADS_TO_SQL = "CASE WHEN json_valid(value) AND json_extract(value, '$.kind') = 'path' THEN json_extract(value, '$.value') END";

/** "/a/b", with a slash in front and none at the end, or null when it isn't a path. */
function cleanPath(raw) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.length > MAX_PATH_CHARS || UNSAFE.test(text) || /[?#]/.test(text)) return null;
  const path = text.startsWith("/") ? text : "/" + text;
  if (path.startsWith("//")) return null;
  return path.replace(/\/+$/, "") || "/";
}

const isTaken = (path) => ["/", "/mcp", "/api"].includes(path) || path.startsWith("/api/") || pageAt(path).name !== "not-found";

function readSource(raw) {
  const path = cleanPath(raw);
  if (!path) throw new HttpError(400, "send the old path, like /t/old-topic/123 (no ? or # part).");
  if (isTaken(path)) throw new HttpError(400, "that path is already a page here, so it can't redirect.");
  return path;
}

function cleanLink(raw) {
  if (typeof raw !== "string" || raw.length > MAX_LINK_CHARS || UNSAFE.test(raw.trim()) || !URL.canParse(raw.trim())) return null;
  const link = new URL(raw.trim());
  return link.protocol === "https:" && !link.username && !link.password ? link.href : null;
}

const TARGETS = Object.freeze({
  postId: { kind: "post", clean: (id) => (isPostId(id) ? id : null), refusal: "send the post's id as a number." },
  path: {
    kind: "path",
    clean: (raw) => {
      const path = cleanPath(raw);
      return path?.startsWith("/api/") ? null : path;
    },
    refusal: "send a path on this forum, like /c/general.",
  },
  url: { kind: "url", clean: cleanLink, refusal: "links have to start with https:// (no username or password in them)." },
});

function readTarget(sent) {
  const given = Object.keys(TARGETS).filter((name) => ![undefined, null, ""].includes(sent[name]));
  if (given.length !== 1) throw new HttpError(400, "pick one place to send people: a post, a path or a link.");
  const { kind, clean, refusal } = TARGETS[given[0]];
  const value = clean(sent[given[0]]);
  if (!value) throw new HttpError(400, refusal);
  return { kind, value };
}

/** What a row says, or null when it can't be read. */
function readStored(row) {
  const { kind, value } = parsedRow(row);
  return KINDS.includes(kind) ? { kind, value } : null;
}

async function list(request, env) {
  await requireStaff(request, env, false);
  const stored = await rows(db(env).prepare(`SELECT key, value FROM site_settings WHERE ${IS_PERMALINK} ORDER BY key LIMIT ${MOST_PERMALINKS}`));
  return json({
    permalinks: stored.map(({ key, value }) => ({ from: key.slice(PREFIX.length), to: readStored(value) })).filter(({ to }) => to),
  });
}

/** Refuses a clash with the saved ones, so no visit ever takes two hops. */
async function assertFits(env, from, to) {
  const leadsTo = to.kind === "path" ? to.value : null;
  const saved = await db(env).prepare(
    `SELECT COUNT(*) AS total, SUM(key = ?1) AS taken, SUM(${LEADS_TO_SQL} = ?2) AS led_to, SUM(key = ?3) AS chained FROM site_settings WHERE ${IS_PERMALINK}`,
  ).bind(PREFIX + from, from, leadsTo === null ? null : PREFIX + leadsTo).first();
  if (Number(saved.total) >= MOST_PERMALINKS) throw new HttpError(400, `that's the most permalinks (${MOST_PERMALINKS}). delete some first.`);
  if (Number(saved.taken) > 0) throw new HttpError(409, TAKEN);
  if (Number(saved.led_to) > 0) throw new HttpError(400, "another permalink already sends people to that path, so it can't redirect again.");
  if (leadsTo === from) throw new HttpError(400, "a permalink can't point at itself.");
  if (Number(saved.chained) > 0) throw new HttpError(400, "that path is another permalink's old path. point at where it ends up instead.");
}

async function assertIsPost(env, id) {
  const post = await db(env).prepare("SELECT parent_id FROM posts WHERE id = ?").bind(id).first();
  if (!post) fail(404, "thread_not_found");
  if (isReply(post)) throw new HttpError(400, "point at the post itself, not a reply.");
}

async function create(request, env) {
  await startStaffWrite(request, env, "permalinks:");
  const sent = await readJson(request);
  const from = readSource(sent.from);
  const to = readTarget(sent);
  await assertFits(env, from, to);
  if (to.kind === "post") await assertIsPost(env, to.value);
  // Checked again while writing, for one that is added at the same moment.
  const saved = await db(env).prepare(
    `INSERT INTO site_settings (key, value, updated_at) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM site_settings WHERE ${IS_PERMALINK}) < ${MOST_PERMALINKS} ` +
      `AND NOT EXISTS (SELECT 1 FROM site_settings WHERE ${IS_PERMALINK} AND (${LEADS_TO_SQL} = ?4 OR key = ?5)) ON CONFLICT(key) DO NOTHING`,
  ).bind(PREFIX + from, JSON.stringify(to), nowSeconds(), from, to.kind === "path" ? PREFIX + to.value : null).run();
  if (!wroteRow(saved)) {
    await assertFits(env, from, to);
    throw new HttpError(409, TAKEN);
  }
  return json({ ok: true, permalink: { from, to } }, 201);
}

async function remove(request, env, url) {
  await startStaffWrite(request, env, "permalinks:");
  const from = cleanPath(url.searchParams.get("from"));
  if (!from) throw new HttpError(400, "send the old path to delete.");
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(PREFIX + from).run();
  return json({ ok: true });
}

const METHODS = Object.freeze({ GET: list, POST: create, DELETE: remove });

export function handlePermalinkRoutes(request, env, url, path, method) {
  if (path !== "/api/admin/permalinks") return null;
  return (METHODS[method] ?? fail(405, "method_not_supported"))(request, env, url);
}

// ---- the visit ------------------------------------------------------------------

/** The target with the visitor's own query added; what the target sets itself wins. */
function withQuery(target, { search, origin }) {
  const there = new URL(target, origin);
  for (const [name, value] of new URLSearchParams(search)) {
    if (!there.searchParams.has(name)) there.searchParams.append(name, value);
  }
  return there.origin === origin ? there.pathname + there.search + there.hash : there.href;
}

const POST_IT_LEADS_TO_SQL = "CASE WHEN json_valid(s.value) AND json_extract(s.value, '$.kind') = 'post' THEN json_extract(s.value, '$.value') END";

async function permalinkLocation(request, env, from, url, viewer) {
  if (!(await isModuleOn(env, "permalinks", request))) return null;
  // The post is asked for in the same go, so one they can't see takes no more
  // work than an address that has no permalink.
  const viewable = viewableBySql("p", viewer);
  const saved = await db(env).prepare(
    `SELECT s.value, (SELECT p.id FROM posts p WHERE p.id = ${POST_IT_LEADS_TO_SQL} AND p.parent_id IS NULL AND ${viewable.sql}) AS post_id FROM site_settings s WHERE s.key = ?`,
  ).bind(...viewable.binds, PREFIX + from).first();
  const target = saved && readStored(saved.value);
  if (!target) return null;
  if (target.kind !== "post") return withQuery(target.value, url);
  return saved.post_id === null ? null : withQuery(`/posts/${saved.post_id}`, url);
}

// What our own front page keeps in the query, and what old forums at the root of
// a domain kept there: WordPress' /?p=12, SMF's /?topic=12.0, Invision's /?showtopic=12.
const OUR_FRONT = ["q", "settings", "view", "since", "sort"];
const OLD_FRONT = /[?&;](?:p|page_id|post_type|topic|board|msg|action|showtopic|showforum|showuser|act|app|threadID|boardID|postID)=|^\?\/?[a-z]+\/\d/;

/** Our front page, asked for the way an old forum's topic was. */
export const isOldFront = ({ pathname, search, searchParams }) => pathname === "/" && OLD_FRONT.test(search) && !OUR_FRONT.some((name) => searchParams.has(name));

/**
 * Call this for an address that is no page and no file, or isOldFront. What staff saved goes
 * first, then the links of an imported forum. A 301, or null to show
 * the 404. It never throws: a lookup that breaks is a 404 too.
 */
export async function permalinkRedirect(request, env, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const from = cleanPath(url.pathname);
  const isOldPost = isXenforoPostPath(url.pathname) || isOldFront(url);
  if (!from || (isTaken(from) && !isOldPost)) return null;
  try {
    if (await loginGate(request, env)) return null;
    const viewer = await viewerOrGuest(request, env);
    const location = (isOldPost ? null : await permalinkLocation(request, env, from, url, viewer)) ?? await oldLinkLocation(env, url, viewer);
    return location ? new Response(null, { status: 301, headers: { Location: location, "Cache-Control": "no-store" } }) : null;
  } catch (error) {
    console.error("permalink lookup failed:", error instanceof Error ? error.name : "unknown");
    return null;
  }
}
