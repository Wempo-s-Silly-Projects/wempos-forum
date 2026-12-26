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

// Which GitHub check runs count, and what happens when GitHub doesn't answer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { REQUIRED_CHECKS } from "../../scripts/release/gate/apps.ts";
import { requiredChecks, type CheckVerdict } from "../../scripts/release/gate/github.ts";
import { fakeClock, fakeGitHub, GREEN, type FakeClock, type FakeRun } from "./gate-fixtures.ts";

const SHA = "a".repeat(40);
const CHECK = ".github/workflows/check.yml";
const MINUTE = 60_000;

interface Ask { readonly fetch: typeof fetch; readonly waitMs?: number; readonly token?: string; readonly clock?: FakeClock }

function ask({ fetch, waitMs = 0, token, clock = fakeClock() }: Ask): Promise<readonly CheckVerdict[]> {
  return requiredChecks({ fetch, clock, waitMs, token, repo: "Wempo-s-Silly-Projects/wempos-forum" }, SHA, REQUIRED_CHECKS.forum);
}

const states = (verdicts: readonly CheckVerdict[]): readonly string[] => verdicts.map(({ state }) => state);
// Browser check is green in each of these; `check` is what varies.
const withCheck = (...runs: readonly FakeRun[]): typeof fetch => fakeGitHub(() => [...runs, ...GREEN.slice(1)]);

test("both required checks green", async () => {
  assert.deepEqual(states(await ask({ fetch: fakeGitHub(() => GREEN) })), ["green", "green"]);
});

for (const conclusion of ["failure", "skipped", "cancelled", "neutral", "timed_out", "action_required", "stale", "startup_failure"]) {
  test(`${conclusion} isn't green`, async () => {
    assert.deepEqual(states(await ask({ fetch: withCheck({ name: "check", workflow: CHECK, conclusion }) })), ["no", "green"]);
  });
}

for (const status of ["queued", "in_progress", "waiting", "requested"]) {
  test(`${status} isn't green`, async () => {
    assert.deepEqual(states(await ask({ fetch: withCheck({ name: "check", workflow: CHECK, status }) })), ["pending", "green"]);
  });
}

test("a second run that is still going doesn't undo a finished one", async () => {
  const twice = (conclusion: string) => fakeGitHub(() => [
    ...GREEN.map((run) => ({ ...run, conclusion })),
    ...GREEN.map((run) => ({ ...run, status: "in_progress" })),
  ]);
  assert.deepEqual(states(await ask({ fetch: twice("success") })), ["green", "green"]);
  assert.deepEqual(states(await ask({ fetch: twice("failure") })), ["no", "no"]);
});

const IMPOSTORS: readonly (readonly [string, readonly FakeRun[]])[] = [
  ["nothing at all", []],
  ["another app", [{ name: "check", workflow: CHECK, appId: 1 }]],
  ["another workflow", [{ name: "check", workflow: ".github/workflows/evil.yml" }]],
  ["a pull request's merge", [{ name: "check", workflow: CHECK, event: "pull_request" }]],
  ["a fork", [{ name: "check", workflow: CHECK, repo: "someone/wempos-forum" }]],
  ["another commit", [{ name: "check", workflow: CHECK, sha: "b".repeat(40) }]],
  ["another job name", [{ name: "check (1)", workflow: CHECK }, { name: "Check", workflow: CHECK }]],
];
for (const [what, runs] of IMPOSTORS) {
  test(`a run from ${what} doesn't count`, async () => {
    const [check] = await ask({ fetch: withCheck(...runs) });
    assert.equal(check?.state, "pending");
    assert.match(check.detail, /no run from/);
  });
}

test("a green namesake can't hide a red run, whichever comes first", async () => {
  const [red, green]: readonly FakeRun[] = [{ name: "check", workflow: CHECK, conclusion: "failure" }, { name: "check", workflow: CHECK }];
  assert.ok(red && green);
  assert.deepEqual(states(await ask({ fetch: withCheck(red, green) })), ["no", "green"]);
  assert.deepEqual(states(await ask({ fetch: withCheck(green, red) })), ["no", "green"]);
});

