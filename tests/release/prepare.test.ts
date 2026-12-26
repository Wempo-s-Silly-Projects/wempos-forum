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

// scripts/release/prepare.ts on throwaway repositories: a "remote" and a clone.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { newEntries, releaseChangelog, unreleasedEntries } from "../../scripts/release/gate/changelog.ts";
import { setTopLevelVersion } from "../../scripts/release/gate/release-files.ts";
import { formatPrepared, prepareRelease, type Prepared, type PrepareOptions } from "../../scripts/release/prepare.ts";
import { CONFIG, makeRepo, type Repo } from "./gate-fixtures.ts";

const DEV_LOG = "# Changelog\n\n## [Unreleased]\n\n### Added\n\n- old thing\n\n## [5.0] - 2026-01-01\n\n- first\n";
const LIVE_LOG = "# Changelog\n\n## [Unreleased]\n\n## [5.1XTENDED] - 2026-12-20\n\nhi :3\n\n### Fixed\n\n- old fix\n\n## [5.0] - 2026-01-01\n\n- first\n";
const TYPES = "worker-configuration.d.ts";

interface World { readonly origin: Repo; readonly root: string; readonly clone: Repo }

// production = development's first commit with the release files on top.
function world(t: TestContext): World {
  const origin = makeRepo(t);
  origin.commit({ "wrangler.toml": CONFIG, "CHANGELOG.md": DEV_LOG, [TYPES]: "old", "app.ts": "1", "page.html": "a\n", "migrations/0001.sql": "CREATE TABLE a (id INTEGER);" });
  origin.git("checkout", "--quiet", "-b", "production");
  origin.commit({ "wrangler.toml": setTopLevelVersion(CONFIG, "5.1XTENDED"), "CHANGELOG.md": LIVE_LOG, [TYPES]: "live" });
  origin.git("checkout", "--quiet", "development");
  const clone = makeRepo(t);
  clone.commit({ "mine.txt": "work in progress" });
  clone.git("remote", "add", "origin", origin.root);
  return { origin, clone, root: clone.root };
}

function prepare(root: string, options: Partial<PrepareOptions> = {}): Promise<Prepared> {
  return prepareRelease({ root, ...options }, {
    today: () => "2026-12-26",
    generateTypes: async (folder) => { await writeFile(join(folder, TYPES), `types for ${(await readFile(join(folder, "wrangler.toml"), "utf8")).length}`); },
  });
}

test("builds a merge of both branches with development's files and production's name", async (t) => {
  const { origin, clone, root } = world(t);
  const development = origin.commit({
    "app.ts": "2", "migrations/0002.sql": "CREATE TABLE b (id INTEGER);", "CHANGELOG.md": DEV_LOG.replace("- old thing", "- new thing\n  on two lines\n- old thing"),
  }, "feat: two");
  await writeFile(join(root, "mine.txt"), "unsaved");
  const before = [clone.git("rev-parse", "HEAD"), clone.git("status", "--porcelain"), origin.git("for-each-ref")];
  const release = await prepare(root);
  assert.equal(clone.git("log", "-1", "--format=%P", release.commit), `${origin.git("rev-parse", "production")} ${development}`);
  assert.deepEqual(release.changed, ["CHANGELOG.md", TYPES, "wrangler.toml"]);
  assert.equal(clone.git("show", `${release.commit}:wrangler.toml`), CONFIG.replace("6.0 Alpha 3", "5.1XTENDED").trim());
  assert.equal(clone.git("show", `${release.commit}:app.ts`), "2");
  assert.equal(clone.git("show", `${release.commit}:CHANGELOG.md`), LIVE_LOG.replace("### Fixed", "### Added\n\n- new thing\n  on two lines\n\n### Fixed").trim());
  assert.deepEqual(release.migrations, ["migrations/0002.sql"]);
  assert.match(release.commits.join("\n"), /^[0-9a-f]{8} feat: two$/);
  assert.deepEqual([clone.git("rev-parse", "HEAD"), clone.git("status", "--porcelain"), origin.git("for-each-ref")], before, "nothing moved or was pushed");
  assert.equal(clone.git("worktree", "list").split("\n").length, 1);
});

test("the output says what's next and that production needs Wempo's OK", async (t) => {
  const { origin, root } = world(t);
  origin.commit({ "app.ts": "2" });
  const release = await prepare(root);
  const text = formatPrepared(release);
  assert.match(text, /not pushed anywhere/);
  assert.match(text, new RegExp(`${release.commit}:refs/heads/release/`));
  assert.ok(text.indexOf("Wempo's OK in his") < text.indexOf("refs/heads/production"));
  assert.doesNotMatch(text, /--force\b(?! )/);
});

