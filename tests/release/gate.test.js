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

<<<<<<< HEAD:tests/release/gate.test.ts
// scripts/release/gate.ts against real throwaway git repositories. What it says
// about wrangler's settings is in gate-config.test.ts.
=======
// scripts/release/gate.js against real throwaway git repositories.
>>>>>>> origin/claude/project-thread-d14gsv:tests/release/gate.test.js
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
<<<<<<< HEAD:tests/release/gate.test.ts
import { askLiveCommit, formatGate, isGreen } from "../../scripts/release/gate.ts";
import { createGit, readAt, type Git } from "../../scripts/release/gate/git.ts";
import { assertStops, run, setup, TABLE } from "./gate-setup.ts";
=======
import { askLiveCommit, createGate, formatGate, isGreen } from "../../scripts/release/gate.js";
import { createGit } from "../../scripts/release/gate/git.js";
import { CONFIG, fakeClock, fakeGitHub, GREEN, makeRepo } from "./gate-fixtures.js";

const TABLE = "CREATE TABLE posts (id INTEGER PRIMARY KEY, body TEXT);\n";
const START = { "wrangler.toml": CONFIG, "migrations/0001_a.sql": TABLE, ".gitignore": "/public/js/vendor/*\n*.tmp\n", "public/a.txt": "a" };

function setup(t) {
  const repo = makeRepo(t);
  return { repo, live: repo.commit(START) };
}

function run({ repo, live }, commit, options = {}, env = {}) {
  const gate = createGate(options, { fetch: fakeGitHub(() => GREEN), clock: fakeClock(), env });
  return gate({ app: "forum", root: repo.root, commit, liveCommit: live });
}

function assertStops(results, name, detail) {
  const stopped = results.filter(({ ok }) => !ok);
  assert.deepEqual(stopped.map((result) => result.name), [name], formatGate(results));
  assert.match(stopped[0]?.detail ?? "", detail);
}
>>>>>>> origin/claude/project-thread-d14gsv:tests/release/gate.test.js

test("a clean fast-forward with additions only is green", async (t) => {
  const state = setup(t);
  const commit = state.repo.commit({ "migrations/0002_b.sql": "ALTER TABLE posts ADD COLUMN mood TEXT;" });
  const results = await run(state, commit);
  assert.ok(isGreen(results), formatGate(results));
  assert.match(formatGate(results), /0002_b\.sql[\s\S]*GATE GREEN\n$/);
});

test("the live commit may be the short one /api/version gives", async (t) => {
  const state = setup(t);
  const results = await run({ ...state, live: state.live.slice(0, 8) }, state.repo.commit({ "a.txt": "1" }));
  assert.ok(isGreen(results), formatGate(results));
});

test("no results is not green", () => assert.equal(isGreen([]), false));

