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

// Every switch and setting of the owner's panel, turned to each kind of value
// there is, plus back to its default. The names come from development's own
// lists, so a new setting is asked about the day it lands.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DAY = 86400;
const VALUES = [true, false, 0, 1, 7, -1, 1.5, 1e9, "", "general", "  a line\nof text ", "x".repeat(6000), "a|b", "latest|top", null, []];

function namesIn(baselineDir, file, pattern) {
  const path = ["ts", "js"].map((ext) => join(baselineDir, "api", "core", `${file}.${ext}`)).find(existsSync);
  return path ? [...readFileSync(path, "utf8").matchAll(pattern)].map((match) => match[1]) : [];
}

export function settingRequests(baselineDir) {
  const modules = namesIn(baselineDir, "modules", /^\s+id: "([a-z0-9-]+)"/gm);
  const settings = namesIn(baselineDir, "site-settings", /^\s+key: "([a-z0-9_]+)"/gm);
  const put = (viewer, world, fields, extra = {}) => ({ viewer, world, method: "PUT", path: "/api/admin/settings", body: JSON.stringify(fields), ...extra });
  const out = [];
  for (const key of modules) {
    for (const value of [true, false, "yes"]) for (const world of ["default", "modules-on"]) out.push(put("owner", world, { key, value }));
    // What the flick of one switch does to the pages people see.
    const flip = [false, true].map((value) => ({ viewer: "owner", method: "PUT", path: "/api/admin/settings", body: JSON.stringify({ key, value }) }));
    for (const step of flip) for (const path of ["/api/session", "/api/posts", "/api/posts/1", "/api/users/alice"]) {
      out.push({ viewer: "member", world: step === flip[0] ? "modules-on" : "default", method: "GET", path, before: [step] });
    }
  }
  for (const key of settings) {
    for (const value of VALUES) out.push(put("owner", "default", { key, value }));
    const first = { viewer: "owner", method: "PUT", path: "/api/admin/settings", body: JSON.stringify({ key, value: 7 }) };
    out.push(put("owner", "settings-flipped", { key, reset: true }), put("admin", "default", { key, value: 1 }), put("owner", "default", { key, value: 8 }, { before: [first], later: DAY }));
  }
  return out;
}
