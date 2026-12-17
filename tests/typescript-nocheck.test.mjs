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

// TypeScript suppression manifest (docs/typescript.md). Every file that still
// starts with `// @ts-nocheck` is listed in typescript-nocheck.json, so the
// list can only shrink: a file comes off once it passes strict tsc, and a new
// file never goes on. NOCHECK_CAP only ever goes down. Browser source in
// src/client has its own list (typescript-nocheck-client.json) and cap, since it
// joined later (phase 4) with every file suppressed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const NOCHECK_CAP = 15;
const CLIENT_NOCHECK_CAP = 240;
const CLIENT_DIR = "src/client/";
const manifest = JSON.parse(readFileSync(new URL("typescript-nocheck.json", import.meta.url), "utf8"));
const clientManifest = JSON.parse(readFileSync(new URL("typescript-nocheck-client.json", import.meta.url), "utf8"));
const tsFiles = execFileSync("git", ["ls-files", "*.ts"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter((file) => file && !file.endsWith(".d.ts"));
const suppressed = tsFiles.filter((file) => /^\/\/ @ts-nocheck\b/m.test(readFileSync(ROOT + file, "utf8")));

test("the @ts-nocheck list never grows", () => {
  assert.ok(manifest.length <= NOCHECK_CAP, `${manifest.length} suppressed files; the cap is ${NOCHECK_CAP}`);
  assert.deepEqual([...manifest].sort(), manifest, "keep typescript-nocheck.json sorted");
});

test("every file with @ts-nocheck is in the manifest, and the other way round", () => {
  assert.deepEqual(suppressed.filter((file) => !file.startsWith(CLIENT_DIR)).sort(), manifest);
});

test("the browser @ts-nocheck list never grows", () => {
  assert.ok(clientManifest.length <= CLIENT_NOCHECK_CAP, `${clientManifest.length} suppressed files; the cap is ${CLIENT_NOCHECK_CAP}`);
  assert.deepEqual([...clientManifest].sort(), clientManifest, "keep typescript-nocheck-client.json sorted");
  assert.deepEqual(suppressed.filter((file) => file.startsWith(CLIENT_DIR)).sort(), clientManifest);
});

test("no other way to switch off type checks", () => {
  const ignored = tsFiles.filter((file) => /@ts-ignore\b/.test(readFileSync(ROOT + file, "utf8")));
  assert.deepEqual(ignored, [], "use @ts-expect-error with a reason instead");
});
