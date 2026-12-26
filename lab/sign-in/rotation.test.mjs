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

// Key-rotation drill: sign-ins (Accounts login, whose password check rides the
// forum's SignInRelay door, then a blog sign-in, whose ticket redeem rides
// Accounts' TicketRedeem door) run in a loop while both keys rotate in the
// documented order. Each step re-creates the Workers' env, as setting a new
// secret and redeploying would:
//   1. the callee accepts old + new keys
//   2. the caller switches to the new key
//   3. the callee drops the old key
// Zero failed sign-ins is the pass mark.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { missingRepos } from "./bindings.mjs";
import { bootLab, labKey } from "./boot.mjs";

const absent = missingRepos();
const SKIP_ALL = absent.length ? `sibling repos not checked out: ${absent.join(", ")}` : false;
const SIGN_INS_PER_STEP = 5;

let lab;
let staff;

async function signInOnce() {
  try {
    const { client, res } = await lab.accountsLogin(staff.username, staff.password);
    if (res.status !== 200) return `accounts login ${res.status}`;
    const ticket = await lab.accountsTicket(client, "blog");
    if (!ticket.code) return `ticket ${ticket.res.status}`;
    const blog = await lab.blogSignIn(ticket.code);
    if (blog.res.status !== 303 || blog.res.headers.get("location") !== "/admin") return `blog ${blog.res.status}`;
    return null;
  } catch (error) {
    return `threw: ${error?.message ?? error}`;
  }
}

// Runs sign-ins back to back until stop(); waitFor(n) resolves after n more.
function signInLoop() {
  const results = [];
  let step = "start";
  let running = true;
  const waiters = [];
  const done = (async () => {
    while (running) {
      const failure = await signInOnce();
      results.push({ step, failure });
      for (const w of waiters.splice(0)) if (results.length >= w.target) w.resolve(); else waiters.push(w);
    }
  })();
  return {
    results,
    setStep(name) { step = name; },
    waitFor(count) { return new Promise((resolve) => waiters.push({ target: results.length + count, resolve })); },
    async stop() { running = false; await done; },
  };
}

const both = (door, caller, a, b) => `${labKey(door, caller, a)} ${labKey(door, caller, b)}`;

describe("sign-in lab: key rotation drill", { skip: SKIP_ALL }, () => {
  before(async () => {
    lab = await bootLab();
    await lab.seedOwner();
    staff = await lab.seedUser({ username: "drill_admin", role: "admin" });
  });
  after(async () => { await lab?.dispose(); });

  test("relay and redeem keys rotate in the documented order with zero failed sign-ins", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    assert.equal(await signInOnce(), null, "sign-in does not work before the drill");

    const loop = signInLoop();
    await loop.waitFor(SIGN_INS_PER_STEP);
    const steps = [
      ["callees accept v1 and v2", {
        forum: { RELAY_KEYS_ACCOUNTS: both("relay", "accounts", 1, 2) },
        accounts: { REDEEM_KEYS_BLOG: both("redeem", "blog", 1, 2) },
      }],
      ["callers switch to v2", {
        accounts: { RELAY_KEY: labKey("relay", "accounts", 2) },
        blog: { REDEEM_KEY: labKey("redeem", "blog", 2) },
      }],
      ["callees drop v1", {
        forum: { RELAY_KEYS_ACCOUNTS: labKey("relay", "accounts", 2) },
        accounts: { REDEEM_KEYS_BLOG: labKey("redeem", "blog", 2) },
      }],
    ];
    for (const [name, patch] of steps) {
      loop.setStep(`during: ${name}`);
      await lab.setEnv(patch);
      loop.setStep(`after: ${name}`);
      await loop.waitFor(SIGN_INS_PER_STEP);
    }
    await loop.stop();

    const failures = loop.results.filter((r) => r.failure);
    assert.ok(loop.results.length >= SIGN_INS_PER_STEP * 4, `only ${loop.results.length} sign-ins ran`);
    assert.deepEqual(failures, [], `${failures.length} of ${loop.results.length} sign-ins failed`);

    // The old keys are dead, the new ones live.
    const probe = { username: staff.username, password: staff.password };
    assert.equal((await lab.callDoor("relay", "accounts", "/password-verify", probe, labKey("relay", "accounts", 1))).status, 403);
    assert.equal((await lab.callDoor("relay", "accounts", "/password-verify", probe, labKey("relay", "accounts", 2))).status, 200);
    const who = { userId: staff.id };
    assert.equal((await lab.callDoor("redeem", "blog", "/status", who, labKey("redeem", "blog", 1))).status, 403);
    assert.equal((await lab.callDoor("redeem", "blog", "/status", who, labKey("redeem", "blog", 2))).status, 200);
  });

  test("the drill notices a rotation done in the wrong order", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    // Callee drops the caller's current key before the caller switched.
    await lab.setEnv({ accounts: { REDEEM_KEYS_BLOG: labKey("redeem", "blog", 3) } });
    try {
      assert.match(String(await signInOnce()), /^blog /, "a sign-in worked with a key the callee no longer holds");
    } finally {
      await lab.setEnv({ accounts: { REDEEM_KEYS_BLOG: both("redeem", "blog", 2, 3) } });
    }
    assert.equal(await signInOnce(), null);
  });
});
