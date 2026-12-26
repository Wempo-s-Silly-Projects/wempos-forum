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

// Boot loader (page speed, 2026-12-26). A classic script, the last thing in
// index.html's <body>: a classic script waits for the stylesheets above it,
// so by the time this runs the CSS is in and the server-painted first screen
// can show. Only then does it start the scripts and module hints kept inert in
// <template id="boot-modules">, in their order, so they never share a slow
// line with the CSS. Ones marked data-boot="later" (who's online, WebMCP)
// wait for the page's load event so they don't compete with the app's own
// modules either. No imports or exports: it must stay a plain script.

type BootDoc = Pick<Document, "getElementById" | "createElement" | "head" | "readyState">;
type BootWin = Pick<Window, "addEventListener">;

function bootCopy(doc: BootDoc, node: Element): HTMLElement | null {
  const tag = node.tagName.toLowerCase();
  if (tag === "script") {
    const script = doc.createElement("script");
    script.type = "module";
    script.src = node.getAttribute("src") ?? "";
    // Dynamic scripts default to async; app.js and friends keep their order.
    script.async = node.hasAttribute("async");
    return script.src ? script : null;
  }
  if (tag === "link") {
    const link = doc.createElement("link");
    link.rel = node.getAttribute("rel") ?? "";
    link.href = node.getAttribute("href") ?? "";
    const integrity = node.getAttribute("integrity");
    if (integrity) link.integrity = integrity;
    const crossOrigin = node.getAttribute("crossorigin");
    if (crossOrigin !== null) link.crossOrigin = crossOrigin;
    return link.href ? link : null;
  }
  return null;
}

function startBootModules(doc: BootDoc, win: BootWin): void {
  const template = doc.getElementById("boot-modules") as HTMLTemplateElement | null;
  if (!template || !template.content) return;
  const later: HTMLElement[] = [];
  for (const node of Array.from(template.content.children)) {
    const copy = bootCopy(doc, node);
    if (!copy) continue;
    if (node.getAttribute("data-boot") === "later") later.push(copy);
    else doc.head.append(copy);
  }
  if (!later.length) return;
  const startLater = () => { for (const copy of later) doc.head.append(copy); };
  if (doc.readyState === "complete") startLater();
  else win.addEventListener("load", startLater, { once: true });
}

if (typeof document !== "undefined" && typeof window !== "undefined") startBootModules(document, window);
