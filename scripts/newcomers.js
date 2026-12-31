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

// Sends made-up newcomers through a throwaway forum and prints how they did.
//   node scripts/newcomers.js                      the set the forum was built against
//   node scripts/newcomers.js --crowd 2000 --seed 7  a drawn crowd
//   node scripts/newcomers.js --people file.js     another set (exports `people`, or a function that makes them)
//   --only too-young   the ones whose name has that in it     --out file.json   every single visit
//   --at once 6        how many at the same time             --pictures folder  where the others got stuck
// To score another version of the forum, run this same script from its folder:
// copy the newcomers files there (they use nothing the forum's own code brings).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { fetchLibraries } from "../tests/e2e/libraries.js";
import { ROOT, startForum } from "../tests/e2e/server.js";

const { values } = parseArgs({ options: {
  crowd: { type: "string" }, seed: { type: "string", default: "1" }, people: { type: "string" }, only: { type: "string", default: "" },
  out: { type: "string" }, once: { type: "string", default: "4" }, pictures: { type: "string" },
} });
const SECRET_PASSWORD = "correct horse battery staple 42";

async function whoComes() {
  const { crowd, firstSet } = await import("../tests/e2e/newcomers-people.js");
  if (values.people) {
    const { people } = await import(pathToFileURL(resolve(values.people)).href);
    return typeof people === "function" ? people() : people;
  }
  return values.crowd ? crowd(Number(values.crowd), Number(values.seed)) : firstSet();
}

/** The owner and a few posts, straight through the forum's own API. */
async function openDoors({ baseUrl, setupSecret }, changeRows) {
  const headers = { origin: baseUrl, "content-type": "application/json" };
  const ask = async (path, body) => {
    const reply = await fetch(baseUrl + path, { method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body) });
    const cookie = reply.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
    if (cookie) headers.cookie = cookie;
    const answer = await reply.json();
    if (!reply.ok) throw new Error(`${path} answered ${reply.status}: ${JSON.stringify(answer)}`);
    if (answer.csrfToken) headers["x-csrf-token"] = answer.csrfToken;
    return answer;
  };
  await ask("/api/session");
  await ask("/api/setup", { username: "wempo_owner", password: SECRET_PASSWORD, setupKey: setupSecret });
  await ask("/api/me/facts", { country: "CA", region: "", age: { birthYear: 1990, birthMonth: 1 } });
  const bodies = ["welcome! say hi and tell us what you're into :3", "what's everyone playing this week?", "i made a little pixel art cat"];
  const ids = [];
  const write = async (path, body) => {
    const made = await ask(path, body);
    return Number(made.id ?? made.post?.id);
  };
  for (const body of bodies) ids.push(await write("/api/posts", { body, board: "general" }));
  const [locked, , post] = ids;
  const reply = await write(`/api/posts/${post}/replies`, { body: "aww" });
  // By hand: the desk wants two-step sign-in first.
  await changeRows(["INSERT INTO thread_locks (post_id, locked_by, locked_at) SELECT ?, id, 1 FROM users LIMIT 1", locked]);
  return { post: `/posts/${post}`, reply: `/posts/${reply}`, locked: `/posts/${locked}`, missing: "/posts/999999" };
}

// The captcha is off here, so a stand-in does (as in scripts/e2e.js).
if (!existsSync(join(ROOT, "anubis", "build", "stamp"))) spawnSync(process.execPath, ["scripts/build-anubis.js", "--placeholder"], { cwd: ROOT, stdio: "ignore" });
const forum = await startForum();
Object.assign(process.env, { E2E_BASE_URL: forum.baseUrl, E2E_SETUP_SECRET: forum.setupSecret });
const { closeBrowser } = await import("../tests/e2e/browser.js");
try {
  await fetchLibraries();
  const { score, visit } = await import("../tests/e2e/newcomers.js");
  const { changeRows } = await import("../tests/e2e/rows.js");
  const places = await openDoors(forum, changeRows);
  const everyone = (await whoComes()).filter(({ id }) => id.includes(values.only));
  if (values.pictures) mkdirSync(values.pictures, { recursive: true });
  const visits = [];
  const keep = () => { if (values.out) writeFileSync(values.out, JSON.stringify(visits, null, 1)); };
  const send = async (people) => {
    const waiting = [...people];
    await Promise.all(Array.from({ length: Number(values.once) }, async () => {
      for (let who = waiting.shift(); who; who = waiting.shift()) {
        visits.push(await visit(who, { places, tag: `n${everyone.indexOf(who).toString(36)}`, pictures: values.pictures }));
        const { id, ended, seconds, tries, walls } = visits.at(-1);
        if (everyone.length <= 100) process.stderr.write(`${id}: ${ended}, ${seconds} s, ${tries} tries. ${walls.join(" / ")}\n`);
        else if (visits.length % 50 === 0) {
          process.stderr.write(`${visits.length} of ${everyone.length}\n`);
          keep();
        }
      }
    }));
  };
  await send(everyone.filter(({ refused }) => refused !== "banned network"));
  const banned = everyone.filter(({ refused }) => refused === "banned network");
  if (banned.length) {
    // Everybody here shares one network, so the ban comes last.
    const [{ rows }] = await changeRows(["SELECT ip_hash FROM known_ips LIMIT 1"]);
    if (!rows.length) throw new Error("the forum remembers no network to ban");
    await changeRows(["INSERT INTO bans (id, user_id, created_by, reason, created_at) SELECT 900001, id, id, 'lab', 1 FROM users ORDER BY id DESC LIMIT 1"],
      ["INSERT INTO banned_ips (ip_hash, ban_id, created_at) SELECT DISTINCT ip_hash, 900001, 1 FROM known_ips"]);
    await send(banned);
  }
  keep();
  process.stdout.write(JSON.stringify(score(visits), null, 2) + "\n");
} finally {
  await closeBrowser();
  await forum.stop();
}
// The browser's leftovers would keep this open.
process.exit(process.exitCode ?? 0);
