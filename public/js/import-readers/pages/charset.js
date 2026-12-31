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

// The bytes of a saved page -> text, in the page's own character set.

const HEAD_BYTES = 4096;
const BOMS = [["utf-8", 0xef, 0xbb, 0xbf], ["utf-16le", 0xff, 0xfe], ["utf-16be", 0xfe, 0xff]];
const IN_META = /<meta\b[^>]*?\bcharset\s*=\s*["']?\s*([\w:.+-]+)/i;
const IN_XML = /^\s*<\?xml\b[^>]*?\bencoding\s*=\s*["']([\w:.+-]+)/i;
/** What the old forums wrote when they wrote nothing at all. */
const LAST_GUESS = "windows-1252";

function decoder(label, options) {
  try {
    return new TextDecoder(label, options);
  } catch {
    return null;
  }
}

const isUtf8 = (bytes) => {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
};

/** What the page says about itself. A page that can be read as plain bytes
 *  isn't UTF-16, whatever it claims (the browsers' own rule). */
function declared(bytes) {
  const head = new TextDecoder(LAST_GUESS).decode(bytes.subarray(0, HEAD_BYTES));
  const label = (IN_META.exec(head) ?? IN_XML.exec(head))?.[1];
  if (!label) return null;
  if (/^utf-?16/i.test(label)) return "utf-8";
  return decoder(label) ? label : null;
}

export function decodePage(bytes, fromHeader) {
  const bom = BOMS.find(([, ...mark]) => mark.every((x, i) => bytes[i] === x));
  if (bom) return new TextDecoder(bom[0]).decode(bytes);
  let label = fromHeader && decoder(fromHeader) ? fromHeader : null;
  const own = declared(bytes);
  // Many servers put UTF-8 on everything. When it isn't, believe the page.
  if (!label || (own && decoder(label).encoding === "utf-8" && !isUtf8(bytes))) label = own ?? label;
  return new TextDecoder(label ?? (isUtf8(bytes) ? "utf-8" : LAST_GUESS)).decode(bytes);
}
