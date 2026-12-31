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

// Holds an answer against api/public-api/operations.js, which is what
// /openapi.json and docs/api.md promise. A field, a status or a type that isn't
// written there fails, and so does an address a guest can read that isn't there
// at all. tests/helpers/forum.js runs every answer it gets through this.
import { COMMON_ERRORS, operationFor } from "../../api/public-api/operations.js";
import { SCHEMAS } from "../../api/public-api/shapes.js";

// Guests reach these too, and they stay out of the document on purpose:
// they bring a secret of their own, or don't speak JSON (docs/api.md).
const NOT_PUBLIC = [/^\/api\/relay\//, /^\/api\/automod\//, /^\/api\/admin\/import\/(?:upload|packed)\//, /^\/api\/live$/];

const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
const kindOf = (value) => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return Number.isInteger(value) ? "integer" : typeof value;
};
const fits = (kind, wanted) => kind === wanted || (kind === "integer" && wanted === "number");

function objectProblems(schema, value, at) {
  const { properties, required = [], additionalProperties } = schema;
  const missing = required.filter((name) => !(name in value)).map((name) => `${at}.${name} is missing`);
  const inside = Object.entries(value).flatMap(([name, part]) => {
    const known = properties && Object.hasOwn(properties, name) ? properties[name] : additionalProperties;
    if (known) return problems(known, part, `${at}.${name}`);
    return properties ? [`${at}.${name} isn't documented`] : [];
  });
  return [...missing, ...inside];
}

/** What's wrong with a value, as a list of sentences. */
export function problems(schema, value, at = "answer") {
  if (schema.$ref) return problems(SCHEMAS[schema.$ref.split("/").at(-1)], value, at);
  if (schema.anyOf) {
    const tries = schema.anyOf.map((option) => problems(option, value, at));
    return tries.some((found) => !found.length) ? [] : tries.reduce((best, found) => (found.length < best.length ? found : best));
  }
  if ("const" in schema) return value === schema.const ? [] : [`${at} is ${JSON.stringify(value)}, not ${JSON.stringify(schema.const)}`];
  const kind = kindOf(value);
  if (schema.type && ![schema.type].flat().some((wanted) => fits(kind, wanted))) return [`${at} is ${kind}, not ${schema.type}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${at} is ${JSON.stringify(value)}, not one of ${JSON.stringify(schema.enum)}`];
  if (schema.format === "date-time" && kind === "string" && !DATE.test(value)) return [`${at} isn't a date: ${value}`];
  if (kind === "array" && schema.items) return value.flatMap((item, index) => problems(schema.items, item, `${at}[${index}]`));
  return kind === "object" ? objectProblems(schema, value, at) : [];
}

const mediaFits = (promised, type) => promised === "*/*" || (promised.endsWith("/*") ? type.startsWith(promised.slice(0, -1)) : type.startsWith(promised));

function answerProblems(operation, status, type, body) {
  if (!(status in operation.answers)) {
    if (status < 300) return [`${status} isn't documented`];
    if (status === 304 || COMMON_ERRORS.includes(status) || operation.errors.includes(status)) {
      return status === 304 ? [] : problems(type.startsWith("application/problem+json") ? SCHEMAS.Problem : SCHEMAS.Error, body, "error");
    }
    return [`${status} isn't documented (${JSON.stringify(body)})`];
  }
  const promised = operation.answers[status];
  if (promised === null) return type.includes("json") ? ["there's a body, and none is documented"] : [];
  if (typeof promised === "string") return mediaFits(promised, type) ? [] : [`it's ${type}, not ${promised}`];
  return type.startsWith("application/json") ? problems(promised, body) : [`it's ${type}, not JSON`];
}

/**
 * @param {{ method: string, path: string, status: number, type: string, body: any, isGuest: boolean, headers?: Headers }} answer
 * @returns {string[]} what doesn't fit the document
 */
export function contractProblems({ method, path, status, type, body, isGuest, headers }) {
  const { pathname } = new URL(path, "https://forum.test");
  if (!pathname.startsWith("/api/")) return [];
  const operation = operationFor(method, pathname);
  if (operation) {
    const isSilent = status === 429 && headers && !/^\d+$/.test(headers.get("Retry-After") ?? "");
    return [...(isSilent ? ["a 429 without Retry-After"] : []), ...answerProblems(operation, status, type, body)];
  }
  const isOpen = isGuest && status < 300 && !NOT_PUBLIC.some((pattern) => pattern.test(pathname));
  return isOpen ? ["a guest can reach this, and it isn't in api/public-api/operations.js"] : [];
}
