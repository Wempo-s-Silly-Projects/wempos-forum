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
import { errorRateIsBad, lostSettings, maintenanceIsOn, runTrain } from "../../scripts/release/train.js";

const OLD = "old-version";
const OPTIONS = {
  app: "forum", root: "/nowhere", commit: "a".repeat(40), stamp: "aaaaaaa", origin: "https://forum.test", migrations: [],
  steps: [10, 50], stepWatchMs: 20_000, watchMs: 60_000, pollMs: 10_000, settleMs: 30_000, versionCheck: "build stamp", allowRemoved: [],
};
const ok = { name: "everything", ok: true, ms: 1, detail: "200" };
const bad = { name: "thread view", ok: false, ms: 1, detail: "500" };

// A world in memory: versions, the live split, and every split there ever was.
class World {
  shares = [{ versionId: OLD, percentage: 100 }];
  history = [];
  versions = new Map();
  triggers = 0;
  clock = 0;
  deployFails = () => "no";
  dropSecret = false;
  extraVars = {};
  rate = { requests: 100, errors: 0 };
  blocked = null;

  constructor(vars = {}) {
    this.versions.set(OLD, this.info(OLD, { COMMIT_SHA: "0000000", ...vars }));
  }

  info(versionId, vars, secretNames = ["RELAY_TOKEN"]) {
    return { versionId, createdOn: "2026-12-26T00:00:00Z", vars, secretNames, bindings: ["d1:FORUM_DB"] };
  }

  async live() { return this.shares; }
  async version(id) {
    const found = this.versions.get(id);
    if (!found) throw new Error("no such version");
    return found;
  }
  async upload({ vars }) {
    const id = `new-${this.versions.size}`;
    const inherited = [...this.versions.values()].at(-1)?.vars;
    this.versions.set(id, this.info(id, { ...inherited, ...this.extraVars, ...vars }, this.dropSecret ? [] : undefined));
    return id;
  }
  async deploy(shares) {
    this.history.push(shares);
    const fails = this.deployFails(shares, this.history.length);
    if (fails === "before") throw new Error("API said no");
    this.shares = shares;
    if (fails === "after") throw new Error("timed out");
  }
  async applyTriggers() { this.triggers += 1; }
  async blockedBy() { return this.blocked; }
  overrideHeaders(id) { return { "x-version": id }; }
  async errorRate() { return this.rate; }

  shareOf(id) { return this.shares.find((share) => share.versionId === id)?.percentage ?? 0; }
  get worstNewShare() {
    return Math.max(0, ...this.history.flat().filter((share) => share.versionId !== OLD).map((share) => share.percentage));
  }
}

async function ship(world, deps = {}, options = {}) {
  return await runTrain({ ...OPTIONS, ...options }, {
    platform: world, smoke: async () => [ok], gate: async () => [ok], affinity: async () => true,
    now: () => world.clock, sleep: async (ms) => { world.clock += ms; }, log: () => undefined, ...deps,
  });
}

const splits = (world) => world.history.map((shares) =>
  shares.filter((share) => share.versionId !== OLD).reduce((sum, share) => sum + share.percentage, 0));

test("a healthy build goes 0, 10, 50, 100 and then updates the crons", async () => {
  const world = new World();
  const report = await ship(world);
  assert.equal(report.outcome, "shipped", report.reason);
  assert.deepEqual(splits(world), [0, 10, 50, 100]);
  assert.equal(world.shareOf("new-1"), 100);
  assert.equal(world.triggers, 1);
});

test("without affinity the percentage steps are skipped, out loud", async () => {
  const world = new World();
  const report = await ship(world, { affinity: async () => false });
  assert.equal(report.outcome, "shipped");
  assert.deepEqual(splits(world), [0, 100]);
  assert.match(report.warnings.join(), /no percentage steps/);
});

test("a red or empty gate uploads nothing", async () => {
  for (const results of [[bad], []]) {
    const world = new World();
    const report = await ship(world, { gate: async () => results });
    assert.equal(report.outcome, "stopped");
    assert.equal(world.versions.size, 1);
    assert.equal(world.history.length, 0);
  }
});

test("a failed full smoke test at 0% stops before any visitor", async () => {
  const world = new World();
  const report = await ship(world, { smoke: async (target) => [target.depth === "full" ? bad : ok] });
  assert.equal(report.outcome, "stopped");
  assert.equal(report.peakPercentage, 0);
  assert.equal(world.worstNewShare, 0);
  assert.deepEqual(world.shares, [{ versionId: OLD, percentage: 100 }]);
  assert.match(report.reason, /thread view/);
});

