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

// The libraries the pages take from jsDelivr (the import map in index.html),
// kept on this machine for the browser check. Each file is checked against its
// pinned hash when it comes in, so every run gives the browser the same bytes
// and no page ever waits for the network.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { vendorPins } from "../../public/js/core/vendor.js";
import { ROOT } from "./server.js";

const FOLDER = join(ROOT, "node_modules", ".cache", "wempos-e2e-libraries");
const AT_ONCE = 8;
const TRIES = 3;

const pins = [...vendorPins(readFileSync(join(ROOT, "public", "index.html"), "utf8")).values()];
const fileOf = ({ integrity }) => join(FOLDER, integrity.replace(/[^a-z0-9]/gi, "_"));
const files = new Map(pins.map((pin) => [pin.url, fileOf(pin)]));

/** The kept copy of a library's address, or null when the forum doesn't pin that file. */
export const libraryFile = (url) => files.get(url.split("?")[0]) ?? null;

async function download({ url, integrity }) {
  const reply = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!reply.ok) throw new Error(`${url} answered ${reply.status}`);
  const bytes = Buffer.from(await reply.arrayBuffer());
  const [algorithm] = integrity.split("-");
  const hash = `${algorithm}-${createHash(algorithm).update(bytes).digest("base64")}`;
  if (hash !== integrity) throw new Error(`${url} isn't the file index.html pins`);
  return bytes;
}

async function keep(pin, tries = TRIES) {
  try {
    const bytes = await download(pin);
    // Whole or not at all, also when two runs start together.
    writeFileSync(`${fileOf(pin)}.${process.pid}`, bytes);
    renameSync(`${fileOf(pin)}.${process.pid}`, fileOf(pin));
  } catch (error) {
    if (tries <= 1) throw error;
    await keep(pin, tries - 1);
  }
}

/** Fetches the libraries this machine doesn't have yet. */
export async function fetchLibraries() {
  mkdirSync(FOLDER, { recursive: true });
  const missing = pins.filter((pin) => !existsSync(fileOf(pin)));
  for (let at = 0; at < missing.length; at += AT_ONCE) await Promise.all(missing.slice(at, at + AT_ONCE).map((pin) => keep(pin)));
}
