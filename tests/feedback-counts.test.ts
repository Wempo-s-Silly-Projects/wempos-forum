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

// Feedback counts held back for Australian visitors (api/core/feedback-counts.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../worker.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { forgeSession, makeRequest, seedPost, seedUser, type RequestOptions } from "./helpers/seed.ts";
import { makeFakeDocument, asFake } from "./helpers/fake-dom.ts";
import {
  FEEDBACK_HIDDEN_COUNTRIES, hidesFeedbackCounts, stripFeedbackCounts, withoutFeedbackCounts,
} from "../api/core/feedback-counts.ts";
import { mergeCounts, pick, reactionLabel } from "#client/emoji-reactions.js";
import { createLeaderboardTable } from "#client/leaderboard-table.js";
import { createTranslator } from "#client/i18n.js";

const localeTable = (code: string) => JSON.parse(readFileSync(new URL("../public/locales/" + code + ".json", import.meta.url), "utf8")) as Record<string, string>;

const FEEDBACK_KEYS = ["likeCount", "dislikeCount", "viewCount"];

function fetchAs(env: TestEnv, path: string, country: string | undefined, options: RequestOptions = {}) {
  const request = makeRequest(path, options);
  if (country !== undefined) Object.defineProperty(request, "cf", { value: { country } });
  return worker.fetch(request, env, { waitUntil() {} } as unknown as ExecutionContext);
}

// Every key name anywhere in a JSON value.
function keysIn(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) keysIn(item, into);
  else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) { into.add(key); keysIn(entry, into); }
  }
  return into;
}

async function seedLikedThread(env: TestEnv) {
  const sqlite = env.__sqlite;
  const authorId = await seedUser(sqlite, { username: "au_author" });
  const fanId = await seedUser(sqlite, { username: "au_fan" });
  const rootId = seedPost(sqlite, { authorId, body: "a post people like" });
  seedPost(sqlite, { authorId: fanId, body: "a reply", parentId: rootId });
  sqlite.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', 0)").run(rootId, fanId);
  return { authorId, fanId, rootId };
}

test("country check: AU and its territories hide counts, everyone else doesn't", () => {
  assert.deepEqual([...FEEDBACK_HIDDEN_COUNTRIES], ["AU", "CX", "CC", "NF", "HM"]);
  assert.equal(hidesFeedbackCounts({ cf: { country: "AU" } }), true);
  assert.equal(hidesFeedbackCounts({ cf: { country: "au" } }), true);
  assert.equal(hidesFeedbackCounts({ cf: { country: "NF" } }), true);
  for (const country of ["US", "NZ", "GB", "XX", ""]) assert.equal(hidesFeedbackCounts({ cf: { country } }), false, country);
  assert.equal(hidesFeedbackCounts({}), false);
  assert.equal(hidesFeedbackCounts(null), false);
});

test("strip: feedback numbers go, activity counts, flags, polls and the input stay", () => {
  const input = {
    posts: [{ id: 1, likeCount: 3, dislikeCount: 1, viewCount: 40, replyCount: 2, viewerReaction: "like" }],
    reactions: { 1: [{ emoji: "👍", count: 2, mine: true }] },
    scores: { 1: 4, 2: -1 }, mine: { 1: 1 }, votable: [1, 2],
    poll: { options: [{ id: 1, label: "yes", count: 5 }] },
    stats: { posts: 9, replies: 4, likesReceived: 7, likesGiven: 2 },
    prefs: { likes: true },
    rows: [{ username: "a", threads: 1, replies: 2, reactionsReceived: 3, score: 9 }],
  };
  const before = JSON.stringify(input);
  const out = stripFeedbackCounts(input);
  assert.equal(JSON.stringify(input), before, "input untouched");
  assert.deepEqual(out, {
    posts: [{ id: 1, replyCount: 2, viewerReaction: "like" }],
    reactions: { 1: [{ emoji: "👍", mine: true }] },
    mine: { 1: 1 }, votable: [1, 2],
    poll: { options: [{ id: 1, label: "yes", count: 5 }] },
    stats: { posts: 9, replies: 4 },
    prefs: { likes: true },
    rows: [{ username: "a", threads: 1, replies: 2 }],
  });
});

test("response wrapper: only AU JSON is rewritten, validators dropped, other bodies untouched", async () => {
  const au = { cf: { country: "AU" } };
  const jsonReply = () => new Response(JSON.stringify({ likeCount: 2 }), { status: 201, headers: { "Content-Type": "application/json", ETag: "\"x\"" } });
  const us = await withoutFeedbackCounts({ cf: { country: "US" } }, jsonReply());
  assert.deepEqual(await us.json(), { likeCount: 2 });
  const stripped = await withoutFeedbackCounts(au, jsonReply());
  assert.equal(stripped.status, 201);
  assert.equal(stripped.headers.get("ETag"), null);
  assert.deepEqual(await stripped.json(), {});
  const html = await withoutFeedbackCounts(au, new Response("<p>likeCount</p>", { headers: { "Content-Type": "text/html" } }));
  assert.equal(await html.text(), "<p>likeCount</p>");
  const broken = await withoutFeedbackCounts(au, new Response("{nope", { headers: { "Content-Type": "application/json" } }));
  assert.equal(await broken.text(), "{nope");
});

