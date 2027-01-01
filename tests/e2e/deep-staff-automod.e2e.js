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

// What the AutoMod program outside the forum may do with its key: read what
// members write, hide, warn and ban for a day at most. On a forum of its own,
// because the usual one has no key. No browser: the program has none either.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { PASSWORD } from "./browser.js";
import { everythingOn } from "./rows.js";
import { startForum } from "./server.js";

const KEY = randomBytes(24).toString("hex");
let forum;
let people;

/** Somebody with their own cookies: calls the forum, wants this status, gives back the answer. */
function somebody() {
  const cookies = new Map();
  const call = async (method, path, body, token) => {
    const answer = await fetch(forum.baseUrl + path, {
      method, headers: {
        origin: forum.baseUrl, "content-type": "application/json", cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        ...(token && { "x-csrf-token": token }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    for (const line of answer.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      cookies.set(name, value);
    }
    return answer;
  };
  return async (status, method, path, body) => {
    const { csrfToken } = await (await call("GET", "/api/session")).json();
    const answer = await call(method, path, body, csrfToken);
    const text = await answer.text();
    assert.equal(answer.status, status, `${method} ${path}: ${answer.status} ${text}`);
    return JSON.parse(text);
  };
}

async function program(status, method, path, body, key = KEY) {
  const answer = await fetch(`${forum.baseUrl}/api/automod/${path}`, {
    method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }),
  });
  const text = await answer.text();
  assert.equal(answer.status, status, `AutoMod ${method} ${path}: ${answer.status} ${text}`);
  return JSON.parse(text);
}
const acts = (status, action, type, id, more = {}) => program(status, "POST", "action", { action, type, id, reason: "looks like spam", ...more });

before(async () => {
  forum = await startForum({ AUTOMOD_KEY: KEY });
  await everythingOn(forum);
  const [owner, member, other] = [somebody(), somebody(), somebody()];
  await owner(201, "POST", "/api/setup", { username: "e2eowner", password: PASSWORD, setupKey: forum.setupSecret });
  await owner(200, "POST", "/api/me/facts", { country: "CA", age: { birthYear: 1990, birthMonth: 5 } });
  const join = async (who, username) => Number((await who(201, "POST", "/api/auth/register", {
    username, password: PASSWORD, age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true },
  })).user.id);
  people = { owner, member, other, memberId: await join(member, "automodded"), otherId: await join(other, "left_alone") };
});
after(() => forum?.stop());

/** Changes a row of this forum: rows.js only knows the usual one. */
async function age(sql, ...binds) {
  const answer = await fetch(`${forum.baseUrl}/e2e-rows`, { method: "POST", headers: { "X-E2E-Secret": forum.setupSecret }, body: JSON.stringify([[sql, ...binds]]) });
  assert.equal(answer.status, 200, await answer.text());
}

const write = async (who, body) => Number((await who(201, "POST", "/api/posts", { body, board: "general" })).id);

test("AutoMod reads what members wrote since last time, oldest first, and nothing by staff", async () => {
  const { owner, member, other, otherId } = people;
  await program(401, "GET", "queue", undefined, `${KEY}x`);
  await write(member, "from before it looked");
  const { items, cursor: start } = await program(200, "GET", "queue");
  assert.deepEqual(items, [], "the first look only says where it starts");
  const byOwner = await write(owner, "the owner writes too");
  const first = await write(member, "one");
  await member(201, "POST", `/api/users/${otherId}/wall`, { body: "on a wall" });
  const reply = Number((await other(201, "POST", `/api/posts/${byOwner}/replies`, { body: "two" })).id);
  await age("UPDATE wall_posts SET created_at = created_at - 60 WHERE body = 'on a wall'");
  const { items: all, cursor: end } = await program(200, "GET", `queue?after=${start}`);
  assert.deepEqual(all.filter(({ type }) => type !== "wall").map(({ type, id, body }) => [type, id, body]), [["post", first, "one"], ["reply", reply, "two"]]);
  assert.deepEqual(all.filter(({ type }) => type === "wall").map(({ body }) => body), ["on a wall"]);
  assert.equal(all[0].type, "wall", "the oldest of all comes first, whatever it is");
  const times = all.map(({ createdAt }) => createdAt);
  assert.deepEqual(times, [...times].sort(), "oldest first");
  assert.deepEqual((await program(200, "GET", `queue?after=${end}`)).items, [], "the last one comes again");
  // One at a time gets there too, without skipping or repeating any.
  const seen = [];
  let cursor = start;
  for (let look = 0; look < all.length; look += 1) {
    const page = await program(200, "GET", `queue?limit=1&after=${cursor}`);
    seen.push(...page.items.map(({ type, id }) => `${type} ${id}`));
    ({ cursor } = page);
  }
  assert.deepEqual(seen.sort(), all.map(({ type, id }) => `${type} ${id}`).sort());
  assert.equal(cursor, end);
  await program(400, "GET", "queue?after=nonsense");
  await program(400, "GET", "queue?limit=0");
});

test("AutoMod warns once until it's read, hides, and bans for a day at most, never staff", async () => {
  const { owner, member, other, memberId } = people;
  const [bad, owners] = [await write(member, "hide me"), await write(owner, "leave me")];
  for (const action of ["hide", "warn", "ban", "report"]) await acts(403, action, "post", owners, { ban_hours: 1 });
  await acts(400, "explode", "post", bad);
  await acts(404, "warn", "post", 999_999);

  const { caseId: warning } = await acts(200, "warn", "post", bad);
  assert.match(warning, /^[0-9A-F]{10}$/);
  assert.equal((await acts(200, "warn", "post", bad)).already, true, "a second warning before the first was read");
  const warnings = async () => (await member(200, "GET", "/api/me/cases")).cases.filter(({ outcome }) => outcome === "warning").length;
  assert.equal(await warnings(), 1);
  await member(200, "POST", `/api/me/cases/${warning}/acknowledge`);
  assert.notEqual((await acts(200, "warn", "post", bad)).caseId, warning);
  assert.equal(await warnings(), 2, "once it was read, the next one counts");

  await acts(400, "hide", "profile", memberId);
  assert.ok((await acts(200, "hide", "post", bad)).caseId);
  await other(404, "GET", `/api/posts/${bad}`);
  assert.equal((await acts(200, "hide", "post", bad)).already, true);
  const found = (await program(200, "GET", `queue?after=p${bad - 1}.w0.u0`)).items.find(({ type, id }) => type === "post" && id === bad);
  assert.deepEqual([found?.hidden, found?.body], [true, "hide me"], "what is hidden already says so");

  await acts(400, "ban", "profile", memberId, { ban_hours: 0 });
  const { banHours, suggestedHours, pendingReview } = await acts(200, "ban", "profile", memberId, { ban_hours: 240 });
  assert.deepEqual([banHours, suggestedHours, pendingReview], [24, 240, true], "ten days are only suggested, for staff to look at");
  assert.equal((await acts(200, "ban", "profile", memberId, { ban_hours: 1 })).already, true);
  assert.equal((await member(200, "GET", "/api/session")).user ?? null, null, "banned and still signed in");
});
