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

// Permalinks (Discourse-parity G6): Discourse's admin permalinks, rebuilt for
// this forum (no Discourse code). Staff map an old path (from a site that
// moved here) to a post, a path on this forum or an https link; a visit to
// that old path gets a 301 there. Off by default (the "permalinks" module).
//   - Only paths that are no page here (the router's "not-found") are looked
//     up, so a real page never costs a database read and a permalink can
//     never shadow one.
//   - Loops: a source can't be a page, a path target can't be another
//     permalink's source (and no source can be pointed at by a path target),
//     and the redirect is one hop.
//   - The visitor's query string is kept (target values win on a clash).
// Built against Discourse's advisories:
//   - GHSA-v5jw-rxc6-4cvv: permalinks to restricted resources leaked their
//     slug through the redirect. Post targets go through canViewPost for the
//     visitor; anyone who can't see the post gets the same 404 as an unknown
//     path, and guests on a login-required forum are never redirected.
//   - GHSA-378j-ccw4-4fwh: an open redirect. Link targets are https only,
//     without credentials, and only staff can save one.
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { loginGate } from "./core/login-required.ts";
import { isModuleOn } from "./core/modules.ts";
import { canViewPost } from "./core/visibility.ts";
import { routeForPath } from "../src/client/router.ts";
import { importRedirectLocation, isXenforoPostPath } from "./import/redirects.ts";

export const PERMALINKS_MODULE = "permalinks";
export const PERMALINK_PREFIX = "permalink.";
export const MAX_PERMALINKS = 2000;
export const MAX_PERMALINK_PATH = 300;
export const MAX_PERMALINK_URL = 500;
const ADMIN_PATH = "/api/admin/permalinks";
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const UNSAFE = /[\s\u0000-\u001f\u007f\\]/;
const TARGET_KINDS: readonly unknown[] = ["post", "path", "url"];

export type PermalinkTarget =
  | { kind: "post"; value: number }
  | { kind: "path"; value: string }
  | { kind: "url"; value: string };
export interface PermalinkEntry { from: string; to: PermalinkTarget }

// cleanPath(raw) -> "/a/b" (no trailing slash, no query or fragment), or null.
export function cleanPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let path = raw.trim();
  if (!path || path.length > MAX_PERMALINK_PATH || UNSAFE.test(path) || /[?#]/.test(path)) return null;
  if (!path.startsWith("/")) path = "/" + path;
  if (path.startsWith("//")) return null;
  if (path.length > 1) path = path.replace(/\/+$/, "");
  return path || null;
}

const isPage = (path: string): boolean => routeForPath(path, "").name !== "not-found";
const isReserved = (path: string): boolean => path === "/" || path === "/mcp" || path.startsWith("/api/") || path === "/api";

// cleanSource(raw) -> a path that is no page here, or throws 400.
export function cleanSource(raw: unknown): string {
  const path = cleanPath(raw);
  if (!path) throw new HttpError(400, "send the old path, like /t/old-topic/123 (no ? or # part).");
  if (isReserved(path) || isPage(path)) throw new HttpError(400, "that path is already a page here, so it can't redirect.");
  return path;
}

// cleanLink(raw) -> a normalised https URL without credentials, or null.
export function cleanLink(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > MAX_PERMALINK_URL || UNSAFE.test(raw.trim())) return null;
  let link;
  try { link = new URL(raw.trim()); } catch { return null; }
  if (link.protocol !== "https:" || link.username || link.password || !link.hostname) return null;
  return link.href;
}

// cleanTarget(body) -> { kind: "post" | "path" | "url", value }, or throws 400.
function cleanTarget(body: Record<string, unknown> | null | undefined): PermalinkTarget {
  const kinds = ["postId", "path", "url"].filter((key) => body?.[key] !== undefined && body[key] !== null && body[key] !== "");
  if (kinds.length !== 1) throw new HttpError(400, "pick one place to send people: a post, a path or a link.");
  if (kinds[0] === "postId") {
    const id = body?.postId;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) throw new HttpError(400, "send the post's id as a number.");
    return { kind: "post", value: id };
  }
  if (kinds[0] === "path") {
    const path = cleanPath(body?.path);
    if (!path || path.startsWith("/api/")) throw new HttpError(400, "send a path on this forum, like /boards/general.");
    return { kind: "path", value: path };
  }
  const link = cleanLink(body?.url);
  if (!link) throw new HttpError(400, "links have to start with https:// (no username or password in them).");
  return { kind: "url", value: link };
}

const decode = (value: unknown): PermalinkTarget | null => {
  try {
    const target = JSON.parse(String(value)) as { kind?: unknown } | null;
    return target && TARGET_KINDS.includes(target.kind) ? (target as PermalinkTarget) : null;
  } catch {
    return null;
  }
};

async function readPermalink(env: Env, source: string): Promise<PermalinkTarget | null> {
  const row = await forumDb(env).prepare("SELECT value FROM site_settings WHERE key = ? LIMIT 1")
    .bind(PERMALINK_PREFIX + source).first<{ value: unknown }>();
  return row ? decode(row.value) : null;
}

