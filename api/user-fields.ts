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

// "About me" profile fields (Discourse-parity D7, module user-fields; Discourse
// calls them user fields). The owner defines up to MAX_USER_FIELDS fields
// (short text, dropdown or checkbox) on the desk; members fill them in on
// their settings page; fields marked "show on profile" appear there.
//
// Privacy (CVE-2026-26265 / GHSA-crxf-p6jm-vpgw: Discourse leaked private
// user fields through its directory): a private field's value only ever
// leaves through GET /api/me/user-fields, to the member it belongs to. The
// profile read sends public fields only, behind the same gates as the profile
// itself (block pair, hidden profile, active ban), and nothing else in the
// app reads user_field_values except the member's own export.
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireAdmin, requireSignedInRead, requireUser } from "./core/auth.ts";
import { blockPairExists } from "./core/blocks.ts";
import { nowSeconds } from "./core/crypto.ts";
import { profileHiddenFrom } from "./core/hidden-profile.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { isAdminOrOwner } from "./core/roles.ts";
import { wroteRow } from "./core/write-result.ts";

export const USER_FIELDS_MODULE = "user-fields";
export const MAX_USER_FIELDS = 20;
export const MAX_LABEL_CHARS = 50;
export const MAX_OPTIONS = 20;
export const MAX_OPTION_CHARS = 50;
export const MAX_VALUE_CHARS = 200;
export const USER_FIELD_KINDS = Object.freeze(["text", "dropdown", "checkbox"] as const);
export type UserFieldKind = (typeof USER_FIELD_KINDS)[number];
export interface UserField {
  id: number; label: string; kind: UserFieldKind; options: string[]; showOnProfile: boolean; editable: boolean;
}
interface FieldRow { id: number; label: string; kind: string; options: string; show_on_profile: number; editable: number }

const PUBLIC_PATH = "/api/user-fields";
const PROFILE_PREFIX = "/api/user-fields/u/";
const ME_PATH = "/api/me/user-fields";
const ADMIN_PATH = "/api/admin/user-fields";
const NO_STORE = { "Cache-Control": "no-store" };
const NOT_FOUND = "couldn't find that member.";
const CONTROL = /\p{Cc}/u;

const isKind = (value: unknown): value is UserFieldKind => (USER_FIELD_KINDS as readonly unknown[]).includes(value);

function cleanLine(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.normalize("NFC").trim();
  if (!text || text.length > max || CONTROL.test(text)) return null;
  return text;
}

export const parseLabel = (raw: unknown): string | null => cleanLine(raw, MAX_LABEL_CHARS);

// parseOptions(kind, raw) -> the dropdown's choices (2-20 unique lines), [] for
// other kinds, or null when a dropdown's list is bad.
export function parseOptions(kind: UserFieldKind, raw: unknown): string[] | null {
  if (kind !== "dropdown") return [];
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_OPTIONS) return null;
  const options = raw.map((item) => cleanLine(item, MAX_OPTION_CHARS));
  if (options.some((item) => item === null)) return null;
  const list = options as string[];
  return new Set(list.map((item) => item.toLowerCase())).size === list.length ? list : null;
}

// parseValue(field, raw) -> the value to store ("" clears it), or null when it
// doesn't fit the field.
export function parseValue(field: UserField, raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "" || raw === false) return "";
  if (field.kind === "checkbox") return raw === true || raw === "1" ? "1" : null;
  const text = cleanLine(raw, MAX_VALUE_CHARS);
  if (text === null) return null;
  if (field.kind === "dropdown") return field.options.includes(text) ? text : null;
  return text;
}

function toField(row: FieldRow): UserField | null {
  if (!isKind(row.kind)) return null;
  let options: unknown;
  try {
    options = JSON.parse(String(row.options || "[]"));
  } catch {
    options = [];
  }
  return {
    id: Number(row.id), label: String(row.label), kind: row.kind,
    options: Array.isArray(options) ? options.map(String) : [],
    showOnProfile: Number(row.show_on_profile) === 1, editable: Number(row.editable) === 1,
  };
}