test("the message carries only the trailers it's given", async (t) => {
  const { origin, clone, root } = world(t);
  origin.commit({ "app.ts": "2" });
  const plain = clone.git("log", "-1", "--format=%B", (await prepare(root)).commit);
  assert.match(plain, /^release: 5\.1XTENDED \(development [0-9a-f]{8}\)\n\n[\s\S]*No new migrations\.$/);
  const signed = await prepare(root, { trailers: ["Reviewed-by: Someone"], fetch: false });
  assert.equal(clone.git("log", "-1", "--format=%(trailers:only)", signed.commit), "Reviewed-by: Someone");
  await assert.rejects(prepare(root, { trailers: ["no colon"] }), /isn't a trailer/);
});

test("an edit made on production alone stops the release until it's dropped by name", async (t) => {
  const { origin, root } = world(t);
  origin.git("checkout", "--quiet", "production");
  origin.commit({ "page.html": "fixed by hand\n" }, "Update page.html");
  origin.git("checkout", "--quiet", "development");
  origin.commit({ "app.ts": "2" });
  await assert.rejects(prepare(root), /page\.html[\s\S]*--drop/);
  await assert.rejects(prepare(root, { drop: ["app.ts"] }), /page\.html/);
  assert.deepEqual((await prepare(root, { drop: ["page.html"] })).dropped, ["page.html"]);
  origin.commit({ "page.html": "fixed by hand\n" }, "bring it over");
  assert.deepEqual((await prepare(root)).dropped, []);
});

test("another production setting in wrangler.toml isn't lost quietly", async (t) => {
  const { origin, root } = world(t);
  origin.git("checkout", "--quiet", "production");
  origin.commit({ "wrangler.toml": setTopLevelVersion(CONFIG, "5.1XTENDED").replace("[vars]", '[vars]\nEXTRA = "1"') });
  origin.git("checkout", "--quiet", "development");
  origin.commit({ "app.ts": "2" });
  await assert.rejects(prepare(root), /wrangler\.toml/);
});

test("nothing new on development means no release", async (t) => {
  await assert.rejects(prepare(world(t).root), /already has everything/);
});

test("a failure leaves no worktree behind", async (t) => {
  const { origin, clone, root } = world(t);
  origin.commit({ "app.ts": "2" });
  const broken = prepareRelease({ root }, { generateTypes: () => Promise.reject(new Error("boom")) });
  await assert.rejects(broken, /boom/);
  assert.equal(clone.git("worktree", "list").split("\n").length, 1);
});

test("only the first, top-level VERSION changes", () => {
  const edited = setTopLevelVersion(CONFIG, "7");
  assert.equal(edited.split("6.0 Alpha 3").length, 2);
  assert.ok(edited.indexOf('VERSION = "7"') < edited.indexOf("[env.beta]"));
  assert.throws(() => setTopLevelVersion('[env.beta.vars]\nVERSION = "1"\n', "7"), /no top-level \[vars\]/);
  assert.throws(() => setTopLevelVersion('[vars]\nA = "1"\n[env.beta.vars]\nVERSION = "1"\n', "7"), /no VERSION line/);
  assert.throws(() => setTopLevelVersion(CONFIG, 'x"\nEVIL = "1'), /isn't usable/);
});

test("changelog: new since the last release, and not already on production", () => {
  const development = "## [Unreleased]\n\n### Added\n\n- a\n- b\n  more\n\n### Fixed\n\n- old  fix\n- c\n\n## [1]\n\n- z\n";
  assert.equal(unreleasedEntries(development).length, 4);
  const fresh = newEntries(development, "## [Unreleased]\n\n### Added\n\n- a\n", LIVE_LOG);
  assert.deepEqual(fresh, [{ heading: "Added", text: "- b\n  more" }, { heading: "Fixed", text: "- c" }]);
});

test("changelog: a version without a section gets one under [Unreleased]", () => {
  const text = releaseChangelog(LIVE_LOG, "5.2", "2026-12-26", [{ heading: "Fixed", text: "- x" }, { heading: "Fixed", text: "- y" }]);
  assert.match(text, /## \[Unreleased\]\n\n## \[5\.2\] - 2026-12-26\n\n### Fixed\n\n- x\n- y\n\n## \[5\.1XTENDED\]/);
  assert.ok(text.endsWith(LIVE_LOG.slice(LIVE_LOG.indexOf("## [5.1XTENDED]"))));
});
