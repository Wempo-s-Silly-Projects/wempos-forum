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

// Canned replies (Discourse-parity C6; Discourse's discourse-templates
// plugin, formerly discourse-canned-replies), rebuilt for this forum (no
// Discourse code). Staff keep a shared library of saved replies; anyone the
// canned_replies_groups setting allows (staff by default, or every member)
// picks one from the composer toolbar and it goes in at the caret.
// Discourse keeps templates as topics in a private category; every board
// here is public, so replies live in their own staff-only rows instead:
// "canned_reply.<id>" in site_settings holding JSON
// { title, body, uses, createdAt, updatedAt } (like permalinks, no table).
// The usage count only sorts the list (most used first, then by title);
// members never see it. Bodies are plain Markdown text that goes into the
// composer; nothing here is ever rendered as HTML.
// Off by default (the "discourse-templates" module).
import { wroteRow } from "./core/write-result.ts";
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireSignedInRead, requireStaff, requireUser } from "./core/auth.ts";
import { hex, nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { getSetting } from "./core/site-settings.ts";

export const CANNED_REPLIES_MODULE = "discourse-templates";
export const CANNED_REPLY_PREFIX = "canned_reply.";
export const CANNED_REPLIES_GROUPS = Object.freeze(["staff", "members"]);
export const MAX_CANNED_REPLIES = 200;
export const MAX_CANNED_TITLE = 100;
export const MAX_CANNED_BODY = 5000;
const LIST_PATH = "/api/canned-replies";
const USE_PATH = /^\/api\/canned-replies\/([a-f0-9]{12})\/use$/;
const ADMIN_PATH = "/api/admin/canned-replies";
const ID = /^[a-f0-9]{12}$/;
const NO_STORE = { "Cache-Control": "no-store" };

type Viewer = { id: number | string; role?: string | null } | null | undefined;
type StoredReply = { title: string; body: string; uses?: unknown; createdAt?: number; updatedAt?: number };
type CannedReply = { id: string; title: string; body: string; uses: number; createdAt?: number | undefined; updatedAt?: number | undefined };
type ReplyRow = { key: string; value: string };

const isStaff = (user: Viewer): boolean => user?.role === "owner" || user?.role === "admin";

// cleanTitle / cleanBody -> the stored text, or "" when nothing usable is
// left. Control characters go (newlines and tabs stay in a body).
export function cleanTitle(raw: unknown): string {
  return String(raw ?? "").replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim().slice(0, MAX_CANNED_TITLE);
}

export function cleanBody(raw: unknown): string {
  const body = String(raw ?? "").replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n\t]/gu, "");
  return body.trim() ? body.replace(/^\n+|\s+$/g, "") : "";
}

const decode = (value: unknown): StoredReply | null => {
  try {
    const data = JSON.parse(String(value));
    return data && typeof data.title === "string" && typeof data.body === "string" ? data : null;
  } catch {
    return null;
  }
};

const byUse = (a: CannedReply, b: CannedReply): number => (b.uses - a.uses) || a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id);

async function listReplies(env: Env): Promise<CannedReply[]> {
  const { results = [] } = await forumDb(env).prepare(
    "SELECT key, value FROM site_settings WHERE substr(key, 1, ?) = ? ORDER BY key LIMIT ?",
  ).bind(CANNED_REPLY_PREFIX.length, CANNED_REPLY_PREFIX, MAX_CANNED_REPLIES).all<ReplyRow>();
  return results
    .map((row) => ({ id: String(row.key).slice(CANNED_REPLY_PREFIX.length), data: decode(row.value) }))
    .filter((reply): reply is { id: string; data: StoredReply } => reply.data !== null && ID.test(reply.id))
    .map((reply): CannedReply => ({ id: reply.id, title: reply.data.title, body: reply.data.body,
      uses: Math.max(0, Number(reply.data.uses) || 0), createdAt: reply.data.createdAt, updatedAt: reply.data.updatedAt }))
    .sort(byUse);
}

const iso = (seconds: number | undefined): string | null => (seconds ? new Date(Number(seconds) * 1000).toISOString() : null);
const memberShape = (reply: CannedReply) => ({ id: reply.id, title: reply.title, body: reply.body });
const staffShape = (reply: CannedReply) => ({ ...memberShape(reply), uses: reply.uses, createdAt: iso(reply.createdAt), updatedAt: iso(reply.updatedAt) });

// canUseCannedReplies(env, user, request): the module is on and the viewer
// is staff, or canned_replies_groups lets every signed-in member in.
export async function canUseCannedReplies(env: Env, user: Viewer, request: Request | null = null): Promise<boolean> {
  if (!user || !(await isModuleOn(env, CANNED_REPLIES_MODULE))) return false;
  if (isStaff(user)) return true;
  return (await getSetting(env, "canned_replies_groups", request)) === "members";
}

