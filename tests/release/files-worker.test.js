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

import assert from "node:assert/strict";
import { test } from "node:test";
import { filesWorkerArguments, putUpFilesWorker, wantedFilesWorker } from "../../scripts/release/files-worker.js";

const ROOT = new URL("../../", import.meta.url).pathname;

test("the files Worker goes up when it's missing or changed, and is left alone otherwise", async () => {
  const run = async ({ up = true, changed = false, works = true, name = "x-files" }) => {
    const deployed = [];
    const problem = await putUpFilesWorker({ name, env: "beta", since: "abc" }, {
      isUp: async () => up, hasChanged: () => changed, deploy: (env) => { deployed.push(env); return works; },
    });
    return [deployed.length, problem];
  };
  assert.deepEqual(await run({}), [0, null]);
  assert.deepEqual(await run({ name: null, up: false }), [0, null]);
  assert.deepEqual(await run({ up: false }), [1, null]);
  assert.deepEqual(await run({ changed: true }), [1, null]);
  assert.deepEqual(await run({ up: false, works: false }), [1, "x-files didn't go up"]);
  const broken = await putUpFilesWorker({ name: "x-files" }, { isUp: async () => { throw new Error("no answer"); } });
  assert.match(broken, /no answer/);
});

test("a site without the switch has no files Worker, and beta never puts up the live one", async () => {
  assert.equal(await wantedFilesWorker(ROOT, undefined), null);
  assert.deepEqual(filesWorkerArguments("beta").slice(-2), ["--env", "beta"]);
  assert.ok(!filesWorkerArguments(undefined).includes("--env"));
});