test("a smoke test that throws or checks nothing is a failure", async () => {
  for (const smoke of [async () => { throw new Error("broke"); }, async () => []]) {
    const world = new World();
    const report = await ship(world, { smoke });
    assert.equal(report.outcome, "stopped");
    assert.equal(world.worstNewShare, 0);
  }
});

test("the smoke test at 0% goes to the new version, the one at 100% has no header", async () => {
  const world = new World();
  const seen = [];
  await ship(world, { smoke: async (target) => { seen.push(target); return [ok]; } });
  assert.deepEqual(seen[0]?.headers, { "x-version": "new-1" });
  assert.deepEqual(seen.at(-1)?.headers, {});
});

test("a lost secret, a stopped maintenance switch and a class change stop the build", async () => {
  const lost = new World();
  lost.dropSecret = true;
  assert.match((await ship(lost)).reason, /secret RELAY_TOKEN/);
  const upkeep = new World();
  upkeep.extraVars = { MAINTENANCE_MODE: "on" };
  assert.match((await ship(upkeep)).reason, /maintenance on/);
  const blocked = new World();
  blocked.blocked = "Durable Object migration v2";
  assert.match((await ship(blocked)).reason, /migration v2/);
  for (const world of [lost, upkeep, blocked]) assert.equal(world.history.length, 0);
});

test("a build that breaks at 10% or at 100% is rolled back", async () => {
  for (const [at, peak] of [[10, 10], [100, 100]]) {
    const world = new World();
    const report = await ship(world, { smoke: async () => [world.shareOf("new-1") >= at ? bad : ok] });
    assert.equal(report.outcome, "rolled-back");
    assert.equal(report.peakPercentage, peak);
    assert.deepEqual(world.shares, [{ versionId: OLD, percentage: 100 }]);
    assert.equal(world.triggers, 0);
  }
});

test("one lost request doesn't undo a release, the same thing twice does", async () => {
  for (const inARow of [1, 2]) {
    const world = new World();
    let failures = 0;
    const smoke = async () => {
      const live = world.shareOf("new-1") === 100 && world.clock > 60_000;
      if (!live || failures >= inARow) return [ok];
      failures += 1;
      return [bad];
    };
    const report = await ship(world, { smoke }, { watchMs: 600_000, pollMs: 30_000 });
    assert.equal(report.outcome, inARow === 1 ? "shipped" : "rolled-back", report.reason);
    if (inARow === 1) assert.match(report.warnings.join(), /failed once, fine right after: thread view/);
  }
});

// The kind that answers most people and fails the rest: one more look forgives it.
test("a failure that comes and goes is never shipped as a hiccup", async () => {
  for (const every of [3, 5, 7]) {
    const world = new World();
    let looks = 0;
    const smoke = async ({ depth }) => {
      if (depth !== "full") return [ok];
      looks += 1;
      return looks % every === 0 ? [bad] : [ok];
    };
    const report = await ship(world, { smoke }, { steps: [], watchMs: 180_000, pollMs: 15_000 });
    assert.notEqual(report.outcome, "shipped", `1 in ${every}`);
    assert.match(report.reason, /comes and goes.*thread view/);
    assert.deepEqual(world.shares, [{ versionId: OLD, percentage: 100 }]);
  }
});

test("a healthy release takes the full test a pinned number of times", async () => {
  let full = 0;
  const smoke = async ({ depth }) => { full += depth === "full" ? 1 : 0; return [ok]; };
  await ship(new World(), { smoke }, { steps: [], watchMs: 180_000, pollMs: 15_000 });
  assert.equal(full, 8); // 3 before anyone gets it, 1 on the real address, 4 while watching
});

test("server errors that only visitors hit roll the build back", async () => {
  const world = new World();
  world.errorRate = async () => (world.shareOf("new-1") > 0 ? { requests: 100, errors: 30 } : { requests: 100, errors: 0 });
  const report = await ship(world);
  assert.equal(report.outcome, "rolled-back");
  assert.equal(report.peakPercentage, 10);
});