export async function listUserFields(db: ForumDb): Promise<UserField[]> {
  const { results = [] } = await db.prepare(
    "SELECT id, label, kind, options, show_on_profile, editable FROM user_fields ORDER BY position, id LIMIT ?",
  ).bind(MAX_USER_FIELDS).all<FieldRow>();
  return results.map(toField).filter((field): field is UserField => field !== null);
}

async function valuesOf(db: ForumDb, userId: number): Promise<Map<number, string>> {
  const { results = [] } = await db.prepare(
    "SELECT field_id, value FROM user_field_values WHERE user_id = ? LIMIT ?",
  ).bind(userId, MAX_USER_FIELDS).all<{ field_id: number; value: string }>();
  return new Map(results.map((row) => [Number(row.field_id), String(row.value)]));
}

// A stored dropdown value the owner has since taken off the list isn't shown.
const showable = (field: UserField, value: string | undefined): value is string =>
  Boolean(value) && (field.kind !== "dropdown" || field.options.includes(String(value)));

type Viewer = { id: number; role: string } | null;
async function viewerOf(request: Request, env: Env): Promise<Viewer> {
  try {
    const session = await readSession(request, env);
    return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
  } catch {
    return null;
  }
}

// readProfileFields(env, username, viewer) -> the public fields for a profile,
// behind the profile's own gates, or { available: false }.
export async function readProfileFields(env: Env, username: string, viewer: Viewer) {
  const row = await forumDb(env).prepare(
    "SELECT id, EXISTS (SELECT 1 FROM bans b WHERE b.user_id = users.id AND b.revoked_at IS NULL " +
    "AND (b.expires_at IS NULL OR b.expires_at > ?)) AS banned FROM users WHERE username_key = ? LIMIT 1",
  ).bind(nowSeconds(), username.toLowerCase()).first<{ id: number; banned: number }>();
  if (!row) throw new HttpError(404, NOT_FOUND);
  const id = Number(row.id);
  const self = Boolean(viewer && viewer.id === id);
  const staff = isAdminOrOwner(viewer?.role);
  const closed = { available: false as const, fields: [] };
  if (viewer && !staff && !self && await blockPairExists(env, viewer.id, id)) return closed;
  if (await profileHiddenFrom(env, viewer, id)) return closed;
  if (Number(row.banned) === 1 && !staff && !self) return closed;
  const [fields, values] = await Promise.all([listUserFields(forumDb(env)), valuesOf(forumDb(env), id)]);
  const shown = fields.filter((field) => field.showOnProfile)
    .flatMap((field) => {
      const value = values.get(field.id);
      return showable(field, value) ? [{ id: field.id, label: field.label, kind: field.kind, value }] : [];
    });
  return { available: true as const, fields: shown };
}

async function readMine(env: Env, userId: number) {
  const [fields, values] = await Promise.all([listUserFields(forumDb(env)), valuesOf(forumDb(env), userId)]);
  const mine: Record<string, string> = {};
  for (const field of fields) {
    const value = values.get(field.id);
    if (showable(field, value)) mine[String(field.id)] = value;
  }
  return { fields, values: mine };
}

const UPSERT_VALUE_SQL =
  "INSERT INTO user_field_values (user_id, field_id, value, updated_at) VALUES (?, ?, ?, ?) " +
  "ON CONFLICT(user_id, field_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at";
const CLEAR_VALUE_SQL = "DELETE FROM user_field_values WHERE user_id = ? AND field_id = ?";

