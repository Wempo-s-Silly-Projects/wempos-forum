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

// What a program's key once got wrong: which right an edit takes, who the key
// says it belongs to, and a webhook that was tested twice in a row.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { asks, now, putPosts } from "./deep-read-kit.js";
import { together } from "./deep-server1-kit.js";
import { outside } from "./deep-server2-kit.js";
import { unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

/** A key of this member's that may do these things; answers a caller for it: [status, data]. */
async function keyFor(id, scopes) {
  const token = `wk_${unique("k").padEnd(43, "x").slice(0, 43)}`;
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
  await changeRows(["INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (?, 'mine', ?, 'abcdefgh', ?, ?)", id, hash, scopes, now()]);
  return async (method, path, body) => {
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body && { "Content-Type": "application/json" }) };
    const { status, text } = await outside(path, { method, headers, body: body ? JSON.stringify(body) : "" });
    return [status, JSON.parse(text)];
  };
}

test("a key for replies edits replies, one for posts edits posts", () => together(["pastkey"], "past-key-scopes", async ({ id }) => {
  const [post] = await putPosts([{ by: id, body: unique("a post") }]);
  const [reply] = await putPosts([{ by: id, body: unique("a reply"), under: post }]);
  const [replies, posts] = [await keyFor(id, "reply"), await keyFor(id, "post")];
  const tries = async (key, target) => {
    const [status, { code }] = await key("PATCH", `/api/posts/${target}`, { body: unique("changed") });
    return code ? `${status} ${code}` : status;
  };
  assert.deepEqual([await tries(replies, reply), await tries(replies, post)], [200, "403 key_scope_missing"], "the key for replies");
  assert.deepEqual([await tries(posts, post), await tries(posts, reply)], [200, "403 key_scope_missing"], "the key for posts");
}));

test("an admin's key says whose it is and counts their alerts, but reads like any member", () => together(["pastadminkey", "pastwriter"], "past-admin-key", async (admin, writer) => {
  await changeRows(["UPDATE users SET role = 'moderator', totp_enabled = 1 WHERE id = ?", admin.id]);
  const [post, hidden] = await putPosts([{ by: admin.id, body: unique("mine") }, { by: writer.id, body: unique("hidden"), hidden: true }]);
  const [reply] = await putPosts([{ by: writer.id, body: unique("a hidden reply"), under: post, hidden: true }]);
  const unread = async () => (await asks(admin.person, "GET", "/api/session")).unreadNotifications;
  const before = await unread();
  await changeRows(["INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) VALUES (?, ?, ?, ?)", admin.id, post, reply, now()]);
  const key = await keyFor(admin.id, "whoami,unread,read");
  const [, me] = await key("GET", "/api/key/whoami");
  assert.deepEqual([me.username, me.role], [admin.username, "admin"]);
  assert.equal(await unread(), before + 1, "staff hear about a hidden reply");
  assert.deepEqual(await key("GET", "/api/key/unread"), [200, { unread: before + 1 }], "the same number as on the page");
  assert.equal((await key("GET", `/api/posts/${post}`))[0], 200);
  assert.equal((await key("GET", `/api/posts/${hidden}`))[0], 404, "a key never sees what's hidden");
  await changeRows(["UPDATE users SET role = 'member', totp_enabled = 0 WHERE id = ?", admin.id]);
}));

test("a webhook that was just tested says how long to wait", () => together(["pasthook"], "past-webhook-wait", async ({ person, id }) => {
  const [, [{ id: hook }]] = (await changeRows(
    ["INSERT INTO webhooks (user_id, url, events, salt, created_at, last_sent_at, off_at) VALUES (?, 'https://hook.example/', 'mention.created', 'salt', ?, ?, ?)", id, now(), now() + 60, now()],
    ["SELECT id FROM webhooks WHERE user_id = ?", id],
  )).map(({ rows }) => rows);
  const { webhooks } = await asks(person, "GET", "/api/webhooks");
  assert.deepEqual(webhooks.map((one) => [one.id, one.isOff, one.lastStatus]), [[Number(hook), true, null]]);
  await person.goto("/about");
  person.allow({ method: "POST", path: /^\/api\/webhooks\/\d+\/test$/, status: 429 });
  const answer = await person.page.evaluate(async (address) => {
    const { csrfToken } = await (await fetch("/api/session")).json();
    const sent = await fetch(address, { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: "{}" });
    return [sent.status, sent.headers.get("retry-after"), (await sent.json()).error];
  }, `/api/webhooks/${hook}/test`);
  assert.deepEqual(answer.slice(0, 2), [429, "10"]);
  assert.match(answer[2], /wait 10 seconds/);
}));
