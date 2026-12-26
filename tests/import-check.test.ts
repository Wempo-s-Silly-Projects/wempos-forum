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

// `pnpm import:check`: the dry run counts what the real import would write.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, openAsBlob, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dryRun, missingTsv, reportText } from "../scripts/import-check.ts";
import type { UploadSource } from "../api/import/forums/upload-run.ts";

const ROOT = join(import.meta.dirname, "..");
const fixture = (path: string): string => join(ROOT, "tests", "fixtures", path);
const FILES: readonly (readonly [UploadSource, string])[] = [
  ["phpbb", "import-forums/phpbb33-backup.sql"], ["xenforo", "import-forums/xenforo2-phpmyadmin.sql"],
  ["mybb", "import-mybb/mybb18-phpmyadmin.sql"], ["flarum", "import-flarum/flarum1-mysqldump.sql"],
];
const cli = (...args: string[]) => spawnSync(process.execPath, [join(ROOT, "scripts", "import-check.ts"), ...args], { encoding: "utf8" });

for (const [source, path] of FILES) {
  test(`${source}: every missing item is in the list, and the counts agree`, async () => {
    const run = await dryRun(source, await openAsBlob(fixture(path)));
    assert.ok(run.summary.posts > 0 && run.summary.members > 0);
    const counted = Object.values(run.summary.missing).reduce((sum, n) => sum + (Number(n) || 0), 0);
    assert.equal(run.missing.length, counted);
    assert.equal(missingTsv(run.missing).trimEnd().split("\n").length, counted + 1);
    assert.match(reportText(run), /nothing was sent anywhere/);
  });
}

test("the command prints counts only: no emails, no password hashes, no post text", () => {
  const list = join(mkdtempSync(join(tmpdir(), "import-check-")), "missing.tsv");
  const run = cli("mybb", fixture("import-mybb/mybb18-phpmyadmin.sql"), "--list", list);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /would come over: \d+ posts/);
  assert.doesNotMatch(run.stdout + readFileSync(list, "utf8"), /example\.invalid|0123456789abcdef|\$2y\$/);
});

test("a wrong source, a missing file and the wrong kind of file each say so", () => {
  assert.equal(cli("vbulletin", "x.sql").status, 2);
  assert.equal(cli("phpbb").status, 2);
  assert.equal(cli("phpbb", "/nope/backup.sql").status, 1);
  const wrong = cli("phpbb", join(ROOT, "package.json"));
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /couldn't read that as a phpbb backup/);
});
