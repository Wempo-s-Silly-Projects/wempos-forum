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
// A self-hosted forum as its owner has it: the real server and the real owner
// commands (deploy/host/start.js and ctl.js) as separate programs, on a data
// folder made for the test. Made-up people only.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { sanitizeImage } from "../api/core/images.js";
import { keepAddress, tableFingerprints } from "../deploy/host/backup.js";
import { importD1 } from "../deploy/host/import-d1.js";

const ROOT = join(import.meta.dirname, "..");
const HOST = join(ROOT, "deploy", "host");
const PNG = readFileSync(join(ROOT, "public", "icons", "icon-192.png"));

const scratch = mkdtempSync(join(tmpdir(), "selfhost-run-"));
const started = new Set();
after(() => {
  for (const child of started) child.kill("SIGKILL");
  rmSync(scratch, { recursive: true, force: true });
});
const newFolder = (name) => {
  const path = join(scratch, name);
  mkdirSync(path);
  return path;
};

// Only what they need, so nothing from this shell leaks in.
const envFor = (data, more = {}) => ({ PATH: process.env.PATH, FORUM_DATA: data, ...more });

function ctl(data, args, more) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", join(HOST, "ctl.js"), ...args], { env: envFor(data, more), encoding: "utf8" });
  return { status, stdout, stderr };
}

function ctlOk(data, args, more) {
  const { status, stdout, stderr } = ctl(data, args, more);
  assert.equal(status, 0, stderr);
  return stdout;
}

async function start(data) {
  const child = spawn(process.execPath, ["--no-warnings", join(HOST, "start.js")], { env: envFor(data, { PORT: "0" }), stdio: ["ignore", "pipe", "pipe"] });
  started.add(child);
  let output = "";
  const gone = new Promise((resolve) => child.once("exit", resolve));
  const url = await new Promise((resolve, reject) => {
    const hear = (chunk) => {
      output += chunk;
      const [, address] = /listening on (\S+)/.exec(output) ?? [];
      if (address) resolve(address);
    };
    child.stdout.on("data", hear);
    child.stderr.on("data", hear);
    gone.then((code) => reject(new Error(`the server stopped (${code}): ${output}`)));
  });
  return {
    url,
    output: () => output,
    stop: async () => {
      child.kill("SIGTERM");
      const code = await gone;
      started.delete(child);
      return code;
    },
  };
}

// A visitor with their own address, cookie and CSRF token.
function visitor(url, ip) {
  const state = { cookie: "", csrf: "" };
  const call = async (path, body, headers = {}) => {
    const form = body instanceof FormData;
    const response = await fetch(url + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Origin: url, "X-Forwarded-For": ip, Cookie: state.cookie, "X-CSRF-Token": state.csrf,
        ...(body && !form ? { "Content-Type": "application/json" } : {}), ...headers,
      },
      body: form ? body : body && JSON.stringify(body),
    });
    const [cookie] = response.headers.getSetCookie();
    if (cookie) state.cookie = cookie.split(";")[0];
    const type = response.headers.get("Content-Type") ?? "";
    const reply = type.includes("json") ? await response.json() : new Uint8Array(await response.arrayBuffer());
    if (reply.csrfToken) state.csrf = reply.csrfToken;
    return { status: response.status, headers: response.headers, body: reply };
  };
  return call;
}

async function arrive(url, ip) {
  const call = visitor(url, ip);
  await call("/api/session");
  return call;
}

const ok = ({ status, body }) => {
  assert.ok(status < 300, `${status} ${JSON.stringify(body)}`);
  return body;
};

const account = (username) => ({
  username, password: randomBytes(18).toString("hex"), age: { birthYear: 1990, birthMonth: 1 }, consent: { country: "CA", agree: true },
});

function picture(field, more = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries(more)) form.append(name, value);
  form.append(field, new File([PNG], "picture.png", { type: "image/png" }));
  return form;
}

const settings = "SITE_ORIGIN=https://old.example\nCAPTCHA=off\nFLOOD_BURST=60\nFLOOD_PER_MINUTE=1\n";

