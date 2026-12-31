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

// Not a real screen: every corner of JavaScript a screen may use, so each
// translation has to give the same answers as JavaScript.
import { el, act } from "web-to-native";

const LIMIT = 3;
const WORDS = ["one", "two", "three"];

function label({ name, type }, index) {
  const { first, last: object } = name ?? {};
  if (first && object) return `${first} ${object} #${index}`;
  if (type === "ghost") return "boo";
  else if (type) return type;
}

function pairs(left, right) {
  return [
    left + right, left - right, left * right, left / right, left % right,
    left < right, left <= right, left > right, left >= right, left === right, left !== right,
    left && right, left || right, left ?? right, Math.min(left, right), Math.max(left, right),
  ].map(String);
}

function alone(value) {
  return [
    String(value), Number(value), Boolean(value), !value, -value, +value, value == null, value != null, `<${value}>`,
    Math.floor(value), Math.ceil(value), Math.round(value), Math.abs(value),
  ].map(String);
}

function texts(value) {
  const parts = value.split(" ");
  return {
    length: value.length, first: value[0], third: value.slice(0, 3), end: value.slice(-4), middle: value.slice(2, -2), none: value.slice(5, 2),
    trim: value.trim(), up: value.toUpperCase(), down: value.toLowerCase(), has: value.includes("e"), at: value.indexOf("e"),
    starts: value.startsWith("he"), ends: value.endsWith("lo"), pad: value.padStart(12, "ab"), parts, back: parts.join("-"), whole: value.split(), more: value.concat("!"),
    odd: "quote \" slash \\ dollar $value ${LIMIT} line\n tab\t emoji 👩‍🚀 é \u202e end",
  };
}

function lists(items) {
  const small = items.filter((item) => item < LIMIT);
  const own = items.map((item, index) => {
    const twice = item * 2;
    if (index === 0) return "first";
    return { ...{ item, twice }, item: item + 1 };
  });
  return {
    small, own, found: items.find((item) => item > 1), lost: items.find((item) => item === "no") ?? "lost", some: items.some((item) => item === 2),
    every: items.every((item) => item > 0), spread: [0, ...items, ...WORDS, LIMIT], joined: items.join(), slice: items.slice(1), last: items[items.length - 1],
    text: String(items), has: items.includes(2), at: items.indexOf(2), real: [0, 1, "", "a", null].filter(Boolean), added: items.concat(9), self: items === items, copy: items.slice() === items,
  };
}

export function semantics(state) {
  const { values, words, items, people, when } = state;
  return el("div", { class: state.quiet ? "quiet" : null, title: undefined, hidden: false, size: 4, open: true },
    el("p", { text: "hello" }), null, false, undefined, 0, "", [["nested", [el("b", {}, 5)]]],
    people.map(label).map((name) => el("i", {}, name ?? "nobody")),
    state.missing?.deeper?.still ?? "fine", state.missing.length,
    el("button", { on: { click: () => act.go(when.id, LIMIT, { items }), contextmenu: () => { act.one(); act.two(when["id"]); } } }, "go"),
    el("pre", { data: { pairs: values.map((left) => values.map((right) => pairs(left, right))), alone: values.map(alone), words: words.map((word) => texts(word)), lists: lists(items) } }));
}
