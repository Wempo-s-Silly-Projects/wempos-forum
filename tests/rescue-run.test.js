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

// A made-up forum's saved pages go all the way in, through the real Worker,
// and then a visitor reads them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { runPackedPictureTick } from "../api/packed/picture-job.js";
import { cleanPacks } from "../api/packed/clean.js";
import { mediaOf, NoForumError, pagesOf, runRescue, sizeOf } from "../public/js/import-readers/pages/rescue-run.js";
import { png } from "./helpers/png.js";
import { answer, call, count, importWorld, NOW_MS, row, seedUser, session } from "./helpers/import.js";
import { tarArchive } from "./fixtures/import-discourse/helpers.js";
import { demoFiles } from "./helpers/teapot-talk.js";

const REQUEST = {
  communityName: "Teapot Talk", oldSiteUrl: "https://teapot-talk.example/forum/", consent: { ownerOfForum: true, membersTold: true },
  choose: () => ({}), approve: () => true,
};

async function world(more = {}, files = demoFiles()) {
  const made = await importWorld();
  forgetOwnerConfig();
  const sent = await runRescue(pagesOf(files), { ...REQUEST, fileBytes: sizeOf(files), ...more }, made.io);
  return { ...made, sent, get: async (path) => answer(await call(made.env, path)) };
}

