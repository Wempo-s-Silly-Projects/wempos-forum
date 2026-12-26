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

// Nothing the train prints or throws may carry the API token or a secret.
// Every error message and every line of child-process output goes through here.
import { stripVTControlCharacters } from "node:util";

export interface Scrubber {
  // Remembers one more value to hide.
  add(value: string): void;
  clean(text: string): string;
}

const HIDDEN = "[hidden]";
const SECRET_NAME = /TOKEN|SECRET|PASSWORD|PEPPER|CREDENTIAL|PRIVATE|API_?KEY/i;
// Shorter values ("on", "true") would blank out ordinary words.
const MIN_SECRET_LENGTH = 8;
const PATTERNS = [
  /\bBearer\s+[^\s"',]+/gi,
  // Cloudflare's scannable tokens, then JWTs (the asset upload uses one).
  /\bcf[a-z]{1,3}_[A-Za-z0-9_-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)?/g,
];

export function createScrubber(env: Readonly<Record<string, string | undefined>>): Scrubber {
  const secrets = new Set<string>();
  const add = (value: string): void => {
    for (const form of [value, value.trim(), encodeURIComponent(value)]) {
      if (form.length >= MIN_SECRET_LENGTH) secrets.add(form);
    }
  };
  for (const [name, value] of Object.entries(env)) if (value && SECRET_NAME.test(name)) add(value);
  const clean = (text: string): string => {
    // Colour codes first: one in the middle of a secret would hide it from us.
    let out = stripVTControlCharacters(text);
    // Longest first, so a secret that contains another one goes as a whole.
    for (const secret of [...secrets].sort((a, b) => b.length - a.length)) out = out.replaceAll(secret, HIDDEN);
    for (const pattern of PATTERNS) out = out.replace(pattern, HIDDEN);
    return out;
  };
  return { add, clean };
}

// The end of a command's output, where the error is, short enough for a log.
export function lastLines(text: string, lines = 15, chars = 1500): string {
  const kept = text.split("\n").map((line) => line.trimEnd()).filter((line) => line !== "").slice(-lines).join("\n");
  return kept.length > chars ? `...${kept.slice(-chars)}` : kept;
}
