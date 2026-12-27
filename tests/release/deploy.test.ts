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
import { betaGate, liveIsBroken, parseRequest, parseSteps, requireIntent, summary, trainOptions } from "../../scripts/release/deploy.ts";
import { acknowledged, directReason, isOurs, plainArguments, readIdentity, SITES } from "../../scripts/release/route.ts";
import { VERSION_CHECK } from "../../scripts/release/smoke/checks-deployment.ts";
import type { CheckResult, TrainReport } from "../../scripts/release/types.ts";

const check = (name: string, ok: boolean): CheckResult => ({ name, ok, ms: 0, detail: "why" });

test("percentage steps must rise and stay below 100", () => {
  assert.deepEqual(parseSteps(undefined), []);
  assert.deepEqual(parseSteps(" 10, 50 "), [10, 50]);
  for (const wrong of ["50,10", "0", "100", "ten", "10,,50", "1.5", "-5"]) assert.throws(() => parseSteps(wrong), /RELEASE_STEPS/);
});

test("nobody releases by running the wrong file or building the wrong branch", () => {
  const build = (branch: string) => ({ WORKERS_CI: "1", WORKERS_CI_BRANCH: branch });
  assert.throws(() => requireIntent({}, false, false), /--by-hand/);
  assert.throws(() => requireIntent({ CI: "true" }, true, false), /--by-hand/);
  assert.throws(() => requireIntent(build("development"), false, false), /must not deploy production/);
  assert.throws(() => requireIntent(build("production"), true, false), /must not deploy beta/);
  assert.throws(() => requireIntent({ WORKERS_CI: "1" }, false, false), /must not deploy production/);
  requireIntent(build("production"), false, false);
  requireIntent(build("development"), true, false);
  requireIntent({}, false, true);
});

test("beta is stopped by a broken checkout and only warned about the rest", async () => {
  const notes: string[] = [];
  const results = [check("commit", true), check("checkout", false), check("new migrations", false)];
  const seen = await betaGate(async () => results, (text) => notes.push(text))({ app: "forum", root: "", commit: "", liveCommit: "" });
  assert.deepEqual(seen.map(({ name }) => name), ["commit", "checkout"]);
  assert.deepEqual(notes, ["beta only warns: new migrations: why"]);
});

test("the summary says who got the new version", () => {
  const report: TrainReport = {
    app: "forum", commit: "c", outcome: "rolled-back", reason: "thread view (500)", stable: "old", candidate: "new",
    peakPercentage: 10, warnings: ["look here"], events: [],
  };
  assert.match(summary(report), /^ROLLED BACK: up to 10% .*\nreason: thread view \(500\)\nold version: old\nnew version: new\nwarning: look here\nwarning: the newest upload is the build that failed.*$/s);
  assert.match(summary({ ...report, outcome: "stopped", candidate: null }), /no visitor ever got[^]*never uploaded/);
});

test("a release whose crons stayed behind says so", () => {
  const report: TrainReport = {
    app: "forum", commit: "c", outcome: "shipped", reason: "", stable: "old", candidate: "new",
    peakPercentage: 100, triggersBehind: true, warnings: [], events: [],
  };
  assert.match(summary(report), /^SHIPPED, BUT the crons/);
  assert.match(summary({ ...report, triggersBehind: false }), /^SHIPPED: /);
  assert.doesNotMatch(summary(report), /newest upload/);
});

const ROOT = new URL("../../", import.meta.url).pathname;

test("our own config rides the train, whichever single part of it is left", async () => {
  for (const env of [undefined, "beta"]) {
    const mine = await readIdentity(ROOT, env);
    const site = SITES[env ? "beta" : "production"];
    assert.deepEqual(mine, { name: site.worker, origin: site.origin, databases: site.databases });
    assert.ok(isOurs({ name: mine.name, origin: undefined, databases: [] }));
    assert.ok(isOurs({ name: "typo", origin: mine.origin, databases: [] }));
    assert.ok(isOurs({ name: "typo", origin: "https://typo.test", databases: mine.databases.slice(1) }));
  }
});

