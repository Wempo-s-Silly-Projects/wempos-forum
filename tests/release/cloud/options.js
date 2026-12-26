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

// The shapes and small helpers of the local cloud (../local-cloud.js).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

export const STAMP = "COMMIT_SHA";
export const randomSecret = () => randomBytes(32).toString("hex");

export function changed(before, change = {}) {
  const merged = Object.entries({ ...before, ...change });
  return Object.fromEntries(merged.filter((entry) => entry[1] !== null));
}

export const without = (values, names) => Object.fromEntries(Object.entries(values).filter(([name]) => !(name in names)));

export function stampOf(source) {
  if (typeof source !== "string") return "baseline";
  try {
    return execFileSync("git", ["-C", source, "rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "baseline";
  }
}
