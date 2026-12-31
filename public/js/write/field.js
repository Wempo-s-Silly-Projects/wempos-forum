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

// Changing the text in a box. What we put in goes in the way typing does, so
// Ctrl+Z takes it out again and everything that listens for "input" hears it.
const TALLEST_PX = 480;

const tell = (field) => field.dispatchEvent(new Event("input", { bubbles: true }));

/** The whole text, for a box nobody is typing in. There's no undo for this one. */
export function setText(field, text) {
  field.value = text;
  tell(field);
}

/** Swaps the letters from start to end for `text`; select: [from, to] afterwards, else the caret goes behind it. */
export function replaceRange(field, start, end, text, select = [start + text.length, start + text.length]) {
  const before = field.value;
  field.focus();
  field.setSelectionRange(start, end);
  if (before.slice(start, end) !== text) {
    // Old, but still the only way in that the browser can undo.
    document.execCommand(text ? "insertText" : "delete", false, text);
    if (field.value === before) {
      field.setRangeText(text, start, end, "end");
      tell(field);
    }
  }
  field.setSelectionRange(...select);
}

/** At the caret, over whatever is selected. */
export const insertText = (field, text) => replaceRange(field, field.selectionStart, field.selectionEnd, text);

const LONGEST_HTML = 200_000;
// Worth it only when something in there is formatted.
const FORMATTED = /<(?:b|strong|i|em|u|s|del|strike|a|ul|ol|li|h[1-6]|pre|code|blockquote|p|div|br|table|tr)\b/i;

/** The formatted side of a paste, or null when the browser should just paste. */
export function formattedHtml(clipboard) {
  if (!clipboard || clipboard.files.length || !clipboard.types.includes("text/html")) return null;
  const html = clipboard.getData("text/html");
  return html.length <= LONGEST_HTML && FORMATTED.test(html) ? html : null;
}

/** Pasting from a web page or a document keeps its bold, links and lists, as markdown. */
export function attachRichPaste(field) {
  field.addEventListener("paste", async (event) => {
    const html = formattedHtml(event.clipboardData);
    if (!html) return;
    event.preventDefault();
    const plain = event.clipboardData.getData("text/plain");
    const markdown = await import("./rich-paste.js").then(({ toMarkdown }) => toMarkdown(html)).catch(() => "");
    insertText(field, markdown || plain);
  });
}

/** The CSS makes the box grow with its text; this is for browsers that can't yet. */
export function growWithText(field) {
  if (CSS.supports("field-sizing", "content")) return;
  field.addEventListener("input", () => {
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, TALLEST_PX)}px`;
  });
}