async function saveMine(request: Request, env: Env): Promise<Response> {
  const session = await requireUser(request, env);
  const userId = Number(session.user.id);
  await assertNotBanned(env, userId);
  await rateLimit(request, env, "write", "user-fields:" + userId);
  const body = (await readJson(request)) as { values?: unknown } | null;
  const wanted = body?.values;
  if (!wanted || typeof wanted !== "object" || Array.isArray(wanted)) throw new HttpError(400, "send your answers as values.");
  const [fields, current] = await Promise.all([listUserFields(forumDb(env)), valuesOf(forumDb(env), userId)]);
  const now = nowSeconds();
  const statements: ForumStatement[] = [];
  for (const field of fields) {
    if (!Object.hasOwn(wanted, String(field.id))) continue;
    const value = parseValue(field, (wanted as Record<string, unknown>)[String(field.id)]);
    if (value === null) throw new HttpError(400, `"${field.label}" doesn't take that answer.`);
    const before = current.get(field.id) ?? "";
    if (value === before) continue;
    if (!field.editable && before) throw new HttpError(403, `"${field.label}" can't be changed once it's filled in.`);
    statements.push(value
      ? forumDb(env).prepare(UPSERT_VALUE_SQL).bind(userId, field.id, value, now)
      : forumDb(env).prepare(CLEAR_VALUE_SQL).bind(userId, field.id));
  }
  if (statements.length) await forumDb(env).batch(statements);
  return json(await readMine(env, userId), 200, NO_STORE);
}

// ---- owner desk ----

const CREATE_SQL =
  "INSERT INTO user_fields (label, kind, options, show_on_profile, editable, position, created_at) " +
  "SELECT ?, ?, ?, ?, ?, COALESCE((SELECT MAX(position) FROM user_fields), 0) + 1, ? " +
  "WHERE (SELECT COUNT(*) FROM user_fields) < ?";

interface FieldInput { label?: unknown; kind?: unknown; options?: unknown; showOnProfile?: unknown; editable?: unknown }

async function owner(request: Request, env: Env, mutating: boolean): Promise<number> {
  const session = await requireAdmin(request, env, mutating);
  const id = Number(session.user.id);
  if (mutating) {
    await assertNotBanned(env, id);
    await rateLimit(request, env, "write", "user-fields-admin:" + id);
  } else {
    await rateLimit(request, env, "read");
  }
  return id;
}

async function listForOwner(env: Env): Promise<Response> {
  const fields = await listUserFields(forumDb(env));
  const { results = [] } = await forumDb(env).prepare(
    "SELECT field_id, COUNT(*) AS n FROM user_field_values GROUP BY field_id",
  ).all<{ field_id: number; n: number }>();
  const filled = new Map(results.map((row) => [Number(row.field_id), Number(row.n)]));
  return json({ fields: fields.map((field) => ({ ...field, filled: filled.get(field.id) ?? 0 })), max: MAX_USER_FIELDS }, 200, NO_STORE);
}

async function createField(request: Request, env: Env): Promise<Response> {
  await owner(request, env, true);
  const body = ((await readJson(request)) ?? {}) as FieldInput;
  const label = parseLabel(body.label);
  if (!label || !isKind(body.kind)) throw new HttpError(400, `a field needs a name (1 to ${MAX_LABEL_CHARS} characters) and a type.`);
  const options = parseOptions(body.kind, body.options);
  if (!options) throw new HttpError(400, `a dropdown needs 2 to ${MAX_OPTIONS} different choices, each up to ${MAX_OPTION_CHARS} characters.`);
  const result = await forumDb(env).prepare(CREATE_SQL).bind(
    label, body.kind, JSON.stringify(options), body.showOnProfile === false ? 0 : 1, body.editable === false ? 0 : 1,
    nowSeconds(), MAX_USER_FIELDS,
  ).run();
  if (!wroteRow(result)) throw new HttpError(409, `you've got the most fields there can be (${MAX_USER_FIELDS}).`);
  return json({ id: Number(result.meta.last_row_id) }, 201, NO_STORE);
}

