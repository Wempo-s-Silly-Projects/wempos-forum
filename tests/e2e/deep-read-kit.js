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

// Shared steps for the deep-read specs (not a spec itself: no .e2e.js).
import assert from "node:assert/strict";
import { userId } from "./account-kit.js";
import { freshMember } from "./kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";

export const DAY = 86_400;
export const now = () => Math.floor(Date.now() / 1000);

/** The forum's own answer to a person's request; anything but `status` is wrong. Answers its data. */
export async function asks(person, method, path, body = {}, status = 200) {
  if (status >= 400) person.allow({ method, path: new RegExp(`^${path.split("?")[0].replace(/[\\^$.*+?()[\]{}|]/g, String.raw`\$&`)}$`), status });
  const answer = await callAs(person, method, path, body);
  assert.equal(answer.status, status, `${method} ${path} ${JSON.stringify(body).slice(0, 200)}: ${JSON.stringify(answer.data)?.slice(0, 300)}`);
  return answer.data;
}

/** A no from the forum, with the words the person reads. */
export async function saysNo(person, method, path, body, status, words) {
  const { error } = await asks(person, method, path, body, status);
  assert.match(String(error), words, `${method} ${path}: what it says`);
}

/** A brand-new member with their id. */
export async function newMember(prefix) {
  const { person, username } = await freshMember(prefix);
  return { person, username, id: await userId(person, username) };
}

/** Setup: posts and replies with a time of their own, in this order. { by, body, age, under, board, hidden } -> ids. */
export async function putPosts(posts) {
  const time = now();
  const list = posts.map(({ by, body, age = 0, under = null, board = "general", hidden = false }) =>
    ({ by, body, at: time - age, under, board, visibility: hidden ? "hidden" : "public" }));
  const field = (name) => `json_extract(value, '$.${name}')`;
  const [{ rows }] = await changeRows([
    "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) " +
      `SELECT ${["by", "under", "body", "visibility", "at", "at", "board"].map(field).join(", ")} FROM json_each(?) ORDER BY key RETURNING id`,
    JSON.stringify(list),
  ]);
  const ids = rows.map(({ id }) => Number(id)).sort((one, other) => one - other);
  assert.equal(ids.length, posts.length, "every post is there");
  return ids;
}

/** A page as text, the way a feed reader or a robot asks for it. `at` is where it ended up. */
export async function textOf(person, path, headers = {}) {
  person.allow({ path: new RegExp(`^${path.split("?")[0].replace(/[\\^$.*+?()[\]{}|]/g, String.raw`\$&`)}$`), status: 404, maybe: true });
  return person.page.evaluate(async ([address, wanted]) => {
    const answer = await fetch(address, { headers: wanted, cache: "no-store" });
    return { status: answer.status, text: await answer.text(), at: new URL(answer.url).pathname + new URL(answer.url).search };
  }, [path, headers]);
}

/** Adds a GIF to the library as this person; answers its id. */
export async function addGif(person, { name, mimeType, buffer }) {
  if (person.page.url() === "about:blank") await person.goto("/about");
  const answer = await person.page.evaluate(async ([fileName, type, bytes]) => {
    const { csrfToken } = await (await fetch("/api/session")).json();
    const body = new FormData();
    body.append("gif", new File([new Uint8Array(bytes)], fileName, { type }));
    const sent = await fetch("/api/gifs", { method: "POST", headers: { "x-csrf-token": csrfToken }, body });
    return { status: sent.status, data: await sent.json() };
  }, [name, mimeType, [...buffer]]);
  assert.ok(answer.status < 300, `adding a GIF: ${JSON.stringify(answer)}`);
  return answer.data.id;
}

export const idsOf = (list) => list.map(({ id }) => Number(id));

/** The posts (or replies) in a list on the page, from top to bottom. */
export const cardIds = (person, list = ".post-list") => person.page.locator(`${list} > article.post-card`)
  .evaluateAll((cards) => cards.map(({ dataset }) => Number(dataset.postId)));