test("short, unknown and non-commit SHAs stop", async (t) => {
  const state = setup(t);
  const tree = state.repo.git("rev-parse", "HEAD^{tree}");
  for (const commit of [state.live.slice(0, 12), "0".repeat(40), tree, "HEAD", "--help"]) {
    assertStops(await run(state, commit), "commit", /full 40|isn't a commit/);
  }
});

test("a commit that doesn't contain the live one stops", async (t) => {
  const state = setup(t);
  const newer = state.repo.commit({ "hotfix.txt": "x" });
  state.repo.git("checkout", "--quiet", "--detach", state.live);
  const sideways = state.repo.commit({ "b.txt": "x" });
  assertStops(await run({ ...state, live: newer }, sideways), "fast-forward", /not a fast-forward/);
  assertStops(await run({ ...state, live: "f".repeat(40) }, sideways), "fast-forward", /isn't in this checkout/);
});

test("a checkout with anything extra in it stops", async (t) => {
  const state = setup(t);
  const { root, git } = state.repo;
  writeFileSync(join(root, "stray.js"), "");
  assertStops(await run(state, state.live), "checkout", /stray\.js/);
  git("clean", "-fq");
  writeFileSync(join(root, "public/a.txt"), "changed");
  assertStops(await run(state, state.live), "checkout", /public\/a\.txt/);
  git("update-index", "--assume-unchanged", "public/a.txt");
  assertStops(await run(state, state.live), "checkout", /told to ignore/);
  git("update-index", "--no-assume-unchanged", "public/a.txt");
  git("checkout", "--quiet", "--", ".");
  writeFileSync(join(root, "public/ignored.tmp"), "");
  assertStops(await run(state, state.live), "checkout", /would ship[\s\S]*ignored\.tmp/);
});

test("pnpm may tidy its own settings during the install, and nothing else", async (t) => {
  const state = setup(t);
  const base = state.repo.commit({ "pnpm-workspace.yaml": "a: 1\n", "package.json": "{}\n" });
  writeFileSync(join(state.repo.root, "pnpm-workspace.yaml"), "a: 2\n");
  assert.equal((await run(state, base)).find(({ name }) => name === "checkout")?.ok, true);
  writeFileSync(join(state.repo.root, "package.json"), "[]\n");
  assertStops(await run(state, base), "checkout", /has changes: package\.json$/);
});

test("the vendor cache may be there, another commit may not", async (t) => {
  const state = setup(t);
  mkdirSync(join(state.repo.root, "public/js/vendor"), { recursive: true });
  writeFileSync(join(state.repo.root, "public/js/vendor/lib.js"), "");
  assert.ok(isGreen(await run(state, state.live)));
  state.repo.commit({ "b.txt": "x" });
  assertStops(await run(state, state.live), "checkout", /the checkout is at/);
});

<<<<<<< HEAD:tests/release/gate.test.ts
=======
const CONFIG_CASES = [
  ["another worker", 'name = "wempos-forum"\n', 'name = "other"\n', "same worker", /top-level name/],
  ["another route", '"wempos-forum.com", c', '"www.wempos-forum.com", c', "same worker", /top-level routes/],
  ["another database", '"prod-id"', '"new-id"', "same worker", /top-level d1/],
  ["an empty version", 'VERSION = "6.0 Alpha 3"\n\n[[d1', 'VERSION = " "\n\n[[d1', "release settings", /VERSION is empty/],
  ["maintenance mode", "[vars]\n", '[vars]\nMAINTENANCE_MODE = "on"\n', "release settings", /MAINTENANCE_MODE/],
  ["every script through the Worker", "[vars]\n", '[assets]\nrun_worker_first = true\n\n[vars]\n', "release settings", /run_worker_first/],
  ["a route list without the scripts", "[vars]\n", '[assets]\nrun_worker_first = ["/*", "!/fonts/*"]\n\n[vars]\n', "release settings", /run_worker_first/],
  ["maintenance mode set to off", "[vars]\n", '[vars]\nMAINTENANCE_MODE = "off"\n', "release settings", /MAINTENANCE_MODE/],
];
for (const [what, from, to, name, detail] of CONFIG_CASES) {
  test(`wrangler.toml with ${what} stops`, async (t) => {
    const state = setup(t);
    assert.ok(CONFIG.includes(from));
    assertStops(await run(state, state.repo.commit({ "wrangler.toml": CONFIG.replace(from, to) })), name, detail);
  });
}

test("an acknowledged change passes, but only that one", async (t) => {
  const state = setup(t);
  const commit = state.repo.commit({ "wrangler.toml": CONFIG.replace('"prod-id"', '"new-id"') });
  assert.ok(isGreen(await run(state, commit, { acknowledge: ["d1"] })));
  assertStops(await run(state, commit, { acknowledge: ["name"] }), "same worker", /top-level d1/);
});

test("beta's settings on top stop even when acknowledged", async (t) => {
  const state = setup(t);
  const commit = state.repo.commit({ "wrangler.toml": CONFIG.replace('"prod-id"', '"beta-id"') });
  assertStops(await run(state, commit, { acknowledge: ["d1"] }), "release settings", /\[env\.beta\]'s database/);
});

test("a wrangler.toml that doesn't parse stops", async (t) => {
  const state = setup(t);
  const results = await run(state, state.repo.commit({ "wrangler.toml": "name = \n[[" }));
  assert.equal(isGreen(results), false);
  assert.equal(results.find(({ name }) => name === "release settings")?.ok, false);
});

test("whatever makes wrangler read another config stops", async (t) => {
  const state = setup(t);
  assertStops(await run(state, state.live, {}, { CLOUDFLARE_ENV: "beta" }), "release settings", /CLOUDFLARE_ENV/);
  const ignoring = state.repo.commit({ ".gitignore": ".env\n.wrangler/\n" });
  writeFileSync(join(state.repo.root, ".env"), "SECRET_THING=hunter2\nCLOUDFLARE_ENV=beta\n");
  const results = await run(state, ignoring);
  assertStops(results, "release settings", /set in \.env/);
  assert.doesNotMatch(formatGate(results), /hunter2/);
  writeFileSync(join(state.repo.root, ".env"), "");
  mkdirSync(join(state.repo.root, ".wrangler/deploy"), { recursive: true });
  writeFileSync(join(state.repo.root, ".wrangler/deploy/config.json"), "{}");
  assertStops(await run(state, ignoring), "release settings", /would be used instead/);
});

>>>>>>> origin/claude/project-thread-d14gsv:tests/release/gate.test.js
test("shipped migrations can't change, vanish or be renamed", async (t) => {
  const state = setup(t);
  const edited = state.repo.commit({ "migrations/0001_a.sql": `${TABLE}-- a note\n` });
  assertStops(await run(state, edited), "shipped migrations", /0001_a\.sql changed/);
  const gone = state.repo.commit({ "migrations/0001_a.sql": null, "migrations/0001_b.sql": "SELECT 1;" });
  assertStops(await run(state, gone), "shipped migrations", /0001_a\.sql is gone/);
});

test("a destructive migration stops, and a contract comment needs a live commit", async (t) => {
  const state = setup(t);
  const drop = "ALTER TABLE posts DROP COLUMN body;";
  const expand = state.repo.commit({ "migrations/0002_drop.sql": drop });
  assertStops(await run(state, expand), "new migrations", /0002_drop\.sql:1 unsafe \[drop-column\]/);
  const early = state.repo.commit({ "migrations/0002_drop.sql": `-- release: contract after ${expand.slice(0, 8)}\n${drop}` });
  assertStops(await run(state, early), "new migrations", /isn't live yet/);
  const ready = state.repo.commit({ "migrations/0002_drop.sql": `-- release: contract after ${state.live.slice(0, 8)}\n${drop}` });
  assert.ok(isGreen(await run(state, ready)));
  const tagged = state.repo.commit({ "migrations/0002_drop.sql": `-- release: contract after 5.1XTENDED\n${drop}` });
  assertStops(await run(state, tagged), "new migrations", /5\.1XTENDED isn't live/);
  state.repo.git("tag", "v5.1XTENDED", state.live);
  assert.ok(isGreen(await run(state, tagged)));
});

test("the live commit comes from /api/version, and anything unclear stops", async (t) => {
  const { repo, live } = setup(t);
  const git = createGit(repo.root);
  const answer = (body, status = 200) => () => Promise.resolve(Response.json(body, { status }));
  assert.equal(await askLiveCommit("forum", git, answer({ commit: live.slice(0, 7) })), live);
  await assert.rejects(askLiveCommit("forum", git, answer({ commit: "" })), /names no commit/);
  await assert.rejects(askLiveCommit("forum", git, answer({ commit: "abcdef12" })), /names no commit/);
  await assert.rejects(askLiveCommit("forum", git, answer({}, 503)), /503; pass --live/);
  await assert.rejects(askLiveCommit("forum", git, () => Promise.reject(new Error("offline"))), /didn't answer/);
});

test("a full SHA's files are read once, a failed read or a name again", async () => {
  const asked: string[] = [];
  let broken = true;
  const git: Git = (args) => {
    asked.push(args.join(" "));
    return Promise.resolve(broken ? { status: 1, stdout: "", stderr: "no" } : { status: 0, stdout: "text", stderr: "" });
  };
  const sha = "a".repeat(40);
  await assert.rejects(readAt(git, sha, "a.txt"), /failed/);
  broken = false;
  assert.deepEqual([await readAt(git, sha, "a.txt"), await readAt(git, sha, "a.txt")], ["text", "text"]);
  assert.equal(asked.length, 2);
  await readAt(git, sha, "b.txt");
  await readAt(git, "HEAD", "a.txt");
  await readAt(git, "HEAD", "a.txt");
  assert.equal(asked.length, 5);
});