test("install, run, ban, stop, back up, restore", async (t) => {
  const data = newFolder("live");
  const archive = join(scratch, "backup.tar.gz");
  let forum;
  let postId;
  const owner = account("ownerperson");

  await t.test("nothing starts without the pepper", async () => {
    await assert.rejects(start(data), /no PASSWORD_PEPPER/);
  });

  await t.test("the keys are made once, private, and never printed", () => {
    const first = ctlOk(data, ["init-secrets"]);
    const path = join(data, "secrets.env");
    const readKeys = () => {
      const file = openSync(path);
      const read = { text: readFileSync(file, "utf8"), mode: fstatSync(file).mode & 0o777 };
      closeSync(file);
      return read;
    };
    const { text, mode } = readKeys();
    assert.equal(mode, 0o600);
    for (const key of ["PASSWORD_PEPPER", "ANUBIS_SECRET", "SETUP_SECRET", "RELAY_TOKEN"]) {
      const [, value] = new RegExp(`^${key}=(\\S{32,})$`, "m").exec(text);
      assert.ok(!first.includes(value), key + " was printed");
    }
    assert.match(ctlOk(data, ["init-secrets"]), /already there/);
    assert.equal(readKeys().text, text);
  });

  await t.test("the owner signs up and posts a picture, which comes back whole", async () => {
    writeFileSync(join(data, "forum.env"), settings.replace("SITE_ORIGIN=https://old.example\n", ""));
    forum = await start(data);
    const call = await arrive(forum.url, "192.0.2.10");
    const { selfHosted, required } = ok(await call("/api/setup/status"));
    assert.deepEqual({ selfHosted, required }, { selfHosted: true, required: true });
    ok(await call("/api/setup", { ...owner, setupKey: ctlOk(data, ["setup-key"]).trim() }));
    await call("/api/session");
    ok(await call("/api/me/facts", { country: "US", region: "CA", age: { birthYear: 1990, birthMonth: 1 } }));
    ok(await call("/api/posts", picture("images", { body: "a frog" })));
    const [{ id, attachments: [{ id: pictureId, version }] }] = ok(await call("/api/posts")).posts;
    postId = id;
    const expected = sanitizeImage(new Uint8Array(PNG)).bytes;
    // The second time it comes out of the cache.
    for (let round = 0; round < 2; round += 1) {
      const served = await call(`/api/attachments/${pictureId}?v=${version}`);
      assert.equal(served.headers.get("Content-Type"), "image/png");
      assert.deepEqual(served.body, new Uint8Array(expected));
    }
  });

  await t.test("a banned network stays banned, whatever its headers say", async () => {
    const staff = await arrive(forum.url, "192.0.2.10");
    ok(await staff("/api/auth/login", { username: owner.username, password: owner.password }));
    await staff("/api/session");
    const troll = await arrive(forum.url, "192.0.2.66");
    const { user } = ok(await troll("/api/auth/register", account("trollperson")));
    await troll("/api/session");
    // Staff tools ask for 2FA; this test is about addresses.
    const db = new DatabaseSync(join(data, "forum.sqlite"));
    db.exec("UPDATE users SET totp_enabled = 1 WHERE username_key = 'ownerperson'");
    db.close();
    ok(await staff(`/api/admin/users/${user.id}/bans`, { reason: "flooding the place", ipBan: true }));

    const again = await arrive(forum.url, "192.0.2.66");
    const lies = { "X-Forwarded-For": "203.0.113.200, 192.0.2.66", "CF-Connecting-IP": "203.0.113.200", "X-Real-IP": "203.0.113.200", Forwarded: "for=203.0.113.200" };
    for (const headers of [{}, lies]) {
      const refused = await again("/api/auth/register", account("trollagain"), headers);
      assert.equal(refused.status, 403);
      assert.match(refused.body.error, /network is banned/);
    }
    const neighbour = await arrive(forum.url, "192.0.2.67");
    ok(await neighbour("/api/auth/register", account("neighbour")));
  });

  await t.test("one address can't flood it, and others don't notice", async () => {
    const flooder = visitor(forum.url, "203.0.113.50");
    const answers = await Promise.all(Array.from({ length: 40 }, () => flooder("/api/version")));
    assert.deepEqual([...new Set(answers.map(({ status }) => status))], [200]);
    for (let i = 0; i < 20; i += 1) await flooder("/api/version");
    const refused = await flooder("/api/version");
    assert.equal(refused.status, 429);
    assert.equal(refused.body.error, "whoa, slow down a little! wait a sec and try again.");
    assert.ok(Number(refused.headers.get("Retry-After")) >= 1);
    assert.equal((await flooder("/styles.css")).status, 200, "files don't count");
    assert.equal((await visitor(forum.url, "203.0.113.51")("/api/version")).status, 200);
  });

  await t.test("a body over 25 MB is refused before it is read, and nonsense is a 400", async () => {
    const ask = (options, body) => new Promise((resolve, reject) => {
      const request = httpRequest(forum.url + "/api/x", options, (response) => {
        response.resume();
        resolve(response.statusCode);
        request.destroy();
      });
      request.on("error", reject);
      if (body) request.flushHeaders();
      else request.end();
    });
    assert.equal(await ask({ method: "POST", headers: { "Content-Length": "26000000" } }, true), 413);
    assert.equal(await ask({ headers: { Host: "not a host" } }), 400);
    assert.doesNotMatch(forum.output(), /request failed/);
  });

  await t.test("a backup made while it runs passes its checks", () => {
    assert.match(ctlOk(data, ["backup", archive]), /^backup written: \S+backup\.tar\.gz \(\d+ bytes; \d+ tables, 3 users, 1 posts\)$/m);
    assert.equal(statSync(archive).mode & 0o777, 0o600);
    assert.match(ctlOk(data, ["verify", archive]), /backup ok: 4 files, checksums match, 3 users, 1 posts/);
  });

  await t.test("it stops cleanly", async () => {
    assert.equal(await forum.stop(), 0);
  });

  await t.test("the backup brings everything back on a new machine, at its own address", async () => {
    const other = newFolder("other");
    writeFileSync(join(other, "forum.env"), "SITE_ORIGIN=http://new.example\nPORT=9100\nCAPTCHA=anubis\n");
    assert.match(ctlOk(other, ["restore", archive]), /every table matches \(3 users, 1 posts\)/);
    // The totals of refused sign-ups are saved once a minute, so that minute may come right after the backup.
    const rowsIn = (folder) => Object.entries(tableFingerprints(join(folder, "forum.sqlite")))
      .filter(([table]) => table !== "signup_refusals").map(([table, { rows }]) => [table, rows]);
    assert.deepEqual(rowsIn(other), rowsIn(data));
    assert.equal(readFileSync(join(other, "secrets.env"), "utf8"), readFileSync(join(data, "secrets.env"), "utf8"));
    assert.match(readFileSync(join(other, "forum.env"), "utf8"), /^SITE_ORIGIN=http:\/\/new\.example\nPORT=9100\nCAPTCHA=off$/m);
    assert.equal(statSync(join(other, "forum.env")).mode & 0o777, 0o600);
    assert.equal(readdirSync(join(other, "before-restore")).length, 1);
    // For signing in over plain http.
    writeFileSync(join(other, "forum.env"), "CAPTCHA=off\n");
    const again = await start(other);
    const call = await arrive(again.url, "192.0.2.10");
    assert.equal(ok(await call("/api/posts")).posts[0].id, postId);
    assert.equal(ok(await call("/api/auth/login", { username: owner.username, password: owner.password })).user.role, "owner");
    assert.equal(await again.stop(), 0);
  });
});

