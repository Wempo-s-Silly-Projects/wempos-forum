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

// The real forum on this computer, for the time of one test. Everything stays
// on 127.0.0.1. Run by hand it stays up, to try the commands on:
//   node clients/cli/tests/server.js
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../../../worker.js";
import { hashPassword } from "../../../api/core/passwords.js";
import { ANN, BOB, OWNER, forum } from "../../../tests/helpers/forum.js";

export const PASSWORD = "correct horse battery";

/** What the admins' authenticator app has. */
export const STAFF_KEY = "JBSWY3DPEHPK3PXP";

/** A forum with some posts, on its own port: { forum, site, seen, close(), pull(), plug() }. `seen` is every request it got. */
export async function startForum({ env = {} } = {}) {
  const small = await forum();
  Object.assign(small.env, { PASSWORD_PEPPER: "a pepper only the tests use, long enough" }, env);
  const { hash, salt, version = 1 } = await hashPassword(PASSWORD, small.env.PASSWORD_PEPPER);
  small.run("UPDATE users SET password_hash = ?, password_salt = ?, password_version = ?", hash, salt, version);
  small.run("UPDATE users SET totp_secret = ? WHERE totp_enabled = 1", STAFF_KEY);
  small.post(1, ANN, { body: "who's up for a movie night? ||the dog lives||" });
  small.post(2, BOB, { parent: 1, body: "me!!" });
  small.post(3, OWNER, { body: "new: a command line", board: "updates" });
  const seen = [];
  const server = createServer(async (incoming, outgoing) => {
    const parts = [];
    for await (const part of incoming) parts.push(part);
    seen.push({ method: incoming.method, path: incoming.url, headers: incoming.headers });
    // The website's own files, which the Worker isn't asked for.
    if (/^\/locales\/[\w-]+\.json$/.test(incoming.url)) return void outgoing.writeHead(200, { "Content-Type": "application/json" }).end(readFileSync(new URL(`../../../public${incoming.url}`, import.meta.url)));
    const background = [];
    const isRead = ["GET", "HEAD"].includes(incoming.method);
    const reply = await worker.fetch(new Request(`http://${incoming.headers.host}${incoming.url}`, {
      method: incoming.method, headers: incoming.headers, body: isRead || !parts.length ? undefined : Buffer.concat(parts),
    }), small.env, { waitUntil: (task) => background.push(task) });
    await Promise.allSettled(background);
    outgoing.writeHead(reply.status, [...reply.headers].flat());
    outgoing.end(Buffer.from(await reply.arrayBuffer()));
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  const close = () => { server.closeAllConnections(); return new Promise((resolve) => { server.close(resolve); }); };
  /** The line is gone, and back. */
  const plug = () => new Promise((resolve) => { server.listen(port, "127.0.0.1", resolve); });
  return { forum: small, site: `http://127.0.0.1:${port}`, seen, close, pull: close, plug };
}

const NODE_VERSION = [process.execPath, "--no-warnings", fileURLToPath(new URL("../bin/wempos-forum.js", import.meta.url))];

/** One computer with the program on it: run(["feed"], { input }) gives { code, out, trouble }. With `input: null`, onOut(part, child) types. */
export function computer(site, program = NODE_VERSION) {
  const home = mkdtempSync(join(tmpdir(), "wempos-forum-home-"));
  const run = (typed, { input = "", env = {}, onOut = () => {} } = {}) => new Promise((resolve) => {
    const [file, ...first] = program;
    const child = execFile(file, [...first, ...typed], {
      cwd: home, env: { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: home, WEMPOS_FORUM_SITE: site, ...env },
    }, (error, out, trouble) => resolve({ code: error ? error.code : 0, out, trouble }));
    child.stdout.on("data", (part) => onOut(part, child));
    // It may stop before it reads anything, like for a post that isn't there.
    child.stdin.on("error", (error) => { if (error.code !== "EPIPE") throw error; });
    if (input !== null) child.stdin.end(input);
  });
  return { home, run, remove: () => rmSync(home, { recursive: true, force: true }) };
}

/** Another version of the program to test, or undefined for this one. */
export const program = process.env.WEMPOS_FORUM_PROGRAM ? [process.env.WEMPOS_FORUM_PROGRAM] : undefined;

/** For one test: a forum, a computer, and ok(...) that has to work. WEMPOS_FORUM_PROGRAM picks another version of the program. */
export async function setup(t, options) {
  const server = await startForum(options);
  const mine = computer(server.site, program);
  t.after(async () => { mine.remove(); await server.close(); });
  const ok = async (...typed) => {
    const last = typeof typed.at(-1) === "object" ? typed.pop() : {};
    const { code, out, trouble } = await mine.run(typed, last);
    assert.equal(code, 0, `${typed.join(" ")}: ${trouble}`);
    return out;
  };
  return { ...server, ...mine, ok, signIn: (name) => ok("signin", name, { input: `${PASSWORD}\n` }) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { site } = await startForum();
  process.stdout.write(`a forum is up at ${site}\nsign in as Ann or Bob, or as an admin, Mia or Olu (the owner), with: ${PASSWORD}\nthe admins' authenticator app has this key: ${STAFF_KEY}\n`);
}
