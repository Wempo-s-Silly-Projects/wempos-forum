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

// The sealed copy of the password pepper. Every pepper and key here is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Decrypter, generateIdentity, identityToRecipient } from "age-encryption";
import { PEPPER_COPY_KEYS, SEAL_PATH, pepperCopyRoutes, sealInObject, sealPepper } from "../api/pepper-copy.js";
import { AnubisRuntime, anubisProxy } from "../api/core/anubis.js";
import { createSession } from "../api/core/auth.js";
import { recordStaffAction } from "../api/core/staff-log.js";
import { parseEnvelope } from "../handover/bin/envelope.js";
import { readRecipients } from "../handover/bin/backup.js";
import { ADMIN, ANN, OWNER, forum } from "./helpers/forum.js";

const PEPPER = "made-up-pepper-".repeat(4);
const ADDRESS = "https://forum.test/api/owner/pepper-copy";
const identity = await generateIdentity();
const key = await identityToRecipient(identity);
const open = async (sealed, secretKey = identity) => {
  const opener = new Decrypter();
  opener.addIdentity(secretKey);
  return parseEnvelope(await opener.decrypt(sealed, "text"));
};

async function setup(keys = [key], pepper = PEPPER) {
  const f = await forum();
  f.env.PASSWORD_PEPPER = pepper;
  f.env.ANUBIS = { getByName: () => ({ fetch: (request) => sealInObject(request, f.env, keys) }) };
  const routes = pepperCopyRoutes(keys);
  const ask = async (userId, method = "GET", address = ADDRESS) => {
    const { setCookie } = await createSession(new Request(address), f.env, userId);
    const request = new Request(address, { method, headers: { Cookie: setCookie.split(";")[0] } });
    const url = new URL(address);
    const reply = await routes(request, f.env, url, url.pathname, method, {});
    await recordStaffAction(request, f.env, reply);
    return reply;
  };
  return { ...f, ask };
}

test("the owner gets a file only the listed key opens, and it holds the exact pepper", async () => {
  const { ask, run } = await setup();
  const reply = await ask(OWNER);
  const sealed = new Uint8Array(await reply.arrayBuffer());
  assert.equal(reply.status, 200);
  assert.match(reply.headers.get("Content-Disposition"), /^attachment; filename="pepper-forum\.test-\d{4}-\d\d-\d\d\.age"$/);
  assert.match(reply.headers.get("Cache-Control"), /no-store/);
  assert.ok(!Buffer.from(sealed).includes("made-up-pepper"), "the pepper isn't readable in the file");

  const envelope = await open(sealed);
  assert.deepEqual(envelope.secrets, { PASSWORD_PEPPER: PEPPER });
  assert.match(envelope.notes, /forum\.test/);
  await assert.rejects(open(sealed, await generateIdentity()), "another key can't open it");
  assert.deepEqual(run("SELECT actor_id, path FROM staff_actions").map((row) => ({ ...row })), [{ actor_id: OWNER, path: "/api/owner/pepper-copy" }]);
});

test("nobody but the owner gets one, and an owner without 2FA doesn't either", async () => {
  const { ask, run } = await setup();
  for (const id of [ADMIN, ANN]) await assert.rejects(ask(id), { status: 403 });
  await assert.rejects(ask(null), { status: 401 });
  run("UPDATE users SET totp_enabled = 0 WHERE id = ?", OWNER);
  await assert.rejects(ask(OWNER), { status: 403 });
  assert.equal(run("SELECT COUNT(*) AS n FROM staff_actions")[0].n, 0);
});

test("the request can't choose who opens the file", async () => {
  const { ask } = await setup();
  const thief = await generateIdentity();
  const reply = await ask(OWNER, "GET", `${ADDRESS}?key=${await identityToRecipient(thief)}`);
  await assert.rejects(open(new Uint8Array(await reply.arrayBuffer()), thief));
});

test("without a key in the code the address doesn't exist, for the owner too", async () => {
  const { ask, owner } = await setup([]);
  assert.equal(await ask(OWNER), null);
  if (PEPPER_COPY_KEYS.length === 0) assert.equal((await owner("owner/pepper-copy")).status, 404);
});

test("a site without a pepper says so instead of sealing nothing", async () => {
  const { ask } = await setup([key], "");
  await assert.rejects(ask(OWNER), { status: 503 });
});

test("on Cloudflare the sealing runs in the forum's Durable Object, in an object of its own", async () => {
  const { ask, env } = await setup();
  const names = [];
  env.ANUBIS = { getByName: (name) => (names.push(name), { fetch: (request) => sealInObject(request, env, [key]) }) };
  const envelope = await open(new Uint8Array(await (await ask(OWNER)).arrayBuffer()));
  assert.equal(envelope.secrets.PASSWORD_PEPPER, PEPPER);
  assert.match(envelope.notes, /forum\.test/);
  assert.deepEqual(names, ["pepper-copy"]);
});

