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

// ``` blocks. The plain block is always there first; highlight.js and rich.js
// come later and make it nicer, when they can.
import { copyButton } from "../core/copy-button.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn } from "../core/site.js";
import { isPolytoria, polytoriaPanel } from "./polytoria.js";

const MAX_COLOURED = 20_000;
const NUMBERED_FROM = 5;
const TREE_FROM = 20;
const PROMPT = "$";
const TERMINAL = ["console", "shell-session", "terminal"];

/** "js" -> "js"; anything that isn't one plain word -> "none". */
export const languageOf = (info) => (/^[\w-]{1,32}$/.test(info) ? info.toLowerCase() : "none");

const isCommand = (line) => line === PROMPT || line.startsWith(`${PROMPT} `);

/** [2, 3, 5] -> "2-3,5" */
export function lineRanges(numbers) {
  const ranges = [];
  for (const number of numbers) {
    const last = ranges.at(-1);
    if (last?.[1] === number - 1) last[1] = number;
    else ranges.push([number, number]);
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(",");
}

/** A terminal session: { code: without the "$ "s, output: which lines aren't commands }, or null. */
export function terminalSession(info, text) {
  if (!TERMINAL.includes(info.toLowerCase()) || text.length > MAX_COLOURED) return null;
  const lines = text.split("\n");
  if (!lines.some(isCommand)) return null;
  return {
    code: lines.map((line) => (isCommand(line) ? line.slice(PROMPT.length + 1) : line)).join("\n"),
    output: lineRanges(lines.flatMap((line, index) => (isCommand(line) ? [] : [index + 1]))),
  };
}

/** The value of a long ```json block that holds a list or an object, else null. */
export function jsonForTree(info, text) {
  if (info.toLowerCase() !== "json" || text.split("\n").length < TREE_FROM) return null;
  try {
    const value = JSON.parse(text);
    return typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/** A quiet button that stays pressed. onToggle may answer false: it didn't work. */
export function toggleButton(className, picture, label, onToggle) {
  const button = el("button", {
    type: "button", class: `button button-quiet ${className}`, icon: picture, "aria-pressed": "false",
    on: {
      async click() {
        const pressed = button.getAttribute("aria-pressed") !== "true";
        if (await onToggle(pressed) !== false) button.setAttribute("aria-pressed", String(pressed));
      },
    },
  }, label);
  return button;
}

function treeButton(pre, code, value) {
  let tree = null;
  return toggleButton("json-tree-toggle", "list", t("render.jsonTree"), async (wanted) => {
    try {
      tree ??= await (await import("./rich.js")).jsonTree(value);
    } catch (error) {
      console.warn("No JSON tree:", error);
      return false;
    }
    if (!tree.isConnected) pre.append(tree);
    tree.hidden = !wanted;
    code.hidden = wanted;
    return true;
  });
}

// What rich.js draws instead of the block, if anything.
function drawing(info, text) {
  if (info.toLowerCase() === "mermaid") return "mermaid";
  const isDot = ["graphviz", "dot"].includes(info.split(/\s/)[0].toLowerCase());
  if (isDot && moduleOptedIn("discourse-graphviz")) return "dot";
  return ["ansi", "console"].includes(info.toLowerCase()) && text.includes("\u001b") ? "ansi" : null;
}

/** The block, or for a Polytoria script [the block, its Run button].
 *  later: lists for what comes after the page is there, { coloured: [code], drawn: [{ kind, pre, code, text }] }, and plainLinks. */
export function codeBlock({ info, text: lines }, later) {
  const text = lines.join("\n");
  const kind = drawing(info, text);
  const session = kind ? null : terminalSession(info, text);
  const language = session ? "bash" : isPolytoria(info) ? "lua" : languageOf(kind === "ansi" ? "" : info);
  const coloured = session !== null || (language !== "none" && text.length <= MAX_COLOURED);
  // Prism may not touch the spaces: what you copy is what was written.
  const code = el("code", { class: `language-${language} no-whitespace-normalization${coloured && !session ? " match-braces" : ""}` }, session?.code ?? text);
  const tools = copyButton(() => code.textContent);
  const numbered = coloured && !session && lines.length >= NUMBERED_FROM;
  const pre = el("pre", {
    class: `post-codeblock${session ? " command-line" : ""}${numbered ? " line-numbers" : ""}`,
    data: session ? { prompt: PROMPT, output: session.output || null } : {},
  }, tools, code);
  const value = jsonForTree(info, text);
  // The tree makes links of its own.
  if (value && !later.plainLinks) tools.append(treeButton(pre, code, value));
  if (coloured) later.coloured.push(code);
  if (kind) later.drawn.push({ kind, pre, code, text });
  return isPolytoria(info) ? [pre, polytoriaPanel(text)] : pre;
}
