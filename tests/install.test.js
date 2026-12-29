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

// What a browser needs before it offers to install the forum as an app.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const PUBLIC = new URL("../public/", import.meta.url);
const read = (file) => readFileSync(new URL(file, PUBLIC), "utf8");

test("the page links a manifest that makes the forum installable", () => {
  const link = read("index.html").match(/<link rel="manifest" href="\/([^"]+)">/u);
  assert.ok(link, "index.html links the manifest");
  const manifest = JSON.parse(read(link[1]));

  assert.equal(manifest.name, "Wempo's Forum");
  assert.equal(manifest.display, "standalone");
  assert.deepEqual([manifest.id, manifest.start_url, manifest.scope], ["/", "/", "/"]);
  // Chromium asks for both of these sizes.
  for (const size of ["192x192", "512x512"]) assert.ok(manifest.icons.some((icon) => icon.sizes === size), `an icon of ${size}`);
  for (const { src } of manifest.icons) assert.ok(existsSync(new URL(src.slice(1), PUBLIC)), `${src} is there`);
});