test("reads every page", async () => {
  const noise = Array.from({ length: 230 }, (_, at): FakeRun => ({ name: `job ${at}` }));
  const requests: string[] = [];
  assert.deepEqual(states(await ask({ fetch: fakeGitHub(() => [...noise, ...GREEN], requests) })), ["green", "green"]);
  assert.equal(requests.length, 6);
});

test("a list that never adds up is not an answer", async () => {
  const short: typeof fetch = () => Promise.resolve(Response.json({ total_count: 9, check_runs: [], workflow_runs: [] }));
  await assert.rejects(ask({ fetch: short }), /didn't list all/);
  await assert.rejects(ask({ fetch: () => Promise.resolve(Response.json([])) }), /isn't what we asked/);
});

test("waits for pending checks, but not past the limit", async () => {
  const clock = fakeClock();
  const start = clock.now();
  const done = fakeGitHub(() => GREEN.map((run) => ({ ...run, status: clock.now() - start > 5 * MINUTE ? "completed" : "queued" })));
  assert.deepEqual(states(await ask({ fetch: done, clock, waitMs: 20 * MINUTE })), ["green", "green"]);
  const late = fakeClock();
  const never = fakeGitHub(() => GREEN.map((run) => ({ ...run, status: "queued" })));
  assert.deepEqual(states(await ask({ fetch: never, clock: late, waitMs: 20 * MINUTE })), ["pending", "pending"]);
  assert.equal(late.slept.reduce((sum, ms) => sum + ms, 0), 20 * MINUTE);
});

test("a red check ends the wait at once", async () => {
  const clock = fakeClock();
  const fetch = fakeGitHub(() => [{ name: "check", workflow: CHECK, conclusion: "failure" }]);
  assert.deepEqual(states(await ask({ fetch, clock, waitMs: 20 * MINUTE })), ["no", "pending"]);
  assert.deepEqual(clock.slept, []);
});

test("rate limits: stops when not waiting, sits it out when it fits the wait", async () => {
  const clock = fakeClock();
  const reset = String((clock.now() + 3 * MINUTE) / 1000);
  const limited = (): Response => new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } });
  await assert.rejects(ask({ fetch: () => Promise.resolve(limited()), clock }), /rate limit.*GITHUB_TOKEN/);
  const open = fakeGitHub(() => GREEN);
  const later: typeof fetch = (...args) => (clock.now() < Number(reset) * 1000 ? Promise.resolve(limited()) : open(...args));
  assert.deepEqual(states(await ask({ fetch: later, clock, waitMs: 10 * MINUTE })), ["green", "green"]);
});

test("retries a hiccup, gives up on an outage, and doesn't argue with a 404", async () => {
  const open = fakeGitHub(() => GREEN);
  let calls = 0;
  const hiccup: typeof fetch = (...args) => { calls += 1; return calls === 1 ? Promise.reject(new Error("reset")) : open(...args); };
  assert.deepEqual(states(await ask({ fetch: hiccup })), ["green", "green"]);
  await assert.rejects(ask({ fetch: () => Promise.resolve(new Response("", { status: 502 })) }), /answered 502/);
  const clock = fakeClock();
  await assert.rejects(ask({ fetch: () => Promise.resolve(new Response("", { status: 422 })), clock }), /doesn't have this commit/);
  assert.deepEqual(clock.slept, []);
});

test("the token goes in the header and never into an error", async () => {
  let sent: string | null = null;
  const fetch: typeof globalThis.fetch = (_, init) => {
    sent = new Headers(init?.headers).get("authorization");
    return Promise.resolve(new Response("", { status: 401 }));
  };
  await assert.rejects(ask({ fetch, token: "s3cret" }), (error: Error) => !error.message.includes("s3cret"));
  assert.equal(sent, "Bearer s3cret");
});

test("an empty list of required checks is refused", async () => {
  await assert.rejects(requiredChecks({ fetch: fakeGitHub(() => GREEN), clock: fakeClock(), waitMs: 0, token: undefined, repo: "a/b" }, SHA, []), /no required checks/);
});