async function fieldById(env: Env, id: number): Promise<UserField> {
  const row = await forumDb(env).prepare(
    "SELECT id, label, kind, options, show_on_profile, editable FROM user_fields WHERE id = ?",
  ).bind(id).first<FieldRow>();
  const field = row ? toField(row) : null;
  if (!field) throw new HttpError(404, "couldn't find that field.");
  return field;
}

async function updateField(request: Request, env: Env, id: number): Promise<Response> {
  await owner(request, env, true);
  const field = await fieldById(env, id);
  const body = ((await readJson(request)) ?? {}) as FieldInput;
  const label = body.label === undefined ? field.label : parseLabel(body.label);
  const options = body.options === undefined ? field.options : parseOptions(field.kind, body.options);
  if (!label || !options) throw new HttpError(400, "that change doesn't fit the field.");
  const flag = (raw: unknown, fallback: boolean): number => (typeof raw === "boolean" ? raw : fallback) ? 1 : 0;
  await forumDb(env).prepare(
    "UPDATE user_fields SET label = ?, options = ?, show_on_profile = ?, editable = ? WHERE id = ?",
  ).bind(label, JSON.stringify(options), flag(body.showOnProfile, field.showOnProfile), flag(body.editable, field.editable), id).run();
  return json(await fieldById(env, id), 200, NO_STORE);
}

async function deleteField(request: Request, env: Env, id: number): Promise<Response> {
  await owner(request, env, true);
  await fieldById(env, id);
  // The values go with the field (the FK cascades too; this keeps it explicit).
  await forumDb(env).batch([
    forumDb(env).prepare("DELETE FROM user_field_values WHERE field_id = ?").bind(id),
    forumDb(env).prepare("DELETE FROM user_fields WHERE id = ?").bind(id),
  ]);
  return json({ ok: true }, 200, NO_STORE);
}

function idFrom(path: string): number {
  const id = Number(path.slice(ADMIN_PATH.length + 1));
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, "couldn't find that field.");
  return id;
}

function usernameFrom(path: string): string {
  try {
    const name = decodeURIComponent(path.slice(PROFILE_PREFIX.length));
    if (!name || name.length > 64 || name.includes("/")) throw new Error("bad");
    return name;
  } catch {
    throw new HttpError(404, NOT_FOUND);
  }
}

export async function handleUserFieldRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;
  const method = request.method;
  if (path === PUBLIC_PATH) {
    if (method !== "GET") throw new HttpError(405, "that doesn't work here.");
    await rateLimit(request, env, "read");
    const fields = await listUserFields(forumDb(env));
    return json({ fields: fields.map(({ id, label, kind, showOnProfile }) => ({ id, label, kind, showOnProfile })) }, 200, NO_STORE);
  }
  if (path.startsWith(PROFILE_PREFIX)) {
    if (method !== "GET") throw new HttpError(405, "that doesn't work here.");
    await rateLimit(request, env, "read");
    return json(await readProfileFields(env, usernameFrom(path), await viewerOf(request, env)), 200, NO_STORE);
  }
  if (path === ME_PATH) {
    if (method === "GET") {
      const session = await requireSignedInRead(request, env);
      await rateLimit(request, env, "read");
      return json(await readMine(env, Number(session.user.id)), 200, NO_STORE);
    }
    if (method === "PUT") return saveMine(request, env);
    throw new HttpError(405, "that doesn't work here.");
  }
  if (path === ADMIN_PATH) {
    if (method === "GET") {
      await owner(request, env, false);
      return listForOwner(env);
    }
    if (method === "POST") return createField(request, env);
    throw new HttpError(405, "that doesn't work here.");
  }
  if (path.startsWith(ADMIN_PATH + "/")) {
    const id = idFrom(path);
    if (method === "PATCH") return updateField(request, env, id);
    if (method === "DELETE") return deleteField(request, env, id);
    throw new HttpError(405, "that doesn't work here.");
  }
  return null;
}
