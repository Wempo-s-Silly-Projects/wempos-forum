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

// v5.15: the owner's Polls board is staff-only like Updates. Everyone reads
// and replies; only the owner (stored "admin") and admins (stored
// "moderator", see api/core/roles.ts) start topics. Both topic-creating
// paths — POST /api/posts and the MCP create_post tool — share one gate,
// isStaffOnlyBoard() in api/boards.ts.
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser, sha256, type ForgedSession } from "./helpers/seed.ts";
import { BOARD_VALUES, isStaffOnlyBoard } from "../api/boards.ts";
import { ROLE_ADMIN_DB, ROLE_MEMBER_DB, ROLE_OWNER_DB } from "../api/core/roles.ts";

const TOKEN = "staff-only-boards-agent-token-ABCDEFGHIJ0123";
let env: TestEnv;
let db: DatabaseSync;
const u = { owner: 0, admin: 0, member: 0 };
type Who = keyof typeof u;
const s = {} as Record<Who, ForgedSession>;
interface McpReply { result: { isError?: boolean; content: { text: string }[] } }

before(async () => {
  env = makeEnv({
    AGENT_TOKENS: JSON.stringify({ [sha256(TOKEN)]: "AgentMember" }),
  });
  db = env.__sqlite;
  for (const [name, role] of [["owner", ROLE_OWNER_DB], ["admin", ROLE_ADMIN_DB], ["member", ROLE_MEMBER_DB]] as const) {
    u[name] = await seedUser(db, { username: name, role });
    s[name] = forgeSession(db, u[name]);
  }
  await seedUser(db, { username: "AgentMember" });
});

beforeEach(() => {
  db.prepare("DELETE FROM posts").run();
});

const postCount = () => db.prepare("SELECT COUNT(*) AS n FROM posts").get()?.n;
const startTopic = (who: Who, board: string) => call(env, "/api/posts", {
  method: "POST",
  session: s[who],
  body: { body: "Which feature next?", board },
});
const mcpCreatePost = async (board: string) => {
  const response = await call(env, "/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_post", arguments: { board, body: "a poll" } } }),
  });
  return (await response.json()) as McpReply;
};

test("isStaffOnlyBoard: true for updates and polls only", () => {
  assert.equal(isStaffOnlyBoard("updates"), true);
  assert.equal(isStaffOnlyBoard("polls"), true);
  for (const board of ["general", "suggestions", "game-dev", "showcase", "help"]) {
    assert.equal(isStaffOnlyBoard(board), false, board);
  }
  assert.ok(BOARD_VALUES.includes("polls"));
});

test("polls: a member cannot start a topic over HTTP (403, zero inserts)", async () => {
  const response = await startTopic("member", "polls");
  assert.equal(response.status, 403);
  assert.match(((await response.json()) as { error: string }).error, /only admins can start posts on this board/);
  assert.equal(postCount(), 0);
});

test("polls: the owner and an admin can start a topic over HTTP", async () => {
  for (const who of ["owner", "admin"] as const) {
    const response = await startTopic(who, "polls");
    assert.equal(response.status, 201, who + ": " + (await response.clone().text()));
    const { id } = (await response.json()) as { id: number };
    const row = db.prepare("SELECT board, author_id, parent_id FROM posts WHERE id = ?").get(id);
    assert.deepEqual({ ...row }, { board: "polls", author_id: u[who], parent_id: null });
  }
});

test("polls: a member can still start a topic on an open board", async () => {
  const response = await startTopic("member", "general");
  assert.equal(response.status, 201, await response.clone().text());
});

test("polls: a member can reply in a Polls topic", async () => {
  const root = seedPost(db, { authorId: u.admin, body: "Poll: dark mode?", board: "polls" });
  const response = await call(env, `/api/posts/${root}/replies`, {
    method: "POST",
    session: s.member,
    body: { body: "Yes please" },
  });
  assert.equal(response.status, 201, await response.clone().text());
  const row = db.prepare("SELECT parent_id, author_id FROM posts WHERE author_id = ?").get(u.member);
  assert.deepEqual({ ...row }, { parent_id: root, author_id: u.member });
});

test("polls: a member agent's MCP create_post is refused with zero inserts", async () => {
  const reply = await mcpCreatePost("polls");
  assert.equal(reply.result.isError, true);
  assert.match(String(reply.result.content[0]?.text), /only admins can start posts on this board/);
  assert.equal(postCount(), 0);
});
