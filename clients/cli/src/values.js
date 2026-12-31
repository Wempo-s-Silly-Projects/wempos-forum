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

// Turns typed inputs into what the forum's API wants, and those into a request.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { Oops } from "./oops.js";

const UNITS = { m: 60, h: 3600, d: 86400, w: 604800 };

function whole(text, name) {
  if (!/^-?\d+$/.test(text)) throw new Oops(`${name} has to be a whole number, not "${text}".`);
  return Number(text);
}

/** "3h" from now, or a date. Seconds since 1970, like the forum counts. */
export function readTime(text, now) {
  const wait = /^\+?(\d+)([mhdw])$/.exec(text);
  if (wait) return now + Number(wait[1]) * UNITS[wait[2]];
  const at = /^\d{4}-\d\d-\d\d/.test(text) ? Date.parse(text) : NaN;
  if (Number.isNaN(at)) throw new Oops(`"${text}" isn't a time. try 2h, 3d or 2027-01-31T18:00.`);
  return Math.floor(at / 1000);
}

/** A post's number out of "12", "#12" or a link to it on this forum. */
export function readPost(text, site) {
  const number = /^#?(\d+)$/.exec(text)?.[1];
  if (number) return Number(number);
  const url = URL.canParse(text) ? new URL(text) : null;
  const linked = url && url.origin === site ? (/^#reply-(\d+)$/.exec(url.hash) ?? /^\/posts\/(\d+)/.exec(url.pathname))?.[1] : undefined;
  if (!linked) throw new Oops(`"${text}" isn't a post here. use its number or a link to it.`);
  return Number(linked);
}

function readSwitch(text, name) {
  if (["on", "yes", "true"].includes(text)) return true;
  if (["off", "no", "false"].includes(text)) return false;
  throw new Oops(`${name} is on or off, not "${text}".`);
}

function readJson(text, name) {
  try {
    return JSON.parse(text);
  } catch {
    // "hello" without the quotes JSON wants is still clear.
    if (/^[[{"]/.test(text)) throw new Oops(`${name} isn't valid JSON.`);
    return text;
  }
}

function readFile(path) {
  try {
    return { path, name: basename(path), bytes: readFileSync(path) };
  } catch (error) {
    throw new Oops(`couldn't read ${path}: ${error.code === "ENOENT" ? "there's no such file" : error.message}.`);
  }
}

const splitUp = (raw) => [raw].flat().flatMap((part) => part.split(",")).map((part) => part.trim()).filter(Boolean);

/**
 * One typed input as the forum wants it. `help` does what needs more than the
 * text: { site, now, memberId(name), tagIds(names), longText(arg, raw) }.
 */
export async function readValue(arg, raw, help) {
  const { type, name } = arg;
  switch (type) {
    case "": return raw;
    case "text": return help.longText(arg, raw);
    case "int": return whole(raw, name);
    case "hours": return whole(raw, name) * UNITS.h;
    case "ints": return splitUp(raw).map((part) => whole(part.replace(/^#/, ""), name));
    case "list": return Array.isArray(raw) ? raw : splitUp(raw);
    case "json": return readJson(raw, name);
    case "on": return readSwitch(raw, name);
    case "yes": return true;
    case "say": return arg.says;
    case "time": return readTime(raw, help.now);
    case "post": return readPost(raw, help.site);
    case "who": return /^#\d+$/.test(raw) ? Number(raw.slice(1)) : help.memberId(raw);
    case "tags": return help.tagIds(splitUp(raw));
    case "file": return [raw].flat().map(readFile);
    case "bytes": return readFile(raw).bytes;
    case "choice":
      if (!arg.choices.includes(raw)) throw new Oops(`${name} is one of: ${arg.choices.join(", ")}.`);
      return raw;
    default: throw new Error(`commands.txt: no such type ${type}`);
  }
}

/** `object` with `value` at "a.0.b". Numbers make lists. */
function withField(object, [key, ...rest], value) {
  const copy = Array.isArray(object) ? [...object] : { ...object };
  const inner = copy[key] ?? (/^\d+$/.test(rest[0] ?? "") ? [] : {});
  copy[key] = rest.length ? withField(inner, rest, value) : value;
  return copy;
}

/** What goes over the line: { method, path, json | files + fields | bytes }. */
export function buildRequest(command, values, fixed) {
  const inPath = new Set();
  const path = command.path.replace(/\{([\w-]+)\}/g, (_, name) => {
    inPath.add(name);
    return encodeURIComponent(String(values[name]));
  });
  const { method } = command;
  const sent = command.args.filter((arg) => values[arg.name] !== undefined && !inPath.has(arg.name));
  if (["GET", "SAVE"].includes(method)) {
    const query = new URLSearchParams();
    for (const [field, value] of Object.entries(fixed)) query.set(field, String(value));
    for (const { name, field } of sent) if (name !== "out") query.set(field, String(values[name]));
    return { method: "GET", path: query.size ? `${path}?${query}` : path };
  }
  const bytes = sent.find((arg) => arg.type === "bytes");
  if (bytes) return { method, path, bytes: values[bytes.name] };
  const files = sent.filter((arg) => arg.type === "file").map((arg) => ({ field: arg.field, files: values[arg.name] }));
  const start = Object.entries(fixed).reduce((all, [field, value]) => withField(all, field.split("."), value), {});
  const body = sent.filter((arg) => arg.type !== "file")
    .reduce((all, arg) => withField(all, arg.field.split("."), values[arg.name]), start);
  return files.length ? { method, path, files, fields: body } : { method, path, json: body };
}
