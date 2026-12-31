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

// "About me" profile fields: the owner defines up to MAX_USER_FIELDS (short
// text, dropdown or checkbox) and members fill them in.
//
// Privacy: a private field's value only leaves through GET /api/me/user-fields,
// to the member it belongs to. The profile read sends public fields only,
// behind the profile's own gate. The "user-fields" module (off by default)
// 404s all of it.
import { assertNoUnackedWarning, assertNotBanned, assertNotSilenced, requireAdmin, requireSignedInRead, requireUser } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { assertNotKidAccount } from "./core/kid-limits.js";
import { memberNameFrom, readGatedMember, viewerOrGuest } from "./core/profile-gate.js";

export const MAX_USER_FIELDS = 20;
const MAX_LABEL_CHARS = 50;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 20;
const MAX_OPTION_CHARS = 50;
const MAX_VALUE_CHARS = 200;
const KINDS = Object.freeze(["text", "dropdown", "checkbox"]);

const PUBLIC_PATH = "/api/user-fields";
const PROFILE_PREFIX = "/api/user-fields/u/";
const ME_PATH = "/api/me/user-fields";
const ADMIN_PATH = "/api/admin/user-fields";
const CONTROL = /\p{Cc}/u;

const privateJson = (data, status = 200) => json(data, status, { "Cache-Control": "no-store" });
const noField = () => new HttpError(404, "couldn't find that field.");

// ---- parsing ----------------------------------------------------------------

function cleanLine(raw, maximum) {
  if (typeof raw !== "string") return null;
  const text = raw.normalize("NFC").trim();
  return !text || text.length > maximum || CONTROL.test(text) ? null : text;
}

/** A dropdown's choices, [] for the other kinds, or null when the list is bad. */
export function parseOptions(kind, raw) {
  if (kind !== "dropdown") return [];
  if (!Array.isArray(raw) || raw.length < MIN_OPTIONS || raw.length > MAX_OPTIONS) return null;
  const options = raw.map((item) => cleanLine(item, MAX_OPTION_CHARS));
  if (options.includes(null)) return null;
  return new Set(options.map((item) => item.toLowerCase())).size === options.length ? options : null;
}

/** The value to store ("" clears it), or null when it doesn't fit the field. */
export function parseValue(field, raw) {
  if (raw === null || raw === undefined || raw === "" || raw === false) return "";
  if (field.kind === "checkbox") return raw === true || raw === "1" ? "1" : null;
  const text = cleanLine(raw, MAX_VALUE_CHARS);
  return field.kind === "dropdown" && !field.options.includes(text) ? null : text;
}

// ---- reading ----------------------------------------------------------------

const FIELD_SELECT = "SELECT id, label, kind, options, show_on_profile, editable FROM user_fields ";

function readOptions(stored) {
  try {
    const options = JSON.parse(String(stored || "[]"));
    return Array.isArray(options) ? options.map(String) : [];
  } catch {
    return [];
  }
}

const toField = (row) => ({
  id: Number(row.id), label: String(row.label), kind: row.kind, options: readOptions(row.options),
  showOnProfile: Number(row.show_on_profile) === 1, editable: Number(row.editable) === 1,
});

const listFields = async (env) =>
  (await rows(db(env).prepare(FIELD_SELECT + "ORDER BY position, id LIMIT ?").bind(MAX_USER_FIELDS))).map(toField);

const valuesOf = async (env, userId) => new Map((await rows(db(env).prepare(
  "SELECT field_id, value FROM user_field_values WHERE user_id = ? LIMIT ?",
).bind(userId, MAX_USER_FIELDS))).map((row) => [Number(row.field_id), String(row.value)]));

// A dropdown answer the owner has since taken off the list isn't shown.
const showable = (field, value) => Boolean(value) && (field.kind !== "dropdown" || field.options.includes(value));

