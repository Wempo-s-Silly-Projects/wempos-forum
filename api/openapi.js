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

// GET /openapi.json: every address a guest or an API key can reach, in OpenAPI
// 3.1. It's made from api/public-api/operations.js, so there is nothing to
// keep in step here; docs/api.md says the same in words.
import { README_URL, cardVersion } from "./agent-docs.js";
import { KEY_SCOPES } from "./core/key-access.js";
import { COMMON_ERRORS, EVENTS, GROUPS, OPERATIONS, OWN_TEXT } from "./public-api/operations.js";
import { SCHEMAS, shape, text, date, always } from "./public-api/shapes.js";

const ERROR_NAMES = Object.freeze({
  400: "Something you sent doesn't fit",
  401: "Not signed in, or the key is wrong",
  403: "Not allowed: a ban, a missing scope, a warning to read first, or an out-of-date csrfToken",
  404: "Not there, not for you, or switched off on this forum",
  405: "Wrong method",
  409: "Somebody was faster, it's already done, or there's no room",
  410: "Gone, or the link ran out",
  413: "Too big",
  415: "Send JSON",
  422: "It has a word this forum doesn't allow",
  423: "Locked",
  429: "Too fast, or out of requests for today. Retry-After says when to come back.",
  500: "Something broke here",
  502: "Another server didn't answer",
  503: "Closed for a moment, or not set up",
});

const PROBLEM = { "application/json": { schema: { $ref: "#/components/schemas/Error" } }, "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } } };
const errorResponses = () => Object.fromEntries(Object.entries(ERROR_NAMES).map(([status, description]) => [`Error${status}`, {
  description,
  ...(status === "429" ? { headers: { "Retry-After": { description: "seconds", schema: { type: "integer" } } } } : {}),
  content: PROBLEM,
}]));

function answer(schema) {
  if (schema === null) return { description: "Done, nothing to say" };
  const description = schema.description ?? "OK";
  if (typeof schema === "string") return { description, content: { [schema]: {} } };
  return { description, content: { "application/json": { schema } } };
}

const responses = ({ answers, errors }) => ({
  ...Object.fromEntries(Object.entries(answers).map(([status, schema]) => [status, answer(schema)])),
  ...Object.fromEntries([...new Set([...COMMON_ERRORS, ...errors])].filter((status) => !(status in answers)).sort()
    .map((status) => [status, { $ref: `#/components/responses/Error${status}` }])),
});

const pathParts = (path) => [...path.matchAll(/\{([^}]+)\}/g)].map(([, name]) => ({
  name, in: "path", required: true, schema: name === "id" ? { type: "integer", minimum: 1 } : text,
}));
const queryParts = ({ query = {}, needs = [] }) => Object.entries(query).map(([name, { description, ...schema }]) => ({
  name, in: "query", required: needs.includes(name), ...(description ? { description } : {}), schema,
}));
const REPEAT_KEY = { name: "Idempotency-Key", in: "header", required: false, description: "Any text of 16 to 128 letters, digits, - or _. The same one never posts twice.", schema: text };

function security({ key, csrf, method, path }) {
  const signedIn = method === "GET" ? { session: [] } : { session: [], csrfToken: [] };
  if (csrf) return [signedIn];
  if (!key) return [];
  const scopes = key === OWN_TEXT ? ["post", "reply"] : [key];
  const withKey = scopes.map((scope) => ({ apiKey: [scope] }));
  if (path.startsWith("/api/key/")) return withKey;
  return key === "read" ? [{}, ...withKey] : [...withKey, signedIn];
}

function describe(operation) {
  const { name, summary, group, body, path, key } = operation;
  const parameters = [...pathParts(path), ...queryParts(operation), ...(["createPost", "createReply"].includes(name) ? [REPEAT_KEY] : [])];
  return {
    operationId: name, tags: [group], summary,
    ...(key === OWN_TEXT ? { description: "Your own post takes the scope post, your own reply takes reply." } : {}),
    security: security(operation),
    ...(parameters.length ? { parameters } : {}),
    ...(body ? { requestBody: { required: true, content: { "application/json": { schema: body } } } } : {}),
    responses: responses(operation),
  };
}

function paths() {
  const found = {};
  for (const operation of OPERATIONS) {
    const { path } = operation;
    found[path] = { ...found[path], [operation.method.toLowerCase()]: describe(operation) };
  }
  return found;
}

const webhooks = () => Object.fromEntries(Object.entries(EVENTS).map(([type, { summary, data }]) => [type, {
  post: {
    operationId: `on_${type.replace(".", "_")}`, summary, security: [],
    parameters: [
      ["webhook-id", "the same for every try of one call"], ["webhook-timestamp", "when this try was sent, in seconds since 1970"],
      ["webhook-signature", "v1, and the base64 HMAC-SHA256 of `id.timestamp.body` with your secret (https://www.standardwebhooks.com)"],
    ].map(([name, description]) => ({ name, in: "header", required: true, description, schema: text })),
    requestBody: { required: true, content: { "application/json": { schema: shape({ type: always(type), timestamp: date, data }) } } },
    responses: {
      "2XX": { description: "Got it" }, 410: { description: "Stop calling; the webhook is switched off" },
      default: { description: "Anything else, or no answer in 5 seconds: tried again after 1, 4 and 16 minutes" },
    },
  },
}]));

const describeAll = () => ({
  tags: Object.keys(GROUPS).map((name) => ({ name })),
  paths: paths(),
  webhooks: webhooks(),
  components: {
    schemas: SCHEMAS,
    responses: errorResponses(),
    securitySchemes: {
      apiKey: {
        type: "http", scheme: "bearer", bearerFormat: "wk_...",
        description: `A key from Settings, where this forum has them switched on. Its scopes: ${KEY_SCOPES.join(", ")}.`,
      },
      session: { type: "apiKey", in: "cookie", name: "__Host-wempo_session", description: "The cookie GET /api/session gives" },
      csrfToken: { type: "apiKey", in: "header", name: "X-CSRF-Token", description: "The csrfToken GET /api/session gives. Send the forum's own address as Origin too." },
    },
  },
});

let described = null;

export function openApiDocument(env, origin, name) {
  described ??= describeAll();
  return {
    openapi: "3.1.0",
    info: {
      title: `${name} API`,
      version: cardVersion(env),
      description: "Reading what's public needs nothing. An API key does what its member can, within its scopes. " +
        "Hidden posts and posts by banned members are never returned. A forum can have parts of this switched off: those answer 404.",
      license: { name: "AGPL-3.0-or-later", identifier: "AGPL-3.0-or-later" },
    },
    externalDocs: { url: README_URL },
    servers: [{ url: origin }],
    ...described,
  };
}
