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

// node scripts/desk-test-forum.js: fills an empty local forum (`pnpm setup:local`, `pnpm dev`) with the
// made-up people the desk's tests want: "deskowner" with a second step, "bargainbeetle" with two posts, and
// "fernpixel" who reports them. Run it again for new posts, new reports, and the code of this moment. It writes to
// the local database only.
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { join } from "node:path";

const FORUM = "http://localhost:8787";
const PASSWORD = "made-up-password-1";
// The authenticator's example key; the same one in DeskOnAForum.kt.
const SEED = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const ROOT = join(import.meta.dirname, "..");
const SIGN_UPS_PAUSE_MS = 65_000;

const sql = (command) => execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "wempo-forum-data", "--local", "--command", command], { cwd: ROOT, stdio: "pipe" });

function visitor() {
  let cookie = "";
  let token = "";
  return async (method, path, body) => {
    const answer = await fetch(FORUM + path, {
      method, headers: { Origin: FORUM, "Content-Type": "application/json", Cookie: cookie, "X-CSRF-Token": token },
      body: body && JSON.stringify(body),
    });
    const set = answer.headers.getSetCookie();
    if (set.length) cookie = set.map((one) => one.split(";")[0]).join("; ");
    const said = await answer.json();
    token = said.csrfToken ?? token;
    return { status: answer.status, said };
  };
}

async function person(username) {
  const ask = visitor();
  await ask("GET", "/api/session");
  const known = await ask("POST", "/api/auth/login", { username, password: PASSWORD });
  if (known.status === 200) return ask;
  const joining = { username, password: PASSWORD, consent: { country: "CA", agree: true }, age: { birthYear: 1990, birthMonth: 5 } };
  let made = await ask("POST", "/api/auth/register", joining);
  if (made.status === 429) {
    console.log("the forum wants a pause between sign-ups, one minute...");
    await new Promise((done) => { setTimeout(done, SIGN_UPS_PAUSE_MS); });
    made = await ask("POST", "/api/auth/register", joining);
  }
  if (made.status !== 201) throw new Error(`${username}: ${made.status} ${JSON.stringify(made.said)}`);
  return ask;
}

function code() {
  const bits = [...SEED].map((letter) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5, "0")).join("");
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", Buffer.from(bits.match(/.{8}/g).map((byte) => Number.parseInt(byte, 2)))).update(step).digest();
  return String((hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

// A forum without an owner lets nobody in, so there is one from the start. Nothing matches "!" as a password.
sql("INSERT INTO users (username, username_key, password_salt, password_hash, role, bio, created_at) SELECT 'first', 'first', '!', '!', 'admin', '', 1767000000 WHERE NOT EXISTS (SELECT 1 FROM users)");
await person("deskowner");
sql(`UPDATE users SET role = 'member' WHERE username = 'first'; UPDATE users SET role = 'admin', totp_secret = '${SEED}', totp_enabled = 1 WHERE username = 'deskowner'`);
const beetle = await person("bargainbeetle");
const pixel = await person("fernpixel");
for (const body of ["BEST socks on the whole internet!! click my page for socks", "socks socks socks"]) {
  const post = await beetle("POST", "/api/posts", { body: `${body} (${Date.now() % 100_000})`, board: "general" });
  const report = await pixel("POST", `/api/posts/${post.said.id}/reports`, { reason: "it's the same link in four posts" });
  console.log(`post ${post.said.id ?? JSON.stringify(post.said)}, reported: ${report.status}`);
}
console.log(`DESK_CODE=${code()}`);
