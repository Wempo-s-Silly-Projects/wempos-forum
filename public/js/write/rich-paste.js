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

// Pasting from a web page or a document keeps its bold, links and lists, as
// markdown. The library that does it is fetched with the first such paste,
// and reads the HTML without running or loading anything in it.
import { insertText } from "./field.js";

const LONGEST_HTML = 200_000;
// Worth it only when something in there is formatted.
const FORMATTED = /<(?:b|strong|i|em|u|s|del|strike|a|ul|ol|li|h[1-6]|pre|code|blockquote|p|div|br|table|tr)\b/i;
const DROPPED = [
  "script", "style", "noscript", "template", "iframe", "frame", "frameset", "object", "embed", "img", "picture", "source", "svg", "math", "canvas",
  "video", "audio", "track", "map", "form", "input", "button", "select", "option", "textarea", "head", "title", "meta", "link",
];

/** An address a post may link to, written so that it fits in [..](..), or null. */
export function linkTarget(href) {
  const address = String(href ?? "").trim();
  if (!/^(?:https?:|mailto:|\/(?!\/))/i.test(address)) return null;
  return address.replace(/\s/g, "%20").replaceAll("(", "%28").replaceAll(")", "%29");
}

function listItem(content, node) {
  const list = node.parentNode;
  const number = (Number(list.getAttribute?.("start")) || 1) + [...list.children].indexOf(node);
  const mark = list.nodeName === "OL" ? `${number}. ` : "- ";
  return mark + content.replace(/^\n+|\n+$/g, "").replaceAll("\n", "\n  ") + (node.nextSibling ? "\n" : "");
}

/** Turns HTML into markdown the way posts write it. */
export function converter(Turndown) {
  const service = new Turndown({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-", emDelimiter: "*", strongDelimiter: "**" });
  // Posts have no backslash escapes; they'd show.
  service.escape = (text) => text;
  service.addRule("dropped", { filter: DROPPED, replacement: () => "" });
  service.addRule("strike", { filter: ["del", "s", "strike"], replacement: (content) => (content.trim() ? `~~${content}~~` : content) });
  service.addRule("item", { filter: "li", replacement: listItem });
  service.addRule("link", {
    filter: "a",
    replacement(content, node) {
      const target = linkTarget(node.getAttribute("href"));
      return target && content.trim() ? `[${content}](${target})` : content;
    },
  });
  return (html) => service.turndown(html).trim();
}

/** The formatted side of a paste, or null when the browser should just paste. */
export function formattedHtml(clipboard) {
  if (!clipboard || clipboard.files.length || !clipboard.types.includes("text/html")) return null;
  const html = clipboard.getData("text/html");
  return html.length <= LONGEST_HTML && FORMATTED.test(html) ? html : null;
}

export function attachRichPaste(field) {
  field.addEventListener("paste", async (event) => {
    const html = formattedHtml(event.clipboardData);
    if (!html) return;
    event.preventDefault();
    const plain = event.clipboardData.getData("text/plain");
    const markdown = await import("/js/vendor/turndown.js").then(({ default: Turndown }) => converter(Turndown)(html)).catch(() => "");
    insertText(field, markdown || plain);
  });
}
