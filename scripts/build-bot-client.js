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

// Writes clients/bot/forum.js: one method per address an API key can reach,
// with its types, from api/public-api/operations.js.
//
//   node scripts/build-bot-client.js
//
// tests/bot-client.test.js fails when the file is behind.
import { readFileSync, writeFileSync } from "node:fs";
import { KEY_SCOPES } from "../api/core/key-access.js";
import { GROUPS, OPERATIONS, OWN_TEXT } from "../api/public-api/operations.js";
import { SCHEMAS } from "../api/public-api/shapes.js";

const FILE = new URL("../clients/bot/forum.js", import.meta.url);
const TYPES = Object.freeze({ string: "string", integer: "number", number: "number", boolean: "boolean", null: "null", object: "object" });
const isName = (name) => /^[A-Za-z_$][\w$]*$/.test(name);

/** A JSON Schema as a JSDoc type. */
function typeOf(schema) {
  if (schema.$ref) return schema.$ref.split("/").at(-1);
  if (schema.anyOf) return schema.anyOf.map(typeOf).join(" | ");
  if ("const" in schema) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  if (Array.isArray(schema.type)) return schema.type.map((type) => typeOf({ ...schema, type })).join(" | ");
  if (schema.type === "array") return `Array<${typeOf(schema.items)}>`;
  if (schema.properties) {
    const fields = Object.entries(schema.properties).map(([name, part]) => `${isName(name) ? name : JSON.stringify(name)}${schema.required?.includes(name) ? "" : "?"}: ${typeOf(part)}`);
    return `{ ${fields.join(", ")} }`;
  }
  if (schema.additionalProperties) return `Record<string, ${typeOf(schema.additionalProperties)}>`;
  return TYPES[schema.type];
}

const answerType = ({ answers }) => [...new Set(Object.values(answers).map((schema) => (schema === null ? "null" : typeof schema === "string" ? "ArrayBuffer" : typeOf(schema))))].join(" | ");
const scopeNote = (key) => (key === OWN_TEXT ? "Scope: post for a post, reply for a reply." : `Scope: ${key}.`);

function method(operation) {
  const { name, summary, path, query, needs = [], body, key } = operation;
  const parts = [...path.matchAll(/\{([^}*]+)\*?\}/g)].map(([, part]) => part);
  const queryType = query && `{ ${Object.entries(query).map(([field, schema]) => `${field}${needs.includes(field) ? "" : "?"}: ${typeOf(schema)}`).join(", ")} }`;
  const needsBody = body && (body.required ?? []).length > 0;
  const args = [
    ...parts.map((part) => ({ type: part === "id" ? "number" : "string", call: part, name: part })),
    ...(query ? [needs.length ? { type: queryType, call: "query", name: "query" } : { type: queryType, call: "query = {}", name: "[query]" }] : []),
    ...(body ? [needsBody ? { type: typeOf(body), call: "body", name: "body" } : { type: typeOf(body), call: "body = {}", name: "[body]" }] : []),
  ];
  const address = path.replace(/\{([^}*]+)\*?\}/g, (_, part) => `\${encodeURIComponent(${part})}`);
  const sent = [...(query ? ["query"] : []), ...(body ? ["body"] : []), ...(["createPost", "createReply"].includes(name) ? ["neverTwice: true"] : [])];
  return [
    "  /**",
    `   * ${summary.replace(/\.$/, "")}. ${scopeNote(key)}`,
    ...args.map(({ type, name: shown }) => `   * @param {${type}} ${shown}`),
    `   * @returns {Promise<${answerType(operation)}>}`,
    "   */",
    `  ${name}(${args.map(({ call }) => call).join(", ")}) {`,
    `    return this.ask(${JSON.stringify(operation.method)}, ${address.includes("${") ? `\`${address}\`` : JSON.stringify(address)}${sent.length ? `, { ${sent.join(", ")} }` : ""});`,
    "  }",
  ].join("\n");
}

/** Only the shapes these methods speak of, and the ones inside those. */
function namedTypes(operations) {
  const used = new Set();
  const look = (schema) => {
    if (!schema || typeof schema !== "object") return;
    const name = schema.$ref?.split("/").at(-1);
    if (name && !used.has(name)) {
      used.add(name);
      look(SCHEMAS[name]);
    }
    Object.values(schema).forEach(look);
  };
  operations.forEach(({ answers, body }) => { look(answers); look(body); });
  return Object.keys(SCHEMAS).filter((name) => used.has(name));
}

export function clientSource() {
  const licence = readFileSync(new URL("../api/openapi.js", import.meta.url), "utf8").split("\n").slice(0, 19).join("\n");
  const operations = OPERATIONS.filter(({ key }) => key);
  const groups = Object.keys(GROUPS).map((group) => [group, operations.filter((operation) => operation.group === group)]).filter(([, found]) => found.length);
  return `${licence}

// Every call an API key can make, with what goes in and what comes back.
// Made by scripts/build-bot-client.js: change api/public-api/operations.js and
// run that, not this file. Scopes: ${KEY_SCOPES.join(", ")}.
import { ForumCaller } from "./request.js";

export { ForumError, readWebhook } from "./request.js";

${namedTypes(operations).map((name) => `/** @typedef {${typeOf(SCHEMAS[name])}} ${name} */`).join("\n")}

export class Forum extends ForumCaller {
${groups.map(([group, found]) => `  // ---- ${group.toLowerCase()} ----\n\n${found.map(method).join("\n\n")}`).join("\n\n")}
}
`;
}

if (import.meta.main) {
  writeFileSync(FILE, clientSource());
  console.log("wrote clients/bot/forum.js");
}