/** Everything the database holds, unpacked and as one text. */
async function everythingIn(env) {
  const tables = env.FORUM_DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  const texts = [];
  for (const { name } of (await tables).results) {
    for (const line of (await env.FORUM_DB.prepare(`SELECT * FROM "${name}"`).all()).results) {
      for (const value of Object.values(line)) {
        const bytes = value instanceof Uint8Array || Array.isArray(value) || value instanceof ArrayBuffer ? new Uint8Array(value) : null;
        if (!bytes) texts.push(String(value));
        else if (bytes[0] === 0x1f && bytes[1] === 0x8b) texts.push(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
        else texts.push(new TextDecoder().decode(bytes));
      }
    }
  }
  return texts.join("\n");
}

test("saved pages become a forum a visitor can read", async () => {
  const { env, sent, get } = await world();
  assert.equal(sent.isOpen, true);
  assert.deepEqual([sent.summary.posts, sent.summary.topics], [16, 4]);
  assert.deepEqual({ ...row(env, "SELECT source, engine, status FROM packed_forums") }, { source: "pages", engine: "phpbb", status: "open" });
  const { posts } = await get("/api/posts");
  const spout = posts.find(({ title, body }) => /spout dribbles/i.test(`${title} ${body}`));
  const topic = await get(`/api/posts/${spout.id}`);
  assert.equal(topic.author.username, "kettle_kid");
  assert.match(topic.body, /white stoneware/);
  assert.ok(topic.replies.length >= 4);
});

test("nothing private is in the database afterwards, in any table", async () => {
  const { env } = await world();
  const all = await everythingIn(env);
  assert.match(all, /white stoneware/, "the look inside works");
  assert.doesNotMatch(all, /Saucer Lane|bring clay|kiln weekend|kettle\.kid|@[\w-]+\.example/i);
});

test("the owner is asked before anything is sent, and a no sends nothing", async () => {
  const onlyMember = demoFiles().slice(-2);
  let asked = null;
  const { env, sent } = await world({ choose: (found) => { asked = found; return null; } }, onlyMember);
  assert.equal(sent, null);
  assert.deepEqual(asked.ask.map(({ id, posts }) => [id, posts]), [["3", 2]]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_forums"), 0);
});

test("a person the owner leaves out isn't in the database either", async () => {
  const { env } = await world({ choose: () => ({ leaveOut: { names: ["sir drips"] } }) });
  assert.doesNotMatch((await everythingIn(env)).replaceAll("Thank you, Sir Drips", ""), /sir.drips|dab of butter/i);
});

test("pages without any forum in them are refused", async () => {
  await assert.rejects(world({}, [new File(["<!doctype html><html><body><p>a recipe</p></body></html>"], "cake.html")]), NoForumError);
});

test("somebody signs up and answers an old topic, and it goes on", async () => {
  const { env, get } = await world();
  const { posts } = await get("/api/posts");
  const as = await session(env, seedUser(env, { username: "newcomer" }));
  const old = posts.find(({ locked }) => !locked);
  const made = await answer(await call(env, `/api/posts/${old.id}/replies`, { method: "POST", as, body: { body: "still true in 2026" } }));
  assert.ok(made);
  assert.match(JSON.stringify(await get(`/api/posts/${old.id}`)), /still true in 2026/);
});

test("someone gets their old posts back with the owner's link, and can take them out for good", async () => {
  const { env, owner, get } = await world();
  const said = async () => (await everythingIn(env)).split("white stoneware").length - 1;
  assert.ok(await said() > 0);
  const { members: [kid] } = await answer(await call(env, "/api/admin/import/members?q=kettle", { as: owner }));
  const { link } = await answer(await call(env, "/api/admin/import/claim-link", { method: "POST", as: owner, body: { jobId: kid.jobId, sourceId: kid.sourceId } }));
  const password = "correct horse battery staple 42";
  await answer(await call(env, "/api/auth/claim", { method: "POST", as: await session(env), body: { token: link.split("#claim=")[1], password } }));
  const { id } = row(env, "SELECT id FROM users WHERE username_key = 'kettle_kid'");
  const as = await session(env, Number(id));
  row(env, "INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', 'FL', '18+', 1)", id);
  const { posts } = await get("/api/posts");
  const own = posts.find(({ author }) => author.username === "kettle_kid");
  await answer(await call(env, `/api/posts/${own.id}/replies`, { method: "POST", as, body: { body: "it's me again" } }));
  assert.match(JSON.stringify(await get(`/api/posts/${own.id}`)), /it's me again/);

  await answer(await call(env, "/api/me/delete", { method: "POST", as, body: { currentPassword: password } }));
  assert.equal((await call(env, `/api/posts/${own.id}`)).status, 404);
  for (let run = 0; run < 20; run += 1) await cleanPacks(env);
  assert.equal(await said(), 0);
  assert.ok((await get("/api/posts")).posts.length > 0, "everyone else's topics stay");
});

test("pictures saved along with the pages come too, from the file, not from the old site", async () => {
  const [pot, secret] = [png({ width: 2, height: 3, shade: 40 }), png({ width: 2, height: 3, shade: 200 })];
  const entries = await Promise.all(demoFiles().map(async (file) => ({ name: file.name, data: Buffer.from((await file.text())
    .replace("white stoneware", 'white stoneware <img src="Topic_files/pot.png"> <img src="Topic_files/gone.png">')
    .replaceAll("Saucer Lane", 'Saucer Lane <img src="Topic_files/secret.png">')) })));
  const saved = new File([tarArchive([...entries, { name: "Topic_files/pot.png", data: pot }, { name: "Topic_files/secret.png", data: secret }])], "saved.tar");
  const { env, get } = await world({ media: mediaOf([saved]) }, [saved]);
  assert.ok(!(await everythingIn(env)).includes(new TextDecoder().decode(secret)), "a picture from a members' page stays behind");
  const asked = [];
  for (let minute = 1; minute < 4; minute += 1) {
    await runPackedPictureTick(env, NOW_MS + minute * 60_000, { fetch: async (url) => { asked.push(url); return new Response("no", { status: 404 }); } });
  }
  assert.deepEqual(asked, [], "nothing is asked of the old site");
  const { posts } = await get("/api/posts");
  const topic = await get(`/api/posts/${posts.find(({ author }) => author.username === "kettle_kid").id}`);
  const shown = [topic, ...topic.replies].flatMap(({ attachments }) => attachments ?? []);
  assert.equal(shown.length, 1);
  const bytes = new Uint8Array(await (await call(env, `/api/attachments/${shown[0].id}`)).arrayBuffer());
  assert.deepEqual(Buffer.from(bytes), Buffer.from(pot));
});