test("a damaged or changed backup is refused, and nothing changes", () => {
  const data = newFolder("tampered");
  ctlOk(data, ["init-secrets"]);
  ctlOk(data, ["migrate"]);
  const good = join(scratch, "good.tar.gz");
  ctlOk(data, ["backup", good]);

  const changed = (name, change) => {
    const dir = newFolder(name);
    execFileSync("tar", ["-xzf", good, "-C", dir]);
    change(dir);
    const file = dir + ".tar.gz";
    execFileSync("tar", ["-czf", file, "-C", dir, ...readdirSync(dir)]);
    return file;
  };
  const edit = (dir) => {
    const db = new DatabaseSync(join(dir, "forum.sqlite"));
    db.exec("INSERT INTO site_settings (key, value, updated_at) VALUES ('fediverse.intruder', 'x', 1)");
    db.close();
  };
  const withManifest = (dir, change) => {
    const path = join(dir, "manifest.json");
    writeFileSync(path, JSON.stringify(change(JSON.parse(readFileSync(path, "utf8")))));
  };
  const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
  const notABackup = join(scratch, "note.txt");
  writeFileSync(notABackup, "hi");

  const cases = [
    [changed("edited", edit), /checksum mismatch for forum\.sqlite/],
    [changed("resummed", (dir) => {
      edit(dir);
      withManifest(dir, (old) => ({ ...old, files: { ...old.files, "forum.sqlite": { sha256: sha256(join(dir, "forum.sqlite")) } } }));
    }), /table site_settings in forum\.sqlite does not match/],
    [changed("no-search", (dir) => rmSync(join(dir, "search.sqlite"))), /missing search\.sqlite/],
    [changed("other-format", (dir) => withManifest(dir, (old) => ({ ...old, format: "x/9" }))), /not a forum backup \(format x\/9\)/],
    [notABackup, /can't be unpacked/],
    [changed("other-archive", (dir) => {
      for (const name of readdirSync(dir)) rmSync(join(dir, name));
      writeFileSync(join(dir, "photo.jpg"), "x");
    }), /can't be unpacked/],
    [join(scratch, "nowhere.tar.gz"), /no backup at/],
  ];
  const before = ctlOk(data, ["counts"]);
  for (const [file, why] of cases) {
    for (const command of ["verify", "restore"]) {
      const { status, stderr } = ctl(data, [command, file]);
      assert.equal(status, 1, `${command} ${file}`);
      assert.match(stderr, why);
      assert.doesNotMatch(stderr, /\n\s+at /, "no stack trace");
    }
  }
  assert.equal(ctlOk(data, ["counts"]), before);
  assert.deepEqual(readdirSync(data).filter((name) => /^\.|before/.test(name)), [], "no unpacked copies are left");
});

test("verify works without a data folder when it gets another place to unpack", () => {
  const spare = newFolder("spare");
  assert.match(ctlOk(join(scratch, "not-there"), ["verify", join(scratch, "good.tar.gz")], { FORUM_SCRATCH: spare }), /backup ok/);
  assert.deepEqual(readdirSync(spare), []);
});

test("a restore keeps this machine's address, or leaves it out if there is none", () => {
  const saved = "A=1\nSITE_ORIGIN=https://old.example\nPORT=1\nB=2\n";
  assert.equal(keepAddress(saved, "PORT=2\nA=9\nSITE_ORIGIN=https://new.example\n"), "A=1\nPORT=2\nSITE_ORIGIN=https://new.example\nB=2\n");
  assert.equal(keepAddress(saved, "# SITE_ORIGIN=https://comment.example\n"), "A=1\nB=2\n");
  assert.equal(keepAddress("A=1\n", "PORT=2\n"), "PORT=2\nA=1\n");
});

test("an unknown command lists the real ones", () => {
  const { status, stderr } = ctl(scratch, ["nope"]);
  assert.equal(status, 1);
  assert.match(stderr, /^forumctl: commands: init-secrets \| backup \[file\] \| .*setup-key$/m);
  assert.match(ctl(scratch, ["verify"]).stderr, /usage: verify <backup\.tar\.gz>/);
});

// ---- moving in from Cloudflare ----------------------------------------------------

// Shaped like Cloudflare's export: the schema, the migrations by name (all but
// the newest), and then the rows.
function exportFile(name, { extra = "" } = {}) {
  const dir = join(ROOT, "migrations");
  const files = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort().slice(0, -1);
  const person = (id, username) => `INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (${id}, '${username}', '${username.toLowerCase()}', 's', 'h', 1767000000);`;
  const post = (id, body, more = "NULL, 'public'") => `INSERT INTO posts (id, author_id, body, created_at, parent_id, visibility) VALUES (${id}, 7, '${body}', 1767000000, ${more});`;
  const path = join(scratch, name);
  writeFileSync(path, [
    "PRAGMA defer_foreign_keys=TRUE;",
    "CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);",
    ...files.map((file) => readFileSync(join(dir, file), "utf8")),
    ...files.map((file) => `INSERT INTO d1_migrations (name) VALUES ('${file}');`),
    // A reply before the post it's under, as an export may have it.
    "PRAGMA foreign_keys = OFF;",
    post(2, "a frog reply", "1, 'public'"), post(1, "frogs are great"), post(3, "hidden frog", "NULL, 'hidden'"), person(7, "Pip"),
    extra,
  ].join("\n"));
  return path;
}

test("a Cloudflare export comes in whole, up to date and searchable", async () => {
  const data = newFolder("import");
  writeFileSync(join(data, "forum.sqlite"), "old");
  const { keptIn, tables, ...report } = await importD1(exportFile("good.sql"), data, ROOT);
  assert.deepEqual(report, { users: 1, posts: 3, migrations: 1, indexed: 2 });
  assert.ok(tables > 50);
  assert.equal(readFileSync(join(keptIn, "forum.sqlite"), "utf8"), "old");
  const search = new DatabaseSync(join(data, "search.sqlite"), { readOnly: true });
  const found = search.prepare("SELECT rowid AS id FROM post_search WHERE post_search MATCH 'frog*' ORDER BY rowid").all().map(({ id }) => id);
  search.close();
  assert.deepEqual(found, [1, 2], "hidden posts aren't in the index");
  assert.deepEqual(readdirSync(data).filter((name) => name.includes("import-")), []);
});

test("an export that isn't whole changes nothing", async () => {
  const data = newFolder("bad-import");
  writeFileSync(join(data, "forum.sqlite"), "old");
  const broken = [
    [exportFile("no-ledger.sql", { extra: "ALTER TABLE d1_migrations RENAME TO other;" }), /no d1_migrations table/],
    [exportFile("orphans.sql", { extra: "UPDATE posts SET author_id = 99 WHERE id = 1;" }), /1 rows point at rows that aren't in the export/],
    [exportFile("cut-off.sql", { extra: "INSERT INTO posts (id, author" }), /isn't SQL this can load/],
    [join(scratch, "nope.sql"), /no file/],
  ];
  for (const [file, why] of broken) await assert.rejects(importD1(file, data, ROOT), why);
  assert.deepEqual(readdirSync(data), ["forum.sqlite"]);
  assert.equal(readFileSync(join(data, "forum.sqlite"), "utf8"), "old");
  assert.match(ctl(data, ["import-d1", join(scratch, "nope.sql")]).stderr, /import failed, nothing was changed: no file/);
});