test("API: the feed and a post page send no like/dislike/view counts to AU, unchanged elsewhere", async () => {
  const env = makeEnv();
  const { rootId } = await seedLikedThread(env);
  for (const path of ["/api/posts", "/api/posts/" + rootId]) {
    const usKeys = keysIn(await (await fetchAs(env, path, "US")).json());
    for (const key of FEEDBACK_KEYS) assert.ok(usKeys.has(key), path + " US keeps " + key);
    const auResponse = await fetchAs(env, path, "AU");
    assert.equal(auResponse.status, 200);
    const auKeys = keysIn(await auResponse.json());
    for (const key of FEEDBACK_KEYS) assert.ok(!auKeys.has(key), path + " AU drops " + key);
    if (path === "/api/posts") assert.ok(auKeys.has("replyCount"), "AU still gets reply counts");
  }
});

test("API: a signed-in AU member sees no counts on their own post either", async () => {
  const env = makeEnv();
  const { authorId, rootId } = await seedLikedThread(env);
  const session = forgeSession(env.__sqlite, authorId);
  const body = await (await fetchAs(env, "/api/posts/" + rootId, "AU", { session })).json();
  const keys = keysIn(body);
  for (const key of FEEDBACK_KEYS) assert.ok(!keys.has(key), key);
  assert.ok(keys.has("viewerReaction") || keys.has("id"), "the post itself still comes back");
});

test("guest edge cache stays country-neutral: AU first doesn't strip US, US first doesn't leak to AU", async () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { caches?: unknown }).caches = {
    default: {
      async match(request: Request) {
        const body = store.get(request.url);
        return body === undefined ? undefined : new Response(body, { headers: { "Content-Type": "application/json" } });
      },
      async put(request: Request, response: Response) { store.set(request.url, await response.text()); },
    },
  };
  try {
    const env = makeEnv();
    await seedLikedThread(env);
    const auFirst = keysIn(await (await fetchAs(env, "/api/posts", "AU")).json());
    assert.ok(!auFirst.has("likeCount"));
    const usAfter = keysIn(await (await fetchAs(env, "/api/posts", "US")).json());
    assert.ok(usAfter.has("likeCount"), "US read the cached copy with counts");
    const auAgain = keysIn(await (await fetchAs(env, "/api/posts", "AU")).json());
    assert.ok(!auAgain.has("likeCount"), "AU stripped even from the cache");
  } finally {
    delete (globalThis as unknown as { caches?: unknown }).caches;
  }
});

test("MCP: an AU caller still gets tool results (counts would be stripped on the way)", async () => {
  const env = makeEnv();
  await seedLikedThread(env);
  const response = await fetchAs(env, "/mcp", "AU", {
    method: "POST",
    body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "recent_posts", arguments: {} } },
  });
  assert.equal(response.status, 200);
  const reply = await response.json<{ result?: { content?: { text: string }[]; isError?: boolean } }>();
  assert.equal(reply.result?.isError, false);
  for (const key of FEEDBACK_KEYS) assert.ok(!reply.result?.content?.[0]?.text.includes('"' + key + '"'), key);
});

test("client: emoji tallies with no count show emoji only and keep frozen ones", () => {
  const rows = mergeCounts(["❤️", "👍"], [{ emoji: "👍", mine: true }, { emoji: "🤗" }]);
  const liked = rows[1] ?? assert.fail("no 👍 row");
  const frozen = rows[2] ?? assert.fail("no frozen row");
  assert.deepEqual(rows.map((row) => [row.emoji, row.frozen, row.hidden]), [["❤️", false, true], ["👍", false, true], ["🤗", true, true]]);
  assert.ok(pick(rows, "❤️").some((row) => row.emoji === "🤗"), "frozen emoji survive a pick");
  const en = createTranslator("en", localeTable("en"));
  const translate = (key: string, vars?: Readonly<Record<string, unknown>>) => en.t(key, vars);
  assert.equal(reactionLabel(liked, translate), "react with 👍");
  assert.equal(reactionLabel(frozen, translate), "🤗, not available anymore");
  const zh = createTranslator("zh-Hans", localeTable("zh-Hans"));
  assert.equal(reactionLabel(liked, (key, vars) => zh.t(key, vars)), "用 👍 回应");
  const counted = mergeCounts(["👍"], [{ emoji: "👍", count: 2, mine: false }])[0] ?? assert.fail("no row");
  assert.equal(counted.hidden, undefined);
  assert.equal(reactionLabel(counted, translate), "react with 👍 (2)");
});

test("every locale writes the reaction count as ({count}) so the count-free label can cut it", () => {
  const dir = new URL("../public/locales/", import.meta.url);
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".json"))) {
    const table = JSON.parse(readFileSync(new URL(name, dir), "utf8")) as Record<string, string>;
    for (const key of ["emojiReactions.react", "emojiReactions.frozen"]) {
      assert.match(table[key] ?? "", /\s*[(（]\{count\}[)）]/u, name + " " + key);
    }
  }
});

test("client: the leaderboard drops the reactions and score columns when they're held back", () => {
  const document = makeFakeDocument() as unknown as Parameters<typeof createLeaderboardTable>[0];
  const full = createLeaderboardTable(document, [{ username: "a", threads: 1, replies: 2, reactionsReceived: 3, score: 9 }], { locale: "en" });
  const held = createLeaderboardTable(document, [{ username: "a", threads: 1, replies: 2 }], { locale: "en" });
  const headers = (table: ReturnType<typeof createLeaderboardTable>) => asFake(table).querySelectorAll("th").length;
  assert.equal(headers(full), 6);
  assert.equal(headers(held), 4);
});
