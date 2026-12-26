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

// Community emoji (owner ask, 2026-12-18): members upload a small picture
// under a :name: shortcode, an admin approves it on the desk's media page,
// then anyone can use it in posts, replies and chat. Shaped like the GIF
// library (api/gifs.ts): magic-byte sniffing, metadata stripping, the
// image-upload limiter, pending bytes visible only to the uploader and
// admins, admins skip their own queue. Emoji are tiny, so the bytes sit in
// the row (no chunks, no R2). PNG, WebP and GIF only: no SVG, ever, so there
// is no markup to sanitise.
import { rowStatements } from "./core/statements.ts";
import { optionalStatementReason } from "./statements.ts";
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertCanPublish, assertNotBanned, readSession, requireStaff, requireUser } from "./core/auth.ts";
import { assertNotKidAccount } from "./core/kid-limits.ts";
import { isAdminOrOwner } from "./core/roles.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, isMultipartRequest, json, rateLimit, readLimitedBody } from "./core/http.ts";
import {
  blobToUint8Array, cachedImageResponse, createAvatarVersion, imageResponse, inspectImageUpload,
} from "./core/images.ts";
import { shortcodeSrc } from "../src/client/twemoji-flags.ts";
import { isNciiBlockedHash } from "./core/blocked-pictures.ts";
import { wroteRow } from "./core/write-result.ts";

export const MAX_EMOJI_BYTES = 128 * 1024;
export const MAX_EMOJI_SIDE = 256;
export const MAX_PENDING_PER_MEMBER = 5;
// Keeps GET /api/emoji (read on every visit, cached) small and bounded.
export const MAX_COMMUNITY_EMOJI = 1000;
export const EMOJI_NAME = /^[a-z0-9_]{2,32}$/;
const EMOJI_MIMES: ReadonlySet<string> = new Set(["image/png", "image/webp", "image/gif"]);

const IMAGE_ROUTE = /^\/api\/emoji\/i\/(\d{1,12})$/;
const ITEM_ROUTE = /^\/api\/emoji\/(\d{1,12})$/;
const ADMIN_ROUTE = /^\/api\/admin\/emoji\/(\d{1,12})\/(approve|reject)$/;

const NOT_FOUND = "couldn't find that emoji.";

export const emojiImagePath = (id: unknown, version: unknown): string =>
  `/api/emoji/i/${String(id)}?v=${encodeURIComponent(String(version))}`;

// A name is usable when it is well formed and is not one of the forum's own
// shortcodes (built-in pictures always win in markdown, so a clash would
// never show anyway).
export function emojiNameProblem(name: unknown): string | null {
  if (typeof name !== "string" || !EMOJI_NAME.test(name)) {
    return "emoji names use 2 to 32 lowercase letters, numbers or underscores.";
  }
  if (shortcodeSrc(name)) return "that emoji name is already taken.";
  return null;
}

export async function handleCommunityEmojiRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (!path.startsWith("/api/emoji") && !path.startsWith("/api/admin/emoji")) return null;
  if (path === "/api/emoji" && method === "GET") return listApproved(env);
  if (path === "/api/emoji" && method === "POST") return upload(request, env);
  if (path === "/api/emoji/mine" && method === "GET") return listMine(request, env);
  const image = path.match(IMAGE_ROUTE);
  if (image) {
    if (method !== "GET") throw new HttpError(405, "that method isn't supported.");
    return serveImage(request, env, Number(image[1]));
  }
  const item = path.match(ITEM_ROUTE);
  if (item) {
    if (method !== "DELETE") throw new HttpError(405, "that method isn't supported.");
    return remove(request, env, Number(item[1]));
  }
  if (path === "/api/admin/emoji" && method === "GET") return listPending(request, env);
  const admin = path.match(ADMIN_ROUTE);
  if (admin) {
    if (method !== "POST") throw new HttpError(405, "that method isn't supported.");
    return decide(request, env, Number(admin[1]), admin[2] === "approve");
  }
  void url;
  return null;
}

// Everyone (guests too) reads the approved set: name -> versioned image URL.
// No bytes here; the browser keeps a copy for a few minutes.
async function listApproved(env: Env) {
  const result = await forumDb(env).prepare(
    "SELECT id, name, version FROM community_emoji WHERE status = 'approved' ORDER BY name LIMIT ?",
  ).bind(MAX_COMMUNITY_EMOJI).all();
  const response = json({
    emoji: (result.results || []).map((row) => ({ name: row.name, url: emojiImagePath(row.id, row.version) })),
  });
  response.headers.set("Cache-Control", "public, max-age=300");
  return response;
}