test("a stop halfway says there's no copy, and the pepper is in no log, error or store", async (t) => {
  const { ask, env, run, ann } = await setup();
  const logged = [];
  for (const level of ["log", "info", "warn", "error", "debug"]) t.mock.method(console, level, (...parts) => logged.push(parts.map(String).join(" ")));
  const broken = [
    async () => new Response(null, { status: 500 }),
    async () => { throw new Error(`Durable Object exceeded its CPU time limit ${PEPPER}`); },
    async () => new Response(new ReadableStream({ start: (stream) => stream.error(new Error(PEPPER)) })),
  ];
  for (const binding of [undefined, ...broken.map((fetch) => ({ getByName: () => ({ fetch }) }))]) {
    env.ANUBIS = binding;
    await assert.rejects(ask(OWNER), (error) => {
      assert.equal(error.status, 503);
      assert.match(error.message, /there's no copy/);
      assert.ok(!`${error.message}${error.stack}${error.cause}`.includes(PEPPER));
      return true;
    });
  }
  assert.equal(run("SELECT COUNT(*) AS n FROM staff_actions")[0].n, 0, "a copy that wasn't made isn't logged as one");
  assert.equal((await ann("session")).status, 200, "the forum and its sessions carry on");

  // The object is given a store that refuses everything, and a good copy leaves nothing behind either.
  const noStore = new Proxy({}, { get(_target, name) { throw new Error(`the object touched its state: ${String(name)}`); } });
  if (PEPPER_COPY_KEYS.length > 0) {
    const runtime = new AnubisRuntime(noStore, { PASSWORD_PEPPER: PEPPER });
    const sealed = Buffer.from(await (await runtime.fetch(new Request(`http://forum.test${SEAL_PATH}`))).arrayBuffer());
    assert.ok(!sealed.includes(PEPPER));
  }
  assert.ok(!logged.join("\n").includes(PEPPER), "no log line holds the pepper");
});

test("only the owner's ask starts the sealing: anybody else is refused before the object hears of it", async () => {
  const { ask, env, run } = await setup();
  let started = 0;
  env.ANUBIS = { getByName: () => ({ fetch: (request) => (started += 1, sealInObject(request, env, [key])) }) };
  await assert.rejects(ask(null), { status: 401 });
  for (const id of [ADMIN, ANN]) await assert.rejects(ask(id), { status: 403 });
  run("UPDATE users SET totp_enabled = 0 WHERE id = ?", OWNER);
  await assert.rejects(ask(OWNER), { status: 403 });
  assert.equal(started, 0);
  run("UPDATE users SET totp_enabled = 1 WHERE id = ?", OWNER);
  await ask(OWNER);
  assert.equal(started, 1);
});

test("switched off, neither the address nor the object makes a copy", async () => {
  const { ask, env } = await setup([]);
  env.ANUBIS = { getByName: () => assert.fail("the object was asked") };
  assert.equal(await ask(OWNER), null);
  assert.equal((await sealInObject(new Request(`http://forum.test${SEAL_PATH}`), { PASSWORD_PEPPER: PEPPER }, [])).status, 404);
});

test("the object seals for the keys in the code only, and visitors can't reach that path", { skip: PEPPER_COPY_KEYS.length === 0 && "no key in the code" }, async () => {
  const runtime = new AnubisRuntime({}, { PASSWORD_PEPPER: PEPPER });
  const reply = await runtime.fetch(new Request(`http://forum.test${SEAL_PATH}`));
  assert.equal(reply.status, 200);
  await assert.rejects(open(new Uint8Array(await reply.arrayBuffer())), "a key that isn't in the code can't open it");

  const asked = [];
  const env = { CAPTCHA: "anubis", ANUBIS: { getByName: () => ({ fetch: async (request) => (asked.push(new URL(request.url).pathname), new Response("")) }) } };
  for (const path of [SEAL_PATH, `/.within.website/..${SEAL_PATH}`, `/.within.website/%2e%2e${SEAL_PATH}`, `/.within.website/..%2f${SEAL_PATH}`, `/.within.website//..//${SEAL_PATH}`]) {
    await anubisProxy(new Request(`https://forum.test${path}`), env);
  }
  assert.ok(!asked.includes(SEAL_PATH), String(asked));
});

test("the fingerprint Wempo compares belongs to the key in the code", { skip: PEPPER_COPY_KEYS.length === 0 && "no key in the code" }, () => {
  const fingerprint = createHash("sha256").update(`${PEPPER_COPY_KEYS.join("\n")}\n`).digest("hex");
  assert.ok(readFileSync(new URL("../handover/SECRETS.md", import.meta.url), "utf8").includes(fingerprint));
});

test("every key in the code is a public one", () => {
  const file = join(mkdtempSync(join(tmpdir(), "wf-pepper-")), "keys.txt");
  writeFileSync(file, PEPPER_COPY_KEYS.join("\n"));
  assert.deepEqual(readRecipients(file), [...PEPPER_COPY_KEYS]);
});

const hasAge = spawnSync("age", ["--version"]).status === 0;
test("the age program the kit uses opens it too", { skip: !hasAge && "age isn't installed" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-pepper-"));
  writeFileSync(join(dir, "key.txt"), identity + "\n", { mode: 0o600 });
  writeFileSync(join(dir, "copy.age"), await sealPepper(PEPPER, [key], "forum.test"));
  const opened = spawnSync("age", ["--decrypt", "--identity", join(dir, "key.txt"), join(dir, "copy.age")], { encoding: "utf8" });
  assert.equal(opened.status, 0, opened.stderr);
  assert.equal(parseEnvelope(opened.stdout).secrets.PASSWORD_PEPPER, PEPPER);
});