test("only beta may be empty, locked or miss a migration", () => {
  const settings = (site: keyof typeof SITES) => { const { mayBeEmpty = false, mayBeLocked = false, warnOnly = [] } = trainOptions(SITES[site], ROOT); return { mayBeEmpty, mayBeLocked, warnOnly }; };
  assert.deepEqual(settings("beta"), { mayBeEmpty: true, mayBeLocked: true, warnOnly: ["migrations"] });
  assert.deepEqual(settings("production"), { mayBeEmpty: false, mayBeLocked: false, warnOnly: [] });
});

test("someone else's forum and the preview environment get a plain, stamped deploy", async () => {
  assert.equal(isOurs({ name: "my-forum", origin: "https://forum.example.org", databases: ["their-database"] }), false);
  assert.equal(isOurs({ name: "my-forum", origin: undefined, databases: [] }), false);
  assert.equal(isOurs(await readIdentity(ROOT, "preview")), false);
  assert.deepEqual(plainArguments("abc1234", undefined), ["deploy", "--keep-vars", "--durable-objects-code-update-mode", "immediate", "--var", "COMMIT_SHA:abc1234"]);
  assert.deepEqual(plainArguments("abc1234", undefined, { MAINTENANCE_MODE: "on" }).slice(-2), ["--var", "MAINTENANCE_MODE:on"]);
  assert.deepEqual(plainArguments("abc1234", "preview").slice(-2), ["--env", "preview"]);
});

test("only a trailer in the commit's last paragraph allows a direct release", () => {
  assert.equal(directReason("release\n\nRelease-Direct: new chat room class\nSession: x"), "new chat room class");
  assert.equal(directReason("release\n\nRelease-Direct: mentioned here\n\nSession: x"), null);
  assert.equal(directReason("release\n\nRelease-Direct:"), null);
  assert.equal(directReason("release"), null);
});

test("only a live site that fails twice counts as broken", async () => {
  const target = { app: "forum", origin: "https://forum.test", headers: {}, commit: "c", migrations: [], depth: "light" } as const;
  const answers = (...all: readonly (readonly CheckResult[])[]) => { const left = [...all]; return async () => left.shift() ?? []; };
  const broken = [check("thread view", false)];
  assert.equal(await liveIsBroken(answers(broken, broken), target), true);
  assert.equal(await liveIsBroken(answers(broken, [check("thread view", true)]), target), false);
  assert.equal(await liveIsBroken(answers([check(VERSION_CHECK.name, false)]), target), false);
});

test("settings that change on purpose are named in the commit", () => {
  assert.equal(acknowledged("release\n\nRelease-Ack: name, routes\nSession: x"), "name, routes");
  assert.equal(acknowledged("release\n\nRelease-Ack: routes\n\nSession: x"), undefined);
  assert.equal(acknowledged("release"), undefined);
});

test("Accounts is released from its own folder and its own branch", () => {
  const request = parseRequest(["--app", "accounts", "--root", "/tmp/accounts", "--by-hand"]);
  assert.deepEqual([request.accounts, request.root, request.byHand], [true, "/tmp/accounts", true]);
  assert.equal(parseRequest([]).accounts, false);
  assert.equal(parseRequest(["--", "--env", "beta"]).env, "beta");
  for (const wrong of [["--app", "accounts"], ["--root", "/tmp/x"], ["--app", "blog"], ["--app", "accounts", "--root", "/x", "--env", "beta"]]) {
    assert.throws(() => parseRequest(wrong));
  }
  const build = (branch: string) => ({ WORKERS_CI: "1", WORKERS_CI_BRANCH: branch });
  requireIntent(build("main"), false, false, SITES.accounts.branch);
  for (const branch of ["production", "claude/x", ""]) {
    assert.throws(() => requireIntent(build(branch), false, false, SITES.accounts.branch), /must not deploy production/);
  }
});