async function listMine(request: Request, env: Env) {
  const session = await readSession(request, env);
  if (!session?.user) throw new HttpError(401, "sign in to do that!");
  const result = await forumDb(env).prepare(
    "SELECT id, name, status, version, created_at FROM community_emoji WHERE uploader_id = ? " +
    "ORDER BY created_at DESC LIMIT 200",
  ).bind(session.user.id).all();
  return json({
    emoji: (result.results || []).map((row) => ({
      id: row.id, name: row.name, status: row.status, url: emojiImagePath(row.id, row.version),
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
    })),
  });
}

// Approved: public, immutable (the URL carries the version), edge-cached so
// D1 hands over the bytes once per data centre. Pending: the uploader and
// admins only, never cached publicly. Anything else is the shared 404.
async function serveImage(request: Request, env: Env, id: number) {
  const db = forumDb(env);
  const row = await db.prepare(
    "SELECT id, status, uploader_id, mime, version FROM community_emoji WHERE id = ? " +
      "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = community_emoji.hash) LIMIT 1",
  ).bind(id).first();
  if (!row) throw new HttpError(404, NOT_FOUND);
  if (row.status === "approved") {
    const served = await cachedImageResponse(request, `/api/emoji/i/${id}?v=${encodeURIComponent(String(row.version))}`,
      async () => imageResponse(await emojiBytes(db, id), row.mime, "public, max-age=31536000, immutable"));
    if (served) return served;
    throw new HttpError(404, NOT_FOUND);
  }
  const session = await readSession(request, env);
  const viewer = session?.user;
  if (viewer && (Number(viewer.id) === Number(row.uploader_id) || isAdminOrOwner(viewer.role))) {
    const response = imageResponse(await emojiBytes(db, id), row.mime, "private, max-age=300");
    if (response) return response;
  }
  throw new HttpError(404, NOT_FOUND);
}

async function emojiBytes(db: ForumDb, id: number): Promise<Uint8Array> {
  const row = await db.prepare("SELECT data FROM community_emoji WHERE id = ? LIMIT 1").bind(id).first();
  return row ? blobToUint8Array(row.data) : new Uint8Array();
}

async function readUpload(request: Request): Promise<{ name: unknown; bytes: Uint8Array }> {
  if (!isMultipartRequest(request)) throw new HttpError(400, "couldn't read that upload.");
  const raw = await readLimitedBody(request, MAX_EMOJI_BYTES + 16 * 1024);
  let form: FormData;
  try {
    const headers = new Headers(request.headers);
    headers.delete("Content-Length");
    form = await new Request(request.url, { method: "POST", headers, body: raw }).formData();
  } catch {
    throw new HttpError(400, "couldn't read that upload.");
  }
  const file = form.get("image");
  if (!file || typeof file === "string") throw new HttpError(400, "couldn't read that upload.");
  return { name: form.get("name"), bytes: new Uint8Array(await file.arrayBuffer()) };
}

