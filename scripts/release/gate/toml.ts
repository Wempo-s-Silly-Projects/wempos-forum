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

// Parses wrangler.toml with wrangler's own reader, so the gate sees what a
// release sees. Needs no account and sends nothing.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Table = Readonly<Record<string, unknown>>;
export type ReadToml = (text: string) => Promise<Table>;

export function isTable(value: unknown): value is Table {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const readToml: ReadToml = async (text) => {
  const { experimental_readRawConfig: readRawConfig } = await import("wrangler");
  const folder = await mkdtemp(join(tmpdir(), "release-toml-"));
  try {
    const path = join(folder, "wrangler.toml");
    await writeFile(path, text);
    const rawConfig: unknown = readRawConfig({ config: path }).rawConfig;
    if (!isTable(rawConfig)) throw new Error("wrangler.toml didn't parse to a table");
    return rawConfig;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};
