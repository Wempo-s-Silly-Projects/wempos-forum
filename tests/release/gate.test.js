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

// scripts/release/gate.js against real throwaway git repositories. What it says
// about wrangler's settings is in gate-config.test.js.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { askLiveCommit, formatGate, isGreen } from "../../scripts/release/gate.js";
import { createGit, readAt } from "../../scripts/release/gate/git.js";
import { assertStops, run, setup, TABLE } from "./gate-setup.js";
import { REST_PACK, START_PACK } from "../../scripts/app-pack.js";
import { APPS } from "../../scripts/release/gate/apps.js";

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

test("files the build writes again itself may be left over, nothing beside them", async (t) => {
  assert.deepEqual(APPS.forum.rebuiltAssets, [START_PACK, REST_PACK].map((path) => `public${path}`));
  const state = setup(t);
  mkdirSync(join(state.repo.root, "public/js"), { recursive: true });
  writeFileSync(join(state.repo.root, ".git/info/exclude"), "/public/js/app-pack-*.bin\n");
  for (const path of APPS.forum.rebuiltAssets) writeFileSync(join(state.repo.root, path), "");
  assert.ok(isGreen(await run(state, state.live)));
  writeFileSync(join(state.repo.root, "public/js/app-pack-more.bin"), "");
  assertStops(await run(state, state.live), "checkout", /would ship with the assets: public\/js\/app-pack-more\.bin$/);
});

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
  const asked = [];
  let broken = true;
  const git = (args) => {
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