async function upload(request: Request, env: Env) {
  const session = await requireUser(request, env);
  await assertCanPublish(env, session.user.id);
  await assertNotKidAccount(env, session.user.id);
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "image-upload", String(session.user.id));
  const { name: rawName, bytes } = await readUpload(request);
  const name = typeof rawName === "string" ? rawName.trim().toLowerCase().replace(/^:|:$/g, "") : rawName;
  const nameProblem = emojiNameProblem(name);
  if (nameProblem) throw new HttpError(400, nameProblem);
  if (bytes.length > MAX_EMOJI_BYTES) throw new HttpError(413, "emoji have to be 128 KiB or smaller.");
  const inspected = await inspectImageUpload(bytes);
  if (!inspected || !EMOJI_MIMES.has(inspected.mime)) {
    throw new HttpError(400, "emoji have to be PNG, WebP or GIF images.");
  }
  if (!inspected.width || !inspected.height || inspected.width > MAX_EMOJI_SIDE || inspected.height > MAX_EMOJI_SIDE) {
    throw new HttpError(400, "emoji can be at most 256 by 256 pixels.");
  }
  const db = forumDb(env);
  const autoApprove = isAdminOrOwner(session.user.role);
  if (!autoApprove) {
    const pending = await db.prepare(
      "SELECT COUNT(*) AS n FROM community_emoji WHERE uploader_id = ? AND status = 'pending'",
    ).bind(session.user.id).first();
    if (Number(pending?.n) >= MAX_PENDING_PER_MEMBER) {
      throw new HttpError(429, "you've got 5 emoji waiting for review already. hang tight!");
    }
  }
  const total = await db.prepare("SELECT COUNT(*) AS n FROM community_emoji").first();
  if (Number(total?.n) >= MAX_COMMUNITY_EMOJI) throw new HttpError(409, "the forum's emoji list is full right now.");
  const hash = bytesToHex(await crypto.subtle.digest("SHA-256", inspected.bytes));
  if (await isNciiBlockedHash(db, hash)) throw new HttpError(400, "this image can't be posted here.");
  const now = nowSeconds();
  const status = autoApprove ? "approved" : "pending";
  let inserted;
  try {
    inserted = await db.prepare(
      "INSERT INTO community_emoji (name, uploader_id, mime, data, hash, status, version, created_at, decided_by, decided_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, version",
    ).bind(
      name, session.user.id, inspected.mime, inspected.bytes, hash, status, createAvatarVersion(), now,
      autoApprove ? session.user.id : null, autoApprove ? now : null,
    ).first();
  } catch (error) {
    if (/UNIQUE/i.test(String(error))) throw new HttpError(409, "that emoji name is already taken.");
    throw error;
  }
  if (!inserted) throw new HttpError(500, "couldn't save that emoji.");
  return json({ id: inserted.id, name, status, url: emojiImagePath(inserted.id, inserted.version) }, 201);
}

// The uploader can withdraw their own pending emoji; an admin can remove any
// emoji, approved ones too (posts that used it fall back to the :name: text).
async function remove(request: Request, env: Env, id: number) {
  const session = await requireUser(request, env);
  await assertNotBanned(env, session.user.id);
  const staff = isAdminOrOwner(session.user.role);
  const db = forumDb(env);
  // An admin removing someone else's emoji leaves them a statement.
  const statements = staff
    ? rowStatements(db, "emoji_remove", "community_emoji", "id", [id],
      { ...(await optionalStatementReason(request, env)), decidedBy: session.user.id, now: nowSeconds() })
    : [];
  const results = await db.batch([
    ...statements,
    db.prepare(
      staff
        ? "DELETE FROM community_emoji WHERE id = ?"
        : "DELETE FROM community_emoji WHERE id = ? AND uploader_id = ? AND status = 'pending'",
    ).bind(...(staff ? [id] : [id, session.user.id])),
  ]);
  const result = results[statements.length];
  if (!wroteRow(result)) throw new HttpError(404, NOT_FOUND);
  return json({ deleted: true, id });
}

async function listPending(request: Request, env: Env) {
  await requireStaff(request, env, false);
  const result = await forumDb(env).prepare(
    "SELECT e.id, e.name, e.version, e.created_at, u.username AS uploader " +
    "FROM community_emoji e LEFT JOIN users u ON u.id = e.uploader_id " +
    "WHERE e.status = 'pending' ORDER BY e.created_at ASC LIMIT 100",
  ).all();
  return json({
    emoji: (result.results || []).map((row) => ({
      id: row.id, name: row.name, uploader: row.uploader || "removed",
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
      previewUrl: emojiImagePath(row.id, row.version),
    })),
  });
}

async function decide(request: Request, env: Env, id: number, approve: boolean) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  const db = forumDb(env);
  const statements = approve ? [] : rowStatements(db, "emoji_reject", "community_emoji", "id", [id],
    { ...(await optionalStatementReason(request, env)), decidedBy: session.user.id, now: nowSeconds() }, "pending");
  const results = await db.batch([...statements, approve
    ? db.prepare(
      "UPDATE community_emoji SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'",
    ).bind(session.user.id, nowSeconds(), id)
    : db.prepare("DELETE FROM community_emoji WHERE id = ? AND status = 'pending'").bind(id)]);
  const result = results[statements.length];
  if (!wroteRow(result)) throw new HttpError(404, NOT_FOUND);
  return json(approve ? { approved: true, id } : { rejected: true, id });
}

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