async function readProfileFields(env, username, viewer) {
  const { member, closed } = await readGatedMember(env, username, viewer);
  if (closed) return { available: false, fields: [] };
  const [fields, values] = await Promise.all([listFields(env), valuesOf(env, Number(member.id))]);
  return {
    available: true,
    fields: fields.filter((field) => field.showOnProfile && showable(field, values.get(field.id)))
      .map(({ id, label, kind }) => ({ id, label, kind, value: values.get(id) })),
  };
}

async function readMine(env, userId) {
  const [fields, values] = await Promise.all([listFields(env), valuesOf(env, userId)]);
  const shown = fields.filter((field) => showable(field, values.get(field.id)));
  return { fields, values: Object.fromEntries(shown.map(({ id }) => [String(id), values.get(id)])) };
}

// ---- a member's answers -----------------------------------------------------

function answerStatement(env, userId, field, value) {
  return value
    ? db(env).prepare(
      "INSERT INTO user_field_values (user_id, field_id, value, updated_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(user_id, field_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    ).bind(userId, field.id, value, nowSeconds())
    : db(env).prepare("DELETE FROM user_field_values WHERE user_id = ? AND field_id = ?").bind(userId, field.id);
}

async function saveMine(request, env) {
  const userId = Number((await requireUser(request, env)).user.id);
  await assertNotBanned(env, userId);
  await assertNotKidAccount(env, userId);
  await assertNoUnackedWarning(env, userId);
  await assertNotSilenced(env, userId);
  await rateLimit(request, env, "write", "user-fields:" + userId);
  const wanted = (await readJson(request))?.values;
  if (!wanted || typeof wanted !== "object" || Array.isArray(wanted)) throw new HttpError(400, "send your answers as values.");
  const [fields, current] = await Promise.all([listFields(env), valuesOf(env, userId)]);
  const changes = fields.filter((field) => Object.hasOwn(wanted, String(field.id))).flatMap((field) => {
    const value = parseValue(field, wanted[String(field.id)]);
    if (value === null) throw new HttpError(400, `"${field.label}" doesn't take that answer.`);
    const before = current.get(field.id) ?? "";
    if (value === before) return [];
    if (!field.editable && before) throw new HttpError(403, `"${field.label}" can't be changed once it's filled in.`);
    return [answerStatement(env, userId, field, value)];
  });
  if (changes.length) await db(env).batch(changes);
  return privateJson(await readMine(env, userId));
}

// ---- the owner's desk -------------------------------------------------------

async function requireOwnerWrite(request, env) {
  const id = Number((await requireAdmin(request, env)).user.id);
  await assertNotBanned(env, id);
  await rateLimit(request, env, "write", "user-fields-admin:" + id);
}

async function listForOwner(request, env) {
  await requireAdmin(request, env, false);
  await rateLimit(request, env, "read");
  const [fields, counts] = await Promise.all([
    listFields(env), rows(db(env).prepare("SELECT field_id, COUNT(*) AS n FROM user_field_values GROUP BY field_id")),
  ]);
  const filled = new Map(counts.map((row) => [Number(row.field_id), Number(row.n)]));
  return privateJson({ fields: fields.map((field) => ({ ...field, filled: filled.get(field.id) ?? 0 })), max: MAX_USER_FIELDS });
}

async function createField(request, env) {
  await requireOwnerWrite(request, env);
  const body = (await readJson(request)) ?? {};
  const label = cleanLine(body.label, MAX_LABEL_CHARS);
  if (!label || !KINDS.includes(body.kind)) {
    throw new HttpError(400, `a field needs a name (1 to ${MAX_LABEL_CHARS} characters) and a type.`);
  }
  const options = parseOptions(body.kind, body.options);
  if (!options) {
    throw new HttpError(400, `a dropdown needs ${MIN_OPTIONS} to ${MAX_OPTIONS} different choices, each up to ${MAX_OPTION_CHARS} characters.`);
  }
  const saved = await db(env).prepare(
    "INSERT INTO user_fields (label, kind, options, show_on_profile, editable, position, created_at) " +
      "SELECT ?, ?, ?, ?, ?, COALESCE((SELECT MAX(position) FROM user_fields), 0) + 1, ? " +
      "WHERE (SELECT COUNT(*) FROM user_fields) < ? RETURNING id",
  ).bind(
    label, body.kind, JSON.stringify(options), body.showOnProfile === false ? 0 : 1, body.editable === false ? 0 : 1,
    nowSeconds(), MAX_USER_FIELDS,
  ).first();
  if (!saved) throw new HttpError(409, `you've got the most fields there can be (${MAX_USER_FIELDS}).`);
  return privateJson({ id: Number(saved.id) }, 201);
}

async function fieldById(env, id) {
  const row = await db(env).prepare(FIELD_SELECT + "WHERE id = ?").bind(id).first();
  if (!row) throw noField();
  return toField(row);
}

async function updateField(request, env, id) {
  await requireOwnerWrite(request, env);
  const field = await fieldById(env, id);
  const body = (await readJson(request)) ?? {};
  const label = body.label === undefined ? field.label : cleanLine(body.label, MAX_LABEL_CHARS);
  const options = body.options === undefined ? field.options : parseOptions(field.kind, body.options);
  if (!label || !options) throw new HttpError(400, "that change doesn't fit the field.");
  const flag = (raw, fallback) => Number(typeof raw === "boolean" ? raw : fallback);
  await db(env).prepare("UPDATE user_fields SET label = ?, options = ?, show_on_profile = ?, editable = ? WHERE id = ?")
    .bind(label, JSON.stringify(options), flag(body.showOnProfile, field.showOnProfile), flag(body.editable, field.editable), id).run();
  return privateJson(await fieldById(env, id));
}

// Everyone's answers go with the field.
async function deleteField(request, env, id) {
  await requireOwnerWrite(request, env);
  const [, removed] = await db(env).batch([
    db(env).prepare("DELETE FROM user_field_values WHERE field_id = ?").bind(id),
    db(env).prepare("DELETE FROM user_fields WHERE id = ?").bind(id),
  ]);
  if (!wroteRow(removed)) throw noField();
  return privateJson({ ok: true });
}

// ---- routes -----------------------------------------------------------------

async function listPublic(request, env) {
  await rateLimit(request, env, "read");
  return privateJson({
    fields: (await listFields(env)).map(({ id, label, kind, showOnProfile }) => ({ id, label, kind, showOnProfile })),
  });
}

async function profileFields(request, env, path) {
  await rateLimit(request, env, "read");
  return privateJson(await readProfileFields(env, memberNameFrom(path, PROFILE_PREFIX), await viewerOrGuest(request, env)));
}

async function mine(request, env) {
  const { user } = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read");
  return privateJson(await readMine(env, Number(user.id)));
}

function fieldIdFrom(path) {
  const id = Number(path.slice(ADMIN_PATH.length + 1));
  if (!Number.isSafeInteger(id) || id <= 0) throw noField();
  return id;
}

function routesFor(path) {
  if (path === PUBLIC_PATH) return { GET: listPublic };
  if (path.startsWith(PROFILE_PREFIX)) return { GET: (request, env) => profileFields(request, env, path) };
  if (path === ME_PATH) return { GET: mine, PUT: saveMine };
  if (path === ADMIN_PATH) return { GET: listForOwner, POST: createField };
  if (!path.startsWith(ADMIN_PATH + "/")) return null;
  const id = fieldIdFrom(path);
  return { PATCH: (request, env) => updateField(request, env, id), DELETE: (request, env) => deleteField(request, env, id) };
}

export function handleUserFieldRoutes(request, env, url, path, method) {
  const routes = routesFor(path);
  if (!routes) return null;
  if (!Object.hasOwn(routes, method)) throw new HttpError(405, "that doesn't work here.");
  return routes[method](request, env);
}