test("an unreadable error rate is said out loud, not counted as healthy silence", async () => {
  const world = new World();
  world.rate = null;
  const report = await ship(world);
  assert.equal(report.outcome, "shipped");
  assert.match(report.warnings.join(), /error rate can't be read/);
});

test("a deploy that times out after it worked is still rolled back", async () => {
  const world = new World();
  world.deployFails = (shares) => (shares.length === 1 && shares[0]?.versionId === "new-1" ? "after" : "no");
  const report = await ship(world);
  assert.equal(report.outcome, "rolled-back");
  assert.equal(report.peakPercentage, 100);
  assert.equal(world.shareOf(OLD), 100);
});

test("the rollback is tried again, and is stuck when it never works", async () => {
  const smokeAt = (world) => async () => [world.shareOf("new-1") === 100 ? bad : ok];
  const flaky = new World();
  let refused = 0;
  flaky.deployFails = (shares) => (shares.length === 1 && shares[0]?.versionId === OLD && refused++ < 2 ? "before" : "no");
  assert.equal((await ship(flaky, { smoke: smokeAt(flaky) })).outcome, "rolled-back");
  const dead = new World();
  dead.deployFails = (shares) => (shares.length === 1 && shares[0]?.versionId === OLD ? "before" : "no");
  assert.equal((await ship(dead, { smoke: smokeAt(dead) })).outcome, "stuck");
});

test("someone else's deploy is never rolled over", async () => {
  const world = new World();
  const report = await ship(world, {
    smoke: async () => {
      if (world.shareOf("new-1") === 100) world.shares = [{ versionId: "someone-else", percentage: 100 }];
      return [ok];
    },
  });
  assert.equal(report.outcome, "stuck");
  assert.equal(world.shareOf("someone-else"), 100);
});

test("someone else's deploy during the 0% test isn't overwritten", async () => {
  const world = new World();
  const report = await ship(world, {
    smoke: async () => { world.shares = [{ versionId: "someone-else", percentage: 100 }]; return [ok]; },
  });
  assert.equal(report.outcome, "stuck");
  assert.equal(world.shareOf("someone-else"), 100);
  assert.equal(report.peakPercentage, 0);
});

test("the old version answering for a while is waited out; a broken new one isn't", async () => {
  const stamp = (good) => ({ name: "build stamp", ok: good, ms: 1, detail: "" });
  const slow = new World();
  const waited = await ship(slow, { smoke: async () => [stamp(slow.clock > 15_000)] });
  assert.equal(waited.outcome, "shipped", waited.reason);
  const broken = new World();
  const report = await ship(broken, { smoke: async () => [stamp(true), broken.shareOf("new-1") === 100 ? bad : ok] },
    { steps: [], settleMs: 600_000 });
  assert.equal(report.outcome, "rolled-back");
  assert.ok(broken.clock <= 20_000, `took ${broken.clock} ms`);
});

test("an interrupted release puts the old version back", async () => {
  const world = new World();
  const stop = new AbortController();
  const report = await ship(world, {
    signal: stop.signal,
    smoke: async () => { if (world.shareOf("new-1") === 50) stop.abort(); return [ok]; },
  });
  assert.equal(report.outcome, "rolled-back");
  assert.equal(world.shareOf(OLD), 100);
});

test("a site in maintenance on purpose stays there, and the build is still tested", async () => {
  const world = new World({ MAINTENANCE_MODE: "on" });
  const tested = new Set();
  const report = await ship(world, {
    smoke: async (target) => { tested.add(target.headers["x-version"] ?? "a visitor"); return [ok]; },
  });
  assert.equal(report.outcome, "shipped", report.reason);
  assert.equal(world.versions.get(report.candidate ?? "")?.vars["MAINTENANCE_MODE"], "on");
  assert.deepEqual([...tested], ["new-1"]);
  assert.equal(world.versions.get("new-1")?.vars["MAINTENANCE_MODE"], "off");
  assert.equal(world.shareOf(report.candidate ?? ""), 100);
  assert.match(report.warnings.join(), /in maintenance/);
  assert.deepEqual(world.shares, [{ versionId: report.candidate, percentage: 100 }], "the open test copy doesn't stay behind");
});

test("a test copy that can't be put away is a warning, not a rollback", async () => {
  const world = new World({ MAINTENANCE_MODE: "on" });
  const alone = (shares) => shares.length === 1 && shares[0].versionId !== OLD;
  world.deployFails = (shares) => (alone(shares) ? "before" : "no");
  const report = await ship(world);
  assert.equal(report.outcome, "shipped", report.reason);
  assert.equal(world.shareOf(report.candidate), 100);
  assert.match(report.warnings.join(), /test copy/);
});

test("a release that finds a split already running stops", async () => {
  const world = new World();
  world.shares = [{ versionId: OLD, percentage: 90 }, { versionId: "x", percentage: 10 }];
  const report = await ship(world);
  assert.equal(report.outcome, "stopped");
  assert.equal(world.history.length, 0);
});

test("a check that only warns never stops or undoes a release", async () => {
  const world = new World();
  const report = await ship(world, { smoke: async () => [ok, { ...bad, name: "migrations" }] }, { warnOnly: ["migrations"] });
  assert.equal(report.outcome, "shipped", report.reason);
  assert.match(report.warnings.join(), /migrations: 500/);
  const strict = await ship(new World(), { smoke: async () => [ok, { ...bad, name: "migrations" }] });
  assert.equal(strict.outcome, "stopped");
});

test("without time left to watch, nobody gets the new version", async () => {
  const world = new World();
  const report = await ship(world, {}, { deadline: 100_000, steps: [] });
  assert.equal(report.outcome, "stopped");
  assert.match(report.reason, /not enough time/);
  assert.equal(world.worstNewShare, 0);
  assert.equal((await ship(new World(), {}, { deadline: 10_000_000 })).outcome, "shipped");
});

test("one or two unreadable looks don't undo a healthy release; three do", async () => {
  for (const [unreadable, outcome] of [[2, "shipped"], [3, "rolled-back"]]) {
    const world = new World();
    const read = world.live.bind(world);
    let left = unreadable;
    world.live = async () => {
      if (world.shareOf("new-1") === 100 && left > 0 && world.clock > 0) { left -= 1; throw new Error("API is down"); }
      return await read();
    };
    const report = await ship(world, {}, { steps: [] });
    assert.equal(report.outcome, outcome, report.reason);
  }
});

test("a rollback goes out even when the live split can't be read", async () => {
  const world = new World();
  world.live = async () => {
    if (world.history.length > 1) throw new Error("API is down");
    return world.shares;
  };
  const report = await ship(world, { smoke: async () => [world.shareOf("new-1") === 100 ? bad : ok] }, { steps: [] });
  assert.equal(world.shareOf(OLD), 100);
  assert.notEqual(report.outcome, "shipped");
});

test("an interruption doesn't wait for a hanging test or a long pause", async () => {
  for (const hang of ["smoke", "sleep"]) {
    const world = new World();
    const stop = new AbortController();
    const forever = async () => { setImmediate(() => { stop.abort(); }); return await new Promise(() => undefined); };
    const isLive = () => world.shareOf("new-1") === 100 && !stop.signal.aborted;
    const report = await ship(world, {
      signal: stop.signal,
      smoke: async () => (hang === "smoke" && isLive() ? await forever() : [ok]),
      sleep: async (ms) => { if (hang === "sleep" && isLive()) await forever(); world.clock += ms; },
    }, { steps: [] });
    assert.equal(report.outcome, "rolled-back", hang);
    assert.equal(world.shareOf(OLD), 100);
  }
});

test("a live site that is broken already is named, and still nothing is skipped", async () => {
  const world = new World();
  const report = await ship(world, { smoke: async () => [bad] });
  assert.equal(report.outcome, "stopped");
  assert.match(report.warnings.join(), /live now fails too: thread view.*Release-Direct/);
});

test("a build that fails every other look goes back", async () => {
  const world = new World();
  let looks = 0;
  const report = await ship(world, { smoke: async () => (world.shareOf("new-1") === 100 ? [(looks += 1) % 2 ? ok : bad] : [ok]) }, { steps: [], watchMs: 180_000 });
  assert.equal(report.outcome, "rolled-back");
  let hiccups = 2;
  const healthy = await ship(new World(), { smoke: async ({ depth }) => (depth === "light" && hiccups-- > 0 ? [bad] : [ok]) }, { steps: [] });
  assert.equal(healthy.outcome, "shipped", healthy.reason);
});

test("the live site is held to its own stamp, not the new one", async () => {
  const seen = [];
  const report = await ship(new World(), {
    smoke: async ({ headers, commit }) => {
      if (headers["x-version"]) return [bad];
      seen.push(commit);
      return [{ ...ok, ok: commit === "0000000" }];
    },
  });
  assert.equal(report.outcome, "stopped");
  assert.deepEqual(seen, ["0000000"]);
  assert.deepEqual(report.warnings.filter((text) => /live now fails/.test(text)), []);
});

test("crons that weren't updated are part of the answer", async () => {
  const world = new World();
  world.applyTriggers = async () => { throw new Error("no"); };
  const report = await ship(world);
  assert.equal(report.outcome, "shipped");
  assert.equal(report.triggersBehind, true);
});

test("small helpers", () => {
  assert.equal(maintenanceIsOn({}), false);
  assert.equal(maintenanceIsOn({ MAINTENANCE_MODE: "off" }), false);
  assert.equal(maintenanceIsOn({ MAINTENANCE_MODE: "moving" }), true);
  assert.equal(errorRateIsBad({ requests: 10, errors: 4 }, null), false);
  assert.equal(errorRateIsBad({ requests: 1000, errors: 10 }, null), false);
  assert.equal(errorRateIsBad({ requests: 100, errors: 10 }, null), true);
  assert.equal(errorRateIsBad({ requests: 100, errors: 10 }, { requests: 100, errors: 5 }), false);
  const info = (vars) => ({ versionId: "v", createdOn: "", vars, secretNames: [], bindings: [] });
  assert.deepEqual(lostSettings(info({ A: "1", B: "1" }), info({ A: "2" }), []), ["var B"]);
  assert.deepEqual(lostSettings(info({ A: "1", B: "1" }), info({ A: "2" }), ["B"]), []);
});

// Beta, 2026-12-26 21:14: /api/version came from the new build and the home
// page still from the old one, twice in a row, and a good release was undone.
test("an answer from another build means wait, not broken", async () => {
  const elsewhere = { ...bad, name: "home page", otherBuild: true };
  const version = { ...ok, name: OPTIONS.versionCheck };
  const spreading = (until) => async (world, { headers }) =>
    [version, !Object.keys(headers).length && world.clock < until ? elsewhere : ok];
  const slow = new World();
  const shipped = await ship(slow, { smoke: async (target) => await spreading(25_000)(slow, target) }, { steps: [] });
  assert.equal(shipped.outcome, "shipped", shipped.reason);
  const never = new World();
  const undone = await ship(never, { smoke: async (target) => await spreading(Infinity)(never, target) }, { steps: [] });
  assert.equal(undone.outcome, "rolled-back");
  assert.match(undone.reason, /home page/);
});

test("the full test waits for a straggler too", async () => {
  const world = new World();
  let answers = 0;
  const report = await ship(world, {
    smoke: async ({ depth, headers }) => {
      if (Object.keys(headers).length || (depth !== "full" && answers === 0)) return [ok];
      answers += 1;
      return [answers <= 3 ? { ...bad, otherBuild: true } : ok];
    },
  }, { steps: [] });
  assert.equal(report.outcome, "shipped", report.reason);
});

// The quick test never opens the files, so it can't be what the train waits on.
test("a straggler only the full test can see gets the same time, and no more", async () => {
  const report = async (until) => {
    const world = new World();
    const smoke = async ({ depth }) => [depth === "full" && world.clock < until ? { ...bad, name: "scripts", otherBuild: true } : ok];
    return { world, ...await ship(world, { smoke }, { steps: [] }) };
  };
  const slow = await report(25_000);
  assert.equal(slow.outcome, "shipped", slow.reason);
  const never = await report(Infinity);
  assert.equal(never.outcome, "stopped");
  assert.match(never.reason, /scripts/);
  assert.equal(never.world.worstNewShare, 0);
  assert.ok(never.world.clock <= OPTIONS.settleMs + OPTIONS.pollMs, String(never.world.clock));
});

test("a straggler doesn't use up the patience for hiccups", async () => {
  const world = new World();
  const fine = Array(9).fill(ok); // what forgiving one takes
  const looks = [bad, ...fine, bad, ...fine, { ...bad, otherBuild: true }];
  const report = await ship(world, {
    smoke: async ({ depth, headers }) => [Object.keys(headers).length || depth === "full" || world.clock < 10_000 ? ok : looks.shift() ?? ok],
  }, { steps: [], watchMs: 180_000 });
  assert.deepEqual([report.outcome, looks.length], ["shipped", 0], report.reason);
});
