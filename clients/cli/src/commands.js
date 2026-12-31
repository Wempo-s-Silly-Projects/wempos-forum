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

// Reads commands.txt, and turns what somebody typed into one of its commands.
// commands.txt explains the format. The Rust version (clients/cli-rust) reads
// the same file the same way.
import { readFileSync } from "node:fs";
import { Oops } from "./oops.js";

const ARG = /^([[<]|--)([a-z][a-z-]*)(!)?(?::([^=\]>]*))?(?:=([\w.]+))?[\]>]?$/;
const FIXED = /^\{([\w.]+)(?:=(.*)|:(secret|code)(!)?)\}$/;
/** Inputs that have a value just by being there. */
const FLAGS = new Set(["yes", "say"]);
/** Inputs that may be typed without quotes when they come last. */
const LOOSE = new Set(["", "text"]);

function readArg(token) {
  const match = ARG.exec(token);
  if (!match) throw new Error(`commands.txt: can't read ${token}`);
  const [, open, name, bang, spec = "", field] = match;
  const said = /^say\((.*)\)$/.exec(spec);
  return {
    name, field: field ?? name, isOption: open === "--", isRequired: open === "<" || bang === "!",
    type: said ? "say" : spec.includes("|") ? "choice" : spec,
    says: said?.[1], choices: spec.includes("|") ? spec.split("|") : undefined,
  };
}

function readFixed(token) {
  const match = FIXED.exec(token);
  if (!match) throw new Error(`commands.txt: can't read ${token}`);
  const [, field, json, type, bang] = match;
  return type ? { field, type, isAlways: Boolean(bang) } : { field, value: JSON.parse(json) };
}

function readCommand(line, section) {
  const [usage, does, help] = line.split(" | ");
  const words = usage.split(" ");
  const firstArg = words.findIndex((word) => /^(?:[<[]|--)/.test(word));
  const at = firstArg < 0 ? words.length : firstArg;
  const [verb, path = "", ...rest] = does.split(" ");
  const isSelf = verb === "SELF";
  const md = rest.indexOf("md");
  return {
    words: words.slice(0, at), args: words.slice(at).map(readArg), usage, help, section,
    asksFirst: verb.startsWith("!"), method: verb.replace("!", ""), path: isSelf ? "" : path,
    uses: isSelf ? does.split(" ").slice(1) : [],
    fixed: isSelf ? [] : rest.filter((part) => part.startsWith("{")).map(readFixed),
    guestPage: isSelf || md < 0 ? undefined : rest[md + 1],
  };
}

export function readCatalogue(text = readFileSync(new URL("../commands.txt", import.meta.url), "utf8")) {
  const commands = [];
  const skipped = [];
  let section = "";
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) section = line.slice(3);
    else if (line.startsWith("~ ")) {
      const [address, why] = line.slice(2).split(" | ");
      const [method, path] = address.split(" ");
      skipped.push({ method, path, why });
    } else if (line && !line.startsWith("#")) commands.push(readCommand(line, section));
  }
  return { commands, skipped };
}

/** The command with the most words in common with the start of `typed`, or null. */
export function findCommand(commands, typed) {
  const fits = commands.filter(({ words }) => words.every((word, index) => typed[index] === word));
  return fits.reduce((best, one) => (one.words.length > (best?.words.length ?? 0) ? one : best), null);
}

/** A command's usage without the parts only the program needs. */
export const plainUsage = (usage) => usage.replace(/([[<]?)(--)?([a-z][a-z-]*)(!)?(?::([^=\]>\s]*))?(?:=[\w.]+)?([\]>]?)/g, (all, open, dashes, name, bang, type = "", close) => {
  if (!open && !dashes) return all;
  const value = type.includes("|") ? type : ["yes", ""].includes(type) || type.startsWith("say(") ? "" : type;
  const isBare = type === "yes" || type.startsWith("say(");
  if (!dashes) return `${open}${type.includes("|") ? type : name}${close}`;
  return `${bang ? "" : "["}--${name}${isBare ? "" : ` ${value || "..."}`}${bang ? "" : "]"}`;
});

const howTo = (command) => `it goes like this: ${plainUsage(command.usage)}`;

/**
 * What was typed after a command's own words, sorted: { name: raw value }.
 * An option that takes a list may come more than once and gives an array.
 */
export function sortInputs(command, typed) {
  const raw = {};
  const loose = [];
  let onlyLoose = false;
  for (let index = 0; index < typed.length; index += 1) {
    const word = typed[index];
    if (word === "--" && !onlyLoose) { onlyLoose = true; continue; }
    if (onlyLoose || !word.startsWith("--")) { loose.push(word); continue; }
    const equals = word.indexOf("=");
    const name = word.slice(2, equals < 0 ? undefined : equals);
    const arg = command.args.find((one) => one.isOption && one.name === name);
    if (!arg) throw new Oops(`there's no --${name} here. ${howTo(command)}`);
    if (FLAGS.has(arg.type)) {
      if (equals >= 0) throw new Oops(`--${name} doesn't take a value.`);
      raw[name] = true;
      continue;
    }
    if (equals < 0) index += 1;
    const value = equals < 0 ? typed[index] : word.slice(equals + 1);
    if (value === undefined) throw new Oops(`--${name} needs a value.`);
    const isMany = ["list", "ints", "file"].includes(arg.type);
    raw[name] = isMany ? [...(raw[name] ?? []), value] : value;
  }
  const places = command.args.filter((arg) => !arg.isOption);
  places.forEach((arg, index) => {
    const isLast = index === places.length - 1;
    const value = isLast && LOOSE.has(arg.type) && loose.length > index ? loose.slice(index).join(" ") : loose[index];
    if (value !== undefined) raw[arg.name] = value;
  });
  const last = places.at(-1);
  if (loose.length > places.length && !(last && LOOSE.has(last.type))) throw new Oops(`that's more than it takes. ${howTo(command)}`);
  const missing = command.args.find((arg) => arg.isRequired && raw[arg.name] === undefined);
  if (missing) throw new Oops(`${missing.isOption ? "--" : ""}${missing.name} is missing. ${howTo(command)}`);
  return raw;
}