async function listPermalinks(env: Env): Promise<PermalinkEntry[]> {
  const { results = [] } = await forumDb(env).prepare(
    "SELECT key, value FROM site_settings WHERE substr(key, 1, ?) = ? ORDER BY key LIMIT ?",
  ).bind(PERMALINK_PREFIX.length, PERMALINK_PREFIX, MAX_PERMALINKS).all<{ key: unknown; value: unknown }>();
  return results
    .map((row) => ({ from: String(row.key).slice(PERMALINK_PREFIX.length), to: decode(row.value) }))
    .filter((entry): entry is PermalinkEntry => entry.to !== null);
}

// Loop guard: a path target can't be a source, and a new source can't be
// where an existing path target already points.
function assertNoLoop(existing: readonly PermalinkEntry[], source: string, target: PermalinkTarget): void {
  if (target.kind !== "path") return;
  if (target.value === source) throw new HttpError(400, "a permalink can't point at itself.");
  if (existing.some((entry) => entry.from === target.value)) {
    throw new HttpError(400, "that path is another permalink's old path. point at where it ends up instead.");
  }
}

async function createPermalink(request: Request, env: Env) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "permalinks:" + session.user.id);
  const body = await readJson(request);
  const source = cleanSource(body?.from);
  const target = cleanTarget(body);
  const existing = await listPermalinks(env);
  if (existing.length >= MAX_PERMALINKS) throw new HttpError(400, `that's the most permalinks (${MAX_PERMALINKS}). delete some first.`);
  if (existing.some((entry) => entry.from === source)) throw new HttpError(409, "that old path already has a permalink.");
  if (existing.some((entry) => entry.to.kind === "path" && entry.to.value === source)) {
    throw new HttpError(400, "another permalink already sends people to that path, so it can't redirect again.");
  }
  assertNoLoop(existing, source, target);
  if (target.kind === "post") {
    const post = await forumDb(env).prepare("SELECT id, parent_id FROM posts WHERE id = ? LIMIT 1").bind(target.value).first<{ id: unknown; parent_id: unknown }>();
    if (!post) throw new HttpError(404, ERROR_CODES.thread_not_found);
    if (post.parent_id !== null) throw new HttpError(400, "point at the post itself, not a reply.");
  }
  const result = await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)",
  ).bind(PERMALINK_PREFIX + source, JSON.stringify(target), nowSeconds()).run();
  requireMutationApplied(result);
  return json({ ok: true, permalink: { from: source, to: target } }, 201);
}

async function deletePermalink(request: Request, env: Env, url: URL) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "permalinks:" + session.user.id);
  const source = cleanPath(url.searchParams.get("from") ?? "");
  if (!source) throw new HttpError(400, "send the old path to delete.");
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(PERMALINK_PREFIX + source).run();
  return json({ ok: true });
}

export async function handlePermalinkRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== ADMIN_PATH) return null;
  if (method === "GET") {
    await requireStaff(request, env, false);
    return json({ permalinks: await listPermalinks(env) }, 200, { "Cache-Control": "no-store" });
  }
  if (method === "POST") return createPermalink(request, env);
  if (method === "DELETE") return deletePermalink(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}

// withQuery(target, search) -> target with the visitor's query kept; keys
// the target already sets win.
export function withQuery(target: string, search: string, origin: string): string {
  const merged = new URL(target, origin);
  for (const [key, value] of new URLSearchParams(search)) {
    if (!merged.searchParams.has(key)) merged.searchParams.append(key, value);
  }
  return merged.origin === origin ? merged.pathname + merged.search + merged.hash : merged.href;
}

async function locationFor(request: Request, env: Env, target: PermalinkTarget): Promise<string | null> {
  if (target.kind === "url" || target.kind === "path") return target.value;
  const post = await forumDb(env).prepare(
    "SELECT id, author_id, parent_id, visibility FROM posts WHERE id = ? LIMIT 1",
  ).bind(target.value).first();
  if (!post || post.parent_id !== null) return null;
  const viewer = await readSession(request, env).then((session) => session?.user ?? null, () => null);
  return (await canViewPost(env, post, viewer)) ? "/posts/" + Number(post.id) : null;
}

const moved = (location: string): Response =>
  new Response(null, { status: 301, headers: { Location: location, "Cache-Control": "no-store" } });

// permalinkRedirect(request, env, url) -> a 301, or null to carry on to the
// normal (404) page. Never throws: a broken lookup is just a 404.
// Staff permalinks first (pathname only, needs the module); then old links
// from a community import (api/import/redirects.ts: path + query, on
// whenever the forum has a finished import). The import's query is used up
// by the lookup, so it isn't passed on.
export async function permalinkRedirect(request: Request, env: Env, url: URL) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const source = cleanPath(url.pathname);
  const oldPost = isXenforoPostPath(url.pathname);
  if (!source || isReserved(source) || (isPage(source) && !oldPost)) return null;
  try {
    if (await loginGate(request, env)) return null;
    if (!oldPost && await isModuleOn(env, PERMALINKS_MODULE, request)) {
      const target = await readPermalink(env, source);
      const location = target ? await locationFor(request, env, target) : null;
      if (location) return moved(withQuery(location, url.search, url.origin));
    }
    const imported = await importRedirectLocation(request, env, url);
    return imported ? moved(imported) : null;
  } catch {
    return null;
  }
}
