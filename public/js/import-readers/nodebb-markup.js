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

// A NodeBB post, which is markdown already -> the same text without its
// pictures: those from the old forum's own uploads are attached, one from
// elsewhere stays a link. Code is left alone. Every pattern stops after a
// set number of characters, so a hostile post takes no longer than its length.
import { safeLink } from "./html-text.js";

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LABEL = "((?:\\\\.|[^\\\\\\[\\]\\n]){0,500})";
const TARGET = "\\(\\s{0,9}<?((?:[^\\s()<>]|\\([^\\s()<>]{0,200}\\)){1,2000})>?(?:\\s{1,9}(?:\"[^\"\\n]{0,500}\"|'[^'\\n]{0,500}'))?\\s{0,9}\\)";
const PICTURE = new RegExp(`!\\[${LABEL}\\]${TARGET}`, "y");
/** A picture that is a link: only the picture counts. */
const LINKED_PICTURE = new RegExp(`\\[!\\[${LABEL}\\]${TARGET}\\]${TARGET}`, "y");
const LINK = new RegExp(`\\[${LABEL}\\]${TARGET}`, "y");
const UPLOADS = /^\/(?:[^/]+\/){0,5}?uploads\/./;

/** The address of an upload of the old forum's, and the path it is known by;
 *  null for any other address. `base` is the old forum's address, if known. */
export function ownUpload(target, base) {
  const site = base === undefined ? null : URL.parse(base);
  const url = URL.parse(target, "https://old.invalid");
  if (!url || (url.host !== "old.invalid" && url.host !== site?.host) || !UPLOADS.test(url.pathname)) return null;
  const folder = site?.pathname.replace(/\/+$/, "") ?? "";
  const path = url.pathname.startsWith(`${folder}/`) ? url.pathname : folder + url.pathname;
  return { path: path.slice(path.indexOf("/uploads/")), url: site ? site.origin + path : undefined };
}

function fileName(path) {
  const last = path.split("/").pop();
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** { id, filename, mime, size, url } as attachmentParts takes it. */
export const asAttachment = ({ path, url }) => ({ id: path, filename: fileName(path), mime: "", size: 0, url });

function matchAt(pattern, text, at) {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

/** How many of the same character stand here. */
function runLength(text, at) {
  let end = at;
  while (text[end] === text[at]) end += 1;
  return end - at;
}

/** Where every run of backticks of a length starts, first one last. */
function tickRuns(text) {
  const runs = new Map();
  for (let at = text.indexOf("`"); at !== -1;) {
    const size = runLength(text, at);
    if (runs.has(size)) runs.get(size).push(at);
    else runs.set(size, [at]);
    at = text.indexOf("`", at + size);
  }
  for (const starts of runs.values()) starts.reverse();
  return runs;
}

/** Text without code blocks. `found` = { base, uploads: Map, remoteImages }. */
function convertText(text, found) {
  const runs = tickRuns(text);
  let out = "";
  let at = 0;
  const keep = (size) => {
    out += text.slice(at, at + size);
    at += size;
  };
  while (at < text.length) {
    const char = text[at];
    if (char === "\\") keep(2);
    else if (char === "`") {
      const size = runLength(text, at);
      const starts = runs.get(size) ?? [];
      while (starts.length > 0 && starts.at(-1) <= at) starts.pop();
      keep(starts.length > 0 ? starts.at(-1) + size - at : size);
    } else if (char === "!" || char === "[") {
      const picture = matchAt(LINKED_PICTURE, text, at) ?? matchAt(PICTURE, text, at);
      const match = picture ?? matchAt(LINK, text, at);
      if (!match) {
        keep(1);
        continue;
      }
      const [whole, label, target] = match;
      const upload = ownUpload(target, found.base);
      if (upload) found.uploads.set(upload.path, upload);
      if (upload) out += picture ? "" : label;
      else if (picture) {
        out += safeLink(label, target);
        found.remoteImages.push(target);
      } else out += whole;
      at += whole.length;
    } else {
      let next = at + 1;
      while (next < text.length && !"\\`![".includes(text[next])) next += 1;
      keep(next - at);
    }
  }
  return out;
}

/** { text, attachments, remoteImages } of a post's markdown. */
export function convertNodebbText(markdown, base) {
  const found = { base, uploads: new Map(), remoteImages: [] };
  const parts = [];
  let lines = [];
  let fence = null;
  const flush = () => {
    if (lines.length > 0) parts.push(fence ? lines.join("\n") : convertText(lines.join("\n"), found));
    lines = [];
  };
  for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const mark = FENCE.exec(line)?.[1];
    if (!fence && mark) {
      flush();
      fence = mark;
      lines.push(line);
    } else if (fence && mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) {
      lines.push(line);
      flush();
      fence = null;
    } else lines.push(line);
  }
  flush();
  return { text: parts.join("\n").trim(), attachments: [...found.uploads.values()].map(asAttachment), remoteImages: found.remoteImages };
}