async function requireAllowed(request: Request, env: Env, session: { user: Viewer }): Promise<void> {
  if (!(await isModuleOn(env, CANNED_REPLIES_MODULE))) throw new HttpError(404, ERROR_CODES.not_found);
  if (!(await canUseCannedReplies(env, session.user, request))) throw new HttpError(403, "canned replies are for admins here.");
}

// The auth helpers throw before handing back a session without a user;
// this just tells the type checker so.
function userOf(session: { user: Viewer }): { id: number | string; role?: string | null } {
  if (!session.user) throw new HttpError(401, ERROR_CODES.sign_in_required);
  return session.user;
}

async function staffWrite(request: Request, env: Env): Promise<void> {
  const user = userOf(await requireStaff(request, env));
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", "canned-replies:" + user.id);
}

function readReply(body: { title?: unknown; body?: unknown } | null | undefined): { title: string; body: string } {
  const title = cleanTitle(body?.title);
  const text = cleanBody(body?.body);
  if (!title) throw new HttpError(400, "give the reply a title.");
  if (!text) throw new HttpError(400, "the reply needs some text.");
  if (text.length > MAX_CANNED_BODY) throw new HttpError(400, `that's too long (${MAX_CANNED_BODY} characters max).`);
  return { title, body: text };
}

async function createReply(request: Request, env: Env): Promise<Response> {
  await staffWrite(request, env);
  const fields = readReply(await readJson(request));
  const existing = await listReplies(env);
  if (existing.length >= MAX_CANNED_REPLIES) throw new HttpError(400, `that's the most canned replies (${MAX_CANNED_REPLIES}). delete some first.`);
  const now = nowSeconds();
  const id = hex(crypto.getRandomValues(new Uint8Array(6)));
  const data = { ...fields, uses: 0, createdAt: now, updatedAt: now };
  const result = await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)",
  ).bind(CANNED_REPLY_PREFIX + id, JSON.stringify(data), now).run();
  requireMutationApplied(result);
  return json({ ok: true, reply: staffShape({ id, ...data }) }, 201);
}

function idFrom(url: URL): string {
  const id = String(url.searchParams.get("id") ?? "");
  if (!ID.test(id)) throw new HttpError(400, "send the reply's id.");
  return id;
}

async function updateReply(request: Request, env: Env, url: URL): Promise<Response> {
  await staffWrite(request, env);
  const id = idFrom(url);
  const fields = readReply(await readJson(request));
  const row = await forumDb(env).prepare("SELECT value FROM site_settings WHERE key = ? LIMIT 1").bind(CANNED_REPLY_PREFIX + id).first<{ value: string }>();
  const old = row ? decode(row.value) : null;
  if (!old) throw new HttpError(404, "that reply is gone.");
  const now = nowSeconds();
  const data = { ...old, ...fields, updatedAt: now };
  const result = await forumDb(env).prepare("UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ?")
    .bind(JSON.stringify(data), now, CANNED_REPLY_PREFIX + id).run();
  requireMutationApplied(result);
  return json({ ok: true, reply: staffShape({ id, ...data, uses: Math.max(0, Number(data.uses) || 0) }) });
}

async function deleteReply(request: Request, env: Env, url: URL): Promise<Response> {
  await staffWrite(request, env);
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(CANNED_REPLY_PREFIX + idFrom(url)).run();
  return json({ ok: true });
}

// A pick bumps the reply's count (atomically, in SQL), so the most used
// float to the top. Best-effort from the client; never shown to members.
async function useReply(request: Request, env: Env, id: string): Promise<Response> {
  const session = await requireUser(request, env);
  const user = userOf(session);
  await assertNotBanned(env, user.id);
  await requireAllowed(request, env, session);
  await rateLimit(request, env, "write", "canned-replies-use:" + user.id);
  const result = await forumDb(env).prepare(
    "UPDATE site_settings SET value = json_set(value, '$.uses', COALESCE(json_extract(value, '$.uses'), 0) + 1) " +
    "WHERE key = ? AND json_valid(value)",
  ).bind(CANNED_REPLY_PREFIX + id).run();
  if (!wroteRow(result)) throw new HttpError(404, "that reply is gone.");
  return json({ ok: true });
}

export async function handleCannedReplyRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (path === LIST_PATH) {
    if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
    const session = await requireSignedInRead(request, env);
    await requireAllowed(request, env, session);
    const replies = await listReplies(env);
    return json({ replies: replies.map(memberShape), canManage: isStaff(session.user) }, 200, NO_STORE);
  }
  const use = USE_PATH.exec(path);
  if (use) {
    if (method !== "POST") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return useReply(request, env, String(use[1]));
  }
  if (path !== ADMIN_PATH) return null;
  if (method === "GET") {
    await requireStaff(request, env, false);
    return json({ replies: (await listReplies(env)).map(staffShape) }, 200, NO_STORE);
  }
  if (method === "POST") return createReply(request, env);
  if (method === "PUT") return updateReply(request, env, url);
  if (method === "DELETE") return deleteReply(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
