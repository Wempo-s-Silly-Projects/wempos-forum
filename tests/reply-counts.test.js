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

// The reply counts on the cards come from a tally that database triggers keep
// (migrations 0151 and 0154). Here random writes hit it from every side, and
// the counts have to match a plain recount of every reply.
import assert from "node:assert/strict";
import { test } from "node:test";
import { replyCounts } from "../api/core/post-cards.js";
import { ADMIN, ANN, BANNED, BLOCKED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

const STEPS = 400;
const PEOPLE = [OWNER, ADMIN, ANN, BOB, BANNED, BLOCKED];
const VIEWERS = [null, { id: ANN, role: "member" }, { id: BOB, role: "member" }, { id: BLOCKED, role: "member" }, { id: ADMIN, role: "admin" }, { id: OWNER, role: "owner" }];

/** The same numbers every run, so a failure comes back. */
function dice(seed) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state / 0x80000000;
  };
  return { chance: (odds) => next() < odds, pick: (list) => list[Math.floor(next() * list.length)] };
}

/** One reply at a time: does this viewer see it, and the reply it's under? */
function recount({ posts, banned, blocks }, viewer, rootId) {
  const isStaff = viewer && viewer.role !== "member";
  const apart = (id) => Boolean(viewer) && !isStaff && id !== viewer.id && blocks.some((pair) => pair.includes(id) && pair.includes(viewer.id));
  const sees = ({ visibility, author_id: author }) => visibility === "public" && !banned.has(author) && !apart(author);
  const under = (id) => posts.filter((post) => post.parent_id === id);
  const second = under(rootId).filter(sees).flatMap(({ id }) => under(id)).filter(sees).length;
  // With a block between the viewer and the author, only replies to replies count.
  const first = apart(posts.find(({ id }) => id === rootId).author_id) ? 0 : under(rootId).filter(sees).length;
  return first + second;
}

test("reply counts match a plain recount, whatever happens to the posts", async () => {
  const { env, run, post } = await forum();
  const { chance, pick } = dice(20261227);
  let lastId = 0;
  const add = (parent, visibility = "public") => post(lastId += 1, pick(PEOPLE), { parent, visibility });
  for (let root = 0; root < 6; root += 1) add(null);

  const all = () => run("SELECT id, parent_id, author_id, visibility FROM posts");
  const depth = (posts, { parent_id: parent }) => (parent === null ? 0 : 1 + depth(posts, posts.find(({ id }) => id === parent)));
  // A reply can go under a post or under a reply to a post.
  const parents = () => {
    const posts = all();
    return posts.filter((one) => depth(posts, one) < 2).map(({ id }) => id);
  };
  const replies = () => all().filter(({ parent_id: parent }) => parent !== null);
  const flipPair = (table, where, binds, insert) => {
    if (run(`SELECT 1 AS yes FROM ${table} WHERE ${where}`, ...binds).length) run(`DELETE FROM ${table} WHERE ${where}`, ...binds);
    else run(insert, ...binds, NOW);
  };
  const steps = [
    () => add(pick(parents()), chance(0.15) ? "hidden" : "public"),
    () => add(pick(parents())),
    () => replies().length && run("DELETE FROM posts WHERE id = ?", pick(replies()).id),
    () => run("UPDATE posts SET visibility = CASE visibility WHEN 'public' THEN 'hidden' ELSE 'public' END WHERE id = ?", pick(all()).id),
    () => run("UPDATE posts SET author_id = ? WHERE id = ?", pick(PEOPLE), pick(all()).id),
    () => {
      const leaves = replies().filter(({ id }) => !all().some(({ parent_id: parent }) => parent === id));
      if (!leaves.length) return;
      const { id } = pick(leaves);
      run("UPDATE posts SET parent_id = ? WHERE id = ?", pick(parents().filter((parent) => parent !== id)), id);
    },
    () => flipPair("bans", "user_id = ? AND reason = 'dice'", [pick(PEOPLE)], "INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'dice', ?)"),
    () => {
      const [one, other] = [pick(PEOPLE), pick(PEOPLE)];
      if (one !== other) flipPair("blocks", "blocker_id = ? AND blocked_id = ?", [one, other], "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)");
    },
  ];
  for (let reply = 0; reply < 40; reply += 1) add(pick(parents()));

  let counted = 0;
  for (let step = 0; step < STEPS; step += 1) {
    pick(steps)();
    if (step % 5) continue;
    const posts = all();
    const state = {
      posts,
      banned: new Set(run("SELECT user_id FROM bans WHERE revoked_at IS NULL").map((row) => row.user_id)),
      blocks: run("SELECT blocker_id, blocked_id FROM blocks").map((row) => [row.blocker_id, row.blocked_id]),
    };
    const roots = posts.filter(({ parent_id: parent }) => parent === null);
    for (const viewer of VIEWERS) {
      const counts = await replyCounts(env, viewer, roots.map(({ id, author_id: author }) => ({ id, author: { id: author } })));
      for (const { id } of roots) {
        const expected = recount(state, viewer, id);
        assert.equal(counts.get(id), expected, `post ${id} for ${viewer?.id ?? "a guest"} after step ${step}`);
        counted += expected;
      }
    }
  }
  assert.ok(counted > 1000, "there were replies to count");
});
